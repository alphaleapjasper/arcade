// Fuse, rebuilt: your round (../fuse/rules.js) exactly as it was, and two things more. No drawing, no DOM,
// no engine maths, so the same inputs give the same round on every machine.
//   Throw: press the bomb button again while standing on your own bomb, and it goes over whatever is ahead.
//   A move each, charged by crates, items and knock-outs, taken from their characters:
//     Blip blinks through walls. Ember sets off every bomb Ember owns, bigger. Moss grows a thicket.
//     Pip springs away over anything and leaves a bomb behind.
import { CRATE, DIRS, EMPTY, FLAME, FUSE, H, Round, STEP, W } from '../fuse/rules.js';

export { ARENAS, CRATE, DIRS, EMPTY, FLAME, FUSE, H, ITEMS, SPIRAL, STEP, SUDDEN_AT, W, WALL } from '../fuse/rules.js';
export const FULL = 6, AIR = 0.36, REACH = 3, CAST = ['blip', 'ember', 'moss', 'pip'];
export const MOVES = { blip: { name: 'Blink', text: 'Blip slips through walls to the third cell ahead.' }, ember: { name: 'Flare', text: 'Ember sets off all of Ember\'s bombs at once, two cells wider, and the fire doesn\'t hurt.' }, moss: { name: 'Thicket', text: 'Moss grows a hedge across the way ahead.' }, pip: { name: 'Spring', text: 'Pip bounds away over anything and leaves a bomb behind.' } };
const EARN = { crate: 1, item: 0.5, ko: 4, second: 0.05 };

export class Bout extends Round {
  /** players[i].kind is one of CAST. opts.moves: false plays the original game. */
  constructor(players, opts = {}) { super(players, opts); this.moves = opts.moves !== false; this.hedges = new Set(); this.more = []; for (const p of this.players) Object.assign(p, { charge: 0, hop: null, prevPower: false, prevDown: false, thrown: 0 }); }

  say(type, data) { this.more.push({ type, ...data }); }
  earn(p, n) { if (p?.alive && this.moves) { const was = p.charge; p.charge = Math.min(FULL, p.charge + n); if (was < FULL && p.charge >= FULL) this.say('ready', { player: p.index }); } }
  inside(x, y) { return x > 0 && y > 0 && x < W - 1 && y < H - 1; }
  free(x, y) { return this.inside(x, y) && this.at(x, y) === EMPTY && !this.bombAt(x, y); }

  /** inputs[i]: {dx, dy, bomb, power} */
  step(inputs) {
    this.more.length = 0; if (this.over) { this.events.length = 0; return this.events; }
    if (this.moves) for (const p of this.players) {
      if (!p.alive) continue; const i = inputs[p.index] || {}; if (p.hop) { p.hop.t += STEP; if (p.hop.t >= p.hop.for) p.hop = null; } this.earn(p, EARN.second * STEP);
      if (i.dx || i.dy) p.face = i.dx ? [i.dx, 0] : [0, i.dy]; if (i.bomb && !p.prevDown) this.toss(p); p.prevDown = !!i.bomb; if (i.power && !p.prevPower && p.charge >= FULL && this.power(p)) { p.charge = 0; } p.prevPower = !!i.power;
    }
    for (const b of this.bombs) if (b.air > 0) b.air = Math.max(0, b.air - STEP);
    const before = this.players.map((p) => p.kills); super.step(inputs);
    if (this.moves) { for (const e of this.events) { if (e.type === 'crate') { const k = e.y * W + e.x, o = this.flameOwner[k]; e.hedge = this.hedges.delete(k); if (e.hedge && e.item) { this.items[k] = null; e.item = null; } if (o >= 0 && !e.hedge) this.earn(this.players[o], EARN.crate); } if (e.type === 'pickup') this.earn(this.players[e.player], EARN.item); if (e.type === 'drop') this.hedges.delete(e.y * W + e.x); } this.players.forEach((p, i) => { if (p.kills > before[i]) this.earn(p, EARN.ko * (p.kills - before[i])); }); }
    this.events.push(...this.more); return this.events;
  }

