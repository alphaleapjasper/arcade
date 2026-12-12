// Glowguard auto-player: builds towers where they cover the most path, upgrades as gold allows,
// and starts the waves. Used by ?autoplay, the gallery portal and the balance tests.
import { W, H, TOWERS, pathCells } from './rules.js';

const ORDER = ['pulse', 'pulse', 'frost', 'mortar', 'pulse', 'arc', 'up', 'lance', 'up', 'mortar', 'up', 'arc', 'up', 'frost', 'lance', 'up', 'up'];
const LATER = ['up', 'lance', 'up', 'mortar', 'up', 'arc', 'up', 'pulse'];

export class Planner {
  constructor(game, { eager = false } = {}) {
    this.game = game;
    this.eager = eager;           // call waves early when the board is quiet
    this.i = 0;
    this.think = 0;
    // path sample points, weighted: earlier parts of the path count a little more
    this.samples = [];
    for (const r of game.routes) {
      for (let d = 0; d < r.length; d += 0.25) {
        const e = { d };
        let s = r.segs[r.segs.length - 1];
        for (const g of r.segs) if (d < g.start + g.len) { s = g; break; }
        const u = d - s.start;
        this.samples.push([s.x0 + s.dx * u, s.y0 + s.dy * u, 1 + 0.4 * (1 - d / r.length)]);
      }
    }
    this.pathSet = new Set(game.map.paths.flatMap((p) => pathCells(p)).map(([x, y]) => y * W + x));
  }

  coverage(x, y, range) {
    let c = 0;
    for (const [px, py, w] of this.samples) if ((px - x) ** 2 + (py - y) ** 2 <= range * range) c += w;
    return c;
  }

  bestCell(kind) {
    const g = this.game, r = TOWERS[kind].levels[0].range;
    let best = null, score = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!g.canBuild(x, y)) continue;
        let s = this.coverage(x, y, kind === 'frost' ? r * 0.9 : r);
        // don't stack the same kind side by side too much; mortars prefer bends (they score high anyway)
        for (const t of g.towers) if (t.kind === kind && Math.abs(t.x - x) + Math.abs(t.y - y) <= 1) s *= 0.8;
        if (s > score) { score = s; best = [x, y]; }
      }
    }
    return best;
  }

  bestUpgrade() {
    const g = this.game;
    let best = null, val = 0;
    for (const t of g.towers) {
      if (t.level >= 2) continue;
      const c = g.cost(t.kind, t.level + 1);
      const v = (this.coverage(t.x, t.y, g.stat(t).range) + 5) / c;
      if (v > val) { val = v; best = t; }
    }
    return best;
  }

  /** Call once per simulation step. */
  act() {
    const g = this.game;
    if (g.over) return;
    if (g.wave === 0 && g.towers.length >= 2) { g.callWave(); return; }
    this.think -= 1 / 60;
    if (this.think > 0) return;
    this.think = 0.4;
    for (let guard = 0; guard < 4; guard++) {
      const item = this.i < ORDER.length ? ORDER[this.i] : LATER[(this.i - ORDER.length) % LATER.length];
      if (item === 'up') {
        const t = this.bestUpgrade();
        if (!t) { this.i++; continue; }
        if (!g.upgrade(t)) break;
      } else {
        const cell = this.bestCell(item);
        if (!cell) { this.i++; continue; }
        if (!g.build(item, cell[0], cell[1])) break;
      }
      this.i++;
    }
    if (this.eager && g.wave > 0 && g.enemies.length === 0 && g.spawning.length === 0 && Number.isFinite(g.timer)) g.callWave();
  }
}
