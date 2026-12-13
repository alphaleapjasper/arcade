// Geometry made in code for the games: noise, bevelled boxes, rocks, trees with leaf cards,
// instanced grass with wind. Everything is deterministic from a seed.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ------------------------------------------------------------------ random and noise
export function rng(seed = 1) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e9) / 1e9; };
}

function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
/** Smooth value noise in 3D, [0,1]. */
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (i, j, k) => hash3(xi + i, yi + j, zi + k);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v),
    L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
export function fbm3(x, y, z, oct = 4) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * noise3(x * f, y * f, z * f); f *= 2.03; a *= 0.5; }
  return s;
}

// ------------------------------------------------------------------ basic shapes
/** A box with rounded edges (radius r) so edges catch the light. */
export function bevelBox(w, h, d, r = 0.04, seg = 3) {
  return new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));
}

/** A lathe from [[radius, y], ...] with smooth shading. */
export function lathe(profile, seg = 32, phiStart = 0, phiLength = Math.PI * 2) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg, phiStart, phiLength);
}

/** Rounded-corner rectangle profile for lathes/extrusions. */
export function roundedRectShape(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** Extrude a shape along +z with a small bevel, centred on z. */
export function extrude(shape, depth, bevel = 0.03, curveSegments = 12) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, depth - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments: 3, curveSegments,
  });
  g.translate(0, 0, -depth / 2 + bevel);
  return g;
}

/** Give a geometry world-scale box-projected UVs (per triangle, by its facing), `scale` units per tile. */
export function boxUV(geo, scale = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position, n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), fn = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    fn.subVectors(c, b).cross(a.clone().sub(b)).normalize();
    const ax = Math.abs(fn.x), ay = Math.abs(fn.y), az = Math.abs(fn.z);
    for (let k = 0; k < 3; k++) {
      const v = [a, b, c][k];
      let u, w;
      if (ay >= ax && ay >= az) { u = v.x; w = v.z; } else if (ax >= az) { u = v.z; w = v.y; } else { u = v.x; w = v.y; }
      uv[(i + k) * 2] = u / scale; uv[(i + k) * 2 + 1] = w / scale;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (!n) g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ rocks
/** A boulder: a noisy, flattened icosphere with box-projected UVs. */
export function rock(seed = 1, { detail = 3, size = 1, flat = 0.6, rough = 0.35, uvScale = 2.5 } = {}) {
  const r = rng(seed);
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position, v = new THREE.Vector3();
  const ox = r() * 100, oy = r() * 100, sx = 0.8 + r() * 0.5, sz = 0.8 + r() * 0.5;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let d = 1 + (fbm3(v.x * 1.6 + ox, v.y * 1.6 + oy, v.z * 1.6, 5) - 0.5) * rough * 2.2;
    // chiselled planes: snap some of the surface to facets
    const facet = Math.floor(fbm3(v.x * 2.4 + oy, v.y * 2.4, v.z * 2.4 + ox, 2) * 5) / 5;
    d = d * 0.55 + (0.8 + facet * 0.4) * 0.45;
    v.multiplyScalar(d);
    v.x *= sx; v.z *= sz;
    if (v.y < 0) v.y *= 1 - flat;
    v.y += (1 - flat) * 0.25;
    p.setXYZ(i, v.x * size, v.y * size, v.z * size);
  }
  g.computeVertexNormals();
  const out = boxUV(g, uvScale);
  out.computeBoundingSphere();
  return out;
}

// ------------------------------------------------------------------ trees
/**
 * A stylised tree: a curved, tapering trunk with branches (bark) and clusters of crossed leaf cards
 * whose normals point out from the canopy (soft, painterly shading).
 * Returns { trunk, leaves } geometries, rooted at y = 0.
 */
