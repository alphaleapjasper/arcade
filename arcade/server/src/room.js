// One online match: a quick-match room (seats handed out by the lobby) or a friend room (a code
// anyone with the link can join until the host starts).
//
// Lockstep games (Fuse, Glowguard): the room runs a 60 Hz tick clock. Every input a player sends
// is stamped with the next tick, and about 30 times a second the room tells everyone "you may now
// simulate up to tick N, and here are the inputs for it". Every client runs the same seeded rules
// with the same inputs, so they all see the same game. The room never waits for a slow player: a
// tab that falls behind (or comes back from the background) replays the ticks it missed.
//
// Feed games (Skyline Rush, Pulse, Charge): the room gives everyone the same seed and start time,
// relays progress (position, score) between players and collects the results.
//
// Messages are small JSON objects; the protocol is listed in server/README.md.
import { GAMES, EMOTES, TICK_MS } from './games.js';
import { cleanName, BOT_NAMES } from './names.js';

export const GRACE = 15000;          // ms a dropped player keeps their seat
const IDLE = 30000;                  // ms with nobody connected before the room shuts
const QUICK_WAIT = 8000;             // ms a quick room waits for everyone to arrive
const BETWEEN = 2800;                // ms between a round ending and the next count-in
const COUNT_IN = 3000;               // ms of 3-2-1 before tick 0

const validK = (k) => (Number.isInteger(k) && k >= 0 && k < 65536)
  || (Array.isArray(k) && k.length <= 8 && k.every((v) => Number.isInteger(v) && Math.abs(v) < 65536));

export class Room {
  /** host: {now(), every(fn, ms), stop(h), newToken(), random(), notify(game, what, body)} */
  constructor(code, host) {
    this.code = code;
    this.host = host;
    this.cfg = null;
    this.phase = 'none';             // none, wait, count, play, between, over, closed
    this.seats = [];
    this.desyncs = 0;
  }

  // ------------------------------------------------------------ setup
  /** cfg: {game, quick, seed, players?: [{seat, name, look, token}]}. False if the code is taken. */
  setup(cfg) {
    if (this.phase !== 'none' && this.phase !== 'closed') return false;
    const g = GAMES[cfg.game];
    if (!g) return false;
    this.g = g;
    this.cfg = { game: cfg.game, quick: !!cfg.quick };
    this.seed = cfg.seed >>> 0;
    this.seats = [];
    for (const p of cfg.players || []) this.addSeat({ name: p.name, look: p.look, token: p.token });
    this.phase = 'wait';
    this.created = this.host.now();
    this.lastOn = this.created;
    this.r = 0;
    this.wins = [];
    this.results = [];
    this.n = -1;
    this.log = [];
    this.pending = [];
    this.hashes = new Map();
    this.nextAt = 0;
    this.timer = this.host.every(() => this.tick(), 33);
    return true;
  }

  addSeat({ name, look, token, bot = false }) {
    const taken = new Set(this.seats.map((s) => s.look));
    let lk = Number.isInteger(+look) ? Math.max(0, Math.min(this.g.looks - 1, +look)) : 0;
    if (taken.has(lk)) lk = [...Array(this.g.looks).keys()].find((i) => !taken.has(i)) ?? lk;
    const s = {
      seat: this.seats.length, name: bot ? BOT_NAMES[this.seats.length % BOT_NAMES.length] : cleanName(name, this.host.random),
      look: lk, token: token || this.host.newToken(), sock: null, on: false, bot, goneAt: 0, again: false, left: false,
    };
    this.seats.push(s);
    return s;
  }

  humans() { return this.seats.filter((s) => !s.bot); }
  hostSeat() { const h = this.seats.find((s) => !s.bot && s.on); return h ? h.seat : -1; }
  players() {
    return this.seats.map(({ seat, name, look, bot, on, again, left }) => ({ seat, name, look, bot, on, again, left }));
  }
  info() {
    return { code: this.code, game: this.cfg.game, quick: this.cfg.quick, mode: this.g.mode, host: this.hostSeat(),
      phase: this.phase, r: this.r, wins: this.wins, target: this.g.target, max: this.g.max, players: this.players() };
  }

  broadcast(msg, except = null) {
    for (const s of this.seats) if (s.sock && s.sock !== except) s.sock.send(msg);
  }
  sendPlayers() { this.broadcast({ t: 'players', host: this.hostSeat(), players: this.players() }); }

