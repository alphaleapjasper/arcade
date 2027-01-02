// Foundry Yard scene, shared camera and live match presentation.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, float, max, mix, positionPrevious, positionWorld, pow,
  select, smoothstep, texture, uniform, vec2, vec3, materialColor, materialEmissive, uv,
} from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadSky, material as scan, materialsReady, parts as loadRealmParts, progress, uploadModelOnce, uploadOnce } from '../realm/assets.js';
import { hewn, scanned } from '../realm/materials.js';
import { SUN_DIR } from './arena.js';
import { buildMaterials, createGIUniforms, loadLightMaps, ProbeVolume, albedoColorFor } from './materials.js';
import { dressFoundry } from './detail.js';
import { PaintFX } from './fx.js';
import { through } from '../realm/lens.js';
import { MarkerViewmodel, SoldierActor, loadOperator } from './viewmodel.js';

const TAU = Math.PI * 2;
/** A block as anything cast, sawn or rolled really is: its edges are a centimetre or two round, and catch the light. */
const bevelled = (w, h, d) => new RoundedBoxGeometry(w, h, d, 1, Math.min(0.018, Math.min(w, h, d) * 0.16));
const _sunVec = new THREE.Vector3(...SUN_DIR).normalize();
const _vA = new THREE.Vector3();
const _probeOut = { sky: new THREE.Color(), bounceTop: new THREE.Color(), bounceBot: new THREE.Color(), sunVis: 0.65 };

// Raw arena boxes replaced visually by high-detail beveled Blender GLBs / photogrammetry scans!
const REPLACED_BY_GLB = new Set([
  ...Array.from({length:4}, (_,i) => ['hall_col_w_'+i,'hall_col_e_'+i]).flat(),
  'dock_col_0', 'dock_col_1',
  'cont_org_w', 'cont_org_e', 'cont_org_t',
  'cont_blu_w', 'cont_blu_e', 'cont_blu_t',
  'yard_bar_nw', 'yard_bar_ne', 'yard_bar_sw', 'yard_bar_se',
  'yard_bunk_w', 'yard_bunk_e',
  'yard_sand_n', 'yard_sand_s', 'hall_cov_nc', 'hall_cov_sc', 'dock_bunk_ne', 'dock_bunk_se',
  'yard_crate_n', 'yard_crate_s', 'hall_crate_w1', 'hall_crate_w2',
  'dock_crate_c1', 'dock_crate_c2', 'dock_crate_n', 'dock_crate_s',
]);

const RING_ROOT = new URL('../realm/ring/', document.baseURI);
const ringUrl = (n) => new URL(n, RING_ROOT).href;
const bitmapLoader = new THREE.ImageBitmapLoader().setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
async function loadRingTex(name, srgb = false) {
  const img = await progress.track(bitmapLoader.loadAsync(ringUrl(name)));
  const t = new THREE.Texture(img);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.flipY = false;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return uploadOnce(t);
}

/** Glowguard & Skyline Rush's Cycles path-traced 12-angle tree impostor shader (1 draw call for 380 trees!). */
function makePathTracedForestMat(sheet, spinDeg = -35) {
  const T = attribute('aTree', 'vec4'), size = attribute('aSize', 'float'), corner = attribute('position', 'vec3');
  const kind = T.w.floor(), luck = T.w.fract(), base = T.xyz;
  const dx = cameraPosition.x.sub(base.x), dz = cameraPosition.z.sub(base.z);
  const l = vec2(dx, dz).length().max(0.001), dir = vec2(dx, dz).div(l);
  const turn = dir.y.negate().atan(dir.x).div(TAU).add(1).mul(12).add(luck.mul(2.99).floor().sub(1)).add(24 - spinDeg / 30);
  const i0 = turn.floor().mod(12), i1 = turn.floor().add(1).mod(12);
  const cell = (i) => texture(sheet.table, vec2(i.add(0.5).div(13), kind.add(0.5).div(7)), 0);
  const D = texture(sheet.table, vec2(12.5 / 13, kind.add(0.5).div(7)), 0);
  const up = corner.y, side = corner.x;

  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  m.positionNode = Fn(() => {
    const p = base.add(vec3(dir.y, 0, dir.x.negate()).mul(side.mul(D.x).mul(size)))
      .add(vec3(0, up.mul(D.y).mul(size).sub(0.25), 0)).toVar();
    positionPrevious.assign(p);
    return p;
  })();

  const R0 = cell(i0).toVarying(), R1 = cell(i1).toVarying();
  const st = vec2(side.add(0.5), up.oneMinus()).toVarying();
  const k = smoothstep(0.25, 0.75, turn.fract()).toVarying();
  const u0 = R0.xy.add(st.mul(R0.zw)), u1 = R1.xy.add(st.mul(R1.zw));
  const s0 = texture(sheet.sky, u0), s1 = texture(sheet.sky, u1), a = mix(s0.a, s1.a, k);
  m.maskNode = a.greaterThan(0.44);

  const lift = up.toVarying(), pick = luck.toVarying(), sort = kind.toVarying();
  const both = (p, q) => pow(mix(p.rgb.mul(s0.a), q.rgb.mul(s1.a), k).div(a.max(0.05)), vec3(2.2));
  let c = both(s0, s1).mul(sheet.gain[0]).mul(vec3(0.42, 0.48, 0.50)).mul(smoothstep(-0.1, 1, lift).mul(0.75).add(0.25)).mul(1.85);
  if (sheet.sun) {
    c = c.add(both(texture(sheet.sun, u0), texture(sheet.sun, u1)).mul(sheet.gain[1]).mul(vec3(1.18, 0.74, 0.38)).mul(smoothstep(0.15, 0.95, lift)).mul(1.25));
  }
  const broad = sort.greaterThan(3.5);
  const leafTint = vec3(0.66, 0.74, 0.40);
  m.colorNode = c.mul(select(broad, leafTint.mul(1.35), mix(vec3(1), leafTint.mul(1.2), 0.25))).mul(mix(float(0.72), float(1.14), pick));
  return m;
}

function buildQuadGeometry(o, u, v, n, worldW, worldH, lmUv) {
  const geo = new THREE.BufferGeometry();
  const p0 = o;
  const p1 = [o[0] + u[0], o[1] + u[1], o[2] + u[2]];
  const p2 = [o[0] + u[0] + v[0], o[1] + u[1] + v[1], o[2] + u[2] + v[2]];
  const p3 = [o[0] + v[0], o[1] + v[1], o[2] + v[2]];

  const pos = new Float32Array([
    p0[0], p0[1], p0[2],  p1[0], p1[1], p1[2],  p2[0], p2[1], p2[2],
    p0[0], p0[1], p0[2],  p2[0], p2[1], p2[2],  p3[0], p3[1], p3[2],
  ]);
  const nrm = new Float32Array([
    n[0], n[1], n[2],  n[0], n[1], n[2],  n[0], n[1], n[2],
    n[0], n[1], n[2],  n[0], n[1], n[2],  n[0], n[1], n[2],
  ]);
  const tw = worldW / 2.0, th = worldH / 2.0;
  const uv = new Float32Array([0, 0, tw, 0, tw, th, 0, 0, tw, th, 0, th]);
  const u0 = lmUv ? lmUv.u0 : 0, v0 = lmUv ? lmUv.v0 : 0;
  const u1 = lmUv ? lmUv.u1 : 0, v1 = lmUv ? lmUv.v1 : 0;
  const lm = new Float32Array([u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1]);

  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('aLmUv', new THREE.BufferAttribute(lm, 2));
  return geo;
}

