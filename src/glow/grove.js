// Glowguard's four groves, at the size of the people who walk them: ancient trees, wet flagstones, ruins and moss, with
// the scanned forest standing all round. One season, hour and weather per map. The board itself is still plan.js's.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, float, max, mix, normalView, normalWorld, normalWorldGeometry, positionPrevious, positionWorld, pow, select, sin, smoothstep, texture, time, transformNormalToView, uniform, uniformArray, vec2, vec3, vec4, vertexColor,
} from 'three/tsl';
import { material as scan, parts, progress, uploadOnce } from '../realm/assets.js';
import { noiseTexture } from '../circuit/ground.js';
import { at, fbm, many, rng, smooth } from '../realm/place.js';
import { through } from '../realm/lens.js';
import { brass, crystal, foliage, hewn, leaves, scanned, tiles, timber, world } from '../realm/materials.js';
import { CELL, H, HX, HZ, W, mx, mz, roadCells, roadDistance } from './plan.js';

// SUN: toward the light. OPEN: seen from above, trees on the near side step aside; xz is where the eye stands, w how far open
const SUN = uniform(new THREE.Vector3(0, 1, 0)), OPEN = uniform(new THREE.Vector4(0, 0, 1, 0));
const TAU = Math.PI * 2, ROOT = new URL(`${document.documentElement.dataset.root || '../'}realm/ring/`, document.baseURI);
/**
 * Each grove. sheet: which set of path-traced trees stands round it (their sun is part of the picture, so it sets ours);
 * day and shade: how that sunlight and skylight are tinted; leaf: the season; damp: how wet the stones are.
 */
export const GROVES = {
  valley: { mood: 'deepwood', sky: 'dusk', sheet: 'day', spin: -128, day: [1.0, 0.86, 0.62], shade: [0.42, 0.52, 0.50], floor: [[0.34, 0.27, 0.19], [0.046, 0.066, 0.016]], mossy: 0.78, damp: 0.75, leaf: [0.55, 0.78, 0.34], litter: 0.55, core: '#ffdf9c', flow: '#9a4dff', hall: true },
  rivers: { mood: 'storm', sky: 'garden', sheet: 'rain', day: [0, 0, 0], shade: [0.34, 0.44, 0.58], floor: [[0.24, 0.23, 0.22], [0.032, 0.055, 0.022]], mossy: 0.62, damp: 1, leaf: [0.42, 0.62, 0.48], litter: 0.25, core: '#a8ecff', flow: '#7a5bff', water: true },
  spiral: { mood: 'gold', sky: 'ember', sheet: 'day', spin: -178, day: [1.15, 0.78, 0.38], shade: [0.55, 0.44, 0.36], floor: [[0.52, 0.36, 0.20], [0.20, 0.15, 0.035]], mossy: 0.22, damp: 0.2, leaf: [1.75, 0.98, 0.16], litter: 1, core: '#ffcf4a', flow: '#b85cff', hall: true, gold: true },
  crossfire: { mood: 'cinder', sky: 'dusk', sheet: 'evening', spin: -93, day: [1.15, 0.60, 0.32], shade: [0.34, 0.29, 0.33], floor: [[0.21, 0.175, 0.155], [0.050, 0.042, 0.028]], mossy: 0.10, damp: 0.9, leaf: [1.0, 0.44, 0.24], litter: 0.7, core: '#ff8f4a', flow: '#ff5cae', bare: 0.6 },
};
const PROPS = ['rock_moss_set_01', 'rock_moss_set_02', 'fern_02', 'shrub_04', 'weed_plant_02', 'shrub_sorrel_01', 'grass_medium_02', 'dead_tree_trunk_02', 'pine_roots', 'island_tree_02', 'dry_branches_medium_01', 'namaqualand_stones_01'];
const RUINS = ['slabs', 'blocks', 'gate', 'hall', 'column', 'roof', 'steps', 'lantern', 'balustrade', 'plinth', 'timber'];
let kit = null;
/** Every model the groves use, loaded once. */
export const loadGarden = () => (kit ||= Promise.all([...PROPS.map(async (n) => [n, await parts(`props/${n}.glb`)]), ...RUINS.map(async (n) => [`arch_${n}`, await parts(`arch/${n}.glb`)]), (async () => ['elder', await parts('elder/elder.glb')])(), (async () => ['shrine', await parts('garden/shrine.glb')])()]).then(Object.fromEntries));
const file = (n) => new URL(n, ROOT).href, bitmaps = new THREE.ImageBitmapLoader().setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
const picture = (n) => progress.track(bitmaps.loadAsync(file(n))).then((i) => { const t = new THREE.Texture(i); t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.anisotropy = 4; t.needsUpdate = true; return uploadOnce(t); });
const sheets = new Map();
/** The forest's pictures (tools/forge/groves.py), shared with the race circuit. */
const loadSheet = (name) => { if (!sheets.has(name)) sheets.set(name, Promise.all([fetch(file(`${name}_trees.json`)).then((r) => r.json()), picture(`${name}_trees.webp`), name === 'rain' ? null : picture(`${name}_trees_sun.webp`)]).then(([j, sky, sun]) => { const cells = new Float32Array(13 * 7 * 4); j.kinds.forEach((k, r) => { k.cells.forEach((c, i) => cells.set(c, (r * 13 + i) * 4)); cells.set([k.w, k.h, 0, 0], (r * 13 + 12) * 4); }); const table = new THREE.DataTexture(cells, 13, 7, THREE.RGBAFormat, THREE.FloatType); table.needsUpdate = true; return { sky, sun, table, gain: j.gain }; })); return sheets.get(name); };

/** Height of the floor: near level where the fight is, climbing into the wood. */
export function floorAt(x, z) {
  const d = Math.hypot(Math.max(0, Math.abs(x) - HX - 1), Math.max(0, Math.abs(z) - HZ - 1));
  return fbm(x * 0.32, z * 0.32, 3) * 0.05 + smooth(0, 9, d) * (0.45 + fbm(x * 0.09 + 5, z * 0.09, 3) * 1.3) + smooth(6, 60, d) * 9;
}

