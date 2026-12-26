// How the board lies in the garden. The rules count in cells (rules.js); the world is in metres.
import { H, MAPS, W, pathCells } from '../guard/rules.js';

export const CELL = 3.2;                          // metres across one cell: the keeper is 1.8 m tall
export const HX = W * CELL / 2, HZ = H * CELL / 2;
export const mx = (x) => (x - (W - 1) / 2) * CELL;
export const mz = (y) => (y - (H - 1) / 2) * CELL;
export const cellX = (x) => Math.round(x / CELL + (W - 1) / 2);
export const cellY = (z) => Math.round(z / CELL + (H - 1) / 2);

/** Metres from a point to the middle of the nearest road. */
export function roadDistance(map, x, z) {
  let best = 1e9;
  for (const pts of map.paths) for (let i = 0; i < pts.length - 1; i++) {
    const ax = mx(pts[i][0]), az = mz(pts[i][1]), bx = mx(pts[i + 1][0]), bz = mz(pts[i + 1][1]), dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
export const roadCells = (map) => new Set(map.paths.flatMap(pathCells).map(([x, y]) => y * W + x));
export { H, MAPS, W };
