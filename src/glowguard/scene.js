// Plays the rules: poses and moves the characters, raises the guardians, and turns what happened in
// each tick into steel, fire, dust, light, sound and camera weight.
import * as THREE from 'three/webgpu';
import { attribute, mix, smoothstep, vec3, vec4 } from 'three/tsl';
import { Actor, Cape, loadCharacter } from '../realm/actor.js';
import { loadSky, materialsReady, parts } from '../realm/assets.js';
import { BladeTrail, Bolts, Flashes, KIND, Sparks } from '../realm/fx.js';
import { bronze, stone, timber, world } from '../realm/materials.js';
import { makeFx, wear } from '../realm/wear.js';
import { FOES, GUARDIANS, MOVES, PLINTHS } from './rules.js';
import { buildTerrace } from './terrace.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = 0.02;                    // the paving's top, on average
// clip, when its blow lands (seconds into the clip), then the clip that follows it
const HERO_CLIPS = {
  light1: ['Sword_Regular_A', 0.25, 'Sword_Regular_A_Rec'], light2: ['Sword_Regular_B', 0.27, 'Sword_Regular_B_Rec'], light3: ['Sword_Regular_C', 0.65],
  heavy: ['Sword_Dash_RM', 0.33], riposte: ['Sword_Attack', 0.43], dodge: ['Roll', 0], cast: ['Spell_Simple_Shoot', 0.2], drink: ['Consume', 0.6], raise: ['Interact', 0.9],
  hurt: ['Hit_Chest', 0], floored: ['Hit_Knockback', 0, 'LayToIdle'],
};
const FOE_CLIPS = {
  slash: ['Zombie_Scratch', 0.57], leap: ['Melee_Hook', 0.25, 'Melee_Hook_Rec'], throw: ['OverhandThrow', 0.38], cleave: ['Sword_Regular_C', 0.65], thrust: ['Sword_Dash_RM', 0.33],
  slam: ['Sword_Attack', 0.43], sweep: ['Sword_Regular_C', 0.65], charge: ['Sword_Dash_RM', 0.33], toll: ['Chest_Open', 0.7],
};
const GAIT = {
  hero: [[0, 'Idle_Loop'], [1.9, 'Walk_Loop', 1.35], [5, 'Jog_Fwd_Loop', 4.2], [6.9, 'Sprint_Loop', 6.4]],
  heroReady: [[0, 'Sword_Idle'], [1.9, 'Walk_Loop', 1.35], [5, 'Jog_Fwd_Loop', 4.2], [6.9, 'Sprint_Loop', 6.4]],
  husk: [[0, 'Zombie_Idle_Loop'], [1.7, 'Zombie_Walk_Fwd_Loop', 1.15]], thrower: [[0, 'Zombie_Idle_Loop'], [1.6, 'Zombie_Walk_Fwd_Loop', 1.15]],
  runner: [[0, 'Zombie_Idle_Loop'], [4.5, 'Sprint_Loop', 5.2]], sentinel: [[0, 'Sword_Idle'], [1.5, 'Walk_Formal_Loop', 1.35]],
  bellbearer: [[0, 'Zombie_Idle_Loop'], [1.9, 'Walk_Loop', 2.6]],
};
const BODY = { husk: ['husk', 1], runner: ['husk', 0.94], thrower: ['husk', 1.04], sentinel: ['sentinel', 1.22], bellbearer: ['bellbearer', 2.3] };
const POOL = { husk: [16, 12, 9], sentinel: [4, 4, 3], bellbearer: [1, 1, 1] };

export class Theatre {
  constructor(stage, sound, tier) { Object.assign(this, { stage, sound, tier, t: 0, trauma: 0, hold: 0, kick: 0 }); this.foes = new Map(); this.guards = new Map(); this.cam = { yaw: 0, pitch: 0.16, dist: 4.7, pos: V(0, 3, 12), look: V(0, 1.4, 0), fov: 50 }; }

  async load() {
    const { stage, tier } = this;
    const arch = ['bell', 'drum', 'urn', 'censer', 'mirror'];
    const [sky, place, hero, husk, sentinel, boss, ...models] = await Promise.all([loadSky('dusk'), buildTerrace({ tier }), ...['warden', 'husk', 'sentinel', 'bellbearer'].map(loadCharacter), ...arch.map((n) => parts(`arch/${n}.glb`))]);
    stage.scene.add(place.group); stage.setMood('dusk', sky);
    this.place = place;
    stage.build();                                    // the effects read the scene's depth, so the pipeline comes first
    this.sparks = new Sparks(stage, [500, 1000, 1800][tier]);
    this.trail = new BladeTrail(stage.fx); this.foeTrail = new BladeTrail(stage.fx); this.bolts = new Bolts(stage.fx);
    this.flash = new Flashes(stage.scene, [0, 2, 4][tier]);
    this.flame = new THREE.PointLight('#ff8a3a', 90, 26, 1.9); this.flame.position.set(0, 4.7, 0); stage.scene.add(this.flame);
    this.hip = new THREE.PointLight('#ff9a4a', 2.2, 4.5, 2); stage.scene.add(this.hip);

    this.hero = new Actor(hero, { inner: '#ffb060' }); stage.scene.add(this.hero.root);
    this.hero.locomotion(GAIT.hero, 0, 0);
    this.cape = new Cape(this.hero, wear('cloth', this.hero.fx)); stage.scene.add(this.cape.mesh);
    // bodies are made once and reused, so a wave never stalls the picture while shaders compile
    this.pool = {}; this.looks = {};
    for (const [k, proto] of Object.entries({ husk, sentinel, bellbearer: boss })) {
      const fx = makeFx(k === 'bellbearer' ? '#7ac4ff' : '#58aefc'), mats = new Map();
      this.looks[k] = fx;
      this.pool[k] = Array.from({ length: POOL[k][2 - tier] ?? POOL[k][0] }, () => { const a = new Actor(proto, { mats, fx, scale: 1 }); a.root.visible = false; stage.scene.add(a.root); a.kind = k; return a; });
    }
    const metal = bronze({ green: 0.42 }), rock = stone({ mossy: 0.35, tint: [0.42, 0.4, 0.37] }), wood = timber({ lacquer: 0.7 });
    this.kits = Object.fromEntries(arch.map((n, i) => [n, Object.entries(models[i]).map(([part, [p]]) => ({ part, geometry: p.geometry, material: part === 'metal' ? metal : part === 'timber' ? wood : part === 'ice' ? iceMaterial() : part === 'hide' ? hideMaterial() : rock }))]));
    this.sockets = PLINTHS.map(([x, z]) => { const g = new THREE.Group(); g.position.set(x, 0.5, z); g.visible = false; stage.scene.add(g); return g; });
    // one of each guardian stands in sight while the shaders compile
    this.warm = new THREE.Group(); arch.forEach((n, i) => { const g = this.model(n); g.position.set(i * 2 - 4, 0, 12); this.warm.add(g); }); stage.scene.add(this.warm);
    await materialsReady();
  }

