// Fuse rules and bots: node --test tests/fuse-rules.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { Round, ARENAS, W, H, EMPTY, WALL, CRATE, SPAWNS, FUSE, STEP, SPIRAL } from '../src/fuse/rules.js';
import { Bot, dangerMap } from '../src/fuse/ai.js';

const four = () => [0, 1, 2, 3].map((i) => ({ id: i }));
const idle = [{}, {}, {}, {}];
const run = (r, sec, inputs = idle) => { for (let i = 0; i < Math.round(sec / STEP) && !r.over; i++) r.step(typeof inputs === 'function' ? inputs() : inputs); };

/** An empty arena (no crates), for exact rule checks. */
function bare(arena = 0) {
  const r = new Round(four(), { seed: 1, arena });
  for (let k = 0; k < W * H; k++) if (r.grid[k] === CRATE) r.grid[k] = EMPTY;
  return r;
}

test('every arena is 13 x 11 inside, keeps the corners open and has no sealed-off pocket', () => {
  for (const a of ARENAS) {
    assert.equal(a.rows.length, H - 2, a.id);
    for (const row of a.rows) assert.equal(row.length, W - 2, `${a.id}: "${row}"`);
    const r = new Round(four(), { seed: 3, arena: ARENAS.indexOf(a) });
    for (const [x, y] of SPAWNS) {
      assert.equal(r.at(x, y), EMPTY, `${a.id} spawn ${x},${y}`);
      const open = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => r.at(x + dx, y + dy) === EMPTY);
      assert.ok(open.length >= 2, `${a.id}: spawn ${x},${y} has room to dodge its first bomb`);
    }
    // all non-wall cells connected (crates can be blown up)
    const seen = new Set([SPAWNS[0][1] * W + SPAWNS[0][0]]);
    const q = [...seen];
    while (q.length) {
      const k = q.pop(), x = k % W, y = (k / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = (y + dy) * W + x + dx;
        if (!seen.has(n) && r.grid[n] !== WALL) { seen.add(n); q.push(n); }
      }
    }
    let open = 0;
    for (let k = 0; k < W * H; k++) if (r.grid[k] !== WALL) open++;
    assert.equal(seen.size, open, `${a.id}: every open cell reachable`);
  }
});

test('a blast runs its range, stops at walls, and breaks only the first crate', () => {
  const r = bare();
  const p = r.players[0];
  r.grid[1 * W + 3] = CRATE; r.grid[1 * W + 4] = CRATE;
  p.range = 5;
  const cells = r.blastCells(1, 1, p.range).map(([x, y]) => `${x},${y}`);
  assert.ok(cells.includes('3,1') && !cells.includes('4,1'), 'stops at the first crate');
  assert.ok(!cells.includes('0,1') && !cells.includes('1,0'), 'walls stop it');
  assert.ok(cells.includes('1,6') && !cells.includes('1,7'), 'down the open column for its range');
});

test('bombs: you can step off your own bomb but not back onto it', () => {
  const r = bare();
  const p = r.players[0];
  r.step([{ bomb: true }, {}, {}, {}]);
  assert.equal(r.bombs.length, 1);
  run(r, 0.5, [{ dx: 1 }, {}, {}, {}]);
  assert.ok(p.x > 2.4, `walked off (${p.x})`);
  run(r, 0.6, [{ dx: -1 }, {}, {}, {}]);
  assert.ok(p.x >= 2 - 1e-6, `stopped at the bomb (${p.x})`);
});

test('chain reaction: a blast sets off the bombs it reaches in the same step', () => {
  const r = bare();
  const p = r.players[0];
  p.bombs = 3;
  r.step([{ bomb: true }, {}, {}, {}]);
  run(r, 0.6, [{ dx: 1 }, {}, {}, {}]);
  r.players[0].prevBomb = false;
  r.step([{ bomb: true }, {}, {}, {}]);
  assert.equal(r.bombs.length, 2);
  const [a, b] = r.bombs;
  assert.ok(b.t > a.t + 0.4);
  let both = null;
  for (let i = 0; i < 400 && r.bombs.length; i++) {
    const ev = r.step(idle);
    const boom = ev.filter((e) => e.type === 'explode');
    if (boom.length) { both = boom.length; break; }
  }
  assert.equal(both, 2, 'both went off together');
});

