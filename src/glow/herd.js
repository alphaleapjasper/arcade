// The Gloom on the march. Each kind is a set of jointed parts (tools/forge/gloom.py); every creature of a
// kind is drawn in the same few calls, and walks, strikes and falls by turning those joints.
import * as THREE from 'three/webgpu';
import { parts } from '../realm/assets.js';
import { gloomFlesh, gloomFur, gloomGlow, gloomWing, hewn } from '../realm/materials.js';

/** Which model a creature uses, its size, and how many can be on the board at once. */
export const KIN = {
  swarm: { model: 'mote', size: 1.25, cap: 90, fur: 0.012 }, runner: { model: 'dart', size: 1.12, cap: 60, fur: 0.02 }, crawler: { model: 'crawler', size: 1.05, cap: 50, fur: 0.008 },
  wisp: { model: 'wisp', size: 1.35, cap: 40, fur: 0.02, fly: 3.1 }, warden: { model: 'shellback', size: 1.12, cap: 24, fur: 0.01 }, brute: { model: 'brute', size: 1.28, cap: 24, fur: 0.02 }, titan: { model: 'titan', size: 1.22, cap: 4, fur: 0.03 },
};
const parentOf = (n) => (/^shin/.test(n) ? n.replace('shin', 'thigh') : /^fore[LR]/.test(n) ? n.replace('fore', 'upper') : /^tail[1-9]/.test(n) ? `tail${+n[4] - 1}` : /^foot/.test(n) ? null : n === 'body' ? null : 'body');
const M = new THREE.Matrix4(), T = new THREE.Matrix4(), E = new THREE.Euler(0, 0, 0, 'YXZ'), Q = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), V = new THREE.Vector3(), S = new THREE.Vector3();
const { sin, cos, max, min, abs, PI } = Math, lerp = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t);

