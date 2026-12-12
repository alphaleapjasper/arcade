// Fuse: the 3D view of a round. It owns no rules: each frame it reads a Round (rules.js) and shows
// it, and it turns the round's events into effects (bursts, shake, falling blocks).
import * as THREE from 'three';
import { W, H, WALL, CRATE, FLAME, STEP } from './rules.js';
import {
  PALETTES, FUSELINGS, GEO, col, gx, gz, floorTextures, crateTextures, itemTexture, ITEM_LOOK,
  makeFuseling, skyMaterial, fuseEnvironment,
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
    this.build();
  }

  // ---------------------------------------------------------------- one-time scene
  build() {
    const s = this.scene;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), skyMaterial(PALETTES.plaza));
    s.add(this.sky);

    this.hemi = new THREE.HemisphereLight(0xb8b0ff, 0x1a0b2e, 0.6);
    this.key = new THREE.DirectionalLight(0xffffff, 1.7);
    this.key.position.set(-6, 14, 7);
    this.key.castShadow = this.tier >= 1 && !this.preview;
    this.key.shadow.mapSize.set(this.tier >= 2 ? 2048 : 1024, this.tier >= 2 ? 2048 : 1024);
    const sc = this.key.shadow.camera;
    sc.left = -10; sc.right = 10; sc.top = 9; sc.bottom = -9; sc.near = 1; sc.far = 40;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.02;
    s.add(this.hemi, this.key);

    // the stage under the board, with a glowing rim
    this.base = new THREE.Mesh(new THREE.BoxGeometry(W + 0.6, 0.8, H + 0.6), new THREE.MeshStandardMaterial({ color: '#0a0618', roughness: 0.7, metalness: 0.3 }));
    this.base.position.y = -0.41;
    this.base.receiveShadow = true;
    s.add(this.base);
    this.rim = new THREE.Mesh(new THREE.BoxGeometry(W + 0.75, 0.06, H + 0.75), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this.rim.position.y = -0.62;
    s.add(this.rim);
    this.underglow = new THREE.Mesh(new THREE.PlaneGeometry(W + 14, H + 14), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, map: glowTexture(),
    }));
    this.underglow.rotation.x = -Math.PI / 2;
    this.underglow.position.y = -1.2;
    s.add(this.underglow);

    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.25, emissive: 0xffffff, emissiveIntensity: 0.9 }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    s.add(this.floor);

    // walls, their glowing caps, crates
    this.walls = new THREE.InstancedMesh(GEO.wall, new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.1 }), N);
    this.walls.castShadow = this.walls.receiveShadow = true;
    this.caps = new THREE.InstancedMesh(GEO.cap, new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
    this.crates = new THREE.InstancedMesh(GEO.crate, new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.15, emissive: 0xffffff, emissiveIntensity: 1.6 }), N);
    this.crates.castShadow = this.crates.receiveShadow = true;
    for (const m of [this.walls, this.caps, this.crates]) { m.count = 0; m.frustumCulled = false; s.add(m); }

    // flames: an outer glow and a hot core per burning cell
    const flameMat = (c, o) => new THREE.MeshBasicMaterial({ color: col(c).multiplyScalar(o), transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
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
    this.bombBody = new THREE.MeshPhysicalMaterial({ color: '#15102a', roughness: 0.25, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1 });
    this.bandMats = FUSELINGS.map((f) => new THREE.MeshBasicMaterial({ color: col(f.color).multiplyScalar(2) }));
    this.sparkMat = new THREE.SpriteMaterial({ map: dotTexture(), color: col('#ffd27a').multiplyScalar(3), blending: THREE.AdditiveBlending, depthWrite: false });
    this.itemTex = Object.fromEntries(Object.keys(ITEM_LOOK).map((k) => [k, itemTexture(k)]));
    this.itemMeshes = new Array(N).fill(null);
    this.itemPool = {};
    this.players = [];

    this.youRing = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.youRing.position.y = 0.02;
    this.youArrow = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.26, 3).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    s.add(this.youRing, this.youArrow);

    this.particles = new Particles(this.tier >= 2 ? 900 : this.tier === 1 ? 600 : 360);
    s.add(this.particles.points);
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
    this.syncBlocks();
  }

  /** A player's colours: players carry a `look` (0-3), the Fuseling they play as. */
  lookOf(i) { const p = this.round.players[i]; return FUSELINGS[(p.look ?? i) % 4]; }

  setPalette(pal) {
    this.pal = pal;
    const id = Object.keys(PALETTES).find((k) => PALETTES[k] === pal);
    if (!this.envs[id]) this.envs[id] = fuseEnvironment(this.renderer, pal);
    const env = this.envs[id];
    if (!this.mats[id]) this.mats[id] = { floor: floorTextures(pal), crate: crateTextures(pal) };
    const m = this.mats[id];
    this.sky.material.dispose();
    this.sky.material = skyMaterial(pal);
    const fm = this.floor.material;
    fm.map = m.floor.map; fm.emissiveMap = m.floor.emissive; fm.envMap = env; fm.envMapIntensity = 0.5; fm.needsUpdate = true;
    const wm = this.walls.material;
    wm.color.set(pal.wall); wm.envMap = env; wm.envMapIntensity = 0.3; wm.needsUpdate = true;
    const cm = this.crates.material;
    cm.map = m.crate.map; cm.emissiveMap = m.crate.emissive; cm.envMap = env; cm.envMapIntensity = 0.5; cm.needsUpdate = true;
    this.bombBody.envMap = env; this.bombBody.envMapIntensity = 1.2; this.bombBody.needsUpdate = true;
    this.rim.material.color.copy(col(pal.rim).multiplyScalar(2.2));
    this.underglow.material.color.copy(col(pal.rim)).multiplyScalar(0.6);
    this.hemi.color.copy(col(pal.line)).lerp(new THREE.Color(0xffffff), 0.6);
    this.hemi.groundColor.set(pal.floor);
  }

  /** Walls, caps and crates from the grid (and blocks still falling). */
  syncBlocks() {
    const r = this.round;
    let w = 0, c = 0, cap = 0;
    const capEdge = col(this.pal.line).multiplyScalar(0.9), capIn = col(this.pal.cap).multiplyScalar(1.5), capDrop = col('#ff2a4a').multiplyScalar(1.6);
    const falling = new Map(this.drops.map((d) => [d.y * W + d.x, d]));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const k = y * W + x, g = r.grid[k];
        if (g === WALL) {
          const d = falling.get(k);
          const f = d ? Math.min(1, d.t / DROP_TIME) : 1;
          const yy = 0.5 + (1 - f * f) * 9;
          tmp.position.set(gx(x), yy, gz(y)); tmp.scale.set(1, 1, 1); tmp.rotation.set(0, 0, 0); tmp.updateMatrix();
          this.walls.setMatrixAt(w++, tmp.matrix);
          tmp.position.y = yy + 0.52; tmp.updateMatrix();
          this.caps.setMatrixAt(cap, tmp.matrix);
          const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
          this.caps.setColorAt(cap++, d || r.dropped?.has(k) ? capDrop : edge ? capEdge : capIn);
        } else if (g === CRATE) {
          tmp.position.set(gx(x), 0.43, gz(y)); tmp.scale.set(1, 1, 1); tmp.rotation.set(0, 0, 0); tmp.updateMatrix();
          this.crates.setMatrixAt(c++, tmp.matrix);
        }
      }
    }
    this.walls.count = w; this.caps.count = cap; this.crates.count = c;
    this.walls.instanceMatrix.needsUpdate = this.caps.instanceMatrix.needsUpdate = this.crates.instanceMatrix.needsUpdate = true;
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
          for (const [x, y] of e.cells) this.particles.burst(gx(x), 0.4, gz(y), 4, ['#ffb347', '#ff6a1a', owner.color], 3.2, 0.6);
          this.particles.burst(gx(e.bomb.cx), 0.5, gz(e.bomb.cy), 14, ['#fff2c0', '#ffb347'], 5, 0.7, -2);
          this.shake(0.22);
          blocks = true;
          break;
        }
        case 'crate':
          this.particles.burst(gx(e.x), 0.5, gz(e.y), 12, [this.pal.seam, this.pal.cap, '#ffffff'], 4.5, 0.8, 9);
          blocks = true;
          break;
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
        if (before < DROP_TIME && d.t >= DROP_TIME) { this.particles.burst(gx(d.x), 0.05, gz(d.y), 8, ['#ff8aa0', '#ffffff'], 2.5, 0.45, 2); this.shake(0.05); }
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

    this.updateBombs(dt);
    this.updateItems(dt);
    this.updatePlayers(dt);
    this.particles.update(dt);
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
    const fuse = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.022, 6, 12, Math.PI * 0.9), new THREE.MeshStandardMaterial({ color: '#7a6a50', roughness: 0.8 }));
    fuse.position.set(0.08, 0.4, 0);
    fuse.rotation.z = 0.2;
    const spark = new THREE.Sprite(this.sparkMat.clone());
    spark.position.set(0.17, 0.44, 0);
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
  }

  endPrewarm() {
    for (const g of this.warm) {
      this.scene.remove(g);
      if (g.userData.kind) (this.itemPool[g.userData.kind] ||= []).push(g); else this.bombPool.push(g);
    }
    this.warm = null;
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
      this.youArrow.visible = show && (this.t < 4 || this.mode !== 'play');
      this.youRing.position.set(g.position.x, 0.02, g.position.z);
      this.youRing.scale.setScalar(1 + Math.sin(this.t * 5) * 0.06);
      this.youArrow.position.set(g.position.x, 1.35 + Math.sin(this.t * 6) * 0.1, g.position.z);
      this.youArrow.rotation.y = this.t * 2;
    }
  }

  // ---------------------------------------------------------------- camera
  resize(w, h, touch = false) {
    this.view = { w, h, touch };
    this.camera.aspect = w / h;
    this.fit();
  }

  /** Frame the whole board in the space the HUD and touch controls leave free. */
  fit() {
    const { w, h, touch } = this.view;
    const cam = this.camera;
    const portrait = h > w * 1.05;
    this.elev = portrait ? 1.08 : 0.98;          // radians above the horizon
    cam.fov = portrait ? 24 : 27;
    // free window, in pixels: top HUD, bottom controls (portrait touch), sides (landscape touch)
    let top = portrait ? 92 : 64;
    let bottom = portrait ? (touch ? Math.max(200, h * 0.3) : 28) : 28;
    let side = !portrait && touch ? Math.min(190, w * 0.16) : 12;
    if (this.preview) { top = bottom = h * 0.06; side = w * 0.05; }   // gallery portal: no HUD
    const win = { x0: side, x1: w - side, y0: top, y1: h - bottom };
    cam.position.set(0, 0, 0);
    this.lens = [0, 0];
    const corners = [];
    for (const x of [-W / 2, W / 2]) for (const z of [-H / 2, H / 2]) for (const y of [0, 1]) corners.push(new THREE.Vector3(x, y, z));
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
    const availW = ((win.x1 - win.x0) / w) * 2, availH = ((win.y1 - win.y0) / h) * 2;
    let lo = 5, hi = 120;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2, b = bounds(mid);
      if (b.x1 - b.x0 <= availW && b.y1 - b.y0 <= availH) hi = mid; else lo = mid;
    }
    this.dist = hi;
    const b = bounds(hi);
    // shift the image so the board's centre lands on the free window's centre
    const wantX = ((win.x0 + win.x1) / 2 / w) * 2 - 1, wantY = 1 - ((win.y0 + win.y1) / 2 / h) * 2;
    this.lens = [wantX - (b.x0 + b.x1) / 2, wantY - (b.y0 + b.y1) / 2];
    this.applyLens();
  }

  placeCam(dist, yaw) {
    const e = this.elev;
    this.camera.position.set(Math.sin(yaw) * Math.cos(e) * dist, Math.sin(e) * dist, Math.cos(yaw) * Math.cos(e) * dist);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(0, 0, 0);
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
      this.orbit += dt * 0.12;
      this.placeCam(this.dist * 1.04, Math.sin(this.orbit) * 0.35);
    } else {
      this.orbit = 0;
      this.placeCam(this.dist, 0);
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

// ------------------------------------------------------------------ particles
/** Additive glowing points with gravity: blasts, crate splinters, pickups. */
class Particles {
  constructor(max) {
    this.max = max;
    this.n = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.base = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.span = new Float32Array(max);
    this.grav = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.2, map: dotTexture(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    }));
    this.points.frustumCulled = false;
    geo.setDrawRange(0, 0);
    this.c = new THREE.Color();
  }

  clear() { this.n = 0; this.points.geometry.setDrawRange(0, 0); }

  add(x, y, z, vx, vy, vz, color, life, grav = 9) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.c.set(color).multiplyScalar(2.2);
    this.base.set([this.c.r, this.c.g, this.c.b], i * 3);
    this.life[i] = this.span[i] = life;
    this.grav[i] = grav;
  }

  burst(x, y, z, n, colors, speed, life, grav = 4) {
    for (let j = 0; j < n; j++) {
      const a = Math.random() * Math.PI * 2, up = Math.random();
      const s = speed * (0.35 + Math.random() * 0.65);
      this.add(x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4,
        Math.cos(a) * s * (1 - up * 0.5), up * s * 0.9 + 1, Math.sin(a) * s * (1 - up * 0.5),
        colors[j % colors.length], life * (0.6 + Math.random() * 0.6), grav);
    }
  }

  ring(x, y, z, n, color) {
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2;
      this.add(x, y, z, Math.cos(a) * 2.6, 1.6, Math.sin(a) * 2.6, color, 0.55, 3);
    }
  }

  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        // swap the last one in
        const last = --this.n;
        if (i !== last) {
          for (const a of [this.pos, this.vel, this.base]) a.copyWithin(i * 3, last * 3, last * 3 + 3);
          this.life[i] = this.life[last]; this.span[i] = this.span[last]; this.grav[i] = this.grav[last];
        }
        continue;
      }
      const j = i * 3;
      this.vel[j + 1] -= this.grav[i] * dt;
      const drag = Math.exp(-dt * 2.2);
      this.vel[j] *= drag; this.vel[j + 2] *= drag;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] = Math.max(0.03, this.pos[j + 1] + this.vel[j + 1] * dt);
      this.pos[j + 2] += this.vel[j + 2] * dt;
      const k = this.life[i] / this.span[i];
      this.col[j] = this.base[j] * k; this.col[j + 1] = this.base[j + 1] * k; this.col[j + 2] = this.base[j + 2] * k;
      i++;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ small textures
let dotTex, glowTex, markTex;
function dotTexture() {
  if (dotTex) return dotTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,0.8)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return (dotTex = new THREE.CanvasTexture(c));
}
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,0.9)'); r.addColorStop(0.5, 'rgba(255,255,255,0.25)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return (glowTex = new THREE.CanvasTexture(c));
}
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