  /** Draw everything once out of sight, so nothing compiles mid-fight. */
  async prewarm() {
    for (const l of Object.values(this.pool)) for (const a of l.slice(0, 1)) { a.root.visible = true; a.root.position.set(0, 0, 14); a.play('Zombie_Idle_Loop', { fade: 0 }); a.update(0.01); }
    this.sparks.add({ kind: KIND.smoke, pos: [0, 1, 10], size: 0.1, life: 0.2 });
    this.bolts.add([V(0, 1, 10), V(1, 1, 10)], {}, V(0, 2, 0));
    for (let i = 0; i < 3; i++) { this.stage.render(); await new Promise((r) => requestAnimationFrame(r)); }
    for (const l of Object.values(this.pool)) for (const a of l) a.root.visible = false;
    this.stage.scene.remove(this.warm); this.warm = null;
  }

  model(kind) { const g = new THREE.Group(); for (const p of this.kits[kind]) { const m = new THREE.Mesh(p.geometry, p.material); m.castShadow = m.receiveShadow = true; g.add(m); } return g; }

  /** Clear the stage for a new game. */
  reset(game) {
    this.game = game;
    for (const f of this.foes.values()) this.free(f);
    this.foes.clear(); this.sockets.forEach((s) => { s.clear(); s.visible = false; }); this.guards.clear();
    Object.assign(this, { trauma: 0, hold: 0, dying: 0, locked: null, vx: game.hero.x, vz: game.hero.z, pose: null });
    this.stage.hurt.value = this.stage.cold.value = 0; this.cape.fresh = true;
    this.cam.yaw = 0; this.cam.pitch = 0.14;
    this.hero.locomotion(GAIT.hero, 0, 0);
  }

  // ---------------------------------------------------------------- events
  events(list) {
    const S = this.sparks, snd = this.sound, g = this.game, h = g.hero;
    for (const e of list) switch (e.type) {
      case 'move': this.heroMove(e.move); if (e.move === 'dodge') { snd.roll(); this.dust(h.x, h.z, 5, 0.6); } else if (MOVES[e.move].dmg && e.move !== 'cast') snd.swing(e.move !== 'light1' && e.move !== 'light2'); break;
      case 'swing': if (e.hit && e.move !== 'cast') { const big = e.move === 'light3' || e.move === 'heavy' || e.move === 'riposte'; this.hold = Math.max(this.hold, big ? 0.085 : 0.045); this.trauma += big ? 0.34 : 0.15; } break;
      case 'wound': this.wound(e); break;
      case 'kill': this.kill(e); break;
      case 'parry': { const p = this.mid(e, 1.35); snd.clang(true); this.hold = 0.12; this.trauma += 0.4; this.flash.add(p, '#ffd9a0', 120, 0.3, 10); S.burst(46, { kind: KIND.spark, pos: p, speed: [3, 11], life: [0.2, 0.6], size: 0.012, stretch: 0.022, color: ['#fff2d0', '#ff8a30'], glow: 16, grav: 9 }); S.add({ pos: p, size: [0.2, 1.7], color: '#ffd090', glow: 9, life: 0.18 }); break; }
      case 'block': { const p = this.mid(e, 1.3); snd.clang(false); this.trauma += 0.18; S.burst(16, { kind: KIND.spark, pos: p, speed: [2, 6], life: [0.15, 0.4], size: 0.01, stretch: 0.02, color: ['#fff0d0', '#ff9040'], glow: 11, grav: 9 }); break; }
      case 'evade': this.trauma += 0.04; break;
      case 'hurt': snd.cut(false, true); this.trauma += e.heavy ? 0.65 : 0.38; this.stage.hurt.value = Math.min(1, this.stage.hurt.value + 0.75); this.hold = 0.05; S.burst(12, { kind: KIND.flake, pos: [h.x, 1.2, h.z], speed: [1, 4], life: [0.4, 0.9], size: [0.02, 0.01], color: '#2a0503', grav: 9, spin: 6 }); break;
      case 'heal': snd.warm(); S.burst(26, { pos: [h.x, 0.9, h.z], spread: 0.9, speed: [0.2, 0.9], dir: [0, 1, 0], cone: 0.8, life: [0.8, 1.6], size: [0.035, 0.005], color: '#ffb45a', glow: 7, swirl: 2 }); this.flash.add([h.x, 1.4, h.z], '#ffae5a', 26, 0.8, 6); break;
      case 'blaze': this.blaze(e); break;
      case 'refuse': snd.no(); break;
      case 'raised': this.raised(e); break;
      case 'fire': this.guardianFires(e); break;
      case 'chill': { const [x, z] = [e.guardian.x, e.guardian.z]; if (Math.random() < 0.5) S.add({ kind: KIND.ring, pos: [x, 0.16, z], size: [1, GUARDIANS.urn.range], color: '#9fd4ff', glow: 0.55, life: 1.0, alpha: 0.7 }); S.burst(5, { kind: KIND.smoke, pos: [x, 1.6, z], spread: 1.4, speed: [0.5, 1.6], life: [1.2, 2.2], size: [0.4, 1.3], color: '#8ea6bd', alpha: [0.16, 0], drag: 1 }); break; }
      case 'burst': this.burst(e); break;
      case 'windup': this.foeMove(e.foe, e.id); break;
      case 'strike': this.foeStrikes(e); break;
      case 'flinch': case 'reeling': { const a = this.foes.get(e.foe.id); if (a) { a.play(e.type === 'flinch' ? 'Hit_Head' : 'Fixing_Kneeling', { fade: 0.08, loop: e.type !== 'flinch', restart: true, speed: e.type === 'flinch' ? 0.8 : 0.7 }); a.busy = true; } if (e.type === 'reeling') snd.growl(e.foe.type === 'bellbearer'); break; }
      case 'rage': { const a = this.foes.get(e.foe.id); if (a) { a.play('Chest_Open', { fade: 0.2, loop: false, speed: 0.7, restart: true }); a.busy = true; } snd.toll(1.4); snd.growl(true); this.trauma += 0.9; this.ripple(e.foe.x, e.foe.z, 14, '#7ac0ff'); break; }
      case 'spawn': this.enter(e.foe); break;
      case 'lamp': this.trauma += 0.07; snd.ring({ f: 210, gain: 0.2, dur: 1.2, parts: [[1, 1, 1], [2.7, 0.5, 0.5]] }); this.dim = 1; S.burst(8, { kind: KIND.spark, pos: [0, 3.7, 0], spread: 1.4, speed: [1, 4], life: [0.3, 0.8], size: 0.014, stretch: 0.02, color: '#ff8a30', glow: 9, grav: 5 }); break;
      case 'wave': snd.toll(e.boss ? 1.5 : 1); break;
      case 'clear': snd.warm(); break;
      case 'won': this.finale = 1; snd.toll(0.8); snd.toll(0.8, 1.6); break;
      case 'lost': this.dying = 1; if (e.why === 'fallen') this.hero.play('Death01', { loop: false, fade: 0.12 }); snd.toll(2); break;
    }
  }

