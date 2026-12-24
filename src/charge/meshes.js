// Every Charge mesh, built in code: the cut gems (one outline per colour: heart, triangle, leaf,
// drop, star), the round brilliant used by the Nova and the Prism, the spark, ice blocks, stones,
// smog, board tiles, the rail that runs round the board, and the small charge dots.
// All are non-indexed so the board can merge them freely.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, fbm3, noise3 } from '../shared/proc/shapes.js';

// ------------------------------------------------------------------ outlines (unit size)
function resample(pts, n) {
  const segs = [];
  let total = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segs.push(l); total += l;
  }
  const out = [];
  let i = 0, acc = 0;
  for (let k = 0; k < n; k++) {
    const want = (k / n) * total;
    while (acc + segs[i] < want) { acc += segs[i]; i++; }
    const t = (want - acc) / (segs[i] || 1), a = pts[i], b = pts[(i + 1) % pts.length];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}
const curve = (f, n = 200) => Array.from({ length: n }, (_, i) => f((i / n) * Math.PI * 2));

const OUTLINES = {
  heart: () => resample(curve((t) => {
    const s = Math.sin(t);
    return [16 * s * s * s / 16, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 2.5) / 15];
  }), 28),
  triangle: () => {
    const pts = [], r = 0.26;
    for (let c = 0; c < 3; c++) {
      const a = Math.PI / 2 + c * (Math.PI * 2) / 3;
      const cx = Math.cos(a) * (1 - r * 1.6), cy = Math.sin(a) * (1 - r * 1.6) - 0.12;
      for (let k = -2; k <= 2; k++) {
        const b = a + k * (Math.PI / 3) / 2;
        pts.push([cx + Math.cos(b) * r * 1.3, cy + Math.sin(b) * r * 1.3]);
      }
    }
    return resample(pts, 24);
  },
  leaf: () => {
    const pts = [], rot = 0.6;
    for (let i = 0; i <= 20; i++) { const t = i / 20; pts.push([-1 + 2 * t, Math.sin(t * Math.PI) * 0.62 * (1 - 0.25 * t)]); }
    for (let i = 19; i > 0; i--) { const t = i / 20; pts.push([-1 + 2 * t, -Math.sin(t * Math.PI) * 0.5 * (0.8 + 0.3 * t)]); }
    return resample(pts.map(([x, y]) => [x * Math.cos(rot) - y * Math.sin(rot), x * Math.sin(rot) + y * Math.cos(rot)]), 24);
  },
  drop: () => resample(curve((t) => [Math.sin(t) * Math.pow(Math.sin(t / 2), 1.3) * 1.05, Math.cos(t) * 1.0 - 0.02]), 24),
  star: () => {
    const pts = [];
    for (let i = 0; i < 5; i++) {
      const a = Math.PI / 2 + (i * Math.PI * 2) / 5, b = a + Math.PI / 5;
      pts.push([Math.cos(a - 0.07) * 0.97, Math.sin(a - 0.07) * 0.97 - 0.05]);
      pts.push([Math.cos(a + 0.07) * 0.97, Math.sin(a + 0.07) * 0.97 - 0.05]);
      pts.push([Math.cos(b) * 0.5, Math.sin(b) * 0.5 - 0.05]);
    }
    return pts;
  },
  round: (n = 16) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2), Math.sin((i / n) * Math.PI * 2)]),
  spark: () => {
    const pts = [];
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      pts.push([Math.cos(a), Math.sin(a)], [Math.cos(a + Math.PI / 4) * 0.3, Math.sin(a + Math.PI / 4) * 0.3]);
    }
    return pts;
  },
};
// Shape per piece colour (1..5): red heart, orange triangle, green leaf, blue drop, purple star.
export const GEM_SHAPE = [null, 'heart', 'triangle', 'leaf', 'drop', 'star'];

function normalise(pts, half) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
  if (area < 0) pts = pts.slice().reverse();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, k = (2 * half) / Math.max(maxX - minX, maxY - minY);
  return pts.map(([x, y]) => [(x - cx) * k, (y - cy) * k]);
}

