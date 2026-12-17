// The gallery hall's scenery, all made in code: a night sky with a distant skyline, a polished stone
// floor that reflects each portal's live picture, a colonnade, a plinth under each portal, light
// shafts and four slowly turning sculptures. hall.js owns the portals; this file dresses the room.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bakeEnvironment } from '../shared/proc/sky.js';
import { bevelBox, lathe, rng } from '../shared/proc/shapes.js';

const FOG = new THREE.Color(0x07041a);

// ------------------------------------------------------------------ sky
const SKY_FRAG = /* glsl */`
uniform float uTime; varying vec3 vP;
float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n3(p); p = p * 2.07 + 0.31; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vP);
  float y = d.y;
  vec3 c = mix(vec3(0.07, 0.03, 0.15), vec3(0.008, 0.006, 0.03), smoothstep(-0.02, 0.55, y));
  // nebula: two soft coloured drifts
  float n = fbm(d * 2.6 + vec3(uTime * 0.01, 0.0, 0.0));
  float m = fbm(d * 5.0 - vec3(0.0, uTime * 0.008, 3.0));
  c += vec3(0.32, 0.08, 0.42) * smoothstep(0.45, 0.85, n) * 0.22 * smoothstep(0.0, 0.25, y);
  c += vec3(0.05, 0.25, 0.4) * smoothstep(0.55, 0.9, m) * 0.14 * smoothstep(0.05, 0.35, y);
  // stars, twinkling
  vec3 sp = d * 300.0; vec3 ip = floor(sp);
  float st = step(0.9965, h3(ip)) * smoothstep(0.45, 0.0, length(fract(sp) - 0.5));
  c += vec3(0.85, 0.88, 1.0) * st * (0.5 + 0.5 * sin(uTime * (1.0 + h3(ip + 3.0) * 3.0) + h3(ip) * 50.0)) * smoothstep(0.02, 0.2, y) * 1.4;
  // horizon glow
  c += vec3(0.55, 0.16, 0.62) * exp(-abs(y - 0.015) * 16.0) * 0.42;
  c += vec3(0.12, 0.42, 0.62) * exp(-abs(y - 0.05) * 7.0) * 0.08;
  // a distant city skyline with lit windows
  float a = atan(d.x, -d.z) * 34.0;
  float col = floor(a), fa = fract(a);
  float hb = 0.012 + 0.055 * pow(h1(col), 2.2) + 0.02 * h1(col + 7.0) * step(0.8, h1(col + 3.0));
  float inset = step(0.08, fa) * step(fa, 0.92);
  hb *= mix(0.7, 1.0, inset);
  if (y < hb && y > -0.03) {
    vec3 sil = vec3(0.018, 0.012, 0.04) + vec3(0.25, 0.08, 0.35) * smoothstep(hb - 0.03, hb, y) * 0.15;
    vec2 w = vec2(fa * 6.0, y * 260.0);
    float win = step(0.62, h3(vec3(floor(w), col))) * step(0.3, fract(w.x)) * step(0.35, fract(w.y)) * inset;
    sil += mix(vec3(1.0, 0.55, 0.85), vec3(0.4, 0.85, 1.0), h1(col + 1.3)) * win * 0.5;
    c = sil;
  }
  gl_FragColor = vec4(c, 1.0);
}`;

function makeSky(TIME) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(90, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uTime: TIME },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: SKY_FRAG,
  }));
  m.renderOrder = -1000;
  return m;
}