  mid(e, y) { const h = this.game.hero, d = Math.hypot(e.x - h.x, e.z - h.z) || 1; return [h.x + (e.x - h.x) / d * 0.75, y, h.z + (e.z - h.z) / d * 0.75]; }
  dust(x, z, n = 8, size = 0.8) { this.sparks.burst(n, { kind: KIND.smoke, pos: [x, 0.16, z], spread: 0.6, speed: [0.3, 1.5], life: [0.7, 1.6], size: [size * 0.35, size * 1.3], color: '#5d574e', alpha: [0.26, 0], drag: 2.4 }); }
  ripple(x, z, r, color = '#cbbba0', life = 0.7) { this.sparks.add({ kind: KIND.ring, pos: [x, 0.18, z], size: [0.6, r], color, glow: 1.6, life }); }

  heroMove(name) {
    const [clip, at, then] = HERO_CLIPS[name], M = MOVES[name], a = this.hero, D = a.action(clip).getClip().duration;
    let speed = M.hit && at ? at / M.hit : D / M.t;
    if (name === 'dodge') speed = D / M.t * 0.94;
    if (name === 'floored') speed = 1.3;
    a.play(clip, { loop: false, speed, fade: name === 'dodge' ? 0.05 : 0.07, restart: true });
    this.pose = { name, then, clipEnd: D / speed, t: 0, cut: !!M.dmg && name !== 'cast', from: Math.max(0, (M.hit || 0) - 0.13), to: (M.hit || 0) + 0.1 };
  }

  wound(e) {
    const f = e.foe, a = this.foes.get(f.id), S = this.sparks, big = BODY[f.type][1], y = 1.15 * big, stoneBody = f.type === 'sentinel' || f.type === 'bellbearer';
    if (a) a.flashT = 1;
    const p = [f.x, y, f.z];
    if (e.how === 'blade') {
      this.sound.cut(stoneBody, e.dmg > 35);
      const h = this.game.hero, d = Math.hypot(f.x - h.x, f.z - h.z) || 1, dir = [(f.x - h.x) / d, 0.35, (f.z - h.z) / d], q = [f.x - dir[0] * 0.35 * big, y, f.z - dir[2] * 0.35 * big];
      S.burst(stoneBody ? 26 : 12, { kind: KIND.spark, pos: q, dir, cone: 0.45, speed: [2, 8], life: [0.15, 0.45], size: 0.010, stretch: 0.02, color: ['#ffe9c0', '#ff8030'], glow: 12, grav: 8 });
      S.burst(16, { kind: KIND.flake, pos: q, dir, cone: 0.55, speed: [1.5, 6], life: [0.5, 1.3], size: [0.03, 0.008], color: ['#3a3835', '#151413'], glow: 1, grav: 7, spin: 9, floor: 0.05 });
      S.burst(3, { kind: KIND.smoke, pos: q, dir, cone: 0.5, speed: [0.5, 2], life: [0.5, 1.1], size: [0.15, 0.7], color: '#4a4744', alpha: [0.4, 0], drag: 3 });
      S.burst(5, { pos: q, speed: [0.5, 2], life: [0.2, 0.5], size: [0.05, 0.01], color: '#6fbaff', glow: 9 });
      this.flash.add(q, '#ffb070', 22, 0.12, 5);
    } else if (e.how === 'fire') S.burst(7, { kind: KIND.flame, pos: p, spread: 0.7, dir: [0, 1, 0], cone: 0.7, speed: [0.6, 2], life: [0.3, 0.7], size: [0.34, 0.1], color: ['#ffb050', '#ff4a10'], glow: 5 });
    else if (e.how !== 'cold') S.burst(8, { kind: KIND.spark, pos: p, speed: [1, 5], life: [0.12, 0.35], size: 0.010, stretch: 0.02, color: e.how === 'beam' ? '#ffe6b0' : '#bcd8ff', glow: 11, grav: 5 });
  }

