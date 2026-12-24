// Pulse rules: timing windows, combo, Fever, score, life and grade. No drawing, no audio, so it
// can be tested in Node (tests/pulse-judge.test.js).
//
// Every tap note is one "unit"; a hold note is two (its head and its end). A unit scores
// perfect 1, great 0.7, good 0.4, miss 0, doubled while Fever is on (combo 50 or more, ends on a
// miss). The score is scaled so a perfect run is exactly 1,000,000.
//
// Ghost taps (a press with no note close enough in its lane) are free up to an allowance that grows
// with the notes played, so stray taps never matter. Past it, each one counts as a miss in the
// accuracy (and so the grade and stars), takes back a Good's worth of points, breaks the combo and
// drains a little life.
// Without this, pressing all four lanes on every half beat, without looking, earned an A on Hard.

export const WINDOWS = { perfect: 0.040, great: 0.080, good: 0.120 };
export const WEIGHT = { perfect: 1, great: 0.7, good: 0.4, miss: 0 };
export const FEVER_AT = 50;
const HOLD_GRACE = 0.12;      // a hold may be let go this early and still count as complete
export const GHOST_FREE = { base: 4, perUnit: 0.5 };   // free ghost taps: 4, plus one per two notes judged
const LIFE = {
  easy: { start: 100, perfect: 1, great: 0.6, good: 0, miss: 0, ghost: 0 },          // can't fail
  normal: { start: 100, perfect: 1, great: 0.5, good: 0, miss: -7, ghost: -2 },
  hard: { start: 100, perfect: 0.8, great: 0.3, good: -1, miss: -10, ghost: -3 },
};

export function classify(dt) {
  const a = Math.abs(dt);
  if (a <= WINDOWS.perfect) return 'perfect';
  if (a <= WINDOWS.great) return 'great';
  if (a <= WINDOWS.good) return 'good';
  return null;
}

export function maxPoints(units) {
  let p = 0;
  for (let k = 1; k <= units; k++) p += k > FEVER_AT ? 2 : 1;
  return p;
}

export function gradeOf(acc, allPerfect) {
  if (allPerfect || acc >= 0.98) return 'S+';
  if (acc >= 0.95) return 'S';
  if (acc >= 0.9) return 'A';
  if (acc >= 0.8) return 'B';
  if (acc >= 0.7) return 'C';
  return 'D';
}

export class Judge {
  /** raw: [[t, lane, len], ...] sorted by time. */
  constructor(raw, difficulty = 'normal', events = {}) {
    this.notes = raw.map(([t, lane, len], i) => ({ i, t, lane, len: len || 0, head: null, tail: null, holding: false, dt: 0 }));
    this.byLane = [[], [], [], []];
    for (const n of this.notes) this.byLane[n.lane].push(n);
    this.cursor = [0, 0, 0, 0];          // first note in each lane that may still need judging
    this.holding = [null, null, null, null];
    this.units = this.notes.length + this.notes.filter((n) => n.len > 0).length;
    this.max = maxPoints(this.units);
    this.life = LIFE[difficulty] || LIFE.normal;
    this.events = events;                // onJudge(note, kind, part, dt), onFever(on), onFail()
    this.reset();
  }

  reset() {
    this.points = 0; this.acc = 0; this.done = 0;
    this.combo = 0; this.maxCombo = 0; this.fever = false; this.feverCount = 0;
    this.counts = { perfect: 0, great: 0, good: 0, miss: 0 };
    this.early = 0; this.late = 0;
    this.ghosts = 0; this.extraGhosts = 0;   // all ghost taps; those past the free allowance
    this.hp = this.life.start; this.failed = false;
  }

  get score() { return Math.round(1e6 * this.points / Math.max(1, this.max)); }
  get accuracy() { const n = this.done + this.extraGhosts; return n ? this.acc / n : 1; }
  get finished() { return this.done >= this.units; }

