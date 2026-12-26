// The realm's surfaces. Scanned materials are mapped from three sides (no UVs needed) and layered:
// dressed stone with grime in its creases, bright worn edges, moss where water would sit; cast bronze
// gone green; weathered timber. The masks come from the vertex colours the forge baked:
// r = occlusion, g = edge wear (0.5 is flat), b = random per piece.
import * as THREE from 'three/webgpu';
import {
  Fn, abs, attribute, cameraViewMatrix, clamp, float, hash, instanceIndex, max, mix, mx_noise_float, normalWorldGeometry,
  dFdx, dFdy, interleavedGradientNoise, screenCoordinate,
  positionWorld, pow, smoothstep, sqrt, texture, vec2, vec3, vec4, uniform, positionLocal, sin, time, uv, normalMap, color,
  Loop, cos, fract, sign, normalViewGeometry, normalGeometry, positionGeometry, positionView, positionPrevious, cameraPosition,
} from 'three/tsl';
import { material as scan } from './assets.js';

/** Shared knobs: how wet the world is (0..1), and the wind. */
export const world = { wet: uniform(0.35), wind: uniform(new THREE.Vector2(0.8, 0.35)), gust: uniform(1) };

const mask = attribute('color', 'vec3');
const frameId = time.mul(60).floor();
const luma = (c) => c.dot(vec3(0.3, 0.6, 0.1));

/** World noise at two scales, -1..1. */
const blotch = (p, s) => mx_noise_float(p.mul(1 / s)).mul(0.7).add(mx_noise_float(p.mul(2.7 / s)).mul(0.3));

/**
 * Sample a packed scan from three sides. Rather than blending all three (six reads), each pixel picks
 * one side at random, in proportion to its share; temporal anti-aliasing averages the picks over a few frames.
 * @returns {{color, height, normal, rough, ao}} nodes; normal is in world space. With `plain`, only colour and height.
 */
function triplanar(set, size, p, n, bump = 1, plain = false) {
  const w0 = pow(abs(n), vec3(5)), w = w0.div(w0.x.add(w0.y).add(w0.z)).toVar();
  const dice = interleavedGradientNoise(screenCoordinate.xy.add(frameId.mod(32).mul(5.588))).toVar();
  const isX = dice.lessThan(w.x), isY = dice.lessThan(w.x.add(w.y));
  const q = p.mul(1 / size).toVar(), dx = dFdx(q).toVar(), dy = dFdy(q).toVar();
  const side = (v) => isX.select(v.zy, isY.select(v.xz, v.xy));
  const at = side(q).toVar(), gx = side(dx).toVar(), gy = side(dy).toVar();      // slopes taken before the pick, so mip levels stay smooth
  const a = texture(set.a, at).grad(gx, gy).toVar();
  if (plain) return { color: a.rgb, height: a.a };
  const m = texture(set.n, at).grad(gx, gy).toVar(), xy = m.xy.mul(2).sub(1).mul(bump), z = sqrt(max(float(1).sub(xy.dot(xy)), 0.02));
  const nx = vec3(z.mul(n.x), xy.y.add(n.y), xy.x.add(n.z)), ny = vec3(xy.x.add(n.x), z.mul(n.y), xy.y.add(n.z)), nz = vec3(xy.x.add(n.x), xy.y.add(n.y), z.mul(n.z));
  return { color: a.rgb, height: a.a, normal: isX.select(nx, isY.select(ny, nz)).normalize(), rough: m.b, ao: m.a };
}

/** Lay one surface over another by a mask, letting the upper one fill the lower one's hollows first. */
function layer(under, over, amount, sharp = 4) {
  const k = clamp(amount.mul(2).sub(1).add(over.height.sub(under.height).mul(0.6)).mul(sharp).add(0.5).mul(smoothstep(0, 0.06, amount)), 0, 1).toVar();
  return {
    k,
    color: mix(under.color, over.color, k), height: mix(under.height, over.height, k),
    normal: mix(under.normal, over.normal, k).normalize(), rough: mix(under.rough, over.rough, k), ao: mix(under.ao, over.ao, k),
  };
}

function finish(mat, s, { metal = float(0), occlusion = float(1), wetness = float(0) } = {}) {
  const wet = wetness.mul(world.wet).toVar();
  mat.colorNode = vec4(s.color.mul(mix(1, 0.55, wet)), 1);
  mat.roughnessNode = clamp(mix(s.rough, 0.12, wet), 0.06, 1);
  mat.metalnessNode = metal;
  mat.normalNode = cameraViewMatrix.transformDirection(s.normal);
  mat.aoNode = s.ao.mul(occlusion);
  return mat;
}

