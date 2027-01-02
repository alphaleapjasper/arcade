// The stadium: a runway through the crowd to the main stage, its screens, truss, moving lights, and everyone who came.
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { parts, picture } from '../realm/assets.js';
import { rng } from '../realm/place.js';
import { FRONT, GROUND, alloy, black, cloth, gaffer, glare, grille, lamp, lens, night, paper, people, plastic, rubber, screen, shaft, show, strip, tarmac, torches, zone } from './surfaces.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), ONE = V(1, 1, 1);
const place = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(E.set(rx, ry, rz, 'YXZ')), V(s, s, s));
const KIT = ['truss', 'mover', 'blinder', 'rail', 'wedge', 'booth', 'sub', 'jet', 'line'], ROOF = 23, WALL = FRONT - 22, CALM = [6, 11, 6, 11, 6, 11, 0, 5], WILD = [0, 1, 2, 4, 5, 7, 8, 10, 1, 2];
/** The flame projectors, in pairs outward from the runway. */
export const JETS = [[3.62, -7], [3.62, -18], [3.62, -30], [3.62, -44], [9, FRONT - 1], [17, FRONT - 1], [25, FRONT - 1]].flatMap(([x, z]) => [[-x, 0, z], [x, 0, z]]);

export class Arena {
  constructor(stage, tier) { Object.assign(this, { stage, tier, t: 0, pattern: 0, bar: 0 }); this.group = new THREE.Group(); stage.scene.add(this.group); }

  async load() {
    const [sheet, notes, ...kit] = await Promise.all([picture('show/crowd.webp'), fetch(new URL(`${document.documentElement.dataset.root || '../'}realm/show/crowd.json`, document.baseURI)).then((r) => { if (!r.ok) throw new Error(`crowd.json: ${r.status}`); return r.json(); }), ...KIT.map((n) => parts(`arena/${n}.glb`))]);
    this.kit = Object.fromEntries(KIT.map((n, i) => [n, kit[i]])); this.skin = { alloy: alloy(), case: black(), head: black(0.020, 0.42), grille: grille(), lamp: lamp(), lens: lens(), led: screen({ zoom: 2.2, power: 1.0 }) };
    sheet.wrapS = sheet.wrapT = THREE.ClampToEdgeWrapping; sheet.anisotropy = 4; this.rig(); this.set(); this.crew(); this.lights(); this.crowd(sheet, phoneMap(notes)); this.stage.scene.background = null; this.stage.scene.backgroundNode = night();
  }