// ------------------------------------------------------------------ the cut
// Rings of the outline, from the table down to the culet: [scale, height (x half-width), half-step].
// Rings offset by half a step make the triangular star and pavilion facets of a real cut.
const CUT = [[0.56, 0.42, 0], [0.8, 0.3, 1], [1, 0.1, 0], [1, -0.03, 0], [0.62, -0.44, 1], [0.14, -0.8, 0]];

/**
 * A faceted gem from a 2D outline: table on top (+y), crown, girdle and a pointed pavilion
 * underneath. The outline's up (+y) points away from the camera (-z). Flat-shaded facets.
 */
export function cutGem(outline, half, cut = CUT, thick = 1) {
  const pts = normalise(outline, 1), n = pts.length;
  const at = (t) => {          // point on the outline at a fractional index, with its outward normal
    const i = Math.floor(t) % n, f = t - Math.floor(t), a = pts[i], b = pts[(i + 1) % n];
    if (f === 0) {
      const p = pts[(i - 1 + n) % n], q = pts[(i + 1) % n];
      const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
      return [a[0], a[1], dy / l, -dx / l];
    }
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return [a[0] + dx * f, a[1] + dy * f, dy / l, -dx / l];
  };
  const rings = cut.map(([s, y, h]) => Array.from({ length: n }, (_, i) => {
    const [x, z, nx, nz] = at(i + h * 0.5);
    return { p: new THREE.Vector3(x * s * half, y * half * thick, -z * s * half), n: new THREE.Vector3(nx, 0, -nz), t: i + h * 0.5 };
  }));
  const pos = [];
  const tri = (a, b, c, hint) => {
    const e1 = new THREE.Vector3().subVectors(b, a), e2 = new THREE.Vector3().subVectors(c, a);
    if (e1.cross(e2).dot(hint) < 0) { const t = b; b = c; c = t; }
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };
  // zip two rings by parameter order
  for (let r = 0; r < rings.length - 1; r++) {
    const A = rings[r], B = rings[r + 1];
    const up = A[0].p.y + B[0].p.y > 0 ? 0.6 : -0.6;
    let i = 0, j = 0;
    const ta = (k) => A[k % n].t + Math.floor(k / n) * n, tb = (k) => B[k % n].t + Math.floor(k / n) * n;
    while (i < n || j < n) {
      const a0 = A[i % n], b0 = B[j % n];
      const hint = a0.n.clone().add(b0.n).setY(up);
      if (j >= n || (i < n && ta(i + 1) <= tb(j + 1))) { tri(a0.p, A[(i + 1) % n].p, b0.p, hint); i++; }
      else { tri(a0.p, B[(j + 1) % n].p, b0.p, hint); j++; }
    }
  }
  // table and culet caps
  const cap = (ring, up) => {
    const contour = ring.map((v) => new THREE.Vector2(v.p.x, v.p.z));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, [])) tri(ring[a].p, ring[b].p, ring[c].p, new THREE.Vector3(0, up, 0));
  };
  cap(rings[0], 1);
  cap(rings[rings.length - 1], -1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ helpers
function nonIndexed(g) { return g.index ? g.toNonIndexed() : g; }
function strip(g, keep = ['position', 'normal']) {
  for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k);
  g.clearGroups();
  return g;
}
function paint(g, f) {
  const p = g.attributes.position, nrm = g.attributes.normal, c = new Float32Array(p.count * 3), v = new THREE.Vector3(), nv = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); nv.fromBufferAttribute(nrm, i);
    const k = f(v, nv);
    c[i * 3] = k; c[i * 3 + 1] = k; c[i * 3 + 2] = k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Sweep a closed-or-open profile [[r, y], ...] (r outward from the board) along a path of frames. */
