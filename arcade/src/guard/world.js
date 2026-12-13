// Glowguard: the 3D view of a game. It owns no rules: each frame it reads a Game (rules.js) and
// shows it, and it turns the game's events into effects (beams, lightning, blasts, bursts).
//
// The board is a floating island at golden hour: textured grass (or sand, or soil) with a cobbled
// road blended into it, cliffs below, a sea of clouds, CC0 props and foliage around the edge, lit
// by the map's HDR sky (image-based lighting) and a sun that casts soft shadows.
import * as THREE from 'three';
import { W, H, TOWERS } from './rules.js';
import { PALETTES, TOWER_LOOK, ENEMY_LOOK, ROOT, col, glow, mats, makeTower, makeGate, makeCore, treeGeometry, addWind, windUniforms } from './look.js';
import { Particles, dotTexture, glowTexture } from '../shared/particles.js';
import { loadEnvironment } from '../shared/env.js';
import { loadModel, bakeParts, texture, texturesReady } from '../shared/assets.js';

const tmp = new THREE.Object3D();
const v3 = new THREE.Vector3();
const q = new THREE.Quaternion();
const right = new THREE.Vector3();
const MAXE = 220;
const MARGIN = 1.7;          // island ground around the board
export const wx = (x) => x - (W - 1) / 2;
export const wz = (y) => y - (H - 1) / 2;
const PROP_NAMES = ['rock_a', 'rock_b', 'shrub', 'bush', 'fern', 'stump', 'crate', 'barrels', 'lantern', 'succulent'];
const FOLIAGE = new Set(['shrub', 'bush', 'fern', 'succulent']);

