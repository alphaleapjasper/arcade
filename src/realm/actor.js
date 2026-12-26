// Characters: loading and cloning, blending between clips, and a cape that hangs, swings and drags.
import * as THREE from 'three/webgpu';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';
import { loadGltf, progress } from './assets.js';
import { makeFx, wear } from './wear.js';

let clips = null;
/** The shared motion library: Map of clip name to AnimationClip. */
export async function loadMoves() {
  if (!clips) {
    const g = await loadGltf('motion/moves.glb');
    clips = new Map(g.animations.map((c) => [c.name, c]));
  }
  return clips;
}

const protos = new Map();
/** Load a character once; `spawn` then makes copies. */
export async function loadCharacter(name) {
  if (!protos.has(name)) protos.set(name, Promise.all([loadGltf(`chars/${name}.glb`), loadMoves()]).then(([g]) => g.scene));
  return protos.get(name);
}

export class Actor {
  /**
   * @param {THREE.Object3D} proto from loadCharacter
   * @param {{scale?: number, inner?: string, mats?: Map<string, THREE.Material>, fx?: object}} o pass `mats` and `fx` to share materials between copies
   */
  constructor(proto, { scale = 1, inner, mats = new Map(), fx = makeFx(inner) } = {}) {
    this.root = new THREE.Group();
    this.model = cloneRig(proto);
    this.model.scale.setScalar(scale);
    this.root.add(this.model);
    this.fx = fx; this.mats = mats; this.scale = scale;
    this.bones = {};
    this.weapon = null;
    const loose = [];
    this.model.traverse((o) => {
      if (o.isBone) this.bones[o.name] = o;
      if (!o.isMesh) return;
      const kind = o.material.name;
      if (!mats.has(kind)) mats.set(kind, wear(kind, fx));
      o.material = mats.get(kind);
      o.castShadow = kind !== 'glow' && kind !== 'flame'; o.receiveShadow = true;
      if (o.isSkinnedMesh) o.frustumCulled = false; else loose.push(o);
    });
    if (loose.length) this.arm(loose);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = new Map();
    this.now = null;
    this.gait = null;
  }

  /** Put the loose meshes (the weapon) in the right hand. */
  arm(loose) {
    this.weapon = new THREE.Group();
    const parent = loose[0].parent;
    const top = parent.isMesh || parent === this.model || parent.isScene ? null : parent;
    // a group holds the size and place the compression took out of its meshes, so it moves as one
    if (top) this.weapon.add(top); else for (const m of loose) this.weapon.add(m);
    this.bones.hand_r.add(this.weapon);
  }

  action(name) {
    if (!this.actions.has(name)) {
      const clip = clips.get(name);
      if (!clip) throw new Error(`no clip called ${name}`);
      this.actions.set(name, this.mixer.clipAction(clip));
    }
    return this.actions.get(name);
  }

  /** Cross-fade to a clip. `from` and `to` are seconds within the clip; `speed` is playback rate. */
  play(name, { fade = 0.15, speed = 1, loop = true, from = 0, restart = false } = {}) {
    const a = this.action(name);
    if (this.now === a && !restart) { a.timeScale = speed; return a; }
    const prev = this.now;
    a.enabled = true;
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !loop;
    a.time = from; a.timeScale = speed;
    a.setEffectiveWeight(1);
    if (this.gait) { for (const g of this.gait) g.fadeOut(fade); this.gait = null; a.fadeIn(fade); }
    else if (prev && prev !== a) { prev.fadeOut(fade); a.fadeIn(fade); }
    a.play();
    this.now = a;
    return a;
  }

