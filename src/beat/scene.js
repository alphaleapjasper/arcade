// The show: your four pads at the end of a runway, the rings coming down it, and the whole stadium answering.
import * as THREE from 'three/webgpu';
import { exp, pow, smoothstep, uniform, uv, vec4 } from 'three/tsl';
import { material, materialsReady, parts } from '../realm/assets.js';
import { Blasts } from '../realm/blast.js';
import { Flashes, KIND, Sparks } from '../realm/fx.js';
import { Arena, JETS, reflections } from './arena.js';
import { lightOf } from './data.js';
import { FRONT, HALF, LANE, additive, alloy, black, burnt, drum, halo, hot, rod, rubber, runway, show, smoke, tube, zone } from './surfaces.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), ease = (r, dt) => 1 - Math.exp(-r * dt), laneX = (l) => (l - 1.5) * LANE, SEEN = -FRONT - 1, HIDE = new THREE.Matrix4().makeScale(0, 0, 0), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
const mixed = (a, b, k) => new THREE.Color(a).lerp(new THREE.Color(b), k);

/** Many moving copies of one model. Each keeps its own slot while it lives, so its motion is known from frame to frame. */
class Swarm {
  constructor(scene, list, n) {
    this.n = n; this.used = new Uint8Array(n); this.tint = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.meshes = list.map(([geometry, skin, shadow]) => { const g = geometry.clone(); g.setAttribute('tint', this.tint); const o = new THREE.InstancedMesh(g, skin, n); o.frustumCulled = false; o.castShadow = !!shadow; o.receiveShadow = true; for (let i = 0; i < n; i++) o.setMatrixAt(i, HIDE); scene.add(o); return o; });
  }

  put(id, at, turn, scale, color, power = 1) { const i = ((id % this.n) + this.n) % this.n; this.used[i] = 2; M.compose(at, Q.setFromEuler(turn), scale); for (const o of this.meshes) o.setMatrixAt(i, M); this.tint.setXYZ(i, color.r * power, color.g * power, color.b * power); }
  done() { for (let i = 0; i < this.n; i++) { if (this.used[i] === 1) for (const o of this.meshes) o.setMatrixAt(i, HIDE); if (this.used[i]) this.used[i]--; } for (const o of this.meshes) o.instanceMatrix.needsUpdate = true; this.tint.needsUpdate = true; }
}

export class Theatre {
  constructor(stage, tier) { Object.assign(this, { stage, tier, t: 0, shake: 0, speed: 30, view: 'title', beat: 0, level: 0.3, mirrors: {} }); this.cam = { pos: V(0, 2, 8), aim: V(0, 1, -10), fov: 50, fresh: true }; }

