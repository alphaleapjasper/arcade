// Glowguard: the 3D view of a game. It owns no rules: each frame it reads a Game (rules.js) and
// shows it, and it turns the game's events into effects (beams, lightning, blasts, bursts).
//
// Everything is made in code: a floating island under a painted sky (which also lights the scene
// through a baked environment map), GPU-generated ground, road and cliff textures, instanced grass
// that moves in the wind, trees with leaf cards, rocks, camp props, articulated enemies, and
// effects built from the shared kit (particles, fireballs, shockwaves, trails, scorch marks and
// flash lights).
import * as THREE from 'three';
import { W, H, TOWERS } from './rules.js';
import { PALETTES, TOWER_LOOK, ENEMY_LOOK, col, glow, mats, makeTower, makeGate, makeCore, setRenderer, mergeByMaterial } from './look.js';
import { dotTexture } from '../shared/particles.js';
import { bake } from '../shared/proc/textures.js';
import { makeSkyDome, bakeEnvironment } from '../shared/proc/sky.js';
import { photoEnvironment, weather } from '../shared/proc/photo.js';
import { rock, tree, grassField, addWind, wind, bevelBox, lathe } from '../shared/proc/shapes.js';
import { FX, Blasts, Decals, Trails, Flashes, SPRITE } from '../shared/proc/fx.js';

const tmp = new THREE.Object3D();
const v3 = new THREE.Vector3();
const q = new THREE.Quaternion();
const right = new THREE.Vector3();
const mA = new THREE.Matrix4(), mB = new THREE.Matrix4();
const MAXE = 220;
const MARGIN = 1.7;          // island ground around the board
export const wx = (x) => x - (W - 1) / 2;
export const wz = (y) => y - (H - 1) / 2;
const envCache = new Map();  // map id -> PMREM texture

