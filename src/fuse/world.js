// Fuse: the 3D view of a round. It owns no rules: each frame it reads a Round (rules.js) and shows
// it, and it turns the round's events into effects (bursts, shake, falling blocks).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { W, H, WALL, CRATE, FLAME, STEP, FUSE } from './rules.js';
import { dangerMap } from './ai.js';
import { Particles, dotTexture, glowTexture } from '../shared/particles.js';
import { bake } from '../shared/proc/textures.js';
import { photoEnvironment, weather } from '../shared/proc/photo.js';
import { FX, Blasts, Decals, Flashes, SPRITE } from '../shared/proc/fx.js';
import {
  PALETTES, FUSELINGS, GEO, col, gx, gz, floorTextures, itemTexture, ITEM_LOOK,
  makeFuseling, skyMaterial, fuseEnvironment, capTexture,
} from './look.js';

const N = W * H;
const tmp = new THREE.Object3D();
const v3 = new THREE.Vector3();
const DROP_TIME = 0.32;

export class World {
  constructor(renderer, { tier = 2, preview = false } = {}) {
    this.renderer = renderer;
    this.preview = preview;
    this.tier = tier;
    if (!preview) renderer.shadowMap.enabled = tier >= 1;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
    this.round = null;
    this.human = -1;
    this.t = 0;
    this.shakeAmt = 0;
    this.mode = 'play';          // 'play' (fitted) or 'show' (slow orbit, title screens)
    this.orbit = 0;
    this.envs = {};
    this.mats = {};
    this.view = { w: 1, h: 1, touch: false };
    this.follow = false;         // close-up camera that follows the human (phones)
    this.zoomK = 0;              // 0: whole board, 1: close-up
    this.target = new THREE.Vector3();
    this.build();
  }

