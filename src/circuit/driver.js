// The rivals' hands and feet. They see the same road, sit in the same car and have to work round each other.
import { SPEC } from './car.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Driver {
  /** @param {number} skill 0.86 (cautious) .. 1 (at the limit) */
  constructor(car, skill = 0.95, seed = 1) {
    this.car = car; this.skill = skill; this.seed = seed; this.offset = 0; this.aim = { x: 0, y: 0 }; this.wait = 0; this.stuck = 0; this.back = 0; this.pass = 0;
    car.assists = { ...car.assists, steer: 0, stable: 0.35, gears: true, abs: true, tc: true };
    this.t = seed * 1.7; this.fresh = 14;                                    // cold tyres and a crowd: take the first bends gently
  }

  /** @param {number} dt @param {Array} others every car on track */
  think(dt, others) {
    const c = this.car, T = c.track, q = c.in, v = Math.max(1, c.vx), s = c.at.s;
    this.t += dt; if (this.fresh > 0) this.fresh -= dt;
    // ---- traffic: pick the freer side of a slower car, leave room for one alongside
    let want = 0, limit = Infinity;
    const lineHere = T.rowAt(T.line, s);
    for (const o of others) {
      if (o === c) continue;
      const g = T.gap(s, o.at.s);
      if (g < -9 || g > 14 + v * 0.75) continue;
      const side = o.at.d - c.at.d, close = v - o.vx;
      // never arrive faster than the car ahead can be slowed for
      if (g > 3.8 && Math.abs(side) < 2.15 && close > -1) limit = Math.min(limit, Math.sqrt(Math.max(0, o.vx * o.vx + 2 * 7.5 * (g - 5.4 - v * 0.05))));
      if (g > 4.2) {
        const lineThere = T.rowAt(T.line, o.at.s), near = Math.abs(lineThere + this.offset - o.at.d);
        if (near < 2.35 && (close > -1.5 || g < 9)) {
          const left = o.at.d + T.half, right = T.half - o.at.d;
          if (!this.pass || this.passing !== o) { this.pass = right > left ? 1 : -1; this.passing = o; }
          const room = this.pass > 0 ? right : left;
          want = o.at.d + this.pass * 2.55 - lineThere;
          if (room < 2.5 || g < 7) limit = Math.min(limit, o.vx + Math.max(0, (g - 5.6) * 0.8));
        }
      } else if (Math.abs(side) < 2.6) { const k = side > 0 ? -1 : 1; want += k * (2.6 - Math.abs(side)) + (c.at.d - lineHere) * 0.35; if (g > 2.5 && Math.abs(side) < 1.9) limit = Math.min(limit, o.vx - 0.6); }
    }
    if (!want) this.pass = 0;
    const wander = Math.sin(this.t * 0.23 + this.seed * 3) * 0.35 * (1.02 - this.skill) * 10;
    this.offset += clamp(clamp(want + wander * 0.3, -9, 9) - this.offset, -2.4 * dt, 2.4 * dt);
    // ---- steer toward a point down the road
    const look = 5.5 + v * 0.36, edge = T.half - 1.15, at = s + look;
    const d = clamp(T.rowAt(T.line, at) + this.offset, -edge - 0.35, edge + 0.35);
    T.point(at, d, this.aim);
    const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), dx = this.aim.x - c.x, dy = this.aim.y - c.y;
    const fx = cy * dx + sy * dy, fy = -sy * dx + cy * dy, L2 = fx * fx + fy * fy, k = 2 * fy / Math.max(L2, 1);
    const beta = Math.atan2(c.vy, v), over = clamp(c.r - v * k, -1, 1);
    const angle = Math.atan((SPEC.a + SPEC.b) * k) * (1 + v * v * 0.00012) + beta * 0.55 - over * 0.05;
    q.steer = clamp(angle, -SPEC.lock, SPEC.lock) / SPEC.lock;
    // ---- speed: what the bend ahead allows, less when off line
    const wet = (T.wet ? 0.80 : 1) * (this.fresh > 0 ? 0.93 : 1), off = 1 - Math.min(0.10, Math.abs(this.offset) * 0.018);
    let goal = Math.min(T.rowAt(T.speed, s + v * 0.12) * this.skill * wet * off, limit);
    for (const m of [0.35, 0.7]) goal = Math.min(goal, T.rowAt(T.speed, s + v * m) * this.skill * wet * off + v * m * 0.42);
    if (c.w[0].kind > 1 && c.w[1].kind > 1 && c.w[0].kind < 4) goal = Math.min(goal, 24);
    if (c.damage > 0.25) goal *= 1 - 0.06 * c.damage;
    const e = goal - v;
    q.throttle = e > 0 ? clamp(0.25 + e * 0.55, 0, 1) * (1 - Math.min(0.6, Math.abs(beta) * 2.6)) : 0;
    q.brake = e < -0.5 ? clamp((-e - 0.5) * 0.34, 0, 1) : 0;
    // ---- nose in the wall: back out and try again
    if (this.back > 0) { this.back -= dt; q.throttle = 0; q.brake = 0; c.reverse = true; if (c.gear >= 0 && c.vx < 1) { c.gear = -1; c.shift = 0.05; } q.throttle = c.gear < 0 ? 0.7 : 0; q.steer = -q.steer; if (this.back <= 0) { c.reverse = false; c.gear = 1; } return; }
    if (v < 2.2 && this.go) { this.stuck += dt; if (this.stuck > 2.2) { this.stuck = 0; this.back = 1.8; } } else this.stuck = 0;
  }
}
