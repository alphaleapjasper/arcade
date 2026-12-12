// Glowguard: the 3D view of a game. It owns no rules: each frame it reads a Game (rules.js) and
// shows it, and it turns the game's events into effects (beams, lightning, blasts, bursts).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { W, H, ENEMIES, TOWERS } from './rules.js';
import { PALETTES, TOWER_LOOK, ENEMY_LOOK, col, glow, makeTower, makeGate, makeCore, makeRock, mergeByMaterial } from './look.js';
import { Particles, dotTexture, glowTexture } from '../shared/particles.js';

const tmp = new THREE.Object3D();
const v3 = new THREE.Vector3();
const q = new THREE.Quaternion();
const right = new THREE.Vector3();
const MAXE = 220;
export const wx = (x) => x - (W - 1) / 2;
export const wz = (y) => y - (H - 1) / 2;

export class World {
  constructor(renderer, { tier = 2, preview = false } = {}) {
    this.renderer = renderer;
    this.tier = tier;
    this.preview = preview;
    if (!preview) { renderer.shadowMap.enabled = tier >= 1; renderer.shadowMap.type = THREE.PCFShadowMap; }
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    this.t = 0;
    this.shakeAmt = 0;
    this.mode = 'play';
    this.orbit = 0;
    this.view = { w: 1, h: 1, margins: null };
    this.mapGroup = null;
    this.build();
  }