function sweep(profile, frames) {
  const pos = [], cols = [];
  const P = (f, [r, y]) => [f.o.x + f.d.x * r, y, f.o.z + f.d.z * r];
  for (let j = 0; j < frames.length - 1; j++) {
    for (let i = 0; i < profile.length - 1; i++) {
      if (profile[i].hard === 'skip') continue;
      const a = P(frames[j], profile[i]), b = P(frames[j], profile[i + 1]), c = P(frames[j + 1], profile[i + 1]), d = P(frames[j + 1], profile[i]);
      pos.push(...a, ...c, ...b, ...a, ...d, ...c);
      for (const pr of [profile[i], profile[i + 1], profile[i + 1], profile[i], profile[i], profile[i + 1]]) {
        const k = pr.groove ? 2 : 0.35 + 0.65 * smooth(-0.5, 0.1, pr[1]);
        cols.push(k, k, k);
      }
    }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  // smooth across the rounded parts, hard where the profile has a crease
  g = mergeVertices(g, 1e-4);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

// The rail's cross-section: inner face against the board, a rounded top with a raised lip and a
// groove for the light strip, and the outer face falling away.
function railProfile() {
  const p = [[0, -0.58], [0, 0.02]];
  const arc = (cx, cy, r, a0, a1, n) => { for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * (i / n); p.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } };
  arc(0.04, 0.02, 0.04, Math.PI, Math.PI / 2, 4);              // inner lip, rounded
  const g1 = [0.085, 0.045], g2 = [0.155, 0.045];
  g1.groove = g2.groove = true;
  p.push([0.07, 0.07], g1, g2, [0.17, 0.07]);                  // groove, with the light strip
  arc(0.225, 0.06, 0.05, Math.PI * 0.95, Math.PI / 2 - 0.2, 4); // crest
  arc(0.285, -0.02, 0.045, Math.PI / 2 - 0.2, 0, 4);           // shoulder down to the outer face
  p.push([0.33, -0.5]);
  arc(0.27, -0.52, 0.06, 0, -Math.PI / 2, 3);
  return p;
}

// ------------------------------------------------------------------ the parts
const ORB = 0.4;

function stone(seed) {
  const r = rng(seed * 977 + 13);
  let g = new THREE.IcosahedronGeometry(1, 4);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position, v = new THREE.Vector3(), ox = r() * 50, oz = r() * 50;
  const ao = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n1 = fbm3(v.x * 1.7 + ox, v.y * 1.7, v.z * 1.7 + oz, 5);
    // a few chiselled planes cut across the boulder
    const facet = Math.floor(noise3(v.x * 2.2 + oz, v.y * 2.2, v.z * 2.2 + ox) * 4) / 4;
    const d = 0.78 + (n1 - 0.5) * 0.55 + facet * 0.12;
    ao[i] = d;
    v.multiplyScalar(d);
    v.y = v.y < 0 ? v.y * 0.25 : v.y * 1.05;
    p.setXYZ(i, v.x * 0.46, (v.y + 0.25) * 0.42, v.z * 0.46);
  }
  let lo = Infinity, hi = -Infinity;
  for (const a of ao) { lo = Math.min(lo, a); hi = Math.max(hi, a); }
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), k = (0.3 + 0.7 * smooth(lo, hi, ao[i])) * (0.55 + 0.45 * smooth(0, 0.3, y));
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // sit on the tile
  g.computeBoundingBox();
  g.translate(0, -g.boundingBox.min.y, 0);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

function smog() {
  let g = new THREE.IcosahedronGeometry(1, 4);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g);
  const puffs = [[0, 1, 0, 0.5], [0.8, 0.5, 0.3, 0.42], [-0.7, 0.55, 0.4, 0.4], [0.1, 0.5, -0.9, 0.42], [-0.4, 0.4, -0.7, 0.35], [0.5, 0.45, 0.8, 0.36]]
    .map(([x, y, z, a]) => [new THREE.Vector3(x, y, z).normalize(), a]);
  const p = g.attributes.position, v = new THREE.Vector3(), col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let bump = 0;
    for (const [d, a] of puffs) bump += a * Math.pow(Math.max(0, v.dot(d)), 6);
    const r = 0.62 + bump + (fbm3(v.x * 3, v.y * 3, v.z * 3, 3) - 0.5) * 0.12;
    v.multiplyScalar(r);
    if (v.y < 0) v.y *= 0.2;
    p.setXYZ(i, v.x * 0.36, (v.y + 0.12) * 0.42, v.z * 0.36);
    const k = 0.35 + 0.65 * Math.min(1, bump * 1.6);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g.toNonIndexed();
}