/** Joint turns for one creature: {part: [rx, ry, rz, lift]}. w: walk phase; g: how fast it walks, 0..1; a: a blow, 0..1 (0.6 is contact). */
const POSE = {
  mote(o, w, g, a, t) { const h = abs(sin(w)) * g; o.body = [sin(w * 2) * 0.12 * g - a * 0.5, sin(t * 2) * 0.12, 0, h * 0.24 + (a > 0 ? sin(min(1, a) * PI) * 0.4 : 0)]; o.footL = [sin(w) * 0.7 * g, 0, 0, h * 0.16]; o.footR = [-sin(w) * 0.7 * g, 0, 0, h * 0.16]; },
  dart(o, w, g, a, t) {
    o.body = [sin(w * 2) * 0.10 * g - bite(a) * 0.25, sin(w) * 0.05, 0, abs(sin(w)) * 0.10 * g + bite(a) * 0.28]; o.head = [-sin(w * 2) * 0.12 * g + sin(t * 1.3) * 0.05 + bite(a) * 0.5, sin(t * 0.9) * 0.18 * (1 - g), 0];
    for (const [n, p, s] of [['FL', 0, 1], ['FR', 0.5, 1], ['BL', PI, 1.1], ['BR', PI + 0.5, 1.1]]) { const q = w * 1 + p; o[`thigh${n}`] = [sin(q) * 0.85 * g * s, 0, 0]; o[`shin${n}`] = [max(0, sin(q + (n[0] === 'F' ? 1.9 : -1.1))) * (n[0] === 'F' ? -1.15 : 0.95) * g, 0, 0]; }
    for (let i = 0; i < 4; i++) o[`tail${i}`] = [sin(w * 2 - i * 0.7) * 0.10 * g + (i ? -0.02 : 0.1) * g, sin(t * 2.2 - i * 0.6) * 0.14, 0];
  },
  crawler(o, w, g, a, t) {
    o.body = [-bite(a) * 0.26, sin(w) * 0.04 * g, sin(w * 2) * 0.03 * g, sin(w * 2) * 0.02 * g + sin(t * 1.5) * 0.008]; o.head = [bite(a) * 0.55 + sin(t * 2.1) * 0.05, sin(t * 1.1) * 0.16, 0];
    for (let i = 0; i < 3; i++) for (const [s, k] of [['L', 1], ['R', -1]]) { const q = w + ((i + (k > 0 ? 0 : 1)) % 2) * PI, up = max(0, cos(q)) * g; o[`thigh${i}${s}`] = [0, sin(q) * 0.42 * g * -k, up * 0.42 * k]; o[`shin${i}${s}`] = [0, 0, -up * 0.5 * k]; }
  },
  wisp(o, w, g, a, t) { const f = sin(t * 21); o.body = [0.16 + sin(t * 2.3) * 0.10, sin(t * 1.4) * 0.22, sin(t * 1.9) * 0.12, sin(t * 2.6) * 0.22]; for (const [s, k] of [['L', 1], ['R', -1]]) { o[`fore${s}`] = [0, f * -0.10 * k, (f * 0.75 + 0.28) * k]; o[`hind${s}`] = [0, f * 0.10 * k, (sin(t * 21 - 0.6) * 0.62 + 0.12) * k]; } },
  shellback(o, w, g, a, t) {
    const r = bite(a); o.body = [r * 0.16, 0, sin(w) * 0.055 * g, abs(sin(w)) * 0.035 * g - r * 0.06]; o.head = [sin(w * 2) * 0.05 * g - r * 0.5, sin(t * 0.8) * 0.16 * (1 - r), 0, 0, r * 0.3];
    for (const [n, p] of [['FL', 0], ['BR', 0.5], ['FR', PI], ['BL', PI + 0.5]]) o[`leg${n}`] = [sin(w + p) * 0.5 * g, 0, 0, max(0, cos(w + p)) * 0.10 * g];
  },
  brute(o, w, g, a, t) {
    const up = a > 0 ? (a < 0.5 ? ease(a / 0.5) : 1 - ease(min(1, (a - 0.5) / 0.14))) : 0, down = a > 0.5 ? 1 - ease(min(1, (a - 0.5) / 0.5)) : 0;
    o.body = [0.06 + sin(w * 2) * 0.04 * g - up * 0.55 + down * 0.4, sin(w) * 0.09 * g, sin(w) * 0.05 * g, abs(sin(w)) * 0.06 * g + sin(t * 1.4) * 0.012 + up * 0.28 - down * 0.14]; o.head = [up * 0.4 - down * 0.35 + sin(t * 1.1) * 0.04, sin(t * 0.7) * 0.16 * (1 - g) - sin(w) * 0.08 * g, 0];
    for (const [s, p, k] of [['L', 0, 1], ['R', PI, -1]]) { const q = w + p; o[`upper${s}`] = [lerp(sin(q) * 0.55 * g, -2.5, up) - down * 0.7, 0, up * 0.22 * k]; o[`fore${s}`] = [lerp(-0.12 - max(0, cos(q)) * 0.5 * g, -0.7, up) + down * 0.3, 0, 0]; o[`leg${s}`] = [sin(q + PI) * 0.5 * g + up * 0.45, 0, 0]; }
  },
  titan(o, w, g, a, t) {
    const up = a > 0 ? (a < 0.55 ? ease(a / 0.55) : 1 - ease(min(1, (a - 0.55) / 0.11))) : 0, down = a > 0.55 ? 1 - ease(min(1, (a - 0.55) / 0.45)) : 0;
    o.body = [0.05 - up * 0.32 + down * 0.6, sin(w) * 0.10 * g, sin(w) * 0.035 * g, -abs(cos(w)) * 0.06 * g + sin(t * 0.9) * 0.015 - down * 0.28]; o.head = [up * 0.2 - down * 0.5 + 0.12, sin(t * 0.5) * 0.18 * (1 - up), 0];
    for (const [s, p, k] of [['L', 0, 1], ['R', PI, -1]]) { const q = w + p; o[`upper${s}`] = [lerp(-sin(q) * 0.42 * g, -2.7, up) - down * 1.2, 0, (0.10 + up * 0.12) * k]; o[`fore${s}`] = [lerp(-0.28 - max(0, -sin(q)) * 0.35 * g, -0.6, up), 0, 0]; o[`thigh${s}`] = [sin(q) * 0.50 * g - down * 0.6, 0, 0]; o[`shin${s}`] = [max(0, cos(q + 0.35)) * 0.85 * g + down * 0.7, 0, 0]; }
  },
};
const bite = (a) => (a <= 0 ? 0 : a < 0.5 ? -ease(a / 0.5) * 0.45 : a < 0.62 ? lerp(-0.45, 1, (a - 0.5) / 0.12) : 1 - ease(min(1, (a - 0.62) / 0.38)));
/** Metres walked for one full turn of the gait. */
const STRIDE = { mote: 1.1, dart: 2.3, crawler: 1.1, wisp: 4, shellback: 1.5, brute: 2.4, titan: 4.4 };