export function tree(seed = 1, { height = 3, spread = 1.3, branches = 5, cards = 60, cardSize = 0.9, lean = 0.15, kind = 'round' } = {}) {
  const r = rng(seed);
  const trunkParts = [], leafParts = [];
  const tips = [];
  const segment = (from, to, r0, r1) => {
    const dir = new THREE.Vector3().subVectors(to, from), len = dir.length();
    const c = new THREE.CylinderGeometry(r1, r0, len, 9, 3, true);
    // gnarl
    const p = c.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i));
      const k = 1 + Math.sin(a * 3 + y * 4 + seed) * 0.08;
      p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k);
    }
    c.translate(0, len / 2, 0);
    c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    c.translate(from.x, from.y, from.z);
    // bark UVs: around and along, about one tile per metre
    const uv = c.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.5, uv.getY(i) * len * 0.8);
    trunkParts.push(c);
  };
  // trunk as a bent line of segments
  const steps = 4, base = 0.11 * height / 3 + 0.05;
  let prev = new THREE.Vector3(0, -0.1, 0);
  const la = r() * Math.PI * 2;
  const trunkTop = height * (kind === 'pine' ? 0.95 : 0.62);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const next = new THREE.Vector3(Math.cos(la) * lean * t * t * height, trunkTop * t, Math.sin(la) * lean * t * t * height);
    next.x += (r() - 0.5) * 0.12; next.z += (r() - 0.5) * 0.12;
    segment(prev, next, base * (1 - (i - 1) / steps * 0.65) * (i === 1 ? 1.35 : 1), base * (1 - t * 0.65));
    if (i >= 2 && kind !== 'pine') {
      for (let b = 0; b < Math.ceil(branches / 3); b++) {
        const ang = r() * Math.PI * 2, up = 0.35 + r() * 0.5;
        const len = spread * (0.45 + r() * 0.5) * (1.2 - t * 0.4);
        const end = next.clone().add(new THREE.Vector3(Math.cos(ang) * len, up * len, Math.sin(ang) * len));
        segment(next.clone(), end, base * 0.45 * (1 - t * 0.5), base * 0.15);
        tips.push(end);
      }
    }
    prev = next;
  }
  tips.push(prev.clone());
  const center = new THREE.Vector3(prev.x, kind === 'pine' ? height * 0.5 : prev.y + spread * 0.25, prev.z);
  // leaf cards
  const card = new THREE.PlaneGeometry(cardSize, cardSize);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pos = new THREE.Vector3(), e = new THREE.Euler();
  for (let i = 0; i < cards; i++) {
    if (kind === 'pine') {
      const t = r(), y = height * (0.2 + t * 0.8), rad = spread * (1 - t) * (0.5 + r() * 0.6);
      const a = r() * Math.PI * 2;
      pos.set(prev.x * t + Math.cos(a) * rad, y, prev.z * t + Math.sin(a) * rad);
    } else {
      const tip = tips[Math.floor(r() * tips.length)];
      const a = r() * Math.PI * 2, b = Math.acos(r() * 2 - 1), rad = spread * (0.25 + r() * 0.55);
      pos.set(tip.x + Math.sin(b) * Math.cos(a) * rad, tip.y + Math.cos(b) * rad * 0.7 + 0.1, tip.z + Math.sin(b) * Math.sin(a) * rad);
    }
    e.set(r() * Math.PI, r() * Math.PI, r() * Math.PI);
    q.setFromEuler(e);
    const k = 0.7 + r() * 0.6; s.set(k, k, k);
    m.compose(pos, q, s);
    for (const rot of [0, Math.PI / 2]) {
      const g = card.clone();
      g.rotateY(rot);
      g.applyMatrix4(m);
      // canopy normals: out from the centre, mixed with a little of the card's own facing
      const p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(), cn = new THREE.Vector3();
      for (let j = 0; j < p.count; j++) {
        v.fromBufferAttribute(p, j).sub(center).normalize();
        cn.fromBufferAttribute(n, j).multiplyScalar(0.15).add(v).normalize();
        n.setXYZ(j, cn.x, cn.y, cn.z);
      }
      // aWind: sway weight (0 at the trunk, 1 at the outside), shade (darker inside), phase
      const col = new Float32Array(p.count * 3);
      for (let j = 0; j < p.count; j++) {
        const h = Math.max(0, (p.getY(j)) / height);
        v.fromBufferAttribute(p, j).sub(center);
        const shade = THREE.MathUtils.clamp(0.55 + v.y / (spread * 2) + v.length() / (spread * 3), 0.35, 1.1);
        col[j * 3] = Math.min(1, h * 0.8 + 0.2); col[j * 3 + 1] = shade; col[j * 3 + 2] = r();
      }
      g.setAttribute('aWind', new THREE.BufferAttribute(col, 3));
      leafParts.push(g);
    }
  }
  const trunk = mergeGeometries(trunkParts.map((g) => { g.deleteAttribute('normal'); g.computeVertexNormals(); return g; }));
  const leaves = mergeGeometries(leafParts);
  trunk.computeBoundingSphere(); leaves.computeBoundingSphere();
  return { trunk, leaves };
}

// ------------------------------------------------------------------ wind
export const wind = { time: { value: 0 }, strength: { value: 1 } };