  /** Throw the bomb underfoot: it lands on the third cell ahead, or the nearest open one past that, else short. */
  toss(p) {
    const [x, y] = this.cellOf(p), b = this.bombAt(x, y); if (!b || b.owner !== p.index || b.air > 0 || b.vx || b.vy || FUSE - b.t < 0.10) return false; const [dx, dy] = p.face; let to = null;
    for (const k of [REACH, REACH + 1, REACH + 2, REACH - 1, 1]) if (this.free(x + dx * k, y + dy * k) && !this.players.some((q) => q.alive && Math.round(q.x) === x + dx * k && Math.round(q.y) === y + dy * k)) { to = k; break; } if (!to) return false;
    const tx = x + dx * to, ty = y + dy * to; Object.assign(b, { x: tx, y: ty, cx: tx, cy: ty, air: AIR, from: [x, y], t: Math.max(b.t, AIR + 0.35) }); b.pass.clear(); p.thrown++; this.say('throw', { bomb: b, player: p.index, from: [x, y], to: [tx, ty] }); return true;
  }

  power(p) { const f = this[`${p.kind}Move`]; const done = f ? f.call(this, p) : false; if (done) this.say('power', { player: p.index, kind: p.kind, ...done }); return done; }
  leap(p, x, y, time) { const from = [p.x, p.y]; p.x = x; p.y = y; p.invuln = Math.max(p.invuln, time + 0.12); p.hop = { from, to: [x, y], t: 0, for: time }; for (const b of this.bombs) b.pass.delete(p.index); return { from, to: [x, y] }; }
  safe(x, y) { return this.free(x, y) && this.flames[y * W + x] <= 0; }

  blipMove(p) { const [x, y] = this.cellOf(p), [dx, dy] = p.face; for (const k of [3, 4, 2]) if (this.safe(x + dx * k, y + dy * k)) return this.leap(p, x + dx * k, y + dy * k, 0.16); return false; }
  emberMove(p) { const mine = this.bombs.filter((b) => b.owner === p.index && !(b.air > 0)); if (!mine.length) return false; for (const b of mine) { b.range += 2; b.t = 0; } p.invuln = Math.max(p.invuln, FLAME + 0.25); return { bombs: mine.length }; }
  mossMove(p) { const [x, y] = this.cellOf(p), [dx, dy] = p.face, put = []; for (const s of [0, 1, -1]) { const cx = x + dx * 2 - dy * s, cy = y + dy * 2 + dx * s, k = cy * W + cx; if (this.safe(cx, cy) && !this.items[k] && !this.players.some((q) => q.alive && Math.abs(q.x - cx) < 0.9 && Math.abs(q.y - cy) < 0.9)) { this.grid[k] = CRATE; this.hedges.add(k); put.push([cx, cy]); } } return put.length ? { cells: put } : false; }
  pipMove(p) { const [x, y] = this.cellOf(p), [dx, dy] = p.face; let to = null; for (const k of [2, 3, 4]) if (this.safe(x + dx * k, y + dy * k)) { to = k; break; } if (!to) return false; let left = null; if (this.free(x, y)) { const late = this.time >= this.suddenAt; left = { id: ++this.bombSeq || (this.bombSeq = 1), x, y, cx: x, cy: y, owner: p.index, range: late ? Math.max(p.range, 4) : p.range, t: 1.5, pass: new Set(this.players.filter((q) => q.alive && q !== p && Math.abs(q.x - x) < 0.98 && Math.abs(q.y - y) < 0.98).map((q) => q.index)), vx: 0, vy: 0 }; this.bombs.push(left); } return { ...this.leap(p, x + dx * to, y + dy * to, 0.34), bomb: left }; }
}
void DIRS;
