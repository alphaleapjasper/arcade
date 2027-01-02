// Skyline Rush look: zone palettes, the "bent world" vertex patch (the road appears to curve and
// roll while the physics stays straight), procedural models and the reflection environment.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { photoEnvironment, weather } from '../shared/proc/photo.js';
import { bevelBox, boxUV } from '../shared/proc/shapes.js';
import { ROAD_HALF, TILE, SIZE } from './course.js';

export const ZONE_LEN = 1500;
export const ZONES = [
  // the same city at five hours of the evening. light: the photograph that lights it, how bright, and its tint
  { name: 'Neon Mile', sky: ['#101d38', '#4d5577', '#f0905c'], a: '#f4588f', b: '#62c4dd', sun: '#ffcf9a', win: '#ffd6ac', fog: '#584b5c', light: ['evening', 0.72, '#ffe4d2'] },
  { name: 'Ion Harbor', sky: ['#0a1624', '#34495f', '#8fb2c8'], a: '#55b6da', b: '#8292dc', sun: '#dceaf4', win: '#d2e2f0', fog: '#3a4b5a', light: ['rain', 0.46, '#d6e6f6'] },
  { name: 'Ember Ridge', sky: ['#1d1a26', '#70504b', '#f2934e'], a: '#f27a3c', b: '#eac253', sun: '#ffdba6', win: '#ffcf9c', fog: '#5d463e', light: ['evening', 0.80, '#ffd8b0'] },
  { name: 'Viridian', sky: ['#0b1b1d', '#3c5957', '#bcd0ab'], a: '#57c79c', b: '#b6cb5c', sun: '#f0f2d8', win: '#e7edc9', fog: '#3c524f', light: ['rain', 0.48, '#dcf0e0'] },
  { name: 'Ultraviolet', sky: ['#12122b', '#4a4468', '#c99cc2'], a: '#ab8ce4', b: '#e38ec6', sun: '#ffe6ee', win: '#e5d4f3', fog: '#453f58', light: ['evening', 0.62, '#e8dcff'] },
];
export const zoneAt = (s) => Math.floor(Math.max(0, s) / ZONE_LEN) % ZONES.length;

export const SKINS = [
  { name: 'Volt', body: '#2a1b5e', neon: '#29e7ff', need: 0 },
  { name: 'Flare', body: '#5e0f2e', neon: '#ff3d8b', need: 2 },
  { name: 'Citrus', body: '#3a3a0c', neon: '#d4ff3d', need: 4 },
  { name: 'Glacier', body: '#d8e6f5', neon: '#4d8bff', need: 7 },
  { name: 'Inferno', body: '#1a0a05', neon: '#ff7a1a', need: 10 },
  { name: 'Prism', body: '#101014', neon: '#ffffff', need: 14, rainbow: true },
];

export const col = (h) => new THREE.Color(h);

// ---------------------------------------------------------------- the bend
// Applied in view space after the usual projection setup: points further ahead shift sideways
// and down by distance squared, which reads as a curving, cresting road.
export const BEND = { value: new THREE.Vector2(0, 0) };
export const BEND_GLSL = /* glsl */`
  uniform vec2 uBend;
  vec4 bendView(vec4 mv) {
    float d = max(0.0, -mv.z);
    mv.x += uBend.x * d * d;
    mv.y -= uBend.y * d * d;
    return mv;
  }`;

/** Patch a built-in material so it follows the bend. extra(shader) can add its own changes. */
export function bent(mat, key = '', extra) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBend = BEND;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + BEND_GLSL)
      .replace('#include <project_vertex>', '#include <project_vertex>\nmvPosition = bendView(mvPosition);\ngl_Position = projectionMatrix * mvPosition;');
    if (extra) extra(sh);
  };
  mat.customProgramCacheKey = () => 'bent' + key;
  return mat;
}