/** Moss that grows on flat, sheltered, damp places. */
function moss(p, n, amount) {
  const t = scan('concrete_moss'), f = scan('curly_teddy_natural');
  const c = texture(t.a, p.xz.mul(1 / 1.1)).rgb, h = texture(f.a, p.xz.mul(1 / 0.55)).a, xy = texture(f.n, p.xz.mul(1 / 0.55)).xy.mul(2).sub(1).mul(1.5);
  const tint = mix(vec3(0.42, 0.5, 0.16), vec3(0.8, 0.82, 0.3), clamp(blotch(p, 0.9).add(0.5), 0, 1));
  return { color: c.mul(tint).mul(h.mul(1.1).add(0.35)), height: h, normal: vec3(xy.x.add(n.x), n.y, xy.y.add(n.z)).normalize(), rough: float(0.96), ao: h.mul(0.6).add(0.4), amount };
}

/**
 * Dressed or rough stone.
 * @param {{tint?: number[], size?: number, mossy?: number, instanced?: boolean, rough?: boolean, masked?: boolean, damp?: number}} o
 */
export function stone({ tint = [0.62, 0.6, 0.57], size = 1.6, mossy = 0.5, instanced = false, rough = false, masked = true, damp = 0.5 } = {}) {
  const mat = new THREE.MeshStandardNodeMaterial();
  const id = instanced ? hash(instanceIndex).toVarying() : float(0.37);
  const p = positionWorld.add(vec3(id.mul(17), id.mul(5), id.mul(11))).toVar(), n = normalWorldGeometry;
  const m = masked ? mask : vec3(1, 0.5, 0.5);
  const base = triplanar(scan(rough ? 'rock_boulder_dry' : 'concrete_floor_02'), size, p, n, rough ? 1.1 : 1.25);
  const grain = triplanar(scan('rock_boulder_dry'), size * 0.42, p.add(5), n, 0.8, true);
  const crease = float(1).sub(smoothstep(0.25, 0.85, m.r)).toVar();
  const edge = smoothstep(0.56, 0.92, m.g);
  const lum = mix(luma(base.color), 0.42, 0.25).mul(grain.height.mul(0.5).add(0.72));
  const hue = mix(vec3(...tint), vec3(tint[0] * 1.12, tint[1] * 1.02, tint[2] * 0.86), clamp(blotch(p, 2.4).add(0.45), 0, 1));
  let col = hue.mul(lum).mul(2.05).mul(m.b.mul(0.22).add(id.mul(0.22)).add(0.78));
  col = mix(col, col.mul(vec3(0.34, 0.3, 0.25)), crease.mul(0.75));                       // soot and soil in the creases
  col = mix(col, col.mul(1.4).add(0.025), edge.mul(grain.height).mul(0.7));                // knocked, paler edges
  const streak = smoothstep(0.1, 0.75, mx_noise_float(vec3(p.x.mul(5), p.y.mul(0.45), p.z.mul(5)))).mul(float(1).sub(abs(n.y)));
  col = mix(col, col.mul(vec3(0.5, 0.5, 0.48)), streak.mul(0.55));                         // rain streaks down the faces
  const under = { color: col, height: base.height, normal: base.normal, rough: mix(base.rough, 0.92, 0.35), ao: base.ao };
  let s = under, wetness = float(0);
  if (mossy > 0) {
    const up = smoothstep(0.15, 0.85, base.normal.y);
    const amount = clamp(up.mul(0.75).add(crease.mul(0.45)).add(blotch(p, 1.7).mul(0.95)).sub(0.92 - mossy * 0.95), 0, 1);
    s = layer(under, moss(p, n, amount), amount, 3.2);
    wetness = float(1).sub(s.k);
  } else wetness = float(1);
  const pool = smoothstep(0.05, 0.55, blotch(p.add(31), 3.1)).mul(smoothstep(0.75, 0.98, n.y)).mul(float(1).sub(smoothstep(0.25, 0.7, base.height)));
  return finish(mat, s, { occlusion: m.r.mul(0.85).add(0.15), wetness: wetness.mul(pool.add(damp * 0.35)) });
}