  /**
   * Walk, jog and run as one blend. `table` is [[speed, clip, stride], ...]: at `speed` m/s the clip
   * plays alone; stride is the ground speed the clip was made for, so feet don't slide.
   */
  locomotion(table, v, fade = 0.18) {
    if (!this.gait) {
      const phase = 0;
      this.gait = table.map(([, clip]) => { const a = this.action(clip); a.reset(); a.setLoop(THREE.LoopRepeat, Infinity); a.time = phase * a.getClip().duration; a.play(); a.fadeIn(fade); return a; });
      if (this.now) { this.now.fadeOut(fade); this.now = null; }
      this.blend = 0;
    }
    let i = 0;
    while (i < table.length - 2 && v > table[i + 1][0]) i++;
    const [v0] = table[i], [v1] = table[i + 1], k = Math.min(1, Math.max(0, (v - v0) / (v1 - v0)));
    // moving clips share one phase, so the feet cross together while blending
    const lead = this.gait[Math.max(1, k > 0.5 ? i + 1 : i)], ph = lead.time / lead.getClip().duration;
    this.gait.forEach((a, j) => {
      const w = j === i ? 1 - k : j === i + 1 ? k : 0;
      a.weight = w; a.enabled = true;
      if (j > 0) {
        if (a !== lead) a.time = ph * a.getClip().duration;
        a.timeScale = table[j][2] ? Math.max(0.6, v) / table[j][2] : 1;
      }
    });
  }

  update(dt) { this.mixer.update(dt); }

  dispose() { this.mixer.stopAllAction(); this.root.removeFromParent(); }
}

// ------------------------------------------------------------------ cape
const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), m4 = new THREE.Matrix4();

