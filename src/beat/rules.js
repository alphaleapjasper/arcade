// Pulse, rebuilt: your judge (../pulse/judge.js) decides every note exactly as before, so scores and bests
// carry over. Around it, a show. No drawing, no audio, no clock: song time is always passed in.
//   The Drop: clean hits charge it; let it go when the song is loudest and every hit pays a bonus.
//   Volume: each clean bar turns the city up a step, a miss turns it down two; the Drop pays by it.
//   Static: dead rings that ride in empty lanes. Leave them alone.
import { Judge } from '../pulse/judge.js';

export { WINDOWS, FEVER_AT } from '../pulse/judge.js';
export const FULL = 32, DROP_BEATS = 16, LOUDEST = 8, STATIC_WINDOW = 0.10, STATIC_CLEAR = 0.42;
export const STATIC_COUNT = { easy: 0, normal: 9, hard: 18 };
const PAY = { perfect: 1000, great: 500, good: 0 }, CHARGE = { perfect: 1, great: 0.5, good: 0 }, STATIC_LIFE = -8;

/** Places for dead rings: on the beat, in a lane with nothing near, well spread. The same for everyone. */
export function layStatic(chart, diff) {
  const want = STATIC_COUNT[diff] || 0, notes = chart.charts[diff], out = []; if (!want) return out;
  const free = (t, lane) => notes.every(([nt, nl, len]) => nl !== lane || t < nt - STATIC_CLEAR || t > nt + len + STATIC_CLEAR), near = (t) => notes.some(([nt]) => Math.abs(nt - t) < chart.period * 1.1);
  let h = [...chart.id].reduce((a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261); const roll = () => { h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; h = (h + 0x9e3779b9) >>> 0; return (h >>> 8) / 16777216; };
  const from = 12, to = chart.duration - 6, slot = (to - from) / want;
  for (let i = 0; i < want; i++) { const spots = []; for (let b = Math.ceil((from + slot * i - chart.offset) / chart.period); chart.offset + b * chart.period < from + slot * (i + 1); b++) { const t = chart.offset + b * chart.period; if (!near(t)) continue; for (let l = 0; l < 4; l++) if (free(t, l)) spots.push([t, l]); } if (spots.length) out.push(spots[Math.floor(roll() * spots.length)]); }
  return out;
}

export class Show {
  /** @param {object} chart a Pulse chart  @param {string} diff  @param {number} lag seconds the decoder shifted the song */
  constructor(chart, diff, lag = 0) {
    Object.assign(this, { chart, diff, lag, events: [], charge: 0, volume: 0, bonus: 0, best: 0, drops: 0, drop: null, zaps: 0, spared: 0, bars: 0 });
    this.judge = new Judge(chart.charts[diff].map(([t, l, len]) => [t + lag, l, len]), diff, { onJudge: (n, kind, part, dt) => this.hit(n, kind, part, dt), onFever: (on) => this.events.push({ type: 'fever', on }), onFail: () => this.events.push({ type: 'fail' }) });
    this.static = layStatic(chart, diff).map(([t, lane], i) => ({ i, t: t + lag, lane, state: null })); const at = new Map(); for (const n of this.judge.notes) at.set(n.t, [...(at.get(n.t) || []), n]); for (const n of this.judge.notes) n.chord = at.get(n.t).length > 1 ? at.get(n.t).map((m) => m.lane) : null;
    this.bar = { n: 0, clean: true, hits: 0 }; this.last = this.judge.notes.reduce((m, n) => Math.max(m, n.t + n.len), 0); this.now = -Infinity;
  }

  get notes() { return this.judge.notes; }
  get score() { return this.judge.score; }
  get total() { return this.judge.score + Math.round(this.bonus); }
  get ready() { return this.charge >= FULL && !this.drop; }
  /** How loud the song is at t, 0..1, from the chart. */
  energy(t) { const e = this.chart.energy, f = (t - this.lag - this.chart.offset) / this.chart.period, i = Math.max(0, Math.min(e.length - 1, Math.floor(f))); return e[i] || 0; }
  beat(t) { return (t - this.lag - this.chart.offset) / this.chart.period; }

  hit(note, kind, part, dt) {
    if (kind === 'miss') { this.bar.clean = false; if (this.volume) this.volume = Math.max(0, this.volume - 2); }
    else { this.bar.hits++; if (kind === 'good') this.bar.clean = false; if (this.drop) { const pay = PAY[kind] * this.rate; this.bonus += pay; this.drop.paid += pay; } else this.charge = Math.min(FULL, this.charge + CHARGE[kind]); }
    this.events.push({ type: 'judge', note, kind, part, dt });
  }

  press(lane, t) {
    const n = this.judge.byLane[lane].find((q) => !q.head && Math.abs(q.t - t) <= 0.12), dead = !n && this.static.find((s) => !s.state && s.lane === lane && Math.abs(s.t - t) <= STATIC_WINDOW);
    if (!dead) return this.judge.press(lane, t);
    const j = this.judge, before = j.hp; dead.state = 'zapped'; this.zaps++; this.bar.clean = false; this.volume = Math.max(0, this.volume - 2); this.charge = Math.max(0, this.charge - FULL / 4); j.combo = 0; if (j.fever) { j.fever = false; j.events.onFever?.(false); } if (this.diff !== 'easy') { j.hp = Math.max(0, j.hp + STATIC_LIFE); if (!j.failed && j.hp <= 0 && before > 0) { j.failed = true; j.events.onFail?.(); } } this.events.push({ type: 'zap', lane, dead }); return null;
  }
  release(lane, t) { return this.judge.release(lane, t); }

  /** Let the Drop go. It starts now and runs for four bars. */
  letGo(t) { if (!this.ready || this.judge.failed) return false; this.charge = 0; this.drops++; this.rate = (0.5 + this.energy(t)) * (0.5 + this.volume / LOUDEST); this.drop = { from: t, to: t + DROP_BEATS * this.chart.period, paid: 0 }; this.events.push({ type: 'drop', on: true, rate: this.rate }); return true; }

  update(t) {
    this.now = t; const b = Math.floor((this.beat(t) - this.chart.downbeat) / 4); if (b !== this.bar.n) { if (this.bar.hits > 1 && this.bar.clean) { this.bars++; const up = this.volume < LOUDEST; this.volume = Math.min(LOUDEST, this.volume + 1); this.events.push({ type: 'bar', volume: this.volume, up }); } this.bar = { n: b, clean: true, hits: 0 }; }
    this.judge.update(t); for (const s of this.static) if (!s.state && t > s.t + STATIC_WINDOW) { s.state = 'spared'; this.spared++; if (!this.drop) this.charge = Math.min(FULL, this.charge + 1); }
    if (this.drop && t >= this.drop.to) { this.best = Math.max(this.best, this.drop.paid); this.events.push({ type: 'drop', on: false, paid: Math.round(this.drop.paid) }); this.drop = null; }
  }

  result() { return { ...this.judge.result(), bonus: Math.round(this.bonus), total: this.total, drops: this.drops, bars: this.bars, volume: this.volume, zaps: this.zaps, spared: this.spared }; }
}
