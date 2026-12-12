// Skyline Rush look: zone palettes, the "bent world" vertex patch (the road appears to curve and
// roll while the physics stays straight), procedural models and the reflection environment.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROAD_HALF, TILE, SIZE } from './course.js';

export const ZONE_LEN = 1500;
export const ZONES = [
  { name: 'Neon Mile', sky: ['#14012e', '#5a0b6e', '#ff3d8b'], a: '#ff3df2', b: '#29e7ff', sun: '#ffb13b', win: '#ff9be6', fog: '#2a0838' },
  { name: 'Ion Harbor', sky: ['#010b24', '#0a3a6e', '#2ee6ff'], a: '#29e7ff', b: '#6c5bff', sun: '#9ff3ff', win: '#8fd8ff', fog: '#061a38' },
  { name: 'Ember Ridge', sky: ['#1c0303', '#6e1a0a', '#ff7a2e'], a: '#ff6a2e', b: '#ffd23d', sun: '#ffd08a', win: '#ffc48a', fog: '#2e0c06' },
  { name: 'Viridian', sky: ['#02140f', '#0b5546', '#3dffb8'], a: '#3dffb8', b: '#c4ff3d', sun: '#d9fff0', win: '#a8ffd9', fog: '#06241c' },
  { name: 'Ultraviolet', sky: ['#07021c', '#2b0b6e', '#b85cff'], a: '#b85cff', b: '#ff5cd6', sun: '#ffd6ff', win: '#d6b3ff', fog: '#140a32' },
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
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(scene, 0.03).texture;
  pm.dispose();
  scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  envCache.set(zone.name, tex);
  return tex;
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
function extrudeAcross(pts, width, bevel = 0.06) {
  const g = new THREE.ExtrudeGeometry(profileShape(pts), { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(Math.PI / 2);   // profile x -> world -z (forward), extrusion -> world x
  return g;
}

/** The player's hover car: { group, body (material), neon (material), parts }. */
export function makeCar(skin, env) {
  const group = new THREE.Group();
  const bodyMat = bent(new THREE.MeshPhysicalMaterial({
    color: col(skin.body), metalness: 0.55, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12, envMap: env, envMapIntensity: 1.3,
  }), 'car');
  const glassMat = bent(new THREE.MeshPhysicalMaterial({ color: col('#0a0f22'), metalness: 0.2, roughness: 0.05, clearcoat: 1, envMap: env, envMapIntensity: 2 }), 'glass');
  const neonMat = bent(new THREE.MeshBasicMaterial({ color: col(skin.neon).multiplyScalar(2.6) }), 'neon');
  const tailMat = bent(new THREE.MeshBasicMaterial({ color: col('#ff2a4d').multiplyScalar(3) }), 'tail');
  const jetMat = bent(new THREE.MeshBasicMaterial({ color: col(skin.neon).lerp(col('#ffffff'), 0.4).multiplyScalar(3.2) }), 'jet');

  // Wedge body: nose low at the front (x = 1.8 -> forward), tail high at the back.
  const body = extrudeAcross([[1.85, 0.12], [1.7, 0.32], [0.4, 0.55], [-1.3, 0.62], [-1.75, 0.55], [-1.8, 0.18], [-1.4, 0.05], [1.2, 0.02]], 1.7, 0.08);
  const pods = [-1, 1].map((sx) => {
    const p = extrudeAcross([[1.2, 0.08], [0.9, 0.3], [-1.6, 0.42], [-1.95, 0.3], [-1.9, 0.08]], 0.42, 0.05);
    p.translate(sx * 0.95, -0.02, 0);
    return p;
  });
  const fin = extrudeAcross([[-0.9, 0.6], [-1.55, 1.0], [-1.8, 1.0], [-1.65, 0.6]], 0.12, 0.02);
  const bodyGeo = mergeGeometries([body, ...pods, fin]);
  [body, ...pods, fin].forEach((g) => g.dispose());
  group.add(new THREE.Mesh(bodyGeo, bodyMat));

  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), glassMat);
  canopy.scale.set(0.55, 0.36, 1.05);
  canopy.position.set(0, 0.52, 0.05);
  group.add(canopy);

  const strips = [];
  for (const sx of [-1, 1]) {
    const s = new THREE.BoxGeometry(0.05, 0.05, 3.2);
    s.translate(sx * 1.18, 0.12, 0.1);
    strips.push(s);
    const t = new THREE.BoxGeometry(0.4, 0.04, 0.04);
    t.translate(sx * 0.95, 0.38, 1.94);
    strips.push(t);
  }
  const nose = new THREE.BoxGeometry(1.2, 0.03, 0.04);
  nose.translate(0, 0.2, -1.84);
  strips.push(nose);
  group.add(new THREE.Mesh(mergeGeometries(strips), neonMat));
  strips.forEach((g) => g.dispose());

  const tail = new THREE.BoxGeometry(1.3, 0.07, 0.04);
  tail.translate(0, 0.5, 1.79);
  group.add(new THREE.Mesh(tail, tailMat));

  const jets = [-1, 1].map((sx) => {
    const j = new THREE.CylinderGeometry(0.16, 0.2, 0.1, 16);
    j.rotateX(Math.PI / 2);
    j.translate(sx * 0.95, 0.2, 1.97);
    return j;
  });
  group.add(new THREE.Mesh(mergeGeometries(jets), jetMat));
  jets.forEach((g) => g.dispose());

  return { group, bodyMat, neonMat, jetMat, glassMat, tailMat };
}

/** Traffic pod body (merged, one material) and its light bars (one material). */
export function podGeometry() {
  const body = extrudeAcross([[1.5, 0.15], [1.2, 0.5], [0.2, 0.72], [-1.3, 0.72], [-1.5, 0.5], [-1.5, 0.15], [1.2, 0.05]], 1.6, 0.1);
  const lights = [];
  const t = new THREE.BoxGeometry(1.4, 0.1, 0.05); t.translate(0, 0.55, 1.52); lights.push(t);
  for (const sx of [-1, 1]) { const s = new THREE.BoxGeometry(0.05, 0.05, 2.6); s.translate(sx * 0.82, 0.14, 0); lights.push(s); }
  const lightGeo = mergeGeometries(lights);
  lights.forEach((g) => g.dispose());
  return { body, lights: lightGeo };
}

/** A road tile: deck with a neon rail on each edge (rails as a separate geometry). */
export function roadGeometry() {
  const slab = new THREE.BoxGeometry(ROAD_HALF * 2 + 0.6, 0.5, TILE, 1, 1, 1);
  slab.translate(0, -0.25, 0);
  const walls = [-1, 1].map((sx) => { const w = new THREE.BoxGeometry(0.14, 0.3, TILE); w.translate(sx * (ROAD_HALF + 0.22), 0.15, 0); return w; });
  const deck = mergeGeometries([slab, ...walls]);
  [slab, ...walls].forEach((g) => g.dispose());
  const rails = [];
  for (const sx of [-1, 1]) {
    const r = new THREE.BoxGeometry(0.16, 0.16, TILE);
    r.translate(sx * (ROAD_HALF + 0.22), 0.36, 0);
    rails.push(r);
  }
  const railGeo = mergeGeometries(rails);
  rails.forEach((g) => g.dispose());
  const pillar = new THREE.CylinderGeometry(0.9, 1.3, 60, 8);
  pillar.translate(0, -30.5, 0);
  return { deck, rails: railGeo, pillar };
}

export function barrierGeometry() {
  const { hw, len, h } = SIZE.barrier;
  const g = new THREE.BoxGeometry(hw * 2, h, len);
  g.translate(0, h / 2, 0);
  return g;
}

export function rampGeometry() {
  const { len, h } = SIZE.ramp;
  const pts = [[len / 2, 0], [-len / 2, h], [-len / 2, 0]];   // rises toward the back (car side is +z)
  const g = extrudeAcross(pts.map(([x, y]) => [-x, y]), ROAD_HALF * 2, 0.04);
  return g;
}

export function archGeometry() {
  const parts = [];
  for (const sx of [-1, 1]) { const p = new THREE.BoxGeometry(0.35, 7.5, 0.35); p.translate(sx * (ROAD_HALF + 1.2), 3.75, 0); parts.push(p); }
  const top = new THREE.BoxGeometry(ROAD_HALF * 2 + 2.75, 0.35, 0.35); top.translate(0, 7.5, 0); parts.push(top);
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
