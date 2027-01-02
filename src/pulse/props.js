// Pulse stage props, all built in code: road barriers with neon tubes, speaker stacks whose cones
// pump on the beat, lighting trusses with moving heads and their light beams, LED-meter towers,
// and the glass capsule notes. Each kind is one instanced or merged mesh, so the whole stage costs
// about a dozen draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bevelBox } from '../shared/proc/shapes.js';

const clean = (g) => {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  g.clearGroups();
  return g;
};
const merge = (parts) => mergeGeometries(parts.map(clean));

// ------------------------------------------------------------------ truss
/** A square lattice truss along +Y from 0 to len: four chords and zig-zag braces on each face. */
function trussY(len, size = 0.3, rod = 0.025) {
  const parts = [], h = size / 2;
  for (const [x, z] of [[-h, -h], [h, -h], [h, h], [-h, h]]) {
    const c = new THREE.CylinderGeometry(rod, rod, len, 4);
    c.translate(x, len / 2, z);
    parts.push(c);
  }
  const n = Math.max(1, Math.round(len / (size * 1.6)));
  const faces = [[[-h, -h], [h, -h]], [[h, -h], [h, h]], [[h, h], [-h, h]], [[-h, h], [-h, -h]]];
  for (const [a, b] of faces) {
    for (let i = 0; i < n; i++) {
      const y0 = (i / n) * len, y1 = ((i + 1) / n) * len;
      const p0 = new THREE.Vector3(...(i % 2 ? [a[0], y0, a[1]] : [b[0], y0, b[1]]));
      const p1 = new THREE.Vector3(...(i % 2 ? [b[0], y1, b[1]] : [a[0], y1, a[1]]));
      const d = p1.clone().sub(p0), l = d.length();
      const br = new THREE.CylinderGeometry(rod * 0.7, rod * 0.7, l, 3);
      br.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
      br.translate((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, (p0.z + p1.z) / 2);
      parts.push(br);
    }
  }
  return merge(parts);
}

/** A goal-post truss arch over the road: two towers and a top span, with base plates. */
export function archGeometry(span, height) {
  const post = trussY(height, 0.34);
  const left = post.clone().translate(-span / 2, 0, 0), right = post.clone().translate(span / 2, 0, 0);
  const top = trussY(span + 0.34, 0.34).rotateZ(-Math.PI / 2).translate(-span / 2 - 0.17, height, 0);
  const plates = [-1, 1].map((s) => bevelBox(0.7, 0.08, 0.7, 0.02, 1).translate(s * span / 2, 0.04, 0));
  const blocks = [-1, 1].map((s) => bevelBox(0.5, 0.5, 0.5, 0.04, 1).translate(s * span / 2, height, 0));
  return merge([left, right, top, ...plates, ...blocks]);
}

/** A moving-head light: yoke and a can, hanging below y = 0, lens facing -y. */
export function headGeometry() {
  const can = new THREE.CylinderGeometry(0.16, 0.2, 0.42, 12).translate(0, -0.34, 0);
  const yoke = bevelBox(0.5, 0.06, 0.14, 0.02, 1).translate(0, -0.06, 0);
  const arms = [-1, 1].map((s) => bevelBox(0.05, 0.32, 0.12, 0.015, 1).translate(s * 0.24, -0.22, 0));
  return merge([can, yoke, ...arms]);
}

/** The beam: an open cone, apex at the origin, opening along -y, length 1 (scaled per use). */
export function beamGeometry() {
  const g = new THREE.CylinderGeometry(0.04, 1, 1, 24, 1, true);
  g.translate(0, -0.5, 0);
  return g;
}

export function beamMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uBeat: { value: 0 } },
    vertexShader: `
      varying float vV; varying vec3 vC; varying vec3 vN; varying vec3 vW;
      void main() {
        vC = instanceColor; vV = -position.y;
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vW = w.xyz; vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform float uBeat; varying float vV; varying vec3 vC; varying vec3 vN; varying vec3 vW;
      void main() {
        vec3 v = normalize(cameraPosition - vW);
        float edge = pow(abs(dot(normalize(vN), v)), 1.6);          // soft sides: thick in the middle
        float along = pow(max(1.0 - vV, 0.0), 1.4) * smoothstep(0.0, 0.05, vV);   // at the rim vV can pass 1: a root of less than nothing is a black square once it blooms
        float dust = 0.85 + 0.15 * sin(vW.y * 9.0 + vW.x * 3.0);
        float a = edge * along * dust * (0.2 + uBeat * 0.25);
        gl_FragColor = vec4(vC * a * 1.6, 1.0);   // blended as src * alpha(1) + dst
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

// ------------------------------------------------------------------ speakers
/** One cabinet: a bevelled box, front at +z. */
export function cabinetGeometry() {
  const box = bevelBox(1.2, 1.0, 0.8, 0.05, 1);
  const grille = bevelBox(1.04, 0.86, 0.04, 0.015, 1).translate(0, 0, 0.39);
  const feet = [-1, 1].map((s) => bevelBox(0.14, 0.04, 0.6, 0.01, 1).translate(s * 0.45, -0.52, 0));
  return merge([box, grille, ...feet]);
}
/** A woofer cone with dust cap, facing +z, its rim at z = 0. */
export function coneGeometry() {
  const prof = [[0.4, 0], [0.37, 0.005], [0.3, -0.06], [0.14, -0.13], [0.1, -0.135], [0.1, -0.11], [0.06, -0.085], [0.0, -0.075]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(prof, 24);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, 0.42);
  return g;
}
/** The cone's lit surround ring. */
export function surroundGeometry() {
  return new THREE.TorusGeometry(0.39, 0.022, 8, 40).translate(0, 0, 0.42);
}

// ------------------------------------------------------------------ barriers
/** A low wall along the road edge (length along z), and its neon tube on top. */
export function barrierGeometry(len) {
  const wall = bevelBox(0.2, 0.32, len, 0.05, 2).translate(0, 0.16, 0);
  const lip = bevelBox(0.28, 0.05, len, 0.02, 1).translate(0, 0.33, 0);
  return merge([wall, lip]);
}
export function tubeGeometry(len) {
  return new THREE.CylinderGeometry(0.035, 0.035, len, 10).rotateX(Math.PI / 2).translate(0, 0.39, 0);
}

// ------------------------------------------------------------------ LED towers
/** A tower of LEDs: lit from the bottom up to its level (aLevel, 0..1), with a peak segment. */
export function towerMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uBeat: { value: 0 } },
    vertexShader: `
      attribute float aLevel; varying vec3 vC; varying vec3 vL; varying vec3 vN; varying float vLevel; varying float vH; varying float vD;
      void main() {
        vC = instanceColor; vLevel = aLevel; vL = position; vN = normal;
        vH = length(instanceMatrix[1].xyz);
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vD = -w.z;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform float uBeat; varying vec3 vC; varying vec3 vL; varying vec3 vN; varying float vLevel; varying float vH; varying float vD;
      void main() {
        float side = abs(vN.x) > 0.5 ? vL.z : vL.x;
        float rows = vH * 3.0, wy = vL.y * rows;
        vec2 cell = vec2(fract((side + 0.5) * 5.0), fract(wy));
        vec2 dd = abs(cell - 0.5);
        float led = smoothstep(0.4, 0.3, max(dd.x, dd.y * 1.3));
        float row = floor(wy) / rows;
        float lit = step(row, vLevel);
        float peak = step(vLevel - 1.5 / rows, row) * lit;
        vec3 hot = mix(vC, vec3(1.0, 0.95, 0.9), peak * 0.7);
        vec3 body = vec3(0.025, 0.025, 0.04) * (0.6 + 0.4 * max(vN.y, 0.0));
        float face = 1.0 - step(0.5, abs(vN.y));
        vec3 c = body + face * led * (lit * hot * (1.0 + uBeat * 0.4) + (1.0 - lit) * vC * 0.03);
        c += vC * step(0.5, vN.y) * 0.25;
        c *= exp(-max(0.0, vD - 25.0) * 0.012);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

// ------------------------------------------------------------------ notes
/** A glass capsule lying across its lane. */
export function capsuleGeometry() {
  const g = new THREE.CapsuleGeometry(0.17, 0.46, 4, 14);
  g.rotateZ(Math.PI / 2);
  g.scale(1, 0.85, 1);
  g.translate(0, 0.13, 0);
  return g;
}

export function capsuleMaterial(far) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      varying vec3 vN; varying vec3 vC; varying vec3 vW; varying vec3 vP;
      void main() {
        vC = instanceColor; vP = position - vec3(0.0, 0.13, 0.0);
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform float uTime; varying vec3 vN; varying vec3 vC; varying vec3 vW; varying vec3 vP;
      void main() {
        vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
        float nv = clamp(dot(n, v), 0.0, 1.0);
        float fres = pow(1.0 - nv, 2.2);
        // a bright filament inside the glass, seen through the facing side
        float core = pow(nv, 2.5) * (0.6 + 0.4 * smoothstep(0.4, 0.0, abs(vP.x)));
        float caps = smoothstep(0.012, 0.0, abs(abs(vP.x) - 0.3));    // metal bands near the ends
        vec3 l = normalize(vec3(0.3, 1.0, 0.5));
        float spec = pow(max(dot(reflect(-v, n), l), 0.0), 50.0);
        vec3 col = vC * 0.18 + vC * core * 1.35 + mix(vC, vec3(1.0), 0.45) * fres * 1.0;
        col += vec3(1.0) * spec * 1.4 + mix(vC, vec3(1.0), 0.7) * caps * 1.2;
        float d = -vW.z;
        float fade = 1.0 - smoothstep(${(far * 0.75).toFixed(1)}, ${far.toFixed(1)}, d);
        gl_FragColor = vec4(col * fade, fade);
      }`,
    transparent: true,
  });
}