export class PaintballWorld {
  constructor(stage, match, opts = {}) {
    this.stage = stage;
    this.scene = stage.scene;
    this.camera = stage.camera;
    this.match = match;
    this.arena = match.arena;
    this.tier = opts.tier ?? stage.tier;
    this.giBaseUrl = opts.giBaseUrl || 'gi/';

    this.camera.near = 0.048;
    this.scene.add(this.camera);

    this.giU = createGIUniforms();
    this.probes = new ProbeVolume();
    this.fx = new PaintFX(this.scene, stage.fx);
    this.viewmodel = new MarkerViewmodel(this.camera);
    this.pendingShots = [];
    this.receivers = [];
    this.solids = new Map(this.arena.solids.map(s => [s.id, s]));
    this.paintRay = new THREE.Raycaster();
    this.paintRay.far = .88;
    this.paintMatrix = new THREE.Matrix4();
    this.paintNormal = new THREE.Matrix3();
    this.cameraPitchKick = this.cameraYawKick = 0;

    this.soldierActors = [];
    this.flagMeshes = [];
    // Calibrated Skyline Rush film exposure (~0.66: rich deep blacks + glowing golden sun, zero washout!)
    this.exposure = 0.68;
    this.autoExposure = true;
    this.flashlightOn = false;
    this.giBounceOn = true;
    this.shake = 0;
    this.stepJolt = 0;
    this.baseFov = 74;
    this.t = 0;
  }

  /** Parallel load ALL skies, path-traced forest, 2K PBR scans, GI maps, Blender GLBs & rigged human operators! */
  async load() {
    const loader = new GLTFLoader();
    const propNames = [
      'props/coastal_cliff_04.glb',
      'props/namaqualand_cliff_02.glb',
      'props/namaqualand_stones_01.glb',
      'props/rock_moss_set_01.glb',
      'props/weed_plant_02.glb',
      'props/shrub_04.glb',
      'props/fern_02.glb',
      'props/grass_medium_02.glb',
      'props/metal_toolbox.glb',
      'props/spray_paint_bottles.glb',
      'arch/slabs.glb',
      'arch/blocks.glb',
    ];

    const [
      plaster,
      skyHdr,
      eveningSkyTex,
      moodsJson,
      treesJson,
      treesSkyTex,
      treesSunTex,
      foundryGltf,
      barrierGltf,
      airconGltf,
      floodGltf,
      operatorProto,
      realmProps,
    ] = await Promise.all([
      new THREE.TextureLoader().loadAsync('art/plaster.webp'),
      loadSky('evening_light', 'ring'),
      loadRingTex('evening_sky.webp', false),
      fetch(ringUrl('moods.json')).then((r) => r.json()),
      fetch(ringUrl('evening_trees.json')).then((r) => r.json()),
      loadRingTex('evening_trees.webp', false),
      loadRingTex('evening_trees_sun.webp', false),
      loader.loadAsync('mesh/foundry.glb'),
      loader.loadAsync('props/concrete_road_barrier.glb').catch(() => null),
      loader.loadAsync('props/exterior_aircon_unit.glb').catch(() => null),
      loader.loadAsync('props/flood_lights.glb').catch(() => null),
      loadOperator(),
      Promise.all(propNames.map((p) => loadRealmParts(p).catch(() => null))),
      loadLightMaps(this.giU, this.giBaseUrl),
      this.probes.load(this.giBaseUrl + 'probes.bin'),
      this.viewmodel.load('mesh/markers.glb'),
      this.fx.splatTextures,
    ]);

    for (const g of [foundryGltf, barrierGltf, airconGltf, floodGltf]) if (g) uploadModelOnce(g.scene);

    // 1. Calibrated Golden-Hour Sun, Luminous Daylight-Golden Sky Dome & Razor-Sharp WebGPU Post-Processing!
    this.stage.setMood('golden', skyHdr, 145);
    this.stage.sunDir.copy(_sunVec);
    this.stage.look.sunDir.value.copy(_sunVec);
    this.stage.sun.color.set('#ffcc89');
    this.stage.sun.intensity = 16.8;
    this.stage.scene.environmentIntensity = 0.37;
    this.stage.scene.background = null; // Replaced by sharp 4K photographed sky dome below!
    this.stage.look.near.value.set('#8ca0b5');
    this.stage.look.glow.value.set('#ffe2a8');
    this.stage.look.mist.value = 0.0045;
    this.stage.look.haze.value = 0.0025;
    this.stage.look.shaft.value = 1.45;
    this.stage.look.clear.value = 0.04;
    this.stage.blur.value = 0.0;
    this.stage.smear.value = 0;
    this.stage.exposure.value = this.exposure;

    Object.assign(this.stage.sun.shadow.camera, { left: -44, right: 44, top: 34, bottom: -34, near: 4, far: 165 });
    // The sun and its caster layers are identical in the main and reflected
    // views. Both cameras can sample the same map, refreshed once per frame.
    const sunShadow = new THREE.ShadowNode(this.stage.sun);
    sunShadow.updateBeforeType = THREE.NodeUpdateType.FRAME;
    this.stage.sun.shadow.shadowNode = sunShadow;
    this.stage.sun.shadow.bias = -0.00028;
    this.stage.sun.shadow.normalBias = 0.018;
    this.stage.sun.shadow.radius = 1.8;
    this.stage.followSun(new THREE.Vector3(0, 0, 0));

    this.buildPhotographedSkyDome(eveningSkyTex, moodsJson.evening);

    // Preserve fine edges at the sight and let the floor shader handle wet reflections.
    this.stage.build({
      lensBlur: false,
      glow: [0.115, 0.5, 2.1],
      bounce: 8.5,
      colour: 1.16,
      shafts: true,
      clean: { reach: 4.2 },
    });
    if (this.stage.gi) this.stage.gi.aoIntensity.value = 2.1;
    plaster.colorSpace = THREE.SRGBColorSpace;
    plaster.wrapS = THREE.MirroredRepeatWrapping;
    plaster.anisotropy = 8;
    this.mats = buildMaterials(this.giU, this.scene, this.tier, plaster);
    await materialsReady();

    // 3. Build Arena Architecture, Beveled Columns, Hero Cover Kit, Rubble, Cliffs & Path-Traced Forest!
    // Only the main camera sees the receiver planes and first-person arms.
    // Sampling the reflection while writing it is invalid on WebGPU.
    this.camera.layers.enable(2);
    this.giU.mirror?.reflector.getVirtualCamera(this.camera).layers.set(0);
    this.viewmodel.gunGroup.traverse(o => o.layers.set(2));
    this.buildArchitecture();
    this.buildArchedWindowsAndDetails();
    this.buildBlenderHeroProps(foundryGltf, barrierGltf, airconGltf, floodGltf);
    this.buildPhotogrammetryClutterAndCliffs(realmProps);
    this.buildPathTracedForestRing(treesJson, treesSkyTex, treesSunTex);
    await document.fonts.load('400 40px Anton');
    dressFoundry(this.scene,this.mats,this.tier);
    await materialsReady();
    this.buildFlags();

    // 4. Spawn 12 Rigged Modern Human Tactical Paintball Operators (Cobalt vs Ember)!
    this.soldierActors = this.match.soldiers.map((s) => {
      const a = new SoldierActor(operatorProto, s.team, s.team === 0);
      this.scene.add(a.group);
      return a;
    });

    this.seedAmbientPaint();
  }

