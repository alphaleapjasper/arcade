// The race car: four tyres with slip, load and heat, springs and roll bars, downforce, a flat-crank V8 through a six-speed
// box and a limited-slip differential, with ABS and traction control. Steps at a fixed rate; no DOM, no clock.
// Body axes: x forward, y left, z up; yaw turns left. Wheels: 0 front left, 1 front right, 2 rear left, 3 rear right.
import { GRAVEL, KERB } from './track.js';

export const RATE = 400;
const DT = 1 / RATE, G = 9.81, TAU = Math.PI * 2;
export const SPEC = {
  mass: 1305, inertia: 1880, pitchI: 1550, rollI: 460, cg: 0.42,
  a: 1.655, b: 1.305, track: 1.755, radius: [0.352, 0.352, 0.362, 0.362], spin: [1.7, 1.7, 2.1, 2.1],
  spring: [168e3, 176e3], damp: [9.6e3, 10.4e3], bar: [96e3, 54e3],
  lift: 2.28, balance: 0.445, drag: 0.80,             // downforce and drag, N per (m/s)^2
  gears: [11.9, 8.75, 6.92, 5.72, 4.86, 4.17], back: 11.5, idle: 1500, redline: 8500, limit: 8750,
  brake: 12600, bias: 0.575,
  mu: [1.62, 1.68], load0: 3300, sens: 0.075, peakA: [0.118, 0.112], peakK: 0.092,
  length: 4.62, width: 2.04, lock: 0.42,
};
// engine torque (Nm) every 1000 rpm from 1000
const TORQUE = [230, 300, 372, 432, 478, 508, 512, 488, 300];
const torque = (rpm) => { const u = Math.max(0, Math.min(TORQUE.length - 1.001, rpm / 1000 - 1)), i = u | 0; return TORQUE[i] + (TORQUE[i + 1] - TORQUE[i]) * (u - i); };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Force against slip, 1 at the peak (slip 1), sliding gently to about 0.8 when far past it. */
export function curve(r) {
  if (r <= 0) return 0;
  const B = 1.38, C = 1.42, E = 0.12, q = B * r;
  return Math.sin(C * Math.atan(q - E * (q - Math.atan(q)))) * 1.012;
}

export class Car {
  constructor(track, { assists = {} } = {}) {
    this.track = track;
    this.assists = { abs: true, tc: true, gears: true, steer: 1, stable: 0.5, ...assists };
    this.in = { throttle: 0, brake: 0, steer: 0, up: false, down: false, hand: 0 };
    this.at = { i: 0, f: 0, s: 0, d: 0, tx: 1, ty: 0 };
    this.w = [0, 1, 2, 3].map(() => ({ omega: 0, load: 3200, alpha: 0, kappa: 0, temp: 74, wear: 0, brakeT: 180, comp: 0, z: 0, slide: 0, kind: 0, fx: 0, fy: 0, turn: 0, at: { i: 0, f: 0, s: 0, d: 0, tx: 1, ty: 0 }, x: 0, y: 0 }));
    this.damage = 0; this.pull = 0; this.grip = 1; this.draft = 0;
    this.place(0, 0);
  }

  /** Set the car down on the lap, at rest or rolling. */
  place(s, d, v = 0, rows = 0) {
    const p = this.track.point(s, d);
    Object.assign(this, { x: p.x, y: p.y, yaw: Math.atan2(p.ty, p.tx), vx: v, vy: 0, r: 0, pitch: 0, roll: 0, vz: 0, vp: 0, vr: 0, steer: 0, gear: v > 3 ? 3 : 1, rpm: SPEC.idle, shift: 0, gas: 0, ax: 0, ay: 0, az: 0, abs: 0, tc: 0, hit: 0, rows });
    this.at.i = p.i; this.track.locate(p.x, p.y, this.at);
    this.z = this.track.height(this.at) + SPEC.cg - 0.019;
    for (const w of this.w) { w.at.i = p.i; w.omega = v / 0.356; w.alpha = w.kappa = 0; w.turn = 0; w.comp = 0.019; }
    const c = Math.cos(this.yaw), n = Math.sin(this.yaw);
    this.w.forEach((w, i) => { const fx = i < 2 ? SPEC.a : -SPEC.b, ly = (i & 1 ? -1 : 1) * SPEC.track / 2; w.x = this.x + c * fx - n * ly; w.y = this.y + n * fx + c * ly; w.z = this.track.height(this.track.locate(w.x, w.y, w.at)); w.kind = this.track.surface(w.at); });
    if (v > 3) { while (this.gear < 6 && (v / 0.362) * SPEC.gears[this.gear - 1] * 60 / TAU > 7600) this.gear++; }
    return this;
  }

