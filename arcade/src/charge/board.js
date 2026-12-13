// The board: the 3D scene (tiles, frame, lights, camera framing; port of board3d.gd) and the board
// view (input, the step-by-step chain animation, falls, sparks, smog and hints; port of
// board_view.gd). All rules live in the shared rules file; this only shows what a move did.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Core, PIECES } from './levels.js';
import { ORB_R, geo, col, lighten, darken, tileMaterial, frameMaterial, sharedMat } from './look.js';
import { Piece } from './piece.js';
import { Sfx, Haptics } from './sound.js';

const PITCH = 56 * Math.PI / 180;      // how far the camera looks down from the horizontal
const FOV = 30;
const CALLOUTS = [[5, 'Nice!'], [9, 'Great!'], [14, 'Amazing!'], [22, 'Incredible!'], [32, 'Unbelievable!']];
const GOLD = '#ffcf4d';
const MAX_SHARDS = 720;
const rnd = (a, b) => a + Math.random() * (b - a);

export class Board {
  /**
   * def: the level; seed: the deal; pal: the zone palette; fx: the 2D overlay; camera: shared camera.
   * on: {moved, boosterUsed(name), special(kind)}
   */
  constructor(def, seed, pal, fx, camera, { shadows = true, on = {} } = {}) {
    this.g = Core.create(Object.assign({}, def), seed);
    this.fx = fx;
    this.cam = camera;
    this.shadows = shadows;
    this.on = on;
    this.mode = '';
    this.items = new Map();       // piece id -> Piece
    this.flying = [];             // sparks lifting off the board
    this.queue = [];
    this.wait = 0;
    this.shake = 0;
    this.idle = 0;
    this.hinted = -1;
    this.cs = 40;                 // on-screen size of a cell, in CSS px (for effect sizes)
    this.origin = { x: 0, y: 0 };
    this.fitted = false;
    this.faceTilt = (Math.PI / 2 - PITCH) * 0.9;
    const g = this.g;
    this.ox = -(g.w - 1) / 2;
    this.oz = -(g.h - 1) / 2;

    this.root = new THREE.Group();
    this.tile = col(pal.tile);
    this.band = col(pal.band);
    this.lights();
    this.body();
    this.pieces = new THREE.Group();
    this.root.add(this.pieces);
    this.pools = new Map();       // "geometry|material" -> InstancedMesh (symbols and charge dots)
    this.makeShards();
    this.makeFlats();
    this.sync(true);
  }

