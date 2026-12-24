// Fuse bots. Each one reads a danger map (when every cell will burn, chain reactions included),
// runs away from danger, and otherwise goes for power-ups, crates and rivals, placing a bomb only
// when it can still reach a safe cell before the blast. Three levels differ in reaction time,
// safety margins and aggression.
import { W, H, EMPTY, CRATE, DIRS, FUSE, FLAME, STEP } from './rules.js';

export const LEVELS = {
  easy: { think: 0.5, react: 0.3, margin: 0.4, bombChance: 0.5, hunt: 0.35, wander: 0.25 },
  normal: { think: 0.25, react: 0.12, margin: 0.28, bombChance: 0.85, hunt: 0.9, wander: 0.08 },
  hard: { think: 0.12, react: 0.04, margin: 0.2, bombChance: 1, hunt: 1.4, wander: 0 },
};

const INF = Infinity;

/** start[k]: seconds until cell k burns (or a wall falls on it); end[k]: when it is safe again. */
export function dangerMap(round, extra = null) {
  const start = new Float32Array(W * H).fill(INF), end = new Float32Array(W * H);
  for (let k = 0; k < W * H; k++) if (round.flames[k] > 0) { start[k] = 0; end[k] = round.flames[k]; }
  const bombs = round.bombs.map((b) => ({ x: b.cx, y: b.cy, range: b.range, t: Math.max(0, b.t) }));
  if (extra) { const late = round.time >= round.suddenAt; bombs.push({ x: extra.x, y: extra.y, range: late ? Math.max(extra.range, 4) : extra.range, t: late ? FUSE * 0.75 : FUSE }); }
  const cells = bombs.map((b) => round.blastCells(b.x, b.y, b.range));
  // chain reactions: a bomb in another's blast goes off no later than it
  for (let pass = 0; pass < bombs.length; pass++) {
    let changed = false;
    for (let i = 0; i < bombs.length; i++) {
      for (const [x, y] of cells[i]) {
        for (let j = 0; j < bombs.length; j++) {
          if (j !== i && bombs[j].x === x && bombs[j].y === y && bombs[j].t > bombs[i].t) { bombs[j].t = bombs[i].t; changed = true; }
        }
      }
    }
    if (!changed) break;
  }
  for (let i = 0; i < bombs.length; i++) {
    for (const [x, y] of cells[i]) {
      const k = y * W + x;
      if (round.grid[k] === CRATE) continue;
      start[k] = Math.min(start[k], bombs[i].t);
      end[k] = Math.max(end[k], bombs[i].t + FLAME + 0.1);
    }
  }
  for (const [x, y, t] of round.suddenPlan(999)) {
    const k = y * W + x;
    start[k] = Math.min(start[k], t);
    end[k] = INF;
  }
  return { start, end };
}

export class Bot {
  constructor(round, index, level = 'normal', seed = 1) {
    this.round = round;
    this.index = index;
    this.level = typeof level === 'string' ? LEVELS[level] : level;
    this.thinkT = 0;
    this.path = [];
    this.wantBomb = false;
    this.react = 0;
    this.lastDanger = false;
    let s = (seed * 9301 + index * 49297) % 233280;
    this.rand = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  }

  get me() { return this.round.players[this.index]; }

  /** One fixed step: returns {dx, dy, bomb}. */
  input() {
    const p = this.me;
    if (!p.alive || this.round.over) return { dx: 0, dy: 0, bomb: false };
    this.thinkT -= STEP;
    if (this.react > 0) this.react -= STEP;
    const cx = Math.round(p.x), cy = Math.round(p.y);
    // re-plan on schedule, or at once when danger appears where we stand or on our path
    const d = this.danger = dangerMap(this.round);
    const here = d.start[cy * W + cx] < INF;
    if (here && !this.lastDanger) this.react = this.level.react;
    this.lastDanger = here;
    const pathBad = this.path.some(([x, y]) => d.start[y * W + x] < 1.2);
    if ((this.thinkT <= 0 || pathBad || this.path.length === 0) && this.react <= 0) {
      this.thinkT = this.level.think * (0.8 + this.rand() * 0.4);
      this.plan(cx, cy);
    }
    let bomb = false;
    if (this.wantBomb) { bomb = true; this.wantBomb = false; }
    return { ...this.steer(), bomb };
  }