  // ---------------------------------------------------------------- one-time scene
  build() {
    const s = this.scene;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), skyMaterial(PALETTES.plaza));
    s.add(this.sky);

    this.hemi = new THREE.HemisphereLight(0xb8b0ff, 0x1a0b2e, 0.9);
    this.key = new THREE.DirectionalLight(0xfff4e6, 2.6);
    this.key.position.set(-6, 14, 7);
    this.key.castShadow = this.tier >= 1 && !this.preview;
    this.key.shadow.mapSize.set(this.tier >= 2 ? 2048 : 1024, this.tier >= 2 ? 2048 : 1024);
    const sc = this.key.shadow.camera;
    sc.left = -10; sc.right = 10; sc.top = 9; sc.bottom = -9; sc.near = 1; sc.far = 40;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.02;
    s.add(this.hemi, this.key);

    // the stage under the board, with a glowing rim
    this.base = new THREE.Mesh(new RoundedBoxGeometry(W + 0.6, 0.8, H + 0.6, 2, 0.08), new THREE.MeshStandardMaterial());
    this.base.position.y = -0.41;
    this.base.receiveShadow = true;
    s.add(this.base);
    this.rim = new THREE.Mesh(new RoundedBoxGeometry(W + 0.78, 0.12, H + 0.78, 2, 0.03), new THREE.MeshStandardMaterial({ metalness: 0.95, roughness: 0.34 }));
    weather(this.rim.material, { scale: 1.2, wear: 0.4, bare: '#d8d2c6', shine: 1, grime: 0.4, rough: 0.2 });
    this.rim.position.y = -0.62;
    s.add(this.rim);
    // the table it all stands on, going out of reach of the light
    this.table = new THREE.Mesh(new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial());
    const tuv = this.table.geometry.attributes.uv; for (let i = 0; i < tuv.count; i++) tuv.setXY(i, tuv.getX(i) * 9, tuv.getY(i) * 9);
    this.table.position.y = -0.82; this.table.receiveShadow = true; s.add(this.table);
    s.fog = new THREE.Fog(0x17110b, 22, 62);

    const fg = new THREE.PlaneGeometry(W, H);
    const fuv = fg.attributes.uv;
    for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) * W / 2, fuv.getY(i) * H / 2);   // one baked tile per cell
    this.floor = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ emissive: 0xffffff, emissiveIntensity: 0.05 }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    s.add(this.floor);

    // walls, their glowing caps, crates
    this.walls = new THREE.InstancedMesh(GEO.wall, new THREE.MeshStandardMaterial(), N);
    this.walls.castShadow = this.walls.receiveShadow = true;
    this.steel = new THREE.MeshStandardMaterial();
    this.plates = new THREE.InstancedMesh(GEO.plate, this.steel, N);
    this.plates.castShadow = true;
    this.caps = new THREE.InstancedMesh(GEO.cap, new THREE.MeshStandardMaterial({ alphaMap: capTexture(), transparent: true, depthWrite: false, metalness: 0.55, roughness: 0.42 }), N);   // enamel let into the plate
    this.caps.receiveShadow = true;
    this.crates = new THREE.InstancedMesh(GEO.crate, new THREE.MeshStandardMaterial(), N);
    weather(this.walls.material, { scale: 1.6, wear: 0.5, bare: '#c9c2b4', grime: 0.45, dirt: '#2a241c', dust: 0.4, bump: 0.006, grain: 26, rough: 0.12 });
    weather(this.steel, { scale: 2.4, wear: 0.8, bare: '#cfccc4', shine: 1, grime: 0.6, dirt: '#4a2714', rough: 0.22, bump: 0.003 });
    weather(this.crates.material, { scale: 2.1, wear: 0.7, bare: '#c9a06c', grime: 0.5, dirt: '#2b1a0e', dust: 0.35, bump: 0.005, grain: 34, rough: 0.12 });
    weather(this.floor.material, { scale: 0.7, grime: 0.5, dirt: '#1f1a15', dust: 0.3, rough: 0.2, bump: 0.003 });
    this.crates.castShadow = this.crates.receiveShadow = true;
    this.crateFrames = new THREE.InstancedMesh(GEO.crateFrame, this.steel, N);
    this.crateFrames.castShadow = true;
    for (const m of [this.walls, this.plates, this.caps, this.crates, this.crateFrames]) { m.count = 0; m.frustumCulled = false; s.add(m); }

    // flames: an outer glow and a hot core per burning cell
    const flameMat = (c, o) => new THREE.MeshBasicMaterial({ color: col(c).multiplyScalar(o), transparent: true, opacity: 0.15, blending: THREE.AdditiveBlending, depthWrite: false });
    this.flames = new THREE.InstancedMesh(GEO.flame, flameMat('#ff4a12', 1.7), N);
    this.cores = new THREE.InstancedMesh(GEO.flame, flameMat('#ffc45c', 1.9), N);
    for (const m of [this.flames, this.cores]) { m.count = 0; m.frustumCulled = false; s.add(m); }

    // sudden-death warning marks
    this.marks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      color: col('#ff2a4a').multiplyScalar(2), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, map: markTexture(),
    }), 24);
    this.marks.count = 0;
    this.marks.frustumCulled = false;
    s.add(this.marks);

    // bombs (pooled), items (pooled per kind), players
    this.bombMeshes = new Map();
    this.bombPool = [];
    this.bombBody = new THREE.MeshPhysicalMaterial({ color: '#2b2a2c', roughness: 0.5, metalness: 0.75, clearcoat: 0.15, clearcoatRoughness: 0.4 });      // sand-cast iron
    weather(this.bombBody, { scale: 5, wear: 0.3, grime: 0.5, dirt: '#4a2413', bump: 0.012, grain: 30, rough: 0.2, rim: 0.3 });
    this.bandMats = FUSELINGS.map((f) => weather(new THREE.MeshStandardMaterial({ color: f.color, roughness: 0.4, emissive: col(f.color), emissiveIntensity: 0.35 }), { scale: 6, rough: 0.15 }));
    this.sparkMat = new THREE.SpriteMaterial({ map: dotTexture(), color: col('#ffd27a').multiplyScalar(3), blending: THREE.AdditiveBlending, depthWrite: false });
    this.itemTex = Object.fromEntries(Object.keys(ITEM_LOOK).map((k) => [k, itemTexture(k)]));
    this.itemMeshes = new Array(N).fill(null);
    this.itemPool = {};
    this.players = [];

    // "you": a thick ring drawn over everything (so a crate edge never hides it) and an arrow overhead
    this.youRing = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.56, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    this.youRing.position.y = 0.02;
    this.youRing.renderOrder = 10;
    this.youArrow = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.32, 3).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xffffff }));

    // blast preview: the squares a lit bomb will burn, brighter as its fuse runs down (chains included)
    this.danger = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, map: dangerTexture(),
    }), N);
    this.danger.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    this.danger.count = 0;
    this.danger.frustumCulled = false;
    s.add(this.danger);
    s.add(this.youRing, this.youArrow);

    this.particles = new Particles(this.tier >= 2 ? 900 : this.tier === 1 ? 600 : 360);
    s.add(this.particles.points);
    // explosion kit: additive fire and sparks, alpha smoke and debris, fireballs, rings, scorch, flash lights
    this.fxAdd = new FX(this.tier >= 2 ? 2400 : this.tier === 1 ? 1400 : 700, { blending: 'add' });
    this.fxAlpha = new FX(this.tier >= 2 ? 1200 : 600, { blending: 'alpha' });
    s.add(this.fxAdd.mesh, this.fxAlpha.mesh);
    this.blasts = new Blasts(s, { rings: 16, balls: 12 });
    this.decals = new Decals(s, 96);
    s.add(this.decals.mesh);
    this.flashes = new Flashes(s, this.preview ? 0 : this.tier >= 2 ? 4 : this.tier === 1 ? 2 : 0);
    this.drops = [];
    this.debris = [];
  }

  // ---------------------------------------------------------------- per round
  /** Show a new round. human: the index of the person's bot (-1 for a demo). */
  load(round, human = -1) {
    this.round = round;
    this.human = human;
    this.t = 0;
    this.drops.length = 0;
    const pal = PALETTES[round.arena.id] || PALETTES.plaza;
    if (this.pal !== pal) this.setPalette(pal);
    for (const m of this.bombMeshes.values()) this.freeBomb(m);
    this.bombMeshes.clear();
    for (let k = 0; k < N; k++) if (this.itemMeshes[k]) this.freeItem(k);
    for (const p of this.players) this.scene.remove(p);
    this.players = round.players.map((p, i) => {
      const f = makeFuseling(this.lookOf(i), this.envs[round.arena.id]);
      f.userData.spawn = 0;
      f.userData.angle = 0;
      f.userData.walk = 0;
      f.userData.dead = 0;
      this.scene.add(f);
      return f;
    });
    this.youRing.material.color.set(this.human >= 0 ? col(this.lookOf(this.human).color).multiplyScalar(2) : 0x000000);
    this.youRing.visible = this.youArrow.visible = this.human >= 0;
    if (this.human >= 0) this.youArrow.material.color.copy(col(this.lookOf(this.human).color).multiplyScalar(1.6));
    this.particles.clear();
    this.fxAdd.clear(); this.fxAlpha.clear(); this.blasts.clear(); this.decals.clear();
    this.syncBlocks();
  }

  /** A player's colours: players carry a `look` (0-3), the Fuseling they play as. */
  lookOf(i) { const p = this.round.players[i]; return FUSELINGS[(p.look ?? i) % 4]; }

  setPalette(pal) {
    this.pal = pal;
    const id = Object.keys(PALETTES).find((k) => PALETTES[k] === pal);
    if (!this.envs[id]) this.envs[id] = fuseEnvironment(this.renderer, pal);
    const env = this.envs[id];
    if (!this.mats[id]) {
      const R = this.renderer, c = (h) => '#' + col(h).getHexString();
      const mix = (a, b, k) => '#' + col(a).lerp(col(b), k).getHexString();
      const floor = floorTextures(pal);
      floor.emissive.repeat.set(2 / W, 2 / H);
      this.mats[id] = {
        floor,
        tiles: bake(R, 'tiles', { a: mix(pal.floor2, '#8a8496', 0.45), b: mix(pal.floor, '#4a4656', 0.45), c: c(mix(pal.floor, '#000000', 0.5)), d: mix(pal.line, '#202020', 0.7), p: [2, 2, 0.02, 0], seed: 3 }),
        stone: bake(R, 'stone', { a: mix(pal.wall, '#9a94a8', 0.4), b: mix(pal.wall, '#5a5466', 0.4), c: mix(pal.wall, '#000000', 0.6), d: mix(pal.cap, '#303030', 0.75), p: [2, 3, 0.012, 0], seed: 7 }),
        wood: bake(R, 'planks', { a: '#9a6a3e', b: '#6a4224', c: '#2a1a10', p: [1, 4, 0.012, 0], seed: 5 }),
        steel: bake(R, 'metal', { a: mix(pal.wall, '#3a3a44', 0.6), b: '#b8bcc8', c: '#6a3a22', p: [0.5, 0.9, 0.7, 0.35], seed: 2 }),
        table: bake(R, id === 'plaza' || id === 'orbit' ? 'planks' : 'concrete', { a: mix(pal.ground, '#8a6a4c', 0.25), b: pal.ground, c: mix(pal.ground, '#000000', 0.6), p: id === 'plaza' || id === 'orbit' ? [1, 5, 0.006, 0] : [4, 4, 0.01, 0], seed: 9 }),
        base: bake(R, 'concrete', { a: mix(pal.floor, '#3a3842', 0.5), b: mix(pal.floor, '#1a1a20', 0.5), seed: 6 }),
      };
    }
    const m = this.mats[id];
    this.sky.material.dispose();
    this.sky.material = skyMaterial(pal);
    const apply = (mat, set, extra = {}) => { Object.assign(mat, set.params({ envMap: env, ...extra })); mat.needsUpdate = true; };
    apply(this.floor.material, m.tiles, { emissiveMap: m.floor.emissive, emissive: new THREE.Color(0xffffff), envMapIntensity: 0.6 });
    apply(this.walls.material, m.stone, { envMapIntensity: 0.5 });
    apply(this.crates.material, m.wood, { envMapIntensity: 0.8 });
    apply(this.steel, m.steel, { envMapIntensity: 1.2 });
    apply(this.base.material, m.base, { envMapIntensity: 0.6 }); apply(this.table.material, m.table, { envMapIntensity: 0.5 });
    this.bombBody.envMap = env; this.bombBody.envMapIntensity = 1.2; this.bombBody.needsUpdate = true;
    this.rim.material.color.copy(col(pal.rim)); this.rim.material.envMap = this.caps.material.envMap = env; this.rim.material.needsUpdate = this.caps.material.needsUpdate = true;
    this.scene.fog.color.set(pal.sky[1]).lerp(col(pal.ground), 0.35); this.key.color.set(pal.sun);
    this.hemi.color.copy(col(pal.sky[0])).lerp(new THREE.Color(0xffffff), 0.5);
    this.hemi.groundColor.set(pal.ground);
    this.photograph(id, pal);
  }

  /** Once its picture is here, light the place with the real room it stands in. */
  photograph(id, pal) {
    if (this.preview || this.lit?.has(id)) return; (this.lit ||= new Set()).add(id); const old = this.envs[id];
    photoEnvironment(this.renderer, pal.light.from, { gain: pal.light.gain, panels: [{ color: pal.sun, pos: [-5, 9, 6], size: [5, 5], power: 3 }] }).then((env) => {
      this.envs[id] = env; this.scene.traverse((o) => { for (const m of [o.material].flat()) if (m?.envMap === old) m.envMap = env; }); if (this.bombBody.envMap === old) this.bombBody.envMap = env; old.dispose?.();
    }).catch((err) => { this.lit.delete(id); console.warn('light:', err); });                  // it stays as it was, lit by the painted sky
  }

  /** Walls, caps and crates from the grid (and blocks still falling). */
  syncBlocks() {
    const r = this.round;
    let w = 0, c = 0, cap = 0;
    const capEdge = col(this.pal.line).multiplyScalar(0.8), capIn = col(this.pal.cap), capDrop = col('#d3202c');
    const falling = new Map(this.drops.map((d) => [d.y * W + d.x, d]));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const k = y * W + x, g = r.grid[k];
        if (g === WALL) {
          const d = falling.get(k);
          const f = d ? Math.min(1, d.t / DROP_TIME) : 1;
          const yy = 0.5 + (1 - f * f) * 9;
          tmp.position.set(gx(x), yy, gz(y)); tmp.scale.set(1, 1, 1); tmp.rotation.set(0, 0, 0); tmp.updateMatrix();
          this.walls.setMatrixAt(w, tmp.matrix);
          tmp.position.y = yy + 0.5; tmp.updateMatrix();
          this.plates.setMatrixAt(w++, tmp.matrix);
          tmp.position.y = yy + 0.535; tmp.updateMatrix();
          this.caps.setMatrixAt(cap, tmp.matrix);
          const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
          this.caps.setColorAt(cap++, d || r.dropped?.has(k) ? capDrop : edge ? capEdge : capIn);
        } else if (g === CRATE) {
          tmp.position.set(gx(x), 0.43, gz(y)); tmp.scale.set(1, 1, 1); tmp.rotation.set(0, 0, 0); tmp.updateMatrix();
          this.crates.setMatrixAt(c, tmp.matrix);
          this.crateFrames.setMatrixAt(c++, tmp.matrix);
        }
      }
    }
    this.walls.count = this.plates.count = w; this.caps.count = cap; this.crates.count = this.crateFrames.count = c;
    for (const mm of [this.walls, this.plates, this.caps, this.crates, this.crateFrames]) mm.instanceMatrix.needsUpdate = true;
    if (this.caps.instanceColor) this.caps.instanceColor.needsUpdate = true;
  }

  // ---------------------------------------------------------------- events -> effects
  events(evs) {
    const r = this.round;
    let blocks = false;
    for (const e of evs) {
      switch (e.type) {
        case 'explode': {
          const owner = this.lookOf(e.bomb.owner);
          const cx = gx(e.bomb.cx), cz = gz(e.bomb.cy);
          this.blasts.fireball({ x: cx, y: 0.45, z: cz }, { size: 0.95, dur: 0.75 });
          this.blasts.ring({ x: cx, y: 0.06, z: cz }, { color: '#ffb35a', size: 3.2, dur: 0.45, width: 0.1, flat: true });
          this.flashes.flash({ x: cx, y: 1.2, z: cz }, '#ff9a4a', { intensity: 26, range: 7, dur: 0.3 });
          this.fxAdd.burst({ x: cx, y: 0.45, z: cz }, 26, { speed: [3, 9], up: 0.6, life: 0.5, size: [0.12, 0.02], color: ['#fff2c0', '#ff7a1c'], glow: 2.4, frame: SPRITE.spark, stretch: 0.05, grav: 9, drag: 1.5 });
          for (const [x, y] of e.cells) {
            const px = gx(x), pz = gz(y), d = Math.hypot(px - cx, pz - cz);
            this.fxAdd.spawn({ pos: [px, 0.35, pz], vel: [(px - cx) * 1.2, 1.6, (pz - cz) * 1.2], life: 0.45 + Math.random() * 0.2, size: [0.9, 0.3], color: ['#fff0b0', owner.color], glow: 2.2, alpha: [1, 0], frame: SPRITE.flame, fadeIn: Math.min(0.4, d * 0.04) });
            this.fxAlpha.spawn({ pos: [px, 0.5, pz], vel: [(Math.random() - 0.5) * 0.6, 1.3 + Math.random() * 0.6, (Math.random() - 0.5) * 0.6], life: 1.4 + Math.random() * 0.8, size: [0.45, 1.3], color: ['#3a3236', '#18161a'], alpha: [0.55, 0], frame: SPRITE.smoke, drag: 1.2, fadeIn: 0.25, spin: (Math.random() - 0.5) * 1.5 });
            this.decals.add({ x: px, y: 0.012, z: pz }, 0.95 + Math.random() * 0.2, 9);
          }
          this.shake(0.22);
          blocks = true;
          break;
        }
        case 'crate': {
          const px = gx(e.x), pz = gz(e.y);
          this.fxAlpha.burst({ x: px, y: 0.45, z: pz }, 14, { speed: [2, 5], up: 1.2, life: 1.2, size: [0.12, 0.08], color: ['#8a5a32', '#5a3a1e'], alpha: [1, 1], frame: SPRITE.chunk, grav: 14, floor: 0.04, bounce: 0.35, spin: 12 });
          this.fxAlpha.burst({ x: px, y: 0.4, z: pz }, 6, { speed: [0.4, 1.2], up: 0.8, life: 1.1, size: [0.4, 1.0], color: ['#7a6656', '#4a3e36'], alpha: [0.5, 0], frame: SPRITE.smoke, drag: 1.4 });
          this.fxAdd.burst({ x: px, y: 0.45, z: pz }, 8, { speed: [2, 4], up: 0.8, life: 0.5, size: [0.1, 0.02], color: [this.pal.seam, '#ffffff'], glow: 2, frame: SPRITE.spark, stretch: 0.04, grav: 8 });
          blocks = true;
          break;
        }
        case 'drop':
          if (!r.dropped) r.dropped = new Set();
          r.dropped.add(e.y * W + e.x);
          this.drops.push({ x: e.x, y: e.y, t: 0 });
          blocks = true;
          break;
        case 'pickup':
          this.particles.ring(gx(e.x), 0.4, gz(e.y), 18, ITEM_LOOK[e.item].color);
          break;
        case 'burnItem':
          this.particles.burst(gx(e.x), 0.4, gz(e.y), 10, [ITEM_LOOK[e.item].color], 3, 0.6);
          break;
        case 'shield':
          this.particles.ring(gx(r.players[e.player].x), 0.45, gz(r.players[e.player].y), 24, '#29e7ff');
          break;
        case 'death': {
          const p = r.players[e.player];
          this.particles.burst(gx(p.x), 0.5, gz(p.y), 30, [this.lookOf(e.player).color, '#ffffff'], 5.5, 1, 6);
          this.blasts.ring({ x: gx(p.x), y: 0.5, z: gz(p.y) }, { color: this.lookOf(e.player).color, size: 2.2, dur: 0.5, width: 0.14 });
          this.fxAlpha.burst({ x: gx(p.x), y: 0.45, z: gz(p.y) }, 10, { speed: [2, 4.5], up: 1.4, life: 1.3, size: [0.09, 0.06], color: ['#2a2438', '#d8dbe6'], alpha: [1, 1], frame: SPRITE.chunk, grav: 13, floor: 0.04, bounce: 0.4, spin: 14 });
          this.shake(0.3);
          break;
        }
        case 'kick':
          this.particles.burst(gx(e.bomb.x), 0.2, gz(e.bomb.y), 6, ['#ffd23d'], 2.5, 0.35);
          break;
      }
    }
    if (blocks) this.syncBlocks();
  }

  shake(a) { this.shakeAmt = Math.min(0.5, this.shakeAmt + a); }

  // ---------------------------------------------------------------- frame
  update(dt) {
    const r = this.round;
    if (!r) return;
    this.t += dt;
    const t = this.t;

    // falling blocks
    if (this.drops.length) {
      for (const d of this.drops) {
        const before = d.t;
        d.t += dt;
        if (before < DROP_TIME && d.t >= DROP_TIME) {
          this.particles.burst(gx(d.x), 0.05, gz(d.y), 8, ['#ff8aa0', '#ffffff'], 2.5, 0.45, 2); this.shake(0.05);
          this.fxAlpha.burst({ x: gx(d.x), y: 0.1, z: gz(d.y) }, 8, { speed: [1.2, 2.4], up: 0.15, cone: 0.2, life: 0.9, size: [0.3, 0.8], color: ['#8a8090', '#5a5260'], alpha: [0.5, 0], frame: SPRITE.smoke, drag: 2.5 });
        }
      }
      this.syncBlocks();
      this.drops = this.drops.filter((d) => d.t < DROP_TIME + 0.05);
    }

    // flames
    let f = 0;
    for (let k = 0; k < N; k++) {
      const left = r.flames[k];
      if (left <= 0) continue;
      const life = 1 - left / FLAME;                         // 0 at the blast, 1 when it dies
      const grow = Math.min(1, life * 6), fade = Math.min(1, (left / FLAME) * 2.2);
      const s = Math.max(0.05, grow * fade);
      const x = k % W, y = (k / W) | 0;
      const wob = 1 + Math.sin(t * 40 + k) * 0.05;
      tmp.position.set(gx(x), 0.3 * s + 0.02, gz(y));
      tmp.rotation.set(0, 0, 0);
      tmp.scale.set(0.98 * s * wob, s * 1.15, 0.98 * s * wob);
      tmp.updateMatrix();
      this.flames.setMatrixAt(f, tmp.matrix);
      tmp.scale.set(0.5 * s, s * 0.7, 0.5 * s);
      tmp.updateMatrix();
      this.cores.setMatrixAt(f++, tmp.matrix);
      for (let e = dt * (this.tier >= 2 ? 40 : this.tier === 1 ? 22 : 10) * s; e > 0; e--) if (Math.random() < e) {
        this.fxAdd.spawn({ pos: [gx(x) + (Math.random() - 0.5) * 0.5, 0.15, gz(y) + (Math.random() - 0.5) * 0.5], vel: [0, 1.6 + Math.random(), 0], life: 0.35 + Math.random() * 0.25, size: [0.7, 0.2], color: ['#ffe08a', '#ff3a0a'], glow: 2, frame: SPRITE.flame, alpha: [0.95, 0], spin: (Math.random() - 0.5) * 3 });
      }
    }
    this.flames.count = this.cores.count = f;
    this.flames.instanceMatrix.needsUpdate = this.cores.instanceMatrix.needsUpdate = true;

    // sudden-death warnings
    let m = 0;
    for (const [x, y, when] of r.suddenPlan(24)) {
      if (when > 2.2 || r.grid[y * W + x] === WALL) continue;
      const pulse = 0.75 + Math.sin(t * 16) * 0.25;
      tmp.position.set(gx(x), 0.015, gz(y)); tmp.rotation.set(0, 0, 0);
      tmp.scale.setScalar((1 - when / 2.2) * 0.5 + 0.5 * pulse);
      tmp.updateMatrix();
      this.marks.setMatrixAt(m++, tmp.matrix);
    }
    this.marks.count = m;
    this.marks.instanceMatrix.needsUpdate = true;

    // blast preview
    let dn = 0;
    if (r.bombs.length) {
      const d = dangerMap(r);
      const c = new THREE.Color();
      for (let k = 0; k < N; k++) {
        const when = d.start[k];
        if (when === Infinity || r.flames[k] > 0 || r.grid[k] === WALL) continue;
        const near = Math.max(0, 1 - when / FUSE);                  // 0 when just lit, 1 when about to go
        const flash = near > 0.6 ? 0.75 + Math.sin(t * 22) * 0.25 : 1;
        const a = (0.16 + near * 0.6) * flash;
        tmp.position.set(gx(k % W), 0.012, gz(Math.floor(k / W))); tmp.rotation.set(0, 0, 0); tmp.scale.setScalar(1);
        tmp.updateMatrix();
        this.danger.setMatrixAt(dn, tmp.matrix);
        this.danger.setColorAt(dn++, c.setRGB(1.25 * a, 0.16 * a, 0.05 * a));
      }
    }
    this.danger.count = dn;
    if (dn) { this.danger.instanceMatrix.needsUpdate = true; this.danger.instanceColor.needsUpdate = true; }

    this.updateBombs(dt);
    this.updateItems(dt);
    this.updatePlayers(dt);
    this.particles.update(dt);
    this.fxAdd.update(dt); this.fxAlpha.update(dt);
    this.blasts.update(dt); this.decals.update(dt); this.flashes.update(dt);
    this.updateCamera(dt);
  }

  updateBombs(dt) {
    const r = this.round, seen = new Set();
    for (const b of r.bombs) {
      seen.add(b.id);
      let g = this.bombMeshes.get(b.id);
      if (!g) {
        g = this.bombPool.pop() || this.makeBomb();
        g.userData.band.material = this.bandMats[this.round.players[b.owner].look ?? b.owner % 4];
        g.userData.age = 0;
        g.userData.roll = 0;
        g.visible = true;
        this.scene.add(g);
        this.bombMeshes.set(b.id, g);
      }
      const u = g.userData;
      u.age += dt;
      const rate = 3 + (1 - Math.max(0, b.t) / 2.4) * 14;
      u.phase = (u.phase || 0) + dt * rate;
      const pop = Math.min(1, u.age / 0.12);
      const s = (0.6 + 0.4 * easeOutBack(pop)) * (1 + Math.sin(u.phase) * 0.07);
      g.position.set(gx(b.x), 0.34 * s, gz(b.y));
      g.scale.setScalar(s);
      if (b.vx || b.vy) { u.roll += dt * 9 / 0.34; u.body.rotation.set(b.vy * u.roll, 0, -b.vx * u.roll); }
      u.spark.scale.setScalar(0.22 + Math.random() * 0.14);
      if (Math.random() < dt * 30) {
        u.spark.getWorldPosition(v3);
        this.fxAdd.spawn({ pos: v3, vel: [(Math.random() - 0.5) * 2, 1 + Math.random() * 1.5, (Math.random() - 0.5) * 2], life: 0.3, size: [0.06, 0.01], color: ['#fff2b0', '#ff8a2a'], glow: 2.5, frame: SPRITE.spark, grav: 6, stretch: 0.03 });
      }
      u.spark.material.rotation = Math.random() * 6;
      u.band.scale.setScalar(1 + Math.max(0, Math.sin(u.phase)) * 0.06);
    }
    for (const [id, g] of this.bombMeshes) if (!seen.has(id)) { this.freeBomb(g); this.bombMeshes.delete(id); }
  }

  makeBomb() {
    const g = new THREE.Group();
    const body = new THREE.Group();
    const ball = new THREE.Mesh(GEO.bomb, this.bombBody);
    ball.castShadow = true;
    const band = new THREE.Mesh(GEO.band, this.bandMats[0]);
    const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.1, 12), new THREE.MeshStandardMaterial({ color: '#c8c0e0', metalness: 0.8, roughness: 0.3 }));
    stud.position.y = 0.34;
    body.add(ball, band, stud);
    const fuse = new THREE.Mesh(GEO.rope, this.ropeMat || (this.ropeMat = new THREE.MeshStandardMaterial({ color: '#8a7656', roughness: 0.9 })));
    const spark = new THREE.Sprite(this.sparkMat.clone());
    spark.position.set(0.19, 0.45, 0);
    g.add(body, fuse, spark);
    g.userData = { body, band, spark };
    return g;
  }

  /** Put one of every lazily made thing in the scene, so compileAsync covers its shaders. */
  prewarm() {
    this.warm = [this.makeBomb(), ...Object.keys(ITEM_LOOK).map((k) => this.makeItem(k))];
    this.warm.forEach((g, i) => { g.position.set(gx(2 + i), -3, gz(2)); this.scene.add(g); });
    this.flames.count = this.cores.count = 1;
    this.marks.count = 1;
    this.blasts.group.children.forEach((m) => { m.visible = true; });
  }

  endPrewarm() {
    for (const g of this.warm) {
      this.scene.remove(g);
      if (g.userData.kind) (this.itemPool[g.userData.kind] ||= []).push(g); else this.bombPool.push(g);
    }
    this.warm = null;
    this.blasts.group.children.forEach((m) => { m.visible = false; });
  }

  freeBomb(g) { this.scene.remove(g); this.bombPool.push(g); }

  updateItems() {
    const r = this.round;
    for (let k = 0; k < N; k++) {
      const it = r.items[k];
      const have = this.itemMeshes[k];
      if (have && (!it || have.userData.kind !== it)) this.freeItem(k);
      if (it && !this.itemMeshes[k] && r.itemSafe[k] <= FLAME * 0.5) {
        const pool = this.itemPool[it] || (this.itemPool[it] = []);
        const g = pool.pop() || this.makeItem(it);
        g.userData.age = 0;
        g.position.set(gx(k % W), 0, gz((k / W) | 0));
        this.scene.add(g);
        this.itemMeshes[k] = g;
      }
      const g = this.itemMeshes[k];
      if (g) {
        g.userData.age += 1 / 60;
        const a = Math.min(1, g.userData.age / 0.25);
        g.scale.setScalar(easeOutBack(a));
        g.position.y = 0.2 + Math.sin(this.t * 3 + k) * 0.05;
      }
    }
  }

  makeItem(kind) {
    const g = new THREE.Group();
    const c = col(ITEM_LOOK[kind].color);
    const base = new THREE.Mesh(GEO.tile, new THREE.MeshStandardMaterial({ color: '#120826', emissive: c, emissiveIntensity: 0.9, roughness: 0.4 }));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), new THREE.MeshBasicMaterial({ map: this.itemTex[kind], transparent: true, color: new THREE.Color(1.5, 1.5, 1.5) }));
    face.rotation.x = -Math.PI / 2 + 0.55;
    face.position.y = 0.16;
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(0.9), map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.position.y = -0.17;
    g.add(base, face, glow);
    g.userData = { kind };
    return g;
  }

  freeItem(k) {
    const g = this.itemMeshes[k];
    this.scene.remove(g);
    this.itemPool[g.userData.kind].push(g);
    this.itemMeshes[k] = null;
  }

  updatePlayers(dt) {
    const r = this.round;
    r.players.forEach((p, i) => {
      const g = this.players[i], u = g.userData;
      u.spawn += dt;
      const sp = Math.min(1, u.spawn / 0.5);
      if (p.alive) {
        g.visible = !(p.invuln > 0 && Math.floor(this.t * 14) % 2 === 0);
        g.position.set(gx(p.x), (1 - easeOutBounce(sp)) * 5, gz(p.y));
        const want = Math.atan2(p.face[0], p.face[1]);
        let d = want - u.angle;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        u.angle += d * Math.min(1, dt * 16);
        g.rotation.set(0, u.angle, 0);
        if (p.moving) u.walk += dt * (10 + p.speed * 1.6);
        const bob = p.moving ? Math.abs(Math.sin(u.walk)) : 0;
        u.rig.position.y = bob * 0.07 + Math.sin(this.t * 2.6 + i) * 0.012;
        u.rig.rotation.x = p.moving ? 0.1 : 0;
        u.feet[0].position.z = 0.02 + (p.moving ? Math.sin(u.walk) * 0.1 : 0);
        u.feet[1].position.z = 0.02 - (p.moving ? Math.sin(u.walk) * 0.1 : 0);
        u.bubble.visible = p.shield > 0 || p.invuln > 0;
        u.bubble.scale.setScalar(1 + Math.sin(this.t * 6) * 0.04);
        u.tip.scale.setScalar(1 + Math.sin(this.t * 8 + i) * 0.2);
        // hands swing with the walk, eyes blink now and then, the body squashes on each step
        u.hands[0].position.z = 0.02 - (p.moving ? Math.sin(u.walk) * 0.09 : 0);
        u.hands[1].position.z = 0.02 + (p.moving ? Math.sin(u.walk) * 0.09 : 0);
        u.hands[0].position.y = u.hands[1].position.y = 0.28 + Math.sin(this.t * 2.6 + i) * 0.01;
        const blink = (this.t + i * 1.7) % 3.6 < 0.12 ? 0.15 : 1;
        u.eyes.scale.y += (blink - u.eyes.scale.y) * Math.min(1, dt * 30);
        const sq = p.moving ? 1 - bob * 0.06 : 1;
        u.rig.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
        g.scale.setScalar(1.22);
      } else {
        u.dead += dt;
        const k = Math.min(1, u.dead / 0.9);
        g.visible = k < 1;
        g.position.y = Math.sin(k * Math.PI) * 1.4;
        g.rotation.y = u.angle + k * 12;
        g.scale.setScalar(Math.max(0.01, 1.22 * (1 - k * k)));
        u.bubble.visible = false;
      }
    });
    if (this.human >= 0) {
      const p = r.players[this.human], g = this.players[this.human];
      const show = p.alive;
      this.youRing.visible = show;
      this.youArrow.visible = show && (this.t < 4 || this.mode !== 'play' || this.follow);
      this.youRing.position.set(g.position.x, 0.02, g.position.z);
      this.youRing.scale.setScalar(1 + Math.sin(this.t * 5) * 0.06);
      this.youArrow.position.set(g.position.x, 1.35 + Math.sin(this.t * 6) * 0.1, g.position.z);
      this.youArrow.rotation.y = this.t * 2;
    }
  }

  // ---------------------------------------------------------------- minimap
  /** Draw the whole board, small: walls, crates, bombs, items and every player (for the close-up view). */
  drawMinimap(ctx, cell) {
    const r = this.round;
    if (!r) return;
    const css = (c) => '#' + col(c).getHexString();
    ctx.clearRect(0, 0, W * cell, H * cell);
    ctx.fillStyle = 'rgba(10, 6, 30, .75)';
    ctx.fillRect(0, 0, W * cell, H * cell);
    for (let k = 0; k < N; k++) {
      const g = r.grid[k], x = (k % W) * cell, y = Math.floor(k / W) * cell;
      if (r.flames[k] > 0) { ctx.fillStyle = '#ff7a2a'; ctx.fillRect(x, y, cell, cell); }
      else if (g === WALL) { ctx.fillStyle = 'rgba(120, 200, 230, .55)'; ctx.fillRect(x, y, cell, cell); }
      else if (g === CRATE) { ctx.fillStyle = 'rgba(214, 160, 90, .8)'; ctx.fillRect(x + 0.5, y + 0.5, cell - 1, cell - 1); }
      else if (r.items[k]) { ctx.fillStyle = css(ITEM_LOOK[r.items[k]].color); ctx.fillRect(x + cell * 0.3, y + cell * 0.3, cell * 0.4, cell * 0.4); }
    }
    for (const b of r.bombs) {
      ctx.fillStyle = b.t < 0.8 && Math.floor(this.t * 10) % 2 ? '#ffffff' : '#ff3a5a';
      ctx.beginPath(); ctx.arc((b.x + 0.5) * cell, (b.y + 0.5) * cell, cell * 0.38, 0, Math.PI * 2); ctx.fill();
    }
    r.players.forEach((p, i) => {
      if (!p.alive) return;
      const x = (p.x + 0.5) * cell, y = (p.y + 0.5) * cell;
      ctx.fillStyle = css(this.lookOf(i).color);
      ctx.beginPath(); ctx.arc(x, y, cell * (i === this.human ? 0.62 : 0.48), 0, Math.PI * 2); ctx.fill();
      if (i === this.human) { ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, cell * 0.2); ctx.stroke(); }
    });
  }

  // ---------------------------------------------------------------- camera
  resize(w, h, touch = false) {
    this.view = { w, h, touch };
    this.camera.aspect = w / h;
    this.fit();
  }

  /** Close-up camera (phones): frame about 9 squares around the human player during play. */
  setFollow(on) { this.follow = !!on; }

  /** Frame the whole board in the space the HUD and touch controls leave free, and work out the close-up. */
  fit() {
    const { w, h, touch } = this.view;
    const cam = this.camera;
    const portrait = h > w * 1.05;
    cam.fov = portrait ? 24 : 27;
    // free window, in pixels: top HUD, bottom controls (portrait touch), sides (landscape touch)
    let top = portrait ? (touch ? 118 : 92) : 64;
    let bottom = portrait ? (touch ? Math.min(264, Math.max(236, h * 0.28)) : 28) : 28;   // D-pad, Bomb and the map above it
    // sideways: the D-pad and the Bomb button take the two sides (with the notch)
    let side = !portrait && touch ? Math.min(250, w * 0.29) : 12;
    if (this.preview) { top = bottom = h * 0.06; side = w * 0.05; }   // gallery portal: no HUD
    const win = { x0: side, x1: w - side, y0: top, y1: h - bottom };
    this.win = win;
    const availW = ((win.x1 - win.x0) / w) * 2, availH = ((win.y1 - win.y0) / h) * 2;
    const wantX = ((win.x0 + win.x1) / 2 / w) * 2 - 1, wantY = 1 - ((win.y0 + win.y1) / 2 / h) * 2;
    // fit a box (half sizes hx, hz, centred on the origin) into the window; `only` limits the test to one axis
    const solve = (elev, hx, hz, only) => {
      this.elev = elev;
      this.lens = [0, 0];
      const corners = [];
      for (const x of [-hx, hx]) for (const z of [-hz, hz]) for (const y of [0, 1]) corners.push(new THREE.Vector3(x, y, z));
      const bounds = (dist) => {
        this.placeCam(dist, 0);
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
        for (const c of corners) {
          v3.copy(c).project(cam);
          x0 = Math.min(x0, v3.x); x1 = Math.max(x1, v3.x); y0 = Math.min(y0, v3.y); y1 = Math.max(y1, v3.y);
        }
        return { x0, x1, y0, y1 };
      };
      let lo = 3, hi = 120;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2, b = bounds(mid);
        const okX = b.x1 - b.x0 <= availW, okY = b.y1 - b.y0 <= availH;
        if (only === 'x' ? okX : only === 'y' ? okY : okX && okY) hi = mid; else lo = mid;
      }
      const b = bounds(hi);
      // shift the image so the box's centre lands on the free window's centre
      return { elev, dist: hi, lens: [wantX - (b.x0 + b.x1) / 2, wantY - (b.y0 + b.y1) / 2] };
    };
    this.whole = solve(portrait ? 1.08 : 0.98, W / 2, H / 2);
    this.close = null;
    if (touch && !this.preview) {
      // about 9 squares across upright, 7 rows tall sideways; a steeper look so crates hide less
      const c = portrait ? solve(1.22, 4.6, 1, 'x') : solve(1.15, 1, 3.6, 'y');
      // what the close-up shows on the floor, relative to its target, to keep it inside the walls
      this.elev = c.elev; this.lens = c.lens; this.placeCam(c.dist, 0); this.applyLens(); cam.updateMatrixWorld();
      const ray = new THREE.Ray(), hit = new THREE.Vector3(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const nx of [win.x0 / w * 2 - 1, win.x1 / w * 2 - 1]) for (const ny of [1 - win.y0 / h * 2, 1 - win.y1 / h * 2]) {
        ray.origin.copy(cam.position);
        ray.direction.set(nx, ny, 0.5).unproject(cam).sub(cam.position).normalize();
        if (!ray.intersectPlane(floor, hit)) continue;
        x0 = Math.min(x0, hit.x); x1 = Math.max(x1, hit.x); z0 = Math.min(z0, hit.z); z1 = Math.max(z1, hit.z);
      }
      c.span = { x0, x1, z0, z1 };
      this.close = c;
    }
    this.applyView(this.zoomK);
  }

  /** Blend the camera between the whole board (k = 0) and the close-up (k = 1). */
  applyView(k) {
    const a = this.whole, c = this.close;
    if (!a) return;
    if (!c || k <= 0) { this.elev = a.elev; this.dist = a.dist; this.lens = a.lens.slice(); }
    else {
      const m = (p, q) => p + (q - p) * k;
      this.elev = m(a.elev, c.elev); this.dist = m(a.dist, c.dist); this.lens = [m(a.lens[0], c.lens[0]), m(a.lens[1], c.lens[1])];
    }
    this.applyLens();
  }

  /** Where the close-up looks: the human player, kept far enough in that the view stays on the board. */
  followTarget(out) {
    const c = this.close, g = this.players[this.human];
    out.set(g ? g.position.x : 0, 0, g ? g.position.z : 0);
    if (!c) return out;
    const { x0, x1, z0, z1 } = c.span, ex = (W - 1) / 2 + 0.5, ez = (H - 1) / 2 + 0.5;
    const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
    out.x = clamp(out.x, -ex - x0, ex - x1);
    out.z = clamp(out.z, -ez - z0, ez - z1);
    return out;
  }

  placeCam(dist, yaw, at = null) {
    const e = this.elev, tx = at ? at.x : 0, tz = at ? at.z : 0;
    this.camera.position.set(tx + Math.sin(yaw) * Math.cos(e) * dist, Math.sin(e) * dist, tz + Math.cos(yaw) * Math.cos(e) * dist);
    this.scene.fog.near = dist * 1.35; this.scene.fog.far = dist * 1.9 + 34;                  // the air thins the table beyond the board, never the board, however far back the camera stands
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(tx, 0, tz);
  }

  applyLens() {
    this.camera.updateProjectionMatrix();
    const e = this.camera.projectionMatrix.elements;
    e[8] = -this.lens[0];
    e[9] = -this.lens[1];
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  }

  updateCamera(dt) {
    if (this.dist == null) return;
    if (this.mode === 'show') {
      this.zoomK = 0; this.applyView(0); this.target.set(0, 0, 0);
      this.orbit += dt * 0.12;
      this.placeCam(this.dist * 1.04, Math.sin(this.orbit) * 0.35);
    } else {
      this.orbit = 0;
      const p = this.human >= 0 && this.round ? this.round.players[this.human] : null;
      const want = this.follow && this.close && p && p.alive ? 1 : 0;
      const was = this.zoomK;
      this.zoomK += (want - this.zoomK) * Math.min(1, dt * 2.6);
      if (Math.abs(want - this.zoomK) < 0.002) this.zoomK = want;
      if (this.zoomK !== was) this.applyView(this.zoomK);
      if (this.zoomK > 0) {
        const goal = this.followTarget(v3);
        const k = this.zoomK < 1 ? 1 : Math.min(1, dt * 7);
        this.target.x += (goal.x * this.zoomK - this.target.x) * k;
        this.target.z += (goal.z * this.zoomK - this.target.z) * k;
      } else this.target.set(0, 0, 0);
      this.placeCam(this.dist, 0, this.target);
    }
    if (this.shakeAmt > 0.001) {
      const a = this.shakeAmt;
      this.camera.position.x += (Math.random() - 0.5) * a;
      this.camera.position.y += (Math.random() - 0.5) * a * 0.6;
      this.camera.position.z += (Math.random() - 0.5) * a;
      this.shakeAmt *= Math.exp(-dt * 9);
    }
  }
}

// ------------------------------------------------------------------ small textures
let dangerTex;
function dangerTexture() {
  if (dangerTex) return dangerTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 6, 32, 32, 34);
  grad.addColorStop(0, 'rgba(255,255,255,.55)'); grad.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = grad; g.fillRect(4, 4, 56, 56);
  g.clearRect(0, 0, 64, 4); g.clearRect(0, 60, 64, 4); g.clearRect(0, 0, 4, 64); g.clearRect(60, 0, 4, 64);
  return (dangerTex = new THREE.CanvasTexture(c));
}
let markTex;
function markTexture() {
  if (markTex) return markTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(6, 6, 52, 52);
  g.lineWidth = 5;
  for (let i = -64; i < 64; i += 16) { g.beginPath(); g.moveTo(i, 64); g.lineTo(i + 64, 0); g.globalAlpha = 0.45; g.stroke(); }
  return (markTex = new THREE.CanvasTexture(c));
}

function easeOutBack(t) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
function easeOutBounce(x) {
  const n1 = 7.5625, d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
}
export { STEP };