  get speed() { return Math.hypot(this.vx, this.vy); }

  shiftTo(g) { if (g === this.gear || g < -1 || g > 6 || this.shift > 0) return false; this.down = g < this.gear; this.gear = g; this.shift = this.down ? 0.10 : 0.055; this.shifted = this.down ? -1 : 1; return true; }

  gearbox() {
    const q = this.in, ratio = this.gear > 0 ? SPEC.gears[this.gear - 1] : this.gear < 0 ? -SPEC.back : 0;
    if (this.assists.gears) {
      if (this.gear === 0) this.shiftTo(1);
      else if (this.gear > 0) {
        const wheel = (this.w[2].omega + this.w[3].omega) / 2, rpm = wheel * ratio * 60 / TAU;
        const slip = Math.max(this.w[2].kappa, this.w[3].kappa);
        if (rpm > 8250 && this.gear < 6 && this.shift <= 0 && (slip < 0.25 || rpm > 8600)) this.shiftTo(this.gear + 1);
        else if (this.gear > 1) { const under = this.vx / SPEC.radius[2] * SPEC.gears[this.gear - 2] * 60 / TAU; if (under < (q.brake > 0.1 ? 7600 : 6100)) this.shiftTo(this.gear - 1); }
        if (this.vx < 1.2 && q.brake > 0.5 && q.throttle < 0.1 && this.reverse) this.shiftTo(-1);
      } else if (q.throttle > 0.2 && this.vx > -1.5) this.shiftTo(1);
    } else if (this.shift <= 0) {
      if (q.up) this.shiftTo(this.gear + 1);
      if (q.down && (this.gear < 2 || this.vx / SPEC.radius[2] * SPEC.gears[this.gear - 2] * 60 / TAU < 9000)) this.shiftTo(Math.max(this.gear === 1 && this.vx > 2 ? 1 : -1, this.gear - 1));
    }
    q.up = q.down = false;
    return this.gear > 0 ? SPEC.gears[this.gear - 1] : this.gear < 0 ? -SPEC.back : 0;
  }

