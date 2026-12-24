// The online server's Lobby and Room, run on a fake clock with fake sockets: pairing, friend
// rooms, the lockstep tick clock, reconnecting, bots taking over, feed relays and limits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Lobby } from '../server/src/lobby.js';
import { Room, GRACE } from '../server/src/room.js';
import { isName } from '../server/src/names.js';
import { isCode } from '../server/src/games.js';
import { newCode, originOk } from '../server/src/util.js';

function world() {
  let t = 1_000_000, id = 0, seq = 0;
  const timers = new Map();
  const rooms = new Map();
  const base = {
    now: () => t,
    random: () => ((seq = (seq * 1103515245 + 12345) % 2147483648) / 2147483648),
    newToken: () => 'tok' + ++id,
    newCode: () => 'C' + String(++id).padStart(4, '2').slice(-4).replace(/[01]/g, '2'),
    every(fn, ms) { const h = ++id; timers.set(h, { fn, ms, next: t + ms }); return h; },
    stop(h) { timers.delete(h); },
  };
  const notes = [];
  const roomHost = { ...base, notify: (game, what, body) => notes.push([game, what, body]) };
  const room = (code) => { if (!rooms.has(code)) rooms.set(code, new Room(code, roomHost)); return rooms.get(code); };
  const lobbyHost = { ...base, setupRoom: async (code, cfg) => room(code).setup(cfg) };
  return {
    rooms, room, notes, lobby: (g) => new Lobby(g, lobbyHost),
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        let next = null;
        for (const tm of timers.values()) if (tm.next <= end && (!next || tm.next < next.next)) next = tm;
        if (!next) break;
        t = next.next;
        next.next += next.ms;
        next.fn();
        await null;
      }
      t = end;
      await null;
    },
  };
}

function sock() {
  const s = { meta: null, got: [], closed: false, send(o) { s.got.push(structuredClone(o)); }, close() { s.closed = true; } };
  s.last = (type) => [...s.got].reverse().find((m) => m.t === type);
  s.all = (type) => s.got.filter((m) => m.t === type);
  return s;
}

test('names are generated, never free text; codes avoid vowels', () => {
  assert.ok(isName('Neon Fox'));
  assert.ok(!isName('Neon  Fox') && !isName('bad word') && !isName('Neon Fox x'));
  for (let i = 0; i < 50; i++) assert.ok(isCode(newCode()));
  assert.ok(!isCode('AEIOU') && !isCode('BCD'));
  assert.ok(originOk('http://localhost:5173') && originOk('https://a.b', 'https://a.b') && !originOk('https://evil.example', 'https://a.b'));
});

test('quick match: two duel players are paired at once into the same room', async () => {
  const w = world();
  const lobby = w.lobby('pulse');
  const a = sock(), b = sock();
  lobby.join(a, { name: 'Neon Fox', look: 0 });
  assert.equal(a.last('q').waiting, 1);
  lobby.join(b, { name: 'not a name', look: 0 });
  await w.advance(10);
  const ma = a.last('match'), mb = b.last('match');
  assert.ok(ma && mb && a.closed && b.closed);
  assert.equal(ma.code, mb.code);
  assert.deepEqual([ma.seat, mb.seat], [0, 1]);
  const room = w.rooms.get(ma.code);
  assert.equal(room.seats[0].name, 'Neon Fox');
  assert.ok(isName(room.seats[1].name), 'a typed name is replaced with a generated one');
  assert.notEqual(room.seats[0].look, room.seats[1].look, 'both asked for look 0; the second gets another');
  assert.equal(lobby.stats().playing, 2);
});

test('quick match: Fuse holds the match open for more players, then bots fill the rest', async () => {
  const w = world();
  const lobby = w.lobby('fuse');
  const p = [sock(), sock(), sock()];
  lobby.join(p[0]); lobby.join(p[1]);
  await w.advance(2000);
  assert.ok(!p[0].last('match'), 'waits for a third or fourth player');
  lobby.join(p[2]);
  await w.advance(6500);
  const codes = p.map((s) => s.last('match')?.code);
  assert.ok(codes[0] && codes.every((c) => c === codes[0]), 'three players in one room');
  const room = w.rooms.get(codes[0]);
  const conns = p.map((s, i) => { const c = sock(); room.connect(c, { token: s.last('match').token }); return c; });
  assert.equal(room.seats.length, 4, 'a bot takes the fourth seat');
  assert.ok(room.seats[3].bot);
  const r = conns[0].last('round');
  assert.deepEqual(r.bots, [3]);
  assert.equal(r.in, 3000);
});

test('one player alone stays in the queue (the client offers bots)', async () => {
  const w = world();
  const lobby = w.lobby('fuse');
  const a = sock();
  lobby.join(a);
  await w.advance(30000);
  assert.ok(!a.last('match'));
  lobby.leave(a);
  assert.equal(lobby.stats().waiting, 0);
});