  /** Many copies of one model. */
  many(model, at, skins = this.skin, shadow = false) { return Object.entries(this.kit[model]).map(([name, [p]]) => { const o = new THREE.InstancedMesh(p.geometry, skins[name], at.length); at.forEach((m, i) => o.setMatrixAt(i, m)); o.castShadow = shadow; o.receiveShadow = true; o.computeBoundingSphere(); this.group.add(o); return o; }); }
  slab(w, h, d, x, y, z, m) { const edge = Math.min(w, h, d) * 0.18, g = new RoundedBoxGeometry(w, h, d, 2, Math.min(0.02, edge)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.75), 3)); const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.receiveShadow = true; this.group.add(o); return o; }
  face(w, h, x, y, z, m, yaw = 0) { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); o.position.set(x, y, z); o.rotation.y = yaw; this.group.add(o); return o; }

  rig() {
    const at = [], H = 3; for (const x of [-47, -26.5, 26.5, 47]) for (const z of [FRONT - 4, FRONT - 20]) for (let i = 0; i < 8; i++) at.push(place(x, i * H + 0.2, z, 0, 0, Math.PI / 2));
    for (const z of [FRONT - 4, FRONT - 12, FRONT - 20]) for (let i = 0; i < 31; i++) at.push(place(-45 + i * H, ROOF, z)); for (const x of [-47, -26.5, 0, 26.5, 47]) for (let i = 0; i < 5; i++) at.push(place(x, ROOF, FRONT - 5.5 - i * H, 0, Math.PI / 2, 0));
    this.many('truss', at); this.many('line', [[-23.6, 0.12], [23.6, -0.12], [-45, 0.5], [45, -0.5]].map(([x, y]) => place(x, ROOF - 0.4, FRONT - 1.6, 0, y, 0))); this.many('blinder', [-39, -31, -17, -9, 9, 17, 31, 39].map((x) => place(x, ROOF - 2.1, FRONT - 3.5, 0.35, 0, 0)));
    const subs = []; for (let x = 5; x < 44; x += 1.16) for (const s of [-1, 1]) subs.push(place(s * x, GROUND, FRONT + 0.9)); this.many('sub', subs);
    const rails = []; for (let z = 9; z > FRONT + 5; z -= 1.2) for (const s of [-1, 1]) rails.push(place(s * 4.62, GROUND, z, 0, s * Math.PI / 2, 0)); for (let x = 5.6; x < 46; x += 1.2) for (const s of [-1, 1]) rails.push(place(s * x, GROUND, FRONT + 4, 0, 0, 0)); this.many('rail', rails);
    this.many('wedge', [place(-3.52, 0, -1.5, 0, Math.PI - 0.45, 0, 0.62), place(3.52, 0, -1.5, 0, Math.PI + 0.45, 0, 0.62)], this.skin, true); this.many('jet', JETS.map(([x, y, z]) => place(x, y, z, 0, 0, 0, 0.8)), this.skin, true); this.many('booth', [place(0, 0, FRONT - 13)]);
  }

  set() {
    const deck = black(0.012, 0.32), dark = tarmac(), curtain = cloth(), trim = alloy(0.30, 0.4), wide = 7.9; this.slab(94, 1.33, 36, 0, GROUND / 2 - 0.02, FRONT - 18, deck); this.slab(wide, 0.10, 72.2, 0, -0.062, FRONT + 36, deck); for (const s of [-1, 1]) { this.slab(0.05, 0.12, 72, s * wide / 2, -0.055, FRONT + 36, trim); this.slab(0.02, 0.05, 72, s * (wide / 2 + 0.03), -0.05, FRONT + 36, strip(s < 0 ? 'a' : 'b')); this.slab(0.03, 1.2, 72, s * (wide / 2 - 0.05), -0.72, FRONT + 36, curtain); }
    this.slab(wide, 1.3, 0.05, 0, -0.7, 10.1, curtain); const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 220).rotateX(-Math.PI / 2), dark); ground.position.set(0, GROUND, -40); this.group.add(ground); for (const s of [-1, 1]) this.slab(41, 0.10, 0.04, s * 25, -0.12, FRONT + 0.03, strip(s < 0 ? 'a' : 'b', 1.9));
    // the screens: one great one, two turned in at the sides that show the sound itself, and lit columns between
    this.face(44, 18, 0, 11.6, WALL, screen({ power: 1.1 })); this.slab(45, 19, 0.6, 0, 11.6, WALL - 0.4, deck); for (const s of [-1, 1]) { this.face(15.5, 18.5, s * 36, 11.6, WALL + 4, screen({ at: [s * 3, 0], zoom: 1.5, bars: true, power: 1.0 }), -s * 0.26); this.face(1.0, 19, s * 24.2, 11.4, WALL + 2, strip(s < 0 ? 'b' : 'a', 1.3)); }
    for (let i = 0; i < 3; i++) { this.slab(34 - i * 7, 0.9, 3, 0, 0.45 + i * 0.9, FRONT - 15.5 - i * 1.7, deck); this.slab(34 - i * 7, 0.5, 0.05, 0, 0.45 + i * 0.9, FRONT - 13.96 - i * 1.7, screen({ at: [0, -5 + i], zoom: 1.4, power: 0.8 })); }
    for (const s of [-1, 1]) { const o = new THREE.Mesh(new THREE.PlaneGeometry(96, 34), dark); o.position.set(s * 60, GROUND + 9.4, -24); o.lookAt(o.position.x - s * 0.60, o.position.y + 0.84, o.position.z); this.group.add(o); }
  }

  /** What a crew leaves along the edge of the deck: cable runs taped down, marks, set lists, water. All of it outside the lanes. */
  crew() {
    const r = rng(41), q = [0.5, 0.8, 1][this.tier], black_ = rubber(), tape = gaffer(), runs = [], strips = [], marks = [], O = new THREE.Object3D();
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { const at = [], x0 = 3.46 + k * 0.085; for (let z = 9.4; z > -52; z -= 1.3) at.push(V(s * (x0 + (r() - 0.5) * 0.045), 0.012 + (k === 1 ? 0.004 : 0), z)); runs.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(at), Math.round(190 * q), 0.016 - k * 0.003, 7)); }
    const cables = mergeGeometries(runs); cables.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cables.attributes.position.count * 3).fill(0.8), 3)); const c = new THREE.Mesh(cables, black_); c.receiveShadow = true; c.castShadow = true; this.group.add(c);
    // tape over the cables, humped where they run under it
    const patch = new THREE.PlaneGeometry(0.44, 0.10, 22, 1).rotateX(-Math.PI / 2), pp = patch.attributes.position; for (let i = 0; i < pp.count; i++) { const x = Math.abs(pp.getX(i)); pp.setY(i, x < 0.13 ? 0.034 - (x / 0.13) ** 2 * 0.006 : Math.max(0.002, 0.028 - (x - 0.13) * 0.5)); } patch.computeVertexNormals();
    for (const s of [-1, 1]) for (let z = 7.4; z > -50; z -= 2.1 + r() * 1.7) { O.position.set(s * (3.545 + (r() - 0.5) * 0.03), 0, z); O.rotation.set(0, (r() - 0.5) * 0.35, 0); O.updateMatrix(); strips.push(O.matrix.clone()); }
    const some = (g, m, list, cast = false) => { const o = new THREE.InstancedMesh(g, m, list.length); list.forEach((a, i) => o.setMatrixAt(i, a)); o.receiveShadow = true; o.castShadow = cast; o.computeBoundingSphere(); this.group.add(o); return o; }; some(patch, tape, strips);
    const mark = new THREE.PlaneGeometry(0.17, 0.028).rotateX(-Math.PI / 2); for (const [x, z] of [[-3.26, 3.1], [3.27, 1.7], [-3.24, -3.4], [3.28, -6.2], [-3.26, -12], [3.25, -17]]) for (const a of [0.75, -0.8]) { O.position.set(x, 0.004 + (a > 0 ? 0.001 : 0), z); O.rotation.set(0, a, 0); O.updateMatrix(); marks.push(O.matrix.clone()); } some(mark, gaffer([0.42, 0.40, 0.34]), marks);
    const sheet = new THREE.PlaneGeometry(0.21, 0.297, 6, 8).rotateX(-Math.PI / 2), sp = sheet.attributes.position; for (let i = 0; i < sp.count; i++) sp.setY(i, 0.006 + Math.max(0, sp.getX(i) * 0.9 + sp.getZ(i) * 0.5 - 0.09) ** 1.5 * 0.9); sheet.computeVertexNormals(); some(sheet, paper(), [place(-3.27, 0, 2.2, 0, 0.2, 0), place(3.25, 0, -1.9, 0, -0.35, 0), place(-3.25, 0, -8.5, 0, 1.2, 0)]);
    const bottle = new THREE.LatheGeometry([[0, 0], [0.030, 0], [0.033, 0.006], [0.033, 0.06], [0.031, 0.066], [0.033, 0.072], [0.033, 0.135], [0.030, 0.152], [0.014, 0.182], [0.0135, 0.196]].map(([x, y]) => new THREE.Vector2(x, y)), 26), cap = new THREE.CylinderGeometry(0.0155, 0.0155, 0.016, 20).translate(0, 0.203, 0), stand = [place(3.30, 0, 2.7, 0, 0.4, 0), place(3.24, 0, 2.55, 0, 2, 0), place(-3.28, 0.034, -2.5, 0, 0.5, Math.PI / 2), place(-3.27, 0, -5.1, 0, 1, 0), place(3.26, 0, -9.7, 0, 1, 0)];
    some(bottle, plastic(), stand, true); cap.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cap.attributes.position.count * 3).fill(0.8), 3)); some(cap, alloy(0.30, 0.45), stand);
  }

  /** Moving lights: on the roof looking down, along the back of the stage and beside the runway looking up. */
  lights() {
    const T = this.tier, roof = [6, 14, 26][T], floor = [4, 8, 14][T], side = [2, 4, 8][T], list = []; for (let i = 0; i < roof; i++) { const row = i % 2, n = Math.ceil(roof / 2), k = (i >> 1) - (n - 1) / 2; list.push({ at: V(k * (78 / n) + (row ? 1.4 : 0), ROOF - 0.35, FRONT - 4 - row * 8), hang: 1, k, side: Math.sign(k) || 1 }); }
    for (let i = 0; i < floor; i++) { const k = i - (floor - 1) / 2; list.push({ at: V(k * (70 / floor), Math.abs(k * (70 / floor)) < 17 ? 0.92 : 0, FRONT - 14.2), k, side: Math.sign(k) || 1 }); } for (let i = 0; i < side; i++) { const s = i % 2 ? 1 : -1; list.push({ at: V(s * 3.62, 0, -12 - (i >> 1) * 12.5), k: i >> 1, side: s, near: 1 }); }
    this.movers = list; list.forEach((l) => { l.dir = V(0, l.hang ? -1 : 1, 0.2).normalize(); l.pow = 0; l.pivot = l.at.clone().add(V(0, l.hang ? -0.42 : 0.42, 0)); }); const n = list.length, bases = list.map((l) => place(l.at.x, l.at.y, l.at.z, l.hang ? Math.PI : 0)), mover = this.kit.mover; this.tints = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const fixed = new THREE.InstancedMesh(mover.case[0].geometry, this.skin.case, n); bases.forEach((m, i) => fixed.setMatrixAt(i, m)); this.group.add(fixed); this.heads = ['head', 'lens'].map((k) => { const g = mover[k][0].geometry; g.setAttribute('tint', this.tints); const o = new THREE.InstancedMesh(g, this.skin[k], n); o.frustumCulled = false; this.group.add(o); return o; });
    const card = (geo) => { const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; g.setAttribute('position', geo.attributes.position); g.setAttribute('aFrom', this.from ||= new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aTo', this.to ||= new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('tint', this.tints); g.instanceCount = n; return g; };
    this.shafts = [new THREE.Mesh(card(new THREE.PlaneGeometry(2, 1, 1, 14).translate(0, 0.5, 0)), shaft(this.stage)), new THREE.Mesh(card(new THREE.PlaneGeometry(2, 2)), glare(this.stage))]; this.shafts.forEach((o) => { o.frustumCulled = false; this.stage.fx.add(o); });
  }

  crowd(sheet, phones) {
    const r = rng(77), keep = [0.42, 0.78, 1][this.tier], spots = [], add = (x, y, z, size, stand = false) => { const s = size * (0.93 + r() * 0.12) * (x > 0 ? -1 : 1), calm = CALM[Math.floor(r() * CALM.length)], wild = WILD[Math.floor(r() * WILD.length)]; spots.push([x, y, z, s, r() < 0.03 ? 9 : calm, r() < 0.06 ? (r() < 0.5 ? 3 : 9) : wild, stand ? 0.3 + r() * 0.7 : 0.08 + r() * 0.8, r() * 0.14 - 0.07]); };
    for (let z = 8.6; z > FRONT + 5; z -= 0.64) for (const s of [-1, 1]) for (let x = 5.02; x < 45; x += 0.56) { const far = Math.hypot(x, z - 6); if (r() > (far < 16 ? 1 : keep) || (x > 5.1 && r() < 0.07) || (s < 0 && Math.hypot(x - 9.6, z - 5.4) < 2.3)) continue; add(s * (x + (r() - 0.5) * (x > 5.1 ? 0.34 : 0.10)), GROUND - 0.02, z + (r() - 0.5) * 0.40, 1); }
    for (let i = 0; i < 15; i++) for (const s of [-1, 1]) for (let z = 14; z > FRONT; z -= 0.86) if (r() < keep * 0.9) add(s * (47 + i * 1.62), GROUND + 1.2 + i * 1.16, z + r() * 0.3, 1, true);
    [[0, 0.62, FRONT - 14.0, 5], [-7.5, 0.9, FRONT - 15, 1], [7.5, 0.9, FRONT - 15, 4], [-12, 0.9, FRONT - 15, 2], [12, 0.9, FRONT - 15, 7]].forEach(([x, y, z, who]) => spots.push([x, y, z, x > 0 ? -1 : 1, who, who, 0.5, 0]));
    spots.sort((a, b) => Math.hypot(a[0], a[2] - 6) - Math.hypot(b[0], b[2] - 6)); const n = spots.length, g = new THREE.InstancedBufferGeometry(), card = new THREE.PlaneGeometry(1, 1); g.index = card.index; g.setAttribute('position', card.attributes.position); g.setAttribute('uv', card.attributes.uv); g.setAttribute('normal', card.attributes.normal); g.setAttribute('aSpot', new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap((s) => s.slice(0, 4))), 4)); g.setAttribute('aWho', new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap((s) => s.slice(4))), 4)); g.instanceCount = n;
    const o = new THREE.Mesh(g, people(sheet, phones)); o.frustumCulled = false; this.group.add(o); this.count = n;
    const m = [160, 420, 900][this.tier], q = new THREE.InstancedBufferGeometry(), dot = new THREE.PlaneGeometry(2, 2), at = new Float32Array(m * 4); for (let i = 0; i < m; i++) { const s = r() < 0.5 ? -1 : 1; if (r() < 0.62) { const k = r() * 14; at.set([s * (47 + k * 1.62), GROUND + 3.3 + k * 1.16, 12 - r() * 72, r()], i * 4); } else at.set([s * (7 + r() * 37), 0.75 + r() * 0.4, -2 - r() * 54, r()], i * 4); }
    q.index = dot.index; q.setAttribute('position', dot.attributes.position); q.setAttribute('aSpot', new THREE.InstancedBufferAttribute(at, 4)); q.instanceCount = m; const t = new THREE.Mesh(q, torches()); t.frustumCulled = false; t.renderOrder = 3; this.group.add(t);
  }

  /** Aim every light. kick: 0, or how hard this frame's beat lands (1 on the first of a bar). */
  update(dt, kick) {
    this.t += dt; if (kick === 1 && ++this.bar % 4 === 0) this.pattern = (this.pattern + 1 + Math.floor(Math.random() * 3)) % 5; if (kick) this.step = (this.step || 0) + 1;
    const E_ = show.energy.value, F = show.fever.value, D = show.drop.value, B = show.beat.value, dead = 1 - show.dead.value, t = this.t * (0.55 + E_ * 0.5 + D * 1.1), P = this.pattern, want = V(0, 0, 0), white = new THREE.Color(1, 0.96, 0.9), c = new THREE.Color(), k1 = 1 - Math.exp(-dt * (4 + D * 8));
    this.movers.forEach((l, i) => {
      const k = l.k, s = l.side, w = Math.sin(t + k * 0.42), u = Math.cos(t * 0.8 + k * 0.7);
      if (l.hang) { if (P === 0) want.set(w * 0.75, -0.62, 0.78 + u * 0.25); else if (P === 1) want.set(-s * 0.55 - k * 0.03, -0.55 + w * 0.12, 0.9); else if (P === 2) want.set(k * 0.12, -0.35 + 0.35 * Math.sin(t * 1.3), 1); else if (P === 3) want.set(Math.sin(t + (i % 2) * 3.1416) * 0.7, -0.7, 0.6); else want.set(k * 0.05 + w * 0.2, -0.95, 0.35 + 0.3 * u); }
      else if (l.near) want.set(-s * (0.25 + 0.35 * u), 1, 0.15 + 0.5 * w); else if (P % 2) want.set(k * 0.16 + w * 0.18, 1, 0.55 + u * 0.3); else want.set(-k * 0.10 + u * 0.25, 1, 0.35 + 0.35 * w);
      l.dir.lerp(want.normalize(), k1).normalize(); const turn = P === 2 || D > 0.5 ? ((i + (this.step || 0)) % 2 ? 1 : 0.15) : 1, on = (0.16 + E_ * 0.62 + F * 0.35 + D * 0.8) * (0.55 + B * 0.6) * turn * dead * (l.near ? 0.5 + F * 0.4 : 1); l.pow += (on - l.pow) * (1 - Math.exp(-dt * 12));
      c.copy(i % 5 === 2 && E_ > 0.6 ? white : i % 2 ? zone.a.value : zone.b.value).lerp(white, show.strobe.value * 0.7); this.from.setXYZW(i, l.pivot.x + l.dir.x * 0.26, l.pivot.y + l.dir.y * 0.26, l.pivot.z + l.dir.z * 0.26, l.pow); this.to.setXYZW(i, l.dir.x, l.dir.y, l.dir.z, l.near ? 34 : 62); this.tints.setXYZ(i, c.r * l.pow, c.g * l.pow, c.b * l.pow);
      M.compose(l.pivot, Q.setFromUnitVectors(UP, l.dir), ONE).multiply(DOWN); this.heads.forEach((h) => h.setMatrixAt(i, M));
    });
    this.from.needsUpdate = this.to.needsUpdate = this.tints.needsUpdate = true; this.heads.forEach((h) => { h.instanceMatrix.needsUpdate = true; });
  }
}
const DOWN = new THREE.Matrix4().makeTranslation(0, -0.42, 0);