  step() {
    const S = SPEC, T = this.track, q = this.in, W = this.w, v = Math.abs(this.vx), av = Math.max(v, 0.5);
    // ---- driver's hands: the wheel turns as fast as arms allow, less lock as speed rises
    const beta = v > 4 ? Math.atan2(this.vy, v) : 0;
    const need = Math.min(S.lock, S.peakA[0] * 1.12 + (S.a + S.b) * 1.75 * G * 1.05 / Math.max(60, v * v));
    let want = q.steer * (this.assists.steer ? need : S.lock);
    if (this.assists.steer) want += clamp((beta + this.r * S.a / Math.max(v, 8)) * 0.72 * this.assists.steer * Math.min(1, v / 12), -0.3, 0.3) * (1 - 0.35 * Math.abs(q.steer));
    want = clamp(want, -S.lock, S.lock) + this.pull * 0.02;
    this.steer += clamp(want - this.steer, -3.2 * DT, 3.2 * DT);
    this.gas += clamp(q.throttle - this.gas, -12 * DT, 9 * DT);
    // ---- air
    const v2 = this.vx * this.vx, aero = (1 - 0.35 * this.damage);
    const rake = clamp(-this.pitch * 6, -0.12, 0.12);
    const down = S.lift * v2 * aero * (1 - 0.22 * this.draft), drag = S.drag * v2 * (1 - 0.34 * this.draft) * (1 + 0.25 * this.damage);
    const downF = down * clamp(S.balance + rake * 0.5, 0.3, 0.6), downR = down - downF;
    // ---- springs: each corner against the ground under its wheel
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    let Fz = 0, Mp = 0, Mr = 0;
    const comp = this._c || (this._c = new Float64Array(4));
    for (let i = 0; i < 4; i++) {
      const w = W[i], fx = i < 2 ? S.a : -S.b, ly = (i & 1 ? -1 : 1) * S.track / 2;
      w.x = this.x + cy * fx - sy * ly; w.y = this.y + sy * fx + cy * ly;
      T.locate(w.x, w.y, w.at);
      w.z = T.height(w.at); w.kind = T.surface(w.at);
      comp[i] = 0.0 - (this.z - S.cg + fx * this.pitch + ly * this.roll - w.z);          // above 0 squeezed
    }
    for (let i = 0; i < 4; i++) {
      const w = W[i], ax = i < 2 ? 0 : 1, o = comp[i ^ 1], rate = clamp((comp[i] - w.comp) * RATE, -2.2, 2.2);
      const damp = S.damp[ax] * (rate < 0 ? 1.15 : 0.85);
      let f = S.spring[ax] * comp[i] + damp * rate + S.bar[ax] * (comp[i] - o) * 0.5;
      if (comp[i] > 0.055) f += 9e5 * (comp[i] - 0.055);                                    // bump stop
      w.comp = comp[i]; w.load = clamp(f, 0, 26000);
      Fz += w.load; Mp += w.load * (i < 2 ? S.a : -S.b); Mr += w.load * (i & 1 ? -1 : 1) * S.track / 2;
    }
    // ---- engine and gearbox
    const ratio = this.gearbox();
    let drive = 0;
    const axle = (W[2].omega + W[3].omega) / 2;
    if (this.shift > 0) { this.shift -= DT; const aim = Math.abs(axle * ratio) * 60 / TAU; this.rpm += clamp(aim - this.rpm, -60000 * DT, 45000 * DT); }
    else if (ratio) {
      const wheel = Math.abs(axle * ratio) * 60 / TAU, launch = 1500 + 4700 * this.gas;
      this.rpm += clamp(Math.max(wheel, Math.min(launch, 6200)) - this.rpm, -40000 * DT, 40000 * DT);
      let g = this.gas;
      if (this.rpm > S.limit) g = 0;
      // traction control eases the engine when the rears start to spin
      const spin = Math.max(W[2].kappa, W[3].kappa), lim = this.assists.tc ? 0.105 : 9;
      this.tc += clamp((this.assists.tc && v > 1 ? clamp((spin - lim) * 7, 0, 0.92) : 0) - this.tc, -5 * DT, 40 * DT);
      g *= 1 - this.tc;
      drive = (torque(this.rpm) * g - (1 - g) * (22 + 0.0105 * this.rpm)) * ratio * 0.93;
      if (wheel < 1300 && this.gas < 0.05) drive = Math.min(0, drive) * clamp(wheel / 1300, 0, 1);
      if (this.gear < 0) drive = -Math.abs(torque(this.rpm) * g * S.back * 0.9);
    } else this.rpm += clamp(S.idle + this.gas * 6900 - this.rpm, -9000 * DT, 16000 * DT);
    // ---- tyres
    let X = 0, Y = 0, M = 0, busy = 0;
    const diff = clamp((W[2].omega - W[3].omega) * 260 + 0, -950, 950);                    // the differential ties the rears together
    const stop = this.gear < 0 && this.vx < 0.5 ? q.throttle : q.brake;
    for (let i = 0; i < 4; i++) {
      const w = W[i], f = i < 2, ax = f ? 0 : 1, R = S.radius[i], fx = f ? S.a : -S.b, ly = (i & 1 ? -1 : 1) * S.track / 2;
      const ux = this.vx - this.r * ly, uy = this.vy + this.r * fx;
      const st = f ? this.steer * (1 + (i & 1 ? 1 : -1) * -this.steer * 0.12) : 0, c = Math.cos(st), s = Math.sin(st);
      const lx = ux * c + uy * s, lat = -ux * s + uy * c, sp = Math.max(Math.abs(lx), 0.6);
      // slip builds up over a short roll of the tyre
      const relax = f ? 0.24 : 0.28, k = Math.min(1, Math.max(Math.abs(lx), 2.4) * DT / relax);
      w.alpha += (Math.atan2(lat, Math.max(Math.abs(lx), 1.6)) - w.alpha) * k;
      const slipX = (w.omega * R - lx) / Math.max(sp, 2.2);
      w.kappa += (clamp(slipX, -1.6, 2.4) - w.kappa) * Math.min(1, k * 2.4);
      const surf = T.grip(w.kind), heat = 1 - 0.00006 * (w.temp - 88) ** 2;
      const mu = S.mu[ax] * surf * clamp(heat, 0.72, 1) * (1 - 0.12 * w.wear) * this.grip * (1 - S.sens * (w.load / S.load0 - 1)) ;
      const loose = w.kind === 2 || w.kind === GRAVEL ? 2.1 : 1;                             // soft ground needs far more slip
      const a = w.alpha / (S.peakA[ax] * loose), kx = w.kappa / (S.peakK * loose), rho = Math.hypot(a, kx);
      const F = Math.max(0, mu) * w.load * curve(rho), un = rho > 1e-6 ? 1 / rho : 0;
      let Fx = F * kx * un; const Fy = -F * a * un;
      // brakes, with ABS letting go for an instant when a wheel starts to lock
      let brake = stop * S.brake * (f ? S.bias : 1 - S.bias) / 2 * (1 - 0.15 * clamp((w.brakeT - 750) / 250, 0, 1));
      if (q.hand && !f) brake = Math.max(brake, 3400 * q.hand);
      if (this.assists.abs && !(q.hand && !f) && v > 3) { const lock = clamp((-w.kappa - 0.092) * 11, 0, 0.94); brake *= 1 - lock; if (lock > 0.15 && stop > 0.2) busy = 1; }
      const push = f ? 0 : drive / 2 + (i === 2 ? -diff : diff);
      const roll = T.drag(w.kind) * w.load + 0.012 * w.load;
      // spin the wheel: solved together with the brake so a stopped wheel stays stopped
      const I = S.spin[i] + (f ? 0 : 0.055 * ratio * ratio * 0.5);
      let om = w.omega + (push - Fx * R) / I * DT;
      const grab = brake / I * DT;
      om = Math.abs(om) <= grab ? 0 : om - Math.sign(om) * grab;
      w.omega = om; w.turn = (w.turn + om * DT) % TAU;
      Fx -= Math.sign(lx) * roll * Math.min(1, Math.abs(lx));
      w.fx = Fx; w.fy = Fy;
      w.slide = Math.max(0, rho - 0.9) * Math.min(1, v / 6 + Math.abs(w.omega) / 30);
      // heat: from sliding, lost to air and road
      const vs = Math.hypot(w.omega * R - lx, lat);
      w.temp += (F * vs * 0.00007 + v * w.load * 2.2e-7 - (w.temp - 24 - 6 * (1 - T.wet)) * (0.0052 + v * 0.00016 + T.wet * 0.012)) * DT * 3;
      w.brakeT += (brake * Math.abs(w.omega) * 0.00065 - (w.brakeT - 60) * (0.02 + v * 0.0036)) * DT;
      w.wear = Math.min(1, w.wear + F * vs * 1.1e-10 * DT * 60);
      const bx = Fx * c - Fy * s, by = Fx * s + Fy * c;
      X += bx; Y += by; M += fx * by - ly * bx;
    }
    this.abs += (busy - this.abs) * 0.2;
    // ---- the slope of the road, and the sum of it all
    const at = T.locate(this.x, this.y, this.at), ahead = (T.rowAt(T.z, at.s + 2) - T.rowAt(T.z, at.s - 2)) / 4, bank = T.row(T.bank, at) * (Math.abs(at.d) < T.half + 1.4 ? 1 : 0);
    const cf = cy * at.tx + sy * at.ty, cs = sy * at.tx - cy * at.ty;                       // heading against the road
    const climb = ahead * cf + bank * cs;
    X -= drag * Math.sign(this.vx) + S.mass * G * climb;
    Y += S.mass * G * (ahead * cs - bank * cf);
    if (this.assists.stable && v > 6 && !q.hand) {
      // stability control: brake one side to stop the tail coming round, and to damp a swing
      const help = this.assists.stable, slip = clamp(beta, -0.6, 0.6), past = Math.sign(slip) * Math.max(0, Math.abs(slip) - 0.058), most = 1.5 * G / Math.max(v, 9);
      M += S.inertia * help * (past * 34 - (this.r - clamp(this.r, -most, most)) * 9 - (this.r - (this._r || 0)) * RATE * 0.10);
    }
    this._r = this.r;
    const ax = X / S.mass, ay = Y / S.mass;
    this.ax += (ax - this.ax) * 0.08; this.ay += (ay - this.ay) * 0.08;
    this.vx += (ax + this.vy * this.r) * DT; this.vy += (ay - this.vx * this.r) * DT;
    this.r += M / S.inertia * DT;
    if (v < 0.4 && q.throttle < 0.02 && this.gear >= 0) { this.vx *= 0.96; this.vy *= 0.9; this.r *= 0.9; }
    this.yaw += this.r * DT;
    this.x += (cy * this.vx - sy * this.vy) * DT; this.y += (sy * this.vx + cy * this.vy) * DT;
    // ---- body: heave, pitch (nose up positive), roll (left side up positive)
    this.vz += ((Fz - down) / S.mass - G) * DT; this.z += this.vz * DT;
    this.vp += (Mp - downF * S.a + downR * S.b + (X + drag) * S.cg) / S.pitchI * DT; this.pitch += this.vp * DT;
    this.vr += (Mr + Y * S.cg) / S.rollI * DT; this.roll += this.vr * DT;
    this.vp *= 0.9985; this.vr *= 0.9985;
    this.az = (Fz - down) / S.mass - G;
    this.hit *= 0.985;
  }