test('a player in a blast is knocked out; a shield saves one hit', () => {
  const r = bare();
  r.players[1].x = 3; r.players[1].y = 1;
  r.players[2].x = 1; r.players[2].y = 3; r.players[2].shield = 1;
  r.players[0].range = 3;
  r.step([{ bomb: true }, {}, {}, {}]);
  run(r, 0.4, [{ dy: 0, dx: 0 }, {}, {}, {}]);
  // owner runs away along the top? both ways are occupied by others: move the owner far
  r.players[0].x = 6; r.players[0].y = 5;
  run(r, FUSE);
  assert.equal(r.players[1].alive, false, 'caught in the blast');
  assert.equal(r.players[2].alive, true, 'shield took the hit');
  assert.equal(r.players[2].shield, 0);
});

test('kick: a player with kick sends a bomb sliding until it hits something', () => {
  const r2 = bare();
  const q = r2.players[0];
  q.kick = true;
  r2.bombs.push({ id: 9, x: 3, y: 1, cx: 3, cy: 1, owner: 1, range: 2, t: 9, pass: new Set(), vx: 0, vy: 0 });
  run(r2, 1.2, [{ dx: 1 }, {}, {}, {}]);
  const b = r2.bombs[0];
  assert.ok(b.cx > 5, `the bomb slid along the row (now at ${b.cx})`);
});

test('sudden death closes the arena and always ends a round', () => {
  const r = new Round(four(), { seed: 5, arena: 1, suddenAt: 2 });
  run(r, 60);
  assert.ok(r.over, 'the round ended');
  assert.ok(r.time < 2 + SPIRAL.length * 0.22 + 2);
});

test('the same seed plays the same round', () => {
  const play = () => {
    const r = new Round(four(), { seed: 42, arena: 2 });
    const bots = r.players.map((p, i) => new Bot(r, i, 'normal', 42));
    while (!r.over) r.step(bots.map((b) => b.input()));
    return `${r.winner} ${r.time.toFixed(3)} ${r.players.map((p) => p.kills).join(',')}`;
  };
  assert.equal(play(), play());
});

test('danger map: a bomb about to blow marks its whole cross', () => {
  const r = bare();
  r.bombs.push({ id: 1, x: 5, y: 5, cx: 5, cy: 5, owner: 1, range: 2, t: 1, pass: new Set(), vx: 0, vy: 0 });
  const d = dangerMap(r);
  for (const [x, y] of [[5, 5], [7, 5], [3, 5], [5, 3], [5, 7]]) assert.ok(Math.abs(d.start[y * W + x] - 1) < 1e-6, `${x},${y}`);
  assert.equal(d.start[5 * W + 8], Infinity);
});

test('blast preview: the squares shown in danger are exactly the ones the bomb burns (crates stop it)', () => {
  const r = bare();
  r.grid[5 * W + 7] = CRATE;                       // stops the blast going right, and is not marked itself
  r.bombs.push({ id: 1, x: 5, y: 5, cx: 5, cy: 5, owner: 1, range: 3, t: 0.2, pass: new Set(), vx: 0, vy: 0 });
  const d = dangerMap(r);
  const shown = new Set();
  for (let k = 0; k < W * H; k++) if (d.start[k] !== Infinity) shown.add(`${k % W},${(k / W) | 0}`);
  let burnt = null;
  for (let i = 0; i < 40 && !burnt; i++) for (const e of r.step(idle)) if (e.type === 'explode') burnt = e.cells;
  assert.ok(burnt, 'the bomb went off');
  const hit = new Set(burnt.filter(([x, y]) => !(x === 7 && y === 5)).map(([x, y]) => `${x},${y}`));
  assert.deepEqual([...shown].sort(), [...hit].sort());
  assert.ok(!shown.has('7,5') && !shown.has('8,5'), 'nothing past the crate');
});

for (const level of ['easy', 'normal', 'hard']) {
  test(`${level} bots: rounds end in time and nobody blows up in the opening seconds`, () => {
    let early = 0, total = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const r = new Round(four(), { seed, arena: seed % ARENAS.length });
      const bots = r.players.map((p, i) => new Bot(r, i, level, seed));
      while (!r.over && r.time < 200) {
        for (const e of r.step(bots.map((b) => b.input()))) if (e.type === 'death' && r.time < 6) early++;
      }
      assert.ok(r.over && r.time < 100, `seed ${seed}: ended at ${r.time.toFixed(1)} s`);
      total += r.time;
    }
    assert.equal(early, 0, 'no knock-outs in the first 6 s');
    assert.ok(total / 12 < 90);
  });
}