/**
 * Sway a material's vertices in the wind. Leaf cards carry an aWind attribute (sway weight, shade,
 * phase); mode 'grass' bends by uv.y (root 0 to tip 1); 'height' by local y times scale.
 */
export function addWind(material, { amount = 0.12, mode = 'leaves', scale = 1 } = {}) {
  const weight = mode === 'grass' ? 'uv.y * uv.y' : mode === 'height' ? `clamp(position.y * ${scale.toFixed(3)}, 0.0, 1.0)` : 'aWind.x';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = wind.time;
    shader.uniforms.uWindStrength = wind.strength;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uWindTime; uniform float uWindStrength;
        ${mode === 'leaves' ? 'attribute vec3 aWind; varying float vShade;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
            vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          #else
            vec4 wp = modelMatrix * vec4(position, 1.0);
          #endif
          float w = ${weight};
          float ph = wp.x * 0.35 + wp.z * 0.27;
          float gust = sin(uWindTime * 0.7 + ph * 0.5) * 0.5 + 0.5;
          vec2 sway = vec2(sin(uWindTime * 1.9 + ph) + sin(uWindTime * 3.7 + ph * 2.1) * 0.35,
                           cos(uWindTime * 1.6 + ph * 1.3) * 0.6) * (0.55 + gust * 0.9);
          transformed.xz += sway * w * ${amount.toFixed(3)} * uWindStrength;
          ${mode === 'leaves' ? 'transformed += objectNormal * sin(uWindTime * 6.0 + aWind.z * 40.0) * 0.03 * w * uWindStrength; vShade = aWind.y;' : ''}
        }`);
    if (mode === 'leaves') {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vShade;')
        .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= vShade;');
    }
  };
  material.customProgramCacheKey = () => `wind-${mode}-${amount}-${scale}`;
  return material;
}

// ------------------------------------------------------------------ grass
/** One grass blade: tapered, slightly curved, uv.y 0 at the root to 1 at the tip. */
export function bladeGeometry(h = 0.32, w = 0.035) {
  const segs = 4, pos = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, ww = w * (1 - t * 0.92), bend = t * t * 0.08;
    pos.push(-ww, t * h, bend, ww, t * h, bend);
    uv.push(0, t, 1, t);
    if (i < segs) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // blades face up for lighting, like the ground they grow from
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0.25);
  return g;
}

/**
 * An instanced grass field. place(rnd) returns [x, z] or null for each candidate; colours vary
 * between root and tip by the material's shader. Returns an InstancedMesh.
 */
export function grassField(count, place, { seed = 7, root = '#2f5a1c', tip = '#a8c860', height = 0.32, y = 0 } = {}) {
  const r = rng(seed);
  const geo = bladeGeometry(height);
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  const cRoot = new THREE.Color(root), cTip = new THREE.Color(tip);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = wind.time; shader.uniforms.uWindStrength = wind.strength;
    shader.uniforms.uRoot = { value: cRoot }; shader.uniforms.uTip = { value: cTip };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime; uniform float uWindStrength; varying float vT;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vT = uv.y;
        {
          vec4 wp = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float ph = wp.x * 0.6 + wp.z * 0.45;
          float gust = sin(uWindTime * 0.8 + wp.x * 0.15) * 0.5 + 0.5;
          float b = uv.y * uv.y * (0.5 + gust) * uWindStrength;
          transformed.x += (sin(uWindTime * 2.2 + ph) * 0.06 + 0.05) * b;
          transformed.z += cos(uWindTime * 1.7 + ph * 1.3) * 0.05 * b;
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRoot; uniform vec3 uTip; varying float vT;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( mix(uRoot, uTip, vT) * diffuse, opacity );')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= 0.45 + 0.55 * vT;');
  };
  mat.customProgramCacheKey = () => 'grass-field';
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  let n = 0;
  for (let i = 0; i < count * 3 && n < count; i++) {
    const at = place(r);
    if (!at) continue;
    q.setFromAxisAngle(up, r() * Math.PI * 2);
    const k = 0.6 + r() * 0.8;
    s.set(1 + r() * 0.5, k, 1);
    p.set(at[0], at[2] ?? y, at[1]);
    m.compose(p, q, s);
    mesh.setMatrixAt(n, m);
    col.setRGB(0.85 + r() * 0.3, 0.85 + r() * 0.3, 0.8 + r() * 0.25);
    mesh.setColorAt(n, col);
    n++;
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}