/** Cast bronze: dark metal, bright on the raised edges, verdigris in the hollows. */
export function bronze({ green = 0.55, instanced = false } = {}) {
  const mat = new THREE.MeshStandardNodeMaterial();
  const id = instanced ? hash(instanceIndex).toVarying() : float(0.2);
  const p = positionWorld.add(id.mul(9)).toVar(), n = normalWorldGeometry;
  const rust = triplanar(scan('green_metal_rust'), 1.3, p, n, 0.9), fine = triplanar(scan('metal_plate'), 0.8, p, n, 0.5);
  const crease = float(1).sub(smoothstep(0.35, 0.95, mask.r)), edge = smoothstep(0.53, 0.8, mask.g);
  const patina = clamp(crease.mul(1.1).add(blotch(p, 0.7).mul(0.9)).add(rust.height.mul(0.5)).sub(0.62 - green * 0.7).sub(edge.mul(0.75)), 0, 1).toVar();
  const metalCol = mix(vec3(0.13, 0.075, 0.036), vec3(0.62, 0.38, 0.16), edge.mul(0.85).add(fine.height.mul(0.15)));
  const greenCol = mix(vec3(0.07, 0.19, 0.155), vec3(0.24, 0.42, 0.34), rust.height);
  const s = {
    color: mix(metalCol, greenCol, patina).mul(mask.r.mul(0.6).add(0.4)), height: fine.height,
    normal: mix(fine.normal, rust.normal, patina).normalize(), ao: float(1),
    rough: mix(mix(0.44, 0.2, edge).add(fine.rough.sub(0.5).mul(0.35)), 0.86, patina),
  };
  return finish(mat, s, { metal: float(1).sub(patina.mul(0.92)), occlusion: mask.r.mul(0.8).add(0.2), wetness: float(0.12) });
}

/** Old timber, silvered where the sun and rain reach it, with traces of red lacquer. */
export function timber({ lacquer = 0.4 } = {}) {
  const mat = new THREE.MeshStandardNodeMaterial();
  const p = positionWorld, n = normalWorldGeometry;
  const w = triplanar(scan('weathered_brown_planks'), 1.5, p, n, 1.1), peel = triplanar(scan('rock_boulder_dry'), 0.9, p, n, 0.4, true);
  const crease = float(1).sub(smoothstep(0.2, 0.9, mask.r)), edge = smoothstep(0.55, 0.85, mask.g);
  const paint = clamp(blotch(p, 0.7).mul(0.8).add(peel.height).sub(1.15 - lacquer * 1.1).sub(edge.mul(0.7)).mul(3), 0, 1);
  let col = mix(w.color.mul(vec3(0.62, 0.55, 0.5)), vec3(0.24, 0.032, 0.02).mul(peel.height.mul(0.6).add(0.6)), paint);
  col = mix(col, col.mul(0.25), crease.mul(0.8));
  return finish(mat, { ...w, color: col, rough: mix(w.rough, 0.55, paint) }, { occlusion: mask.r, wetness: float(0.15) });
}

/** Fired clay roof tiles under moss and lichen. */
export function tiles() {
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  const p = positionWorld.toVar(), n = normalWorldGeometry;
  const b = triplanar(scan('rock_boulder_dry'), 0.7, p, n, 0.7);
  const cell = hash(p.x.mul(5).floor().add(p.z.mul(3).floor().mul(57)));
  const col = mix(vec3(0.075, 0.085, 0.09), vec3(0.19, 0.18, 0.165), b.height.mul(0.7).add(cell.mul(0.4)));
  const amount = clamp(blotch(p, 1.2).add(b.height.mul(0.5)).sub(0.12), 0, 1);
  const s = layer({ ...b, color: col, rough: float(0.62) }, moss(p, n, amount), amount);
  return finish(mat, s, { wetness: float(1).sub(s.k).mul(0.7) });
}

/** The forest floor: soil, dead leaves and moss, with puddles in the hollows. */
export function ground() {
  const mat = new THREE.MeshStandardNodeMaterial();
  const p = positionWorld.toVar(), n = normalWorldGeometry;
  const flat = (name, size) => {
    const t = scan(name), q = p.xz.mul(1 / size), a = texture(t.a, q), m = texture(t.n, q), xy = m.xy.mul(2).sub(1);
    return { color: a.rgb, height: a.a, normal: vec3(xy.x.add(n.x), sqrt(max(float(1).sub(xy.dot(xy)), 0.02)).mul(n.y), xy.y.negate().add(n.z)).normalize(), rough: m.b, ao: m.a };
  };
  const soil = flat('forest_ground_04', 3.2), leaves = flat('forest_leaves_04', 2.2), green = flat('brown_mud_leaves_01', 2.6);
  const cliff = triplanar(scan('aerial_rocks_02'), 7, p, n, 1.1);
  const a1 = clamp(blotch(p, 5).mul(0.9).add(0.42), 0, 1), a2 = clamp(blotch(p.add(77), 3.4).mul(0.9).add(0.36), 0, 1);
  const dull = (c, k) => mix(c, vec3(luma(c)), k);
  const soilD = { ...soil, color: dull(soil.color, 0.45).mul(0.7) }, leavesD = { ...leaves, color: dull(leaves.color, 0.3).mul(vec3(0.66, 0.56, 0.48)) }, greenD = { ...green, color: dull(green.color, 0.3).mul(vec3(0.66, 0.82, 0.6)) };
  let s = layer(layer(soilD, greenD, a1, 3), leavesD, a2, 4);
  s = layer(s, { ...cliff, color: cliff.color.mul(vec3(0.5, 0.5, 0.48)) }, smoothstep(0.86, 0.68, n.y), 3);
  const puddle = smoothstep(0.16, 0.5, blotch(p.add(9), 4.2)).mul(smoothstep(0.62, 0.3, s.height)).mul(smoothstep(0.96, 0.995, n.y));
  s.normal = mix(s.normal, vec3(0, 1, 0), puddle.mul(world.wet).mul(1.4).min(1)).normalize();
  return finish(mat, s, { wetness: puddle.mul(1.6).add(0.3).min(1) });
}