  // ---------------------------------------------------------------- 3D scene
  lights() {
    const dirOf = (x, y) => new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(x * Math.PI / 180, y * Math.PI / 180, 0, 'YXZ'));
    const key = new THREE.DirectionalLight(col('#fff1e0'), 1.7);
    key.position.copy(dirOf(-58, -32).multiplyScalar(-20));
    key.castShadow = this.shadows;
    if (this.shadows) {
      key.shadow.mapSize.set(2048, 2048);
      const s = key.shadow.camera;
      s.left = -9; s.right = 9; s.top = 9; s.bottom = -9; s.near = 1; s.far = 45;
      key.shadow.bias = -0.0006;
      key.shadow.normalBias = 0.02;
      key.shadow.radius = 4;
    }
    const rim = new THREE.DirectionalLight(lighten(this.band, 0.35), 1.1);
    rim.position.copy(dirOf(-25, 160).multiplyScalar(-20));
    const hemi = new THREE.HemisphereLight(lighten(this.tile, 0.45), darken(this.tile, 0.4), 0.7);
    this.root.add(key, key.target, rim, rim.target, hemi);
  }

  inside(x, y) { const g = this.g; return x >= 0 && y >= 0 && x < g.w && y < g.h && !!g.mask[y * g.w + x]; }

  body() {
    const g = this.g, tile = this.tile;
    const bandHex = '#' + this.band.getHexString();
    const light = tileMaterial(lighten(tile, 0.16), bandHex, this.ox, this.oz);
    const dark = tileMaterial(lighten(tile, 0.04), bandHex, this.ox, this.oz);
    const slab = new THREE.MeshStandardMaterial({ color: darken(tile, 0.35), roughness: 0.6 });
    const frame = frameMaterial(lighten(tile, 0.55), bandHex);
    this.mats = [light, dark, slab, frame];
    const body = new THREE.Group();
    this.root.add(body);
    // The board never changes during a level, so every tile, slab and rail is merged into one
    // mesh per material: a handful of draw calls instead of a few hundred.
    const parts = { light: [], dark: [], slab: [], frame: [] };
    const m4 = (x, z, ry = 0) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, 0, z);
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      if (!this.inside(x, y)) continue;
      const m = m4(x + this.ox, y + this.oz);
      parts[(x + y) % 2 === 0 ? 'light' : 'dark'].push(['tile', m]);
      parts.slab.push(['slab', m]);
    }
    this.frame(parts.frame, m4);
    this.bodyGeos = [];
    const put = (list, mat, receive) => {
      for (const geom of mergeParts(list)) {
        this.bodyGeos.push(geom);
        const mesh = new THREE.Mesh(geom, mat);
        mesh.receiveShadow = receive;
        body.add(mesh);
      }
    };
    put(parts.light, light, this.shadows);
    put(parts.dark, dark, this.shadows);
    put(parts.slab, slab, false);
    put(parts.frame, frame, this.shadows);
    // A soft shadow under the whole board, so it sits over the backdrop instead of floating flat.
    const half = new THREE.Vector2(g.w + 2, g.h + 2).multiplyScalar(0.5);
    const shMat = new THREE.ShaderMaterial({
      uniforms: { hsz: { value: half } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec2 hsz; varying vec2 vUv; void main(){ vec2 p = abs(vUv - 0.5) * 2.0; vec2 q = max(p * hsz - (hsz - 1.6), 0.0) / 1.6; float d = length(q); gl_FragColor = vec4(0.02, 0.0, 0.06, 0.6 * (1.0 - smoothstep(0.0, 1.0, d))); }',
      transparent: true, depthWrite: false,
    });
    this.mats.push(shMat);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(g.w + 2, g.h + 2), shMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.set(0, -0.75, 0.9);
    sh.renderOrder = -1;
    body.add(sh);
    this.shadowGeo = sh.geometry;
  }

  // A rounded rail along every outside edge (holes too), bent round outside corners.
  frame(list, m4) {
    const g = this.g, corners = new Set();
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      if (!this.inside(x, y)) continue;
      for (let d = 0; d < 4; d++) {
        const dx = Core.DX[d], dy = Core.DY[d];
        if (this.inside(x + dx, y + dy)) continue;
        const mx = x + this.ox + dx * 0.5, mz = y + this.oz + dy * 0.5;
        list.push(['frame_edge', m4(mx, mz, Math.atan2(-dx, -dy))]);
        for (const sgn of [-1, 1]) {
          const tx = -dy * sgn, ty = dx * sgn;
          if (this.inside(x + tx, y + ty)) continue;
          const vx = mx + tx * 0.5, vz = mz + ty * 0.5;
          const key = `${vx.toFixed(2)},${vz.toFixed(2)}`;
          if (corners.has(key)) continue;
          corners.add(key);
          list.push(['frame_corner', m4(vx, vz, cornerRot([dx, dy], [tx, ty]))]);
        }
      }
    }
  }

  cellWorld(x, y) { return new THREE.Vector3(x + this.ox, ORB_R, y + this.oz); }

  /** Frame the board inside area {x, y, w, h} of a W x H canvas (all CSS px). */
  fit(area, W, H) {
    if (area.w < 4 || area.h < 4) return;
    const g = this.g, cam = this.cam;
    this.W = W; this.H = H; this.area = area;
    const cx = area.x + area.w / 2, cy = area.y + area.h / 2;
    // Put the camera's optical centre on the area's centre, with FOV measured over the area.
    const fw = 2 * Math.max(cx, W - cx), fh = 2 * Math.max(cy, H - cy);
    const focal = (area.h / 2) / Math.tan(FOV * Math.PI / 360);
    cam.fov = 2 * Math.atan((fh / 2) / focal) * 180 / Math.PI;
    cam.aspect = fw / fh;
    this.view = { fw, fh, ox: fw / 2 - cx, oy: fh / 2 - cy };
    this.applyView(0, 0);
    const dir = new THREE.Vector3(0, Math.sin(PITCH), Math.cos(PITCH));
    const hw = g.w / 2 + 0.1, hh = g.h / 2 + 0.1;
    const pts = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const py of [0, 0.85, -0.62]) pts.push(new THREE.Vector3(sx * hw, py, sz * hh));
    let dist = 3 * Math.max(g.w, g.h);
    const target = new THREE.Vector3();
    const right = new THREE.Vector3(), up = new THREE.Vector3(), v = new THREE.Vector3();
    for (let it = 0; it < 10; it++) {
      cam.position.copy(target).addScaledVector(dir, dist);
      cam.lookAt(target);
      cam.updateMatrixWorld();
      let lx = 1e9, ly = 1e9, hx = -1e9, hy = -1e9;
      for (const p of pts) {
        v.copy(p).project(cam);
        const sx = (v.x + 1) / 2 * W, sy = (1 - v.y) / 2 * H;
        lx = Math.min(lx, sx); hx = Math.max(hx, sx); ly = Math.min(ly, sy); hy = Math.max(hy, sy);
      }
      const sc = Math.max((hx - lx) / (area.w * 0.97), (hy - ly) / (area.h * 0.97));
      const mx = (lx + hx) / 2 - cx, my = (ly + hy) / 2 - cy;
      const wpp = 2 * dist * Math.tan(FOV * Math.PI / 360) / area.h;
      right.setFromMatrixColumn(cam.matrixWorld, 0);
      up.setFromMatrixColumn(cam.matrixWorld, 1);
      target.addScaledVector(right, mx * wpp).addScaledVector(up, -my * wpp);
      dist *= 1 + (sc - 1) * 0.9;
    }
    cam.position.copy(target).addScaledVector(dir, dist);
    cam.lookAt(target);
    cam.updateMatrixWorld();
    this.fitted = true;
    // The rough on-screen size of a cell, for effect sizes; origin is the board's top-left on screen.
    const a = this.project(new THREE.Vector3(-g.w / 2, 0, 0)), b = this.project(new THREE.Vector3(g.w / 2, 0, 0));
    this.cs = Math.max(8, (b.x - a.x) / g.w);
    const c0 = this.cpos(0);
    this.origin = { x: c0.x - this.cs / 2, y: c0.y - this.cs / 2 };
  }

  applyView(sx, sy) {
    if (!this.view) return;
    const v = this.view;
    this.cam.setViewOffset(v.fw, v.fh, v.ox + sx, v.oy + sy, this.W, this.H);
    this.cam.updateProjectionMatrix();
  }

  project(p) {
    const v = p.clone().project(this.cam);
    return { x: (v.x + 1) / 2 * this.W, y: (1 - v.y) / 2 * this.H };
  }

  /** Where cell i's piece is on screen, in CSS px of the canvas. */
  cpos(i) { const g = this.g; return this.project(this.cellWorld(i % g.w, Math.floor(i / g.w))); }

  /** The cell under a canvas point (CSS px); may be off the board. */
  cellAt(px, py) {
    if (!this.fitted) return [-1, -1];
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(px / this.W * 2 - 1, 1 - py / this.H * 2), this.cam);
    const o = ray.ray.origin, n = ray.ray.direction;
    if (Math.abs(n.y) < 1e-4) return [-1, -1];
    const t = (ORB_R - o.y) / n.y;
    const hx = o.x + n.x * t, hz = o.z + n.z * t;
    return [Math.floor(hx - this.ox + 0.5), Math.floor(hz - this.oz + 0.5)];
  }

  // ------------------------------------------------------------ 3D effects
  // Glossy bits of a burst orb flying out in 3D and tumbling down (instanced, so a big chain is cheap).
  makeShards() {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.2 });
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * 1.1;');
    };
    m.customProgramCacheKey = () => 'shard';
    this.mats.push(m);
    const mesh = new THREE.InstancedMesh(geo('shard'), m, MAX_SHARDS);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, new THREE.Color());
    mesh.frustumCulled = false;
    mesh.count = 0;
    this.shardMesh = mesh;
    this.shards = [];
    this.root.add(mesh);
  }

  burst3d(i, color, n = 9) {
    const g = this.g, at = this.cellWorld(i % g.w, Math.floor(i / g.w)), c = col(color);
    for (let k = 0; k < n && this.shards.length < MAX_SHARDS; k++) {
      const a = Math.random() * Math.PI * 2, sp = rnd(1.2, 3.4);
      this.shards.push({ p: at.clone(), v: new THREE.Vector3(Math.cos(a) * sp, rnd(2.5, 5), Math.sin(a) * sp), t: 0, life: rnd(0.45, 0.75), s: rnd(0.9, 1.9), c, r: Math.random() * 6 });
    }
  }

  // Flat glowing shapes on the board: shockwave rings and Nova beams. Bloom makes them shine.
  makeFlats() {
    this.flats = [];
    this.ringGeo = new THREE.RingGeometry(0.4, 0.5, 48);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.beamGeo = new THREE.PlaneGeometry(1, 1);
    this.beamGeo.rotateX(-Math.PI / 2);
  }

  flat(kind, at, color, { life = 0.45, from = 0.5, to = 2.2, len = 1, along = 'x' } = {}) {
    const m = new THREE.MeshBasicMaterial({ color: col(color).multiplyScalar(kind === 'beam' ? 3 : 2.4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const mesh = new THREE.Mesh(kind === 'ring' ? this.ringGeo : this.beamGeo, m);
    mesh.position.copy(at).setY(ORB_R * 0.5);
    mesh.renderOrder = 3;
    this.root.add(mesh);
    this.flats.push({ kind, mesh, t: 0, life, from, to, len, along });
  }

  updateFx(dt) {
    // shards
    const mesh = this.shardMesh, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), e = new THREE.Euler();
    for (let k = this.shards.length - 1; k >= 0; k--) {
      const sh = this.shards[k];
      sh.t += dt;
      if (sh.t >= sh.life) { this.shards.splice(k, 1); continue; }
      sh.v.y -= 16 * dt;
      sh.p.addScaledVector(sh.v, dt);
    }
    for (let k = 0; k < this.shards.length; k++) {
      const sh = this.shards[k];
      s.setScalar(sh.s * (1 - sh.t / sh.life));
      q.setFromEuler(e.set(sh.r + sh.t * 9, sh.r, 0));
      mesh.setMatrixAt(k, m4.compose(sh.p, q, s));
      mesh.setColorAt(k, sh.c);
    }
    mesh.count = this.shards.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    // rings and beams
    for (let k = this.flats.length - 1; k >= 0; k--) {
      const f = this.flats[k];
      f.t += dt;
      const p = Math.min(1, f.t / f.life);
      if (p >= 1) { this.root.remove(f.mesh); f.mesh.material.dispose(); this.flats.splice(k, 1); continue; }
      const out = 1 - (1 - p) * (1 - p);
      if (f.kind === 'ring') f.mesh.scale.setScalar(f.from + (f.to - f.from) * out);
      else f.mesh.scale.set(f.along === 'x' ? f.len : 0.5 * (1 - p * 0.7), 1, f.along === 'x' ? 0.5 * (1 - p * 0.7) : f.len);
      f.mesh.material.opacity = 1 - p;
    }
  }

  // ------------------------------------------------------- pieces in step
  busy() { return this.queue.length > 0 || this.wait > 0 || this.anyMoving(); }
  anyMoving() { for (const it of this.items.values()) if (it.moving()) return true; return false; }

  addMoves(n) { this.g.moves += n; this.g.state = 'play'; this.on.moved?.(); }

  sync(hard) {
    const g = this.g, seen = new Set();
    for (let i = 0; i < g.cells.length; i++) {
      const c = g.cells[i];
      if (!c) continue;
      seen.add(c.id);
      const x = i % g.w, y = Math.floor(i / g.w);
      let it = this.items.get(c.id);
      if (!it) it = this.make(c, x, y);
      else {
        it.refresh(c);
        it.tx = x; it.ty = y;
        if (hard) { it.gx = x; it.gy = y; }
      }
    }
    for (const id of [...this.items.keys()]) if (!seen.has(id)) this.remove(id);
  }

  make(c, x, y) {
    const it = new Piece(this);
    it.setCell(c, x, y, true);
    it.step(0);
    this.pieces.add(it.root);
    this.items.set(c.id, it);
    return it;
  }

  remove(id) {
    const it = this.items.get(id);
    if (!it) return;
    this.pieces.remove(it.root);
    it.dispose();
    this.items.delete(id);
  }

  // A tiny timeline: run a step, wait, or wait until everything has landed.
  add(fn, after = 0, settle = false) { this.queue.push({ fn, after, settle, settling: false }); }

  tick(dt) {
    if (this.wait > 0) { this.wait -= dt; return; }
    while (this.queue.length) {
      const e = this.queue[0];
      if (e.settling) {
        if (this.anyMoving()) return;
        this.queue.shift();
        this.wait = e.after;
        if (this.wait > 0) return;
        continue;
      }
      e.fn();
      if (e.settle) { e.settling = true; return; }
      this.queue.shift();
      this.wait = e.after;
      if (this.wait > 0) return;
    }
  }

  // ---------------------------------------------------------------- input
  tapAt(px, py) {
    if (this.busy() || this.g.state !== 'play') return;
    const [x, y] = this.cellAt(px, py), g = this.g;
    if (x < 0 || y < 0 || x >= g.w || y >= g.h || !g.mask[y * g.w + x]) return;
    this.tap(y * g.w + x);
  }

  refuse(i) {
    const c = this.g.cells[i];
    if (c && this.items.has(c.id)) this.items.get(c.id).wiggle = 0.35;
    Sfx.play('stone_hit', 0.8, -6);
    Haptics.thud();
  }

  tap(i) {
    this.idle = 0;
    this.clearHint();
    const g = this.g, used = this.mode;
    let res = null;
    if (used === 'hammer') res = Core.move(g, i, true);
    else if (used === 'surge') res = Core.surge(g, i);
    else if (used === 'prism') {
      const r = Core.prism(g, i);
      if (!r) { this.refuse(i); return; }
      const it = this.items.get(r.cell.id);
      if (it) { it.refresh(r.cell); it.bounce = 1; it.flash = 1; }
      this.fx.sparkle(this.cpos(i), 16, this.cs * 1.5);
      this.flat('ring', this.cellWorld(i % g.w, Math.floor(i / g.w)), '#ffffff', { life: 0.6, to: 3 });
      Sfx.play('special');
      Haptics.heavy();
      this.mode = '';
      this.on.boosterUsed?.('prism');
      this.on.moved?.();
      return;
    } else res = Core.move(g, i);
    if (!res) { this.refuse(i); return; }
    if (used) { this.mode = ''; this.on.boosterUsed?.(used); }
    const p = this.cpos(i), w = this.cellWorld(i % g.w, Math.floor(i / g.w));
    if (used === 'hammer') {
      this.fx.ring(p, 2, this.cs * 1.5, GOLD, 0.45, 5);
      this.flat('ring', w, GOLD, { life: 0.5, to: 3.2 });
      this.addShake(10);
      Sfx.play('hammer');
      Haptics.heavy();
    } else if (used === 'surge') {
      this.fx.ring(p, this.cs * 0.2, this.cs * 1.9, '#7fe7ff', 0.5, 4);
      this.flat('ring', w, '#7fe7ff', { life: 0.55, to: 3.8 });
      Sfx.play('special', 1.25);
      Haptics.thud();
    }
    if (res.charged) {
      const it = this.items.get(res.charged.id);
      if (it) { it.data.p = res.charged.p; it.bounce = 1; }
      Sfx.play('charge', 0.85 + res.charged.p * 0.15);
      Haptics.tap();
      this.after(res);
      return;
    }
    res.steps.forEach((st, k) => this.add(() => this.wave(st, k), 0.095));
    this.after(res);
  }

  wave(st, k) {
    const cs = this.cs;
    for (const b of st.bursts) { this.burstFx(b.i, b.c, k, b.s); this.remove(b.id); }
    for (const b of st.blasts) { this.burstFx(b.i, b.c, k, 0); this.remove(b.id); }
    for (const c of st.charged) {
      const it = this.items.get(c.id);
      if (it) { it.data.p = Math.min(c.p, 3); it.bounce = 1; }
    }
    for (const c of st.thawed) {
      const it = this.items.get(c.id);
      if (it) { it.data.ice = c.ice; it.refresh(it.data); it.flash = 0.6; }
      this.fx.burst(this.cpos(c.i), '#dff6ff', 8, cs * 3.2, cs * 0.08);
      this.burst3d(c.i, '#dff6ff', 7);
      Sfx.play(c.ice === 0 ? 'ice_break' : 'ice_crack', rnd(0.95, 1.1));
    }
    for (const c of st.cracked) {
      this.fx.burst(this.cpos(c.i), '#a9a3bd', 6, cs * 3, cs * 0.1);
      this.burst3d(c.i, '#8f88a8', c.hp > 0 ? 6 : 12);
      const it = this.items.get(c.id);
      if (c.hp <= 0) {
        this.remove(c.id);
        Sfx.play('stone_break');
        this.addShake(5);
      } else {
        if (it) { it.data.hp = c.hp; it.refresh(it.data); it.wiggle = 0.3; it.flash = 0.5; }
        Sfx.play('stone_hit', rnd(0.9, 1.1));
      }
    }
    for (const c of st.smog) {
      this.fx.burst(this.cpos(c.i), '#9a6cc0', 10, cs * 2.6, cs * 0.14);
      this.burst3d(c.i, '#9a6cc0', 8);
      this.remove(c.id);
      Sfx.play('smog_clear');
    }
    if (st.bursts.length + st.blasts.length > 0) { Sfx.pop(k); Haptics.burst(k); }
    if (k >= 3) this.addShake(Math.min(12, k * 1.6));
  }

  burstFx(i, c, k, s) {
    const g = this.g, cs = this.cs, p = this.cpos(i);
    const color = PIECES[Math.min(Math.max(c, 1), 5)][1];
    const x = i % g.w, y = Math.floor(i / g.w), w = this.cellWorld(x, y);
    this.fx.burst(p, color, 6, cs * 4.5, cs * 0.085);
    this.burst3d(i, color, s === 0 ? 8 : 14);
    this.fx.ring(p, cs * 0.25, cs * (0.85 + Math.min(k, 6) * 0.06), color, 0.4, 3);
    this.flat('ring', w, color, { life: 0.42, from: 0.5, to: 1.6 + Math.min(k, 6) * 0.08 });
    if (s === 1) {
      this.flat('beam', new THREE.Vector3(0, 0, w.z), color, { life: 0.45, len: g.w + 0.6, along: 'x' });
      this.flat('beam', new THREE.Vector3(w.x, 0, 0), color, { life: 0.45, len: g.h + 0.6, along: 'z' });
      this.addShake(12);
      Sfx.play('nova');
      Haptics.heavy();
    } else if (s === 2) {
      this.fx.ring(p, cs * 0.5, cs * 9, '#ffffff', 0.7, 7);
      this.flat('ring', w, '#ffffff', { life: 0.7, from: 0.6, to: 12 });
      this.addShake(14);
      Sfx.play('prism');
      Haptics.heavy();
    } else {
      for (let d = 0; d < 4; d++) {
        const nx = x + Core.DX[d], ny = y + Core.DY[d];
        if (nx >= 0 && ny >= 0 && nx < g.w && ny < g.h && g.mask[ny * g.w + nx]) this.fx.zap(p, this.cpos(ny * g.w + nx), color);
      }
    }
  }

  after(res) {
    const g = this.g;
    this.add(() => {
      if (res.special) {
        const c = res.special.cell;
        const it = this.make(c, res.special.i % g.w, Math.floor(res.special.i / g.w));
        it.grow = 0; it.flash = 1;
        this.fx.sparkle(this.cpos(res.special.i), 16, this.cs * 1.6);
        this.flat('ring', this.cellWorld(res.special.i % g.w, Math.floor(res.special.i / g.w)), c.s === 2 ? '#ffffff' : '#fff0b3', { life: 0.6, to: 3 });
        Sfx.play('special');
        Haptics.heavy();
        this.on.special?.(c.s === 2 ? 'prism' : 'nova');
      }
      for (const f of res.falls) {
        const it = this.items.get(f.id);
        if (it) { it.tx = f.to % g.w; it.ty = Math.floor(f.to / g.w); }
      }
      for (const s of res.spawns) {
        const x = s.i % g.w, y = Math.floor(s.i / g.w);
        const it = this.make(s.cell, x, y);
        it.gy = y - s.drop - 0.4;
        it.step(0);
      }
      let word = '';
      for (const [n, w] of CALLOUTS) if (res.chain >= n) word = w;
      if (word) {
        const at = { x: this.origin.x + g.w * this.cs / 2, y: this.origin.y + g.h * this.cs * 0.42 };
        this.fx.callout(word, at, this.cs * (0.95 + 0.1 * CALLOUTS.length));
        if (res.chain >= 14) this.fx.sparkle(at, 24, this.cs * 4);
        this.on.callout?.(res.chain);
      }
    }, 0, true);
    this.add(() => {
      for (const sp of res.sparks) {
        const it = this.items.get(sp.id), p = this.cpos(sp.i);
        this.fx.sparkle(p, 18, this.cs * 1.2);
        this.fx.ring(p, this.cs * 0.3, this.cs * 1.4, GOLD, 0.5, 4);
        this.flat('ring', this.cellWorld(sp.i % g.w, Math.floor(sp.i / g.w)), GOLD, { life: 0.5, to: 2.4 });
        Sfx.play('spark');
        Haptics.thud();
        if (it) { this.items.delete(sp.id); it.flyAway(); this.flying.push(it); }
      }
      if (res.spread) {
        this.remove(res.spread.from);
        const c = g.cells[res.spread.i];
        if (c) { const it = this.make(c, res.spread.i % g.w, Math.floor(res.spread.i / g.w)); it.grow = 0.2; }
        this.fx.burst(this.cpos(res.spread.i), '#6b3f8f', 14, this.cs * 2, this.cs * 0.12);
        Sfx.play('smog_spread');
      }
      this.sync(false);
      this.idle = 0;
      this.on.moved?.();
    }, 0.05);
  }

  // Hints: after a quiet spell, the best tap gently pulses.
  bestMove() {
    const g = this.g, before = Core.left(g);
    let best = -1, bestV = -1e9;
    for (let i = 0; i < g.cells.length; i++) {
      if (!Core.tappable(g, i)) continue;
      const c = Core.clone(g), r = Core.move(c, i);
      if (!r) continue;
      const v = r.charged ? 0.1 * r.charged.p : (before - Core.left(c)) * 3 + r.chain + (r.special ? 6 : 0);
      if (v > bestV) { bestV = v; best = i; }
    }
    return best;
  }

  clearHint() {
    if (this.hinted >= 0) for (const it of this.items.values()) it.hint = false;
    this.hinted = -1;
  }

  addShake(a) { this.shake = Math.max(this.shake, a); }

  update(dt) {
    this.tick(dt);
    for (const it of this.items.values()) it.step(dt);
    for (let k = this.flying.length - 1; k >= 0; k--) {
      const it = this.flying[k];
      it.step(dt);
      if (it.dead) { this.pieces.remove(it.root); it.dispose(); this.flying.splice(k, 1); }
    }
    this.updateFx(dt);
    this.drawInstances();
    // Settled = nothing moves but idle wobble; the page then refreshes the shadow map rarely.
    let calm = !this.busy() && this.flying.length === 0;
    if (calm) for (const it of this.items.values()) if (it.land > 0 || it.bounce > 0 || it.wiggle > 0 || it.grow < 1) { calm = false; break; }
    this.settled = calm;
    this.shake = Math.max(0, this.shake - dt * 40);
    // Shake amounts are in the Godot build's units (a 1080-wide screen); scale to this one.
    const k = this.shake * Math.min(1, (this.W || 400) / 1080) * 1.2;
    const sx = (Math.random() * 2 - 1) * k, sy = (Math.random() * 2 - 1) * k;
    this.applyView(-sx, -sy);
    this.fx.ox = sx; this.fx.oy = sy;
    if (!this.busy() && this.g.state === 'play' && !this.mode) {
      this.idle += dt;
      if (this.idle > 6 && this.hinted < 0) {
        this.hinted = this.bestMove();
        const c = this.hinted >= 0 ? this.g.cells[this.hinted] : null;
        if (c && this.items.has(c.id)) this.items.get(c.id).hint = true;
      }
    }
  }

  // Every piece's symbol and charge dots are placeholders; draw them all as a few instanced meshes.
  drawInstances() {
    this.root.updateMatrixWorld(true);
    const inv = this._inv || (this._inv = new THREE.Matrix4());
    const m = this._m || (this._m = new THREE.Matrix4());
    inv.copy(this.root.matrixWorld).invert();
    const used = new Map();
    const each = (it) => {
      if (!it.root.visible || !it.marks) return;
      for (const mk of it.marks) {
        const key = mk.userData.geo + '|' + mk.userData.mat;
        let pool = this.pools.get(key);
        let n = used.get(key) || 0;
        if (!pool || n >= pool.count0) pool = this.growPool(key, n + 32);
        m.multiplyMatrices(inv, mk.matrixWorld);
        pool.setMatrixAt(n, m);
        used.set(key, n + 1);
      }
    };
    for (const it of this.items.values()) each(it);
    for (const it of this.flying) each(it);
    for (const [key, pool] of this.pools) {
      pool.count = used.get(key) || 0;
      pool.visible = pool.count > 0;
      pool.instanceMatrix.needsUpdate = true;
    }
  }

  growPool(key, need) {
    const old = this.pools.get(key);
    const cap = Math.max(need, old ? old.count0 * 2 : 64);
    const [g, mat] = key.split('|');
    const pool = new THREE.InstancedMesh(geo(g), sharedMat(mat), cap);
    pool.count0 = cap;
    pool.frustumCulled = false;
    pool.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (old) {
      pool.instanceMatrix.array.set(old.instanceMatrix.array);
      this.root.remove(old); old.dispose();
    }
    this.pools.set(key, pool);
    this.root.add(pool);
    return pool;
  }

  dispose() {
    for (const pool of this.pools.values()) pool.dispose();
    for (const geom of this.bodyGeos || []) geom.dispose();
    for (const it of this.items.values()) it.dispose();
    for (const it of this.flying || []) it.dispose();
    for (const f of this.flats) f.mesh.material.dispose();
    for (const m of this.mats) m.dispose();
    this.shardMesh.dispose();
    this.ringGeo.dispose(); this.beamGeo.dispose(); this.shadowGeo.dispose();
    this.root.traverse((o) => { if (o.isLight && o.shadow && o.shadow.map) o.shadow.map.dispose(); });
    this.root.removeFromParent();
  }
}

// The turn that points the corner piece's two outward sides (+X and -Z) along a and b.
function cornerRot(a, b) {
  for (let k = 0; k < 4; k++) {
    const th = k * Math.PI / 2;
    const px = [Math.round(Math.cos(th)), Math.round(-Math.sin(th))];
    const pz = [Math.round(-Math.sin(th)), Math.round(-Math.cos(th))];
    const eq = (u, v) => u[0] === v[0] && u[1] === v[1];
    if ((eq(px, a) && eq(pz, b)) || (eq(px, b) && eq(pz, a))) return th;
  }
  return 0;
}

// Merge [geometryName, matrix] pairs into as few geometries as their attributes allow.
function mergeParts(list) {
  if (!list.length) return [];
  const byName = new Map();
  for (const [name, m] of list) {
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(geo(name).clone().applyMatrix4(m));
  }
  const groups = [...byName.values()];
  const all = mergeGeometries(groups.flat());
  if (all) { groups.flat().forEach((x) => x.dispose()); return [all]; }
  return groups.map((gs) => { const one = mergeGeometries(gs); gs.forEach((x) => x.dispose()); return one; });
}
