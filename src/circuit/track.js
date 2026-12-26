// The circuit as the physics sees it: where a point lies along the lap, how high the ground is and what it is made of.
// Plan axes: x east, y north, metres. `d` is the distance from the centre line, right of travel positive. No DOM, no clock.
export const ROAD = 0, KERB = 1, GRASS = 2, GRAVEL = 3, TARMAC = 4;
export const KERB_W = 1.3, SHOULDER = 1.4;
const GRIP = [1, 0.96, 0.46, 0.38, 0.93];           // against a slick on dry road
const WET_GRIP = [0.74, 0.55, 0.34, 0.34, 0.70];    // on treaded wets
const DRAG = [0, 0, 0.055, 0.30, 0];                // rolling resistance, as a share of the load

const lerp = (a, b, t) => a + (b - a) * t;

export class Track {
  /** @param {object} j track.json */
  constructor(j) {
    Object.assign(this, { name: j.name, lap: j.lap, n: j.n, ds: j.ds, half: j.half, bends: j.bends, corners: j.corners, spots: j.spots, j });
    const f = (a) => Float32Array.from(a);
    this.x = f(j.x); this.y = f(j.y); this.z = f(j.z); this.bank = f(j.bank); this.curv = f(j.curv);
    this.kerb = j.kerb.map(f); this.wall = j.wall.map(f); this.gravel = j.gravel.map(f); this.tar = j.tar.map(f); this.pit = f(j.pit);
    this.line = f(j.line); this.speed = f(j.speed);
    const n = this.n;
    this.tx = new Float32Array(n); this.ty = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n, dx = this.x[b] - this.x[a], dy = this.y[b] - this.y[a], l = Math.hypot(dx, dy);
      this.tx[i] = dx / l; this.ty[i] = dy / l;
    }
    this.wet = 0;
  }

  /** Where (x, y) lies on the lap. `at` carries the last answer in `i` and is written over: {i, f, s, d, tx, ty}. */
  locate(x, y, at) {
    const n = this.n;
    let i = at.i | 0;
    for (let k = 0; k < n; k++) {
      const u = (x - this.x[i]) * this.tx[i] + (y - this.y[i]) * this.ty[i];
      if (u < 0) { i = (i + n - 1) % n; continue; }
      const j = (i + 1) % n, w = (x - this.x[j]) * this.tx[j] + (y - this.y[j]) * this.ty[j];
      if (w > 0) { i = j; continue; }
      const f = u / Math.max(1e-6, u - w);
      let tx = lerp(this.tx[i], this.tx[j], f), ty = lerp(this.ty[i], this.ty[j], f);
      const l = Math.hypot(tx, ty); tx /= l; ty /= l;
      const px = lerp(this.x[i], this.x[j], f), py = lerp(this.y[i], this.y[j], f);
      at.i = i; at.f = f; at.s = (i + f) * this.ds; at.tx = tx; at.ty = ty;
      at.d = (x - px) * ty - (y - py) * tx;
      return at;
    }
    at.i = this.nearest(x, y); at.f = 0; at.s = at.i * this.ds; at.tx = this.tx[at.i]; at.ty = this.ty[at.i];
    at.d = (x - this.x[at.i]) * at.ty - (y - this.y[at.i]) * at.tx;
    return at;
  }

  nearest(x, y) { let b = 0, bd = Infinity; for (let i = 0; i < this.n; i++) { const q = (x - this.x[i]) ** 2 + (y - this.y[i]) ** 2; if (q < bd) { bd = q; b = i; } } return b; }

  /** Interpolated value of a per-row array. */
  row(a, at) { return lerp(a[at.i], a[(at.i + 1) % this.n], at.f); }
  rowAt(a, s) { const u = ((s % this.lap) + this.lap) % this.lap / this.ds, i = Math.floor(u) % this.n; return lerp(a[i], a[(i + 1) % this.n], u - Math.floor(u)); }

  /** Height of the ground at a located point, kerbs and small bumps included. */
  height(at) {
    const { half } = this, d = at.d, a = Math.abs(d), side = d > 0 ? 1 : 0;
    let z = this.row(this.z, at) - this.row(this.bank, at) * Math.max(-half - SHOULDER, Math.min(half + SHOULDER, d));
    const out = a - half - SHOULDER;
    if (out > 0) z -= 0.03 * Math.min(out, 16) * (1 - this.row(this.pit, at) * side);
    const k = this.row(this.kerb[side], at);
    if (k > 0.02 && a > half && a < half + KERB_W) {
      const u = (a - half) / KERB_W;
      z += k * (0.062 * Math.min(1, u / 0.72) * (u > 0.94 ? (1 - u) / 0.06 : 1) + 0.007 * Math.sin(at.s * 5.2));
    } else if (a > half + 0.3) {
      z += 0.012 * Math.sin(at.s * 1.9 + d * 1.3) + 0.010 * Math.sin(at.s * 3.7 - d * 2.1);
    } else z += 0.0016 * Math.sin(at.s * 0.83 + 1.1) + 0.0012 * Math.sin(at.s * 2.41 + d) + 0.0007 * Math.sin(at.s * 6.3);
    return z;
  }

  surface(at) {
    const a = Math.abs(at.d), side = at.d > 0 ? 1 : 0, { half } = this;
    if (a <= half) return ROAD;
    if (a < half + KERB_W && this.row(this.kerb[side], at) > 0.3) return KERB;
    if (side && this.row(this.pit, at) > 0.5) return TARMAC;
    const tar = this.row(this.tar[side], at);
    if (a < half + tar) return TARMAC;
    if (this.row(this.gravel[side], at) > 0.5 && a > half + tar) return GRAVEL;
    return GRASS;
  }

  grip(kind) { return lerp(GRIP[kind], WET_GRIP[kind], this.wet); }
  drag(kind) { return DRAG[kind]; }

  /** Plan position of a point given along and across the lap. */
  point(s, d, out = {}) {
    const u = ((s % this.lap) + this.lap) % this.lap / this.ds, i = Math.floor(u) % this.n, j = (i + 1) % this.n, f = u - Math.floor(u);
    let tx = lerp(this.tx[i], this.tx[j], f), ty = lerp(this.ty[i], this.ty[j], f); const l = Math.hypot(tx, ty); tx /= l; ty /= l;
    out.x = lerp(this.x[i], this.x[j], f) + ty * d; out.y = lerp(this.y[i], this.y[j], f) - tx * d; out.tx = tx; out.ty = ty; out.i = i; out.f = f; out.s = u * this.ds; out.d = d;
    return out;
  }

  /** Signed distance along the lap from a to b, by the shorter way. */
  gap(a, b) { let g = (b - a) % this.lap; if (g > this.lap / 2) g -= this.lap; if (g < -this.lap / 2) g += this.lap; return g; }
}