// ------------------------------------------------------------------ surfaces
const NOISE = noiseTexture(256, 11);
/** Soft noise 0..1 looked up from a sheet: about one bump a metre at k = 1. Four channels, four patterns. */
const nz = (p, k, ch = 'r') => texture(NOISE, p.mul(k / 8))[ch];
/** A flat place for noise on standing things. */
const slant = () => vec2(positionWorld.x.add(positionWorld.y.mul(0.37)), positionWorld.z.add(positionWorld.y.mul(0.61)));
const lum = (c) => c.dot(vec3(0.3, 0.59, 0.11));
const away = () => positionWorld.sub(cameraPosition).length();
/** One scan wrapped round a shape from three sides. */
const wrap = (t, k) => { const w = pow(normalWorldGeometry.abs(), vec3(4)), n = w.div(w.x.add(w.y).add(w.z)), p = positionWorld.mul(k); return texture(t, p.zy).mul(n.x).add(texture(t, p.xz).mul(n.y)).add(texture(t, p.xy).mul(n.z)); };
/** Moss gathers where rain does: on top, low down, in the shade of a crease. */
const mossOn = (amount, ao) => { const n = nz(slant(), 0.9), f = nz(slant(), 5.3, 'g'); return smoothstep(0.52, 0.86, normalWorld.y.mul(0.42).add(n.mul(0.5)).add(f.mul(0.24)).add(smoothstep(2.6, 0, positionWorld.y).mul(0.26)).add(float(1).sub(ao).mul(0.12)).add(float(amount).sub(0.5).mul(0.7))); };
const MOSS = vec3(0.052, 0.082, 0.014);

export function bark(mossy, tint = [1, 1, 1]) {
  const m = new THREE.MeshStandardNodeMaterial(), s = scan('bark_brown_02', 8), g = scan('leafy_grass', 4), ao = vertexColor().r, p = positionWorld;
  const w = pow(normalWorldGeometry.abs().mul(vec3(1, 0.35, 1)), vec3(3)), n = w.div(w.x.add(w.y).add(w.z)), k = 0.42, A = texture(s.a, vec2(p.z, p.y).mul(k)).mul(n.x).add(texture(s.a, p.xz.mul(k)).mul(n.y)).add(texture(s.a, vec2(p.x, p.y).mul(k)).mul(n.z)), N = texture(s.n, vec2(p.z, p.y).mul(k)).mul(n.x).add(texture(s.n, p.xz.mul(k)).mul(n.y)).add(texture(s.n, vec2(p.x, p.y).mul(k)).mul(n.z));
  const moss = mossOn(mossy, ao), fuzz = lum(wrap(g.a, 0.9).rgb).div(0.2).clamp(0.3, 2);
  m.colorNode = mix(A.rgb.mul(vec3(...tint)).mul(0.72), MOSS.mul(fuzz), moss).mul(ao.mul(0.55).add(0.45)); m.roughnessNode = mix(N.b.mul(0.35).add(0.55).sub(world.wet.mul(0.2)), float(0.95), moss); m.aoNode = ao.mul(ao); m.metalnessNode = float(0);
  m.maskNode = OPEN.w.lessThan(0.5).or(positionWorld.y.lessThan(2.3)).or(positionWorld.xz.dot(OPEN.xz).lessThan(-HZ - 1));
  const bump = N.xy.mul(2).sub(1).mul(1.5); m.normalNode = normalView.add(transformNormalToView(vec3(bump.x.mul(n.z), bump.y, bump.x.mul(n.x)))).normalize();
  return m;
}

/** The forest floor: needles and leaves, moss in drifts, mud where feet go, water in the hollows. */
function floor(L) {
  const m = new THREE.MeshStandardNodeMaterial(), a = scan('leaves_forest_ground', 8), b = scan('forest_ground_04', 8), g = scan('leafy_grass', 8), mud = scan('brown_mud_leaves_01', 8), road = attribute('road', 'float'), p = positionWorld.xz;
  const n1 = nz(p, 0.16), n2 = nz(p, 0.63, 'g'), n3 = nz(p, 3.1, 'b');
  const A = texture(a.a, p.mul(0.42)), An = texture(a.n, p.mul(0.42)), B = texture(b.a, p.mul(0.30)), Bn = texture(b.n, p.mul(0.30)), G = texture(g.a, p.mul(0.55)), Gn = texture(g.n, p.mul(0.55)), M = texture(mud.a, p.mul(0.36)), Mn = texture(mud.n, p.mul(0.36));
  const [dirt, moss] = L.floor, litter = smoothstep(0.62, 0.30, n1.add(n3.mul(0.18)).add(float(0.5 - L.litter).mul(0.6))), green = smoothstep(0.42, 0.60, n2.mul(0.55).add(n1.mul(0.4)).add(n3.mul(0.16)).add(float(L.mossy - 0.5).mul(0.55))).mul(road.oneMinus());
  const soil = mix(B.rgb.mul(vec3(...dirt)).mul(2.1), A.rgb.mul(vec3(...dirt)).mul(2.6), litter), lawnish = vec3(...moss).mul(lum(G.rgb).div(0.2).clamp(0.25, 2.2)).mul(1.35), track = M.rgb.mul(vec3(...dirt)).mul(1.7);
  const broad = nz(p, 0.075, 'a'), c = mix(mix(soil, lawnish, green.mul(smoothstep(0.72, 0.42, broad).mul(0.65).add(0.35))), track, road.mul(0.85)).mul(broad.mul(0.5).add(0.72)), high = mix(A.a, B.a, 0.5), low = smoothstep(0.55, 0.36, n1.mul(0.5).add(n2.mul(0.35)).add(high.mul(0.22)).add(float(1 - L.damp).mul(0.42))), pool = low.mul(smoothstep(0.1, 0.5, road.add(0.35))).mul(L.damp);
  m.colorNode = c.mul(mix(float(1), float(0.42), pool)).mul(mix(float(1), float(0.72), float(L.damp))); m.metalnessNode = float(0);
  m.roughnessNode = mix(mix(float(0.94), float(0.66), float(L.damp)).sub(n3.mul(0.1)), float(0.05), smoothstep(0.35, 0.8, pool));
  const N = mix(mix(Bn.xy, An.xy, litter), mix(Gn.xy, Mn.xy, road), max(green, road)).mul(2).sub(1).mul(mix(float(1.25), float(0.05), smoothstep(0.3, 0.75, pool))).mul(smoothstep(46, 7, away()).mul(0.8).add(0.2));
  m.normalNode = transformNormalToView(normalWorldGeometry.add(vec3(N.x, 0, N.y.negate())).normalize()); m.aoNode = mix(An.a, Gn.a, green).mul(0.6).add(0.4);
  return m;
}