  kill(e) {
    const f = e.foe, a = this.foes.get(f.id), big = BODY[f.type][1], S = this.sparks;
    if (a) { a.play('Death01', { loop: false, fade: 0.1, speed: f.type === 'bellbearer' ? 0.7 : 1.35, restart: true }); a.busy = true; a.dead = 0; }
    this.sound.growl(f.type === 'bellbearer' || f.type === 'sentinel');
    if (f.type === 'bellbearer') { this.hold = 0.35; this.trauma = 1; this.sound.toll(1.8); }
    S.burst(18, { kind: KIND.smoke, pos: [f.x, big, f.z], spread: 0.8 * big, dir: [0, 1, 0], cone: 0.5, speed: [0.3, 1.6], life: [1, 2.4], size: [0.3 * big, 1.1 * big], color: '#33312f', alpha: [0.42, 0], drag: 1.6 });
    // the light that drove it comes loose, and drifts to the lamp as embers
    S.burst(14, { pos: [f.x, big, f.z], spread: 0.8, speed: [0.4, 2.2], dir: [0, 1, 0], cone: 0.5, life: [0.7, 1.6], size: [0.05, 0.01], color: ['#8fd0ff', '#ffb050'], glow: 9, swirl: 4 });
  }

  blaze(e) {
    const S = this.sparks, x = Math.sin(e.yaw), z = Math.cos(e.yaw), o = [e.x + x * 0.7, 1.15, e.z + z * 0.7];
    this.sound.fire(0.9); this.trauma += 0.35; this.flash.add([e.x + x * 3, 1.6, e.z + z * 3], '#ff7a28', 260, 0.7, 16);
    for (let i = 0; i < 90; i++) { const a = e.yaw + (Math.random() - 0.5) * 1.05, v = 5 + Math.random() * 9; S.add({ kind: KIND.flame, pos: o, vel: [Math.sin(a) * v, (Math.random() - 0.35) * 1.6, Math.cos(a) * v], life: 0.35 + Math.random() * 0.45, size: [0.16, 0.95], color: ['#ffc060', '#ff3c08'], glow: 5.5, drag: 1.7, grav: -1.5, spin: 2 }); }
    S.burst(50, { kind: KIND.spark, pos: o, dir: [x, 0.12, z], cone: 0.72, speed: [6, 16], life: [0.4, 1], size: 0.012, stretch: 0.014, color: ['#ffe0a0', '#ff6a18'], glow: 13, grav: 4, drag: 1.2 });
    S.burst(16, { kind: KIND.smoke, pos: [e.x + x * 3, 1, e.z + z * 3], spread: 3, dir: [x, 0.7, z], cone: 0.5, speed: [0.5, 2], life: [1, 2.2], size: [0.5, 1.8], color: '#1d1a18', alpha: [0.35, 0], drag: 1 });
  }

  raised(e) {
    const g = e.guardian, s = this.sockets[g.site], [x, z] = PLINTHS[g.site];
    if (!e.upgrade) { s.clear(); const m = this.model(g.kind); s.add(m); s.visible = true; s.userData = { rise: 0, kind: g.kind, shake: 0 }; } else s.userData.rise = 0.6;
    this.sound.toll(0.55); this.sound.fire(0.4); this.trauma += 0.25; this.flash.add([x, 2, z], '#ffa050', 90, 1, 9); this.ripple(x, z, 3.4, '#ffb060', 0.8); this.dust(x, z, 16, 1.1);
    this.sparks.burst(40, { pos: [x, 0.8, z], spread: 1.8, dir: [0, 1, 0], cone: 0.75, speed: [0.8, 3.6], life: [0.7, 1.8], size: [0.04, 0.006], color: ['#ffd080', '#ff6a20'], glow: 9, swirl: 3 });
  }

  guardianFires(e) {
    const g = e.guardian, s = this.sockets[g.site], eye = this.stage.camera.position, from = V(g.x, 2.4, g.z), S = this.sparks;
    s.userData.shake = 1;
    if (g.kind === 'censer') { this.sound.boom(0.4); S.burst(12, { kind: KIND.flame, pos: [g.x, 2.4, g.z], dir: [0, 1, 0], cone: 0.7, speed: [1, 4], life: [0.2, 0.5], size: [0.3, 0.7], color: ['#ffc060', '#ff4a10'], glow: 5 }); S.burst(6, { kind: KIND.smoke, pos: [g.x, 2.6, g.z], dir: [0, 1, 0], cone: 0.6, speed: [0.6, 2], life: [1, 2], size: [0.3, 1.2], color: '#2a2725', alpha: [0.45, 0], drag: 1.5 }); this.flash.add([g.x, 3, g.z], '#ff8a30', 70, 0.25, 8); return; }
    const pts = e.at.map((p) => V(p.x, 1.1 * BODY[p.type][1], p.z));
    if (g.kind === 'bell') { this.sound.toll(0.42); this.ripple(g.x, g.z, 2.6, '#ffcf90', 0.35); this.bolts.add([from.setY(2.3), pts[0]], { color: '#ffc27a', glow: 2.6, width: 0.07, life: 0.2 }, eye); }
    if (g.kind === 'drum') { this.sound.boom(0.35); this.sound.spark(); this.bolts.add([from.setY(2.2), ...pts], { color: '#a9ccff', glow: 9, width: 0.035, jag: 0.5, life: 0.26 }, eye); this.bolts.add([from, ...pts], { color: '#e6f0ff', glow: 9, width: 0.012, jag: 0.5, life: 0.2 }, eye); this.flash.add([pts[0].x, 1.5, pts[0].z], '#9cc4ff', 60, 0.18, 8); }
    if (g.kind === 'mirror') { this.sound.ring({ f: 880, gain: 0.16, dur: 0.8, parts: [[1, 1, 1], [1.5, 0.6, 0.8], [2.02, 0.5, 0.5]] }); this.bolts.add([from.setY(2.65), pts[0]], { color: '#ffd9a0', glow: 11, width: 0.06, life: 0.4 }, eye); this.flash.add([pts[0].x, 1.4, pts[0].z], '#ffd090', 110, 0.3, 8); S.add({ pos: [pts[0].x, pts[0].y, pts[0].z], size: [0.3, 1.2], color: '#ffd9a0', glow: 8, life: 0.25 }); }
  }