/** Where each filming hand's screen sits on its card: a small texture, one texel per person and step. */
function phoneMap({ people: n, steps, phones }) { const d = new Float32Array(n * steps * 4); for (const [who, at] of Object.entries(phones)) for (const [k, q] of Object.entries(at)) { const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]), lo = [Math.min(...xs), Math.min(...ys)], hi = [Math.max(...xs), Math.max(...ys)]; d.set([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (hi[0] - lo[0]) / 2 * 0.93, (hi[1] - lo[1]) / 2 * 0.86], (+k * n + +who) * 4); } const t = new THREE.DataTexture(d, n, steps, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; }

/** What shiny things see: a dark bowl with the screens burning ahead. One small picture per song. */
export function reflections(a, b, sun) {
  const w = 128, h = 64, d = new Float32Array(w * h * 4), c = new THREE.Color(), dir = V(0, 0, 0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = ((x + 0.5) / w - 0.5) * Math.PI * 2, v = ((y + 0.5) / h - 0.5) * Math.PI, k = (y * w + x) * 4; dir.set(Math.cos(u) * Math.cos(v), Math.sin(v), Math.sin(u) * Math.cos(v)); let r = 0.010, g = 0.010, l = 0.014;
    if (dir.z < -0.05) { const s = 84 / -dir.z, px = dir.x * s, py = dir.y * s; if (py > 1 && py < 21) { if (Math.abs(px) < 22) { c.copy(a).lerp(sun, Math.max(0, 1 - Math.abs(px) / 16)); r += c.r * 5; g += c.g * 5; l += c.b * 5; } else if (Math.abs(px) > 27 && Math.abs(px) < 45) { c.copy(b).multiplyScalar(2.6); r += c.r; g += c.g; l += c.b; } } }
    const lamp = Math.max(0, Math.cos(u * 9)) ** 20 * Math.exp(-(((v - 0.42) / 0.07) ** 2)) * 7; c.copy(u > 0 ? a : b); r += c.r * lamp; g += c.g * lamp; l += c.b * lamp; if (v < 0) { const f = Math.exp(v * 3) * 0.05; r += c.r * f; g += c.g * f; l += c.b * f; } d.set([r, g, l, 1], k);
  }
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.FloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