export class World {
  constructor(renderer, { tier = 2, preview = false } = {}) {
    this.renderer = renderer;
    this.tier = tier;
    this.preview = preview;
    if (!preview) { renderer.shadowMap.enabled = tier >= 1; renderer.shadowMap.type = THREE.PCFShadowMap; }
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 400);
    this.t = 0;
    this.shakeAmt = 0;
    this.mode = 'play';
    this.orbit = 0;
    this.view = { w: 1, h: 1, margins: null };
    this.mapGroup = null;
    this.props = null;
    this.build();
    this.ready = null;
  }

  /** Fetch the props file (rocks, foliage, camp props); maps loaded before it arrives get dressed when it does.
   *  Started after the first frame so it doesn't compete with the sky and ground textures. */
  loadProps() {
    if (this.ready) return this.ready;
    return this.ready = loadModel(`${ROOT}models/props.glb`).then((scene) => {
      this.props = {};
      for (const name of PROP_NAMES) {
        const node = scene.getObjectByName(name);
        if (!node) continue;
        const parts = bakeParts(node);
        for (const p of parts) {
          p.material.envMapIntensity = 1;
          if (FOLIAGE.has(name)) { p.material = p.material.clone(); addWind(p.material, 0.12); p.material.side = THREE.DoubleSide; p.material.alphaTest = 0.5; }
        }
        this.props[name] = parts;
      }
      if (this.game && !this.dressed) this.dress();
    }).catch((err) => { console.warn('props:', err); });
  }

  /** Resolves when the current map's sky and textures are in (the props follow when they arrive). */
  whenReady() {
    const key = [this.groundMesh?.material.map, this.roadMesh?.material.map].filter(Boolean);
    return Promise.all([this.envPromise, texturesReady(key)]).catch(() => {});
  }

  build() {
    const s = this.scene;
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = this.tier >= 1 && !this.preview;
    const sm = this.tier >= 2 ? 2048 : 1024;
    this.sun.shadow.mapSize.set(sm, sm);
    Object.assign(this.sun.shadow.camera, { left: -11.5, right: 11.5, top: 9, bottom: -9, near: 1, far: 60 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.025;
    this.sun.shadow.radius = 3;
    s.add(this.sun, this.sun.target);
    // a soft fill so shadowed sides never go black before the sky map has loaded
    this.fill = new THREE.HemisphereLight(0xdfe8ff, 0x4a3a2a, 0.35);
    s.add(this.fill);

    // enemies: per kind, one instanced mesh of armour and one of glowing eyes and cores
    this.enemyMeshes = {};
    for (const [k, L] of Object.entries(ENEMY_LOOK)) {
      const body = new THREE.InstancedMesh(L.body(), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.75 }), MAXE);
      const eyes = new THREE.InstancedMesh(L.glow(), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAXE);
      for (const m of [body, eyes]) { m.count = 0; m.frustumCulled = false; m.setColorAt(0, new THREE.Color()); s.add(m); }
      body.castShadow = true;
      this.enemyMeshes[k] = { body, eyes };
    }
    // health bars
    const bar = new THREE.PlaneGeometry(1, 1);
    this.barBg = new THREE.InstancedMesh(bar, new THREE.MeshBasicMaterial({ color: '#120c08', transparent: true, opacity: 0.7, depthWrite: false }), MAXE);
    this.barFg = new THREE.InstancedMesh(bar, new THREE.MeshBasicMaterial({ color: 0xffffff, depthWrite: false }), MAXE);
    this.barFg.setColorAt(0, new THREE.Color());
    for (const m of [this.barBg, this.barFg]) { m.count = 0; m.frustumCulled = false; m.renderOrder = 5; s.add(m); }
    this.barFg.renderOrder = 6;
    // shots: glowing bolts, and iron shells
    this.bolts = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.035, 0.16, 3, 8).rotateX(Math.PI / 2), glow('#9ff8ff', 3), 200);
    this.shells = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 12, 8), new THREE.MeshStandardMaterial({ color: '#2a2a30', metalness: 0.8, roughness: 0.4, emissive: '#ff6a1a', emissiveIntensity: 0.6 }), 80);
    for (const m of [this.bolts, this.shells]) { m.count = 0; m.frustumCulled = false; s.add(m); }
    this.shells.castShadow = true;
    // pooled transient effects
    this.fx = [];
    this.beamPool = []; this.arcPool = []; this.ringPool = []; this.blastPool = []; this.flashPool = [];
    this.particles = new Particles(this.tier >= 2 ? 1200 : this.tier === 1 ? 800 : 450);
    this.debris = new Particles(this.tier >= 2 ? 500 : 250);
    this.debris.points.material.blending = THREE.NormalBlending;
    this.debris.points.material.size = 0.12;
    s.add(this.particles.points, this.debris.points);
    // ambience: motes of light drifting over the island
    this.motes = makeMotes(this.tier >= 2 ? 90 : this.tier === 1 ? 50 : 0);
    if (this.motes) s.add(this.motes);
    // placement and selection
    this.hover = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: frameTexture(), transparent: true, depthWrite: false }));
    this.hover.visible = false;
    this.hover.renderOrder = 3;
    this.ghost = null;
    this.rangeRing = new THREE.Mesh(new THREE.RingGeometry(0.965, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false }));
    this.rangeDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, depthWrite: false }));
    this.rangeRing.position.y = this.rangeDisc.position.y = 0.04;
    this.rangeRing.renderOrder = this.rangeDisc.renderOrder = 3;
    this.rangeRing.visible = this.rangeDisc.visible = false;
    s.add(this.hover, this.rangeRing, this.rangeDisc);
    this.towerMeshes = new Map();
    this.clouds = makeClouds();
    s.add(this.clouds);
  }

  // ---------------------------------------------------------------- per game
  load(game) {
    this.game = game;
    this.t = 0;
    const pal = PALETTES[game.map.id] || PALETTES.valley;
    this.pal = pal;
    if (this.mapGroup) { this.scene.remove(this.mapGroup); disposeTree(this.mapGroup); }
    for (const g of this.towerMeshes.values()) this.scene.remove(g);
    this.towerMeshes.clear();
    for (const f of this.fx) f.obj.visible = false;
    this.fx.length = 0;
    this.particles.clear();
    this.debris.clear();
    const m = this.mapGroup = new THREE.Group();
    this.scene.add(m);
    this.dressed = false;

    // light and sky
    this.sun.color.set(pal.sun);
    this.sun.intensity = pal.sunI;
    this.sun.position.set(...pal.sunDir).normalize().multiplyScalar(30);
    this.clouds.material.uniforms.uTop.value.set(pal.cloud[0]);
    this.clouds.material.uniforms.uDeep.value.set(pal.cloud[1]);
    const envUrl = `${ROOT}env/${game.map.id}.hdr`;
    this.envPromise = loadEnvironment(this.renderer, envUrl).then(({ sky, env }) => {
      if (this.game !== game) return;
      this.scene.environment = env;
      this.scene.environmentIntensity = pal.env;
      this.scene.background = sky;
      this.scene.backgroundIntensity = pal.bg;
      this.scene.backgroundBlurriness = 0;
      this.fill.intensity = 0.12;
    }).catch((err) => { console.warn('sky:', err); this.scene.background = col(pal.cloud[0]); });

    // ground: an island-shaped slab of grass (or sand or soil), with the road blended in on top
    const gw = W + MARGIN * 2, gh = H + MARGIN * 2;
    const shape = roundedRect(gw, gh, 1.4);
    const groundGeo = new THREE.ShapeGeometry(shape, 12).rotateX(-Math.PI / 2);
    worldUV(groundGeo, 4);
    const ground = this.groundMesh = new THREE.Mesh(groundGeo, groundMaterial(pal.ground, pal.groundTint, this.tier));
    ground.receiveShadow = true;
    m.add(ground);
    const road = this.roadMesh = new THREE.Mesh(worldUV(new THREE.PlaneGeometry(W, H, 1, 1).rotateX(-Math.PI / 2), 1.8), roadMaterial(pal.path, pal.pathTint, roadMask(game), this.tier));
    road.position.y = 0.006;
    road.receiveShadow = true;
    road.renderOrder = 1;
    m.add(road);
    // a faint grid on the buildable cells; stronger while placing a tower
    this.grid = new THREE.Mesh(new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: gridTexture(game), transparent: true, opacity: 0.07, depthWrite: false, color: '#fff6dc' }));
    this.grid.position.y = 0.012;
    this.grid.renderOrder = 2;
    m.add(this.grid);
    // cliffs under the island
    const cliff = new THREE.Mesh(cliffGeometry(shape, game.map.id), mats().cliff || cliffMaterial());
    cliff.receiveShadow = true;
    cliff.castShadow = false;
    m.add(cliff);

    // gates and core
    this.gates = game.map.paths.map((pts) => {
      const g = makeGate(pal.flow);
      const [x, y] = pts[0], [nx, ny] = pts[1];
      g.position.set(wx(x) - Math.sign(nx - x) * 0.35, 0, wz(y) - Math.sign(ny - y) * 0.35);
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

    // trees around the edge of the island
    this.addTrees(m, game, pal);
    if (this.props) this.dress();
    this.setSelected(null);
    this.setHover(null);
  }

  /** Rocks on the blocked cells, and props and foliage around the edge (needs the props file). */
  dress() {
    const game = this.game, m = this.mapGroup, P = this.props, pal = this.pal;
    if (!game || !P) return;
    this.dressed = true;
    const rnd = rng(hash(game.map.id) + 7);
    const place = {};   // prop name -> [matrix]
    const put = (name, x, z, s, ry = rnd() * Math.PI * 2, y = 0) => {
      if (!P[name]) return;
      tmp.position.set(x, y, z); tmp.rotation.set(0, ry, 0); tmp.scale.setScalar(s); tmp.updateMatrix();
      (place[name] || (place[name] = [])).push(tmp.matrix.clone());
    };
    // blocked cells: a boulder or two, with glowing crystals growing between them
    const crystals = [];
    game.map.rocks.forEach(([x, y], i) => {
      put(i % 2 ? 'rock_a' : 'rock_b', wx(x), wz(y), 0.55 + rnd() * 0.15);
      put(i % 2 ? 'rock_b' : 'rock_a', wx(x) + (rnd() - 0.5) * 0.5, wz(y) + (rnd() - 0.5) * 0.5, 0.25 + rnd() * 0.1);
      for (let k = 0; k < 3; k++) crystals.push([wx(x) + (rnd() - 0.5) * 0.6, wz(y) + (rnd() - 0.5) * 0.6, 0.5 + rnd() * 0.6, rnd() - 0.5, rnd() - 0.5]);
    });
    // the island's edge: scattered foliage, rocks and a few camp props near the gates and core
    const desert = game.map.id === 'spiral';
    const edge = edgePoints(rnd, (desert ? 46 : 60) >> (this.tier === 0 ? 1 : 0));
    edge.forEach(([x, z], i) => {
      const r = rnd();
      if (r < 0.32) put(desert ? 'succulent' : 'shrub', x, z, 0.8 + rnd() * 0.6);
      else if (r < 0.52) put(desert ? 'succulent' : 'bush', x, z, 0.9 + rnd() * 0.6);
      else if (r < 0.68) put(desert ? 'rock_b' : 'fern', x, z, desert ? 0.3 + rnd() * 0.3 : 0.9 + rnd() * 0.5);
      else if (r < 0.84) put(i % 2 ? 'rock_a' : 'rock_b', x, z, 0.3 + rnd() * 0.45);
      else put('stump', x, z, 0.6 + rnd() * 0.3);
    });
    const [cx, cy] = game.core;
    const camp = [['barrels', 0.55], ['crate', 0.4], ['lantern', 0.9], ['crate', 0.32]];
    const spots = this.gates.map((g) => [g.position.x, g.position.z]).concat([[wx(cx), wz(cy)]]);
    spots.forEach(([x, z], j) => {
      const [name, s] = camp[j % camp.length];
      const [px, pz] = nearestFree(game, x, z, rnd);
      if (px != null) put(name, px, pz, s);
    });
    for (const [name, list] of Object.entries(place)) {
      for (const part of P[name]) {
        const inst = new THREE.InstancedMesh(part.geometry, part.material, list.length);
        list.forEach((mx, i) => inst.setMatrixAt(i, mx));
        inst.castShadow = !FOLIAGE.has(name) || this.tier >= 2;
        inst.receiveShadow = true;
        inst.computeBoundingSphere();
        inst.userData.shared = true;     // the prop's geometry is reused by every map
        m.add(inst);
      }
    }
    // the crystals
    if (crystals.length) {
      const geo = new THREE.OctahedronGeometry(0.09, 0).scale(1, 2.6, 1).translate(0, 0.12, 0);
      const mat = new THREE.MeshStandardMaterial({ color: col(pal.crystal).multiplyScalar(0.6), emissive: col(pal.crystal), emissiveIntensity: 1.6, roughness: 0.15, metalness: 0, flatShading: true });
      const inst = new THREE.InstancedMesh(geo, mat, crystals.length);
      crystals.forEach(([x, z, s, a, b], i) => { tmp.position.set(x, 0, z); tmp.rotation.set(a * 0.7, rnd() * 6, b * 0.7); tmp.scale.setScalar(s); tmp.updateMatrix(); inst.setMatrixAt(i, tmp.matrix); });
      inst.castShadow = true;
      m.add(inst);
    }
  }

  addTrees(m, game, pal) {
    const rnd = rng(hash(game.map.id));
    const spots = edgePoints(rnd, this.tier === 0 ? 10 : 16, 0.55);
    if (!spots.length) return;
    // a handful of tree shapes, each instanced
    const kinds = [0, 1, 2].map((i) => treeGeometry(i + 3 + hash(game.map.id) % 5, game.map.id === 'spiral' ? 0.8 : 1));
    const trunkMat = new THREE.MeshStandardMaterial({ color: pal.trunk, roughness: 0.9 });
    const leafMat = addWind(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0, normalMap: texture(`${ROOT}tex/grass_nor.webp`), normalScale: new THREE.Vector2(0.8, 0.8) }), this.tier >= 1 ? 0.05 : 0);
    kinds.forEach((k, ki) => {
      const mine = spots.filter((_, i) => i % 3 === ki);
      if (!mine.length) return;
      const trunk = new THREE.InstancedMesh(k.trunk, trunkMat, mine.length);
      const canopy = new THREE.InstancedMesh(k.canopy, leafMat, mine.length);
      const c = new THREE.Color();
      mine.forEach(([x, z], i) => {
        tmp.position.set(x, 0, z); tmp.rotation.set(0, rnd() * 6.28, 0); tmp.scale.setScalar(0.85 + rnd() * 0.45); tmp.updateMatrix();
        trunk.setMatrixAt(i, tmp.matrix); canopy.setMatrixAt(i, tmp.matrix);
        canopy.setColorAt(i, c.set(pal.leaf[Math.floor(rnd() * pal.leaf.length)]));
      });
      for (const o of [trunk, canopy]) { o.castShadow = o.receiveShadow = true; o.computeBoundingSphere(); m.add(o); }
    });
  }

  // ---------------------------------------------------------------- UI helpers
  /** Show the cursor on a cell; with a tower kind, also a ghost tower and its range. */
  setHover(cell, kind = null, ok = true) {
    if (this.ghost) { this.scene.remove(this.ghost); this.ghost = null; }
    if (this.grid) this.grid.material.opacity = kind ? 0.45 : 0.07;
    if (!cell) { this.hover.visible = false; if (!this.selected) this.rangeRing.visible = this.rangeDisc.visible = false; return; }
    const [x, y] = cell;
    this.hover.visible = true;
    this.hover.position.set(wx(x), 0.03, wz(y));
    this.hover.material.color.set(ok ? '#fff2c8' : '#ff4d6d');
    if (kind) {
      this.ghost = makeTower(kind, 0);
      this.ghost.position.set(wx(x), 0, wz(y));
      this.ghost.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.55; o.castShadow = false; } });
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
    this.rangeRing.material.color.copy(col(c)).multiplyScalar(1.3);
    this.rangeDisc.material.color.set(c);
  }

  /** The cell under a screen point, or null. */
  pickCell(px, py) {
    const ndc = new THREE.Vector2((px / this.view.w) * 2 - 1, 1 - (py / this.view.h) * 2);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit)) return null;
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
          this.particles.ring(wx(e.tower.x), 0.2, wz(e.tower.y), 22, c);
          this.debris.burst(wx(e.tower.x), 0.05, wz(e.tower.y), 14, ['#8a7a66', '#b8a88f', '#6a5a48'], 2.2, 0.5, 9);
          break;
        }
        case 'sell':
          this.particles.burst(wx(e.tower.x), 0.4, wz(e.tower.y), 16, ['#ffd23d', '#ffffff'], 3, 0.6);
          this.debris.burst(wx(e.tower.x), 0.2, wz(e.tower.y), 16, ['#8a7a66', '#6a5a48'], 2.6, 0.6, 9);
          break;
        case 'fire': {
          const g = this.towerMeshes.get(e.tower.id);
          if (g) { g.userData.kick = 1; this.flash(g, e.tower.kind); }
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
          this.particles.burst(wx(e.x), 0.25, wz(e.y), 12, ['#ffb36b', '#ff6a2a', '#fff0c0'], 3.5, 0.5, 6);
          this.debris.burst(wx(e.x), 0.1, wz(e.y), 14, ['#3a302a', '#5a4a3a', '#2a2420'], 3.2, 0.7, 10);
          this.shake(0.06);
          break;
        case 'hit': this.particles.burst(wx(e.x), 0.35, wz(e.y), 3, ['#bff8ff'], 1.6, 0.22, 2); break;
        case 'kill': {
          const L = ENEMY_LOOK[e.enemy.type];
          const big = L.size;
          this.particles.burst(wx(e.enemy.x), L.y, wz(e.enemy.y), Math.round(6 * big) + 4, [L.color, '#ffffff'], 2.4 + big, 0.5, 5);
          this.debris.burst(wx(e.enemy.x), L.y, wz(e.enemy.y), Math.round(8 * big) + 4, ['#3c3f48', '#5c606b', col(L.color).multiplyScalar(0.35).getStyle()], 2.6 + big, 0.7, 10);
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

  /** A muzzle flash at the tip of a tower's gun. */
  flash(g, kind) {
    const u = g.userData;
    if (!u.muzzle || kind === 'arc' || kind === 'frost') return;
    const [mx, my, mz] = u.muzzle;
    const yaw = u.yaw || 0;
    const f = this.take(this.flashPool, () => new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    f.material.color.copy(col(TOWER_LOOK[kind].color)).lerp(new THREE.Color(1, 1, 1), 0.4).multiplyScalar(1.4);
    f.position.set(g.position.x + Math.sin(yaw) * mz, u.head.position.y + my, g.position.z + Math.cos(yaw) * mz);
    f.scale.setScalar(kind === 'mortar' ? 0.5 : 0.3);
    f.material.opacity = 1;
    this.fx.push({ obj: f, t: 0, life: 0.09, kind: 'fade' });
    if (kind === 'mortar') this.debris.burst(f.position.x, f.position.y, f.position.z, 5, ['#6a625a', '#8a827a'], 1.2, 0.8, -0.6);
  }

  beam(t, x, y) {
    const b = this.take(this.beamPool, () => new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1, 8, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: col('#ff6bf0').multiplyScalar(3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    const g = this.towerMeshes.get(t.id);
    const h = g ? g.userData.head.position.y + g.userData.muzzle[1] : 1.1;
    const from = new THREE.Vector3(wx(t.x), h, wz(t.y)), to = new THREE.Vector3(wx(x), 0.3, wz(y));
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
      return new THREE.Line(geo, new THREE.LineBasicMaterial({ color: col('#e2c4ff').multiplyScalar(3.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    });
    const g = this.towerMeshes.get(t.id);
    const pos = l.geometry.attributes.position;
    let n = 0;
    let px = wx(t.x), py = g ? g.userData.head.position.y + g.userData.muzzle[1] : 1.1, pz = wz(t.y);
    pos.setXYZ(n++, px, py, pz);
    for (const [x, y] of points) {
      const tx = wx(x), ty = 0.3, tz = wz(y);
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
    const m = this.take(this.ringPool, () => new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    m.material.color.copy(col(c)).multiplyScalar(1.2);
    m.position.set(wx(x), 0.08, wz(y));
    this.fx.push({ obj: m, t: 0, life: 0.5, kind: 'ring', r });
  }

  blast(x, y, r) {
    const m = this.take(this.blastPool, () => new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: col('#ff9a3d').multiplyScalar(1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    m.position.set(wx(x), 0.05, wz(y));
    this.fx.push({ obj: m, t: 0, life: 0.35, kind: 'blast', r });
  }

  shake(a) { this.shakeAmt = Math.min(0.4, this.shakeAmt + a); }

  // ---------------------------------------------------------------- frame
  update(dt) {
    const g = this.game;
    if (!g) return;
    this.t += dt;
    windUniforms.uWind.value = this.t;
    this.clouds.material.uniforms.uTime.value = this.t;
    if (this.motes) this.motes.material.uniforms.uTime.value = this.t;
    this.updateTowers(dt);
    this.updateEnemies();
    this.updateShots();
    this.updateFx(dt);
    for (const gate of this.gates) {
      const u = gate.userData;
      u.pulse = Math.max(0, (u.pulse || 0) - dt * 3);
      u.disc.material.uniforms.uTime.value = this.t;
      u.disc.material.uniforms.uPulse.value = u.pulse;
    }
    const c = this.core.userData;
    c.crystal.rotation.y = this.t * 0.6;
    c.crystal.position.y = 1.05 + Math.sin(this.t * 1.6) * 0.06;
    c.r1.rotation.set(Math.PI / 2 + Math.sin(this.t) * 0.25, this.t * 0.9, 0);
    c.r2.rotation.set(Math.PI / 2 + Math.cos(this.t * 0.8) * 0.35, -this.t * 0.6, 0);
    this.coreFlash = Math.max(0, this.coreFlash - dt * 2.5);
    const health = g.lives / g.maxLives;
    const cc = c.crystal.material;
    cc.emissive.copy(this.coreColor).lerp(col('#ff2a4a'), 1 - health).lerp(new THREE.Color(1, 1, 1), this.coreFlash * 0.7);
    cc.color.copy(cc.emissive);
    cc.emissiveIntensity = 1.1 + this.coreFlash * 2 + Math.sin(this.t * 2.2) * 0.15;
    this.hover.material.opacity = 0.75 + Math.sin(this.t * 6) * 0.25;
    this.particles.update(dt);
    this.debris.update(dt);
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
        m.position.set(wx(t.x), 0, wz(t.y));
        m.userData.age = 0;
        m.userData.kick = 0;
        m.userData.yaw = Math.atan2(Math.cos(t.aim), Math.sin(t.aim));
        m.userData.baseY = m.userData.head.position.y;
        this.scene.add(m);
        this.towerMeshes.set(t.id, m);
      }
      const u = m.userData;
      u.age += dt;
      const a = Math.min(1, u.age / 0.35);
      m.scale.set(1, easeOutBack(a), 1);
      if (u.head.userData.spin) {
        u.head.rotation.y += dt * (t.kind === 'frost' ? 0.6 : 1.4);
        if (t.kind === 'frost') {
          u.head.children.forEach((o) => {
            if (o.userData.tilt == null) return;
            const k = o.userData.tilt, ang = this.t * (1.2 + k * 0.3) + k * 2.1;
            o.position.set(Math.cos(ang) * 0.32, 0.35 + Math.sin(this.t * 2 + k) * 0.08, Math.sin(ang) * 0.32);
            o.rotation.y = -ang;
          });
        }
      } else {
        const want = Math.atan2(Math.cos(t.aim), Math.sin(t.aim));
        let d = want - u.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        u.yaw += d * Math.min(1, dt * 10);
        u.head.rotation.y = u.yaw;
      }
      // recoil: the head jolts back along its aim and settles
      u.kick = Math.max(0, u.kick - dt * 6);
      const k = u.kick * u.kick;
      u.head.position.x = -Math.sin(u.yaw) * k * 0.07;
      u.head.position.z = -Math.cos(u.yaw) * k * 0.07;
      u.head.position.y = u.baseY - k * 0.02;
    }
    for (const [id, m] of this.towerMeshes) if (!seen.has(id)) { this.scene.remove(m); this.towerMeshes.delete(id); }
    if (this.selected && !g.towers.includes(this.selected)) this.setSelected(null);
    else if (this.selected) this.showRange(this.selected.x, this.selected.y, g.stat(this.selected).range, TOWER_LOOK[this.selected.kind].color);
  }

  updateEnemies() {
    const g = this.game;
    const counts = {};
    for (const k in this.enemyMeshes) counts[k] = 0;
    const c = new THREE.Color(), e2 = new THREE.Color();
    this.camera.getWorldQuaternion(q);
    right.set(1, 0, 0).applyQuaternion(q);
    let b = 0;
    for (const e of g.enemies) {
      const M = this.enemyMeshes[e.type];
      const i = counts[e.type]++;
      if (i >= MAXE) continue;
      const L = ENEMY_LOOK[e.type];
      const ph = this.t * (6 + e.speed * 5) + e.id * 1.7;
      const hop = L.flying ? Math.sin(this.t * 3 + e.id) * 0.12 : Math.abs(Math.sin(ph)) * 0.04 * (e.type === 'titan' ? 2 : 1);
      tmp.position.set(wx(e.x), L.y + hop, wz(e.y));
      tmp.rotation.set(0, Math.atan2(Math.cos(e.dir), Math.sin(e.dir)), L.flying ? 0 : Math.sin(ph) * 0.07);
      if (e.type === 'swarm' || e.type === 'wisp') tmp.rotation.y += Math.sin(this.t * 4 + e.id) * 0.4;
      const pop = e.hitT > 0 ? 1.08 : 1;
      tmp.scale.setScalar(pop);
      tmp.updateMatrix();
      M.body.setMatrixAt(i, tmp.matrix);
      M.eyes.setMatrixAt(i, tmp.matrix);
      c.set(L.color).lerp(e2.set('#2a2c34'), 0.62);
      if (e.slow > 0) c.lerp(e2.set('#d8f6ff'), 0.55);
      if (e.hitT > 0) c.setRGB(2.5, 2.5, 2.5);
      M.body.setColorAt(i, c);
      c.set(L.color).multiplyScalar(e.hitT > 0 ? 4 : 2.6);
      M.eyes.setColorAt(i, c);
      // health bar
      if (e.hp < e.maxHp && b < MAXE) {
        const r = Math.max(0, e.hp / e.maxHp);
        const w = 0.4 + L.size * 0.2;
        const y = L.y + 0.25 + L.size * 0.18 + hop;
        v3.set(wx(e.x), y, wz(e.y));
        tmp.quaternion.copy(q); tmp.position.copy(v3); tmp.scale.set(w + 0.04, 0.1, 1); tmp.updateMatrix();
        this.barBg.setMatrixAt(b, tmp.matrix);
        tmp.position.copy(v3).addScaledVector(right, -(w * (1 - r)) / 2); tmp.scale.set(w * r, 0.06, 1); tmp.updateMatrix();
        this.barFg.setMatrixAt(b, tmp.matrix);
        c.setHSL(0.33 * r, 0.9, 0.5);
        this.barFg.setColorAt(b++, c);
      }
    }
    for (const k in this.enemyMeshes) {
      for (const m of [this.enemyMeshes[k].body, this.enemyMeshes[k].eyes]) {
        m.count = Math.min(MAXE, counts[k]);
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
    this.barBg.count = this.barFg.count = b;
    this.barBg.instanceMatrix.needsUpdate = this.barFg.instanceMatrix.needsUpdate = true;
    if (this.barFg.instanceColor) this.barFg.instanceColor.needsUpdate = true;
  }

  updateShots() {
    let nb = 0, ns = 0;
    for (const s of this.game.shots) {
      if (s.kind === 'bolt' && nb < 200) {
        const dir = s.target ? Math.atan2(s.target.x - s.x, s.target.y - s.y) : 0;
        tmp.position.set(wx(s.x), 0.45, wz(s.y)); tmp.rotation.set(0, dir, 0); tmp.scale.setScalar(1 + s.tower.level * 0.2); tmp.updateMatrix();
        this.bolts.setMatrixAt(nb++, tmp.matrix);
      } else if (s.kind === 'shell' && ns < 80) {
        tmp.position.set(wx(s.x), 0.5 + (s.h || 0), wz(s.y)); tmp.rotation.set(0, 0, 0); tmp.scale.setScalar(1); tmp.updateMatrix();
        this.shells.setMatrixAt(ns++, tmp.matrix);
        if (Math.random() < 0.35) this.debris.add(wx(s.x), 0.5 + (s.h || 0), wz(s.y), 0, 0.2, 0, '#7a726a', 0.5, -0.4);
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
      else if (f.kind === 'blast') { f.obj.scale.setScalar(f.r * (0.3 + 0.7 * easeOut(k))); f.obj.material.opacity = 0.75 * (1 - k); }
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
    this.elev = this.portrait ? 1.02 : 0.94;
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

  /**
   * Portraits of every tower (level 1) for the dock, rendered with this renderer (so the shaders
   * are already compiled) into a float target, then tone-mapped here: {kind: dataURL}.
   */
  towerIcons(size = 112) {
    const r = this.renderer;
    const rt = new THREE.WebGLRenderTarget(size, size, { type: THREE.FloatType, samples: 4 });
    const scene = new THREE.Scene();
    scene.environment = this.scene.environment;
    scene.environmentIntensity = 0.9;
    const sun = new THREE.DirectionalLight(0xfff0dd, 3);
    sun.position.set(-2, 4, 3);
    scene.add(sun, new THREE.HemisphereLight(0xeaf2ff, 0x5a4a3a, scene.environment ? 0.3 : 1.6));
    const cam = new THREE.PerspectiveCamera(26, 1, 0.1, 20);
    const px = new Float32Array(size * size * 4);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d'), img = g.createImageData(size, size);
    const aces = (x) => Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)));
    const srgb = (x) => Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055));
    const out = {};
    const prevTarget = r.getRenderTarget(), prevShadow = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    for (const kind of Object.keys(TOWERS)) {
      const t = makeTower(kind, 0);
      t.userData.head.rotation.y = 0.6;
      scene.add(t);
      const box = new THREE.Box3().setFromObject(t), c = box.getCenter(new THREE.Vector3()), h = box.max.y - box.min.y;
      cam.position.set(c.x + 1.25 * h, c.y + 0.75 * h, c.z + 1.75 * h);
      cam.lookAt(c.x, c.y - h * 0.02, c.z);
      r.setRenderTarget(rt);
      r.setClearColor(0x000000, 0);
      r.clear();
      r.render(scene, cam);
      r.readRenderTargetPixels(rt, 0, 0, size, size, px);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const i = ((size - 1 - y) * size + x) * 4, o = (y * size + x) * 4, a = Math.min(1, px[i + 3]);
        const k = a > 0 ? 1.2 / a : 0;
        img.data[o] = srgb(aces(px[i] * k)); img.data[o + 1] = srgb(aces(px[i + 1] * k)); img.data[o + 2] = srgb(aces(px[i + 2] * k)); img.data[o + 3] = a * 255;
      }
      g.putImageData(img, 0, 0);
      out[kind] = canvas.toDataURL('image/png');
      scene.remove(t);
    }
    r.setRenderTarget(prevTarget);
    r.shadowMap.autoUpdate = prevShadow;
    rt.dispose();
    return out;
  }

  /** Put one of every lazily made thing in the scene, so compileAsync covers its shaders. */
  prewarm() {
    this.warm = new THREE.Group();
    Object.keys(TOWERS).forEach((k, i) => { for (let l = 0; l < 3; l++) { const t = makeTower(k, l); t.position.set(i - 2, -5, l); this.warm.add(t); } });
    this.scene.add(this.warm);
    const fake = { id: -1, x: 0, y: 0, level: 0 };
    this.beam(fake, 1, 1);
    this.lightning(fake, [[1, 1]]);
    this.ring(0, 0, 1, '#ffffff');
    this.blast(0, 0, 1);
    for (const m of Object.values(this.enemyMeshes)) m.body.count = m.eyes.count = 1;
    this.bolts.count = this.shells.count = this.barBg.count = this.barFg.count = 1;
  }

  endPrewarm() { this.scene.remove(this.warm); this.warm = null; }
}

// ------------------------------------------------------------------ ground, road, cliffs
function roundedRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** Set UVs from world x/z, one texture tile every `tile` units. */
function worldUV(geo, tile) {
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / tile, -p.getZ(i) / tile);
  uv.needsUpdate = true;
  return geo;
}

function groundMaterial(name, tint, tier) {
  const m = mats();
  const key = `ground_${name}_${tier > 0}`;
  if (!m[key]) {
    m[key] = new THREE.MeshStandardMaterial({
      map: texture(`${ROOT}tex/${name}_diff.webp`, { srgb: true }), normalMap: tier > 0 ? texture(`${ROOT}tex/${name}_nor.webp`) : null,
      roughnessMap: texture(`${ROOT}tex/${name}_arm.webp`), aoMap: tier > 0 ? texture(`${ROOT}tex/${name}_arm.webp`) : null,
      roughness: 1, metalness: 0, color: tint, normalScale: new THREE.Vector2(1.2, 1.2),
    });
  }
  return m[key];
}

/** The road: cobbles over the ground, faded out at the edges by a mask drawn from the path cells. */
function roadMaterial(name, tint, mask, tier) {
  const mat = new THREE.MeshStandardMaterial({
    map: texture(`${ROOT}tex/${name}_diff.webp`, { srgb: true }), normalMap: tier > 0 ? texture(`${ROOT}tex/${name}_nor.webp`) : null,
    roughnessMap: texture(`${ROOT}tex/${name}_arm.webp`), aoMap: tier > 0 ? texture(`${ROOT}tex/${name}_arm.webp`) : null,
    roughness: 1, metalness: 0, color: tint, normalScale: new THREE.Vector2(1.4, 1.4),
    alphaMap: mask, transparent: true, depthWrite: false,
  });
  mask.repeat.set(1.8 / W, 1.8 / H);
  mask.offset.set(0.5, 0.5);
  return mat;
}

function roadMask(game) {
  const S = 32, c = document.createElement('canvas');
  c.width = W * S; c.height = H * S;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.filter = 'blur(5px)';
  g.fillStyle = '#fff';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (game.grid[y * W + x] !== 1) continue;
    g.fillRect(x * S - 3, y * S - 3, S + 6, S + 6);
  }
  g.filter = 'none';
  // ragged edges: speckle the mask so the cobbles break up into the ground
  const img = g.getImageData(0, 0, c.width, c.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] / 255;
    const n = (Math.sin(i * 0.0137) * 43758.5453) % 1;
    const e = Math.min(1, Math.max(0, (v - 0.5) * 2.2 + 0.5 + (Math.abs(n) - 0.5) * 0.5 * (1 - Math.abs(v - 0.5) * 2)));
    d[i] = d[i + 1] = d[i + 2] = e * 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function gridTexture(game) {
  const S = 64, c = document.createElement('canvas');
  c.width = W * S; c.height = H * S;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (game.grid[y * W + x] !== 0) continue;
    const r = 8, x0 = x * S + 5, y0 = y * S + 5, s = S - 10;
    g.beginPath();
    g.roundRect(x0, y0, s, s, r);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function cliffMaterial() {
  const m = mats();
  m.cliff = new THREE.MeshStandardMaterial({
    map: texture(`${ROOT}tex/cliff_diff.webp`, { srgb: true }), normalMap: texture(`${ROOT}tex/cliff_nor.webp`),
    roughnessMap: texture(`${ROOT}tex/cliff_arm.webp`), roughness: 1, metalness: 0, color: '#d8c8b8',
    normalScale: new THREE.Vector2(1.5, 1.5), flatShading: false,
  });
  return m.cliff;
}

/** The island's underside: rings of the outline shrinking and wobbling down to a rocky point. */
function cliffGeometry(shape, seed) {
  const outline = shape.getSpacedPoints(160);
  outline.pop();
  const n = outline.length;
  // [height, scale of the outline]: a steep earth band under the rim, then a taper to a point
  const PROFILE = [[0.001, 1], [-0.3, 1.0], [-0.75, 0.995], [-1.3, 0.95], [-2.1, 0.84], [-3.1, 0.66], [-4.2, 0.46], [-5.3, 0.26], [-6.3, 0.1], [-6.9, 0.02]];
  const rings = PROFILE.length - 1;
  const rnd = rng(hash(seed) + 3);
  const bumps = Array.from({ length: 12 }, () => [rnd() * 6.28, 1 + Math.floor(rnd() * 5), rnd()]);
  const pos = [], uv = [], idx = [];
  let per = 0;
  for (let i = 0; i < n; i++) per += outline[i].distanceTo(outline[(i + 1) % n]);
  PROFILE.forEach(([y, shrink], r) => {
    let d = 0;
    for (let i = 0; i < n; i++) {
      const p = outline[i];
      const a = Math.atan2(p.y, p.x);
      let wob = 0;
      for (const [ph, fr, amp] of bumps) wob += Math.sin(a * fr + ph + r * 0.7) * amp;
      const k = shrink * (1 + (r >= 3 ? wob * 0.05 : r === 2 ? wob * 0.008 : 0));
      pos.push(p.x * k, y, -p.y * k);
      uv.push((d / per) * 14, -y / 2.2);
      if (i < n - 1) d += p.distanceTo(outline[i + 1]);
    }
  });
  for (let r = 0; r < rings; r++) for (let i = 0; i < n; i++) {
    const a = r * n + i, b = r * n + ((i + 1) % n), c = (r + 1) * n + i, e = (r + 1) * n + ((i + 1) % n);
    idx.push(a, b, c, b, e, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Points on the island's margin (outside the board, inside the edge), at least `gap` apart. */
function edgePoints(rnd, n, gap = 0.35) {
  const out = [];
  for (let tries = 0; out.length < n && tries < n * 30; tries++) {
    const x = (rnd() - 0.5) * (W + MARGIN * 2 - 0.8), z = (rnd() - 0.5) * (H + MARGIN * 2 - 0.8);
    const inBoard = Math.abs(x) < W / 2 + 0.15 && Math.abs(z) < H / 2 + 0.15;
    if (inBoard) continue;
    // keep inside the rounded corners
    const cx = Math.max(0, Math.abs(x) - (W / 2 + MARGIN - 1.4)), cz = Math.max(0, Math.abs(z) - (H / 2 + MARGIN - 1.4));
    if (Math.hypot(cx, cz) > 1.1) continue;
    if (out.some(([a, b]) => Math.hypot(a - x, b - z) < gap)) continue;
    out.push([x, z]);
  }
  return out;
}

/** A free spot just off the board near a world point (for camp props by the gates and core). */
function nearestFree(game, x, z, rnd) {
  for (let k = 0; k < 40; k++) {
    const a = rnd() * 6.28, r = 0.7 + rnd() * 0.6;
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    const cx = Math.round(px + (W - 1) / 2), cy = Math.round(pz + (H - 1) / 2);
    const onBoard = cx >= 0 && cy >= 0 && cx < W && cy < H;
    if (onBoard) continue;
    if (Math.abs(px) > W / 2 + MARGIN - 0.4 || Math.abs(pz) > H / 2 + MARGIN - 0.4) continue;
    return [px, pz];
  }
  return [null, null];
}

// ------------------------------------------------------------------ sky dressing
/** A sea of clouds far below the island, drifting slowly. */
function makeClouds() {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uTop: { value: new THREE.Color('#fff') }, uDeep: { value: new THREE.Color('#99a') } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uTime; uniform vec3 uTop, uDeep; varying vec3 vW;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n(p); p *= 2.03; a *= 0.5; } return s; }
      void main(){
        vec2 p = vW.xz * 0.06 + vec2(uTime * 0.012, uTime * 0.004);
        float c = fbm(p) * 0.7 + fbm(p * 2.7 - uTime * 0.01) * 0.3;
        float puff = smoothstep(0.38, 0.72, c);
        vec3 col = mix(uDeep * 0.8, uTop * 1.15, puff);
        float d = length(vW.xz);
        float a = smoothstep(150.0, 60.0, d) * (0.55 + puff * 0.45);
        gl_FragColor = vec4(col * 1.05, a); }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), mat);
  m.position.y = -9;
  m.renderOrder = -1;
  return m;
}

/** Warm motes of light floating over the island. */
function makeMotes(n) {
  if (!n) return null;
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (Math.random() - 0.5) * (W + 2);
    pos[i * 3 + 1] = 0.3 + Math.random() * 2.2;
    pos[i * 3 + 2] = (Math.random() - 0.5) * (H + 2);
    seed[i] = Math.random() * 100;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uMap: { value: dotTexture() }, uScale: { value: 60 } },
    vertexShader: `uniform float uTime, uScale; attribute float seed; varying float vA;
      void main(){ vec3 p = position;
        p.x += sin(uTime * 0.3 + seed) * 0.4; p.z += cos(uTime * 0.25 + seed * 1.3) * 0.4; p.y += sin(uTime * 0.5 + seed * 2.0) * 0.25;
        vA = 0.5 + 0.5 * sin(uTime * 1.5 + seed * 3.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = uScale * (0.6 + vA * 0.4) / -mv.z; }`,
    fragmentShader: `uniform sampler2D uMap; varying float vA;
      void main(){ vec4 t = texture2D(uMap, gl_PointCoord); gl_FragColor = vec4(vec3(1.0, 0.85, 0.55) * 1.6 * t.a * vA, t.a * vA); }`,
  });
  const p = new THREE.Points(geo, mat);
  p.frustumCulled = false;
  return p;
}

// ------------------------------------------------------------------ textures and helpers
let frameTex;
function frameTexture() {
  if (frameTex) return frameTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff'; g.lineWidth = 5;
  g.beginPath(); g.roundRect(4, 4, 56, 56, 10); g.stroke();
  g.fillStyle = 'rgba(255,255,255,.22)'; g.fill();
  frameTex = new THREE.CanvasTexture(c);
  frameTex.colorSpace = THREE.SRGBColorSpace;
  return frameTex;
}

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function hash(str) { let h = 2166136261; for (const ch of String(str)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }

function disposeTree(o) {
  o.traverse((n) => {
    if (n.isInstancedMesh) n.dispose();
    if (n.geometry && !n.userData.shared) n.geometry.dispose();
  });
}
function easeOut(t) { return 1 - (1 - t) ** 3; }
function easeOutBack(t) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
export { dotTexture };
