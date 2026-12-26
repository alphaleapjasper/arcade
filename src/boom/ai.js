// Fuse's bots (../fuse/ai.js) with the new moves: each uses its own move the way its character would.
import { Bot, LEVELS, dangerMap } from '../fuse/ai.js';
import { DIRS, FULL, H, W, rngOf } from './more.js';

const WIT = { easy: 0.35, normal: 0.75, hard: 1 };
export { LEVELS };

export class Foe {
  constructor(bout, index, level = 'normal', seed = 1) { Object.assign(this, { bout, index, level, bot: new Bot(bout, index, level, seed), roll: rngOf(seed * 31 + index + 7), wait: 0 }); }

  input() {
    const i = { ...this.bot.input() }, b = this.bout, p = b.players[this.index]; if (!b.moves || !p.alive || p.charge < FULL || --this.wait > 0) return i; this.wait = 9; if (this.roll() > WIT[this.level]) return i;
    const [x, y] = b.cellOf(p), m = dangerMap(b), at = (cx, cy) => m.start[cy * W + cx], hot = at(x, y) < 1.0, rivals = b.players.filter((q) => q.alive && q.index !== p.index), near = Math.min(99, ...rivals.map((q) => Math.abs(q.x - p.x) + Math.abs(q.y - p.y))), go = (d) => { p.face = d; return { ...i, dx: d[0], dy: d[1], power: true }; };
    const lands = ([dx, dy], steps) => { for (const k of steps) { const cx = x + dx * k, cy = y + dy * k; if (cx > 0 && cy > 0 && cx < W - 1 && cy < H - 1 && b.safe(cx, cy)) return { k, calm: at(cx, cy) > 2.2 }; } return null; };       // where a leap that way would end
    if (p.kind === 'blip' && hot) { const d = DIRS.find((q) => lands(q, [3, 4, 2])?.calm); if (d) return go(d); }
    if (p.kind === 'ember') { const mine = b.bombs.filter((q) => q.owner === p.index); if (mine.some((q) => b.blastCells(q.cx, q.cy, q.range + 2).some(([cx, cy]) => rivals.some((r) => Math.round(r.x) === cx && Math.round(r.y) === cy)))) return { ...i, power: true }; }
    if (p.kind === 'moss' && !hot && near < 5) { const d = DIRS.find(([dx, dy]) => rivals.some((r) => { const ax = (r.x - x) * dx + (r.y - y) * dy, off = Math.abs((r.x - x) * dy) + Math.abs((r.y - y) * dx); return ax > 2.4 && ax < 5 && off < 1.6; })); if (d && !b.bombs.some((q) => q.owner !== p.index && Math.abs(q.cx - x) + Math.abs(q.cy - y) < 5)) return go(d); }
    if (p.kind === 'pip' && (near < 2.6 || hot)) { const d = DIRS.find((q) => { const l = lands(q, [2, 3, 4]); return l && l.calm && l.k > 2; }); if (d) return go(d); }
    return i;
  }
}