  burst(e) {
    const S = this.sparks, p = [e.x, 0.5, e.z], hot = e.kind === 'fire';
    this.sound.boom(hot ? 0.75 : 0.4); this.trauma += hot ? 0.24 : 0.12; this.ripple(e.x, e.z, e.r * 1.25, hot ? '#ffb060' : '#8ab8e0', 0.45);
    if (hot) { this.flash.add([e.x, 1.4, e.z], '#ff8a35', 170, 0.45, 12); S.burst(34, { kind: KIND.flame, pos: p, spread: 0.9, dir: [0, 1, 0], cone: 0.25, speed: [1.5, 5.5], life: [0.3, 0.8], size: [0.35, 1.2], color: ['#ffd080', '#ff3a08'], glow: 5.5, drag: 2.6 }); S.burst(32, { kind: KIND.spark, pos: p, speed: [4, 12], dir: [0, 1, 0], cone: 0.35, life: [0.4, 1.1], size: 0.013, stretch: 0.014, color: ['#ffe4a8', '#ff6a18'], glow: 13, grav: 11, floor: 0.05 }); }
    S.burst(hot ? 14 : 18, { kind: KIND.smoke, pos: p, spread: 1.1, dir: [0, 1, 0], cone: 0.3, speed: [0.6, 2.8], life: [1.1, 2.6], size: [0.5, e.r], color: hot ? '#211d1a' : '#5a5f66', alpha: [0.5, 0], drag: 1.7 });
    S.burst(14, { kind: KIND.flake, pos: p, dir: [0, 1, 0], cone: 0.4, speed: [2, 7], life: [0.7, 1.5], size: [0.05, 0.03], color: '#1d1b19', grav: 12, spin: 10, floor: 0.05 });
  }

  // ---------------------------------------------------------------- foes
  enter(f) {
    const [kind, scale] = BODY[f.type], a = this.pool[kind].find((x) => !x.used);
    if (!a) return;
    a.used = true; a.model.scale.setScalar(scale); a.root.visible = true; a.root.scale.setScalar(1);
    Object.assign(a, { busy: true, dead: null, flashT: 0, vx: f.x, vz: f.z, foe: f, foot: 0 });
    a.root.position.set(f.x, this.ground(f), f.z); a.root.rotation.y = f.yaw;
    a.gait = null; a.mixer.stopAllAction(); a.now = null;
    if (f.type === 'sentinel' || f.type === 'bellbearer') a.play('Sword_Idle', { fade: 0 }); else a.play('LayToIdle', { fade: 0, loop: false, speed: 1.7 });
    this.foes.set(f.id, a);
    this.sparks.burst(8, { kind: KIND.smoke, pos: [f.x, 0.4, f.z], spread: 1, dir: [0, 1, 0], cone: 0.5, speed: [0.3, 1.2], life: [1, 2], size: [0.5, 1.6], color: '#3c4148', alpha: [0.4, 0], drag: 1.2 });
    if (Math.random() < 0.6) this.sound.growl(false);
  }
  free(a) { a.used = false; a.root.visible = false; a.mixer.stopAllAction(); a.now = null; a.gait = null; }
  ground(f) { const r = Math.hypot(f.x, f.z); return r > 23 && Math.abs(f.x) > 6 ? UP + 0.12 : UP; }

  foeMove(f, id) {
    const a = this.foes.get(f.id); if (!a) return;
    const [clip, at] = FOE_CLIPS[id], A = f.attack, land = A.windup + (A.go ? 0.12 : 0);
    // hold the wind-up, then let the blow go at full speed: that pause is what the player reads
    a.play(clip, { loop: false, fade: 0.16, speed: 0.001 + Math.min(at * 0.45, at) / (land * 0.72), restart: true });
    a.blow = { clip, at, land, t: 0, id, slowTo: at * 0.45 }; a.busy = true;
    if (f.type === 'bellbearer') this.sound.growl(true);
    this.sparks.add({ pos: [f.x + Math.sin(f.yaw) * 0.3, 1.5 * BODY[f.type][1], f.z + Math.cos(f.yaw) * 0.3], size: [0.05, 0.28 * BODY[f.type][1]], color: A.heavy ? '#ff5a3a' : '#a8d8ff', glow: 7, life: 0.28 });
  }