export class World {
  constructor(renderer, { tier = 2, preview = false } = {}) {
    this.renderer = renderer;
    setRenderer(renderer);
    this.tier = tier;
    this.preview = preview;
    if (!preview) { renderer.shadowMap.enabled = tier >= 1; renderer.shadowMap.type = THREE.PCFShadowMap; }
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 400);
    this.t = 0;
    this.shakeAmt = 0;
    this.mode = 'play';
    this.orbit = 0;
    // touch zoom and pan (play view only): 1 = the whole board fitted to the screen
    this.zoom = 1;
    this.pan = new THREE.Vector3();
    this.view = { w: 1, h: 1, margins: null };
    this.mapGroup = null;
    this.build();
    this.ready = Promise.resolve();
  }

  /** Everything is made in code now; kept for callers that still ask. */
  loadProps() { return this.ready; }
  whenReady() { return Promise.resolve(); }

  build() {
    const s = this.scene;
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = this.tier >= 1 && !this.preview;
    const sm = this.tier >= 2 ? 4096 : 2048;
    this.sun.shadow.mapSize.set(sm, sm);
    Object.assign(this.sun.shadow.camera, { left: -11.5, right: 11.5, top: 9, bottom: -9, near: 1, far: 60 });
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = this.tier >= 2 ? 4 : 3;
    this.sun.shadow.blurSamples = 16;
    s.add(this.sun, this.sun.target);
    this.fill = new THREE.HemisphereLight(0xdfe8ff, 0x4a3a2a, 0.2);
    s.add(this.fill);

    // enemies: per kind, instanced armour, glowing eyes and cores, and limbs (legs or wings)
    const m = mats();
    this.enemyMeshes = {};
    for (const [k, L] of Object.entries(ENEMY_LOOK)) {
      const bodyMat = m.armour;
      const body = new THREE.InstancedMesh(L.body(), bodyMat, MAXE);
      const eyes = new THREE.InstancedMesh(L.glow(), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAXE);
      const parts = { body, eyes, limbs: null };
      if (L.limbs.length) {
        const limbMat = L.wings
          ? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, emissive: col(L.color), emissiveIntensity: 0.35 })
          : bodyMat;
        parts.limbs = new THREE.InstancedMesh(L.limb(), limbMat, MAXE * L.limbs.length);
      }
      for (const o of [body, eyes, parts.limbs]) { if (!o) continue; o.count = 0; o.frustumCulled = false; o.setColorAt(0, new THREE.Color()); s.add(o); }
      body.castShadow = true;
      if (parts.limbs && !L.wings) parts.limbs.castShadow = true;
      this.enemyMeshes[k] = parts;
    }
    // health bars
    const bar = new THREE.PlaneGeometry(1, 1);
    this.barBg = new THREE.InstancedMesh(bar, new THREE.MeshBasicMaterial({ color: '#120c08', transparent: true, opacity: 0.7, depthWrite: false }), MAXE);
    this.barFg = new THREE.InstancedMesh(bar, new THREE.MeshBasicMaterial({ color: 0xffffff, depthWrite: false }), MAXE);
    this.barFg.setColorAt(0, new THREE.Color());
    for (const o of [this.barBg, this.barFg]) { o.count = 0; o.frustumCulled = false; o.renderOrder = 25; s.add(o); }
    this.barFg.renderOrder = 26;
    // shots: glowing bolts with trails, and iron shells trailing smoke
    this.bolts = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.03, 0.14, 4, 12).rotateX(Math.PI / 2), glow('#bffbff', 4), 200);
    this.shells = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 20, 14), new THREE.MeshStandardMaterial({ color: '#2a2a30', metalness: 0.8, roughness: 0.35, emissive: '#ff6a1a', emissiveIntensity: 0.8 }), 80);
    for (const o of [this.bolts, this.shells]) { o.count = 0; o.frustumCulled = false; s.add(o); }
    this.shells.castShadow = true;
    // effects kit
    const big = this.tier >= 2 ? 1 : this.tier === 1 ? 0.6 : 0.35;
    this.fxAdd = new FX(Math.round(3000 * big));
    this.fxAlpha = new FX(Math.round(1400 * big), { blending: 'alpha' });
    s.add(this.fxAdd.mesh, this.fxAlpha.mesh);
    this.blasts = new Blasts(s, { rings: 20, balls: 10 });
    this.decals = new Decals(s, 40);
    this.trails = new Trails(s, { max: 120, points: 10, width: 0.06 });
    this.arcs = new Trails(s, { max: 16, points: 40, width: 0.045 });
    this.lights = new Flashes(s, this.preview ? 0 : this.tier >= 2 ? 4 : this.tier === 1 ? 2 : 0);
    this.shotTrails = new Map();
    this.beams = [];
    // ambience: motes of light drifting over the island
    this.motes = makeMotes(this.tier >= 2 ? 110 : this.tier === 1 ? 60 : 0);
    if (this.motes) s.add(this.motes);
    // placement and selection
    this.hover = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: frameTexture(), transparent: true, depthWrite: false }));
    this.hover.visible = false;
    this.hover.renderOrder = 3;
    this.ghost = null;
    this.rangeRing = new THREE.Mesh(new THREE.RingGeometry(0.965, 1, 128).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false }));
    this.rangeDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 128).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, depthWrite: false }));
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
    this.zoom = 1; this.pan.set(0, 0, 0);
    this.game = game;
    this.t = 0;
    const pal = PALETTES[game.map.id] || PALETTES.valley;
    this.pal = pal;
    if (this.mapGroup) { this.scene.remove(this.mapGroup); disposeTree(this.mapGroup); }
    for (const g of this.towerMeshes.values()) this.scene.remove(g);
    this.towerMeshes.clear();
    this.clearFx();
    const m = this.mapGroup = new THREE.Group();
    this.scene.add(m);

    // sky and light: a painted dome, and the same sky baked into the environment map
    if (this.sky) { this.scene.remove(this.sky.mesh); this.sky.mesh.geometry.dispose(); this.sky.mesh.material.dispose(); }
    this.sky = makeSkyDome(pal.sky);
    this.scene.add(this.sky.mesh);
    if (!envCache.has(game.map.id)) envCache.set(game.map.id, bakeEnvironment(this.renderer, pal.sky, { ground: pal.cloud[1] }));
    this.scene.environment = envCache.get(game.map.id); if (!this.preview) this.photograph(game.map.id, pal);
    this.scene.environmentIntensity = pal.env;
    this.sun.color.set(pal.sun);
    this.sun.intensity = pal.sunI;
    this.sun.position.set(...pal.sky.sunDir).normalize().multiplyScalar(30);
    this.clouds.material.uniforms.uTop.value.set(pal.cloud[0]);
    this.clouds.material.uniforms.uDeep.value.set(pal.cloud[1]);

    // ground: an island-shaped slab of grass (or sand or soil), with the road blended in on top
    const gw = W + MARGIN * 2, gh = H + MARGIN * 2;
    const shape = roundedRect(gw, gh, 1.4);
    const groundGeo = new THREE.ShapeGeometry(shape, 16).rotateX(-Math.PI / 2);
    worldUV(groundGeo, 3);
    const gset = bake(this.renderer, pal.ground[0], pal.ground[1]);
    const ground = this.groundMesh = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial(gset.params({ metalness: 0, normalScale: new THREE.Vector2(1.2, 1.2) })));
    ground.receiveShadow = true;
    m.add(ground);
    const pset = bake(this.renderer, pal.path[0], pal.path[1]);
    const mask = roadMask(game);
    mask.repeat.set(2 / W, 2 / H);
    mask.offset.set(0.5, 0.5);
    const road = this.roadMesh = new THREE.Mesh(worldUV(new THREE.PlaneGeometry(W, H, 1, 1).rotateX(-Math.PI / 2), 2),
      new THREE.MeshStandardMaterial(pset.params({ metalness: 0, normalScale: new THREE.Vector2(1.4, 1.4), alphaMap: mask, transparent: true, depthWrite: false })));
    road.position.y = 0.006;
    road.receiveShadow = true;
    road.renderOrder = 1;
    m.add(road);
    // a faint grid on the buildable cells; stronger while placing a tower
    this.grid = new THREE.Mesh(new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: gridTexture(game), transparent: true, opacity: 0.06, depthWrite: false, color: '#fff6dc' }));
    this.grid.position.y = 0.012;
    this.grid.renderOrder = 2;
    m.add(this.grid);
    // cliffs under the island
    const rset = bake(this.renderer, 'rock', { a: pal.rock[0], b: pal.rock[1], d: pal.rock[2] });
    const cliff = new THREE.Mesh(cliffGeometry(shape, game.map.id), new THREE.MeshStandardMaterial(rset.params({ metalness: 0, normalScale: new THREE.Vector2(1.5, 1.5) })));
    cliff.receiveShadow = true;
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

    this.dress(m, game, pal);
    this.setSelected(null);
    this.setHover(null);
  }

  /** Once its picture is here, light the map with a real sky. */
  photograph(id, pal) {
    if (this.lit?.has(id)) return; (this.lit ||= new Set()).add(id);
    photoEnvironment(this.renderer, pal.light[0], { gain: pal.light[1], tint: pal.sun }).then((env) => { envCache.get(id)?.dispose(); envCache.set(id, env); if (this.pal === pal) this.scene.environment = env; }).catch((err) => { this.lit.delete(id); console.warn('light:', err); });
  }

  /** Rocks and crystals on the blocked cells; trees, bushes, grass, rocks and camp props around the edge. */
  dress(m, game, pal) {
    const rnd = rng(hash(game.map.id) + 7);
    const desert = game.map.id === 'spiral';
    const rset = bake(this.renderer, 'rock', { a: pal.rock[0], b: pal.rock[1], d: pal.rock[2], scale: 0.5, seed: 3 });
    const rockMat = new THREE.MeshStandardMaterial(rset.params({ metalness: 0, normalScale: new THREE.Vector2(1.3, 1.3) }));
    const rockGeos = [0, 1, 2, 3].map((i) => rock(hash(game.map.id) % 97 + i * 13, { size: 1, detail: this.tier >= 1 ? 4 : 3 }));
    const rocks = [[], [], [], []];
    const putRock = (x, z, s, y = 0) => {
      tmp.position.set(x, y - s * 0.1, z); tmp.rotation.set((rnd() - 0.5) * 0.3, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.3); tmp.scale.set(s * (0.9 + rnd() * 0.3), s * (0.7 + rnd() * 0.4), s * (0.9 + rnd() * 0.3)); tmp.updateMatrix();
      rocks[Math.floor(rnd() * 4)].push(tmp.matrix.clone());
    };
    // blocked cells: a boulder or two, with glowing crystals growing between them
    const crystals = [];
    game.map.rocks.forEach(([x, y]) => {
      putRock(wx(x), wz(y), 0.38 + rnd() * 0.08);
      putRock(wx(x) + (rnd() - 0.5) * 0.55, wz(y) + (rnd() - 0.5) * 0.55, 0.16 + rnd() * 0.08);
      for (let k = 0; k < 3; k++) crystals.push([wx(x) + (rnd() - 0.5) * 0.6, wz(y) + (rnd() - 0.5) * 0.6, 0.5 + rnd() * 0.6, rnd() - 0.5, rnd() - 0.5]);
    });
    // trees and bushes around the edge
    const spots = edgePoints(rnd, this.tier === 0 ? 12 : desert ? 12 : 20, 0.7);
    const treeKinds = [0, 1, 2].map((i) => tree(hash(game.map.id) % 50 + i * 7 + 1, desert
      ? { height: 1.3 + i * 0.25, spread: 0.55, cards: 34, cardSize: 0.42, kind: i === 2 ? 'pine' : 'round', lean: 0.25 }
      : { height: 1.7 + i * 0.35, spread: 0.75, cards: this.tier >= 1 ? 60 : 38, cardSize: 0.5, kind: game.map.id === 'rivers' && i === 2 ? 'pine' : 'round' }));
    const bush = tree(hash(game.map.id) % 31 + 5, { height: 0.25, spread: 0.32, cards: 22, cardSize: 0.36, branches: 3 });
    const bark = bake(this.renderer, 'bark', { a: pal.trunk[0], b: pal.trunk[1], scale: 0.5 });
    const trunkMat = new THREE.MeshStandardMaterial(bark.params({ metalness: 0 }));
    const lset = bake(this.renderer, 'leaves', { a: pal.leaf[0], b: pal.leaf[1], scale: 0.5 });
    const leafMat = addWind(new THREE.MeshStandardMaterial(lset.params({ metalness: 0, side: THREE.DoubleSide, roughness: 0.85 })), { amount: this.tier >= 1 ? 0.07 : 0 });
    weather(leafMat, { scale: 1.1, grime: 0.25, dirt: '#2c2a14', rough: 0.1, soft: 0.9 }); weather(rockMat, { scale: 1.6, wear: 0.35, bare: '#b9b0a0', grime: 0.5, dirt: '#3a4228', dust: 0.25, bump: 0.006, grain: 20 });
    weather(this.groundMesh.material, { scale: 0.45, grime: 0.35, dirt: '#3a3322', rough: 0.1 }); weather(this.roadMesh.material, { scale: 0.8, grime: 0.45, dirt: '#3b382a', dust: 0.25, rough: 0.16 });
    const lists = [[], [], []], bushes = [];
    spots.forEach(([x, z], i) => {
      tmp.position.set(x, 0, z); tmp.rotation.set(0, rnd() * 6.28, 0); tmp.scale.setScalar(0.8 + rnd() * 0.5); tmp.updateMatrix();
      lists[i % 3].push(tmp.matrix.clone());
    });
    const edge = edgePoints(rnd, (desert ? 50 : 70) >> (this.tier === 0 ? 1 : 0), 0.32);
    const camp = [];
    edge.forEach(([x, z]) => {
      const r = rnd();
      if (r < 0.45) { tmp.position.set(x, 0, z); tmp.rotation.set(0, rnd() * 6.28, 0); tmp.scale.setScalar(0.7 + rnd() * 0.7); tmp.updateMatrix(); bushes.push(tmp.matrix.clone()); }
      else if (r < 0.8) putRock(x, z, 0.1 + rnd() * 0.22);
    });
    const [cx, cy] = game.core;
    const campSpots = this.gates.map((g) => [g.position.x, g.position.z]).concat([[wx(cx), wz(cy)]]);
    campSpots.forEach(([x, z], j) => {
      for (let k = 0; k < 2; k++) {
        const [px, pz] = nearestFree(game, x, z, rnd);
        if (px != null) camp.push([px, pz, (j + k) % 3, rnd() * 6.28]);
      }
    });
    const inst = (geo, mat, list, shadow = true) => {
      if (!list.length) return null;
      const o = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((mx, i) => o.setMatrixAt(i, mx));
      o.castShadow = shadow; o.receiveShadow = true;
      o.computeBoundingSphere();
      m.add(o);
      return o;
    };
    treeKinds.forEach((t, i) => { inst(t.trunk, trunkMat, lists[i]); inst(t.leaves, leafMat, lists[i]); });
    inst(bush.leaves, leafMat, bushes, this.tier >= 2);
    rockGeos.forEach((g, i) => inst(g, rockMat, rocks[i]));
    // camp props: crates, barrels and a lantern post
    const props = campProps();
    const campLists = [[], [], []];
    camp.forEach(([x, z, k, a]) => { tmp.position.set(x, 0, z); tmp.rotation.set(0, a, 0); tmp.scale.setScalar(1); tmp.updateMatrix(); campLists[k].push(tmp.matrix.clone()); });
    props.forEach((parts, k) => parts.forEach(({ geometry, material }) => inst(geometry, material, campLists[k])));
    // grass on the island's margin, swaying in the wind
    if (this.tier >= 1) {
      const n = (this.tier >= 2 ? 16000 : 8000) * (desert ? 0.35 : 1);
      const grass = grassField(Math.round(n), (r) => {
        const x = (r() - 0.5) * (W + MARGIN * 2 - 0.3), z = (r() - 0.5) * (H + MARGIN * 2 - 0.3);
        if (Math.abs(x) < W / 2 + 0.05 && Math.abs(z) < H / 2 + 0.05) return null;
        const ccx = Math.max(0, Math.abs(x) - (W / 2 + MARGIN - 1.4)), ccz = Math.max(0, Math.abs(z) - (H / 2 + MARGIN - 1.4));
        if (Math.hypot(ccx, ccz) > 1.3) return null;
        return [x, z];
      }, { seed: hash(game.map.id) % 1000, root: pal.grass[0], tip: pal.grass[1], height: desert ? 0.22 : 0.3 });
      m.add(grass);
    }
    // the crystals
    if (crystals.length) {
      const geo = new THREE.OctahedronGeometry(0.09, 0).scale(1, 2.6, 1).translate(0, 0.12, 0);
      const mat = new THREE.MeshPhysicalMaterial({ color: col(pal.crystal).multiplyScalar(0.6), emissive: col(pal.crystal), emissiveIntensity: 0.4, roughness: 0.08, metalness: 0, clearcoat: 1, flatShading: true });
      const o = new THREE.InstancedMesh(geo, mat, crystals.length);
      crystals.forEach(([x, z, s, a, b], i) => { tmp.position.set(x, 0, z); tmp.rotation.set(a * 0.7, rnd() * 6, b * 0.7); tmp.scale.setScalar(s); tmp.updateMatrix(); o.setMatrixAt(i, tmp.matrix); });
      o.castShadow = true;
      m.add(o);
    }
  }

  // ---------------------------------------------------------------- UI helpers
  /** Show the cursor on a cell; with a tower kind, also a ghost tower and its range. */
  setHover(cell, kind = null, ok = true) {
    if (this.ghost) { this.scene.remove(this.ghost); this.ghost = null; }
    if (this.grid) this.grid.material.opacity = kind ? 0.45 : 0.06;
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
    const A = this.fxAdd, B = this.fxAlpha;
    for (const e of evs) {
      switch (e.type) {
        case 'build': case 'upgrade': {
          const c = TOWER_LOOK[e.tower.kind].color, p = [wx(e.tower.x), 0.05, wz(e.tower.y)];
          this.blasts.ring(p, { color: c, size: 2.2, dur: 0.6, glow: 2.5 });
          B.burst(p, 14, { frame: SPRITE.smoke, color: ['#9a8a74', '#c8b8a0'], alpha: [0.7, 0], size: [0.3, 0.9], speed: [1, 2.4], up: 0.15, cone: 0.3, life: 1.1, drag: 3, spread: 0.6 });
          B.burst(p, 10, { frame: SPRITE.chunk, color: ['#8a7a66', '#6a5a48'], alpha: [1, 1], size: 0.07, speed: [1.5, 3], up: 0.8, life: 0.9, grav: 12, floor: 0.02, bounce: 0.35, spin: 8 });
          A.burst([p[0], 0.4, p[2]], 24, { frame: SPRITE.star, color: [c, '#ffffff'], glow: 2, size: [0.18, 0.02], speed: [0.5, 2], up: 0.9, life: 0.9, drag: 2 });
          break;
        }
        case 'sell': {
          const p = [wx(e.tower.x), 0.4, wz(e.tower.y)];
          A.burst(p, 26, { frame: SPRITE.star, color: ['#ffe08a', '#ffb13b'], glow: 2.5, size: [0.2, 0.03], speed: [1.5, 4], up: 0.7, life: 0.9, grav: 3 });
          B.burst([p[0], 0.1, p[2]], 12, { frame: SPRITE.smoke, color: ['#9a8a74', '#c8b8a0'], alpha: [0.7, 0], size: [0.3, 1], speed: [0.8, 2], up: 0.3, life: 1.2, drag: 3, spread: 0.5 });
          break;
        }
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
        case 'frost': {
          const p = [wx(e.tower.x), 0.06, wz(e.tower.y)];
          this.blasts.ring(p, { color: '#8fe9ff', size: e.range * 2, dur: 0.6, width: 0.06, glow: 2 });
          for (let i = 0; i < 28; i++) {
            const a = (i / 28) * Math.PI * 2;
            A.spawn({ pos: [p[0] + Math.cos(a) * 0.4, 0.25, p[2] + Math.sin(a) * 0.4], vel: [Math.cos(a) * e.range * 1.6, 0.3, Math.sin(a) * e.range * 1.6], frame: SPRITE.star, color: ['#e8fbff', '#6fd8ff'], glow: 1.8, size: [0.16, 0.05], life: 0.55, drag: 2.5, spin: 3 });
          }
          B.burst(p, 8, { frame: SPRITE.smoke, color: ['#dff6ff', '#a8d8f0'], alpha: [0.45, 0], size: [0.4, 1.4], speed: [1, 2.5], up: 0.1, cone: 0.2, life: 1, drag: 2.5, spread: 0.6 });
          break;
        }
        case 'blast': this.blast(e.x, e.y, e.r); break;
        case 'hit': {
          const p = [wx(e.x), 0.4, wz(e.y)];
          A.burst(p, 5, { frame: SPRITE.spark, color: ['#dffcff', '#29e7ff'], glow: 2.5, size: 0.04, stretch: 0.05, speed: [2, 4], life: 0.25, grav: 6 });
          A.spawn({ pos: p, frame: SPRITE.glow, color: '#bff8ff', glow: 1.5, size: [0.35, 0.1], life: 0.12 });
          break;
        }
        case 'kill': {
          const L = ENEMY_LOOK[e.enemy.type], k = L.size, p = [wx(e.enemy.x), L.y, wz(e.enemy.y)];
          const armour = col(L.color).lerp(col('#2a2c34'), 0.6).getStyle();
          A.spawn({ pos: p, frame: SPRITE.glow, color: L.color, glow: 2.5, size: [0.4 * k, 1.2 * k], life: 0.25 });
          this.blasts.ring([p[0], 0.05, p[2]], { color: L.color, size: 1.2 + k, dur: 0.45, glow: 2 });
          A.burst(p, Math.round(8 * k) + 6, { frame: SPRITE.spark, color: ['#ffffff', L.color], glow: 3, size: 0.035, stretch: 0.05, speed: [2, 5], life: 0.5, grav: 8 });
          B.burst(p, Math.round(6 * k) + 4, { frame: SPRITE.chunk, color: [armour, '#22242a'], alpha: [1, 1], size: 0.06 * Math.sqrt(k) + 0.03, speed: [1.5, 3.5], up: 0.7, life: 1.1, grav: 12, floor: 0.03, bounce: 0.4, spin: 10 });
          B.burst(p, Math.round(3 * k) + 2, { frame: SPRITE.smoke, color: ['#3a3640', '#6a6670'], alpha: [0.55, 0], size: [0.3 * k, 0.9 * k], speed: [0.3, 1], up: 0.8, life: 1.2, drag: 2 });
          if (k > 2) { this.shake(0.25); this.decals.add([p[0], 0, p[2]], 1.6, 6); this.lights.flash(p, L.color, { intensity: 20, range: 5 }); }
          break;
        }
        case 'leak': {
          this.coreFlash = 1;
          this.shake(0.18);
          const p = [this.core.position.x, 1, this.core.position.z];
          this.blasts.ring([p[0], 0.06, p[2]], { color: '#ff4d6d', size: 4, dur: 0.7, glow: 2.5 });
          A.burst(p, 30, { frame: SPRITE.spark, color: ['#ffffff', '#ff4d6d'], glow: 3, size: 0.05, stretch: 0.06, speed: [2, 6], life: 0.7, grav: 5 });
          this.lights.flash(p, '#ff4d6d', { intensity: 25, range: 6, dur: 0.35 });
          break;
        }
        case 'spawn': {
          const g = this.gates[e.enemy.path];
          if (g) {
            g.userData.pulse = 1;
            v3.set(0, 0.72, 0).applyMatrix4(g.matrixWorld);
            A.burst(v3, 6, { frame: SPRITE.glow, color: this.pal.flow, glow: 1.5, size: [0.2, 0.02], speed: [0.3, 1], life: 0.5 });
          }
          break;
        }
      }
    }
  }

  /** A muzzle flash at the tip of a tower's gun, with a light that briefly lights the board. */
  flash(g, kind) {
    const u = g.userData;
    if (!u.muzzle || kind === 'arc' || kind === 'frost') return;
    const [mx, my, mz] = u.muzzle;
    const yaw = u.yaw || 0, fx = Math.sin(yaw), fz = Math.cos(yaw);
    const p = [g.position.x + fx * mz, u.head.position.y + my, g.position.z + fz * mz];
    const c = TOWER_LOOK[kind].color;
    const A = this.fxAdd;
    A.spawn({ pos: p, frame: SPRITE.glow, color: '#ffffff', glow: 2, size: [kind === 'mortar' ? 0.6 : 0.32, 0.1], life: 0.08 });
    A.spawn({ pos: p, frame: SPRITE.flame, color: [c, '#ffffff'], glow: 2.2, size: [0.3, 0.12], life: 0.07, rot: Math.atan2(fz, fx) });
    for (let i = 0; i < 4; i++) A.spawn({ pos: p, vel: [fx * (3 + Math.random() * 3) + (Math.random() - 0.5), 0.5 + Math.random(), fz * (3 + Math.random() * 3) + (Math.random() - 0.5)], frame: SPRITE.spark, color: ['#ffffff', c], glow: 2.5, size: 0.03, stretch: 0.04, life: 0.2, grav: 4 });
    this.lights.flash(p, c, { intensity: kind === 'mortar' ? 18 : 10, range: 3.5, dur: 0.12 });
    if (kind === 'mortar') this.fxAlpha.burst(p, 6, { frame: SPRITE.smoke, color: ['#d8d0c8', '#8a827a'], alpha: [0.6, 0], size: [0.2, 0.8], speed: [0.4, 1.2], up: 0.9, life: 1.4, drag: 2 });
  }

  beam(t, x, y) {
    let b = this.beams.find((o) => !o.visible);
    if (!b) {
      b = new THREE.Group();
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 10, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: col('#ffffff').multiplyScalar(4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      const halo = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 14, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: col('#ff6bf0').multiplyScalar(2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      b.add(core, halo);
      b.userData = { t: 1, life: 0.2 };
      this.beams.push(b);
      this.scene.add(b);
    }
    const g = this.towerMeshes.get(t.id);
    const h = g ? g.userData.head.position.y + g.userData.muzzle[1] : 1.1;
    const from = new THREE.Vector3(wx(t.x), h, wz(t.y)), to = new THREE.Vector3(wx(x), 0.3, wz(y));
    if (g) from.add(new THREE.Vector3(Math.sin(g.userData.yaw) * g.userData.muzzle[2], 0, Math.cos(g.userData.yaw) * g.userData.muzzle[2]));
    b.position.copy(from);
    b.lookAt(to);
    b.scale.set(1 + t.level * 0.45, 1 + t.level * 0.45, from.distanceTo(to));
    b.visible = true;
    b.userData.t = 0;
    const A = this.fxAdd;
    A.burst(to, 10, { frame: SPRITE.spark, color: ['#ffffff', '#ff6bf0'], glow: 3, size: 0.035, stretch: 0.05, speed: [2, 5], life: 0.35, grav: 6 });
    A.spawn({ pos: to, frame: SPRITE.glow, color: '#ff9af5', glow: 2, size: [0.7, 0.2], life: 0.15 });
    this.decals.add([to.x, 0, to.z], 0.5, 2);
    this.lights.flash(to, '#ff6bf0', { intensity: 12, range: 3, dur: 0.15 });
  }

  lightning(t, points) {
    const g = this.towerMeshes.get(t.id);
    let px = wx(t.x), py = g ? g.userData.head.position.y + g.userData.muzzle[1] : 1.1, pz = wz(t.y);
    for (const pass of [0, 1]) {
      const tr = this.arcs.start(pass ? '#ffffff' : '#c08aff', { width: pass ? 0.018 : 0.06, glow: pass ? 3 : 2.4 });
      let ax = px, ay = py, az = pz;
      const pts = [[ax, ay, az]];
      for (const [x, y] of points) {
        const tx = wx(x), ty = 0.3, tz = wz(y);
        for (let k = 1; k <= 6; k++) {
          const f = k / 6, j = k === 6 ? 0 : 0.16;
          pts.push([ax + (tx - ax) * f + (Math.random() - 0.5) * j, ay + (ty - ay) * f + (Math.random() - 0.5) * j, az + (tz - az) * f + (Math.random() - 0.5) * j]);
        }
        ax = tx; ay = ty; az = tz;
      }
      for (const p of pts.slice(0, 40)) this.arcs.push(tr, { x: p[0], y: p[1], z: p[2] });
      this.arcs.end(tr);
    }
    for (const [x, y] of points) {
      const p = [wx(x), 0.3, wz(y)];
      this.fxAdd.burst(p, 5, { frame: SPRITE.spark, color: ['#ffffff', '#b36bff'], glow: 3, size: 0.03, stretch: 0.05, speed: [1.5, 4], life: 0.3, grav: 4 });
      this.fxAdd.spawn({ pos: p, frame: SPRITE.glow, color: '#d7a6ff', glow: 2, size: [0.5, 0.15], life: 0.15 });
    }
    if (points.length) this.lights.flash([wx(points[0][0]), 0.6, wz(points[0][1])], '#b36bff', { intensity: 14, range: 4, dur: 0.15 });
  }

  blast(x, y, r) {
    const p = [wx(x), 0.3, wz(y)];
    this.blasts.fireball(p, { size: r * 0.55, dur: 0.75 });
    this.blasts.ring([p[0], 0.05, p[2]], { color: '#ffb060', size: r * 2.2, dur: 0.5, glow: 2.5 });
    this.decals.add([p[0], 0, p[2]], r * 1.3, 7);
    this.fxAdd.burst(p, 26, { frame: SPRITE.spark, color: ['#fff0c0', '#ff6a1a'], glow: 3, size: 0.04, stretch: 0.06, speed: [3, 8], up: 0.6, life: 0.7, grav: 9 });
    this.fxAdd.burst(p, 8, { frame: SPRITE.flame, color: ['#ffd080', '#ff4a10'], glow: 2, size: [0.5, 0.1], speed: [0.5, 1.5], up: 0.9, life: 0.4 });
    this.fxAlpha.burst(p, 10, { frame: SPRITE.smoke, color: ['#3a302a', '#7a706a'], alpha: [0.75, 0], size: [0.4, r * 1.4], speed: [0.6, 1.8], up: 0.7, life: 1.8, drag: 1.8, spread: 0.4 });
    this.fxAlpha.burst(p, 10, { frame: SPRITE.chunk, color: ['#4a3a2e', '#2a2420'], alpha: [1, 1], size: 0.07, speed: [2, 5], up: 0.8, life: 1.2, grav: 12, floor: 0.03, bounce: 0.3, spin: 10 });
    this.lights.flash(p, '#ff9a3d', { intensity: 40, range: 6, dur: 0.3 });
    this.shake(0.08);
  }

  shake(a) { this.shakeAmt = Math.min(0.4, this.shakeAmt + a); }

  clearFx() {
    this.fxAdd.clear(); this.fxAlpha.clear(); this.blasts.clear(); this.decals.clear(); this.trails.clear(); this.arcs.clear();
    for (const b of this.beams) b.visible = false;
    this.shotTrails.clear();
  }

  // ---------------------------------------------------------------- frame
  update(dt) {
    const g = this.game;
    if (!g) return;
    this.t += dt;
    wind.time.value = this.t;
    this.sky.update(this.t);
    this.clouds.material.uniforms.uTime.value = this.t;
    if (this.motes) this.motes.material.uniforms.uTime.value = this.t;
    this.updateTowers(dt);
    this.updateEnemies();
    this.updateShots();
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
    for (const b of this.beams) {
      if (!b.visible) continue;
      b.userData.t += dt / b.userData.life;
      if (b.userData.t >= 1) { b.visible = false; continue; }
      const k = 1 - b.userData.t;
      b.children[0].material.opacity = k; b.children[1].material.opacity = k * k;
    }
    this.fxAdd.update(dt); this.fxAlpha.update(dt); this.blasts.update(dt); this.decals.update(dt);
    this.trails.update(dt, this.camera); this.arcs.update(dt, this.camera); this.lights.update(dt);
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
      // online co-op: a ring in the owner's colour under each tower
      if (g.players > 1 && u.owner !== t.owner) {
        if (!u.ownerRing) {
          u.ownerRing = new THREE.Mesh(OWNER_RING, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
          u.ownerRing.rotation.x = -Math.PI / 2;
          u.ownerRing.position.y = 0.04;
          m.add(u.ownerRing);
        }
        u.owner = t.owner;
        u.ownerRing.material.color.set(OWNER_COLORS[t.owner] || '#ffffff').multiplyScalar(1.6);
      }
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
    const counts = {}, limbCounts = {};
    for (const k in this.enemyMeshes) { counts[k] = 0; limbCounts[k] = 0; }
    const c = new THREE.Color(), e2 = new THREE.Color();
    this.camera.getWorldQuaternion(q);
    right.set(1, 0, 0).applyQuaternion(q);
    let b = 0;
    for (const e of g.enemies) {
      const M = this.enemyMeshes[e.type];
      const i = counts[e.type]++;
      if (i >= MAXE) continue;
      const L = ENEMY_LOOK[e.type];
      const ph = this.t * (5 + e.speed * 4) * L.gait + e.id * 1.7;
      const step = Math.sin(ph);
      const hop = L.flying ? Math.sin(this.t * 3 + e.id) * 0.1 : Math.abs(Math.cos(ph)) * 0.035 * Math.sqrt(L.size);
      tmp.position.set(wx(e.x), L.y + hop, wz(e.y));
      tmp.rotation.set(L.flying ? 0.15 : 0.04, Math.atan2(Math.cos(e.dir), Math.sin(e.dir)), L.flying ? Math.sin(this.t * 2 + e.id) * 0.15 : step * 0.06);
      if (e.type === 'swarm' || e.type === 'wisp') tmp.rotation.y += Math.sin(this.t * 4 + e.id) * 0.4;
      if (e.type === 'wisp') tmp.rotation.set(this.t * 1.3 + e.id, this.t * 0.9, 0);
      const pop = e.hitT > 0 ? 1.1 : 1;
      const squash = L.flying ? 1 : 1 - Math.abs(Math.cos(ph)) * 0.04;
      tmp.scale.set(pop / Math.sqrt(squash), pop * squash, pop / Math.sqrt(squash));
      tmp.updateMatrix();
      M.body.setMatrixAt(i, tmp.matrix);
      M.eyes.setMatrixAt(i, tmp.matrix);
      c.set(L.color).lerp(e2.set('#3a3229'), 0.66);
      if (e.slow > 0) c.lerp(e2.set('#bfeaff'), 0.3);
      if (e.hitT > 0) c.setRGB(3, 3, 3);
      M.body.setColorAt(i, c);
      // limbs: legs swing in alternation, wings flap
      if (M.limbs) {
        L.limbs.forEach(([lx, ly, lz, phase, side]) => {
          const j = limbCounts[e.type]++;
          let rx = 0, rz = side * L.splay;
          if (L.wings) rz = side * (0.25 + Math.sin(this.t * 38 + e.id) * L.swing);
          else rx = Math.sin(ph + phase * Math.PI) * L.swing;
          tmp.position.set(lx, ly, lz); tmp.rotation.set(rx, 0, rz); tmp.scale.set(L.wings ? side : 1, 1, 1); tmp.updateMatrix();
          mA.copy(tmp.matrix);
          M.body.getMatrixAt(i, mB);
          mB.multiply(mA);
          M.limbs.setMatrixAt(j, mB);
          M.limbs.setColorAt(j, L.wings ? e2.set(L.color).lerp(c.set('#ffffff'), 0.5) : c.set(L.color).lerp(e2.set('#2c261f'), 0.76));
        });
        if (e.hitT > 0) for (let j = limbCounts[e.type] - L.limbs.length; j < limbCounts[e.type]; j++) M.limbs.setColorAt(j, c.setRGB(3, 3, 3));
      }
      c.set(L.color).multiplyScalar(e.hitT > 0 ? 4 : 1.9);
      M.eyes.setColorAt(i, c);
      // health bar
      if (e.hp < e.maxHp && b < MAXE) {
        const r = Math.max(0, e.hp / e.maxHp);
        const w = 0.4 + L.size * 0.2;
        const y = L.y + 0.28 + L.size * 0.2 + hop;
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
      const M = this.enemyMeshes[k];
      for (const o of [M.body, M.eyes]) {
        o.count = Math.min(MAXE, counts[k]);
        o.instanceMatrix.needsUpdate = true;
        if (o.instanceColor) o.instanceColor.needsUpdate = true;
      }
      if (M.limbs) {
        M.limbs.count = limbCounts[k];
        M.limbs.instanceMatrix.needsUpdate = true;
        if (M.limbs.instanceColor) M.limbs.instanceColor.needsUpdate = true;
      }
    }
    this.barBg.count = this.barFg.count = b;
    this.barBg.instanceMatrix.needsUpdate = this.barFg.instanceMatrix.needsUpdate = true;
    if (this.barFg.instanceColor) this.barFg.instanceColor.needsUpdate = true;
  }

  updateShots() {
    let nb = 0, ns = 0;
    const live = new Set();
    for (const s of this.game.shots) {
      live.add(s);
      if (s.kind === 'bolt' && nb < 200) {
        const dir = s.target ? Math.atan2(s.target.x - s.x, s.target.y - s.y) : 0;
        tmp.position.set(wx(s.x), 0.45, wz(s.y)); tmp.rotation.set(0, dir, 0); tmp.scale.setScalar(1 + s.tower.level * 0.2); tmp.updateMatrix();
        this.bolts.setMatrixAt(nb++, tmp.matrix);
        let tr = this.shotTrails.get(s);
        if (!tr) { tr = this.trails.start(TOWER_LOOK.pulse.color, { width: 0.05 + s.tower.level * 0.012, glow: 2.2 }); this.shotTrails.set(s, tr); }
        this.trails.push(tr, tmp.position);
      } else if (s.kind === 'shell' && ns < 80) {
        tmp.position.set(wx(s.x), 0.5 + (s.h || 0), wz(s.y)); tmp.rotation.set(0, 0, 0); tmp.scale.setScalar(1); tmp.updateMatrix();
        this.shells.setMatrixAt(ns++, tmp.matrix);
        this.fxAdd.spawn({ pos: tmp.position, frame: SPRITE.glow, color: '#ff8a3d', glow: 1.6, size: [0.3, 0.05], life: 0.12 });
        if (Math.random() < 0.6) this.fxAlpha.spawn({ pos: tmp.position, vel: [0, 0.3, 0], frame: SPRITE.smoke, color: ['#cfc6bc', '#7a726a'], alpha: [0.45, 0], size: [0.12, 0.45], life: 0.9, drag: 1 });
      }
    }
    for (const [s, tr] of this.shotTrails) if (!live.has(s)) { this.trails.end(tr); this.shotTrails.delete(s); }
    this.bolts.count = nb; this.shells.count = ns;
    this.bolts.instanceMatrix.needsUpdate = this.shells.instanceMatrix.needsUpdate = true;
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
    this.elev = this.portrait ? 1.02 : 0.9;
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

  placeCam(dist, yaw, zoomed = false) {
    const e = this.elev, z = zoomed ? this.zoom : 1, px = zoomed ? this.pan.x : 0, pz = zoomed ? this.pan.z : 0;
    const d = dist / z;
    this.camera.position.set(px + Math.sin(yaw) * Math.cos(e) * d, Math.sin(e) * d, pz + Math.cos(yaw) * Math.cos(e) * d);
    this.camera.lookAt(px, 0, pz);
  }

  /** Zoom (1 to 2.6) and pan for touch play; the view never leaves the board. */
  setView(zoom, panX = this.pan.x, panZ = this.pan.z) {
    this.zoom = Math.max(1, Math.min(2.6, zoom));
    const k = 1 - 1 / this.zoom;
    this.pan.set(Math.max(-W / 2 * k, Math.min(W / 2 * k, panX)), 0, Math.max(-H / 2 * k, Math.min(H / 2 * k, panZ)));
  }

  /** The point on the ground under a screen position (not limited to the board). */
  groundAt(px, py) {
    const ndc = new THREE.Vector2((px / this.view.w) * 2 - 1, 1 - (py / this.view.h) * 2);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit) ? hit : null;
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
    } else this.placeCam(this.dist, this.yaw, true);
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
  towerIcons(size = 128) {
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
    this.blasts.ring([0, -20, 0]); this.blasts.fireball([0, -20, 0]);
    this.decals.add([0, -20, 0], 0.1, 0.1);
    for (const m of Object.values(this.enemyMeshes)) { m.body.count = m.eyes.count = 1; if (m.limbs) m.limbs.count = 1; }
    this.bolts.count = this.shells.count = this.barBg.count = this.barFg.count = 1;
  }

  endPrewarm() { this.scene.remove(this.warm); this.warm = null; }
}

// ------------------------------------------------------------------ camp props
let campCache = null;
/** Crates, barrels and a lantern post: [[{geometry, material}], ...] made once. */
function campProps() {
  if (campCache) return campCache;
  const m = mats();
  const parts = (build) => {
    const g = new THREE.Group();
    build(g);
    mergeByMaterial(g);
    return g.children.map((c) => { c.updateMatrix(); const geo = c.geometry.clone().applyMatrix4(c.matrix); return { geometry: geo, material: c.material }; });
  };
  const add = (g, geo, mat, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); g.add(o); return o; };
  const crates = parts((g) => {
    add(g, bevelBox(0.34, 0.34, 0.34, 0.02), m.wood, 0, 0.17, 0);
    for (const y of [0.03, 0.31]) add(g, bevelBox(0.36, 0.04, 0.36, 0.01), m.iron, 0, y, 0);
    add(g, bevelBox(0.24, 0.24, 0.24, 0.02), m.wood, 0.08, 0.46, -0.04).rotation.y = 0.5;
  });
  const barrels = parts((g) => {
    for (const [x, z] of [[0, 0], [0.3, 0.1]]) {
      add(g, lathe([[0, 0], [0.12, 0], [0.145, 0.1], [0.15, 0.2], [0.145, 0.3], [0.12, 0.4], [0, 0.4]], 24), m.wood, x, 0, z);
      for (const y of [0.06, 0.34]) add(g, new THREE.TorusGeometry(0.137, 0.01, 6, 32).rotateX(Math.PI / 2), m.iron, x, y, z);
    }
  });
  const lantern = parts((g) => {
    add(g, bevelBox(0.06, 0.9, 0.06, 0.01), m.wood, 0, 0.45, 0);
    add(g, bevelBox(0.26, 0.04, 0.04, 0.01), m.wood, 0.1, 0.86, 0);
    add(g, lathe([[0, 0], [0.06, 0], [0.07, 0.04], [0.05, 0.12], [0.07, 0.14], [0, 0.17]], 12), m.iron, 0.2, 0.62, 0);
    add(g, new THREE.SphereGeometry(0.045, 16, 12), glow('#ffcf7a', 3), 0.2, 0.69, 0);
  });
  campCache = [crates, barrels, lantern];
  return campCache;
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
        // a wooded valley a long way down, with the morning's mist still lying in it
        vec2 q = vW.xz * 1.7; float crown = n(q) * 0.6 + n(q * 2.3) * 0.4, stand = fbm(vW.xz * 0.11 + 7.0);
        vec3 wood = mix(vec3(0.020, 0.034, 0.014), vec3(0.085, 0.110, 0.042), crown * crown * 1.5) * (0.6 + stand * 0.9); wood = mix(wood, vec3(0.16, 0.15, 0.075), smoothstep(0.60, 0.68, stand));
        float d = length(vW.xz); vec3 mist = mix(uDeep, uTop, 0.35 + puff * 0.4) * 0.62;
        vec3 col = mix(wood, mist, clamp(puff * puff * 0.55 + 0.06 + smoothstep(22.0, 120.0, d) * 0.8, 0.0, 1.0));
        float a = smoothstep(190.0, 110.0, d);
        gl_FragColor = vec4(col, a); }`,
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
/** Online co-op: tower owners' colours (the same as their dots in the online lobby). */
export const OWNER_COLORS = ['#29e7ff', '#ff3df2'];
const OWNER_RING = new THREE.RingGeometry(0.4, 0.48, 40);

function hash(str) { let h = 2166136261; for (const ch of String(str)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }

function disposeTree(o) {
  o.traverse((n) => {
    if (n.isInstancedMesh) n.dispose();
    if (n.geometry && !n.userData.shared) n.geometry.dispose();
  });
}
function easeOut(t) { return 1 - (1 - t) ** 3; }
function easeOutBack(t) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