/** A scanned prop: its own textures, tinted, with the realm's moss growing over it. */
export function scanned(src, { tint = [1, 1, 1], mossy = 0.4, wet = 0.5, far = false, grey = 0.45 } = {}) {
  const mat = new THREE.MeshStandardNodeMaterial();
  const map = src.map, base = texture(map, uv());
  const nm = src.normalMap ? normalMap(texture(src.normalMap, uv())) : null;
  const n = normalWorldGeometry, p = positionWorld;
  const rough = src.roughnessMap ? texture(src.roughnessMap, uv()).g : float(0.85);
  const col = mix(base.rgb, vec3(luma(base.rgb)), grey).mul(vec3(...tint));
  const id = hash(instanceIndex).toVarying();
  if (far || mossy <= 0) {
    mat.colorNode = vec4(col.mul(id.mul(0.25).add(0.85)), 1);
    mat.roughnessNode = rough;
    if (nm) mat.normalNode = nm;
    return mat;
  }
  const up = smoothstep(0.1, 0.8, n.y);
  const amount = clamp(up.mul(0.85).add(blotch(p, 1.4).mul(0.8)).sub(1.0 - mossy * 0.8), 0, 1);
  const g = moss(p, n, amount);
  const k = clamp(amount.mul(2).sub(1).add(g.height.sub(luma(base.rgb)).mul(0.6)).mul(3).add(0.5).mul(smoothstep(0, 0.06, amount)), 0, 1).toVar();
  mat.colorNode = vec4(mix(col.mul(id.mul(0.25).add(0.85)), g.color, k).mul(mix(1, 0.7, world.wet.mul(wet))), 1);
  mat.roughnessNode = mix(mix(rough, 0.45, world.wet.mul(wet)), 0.95, k);
  const gn = cameraViewMatrix.transformDirection(g.normal);
  mat.normalNode = nm ? mix(nm, gn, k).normalize() : gn;
  return mat;
}

/** Leaves, needles, ferns and grass: cut out, lit through from behind, moving in the wind. */
export function foliage(src, { tint = [1, 1, 1], sway = 0.06, height = 1, through = 0.6, cut = 0.45, bark = false } = {}) {
  const mat = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide });
  const t = texture(src.map, uv()), id = hash(instanceIndex).toVarying();
  const c = t.rgb.mul(vec3(...tint)).mul(mix(vec3(0.8, 0.86, 0.8), vec3(1.15, 1.04, 0.85), id));
  mat.colorNode = vec4(c, t.a);
  mat.alphaTestNode = float(cut);
  mat.roughnessNode = float(bark ? 0.9 : 0.72);
  if (src.normalMap) mat.normalNode = normalMap(texture(src.normalMap, uv()));
  if (!bark) {
    mat.thicknessColorNode = c.mul(vec3(1.25, 1.2, 0.55)).mul(through);
    mat.thicknessDistortionNode = float(0.35);
    mat.thicknessAmbientNode = float(0.02);
    mat.thicknessAttenuationNode = float(1);
    mat.thicknessPowerNode = float(5);
    mat.thicknessScaleNode = float(5);
  }
  if (sway > 0) {
    mat.positionNode = Fn(() => {
      const p = positionLocal.toVar();
      const k = clamp(p.y.div(height), 0, 1).pow(1.6);
      const ph = positionWorldXZ().dot(vec2(0.21, 0.17));
      const slow = sin(time.mul(0.9).add(ph.mul(2))).mul(0.6).add(sin(time.mul(2.3).add(ph.mul(5))).mul(0.25));
      const quick = sin(time.mul(7).add(p.x.mul(9)).add(p.z.mul(7)).add(ph.mul(11))).mul(0.12);
      const push = slow.add(quick).add(0.35).mul(sway).mul(world.gust).mul(k).mul(height);
      p.x.addAssign(push.mul(world.wind.x)); p.z.addAssign(push.mul(world.wind.y));
      return p;
    })();
  }
  return mat;
}
const positionWorldXZ = () => positionLocal.xz;

