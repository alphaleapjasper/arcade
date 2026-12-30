// Plays the rules in the garden: the keeper, the Gloom, the lanterns' fire, and two cameras, one on the road
// and one above it.
import * as THREE from 'three/webgpu';
import { Fn, abs, float, mx_noise_float, positionGeometry, sin, smoothstep, time, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { Actor, Cape, loadCharacter } from '../realm/actor.js';
import { loadSky, materialsReady } from '../realm/assets.js';
import { BladeTrail, Bolts, Flashes, KIND, Sparks } from '../realm/fx.js';
import { world } from '../realm/materials.js';
import { makeFx, wear } from '../realm/wear.js';
import { Garden as Place, loadGarden } from './grove.js';
import { Herd, KIN } from './herd.js';
import { LAMPS, Lanterns } from './lanterns.js';
import { CELL, H, HX, HZ, W, cellX, cellY, mx, mz } from './plan.js';
import { MAPS, MOVES, TEMPER, TOWERS } from './rules.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), TAU = Math.PI * 2, UP = 0.04;
const near = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
// clip, seconds into it when the blow lands, the clip that follows
const CLIPS = { light1: ['Sword_Regular_A', 0.25, 'Sword_Regular_A_Rec'], light2: ['Sword_Regular_B', 0.27, 'Sword_Regular_B_Rec'], light3: ['Sword_Regular_C', 0.65], heavy: ['Sword_Dash_RM', 0.33], riposte: ['Sword_Attack', 0.43], dodge: ['Roll', 0], cast: ['Spell_Simple_Shoot', 0.2], hurt: ['Hit_Chest', 0], floored: ['Hit_Knockback', 0, 'LayToIdle'] };
const GAIT = { calm: [[0, 'Idle_Loop'], [2.2, 'Walk_Loop', 1.35], [6.4, 'Jog_Fwd_Loop', 4.6], [9.2, 'Sprint_Loop', 7.2]], ready: [[0, 'Sword_Idle'], [2.2, 'Walk_Loop', 1.35], [6.4, 'Jog_Fwd_Loop', 4.6], [9.2, 'Sprint_Loop', 7.2]] };
const TALL = { swarm: 0.3, runner: 0.75, crawler: 0.6, wisp: 4, warden: 0.8, brute: 1.6, titan: 3.6 };

export class Theatre {
  constructor(stage, sound, tier) { Object.assign(this, { stage, sound, tier, t: 0, trauma: 0, hold: 0, view: 'title', lift: 0, zoom: 1, panX: 0, panZ: 0, bodies: new Map(), falling: [] }); this.cam = { yaw: 0, pitch: 0.2, pos: V(0, 3, 0), real: 5, fov: 52 }; this.margins = { top: 70, bottom: 130, left: 10, right: 10 }; }

  async load() {
    const { stage, tier } = this;
    const [hero] = await Promise.all([loadCharacter('warden'), loadGarden(), (this.herd = new Herd(stage.scene, tier)).load(), (this.lamps = new Lanterns(stage.scene, tier)).load()]);
    Object.assign(stage.sun.shadow.camera, { left: -34, right: 34, top: 30, bottom: -30 }); stage.build();
    this.sparks = new Sparks(stage, [600, 1200, 2200][tier]); this.trail = new BladeTrail(stage.fx); this.bolts = new Bolts(stage.fx, 16); this.flash = new Flashes(stage.scene, [1, 3, 5][tier]);
    this.shrine = new THREE.PointLight('#ffe0a0', 60, 22, 1.8); this.hip = new THREE.PointLight('#ffb45a', 2.4, 5, 2); stage.scene.add(this.shrine, this.hip);
    this.keeper = new Actor(hero, { fx: makeFx('#ffc070', [0.030, 0.058, 0.020], [0.42, 0.30, 0.13]) }); stage.scene.add(this.keeper.root); this.keeper.locomotion(GAIT.calm, 0, 0);
    this.cape = new Cape(this.keeper, wear('cloth', this.keeper.fx)); stage.scene.add(this.cape.mesh);
    this.marks();
  }

  /** The ring on a cell, the reach of a lantern, and a lantern about to be placed. */
  marks() {
    const ring = (inner, wide) => { const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }), tint = uniform(new THREE.Color('#ffd890')), r = positionGeometry.xz.length(); m.colorNode = vec4(tint.mul(sin(time.mul(3)).mul(0.25).add(1.9)), 1); m.opacityNode = Fn(() => { const edge = smoothstep(inner, inner + wide, r).mul(smoothstep(1, 0.985, r)), run = mx_noise_float(vec3(positionGeometry.xz.mul(5), time.mul(0.5))).mul(0.3).add(0.8); return edge.mul(run).add(smoothstep(1, 0.2, r).mul(0.10)).mul(float(1)); })(); const o = new THREE.Mesh(new THREE.CircleGeometry(1, 96).rotateX(-Math.PI / 2), m); o.visible = false; o.renderOrder = 5; o.userData.tint = tint; this.stage.scene.add(o); return o; };
    this.pad = ring(0.90, 0.045); this.reach = ring(0.975, 0.014); void abs; void vec2;
  }

  /** Grow a map and set its hour. Says whether there is anything new to draw. */
  async plant(game, index) {
    const map = MAPS[index], fresh = this.place?.map !== map;
    if (this.place?.map !== map) {
      this.place?.dispose(); const p = new Place(map, { tier: this.tier }), [sky] = await Promise.all([loadSky(p.look.sky), p.build()]); this.place = p;
      this.stage.scene.add(p.group); this.stage.setMood(p.look.mood, sky); p.sun(this.stage.sunDir); this.shrine.color.set(p.look.core); this.shrine.position.set(p.core.x, 2.6, p.core.z); await materialsReady();
    }
    game.solid = this.place.solids.filter((s) => s.h !== 1.8); this.game = game; this.bodies.clear(); this.falling = []; this.lamps.clear(); this.cutFor = null; Object.assign(this, { trauma: 0, hold: 0, locked: null, pose: null, over: 0, panX: 0, panZ: 0, zoom: 1 });
    const k = game.keeper; if (k) { this.kx = k.x; this.kz = k.z; this.cam.yaw = k.yaw; } this.cape.fresh = true; this.stage.hurt.value = this.stage.cold.value = 0; this.keeper.gait = null; this.keeper.locomotion(GAIT.calm, 0, 0); this.keeper.root.visible = this.cape.mesh.visible = !!k; return fresh;
  }

  /** Draw one of everything, so no shader compiles in the middle of a fight. */
  async warm(step) {
    const w = Object.keys(LAMPS).map((k, i) => { const g = this.lamps.make(k, 2); g.position.set(this.place.core.x + i * 3 - 6, 0, this.place.core.z + 4); this.stage.scene.add(g); return g; }), list = Object.keys(KIN).map((kind, i) => ({ kind, x: this.place.core.x + i * 2 - 6, y: 0, z: this.place.core.z - 3, yaw: 0, walked: 0, pace: 1, blow: 0, hit: 0, cold: 0, gone: 0, seed: 0.3 }));
    this.sparks.add({ kind: KIND.smoke, pos: [0, 1, 0], life: 0.3, size: 0.1 }); this.bolts.add([V(0, 1, 0), V(1, 1, 0)], {}, V(0, 2, 5)); this.pad.visible = this.reach.visible = true; this.stage.camera.position.set(this.place.core.x, 22, this.place.core.z + 20); this.stage.camera.lookAt(this.place.core.x, 0, this.place.core.z);
    this.herd.draw(list, 0); await this.stage.warm({ step, draw: () => { this.herd.draw(list, 0); this.stage.render(); } });
    w.forEach((g) => this.stage.scene.remove(g)); this.pad.visible = this.reach.visible = false; this.herd.draw([], 0);
  }

  // ---------------------------------------------------------------- what happened
  events(list) {
    const S = this.sparks, snd = this.sound, k = this.game.keeper;
    for (const e of list) switch (e.type) {
      case 'build': case 'upgrade': { const x = mx(e.tower.x), z = mz(e.tower.y), c = LAMPS[e.tower.kind].color; snd.toll(0.5); this.ripple(x, z, 3.6, c, 0.8); this.dust(x, z, 16, 1.2); this.flash.add([x, 3, z], c, 90, 0.9, 10); S.burst(34, { pos: [x, 0.8, z], spread: 2, dir: [0, 1, 0], cone: 0.75, speed: [1, 4], life: [0.7, 1.7], size: [0.05, 0.006], color: [c, '#ffe0a0'], glow: 8, swirl: 3 }); S.burst(12, { kind: KIND.flake, pos: [x, 0.3, z], dir: [0, 1, 0], cone: 0.4, speed: [2, 6], life: [0.6, 1.2], size: [0.08, 0.05], color: '#4a4136', grav: 13, spin: 9, floor: 0.06 }); break; }
      case 'sell': { const x = mx(e.tower.x), z = mz(e.tower.y); snd.cut(true, true); this.dust(x, z, 22, 1.6); S.burst(26, { pos: [x, 1.4, z], speed: [1.5, 5], life: [0.5, 1], size: [0.05, 0.01], color: '#ffd070', glow: 9, grav: 6 }); break; }
      case 'fire': this.fired(e.tower); break;
      case 'beam': this.beam(e); break;
      case 'arc': this.arc(e); break;
      case 'frost': this.frost(e); break;
      case 'blast': this.blast(e); break;
      case 'hit': { const p = [mx(e.x), 1, mz(e.y)]; S.burst(7, { kind: KIND.spark, pos: p, speed: [2, 6], life: [0.12, 0.3], size: 0.012, stretch: 0.02, color: ['#e0fbff', '#35d8ff'], glow: 12, grav: 6 }); S.add({ pos: p, size: [0.5, 0.1], color: '#7be8ff', glow: 5, life: 0.12 }); break; }
      case 'shatter': { const p = this.at(e.enemy); snd.ring({ f: 2100, gain: 0.12, dur: 0.5, parts: [[1, 1, 1], [1.41, 0.7, 0.8], [2.2, 0.5, 0.5]] }); S.burst(24, { kind: KIND.flake, pos: p, speed: [3, 9], life: [0.5, 1.1], size: [0.07, 0.03], color: '#bfe6ff', glow: 1.6, grav: 11, spin: 12, floor: 0.06 }); S.add({ kind: KIND.ring, pos: [p[0], 0.7, p[2]], size: [0.4, 2.4], color: '#bfe8ff', glow: 0.7, life: 0.4 }); break; }
      case 'kill': this.fell(e.enemy); break;
      case 'leak': { const p = this.place.core; this.pain = 1; this.trauma += 0.5; snd.toll(1.3); this.flash.add([p.x, 2.5, p.z], '#b85cff', 160, 0.6, 16); this.ripple(p.x, p.z, 9, '#b86cff', 0.9); S.burst(40, { kind: KIND.smoke, pos: [p.x, 1.8, p.z], spread: 1.6, speed: [0.6, 3], life: [0.8, 1.8], size: [0.4, 1.8], color: '#2a1236', alpha: [0.6, 0], drag: 1.6 }); break; }
      case 'spawn': { const g = this.place.gates[e.enemy.path] || this.place.gates[0]; S.burst(5, { kind: KIND.smoke, pos: [g.x, 1.4, g.z], spread: 2, speed: [0.3, 1.4], life: [0.8, 1.8], size: [0.5, 1.5], color: '#1c0f26', alpha: [0.5, 0], drag: 1.4 }); if (e.enemy.type === 'titan') { snd.growl(true); this.trauma += 0.5; } break; }
      case 'wave': snd.toll(e.boss ? 1.5 : 1); break;
      // the keeper
      case 'move': this.heroMove(e.move); if (e.move === 'dodge') { snd.roll(); this.dust(k.x, k.z, 4, 0.6); } else if (MOVES[e.move].dmg && e.move !== 'cast') snd.swing(!/light[12]/.test(e.move)); break;
      case 'swing': if (e.hit && e.move !== 'cast') { const big = !/light[12]/.test(e.move); this.hold = big ? 0.08 : 0.04; this.trauma += big ? 0.32 : 0.14; } break;
      case 'cut': if (e.how !== 'cast') { const p = this.at(e.enemy), hard = ['crawler', 'warden', 'brute', 'titan'].includes(e.enemy.type), d = Math.hypot(p[0] - k.x, p[2] - k.z) || 1, dir = [(p[0] - k.x) / d, 0.35, (p[2] - k.z) / d], q = [p[0] - dir[0] * 0.5, Math.min(1.5, p[1]), p[2] - dir[2] * 0.5]; snd.cut(hard, /light3|heavy|riposte/.test(e.how)); S.burst(hard ? 22 : 8, { kind: KIND.spark, pos: q, dir, cone: 0.4, speed: [2, 8], life: [0.15, 0.45], size: 0.011, stretch: 0.02, color: ['#ffe9c0', '#ff9030'], glow: 12, grav: 8 }); S.burst(14, { kind: KIND.flake, pos: q, dir, cone: 0.5, speed: [1.5, 6], life: [0.5, 1.2], size: [0.05, 0.02], color: hard ? ['#6a6458', '#3a362e'] : '#150f1a', grav: 8, spin: 9, floor: 0.06 }); S.burst(5, { kind: KIND.smoke, pos: q, dir, cone: 0.5, speed: [0.5, 2], life: [0.5, 1.1], size: [0.15, 0.8], color: '#24152e', alpha: [0.5, 0], drag: 3 }); this.flash.add(q, '#ffb070', 18, 0.12, 5); } break;
      case 'windup': S.add({ pos: [e.enemy.wx, TALL[e.enemy.type] * 1.2, e.enemy.wz], size: [0.06, 0.2 + TALL[e.enemy.type] * 0.16], color: TEMPER[e.enemy.type].heavy ? '#ff6a4a' : '#d99aff', glow: 7, life: 0.3 }); if (TEMPER[e.enemy.type].heavy) snd.growl(e.enemy.type === 'titan'); break;
      case 'strike': { const t = e.enemy.type; if (t === 'titan' || t === 'brute') { const x = e.enemy.wx + Math.sin(e.enemy.face || 0) * 2.4, z = e.enemy.wz + Math.cos(e.enemy.face || 0) * 2.4; snd.boom(t === 'titan' ? 1 : 0.7); this.trauma += t === 'titan' ? 0.6 : 0.3; this.dust(x, z, 18, 1.8); if (t === 'titan') this.ripple(e.enemy.wx, e.enemy.wz, 9, '#c07aff', 0.85); S.burst(18, { kind: KIND.flake, pos: [x, 0.2, z], dir: [0, 1, 0], cone: 0.5, speed: [2, 7], life: [0.7, 1.4], size: [0.09, 0.05], color: '#3d352a', grav: 13, spin: 9, floor: 0.06 }); } else snd.swing(false); break; }
      case 'parry': { const p = this.between(e, 1.35); snd.clang(true); this.hold = 0.12; this.trauma += 0.4; this.flash.add(p, '#ffd9a0', 110, 0.3, 10); S.burst(44, { kind: KIND.spark, pos: p, speed: [3, 11], life: [0.2, 0.6], size: 0.012, stretch: 0.022, color: ['#fff2d0', '#ff9a40'], glow: 15, grav: 9 }); S.add({ pos: p, size: [0.2, 1.6], color: '#ffd090', glow: 8, life: 0.18 }); break; }
      case 'block': { snd.clang(false); this.trauma += 0.18; S.burst(14, { kind: KIND.spark, pos: this.between(e, 1.3), speed: [2, 6], life: [0.15, 0.4], size: 0.011, stretch: 0.02, color: ['#fff0d0', '#ff9040'], glow: 11, grav: 9 }); break; }
      case 'hurt': snd.cut(false, true); this.trauma += e.heavy ? 0.6 : 0.34; this.stage.hurt.value = Math.min(1, this.stage.hurt.value + 0.7); this.hold = 0.05; break;
      case 'fall': this.keeper.play('Death01', { loop: false, fade: 0.12 }); this.pose = null; snd.toll(1.7); break;
      case 'wake': this.kx = k.x; this.kz = k.z; this.cape.fresh = true; snd.warm(); this.stage.hurt.value = 0; this.flash.add([k.x, 1.6, k.z], '#ffe0a0', 90, 0.9, 9); S.burst(40, { pos: [k.x, 0.8, k.z], spread: 1.2, dir: [0, 1, 0], cone: 0.8, speed: [0.5, 2.6], life: [0.8, 1.8], size: [0.05, 0.006], color: '#ffd890', glow: 8, swirl: 3 }); break;
      case 'blaze': this.blaze(e); break;
      case 'refuse': snd.no(); break;
      case 'win': snd.toll(0.8); snd.warm(); this.over = 1; break;
      case 'lose': snd.toll(2); this.over = -1; break;
    }
  }

  at(e) { return [e.wx ?? mx(e.x), TALL[e.type], e.wz ?? mz(e.y)]; }
  between(e, y) { const k = this.game.keeper, d = Math.hypot(e.x - k.x, e.z - k.z) || 1; return [k.x + (e.x - k.x) / d * 0.8, y, k.z + (e.z - k.z) / d * 0.8]; }
  dust(x, z, n, s) { this.sparks.burst(n, { kind: KIND.smoke, pos: [x, 0.2, z], spread: 0.8, speed: [0.3, 1.8], life: [0.7, 1.7], size: [s * 0.35, s * 1.3], color: '#6b5a44', alpha: [0.3, 0], drag: 2.4 }); }
  ripple(x, z, r, color, life = 0.6) { this.sparks.add({ kind: KIND.ring, pos: [x, 0.16, z], size: [0.6, r], color, glow: 0.34, life: life * 0.7 }); }

  fired(w) {
    const g = this.lamps.stand.get(w.id); if (g) g.userData.kick = 1; const p = this.lamps.muzzle(w), c = LAMPS[w.kind].color, q = p.toArray(), y = g?.userData.yaw || 0;
    this.sparks.add({ pos: q, size: [0.9, 0.2], color: c, glow: 6, life: 0.1 }); this.flash.add(q, c, w.kind === 'mortar' ? 60 : 22, 0.14, 7);
    if (w.kind === 'mortar') { this.sound.boom(0.32); this.sparks.burst(12, { kind: KIND.flame, pos: q, dir: [Math.sin(y), 1, Math.cos(y)], cone: 0.8, speed: [2, 6], life: [0.15, 0.4], size: [0.3, 0.8], glow: 5 }); this.sparks.burst(7, { kind: KIND.smoke, pos: q, dir: [Math.sin(y), 1, Math.cos(y)], cone: 0.7, speed: [0.8, 2.6], life: [1, 2], size: [0.3, 1.4], color: '#4a443c', alpha: [0.45, 0], drag: 1.6 }); } else this.sound.ring({ f: 940, gain: 0.05, dur: 0.18, bend: 0.5 });
  }
  beam(e) { const g = this.lamps.stand.get(e.tower.id); if (g) g.userData.kick = 1; const a = this.lamps.muzzle(e.tower), b = V(mx(e.x), 1, mz(e.y)), eye = this.stage.camera.position; this.sound.ring({ f: 880, gain: 0.13, dur: 0.8, parts: [[1, 1, 1], [1.5, 0.6, 0.8], [2.02, 0.5, 0.5]] }); this.bolts.add([a, b], { color: '#ffc860', glow: 10, width: 0.13 + e.tower.level * 0.04, life: 0.34 }, eye); this.bolts.add([a, b], { color: '#fff4d8', glow: 12, width: 0.03, life: 0.26 }, eye); this.flash.add(b.toArray(), '#ffd070', 90, 0.25, 8); this.sparks.burst(18, { kind: KIND.spark, pos: b.toArray(), speed: [3, 9], life: [0.15, 0.5], size: 0.012, stretch: 0.02, color: ['#fff0c0', '#ffb040'], glow: 13, grav: 8 }); }
  arc(e) { const g = this.lamps.stand.get(e.tower.id); if (g) g.userData.kick = 1; const pts = [this.lamps.muzzle(e.tower), ...e.points.map(([x, y]) => V(mx(x), 1, mz(y)))], eye = this.stage.camera.position; this.sound.spark(); this.bolts.add(pts, { color: '#a066ff', glow: 9, width: 0.07, jag: 0.8, life: 0.26 }, eye); this.bolts.add(pts, { color: '#f0e4ff', glow: 11, width: 0.02, jag: 0.8, life: 0.2 }, eye); for (const p of pts.slice(1)) { this.sparks.burst(6, { kind: KIND.spark, pos: p.toArray(), speed: [2, 6], life: [0.1, 0.3], size: 0.011, stretch: 0.02, color: '#c9a4ff', glow: 12, grav: 5 }); } this.flash.add(pts[1].toArray(), '#a468ff', 60, 0.16, 8); }
  frost(e) { const g = this.lamps.stand.get(e.tower.id); if (g) g.userData.kick = 1; const x = mx(e.tower.x), z = mz(e.tower.y), r = e.range * CELL; this.sparks.add({ kind: KIND.ring, pos: [x, 0.16, z], size: [1.2, r], color: '#a8e0ff', glow: 0.26, life: 0.7, alpha: [0.8, 0] }); for (let i = 0; i < 12; i++) { const a = Math.random() * TAU; this.sparks.add({ kind: KIND.smoke, pos: [x + Math.cos(a) * 1.6, 0.6, z + Math.sin(a) * 1.6], vel: [Math.cos(a) * r * 0.9, 0.1, Math.sin(a) * r * 0.9], life: 1.1, size: [0.4, 1.7], color: '#b9d6e6', alpha: [0.20, 0], drag: 1.7 }); } this.sparks.burst(12, { kind: KIND.flake, pos: [x, 3, z], spread: 1.4, speed: [1, 4], life: [0.7, 1.4], size: [0.03, 0.02], color: '#e4f6ff', glow: 1.5, grav: 1.4, spin: 5 }); this.sound.air({ f0: 3400, f1: 1200, q: 0.8, gain: 0.07, dur: 0.5, attack: 0.05 }); }
  blast(e) { const S = this.sparks, x = mx(e.x), z = mz(e.y), r = e.r * CELL, p = [x, 0.6, z]; this.sound.boom(0.6); this.trauma += this.lift > 0.5 ? 0.06 : 0.2 * Math.max(0, 1 - Math.hypot(x - this.kx, z - this.kz) / 30); this.flash.add([x, 1.6, z], '#ff9035', 150, 0.4, 13); this.ripple(x, z, r * 1.15, '#ffb868', 0.42); S.burst(30, { kind: KIND.flame, pos: p, spread: 1.2, dir: [0, 1, 0], cone: 0.25, speed: [2, 6.5], life: [0.3, 0.8], size: [0.5, 1.7], glow: 5.4, drag: 2.6 }); S.burst(26, { kind: KIND.spark, pos: p, speed: [4, 13], dir: [0, 1, 0], cone: 0.35, life: [0.4, 1.1], size: 0.014, stretch: 0.014, color: ['#ffe4a8', '#ff7a20'], glow: 13, grav: 11, floor: 0.06 }); S.burst(12, { kind: KIND.smoke, pos: p, spread: 1.4, dir: [0, 1, 0], cone: 0.35, speed: [0.8, 3], life: [1.1, 2.4], size: [0.6, 2.4], color: '#2c261f', alpha: [0.5, 0], drag: 1.7 }); S.burst(16, { kind: KIND.flake, pos: p, dir: [0, 1, 0], cone: 0.45, speed: [3, 8], life: [0.7, 1.5], size: [0.08, 0.05], color: '#3a2c1c', grav: 12, spin: 10, floor: 0.06 }); }
  blaze(e) {
    const S = this.sparks, x = Math.sin(e.yaw), z = Math.cos(e.yaw), o = [e.x + x * 0.7, 1.15, e.z + z * 0.7]; this.sound.fire(0.9); this.trauma += 0.3; this.flash.add([e.x + x * 3, 1.8, e.z + z * 3], '#ff8a38', 220, 0.7, 17);
    for (let i = 0; i < 100; i++) { const a = e.yaw + (Math.random() - 0.5) * 1.1, v = 6 + Math.random() * 10; S.add({ kind: KIND.flame, pos: o, vel: [Math.sin(a) * v, (Math.random() - 0.3) * 2, Math.cos(a) * v], life: 0.35 + Math.random() * 0.45, size: [0.18, 1.1], glow: 5, drag: 1.6, grav: -1.5, spin: 2 }); }
    S.burst(46, { kind: KIND.spark, pos: o, dir: [x, 0.12, z], cone: 0.72, speed: [6, 17], life: [0.4, 1], size: 0.013, stretch: 0.014, color: ['#ffe0a0', '#ff7a20'], glow: 13, grav: 4, drag: 1.2 });
    for (const w of e.lit) { const p = [mx(w.x), LAMPS[w.kind].high[w.level] * CELL, mz(w.y)]; this.sound.warm(); this.flash.add(p, LAMPS[w.kind].color, 160, 1, 13); S.burst(34, { pos: p, speed: [1, 5], life: [0.5, 1.3], size: [0.07, 0.01], color: [LAMPS[w.kind].color, '#fff0c0'], glow: 9, swirl: 4 }); }
  }

  fell(e) {
    const b = this.bodies.get(e.id) || { x: e.wx, z: e.wz, yaw: 0, walked: 0 }, big = Math.max(0.5, TALL[e.type] > 3.9 ? 1 : TALL[e.type]), S = this.sparks, y = e.type === 'wisp' ? 4 : big; this.falling.push({ ...b, kind: e.type, seed: (e.id * 0.377) % 1, gone: 0.001 }); this.bodies.delete(e.id);
    S.burst(Math.round(6 + big * 7), { kind: KIND.smoke, pos: [b.x, y, b.z], spread: big, dir: [0, 1, 0], cone: 0.4, speed: [0.4, 2], life: [0.8, 2], size: [0.3 * big, 1.3 * big], color: '#1d1126', alpha: [0.6, 0], drag: 1.6 }); S.burst(Math.round(5 + big * 6), { pos: [b.x, y, b.z], spread: big, dir: [0, 1, 0], cone: 0.5, speed: [0.5, 2.5], life: [0.7, 1.5], size: [0.06, 0.01], color: ['#d58aff', '#ffd890'], glow: 8, swirl: 4 });
    if (['crawler', 'warden', 'brute', 'titan'].includes(e.type)) S.burst(Math.round(6 + big * 9), { kind: KIND.flake, pos: [b.x, big, b.z], spread: big, speed: [2, 6], life: [0.8, 1.6], size: [0.10 * Math.sqrt(big) + 0.03, 0.06], color: ['#6a6356', '#37322a'], grav: 13, spin: 9, floor: 0.08 });
    if (e.type === 'titan') { this.sound.boom(1); this.sound.toll(1.6); this.trauma = 1; this.hold = this.lift > 0.5 ? 0 : 0.25; this.flash.add([b.x, 3.4, b.z], '#c06aff', 320, 1.2, 24); } else if (e.type === 'brute') this.sound.growl(true);
  }

  heroMove(name) { const [clip, at, then] = CLIPS[name], M = MOVES[name], a = this.keeper, D = a.action(clip).getClip().duration, speed = name === 'floored' ? 1.4 : name === 'dodge' ? D / M.t * 0.94 : M.hit && at ? at / M.hit : D / M.t; a.play(clip, { loop: false, speed, fade: name === 'dodge' ? 0.05 : 0.07, restart: true }); this.pose = { name, then, end: D / speed, t: 0, cut: !!M.dmg && name !== 'cast', from: Math.max(0, (M.hit || 0) - 0.13), to: (M.hit || 0) + 0.1 }; }

  // ---------------------------------------------------------------- a frame
  update(dt, look) {
    const g = this.game; this.t += dt; if (!g || !this.place) return;
    const creatures = this.creatures(dt); this.herd.draw(creatures, this.t);
    this.lamps.sync(g.towers, (w) => [mx(w.x), mz(w.y)], dt, this.t); this.lamps.shine(this.stage.camera.position);
    const sig = g.towers.map((w) => w.y * W + w.x).join(); if (sig !== this.cutFor) { this.cutFor = sig; this.place.shear(g.towers.map((w) => [w.x, w.y])); }
    if (g.keeper) this.walk(dt, g.keeper);
    this.shots(dt); this.ambient(dt);
    this.pain = Math.max(0, (this.pain || 0) - dt * 1.4); const life = g.lives / g.maxLives; this.shrine.intensity = (26 + 60 * life) * (1 + Math.sin(this.t * 2.1) * 0.1) + this.pain * 160;
    const movers = creatures.filter((c) => c.kind !== 'wisp').sort((a, b) => Math.hypot(a.x - this.kx, a.z - this.kz) - Math.hypot(b.x - this.kx, b.z - this.kz)).slice(0, 7).map((c) => [c.x, c.z, 0.6 + TALL[c.kind] * 0.45]); if (g.keeper) movers.unshift([this.kx, this.kz, 0.85]); this.place.update(this.t, movers, life, this.pain);
    this.sparks.update(dt, this.stage.camera.position, world.wind.value); this.bolts.update(dt); this.flash.update(dt);
    const k = g.keeper; this.stage.hurt.value = Math.max(k && k.hp > 0 && k.hp < 28 && this.lift < 0.5 ? 0.26 + Math.sin(this.t * 5) * 0.08 : 0, this.stage.hurt.value - dt * 1.5); this.stage.cold.value += (((this.over < 0 ? 0.85 : 0) + (k && k.down > 0 && this.lift < 0.5 ? 0.6 : 0)) - this.stage.cold.value) * dt * 1.6;
    this.camera(dt, look || { lookX: 0, lookY: 0 });
  }

  creatures(dt) {
    const out = [], seen = new Set(), ease = 1 - Math.exp(-dt * 16);
    for (const e of this.game.enemies) {
      seen.add(e.id); const x = mx(e.x), z = mz(e.y); let b = this.bodies.get(e.id); const heading = e.face ?? Math.atan2(Math.cos(e.dir || 0), Math.sin(e.dir || 0)); if (!b) { b = { x, z, yaw: heading, walked: 0, pace: 0, age: 0 }; this.bodies.set(e.id, b); }
      const nx = b.x + (x - b.x) * ease, nz = b.z + (z - b.z) * ease, step = Math.hypot(nx - b.x, nz - b.z); b.x = nx; b.z = nz; b.walked += step; b.pace += ((dt > 0 ? Math.min(1, step / dt / 1.6) : 0) - b.pace) * Math.min(1, dt * 8); b.yaw += near(b.yaw, heading) * (1 - Math.exp(-dt * 7)); b.age += dt;
      const T = TEMPER[e.type], a = e.blow ? (e.blow.t < T.windup ? e.blow.t / T.windup * 0.6 : 0.6 + (e.blow.t - T.windup) / (T.t - T.windup) * 0.4) : 0;
      if (e.type === 'titan' && b.pace > 0.3) { b.foot = (b.foot || 0) + step; if (b.foot > 2.7) { b.foot = 0; this.trauma += this.lift > 0.5 ? 0.02 : 0.16 * Math.max(0, 1 - Math.hypot(x - this.kx, z - this.kz) / 26); this.sound.boom(0.25); this.dust(b.x, b.z, 5, 1.4); } }
      if (e.burn > 0 && Math.random() < dt * 30) this.sparks.add({ kind: KIND.flame, pos: [b.x + (Math.random() - 0.5) * 0.7, 0.4 + Math.random() * TALL[e.type], b.z + (Math.random() - 0.5) * 0.7], vel: [0, 1.3, 0], life: 0.5, size: [0.26, 0.06], glow: 4.5 });
      if (e.type === 'wisp' && Math.random() < dt * 16) this.sparks.add({ kind: KIND.smoke, pos: [b.x, KIN.wisp.fly, b.z], life: 1.1, size: [0.2, 0.8], color: '#5a2a78', alpha: [0.35, 0], swirl: 1.5 });
      out.push({ kind: e.type, x: b.x, y: 0, z: b.z, yaw: b.yaw, walked: b.walked, pace: b.pace, blow: a, hit: e.hitT > 0 ? 1 : 0, cold: Math.min(1, e.slow * 2), gone: 0, seed: (e.id * 0.377) % 1, scale: Math.min(1, 0.35 + b.age * 1.6), hp: e.hp / e.maxHp, id: e.id, e });
    }
    for (const id of this.bodies.keys()) if (!seen.has(id)) this.bodies.delete(id);
    this.falling = this.falling.filter((f) => (f.gone += dt / 1.7) < 1); for (const f of this.falling) out.push({ ...f, y: 0, pace: 0, blow: 0, hit: 0, cold: 0 });
    this.shown = out; return out;
  }

  walk(dt, k) {
    const K = this.keeper, e = 1 - Math.exp(-dt * 30); this.kx += (k.x - this.kx) * e; this.kz += (k.z - this.kz) * e; K.root.position.set(this.kx, UP, this.kz); K.root.rotation.y += near(K.root.rotation.y, k.yaw) * (1 - Math.exp(-dt * 20));
    if (!(k.down > 0)) this.poseKeeper(k, dt); K.update(dt); K.root.updateMatrixWorld(true); K.fx.heat.value += ((k.flame > 70 ? 0.22 : 0) - K.fx.heat.value) * dt * 4; this.cape.update(dt, world.wind.value);
    this.a ||= V(0, 0, 0); this.b ||= V(0, 0, 0); if (K.weapon) { const P = this.pose; K.weapon.localToWorld(this.a.set(0, 0.16, 0)); K.weapon.localToWorld(this.b.set(0, 0.99, 0)); this.trail.push(this.a, this.b, !!(k.move && P?.cut && P.t > P.from && P.t < P.to), k.flame > 70 || k.move === 'riposte' ? 1 : 0); } this.trail.update(dt);
    K.bones.pelvis.getWorldPosition(this.hip.position); this.hip.position.x += Math.cos(k.yaw) * 0.32; this.hip.position.z -= Math.sin(k.yaw) * 0.32;
  }
  poseKeeper(k, dt) {
    const K = this.keeper, P = this.pose; if (k.move && P) { P.t += dt; if (P.then && P.t > P.end && !P.done) { P.done = true; K.play(P.then, { loop: false, fade: 0.1, speed: P.name === 'floored' ? 1.6 : 1.15 }); } return; } if (P) this.pose = null;
    if (k.guard) { const a = K.play('Sword_Block', { loop: false, fade: 0.06 }); a.timeScale = a.time > 0.34 ? 0 : 2.6; return; }
    const ready = this.game.enemies.some((e) => e.near < 9); if (ready !== this.ready) { this.ready = ready; K.gait?.forEach((a) => a.fadeOut(0.25)); K.gait = null; } K.locomotion(ready ? GAIT.ready : GAIT.calm, k.speed);
    this.stride = (this.stride || 0) + k.speed * dt; if (k.speed > 0.6 && this.stride > (k.speed > 7 ? 1.9 : k.speed > 3 ? 1.35 : 0.75)) { this.stride = 0; if (this.lift < 0.5) this.sound.step(k.speed > 4); if (k.speed > 7) this.dust(k.x, k.z, 1, 0.5); }
  }

  shots(dt) {
    for (const s of this.game.shots) { const x = mx(s.x), z = mz(s.y); if (s.kind === 'bolt') { const y = 1.3 + Math.min(1, Math.hypot(x - mx(s.target.x), z - mz(s.target.y)) / 7) * (s.target.flying ? 2.2 : 0.7) + (s.target.flying ? 1.6 : 0); this.sparks.add({ pos: [x, y, z], size: [0.42, 0.1], color: '#59e4ff', glow: 7, life: 0.10 }); this.sparks.add({ pos: [x, y, z], size: [0.16, 0.02], color: '#d8fbff', glow: 6, life: 0.24 }); } else { const y = 2.2 + (s.h || 0) * CELL * 0.85 - (s.t || 0) * 1.6; if (Math.random() < dt * 100) this.sparks.add({ kind: KIND.flame, pos: [x, y, z], life: 0.38, size: [0.36, 0.1], glow: 5 }); this.sparks.add({ pos: [x, y, z], life: 0.05, size: 0.38, color: '#ffa040', glow: 7 }); this.sparks.add({ kind: KIND.smoke, pos: [x, y, z], life: 0.9, size: [0.16, 0.6], color: '#574c3e', alpha: [0.35, 0] }); } }
    for (const w of this.game.towers) if (w.boost > 0 && Math.random() < dt * 26) { const a = Math.random() * TAU; this.sparks.add({ pos: [mx(w.x) + Math.cos(a) * 0.9, 1.4, mz(w.y) + Math.sin(a) * 0.9], vel: [0, 2.6, 0], life: 0.9, size: [0.07, 0.01], color: LAMPS[w.kind].color, glow: 9, swirl: 4 }); }
  }
  ambient(dt) {
    const c = this.stage.camera.position, S = this.sparks, up = this.lift > 0.5, n = [0.3, 0.7, 1][this.tier];
    if (Math.random() < dt * 9 * n) { const x = up ? (Math.random() - 0.5) * HX * 2 : c.x + (Math.random() - 0.5) * 22, z = up ? (Math.random() - 0.5) * HZ * 2 : c.z + (Math.random() - 0.5) * 22; S.add({ pos: [x, 0.6 + Math.random() * 2.4, z], vel: [0.2, 0.12, 0.1], life: 4, size: up ? [0.10, 0.10] : [0.045, 0.045], color: '#ffe08a', glow: 3.4, alpha: [1, 0], swirl: 1.4 }); }
    if (!up && Math.random() < dt * 16 * n) S.add({ kind: KIND.flake, pos: [c.x + (Math.random() - 0.5) * 18, 0.6 + Math.random() * 5, c.z + (Math.random() - 0.5) * 18], vel: [0.5, -0.06, 0.25], life: 5, size: [0.014, 0.014], color: '#e6dcc0', glow: 1, spin: 2, swirl: 0.7 });
    const p = this.place.core; if (Math.random() < dt * 9) S.add({ pos: [p.x + (Math.random() - 0.5) * 1.6, 0.8, p.z + (Math.random() - 0.5) * 1.6], vel: [0, 0.9, 0], life: 2, size: [0.06, 0.01], color: this.place.look.core, glow: 6, swirl: 1.6 });
    for (const g of this.place.gates) if (Math.random() < dt * 20) S.add({ kind: KIND.smoke, pos: [g.x + (Math.random() - 0.5) * 2.4, 0.4 + Math.random() * 3.4, g.z + (Math.random() - 0.5) * 2.4], vel: [Math.sin(g.yaw) * 0.5, 0.2, Math.cos(g.yaw) * 0.5], life: 2.2, size: [0.6, 1.8], color: ['#3a1850', '#120a18'], alpha: [0.42, 0], swirl: 0.8 });
  }

  // ---------------------------------------------------------------- cameras
  /** 'title', 'keeper' or 'garden'. */
  look(view) { this.view = view; if (view !== 'keeper') this.locked = null; this.place?.thin(view === 'garden' ? 0.42 : 1); }

  camera(dt, L) {
    const cam = this.stage.camera, up = this.view === 'garden' || (!this.game.keeper && this.view !== 'title'); this.lift += ((up ? 1 : 0) - this.lift) * (1 - Math.exp(-dt * 5.5)); if (Math.abs(this.lift - (up ? 1 : 0)) < 0.002) this.lift = up ? 1 : 0;
    const low = this.view === 'title' ? this.titleShot() : this.roadShot(dt, L), high = this.gardenShot(), k = this.lift * this.lift * (3 - 2 * this.lift);
    this.place.open(this.lift > 0.42, cam.aspect < 0.9 ? 1 : 0, cam.aspect < 0.9 ? 0 : 1); const air = this.air ||= {}; if (air.mood !== this.place.look.mood) Object.assign(air, { sun: this.stage.sun.intensity, sky: this.stage.scene.environmentIntensity, mood: this.place.look.mood, mist: this.stage.look.mist.value, haze: this.stage.look.haze.value }); this.stage.look.mist.value = air.mist * (1 - k * 0.82); this.stage.look.haze.value = air.haze * (1 - k * 0.85); this.stage.sun.intensity = air.sun * (1 - k * 0.62); this.stage.scene.environmentIntensity = air.sky * (1 + k * 0.7);
    cam.position.lerpVectors(low.pos, high.pos, k); const aim = V(0, 0, 0).lerpVectors(low.aim, high.aim, k); cam.fov = low.fov + (high.fov - low.fov) * k; this.stage.exposure.value = this.stage.base * (1 + k * 0.16);
    this.trauma = Math.min(1, Math.max(0, this.trauma - dt * 1.9)); const s = this.trauma ** 2 * (this.calmCamera ? 0.25 : 1) * (1 - k * 0.7), n = this.t * 31; cam.lookAt(aim); cam.position.x += Math.sin(n * 1.1) * s * 0.14; cam.position.y += Math.sin(n * 1.37 + 2) * s * 0.12; cam.rotation.z += Math.sin(n * 0.93 + 4) * s * 0.022; cam.updateProjectionMatrix();
    this.stage.focus.value = cam.position.distanceTo(k > 0.5 ? aim : low.sharp); this.stage.blur.value = (this.view === 'title' ? 1.3 : 0.5) * (1 - k) + 0.22 * k;
    const c = this.stage.sun.shadow.camera, wide = k > 0.5 ? 34 : 24; if (c.right !== wide) { Object.assign(c, { left: -wide, right: wide, top: wide * 0.88, bottom: -wide * 0.88 }); c.updateProjectionMatrix(); } this.stage.followSun(k > 0.5 ? V(this.panX, 0, this.panZ) : V(this.kx + Math.sin(this.cam.yaw) * 8, 0, this.kz + Math.cos(this.cam.yaw) * 8));
  }
  titleShot() { const a = (this.game.keeper?.yaw || 0) + 0.5 + Math.sin(this.t * 0.07) * 0.14, wide = this.stage.camera.aspect > 1 ? 1.25 : 0; return { pos: V(this.kx + Math.sin(a) * 4.3, 1.3 + Math.sin(this.t * 0.11) * 0.08, this.kz + Math.cos(a) * 4.3), aim: V(this.kx - Math.cos(a) * wide, 1.55, this.kz + Math.sin(a) * wide), sharp: V(this.kx, 1.4, this.kz), fov: this.stage.camera.aspect > 1 ? 40 : 54 }; }
  roadShot(dt, L) {
    const C = this.cam, k = this.game.keeper, f = this.locked; if (!k) return this.gardenShot(); C.yaw -= L.lookX; C.pitch = Math.min(0.95, Math.max(-0.4, C.pitch + L.lookY));
    if (f) { const d = near(C.yaw, Math.atan2(f.wx - this.kx, f.wz - this.kz)); C.yaw += Math.max(-3.6 * dt, Math.min(3.6 * dt, d * (1 - Math.exp(-dt * 5)))); C.pitch += (0.2 - C.pitch) * (1 - Math.exp(-dt * 3)); }
    const huge = this.game.enemies.some((e) => e.type === 'titan' && e.near < 16), want = huge ? 8 : f ? 5.8 : 5.2, side = 0.6, sx = Math.cos(C.yaw), sz = -Math.sin(C.yaw), fx = Math.sin(C.yaw), fz = Math.cos(C.yaw), cp = Math.cos(C.pitch), sp = Math.sin(C.pitch), tx = this.kx - sx * side, tz = this.kz - sz * side, ty = 1.7 + (huge ? 0.5 : 0); C.want = (C.want ?? want) + (want - (C.want ?? want)) * (1 - Math.exp(-dt * 2.5));
    const block = [...this.game.towers.map((w) => ({ x: mx(w.x), z: mz(w.y), r: 1.2, h: 4 })), ...this.place.solids]; let dist = C.want; for (const s of block) for (let q = 2.5; q < dist; q += 0.14) if (Math.hypot(tx - fx * cp * q - s.x, tz - fz * cp * q - s.z) < s.r + 0.15 && ty + sp * q < s.h) { dist = Math.max(2.6, q - 0.2); break; }
    C.real += (dist - C.real) * (1 - Math.exp(-dt * (dist < C.real ? 24 : 4))); const goal = V(tx - fx * cp * C.real, Math.max(0.55, ty + sp * C.real + Math.max(0, 3 - C.real) * 0.4), tz - fz * cp * C.real); const out = Math.max(Math.abs(goal.x) - HX, Math.abs(goal.z) - HZ); if (out > -1) goal.y = Math.max(goal.y, 1 + Math.min(2, out + 1) * 0.85);          // over the tall border grass, not through it
    C.pos.lerp(goal, 1 - Math.exp(-dt * 20)); if (C.pos.distanceTo(goal) > 12) C.pos.copy(goal);
    C.fov += (52 + (k.speed > 7 ? 5 : 0) + (k.move === 'heavy' ? 3 : 0) - C.fov) * (1 - Math.exp(-dt * 5)); return { pos: C.pos.clone(), aim: V(tx + fx * 6, ty - sp * 6 + (f && f.type === 'titan' ? 1.4 : 0), tz + fz * 6), sharp: V(this.kx, 1.3, this.kz), fov: C.fov };
  }
  /** Above the board, as far back as it takes to see all of it clear of the panels; closer when zoomed. */
  gardenShot() {
    const cam = this.stage.camera, a = cam.aspect, tall = a < 0.9, fov = 32, m = this.margins, h = innerHeight, w = innerWidth, useH = Math.max(0.4, 1 - (m.top + m.bottom) / h), useW = Math.max(0.4, 1 - (m.left + m.right) / w), el = 0.92, t = Math.tan(fov * Math.PI / 360), spanX = tall ? HZ : HX, spanZ = tall ? HX : HZ;
    const d = Math.max((spanZ * Math.sin(el) + 0.6) / (t * useH) + spanZ * Math.cos(el) * 0.3, (spanX + 0.4) / (t * a * useW) + spanZ * Math.cos(el) * 0.35) / this.zoom, shift = (m.top - m.bottom) / h * d * t / Math.sin(el), lx = Math.max(0, HX * (1 - 1 / this.zoom)), lz = Math.max(0, HZ * (1 - 1 / this.zoom)); this.panX = Math.max(-lx, Math.min(lx, this.panX)); this.panZ = Math.max(-lz, Math.min(lz, this.panZ));
    const back = V(0, Math.sin(el) * d, Math.cos(el) * d), off = V(0, 0, -shift); if (tall) { back.applyAxisAngle(V(0, 1, 0), Math.PI / 2); off.applyAxisAngle(V(0, 1, 0), Math.PI / 2); } const aim = V(this.panX, 0, this.panZ).add(off); return { pos: aim.clone().add(back), aim, fov };
  }

  /** The point on the ground under a place on screen, and its cell. */
  ground(px, py) { const r = (this.ray ||= new THREE.Raycaster()); r.setFromCamera(new THREE.Vector2(px / innerWidth * 2 - 1, 1 - py / innerHeight * 2), this.stage.camera); const p = r.ray.intersectPlane(new THREE.Plane(V(0, 1, 0), -0.4), V(0, 0, 0)); return p ? [p.x, p.z] : null; }
  cell(px, py) { const p = this.ground(px, py); if (!p) return null; const x = cellX(p[0]), y = cellY(p[1]); return x >= 0 && y >= 0 && x < W && y < H ? [x, y] : null; }
  toScreen(x, y, z) { const p = V(x, y, z).project(this.stage.camera); return p.z < 1 ? [(p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight] : null; }

  /** Mark a cell: `kind` shows the lantern that would stand there, `ok` whether it may. */
  mark(cell, kind = null, ok = true, reach = 0) {
    const key = cell ? `${cell}|${kind}|${ok}|${reach}` : ''; if (key === this.marked) return; this.marked = key; if (this.ghost) { this.stage.scene.remove(this.ghost); this.ghost = null; } this.pad.visible = !!cell; this.reach.visible = !!cell && reach > 0; if (!cell) return;
    const x = mx(cell[0]), z = mz(cell[1]), y = this.view === 'garden' ? 0.72 : 0.3; this.pad.position.set(x, y, z); this.pad.scale.setScalar(CELL * 0.5); this.pad.userData.tint.value.set(ok ? (kind ? LAMPS[kind].color : '#ffd890') : '#ff4a3a'); if (reach) { this.reach.position.set(x, y + 0.02, z); this.reach.scale.setScalar(reach * CELL); this.reach.userData.tint.value.set(kind ? LAMPS[kind].color : '#ffd890'); }
    if (kind && ok) { this.ghost = this.lamps.make(kind, 0); this.ghost.position.set(x, -0.15, z); this.ghost.scale.setScalar(0.98); this.stage.scene.add(this.ghost); }
  }
}
export { TOWERS };
