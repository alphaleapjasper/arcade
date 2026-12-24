// Quick match for one game. Players wait in a queue; once enough are in (and the game's short
// wait for more has passed) they are handed one room code each and their seats, and the room is
// set up for them. Also counts who is waiting and playing, for the "N playing now" line.
//
// Runs anywhere: the host passes in a clock, timers and a way to set up rooms (a Cloudflare
// Durable Object in production, plain Node in tests and local play). Sockets are objects with
// send(obj), close() and a `meta` slot.
import { GAMES } from './games.js';
import { cleanName } from './names.js';

export class Lobby {
  /** host: {now(), every(fn, ms), stop(h), newCode(), newToken(), random(), setupRoom(code, cfg) -> Promise<bool>} */
  constructor(game, host) {
    this.game = game;
    this.g = GAMES[game];
    this.host = host;
    this.queue = [];                 // [{sock, name, look, since}]
    this.playing = new Map();        // room code -> {n, until}
    this.timer = null;
    this.matched = 0;                // matches made (tests, logs)
  }

  // ------------------------------------------------------------ sockets
  join(sock, q = {}) {
    if (!this.g) { sock.send({ t: 'err', e: 'game' }); sock.close(); return; }
    if (q.ip && this.queue.filter((e) => e.ip === q.ip).length >= 3) { sock.send({ t: 'err', e: 'busy' }); sock.close(); return; }
    const look = Number.isInteger(+q.look) ? Math.max(0, Math.min(this.g.looks - 1, +q.look)) : 0;
    const entry = { sock, ip: q.ip || '', name: cleanName(q.name, this.host.random), look, since: this.host.now() };
    sock.meta = { entry };
    this.queue.push(entry);
    if (!this.timer) this.timer = this.host.every(() => this.tick(), 500);
    this.tick();
    this.announce();
  }

  leave(sock) {
    if (sock.meta) sock.meta.gone = true;
    const i = this.queue.findIndex((e) => e.sock === sock);
    if (i < 0) return;
    this.queue.splice(i, 1);
    this.announce();
  }

  message(sock, m) {
    if (m && m.t === 'ping') sock.send({ t: 'pong', c: m.c, s: this.host.now() });
  }

  announce() {
    const msg = { t: 'q', waiting: this.queue.length, playing: this.playingNow() };
    for (const e of this.queue) e.sock.send(msg);
  }

  // ------------------------------------------------------------ matching
  tick() {
    const now = this.host.now();
    const { min, max, wait } = this.g;
    while (this.queue.length >= min) {
      // hold the match open for `wait` ms after the min-th player arrived, unless it is full
      const ready = this.queue.length >= max || now - this.queue[min - 1].since >= wait;
      if (!ready) break;
      this.launch(this.queue.splice(0, max));
    }
    if (!this.queue.length && this.timer) { this.host.stop(this.timer); this.timer = null; }
  }

  async launch(group) {
    const code = this.host.newCode();
    const players = group.map((e, seat) => ({ seat, name: e.name, look: e.look, token: this.host.newToken() }));
    const seed = (this.host.random() * 2 ** 31) | 0;
    let ok = false;
    try { ok = await this.host.setupRoom(code, { game: this.game, quick: true, seed, players }); } catch { ok = false; }
    if (!ok) {                       // try again shortly with the same players, first in line
      this.queue.unshift(...group.filter((e) => e.sock.meta && !e.sock.meta.gone));
      return;
    }
    this.matched++;
    this.playing.set(code, { n: group.length, until: this.host.now() + 20 * 60e3 });
    group.forEach((e, seat) => {
      e.sock.send({ t: 'match', code, seat, token: players[seat].token });
      e.sock.close();
    });
    this.announce();
  }

  // ------------------------------------------------------------ counts (HTTP from rooms and /stats)
  live(code, n) { this.playing.set(code, { n, until: this.host.now() + 20 * 60e3 }); }
  ended(code) { this.playing.delete(code); }
  playingNow() {
    const now = this.host.now();
    let n = 0;
    for (const [code, p] of this.playing) { if (p.until < now) this.playing.delete(code); else n += p.n; }
    return n;
  }
  stats() { return { waiting: this.queue.length, playing: this.playingNow() }; }
}