/** Something that burns: colour times strength, far above white. */
export function ember(hex, strength = 6) {
  const mat = new THREE.MeshBasicNodeMaterial();
  mat.colorNode = color(hex).mul(strength);
  return mat;
}

// ------------------------------------------------------------------ surfaces that move
/** Relief from a height alone, by screen slopes: works on any moving or instanced part, no UVs or tangents. */
export function relief(h, amount) {
  const p = positionView, n = normalViewGeometry, sx = dFdx(p), sy = dFdy(p), a = sy.cross(n), b = n.cross(sx), det = sx.dot(a);
  const g = a.mul(dFdx(h)).add(b.mul(dFdy(h))).mul(sign(det)).mul(amount);
  return abs(det).mul(n).sub(g).normalize();
}
/** Instance state set by whoever moves the parts: x hit flash, y frost, z fading away (0..1), w random. */
const state = attribute('aState', 'vec4');
const local = (scale = 1) => ({ p: positionGeometry.mul(scale), n: normalGeometry });

/** Polished brass that hands have touched: gold on the edges, brown in the seams. `scale` is metres per model unit. */
export function brass({ scale = 1 } = {}) {
  const m = new THREE.MeshStandardNodeMaterial(), { p, n } = local(scale), f = triplanar(scan('metal_plate'), 0.9, p, n, 1, true), r = triplanar(scan('green_metal_rust'), 1.4, p, n, 1, true);
  const crease = float(1).sub(smoothstep(0.25, 0.9, mask.r)), edge = smoothstep(0.54, 0.82, mask.g);
  const age = clamp(crease.mul(1.05).add(blotch(p, 0.7).mul(0.5)).add(r.height.mul(0.35)).sub(0.42).sub(edge.mul(0.8)), 0, 1).toVar();
  const col = mix(mix(vec3(0.50, 0.29, 0.085), vec3(0.95, 0.68, 0.30), edge.mul(0.75).add(f.height.mul(0.25))), mix(vec3(0.075, 0.05, 0.026), vec3(0.10, 0.17, 0.12), r.height), age);
  m.colorNode = vec4(col.mul(mask.r.mul(0.6).add(0.4)), 1);
  m.metalnessNode = float(1).sub(age.mul(0.85));
  m.roughnessNode = clamp(mix(float(0.27).add(f.height.mul(0.16)).sub(edge.mul(0.1)), 0.8, age), 0.1, 1);
  m.normalNode = relief(f.height.mul(0.5).add(r.height.mul(age).mul(1.4)), 0.006);
  m.aoNode = mask.r;
  return m;
}

/** A number each mesh keeps in userData.power, so many lanterns can share one material and still burn differently. */
export const ownPower = () => uniform(1).onObjectUpdate(({ object }) => object.userData.power?.value ?? 1);

/** Old glass with a light behind it. `power` is a uniform the game can raise. */
export function glass(tint, power) {
  const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.08, metalness: 0 });
  const rim = pow(float(1).sub(abs(normalViewGeometry.z)), 2.2), c = uniform(new THREE.Color(tint)), w = mx_noise_float(positionGeometry.mul(19)).mul(0.3).add(0.8);
  m.colorNode = vec4(c.mul(0.5), 1);
  m.emissiveNode = c.mul(power).mul(rim.mul(0.55).add(0.32)).mul(w);
  m.opacityNode = rim.mul(0.4).add(0.3);
  return m;
}

/** A cut crystal lit from inside. */
export function crystal(tint, power, { clear = 0.25 } = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.1, metalness: 0, flatShading: true });
  const c = uniform(new THREE.Color(tint)), depth = pow(abs(normalViewGeometry.z), 1.4), v = mx_noise_float(positionGeometry.mul(14)).mul(0.5).add(0.6);
  m.colorNode = vec4(mix(c.mul(0.5), vec3(0.9), clear), 1);
  m.emissiveNode = mix(c, vec3(1), depth.mul(0.28)).mul(depth.mul(0.8).add(0.35)).mul(v).mul(power);
  return m;
}