  /** Keep the car inside the barriers. @returns {number} closing speed of a blow, m/s, or 0 */
  walls() {
    const T = this.track, S = SPEC, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    if (Math.abs(this.at.d) < T.half + 1) return 0;
    let blow = 0;
    const at = this._w || (this._w = { i: 0, f: 0, s: 0, d: 0, tx: 1, ty: 0 });
    for (let k = 0; k < 4; k++) {
      const fx = (k < 2 ? 1 : -1) * S.length / 2 - 0.05, ly = (k & 1 ? -1 : 1) * S.width / 2;
      const px = this.x + cy * fx - sy * ly, py = this.y + sy * fx + cy * ly;
      at.i = this.at.i; T.locate(px, py, at);
      const side = at.d > 0 ? 1 : 0, lim = T.row(T.wall[side], at) - 0.12, over = Math.abs(at.d) - lim;
      if (over <= 0) continue;
      const sg = side ? 1 : -1, nx = -at.ty * sg, ny = at.tx * sg;                           // back toward the road
      this.x += nx * over; this.y += ny * over;
      blow = Math.max(blow, this.push(px, py, nx, ny, 0.14, 0.32));
    }
    if (blow > 1) { this.damage = Math.min(1, this.damage + Math.max(0, blow - 4) * 0.022); if (blow > 6) this.pull = clamp(this.pull + (this.at.d > 0 ? -1 : 1) * (blow - 6) * 0.03, -1, 1); this.hit = Math.max(this.hit, blow); }
    return blow;
  }