  // ------------------------------------------------------------ sockets
  connect(sock, q = {}) {
    sock.meta = { seat: -1, tokens: 40, last: this.host.now(), drops: 0, emoT: 0 };
    if (this.phase === 'none' || this.phase === 'closed') { sock.send({ t: 'err', e: 'gone' }); sock.close(); return; }
    let s = q.token ? this.seats.find((x) => x.token === q.token && !x.bot) : null;
    if (!s) {
      if (this.cfg.quick) { sock.send({ t: 'err', e: 'gone' }); sock.close(); return; }
      if (this.phase !== 'wait') { sock.send({ t: 'err', e: 'started' }); sock.close(); return; }
      if (this.seats.length >= this.g.max) { sock.send({ t: 'err', e: 'full' }); sock.close(); return; }
      s = this.addSeat({ name: q.name, look: q.look });
    }
    if (s.sock) { const old = s.sock; s.sock = null; old.meta.seat = -1; old.close(); }
    s.sock = sock;
    s.on = true;
    s.goneAt = 0;
    s.left = false;
    sock.meta.seat = s.seat;
    sock.send({ t: 'room', seat: s.seat, token: s.token, seed: this.seed, ...this.info() });
    if (this.phase === 'count' || this.phase === 'play') sock.send(this.roundMsg(true));
    if (this.phase === 'over') sock.send({ t: 'over', wins: this.wins, res: this.results });
    this.sendPlayers();
    if (this.cfg.quick && this.phase === 'wait' && this.humans().every((h) => h.on)) this.start();
  }

  disconnect(sock) {
    const s = this.seats[sock.meta?.seat];
    if (!s || s.sock !== sock) return;
    s.sock = null;
    s.on = false;
    s.goneAt = this.host.now();
    if (this.phase === 'wait' && !this.cfg.quick) {
      // nobody has played yet: just free the seat (seats are renumbered so they stay 0..n-1)
      this.seats.splice(s.seat, 1);
      this.seats.forEach((x, i) => { x.seat = i; if (x.sock) x.sock.meta.seat = i; });
    } else if (this.g.mode === 'lockstep' && (this.phase === 'count' || this.phase === 'play')) {
      this.stamp(s.seat, 0);         // stop walking while they're gone
    }
    this.sendPlayers();
  }

  message(sock, m) {
    const meta = sock.meta;
    const s = this.seats[meta?.seat];
    if (!s || s.sock !== sock || !m || typeof m.t !== 'string') return;
    // rate limit: 30 messages a second, bursts of 40; a flood closes the socket
    const now = this.host.now();
    meta.tokens = Math.min(40, meta.tokens + (now - meta.last) * 0.03);
    meta.last = now;
    if (meta.tokens < 1) { if (++meta.drops > 300) sock.close(); return; }
    meta.tokens--;
    switch (m.t) {
      case 'ping': sock.send({ t: 'pong', c: m.c, s: now }); break;
      case 'in':
        if (this.g.mode !== 'lockstep' || s.bot || m.r !== this.r || !(this.phase === 'count' || this.phase === 'play') || !validK(m.k)) break;
        this.stamp(s.seat, m.k);
        break;
      case 'h': this.hash(s.seat, m); break;
      case 'end': this.roundEnd(m); break;
      case 'p': {
        if (this.g.mode !== 'feed' || m.r !== this.r) break;
        const d = JSON.stringify(m.d ?? null);
        if (d.length > 240) break;
        this.broadcast({ t: 'p', s: s.seat, d: m.d }, sock);
        break;
      }
      case 'res': {
        if (this.g.mode !== 'feed' || m.r !== this.r || this.phase === 'over' || this.results[s.seat] != null) break;
        if (JSON.stringify(m.d ?? null).length > 240) break;
        this.results[s.seat] = m.d ?? {};
        this.broadcast({ t: 'res', s: s.seat, d: m.d });
        this.checkFeedOver();
        break;
      }
      case 'emo':
        if (!Number.isInteger(m.e) || m.e < 0 || m.e >= EMOTES.length || now - meta.emoT < 1000) break;
        meta.emoT = now;
        this.broadcast({ t: 'emo', s: s.seat, e: m.e });
        break;
      case 'start':
        if (!this.cfg.quick && this.phase === 'wait' && s.seat === this.hostSeat() && this.humans().filter((h) => h.on).length >= 2) this.start();
        break;
      case 'again':
        if (this.phase !== 'over') break;
        s.again = true;
        this.sendPlayers();
        if (this.humans().filter((h) => h.on).every((h) => h.again)) this.start();
        break;
      case 'leave':
        this.disconnect(sock);
        s.goneAt = now - GRACE;      // no grace: a bot takes over at the next tick
        sock.close();
        break;
    }
  }

  // ------------------------------------------------------------ match flow
  start() {
    if (this.g.bots) while (this.seats.length < this.g.max) this.addSeat({ bot: true });
    for (const s of this.seats) s.again = false;
    if (this.phase === 'over') this.seed = (this.host.random() * 2 ** 31) >>> 0;
    this.wins = this.seats.map(() => 0);
    this.r = 0;
    this.host.notify(this.cfg.game, 'live', { code: this.code, n: this.humans().length });
    this.beginRound();
  }

  roundSeed() { return (this.seed + Math.imul(this.r, 0x9e3779b1)) >>> 0; }