/** Carved stone on parts that move or repeat; moss follows the world's up, whatever way the part turns. */
export function hewn({ tint = [0.44, 0.42, 0.38], size = 1.4, mossy = 0.5, scale = 1, live = false, lum = 1 } = {}) {
  const m = new THREE.MeshStandardNodeMaterial(), { p, n } = local(scale), id = live ? state.w : hash(instanceIndex).toVarying(), q = p.add(id.mul(7)).toVar();
  const a = triplanar(scan('concrete_floor_02'), size, q, n, 1, true), b = triplanar(scan('rock_boulder_dry'), size * 0.5, q.add(3), n, 1, true);
  const crease = float(1).sub(smoothstep(0.2, 0.9, mask.r)).toVar(), edge = smoothstep(0.55, 0.9, mask.g);
  let c = mix(vec3(...tint), vec3(tint[0] * 1.14, tint[1] * 1.0, tint[2] * 0.8), clamp(blotch(q, 1.1).add(0.45), 0, 1)).mul(luma(a.color).mul(1.5).add(0.2)).mul(b.height.mul(0.6).add(0.7)).mul(mask.b.mul(0.42).add(0.76)).mul(lum);
  c = mix(c, c.mul(vec3(0.3, 0.27, 0.22)), crease.mul(0.8)); c = mix(c, c.mul(1.5), edge.mul(0.5));
  const up = smoothstep(0.05, 0.8, normalWorldGeometry.y), amount = clamp(up.mul(0.8).add(crease.mul(0.5)).add(blotch(q, 0.8).mul(0.85)).sub(1.02 - mossy * 0.95), 0, 1);
  const tuft = texture(scan('curly_teddy_natural').a, q.xz.mul(1.8)).a, k = clamp(amount.mul(2).sub(1).add(tuft.sub(a.height).mul(0.6)).mul(3).add(0.5).mul(smoothstep(0, 0.06, amount)), 0, 1).toVar();
  const green = mix(vec3(0.055, 0.085, 0.016), vec3(0.20, 0.235, 0.05), tuft.mul(0.8).add(blotch(q, 0.5).mul(0.3)));
  let col = mix(c, green, k), glow = vec3(0);
  if (live) { col = mix(col, vec3(0.55, 0.72, 0.85), state.y.mul(b.height.mul(0.6).add(0.35))); glow = vec3(1, 0.7, 0.45).mul(state.x.mul(0.22)); }
  m.colorNode = vec4(col, 1); m.roughnessNode = mix(b.height.mul(0.2).add(0.72), 0.97, k); m.aoNode = mask.r.mul(0.85).add(0.15);
  m.normalNode = relief(mix(a.height.mul(0.7).add(b.height.mul(0.5)), tuft, k), 0.022); m.emissiveNode = glow;
  return m;
}

/** The Gloom's body: wet black root and sinew, with a violet sheen where light grazes it. */
export function gloomFlesh() {
  const m = new THREE.MeshStandardNodeMaterial(), { p, n } = local(), a = triplanar(scan('lichen_rock'), 0.6, p.add(state.w.mul(3)), n, 1, true), rim = pow(float(1).sub(abs(normalViewGeometry.z)), 3);
  const crease = float(1).sub(smoothstep(0.2, 0.9, mask.r)), c = mix(vec3(0.010, 0.0075, 0.010), vec3(0.070, 0.052, 0.056), a.height.mul(0.8).add(smoothstep(0.5, 0.9, mask.g).mul(0.5))).mul(mix(1, 0.3, crease));
  m.colorNode = vec4(mix(c, vec3(0.42, 0.6, 0.75), state.y.mul(a.height.mul(0.5).add(0.3))), 1);
  m.roughnessNode = mix(float(0.62), 0.9, a.height); m.normalNode = relief(a.height, 0.026);
  m.emissiveNode = vec3(0.30, 0.10, 0.46).mul(rim.mul(0.035)).add(vec3(1, 0.7, 0.45).mul(state.x.mul(0.2)));
  return m;
}
/** Its fur: strands that go from soot to dusk violet, and stir. */
export function gloomFur(stir = 0.02) {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.85 }), tip = mask.r;
  m.colorNode = vec4(mix(mix(vec3(0.010, 0.008, 0.014), mix(vec3(0.060, 0.046, 0.066), vec3(0.115, 0.075, 0.135), mask.b), tip.mul(tip)), vec3(0.6, 0.78, 0.9), state.y.mul(tip)), 1);
  m.emissiveNode = vec3(0.34, 0.12, 0.5).mul(tip.mul(tip).mul(0.018)).add(vec3(1, 0.7, 0.45).mul(state.x.mul(0.18)));
  m.positionNode = positionLocal.add(vec3(sin(time.mul(3.1).add(positionLocal.y.mul(5)).add(state.w.mul(20))), sin(time.mul(4.3).add(positionLocal.x.mul(6))).mul(0.5), cos(time.mul(2.6).add(positionLocal.z.mul(5)))).mul(tip.mul(tip)).mul(stir));
  return m;
}
export function gloomGlow(tint = '#c46bff', strength = 9) {
  const m = new THREE.MeshBasicNodeMaterial(), c = uniform(new THREE.Color(tint));
  m.colorNode = vec4(mix(c, vec3(1), pow(abs(normalViewGeometry.z), 3).mul(0.4)).mul(strength).mul(sin(time.mul(1.7).add(state.w.mul(30))).mul(0.12).add(1)), 1);
  return m;
}
export function gloomWing() {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, roughness: 0.6 }), t = uv();
  const vein = smoothstep(0.42, 0.5, abs(fract(t.y.mul(5).add(t.x.mul(1.2))).sub(0.5))).max(smoothstep(0.90, 1, t.x)), n = mx_noise_float(vec3(t.mul(7), state.w.mul(9)));
  m.colorNode = vec4(mix(vec3(0.11, 0.04, 0.16), vec3(0.42, 0.19, 0.55), n.mul(0.5).add(0.5)).mul(mix(1, 0.22, vein)), 1);
  m.emissiveNode = vec3(0.55, 0.2, 0.85).mul(float(1).sub(vein)).mul(n.mul(0.25).add(0.28)); m.opacityNode = mix(n.mul(0.2).add(0.55), 0.96, vein);
  return m;
}

