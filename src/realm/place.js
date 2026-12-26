// Helpers to furnish a place: seeded randomness, smooth noise for terrain, and instanced scatter.
import * as THREE from 'three/webgpu';

/** @returns {() => number} a seeded random source, 0..1 */
export function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

const lattice = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
/** Smooth value noise, 0..1. */
export function noise2(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  const mix = (p, q, t) => p + (q - p) * t;
  return mix(mix(lattice(i, j), lattice(i + 1, j), a), mix(lattice(i, j + 1), lattice(i + 1, j + 1), a), b);
}
/** Layered noise, about -1..1. */
export const fbm = (x, y, octaves = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < octaves; i++) { s += a * (noise2(x * f, y * f) * 2 - 1); a *= 0.5; f *= 2.03; } return s; };

export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const dummy = new THREE.Object3D();
/** A placement matrix. rot is a yaw, or [x, y, z] radians; scale is a number or [x, y, z]. */
export function at(x, y, z, rot = 0, scale = 1) {
  dummy.position.set(x, y, z);
  if (Array.isArray(rot)) dummy.rotation.set(rot[0], rot[1], rot[2], 'YXZ'); else dummy.rotation.set(0, rot, 0);
  if (Array.isArray(scale)) dummy.scale.set(...scale); else dummy.scale.setScalar(scale);
  dummy.updateMatrix();
  return dummy.matrix.clone();
}

const SECTORS = 8;
/**
 * Draw one geometry at many places. Large sets are split into sectors round the origin, so whatever is
 * behind the camera or outside the sun's box is skipped as a block.
 */
export function many(parent, geometry, material, places, { cast = true, receive = true, split = 20 } = {}) {
  if (!places.length) return null;
  const sets = Array.from({ length: places.length > split ? SECTORS : 1 }, () => []);
  for (const p of places) sets[sets.length > 1 ? Math.floor((Math.atan2(p.elements[12], p.elements[14]) / (Math.PI * 2) + 0.5) * SECTORS) % SECTORS : 0].push(p);
  let first = null;
  for (const set of sets) {
    if (!set.length) continue;
    const m = new THREE.InstancedMesh(geometry, material, set.length);
    set.forEach((p, i) => m.setMatrixAt(i, p));
    m.castShadow = cast; m.receiveShadow = receive;
    m.computeBoundingSphere();
    parent.add(m);
    first ||= m;
  }
  return first;
}