  /** Skyline Rush's sharp photographed 4K golden-hour sky dome + directional horizon haze + physical sun disc! */
  buildPhotographedSkyDome(skyTex, moodInfo) {
    // film.js convention: d = (cos(az)*cos(el), sin(el), -sin(az)*cos(el)) -> az = atan2(-z, x)!
    const wantAz = Math.atan2(-_sunVec.z, _sunVec.x);
    const srcAz = THREE.MathUtils.degToRad(moodInfo.az);
    const uvShift = (srcAz - wantAz) / TAU;

    const hazeData = new Float32Array(moodInfo.haze.flatMap((c) => [...c, 1]));
    const hazeTex = new THREE.DataTexture(hazeData, moodInfo.haze.length, 1, THREE.RGBAFormat, THREE.FloatType);
    hazeTex.wrapS = THREE.RepeatWrapping;
    hazeTex.magFilter = hazeTex.minFilter = THREE.LinearFilter;
    hazeTex.needsUpdate = true;

    const sunDirU = uniform(_sunVec);
    const sunColU = uniform(new THREE.Color(...moodInfo.sun).multiplyScalar(moodInfo.power));
    const dir = positionWorld.sub(cameraPosition).normalize();

    const domeMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
    domeMat.colorNode = Fn(() => {
      const v = dir.toVar();
      const toSun = max(v.dot(sunDirU), 0).toVar();
      const u = v.z.atan(v.x).div(TAU).add(0.5 + uvShift);
      const w = v.y.max(0).asin().div(Math.PI / 2);
      const skyRgb = pow(texture(skyTex, vec2(u, w.oneMinus().min(0.996))).rgb, vec3(2.2)).mul(6.4).toVar();
      // Luminous golden-daylight atmospheric Rayleigh/Mie scatter so upper sky is crisp pale blue-gold (never murky brown!)
      const dayScatter = mix(vec3(0.62, 0.76, 0.96), vec3(1.45, 1.12, 0.72), pow(toSun, 2.2));
      skyRgb.addAssign(dayScatter.mul(0.95));
      skyRgb.addAssign(sunColU.mul(smoothstep(0.99975, 0.99995, toSun).mul(22).add(pow(toSun, 500).mul(1.25)).add(pow(toSun, 5).mul(0.22))));
      const hazeRgb = texture(hazeTex, vec2(u.sub(uvShift), 0.5)).rgb.mul(1.45)
        .add(dayScatter.mul(0.45))
        .add(sunColU.mul(pow(toSun, 12).mul(0.09).add(pow(toSun, 140).mul(0.25))));
      return mix(skyRgb, hazeRgb, smoothstep(0.12, -0.015, v.y).mul(0.88));
    })();

    const dome = new THREE.Mesh(new THREE.SphereGeometry(525, 48, 24), domeMat);
    dome.renderOrder = 1;
    dome.frustumCulled = false;
    this.scene.add(dome);
  }