/** Ivy and other small leaves modelled as faces. */
export function leaves(tint = [0.10, 0.19, 0.045]) {
  const m = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, roughness: 0.55 }), c = mix(vec3(tint[0] * 0.55, tint[1] * 0.6, tint[2] * 0.6), vec3(tint[0] * 1.7, tint[1] * 1.45, tint[2]), mask.b);
  m.colorNode = vec4(c.mul(mask.r.mul(0.6).add(0.4)), 1);
  m.thicknessColorNode = c.mul(vec3(1.7, 1.7, 0.6)); m.thicknessDistortionNode = float(0.3); m.thicknessAmbientNode = float(0.02); m.thicknessAttenuationNode = float(1); m.thicknessPowerNode = float(4); m.thicknessScaleNode = float(5);
  return m;
}

/**
 * A lawn. Blades shorten where the board is cut (road, towers: `cut` is a texture over the board), lean with
 * the wind, and part around whatever walks through (`walkers`: xyz place, w radius).
 */
export function lawn({ low, high, dry = 0.2, height, cut, half, walkers }) {
  const m = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, roughness: 0.62 });
  const root = attribute('aRoot', 'vec4'), t = attribute('color', 'vec3').x, tone = attribute('color', 'vec3').y;       // root: x, z, turn, size
  const seed = hash(root.x.mul(13.7).add(root.y.mul(91.3))).toVarying(), patch_ = sin(root.x.mul(0.31).add(sin(root.y.mul(0.23)).mul(1.7))).mul(sin(root.y.mul(0.27).add(sin(root.x.mul(0.19)).mul(1.4)))).mul(0.6).toVarying();
  m.positionNode = Fn(() => {
    const g = positionGeometry, cr = cos(root.z), sr = sin(root.z), sheared = texture(cut, root.xy.div(half.mul(2)).add(0.5)).r;
    const size = root.w.mul(float(1).sub(sheared.mul(0.97))).mul(patch_.mul(0.35).add(1)).mul(smoothstep(0.7, 2.6, cameraPosition.xz.sub(root.xy).length())).toVar(), h = g.y.mul(height).mul(size).toVar(), k = g.y.mul(g.y).toVar();
    const p = vec3(g.x.mul(cr).sub(g.z.mul(sr)).mul(size.mul(0.5).add(0.5)), h, g.x.mul(sr).add(g.z.mul(cr)).mul(size.mul(0.5).add(0.5))).add(vec3(root.x, 0, root.y)).toVar();
    const gust = sin(p.x.mul(0.21).add(p.z.mul(0.13)).sub(time.mul(1.15))).mul(sin(p.z.mul(0.17).sub(p.x.mul(0.07)).sub(time.mul(0.7)))).mul(0.6).add(0.4), flutter = sin(time.mul(5).add(p.x.mul(3)).add(p.z.mul(2.3)).add(seed.mul(6))).mul(0.12);
    p.x.addAssign(gust.add(flutter).mul(k).mul(h).mul(0.55)); p.z.addAssign(gust.mul(0.5).add(flutter).mul(k).mul(h).mul(0.5));
    Loop(walkers.array.length, ({ i }) => { const w = walkers.element(i), away = p.xz.sub(w.xz), d = away.length(), push = smoothstep(w.w, w.w.mul(0.25), d).mul(g.y); p.x.addAssign(away.x.div(d.add(0.05)).mul(push).mul(w.w.mul(0.55))); p.z.addAssign(away.y.div(d.add(0.05)).mul(push).mul(w.w.mul(0.55))); p.y.mulAssign(push.mul(-0.62).add(1)); });
    positionPrevious.assign(p);          // plants stay put: only the camera's own motion counts for blur
    return p;
  })();
  const lush = mix(vec3(...low), vec3(...high), t.mul(0.85).add(seed.mul(0.25))), straw = vec3(0.42, 0.34, 0.13), c = mix(lush, straw, clamp(tone.mul(0.7).add(patch_.mul(0.5)).add(dry - 0.62), 0, 0.8).mul(t)).mul(patch_.mul(0.22).add(0.92));
  m.colorNode = vec4(c.mul(mix(0.22, 1, t)), 1); m.aoNode = t.mul(0.75).add(0.25);
  m.normalNode = cameraViewMatrix.transformDirection(normalWorldGeometry.mul(0.35).add(vec3(0, 1, 0)).normalize());      // lit like turf, not like knives
  m.thicknessColorNode = c.mul(vec3(1.5, 1.45, 0.5)).mul(t); m.thicknessDistortionNode = float(0.4); m.thicknessAmbientNode = float(0.03); m.thicknessAttenuationNode = float(1); m.thicknessPowerNode = float(4); m.thicknessScaleNode = float(4.5);
  return m;
}