  steer() {
    const p = this.me;
    while (this.path.length) {
      const [nx, ny] = this.path[0];
      if (Math.abs(p.x - nx) < 0.06 && Math.abs(p.y - ny) < 0.06) { this.path.shift(); continue; }
      const ex = nx - p.x, ey = ny - p.y;
      // finish lining up on the cross axis first, as the move rules want
      if (Math.abs(ex) > 0.06 && Math.abs(ey) < 0.5) return { dx: Math.sign(ex), dy: 0 };
      if (Math.abs(ey) > 0.06) return { dx: 0, dy: Math.sign(ey) };
      return { dx: Math.sign(ex), dy: 0 };
    }
    // no path: settle on the cell centre (so we never stand half in a blast line)
    const cx = Math.round(p.x), cy = Math.round(p.y);
    if (Math.abs(p.x - cx) > 0.06) return { dx: Math.sign(cx - p.x), dy: 0 };
    if (Math.abs(p.y - cy) > 0.06) return { dx: 0, dy: Math.sign(cy - p.y) };
    return { dx: 0, dy: 0 };
  }

  /** Breadth-first search by time, never entering a cell while it burns. */
  search(cx, cy, d, extraBlock = null) {
    const r = this.round, p = this.me;
    const per = 1 / r.speedOf(p);
    const m = this.level.margin;
    const prev = new Int32Array(W * H).fill(-1), time = new Float32Array(W * H).fill(INF);
    const s = cy * W + cx;
    time[s] = 0;
    const q = [s];
    const order = [s];
    for (let qi = 0; qi < q.length; qi++) {
      const k = q[qi], x = k % W, y = (k / W) | 0;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy, nk = ny * W + nx;
        if (time[nk] < INF || r.grid[nk] !== EMPTY) continue;
        if (r.bombs.some((b) => b.cx === nx && b.cy === ny)) continue;
        if (extraBlock && extraBlock[0] === nx && extraBlock[1] === ny) continue;
        const a = time[k] + per;
        // inside the cell from about a - per/2 to a + per/2
        const inT = a - per * 0.6 - m, outT = a + per * 0.6 + m;
        if (!(outT < d.start[nk] || inT > d.end[nk])) continue;
        time[nk] = a;
        prev[nk] = k;
        q.push(nk);
        order.push(nk);
      }
    }
    return { prev, time, order };
  }

  pathTo(prev, k) {
    const out = [];
    while (k >= 0 && prev[k] >= 0) { out.unshift([k % W, (k / W) | 0]); k = prev[k]; }
    return out;
  }

  safeCell(d, k, t, horizon = 3) { return d.start[k] === INF || d.start[k] > t + horizon; }


  plan(cx, cy) {
    const r = this.round, p = this.me, L = this.level, d = this.danger;
    const here = cy * W + cx;
    const { prev, time, order } = this.search(cx, cy, d);
    const closing = r.time > r.suddenAt - 3;
    // 1. In danger: go to the nearest cell that stays safe.
    if (d.start[here] < (closing ? 4 : INF)) {
      let best = -1;
      for (const k of order) if (this.safeCell(d, k, time[k], closing ? 4 : 3)) { best = k; break; }
      if (best < 0) {   // nowhere fully safe: the cell that burns last
        let late = -1;
        for (const k of order) if (late < 0 || d.start[k] > d.start[late]) late = k;
        best = late;
      }
      this.path = best === here ? [[cx, cy]] : this.pathTo(prev, best);
      return;
    }
    // 2. Bomb here if it hits something and we can still get away.
    const mine = r.bombs.filter((b) => b.owner === this.index).length;
    if (mine < p.bombs && !r.bombAt(cx, cy) && Math.abs(p.x - cx) < 0.2 && Math.abs(p.y - cy) < 0.2) {
      const value = this.bombValue(cx, cy, p.range);
      if (value > 0 && this.rand() < L.bombChance && this.canEscape(cx, cy)) {
        this.wantBomb = true;
        this.path = [];
        return;
      }
    }
    // While the walls close in, head for the cells that fall last (the middle).
    if (closing) {
      let best = -1, bestScore = -INF;
      for (const k of order) {
        const s = Math.min(d.start[k], 60) - time[k] * 0.6 - (d.start[k] < time[k] + 3 ? 100 : 0);
        if (s > bestScore) { bestScore = s; best = k; }
      }
      const hereScore = Math.min(d.start[here], 60) - (d.start[here] < 3 ? 100 : 0);
      if (best >= 0 && best !== here && bestScore > hereScore + 1.5) { this.path = this.pathTo(prev, best); return; }
    }
    // 3. Choose a goal: power-ups first, then good bombing spots, then rivals.
    let best = -1, bestScore = 0;
    let cratesLeft = 0;
    for (let k = 0; k < W * H; k++) if (r.grid[k] === CRATE) cratesLeft++;
    for (const k of order) {
      if (k === here) continue;
      const t = time[k];
      if (!this.safeCell(d, k, t, 1.5)) continue;
      const x = k % W, y = (k / W) | 0;
      let v = 0;
      const item = r.items[k];
      if (item) v += item === 'shield' ? 9 : item === 'kick' ? 5 : 8;
      if (mine < p.bombs) v += this.bombValue(x, y, p.range) * 1.6;
      if (L.hunt > 0 || cratesLeft === 0) {       // close in on the nearest rival
        let near = INF;
        for (const q of r.players) if (q.alive && q.index !== this.index) near = Math.min(near, Math.abs(q.x - x) + Math.abs(q.y - y));
        if (near < INF) v += (Math.max(L.hunt, 0.5) * 2) / (1 + near);
      }
      const score = v / (t + 0.6);
      if (score > bestScore) { bestScore = score; best = k; }
    }
    if (best < 0 && this.rand() < L.wander + 0.5) {
      // nothing in reach: wander to a random safe cell nearby
      const near = order.filter((k) => time[k] > 0 && time[k] < 2.5 && this.safeCell(d, k, time[k]));
      if (near.length) best = near[(this.rand() * near.length) | 0];
    }
    this.path = best >= 0 ? this.pathTo(prev, best) : [];
  }

  /** How worthwhile a bomb at (x, y) is: crates it would break, rivals in its lines. */
  bombValue(x, y, range) {
    const r = this.round, L = this.level;
    let v = 0;
    for (const [cx, cy] of r.blastCells(x, y, range)) {
      const k = cy * W + cx;
      if (r.grid[k] === CRATE) v += 1;
      if (r.items[k]) v -= 2;      // don't burn power-ups
    }
    if (L.hunt > 0) {
      const cells = r.blastCells(x, y, range);
      for (const q of r.players) {
        if (!q.alive || q.index === this.index) continue;
        const qx = Math.round(q.x), qy = Math.round(q.y);
        if (cells.some(([a, b]) => a === qx && b === qy)) v += 3 * L.hunt;
        else if (Math.abs(qx - x) + Math.abs(qy - y) <= 2) v += 1.2 * L.hunt;
      }
    }
    return v;
  }

  /** With a new bomb at (x, y), is there a safe cell we can reach before it blows? */
  canEscape(x, y) {
    const d = dangerMap(this.round, { x, y, range: this.me.range });
    const { time, order } = this.search(x, y, d);
    for (const k of order) {
      if (k === y * W + x) continue;
      if (this.safeCell(d, k, time[k], 2.5) && time[k] < FUSE * (this.round.time >= this.round.suddenAt ? 0.75 : 1) - 0.6) return true;
    }
    return false;
  }
}