/** The standing forest: each tree a photograph from the side you see it, dimmed toward its foot. */
function wood(L, sheet, shadowDir = null) {
  const T = attribute('aTree', 'vec4'), size = attribute('aSize', 'float'), corner = attribute('position', 'vec3'), kind = T.w.floor(), luck = T.w.fract(), base = T.xyz, eye = shadowDir ? base.add(shadowDir.mul(100)) : cameraPosition;
  const dx = eye.x.sub(base.x), dz = eye.z.sub(base.z), l = vec2(dx, dz).length().max(0.001), dir = vec2(dx, dz).div(l), turn = dir.y.negate().atan(dir.x).div(TAU).add(1).mul(12).add(luck.mul(2.99).floor().sub(1)).add(24 - (L.spin || 0) / 30), i0 = turn.floor().mod(12), i1 = turn.floor().add(1).mod(12);
  const cell = (i) => texture(sheet.table, vec2(i.add(0.5).div(13), kind.add(0.5).div(7)), 0), D = texture(sheet.table, vec2(12.5 / 13, kind.add(0.5).div(7)), 0), up = corner.y, side = corner.x;
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }); m.positionNode = Fn(() => { const p = base.add(vec3(dir.y, 0, dir.x.negate()).mul(side.mul(D.x).mul(size))).add(vec3(0, up.mul(D.y).mul(size).sub(0.2), 0)).toVar(); positionPrevious.assign(p); return p; })();
  const R0 = cell(i0).toVarying(), R1 = cell(i1).toVarying(), st = vec2(side.add(0.5), up.oneMinus()).toVarying(), k = smoothstep(0.25, 0.75, turn.fract()).toVarying(), u0 = R0.xy.add(st.mul(R0.zw)), u1 = R1.xy.add(st.mul(R1.zw)), s0 = texture(sheet.sky, u0), s1 = texture(sheet.sky, u1), a = mix(s0.a, s1.a, k);
  if (shadowDir) { m.maskNode = a.greaterThan(0.42); m.colorNode = vec3(0); return m; }
  const far = away(), aside = base.xz.dot(OPEN.xz).add(HZ + 2.5).toVarying(); m.maskNode = a.mul(smoothstep(12, 90, far).mul(0.4).add(1.15)).greaterThan(0.44).and(OPEN.w.lessThan(0.5).or(aside.lessThan(0)));
  const lift = up.toVarying(), pick = luck.toVarying(), sort = kind.toVarying(), both = (p, q) => pow(mix(p.rgb.mul(s0.a), q.rgb.mul(s1.a), k).div(a.max(0.05)), vec3(2.2));
  let c = both(s0, s1).mul(sheet.gain[0]).mul(vec3(...L.shade)).mul(smoothstep(-0.1, 1, lift).mul(0.75).add(0.25)).mul(2.1); if (sheet.sun) c = c.add(both(texture(sheet.sun, u0), texture(sheet.sun, u1)).mul(sheet.gain[1]).mul(vec3(...L.day)).mul(smoothstep(0.15, 0.95, lift)).mul(1.15));
  const broad = sort.greaterThan(3.5); m.colorNode = c.mul(select(broad, vec3(...L.leaf).mul(1.5), mix(vec3(1), vec3(...L.leaf).mul(1.3), 0.25))).mul(mix(float(0.7), float(1.15), pick)); return m;
}

/** Short grass in drifts, coloured by the season, bent aside by whoever walks through it. */
function blades(L, walkers) {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide }), R = attribute('aRoot', 'vec4'), T = attribute('aTall', 'float'), g = attribute('position', 'vec3'), h = attribute('aH', 'float'), c = R.w.cos(), s = R.w.sin();
  m.positionNode = Fn(() => { const foot = R.xyz.toVar(), x = g.x.mul(c).sub(g.z.mul(s)), z = g.x.mul(s).add(g.z.mul(c)), sway = sin(time.mul(1.4).add(R.x.mul(0.9)).add(R.z.mul(0.7))).mul(0.06), push = vec2(0).toVar(); for (let i = 0; i < 3; i++) { const w = walkers.element(i), d = foot.xz.sub(w.xz), r = d.length().max(0.01); push.addAssign(d.div(r).mul(smoothstep(w.w.mul(1.1).add(0.25), 0.05, r)).mul(0.34)); } const p = foot.add(vec3(x.mul(T.add(0.5)), g.y.mul(T), z.mul(T.add(0.5)))).add(vec3(push.x.add(sway.mul(T)), push.length().mul(-0.35).mul(T), push.y).mul(h.mul(h))).toVar(); positionPrevious.assign(p); return p; })();
  const tip = h.toVarying(), luck = texture(NOISE, R.xz.mul(0.24), 0).a.toVarying(), base = vec3(...L.floor[1]).mul(1.5), dry = vec3(0.17, 0.125, 0.05);
  const col = mix(base, dry, luck.mul(luck).mul(L.gold ? 1.3 : L.bare ? 1.1 : 0.55).clamp(0, 1)).mul(mix(float(0.35), float(2.0), tip)); m.colorNode = col; m.roughnessNode = float(0.75).sub(world.wet.mul(0.25)); m.metalnessNode = float(0); m.aoNode = tip.mul(0.7).add(0.3);
  m.emissiveNode = col.mul(vec3(...L.day)).mul(pow(max(positionWorld.sub(cameraPosition).normalize().dot(SUN), 0), 4)).mul(tip).mul(0.9); m.normalNode = transformNormalToView(vec3(c.mul(0.35), 1, s.mul(0.35)).normalize()); return m;
}