  foeStrikes(e) {
    const f = e.foe, A = f.attack, x = Math.sin(f.yaw), z = Math.cos(f.yaw), big = BODY[f.type][1];
    if (e.id === 'slam') { const px = f.x + x * 4, pz = f.z + z * 4; this.sound.boom(1); this.trauma += 0.6; this.ripple(px, pz, 4.4); this.dust(px, pz, 26, 1.8); this.sparks.burst(30, { kind: KIND.flake, pos: [px, 0.2, pz], dir: [0, 1, 0], cone: 0.5, speed: [2, 8], life: [0.8, 1.7], size: [0.07, 0.05], color: '#2c2a27', grav: 13, spin: 9, floor: 0.05 }); }
    else if (e.id === 'toll') { this.sound.toll(1.1); this.trauma += 0.5; for (const [k, l] of [[1, 1.6], [0.93, 1.75]]) this.sparks.add({ kind: KIND.ring, pos: [f.x, 0.3, f.z], size: [1, A.ring * k], color: '#8cc8ff', glow: 2.6, life: l, alpha: [1, 0.2] }); }
    else if (e.id !== 'throw') this.sound.swing(big > 1.1);
    if (e.id === 'charge') this.dust(f.x, f.z, 14, 1.6);
  }

  // ---------------------------------------------------------------- a frame
  update(dt, input) {
    const g = this.game, h = g.hero, k = 1 - Math.exp(-dt * 30);
    this.t += dt;
    // the hero
    this.vx += (h.x - this.vx) * k; this.vz += (h.z - this.vz) * k;
    const H = this.hero; H.root.position.set(this.vx, UP, this.vz);
    let d = (h.yaw - H.root.rotation.y) % 6.28318; if (d > Math.PI) d -= 6.28318; if (d < -Math.PI) d += 6.28318; H.root.rotation.y += d * (1 - Math.exp(-dt * 20));
    if (!this.dying || g.over?.why !== 'fallen') this.poseHero(h, dt);
    H.update(dt); H.root.updateMatrixWorld(true);
    H.fx.heat.value += ((h.flame > 70 ? 0.25 : 0) - H.fx.heat.value) * dt * 4;
    this.cape.update(dt, world.wind.value);
    this.blade(dt, h);
    H.bones.pelvis.getWorldPosition(this.hip.position); this.hip.position.y -= 0.1; this.hip.position.x += Math.cos(h.yaw) * 0.32; this.hip.position.z -= Math.sin(h.yaw) * 0.32;
    // the foes
    for (const [id, a] of this.foes) { this.poseFoe(a, dt); if (a.dead != null) { a.dead += dt; if (a.dead > 2.3) a.root.position.y = UP - (a.dead - 2.3) * 0.7; if (!g.foes.includes(a.foe)) { this.free(a); this.foes.delete(id); } } }
    for (const [kind, fx] of Object.entries(this.looks)) { let m = 0; for (const a of this.foes.values()) if (a.kind === kind) m = Math.max(m, a.flashT); fx.hit.value = m * m * 0.07; }
    this.shots(dt); this.stand(dt); this.lamp(dt);
    this.sparks.update(dt, this.stage.camera.position, world.wind.value);
    this.bolts.update(dt); this.flash.update(dt);
    this.stage.hurt.value = Math.max(h.hp > 0 && h.hp < 28 ? 0.28 + Math.sin(this.t * 5) * 0.08 : 0, this.stage.hurt.value - dt * 1.5);
    this.stage.cold.value += ((this.dying ? 0.9 : 0) - this.stage.cold.value) * dt * 1.2;
    this.camera(dt, input);
  }

  poseHero(h, dt) {
    const H = this.hero, P = this.pose;
    if (h.move && P) {
      P.t += dt;
      if (P.then && P.t > P.clipEnd && !P.done) { P.done = true; H.play(P.then, { loop: false, fade: 0.1, speed: P.name === 'floored' ? 1.5 : 1.15 }); }
      return;
    }
    if (P) this.pose = null;
    if (h.guard) { const a = H.play('Sword_Block', { loop: false, fade: 0.06 }); a.timeScale = a.time > 0.34 ? 0 : 2.6; return; }
    const busy = this.game.phase === 'wave' || this.locked; if (busy !== this.ready) { this.ready = busy; H.gait?.forEach((a) => a.fadeOut(0.25)); H.gait = null; }
    H.locomotion(busy ? GAIT.heroReady : GAIT.hero, h.speed);
    this.stride = (this.stride || 0) + h.speed * dt; const len = h.speed > 5.5 ? 1.45 : h.speed > 2.4 ? 1.15 : 0.72;
    if (h.speed > 0.6 && this.stride > len) { this.stride = 0; this.sound.step(h.speed > 3); if (h.speed > 5.5) this.dust(h.x, h.z, 1, 0.5); }
  }

  blade(dt, h) {
    const H = this.hero, P = this.pose; if (!H.weapon) return;
    this.tipA ||= V(0, 0, 0); this.tipB ||= V(0, 0, 0);
    // the blade runs along the weapon's own up axis
    H.weapon.localToWorld(this.tipA.set(0, 0.16, 0)); H.weapon.localToWorld(this.tipB.set(0, 0.99, 0));
    this.trail.push(this.tipA, this.tipB, !!(h.move && P?.cut && P.t > P.from && P.t < P.to), h.flame > 70 || h.move === 'riposte' ? 1 : 0);
    this.trail.update(dt);
  }

