// What the circuit is made of: tarmac with its rubber and repairs, kerbs, turf, gravel, steel and concrete.
// Every surface reads the light Blender baked for it (`far`), so shade under the woods is real shade.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, float, instanceIndex, max, min, mix, mrt, output, normalMap, normalWorldGeometry, positionPrevious, positionWorld, pow, select, sin, smoothstep, texture, time, transformNormalToView, uv, vec2, vec3, vec4, vertexColor,
} from 'three/tsl';
import { material as scan } from '../realm/assets.js';

/** Tileable soft noise in four channels, read instead of computing noise per pixel. */
export function noiseTexture(size = 256, seed = 7) {
  let a = seed; const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  const out = new Uint8Array(size * size * 4);
  for (let c = 0; c < 4; c++) {
    const v = new Float32Array(size * size);
    for (let o = 0, n = 8, amp = 1; o < 5; o++, n *= 2, amp *= 0.55) {
      const g = Float32Array.from({ length: n * n }, rnd);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const fx = x / size * n, fy = y / size * n, x0 = fx | 0, y0 = fy | 0, u = fx - x0, w = fy - y0, s = u * u * (3 - 2 * u), t = w * w * (3 - 2 * w), x1 = (x0 + 1) % n, y1 = (y0 + 1) % n;
        v[y * size + x] += amp * ((g[y0 * n + x0] * (1 - s) + g[y0 * n + x1] * s) * (1 - t) + (g[y1 * n + x0] * (1 - s) + g[y1 * n + x1] * s) * t);
      }
    }
    let lo = Infinity, hi = -Infinity; for (const q of v) { lo = Math.min(lo, q); hi = Math.max(hi, q); }
    for (let i = 0; i < v.length; i++) out[i * 4 + c] = (v[i] - lo) / (hi - lo) * 255;
  }
  const t = new THREE.DataTexture(out, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

/** A place worked out in the shader for something that doesn't move: last frame it was in the same spot. */
const planted = (p) => Fn(() => { const at = p.toVar(); positionPrevious.assign(at); return at; })();
const lum = (c) => c.dot(vec3(0.3, 0.59, 0.11));
const away = () => positionWorld.sub(cameraPosition).length();
/** A scan's normal from its packed map: two channels, strength k. */
const bump = (n, k) => { const xy = n.xy.mul(2).sub(1).mul(k); return vec3(xy, float(1).sub(xy.dot(xy)).max(0.05).sqrt()); };
/** Normals of a flat map laid on ground: x runs east, y runs north. */
const lay = (t) => transformNormalToView(normalWorldGeometry.add(vec3(t.x, 0, t.y.negate())).normalize());

export class Ground {
  /** @param {{tex: THREE.Texture, uv: Function}} far @param {{road: THREE.Texture, lap: number, half: number, wet: any}} o */
  constructor(far, { road, lap, half, wet }) {
    Object.assign(this, { far, road, lap, half, wet, noise: noiseTexture() });
    this.plan = vec2(positionWorld.x, positionWorld.z.negate());
    this.sky = texture(far.tex, far.uv(positionWorld)).r;
    this.n = (scale, shift = 0) => texture(this.noise, this.plan.mul(scale).add(shift));
    // rain gathers where the road lies low; the noise says where that is
    this.pool = smoothstep(0.50, 0.66, this.n(1 / 23, 0.3).r.mul(0.62).add(this.n(1 / 5.3).g.mul(0.38)));
  }

  /** Rings where drops land. */
  ripple(p) {
    const cell = p.mul(5.5).floor(), f = p.mul(5.5).fract().sub(0.5), h = texture(this.noise, cell.mul(0.1373)).rg, t = time.mul(1.7).add(h.x.mul(7)).fract(), d = f.sub(h.sub(0.5).mul(0.5)).length();
    const w = sin(d.sub(t.mul(0.5)).mul(46)).mul(smoothstep(0.10, 0.0, d.sub(t.mul(0.5)).abs())).mul(float(1).sub(t));
    return f.mul(w).mul(1.6);
  }

  tarmac() {
    const m = new THREE.MeshStandardNodeMaterial(), a = scan('asphalt_track', 16), b = scan('asphalt_pit_lane', 16);
    const s = attribute('aS', 'float'), d = attribute('aD', 'float'), p = this.plan, wet = this.wet;
    const at = vec2(s.div(this.lap), d.div(16).add(0.5));
    const map = texture(this.road, at).toVar(), far = away();
    const grime = this.n(1 / 31).toVar(), fine = this.n(1 / 2.7).toVar();
    const uvA = p.mul(0.47), uvB = vec2(p.x.mul(0.8).sub(p.y.mul(0.6)), p.x.mul(0.6).add(p.y.mul(0.8))).mul(0.171);
    const near = smoothstep(46, 6, far);
    const A = texture(a.a, uvA), A2 = texture(a.a, uvB), An = texture(a.n, uvA), B = texture(b.a, uvB.mul(2.3)), Bn = texture(b.n, uvB.mul(2.3));
    const rubber = map.r, dark = map.b, dust = map.a.mul(grime.b.mul(0.8).add(0.5));
    // aged grey-brown tarmac, stones showing, rubber laid over
    const grain = lum(A.rgb).div(0.014).mul(0.55).add(lum(A2.rgb).div(0.014).mul(0.45)).clamp(0.35, 2.2);
    const stone = lum(B.rgb).div(0.075).clamp(0.4, 2);
    let base = mix(vec3(0.071, 0.069, 0.068), vec3(0.085, 0.079, 0.072), grime.g).mul(map.g.sub(0.5).mul(2.1).add(1)).mul(mix(grain, stone, 0.45)).mul(grime.r.mul(0.34).add(0.83)).toVar();
    base = mix(base, vec3(0.020, 0.0195, 0.020).mul(grain.mul(0.35).add(0.7)), rubber.mul(0.80));
    base = mix(base, vec3(0.010), dark.mul(0.86));
    base = mix(base, vec3(0.115, 0.098, 0.078), dust.mul(0.30));
    // painted edge lines, rubbed by tyres
    const edge = d.abs().sub(this.half - 0.21).abs(), aa = far.mul(0.0011).add(0.004), line = smoothstep(aa, aa.negate(), edge.sub(0.075)).mul(smoothstep(0.16, 0.40, fine.a.mul(0.65).add(grime.a.mul(0.35)))).mul(rubber.mul(0.45).oneMinus());
    base = mix(base, vec3(0.62, 0.61, 0.58).mul(grain.mul(0.12).add(0.86)), line.mul(0.93));
    const wetness = wet.mul(mix(float(1), float(0.72), rubber.mul(0.7))), pool = this.pool.mul(wet).mul(smoothstep(0.1, 0.5, wetness)).toVar();
    m.colorNode = base.mul(mix(float(1), float(0.40), wetness));
    const dry = An.b.mul(0.22).add(0.60).sub(rubber.mul(0.20)).sub(dark.mul(0.10)).add(dust.mul(0.10)).sub(line.mul(0.12)).add(smoothstep(8, 120, far).mul(0.04));
    m.roughnessNode = mix(mix(dry, float(0.30), wetness), float(0.055), pool).clamp(0.04, 0.95);
    let n = bump(An, 1.15).xy.mul(0.55).add(bump(Bn, 0.9).xy.mul(0.45)).mul(near.mul(0.85).add(0.15)).toVar();
    n = n.mul(mix(float(1), float(0.42), wetness)).mul(pool.oneMinus()).add(this.ripple(p).mul(wet).mul(near).mul(pool.mul(0.5).add(0.12)));
    m.normalNode = lay(n);
    m.aoNode = this.sky.mul(0.85).add(0.15).mul(An.a.mul(0.4).add(0.6));
    m.metalnessNode = float(0);
    return m;
  }

  kerb() {
    const m = new THREE.MeshStandardNodeMaterial(), c = scan('concrete_wall_006'), s = attribute('aS', 'float'), u = attribute('aD', 'float'), p = this.plan;
    const C = texture(c.a, p.mul(0.6)), Cn = texture(c.n, p.mul(0.6)), grime = this.n(1 / 3.1), wide = this.n(1 / 19);
    const which = s.mul(0.5).fract(), aa = away().mul(0.0008).add(0.004), red = smoothstep(0.25 - 0, float(0.25).add(aa), which.sub(0.25).abs().oneMinus().sub(0.5)).toVar();
    const flip = select(s.mul(0.5).fract().lessThan(0.5), 1, 0);
    const paint = mix(vec3(0.62, 0.60, 0.56), vec3(0.42, 0.030, 0.024), flip).toVar();
    const worn = smoothstep(0.50, 0.78, grime.r.mul(0.6).add(wide.g.mul(0.4)).add(smoothstep(0.35, 0.0, u).mul(0.10)));
    const rub = smoothstep(0.35, 0.72, texture(this.noise, vec2(s.mul(0.011), u.mul(0.42))).b).mul(smoothstep(1.15, 0.25, u));
    const base = mix(paint.mul(lum(C.rgb).div(0.10).clamp(0.6, 1.25)), C.rgb.mul(1.5), worn.mul(0.72));
    m.colorNode = mix(base, vec3(0.022), rub.mul(0.74)).mul(mix(float(1), float(0.55), this.wet));
    m.roughnessNode = mix(Cn.b.mul(0.25).add(0.52), float(0.16), this.wet.mul(0.85));
    const saw = sin(s.mul(Math.PI * 2 / 0.34)).mul(smoothstep(0.18, 0.4, u)).mul(smoothstep(60, 12, away())).mul(0.22), t = attribute('aT', 'vec2');
    m.normalNode = lay(bump(Cn, 0.7).xy.add(t.mul(saw)));
    m.aoNode = this.sky; m.metalnessNode = float(0); red;
    return m;
  }

  /** Grass colour at a place, shared by the turf and the blades that stand on it. */
  turfTone(p = this.plan) {
    const big = texture(this.noise, p.mul(1 / 71)), mid = texture(this.noise, p.mul(1 / 13).add(0.4));
    const dry = smoothstep(0.42, 0.80, big.r.mul(0.6).add(mid.g.mul(0.4)));
    return mix(vec3(0.046, 0.066, 0.017), vec3(0.128, 0.112, 0.046), dry.mul(0.62)).mul(mid.b.mul(0.5).add(0.72));
  }

  verge() {
    const m = new THREE.MeshStandardNodeMaterial(), g = scan('forrest_ground_01', 8), g2 = scan('sparse_grass', 8), v = scan('gravel_floor_02', 8), t = scan('asphalt_pit_lane', 8);
    const d = attribute('aD', 'float'), s = attribute('aS', 'float'), z = attribute('aZone', 'vec4'), pit = attribute('aPit', 'float'), tdir = attribute('aT', 'vec2'), p = this.plan, wet = this.wet, far = away();
    const nz = this.n(1 / 3.3).toVar(), wide = this.n(1 / 27).toVar(), jag = nz.r.mul(0.65).add(nz.g.mul(0.35)).sub(0.5);
    const G = texture(g.a, p.mul(0.52)), Gn = texture(g.n, p.mul(0.52)), G2 = texture(g2.a, p.mul(0.23)), V = texture(v.a, p.mul(0.62)), Vn = texture(v.n, p.mul(0.62)), T = texture(t.a, p.mul(0.45)), Tn = texture(t.n, p.mul(0.45));
    const out = d.sub(this.half).toVar();                                                  // metres past the road's edge
    const paved = max(smoothstep(0.02, -0.02, out.sub(z.z).sub(jag.mul(0.10))), pit.greaterThan(0.5).select(1, 0)).toVar();
    const stones = smoothstep(0.35, 0.65, z.y.add(jag.mul(0.35))).mul(smoothstep(-0.2, 0.2, out.sub(z.z).add(jag.mul(0.6)))).mul(smoothstep(0.4, -0.4, d.sub(z.w).add(1.6).add(jag.mul(1.2)))).mul(paved.oneMinus()).toVar();
    // turf: scanned blades recoloured to the season, bare and gritty along the tarmac
    const tone = this.turfTone(), blade = lum(G.rgb).div(0.17).mul(0.6).add(lum(G2.rgb).div(0.045).mul(0.4)).clamp(0.25, 2.4);
    let turf = tone.mul(blade).toVar();
    const bare = smoothstep(0.75, 0.10, out.sub(z.z).add(jag.mul(1.1))).mul(0.85).add(smoothstep(0.66, 0.86, wide.r).mul(0.5)).clamp(0, 0.92);
    turf = mix(turf, vec3(0.092, 0.074, 0.052).mul(lum(V.rgb).mul(0.9).add(0.55)), bare);
    const rake = sin(d.mul(Math.PI * 2 / 0.42).add(nz.b.mul(1.6))), pebbles = mix(vec3(0.30, 0.255, 0.195), vec3(0.42, 0.37, 0.30), nz.a).mul(lum(V.rgb).mul(1.5).add(0.28)).mul(wide.g.mul(0.3).add(0.85));
    const slab = vec3(0.092, 0.088, 0.084).mul(lum(T.rgb).div(0.075).clamp(0.5, 1.7)).mul(wide.b.mul(0.3).add(0.82));
    const c = mix(mix(turf, pebbles, stones), slab, paved);
    m.colorNode = c.mul(mix(float(1), float(0.52), wet));
    m.roughnessNode = mix(mix(mix(float(0.93), float(0.88), stones), Tn.b.mul(0.2).add(0.66), paved), mix(float(0.62), mix(float(0.28), float(0.06), this.pool), paved), wet);
    const n = mix(mix(bump(Gn, 1.0).xy.mul(0.9), bump(Vn, 1.1).xy.add(tdir.yx.mul(vec2(1, -1)).mul(rake.mul(0.16)).mul(smoothstep(60, 10, far))), stones), bump(Tn, 0.8).xy, paved);
    m.normalNode = lay(n.mul(smoothstep(90, 8, far).mul(0.8).add(0.2)));
    m.aoNode = this.sky.mul(mix(Gn.a, Vn.a, stones).mul(0.5).add(0.5)); m.metalnessNode = float(0); s;
    return m;
  }

  /** The land past the track: turf in the open, leaf litter under the trees. */
  wild() {
    const m = new THREE.MeshStandardNodeMaterial(), g = scan('forrest_ground_01', 4), l = scan('leaves_forest_ground', 4), p = this.plan;
    const G = texture(g.a, p.mul(0.31)), L = texture(l.a, p.mul(0.37)), Ln = texture(l.n, p.mul(0.37)), wide = this.n(1 / 47), sky = this.sky;
    const woods = smoothstep(0.80, 0.52, sky.add(wide.r.sub(0.5).mul(0.25)));
    const turf = this.turfTone().mul(lum(G.rgb).div(0.17).clamp(0.3, 2.2)).mul(0.9), litter = L.rgb.mul(vec3(0.62, 0.52, 0.42)).mul(0.75);
    m.colorNode = mix(turf, litter, woods).mul(mix(float(1), float(0.6), this.wet));
    m.roughnessNode = float(0.95); m.normalNode = lay(bump(Ln, 0.8).xy.mul(smoothstep(50, 8, away()))); m.aoNode = sky.mul(sky).mul(0.9).add(0.04); m.metalnessNode = float(0);
    return m;
  }

  /** Galvanised steel: dull, streaked, dented by weather. */
  steel(colour = [0.46, 0.47, 0.48]) {
    const m = new THREE.MeshStandardNodeMaterial(), at = uv(), n = texture(this.noise, at.mul(vec2(0.13, 0.9))), f = texture(this.noise, at.mul(vec2(1.9, 0.6)));
    const streak = smoothstep(0.55, 0.85, f.r.mul(0.6).add(n.g.mul(0.4)));
    m.colorNode = vec3(...colour).mul(n.r.mul(0.34).add(0.74)).mul(mix(vec3(1), vec3(0.46, 0.38, 0.30), streak.mul(0.55)));
    m.metalnessNode = mix(float(0.82), float(0.2), streak); m.roughnessNode = n.b.mul(0.24).add(0.38).add(streak.mul(0.25)).sub(this.wet.mul(0.18)); m.aoNode = this.sky;
    m.side = THREE.DoubleSide;
    return m;
  }

  concrete(tint = [1, 1, 1], paint = null) {
    const m = new THREE.MeshStandardNodeMaterial(), c = scan('concrete_wall_006', 8), at = uv(), C = texture(c.a, at.mul(0.42)), Cn = texture(c.n, at.mul(0.42)), g = texture(this.noise, at.mul(vec2(0.06, 0.4)));
    let base = C.rgb.mul(vec3(...tint)).mul(2.1).mul(g.r.mul(0.4).add(0.72)).toVar();
    if (paint) { const worn = smoothstep(0.60, 0.80, g.g.mul(0.5).add(texture(this.noise, at.mul(vec2(0.31, 1.7))).r.mul(0.5))); base = (mix(paint(at).mul(lum(C.rgb).div(0.09).clamp(0.7, 1.2)), base, worn.mul(0.6))); }
    m.colorNode = base.mul(mix(float(1), float(0.6), this.wet)); m.roughnessNode = Cn.b.mul(0.3).add(0.6).sub(this.wet.mul(0.35)); m.normalNode = normalMap(vec4(Cn.xy, 1, 1)); m.aoNode = this.sky; m.metalnessNode = float(0);
    m.side = THREE.DoubleSide;
    return m;
  }

  /** Chain-link: wires up close, a thin veil far off. */
  mesh() {
    const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }), at = uv().mul(Math.PI / 0.075), far = away();
    const a = sin(at.x.add(at.y)).abs(), b = sin(at.x.sub(at.y)).abs(), w = far.mul(0.020).add(0.10), wire = max(smoothstep(w, w.mul(0.4), a), smoothstep(w, w.mul(0.4), b));
    m.colorNode = vec3(0.30, 0.31, 0.32); m.metalnessNode = float(0.6); m.roughnessNode = float(0.5); m.aoNode = this.sky;
    m.opacityNode = mix(wire.mul(0.9), float(0.17), smoothstep(5, 16, far)); m.mrtNode = mrt({ output, normal: vec4(0), velocity: vec4(0) });
    return m;
  }

  /** Paint laid on the ground: a hair above it, worn through in places. */
  marking(colour = [0.62, 0.61, 0.58]) {
    const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    m.colorNode = vec3(...colour).mul(mix(float(1), float(0.6), this.wet)); m.roughnessNode = mix(float(0.58), float(0.2), this.wet); m.metalnessNode = float(0); m.aoNode = this.sky;
    m.opacityNode = smoothstep(0.20, 0.46, this.n(1 / 2.7).a.mul(0.6).add(this.n(1 / 17).r.mul(0.4))).mul(0.92);
    return m;
  }

  /** A printed picture on a board or a wall: `rect` picks the part of the sheet. */
  print(tex, { rough = 0.5, glow = 0 } = {}) {
    const m = new THREE.MeshStandardNodeMaterial(), g = this.n(1 / 9), c = texture(tex, uv());
    m.colorNode = c.rgb.mul(g.r.mul(0.25).add(0.80)); m.roughnessNode = float(rough).sub(this.wet.mul(0.2)); m.metalnessNode = float(0); m.aoNode = this.sky;
    if (glow) m.emissiveNode = c.rgb.mul(glow);
    m.side = THREE.DoubleSide;
    return m;
  }

  /** Sponsors' boards in a row: each length of wall takes the next picture from the sheet. */
  boards(tex, { long = 7.4, tall = 0.64, glow = 0, gap = 0.012 } = {}) {
    const m = new THREE.MeshStandardNodeMaterial(), at = uv(), u = at.x.div(long), k = u.floor(), e = k.abs(), q = e.mul(7).add(e.mul(e).mul(3)).mod(32), cell = vec2(q.div(16).floor().mul(0.5), q.mod(16).div(16));
    const f = u.fract(), v = at.y.div(tall).oneMinus().clamp(0.02, 0.98), p = cell.add(vec2(f.mul(0.5), v.div(16)));
    const c = texture(tex, p).grad(vec2(u.dFdx().mul(0.5), at.y.dFdx().div(tall * 16)), vec2(u.dFdy().mul(0.5), at.y.dFdy().div(tall * 16))).rgb, seam = smoothstep(gap, gap * 0.4, f.sub(0.5).abs().oneMinus().sub(0.5)), g = texture(this.noise, at.mul(vec2(0.21, 0.7)));
    m.colorNode = pow(c, vec3(2.2)).mul(0.72).mul(g.r.mul(0.22).add(0.82)).mul(seam.mul(0.8).oneMinus()); m.roughnessNode = float(0.55).add(g.g.mul(0.2)).sub(this.wet.mul(0.25)); m.metalnessNode = float(0); m.aoNode = this.sky; m.side = THREE.DoubleSide;
    if (glow) m.emissiveNode = pow(c, vec3(2.2)).mul(glow);
    return m;
  }

  /** The same boards on the forge's panels, a different one for each copy. */
  banner(tex) {
    const m = new THREE.MeshStandardNodeMaterial(), at = uv(), third = at.y.oneMinus().mul(3).floor().clamp(0, 2), q = third.add(instanceIndex.toFloat().mul(5)).mod(16), p = vec2(at.x.fract().mul(0.5), q.add(at.y.oneMinus().mul(3).fract().oneMinus()).div(16));
    const c = pow(texture(tex, p, 1).rgb, vec3(2.2)); m.colorNode = c.mul(0.7); m.emissiveNode = c.mul(0.12); m.roughnessNode = float(0.5); m.metalnessNode = float(0); m.side = THREE.DoubleSide; return m;
  }

  /** People: shirts and trousers differ from one to the next. */
  folk(team = false) {
    const m = new THREE.MeshStandardNodeMaterial(), k = vertexColor(), n = instanceIndex.toFloat(), r = texture(this.noise, vec2(n.mul(0.1371), n.mul(0.0713)), 0), r2 = texture(this.noise, vec2(n.mul(0.0337), n.mul(0.2191)), 0);
    const top = team ? mix(vec3(0.03, 0.05, 0.12), vec3(0.42, 0.05, 0.03), r.r.greaterThan(0.55).select(1, 0)) : mix(mix(vec3(0.46, 0.44, 0.40), vec3(0.30, 0.025, 0.022), smoothstep(0.60, 0.64, r.r)), mix(vec3(0.03, 0.06, 0.20), vec3(0.05, 0.05, 0.055), smoothstep(0.5, 0.55, r.g)), smoothstep(0.5, 0.52, r.b)).mul(r2.r.add(0.45));
    const legs = mix(vec3(0.035, 0.045, 0.085), vec3(0.055, 0.050, 0.045), r2.g), skin = mix(vec3(0.42, 0.24, 0.16), vec3(0.11, 0.055, 0.032), smoothstep(0.45, 0.75, r2.b)), hair = mix(vec3(0.02, 0.014, 0.010), vec3(0.14, 0.085, 0.040), r.a), g = k.g;
    m.colorNode = select(g.lessThan(0.12), skin, select(g.lessThan(0.37), hair, select(g.lessThan(0.62), top, select(g.lessThan(0.87), team ? top.mul(0.8) : legs, vec3(0.03))))); m.roughnessNode = float(0.85); m.metalnessNode = float(0); m.aoNode = k.r;
    return m;
  }

  /** A modelled part from the forge: its baked shading in the vertices, a plain finish. */
  part(colour, { rough = 0.6, metal = 0, glow = 0, tex = null, scale = 0.3 } = {}) {
    const m = new THREE.MeshStandardNodeMaterial(), n = this.n(1 / 5.1), k = vertexColor().r, c = vec3(...colour);
    let base = c.mul(n.r.mul(0.24).add(0.84));
    if (tex) { const T = scan(tex), w = normalWorldGeometry.abs(), at = w.y.greaterThan(0.7).select(positionWorld.xz, w.x.greaterThan(w.z).select(positionWorld.zy, positionWorld.xy)).mul(scale); base = texture(T.a, at).rgb.div(lum(texture(T.a, at.mul(0.01))).max(0.03)).mul(c).mul(0.9); m.roughnessNode = texture(T.n, at).b.mul(0.4).add(rough - 0.2); } else m.roughnessNode = float(rough).add(n.g.sub(0.5).mul(0.15));
    m.colorNode = base.mul(mix(float(1), float(0.68), this.wet)); m.metalnessNode = float(metal); m.aoNode = k.mul(this.sky.mul(0.6).add(0.4));
    if (glow) m.emissiveNode = c.mul(glow);
    return m;
  }

  /** Blades of grass: coloured by the turf they stand on, lit from behind when the sun is low. */
  blades(sunDir, sunColor) {
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide }), at = attribute('aAt', 'vec4'), h = attribute('aH', 'float');
    const c = Math.PI * 2, r = at.w.fract().mul(c), size = at.w.floor().div(100), local = attribute('position', 'vec3');
    const near = positionWorld; near;
    const base = vec3(at.x, at.y, at.z), sway = sin(time.mul(1.9).add(at.x.mul(0.7)).add(at.z.mul(0.5))).mul(0.14).add(sin(time.mul(4.3).add(at.x.mul(2.1))).mul(0.05));
    const dist = base.sub(cameraPosition).length(), grow = smoothstep(62, 38, dist);
    const x = local.x.mul(r.cos()).sub(local.z.mul(r.sin())), z = local.x.mul(r.sin()).add(local.z.mul(r.cos()));
    m.positionNode = planted(base.add(vec3(x.mul(size.mul(0.5).add(0.6)).add(sway.mul(h).mul(h).mul(size)), local.y.mul(size).mul(grow), z.mul(size.mul(0.5).add(0.6)))));
    const plan = vec2(at.x, at.z.negate()), tone = this.turfTone(plan).toVarying(), sky = texture(this.far.tex, this.far.uv(base), 0).r.toVarying();
    const tip = h.toVarying(), tint = texture(this.noise, plan.mul(0.71), 0).r.toVarying();
    const col = tone.mul(mix(float(0.45), float(1.75), tip)).mul(mix(vec3(1), vec3(1.35, 1.12, 0.72), tint.mul(tip).mul(0.8)));
    m.colorNode = col; m.roughnessNode = float(0.72).sub(this.wet.mul(0.25)); m.metalnessNode = float(0); m.aoNode = sky.mul(tip.mul(0.6).add(0.4));
    const v = positionWorld.sub(cameraPosition).normalize();
    m.emissiveNode = col.mul(sunColor).mul(pow(max(v.dot(sunDir), 0), 5)).mul(tip).mul(0.085).mul(texture(this.far.tex, this.far.uv(base), 0).g.toVarying());
    m.normalNode = transformNormalToView(vec3(0, 1, 0).add(vec3(r.cos(), 0, r.sin()).mul(0.35)).normalize());
    return m;
  }

  /** The forest: photographs of the scanned trees from twelve sides, two blended for the angle you see each from. */
  woods(sheet, { shadow = false, sunDir }) {
    const at = attribute('aTree', 'vec4'), more = attribute('aMore', 'vec2'), corner = attribute('position', 'vec3');
    const kind = at.w.floor(), luck = at.w.fract(), base = vec3(at.x, at.y, at.z);
    const eye = shadow ? base.add(sunDir.mul(100)) : cameraPosition;
    const dx = eye.x.sub(base.x), dz = eye.z.sub(base.z), l = vec2(dx, dz).length().max(0.001), dir = vec2(dx.div(l), dz.div(l));
    const turn = dir.y.negate().atan(dir.x).div(Math.PI * 2).add(1).mul(12).add(luck.mul(2.99).floor().sub(1)).add(12), i0 = turn.floor().mod(12), i1 = turn.floor().add(1).mod(12);
    const cell = (i) => texture(sheet.cells, vec2(i.add(0.5).div(13), kind.add(0.5).div(7)), 0), dims = texture(sheet.cells, vec2(12.5 / 13, kind.add(0.5).div(7)), 0);
    const w = dims.x.mul(more.x).mul(luck.mul(7.3).fract().mul(0.26).add(0.88)), h = dims.y.mul(more.x), up = corner.y, side = corner.x;
    // right of the picture as the eye sees it
    const right = vec3(dir.y, 0, dir.x.negate());
    const pos = base.add(right.mul(side.mul(w))).add(vec3(0, up.mul(h).sub(0.12), 0));
    const R0 = cell(i0).toVarying(), R1 = cell(i1).toVarying(), st = vec2(side.add(0.5), up.oneMinus()).toVarying(), k = smoothstep(0.25, 0.75, turn.fract()).toVarying();
    const u0 = R0.xy.add(st.mul(R0.zw)), u1 = R1.xy.add(st.mul(R1.zw));
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false });
    m.positionNode = planted(pos);
    const s0 = texture(sheet.sky, u0), s1 = texture(sheet.sky, u1), a = mix(s0.a, s1.a, k);
    if (shadow) { m.maskNode = a.greaterThan(0.42); m.colorNode = vec3(0); return m; }
    const far = positionWorld.sub(cameraPosition).length().toVar(), cover = a.mul(smoothstep(20, 260, far).mul(0.5).add(1.22));
    m.maskNode = cover.greaterThan(0.44);
    const lift = up.toVarying(), light = texture(this.far.tex, this.far.uv(base), 0).toVarying(), pick = luck.toVarying(), sort = kind.toVarying();
    const mixed = (t0, t1) => pow(mix(t0.rgb.mul(s0.a), t1.rgb.mul(s1.a), k).div(a.max(0.05)), vec3(2.2));
    const skyMul = mix(light.r.mul(light.r).mul(1.1).add(0.06), float(1), smoothstep(0.05, 0.92, lift)), lit = sheet.name === 'day' ? light.b : light.g;
    let col = mixed(s0, s1).mul(sheet.gain[0]).mul(skyMul).toVar();
    if (sheet.sun) { const t0 = texture(sheet.sun, u0), t1 = texture(sheet.sun, u1); col = col.add(mixed(t0, t1).mul(sheet.gain[1]).mul(mix(lit, float(1), smoothstep(0.30, 0.88, lift)))); }
    // every tree its own shade; the broadleaves run from green to rust
    const leaf = sort.greaterThan(3.5).and(sort.lessThan(5.5)), turnd = smoothstep(0.35, 1.0, pick);
    const hue = select(leaf, mix(vec3(0.95, 1.05, 0.75), vec3(1.55, 0.98, 0.52), turnd), mix(vec3(0.86, 0.95, 0.90), vec3(1.14, 1.06, 0.88), pick));
    m.colorNode = col.mul(hue).mul(mix(float(0.86), float(1.14), pick.mul(5.7).fract()));
    return m;
  }
}
export { Fn, min };
