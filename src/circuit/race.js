// A session at the circuit: the grid, the lights, laps, sectors, track limits, contact and the order. No DOM, no clock:
// the page calls advance(seconds) and reads what happened from `news`.
import { Car, RATE, SPEC, touch } from './car.js';
import { Driver } from './driver.js';

export const FIELD = 12;
const DT = 1 / RATE, THINK = 8;                    // drivers decide 50 times a second
export const LEVELS = [{ id: 'club', name: 'Club', skill: [0.80, 0.875] }, { id: 'pro', name: 'Pro', skill: [0.865, 0.93] }, { id: 'elite', name: 'Elite', skill: [0.915, 0.972] }];
/** A small seeded generator, the same everywhere. */
export const dice = (seed) => { let a = seed >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

export class Race {
  /**
   * @param {import('./track.js').Track} track
   * @param {{mode?: 'race'|'trial', laps?: number, level?: number, seed?: number, start?: number, wet?: number, assists?: object, me?: number}} o
   * me: which livery is yours; start: your place on the grid, 1 at the front
   */
  constructor(track, { mode = 'race', laps = 3, level = 1, seed = 1, start = 8, wet = 0, assists = {}, me = 0, auto = false } = {}) {
    Object.assign(this, { track, mode, laps, level, wet, seed });
    track.wet = wet;
    const roll = dice(seed), n = mode === 'race' ? FIELD : 1, [lo, hi] = LEVELS[level].skill;
    const others = Array.from({ length: FIELD }, (_, i) => i).filter((i) => i !== me).map((i) => [roll(), i]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
    this.entries = [];
    for (let k = 0; k < n; k++) {
      const mine = mode !== 'race' || k === start - 1, team = mine ? me : others.pop();
      const s = track.lap - 14 - k * 8, side = k % 2 ? 1 : -1, car = new Car(track, { assists: mine ? assists : {} });
      if (mode === 'race') car.place(s, side * 3.0); else car.place(track.lap - 520, 0, 46);
      // quicker drivers start nearer the front, with a little luck
      const skill = hi - (hi - lo) * Math.min(1, Math.max(0, k / (FIELD - 1) + (roll() - 0.5) * 0.25));
      const driver = !mine || auto ? new Driver(car, mine ? 0.95 : skill, k + 1) : null;
      this.entries.push({ k, team, mine, car, driver, skill, lap: mode === 'race' ? -1 : -1, s: car.at.s, dist: 0, t0: 0, last: 0, best: 0, times: [], sector: 0, splits: [], bestSplits: null, off: 0, valid: true, warn: 0, penalty: 0, done: 0, place: k + 1, gap: 0 });
    }
    this.me = this.entries.find((e) => e.mine);
    this.cars = this.entries.map((e) => e.car);
    this.t = 0; this.clock = 0; this.acc = 0; this.tick = 0; this.news = [];
    this.phase = mode === 'race' ? 'grid' : 'live'; this.lights = 0; this.hold = 0.9 + roll() * 1.5;
    this.bestLap = 0; this.over = false;
    if (this.phase === 'live') for (const e of this.entries) if (e.driver) e.driver.go = true;
    this.order = [...this.entries];
    this.rank();
  }

  say(kind, more = {}) { this.news.push({ kind, ...more }); }

  /** Move the session on. Steps are fixed, whatever the picture rate. */
  advance(dt) {
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= DT) { this.acc -= DT; this.step(); }
  }

  step() {
    this.t += DT; this.tick++;
    if (this.phase === 'grid') {
      const n = Math.floor((this.t - 2.0) / 1.0) + 1;                       // five red lights, a second apart
      if (n > this.lights && n <= 5) { this.lights = n; this.say('light', { n }); }
      if (this.t > 6.0 + this.hold) { this.phase = 'live'; this.lights = 0; this.clock = 0; this.say('go'); for (const e of this.entries) { e.t0 = 0; if (e.driver) { e.driver.go = true; e.launch = 0.12 + (1 - e.skill) * 1.6 * dice(e.k + this.seed)(); } } }
    } else this.clock += DT;
    const think = this.tick % THINK === 0;
    for (const e of this.entries) {
      const c = e.car;
      if (e.driver && think) {
        if (this.phase === 'grid' || this.clock < (e.launch || 0)) { c.in.throttle = this.phase === 'grid' && this.lights > 2 ? 0.55 : 0.1; c.in.brake = 1; c.in.steer = 0; }
        else { e.driver.think(THINK * DT, this.cars); if (e.done) { c.in.throttle = Math.min(c.in.throttle, c.vx < 32 ? 0.5 : 0); } }
      }
      if (this.phase === 'grid') { c.vx = c.vy = c.r = 0; const g = c.in.throttle; c.rpm += ((1500 + g * 5200) - c.rpm) * 0.012; this.settle(c); continue; }
      if (this.tick % 40 === 0) c.draft = this.draft(c);
      c.step();
      const blow = c.walls();
      if (blow > 1.2) this.say('hit', { e, v: blow, wall: true });
      if (think) this.watch(e);
    }
    if (this.phase !== 'grid') for (let i = 0; i < this.cars.length; i++) for (let j = i + 1; j < this.cars.length; j++) {
      const v = touch(this.cars[i], this.cars[j]);
      if (v > 0.8) this.say('hit', { e: this.entries[i], o: this.entries[j], v });
    }
    if (think) this.rank();
  }

  /** On the grid only the springs move. */
  settle(c) { const vx = c.vx; c.in._g = c.in.throttle; const g = c.in.throttle, b = c.in.brake; c.in.throttle = 0; c.in.brake = 1; const x = c.x, y = c.y, yaw = c.yaw, rpm = c.rpm; c.step(); c.x = x; c.y = y; c.yaw = yaw; c.vx = vx; c.vy = c.r = 0; c.rpm = rpm; c.gear = 1; c.gas = g * 0.8; c.in.throttle = g; c.in.brake = b; for (const w of c.w) w.omega = 0; }

  draft(c) {
    let d = 0;
    for (const o of this.cars) {
      if (o === c || o.vx < 20) continue;
      const g = this.track.gap(c.at.s, o.at.s);
      if (g > 3 && g < 48 && Math.abs(o.at.d - c.at.d) < 1.9) d = Math.max(d, (1 - g / 48) * (1 - Math.abs(o.at.d - c.at.d) / 2.6));
    }
    return d;
  }

  /** Back on the road, rolling, tyres clean. */
  rescue(e) { const c = e.car, T = this.track, dmg = c.damage; c.place(c.at.s, T.rowAt(T.line, c.at.s) * 0.8, 14); c.damage = Math.min(dmg, 0.6); c.pull = 0; c.gear = 1; c.reverse = false; e.idle = 0; if (e.driver) { e.driver.back = 0; e.driver.offset = 0; } }

  /** Laps, sectors and track limits. */
  watch(e) {
    const T = this.track, s = e.car.at.s, was = e.s;
    if (was > T.lap * 0.85 && s < T.lap * 0.15) this.line(e, true);
    else if (was < T.lap * 0.15 && s > T.lap * 0.85) { e.lap--; }
    const third = Math.min(2, Math.floor(s / (T.lap / 3)));
    if (e.lap >= 0 && third === e.sector + 1) {
      e.sector = third; const t = this.clock - e.t0, i = third - 1; e.splits[i] = t;
      if (e.mine) this.say('sector', { i, t, delta: e.bestSplits ? t - e.bestSplits[i] : 0 });
    }
    e.s = s; e.dist = e.lap * T.lap + s;
    // a rival beached or facing the wrong way is put back once the road is clear
    if (e.driver && this.phase === 'live' && this.clock > 6) {
      const c = e.car, wrong = Math.cos(c.yaw) * c.at.tx + Math.sin(c.yaw) * c.at.ty < -0.3;
      e.idle = c.vx < 3 || wrong ? (e.idle || 0) + THINK * DT : 0;
      if (e.idle > 3.5 && this.cars.every((o) => o === c || Math.abs(T.gap(s, o.at.s)) > 18)) this.rescue(e);
    }
    const out = e.car.w.every((w) => Math.abs(w.at.d) > T.half + 1.45);
    if (out) { e.off += THINK * DT; if (e.off > 0.25 && !e.flag) { e.flag = true; if (e.lap >= 0) e.valid = false; if (e.mine && e.lap >= 0) { e.warn++; const slowed = e.car.hit > 2 || e.car.vx < 22; if (this.mode === 'race' && e.warn > 3 && !slowed) { e.penalty += 5; this.say('penalty', { s: 5 }); } else this.say('limits', { n: e.warn }); } } }
    else if (e.car.w.every((w) => w.kind < 2)) { e.off = 0; e.flag = false; }
  }

  line(e) {
    const t = this.clock - e.t0;
    e.lap++;
    if (e.lap > 0) {
      e.last = t; e.times.push(t); e.splits[2] = t;
      const best = e.valid && (!e.best || t < e.best);
      if (best) { e.best = t; e.bestSplits = [...e.splits]; }
      const quickest = e.valid && (!this.bestLap || t < this.bestLap);
      if (quickest) this.bestLap = t;
      if (e.mine) this.say('lap', { n: e.lap, t, best, quickest, valid: e.valid });
      if (this.mode === 'race' && !e.done && (e.lap >= this.laps || this.flag)) {
        e.done = this.clock + e.penalty; this.flag = true; if (e.mine) { this.over = true; this.say('finish', {}); }
      }
    }
    if (this.mode === 'race' && !this.flag && e.lap === this.laps - 1 && e.place === 1) this.say('last');
    e.t0 = this.clock; e.valid = true; e.sector = 0; e.splits = [];
  }

  rank() {
    const key = (e) => (e.done ? 1e9 - e.done : e.dist);
    this.order.sort((a, b) => key(b) - key(a));
    const lead = this.order[0];
    this.order.forEach((e, i) => { e.place = i + 1; const ahead = this.order[i - 1]; e.gap = ahead ? (ahead.done && e.done ? e.done - ahead.done : (ahead.dist - e.dist) / Math.max(12, e.car.vx)) : 0; e.behind = e === lead ? 0 : (lead.dist - e.dist) / Math.max(12, e.car.vx); });
  }

  /** The finishing order. Anyone still running is placed by distance and given the time their pace so far would bring. */
  results() { this.rank(); const whole = this.laps * this.track.lap; let last = 0; const time = (e) => { const t = e.done || (this.mode === 'race' && this.clock > 0 ? this.clock + e.penalty + Math.max(0, whole - e.dist) / Math.min(48, Math.max(30, e.dist / this.clock)) : 0); last = Math.max(last, t); return last; }; return this.order.map((e, i) => ({ place: i + 1, team: e.team, mine: e.mine, time: time(e), running: !e.done, best: e.best, laps: Math.max(0, e.lap), penalty: e.penalty })); }
}
export { SPEC };