function ice(w, h, seed) {
  // a crystal block: rounded box with its faces broken into slightly tilted planes
  let g = new RoundedBoxGeometry(w, h, w, 2, 0.07);
  g = strip(g, ['position']);
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.035 * (noise3(v.x * 5 + seed, v.y * 5, v.z * 5) - 0.5);
    p.setXYZ(i, v.x * (1 + k), v.y + h / 2 + k * 0.5, v.z * (1 - k));
  }
  g = g.toNonIndexed();
  g.computeVertexNormals();          // flat: a cut, crystalline look
  return g;
}

function tile() {
  const g = strip(new RoundedBoxGeometry(0.94, 0.12, 0.94, 2, 0.035), ['position', 'normal']);
  g.translate(0, -0.06, 0);
  return paint(nonIndexed(g), (v, n) => 0.75 + 0.25 * smooth(-0.1, 0, v.y) * Math.max(0, n.y));
}

function frameEdge() {
  const prof = railProfile();
  const frames = [-0.5, 0.5].map((x) => ({ o: new THREE.Vector3(x, 0, 0), d: new THREE.Vector3(0, 0, -1) }));
  return sweep(prof, frames);
}
function frameCorner() {
  const prof = railProfile(), frames = [];
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * (Math.PI / 2);
    frames.push({ o: new THREE.Vector3(0, 0, 0), d: new THREE.Vector3(Math.sin(a), 0, -Math.cos(a)) });
  }
  return sweep(prof, frames);
}

let built = null;
/** name -> geometry, for every mesh the board and its pieces use. */
export function buildMeshes() {
  if (built) return built;
  const m = new Map();
  for (let c = 1; c <= 5; c++) m.set('gem' + c, cutGem(OUTLINES[GEM_SHAPE[c]](), 0.38));
  m.set('orb', new THREE.SphereGeometry(ORB, 48, 32));
  m.set('brilliant', cutGem(OUTLINES.round(16), 0.36));
  m.set('prism', cutGem(OUTLINES.round(10), 0.33, [[0.5, 0.6, 0], [0.82, 0.38, 1], [1, 0.1, 0], [1, -0.05, 0], [0.5, -0.7, 1], [0.08, -1.15, 0]]));
  const spark = cutGem(OUTLINES.spark(), 0.4, [[0.4, 0.22, 0], [1, 0, 0], [0.4, -0.22, 0]]);
  spark.rotateX(Math.PI / 2);
  m.set('spark', spark);
  m.set('pip', new THREE.IcosahedronGeometry(0.052, 2));
  const shard = new THREE.OctahedronGeometry(0.06, 0).scale(0.7, 1.4, 0.5);
  m.set('shard', nonIndexed(shard));
  m.set('ice', ice(0.9, 0.86, 3));
  m.set('ice2', ice(0.98, 1.18, 7));
  m.set('stone_a', stone(1)); m.set('stone_b', stone(2)); m.set('stone_c', stone(3));
  m.set('smog', smog());
  m.set('tile', tile());
  const slab = strip(new THREE.BoxGeometry(1, 0.5, 1), ['position', 'normal']);
  slab.translate(0, -0.37, 0);
  m.set('slab', nonIndexed(slab));
  m.set('frame_edge', frameEdge());
  m.set('frame_corner', frameCorner());
  m.set('nova_ring', new THREE.TorusGeometry(0.667, 0.03, 10, 96).rotateX(Math.PI / 2));
  m.set('quad', new THREE.PlaneGeometry(1, 1));
  for (const g of m.values()) g.computeBoundingSphere();
  built = m;
  return m;
}