/** Leaves on the ground: curled, veined, each its own shade of the season. */
function fallen(L) {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide }), at_ = attribute('uv', 'vec2').sub(0.5).mul(2), k = attribute('aLuck', 'float').toVarying(), wide = at_.x.abs(), long = at_.y;
  m.maskNode = wide.lessThan(float(0.62).mul(float(1).sub(long.mul(long))).mul(long.mul(0.25).add(1)).add(sin(long.mul(26)).abs().mul(0.05))); const vein = smoothstep(0.06, 0.0, wide).add(smoothstep(0.10, 0.0, long.mul(3.2).add(wide.mul(1.6)).fract().sub(0.5).abs()).mul(0.35));
  const a = L.gold ? vec3(0.52, 0.30, 0.035) : L.bare ? vec3(0.16, 0.050, 0.022) : vec3(0.20, 0.115, 0.045), b = L.gold ? vec3(0.34, 0.13, 0.025) : vec3(0.095, 0.055, 0.030); m.colorNode = mix(b, a, k).mul(vein.mul(0.35).add(0.75)); m.roughnessNode = float(0.62).sub(world.wet.mul(0.3)); m.metalnessNode = float(0); m.emissiveNode = through(a.mul(1.4), { thin: 0.55, tight: 2 }).mul(vein.mul(-0.4).add(1)); return m;
}

/** Light that has come through leaves: a sheet of holes high overhead that only the sun can see. */
function gobo(L) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), p = positionWorld.xz, sway = vec2(sin(time.mul(0.31)), sin(time.mul(0.23).add(1))).mul(0.35), q = p.add(sway);
  const big = nz(q, 0.115), mid = nz(q, 0.42, 'g'), leaf = nz(q, 2.1, 'b');
  m.colorNode = vec3(0); m.maskNode = big.mul(0.62).add(mid.mul(0.30)).add(leaf.mul(0.20)).greaterThan(float(0.495 + (L.bare ?? 0) * 0.12).add(OPEN.w.mul(0.055))); return m;
}