/** Vertex shader prelude for our own ShaderMaterials: instancing-aware, bent. */
export const VERT_HEAD = /* glsl */`
  ${BEND_GLSL}
  vec4 viewPos(vec3 p) {
    #ifdef USE_INSTANCING
      vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
    #else
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
    #endif
    return bendView(mv);
  }`;

// ---------------------------------------------------------------- environment
const envCache = new Map();
export function neonEnvironment(renderer, zone) {
  if (envCache.has(zone.name)) return envCache.get(zone.name);
  const scene = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { a: { value: col(zone.sky[0]) }, b: { value: col(zone.sky[1]) }, c: { value: col(zone.sky[2]) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 a, b, c; varying vec3 vP;
      void main(){ float y = normalize(vP).y;
        vec3 col = mix(b, a, smoothstep(0.0, 0.7, y));
        col = mix(col, c * 1.4, exp(-abs(y) * 9.0) * 0.8);
        col = mix(col, b * 0.25, smoothstep(0.0, -0.5, y));
        gl_FragColor = vec4(col, 1.0); }`,
  }));
  scene.add(sky);
  const panel = (c, x, y, z, w, h) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col(c).multiplyScalar(3), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); scene.add(m);
  };
  panel(zone.a, -6, 2, -4, 5, 1.2);
  panel(zone.b, 6, 1.5, -3, 5, 1.2);
  panel('#ffffff', 0, 7, 2, 6, 2);
  // city light strips around the horizon and warm street lamps overhead, for richer reflections
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, r = 8.5;
    panel(i % 3 === 0 ? zone.b : i % 3 === 1 ? zone.a : '#ffd9a8', Math.cos(a) * r, 0.4 + (i % 4) * 0.5, Math.sin(a) * r, 0.5 + (i % 3) * 0.6, 0.12);
  }
  for (let i = -2; i <= 2; i++) panel('#ffe2b8', i * 2.2, 6, -2, 0.8, 0.25);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(scene, 0.03).texture;
  pm.dispose();
  scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  envCache.set(zone.name, tex);
  return tex;
}

const lit = new Map();
/** The zone's light from a photograph, with its street lamps and signs in front; the painted one until that is here. */
export function cityLight(renderer, zone, done) {
  if (lit.has(zone.name)) return lit.get(zone.name);
  const [name, gain, tint] = zone.light, lamps = [-2, -1, 0, 1, 2].map((i) => ({ color: '#ffdcae', pos: [i * 5, 12, -4], size: [1.6, 0.5], power: 9 }));
  photoEnvironment(renderer, name, { gain, tint, panels: [...lamps, { color: zone.a, pos: [-13, 3, -8], size: [3, 7], power: 1.1 }, { color: zone.b, pos: [13, 4, -6], size: [3, 7], power: 1.1 }] }).then((env) => { lit.set(zone.name, env); done(env); }).catch((err) => console.warn('light:', err));
  return neonEnvironment(renderer, zone);
}

// ---------------------------------------------------------------- models
function profileShape(pts) {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  return s;
}

// A side profile (z forward = -z, y up) extruded across the car's width.
function extrudeAcross(pts, width, bevel = 0.06, curveSegments = 18) {
  const shape = pts instanceof THREE.Shape ? pts : profileShape(pts);
  const g = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: curveSegments > 8 ? 5 : 2, curveSegments });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(Math.PI / 2);   // profile x -> world -z (forward), extrusion -> world x
  return g;
}

/** Bend a hard-edged extrusion into a body: narrower toward the top and the nose, then smooth it. */
function sculpt(g, { top = 0.2, nose = 0.25, noseFrom = 0.6, noseTo = 1.9, y0 = 0.2, y1 = 0.6 } = {}) {
  const p = g.attributes.position;
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = (1 - top * ss(y0, y1, y)) * (1 - nose * ss(noseFrom, noseTo, -z)) * (1 - nose * 0.5 * ss(noseFrom + 0.4, noseTo, z));
    p.setX(i, x * k);
  }
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  g.dispose();
  return m;
}

/** Merge parts into one geometry, keeping only the attributes they all have. */
const merge = (list) => {
  const flat = list.map((x) => (x.index ? x.toNonIndexed() : x));
  const keep = Object.keys(flat[0].attributes).filter((k) => flat.every((g) => g.attributes[k]));
  for (const g of flat) { for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k); g.clearGroups(); }
  const g = mergeGeometries(flat);
  list.forEach((x) => x.dispose());
  return g;
};

/** A smooth hover-car body side profile (x forward, y up). */
function carProfile() {
  const s = new THREE.Shape();
  s.moveTo(1.92, 0.13);
  s.bezierCurveTo(1.98, 0.22, 1.86, 0.29, 1.62, 0.32);
  s.bezierCurveTo(1.1, 0.38, 0.62, 0.47, 0.22, 0.55);
  s.bezierCurveTo(-0.5, 0.64, -1.25, 0.64, -1.68, 0.58);
  s.bezierCurveTo(-1.86, 0.55, -1.92, 0.46, -1.9, 0.32);
  s.lineTo(-1.84, 0.12);
  s.bezierCurveTo(-1.5, 0.05, 1.3, 0.03, 1.92, 0.13);
  return s;
}

/** The player's hover car: { group, bodyMat, neonMat, jetMat, glassMat, tailMat }. */
export function makeCar(skin, env) {
  const group = new THREE.Group();
  const bodyMat = bent(new THREE.MeshPhysicalMaterial({
    color: col(skin.body), metalness: 0.7, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06, envMap: env, envMapIntensity: 1.5,
    iridescence: skin.rainbow ? 1 : 0, iridescenceIOR: 1.6,
  }), 'car');
  // panel gaps: round the bonnet, behind the doors, and along the sills; then the dust of the road on all of it
  weather(bodyMat, { scale: 1.3, grime: 0.22, dirt: '#2a251f', dust: 0.22, rough: 0.10, wear: 0.35, bare: '#a9a7a2', shine: 0.8, rim: 0.45, lines: 'min(min(abs(vPhP.z + 0.66 + vPhP.x * vPhP.x * 0.12), abs(vPhP.z - 0.98)), min(abs(abs(vPhP.x) - 0.52 - vPhP.z * 0.05), abs(vPhP.y - 0.235) + step(0.9, abs(vPhP.z)) * 9.0))' });
  const trimMat = bent(new THREE.MeshPhysicalMaterial({ color: col('#0b0c12'), metalness: 0.6, roughness: 0.42, clearcoat: 0.5, envMap: env, envMapIntensity: 1 }), 'trim');
  weather(trimMat, { scale: 2, rough: 0.18, dust: 0.4, bump: 0.003 });
  const chromeMat = bent(new THREE.MeshStandardMaterial({ color: col('#c8ccd8'), metalness: 1, roughness: 0.14, envMap: env, envMapIntensity: 1.6 }), 'chrome');
  const glassMat = bent(new THREE.MeshPhysicalMaterial({ color: col('#05070f'), metalness: 0.1, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0, envMap: env, envMapIntensity: 2.4, specularIntensity: 1 }), 'glass');
  const neonMat = bent(new THREE.MeshBasicMaterial({ color: col(skin.neon).multiplyScalar(1.1) }), 'neon');
  const tailMat = bent(new THREE.MeshBasicMaterial({ color: col('#ff2a4d').multiplyScalar(3) }), 'tail');
  const headMat = bent(new THREE.MeshBasicMaterial({ color: col('#dff4ff').multiplyScalar(3.2) }), 'head');
  const jetMat = bent(new THREE.MeshBasicMaterial({ color: col(skin.neon).lerp(col('#ffffff'), 0.4).multiplyScalar(3.2) }), 'jet');

  // Body: one smooth shell, tapered to the nose and pulled in at the shoulders.
  const body = sculpt(extrudeAcross(carProfile(), 1.94, 0.14), { top: 0.24, nose: 0.3 });
  group.add(new THREE.Mesh(body, bodyMat));

  // Dark lower parts: skirts, front splitter, rear diffuser with fins, side intakes.
  const trim = [];
  for (const sx of [-1, 1]) {
    trim.push(bevelBox(0.08, 0.14, 2.9, 0.03).translate(sx * 0.9, 0.12, 0.05));
    trim.push(bevelBox(0.07, 0.16, 0.62, 0.04).rotateX(-0.12).translate(sx * 0.86, 0.3, 0.55));
  }
  trim.push(bevelBox(1.5, 0.05, 0.34, 0.02).translate(0, 0.07, -1.82));
  trim.push(bevelBox(1.5, 0.12, 0.32, 0.03).translate(0, 0.12, 1.78));
  for (let i = -2; i <= 2; i++) trim.push(bevelBox(0.03, 0.14, 0.3, 0.01).translate(i * 0.3, 0.12, 1.8));
  // canopy frame and the rear wing with its struts
  trim.push(new THREE.TorusGeometry(1, 0.035, 8, 48).scale(0.47, 1.02, 1).rotateX(Math.PI / 2).rotateX(-0.08).translate(0, 0.6, 0.08));
  const wing = new THREE.Shape();
  wing.moveTo(0.22, 0); wing.bezierCurveTo(0.1, 0.07, -0.18, 0.07, -0.26, 0.02); wing.lineTo(-0.27, -0.01); wing.bezierCurveTo(-0.1, 0.0, 0.1, -0.02, 0.22, 0);
  const wingGeo = extrudeAcross(wing, 1.86, 0.015).translate(0, 0.86, 1.66);
  for (const sx of [-1, 1]) trim.push(bevelBox(0.05, 0.3, 0.16, 0.02).rotateX(0.35).translate(sx * 0.62, 0.72, 1.62));
  for (const sx of [-1, 1]) trim.push(bevelBox(0.05, 0.12, 0.5, 0.02).translate(sx * 0.95, 0.86, 1.66));
  group.add(new THREE.Mesh(merge(trim), trimMat));
  group.add(new THREE.Mesh(wingGeo, bodyMat));

  // Chrome: thruster nozzles and mirror stalks.
  const chrome = [];
  for (const sx of [-1, 1]) {
    chrome.push(new THREE.CylinderGeometry(0.17, 0.2, 0.22, 24, 1, true).rotateX(Math.PI / 2).translate(sx * 0.55, 0.3, 1.9));
    chrome.push(new THREE.TorusGeometry(0.17, 0.025, 8, 24).translate(sx * 0.55, 0.3, 2.01));
  }
  group.add(new THREE.Mesh(merge(chrome), chromeMat));

  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), glassMat);
  canopy.scale.set(0.46, 0.3, 1.0);
  canopy.rotation.x = -0.08;
  canopy.position.set(0, 0.56, 0.08);
  group.add(canopy);

  // Lights.
  const neon = [];
  for (const sx of [-1, 1]) neon.push(bevelBox(0.04, 0.04, 2.7, 0.015).translate(sx * 0.95, 0.05, 0.05));
  neon.push(bevelBox(1.3, 0.025, 0.04, 0.01).translate(0, 0.1, -1.98));
  group.add(new THREE.Mesh(merge(neon), neonMat));
  const heads = [];
  for (const sx of [-1, 1]) heads.push(bevelBox(0.42, 0.045, 0.1, 0.02).rotateY(sx * 0.32).translate(sx * 0.52, 0.27, -1.64));
  group.add(new THREE.Mesh(merge(heads), headMat));
  const tail = [];
  tail.push(bevelBox(1.5, 0.05, 0.05, 0.02).translate(0, 0.47, 1.88));
  for (const sx of [-1, 1]) tail.push(bevelBox(0.22, 0.1, 0.05, 0.02).translate(sx * 0.68, 0.38, 1.88));
  group.add(new THREE.Mesh(merge(tail), tailMat));
  const jets = [];
  for (const sx of [-1, 1]) jets.push(new THREE.CircleGeometry(0.15, 24).translate(sx * 0.55, 0.3, 1.95));
  for (const [x, z] of [[-0.62, -1.1], [0.62, -1.1], [-0.62, 1.1], [0.62, 1.1]]) jets.push(new THREE.CircleGeometry(0.2, 20).rotateX(Math.PI / 2).translate(x, 0.035, z));
  group.add(new THREE.Mesh(merge(jets), jetMat));

  group.traverse((o) => { if (o.isMesh) { o.castShadow = false; } });
  return { group, bodyMat, neonMat, jetMat, glassMat, tailMat, trimMat, chromeMat };
}

/** Where the car's thrusters sit (for glows and trails). */
export const JETS = { x: 0.55, y: 0.3, z: 2.0 };

/** Traffic: two body shapes (a sleek pod and a boxy hauler), each with dark glass via vertex colour, plus light bars. */
export function podGeometry() {
  const paint = (g, c) => {
    const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c; a[i * 3 + 1] = c; a[i * 3 + 2] = c; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };
  const shape = (pts) => { const s = new THREE.Shape(); s.moveTo(...pts[0]); s.splineThru(pts.slice(1).map(([x, y]) => new THREE.Vector2(x, y))); return s; };
  // sleek pod
  const podShell = sculpt(extrudeAcross(shape([[1.5, 0.12], [1.58, 0.3], [1.3, 0.42], [0.9, 0.46], [0.4, 0.5], [0.1, 0.68], [-0.4, 0.74], [-1.1, 0.74], [-1.4, 0.68], [-1.55, 0.6], [-1.6, 0.4], [-1.52, 0.12], [-1.0, 0.04], [1.0, 0.04], [1.5, 0.12]]), 1.62, 0.12, 2), { top: 0.2, nose: 0.18, noseFrom: 0.4, noseTo: 1.6, y0: 0.35, y1: 0.75 });
  const podGlass = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.62, 0.22, 0.85).translate(0, 0.62, -0.15);
  const pod = merge([paint(podShell.toNonIndexed(), 1), paint(podGlass, 0.06)]);
  podShell.dispose();
  // boxy hauler
  const hShell = sculpt(extrudeAcross(shape([[1.5, 0.12], [1.56, 0.4], [1.45, 0.55], [1.15, 0.6], [0.95, 0.66], [0.8, 0.95], [0.5, 0.98], [-0.6, 0.98], [-1.4, 0.98], [-1.55, 0.95], [-1.6, 0.6], [-1.55, 0.12], [-1.0, 0.04], [1.0, 0.04], [1.5, 0.12]]), 1.64, 0.1, 2), { top: 0.1, nose: 0.08, noseFrom: 0.8, noseTo: 1.6, y0: 0.5, y1: 0.98 });
  const hGlass = bevelBox(1.4, 0.26, 0.08, 0.04, 1).rotateX(-0.75).translate(0, 0.8, -0.88);
  const hSide = [-1, 1].map((sx) => bevelBox(0.04, 0.2, 0.9, 0.03, 1).translate(sx * 0.79, 0.78, -0.35));
  const hRib = [0, 1, 2].map((i) => bevelBox(1.5, 0.04, 0.06, 0.02, 1).translate(0, 0.99, 0.1 + i * 0.45));
  const hauler = merge([paint(hShell.toNonIndexed(), 1), paint(hGlass, 0.06), ...hSide.map((g) => paint(g, 0.06)), ...hRib.map((g) => paint(g, 0.5))]);
  hShell.dispose();

  const lights = (tailY, w, headY) => {
    const l = [];
    l.push(bevelBox(w, 0.08, 0.05, 0.02, 1).translate(0, tailY, 1.58));
    for (const sx of [-1, 1]) l.push(bevelBox(0.04, 0.04, 2.5, 0.015, 1).translate(sx * 0.82, 0.12, 0));
    for (const sx of [-1, 1]) l.push(bevelBox(0.3, 0.04, 0.05, 0.015, 1).translate(sx * 0.45, headY, -1.56));
    return merge(l);
  };
  return { bodies: [pod, hauler], lights: [lights(0.5, 1.3, 0.24), lights(0.7, 1.4, 0.34)] };
}

/** A road tile: asphalt deck, concrete side walls with a metal cap, neon rails; the pillar under it. */
export function roadGeometry() {
  const slab = boxUV(new THREE.BoxGeometry(ROAD_HALF * 2 + 0.6, 0.5, TILE, 1, 1, 1).translate(0, -0.25, 0), 4);
  const walls = merge([-1, 1].flatMap((sx) => [
    bevelBox(0.3, 0.42, TILE - 0.04, 0.05, 1).translate(sx * (ROAD_HALF + 0.22), 0.16, 0),
    bevelBox(0.06, 0.36, 0.3, 0.02, 1).translate(sx * (ROAD_HALF + 0.06), 0.18, 0),
  ]));
  const wallsUV = boxUV(walls, 2);
  const caps = merge([-1, 1].map((sx) => bevelBox(0.38, 0.06, TILE - 0.02, 0.02, 1).translate(sx * (ROAD_HALF + 0.22), 0.4, 0)));
  const rails = merge([-1, 1].map((sx) => bevelBox(0.07, 0.07, TILE, 0.03, 1).translate(sx * (ROAD_HALF + 0.03), 0.3, 0)));
  const pillar = merge([
    new THREE.CylinderGeometry(0.9, 1.3, 60, 16).translate(0, -30.5, 0),
    bevelBox(ROAD_HALF * 2 - 1, 0.9, 1.6, 0.1).translate(0, -0.95, 0),
    new THREE.CylinderGeometry(1.05, 1.05, 0.5, 24).translate(0, -1.6, 0),
  ]);
  return { deck: slab, walls: wallsUV, caps, rails, pillar };
}

/** A street lamp on the road's edge (pole, arm, head), local +x points over the road. */
export function lampGeometry() {
  const metal = merge([
    new THREE.CylinderGeometry(0.07, 0.1, 6.2, 12).translate(0, 3.1, 0),
    new THREE.CylinderGeometry(0.16, 0.18, 0.3, 12).translate(0, 0.15, 0),
    new THREE.CylinderGeometry(0.045, 0.045, 1.6, 8).rotateZ(Math.PI / 2 - 0.12).translate(0.78, 6.15, 0),
    bevelBox(0.8, 0.12, 0.28, 0.04, 1).translate(1.5, 6.22, 0),
  ]);
  const head = bevelBox(0.7, 0.04, 0.2, 0.015, 1).translate(1.5, 6.15, 0);
  return { metal, head };
}

/** Animated neon sign: a frame, rows of glyph bars and a flicker, coloured per instance. */
export function signMaterial(time) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uBend: BEND, uT: time },
    vertexShader: VERT_HEAD + /* glsl */`
      attribute float aSeed; varying vec2 vUv; varying vec3 vCol; varying float vSeed; varying vec2 vSize;
      void main() {
        vUv = uv; vSeed = aSeed;
        #ifdef USE_INSTANCING_COLOR
          vCol = instanceColor;
        #else
          vCol = vec3(1.0);
        #endif
        vSize = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        gl_Position = projectionMatrix * viewPos(position);
      }`,
    fragmentShader: /* glsl */`
      uniform float uT; varying vec2 vUv; varying vec3 vCol; varying float vSeed; varying vec2 vSize;
      #define SEED (floor(vSeed * 4096.0 + 0.5) / 4096.0)
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float box(vec2 p, vec2 a, vec2 b, vec2 fw){ vec2 s = smoothstep(a - fw, a + fw, p) * (1.0 - smoothstep(b - fw, b + fw, p)); return s.x * s.y; }
      void main() {
        vec2 p = vUv * vSize;                       // metres
        vec2 fw = fwidth(p) * 0.75 + 0.002;
        float edge = 1.0 - box(p, vec2(0.12), vSize - 0.12, fw);
        float frame = edge * box(p, vec2(0.0), vSize, fw);
        // glyphs: rows of short bars, like characters seen from afar
        float rows = floor(vSize.y / 0.9);
        vec2 q = vec2(p.x - 0.3, p.y - 0.35) / vec2(0.55, (vSize.y - 0.7) / rows);
        vec2 c = floor(q), f = fract(q);
        float on = step(0.32, h(c + SEED * 13.1)) * step(0.0, q.x) * step(q.x, (vSize.x - 0.6) / 0.55) * step(0.0, q.y) * step(q.y, rows);
        float gx = h(c * 1.7 + SEED);
        float glyph = on * (box(f, vec2(0.15, 0.12), vec2(0.85, 0.28), fw) + box(f, vec2(0.15 + gx * 0.4, 0.12), vec2(0.35 + gx * 0.4, 0.88), fw) + step(0.5, gx) * box(f, vec2(0.15, 0.7), vec2(0.85, 0.86), fw));
        // a lit row sweeps down the sign; some signs flicker
        float sweep = 0.6 + 0.4 * smoothstep(0.0, 0.2, abs(fract(uT * 0.25 + SEED) - vUv.y));
        float flick = step(0.82, SEED) * step(0.92, h(vec2(floor(uT * 12.0), SEED))) ;
        vec3 back = vCol * 0.03 + 0.012;                 // a box of smoked acrylic, lit from inside
        vec3 col = back + vCol * frame * 0.9 + mix(vCol, vec3(1.0), 0.45) * min(glyph, 1.0) * 1.15 * sweep;
        col *= 1.0 - flick * 0.85;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  m.extensions = { derivatives: true };
  return m;
}

export function barrierGeometry() {
  const { hw, len, h } = SIZE.barrier;
  return bevelBox(hw * 2, h, len, 0.08, 2).translate(0, h / 2, 0);
}

export function rampGeometry() {
  const { len, h } = SIZE.ramp;
  const pts = [[len / 2, 0], [-len / 2, h], [-len / 2, 0]];   // rises toward the back (car side is +z)
  const g = extrudeAcross(pts.map(([x, y]) => [-x, y]), ROAD_HALF * 2, 0.04);
  return g;
}

export function archGeometry() {
  const parts = [];
  for (const sx of [-1, 1]) parts.push(bevelBox(0.32, 7.5, 0.32, 0.06, 1).translate(sx * (ROAD_HALF + 1.2), 3.75, 0));
  parts.push(bevelBox(ROAD_HALF * 2 + 2.72, 0.32, 0.32, 0.06, 1).translate(0, 7.5, 0));
  parts.push(bevelBox(ROAD_HALF * 2 + 2.72, 0.14, 0.14, 0.04, 1).translate(0, 6.9, 0));
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return g;
}

/** Soft additive billboard glow (halos, sparks). Instanced: per-instance colour via instanceColor. */
export function glowMaterial({ soft = 2.5, size = 1 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uBend: BEND, uSize: { value: size } },
    vertexShader: VERT_HEAD + /* glsl */`
      uniform float uSize;
      varying vec2 vUv; varying vec3 vCol;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vCol = instanceColor;
        #else
          vCol = vec3(1.0);
        #endif
        vec4 c = viewPos(vec3(0.0));
        #ifdef USE_INSTANCING
          float s = length(instanceMatrix[0].xyz);
        #else
          float s = 1.0;
        #endif
        c.xy += position.xy * s * uSize;
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vUv; varying vec3 vCol;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float a = exp(-d * d * ${soft.toFixed(2)}) * (1.0 - smoothstep(0.85, 1.0, d));
        gl_FragColor = vec4(vCol * a, a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}