  roundMsg(withLog = false) {
    const now = this.host.now();
    return { t: 'round', r: this.r, seed: this.roundSeed(), in: Math.max(0, this.roundStart - now), at: this.roundStart,
      bots: this.seats.filter((s) => s.bot).map((s) => s.seat), players: this.players(), wins: this.wins,
      ...(withLog ? { log: this.log, n: this.n } : {}) };
  }

  beginRound() {
    this.r++;
    this.phase = 'count';
    this.roundStart = this.host.now() + COUNT_IN;
    this.n = -1;
    this.log = [];
    this.pending = [];
    this.hashes.clear();
    this.results = [];
    this.ended = false;
    this.broadcast(this.roundMsg());
  }

  /** Give an input the next tick nobody has simulated yet. */
  stamp(seat, k) {
    const e = [this.n + 1, seat, k];
    this.pending.push(e);
    this.log.push(e);
  }

  roundEnd(m) {
    // lockstep: every client finds the same winner; the first report counts
    if (this.g.mode !== 'lockstep' || this.phase !== 'play' || m.r !== this.r || this.ended) return;
    const w = Number.isInteger(m.w) && m.w >= -1 && m.w < this.seats.length ? m.w : -1;
    this.ended = true;
    if (w >= 0) this.wins[w]++;
    // co-op: one round is the whole match, won or lost together
    if (this.g.coop || Math.max(0, ...this.wins) >= this.g.target) this.finish();
    else { this.phase = 'between'; this.nextAt = this.host.now() + BETWEEN; }
  }

  checkFeedOver() {
    const want = this.humans().filter((h) => !h.left);
    if (want.every((h) => this.results[h.seat] != null)) this.finish();
  }

  finish() {
    this.phase = 'over';
    this.broadcast({ t: 'over', wins: this.wins, res: this.results });
    this.host.notify(this.cfg.game, 'ended', { code: this.code });
  }

  hash(seat, m) {
    if (!Number.isInteger(m.n) || m.r !== this.r) return;
    const key = m.n;
    let h = this.hashes.get(key);
    if (!h) { h = new Map(); this.hashes.set(key, h); if (this.hashes.size > 20) this.hashes.delete(this.hashes.keys().next().value); }
    h.set(seat, m.h);
    if (new Set(h.values()).size > 1 && !h.flagged) {
      h.flagged = true;
      this.desyncs++;
      this.broadcast({ t: 'desync', r: this.r, n: m.n });
    }
  }

  // ------------------------------------------------------------ clock
  tick() {
    const now = this.host.now();
    const anyOn = this.seats.some((s) => s.on);
    if (anyOn) this.lastOn = now;
    else if (now - this.lastOn > IDLE) { this.close(); return; }

    if (this.phase === 'wait' && this.cfg.quick && now - this.created > QUICK_WAIT) {
      const on = this.humans().filter((h) => h.on).length;
      if (on >= 2 || (on >= 1 && this.g.bots)) {
        // whoever never arrived is out (a bot takes the seat in games with bots)
        for (const h of this.humans()) if (!h.on) { if (this.g.bots) h.bot = true; else h.left = true; }
        this.start();
      } else { this.broadcast({ t: 'err', e: 'alone' }); this.close(); return; }
    }

    // dropped players: after the grace period a bot takes over (or they forfeit)
    if (this.phase === 'count' || this.phase === 'play' || this.phase === 'between') {
      for (const s of this.seats) {
        if (s.bot || s.on || s.left || !s.goneAt || now - s.goneAt < GRACE) continue;
        if (this.g.bots) { s.bot = true; if (this.phase !== 'between') this.stamp(s.seat, 'bot'); }
        else { s.left = true; if (this.g.mode === 'feed') this.checkFeedOver(); }
        this.sendPlayers();
      }
      if (!this.humans().some((h) => h.on || (h.goneAt && now - h.goneAt < GRACE))) { this.close(); return; }
    }

    if (this.phase === 'between' && now >= this.nextAt) this.beginRound();
    if (this.phase === 'count' && now >= this.roundStart) this.phase = 'play';
    if (this.g.mode === 'lockstep' && (this.phase === 'count' || this.phase === 'play')) {
      const n = Math.floor((now - this.roundStart) / TICK_MS);
      if (n > this.n) {
        this.n = n;
        this.broadcast({ t: 'tk', r: this.r, n, i: this.pending });
        this.pending = [];
      }
    }
  }

  close() {
    if (this.timer) this.host.stop(this.timer);
    this.timer = null;
    if (this.phase !== 'over' && this.phase !== 'none' && this.phase !== 'closed' && this.cfg) this.host.notify(this.cfg.game, 'ended', { code: this.code });
    this.phase = 'closed';
    for (const s of this.seats) if (s.sock) { const k = s.sock; s.sock = null; k.close(); }
  }
}
