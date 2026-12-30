// Builds the Skyline Ring from the forge's plans: road, verges, land, barriers, fences, grass and forest.
// Plan axes (x east, y north) become the scene's x and -z.
import * as THREE from 'three/webgpu';
import { attribute, mix, mrt, output, smoothstep, uniform, uv, vec3, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { parts, progress, uploadOnce } from '../realm/assets.js';
import { SHADOW_ONLY } from './film.js';
import { Ground } from './ground.js';
import { KERB_W, SHOULDER, Track } from './track.js';
import { furnish, loadRingside } from './trackside.js';

const ROOT = new URL(`${document.documentElement.dataset.root || '../'}realm/ring/`, document.baseURI);
const file = (n) => new URL(n, ROOT).href;
const get = (n, how) => progress.track(fetch(file(n)).then((r) => { if (!r.ok) throw new Error(`${n} ${r.status}`); return r[how](); }));
const bitmaps = new THREE.ImageBitmapLoader().setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
/** A picture as plain numbers (colour is decoded in the shaders). */
export function picture(n, { wrap = false, aniso = 8, mips = true } = {}) {
  const t = new THREE.Texture(); t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.anisotropy = aniso; t.generateMipmaps = mips; if (!mips) t.minFilter = THREE.LinearFilter;
  t.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  return progress.track(bitmaps.loadAsync(file(n))).then((i) => { t.image = i; t.needsUpdate = true; return uploadOnce(t); });
}

export async function loadWorld(mood) {
  const [plan, land, forest, moods, light, road, view, ibl, trees, tSky, tSun, ringside] = await Promise.all([
    get('track.json', 'json'), get('land.bin', 'arrayBuffer'), get('forest.bin', 'arrayBuffer'), get('moods.json', 'json'), picture('light.webp', { aniso: 1 }), picture('road.webp', { wrap: true, aniso: 16 }),
    picture(`${mood}_sky.webp`, { wrap: true, mips: false }), progress.track(new HDRLoader().loadAsync(file(`${mood}_light.hdr`))), get(`${mood}_trees.json`, 'json'), picture(`${mood}_trees.webp`, { aniso: 2 }), mood === 'rain' ? null : picture(`${mood}_trees_sun.webp`, { aniso: 2 }), loadRingside(),
  ]);
  ibl.mapping = THREE.EquirectangularReflectionMapping;
  return { mood, ringside, track: new Track(plan), land: new Uint16Array(land), forest: new Float32Array(forest), light, road, sky: { view, light: ibl, info: moods[mood] }, trees: { ...trees, name: mood, sky: tSky, sun: tSun } };
}

export class World {
  constructor(film, data) {
    Object.assign(this, { film, data, track: data.track });
    const g = data.track.j.grid;
    this.group = new THREE.Group(); film.scene.add(this.group);
    this.far = { tex: data.light, uv: (p) => p.xz.mul(new THREE.Vector2(1, -1)).sub(new THREE.Vector2(g.x0 - 1, g.y0 - 1)).div(new THREE.Vector2((g.nx - 1) * g.cell + 4, (g.ny - 1) * g.cell + 4)) };
    this.wet = film.wet;
    this.ground = new Ground(this.far, { road: data.road, lap: data.track.lap, half: data.track.half, wet: this.wet });
    this.chunks = [];                                     // {mesh, s} drawn only near the camera
  }

  // ---- heights
  /** Land height at plan (x, y). */
  height(x, y) {
    const { grid: g, zmin, zstep } = this.track.j, H = this.data.land, fx = Math.max(0, Math.min(g.nx - 1.001, (x - g.x0) / g.cell)), fy = Math.max(0, Math.min(g.ny - 1.001, (y - g.y0) / g.cell)), i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * g.nx + i;
    return ((H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + g.nx] * (1 - u) + H[k + g.nx + 1] * u) * v) * zstep + zmin;
  }

  /** Height of the made ground at row i, signed distance d. */
  made(i, d) { const T = this.track, a = Math.abs(d); return T.z[i] - T.bank[i] * Math.max(-T.half - SHOULDER, Math.min(T.half + SHOULDER, d)) - 0.03 * Math.min(Math.max(0, a - T.half - SHOULDER), 16) * (1 - T.pit[i] * (d > 0 ? 1 : 0)); }
  spot(i, d, out = [0, 0]) { const T = this.track; out[0] = T.x[i] + T.ty[i] * d; out[1] = T.y[i] - T.tx[i] * d; return out; }

  /** A surface from rows of points round the lap, cut into lengths so the unseen ones are skipped. */
  ribbon(at, cols, mat, { extra = {}, keep = null, each = 82, cast = false, receive = true, flip = false, layer = 0 } = {}) {
    const n = this.track.n;
    for (let a = 0; a < n; a += each) {
      const rows = Math.min(each, n - a) + 1, pos = new Float32Array(rows * cols * 3), more = Object.fromEntries(Object.entries(extra).map(([k, e]) => [k, new Float32Array(rows * cols * e.size)])), idx = [];
      for (let r = 0; r < rows; r++) { const i = (a + r) % n; for (let c = 0; c < cols; c++) { const q = r * cols + c, p = at(i, c); pos[q * 3] = p[0]; pos[q * 3 + 1] = p[2]; pos[q * 3 + 2] = -p[1]; for (const [k, e] of Object.entries(extra)) { const v = e.of(i, c, a + r); if (e.size === 1) more[k][q] = v; else for (let m = 0; m < e.size; m++) more[k][q * e.size + m] = v[m]; } } }
      for (let r = 0; r < rows - 1; r++) { if (keep && !keep((a + r) % n)) continue; for (let c = 0; c < cols - 1; c++) { const q = r * cols + c; if (flip) idx.push(q, q + 1, q + cols, q + 1, q + cols + 1, q + cols); else idx.push(q, q + cols, q + 1, q + 1, q + cols, q + cols + 1); } }
      if (!idx.length) continue;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); for (const [k, e] of Object.entries(extra)) g.setAttribute(k, new THREE.BufferAttribute(more[k], e.size)); g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = receive; m.castShadow = cast; m.matrixAutoUpdate = false; if (layer) m.layers.enable(layer); this.group.add(m);
    }
  }

  build() {
    this.road(); this.verges(); this.land(); this.kerbs(); this.markings(); this.barriers(); this.woods(); this.hills(); this.guideline();
    if (this.film.tier >= 1) this.grass();
    this.group.traverse((o) => { o.updateMatrix(); o.updateMatrixWorld(true); o.matrixAutoUpdate = false; o.matrixWorldAutoUpdate = false; });    // nothing here ever moves
    return this;
  }

  road() {
    const T = this.track, D = [-T.half, -5, -2.5, 0, 2.5, 5, T.half], p = [0, 0];
    this.ribbon((i, c) => { this.spot(i, D[c], p); return [p[0], p[1], this.made(i, D[c])]; }, D.length, this.ground.tarmac(), { layer: 2, extra: { aS: { size: 1, of: (i, c, r) => r * T.ds }, aD: { size: 1, of: (i, c) => D[c] } }, flip: true });
  }

  verges() {
    const T = this.track, J = T.j, st = J.stations, g = J.grid, off = g.nx * g.ny, Z = this.data.land, p = [0, 0], mat = this.ground.verge();
    const dist = (side, i, c) => T.half + (J.reach[side][i] - T.half) * (Math.min(c, st - 1) / (st - 1)) ** 1.55;
    for (const side of [0, 1]) {
      const sg = side ? 1 : -1;
      this.ribbon((i, c) => { const d = dist(side, i, c) + (c === st ? 3 : 0); this.spot(i, sg * d, p); const z = Z[off + (side * T.n + i) * st + Math.min(c, st - 1)] * J.zstep + J.zmin; return [p[0], p[1], c === st ? z - 1.6 : z]; }, st + 1, mat, {
        layer: 2, flip: side === 1, extra: { aS: { size: 1, of: (i, c, r) => r * T.ds }, aD: { size: 1, of: (i, c) => dist(side, i, c) }, aZone: { size: 4, of: (i) => [T.kerb[side][i], T.gravel[side][i], T.tar[side][i], T.wall[side][i]] }, aPit: { size: 1, of: (i) => side * T.pit[i] }, aT: { size: 2, of: (i) => [T.tx[i], T.ty[i]] } },
      });
    }
  }

  land() {
    const T = this.track, g = T.j.grid, k = 2, nx = ((g.nx - 1) / k | 0) + 1, ny = ((g.ny - 1) / k | 0) + 1, pos = new Float32Array(nx * ny * 3), inside = new Uint8Array(nx * ny), at = { i: 0, f: 0, s: 0, d: 0, tx: 1, ty: 0 };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const q = j * nx + i, x = g.x0 + i * k * g.cell, y = g.y0 + j * k * g.cell; let b = 0, bd = Infinity;
      for (let m = 0; m < T.n; m += 5) { const v = (x - T.x[m]) ** 2 + (y - T.y[m]) ** 2; if (v < bd) { bd = v; b = m; } }
      let z = this.height(x, y);
      if (bd < 4900) { at.i = b; T.locate(x, y, at); const r = T.j.reach[at.d > 0 ? 1 : 0][at.i]; if (Math.abs(at.d) < r - 1.5) { inside[q] = 1; z -= 1.1; } }
      pos[q * 3] = x; pos[q * 3 + 1] = z; pos[q * 3 + 2] = -y;
    }
    const mat = this.ground.wild(), each = 32;
    const all = new THREE.BufferGeometry(); all.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const full = [];
    const tri = (i, j) => { const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; return [a, b, d, a, d, c]; };
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) full.push(...tri(i, j));
    all.setIndex(full); all.computeVertexNormals();
    for (let J = 0; J < ny - 1; J += each) for (let I = 0; I < nx - 1; I += each) {
      const idx = []; for (let j = J; j < Math.min(ny - 1, J + each); j++) for (let i = I; i < Math.min(nx - 1, I + each); i++) { const a = j * nx + i; if (!(inside[a] && inside[a + 1] && inside[a + nx] && inside[a + nx + 1])) idx.push(...tri(i, j)); }
      if (!idx.length) continue;
      const map = new Map(), P = [], N = [], ix = idx.map((v) => { if (!map.has(v)) { map.set(v, map.size); P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); const n = all.attributes.normal; N.push(n.getX(v), n.getY(v), n.getZ(v)); } return map.get(v); });
      const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); m.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); m.setIndex(ix);
      const o = new THREE.Mesh(m, mat); o.receiveShadow = true; o.matrixAutoUpdate = false; o.layers.enable(2); this.group.add(o);
    }
  }

  kerbs() {
    const T = this.track, U = [0, 0.3, 0.62, 0.92, 1.2, KERB_W, KERB_W + 0.01], p = [0, 0], mat = this.ground.kerb();
    const rise = (k, u) => { const q = u / KERB_W; return u > KERB_W ? -0.05 : k * 0.062 * Math.min(1, q / 0.72) * (q > 0.94 ? (1 - q) / 0.06 : 1) + 0.006; };
    for (const side of [0, 1]) {
      const sg = side ? 1 : -1, K = T.kerb[side];
      this.ribbon((i, c) => { const d = sg * (T.half + U[c] - (c ? 0 : 0.02)); this.spot(i, d, p); return [p[0], p[1], this.made(i, d) + rise(K[i], U[c])]; }, U.length, mat, {
        layer: 2, flip: side === 1, keep: (i) => K[i] > 0.04 && K[(i + 1) % T.n] > 0.04, extra: { aS: { size: 1, of: (i, c, r) => r * T.ds }, aD: { size: 1, of: (i, c) => U[c] }, aT: { size: 2, of: (i) => [T.tx[i], T.ty[i]] } },
      });
    }
  }

  /** Flat shapes painted on the road, given along (s) and across (d). */
  paint(quads, mat) {
    const T = this.track, pos = [], idx = [], q = {};
    for (const [s0, d0, s1, d1] of quads) {
      const n = Math.max(1, Math.ceil(Math.abs(s1 - s0) / 2)), m = Math.max(1, Math.ceil(Math.abs(d1 - d0) / 2));
      for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { T.point(s0 + (s1 - s0) * i / n, d0 + (d1 - d0) * j / m, q); const at = { i: q.i, f: q.f, s: q.s, d: q.d, tx: q.tx, ty: q.ty }; pos.push(q.x, T.row(T.z, at) - T.row(T.bank, at) * q.d + 0.006, -q.y); }
      const b = pos.length / 3 - (n + 1) * (m + 1); for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = b + i * (m + 1) + j; idx.push(a, a + 1, a + m + 1, a + 1, a + m + 2, a + m + 1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const o = new THREE.Mesh(g, mat); o.receiveShadow = true; o.renderOrder = 1; mat.side = THREE.DoubleSide; this.group.add(o); return o;
  }

  markings() {
    const L = this.track.lap, h = this.track.half, white = [], black = [];
    for (let k = 0; k < 24; k++) { const s = L - 14 - k * 8 + 2.55, d = (k % 2 ? 1 : -1) * 3.0; white.push([s, d - 1.35, s + 0.14, d + 1.35], [s - 0.9, d - 1.35, s, d - 1.23], [s - 0.9, d + 1.23, s, d + 1.35]); }
    for (let r = 0; r < 3; r++) for (let c = 0; c < 24; c++) ((r + c) % 2 ? white : black).push([r * 0.5 - 0.75, -h + 0.35 + c * (2 * h - 0.7) / 24, r * 0.5 - 0.25, -h + 0.35 + (c + 1) * (2 * h - 0.7) / 24]);
    // the pit lane's lines and its bays
    for (let s = -330; s < 170; s += 24) { white.push([s, h + 5.6, s + 12, h + 5.72]); }
    for (let s = -330; s < 170; s += 12) white.push([s, h + 12.2, s + 12, h + 12.32]);
    this.paint(white, this.ground.marking()); this.paint(black, this.ground.marking([0.02, 0.02, 0.02]));
  }

  /** Sweep a cross-section along one side's barrier line. profile: [[outward, up, u0?]] in metres. */
  sweep(side, profile, mat, opts = {}) {
    if (!Array.isArray(profile[0][0])) return this.sweep1(side, profile, mat, opts);
    const from = this.group.children.length; for (const p of profile) this.sweep1(side, p, mat, opts);
    // join the lengths that lie together, so a wall of several strips is still one thing to draw
    const made = this.group.children.splice(from), per = made.length / profile.length;
    for (let k = 0; k < per; k++) { const set = profile.map((_, j) => made[j * per + k]), first = set[0]; first.geometry = mergeGeometries(set.map((m) => m.geometry)); first.geometry.computeBoundingSphere(); this.group.children.push(first); }
  }

  sweep1(side, profile, mat, { shift = 0, keep, cast = true, u = 1, v = 1, layer = 2, order = 0 } = {}) {
    const T = this.track, sg = side ? 1 : -1, p = [0, 0], run = [0]; for (let c = 1; c < profile.length; c++) run.push(run[c - 1] + Math.hypot(profile[c][0] - profile[c - 1][0], profile[c][1] - profile[c - 1][1]));
    const before = this.group.children.length;
    this.ribbon((i, c) => { const d = sg * (T.wall[side][i] + shift + profile[c][0]); this.spot(i, d, p); return [p[0], p[1], this.made(i, sg * (T.wall[side][i] + shift)) + profile[c][1]]; }, profile.length, mat, { keep, cast, layer, flip: side === 1, each: 60, extra: { uv: { size: 2, of: (i, c, r) => [r * T.ds * u, run[c] * v] } } });
    if (order) for (const o of this.group.children.slice(before)) o.renderOrder = order;
  }

  /** Copies of one shape at many places, in lengths of track so the unseen are skipped. places: [x, y, z, heading, scale?] */
  scatter(geometry, mat, places, { cast = true, layer = 0, span = 260 } = {}) {
    const box = new Map(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (const p of places) { const k = `${Math.floor(p[0] / span)},${Math.floor(p[1] / span)}`; (box.get(k) || box.set(k, []).get(k)).push(p); }
    for (const list of box.values()) {
      const o = new THREE.InstancedMesh(geometry, mat, list.length); list.forEach((p, i) => { const s = p[4] ?? 1; M.compose(new THREE.Vector3(p[0], p[2], -p[1]), Q.setFromAxisAngle(up, p[3]), typeof s === 'number' ? new THREE.Vector3(s, s, s) : s); o.setMatrixAt(i, M); });
      o.computeBoundingSphere(); o.castShadow = cast; o.receiveShadow = true; if (layer) o.layers.enable(layer); this.group.add(o);
    }
  }

  barriers() { furnish(this, this.data.ringside); }

  woods() {
    const F = this.data.forest, n = F.length / 6, t = this.data.trees, cells = new Float32Array(13 * 7 * 4);
    t.kinds.forEach((k, j) => { if (!k) return; k.cells.forEach((c, i) => cells.set(c, (j * 13 + i) * 4)); cells.set([k.w, k.h, 0, 0], (j * 13 + 12) * 4); });
    const table = new THREE.DataTexture(cells, 13, 7, THREE.RGBAFormat, THREE.FloatType); table.needsUpdate = true;
    const sheet = { ...t, cells: table }, tree = new Float32Array(n * 4), more = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const o = i * 6; tree.set([F[o], F[o + 2], -F[o + 1], F[o + 3]], i * 4); more.set([F[o + 4], F[o + 5]], i * 2); }
    const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aTree', new THREE.InstancedBufferAttribute(tree, 4)); g.setAttribute('aMore', new THREE.InstancedBufferAttribute(more, 2)); g.instanceCount = n; return g; };
    const seen = new THREE.Mesh(quad(), this.ground.woods(sheet, { sunDir: this.film.sunDir })); seen.frustumCulled = false; seen.layers.enable(2); this.group.add(seen); this.forest = seen;
    if (this.film.sun.visible) { const cast = new THREE.Mesh(quad(), this.ground.woods(sheet, { shadow: true, sunDir: this.film.sunDir })); cast.frustumCulled = false; cast.castShadow = true; cast.layers.set(SHADOW_ONLY); this.group.add(cast); }
  }

  /** Ranges beyond the land, one behind another, and the city they hide. */
  hills() {
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }), pos = [], idx = [], col = []; let a = 5; const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
    for (const [R, h, k] of [[1500, 150, 0.020], [2300, 250, 0.026], [3400, 420, 0.034]]) {
      const n = 220, b = pos.length / 3, w = Array.from({ length: 7 }, (_, o) => [1 + o * 2 + Math.floor(rnd() * 3), rnd() * 6.28, 0.62 ** o]);
      for (let i = 0; i <= n; i++) { const t = i / n * Math.PI * 2, y = h * (0.52 + 0.20 * w.reduce((s, [f, p, m]) => s + m * Math.sin(t * f + p), 0)); pos.push(Math.cos(t) * R, y, Math.sin(t) * R, Math.cos(t) * R, -80, Math.sin(t) * R); for (let q = 0; q < 2; q++) col.push(k * 0.85, k, k * 0.72); if (i < n) idx.push(b + i * 2, b + i * 2 + 1, b + i * 2 + 2, b + i * 2 + 1, b + i * 2 + 3, b + i * 2 + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    mat.vertexColors = true; const o = new THREE.Mesh(g, mat); o.frustumCulled = false; o.layers.enable(2); this.group.add(o);
  }

  /** Blades of grass along the verges: planted once, drawn only near the camera. */
  grass() {
    const T = this.track, J = T.j, rnd = (() => { let a = 99; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();
    const blade = new THREE.BufferGeometry(), P = [], H = [], X = [], n = this.film.tier >= 2 ? 11 : 6;
    for (let b = 0; b < n; b++) { const r = Math.sqrt(rnd()) * 0.17, a = rnd() * 6.28, x = Math.cos(a) * r, z = Math.sin(a) * r, t = rnd() * 6.28, h = 0.55 + rnd() * 0.65, w = 0.0055 + rnd() * 0.004, lean = 0.12 + rnd() * 0.36, cx = Math.cos(t), cz = Math.sin(t), k = P.length / 3; for (const [f, y, q] of [[1, 0, 0], [0.8, 0.5, 0.28], [0, 1, 1]]) { const bx = x - cz * lean * q * h, bz = z + cx * lean * q * h; if (f) { P.push(bx - cx * w * f, y * h, bz - cz * w * f, bx + cx * w * f, y * h, bz + cz * w * f); H.push(y, y); } else { P.push(bx, y * h, bz); H.push(1); } } X.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4); }
    blade.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); blade.setAttribute('aH', new THREE.Float32BufferAttribute(H, 1)); blade.setIndex(X);
    const mat = this.ground.blades(this.film.sunDir, this.film.sunColor), each = 15, p = [0, 0], dense = this.film.tier >= 2 ? 1 : 0.5, Z = this.data.land, off = J.grid.nx * J.grid.ny, st = J.stations;
    for (let c = 0; c < T.n; c += each) {
      const list = [];
      for (const side of [0, 1]) {
        const sg = side ? 1 : -1;
        for (let r = c; r < Math.min(T.n, c + each); r++) {
          const reach = J.reach[side][r], wall = T.wall[side][r], start = T.half + Math.max(T.tar[side][r], T.kerb[side][r] > 0.1 ? KERB_W : 0) + 0.04; if (side && T.pit[r] > 0.3) continue;
          const count = Math.round(250 * dense);
          for (let k = 0; k < count; k++) {
            const d = start + rnd() ** 1.9 * (Math.min(reach, start + 19) - start); if (T.gravel[side][r] > 0.4 && d > T.half + T.tar[side][r] - 0.3 && d < wall - 1.4) continue;
            const f = rnd(), j = (r + 1) % T.n; this.spot(r, sg * d, p); const x0 = p[0], y0 = p[1]; this.spot(j, sg * d, p); const x = x0 + (p[0] - x0) * f, y = y0 + (p[1] - y0) * f;
            const u = ((d - T.half) / (reach - T.half)) ** (1 / 1.55) * (st - 1), a = Math.min(st - 2, u | 0), g = u - a, zz = (i) => (Z[off + (side * T.n + i) * st + a] * (1 - g) + Z[off + (side * T.n + i) * st + a + 1] * g) * J.zstep + J.zmin;
            const tall = d > wall - 0.6 ? 0.20 + rnd() * 0.30 : 0.05 + rnd() * 0.075 + (d < start + 0.25 ? 0.03 : 0);
            list.push(x, zz(r) * (1 - f) + zz(j) * f - 0.01, -y, Math.round(tall * 100) + rnd() * 0.999);
          }
        }
      }
      if (!list.length) continue;
      for (let i = list.length / 4 - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); for (let k = 0; k < 4; k++) { const v = list[i * 4 + k]; list[i * 4 + k] = list[j * 4 + k]; list[j * 4 + k] = v; } }
      const g = new THREE.InstancedBufferGeometry(); g.index = blade.index; g.setAttribute('position', blade.attributes.position); g.setAttribute('aH', blade.attributes.aH); g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(list), 4)); g.instanceCount = list.length / 4;
      const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; m.visible = false; this.group.add(m); this.chunks.push({ mesh: m, n: list.length / 4, s: (c + each / 2) * T.ds, x: T.x[(c + 7) % T.n], y: T.y[(c + 7) % T.n] });
    }
  }

  /** The racing line, painted a little way ahead: green to drive, amber to lift, red to brake. */
  guideline() {
    const T = this.track, m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide, fog: false }), at = attribute('aS', 'float'), top = attribute('aV', 'float'); this.guideAt = uniform(0); this.guideV = uniform(0); const lap = T.lap;
    const ahead = at.sub(this.guideAt).add(lap).mod(lap), may = top.mul(0.97).pow(2).add(ahead.sub(this.guideV.mul(0.22)).max(0).mul(27)).sqrt(), over = this.guideV.sub(may), hot = smoothstep(-0.5, 2.6, over), warm = smoothstep(-5, -0.8, over), arrow = smoothstep(0.62, 0.5, at.div(3.2).fract().sub(0.5).abs().mul(2));
    m.colorNode = mix(mix(vec3(0.10, 1.0, 0.34), vec3(1.5, 0.85, 0.05), warm), vec3(2.2, 0.10, 0.06), hot); m.opacityNode = smoothstep(4, 12, ahead).mul(smoothstep(150, 60, ahead)).mul(arrow).mul(0.62).mul(smoothstep(0, 0.22, uv().x).mul(smoothstep(1, 0.78, uv().x))); m.mrtNode = mrt({ output, normal: vec4(0), velocity: vec4(0) });
    const n = this.group.children.length, p = [0, 0], line = T.line; this.ribbon((i, c) => { const d = line[i] + (c ? 0.24 : -0.24); this.spot(i, d, p); return [p[0], p[1], this.made(i, d) + 0.012]; }, 2, m, { receive: false, flip: true, extra: { uv: { size: 2, of: (i, c) => [c, 0] }, aS: { size: 1, of: (i, c, r) => r * T.ds }, aV: { size: 1, of: (i) => T.speed[i] } } });
    this.guides = this.group.children.slice(n); this.guideOn = false; for (const g of this.guides) { g.renderOrder = 2; g.visible = false; }
  }
  guide(car, on) { this.guideAt.value = car.at.s; this.guideV.value = Math.max(0, car.vx); if (this.guideOn !== on) { this.guideOn = on; for (const g of this.guides) g.visible = on; } }

  /** Each frame: only the grass within reach of the camera is drawn. */
  update(cam) { const x = cam.position.x, y = -cam.position.z; for (const c of this.chunks) { const d = (c.x - x) ** 2 + (c.y - y) ** 2; c.mesh.visible = d < 6400; if (d < 6400) c.mesh.geometry.instanceCount = Math.round(c.n * (d < 900 ? 1 : 0.42)); } }
}
export { parts, uniform };