  build() {
    const s = this.scene;
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { a: { value: new THREE.Color() }, b: { value: new THREE.Color() }, c: { value: new THREE.Color() } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 a, b, c; varying vec3 vP;
        void main(){ vec3 d = normalize(vP); float y = d.y;
          vec3 col = mix(b, a, smoothstep(-0.2, 0.8, y)); col += c * 0.3 * exp(-abs(y + 0.05) * 7.0);
          gl_FragColor = vec4(col, 1.0); }`,
    });
    s.add(new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), this.skyMat));
    this.hemi = new THREE.HemisphereLight(0xc8c0ff, 0x10081e, 0.7);
    this.key = new THREE.DirectionalLight(0xffffff, 1.8);
    this.key.position.set(-7, 15, 8);
    this.key.castShadow = this.tier >= 1 && !this.preview;
    this.key.shadow.mapSize.set(this.tier >= 2 ? 2048 : 1024, this.tier >= 2 ? 2048 : 1024);
    Object.assign(this.key.shadow.camera, { left: -11, right: 11, top: 8, bottom: -8, near: 1, far: 45 });
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.02;
    s.add(this.hemi, this.key);

    // enemies: one instanced mesh per kind
    this.enemyMeshes = {};
    for (const [k, L] of Object.entries(ENEMY_LOOK)) {
      const m = new THREE.InstancedMesh(L.geo(), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: col(L.color), emissiveIntensity: 0.45, roughness: 0.3, metalness: 0.3, flatShading: true }), MAXE);
      m.count = 0; m.frustumCulled = false; m.castShadow = true;
      m.setColorAt(0, new THREE.Color());
      s.add(m);
      this.enemyMeshes[k] = m;
    }
    // health bars
    const bar = new THREE.PlaneGeometry(1, 1);
    this.barBg = new THREE.InstancedMesh(bar, new THREE.MeshBasicMaterial({ color: '#05030c', transparent: true, opacity: 0.75, depthWrite: false }), MAXE);
    this.barFg = new THREE.InstancedMesh(bar, new THREE.MeshBasicMaterial({ color: 0xffffff, depthWrite: false }), MAXE);
    this.barFg.setColorAt(0, new THREE.Color());
    for (const m of [this.barBg, this.barFg]) { m.count = 0; m.frustumCulled = false; m.renderOrder = 5; s.add(m); }
    this.barFg.renderOrder = 6;
    // shots
    this.bolts = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 10, 8), glow('#7ff6ff', 3), 200);
    this.shells = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 12, 8), glow('#ffb36b', 2.6), 80);
    for (const m of [this.bolts, this.shells]) { m.count = 0; m.frustumCulled = false; s.add(m); }
    // pooled transient effects
    this.fx = [];
    this.beamPool = []; this.arcPool = []; this.ringPool = []; this.blastPool = [];
    this.particles = new Particles(this.tier >= 2 ? 1200 : this.tier === 1 ? 800 : 450);
    s.add(this.particles.points);
    // placement and selection
    this.hover = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: frameTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.hover.position.y = 0.16;
    this.hover.visible = false;
    this.ghost = null;
    this.rangeRing = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }));
    this.rangeDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, depthWrite: false }));
    this.rangeRing.position.y = this.rangeDisc.position.y = 0.17;
    this.rangeRing.visible = this.rangeDisc.visible = false;
    s.add(this.hover, this.rangeRing, this.rangeDisc);
    this.towerMeshes = new Map();
  }

  // ---------------------------------------------------------------- per game
  load(game) {
    this.game = game;
    this.t = 0;
    const pal = PALETTES[game.map.id] || PALETTES.valley;
    this.pal = pal;
    this.skyMat.uniforms.a.value.set(pal.sky[0]); this.skyMat.uniforms.b.value.set(pal.sky[1]); this.skyMat.uniforms.c.value.set(pal.sky[2]);
    if (this.mapGroup) { this.scene.remove(this.mapGroup); disposeTree(this.mapGroup); }
    for (const g of this.towerMeshes.values()) this.scene.remove(g);
    this.towerMeshes.clear();
    for (const f of this.fx) f.obj.visible = false;
    this.fx.length = 0;
    this.particles.clear();
    const m = this.mapGroup = new THREE.Group();
    this.scene.add(m);

    // stage and rim
    const slab = new THREE.Mesh(new THREE.BoxGeometry(W + 0.8, 0.8, H + 0.8), new THREE.MeshStandardMaterial({ color: pal.ground, roughness: 0.75, metalness: 0.2 }));
    slab.position.y = -0.4;
    slab.receiveShadow = true;
    const rim = new THREE.Mesh(new THREE.BoxGeometry(W + 0.95, 0.06, H + 0.95), glow(pal.edge, 1.8));
    rim.position.y = -0.62;
    const under = new THREE.Mesh(new THREE.PlaneGeometry(W + 16, H + 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col(pal.edge).multiplyScalar(0.5), map: glowTexture(), transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
    under.position.y = -1.3;
    m.add(slab, rim, under);

    // build pads on every free cell
    const free = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (game.grid[y * W + x] !== 1) free.push([x, y]);
    const padTex = padTexture(pal);
    const pads = new THREE.InstancedMesh(new RoundedBoxGeometry(0.92, 0.14, 0.92, 2, 0.05), new THREE.MeshStandardMaterial({
      color: pal.pad, roughness: 0.45, metalness: 0.35, emissive: 0xffffff, emissiveMap: padTex, emissiveIntensity: 0.45,
    }), free.length);
    free.forEach(([x, y], i) => { tmp.position.set(wx(x), 0.07, wz(y)); tmp.rotation.set(0, 0, 0); tmp.scale.set(1, 1, 1); tmp.updateMatrix(); pads.setMatrixAt(i, tmp.matrix); });
    pads.receiveShadow = true;
    m.add(pads);

    // the path: a sunken glowing lane with chevrons flowing toward the core
    this.pathMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uBase: { value: col(pal.path) }, uFlow: { value: col(pal.flow) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime; uniform vec3 uBase, uFlow; varying vec2 vUv;
        void main(){
          float across = abs(vUv.y - 0.5) * 2.0;
          float v = fract(vUv.x * 0.9 - uTime * 0.55 + across * 0.35);
          float chev = smoothstep(0.0, 0.06, v) * smoothstep(0.26, 0.12, v) * (1.0 - smoothstep(0.55, 0.8, across));
          float edge = smoothstep(0.78, 0.97, across);
          vec3 c = uBase + uFlow * (chev * 0.55 + edge * 1.6);
          gl_FragColor = vec4(c, 1.0); }`,
    });
    const lane = new THREE.Group();
    m.add(lane);
    game.map.paths.forEach((pts, pi) => {
      let dist = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
        const len = Math.hypot(x1 - x0, y1 - y0);
        const geo = new THREE.PlaneGeometry(len + 0.94, 0.94).rotateX(-Math.PI / 2);
        const uv = geo.attributes.uv;
        for (let k = 0; k < uv.count; k++) uv.setX(k, dist - 0.47 + uv.getX(k) * (len + 0.94));
        const mesh = new THREE.Mesh(geo, this.pathMat);
        mesh.position.set((wx(x0) + wx(x1)) / 2, 0.005 + i * 0.0015 + pi * 0.003, (wz(y0) + wz(y1)) / 2);
        mesh.rotation.y = -Math.atan2(y1 - y0, x1 - x0);
        lane.add(mesh);
        dist += len;
      }
    });
    mergeByMaterial(lane);              // every strip of every path in one draw
    lane.children.forEach((o) => { o.castShadow = false; });

    // rocks, gates, core
    game.map.rocks.forEach(([x, y], i) => { const r = makeRock(pal.rock, i + 3); r.position.set(wx(x), 0.14, wz(y)); m.add(r); });
    this.gates = game.map.paths.map((pts) => {
      const g = makeGate(pal.flow);
      const [x, y] = pts[0], [nx, ny] = pts[1];
      g.position.set(wx(x), 0, wz(y));
      g.rotation.y = Math.atan2(nx - x, ny - y);
      m.add(g);
      return g;
    });
    const [cx, cy] = game.core;
    this.core = makeCore(pal.core);
    this.core.position.set(wx(cx), 0, wz(cy));
    m.add(this.core);
    this.coreColor = col(pal.core);
    this.coreFlash = 0;
    this.setSelected(null);
    this.setHover(null);
  }

  // ---------------------------------------------------------------- UI helpers
  /** Show the cursor on a cell; with a tower kind, also a ghost tower and its range. */
  setHover(cell, kind = null, ok = true) {
    if (this.ghost) { this.scene.remove(this.ghost); this.ghost = null; }
    if (!cell) { this.hover.visible = false; if (!this.selected) this.rangeRing.visible = this.rangeDisc.visible = false; return; }
    const [x, y] = cell;
    this.hover.visible = true;
    this.hover.position.set(wx(x), 0.16, wz(y));
    this.hover.material.color.set(ok ? '#5dffb0' : '#ff4d6d');
    if (kind) {
      this.ghost = makeTower(kind, 0);
      this.ghost.position.set(wx(x), 0.14, wz(y));
      this.ghost.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.5; o.castShadow = false; } });
      this.scene.add(this.ghost);
      this.showRange(x, y, TOWERS[kind].levels[0].range, ok ? TOWER_LOOK[kind].color : '#ff4d6d');
    }
  }

  setSelected(t) {
    this.selected = t;
    if (!t) { this.rangeRing.visible = this.rangeDisc.visible = false; return; }
    this.showRange(t.x, t.y, this.game.stat(t).range, TOWER_LOOK[t.kind].color);
  }

  showRange(x, y, r, c) {
    for (const o of [this.rangeRing, this.rangeDisc]) {
      o.visible = true;
      o.position.x = wx(x); o.position.z = wz(y);
      o.scale.setScalar(r);
    }
    this.rangeRing.material.color.copy(col(c)).multiplyScalar(1.6);
    this.rangeDisc.material.color.set(c);
  }

  /** The cell under a screen point, or null. */
  pickCell(px, py) {
    const ndc = new THREE.Vector2((px / this.view.w) * 2 - 1, 1 - (py / this.view.h) * 2);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.14), hit)) return null;
    const x = Math.round(hit.x + (W - 1) / 2), y = Math.round(hit.z + (H - 1) / 2);
    return x >= 0 && y >= 0 && x < W && y < H ? [x, y] : null;
  }

  /** Screen position of a board point (for floating text). */
  toScreen(x, y, h = 0.8) {
    v3.set(wx(x), h, wz(y)).project(this.camera);
    return [(v3.x + 1) / 2 * this.view.w, (1 - v3.y) / 2 * this.view.h];
  }

  // ---------------------------------------------------------------- events -> effects
  events(evs) {
    for (const e of evs) {
      switch (e.type) {
        case 'build': case 'upgrade': {
          const c = TOWER_LOOK[e.tower.kind].color;
          this.particles.ring(wx(e.tower.x), 0.3, wz(e.tower.y), 22, c);
          break;
        }
        case 'sell':
          this.particles.burst(wx(e.tower.x), 0.4, wz(e.tower.y), 16, ['#ffd23d', '#ffffff'], 3, 0.6);
          break;
        case 'fire': {
          const g = this.towerMeshes.get(e.tower.id);
          if (g) g.userData.kick = 1;
          break;
        }
        case 'beam': {
          const g = this.towerMeshes.get(e.tower.id);
          if (g) g.userData.kick = 1;
          this.beam(e.tower, e.x, e.y);
          break;
        }
        case 'arc': this.lightning(e.tower, e.points); break;
        case 'frost': this.ring(e.tower.x, e.tower.y, e.range, '#8fe9ff'); break;
        case 'blast':
          this.blast(e.x, e.y, e.r);
          this.particles.burst(wx(e.x), 0.25, wz(e.y), 14, ['#ffb36b', '#ff6a2a', '#fff0c0'], 3.5, 0.6, 6);
          this.shake(0.06);
          break;
        case 'hit': this.particles.burst(wx(e.x), 0.4, wz(e.y), 3, ['#7ff6ff'], 1.6, 0.25, 2); break;
        case 'kill': {
          const L = ENEMY_LOOK[e.enemy.type];
          const big = e.enemy.type === 'titan' ? 4 : e.enemy.type === 'brute' ? 2 : 1;
          this.particles.burst(wx(e.enemy.x), L.y, wz(e.enemy.y), 8 * big + 4, [L.color, '#ffffff'], 2.8 + big, 0.6, 5);
          if (big > 2) this.shake(0.25);
          break;
        }
        case 'leak':
          this.coreFlash = 1;
          this.shake(0.18);
          this.particles.burst(this.core.position.x, 1, this.core.position.z, 24, ['#ff4d6d', '#ffffff'], 4, 0.7, 4);
          break;
        case 'spawn': {
          const g = this.gates[e.enemy.path];
          if (g) g.userData.pulse = 1;
          break;
        }
      }
    }
  }

  take(pool, make) {
    const o = pool.find((p) => !p.visible) || (() => { const n = make(); pool.push(n); this.scene.add(n); return n; })();
    o.visible = true;
    return o;
  }

  beam(t, x, y) {
    const b = this.take(this.beamPool, () => new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 8, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: col('#ff6bf0').multiplyScalar(3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    const from = new THREE.Vector3(wx(t.x), 0.95 + t.level * 0.2, wz(t.y)), to = new THREE.Vector3(wx(x), 0.35, wz(y));
    b.position.copy(from);
    b.lookAt(to);
    b.scale.set(1 + t.level * 0.4, 1 + t.level * 0.4, from.distanceTo(to));
    b.material.opacity = 1;
    this.fx.push({ obj: b, t: 0, life: 0.2, kind: 'fade' });
    this.particles.burst(to.x, to.y, to.z, 6, ['#ff9af5', '#ffffff'], 2.2, 0.3, 2);
  }

  lightning(t, points) {
    const l = this.take(this.arcPool, () => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(64 * 3), 3));
      return new THREE.Line(geo, new THREE.LineBasicMaterial({ color: col('#d7a6ff').multiplyScalar(3.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    });
    const pos = l.geometry.attributes.position;
    let n = 0;
    let px = wx(t.x), py = 1.0 + t.level * 0.2, pz = wz(t.y);
    pos.setXYZ(n++, px, py, pz);
    for (const [x, y] of points) {
      const tx = wx(x), ty = 0.35, tz = wz(y);
      for (let k = 1; k <= 5 && n < 63; k++) {
        const f = k / 5, j = k === 5 ? 0 : 0.14;
        pos.setXYZ(n++, px + (tx - px) * f + (Math.random() - 0.5) * j, py + (ty - py) * f + (Math.random() - 0.5) * j, pz + (tz - pz) * f + (Math.random() - 0.5) * j);
      }
      px = tx; py = ty; pz = tz;
      this.particles.burst(tx, ty, tz, 3, ['#d7a6ff', '#ffffff'], 1.8, 0.25, 1);
    }
    pos.needsUpdate = true;
    l.geometry.setDrawRange(0, n);
    l.material.opacity = 1;
    this.fx.push({ obj: l, t: 0, life: 0.18, kind: 'fade' });
  }

  ring(x, y, r, c) {
    const m = this.take(this.ringPool, () => new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    m.material.color.copy(col(c)).multiplyScalar(1.4);
    m.position.set(wx(x), 0.2, wz(y));
    this.fx.push({ obj: m, t: 0, life: 0.5, kind: 'ring', r });
  }

  blast(x, y, r) {
    const m = this.take(this.blastPool, () => new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: col('#ff9a3d').multiplyScalar(1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    m.position.set(wx(x), 0.15, wz(y));
    this.fx.push({ obj: m, t: 0, life: 0.35, kind: 'blast', r });
  }

  shake(a) { this.shakeAmt = Math.min(0.4, this.shakeAmt + a); }

  // ---------------------------------------------------------------- frame
  update(dt) {
    const g = this.game;
    if (!g) return;
    this.t += dt;
    this.pathMat.uniforms.uTime.value = this.t;
    this.updateTowers(dt);
    this.updateEnemies();
    this.updateShots();
    this.updateFx(dt);
    // gates and core
    for (const gate of this.gates) {
      const u = gate.userData;
      u.pulse = Math.max(0, (u.pulse || 0) - dt * 3);
      u.ring.rotation.z = this.t * 0.8;
      u.disc.material.opacity = 0.35 + 0.25 * u.pulse + Math.sin(this.t * 4) * 0.05;
      u.ring.scale.setScalar(1 + u.pulse * 0.12);
    }
    const c = this.core.userData;
    c.crystal.rotation.y = this.t * 0.7;
    c.crystal.position.y = 1 + Math.sin(this.t * 1.6) * 0.06;
    c.r1.rotation.set(Math.PI / 2 + Math.sin(this.t) * 0.3, this.t * 0.9, 0);
    c.r2.rotation.set(Math.PI / 2 + Math.cos(this.t * 0.8) * 0.4, -this.t * 0.6, 0);
    this.coreFlash = Math.max(0, this.coreFlash - dt * 2.5);
    const health = g.lives / g.maxLives;
    const cc = c.crystal.material;
    cc.emissive.copy(this.coreColor).lerp(col('#ff2a4a'), 1 - health).lerp(new THREE.Color(1, 1, 1), this.coreFlash * 0.7);
    cc.color.copy(cc.emissive);
    cc.emissiveIntensity = 1.2 + this.coreFlash * 2;
    this.hover.material.opacity = 0.75 + Math.sin(this.t * 6) * 0.25;
    this.particles.update(dt);
    this.updateCamera(dt);
  }

  updateTowers(dt) {
    const g = this.game, seen = new Set();
    for (const t of g.towers) {
      seen.add(t.id);
      let m = this.towerMeshes.get(t.id);
      if (m && m.userData.level !== t.level) { this.scene.remove(m); m = null; }
      if (!m) {
        m = makeTower(t.kind, t.level);
        m.position.set(wx(t.x), 0.14, wz(t.y));
        m.userData.age = 0;
        m.userData.kick = 0;
        m.userData.yaw = Math.atan2(Math.cos(t.aim), Math.sin(t.aim));
        this.scene.add(m);
        this.towerMeshes.set(t.id, m);
      }
      const u = m.userData;
      u.age += dt;
      const a = Math.min(1, u.age / 0.3);
      m.scale.set(1, easeOutBack(a), 1);
      if (u.head.userData.spin) {
        u.head.rotation.y += dt * (t.kind === 'frost' ? 0.8 : 1.6);
        if (t.kind === 'frost') u.head.children.forEach((o) => { if (o.userData.tilt != null) o.rotation.set(Math.PI / 2 + Math.sin(this.t * 1.5 + o.userData.tilt) * 0.35, 0, this.t * (0.5 + o.userData.tilt * 0.3)); });
      } else {
        const want = Math.atan2(Math.cos(t.aim), Math.sin(t.aim));
        let d = want - u.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        u.yaw += d * Math.min(1, dt * 14);
        u.head.rotation.y = u.yaw;
      }
      u.kick = Math.max(0, u.kick - dt * 7);
      u.head.position.x = -Math.sin(u.yaw) * u.kick * 0.06;
      u.head.position.z = -Math.cos(u.yaw) * u.kick * 0.06;
    }
    for (const [id, m] of this.towerMeshes) if (!seen.has(id)) { this.scene.remove(m); this.towerMeshes.delete(id); }
    if (this.selected && !g.towers.includes(this.selected)) this.setSelected(null);
    else if (this.selected) this.showRange(this.selected.x, this.selected.y, g.stat(this.selected).range, TOWER_LOOK[this.selected.kind].color);
  }

  updateEnemies() {
    const g = this.game;
    const counts = {};
    for (const k in this.enemyMeshes) counts[k] = 0;
    const c = new THREE.Color();
    this.camera.getWorldQuaternion(q);
    right.set(1, 0, 0).applyQuaternion(q);
    let b = 0;
    for (const e of g.enemies) {
      const m = this.enemyMeshes[e.type];
      const i = counts[e.type]++;
      if (i >= MAXE) continue;
      const L = ENEMY_LOOK[e.type];
      const hop = e.flying ? Math.sin(this.t * 3 + e.id) * 0.12 : e.type === 'runner' || e.type === 'swarm' ? Math.abs(Math.sin(this.t * 12 + e.id)) * 0.06 : 0;
      tmp.position.set(wx(e.x), L.y + hop, wz(e.y));
      tmp.rotation.set(0, Math.atan2(Math.cos(e.dir), Math.sin(e.dir)), 0);
      if (e.type === 'brute' || e.type === 'titan' || e.type === 'crawler') tmp.rotation.x = this.t * (e.type === 'titan' ? 0.8 : 3) * e.speed;
      if (e.type === 'swarm' || e.type === 'wisp') tmp.rotation.y += this.t * 3;
      tmp.scale.setScalar(1);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
      c.set(L.color);
      if (e.slow > 0) c.lerp(col('#bff6ff'), 0.6);
      if (e.hitT > 0) c.setRGB(3, 3, 3);
      m.setColorAt(i, c);
      // health bar
      if (e.hp < e.maxHp && b < MAXE) {
        const r = Math.max(0, e.hp / e.maxHp);
        const w = e.type === 'titan' ? 1.2 : e.type === 'brute' ? 0.75 : 0.55;
        const y = L.y + (e.type === 'titan' ? 0.95 : e.type === 'brute' ? 0.6 : 0.42) + hop;
        v3.set(wx(e.x), y, wz(e.y));
        tmp.quaternion.copy(q); tmp.position.copy(v3); tmp.scale.set(w + 0.04, 0.11, 1); tmp.updateMatrix();
        this.barBg.setMatrixAt(b, tmp.matrix);
        tmp.position.copy(v3).addScaledVector(right, -(w * (1 - r)) / 2); tmp.scale.set(w * r, 0.07, 1); tmp.updateMatrix();
        tmp.position.z += 0; this.barFg.setMatrixAt(b, tmp.matrix);
        c.setHSL(0.33 * r, 1, 0.55);
        this.barFg.setColorAt(b++, c);
      }
    }
    for (const k in this.enemyMeshes) {
      const m = this.enemyMeshes[k];
      m.count = Math.min(MAXE, counts[k]);
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    this.barBg.count = this.barFg.count = b;
    this.barBg.instanceMatrix.needsUpdate = this.barFg.instanceMatrix.needsUpdate = true;
    if (this.barFg.instanceColor) this.barFg.instanceColor.needsUpdate = true;
  }

  updateShots() {
    let nb = 0, ns = 0;
    for (const s of this.game.shots) {
      if (s.kind === 'bolt' && nb < 200) {
        tmp.position.set(wx(s.x), 0.55, wz(s.y)); tmp.rotation.set(0, 0, 0); tmp.scale.setScalar(1 + s.tower.level * 0.25); tmp.updateMatrix();
        this.bolts.setMatrixAt(nb++, tmp.matrix);
      } else if (s.kind === 'shell' && ns < 80) {
        tmp.position.set(wx(s.x), 0.6 + (s.h || 0), wz(s.y)); tmp.rotation.set(0, 0, 0); tmp.scale.setScalar(1); tmp.updateMatrix();
        this.shells.setMatrixAt(ns++, tmp.matrix);
      }
    }
    this.bolts.count = nb; this.shells.count = ns;
    this.bolts.instanceMatrix.needsUpdate = this.shells.instanceMatrix.needsUpdate = true;
  }

  updateFx(dt) {
    for (const f of this.fx) {
      f.t += dt;
      const k = f.t / f.life;
      if (k >= 1) { f.obj.visible = false; continue; }
      if (f.kind === 'fade') f.obj.material.opacity = 1 - k;
      else if (f.kind === 'ring') { f.obj.scale.setScalar(0.3 + (f.r - 0.3) * easeOut(k)); f.obj.material.opacity = 0.9 * (1 - k); }
      else if (f.kind === 'blast') { f.obj.scale.setScalar(f.r * (0.3 + 0.7 * easeOut(k))); f.obj.material.opacity = 0.8 * (1 - k); }
    }
    this.fx = this.fx.filter((f) => f.t < f.life);
  }

  // ---------------------------------------------------------------- camera
  /** margins: {top, bottom, left, right} in px kept free for the HUD. */
  resize(w, h, margins = null) {
    this.view = { w, h, margins };
    this.camera.aspect = w / h;
    this.fit();
  }

  fit() {
    const { w, h } = this.view;
    const mg = this.view.margins || (this.preview ? { top: h * 0.05, bottom: h * 0.05, left: w * 0.04, right: w * 0.04 } : { top: 60, bottom: 90, left: 12, right: 12 });
    const cam = this.camera;
    this.portrait = h > w * 1.1;
    this.yaw = this.portrait ? Math.PI / 2 : 0;
    this.elev = this.portrait ? 1.05 : 0.98;
    cam.fov = this.portrait ? 26 : 28;
    this.lens = [0, 0];
    const corners = [];
    for (const x of [-W / 2, W / 2]) for (const z of [-H / 2, H / 2]) for (const y of [0, 1.2]) corners.push(new THREE.Vector3(x, y, z));
    const bounds = (dist) => {
      this.placeCam(dist, this.yaw);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const c of corners) { v3.copy(c).project(cam); x0 = Math.min(x0, v3.x); x1 = Math.max(x1, v3.x); y0 = Math.min(y0, v3.y); y1 = Math.max(y1, v3.y); }
      return { x0, x1, y0, y1 };
    };
    const availW = ((w - mg.left - mg.right) / w) * 2, availH = ((h - mg.top - mg.bottom) / h) * 2;
    let lo = 5, hi = 150;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2, b = bounds(mid);
      if (b.x1 - b.x0 <= availW && b.y1 - b.y0 <= availH) hi = mid; else lo = mid;
    }
    this.dist = hi;
    const b = bounds(hi);
    const wantX = ((mg.left + (w - mg.right)) / 2 / w) * 2 - 1, wantY = 1 - ((mg.top + (h - mg.bottom)) / 2 / h) * 2;
    this.lens = [wantX - (b.x0 + b.x1) / 2, wantY - (b.y0 + b.y1) / 2];
    this.applyLens();
  }

  placeCam(dist, yaw) {
    const e = this.elev;
    this.camera.position.set(Math.sin(yaw) * Math.cos(e) * dist, Math.sin(e) * dist, Math.cos(yaw) * Math.cos(e) * dist);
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
      this.orbit += dt * 0.1;
      this.placeCam(this.dist * 1.03, this.yaw + Math.sin(this.orbit) * 0.3);
    } else this.placeCam(this.dist, this.yaw);
    if (this.shakeAmt > 0.001) {
      const a = this.shakeAmt;
      this.camera.position.x += (Math.random() - 0.5) * a;
      this.camera.position.y += (Math.random() - 0.5) * a * 0.6;
      this.camera.position.z += (Math.random() - 0.5) * a;
      this.shakeAmt *= Math.exp(-dt * 9);
    }
  }

  /** Put one of every lazily made thing in the scene, so compileAsync covers its shaders. */
  prewarm() {
    this.warm = new THREE.Group();
    Object.keys(TOWERS).forEach((k, i) => { for (let l = 0; l < 3; l++) { const t = makeTower(k, l); t.position.set(i - 2, -5, l); this.warm.add(t); } });
    this.scene.add(this.warm);
    this.beam({ x: 0, y: 0, level: 0 }, 1, 1);
    this.lightning({ x: 0, y: 0, level: 0 }, [[1, 1]]);
    this.ring(0, 0, 1, '#ffffff');
    this.blast(0, 0, 1);
    for (const m of Object.values(this.enemyMeshes)) m.count = 1;
    this.bolts.count = this.shells.count = this.barBg.count = this.barFg.count = 1;
  }

  endPrewarm() { this.scene.remove(this.warm); this.warm = null; }
}

// ------------------------------------------------------------------ textures
function padTexture(pal) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = pal.edge; g.globalAlpha = 0.3; g.lineWidth = 4;
  g.strokeRect(10, 10, 108, 108);
  g.globalAlpha = 0.9; g.fillStyle = pal.edge;
  for (const [x, y] of [[10, 10], [118, 10], [10, 118], [118, 118]]) g.fillRect(x - 5, y - 5, 10, 10);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let frameTex;
function frameTexture() {
  if (frameTex) return frameTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff'; g.lineWidth = 5; g.strokeRect(4, 4, 56, 56);
  g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(4, 4, 56, 56);
  return (frameTex = new THREE.CanvasTexture(c));
}

function disposeTree(o) {
  o.traverse((n) => { if (n.geometry) n.geometry.dispose(); });
}
function easeOut(t) { return 1 - (1 - t) ** 3; }
function easeOutBack(t) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
export { dotTexture };