async function lockstepRoom(w, game = 'fuse', n = 2) {
  const lobby = w.lobby(game);
  const q = Array.from({ length: n }, () => sock());
  q.forEach((s) => lobby.join(s));
  await w.advance(n < 4 && (game === 'fuse' || game === 'racer') ? 6100 : 10);
  const room = w.rooms.get(q[0].last('match').code);
  const c = q.map((s) => { const x = sock(); room.connect(x, { token: s.last('match').token }); return x; });
  return { room, c, tokens: q.map((s) => s.last('match').token) };
}

test('lockstep: ticks advance at 60 Hz and inputs are stamped with a tick nobody has simulated', async () => {
  const w = world();
  const { room, c } = await lockstepRoom(w);
  room.message(c[0], { t: 'in', r: 1, k: 5 });            // during the count-in
  await w.advance(3040);
  assert.equal(room.phase, 'play');
  const first = c[1].all('tk')[0];
  assert.equal(first.n, 0);
  assert.deepEqual(first.i, [[0, 0, 5]]);
  await w.advance(1000);
  const tks = c[1].all('tk');
  const last = tks[tks.length - 1].n;
  assert.ok(last >= 58 && last <= 61, `about 60 ticks in a second (${last})`);
  for (let i = 1; i < tks.length; i++) assert.ok(tks[i].n > tks[i - 1].n);
  room.message(c[1], { t: 'in', r: 1, k: 9 });
  await w.advance(40);
  const got = c[0].all('tk').flatMap((m) => m.i.map((e) => [...e, m.n]));
  const e = got.find((x) => x[2] === 9);
  assert.equal(e[0], last + 1, 'stamped right after the last tick sent');
  assert.ok(e[3] >= e[0], 'delivered with a tick at or after its own');
  room.message(c[1], { t: 'in', r: 1, k: 'x' });
  room.message(c[1], { t: 'in', r: 1, k: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
  room.message(c[1], { t: 'in', r: 7, k: 1 });
  await w.advance(40);
  assert.equal(c[0].all('tk').flatMap((m) => m.i).length, 2, 'bad inputs are dropped');
});

test('lockstep: rounds, the match result and a rematch', async () => {
  const w = world();
  const { room, c } = await lockstepRoom(w);
  for (let r = 1; r <= 3; r++) {
    await w.advance(3100);
    assert.equal(room.phase, 'play');
    room.message(c[0], { t: 'end', r, w: 1 });
    room.message(c[1], { t: 'end', r, w: 1 });          // a second report changes nothing
    if (r < 3) { assert.equal(room.phase, 'between'); await w.advance(2900); assert.equal(c[0].last('round').r, r + 1); }
  }
  assert.equal(room.phase, 'over');
  assert.deepEqual(c[0].last('over').wins, [0, 3, 0, 0]);
  room.message(c[0], { t: 'again' });
  assert.equal(room.phase, 'over');
  room.message(c[1], { t: 'again' });
  assert.equal(room.phase, 'count');
  assert.deepEqual(room.wins, [0, 0, 0, 0]);
  assert.ok(w.notes.some(([, what]) => what === 'ended'));
});

test('co-op (Glowguard): one round is the match, won or lost together, and inputs may be arrays', async () => {
  for (const w0 of [0, -1]) {
    const w = world();
    const { room, c } = await lockstepRoom(w, 'guard');
    await w.advance(3100);
    room.message(c[0], { t: 'in', r: 1, k: [1, 2, 5, 3] });
    await w.advance(40);
    assert.ok(c[1].all('tk').some((m) => m.i.some((e) => Array.isArray(e[2]) && e[2][0] === 1)), 'an array input reaches the partner');
    room.message(c[1], { t: 'end', r: 1, w: w0 });
    assert.equal(room.phase, 'over', `co-op ends after one round (w=${w0})`);
    room.message(c[0], { t: 'again' });
    room.message(c[1], { t: 'again' });
    assert.equal(room.phase, 'count', 'rematch');
  }
});

test('reconnect within the grace period keeps the seat and replays the round', async () => {
  const w = world();
  const { room, c, tokens } = await lockstepRoom(w);
  await w.advance(3100);
  room.message(c[0], { t: 'in', r: 1, k: 3 });
  await w.advance(500);
  room.disconnect(c[0]);
  assert.equal(room.players()[0].on, false);
  await w.advance(GRACE - 2000);
  const back = sock();
  room.connect(back, { token: tokens[0] });
  assert.equal(back.last('room').seat, 0);
  const r = back.last('round');
  assert.ok(r.log.some((e) => e[1] === 0 && e[2] === 3), 'the round so far, to catch up');
  assert.ok(r.log.some((e) => e[1] === 0 && e[2] === 0), 'standing still while away');
  assert.ok(r.n > 100);
  assert.ok(!room.seats[0].bot);
  const stranger = sock();
  room.connect(stranger, { token: 'nope' });
  assert.equal(stranger.last('err').e, 'gone');
});

test('a player who stays away is replaced by a bot in Fuse', async () => {
  const w = world();
  const { room, c } = await lockstepRoom(w);
  await w.advance(3100);
  room.disconnect(c[1]);
  await w.advance(GRACE + 100);
  assert.ok(room.seats[1].bot);
  const stamped = c[0].all('tk').flatMap((m) => m.i);
  assert.ok(stamped.some((e) => e[1] === 1 && e[2] === 'bot'));
  assert.ok(c[0].last('players').players[1].bot);
});

test('leaving on purpose hands the seat to a bot at once', async () => {
  const w = world();
  const { room, c } = await lockstepRoom(w);
  await w.advance(3100);
  room.message(c[1], { t: 'leave' });
  await w.advance(50);
  assert.ok(room.seats[1].bot);
});

test('the room closes when everyone has gone', async () => {
  const w = world();
  const { room, c } = await lockstepRoom(w);
  await w.advance(3100);
  room.disconnect(c[0]); room.disconnect(c[1]);
  await w.advance(GRACE + 100);
  assert.equal(room.phase, 'closed');
});

test('desync: different state hashes for the same tick are reported', async () => {
  const w = world();
  const { room, c } = await lockstepRoom(w);
  await w.advance(3100);
  room.message(c[0], { t: 'h', r: 1, n: 60, h: 123 });
  room.message(c[1], { t: 'h', r: 1, n: 60, h: 123 });
  assert.equal(room.desyncs, 0);
  room.message(c[0], { t: 'h', r: 1, n: 120, h: 1 });
  room.message(c[1], { t: 'h', r: 1, n: 120, h: 2 });
  assert.equal(room.desyncs, 1);
  assert.ok(c[0].last('desync'));
});

test('friend room: join by code, host starts, late joiners are turned away', async () => {
  const w = world();
  const room = w.room('KXQ7P');
  assert.ok(room.setup({ game: 'fuse', quick: false, seed: 7 }));
  assert.ok(!room.setup({ game: 'fuse', quick: false, seed: 8 }), 'a code in use is not handed out twice');
  const a = sock(), b = sock(), late = sock();
  room.connect(a, { name: 'Pixel Owl', look: 2 });
  assert.equal(a.last('room').host, 0);
  room.message(a, { t: 'start' });
  assert.equal(room.phase, 'wait', 'needs two people');
  room.connect(b, { name: 'Lucky Yak', look: 2 });
  assert.equal(room.seats[1].look !== 2, true);
  room.message(b, { t: 'start' });
  assert.equal(room.phase, 'wait', 'only the host starts');
  room.message(a, { t: 'start' });
  assert.equal(room.phase, 'count');
  assert.equal(room.seats.length, 4);
  room.connect(late, {});
  assert.equal(late.last('err').e, 'started');
});

test('friend room: a guest leaving before the start frees the seat; the host role moves on', () => {
  const w = world();
  const room = w.room('BBBBB');
  room.setup({ game: 'pulse', quick: false, seed: 1 });
  const a = sock(), b = sock(), c = sock();
  room.connect(a, {}); room.connect(b, {});
  room.connect(c, {});
  assert.equal(c.last('err').e, 'full');
  room.disconnect(a);
  assert.equal(room.seats.length, 1);
  assert.equal(b.last('players').host, 0);
  assert.equal(b.meta.seat, 0);
});

test('feed: progress is relayed to the others, results end the match', async () => {
  const w = world();
  const { room, c } = await lockstepRoom(w, 'racer', 2);
  await w.advance(3100);
  room.message(c[0], { t: 'p', r: 1, d: { x: 120, s: 40 } });
  assert.deepEqual(c[1].last('p'), { t: 'p', s: 0, d: { x: 120, s: 40 } });
  assert.ok(!c[0].last('p'), 'not echoed back');
  room.message(c[0], { t: 'p', r: 1, d: 'x'.repeat(500) });
  assert.equal(c[1].all('p').length, 1, 'big messages are dropped');
  room.message(c[0], { t: 'res', r: 1, d: { dist: 900 } });
  assert.equal(room.phase, 'play');
  room.message(c[1], { t: 'res', r: 1, d: { dist: 1200 } });
  assert.equal(room.phase, 'over');
  assert.deepEqual(c[0].last('over').res, [{ dist: 900 }, { dist: 1200 }]);
});

test('feed: a duel ends when the other player has gone for good', async () => {
  const w = world();
  const { room, c } = await lockstepRoom(w, 'charge', 2);
  await w.advance(3100);
  room.message(c[0], { t: 'res', r: 1, d: { won: true } });
  room.disconnect(c[1]);
  await w.advance(GRACE + 100);
  assert.equal(room.phase, 'over');
  assert.ok(room.players()[1].left);
});

test('rate limit and emotes', async () => {
  const w = world();
  const { room, c } = await lockstepRoom(w, 'pulse', 2);
  room.message(c[0], { t: 'emo', e: 1 });
  room.message(c[0], { t: 'emo', e: 2 });                // too soon
  room.message(c[0], { t: 'emo', e: 99 });
  assert.equal(c[1].all('emo').length, 1);
  for (let i = 0; i < 100; i++) room.message(c[0], { t: 'ping', c: i });
  const pongs = c[0].all('pong').length;
  assert.ok(pongs >= 30 && pongs <= 45, `a burst is cut short (${pongs})`);
  for (let i = 0; i < 400; i++) room.message(c[0], { t: 'ping', c: i });
  assert.ok(c[0].closed, 'a flood closes the socket');
});