// ------------------------------------------------------------------ floor
// Each portal is mirrored in the floor: the reflected view ray is traced into the portal's own
// space and, where it lands on the screen, the portal's live picture is sampled (blurred with
// distance); near the edge it picks up the neon rim.
function floorShader(n, taps) {
  const blocks = [];
  for (let i = 0; i < n; i++) {
    blocks.push(`{
      vec3 o = (uInv[${i}] * vec4(vW, 1.0)).xyz;
      vec3 rd = (uInv[${i}] * vec4(r, 0.0)).xyz;
      if (rd.z < -1e-4 && o.z > 0.0) {
        float t = -o.z / rd.z;
        vec2 p = o.xy + rd.xy * t;
        vec2 hs = uS[${i}] * 0.5;
        float dd = box(p, hs, 0.22);
        float blur = 0.004 + t * 0.006;
        if (dd < 0.6) {
          vec2 uv = p / uS[${i}] + 0.5;
          vec3 pic = vec3(0.0);
          if (dd < 0.0) {
            ${taps > 1 ? `pic = (tex(uM${i}, uv) * 2.0 + tex(uM${i}, uv + vec2(blur, 0.0)) + tex(uM${i}, uv - vec2(blur, 0.0))
              + tex(uM${i}, uv + vec2(0.0, blur * 1.6)) + tex(uM${i}, uv - vec2(0.0, blur * 1.6))) / 6.0;`
              : `pic = tex(uM${i}, uv);`}
            pic *= uR[${i}] * (0.75 + 0.3 * uK[${i}]);
          }
          vec3 rim = mix(uA[${i}], uB[${i}], clamp(uv.y, 0.0, 1.0)) * exp(-abs(dd - 0.13) * (14.0 - t * 0.8)) * (1.6 + uK[${i}] * 1.6);
          float fade = exp(-t * 0.32) * smoothstep(0.6, 0.0, dd);
          refl += (pic + rim) * fade;
        }
      }
    }`);
  }
  return /* glsl */`
uniform float uTime; uniform float uWet;
uniform mat4 uInv[${n}]; uniform vec2 uS[${n}]; uniform vec3 uA[${n}], uB[${n}], uP[${n}], uC[${n}]; uniform float uK[${n}], uR[${n}];
${Array.from({ length: n }, (_, i) => `uniform sampler2D uM${i};`).join('\n')}
varying vec3 vW;
vec3 tex(sampler2D s, vec2 uv) { return texture2D(s, clamp(uv, 0.002, 0.998)).rgb; }
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
void main() {
  // polished dark stone tiles, 1.6 units, with a faint glowing seam
  vec2 tp = vW.xz / 1.6;
  vec2 id = floor(tp), f = fract(tp);
  vec2 e = 0.5 - abs(f - 0.5);
  float seam = 1.0 - smoothstep(0.0, 1.2, min(e.x, e.y) / fwidth(tp.x) * 0.5);
  float tone = h2(id) * 0.5 + n2(vW.xz * 1.3) * 0.35 + n2(vW.xz * 0.27 + 4.0) * 0.4;
  float vein = smoothstep(0.02, 0.0, abs(n2(vW.xz * 0.35 + id * 3.1) - 0.5));
  vec3 base = mix(vec3(0.016, 0.011, 0.034), vec3(0.034, 0.024, 0.06), tone) + vec3(0.02, 0.014, 0.03) * vein;
  float near = exp(-length(vW.xz - vec2(0.0, 2.0)) * 0.08);
  base = base * (1.0 - seam * 0.65) + vec3(0.3, 0.16, 0.8) * seam * near * 0.12;

  vec3 V = normalize(vW - cameraPosition);
  // a little ripple in the polish so the reflections are not glass-perfect
  vec2 wob = (vec2(n2(vW.xz * 3.0), n2(vW.xz * 3.0 + 9.0)) - 0.5) * 0.02;
  vec3 r = normalize(vec3(V.x + wob.x, -V.y, V.z + wob.y));
  vec3 refl = vec3(0.0);
  ${blocks.join('\n')}
  // the sky's horizon glow, mirrored
  refl += vec3(0.5, 0.14, 0.6) * exp(-abs(r.y - 0.02) * 12.0) * 0.18;
  float fres = 0.12 + 0.75 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 4.0);
  vec3 c = base + refl * fres * uWet * (1.0 - seam * 0.6);
  // pools of light under the portals
  for (int i = 0; i < ${n}; i++) {
    vec2 d = (vW.xz - uP[i].xz) * vec2(0.5, 0.85);
    c += uC[i] * exp(-dot(d, d) * 0.8) * uK[i] * 0.55;
  }
  float fd = length(vW - cameraPosition);
  c = mix(c, ${glslColor(FOG)}, smoothstep(18.0, 46.0, fd));
  gl_FragColor = vec4(c, 1.0);
}`;
}
function glslColor(c) { return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; }