  /** Merged static lightmapped walls, floors, ceilings & ramps. */
  buildArchitecture() {
    const byMat = new Map();
    const push = (matId, geo) => {
      if (!byMat.has(matId)) byMat.set(matId, []);
      byMat.get(matId).push(geo);
    };

    for (const q of this.arena.quads) {
      if (REPLACED_BY_GLB.has(q.solidId)) continue;
      const wall = /^(wall_.*_west|hall_[we]_|wall_.*_east)/.test(q.solidId);
      const mat = q.solidId === 'floor_dock' ? 'dock_floor' : wall ? 'plaster' : q.mat;
      push(mat, buildQuadGeometry(q.o, q.u, q.v, q.n, q.w, q.h, q.uv));
    }

    for (const s of this.arena.solids) {
      if (s.lm || s.tag === 'prop' || s.kind !== 'box' || REPLACED_BY_GLB.has(s.id)) continue;
      const [x0, y0, z0] = s.min, [x1, y1, z1] = s.max;
      const g = bevelled(x1 - x0, y1 - y0, z1 - z0);
      g.translate((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
      const nVerts = g.attributes.position.count;
      g.setAttribute('aLmUv', new THREE.BufferAttribute(new Float32Array(nVerts * 2), 2));
      push(s.mat, g.index ? g.toNonIndexed() : g);
    }

    for (const [matId, geos] of byMat.entries()) {
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      const mat = this.mats[matId] || this.mats.concrete;
      const mesh = new THREE.Mesh(merged, mat);
      const floor = ['tile_teal','asphalt','dock_floor'].includes(matId);
      if (floor) mesh.layers.set(2);
      mesh.castShadow = !floor;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
  }

  /** Arched masonry spandrels, window muntins, coffered concrete ceiling beams, steel trusses, conduits & perimeter trim! */
  buildArchedWindowsAndDetails() {
    const winZs = [-17.2, -8.2, 0.0, 8.2, 17.2];
    const frameGeos = [];
    const concreteGeos = [];
    const spandrelGeos = [];

    const archR = 3.0;
    const spShape = new THREE.Shape();
    spShape.moveTo(-archR - 0.06, 0);
    spShape.absarc(0, 0, archR, Math.PI, 0, true);
    spShape.lineTo(archR + 0.06, 0);
    spShape.lineTo(archR + 0.06, archR + 0.16);
    spShape.lineTo(-archR - 0.06, archR + 0.16);
    spShape.closePath();
    const baseSp = new THREE.ExtrudeGeometry(spShape, {
      depth: 1.06, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 2, curveSegments: 22,
    });
    baseSp.rotateY(Math.PI / 2);

    for (const wz of winZs) {
      const sp = baseSp.clone();
      sp.translate(-37.03, 5.75, wz);
      const spNi = sp.index ? sp.toNonIndexed() : sp;
      spNi.setAttribute('aLmUv', new THREE.BufferAttribute(new Float32Array(spNi.attributes.position.count * 2), 2));
      spandrelGeos.push(spNi);

      // Stone window sill ledge
      const sill = bevelled(1.26, 0.18, 6.2);
      sill.translate(-36.5, 2.22, wz);
      concreteGeos.push(sill);

      for (const dz of [-1.45, 0.0, 1.45]) {
        const bar = bevelled(0.12, 6.4, 0.065);
        bar.translate(-36.48, 5.3, wz + dz);
        frameGeos.push(bar);
      }
      for (const hy of [3.75, 5.75, 7.15]) {
        const hbar = bevelled(0.12, 0.065, 5.85);
        hbar.translate(-36.48, hy, wz);
        frameGeos.push(hbar);
      }
    }
    baseSp.dispose();

    const spMesh = new THREE.Mesh(mergeGeometries(spandrelGeos, false), this.mats.plaster);
    spMesh.castShadow = true; spMesh.receiveShadow = true;
    this.scene.add(spMesh);

    // Coffered concrete ceiling ribs & courtyard wall pilasters + coping ledges (breaks up flat walls!)
    for (const cz of [-21, -14, -7, 0, 7, 14, 21]) {
      const beam = bevelled(23.6, 0.42, 0.48);
      beam.translate(-24.2, 9.78, cz);
      concreteGeos.push(beam);
    }
    for (const px of [-9.5, -3.2, 3.2, 9.5]) {
      for (const sz of [-25.9, 25.9]) {
        const pil = bevelled(0.65, 5.6, 0.36);
        pil.translate(px, 2.8, sz);
        concreteGeos.push(pil);
      }
    }
    for (const sz of [-26.0, 26.0]) {
      const cap = bevelled(25.2, 0.28, 1.24);
      cap.translate(0, 5.67, sz);
      concreteGeos.push(cap);
    }
    // Roofline concrete parapet coping & doorway steel lintels/jambs along Hall (-12.5) and Dock (+12.5) Courtyard facades!
    for (const wx of [-12.5, 12.5]) {
      const parapet = bevelled(1.28, 0.34, 53.0);
      parapet.translate(wx, wx < 0 ? 10.05 : 8.45, 0);
      concreteGeos.push(parapet);
      for (const dz of (wx<0 ? [-14.5,0,14.5] : [-14,0,14])) {
        const h = wx<0 ? (dz===0?6.4:5.6) : (dz===0?5.2:4.8);
        const half = dz===0 ? (wx<0?4.5:4.8) : 3.5;
        const lintel = bevelled(1.26, 0.32, 2*half+0.35);
        lintel.translate(wx, h, dz);
        frameGeos.push(lintel);
        for (const jz of [dz - half, dz + half]) {
          const jamb = bevelled(1.20, h, 0.20);
          jamb.translate(wx, h/2, jz);
          frameGeos.push(jamb);
        }
      }
      // Vertical steel rainwater downspouts along brick/steel courtyard facades
      for (const pz of [-18.5, -6.1, 6.1, 18.5]) {
        const spout = new THREE.CylinderGeometry(0.065, 0.065, 8.2, 8);
        spout.translate(wx < 0 ? wx + 0.58 : wx - 0.58, 4.1, pz);
        frameGeos.push(spout.toNonIndexed());
      }
    }
    const concTrim = mergeGeometries(concreteGeos, false);
    concTrim.setAttribute('aLmUv', new THREE.BufferAttribute(new Float32Array(concTrim.attributes.position.count * 2), 2));
    const concTrimMesh = new THREE.Mesh(concTrim, this.mats.concrete_dark);
    concTrimMesh.castShadow = true; concTrimMesh.receiveShadow = true;
    this.scene.add(concTrimMesh);

    // Steel roof trusses, overhead industrial pipes, pendant shades & catwalk posts
    for (const tz of [-15, -5.5, 5.5, 15]) {
      const chord = bevelled(23.2, 0.22, 0.22);
      chord.translate(-24.2, 9.38, tz);
      frameGeos.push(chord);
      for (let k = -9; k <= 9; k += 3) {
        const strut = bevelled(0.11, 1.10, 0.11);
        strut.rotateZ(k % 2 === 0 ? 0.45 : -0.45);
        strut.translate(-24.2 + k, 9.85, tz);
        frameGeos.push(strut);
      }
    }
    // Dual industrial steam pipes running along Turbine Hall & Courtyard eaves
    for (const py of [7.8, 8.25]) {
      const pipe = new THREE.CylinderGeometry(0.085, 0.085, 50, 10);
      pipe.rotateX(Math.PI / 2);
      pipe.translate(-13.3, py, 0);
      frameGeos.push(pipe.toNonIndexed());
    }
    for (const pz of [-12.5, -6.2, 0, 6.2, 12.5]) {
      const post = bevelled(0.24, 3.45, 0.24);
      post.translate(-16.8, 1.72, pz);
      frameGeos.push(post);
    }
    const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffcf88' });
    for (const lz of [-16, 0, 16]) {
      const shade = new THREE.ConeGeometry(0.48, 0.32, 14); shade.translate(-24.0, 9.0, lz);
      const cord = new THREE.CylinderGeometry(0.025, 0.025, 1.1, 6); cord.translate(-24.0, 9.65, lz);
      frameGeos.push(shade.toNonIndexed(), cord.toNonIndexed());
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.10, 8, 6), bulbMat);
      bulb.position.set(-24.0, 8.86, lz);
      this.scene.add(bulb);
    }

    const steelDetail = new THREE.Mesh(mergeGeometries(frameGeos, false), this.mats.prop_steel_detail);
    steelDetail.castShadow = true; steelDetail.receiveShadow = true;
    this.scene.add(steelDetail);

    // Exterior weathered industrial ground extending out to the forest & mountain cliffs
    const extG = new THREE.PlaneGeometry(420, 420);
    extG.rotateX(-Math.PI / 2);
    extG.translate(0, -0.14, 0);
    extG.setAttribute('aLmUv', new THREE.BufferAttribute(new Float32Array(extG.attributes.position.count * 2), 2));
    const extFloor = new THREE.Mesh(extG, this.mats.concrete_dark);
    extFloor.receiveShadow = true;
    this.scene.add(extFloor);
  }

  /** Place beveled Blender columns, Battlefield cover props, skyline crane/towers & photogrammetry scans! */
  buildBlenderHeroProps(foundryGltf, barrierGltf, airconGltf, floodGltf) {
    const geoms = {};
    foundryGltf.scene.updateMatrixWorld(true);
    foundryGltf.scene.traverse((o) => { if (o.isMesh) geoms[o.name] = o.geometry; });

    const placeOne = (geomName, mat, x, y, z, rotY = 0, sx = 1, sy = 1, sz = 1) => {
      const g = geoms[geomName];
      if (!g) return;
      const m = new THREE.Mesh(g, mat);
      m.position.set(x, y, z);
      m.rotation.y = rotY;
      m.scale.set(sx, sy, sz);
      m.castShadow = !['industrial_tower','tower_crane'].includes(geomName); m.receiveShadow = true;
      if (m.castShadow) this.receivers.push(m);
      this.scene.add(m);
    };

    const placeInstanced = (geomName, mat, list) => {
      const g = geoms[geomName];
      if (!g || !list.length) return;
      const inst = new THREE.InstancedMesh(g, mat, list.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      list.forEach(([x, y, z, ry = 0, sx = 1, sy = 1, sz = 1], i) => {
        q.setFromAxisAngle(up, ry);
        v.set(x, y, z); sc.set(sx, sy, sz);
        m4.compose(v, q, sc);
        inst.setMatrixAt(i, m4);
      });
      inst.castShadow = true; inst.receiveShadow = true;
      this.receivers.push(inst);
      this.scene.add(inst);
    };

    const columns = this.arena.solids.filter(s => /^(hall_col_|dock_col_)/.test(s.id));
    placeInstanced('foundry_pillar', this.mats.prop_pillar, columns.map(({min,max}) => [
      (min[0]+max[0])/2, 0, (min[2]+max[2])/2, 0, 1, max[1]/9.6, 1
    ]));
    const kit = { oil_drum:'drum', pallet_stack:'pallet', culvert_pipes:'culvert', cinderblock_wall:'cinderblock' };
    for (const [name,part] of Object.entries(kit)) {
      placeInstanced(name, this.mats['prop_'+part], this.arena.dressing[name]);
    }

    // 2. Corrugated Steel Shipping Containers
    placeOne('shipping_container', this.mats.prop_container_org, -6.0, 0, -8.75, 0);
    placeOne('shipping_container', this.mats.prop_container_blu,  6.0, 0,  8.75, Math.PI);

    // 3. Cast-Iron Steam Turbine Generator on Flag A's concrete plinth
    placeOne('turbine_gen', this.mats.prop_turbine, ...this.arena.dressing.turbine_gen[0]);

    // 4. Heavy Armored Tactical Shields
    placeOne('tactical_bunker', this.mats.prop_bunker, -8.0, 0, 0.0, 0);
    placeOne('tactical_bunker', this.mats.prop_bunker,  8.0, 0, 0.0, Math.PI);

    const fit = (s, w, h, d) => [
      (s.min[0]+s.max[0])/2, s.min[1], (s.min[2]+s.max[2])/2, 0,
      (s.max[0]-s.min[0])/w, (s.max[1]-s.min[1])/h, (s.max[2]-s.min[2])/d
    ];
    const covers = this.arena.solids.filter(s => REPLACED_BY_GLB.has(s.id));
    placeInstanced('sandbag_wall', this.mats.prop_sandbag,
      covers.filter(s=>s.mat==='sandbag').map(s=>fit(s,3.28,1.22,0.96)));
    const crates = [];
    for (const solid of covers.filter(s=>s.mat==='wood')) {
      const t = fit(solid,1.6,1.4,1.6);
      if (t[4] > 2) {
        t[4] *= 0.5;
        for (const side of [-1,1]) crates.push([t[0]+side*t[4]*0.8, ...t.slice(1)]);
      } else crates.push(t);
    }
    placeInstanced('wood_crate', this.mats.prop_crate, crates);

    // 9. Epic Battlefield 6 Skyline: 38m Lattice Steel Construction Crane & Half-Built Concrete High-Rises!
    placeOne('tower_crane', this.mats.prop_crane, -12.0, -0.1, -44.0, 0.42, 1.15, 1.15, 1.15);
    placeOne('tower_crane', this.mats.prop_crane, -52.0, -0.1,   8.0, 1.85, 1.05, 1.05, 1.05);
    placeOne('industrial_tower', this.mats.prop_tower,  -4.0, -0.1, -52.0, 0.12, 1.25, 1.30, 1.25);
    placeOne('industrial_tower', this.mats.prop_tower, -80.0, -0.1, -40.0, 1.48, 1.15, 1.10, 1.15);
    placeOne('industrial_tower', this.mats.prop_tower,  18.0, -0.1,  48.0, -0.35, 1.20, 1.15, 1.20);

    // 10. Real Photogrammetry Concrete Road Barriers (Flag B + Courtyard Flanks)
    if (barrierGltf) {
      let bMesh = null;
      barrierGltf.scene.traverse((o) => { if (o.isMesh && !bMesh) bMesh = o; });
      if (bMesh) {
        const bMat = scanned(bMesh.material, { tint: [0.82, 0.80, 0.77], mossy: 0.25, wet: 0.55, grey: 0.15 });
        const sz = new THREE.Box3().setFromBufferAttribute(bMesh.geometry.attributes.position).getSize(new THREE.Vector3());
        const sx = 2.6 / Math.max(0.5, sz.x), sy = 1.22 / Math.max(0.5, sz.y), szK = 0.72 / Math.max(0.3, sz.z);
        const locs = [
          [-2.9, 0, -3.05, 0], [2.9, 0, -3.05, Math.PI],
          [-2.9, 0,  3.05, Math.PI], [2.9, 0,  3.05, 0],
        ];
        const inst = new THREE.InstancedMesh(bMesh.geometry, bMat, locs.length);
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(sx, sy, szK), up = new THREE.Vector3(0, 1, 0);
        locs.forEach(([x, y, z, ry], i) => {
          q.setFromAxisAngle(up, ry); v.set(x, y, z); m4.compose(v, q, sc); inst.setMatrixAt(i, m4);
        });
        inst.castShadow = true; inst.receiveShadow = true;
        this.receivers.push(inst);
        this.scene.add(inst);
      }
    }

    // 11. Real Photogrammetry Rusted Exterior Air-Conditioning Units mounted on Foundry Walls!
    if (airconGltf) {
      let acMesh = null;
      airconGltf.scene.traverse((o) => { if (o.isMesh && /rusted/i.test(o.name)) acMesh = o; else if (o.isMesh && !acMesh) acMesh = o; });
      if (acMesh) {
        const acMat = scanned(acMesh.material, { tint: [0.85, 0.83, 0.80], mossy: 0.1, wet: 0.3, grey: 0.1 });
        const spots = [
          [-12.02, 3.8, -11.2, Math.PI / 2], [-12.02, 3.8, 11.2, Math.PI / 2],
          [ 12.02, 3.6, -11.2, -Math.PI / 2], [ 12.02, 3.6, 11.2, -Math.PI / 2],
          [ -6.2,  4.2, -25.45, 0], [ 6.2, 4.2, 25.45, Math.PI],
        ];
        const inst = new THREE.InstancedMesh(acMesh.geometry, acMat, spots.length);
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(1.25, 1.25, 1.25), up = new THREE.Vector3(0, 1, 0);
        spots.forEach(([x, y, z, ry], i) => {
          q.setFromAxisAngle(up, ry); v.set(x, y, z); m4.compose(v, q, sc); inst.setMatrixAt(i, m4);
        });
        inst.castShadow = true; inst.receiveShadow = true;
        this.scene.add(inst);
      }
    }

    // 12. Real Photogrammetry Construction Work Floodlights illuminating Loading Dock & Hall corners!
    if (floodGltf) {
      const standParts = [];
      floodGltf.scene.traverse((o) => {
        if (o.isMesh && o.name.startsWith('flood_lights_standing_single')) standParts.push(o);
      });
      const lampSpots = [
        [-28.5, 0, -14.8, 0.65],
        [ 17.5, 0, -15.5, 0.45],
        [ 17.5, 0,  15.5, 2.55],
      ];
      for (const part of standParts) {
        const fMat = scanned(part.material, { tint: [0.9, 0.9, 0.9], mossy: 0, wet: 0.2 });
        const inst = new THREE.InstancedMesh(part.geometry, fMat, lampSpots.length);
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(1.15, 1.15, 1.15), up = new THREE.Vector3(0, 1, 0);
        lampSpots.forEach(([x, y, z, ry], i) => {
          q.setFromAxisAngle(up, ry); v.set(x, y, z); m4.compose(v, q, sc); inst.setMatrixAt(i, m4);
        });
        inst.castShadow = true;
        this.scene.add(inst);
      }
      for (const [lx, , lz] of lampSpots.slice(1,2)) {
        const wl = new THREE.PointLight('#ffe2ad', 3.4, 11.0, 1.8);
        wl.position.set(lx, 1.85, lz);
        this.scene.add(wl);
      }
    }
  }

  /** Scatter broken concrete rubble slabs, stones, overgrown weeds, Afterlight spray cans & horizon cliffs! */
  buildPhotogrammetryClutterAndCliffs(loaded) {
    const [
      coastalCliff, namaCliff, stones, mossRocks, weeds, shrubs, ferns, grass,
      toolbox, sprayCans, archSlabs, archBlocks,
    ] = loaded;

    let seed = 9187;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

    const scatter = (partMap, spots, { scale = [0.6, 1.2], mossy = 0.2, tint = [1, 1, 1], cast = true, customMat = null } = {}) => {
      if (!partMap || !spots.length) return;
      const entries = Object.values(partMap).flat();
      if (!entries.length) return;
      const first = entries[0];
      const mat = customMat || scanned(first.material, { tint, mossy, wet: 0.45, grey: 0.14 });
      const inst = new THREE.InstancedMesh(first.geometry, mat, spots.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      spots.forEach((sp, i) => {
        const s = (sp[3] ?? (scale[0] + rnd() * (scale[1] - scale[0]))) * (partMap === coastalCliff ? 0.19 : partMap === namaCliff ? 0.48 : 1);
        q.setFromAxisAngle(up, sp[4] ?? (rnd() * TAU));
        v.set(sp[0], sp[1], sp[2]);
        sc.setScalar(s);
        m4.compose(v, q, sc);
        inst.setMatrixAt(i, m4);
      });
      inst.castShadow = cast; inst.receiveShadow = true;
      this.scene.add(inst);
    };

    const wallBases = [
      [-35.0, -20], [-35.0, -11], [-35.0, -3], [-35.0, 5], [-35.0, 14], [-35.0, 21],
      [-12.8, -19], [-12.8, -6], [-12.8, 6], [-12.8, 19],
      [-19.2, -13], [-19.2, 0], [-19.2, 13],
      [-7.6, -12.6], [-4.4, -4.8], [4.4, 4.8], [7.6, 12.6],
      [-10.5, -24.8], [10.5, -24.8], [-10.5, 24.8], [10.5, 24.8],
      [12.8, -19], [12.8, -6], [12.8, 6], [12.8, 19],
    ];
    const jitter = (n, rad = 2.4, yOff = 0) => Array.from({ length: n }, (_, i) => {
      const a = wallBases[i % wallBases.length];
      const r = rnd() * rad, ang = rnd() * TAU;
      return [a[0] + Math.cos(ang) * r, yOff, a[1] + Math.sin(ang) * r];
    });

    // 1. Heaved Broken Concrete Rubble Slabs & Masonry Blocks (100x clutter look from Afterlight & Battlefield!)
    const rubbleStoneMat = hewn({ tint: [0.34, 0.33, 0.31], mossy: 0.35, size: 1.4 });
    scatter(archSlabs, jitter(this.tier >= 2 ? 36 : 16, 2.8, -0.04), { scale: [0.38, 0.78], cast: false, customMat: rubbleStoneMat });
    scatter(archBlocks, jitter(this.tier >= 2 ? 24 : 12, 2.2, 0.0), { scale: [0.28, 0.55], cast: true, customMat: rubbleStoneMat });

    // 2. Real Scanned Stones, Mossy Boulders, Overgrown Weeds, Grass & Ferns
    scatter(stones, jitter(this.tier >= 2 ? 56 : 24, 2.8, 0), { scale: [0.45, 1.30], mossy: 0.35, cast: false });
    scatter(mossRocks, jitter(this.tier >= 2 ? 16 : 8, 2.2, 0), { scale: [0.10, 0.22], mossy: 0.45, cast: true });
    scatter(weeds, jitter(this.tier >= 2 ? 58 : 24, 1.9, 0), { scale: [1.1, 3.4], mossy: 0, cast: false });
    scatter(grass, jitter(this.tier >= 2 ? 72 : 28, 2.2, 0), { scale: [1.25, 2.5], mossy: 0, cast: false });
    scatter(ferns, jitter(this.tier >= 2 ? 22 : 10, 1.5, 0), { scale: [0.95, 2.13], mossy: 0, cast: false });

    const sill = [];
    for (const z of [-17.2,-8.2,0,8.2,17.2]) {
      for (let n=0;n<12;n++) sill.push([-36.35+rnd()*0.8,2.31,z+rnd()*5.6-2.8,1+rnd()*1.5]);
    }
    scatter(grass,sill,{mossy:0,cast:false});
    scatter(ferns,sill.filter((_,i)=>i%4===0),{mossy:0,cast:false});
    scatter(ferns,jitter(54,2.2),{mossy:0,scale:[1.0,1.9],cast:false});
    const extShrubs = [
      [-40, 0, -18], [-42, 0, -9], [-41, 0, 2], [-42, 0, 13],
      [-9, 0, -30], [9, 0, -30], [-9, 0, 30], [9, 0, 30],
    ];
    scatter(shrubs, extShrubs, { scale: [1.1, 1.7], mossy: 0, cast: true });

    // 3. Afterlight Environmental Storytelling: Spray-paint cans by the graffiti wall & toolboxes on crates!
    scatter(sprayCans, [[-35.2, 0, -4.2, 1.2], [-35.3, 0, 3.8, 1.2], [-7.4, 0, -5.2, 1.2]], { cast: false });
    scatter(toolbox, [[-22.6, 1.35, -0.9, 1.15, 0.6], [30.2, 1.25, 0.4, 1.15, -0.8]], { cast: true });

    // 4. Towering Photogrammetry Mountain Cliffs Ringing the Distant Battlefield Horizon!
    scatter(coastalCliff, [
      [-115, -3, -55, 6.5, 0.4], [-130, -4, 25, 7.2, 1.7], [-95, -3, 95, 6.0, 2.6],
      [  25, -4, -125, 7.5, -0.5], [ 110, -4, -85, 6.8, -1.4], [ 95, -3, 115, 7.0, 3.1],
    ], { tint: [0.72, 0.68, 0.64], mossy: 0.22, cast: false });
    scatter(namaCliff, [
      [-75, -2, -98, 5.8, 0.9], [ -45, -3, 118, 6.4, 2.2], [ 125, -3, 18, 6.2, -2.1],
    ], { tint: [0.70, 0.66, 0.62], mossy: 0.25, cast: false });
  }

  /** Surround the Foundry Yard with 380 Cycles path-traced 12-angle golden-hour trees in 1 single draw call! */
  buildPathTracedForestRing(treesJson, skyTex, sunTex) {
    const cells = new Float32Array(13 * 7 * 4);
    treesJson.kinds.forEach((k, r) => {
      k.cells.forEach((c, i) => cells.set(c, (r * 13 + i) * 4));
      cells.set([k.w, k.h, 0, 0], (r * 13 + 12) * 4);
    });
    const table = new THREE.DataTexture(cells, 13, 7, THREE.RGBAFormat, THREE.FloatType);
    table.needsUpdate = true;
    const sheet = { sky: skyTex, sun: sunTex, table, gain: treesJson.gain };

    let seed = 44713;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

    const count = this.tier >= 2 ? 360 : (this.tier === 1 ? 200 : 90);
    const treeData = new Float32Array(count * 4);
    const sizeData = new Float32Array(count);
    let placed = 0;
    while (placed < count) {
      const ang = rnd() * TAU;
      const dist = 42 + Math.pow(rnd(), 0.75) * 95;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      // Keep strictly outside the 76x54m Foundry Yard walls!
      if (Math.abs(x) < 42 && Math.abs(z) < 31) continue;
      const kind = Math.floor(rnd() * 7);
      const luck = rnd() * 0.99;
      treeData.set([x, -0.1, z, kind + luck], placed * 4);
      sizeData[placed] = 0.85 + rnd() * 0.65;
      placed++;
    }

    const base = new THREE.PlaneGeometry(1, 1);
    base.translate(0, 0.5, 0);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.attributes.position = base.attributes.position;
    geo.attributes.uv = base.attributes.uv;
    geo.instanceCount = count;
    geo.setAttribute('aTree', new THREE.InstancedBufferAttribute(treeData, 4));
    geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizeData, 1));

    const forestMesh = new THREE.Mesh(geo, makePathTracedForestMat(sheet, -35));
    forestMesh.frustumCulled = false;
    this.scene.add(forestMesh);
  }

  /** Conquest tactical flagpoles (A, B, C) with physical cloth banners & subtle ground rings. */
  buildFlags() {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#464c52', roughness: 0.36, metalness: 0.86 });
    this.flagMeshes = this.arena.flags.map((f) => {
      const g = new THREE.Group();
      g.position.set(f.x, f.y, f.z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.068, 5.0, 12), poleMat);
      pole.position.y = 2.5; pole.castShadow = true;
      g.add(pole);

      const bMat = new THREE.MeshStandardNodeMaterial({
        color: '#3e444c', roughness: 0.88, metalness: 0.02, side: THREE.DoubleSide,
        emissive: '#0c0e10', emissiveIntensity: 0.05,
      });
      // Coarse bunting: a weave, a stitched hem, weather along the fly, and the sun showing through it.
      const weave = scan('rough_linen'), cu = uv(), yarn = texture(weave.a, cu.mul(vec2(3.2, 1.8))), hem = smoothstep(0.035, 0.028, cu.x.min(cu.x.oneMinus()).mul(1.8).min(cu.y.min(cu.y.oneMinus()))), soil = smoothstep(0.35, 1, cu.x.add(yarn.a.mul(0.5))).mul(0.4);
      const dyed = materialColor.mul(yarn.a.mul(0.9).add(0.5)).mul(hem.mul(-0.28).add(1)).mul(soil.oneMinus());
      bMat.colorNode = dyed; bMat.emissiveNode = materialEmissive.add(through(dyed, { thin: 0.55, wrap: 0.5, tight: 2 }));
      const bGeo = new THREE.PlaneGeometry(1.30, 0.72, 26, 10);
      // Taper & drape flag cloth vertices naturally so it never looks like a stiff floating UI rectangle!
      const bp = bGeo.attributes.position;
      for (let k = 0; k < bp.count; k++) {
        const u = (bp.getX(k) + 0.65) / 1.30; // 0 at pole, 1 at fly tip
        bp.setY(k, bp.getY(k) * (1.0 - u * 0.28) - u * u * 0.16);
        bp.setZ(k, Math.sin(u * 4.5) * 0.08 * u);
      }
      bGeo.computeVertexNormals();
      const banner = new THREE.Mesh(bGeo, bMat);
      banner.position.set(0.66, 4.2, 0);
      g.add(banner);

      const ringMat = new THREE.MeshBasicMaterial({
        color: '#a8b2bd', transparent: true, opacity: 0.20, side: THREE.DoubleSide, depthWrite: false,
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(f.radius - 0.12, f.radius, 56), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.028;
      g.add(ring);

      if (f.id === "A") g.position.x += 3.1;
      this.scene.add(g);
      return { g, banner, bMat, ringMat };
    });
  }

  seedAmbientPaint() {
    // Scrimmage marks concentrated along firing lanes and by doorways.
    let seed = 817;
    const rnd = () => ((seed = Math.imul(1664525,seed)+1013904223 >>> 0) / 4294967296);
    const spots = [
      [-21.8,0.78,0.4,1,0],[-26,0.85,-0.3,-1,1],
      [-30.8,0.91,-9.7,1,0],[-30.8,0.78,9.6,1,1],
      [-12,1.5,-6.2,1,0],[-12,1.3,6.4,1,1],
      [12,1.4,-9,-1,1],[12,1.4,8,-1,0],[-36,1.25,-8,1,0],[-36,0.76,2,1,1],
      [-28.08,1.52,-5.5,1,1],[-28.08,1.62,5.5,1,0],
      [-18.22,1.65,-5.5,-1,0],[-18.22,1.02,5.5,-1,1],
    ];
    for (const [x,y,z,nx,team] of spots) {
      for (let k=0;k<3;k++) {
        this.fx.addSplat(x,y+(rnd()-0.5)*0.6,z+(rnd()-0.5)*0.64,nx,0,0,k===2?1-team:team,k===0?1.1:0.32+rnd()*0.52,false);
      }
    }
    for (const side of [-1,1]) {
      for(let i=0;i<14;i++){
        this.fx.addSplat(-24+(rnd()-0.5)*10,0,side*(4+rnd()*11),0,1,0,i%2,0.3+rnd()*0.95,false);
        this.fx.addSplat((rnd()-0.5)*16,0,side*(2+rnd()*17),0,1,0,i%2,0.28+rnd()*0.72,false);
      }
      for (let i=0;i<5;i++) this.fx.addSplat(-24+rnd()*1.9,0.27+rnd()*0.81,side*1.6,0,0,side,i%3===0?1:0,0.5+rnd()*0.52,false);
    }
    this.fx.permanentCount = this.fx.splatCursor;
  }

  paintImpact(ev) {
    const solid = this.solids.get(ev.solidId);
    const {x, y, z, nx, ny, nz, team, size} = ev;
    if (!REPLACED_BY_GLB.has(ev.solidId) && solid?.tag !== 'prop') {
      this.fx.addSplat(x, y, z, nx, ny, nz, team, size, true, ev, solid);
      return;
    }

    // Collision boxes are deliberately simple. Project onto the visible
    // face so the paint sits on ribs, recessed panels and stepped plinths.
    const ray = this.paintRay;
    ray.ray.direction.set(-nx, -ny, -nz);
    ray.ray.origin.set(x, y, z).addScaledVector(ray.ray.direction, -.32);
    const [hit] = ray.intersectObjects(this.receivers, false);
    if (!hit) {
      this.fx.burst(x, y, z, nx, ny, nz, team);
      return;
    }
    const {object, point, face, instanceId} = hit;
    if (object.isInstancedMesh) {
      object.getMatrixAt(instanceId, this.paintMatrix);
      this.paintMatrix.premultiply(object.matrixWorld);
    } else this.paintMatrix.copy(object.matrixWorld);
    const n = _vA.copy(face.normal).applyNormalMatrix(this.paintNormal.getNormalMatrix(this.paintMatrix));
    if (n.dot(ray.ray.direction) > 0) n.negate();
    this.fx.addSplat(point.x, point.y, point.z, n.x, n.y, n.z, team, size, true, ev, solid);
  }

  handleEvents(evs) {
    for (const ev of evs) {
      if (ev.type === 'splat') {
        this.paintImpact(ev);
      } else if (ev.type === 'hit') {
        this.fx.burst(ev.x, ev.y, ev.z, 0, 0.5, 0, ev.team, ev.killed ? 22 : 10, ev.killed ? 6.8 : 4.8);
        if (ev.victim === 0) {
          this.shake = Math.min(0.08, this.shake + 0.045);
          this.stage.hurt.value = Math.min(0.65, this.stage.hurt.value + 0.35);
        }
      } else if (ev.type === 'fire') {
        this.pendingShots.push(ev);
        if (ev.id === 0) this.viewmodel.fire(ev.weaponIdx);
      } else if (ev.type === 'grenade_boom') {
        this.fx.burst(ev.x, ev.y + 0.25, ev.z, 0, 1, 0, ev.team, 42, 9.5);
        this.shake = Math.min(0.12, this.shake + 0.06);
      } else if (ev.type === 'step' && ev.id === 0) {
        this.stepJolt = ev.sprint ? 0.028 : 0.015;
      }
    }
  }

  update(dt, alpha = 1) {
    this.t += dt;
    this.giU.uGiBounce.value = this.giBounceOn ? 1.0 : 0.0;
    if (this.stage.gi) this.stage.gi.giIntensity.value = this.giBounceOn ? 8.5 : 0;
    this.stage.hurt.value = Math.max(0, this.stage.hurt.value - dt * 1.6);

    const p0 = this.match.soldiers[0];
    this.shake *= Math.exp(-14 * dt);
    this.stepJolt *= Math.exp(-16 * dt);

    // Keep the horizon steady even while the marker moves.
    if (p0.alive) {
      const [ex, ey, ez] = this.match.eyePos(p0);
      const breathY = Math.sin(this.t * (2.2 + p0.breath * 2.8)) * (0.006 + p0.breath * 0.012);
      // Blend translation between physics ticks. Aim still follows the latest
      // mouse input on every rendered frame, independent of the tick rate.
      const lag = 1 - alpha;
      this.camera.position.set(
        ex + (p0.prevX - p0.x) * lag + (Math.random() - 0.5) * this.shake,
        ey + (p0.prevY - p0.y) * lag - this.stepJolt + breathY + (Math.random() - 0.5) * this.shake,
        ez + (p0.prevZ - p0.z) * lag
      );
      const follow = 1 - Math.exp(-37 * dt);
      this.cameraPitchKick += (p0.recoilPitch * .68 - this.cameraPitchKick) * follow;
      this.cameraYawKick += (p0.recoilYaw * .62 - this.cameraYawKick) * follow;
      this.camera.rotation.set(
        p0.pitch + this.cameraPitchKick - this.stepJolt * 0.3,
        p0.yaw + this.cameraYawKick,
        p0.slideTimer > 0 ? 0.075 : 0,
        'YXZ'
      );

      const wFov = [50, 28, 56][p0.weaponIdx] || 50;
      const targetFov = THREE.MathUtils.lerp(this.baseFov + (p0.sprinting ? 4 : 0), wFov, p0.adsBlend);
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 16);
        this.camera.updateProjectionMatrix();
      }
    } else {
      this.cameraPitchKick = this.cameraYawKick = 0;
      // Stop the chase camera just short of cover or the perimeter wall.
      _vA.set(Math.sin(p0.yaw),.62,Math.cos(p0.yaw)).normalize();
      const hit = this.match.raycastWorld(p0.x,p0.y+.8,p0.z,_vA.x,_vA.y,_vA.z,4.1);
      this.camera.position.set(p0.x,p0.y+.8,p0.z).addScaledVector(_vA, hit ? Math.max(.1,hit.t-.15) : 4.1);
      this.camera.lookAt(p0.x,p0.y+.8,p0.z);
      if (this.camera.fov !== this.baseFov) {
        this.camera.fov = this.baseFov;
        this.camera.updateProjectionMatrix();
      }
    }

    // 2. Real-time 1-Bounce Tactical Flashlight GI (F key!)
    this.giU.uFlashOn.value = this.flashlightOn ? 1.0 : 0.0;
    if (this.flashlightOn) {
      this.camera.getWorldDirection(_vA);
      this.giU.uFlashPos.value.copy(this.camera.position);
      this.giU.uFlashDir.value.copy(_vA);
      const hit = this.match.raycastWorld(
        this.camera.position.x, this.camera.position.y, this.camera.position.z,
        _vA.x, _vA.y, _vA.z, 26
      );
      if (hit) {
        this.giU.uFlashBouncePos.value.set(
          this.camera.position.x + _vA.x * (hit.t - 0.12) + hit.nx * 0.2,
          this.camera.position.y + _vA.y * (hit.t - 0.12) + hit.ny * 0.2,
          this.camera.position.z + _vA.z * (hit.t - 0.12) + hit.nz * 0.2
        );
        albedoColorFor(hit.solid.mat, this.giU.uFlashBounceCol.value);
      } else {
        this.giU.uFlashBounceCol.value.setRGB(0, 0, 0);
      }
    }

    // 3. Calibrated Afterlight HDR Eye Auto-Exposure (~0.66 outdoor sun .. 0.88 deep shadow)!
    if (this.autoExposure) {
      this.probes.sample(this.camera.position.x, this.camera.position.y, this.camera.position.z, _probeOut);
      this.camera.getWorldDirection(_vA);
      const lookingSun = Math.max(0, _vA.dot(_sunVec));
      const roomLum = (_probeOut.sky.r + _probeOut.sky.g + _probeOut.sky.b) * 0.33 + _probeOut.sunVis * 0.55;
      const targetExp = THREE.MathUtils.clamp(0.88 - roomLum * 0.16 - lookingSun * 0.14, 0.64, 0.90);
      const speed = targetExp < this.exposure ? 3.8 : 1.3;
      this.exposure += (targetExp - this.exposure) * Math.min(1, dt * speed);
    } else {
      this.exposure += (0.76 - this.exposure) * Math.min(1, dt * 4);
    }
    this.stage.exposure.value = this.exposure;

    // 4. Sync Gloved CNC Marker Viewmodel & Rigged Human Tactical Soldiers
    this.camera.getWorldDirection(_vA);
    const eye = this.camera.position;
    const cover = this.match.raycastWorld(eye.x,eye.y-.14,eye.z,_vA.x,_vA.y,_vA.z,1.1);
    this.viewmodel.update(dt,p0,this.probes,this.giBounceOn ? 1 : 0,this.flashlightOn,cover?.t);

    for (let i = 0; i < this.soldierActors.length; i++) {
      if (!this.match.soldiers[i] || (i === 0 && p0.alive)) {
        this.soldierActors[i].group.visible = false;
      } else {
        this.soldierActors[i].sync(dt, this.match.soldiers[i], alpha);
      }
    }

    // 5. Animate Conquest Flag Banners & Capture Rings
    for (let i = 0; i < this.flagMeshes.length; i++) {
      const fm = this.flagMeshes[i];
      const f = this.match.flags[i];
      fm.g.visible = this.match.mode === 'conquest';
      if (!fm.g.visible) continue;
      const col = f.owner === 0 ? '#1084be' : (f.owner === 1 ? '#c43b1a' : '#565e66');
      fm.bMat.color.set(col);
      fm.bMat.emissive.set(col);
      fm.bMat.emissiveIntensity = f.contested ? (0.22 + 0.18 * Math.sin(this.t * 10)) : 0.08;
      fm.ringMat.color.set(col);
      fm.ringMat.opacity = f.contested ? (0.30 + 0.20 * Math.sin(this.t * 10)) : 0.18;
      fm.banner.position.y = 2.6 + Math.abs(f.progress) * 1.65;
      fm.banner.rotation.y = Math.sin(this.t * 3.2 + i * 2) * 0.22;
      const pos = fm.banner.geometry.attributes.position;
      for (let k=0;k<pos.count;k++){
        const u = (pos.getX(k)+0.65)/1.3;
        pos.setZ(k, u*(Math.sin(7*u-this.t*4+i)*0.12+Math.sin(12*u-this.t*6)*0.07));
      }
      pos.needsUpdate = true;
      fm.banner.geometry.computeVertexNormals();
    }

    // Read the animated barrel only after the camera and both rigs have moved.
    for (const shot of this.pendingShots) {
      if (shot.id === 0) {
        if (!p0.alive || this.viewmodel.lowered > .3) continue;
        this.viewmodel.muzzlePosition(_vA);
      } else {
        const marker = this.soldierActors[shot.id]?.actor.weapon;
        if (!marker?.visible) continue;
        marker.localToWorld(_vA.set(0, .86, .025));
      }
      const visible = shot.id === 0
        ? !cover && this.viewmodel.gunGroup.visible
        : eye.distanceToSquared(_vA) < 625 && this.match.hasLineOfSight(eye.x, eye.y, eye.z, _vA.x, _vA.y, _vA.z);
      this.fx.launch(shot, _vA, visible);
    }
    this.pendingShots.length = 0;
    this.fx.update(dt, this.match, this.camera, alpha);
  }
}