export class Garden {
  /** @param {object} map one of MAPS */
  constructor(map, { tier = 2 } = {}) {
    Object.assign(this, { map, tier, look: GROVES[map.id], group: new THREE.Group(), solids: [], turf: [] });
    this.walkers = uniformArray(Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 999, 0.01)), 'vec4'); this.power = uniform(2.6); this.kept = [];
  }

  /** Plants keep off the lanterns: hide what stands where one is raised. */
  shear(cells) { const near = cells.map(([x, y]) => [mx(x), mz(y)]); for (const k of this.kept) { let n = 0; for (const p of k.all) if (!near.some(([a, b]) => (p.elements[12] - a) ** 2 + (p.elements[14] - b) ** 2 < 3.4)) k.mesh.setMatrixAt(n++, p); k.mesh.count = n; k.mesh.instanceMatrix.needsUpdate = true; } }

  async build() {
    const [A, sheet] = await Promise.all([loadGarden(), loadSheet(this.look.sheet)]), { map, look, group, tier } = this, seed = [...map.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0, r = rng(seed), dense = [0.35, 0.65, 1][tier]; this.r = r; this.A = A;
    world.wet.value = look.damp * 0.8; group.add(this.land()); this.stone = hewn({ tint: look.gold ? [0.47, 0.41, 0.33] : [0.36, 0.36, 0.34], mossy: look.mossy * 0.75, size: 1.5 }); this.beam = timber({ lacquer: 0.12 }); this.bark = bark(look.mossy * 0.95, look.bare ? [0.55, 0.42, 0.38] : [1, 0.95, 0.88]);
    this.pave(r); this.landmarks(); this.giants(r); this.ruins(r); this.undergrowth(r, dense); this.carpet(r, dense); this.forest(r, dense, sheet); return this;
  }

  put(g, m, l, o) { return many(this.group, g, m, l, o); }
  road(x, z) { return roadDistance(this.map, x, z); }

  land() {
    const xs = [], zs = [], line = (half, out) => { const l = []; for (let v = -half; v <= half + 0.01; v += 0.5) l.push(v); for (let k = 1, v = half; v < half + 100; k++) { v += 0.5 * 1.15 ** k; l.push(v); l.unshift(-v); } out.push(...l); }; line(HX, xs); line(HZ, zs);
    const n = xs.length, m = zs.length, pos = new Float32Array(n * m * 3), road = new Float32Array(n * m), idx = [];
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const k = j * n + i, x = xs[i], z = zs[j], d = this.road(x, z) + fbm(x * 0.7, z * 0.7, 2) * 0.4; pos.set([x, floorAt(x, z) - (1 - smooth(1.2, 2.3, d)) * 0.07, z], k * 3); road[k] = 1 - smooth(1.2, 2.6, d); }
    for (let j = 0; j < m - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('road', new THREE.BufferAttribute(road, 1)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * m * 2), 2)); g.setIndex(idx); g.computeVertexNormals(); const mesh = new THREE.Mesh(g, floor(this.look)); mesh.receiveShadow = true; return mesh;
  }

  /** Flagstones along the road, heaved and gapped by four hundred years of roots. */
  pave(r) {
    const S = Object.values(this.A.arch_slabs).map((p) => p[0].geometry), box = S.map((g) => { g.computeBoundingBox(); return g.boundingBox.getSize(new THREE.Vector3()); }), lists = S.map(() => []), taken = [];
    for (const pts of this.map.paths) for (let s = 0; s < pts.length - 1; s++) {
      const ax = mx(pts[s][0]), az = mz(pts[s][1]), bx = mx(pts[s + 1][0]), bz = mz(pts[s + 1][1]), len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len, yaw = Math.atan2(dx, dz);
      for (let u = -1.4; u < len + 1.4; u += 0.98) for (let c = -1; c <= 1; c++) {
        const x = ax + dx * u - dz * c * 1.02 + (r() - 0.5) * 0.12, z = az + dz * u + dx * c * 1.02 + (r() - 0.5) * 0.12; if (r() < 0.055 + Math.abs(c) * 0.05 || taken.some(([a, b]) => (a - x) ** 2 + (b - z) ** 2 < 0.62)) continue; taken.push([x, z]);
        const k = Math.floor(r() * S.length), turn = Math.floor(r() * 4) * Math.PI / 2, sx = 0.99 / box[k].x, sz = 0.99 / box[k].z, q = turn % Math.PI > 0.1;
        lists[k].push(at(x, floorAt(x, z) - 0.03 + (r() - 0.5) * 0.05 - Math.abs(c) * 0.012, z, [(r() - 0.5) * 0.07, yaw + turn + (r() - 0.5) * 0.05, (r() - 0.5) * 0.07], [q ? sz * 0.97 : sx, 0.9 + r() * 0.3, q ? sx * 0.97 : sz]));
      }
    }
    lists.forEach((l, i) => this.put(S[i], this.stone, l, { split: 24 }));
  }

  /** The gate the Gloom come through, and the shrine they come for. */
  landmarks() {
    const { map, look, A } = this, dark = hewn({ tint: [0.24, 0.24, 0.24], mossy: look.mossy, size: 1.6 });
    this.gates = map.paths.map(([[x, y], [nx, ny]]) => { const dx = Math.sign(nx - x), dz = Math.sign(ny - y); return { x: mx(x) - dx * 1.5, z: mz(y) - dz * 1.5, yaw: Math.atan2(dx, dz) }; });
    const spots = this.gates.map((g) => at(g.x, floorAt(g.x, g.z) - 0.15, g.z, g.yaw, 0.98)); for (const n of ['stone', 'crown']) this.put(A.arch_gate[n][0].geometry, n === 'crown' ? this.beam : dark, spots);
    this.gates.forEach((g) => { for (const s of [-1, 1]) this.solids.push({ x: g.x + Math.cos(g.yaw) * s * 2.6, z: g.z - Math.sin(g.yaw) * s * 2.6, r: 0.7, h: 6 }); });
    const end = map.paths[0].at(-1), prev = map.paths[0].at(-2), yaw = Math.atan2(prev[0] - end[0], prev[1] - end[1]), c = this.core = { x: mx(end[0]), z: mz(end[1]), yaw }, big = CELL * 1.12, here = [at(c.x, 0, c.z, yaw, big)];
    this.shine = crystal(look.core, this.power, { clear: 0.18 }); const gold = brass({ scale: big }), old = hewn({ tint: [0.40, 0.39, 0.36], mossy: look.mossy * 0.8, scale: big }); for (const [n, m] of [['stone', old], ['stem', this.beam], ['leaf', leaves([0.05, 0.09, 0.02])], ['brass', gold]]) this.put(A.shrine[n][0].geometry, m, here);
    this.heart = new THREE.Mesh(A.shrine.crystal[0].geometry, this.shine); this.heart.scale.setScalar(big * 1.05); this.heart.position.set(c.x, 2.5, c.z); this.heart.castShadow = false; this.group.add(this.heart); this.solids.push({ x: c.x, z: c.z, r: 1.5, h: 3 });
    // behind the shrine, what is left of the hall that was built to keep it
    if (look.hall) { const b = [-Math.sin(yaw), -Math.cos(yaw)], x = c.x + b[0] * 13, z = c.z + b[1] * 13, y = floorAt(x, z) - 0.4, l = [at(x, y, z, yaw, 1.0)]; this.put(A.arch_hall.base[0].geometry, dark, l); this.put(A.arch_hall.wood[0].geometry, this.beam, l); const R = [at(x, y, z, yaw, 1.0)]; this.put(A.arch_roof.wood[0].geometry, this.beam, R); this.put(A.arch_roof.tiles[0].geometry, tiles(), R); this.put(A.arch_roof.ridge[0].geometry, dark, R); }
  }

  /** The old trees, close enough to touch. They stand off the board, and lean over it. */
  giants(r) {
    const E = this.A.elder, spots = [], ok = (x, z, gap) => this.road(x, z) > 3.4 && spots.every(([a, b]) => Math.hypot(a - x, b - z) > gap) && Math.hypot(x - this.core.x, z - this.core.z) > 7.5 && this.gates.every((g) => Math.hypot(x - g.x, z - g.z) > 4.6);
    for (let t = 0; t < 4000 && spots.length < 46; t++) { const x = (r() - 0.5) * 2 * (HX + 20), z = (r() - 0.5) * 2 * (HZ + 20), on = Math.abs(x) < HX - 0.5 && Math.abs(z) < HZ - 0.5; if (on || !ok(x, z, 5.4)) continue; spots.push([x, z]); }
    const lists = [[], [], []]; for (const [x, z] of spots) { const k = Math.floor(r() * 3), s = 0.82 + r() * 0.5; lists[k].push(at(x, floorAt(x, z) - 0.15, z, r() * TAU, [s, s * (1.25 + r() * 0.35), s])); this.solids.push({ x, z, r: [1.5, 1.15, 1.9][k] * s, h: 9 }); }
    lists.forEach((l, i) => this.put(E[`elder${i}`][0].geometry, this.bark, l, { split: 6 })); this.trees = spots;
    const down = [], stumps = []; for (let t = 0; t < 400 && down.length < 5; t++) { const x = (r() - 0.5) * 2 * (HX + 12), z = (r() - 0.5) * 2 * (HZ + 12); if (Math.abs(x) < HX + 1.5 && Math.abs(z) < HZ + 1.5) continue; down.push(at(x, floorAt(x, z) - 0.1, z, r() * TAU, 0.8 + r() * 0.4)); } for (let t = 0; t < 400 && stumps.length < 9; t++) { const x = (r() - 0.5) * 2 * (HX + 9), z = (r() - 0.5) * 2 * (HZ + 9); if ((Math.abs(x) < HX && Math.abs(z) < HZ) || !ok(x, z, 3)) continue; stumps.push(at(x, floorAt(x, z) - 0.1, z, r() * TAU, 0.7 + r() * 0.5)); }
    this.put(E.fallen[0].geometry, this.bark, down); this.put(E.stump[0].geometry, this.bark, stumps);
  }

  /** Boulders on the blocked cells, broken columns and walls, stone lanterns along the way. */
  ruins(r) {
    const { A, map, look } = this, cells = roadCells(map), rock = (m) => scanned(m, { mossy: look.mossy, tint: look.gold ? [1.2, 1.0, 0.78] : [1.0, 1.0, 0.96], grey: 0.4, wet: look.damp }), sets = (n) => Object.values(A[n]), rocks = map.rocks.filter(([x, y]) => !cells.has(y * W + x)).map(([x, y]) => [mx(x), mz(y)]);
    const kinds = sets('rock_moss_set_01'), lists = kinds.map(() => []); rocks.forEach(([x, z]) => { lists[Math.floor(r() * kinds.length)].push(at(x, floorAt(x, z) - 0.4, z, [(r() - 0.5) * 0.5, r() * TAU, (r() - 0.5) * 0.5], 1.25 + r() * 0.35)); this.solids.push({ x, z, r: 1.45, h: 1.8 }); });
    for (let i = 0; i < 40; i++) { const x = (r() - 0.5) * 2 * (HX + 15), z = (r() - 0.5) * 2 * (HZ + 15); if (Math.abs(x) < HX + 0.5 && Math.abs(z) < HZ + 0.5) continue; if (this.road(x, z) < 3) continue; lists[Math.floor(r() * kinds.length)].push(at(x, floorAt(x, z) - 0.5, z, [(r() - 0.5) * 0.8, r() * TAU, (r() - 0.5) * 0.8], 0.8 + r() * 1.9)); }
    kinds.forEach((p, i) => this.put(p[0].geometry, rock(p[0].material), lists[i]));
    const edge = (n, out) => { const l = []; for (let t = 0; t < 900 && l.length < n; t++) { const x = (r() - 0.5) * 2 * (HX + out), z = (r() - 0.5) * 2 * (HZ + out); if ((Math.abs(x) < HX + 0.4 && Math.abs(z) < HZ + 0.4) || this.road(x, z) < 3.2 || this.trees.some(([a, b]) => Math.hypot(a - x, b - z) < 2.6) || l.some((q) => Math.hypot(q[0] - x, q[1] - z) < 5)) continue; l.push([x, z]); } return l; };
    const cols = edge(9, 6); this.put(A.arch_column.column[0].geometry, this.stone, cols.slice(0, 4).map(([x, z]) => at(x, floorAt(x, z) - 0.2, z, [(r() - 0.5) * 0.10, r() * TAU, (r() - 0.5) * 0.10], 0.95))); this.put(A.arch_column.columnBroken[0].geometry, this.stone, cols.slice(4).map(([x, z]) => at(x, floorAt(x, z) - 0.2, z, r() * TAU, 0.95)));
    const B = sets('arch_blocks'), bl = B.map(() => []); for (const [x, z] of edge(16, 8)) for (let k = 0; k < 4; k++) { const a = x + (r() - 0.5) * 2.4, b = z + (r() - 0.5) * 2.4; bl[Math.floor(r() * B.length)].push(at(a, floorAt(a, b) - 0.12, b, [(r() - 0.5) * 0.6, r() * TAU, (r() - 0.5) * 0.6], 0.8 + r() * 0.7)); } B.forEach((p, i) => this.put(p[0].geometry, this.stone, bl[i]));
    // little stone lanterns at the turns of the road, still lit
    const lit = []; for (const pts of map.paths) pts.forEach(([x, y], i) => { if (!i || i === pts.length - 1) return; const [px, py] = pts[i - 1], [nx, ny] = pts[i + 1], ox = Math.sign(x - px) - Math.sign(nx - x), oz = Math.sign(y - py) - Math.sign(ny - y), a = mx(x) + ox * 2.35, b = mz(y) + oz * 2.35; if (this.road(a, b) > 1.8) lit.push([a, b]); }); this.put(A.arch_lantern.lantern[0].geometry, this.stone, lit.map(([x, z]) => at(x, floorAt(x, z) - 0.06, z, r() * TAU, 0.86))); this.lit = lit; for (const [x, z] of lit) this.solids.push({ x, z, r: 0.45, h: 1.8 });
  }

  /** Ferns, clover, grasses and saplings; thick beyond the board, low upon it. */
  undergrowth(r, dense) {
    const { A, look } = this, green = (o) => (m) => foliage(m, { tint: look.leaf.map((v) => v * 0.9), sway: 0.04, height: 0.4, through: 0.8, ...o }), core = this.core;
    const sow = (name, n, lo, hi, mat, { on = 0, off = 14, clear = 2.0, cast = false, tilt = 0.14, sink = 0.04, wild = 1 } = {}) => {
      const kinds = Object.values(A[name]).flat(), lists = kinds.map(() => []);
      for (let t = 0, k = 0; t < n * 30 && k < n; t++) { const x = (r() - 0.5) * 2 * (HX + off), z = (r() - 0.5) * 2 * (HZ + off), inside = Math.abs(x) < HX && Math.abs(z) < HZ; if (inside && r() > on) continue; if (this.road(x, z) < clear || Math.hypot(x - core.x, z - core.z) < 3.4 || fbm(x * 0.13 + n, z * 0.13, 2) < -0.12) continue; const s = (lo + r() * (hi - lo)) * (inside ? 0.62 : wild); lists[Math.floor(r() * kinds.length)].push(at(x, floorAt(x, z) - sink * s, z, [(r() - 0.5) * tilt, r() * TAU, (r() - 0.5) * tilt], s)); k++; }
      kinds.forEach((p, i) => { if (!lists[i].length) return; const m = new THREE.InstancedMesh(p.geometry, mat(p.material), lists[i].length); lists[i].forEach((q, j) => m.setMatrixAt(j, q)); m.castShadow = cast && this.tier > 0; m.receiveShadow = true; m.computeBoundingSphere(); this.group.add(m); this.kept.push({ mesh: m, all: lists[i] }); });
    };
    sow('fern_02', 420 * dense, 1.0, 2.3, green({ height: 0.5 }), { on: 0.12, cast: true, clear: 1.9 }); sow('shrub_sorrel_01', 620 * dense, 1.1, 2.3, green({ tint: [0.55, 0.85, 0.36], height: 0.2 }), { on: 0.55, clear: 1.6, off: 9 });
    sow('grass_medium_02', 1500 * dense, 0.9, 1.9, green({ tint: look.gold ? [1.2, 0.9, 0.4] : [0.62, 0.86, 0.38], height: 0.3 }), { on: 0.6, clear: 1.35, off: 10 }); sow('weed_plant_02', 260 * dense, 1.0, 2.4, green({ height: 0.4 }), { on: 0.08 }); sow('shrub_04', 240 * dense, 2.6, 6.5, green({ height: 0.6, tint: look.leaf.map((v) => v * 0.7) }), { on: 0, off: 20, clear: 3.6, cast: true, sink: 0.05 });
    const twigs = Object.values(A.dry_branches_medium_01).flat(), tl = twigs.map(() => []); for (let i = 0; i < 90 * dense; i++) { const x = (r() - 0.5) * 2 * (HX + 7), z = (r() - 0.5) * 2 * (HZ + 7); if (this.road(x, z) < 1.7) continue; tl[Math.floor(r() * twigs.length)].push(at(x, floorAt(x, z) + 0.01, z, r() * TAU, 0.8 + r() * 0.9)); } twigs.forEach((p, i) => this.put(p.geometry, scanned(p.material, { mossy: 0.3, wet: look.damp }), tl[i], { cast: false }));
    // one great crooked tree by the gate and another by the shrine, scanned leaf by leaf
    const T = [[this.gates[0].x + 4.5, -HZ - 3.6], [core.x - 3.5, -HZ - 5.2]].map(([x, z]) => at(x, floorAt(x, z) - 0.3, z, r() * TAU, 3.0 + r() * 0.5));
    for (const p of Object.values(A.island_tree_02).flat()) this.put(p.geometry, /leaves/.test(p.material.name) ? foliage(p.material, { tint: look.leaf.map((v) => v * 1.05), sway: 0.02, height: 2.6, cut: 0.4, through: 0.9 }) : scanned(p.material, { mossy: look.mossy, tint: [0.62, 0.55, 0.48], wet: look.damp }), T, { split: 99 });
  }

  /** What covers the ground itself: grass in drifts, and leaves. */
  carpet(r, dense) {
    const L = this.look, P = [], Hh = [], X = [], n = this.tier >= 2 ? 12 : 7; for (let b = 0; b < n; b++) { const q = Math.sqrt(r()) * 0.16, a = r() * TAU, x = Math.cos(a) * q, z = Math.sin(a) * q, t = r() * TAU, h = 0.5 + r() * 0.7, w = 0.006 + r() * 0.005, lean = 0.15 + r() * 0.45, cx = Math.cos(t), cz = Math.sin(t), k = P.length / 3; for (const [f, y, u] of [[1, 0, 0], [0.8, 0.5, 0.28], [0, 1, 1]]) { const bx = x - cz * lean * u * h, bz = z + cx * lean * u * h; if (f) { P.push(bx - cx * w * f, y * h, bz - cz * w * f, bx + cx * w * f, y * h, bz + cz * w * f); Hh.push(y, y); } else { P.push(bx, y * h, bz); Hh.push(1); } } X.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4); }
    const pos = new THREE.Float32BufferAttribute(P, 3), hh = new THREE.Float32BufferAttribute(Hh, 1), mat = blades(L, this.walkers), size = 9, per = 17 * dense * (L.bare ? 0.35 : L.gold ? 0.6 : 1);
    for (let gx = -HX - 9; gx < HX + 9; gx += size) for (let gz = -HZ - 9; gz < HZ + 9; gz += size) { const rows = [], tall = []; for (let i = 0; i < size * size * per; i++) { const x = gx + r() * size, z = gz + r() * size, d = this.road(x, z), drift = fbm(x * 0.17 + 2, z * 0.17, 2) + fbm(x * 0.6, z * 0.6, 2) * 0.4; if (d < 1.15 + r() * 0.35 || drift < -0.06 || Math.hypot(x - this.core.x, z - this.core.z) < 3.3) continue; const on = Math.abs(x) < HX && Math.abs(z) < HZ; rows.push(x, floorAt(x, z) - 0.02, z, r() * TAU); tall.push((on ? 0.10 + r() * 0.13 : 0.18 + r() * 0.30) * (0.7 + Math.min(0.8, Math.max(0, drift) * 1.5))); } if (!rows.length) continue;
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', pos); g.setAttribute('aH', hh); g.setIndex(X); g.setAttribute('aRoot', new THREE.InstancedBufferAttribute(new Float32Array(rows), 4)); g.setAttribute('aTall', new THREE.InstancedBufferAttribute(new Float32Array(tall), 1)); g.instanceCount = tall.length; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(gx + size / 2, 0.5, gz + size / 2), size * 0.8); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.turf.push([m, tall.length]); this.group.add(m); }
    const count = Math.round((L.gold ? 9000 : L.bare ? 3000 : 5200) * dense), leaf = new THREE.PlaneGeometry(0.075, 0.11, 2, 2).rotateX(-Math.PI / 2), pp = leaf.attributes.position; for (let i = 0; i < pp.count; i++) pp.setY(i, (pp.getX(i) ** 2 * 6 + pp.getZ(i) ** 2 * 2.2) * 1.0); leaf.computeVertexNormals();
    const li = new THREE.InstancedMesh(leaf, fallen(L), count), luck = new Float32Array(count); for (let i = 0; i < count; i++) { const x = (r() - 0.5) * 2 * (HX + 7), z = (r() - 0.5) * 2 * (HZ + 7), s = 0.8 + r() * 1.1; li.setMatrixAt(i, at(x, floorAt(x, z) + (this.road(x, z) < 1.6 ? 0.075 : 0.02) + r() * 0.02, z, [(r() - 0.5) * 0.9, r() * TAU, (r() - 0.5) * 0.9], s)); luck[i] = r(); } leaf.setAttribute('aLuck', new THREE.InstancedBufferAttribute(luck, 1)); li.receiveShadow = true; li.computeBoundingSphere(); this.group.add(li);
    // grit and pebbles the road has shed, thickest along its edges, and bits of broken twig
    const bits = (g, tint, n, lo, hi, spread, flat) => {
      const m = new THREE.MeshStandardNodeMaterial(), grain = nz(slant(), 9), shade = nz(slant(), 2.3, 'g'); m.colorNode = mix(vec3(...tint), MOSS, smoothstep(0.55, 0.8, shade).mul(normalWorld.y.max(0)).mul(this.look.mossy ?? 0.5)).mul(grain.mul(0.9).add(0.5)); m.roughnessNode = float(0.9).sub(world.wet.mul(0.35)); m.metalnessNode = float(0);
      const o = new THREE.InstancedMesh(g, m, n); let k = 0; for (let t = 0; t < n * 30 && k < n; t++) { const x = (r() - 0.5) * 2 * (HX + 5), z = (r() - 0.5) * 2 * (HZ + 5), d = this.road(x, z); if (r() > Math.exp(-Math.abs(d - 1.5) * spread)) continue; const s = lo + (hi - lo) * r() ** 3; o.setMatrixAt(k++, at(x, floorAt(x, z) + (d < 1.3 ? 0.06 : 0.004) + s * flat, z, [(r() - 0.5) * 0.8, r() * TAU, (r() - 0.5) * 0.8], s)); }
      o.count = k; o.receiveShadow = true; o.computeBoundingSphere();       // too small for the shadow map: the contact shadows ground them
      this.group.add(o);
    };
    const pebble = new THREE.IcosahedronGeometry(1, 1), pq = pebble.attributes.position; for (let i = 0; i < pq.count; i++) { const k = 0.82 + 0.3 * Math.abs(Math.sin(pq.getX(i) * 5.3 + pq.getY(i) * 7.7 + pq.getZ(i) * 3.1)); pq.setXYZ(i, pq.getX(i) * k, pq.getY(i) * k * 0.55, pq.getZ(i) * k * 0.8); } pebble.computeVertexNormals();
    bits(pebble, L.gold ? [0.20, 0.165, 0.12] : [0.13, 0.125, 0.115], Math.round(1900 * dense), 0.012, 0.085, 0.9, 0.2); bits(new THREE.CylinderGeometry(0.035, 0.05, 1, 5).rotateZ(Math.PI / 2), [0.085, 0.055, 0.034], Math.round(900 * dense), 0.07, 0.34, 0.35, 0.05);
  }

  /** The wood all round, thinning into mist; and the leaves overhead that the light falls through. */
  forest(r, dense, sheet) {
    const rows = [], size = [], n = Math.round(2600 * (0.4 + dense * 0.6)), L = this.look;
    for (let t = 0; t < n * 12 && rows.length < n * 4; t++) { const a = r() * TAU, d = 7 + r() ** 1.5 * 88, x = Math.cos(a) * (HX + d * 0.95), z = Math.sin(a) * (HZ + d); const out = Math.hypot(Math.max(0, Math.abs(x) - HX), Math.max(0, Math.abs(z) - HZ)); if (out < 6.5 || (out < 16 && this.trees.some(([p, q]) => Math.hypot(p - x, q - z) < 2.4))) continue; const k = out < 14 && r() < 0.4 ? 6 : r() < (L.gold ? 0.8 : 0.34) ? 4 + (r() < 0.45 ? 1 : 0) : Math.floor(r() * 4); rows.push(x, floorAt(x, z), z, k + Math.min(0.999, r())); size.push((k === 6 ? 1 : 1.05) + r() * 0.5); }
    // crowns for the old trees: whole trees grown out of their heads
    if (!L.bare) for (const [x, z] of this.trees) for (let k = 0; k < 2; k++) { rows.push(x + (r() - 0.5) * 2.2, floorAt(x, z) + 6.2 + k * 1.6 + r(), z + (r() - 0.5) * 2.2, 4 + Math.min(0.999, r())); size.push(0.92 + r() * 0.4); }
    const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aTree', new THREE.InstancedBufferAttribute(new Float32Array(rows), 4)); g.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(size), 1)); g.instanceCount = size.length; return g; };
    const seen = new THREE.Mesh(quad(), wood(L, sheet)); seen.frustumCulled = false; this.group.add(seen);
    const roof = this.roof = new THREE.Mesh(new THREE.PlaneGeometry(150, 130).rotateX(-Math.PI / 2), gobo(L)); roof.position.y = 21; roof.castShadow = true; roof.layers.set(5); this.group.add(roof);
  }

  wet() { return -9; }
  /** From above, half the blades cover the same ground. */
  thin(k) { for (const [m, n] of this.turf) m.geometry.instanceCount = Math.max(1, Math.ceil(n * k)); }
  sun(dir) { SUN.value.copy(dir); }
  /** Clear the view from above. (x, z): the side the eye is on. */
  open(on, x = 0, z = 1) { OPEN.value.set(x, 0, z, on ? 1 : 0); }

  /** Frame by frame: the crystal turns and breathes. */
  update(t, movers, life = 1, flash = 0) { this.heart.rotation.y = t * 0.35; this.heart.position.y = 2.55 + Math.sin(t * 1.3) * 0.12; this.power.value = (0.35 + 0.75 * life) * (1 + Math.sin(t * 2.1) * 0.08) + flash * 7; for (let i = 0; i < 8; i++) { const v = this.walkers.array[i], q = movers[i]; if (q) v.set(q[0], 0, q[1], q[2]); else v.set(0, 0, 999, 0.01); } }
  dispose() { this.group.removeFromParent(); this.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); }); }
}
void H; void vec4;