// ------------------------------------------------------------------ colonnade
function columnGeometry(H, seed) {
  const R = 0.36, base = 0.42, cap = 0.5;
  const prof = [];
  // shaft with entasis
  for (let i = 0; i <= 18; i++) { const t = i / 18, y = base + t * (H - base - cap); prof.push([R * (1 - 0.1 * t * t) * (1 + 0.04 * Math.sin(Math.PI * t)), y]); }
  const shaft = lathe(prof, 64);
  // flutes
  const pos = shaft.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
    const a = Math.atan2(z, x), r = Math.hypot(x, z);
    const fl = Math.pow(Math.abs(Math.cos(a * 10)), 0.6);
    const edge = Math.min(1, (y - base) / 0.25, (H - cap - y) / 0.25);
    const k = 1 - 0.07 * (1 - fl) * Math.max(0, edge);
    pos.setXYZ(i, x / r * r * k, y, z / r * r * k);
  }
  shaft.computeVertexNormals();
  const torus = (r, t, y) => lathe(Array.from({ length: 13 }, (_, i) => { const a = -Math.PI / 2 + i / 12 * Math.PI; return [r + Math.cos(a) * t, y + Math.sin(a) * t]; }), 48);
  const parts = [
    bevelBox(1.05, 0.26, 1.05, 0.05).translate(0, 0.13, 0),
    torus(0.42, 0.08, 0.34),
    shaft,
    torus(0.36, 0.07, H - cap + 0.04),
    lathe([[0.32, H - cap + 0.08], [0.5, H - 0.2], [0.56, H - 0.16]], 48),
    bevelBox(1.12, 0.18, 1.12, 0.04).translate(0, H - 0.09, 0),
  ];
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