  async load() {
    const { stage, tier } = this, S = stage.scene; material('concrete_floor_02'); stage.camera.far = 420; stage.setMood('stadium', reflections(zone.a.value, zone.b.value, zone.sun.value)); S.environmentRotation.set(0, 0, 0); this.arena = new Arena(stage, tier);
    Object.assign(stage.sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -30, near: 1, far: 200 }); stage.sun.shadow.camera.updateProjectionMatrix(); stage.sun.shadow.normalBias = 0.02;
    stage.build({ mirror: { far: 70, thick: 0.6, power: 1.5 }, glow: [0.34, 0.8, 0.95], bounce: 5, colour: 1.12, shafts: false, clean: { reach: 5 } }); this.pyro = await new Blasts(stage, 40, 'flame').load(); this.sparks = new Sparks(stage, [500, 1100, 2200][tier]); this.flash = new Flashes(S, [1, 2, 4][tier]);
    const [pad, dead, ring] = await Promise.all([parts('club/pad.glb'), parts('club/static.glb'), parts('arena/ring.glb'), this.arena.load()]);
    const deck = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 + 0.1, 72).rotateX(-Math.PI / 2), runway()); deck.position.z = FRONT + 36; deck.receiveShadow = true; S.add(deck);
    const chrome = alloy(0.55, 0.22), mats = { trim: chrome, rubber: rubber(), cone: drum(), neon: halo() }; [0, 1, 2, 3].forEach((i) => { const g = new THREE.Group(); for (const [k, m] of Object.entries(mats)) { const o = new THREE.Mesh(pad[k][0].geometry, m); o.userData.lane = i; o.castShadow = k === 'trim'; o.receiveShadow = true; g.add(o); } g.position.set(laneX(i), 0.02, 0); g.scale.setScalar(1.02); S.add(g); });
    const pipe = new THREE.CylinderGeometry(0.17, 0.17, 1, 22, 1).rotateX(Math.PI / 2).translate(0, 0, -0.5), bar = new THREE.CylinderGeometry(0.04, 0.04, 1, 12).rotateZ(Math.PI / 2), ringSet = [[ring.rim[0].geometry, black(0.012, 0.35), 1], [ring.glow[0].geometry, tube()], [ring.glass[0].geometry, smoke()], [ring.alloy[0].geometry, chrome]];
    this.rings = new Swarm(S, ringSet, 72); this.ends = new Swarm(S, ringSet.slice(0, 2), 24); this.holds = new Swarm(S, [[pipe, rod()]], 24); this.bars = new Swarm(S, [[bar, rod()]], 24); this.dead = new Swarm(S, [[dead.burnt[0].geometry, burnt(), 1], [dead.hot[0].geometry, hot()]], 12);
    this.posts = this.shafts(); await materialsReady(); for (const song of this.songs || []) this.theme(song, true);
  }

  /** One tall shaft per lane, thrown up by a hit. */
  shafts() {
    const geo = new THREE.PlaneGeometry(2.6, 4.6).translate(0, 2.3, 0), own = (k, v, kind) => uniform(v, kind).onObjectUpdate(({ object }) => object.userData[k] ?? v), c = own('tint', new THREE.Color(), 'color'), p = own('power', 0), m = additive(), x = uv().x.sub(0.5).mul(2); m.colorNode = vec4(c.mul(p).mul(exp(x.mul(x).mul(-7))).mul(smoothstep(1, 0.4, x.abs())).mul(pow(uv().y.oneMinus(), 2.6)).mul(0.42), 0);
    return [0, 1, 2, 3].map((l) => { const o = new THREE.Mesh(geo, m); o.position.set(laneX(l), 0.05, 0); o.userData = { tint: new THREE.Color(), power: 0 }; o.visible = false; this.stage.fx.add(o); return o; });
  }

  /** A song's own light over the same stadium. */
  theme(song, now = false) {
    const T = song.theme, { lanes, dusk } = lightOf(song), a = new THREE.Color(T.a), b = new THREE.Color(T.b), sun = new THREE.Color(T.sun), L = this.stage.look; show.look.value = Math.max(0, (this.songs || []).indexOf(song)); const goal = new Map([[zone.a, a], [zone.b, b], [zone.sun, sun], [zone.sky, new THREE.Color(T.sky)], [L.near, mixed(T.sky, dusk, 0.16)], [L.glow, mixed(dusk, T.sun, 0.4).multiplyScalar(0.35)], [this.sunlight ||= { value: this.stage.sun.color }, mixed(T.a, T.sun, 0.45)]]);
    this.goal = goal; this.laneGoal = lanes.map((c) => new THREE.Color(c)); const was = [...goal.keys()].map((u) => u.value.clone()); this.stage.scene.environment = this.mirrors[song.id] ||= reflections(a, b, sun); if (now) { for (const [u, c] of goal) u.value.copy(c); this.laneGoal.forEach((c, i) => show.lane.array[i].copy(c)); } else [...goal.keys()].forEach((u, i) => u.value.copy(was[i]));
  }

  play(game) { this.game = game; this.shake = 0; show.flash.array.fill(0); show.press.array.fill(0); show.strobe.value = show.dead.value = 0; this.stage.cold.value = this.stage.hurt.value = 0; }

  look(view) { this.view = view; }
  async warm() { this.camera(0.016); const back = this.stage.drawAll(); for (let i = 0; i < 3; i++) { this.arena.update(0.016, 0); this.pyro.add({ pos: [0, 0, -5], life: 0.3 }); this.pyro.update(0.02, this.stage.camera.position); this.posts.forEach((b) => { b.visible = true; }); this.sparks.add({ kind: KIND.smoke, pos: [0, 1, -4], life: 0.2 }); this.stage.render(); await new Promise((r) => requestAnimationFrame(r)); } back(); }

  // ---------------------------------------------------------------- what happened
  events(list) { for (const e of list) switch (e.type) {
    case 'judge': if (e.kind === 'miss') { this.stage.hurt.value = Math.max(this.stage.hurt.value, 0.28); break; } this.strike(e.note.lane, e.kind, e.part, e.note.chord); break;
    case 'zap': { const x = laneX(e.lane); this.stage.hurt.value = 0.8; this.shake = 1; this.flash.add([x, 0.6, 0], '#ff4a3a', 60, 0.3, 9); this.sparks.burst(46, { kind: KIND.spark, pos: [x, 0.3, 0], dir: [0, 1, 0.2], cone: 0.4, speed: [3, 11], life: [0.2, 0.7], size: 0.02, stretch: 0.03, color: ['#ffffff', '#ff3a2a'], glow: 12, grav: 14 }); this.sparks.burst(14, { kind: KIND.smoke, pos: [x, 0.3, 0], dir: [0, 1, 0], cone: 0.5, speed: [0.6, 2.4], life: [0.5, 1.2], size: [0.2, 1.1], color: '#221a24', alpha: [0.6, 0] }); break; }
    case 'fever': if (e.on) { this.shake = 0.8; show.strobe.value = this.calmCamera ? 0.1 : 0.45; for (const [x, , z] of JETS.slice(0, 4)) this.sparks.burst(46, { kind: KIND.spark, pos: [x, 0.4, z], dir: [0, 1, 0], cone: 0.86, speed: [9, 19], life: [0.8, 1.7], size: 0.022, stretch: 0.02, color: ['#fff4d8', '#ffc46a'], glow: 13, grav: 11 }); } break;
    case 'drop': if (e.on) { this.shake = 1; this.punch = 1; this.flash.add([0, 2.5, -4], '#ffffff', 160, 0.5, 26); show.strobe.value = this.calmCamera ? 0.15 : 0.8; this.fire(1); this.confetti(); } break;
    case 'bar': if (e.up) this.lift = 1; break; case 'fail': this.stage.hurt.value = 1; this.shake = 1; break;
  } }

  /** Every projector throws a column of flame, the near ones a moment before the far. */
  fire(power) { for (const [x, , z] of JETS) { const near = z > FRONT, wait = -z * 0.004; this.pyro.add({ pos: [x, 0.30, z], size: (near ? 5.0 : 8.6) * power, life: 1.05 + Math.random() * 0.15, wait, heat: 1.25, cover: 0.35, rise: 0, roll: (Math.random() - 0.5) * 0.08 }); if (near) { this.flash.add([x, 2.6, z], '#ff9a4a', 90, 0.8, 16); this.sparks.burst([6, 12, 20][this.tier], { kind: KIND.spark, pos: [x, 1.2, z], dir: [0, 1, 0], cone: 0.8, speed: [5, 14], life: [0.5, 1.1], size: 0.016, stretch: 0.02, color: ['#fff0c0', '#ff8a2a'], glow: 11, grav: 10 }); } } }
  confetti() { const c = show.lane.array.map((q) => `#${q.getHexString()}`); for (let i = 0; i < [60, 140, 260][this.tier]; i++) this.sparks.add({ kind: KIND.flake, pos: [(Math.random() - 0.5) * 26, 9 + Math.random() * 7, -2 - Math.random() * 34], vel: [(Math.random() - 0.5) * 3, -0.6 - Math.random(), (Math.random() - 0.3) * 2], life: 4 + Math.random() * 3, size: [0.055, 0.055], color: c[i % 4], glow: 0.9, alpha: [1, 0.8], drag: 0.6, grav: 0.55, spin: 4 + Math.random() * 7, swirl: 3, floor: 0.02 }); }

  strike(l, kind, part, chord) { const x = laneX(l), c = show.lane.array[l], hex = `#${c.getHexString()}`, k = { perfect: 1, great: 0.7, good: 0.4 }[kind], drop = show.drop.value > 0.5; show.flash.array[l] = Math.max(show.flash.array[l], k); const post = this.posts[l]; post.userData.tint.copy(c); post.userData.power = k * (drop ? 3.4 : 2.0); if (part === 'tail') return; if (chord) this.shake = Math.max(this.shake, 0.35);
    this.sparks.add({ kind: KIND.ring, pos: [x, 0.12, 0], life: 0.26, size: [0.55, drop ? 1.5 : 1.05], color: hex, glow: 1.3 * k, alpha: [0.8, 0] }); const n = [6, 12, 20][this.tier]; this.sparks.burst(Math.round(n * k), { kind: KIND.spark, pos: [x, 0.2, 0], dir: [0, 1, 0.1], cone: 0.35, speed: [2.5, 8.5], life: [0.22, 0.6], size: 0.018, stretch: 0.028, color: ['#ffffff', hex], glow: 9, grav: 12 }); if (drop) this.sparks.burst(n, { kind: KIND.flake, pos: [x, 0.3, 0], dir: [0, 1, 0], cone: 0.55, speed: [4, 11], life: [0.8, 1.7], size: [0.07, 0.05], color: hex, glow: 2.4, grav: 9, spin: 12 }); }

  // ---------------------------------------------------------------- a frame
  /** t: song time. s: {beat 0..1 kick this frame, spectrum, held [4 bools], notes, dead, energy} */
  update(dt, t, s = {}) {
    this.t += dt; const g = this.game, playing = this.view === 'play', J = g?.judge, fever = playing && J?.fever ? 1 : 0, drop = playing && g?.drop ? 1 : 0; for (const [u, c] of this.goal) u.value.lerp(c, ease(3.5, dt)); this.laneGoal.forEach((c, i) => show.lane.array[i].lerp(c, ease(5, dt)));
    show.phase.value = s.phase ?? show.phase.value + dt * 2; if (s.kick) { this.beat = Math.max(this.beat, s.kick); show.wave.value = 0; if (drop) { if (!this.calmCamera) show.strobe.value = Math.max(show.strobe.value, 0.35 * s.kick); if (s.kick === 1) this.fire(0.85); } } show.strobe.value *= Math.exp(-dt * 7); this.beat *= Math.exp(-dt * 6.5); show.wave.value += dt; show.beat.value = this.beat; const energy = s.energy ?? 0.5, sp = s.spectrum; show.energy.value += (Math.min(1, energy * 0.8 + (playing ? g.volume / 8 * 0.25 : 0.12) + drop * 0.3) - show.energy.value) * ease(2.2, dt); show.dead.value += ((J?.failed && playing ? 1 : 0) - show.dead.value) * ease(4, dt); let low = 0;
    for (let i = 0; i < 12; i++) { const a = Math.floor(1.5 ** i * 0.75), b = Math.max(a + 1, Math.floor(1.5 ** (i + 1) * 0.75)); let v = 0; if (sp && s.sound) { for (let k = a; k < b && k < sp.length; k++) v = Math.max(v, sp[k]); v = v ** 1.8 * 1.25; } else v = (0.35 + 0.65 * Math.abs(Math.sin(this.t * (1.1 + i * 0.37) + i * 1.9))) * (0.35 + energy * 0.5) * (0.6 + this.beat * 0.6) * (1 - i * 0.04); const at = show.bands.array; at[i] += (v - at[i]) * ease(v > at[i] ? 34 : 7, dt); if (i < 3) low = Math.max(low, at[i]); }
    show.bass.value += ((this.beat * 0.75 + low * 0.35) * (0.45 + energy * 0.55 + drop * 0.35) - show.bass.value) * ease(30, dt); show.fever.value += (fever - show.fever.value) * ease(4, dt); show.drop.value += (drop - show.drop.value) * ease(7, dt); this.level += ((playing ? 0.12 + (g.volume / 8) * 0.88 : 0.55) - this.level) * ease(3, dt); show.volume.value = this.level;
    for (let l = 0; l < 4; l++) { const p = show.press.array; p[l] += ((s.held?.[l] ? 1 : 0) - p[l]) * ease(s.held?.[l] ? 40 : 12, dt); show.flash.array[l] *= Math.exp(-dt * 7); const o = this.posts[l]; o.userData.power *= Math.exp(-dt * 8); o.visible = o.userData.power > 0.02; }
    const pace = (playing ? 9 : 3.4) * (1 + show.fever.value * 0.5 + show.drop.value * 1.3) + energy * 3; show.travel.value = playing ? show.travel.value + this.speed * (s.running ? dt * (s.rate || 1) : 0) : show.travel.value + pace * dt;
    this.notes(t, s); this.arena.update(dt, s.kick || 0); if (playing && J) for (let l = 0; l < 4; l++) if (J.holding[l] && Math.random() < dt * 70) this.sparks.add({ kind: KIND.spark, pos: [laneX(l) + (Math.random() - 0.5) * 0.5, 0.25, 0], vel: [(Math.random() - 0.5) * 3, 3 + Math.random() * 5, Math.random() * 2], life: 0.4, size: 0.016, stretch: 0.03, color: `#${show.lane.array[l].getHexString()}`, glow: 9, grav: 10 });
    if (Math.random() < dt * [6, 14, 26][this.tier]) this.sparks.add({ pos: [(Math.random() - 0.5) * 26, 0.3 + Math.random() * 6, 3 - Math.random() * 26], vel: [0.25, 0.10, 0.2], life: 4, size: 0.006 + Math.random() * 0.010, color: Math.random() < 0.5 ? `#${zone.a.value.getHexString()}` : `#${zone.b.value.getHexString()}`, glow: 1.6, alpha: [0.6, 0] });
    this.sparks.update(dt, this.stage.camera.position, { x: 0, y: 0 }); this.flash.update(dt); this.pyro.update(dt, this.stage.camera.position); this.camera(dt); this.stage.hurt.value = Math.max(0, this.stage.hurt.value - dt * 2.4); this.stage.cold.value += ((J?.failed && playing ? 0.9 : 0) - this.stage.cold.value) * ease(2, dt);
  }

  notes(t, s) {
    const v = this.speed, list = s.notes || [], z = (at) => -(at - t) * v, bars = new Set(), at = this.spot ||= V(0, 0, 0), size = this.size ||= V(1, 1, 1), white = this.white ||= new THREE.Color('#ffffff');
    for (const n of list) {
      if (n.t - t > SEEN / v) break; const c = show.lane.array[n.lane], x = laneX(n.lane), a = z(n.t), miss = n.head === 'miss', done = n.head && !miss;
      if (n.len > 0 && !(n.tail && n.tail !== 'miss')) { const b = Math.max(-SEEN, z(n.t + n.len)), from = done && n.holding ? Math.min(0, a) : a; if (b < 7 && from - b > 0.05) { const p = miss || (done && !n.holding) ? 0.10 : n.holding ? 1.5 : 0.85; this.holds.put(n.i, at.set(x, 0.19, from), E.set(0, 0, 0), size.set(1, 1, from - b), c, p); if (b > -SEEN + 0.1) this.ends.put(n.i, at.set(x, 0.04, b), E.set(0, 0, 0), size.set(0.62, 1, 0.62), c, p); } }
      if (done || a > 7) continue; const far = Math.min(1, Math.max(0, (SEEN + a) / 9)); this.rings.put(n.i, at.set(x, 0.035, a), E.set(0, n.i, 0), size.set(1, 1.15, 1), c, (miss ? 0.06 : 1.15) * far);
      if (n.chord && !n.head && !bars.has(n.t)) { bars.add(n.t); const lo = Math.min(...n.chord), hi = Math.max(...n.chord), w = laneX(hi) - laneX(lo) - 1.16; if (w > 0.1) this.bars.put(n.i, at.set((laneX(lo) + laneX(hi)) / 2, 0.12, a), E.set(0, 0, 0), size.set(w, 1, 1), white, 0.8 * far); }
    }
    for (const d of s.dead || []) { const a = z(d.t); if (a < -SEEN || a > 8 || d.state === 'zapped') continue; this.dead.put(d.i, at.set(laneX(d.lane), 0.26 + Math.sin(this.t * 3 + d.i) * 0.03, a), E.set(0.1, d.i * 1.7 + this.t * 0.25, 0.06), size.set(1, 1, 1), white); } for (const p of [this.rings, this.ends, this.holds, this.bars, this.dead]) p.done();
  }

  camera(dt) {
    const C = this.cam, cam = this.stage.camera, tall = cam.aspect < 0.85, F = show.fever.value, D = show.drop.value; this.punch = Math.max(0, (this.punch || 0) - dt * 1.4); this.lift = Math.max(0, (this.lift || 0) - dt * 1.6); let pos, aim, fov;
    if (this.view === 'title') { const w = Math.sin(this.t * 0.12); pos = tall ? V(-8.4 + w * 0.4, 0.80, 5.2) : V(-9.4 + w * 0.5, 0.62, 5.2); aim = tall ? V(-1.5, -2.2, -40) : V(-5.5 + w * 0.4, 5.6, -40); fov = tall ? 66 : 50; } else if (this.view === 'select') { const w = Math.sin(this.t * 0.1); pos = tall ? V(w * 0.4, 2.6, 9) : V(w * 0.5, 1.7, 8.2); aim = tall ? V(0, 6.5, -16) : V(0, 0.4, -16); fov = tall ? 66 : 50; }
    else { pos = tall ? V(0, 6.4, 9.6) : V(0, 3.35 - D * 0.65, 6.0 - D * 0.35); aim = tall ? V(0, 0.2, -7.5) : V(0, 0.15 + D * 0.35, -10); const fit = Math.atan(((HALF + 0.55) / (pos.z + 0.4)) / cam.aspect) * 2 * THREE.MathUtils.RAD2DEG; fov = Math.max(tall ? 40 : 50, tall ? Math.min(78, fit) : 50) + F * 4 + D * 9 + this.punch * 7 - this.beat * 0.9 * (0.4 + F + D); }
    const k = C.fresh ? 1 : ease(this.view === 'play' ? 4.2 : 2.6, dt); C.fresh = false; C.pos.lerp(pos, k); C.aim.lerp(aim, k); C.fov += (fov - C.fov) * (this.view === 'play' ? ease(9, dt) : k); this.shake = Math.max(0, this.shake - dt * 3); const s = this.shake ** 2 * (this.calmCamera ? 0.15 : 1), n = this.t * 41; cam.position.copy(C.pos); cam.position.x += Math.sin(n) * s * 0.06; cam.position.y += Math.sin(n * 1.3 + 1) * s * 0.07; cam.lookAt(C.aim); cam.rotation.z += Math.sin(n * 0.9 + 2) * s * 0.012 + (this.calmCamera ? 0 : Math.sin(this.t * 0.9) * 0.006 * (F + D)); cam.fov = C.fov; cam.updateProjectionMatrix();
    this.stage.focus.value = this.view === 'play' ? 14 : this.view === 'title' ? 16 : 9; this.stage.blur.value = this.view === 'play' ? 0.04 : 0.35; this.stage.smear.value = this.view === 'play' ? 0.05 : 0.10; this.stage.followSun(V(0, 0, 0));
  }

  /** The hit line's edges on screen, in pixels, for reading a finger's lane. */
  edges() { const a = V(-HALF, 0.1, 0).project(this.stage.camera), b = V(HALF, 0.1, 0).project(this.stage.camera); return [(a.x * 0.5 + 0.5) * innerWidth, (b.x * 0.5 + 0.5) * innerWidth, (0.5 - a.y * 0.5) * innerHeight]; }
}