  poseFoe(a, dt) {
    const f = a.foe, k = 1 - Math.exp(-dt * 26);
    a.vx += (f.x - a.vx) * k; a.vz += (f.z - a.vz) * k;
    a.root.position.x = a.vx; a.root.position.z = a.vz; if (a.dead == null) a.root.position.y = this.ground(f);
    let d = (f.yaw - a.root.rotation.y) % 6.28318; if (d > Math.PI) d -= 6.28318; if (d < -Math.PI) d += 6.28318; a.root.rotation.y += d * (1 - Math.exp(-dt * 14));
    a.flashT = Math.max(0, a.flashT - dt * 7);
    if (f.state === 'attack' && a.blow) {
      const B = a.blow, act = a.now; B.t += dt;
      const go = f.t > B.land - 0.17;
      if (act) act.timeScale = go ? Math.max(1, (B.at - Math.min(B.at, act.time)) / Math.max(0.03, B.land - f.t)) : act.time < B.slowTo ? act.timeScale : 0.02;
      if (act && f.t > B.land) act.timeScale = 1;
    } else if (f.state === 'walk') { if (a.busy) { a.busy = false; a.blow = null; } a.locomotion(GAIT[f.type], (f.moving || 0)); if (f.type === 'bellbearer' && f.moving > 0.5) { a.foot += dt * f.moving; if (a.foot > 1.7) { a.foot = 0; this.sound.boom(0.3); this.trauma += 0.07; this.dust(f.x, f.z, 4, 1); } } }
    a.update(dt * (1 - Math.min(0.6, f.slow)));
    if (f.burn > 0 && Math.random() < dt * 26) this.sparks.add({ kind: KIND.flame, pos: [f.x + (Math.random() - 0.5) * 0.5, 0.5 + Math.random() * 1.2, f.z + (Math.random() - 0.5) * 0.5], vel: [0, 1.2, 0], life: 0.5, size: [0.2, 0.05], color: ['#ffb050', '#ff4a10'], glow: 4.5 });
  }

  shots(dt) {
    for (const s of this.game.shots) {
      const hot = s.kind === 'fire', y = 1.8 + (hot ? 1 : 0) - s.t * (hot ? 2.4 : 1.6) + Math.sin(s.t * Math.PI) * (hot ? 5 : 2.6);
      if (Math.random() < dt * 90) this.sparks.add({ kind: hot ? KIND.flame : KIND.smoke, pos: [s.x, y, s.z], life: hot ? 0.4 : 0.7, size: hot ? [0.32, 0.1] : [0.16, 0.5], color: hot ? ['#ffc060', '#ff4a10'] : '#4b5058', glow: hot ? 6 : 1, alpha: hot ? 1 : [0.6, 0] });
      this.sparks.add({ pos: [s.x, y, s.z], life: 0.05, size: 0.26, color: hot ? '#ff9a40' : '#7ab8f0', glow: 8 });
      // where it will fall, so it can be stepped out of
      if (!hot) this.sparks.add({ kind: KIND.ring, pos: [s.x1, 0.15, s.z1], life: 0.05, size: s.splash, color: '#8fc4f0', glow: 0.35 });
    }
  }

  stand(dt) {
    for (const [i, s] of this.sockets.entries()) {
      const g = this.game.guardians[i], u = s.userData;
      if (!g || !s.visible) continue;
      u.rise = Math.min(1, u.rise + dt * 1.3); u.shake = Math.max(0, u.shake - dt * 3.2);
      const e = 1 - (1 - u.rise) ** 3, size = 0.82 + g.level * 0.1;
      s.position.y = 0.5 - (1 - e) * 2.6; s.scale.setScalar(size);
      s.rotation.y = g.kind === 'censer' || g.kind === 'urn' ? 0 : g.yaw; const m = s.children[0];
      m.rotation.x = g.kind === 'bell' ? Math.sin(this.t * 13) * u.shake * 0.05 : 0; m.position.y = g.kind === 'censer' ? -u.shake * 0.08 : 0;
      if (Math.random() < dt * (3 + g.level * 3)) { const a = Math.random() * 6.28; this.sparks.add({ pos: [g.x + Math.cos(a) * 0.8, 0.6, g.z + Math.sin(a) * 0.8], vel: [0, 0.5, 0], life: 1.2, size: [0.03, 0.005], color: g.kind === 'urn' ? '#a8d8ff' : '#ffa850', glow: 8, swirl: 1.5 }); }
    }
  }

  lamp(dt) {
    const L = this.game.lamp, life = Math.max(0, L.hp / L.max), S = this.sparks; this.dim = Math.max(0, (this.dim || 0) - dt * 2.5);
    this.flame.intensity = (24 + 110 * life) * (0.9 + 0.1 * Math.sin(this.t * 11) + 0.08 * Math.sin(this.t * 23.7)) * (1 - this.dim * 0.4) * (this.finale ? 2.4 : 1);
    this.fuel = (this.fuel || 0) + dt * (10 + 34 * life) * [0.5, 0.8, 1][this.tier];
    while (this.fuel > 1) { this.fuel--; const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * 0.85; S.add({ kind: KIND.flame, pos: [Math.cos(a) * r, 3.45, Math.sin(a) * r], vel: [-Math.cos(a) * r * 0.5, 1.6 + Math.random() * 1.6 * (0.5 + life), -Math.sin(a) * r * 0.5], life: 0.5 + Math.random() * 0.75, size: [0.78 * (0.5 + life * 0.6), 0.2], color: ['#ffb040', '#ff3a06'], glow: 3.4, swirl: 1.6 }); }
    if (Math.random() < dt * 9 * (0.3 + life)) S.add({ kind: KIND.spark, pos: [(Math.random() - 0.5) * 1.4, 3.8, (Math.random() - 0.5) * 1.4], vel: [(Math.random() - 0.5) * 0.8, 1.6 + Math.random() * 2, (Math.random() - 0.5) * 0.8], life: 1.6 + Math.random() * 2, size: 0.013, stretch: 0.012, color: ['#ffc870', '#ff5a10'], glow: 10, swirl: 5, grav: -0.4 });
    if (Math.random() < dt * 2.6) S.add({ kind: KIND.smoke, pos: [0, 4.6, 0], vel: [0, 1.3, 0], life: 4, size: [0.5, 2.6], color: '#1b1918', alpha: [0.2, 0], drag: 0.2 });
    // ash in the air near the camera
    const c = this.stage.camera.position; if (Math.random() < dt * 14 * [0.3, 0.7, 1][this.tier]) S.add({ kind: KIND.flake, pos: [c.x + (Math.random() - 0.5) * 16, 0.5 + Math.random() * 5, c.z + (Math.random() - 0.5) * 16], vel: [0.35, -0.12, 0.15], life: 5, size: [0.011, 0.011], color: '#8a8178', glow: 0.7, spin: 2, swirl: 0.8 });
  }

