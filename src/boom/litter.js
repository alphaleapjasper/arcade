// The small mess every real table has: shavings and washers on the bench, leaves and grit on the patio, crumbs in the
// kitchen, lint and buttons on the rug. Nearly all of it lies round the board; what is on the squares is too small and
// flat to take for a pin or a bomb. Same seed, same mess.
import * as THREE from 'three/webgpu';
import { float, fract, instanceIndex, mix, mx_noise_float, positionGeometry, sin, varying, vec3, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { through } from '../realm/lens.js';
import { H, W } from './rules.js';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
const luck = (k = 0) => varying(fract(sin(float(instanceIndex).add(k * 17.3 + 1).mul(12.9898)).mul(43758.5453)));
const random = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ------------------------------------------------------------------ shapes, in squares of the board (six centimetres)
/** A strip that curls up as it goes: a plane's shaving, or a dead leaf with a small turn. */
function curl(turn, wide, r0, r1, n = 14, point = false) {
  const at = [], ix = [];
  for (let i = 0; i <= n; i++) { const k = i / n, a = k * turn, r = r0 + (r1 - r0) * k, w = wide * (point ? Math.sin(Math.PI * Math.min(0.97, k * 0.94 + 0.04)) ** 0.7 : 0.8 + 0.2 * Math.sin(k * 9)); at.push(Math.sin(a) * r, r0 - Math.cos(a) * r, -w / 2, Math.sin(a) * r, r0 - Math.cos(a) * r + (point ? w * 0.12 : 0), w / 2); if (i < n) { const j = i * 2; ix.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
const grit = (r = 1) => { const g = new THREE.IcosahedronGeometry(r, r > 0.03 ? 1 : 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.78 + 0.4 * Math.abs(Math.sin(p.getX(i) * 7.1 + p.getY(i) * 11.3 + p.getZ(i) * 5.7)); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.7, p.getZ(i) * k); } g.computeVertexNormals(); return g; };
const washer = () => new THREE.LatheGeometry([[0.055, 0], [0.050, 0.004], [0.050, 0.016], [0.055, 0.020], [0.112, 0.020], [0.118, 0.015], [0.118, 0.005], [0.112, 0], [0.055, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
/** A wood screw lying on its side: a countersunk head and a threaded, pointed shank. */
function screw() {
  const line = [[0, 0], [0.060, 0], [0.066, 0.006], [0.030, 0.046]]; for (let i = 0; i < 26; i++) line.push([(i % 2 ? 0.036 : 0.024) * Math.min(1, (26 - i) / 7), 0.06 + i * 0.0155]); line.push([0, 0.48]);
  const g = new THREE.LatheGeometry(line.map(([x, y]) => new THREE.Vector2(x, y)), 14); g.rotateZ(-Math.PI / 2 - 0.10).translate(-0.2, 0.062, 0); return g;
}
function button() { const rim = new THREE.LatheGeometry([[0, 0.012], [0.09, 0.012], [0.105, 0.026], [0.125, 0.026], [0.135, 0.014], [0.125, 0], [0, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 26), eyes = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => new THREE.CylinderGeometry(0.014, 0.014, 0.004, 8).translate(x * 0.028, 0.0135, z * 0.028)); const even = (g) => { const o = g.toNonIndexed(); o.deleteAttribute('uv'); return o; }; const all = [rim, ...eyes].map(even); all.forEach((g, i) => g.setAttribute('hole', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(i ? 1 : 0), 1))); return mergeGeometries(all); }
const thread = (seed) => { const r = random(seed), at = []; for (let i = 0, a = 0, x = 0, z = 0; i < 9; i++) { a += (r() - 0.5) * 1.9; x += Math.cos(a) * 0.06; z += Math.sin(a) * 0.06; at.push(new THREE.Vector3(x, 0.008 + r() * 0.02, z)); } return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(at), 34, 0.0045, 5); };

// ------------------------------------------------------------------ what they are made of
/** Any small thing: one of a few colours, a little different each, rough. soft: how much light it lets through. */
function stuff(colours, { rough = 0.85, metal = 0, soft = 0, coat = 0, sides = THREE.FrontSide, grain = 30 } = {}) {
  const m = coat ? new THREE.MeshPhysicalNodeMaterial({ side: sides, clearcoat: coat, clearcoatRoughness: 0.2 }) : new THREE.MeshStandardNodeMaterial({ side: sides }), list = colours.map((h) => new THREE.Color(h)), pick = luck(3).mul(list.length).floor(), n = mx_noise_float(positionGeometry.mul(grain)).mul(0.5).add(0.5);
  let c = vec3(list[0].r, list[0].g, list[0].b); list.forEach((k, i) => { if (i) c = mix(c, vec3(k.r, k.g, k.b), pick.greaterThan(i - 0.5).select(1, 0)); });
  c = c.mul(luck(5).mul(0.5).add(0.75)).mul(n.mul(0.5).add(0.72)); m.colorNode = vec4(c, 1); m.roughnessNode = float(rough).add(n.sub(0.5).mul(0.2)).clamp(0.1, 1); m.metalnessNode = float(metal); if (soft) m.emissiveNode = through(c, { thin: soft, wrap: 0.5 }); return m;
}

/**
 * kind: [shape, stuff, how many, smallest, largest, {flat: lies flat, on: how many may lie on the squares, near: how close it keeps to the board}]
 * Rooms by the names rooms.js gives them.
 */
const MESS = {
  plaza: () => [
    [curl(4.6, 0.16, 0.10, 0.17), stuff(['#d9ab6e', '#c8935a', '#e6c592'], { rough: 0.7, soft: 0.5, sides: THREE.DoubleSide }), 90, 0.6, 1.5, { near: 2.2 }], [curl(2.1, 0.10, 0.10, 0.13), stuff(['#dfb67d', '#c8935a'], { rough: 0.7, soft: 0.5, sides: THREE.DoubleSide }), 120, 0.4, 1.1, { near: 3 }],
    [grit(0.02), stuff(['#c99c62', '#a8743f', '#e0bd86'], { rough: 0.95 }), 2600, 0.3, 1.15, { on: 0.35, near: 2.4 }], [washer(), stuff(['#8d8b86', '#77746e', '#a39a86'], { rough: 0.34, metal: 1 }), 12, 0.9, 1.5, { flat: true, near: 2 }], [screw(), stuff(['#b09a6a', '#8d8b86'], { rough: 0.36, metal: 1 }), 18, 0.9, 1.25, { flat: true, near: 2.4 }],
  ],
  gardens: () => [
    [curl(1.0, 0.24, 0.26, 0.42, 12, true), stuff(['#7c3d16', '#9a6a1f', '#5d2f14', '#6d7026'], { rough: 0.6, soft: 0.7, sides: THREE.DoubleSide, grain: 16 }), 110, 0.6, 1.5, { near: 2.6 }], [grit(0.05), stuff(['#8b857a', '#6b6660', '#a79d8a', '#5b4a3a'], { rough: 0.9 }), 900, 0.2, 1.25, { near: 2.2 }], [grit(0.018), stuff(['#6f6355', '#8b7f6c', '#4a4038'], { rough: 0.95 }), 2200, 0.3, 1.2, { on: 0.35, near: 2.6 }],
  ],
  foundry: () => [
    [grit(0.045), stuff(['#c98f4a', '#a86a2c', '#e0b878'], { rough: 0.9, soft: 0.3 }), 420, 0.2, 1.3, { near: 1.8 }], [grit(0.016), stuff(['#f2ede4', '#ffffff', '#e8d9bf'], { rough: 0.35, soft: 0.8 }), 2400, 0.4, 1.1, { on: 0.4, near: 1.8 }], [grit(0.026), stuff(['#1e1512', '#3a261c'], { rough: 0.8 }), 90, 0.6, 1.2, { near: 2.4 }],
  ],
  orbit: () => [
    [thread(4), stuff(['#c9c0ae', '#6f7f99', '#b0483a'], { rough: 1 }), 60, 0.7, 1.8, { near: 2.4 }], [thread(9), stuff(['#e8e2d4', '#51607c'], { rough: 1 }), 90, 0.5, 1.4, { on: 0.2, near: 3 }], [grit(0.014), stuff(['#d9d2c2', '#9a8f7c'], { rough: 1 }), 1300, 0.4, 1.2, { on: 0.35, near: 2.8 }], [button(), stuff(['#b0362a', '#2f5d8c', '#e0b23a', '#ece4d2'], { rough: 0.4, coat: 0.6, soft: 0.25 }), 9, 1.0, 1.5, { flat: true, near: 1.8 }],
  ],
};

/** Everything loose in one room, as instanced meshes. tier: 0 to 2, how much of it. */
export function litter(id, tier) {
  const r = random([...id].reduce((a, c) => a * 31 + c.charCodeAt(0), 5)), hw = W / 2 - 0.55, hh = H / 2 - 0.55;
  return MESS[id]().map(([shape, mat, count, lo, hi, { flat = false, on = 0, near = 2 }]) => {
    const n = Math.round(count * [0.3, 0.65, 1][tier]), o = new THREE.InstancedMesh(shape, mat, n);
    for (let i = 0; i < n; i++) {
      let x, z;
      if (r() < on) { x = (r() - 0.5) * 2 * hw; z = (r() - 0.5) * 2 * hh; }
      else { const out = 0.15 - Math.log(1 - r() * 0.985) * near, side = r() * (hw + hh) * 2, a = (side % (hw + hh)) / (hw + hh); if (a < hw / (hw + hh)) { x = (r() - 0.5) * 2 * (hw + out); z = (side < hw + hh ? 1 : -1) * (hh + out); } else { z = (r() - 0.5) * 2 * (hh + out); x = (side < hw + hh ? 1 : -1) * (hw + out); } }
      const s = lo + (hi - lo) * r() ** 2; o.setMatrixAt(i, M.compose(P.set(x, 0.002, z), Q.setFromEuler(E.set(flat ? 0 : (r() - 0.5) * 0.9, r() * Math.PI * 2, flat ? 0 : (r() - 0.5) * 0.9, 'YXZ')), S.setScalar(s)));
    }
    o.castShadow = count < 1000 && tier > 0; o.receiveShadow = true; o.computeBoundingSphere(); return o;
  });
}