/** Cloth pinned to a bone: a small Verlet grid, pushed out of the body by capsules. */
export class Cape {
  constructor(actor, material, { cols = 11, rows = 15, width = 0.52, length = 1.12, bone = 'spine_03', pin = [0, 0.17, -0.13] } = {}) {
    Object.assign(this, { actor, cols, rows, bone: actor.bones[bone], scale: actor.scale });
    const n = cols * rows;
    this.p = new Float32Array(n * 3); this.q = new Float32Array(n * 3);
    this.links = [];
    const uv = new Float32Array(n * 2), col = new Float32Array(n * 3), idx = [];
    this.pins = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const k = j * cols + i, u = i / (cols - 1) * 2 - 1;
      uv[k * 2] = u * width / 2; uv[k * 2 + 1] = -j / (rows - 1) * length;
      col[k * 3] = 0.55 + 0.4 * (j / rows); col[k * 3 + 1] = 0.5; col[k * 3 + 2] = 0.5;
      const spread = 1 + 0.55 * (j / (rows - 1));
      const dx = width * spread / (cols - 1), dy = length / (rows - 1);
      if (i) this.links.push([k - 1, k, dx]);
      if (j) this.links.push([k - cols, k, dy]);
      if (i && j) { this.links.push([k - cols - 1, k, Math.hypot(dx, dy)]); this.links.push([k - cols, k - 1, Math.hypot(dx, dy)]); }
      if (j > 1) this.links.push([k - cols * 2, k, dy * 2]);
      // the top edge wraps round the shoulders
      if (j === 0) this.pins.push([k, new THREE.Vector3(pin[0] + u * width / 2, pin[1] - Math.abs(u) ** 2 * 0.02, pin[2] + Math.abs(u) ** 2.2 * 0.13)]);
      const torn = j > rows - 4 && Math.sin(i * 12.9898 + j * 78.233) * 43758.5453 % 1 > 0.35;
      if (i && j && !torn) idx.push(k - cols - 1, k - 1, k - cols, k - cols, k - 1, k);
    }
    const g = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.attr);
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.body = [['spine_03', 'pelvis', 0.185], ['neck_01', 'spine_03', 0.13], ['thigh_l', 'calf_l', 0.125], ['thigh_r', 'calf_r', 0.125], ['calf_l', 'foot_l', 0.09], ['calf_r', 'foot_r', 0.09]]
      .map(([x, y, r]) => [actor.bones[x], actor.bones[y], r * actor.scale]);
    this.t = 0; this.acc = 0; this.fresh = true;
  }

  /** Where a pin sits now. The bone's own axes differ from the model's, so pins are kept in model space. */
  pinAt(local, out) { return out.copy(local).applyMatrix4(this.toBone).applyMatrix4(this.bone.matrixWorld); }

  update(dt, wind, floor = 0) {
    const { p, q, cols, rows } = this, n = cols * rows;
    if (!this.toBone) {
      // from "metres round the bone, model axes" to the bone's axes, taken from the rest pose
      const inv = this.actor.restInverse(this.bone);
      this.toBone = inv;
    }
    const pins = this.pins.map(([k, l]) => [k, this.pinAt(l, new THREE.Vector3())]);
    // a jump (a new game, a scene change) starts the cloth afresh instead of dragging it across the court
    const top = pins[cols >> 1][1];
    if (this.lastTop && this.lastTop.distanceTo(top) > 1.2) this.fresh = true;
    this.lastTop = top.clone();
    if (this.fresh) {
      for (let k = 0; k < n; k++) { const top = pins[k % cols][1], j = Math.floor(k / cols); p[k * 3] = q[k * 3] = top.x; p[k * 3 + 1] = q[k * 3 + 1] = top.y - j * 0.07; p[k * 3 + 2] = q[k * 3 + 2] = top.z; }
      this.fresh = false;
    }
    this.acc = Math.min(0.05, this.acc + dt);
    const h = 1 / 90;
    const caps = this.body.map(([x, y, r]) => [x.getWorldPosition(new THREE.Vector3()), y.getWorldPosition(new THREE.Vector3()), r]);
    while (this.acc >= h) {
      this.acc -= h; this.t += h;
      const t = this.t;
      for (let k = cols; k < n; k++) {
        const o = k * 3, gust = 0.55 + 0.45 * Math.sin(t * 1.7 + p[o] * 1.3) + 0.35 * Math.sin(t * 5.1 + p[o + 1] * 4 + k);
        for (let c = 0; c < 3; c++) {
          const cur = p[o + c], acc = c === 1 ? -9.8 : (c === 0 ? wind.x : wind.y) * gust * 2.4;
          p[o + c] = cur + (cur - q[o + c]) * 0.985 + acc * h * h; q[o + c] = cur;
        }
      }
      for (const [k, w] of pins) { p[k * 3] = w.x; p[k * 3 + 1] = w.y; p[k * 3 + 2] = w.z; }
      for (let it = 0; it < 5; it++) {
        for (const [i, j, rest] of this.links) {
          const x = i * 3, y = j * 3, dx = p[y] - p[x], dy = p[y + 1] - p[x + 1], dz = p[y + 2] - p[x + 2], d = Math.hypot(dx, dy, dz) || 1e-6;
          const L = rest * this.scale, k = (d - L) / d * 0.5, fi = i < cols ? 0 : j < cols ? 1 : 1, fj = j < cols ? 0 : i < cols ? 2 : 1;
          p[x] += dx * k * fi; p[x + 1] += dy * k * fi; p[x + 2] += dz * k * fi;
          p[y] -= dx * k * fj; p[y + 1] -= dy * k * fj; p[y + 2] -= dz * k * fj;
        }
      }
      for (const [s, e, r] of caps) {
        a.subVectors(e, s); const len2 = a.lengthSq() || 1;
        for (let k = cols; k < n; k++) {
          const o = k * 3; v.set(p[o] - s.x, p[o + 1] - s.y, p[o + 2] - s.z);
          const u = Math.min(1, Math.max(0, v.dot(a) / len2)); b.copy(a).multiplyScalar(u); v.sub(b);
          const d = v.length();
          if (d < r && d > 1e-5) { const push = (r - d) / d; p[o] += v.x * push; p[o + 1] += v.y * push; p[o + 2] += v.z * push; }
        }
      }
      for (let k = cols; k < n; k++) if (p[k * 3 + 1] < floor + 0.03) { p[k * 3 + 1] = floor + 0.03; q[k * 3] += (p[k * 3] - q[k * 3]) * 0.4; q[k * 3 + 2] += (p[k * 3 + 2] - q[k * 3 + 2]) * 0.4; }
    }
    this.attr.array.set(p); this.attr.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

/** The matrix from offsets round a bone in the model's axes to that bone's own space, from the rest pose. */
Actor.prototype.restInverse = function restInverse(bone) {
  let sk = null;
  this.model.traverse((o) => { if (!sk && o.isSkinnedMesh) sk = o.skeleton; });
  const rest = sk.boneInverses[sk.bones.indexOf(bone)].clone().invert();
  // boneInverses include the compression's scale, so rebuild the turn alone
  const q = new THREE.Quaternion(), s = new THREE.Vector3();
  rest.decompose(new THREE.Vector3(), q, s);
  return m4.clone().makeRotationFromQuaternion(q.invert());
};

export { progress };