  /** Apply a blow at a point along a normal. Returns the speed it stopped. */
  push(px, py, nx, ny, bounce, rub, other = null) {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), S = SPEC;
    const rx = px - this.x, ry = py - this.y;
    let wx = cy * this.vx - sy * this.vy - this.r * ry, wy = sy * this.vx + cy * this.vy + this.r * rx;
    let ox = 0, oy = 0, inv = 0, rn2 = 0;
    if (other) {
      const c2 = Math.cos(other.yaw), s2 = Math.sin(other.yaw); ox = px - other.x; oy = py - other.y;
      wx -= c2 * other.vx - s2 * other.vy - other.r * oy; wy -= s2 * other.vx + c2 * other.vy + other.r * ox;
      rn2 = ox * ny - oy * nx; inv = 1 / S.mass + rn2 * rn2 / S.inertia;
    }
    const vn = wx * nx + wy * ny;
    if (vn >= 0) return 0;
    const rn = rx * ny - ry * nx, j = -(1 + bounce) * vn / (1 / S.mass + rn * rn / S.inertia + inv);
    const tx = -ny, ty = nx, vt = wx * tx + wy * ty, rt = rx * ty - ry * tx, jt = clamp(-vt / (1 / S.mass + rt * rt / S.inertia + inv), -rub * j, rub * j);
    this.kick(nx * j + tx * jt, ny * j + ty * jt, rx, ry);
    if (other) other.kick(-(nx * j + tx * jt), -(ny * j + ty * jt), ox, oy);
    return -vn;
  }

  kick(ix, iy, rx, ry) {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), S = SPEC;
    const wx = cy * this.vx - sy * this.vy + ix / S.mass, wy = sy * this.vx + cy * this.vy + iy / S.mass;
    this.vx = cy * wx + sy * wy; this.vy = -sy * wx + cy * wy;
    this.r = clamp(this.r + (rx * iy - ry * ix) / S.inertia, -4, 4);
  }
}