  _unit(note, kind, part, dt = 0) {
    this.done++;
    this.counts[kind]++;
    this.acc += WEIGHT[kind];
    if (kind === 'miss') {
      this.combo = 0;
      if (this.fever) { this.fever = false; this.events.onFever?.(false); }
    } else {
      this.points += WEIGHT[kind] * (this.fever ? 2 : 1);
      this.combo++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      if (!this.fever && this.combo >= FEVER_AT) { this.fever = true; this.feverCount++; this.events.onFever?.(true); }
      if (part === 'head' && kind !== 'perfect') { if (dt < 0) this.early++; else this.late++; }
    }
    const before = this.hp;
    this.hp = Math.max(0, Math.min(100, this.hp + this.life[kind]));
    if (!this.failed && this.hp <= 0 && before > 0) { this.failed = true; this.events.onFail?.(); }
    this.events.onJudge?.(note, kind, part, dt);
  }

  /** A press that hit no note. Free up to the allowance; past it, a miss for accuracy and life. */
  _ghost() {
    this.ghosts++;
    if (this.ghosts <= GHOST_FREE.base + GHOST_FREE.perUnit * this.done) return;
    this.extraGhosts++;
    this.points = Math.max(0, this.points - WEIGHT.good);
    this.combo = 0;
    if (this.fever) { this.fever = false; this.events.onFever?.(false); }
    const before = this.hp;
    this.hp = Math.max(0, Math.min(100, this.hp + this.life.ghost));
    if (!this.failed && this.hp <= 0 && before > 0) { this.failed = true; this.events.onFail?.(); }
  }

  /** A finger/key went down on `lane` at song time t. Returns the judged note or null. */
  press(lane, t) {
    const list = this.byLane[lane];
    for (let k = this.cursor[lane]; k < list.length; k++) {
      const n = list[k];
      if (n.head) continue;
      const dt = t - n.t;
      if (dt < -WINDOWS.good) { this._ghost(); return null; }   // too early for anything: a ghost tap
      const kind = classify(dt);
      if (!kind) continue;                         // (only for notes far behind; update() misses them)
      n.head = kind; n.dt = dt;
      this._unit(n, kind, 'head', dt);
      if (n.len > 0) { n.holding = true; this.holding[lane] = n; }
      this._advance(lane);
      return n;
    }
    this._ghost();
    return null;
  }

  /** The finger/key on `lane` lifted at song time t. */
  release(lane, t) {
    const n = this.holding[lane];
    if (!n) return null;
    this.holding[lane] = null;
    n.holding = false;
    if (n.tail) return n;
    const end = n.t + n.len;
    const kind = t >= end - HOLD_GRACE ? 'perfect' : 'miss';
    n.tail = kind;
    this._unit(n, kind, 'tail');
    return n;
  }

  /** Advance song time: miss notes that slid past, and complete holds that reached their end. */
  update(t) {
    for (let lane = 0; lane < 4; lane++) {
      const h = this.holding[lane];
      if (h && !h.tail && t >= h.t + h.len) {
        h.tail = 'perfect'; h.holding = false; this.holding[lane] = null;
        this._unit(h, 'perfect', 'tail');
      }
      const list = this.byLane[lane];
      for (let k = this.cursor[lane]; k < list.length; k++) {
        const n = list[k];
        if (n.head) continue;
        if (t - n.t > WINDOWS.good) {
          n.head = 'miss';
          this._unit(n, 'miss', 'head');
          if (n.len > 0) { n.tail = 'miss'; this._unit(n, 'miss', 'tail'); }
        } else break;
      }
      this._advance(lane);
    }
  }

  _advance(lane) {
    const list = this.byLane[lane];
    let k = this.cursor[lane];
    while (k < list.length && list[k].head) k++;
    this.cursor[lane] = k;
  }

  result() {
    const acc = this.accuracy;
    const allPerfect = this.counts.perfect === this.units;
    const fullCombo = this.counts.miss === 0;
    const grade = this.failed ? 'F' : gradeOf(acc, allPerfect);
    const stars = this.failed ? 0 : acc >= 0.95 ? 3 : acc >= 0.9 ? 2 : 1;
    return {
      score: this.score, accuracy: acc, grade, stars, allPerfect, fullCombo, failed: this.failed,
      maxCombo: this.maxCombo, counts: { ...this.counts }, early: this.early, late: this.late, units: this.units,
      ghosts: this.ghosts, extraGhosts: this.extraGhosts,
    };
  }
}