export class Herd {
  constructor(scene, tier) { Object.assign(this, { scene, tier, kinds: {} }); }

  async load() {
    const mats = { flesh: gloomFlesh(), stone: hewn({ tint: [0.42, 0.39, 0.35], size: 0.9, mossy: 0.62, live: true }), wood: hewn({ tint: [0.23, 0.17, 0.12], size: 0.6, mossy: 0.35, live: true }), glow: gloomGlow(), wing: gloomWing() };
    await Promise.all(Object.entries(KIN).map(async ([kind, K]) => {
      const [set, rig] = await Promise.all([parts(`gloom/${K.model}.glb`), fetch(new URL(`../realm/gloom/${K.model}.json`, document.baseURI)).then((q) => q.json())]);
      const state = new THREE.InstancedBufferAttribute(new Float32Array(K.cap * 4), 4).setUsage(THREE.DynamicDrawUsage), meshes = [], fur = gloomFur(K.fur);
      for (const [name, list] of Object.entries(set)) {
        const cut = name.lastIndexOf('_'), part = name.slice(0, cut), stuff = name.slice(cut + 1), g = list[0].geometry; g.setAttribute('aState', state);
        const m = new THREE.InstancedMesh(g, stuff === 'fur' ? fur : mats[stuff], K.cap); m.count = 0; m.frustumCulled = false; m.castShadow = stuff !== 'glow' && stuff !== 'wing' && (stuff !== 'fur' || this.tier > 1); m.receiveShadow = stuff !== 'glow'; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.scene.add(m); meshes.push([part, m]);
      }
      const up = Object.fromEntries(Object.keys(rig).map((n) => { const p = parentOf(n); return [n, p && !rig[p] ? 'body' : p]; })), depth = (n) => (up[n] ? depth(up[n]) + 1 : 0), order = Object.keys(rig).sort((a, b) => depth(a) - depth(b)); this.kinds[kind] = { K, rig, up, meshes, state, order, joint: Object.fromEntries(order.map((n) => [n, new THREE.Matrix4()])), pose: POSE[K.model] };
    }));
    return this;
  }

  /**
   * Draw this frame's creatures.
   * @param {{kind, x, y, z, yaw, walked, pace, blow, hit, cold, gone, seed, lean}[]} list gone: 0 alive .. 1 fallen
   */
  draw(list, t) {
    for (const [kind, L] of Object.entries(this.kinds)) {
      const mine = list.filter((c) => c.kind === kind).slice(0, L.K.cap), { rig, joint, order, K } = L;
      mine.forEach((c, i) => {
        const o = {}, w = c.walked / (STRIDE[K.model] * K.size) * PI * 2 + c.seed * 6.28; L.pose(o, w, c.pace, c.blow, t + c.seed * 9);
        // a fallen one folds onto its side and sinks into its own smoke
        const fall = ease(min(1, c.gone * 2.2)), s = K.size * (0.94 + c.seed * 0.12) * (c.scale || 1); E.set(0, c.yaw, fall * (K.fly ? 0.3 : 1.15) * (c.seed > 0.5 ? 1 : -1)); Q.setFromEuler(E);
        M.compose(V.set(c.x, c.y + (K.fly || 0) * (1 - fall) - max(0, c.gone - 0.55) * 2.2 * s, c.z), Q, S.setScalar(s));
        for (const n of order) {
          const [rx, ry, rz, up = 0, fwd = 0] = o[n] || [0, 0, 0], p = L.up[n], a = rig[n], b = p ? rig[p] : [0, 0, 0]; E.set(rx, ry, rz); T.compose(V.set(a[0] - b[0], a[1] - b[1] + up, a[2] - b[2] + fwd), Q.setFromEuler(E), ONE);
          joint[n].multiplyMatrices(p ? joint[p] : M, T);
        }
        for (const [part, m] of L.meshes) m.setMatrixAt(i, joint[part]);
        L.state.setXYZW(i, c.hit, c.cold, c.gone, c.seed);
      });
      for (const [, m] of L.meshes) { m.count = mine.length; m.visible = mine.length > 0; if (mine.length) m.instanceMatrix.needsUpdate = true; } if (mine.length) L.state.needsUpdate = true;
    }
  }
}