  // ---------------------------------------------------------------- camera
  camera(dt, input) {
    const C = this.cam, h = this.game.hero, cam = this.stage.camera, f = this.locked;
    if (this.mode === 'title') { const a = 0.42 + Math.sin(this.t * 0.07) * 0.16, wide = cam.aspect > 1 ? 1.15 : 0; cam.position.set(this.vx + Math.sin(a) * 4.1, 1.28 + Math.sin(this.t * 0.11) * 0.08, this.vz + Math.cos(a) * 4.1); cam.lookAt(this.vx + Math.cos(a) * -wide, 1.52, this.vz + Math.sin(a) * wide); cam.fov = cam.aspect > 1 ? 36 : 52; cam.updateProjectionMatrix(); this.stage.focus.value = cam.position.distanceTo(V(this.vx, 1.5, this.vz)); this.stage.blur.value = 1.6; this.stage.followSun(V(0, 0, 0)); return; }
    C.yaw -= input.lookX; C.pitch = Math.min(0.95, Math.max(-0.38, C.pitch + input.lookY));
    if (f) { const want = Math.atan2(f.x - this.vx, f.z - this.vz); let d = (want - C.yaw) % 6.28318; if (d > Math.PI) d -= 6.28318; if (d < -Math.PI) d += 6.28318; C.yaw += Math.max(-3.6 * dt, Math.min(3.6 * dt, d * (1 - Math.exp(-dt * 5)))); C.pitch += (0.2 - C.pitch) * (1 - Math.exp(-dt * 3)); }
    const boss = this.game.foes.some((x) => FOES[x.type].boss && x.state !== 'dead'), want = boss ? 6.6 : f ? 5.2 : 4.7; C.dist += (want - C.dist) * (1 - Math.exp(-dt * 2.5));
    const side = 0.55, sx = Math.cos(C.yaw), sz = -Math.sin(C.yaw), fx = Math.sin(C.yaw), fz = Math.cos(C.yaw), cp = Math.cos(C.pitch), sp = Math.sin(C.pitch);
    const tx = this.vx - sx * side, tz = this.vz - sz * side, ty = 1.62 + (boss ? 0.35 : 0);
    // pull in when the lamp, a column or a plinth is in the way
    let dist = C.dist;
    const empty = (s) => s.r === 1.25 && !this.game.guardians[PLINTHS.findIndex(([x, z]) => x === s.x && z === s.z)];      // a bare plinth is too low to matter
    for (const s of this.place.solids) if (!empty(s)) for (let q = 0.5; q < dist; q += 0.12) { const px = tx - fx * cp * q, pz = tz - fz * cp * q, py = ty + sp * q; if (Math.hypot(px - s.x, pz - s.z) < s.r + 0.18 && py < (s.r > 3 ? 4.2 : 5)) { dist = Math.max(1.5, q); break; } }
    C.real = C.real == null ? dist : C.real + (dist - C.real) * (1 - Math.exp(-dt * (dist < C.real ? 26 : 4)));
    const goal = V(tx - fx * cp * C.real, Math.max(0.35, ty + sp * C.real + Math.max(0, 2.8 - C.real) * 0.42), tz - fz * cp * C.real); C.pos.lerp(goal, 1 - Math.exp(-dt * 20));
    for (const s of this.place.solids) { const ax = C.pos.x - s.x, az = C.pos.z - s.z, d = Math.hypot(ax, az); if (d < s.r + 0.12 && C.pos.y < 4.4) { const k = (s.r + 0.12) / (d || 1); C.pos.x = s.x + ax * k; C.pos.z = s.z + az * k; } }
    this.trauma = Math.min(1, Math.max(0, this.trauma - dt * 1.9)); const s = this.trauma ** 2 * (this.calmCamera ? 0.25 : 1), n = this.t * 31;
    cam.position.copy(C.pos); cam.lookAt(tx + fx * 6, ty - sp * 6 + (f && FOES[f.type].boss ? 0.7 : 0), tz + fz * 6);
    cam.position.x += Math.sin(n * 1.1) * s * 0.13; cam.position.y += Math.sin(n * 1.37 + 2) * s * 0.11; cam.rotation.z += Math.sin(n * 0.93 + 4) * s * 0.022;
    const fov = 50 + (h.speed > 5.6 ? 5 : 0) + (h.move === 'heavy' ? 3 : 0); C.fov += (fov - C.fov) * (1 - Math.exp(-dt * 5)); cam.fov = C.fov; cam.updateProjectionMatrix();
    this.stage.focus.value += (C.real + (f ? 1.2 : 1.6) - this.stage.focus.value) * (1 - Math.exp(-dt * 5)); this.stage.blur.value += (0.55 - this.stage.blur.value) * dt * 3;
    this.stage.followSun(V(this.vx + fx * 9, 0, this.vz + fz * 9));
  }

  /** A foe's place on screen, for the lock mark and the names. */
  toScreen(x, y, z) { const p = V(x, y, z).project(this.stage.camera); return p.z < 1 ? [(p.x + 1) / 2, (1 - p.y) / 2] : null; }
}

function iceMaterial() {
  const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.12, metalness: 0, flatShading: true });
  const c = attribute('color', 'vec3');
  m.colorNode = vec4(mix(vec3(0.10, 0.22, 0.30), vec3(0.62, 0.8, 0.88), smoothstep(0.2, 0.9, c.r)), 1);
  m.emissiveNode = vec3(0.10, 0.32, 0.5).mul(0.55);
  return m;
}
function hideMaterial() { const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.75 }); m.colorNode = vec4(vec3(0.36, 0.23, 0.14).mul(attribute('color', 'vec3').r.mul(0.8).add(0.2)), 1); return m; }