/** Two cars touching: part them and trade the blow. @returns {number} closing speed */
export function touch(a, b) {
  const S = SPEC, dx = b.x - a.x, dy = b.y - a.y;
  if (dx * dx + dy * dy > 26) return 0;
  const A = [[Math.cos(a.yaw), Math.sin(a.yaw)], [-Math.sin(a.yaw), Math.cos(a.yaw)]], B = [[Math.cos(b.yaw), Math.sin(b.yaw)], [-Math.sin(b.yaw), Math.cos(b.yaw)]];
  const h = [S.length / 2 - 0.08, S.width / 2 - 0.03];
  let best = Infinity, nx = 0, ny = 0;
  for (const [ux, uy] of [...A, ...B]) {
    const ra = h[0] * Math.abs(A[0][0] * ux + A[0][1] * uy) + h[1] * Math.abs(A[1][0] * ux + A[1][1] * uy);
    const rb = h[0] * Math.abs(B[0][0] * ux + B[0][1] * uy) + h[1] * Math.abs(B[1][0] * ux + B[1][1] * uy);
    const p = dx * ux + dy * uy, o = ra + rb - Math.abs(p);
    if (o <= 0) return 0;
    if (o < best) { best = o; const s = p > 0 ? -1 : 1; nx = ux * s; ny = uy * s; }
  }
  a.x += nx * best / 2; a.y += ny * best / 2; b.x -= nx * best / 2; b.y -= ny * best / 2;
  // the touch point: between the deepest corners of each
  const deep = (c, U, s) => { let q = -Infinity, px = 0, py = 0, m = 0; for (const e of [-1, 1]) for (const f of [-1, 1]) { const x = c.x + U[0][0] * h[0] * e + U[1][0] * h[1] * f, y = c.y + U[0][1] * h[0] * e + U[1][1] * h[1] * f, v = -(x * nx + y * ny) * s; if (v > q + 0.02) { q = v; px = x; py = y; m = 1; } else if (v > q - 0.02) { px += x; py += y; m++; } } return [px / m, py / m]; };
  const [p1, p2] = [deep(a, A, 1), deep(b, B, -1)];
  const blow = a.push((p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, nx, ny, 0.12, 0.18, b);
  if (blow > 2.5) for (const c of [a, b]) { c.damage = Math.min(1, c.damage + (blow - 2.5) * 0.010); c.hit = Math.max(c.hit, blow); }
  return blow;
}
export { KERB };