/** Small flowers made of faces: petals white to `tint`, a gold eye, a green stalk (color.x: 0 stalk, 0.5 eye, 1 petal). */
export function blossom(petal, eye = [0.85, 0.52, 0.05], stalk = [0.07, 0.14, 0.03]) {
  const m = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, roughness: 0.6 }), k = attribute('color', 'vec3').x, id = hash(instanceIndex).toVarying();
  const c = mix(mix(vec3(...stalk), vec3(...eye), smoothstep(0.2, 0.4, k)), vec3(...petal).mul(id.mul(0.25).add(0.82)), smoothstep(0.6, 0.9, k));
  m.colorNode = vec4(c, 1); m.thicknessColorNode = c.mul(0.8); m.thicknessDistortionNode = float(0.3); m.thicknessAmbientNode = float(0.04); m.thicknessAttenuationNode = float(1); m.thicknessPowerNode = float(4); m.thicknessScaleNode = float(3);
  m.positionNode = Fn(() => { const p = positionLocal.toVar(), g = positionGeometry.y; p.x.addAssign(sin(time.mul(1.6).add(p.x.mul(0.7)).add(p.z.mul(0.5))).mul(g.mul(g)).mul(0.10)); p.z.addAssign(sin(time.mul(1.3).add(p.z.mul(0.9))).mul(g.mul(g)).mul(0.07)); return p; })();
  return m;
}

/** The garden's soil: a lawn's thatch, a sandy bed under the road, and what a season leaves on top. */
export function bed({ base, over, road, tints }) {
  const m = new THREE.MeshStandardNodeMaterial(), p = positionWorld.toVar(), n = normalWorldGeometry, k = attribute('road', 'float');
  const flat = (name, size, tint) => { const t = scan(name), q = p.xz.mul(1 / size), a = texture(t.a, q), b = texture(t.n, q), xy = b.xy.mul(2).sub(1); return { color: a.rgb.mul(vec3(...tint)), height: a.a, normal: vec3(xy.x.add(n.x), sqrt(max(float(1).sub(xy.dot(xy)), 0.02)).mul(n.y), xy.y.negate().add(n.z)).normalize(), rough: b.b, ao: b.a }; };
  let s = layer(flat(base, 4.2, tints[0]), flat(over, 3.1, tints[1]), clamp(blotch(p, 5).mul(0.9).add(0.45), 0, 1), 3);
  s = layer(s, flat(road, 2.4, tints[2]), smoothstep(0.25, 0.8, k.add(blotch(p, 1.1).mul(0.18))), 5);
  return finish(m, s, { wetness: float(0.1) });
}

/** Still garden water: ripples, a dark bed, the sky on top. */
export function pond(tint = [0.018, 0.05, 0.042]) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.04, metalness: 0 }), q = positionWorld.xz;
  const w = (s, v) => mx_noise_float(vec3(q.mul(s), time.mul(v))), e = 0.18, h = (o) => mx_noise_float(vec3(q.add(o).mul(0.9), time.mul(0.35))).mul(0.6).add(mx_noise_float(vec3(q.add(o).mul(2.6), time.mul(0.8))).mul(0.25));
  const h0 = h(vec2(0, 0)), nx = h(vec2(e, 0)).sub(h0), nz = h(vec2(0, e)).sub(h0);
  m.colorNode = vec4(vec3(...tint).mul(w(0.4, 0.05).mul(0.4).add(1)), 1); m.normalNode = cameraViewMatrix.transformDirection(vec3(nx.negate().mul(0.32), 1, nz.negate().mul(0.32)).normalize());
  return m;
}