/** Stone lit from below by coloured light: a wash term on top of the physical lighting. */
function washStone(color, rough = 0.42) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.05 });
  m.userData.wash = { value: new THREE.Color('#7a3cff') };
  m.onBeforeCompile = (s) => {
    s.uniforms.uWash = m.userData.wash;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; uniform vec3 uWash;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += uWash * (exp(-vWP.y * 0.55) * 0.07 + exp(-max(vWP.y - 0.0, 0.0) * 3.0) * 0.05) * diffuseColor.rgb * 6.0;`);
  };
  return m;
}

// ------------------------------------------------------------------ additive helpers
function additive(mat) {
  mat.transparent = true;
  mat.depthWrite = false;
  mat.blending = THREE.CustomBlending;
  mat.blendEquation = THREE.AddEquation;
  mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.OneFactor;
  mat.blendSrcAlpha = THREE.ZeroFactor; mat.blendDstAlpha = THREE.OneFactor;
  return mat;
}

function shaftMaterial(color) {
  return additive(new THREE.ShaderMaterial({
    uniforms: { uC: { value: color }, uK: { value: 0.5 }, uTime: { value: 0 } },
    vertexShader: `varying vec3 vN, vV; varying float vY;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); vY = uv.y;
        gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uC; uniform float uK, uTime; varying vec3 vN, vV; varying float vY;
      void main(){
        float f = pow(abs(dot(normalize(vN), vV)), 2.0);
        float along = smoothstep(0.0, 0.25, vY) * smoothstep(1.0, 0.55, vY);
        float flick = 0.85 + 0.15 * sin(uTime * 1.3 + vY * 6.0);
        gl_FragColor = vec4(uC * f * along * flick * (0.05 + uK * 0.08), 0.0);
      }`,
    side: THREE.FrontSide,
  }));
}

// ------------------------------------------------------------------ sculptures
function sculptures(tier) {
  const out = [];
  const ir = (v) => (tier >= 2 ? v : 0);
  const gem = new THREE.Mesh(new THREE.IcosahedronGeometry(1.35, 0), new THREE.MeshPhysicalMaterial({
    // lit from inside: as a mirror-like metal, facets that turned toward the dark sky blinked black
    color: '#c45ae8', metalness: 0.25, roughness: 0.2, clearcoat: 1, iridescence: ir(1), iridescenceIOR: 1.7,
    emissive: '#ff3df2', emissiveIntensity: 0.32, flatShading: true, envMapIntensity: 2.2,
  }));
  out.push({ mesh: gem, pos: [-11.4, 7.2, -6.5], spin: [0.12, 0.18] });

  const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(1, 0.3, tier >= 2 ? 220 : 120, tier >= 2 ? 24 : 14), new THREE.MeshPhysicalMaterial({
    color: '#bfefff', metalness: 1, roughness: 0.12, clearcoat: 1, envMapIntensity: 2.4, iridescence: ir(0.5),
  }));
  out.push({ mesh: knot, pos: [12.2, 7.6, -7], spin: [0.08, 0.14] });

  // crystal cluster: tall octahedra from one root
  const R = rng(11), parts = [];
  for (let i = 0; i < 7; i++) {
    const g = new THREE.OctahedronGeometry(1, 0);
    const len = 0.9 + R() * 1.2, w = 0.22 + R() * 0.16;
    g.scale(w, len, w).translate(0, len * 0.85, 0);
    g.rotateZ((R() - 0.5) * 1.1).rotateX((R() - 0.5) * 1.1);
    parts.push(g);
  }
  const crystal = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshPhysicalMaterial({
    color: '#ffd77a', metalness: 0, roughness: 0.08, clearcoat: 1, emissive: '#ff9a1f', emissiveIntensity: 0.55,
    flatShading: true, iridescence: ir(0.6), envMapIntensity: 1.8,
  }));
  out.push({ mesh: crystal, pos: [-13.5, 0, -2.5], spin: [0, 0.2] });

  const ring = new THREE.Group();
  const band = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.1, 20, 120), new THREE.MeshPhysicalMaterial({
    color: '#ffb3c4', metalness: 1, roughness: 0.16, clearcoat: 1, envMapIntensity: 2.2,
  }));
  ring.add(band);
  const orbs = [];
  for (let i = 0; i < 3; i++) {
    const o = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff4d6d').multiplyScalar(4) }));
    ring.add(o); orbs.push(o);
  }
  ring.userData.orbs = orbs;
  out.push({ mesh: ring, pos: [14, 2.0, -2], spin: [0.25, 0.1] });
  return out;
}

// ------------------------------------------------------------------ the room
export function buildRoom({ renderer, scene, TIME, portals, tier }) {
  const n = portals.length;
  // lighting: a baked night environment with a coloured panel per portal, for reflections
  scene.environment = bakeEnvironment(renderer, {
    zenith: '#0a0622', horizon: '#3a1a66', ground: '#08060f', sunColor: '#000000', sunSize: 0.001, sunGlow: 0,
    clouds: 0, stars: 0, haze: 0.7, exposure: 1,
  }, {
    panels: portals.map((p, k) => ({ pos: [(k - (n - 1) / 2) * 6, 3, 9], size: [3, 5], color: p.A.clone().lerp(p.B, 0.5), intensity: 2.2 }))
      .concat([{ pos: [0, 14, 0], size: [16, 4], color: '#6a4cff', intensity: 0.8 }]),
    ground: '#0b0818', sigma: 0.04,
  });
  scene.environmentIntensity = 0.9;
  scene.add(makeSky(TIME));
  scene.add(new THREE.HemisphereLight('#6a4cff', '#150a26', 0.35));

  // floor
  const floorU = {
    uTime: TIME, uWet: { value: 1 },
    uInv: { value: portals.map(() => new THREE.Matrix4()) }, uS: { value: portals.map(() => new THREE.Vector2(1, 1)) },
    uA: { value: portals.map((p) => p.A) }, uB: { value: portals.map((p) => p.B) },
    uP: { value: portals.map(() => new THREE.Vector3()) }, uC: { value: portals.map(() => new THREE.Color()) },
    uK: { value: portals.map(() => 0) }, uR: { value: portals.map(() => 0) },
  };
  portals.forEach((p, i) => { floorU[`uM${i}`] = { value: p.rt.texture }; });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 70), new THREE.ShaderMaterial({
    uniforms: floorU,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: floorShader(n, tier >= 2 ? 5 : 1),
  }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  // colonnade behind the portals
  const H = 7.2;
  const colonnade = new THREE.Group();
  scene.add(colonnade);
  const stone = washStone('#8a80a8', 0.38);
  const count = tier >= 1 ? 12 : 8, span = tier >= 1 ? 3.3 : 4.6;
  const cols = [];
  const one = columnGeometry(H, 1);
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * span;
    cols.push(one.clone().translate(x, 0, 0));
  }
  const beam = bevelBox(count * span + 1.6, 0.62, 1.3, 0.06).translate(0, H + 0.31, 0);
  const cornice = bevelBox(count * span + 2.0, 0.2, 1.5, 0.05).translate(0, H + 0.72, 0);
  const stepA = bevelBox(count * span + 2.6, 0.18, 2.4, 0.04).translate(0, 0.09, 0);
  const colMesh = new THREE.Mesh(mergeGeometries([...cols, ...[beam, cornice, stepA].map((g) => (g.index ? g.toNonIndexed() : g))]), stone);
  colonnade.add(colMesh);
  // a glowing strip under the beam, running through the portal colours
  const stripC = portals.map((p) => p.A.clone().lerp(p.B, 0.5));
  const strip = new THREE.Mesh(new THREE.BoxGeometry(count * span + 1.4, 0.07, 0.04), new THREE.ShaderMaterial({
    uniforms: { uTime: TIME, uCs: { value: stripC } },
    vertexShader: 'varying float vX; void main(){ vX = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform vec3 uCs[${n}]; varying float vX;
      void main(){ float x = fract(vX + uTime * 0.02) * ${n}.0; int i = int(floor(x)); float f = fract(x);
        vec3 a = uCs[0], b = uCs[0];
        int j = i + 1 >= ${n} ? 0 : i + 1;
        for (int k = 0; k < ${n}; k++) { if (k == i) a = uCs[k]; if (k == j) b = uCs[k]; }
        gl_FragColor = vec4(mix(a, b, smoothstep(0.2, 0.8, f)) * 1.3, 1.0); }`,
  }));
  strip.position.set(0, H - 0.02, 0.66);
  colonnade.add(strip);
  colonnade.position.set(0, 0, -9.5);

  // plinths: dark polished stone, with a glowing inset along the front
  const plinthMat = tier >= 2
    ? new THREE.MeshPhysicalMaterial({ color: '#1c1630', roughness: 0.22, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.4 })
    : new THREE.MeshStandardMaterial({ color: '#1c1630', roughness: 0.18, metalness: 0.3, envMapIntensity: 1.4 });
  const plinths = portals.map((p) => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(bevelBox(1, 1, 1, 0.06), plinthMat);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: p.A.clone().lerp(p.B, 0.5).multiplyScalar(2.2) }));
    g.add(body, glow);
    scene.add(g);
    return { g, body, glow };
  });

  // light shafts from above, one per portal
  const shaftGeo = new THREE.CylinderGeometry(0.5, 1, 1, 40, 1, true).translate(0, 0.5, 0);
  // the cylinder's uv.y runs 0 at the bottom to 1 at the top: fade both ends
  const shafts = portals.map((p) => {
    const m = new THREE.Mesh(shaftGeo, shaftMaterial(p.A.clone().lerp(p.B, 0.4)));
    m.renderOrder = 5;
    scene.add(m);
    return m;
  });

  // sculptures
  const pieces = sculptures(tier);
  for (const s of pieces) { s.mesh.position.set(...s.pos); s.base = s.pos[1]; scene.add(s.mesh); }

  return {
    floorU,
    /** Fit the scenery to the portal layout (row on wide screens, stack on tall ones). */
    layout(view) {
      const top = Math.max(...portals.map((p) => p.group.position.y + p.h / 2));
      colonnade.scale.set(1, view.portrait ? Math.max(1.75, (top + 6) / H) : (top + 1.4) / (H + 0.82), 1);
      portals.forEach((p, k) => {
        const pl = plinths[k];
        // a plinth under every portal that stands on the floor (all of them in a row, the lowest in a stack)
        const grounded = p.group.position.y - p.h / 2 < 0.6;
        pl.g.visible = grounded;
        const w = p.w + 0.9, h = 0.45, d = 1.1;
        pl.g.position.set(p.group.position.x, 0, p.group.position.z - 0.05);
        pl.body.scale.set(w, h, d); pl.body.position.y = h / 2;
        pl.glow.scale.set(w - 0.3, 0.035, 0.02); pl.glow.position.set(0, h * 0.42, d / 2 + 0.005);
        floorU.uP.value[k].copy(p.group.position);
        floorU.uC.value[k].copy(p.A).lerp(p.B, 0.5);
        const s = shafts[k];
        s.visible = !view.portrait;
        s.position.set(p.group.position.x, 0, p.group.position.z - 0.45);
        s.scale.set(p.w * 0.62, 11, 0.9);
      });
      if (view.portrait) {
        // one shaft over the whole stack, in the middle portal's colour
        const s = shafts[0];
        s.visible = true;
        s.position.set(0, 0, -0.5);
        s.scale.set(2.4, top + 4, 1);
      }
    },
    update(dt, t) {
      portals.forEach((p, k) => {
        p.group.updateMatrixWorld();
        floorU.uInv.value[k].copy(p.group.matrixWorld).invert();
        floorU.uS.value[k].set(p.w, p.h);
        floorU.uK.value[k] = p.hover;
        floorU.uR.value[k] = p.screen.material.uniforms.uReady.value;
        shafts[k].material.uniforms.uK.value = 0.45 + p.hover;
        shafts[k].material.uniforms.uTime.value = t + k;
      });
      for (const s of pieces) {
        s.mesh.rotation.x += dt * s.spin[0];
        s.mesh.rotation.y += dt * s.spin[1];
        s.mesh.position.y = s.base + Math.sin(t * 0.5 + s.pos[0]) * 0.25;
        const orbs = s.mesh.userData.orbs;
        if (orbs) orbs.forEach((o, i) => { const a = t * 0.9 + i * 2.094; o.position.set(Math.cos(a) * 1.25, Math.sin(a) * 1.25, 0); });
      }
    },
  };
}
