// Glowguard look: map palettes, tower models (one per kind, growing with each level), enemy
// shapes, the gate and the core. Everything is built from primitives in code.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const col = (h) => new THREE.Color(h);

export const PALETTES = {
  valley: { ground: '#0c1a2a', pad: '#13263d', edge: '#29e7ff', path: '#05101c', flow: '#3dffb8', rock: '#7a5cff', sky: ['#0a2440', '#03070f', '#29e7ff'], core: '#3dffb8' },
  rivers: { ground: '#0d1530', pad: '#16204a', edge: '#5c8bff', path: '#060a1e', flow: '#29e7ff', rock: '#3dffb8', sky: ['#121a4a', '#03040f', '#5c8bff'], core: '#29e7ff' },
  spiral: { ground: '#1d0d2a', pad: '#2a133d', edge: '#ff3df2', path: '#10061a', flow: '#ffb13b', rock: '#29e7ff', sky: ['#2c0c40', '#07020d', '#ff3df2'], core: '#ffd23d' },
  crossfire: { ground: '#24100c', pad: '#341912', edge: '#ff8a3d', path: '#140806', flow: '#ff3d6e', rock: '#ffd23d', sky: ['#3a1208', '#0b0302', '#ff6a2a'], core: '#ff8a3d' },
};

export const TOWER_LOOK = {
  pulse: { color: '#29e7ff', icon: '◉' },
  arc: { color: '#b36bff', icon: 'ϟ' },
  frost: { color: '#8fe9ff', icon: '❄' },
  mortar: { color: '#ff9a3d', icon: '✸' },
  lance: { color: '#ff3df2', icon: '➶' },
};

export const ENEMY_LOOK = {
  crawler: { color: '#7dff5c', geo: () => new THREE.IcosahedronGeometry(0.3, 0).scale(1, 0.7, 1.15), y: 0.24 },
  runner: { color: '#ffe14d', geo: () => new THREE.ConeGeometry(0.2, 0.55, 4).rotateX(Math.PI / 2), y: 0.24 },
  swarm: { color: '#ff6bd6', geo: () => new THREE.OctahedronGeometry(0.17, 0), y: 0.2 },
  brute: { color: '#ff5a3d', geo: () => new THREE.DodecahedronGeometry(0.4, 0), y: 0.4 },
  warden: { color: '#7fb2ff', geo: () => new RoundedBoxGeometry(0.5, 0.5, 0.5, 2, 0.09), y: 0.32 },
  wisp: { color: '#3dffe0', geo: () => new THREE.SphereGeometry(0.24, 16, 10), y: 1.05 },
  titan: { color: '#c44dff', geo: () => new THREE.IcosahedronGeometry(0.62, 1), y: 0.66 },
};

// ------------------------------------------------------------------ towers
const metal = new THREE.MeshStandardMaterial({ color: '#2a2e45', roughness: 0.35, metalness: 0.75 });
const dark = new THREE.MeshStandardMaterial({ color: '#141626', roughness: 0.5, metalness: 0.5 });
const glowMats = {};
export function glow(c, k = 2.2) {
  const key = c + k;
  return glowMats[key] || (glowMats[key] = new THREE.MeshBasicMaterial({ color: col(c).multiplyScalar(k) }));
}
const lit = {};
function litMat(c) {
  return lit[c] || (lit[c] = new THREE.MeshStandardMaterial({ color: col(c), emissive: col(c), emissiveIntensity: 0.35, roughness: 0.3, metalness: 0.4 }));
}

const G = {
  base: new THREE.CylinderGeometry(0.4, 0.46, 0.22, 6),
  tier: new THREE.CylinderGeometry(0.33, 0.38, 0.16, 6),
  band: new THREE.TorusGeometry(0.36, 0.025, 6, 6),
  ball: new THREE.SphereGeometry(0.2, 20, 14),
  barrel: new THREE.CylinderGeometry(0.045, 0.05, 0.42, 10).rotateX(Math.PI / 2),
  ring: new THREE.TorusGeometry(0.2, 0.035, 8, 24),
  crystal: new THREE.OctahedronGeometry(0.24, 0),
  tube: new THREE.CylinderGeometry(0.11, 0.14, 0.7, 10),
  lens: new THREE.SphereGeometry(0.1, 12, 8),
  shard: new THREE.OctahedronGeometry(0.16, 0),
};
G.band.rotateX(Math.PI / 2);

/**
 * Bake a group's direct mesh children into one mesh per material (fewer draw calls). Meshes that
 * move on their own (userData.tilt) and child groups are left as they are.
 */
export function mergeByMaterial(parent) {
  const byMat = new Map();
  for (const o of [...parent.children]) {
    if (!o.isMesh || o.userData.tilt != null) continue;
    o.updateMatrix();
    const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrix);
    for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') geo.deleteAttribute(k);
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(geo);
    parent.remove(o);
  }
  for (const [mat, geos] of byMat) {
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    geos.forEach((g) => g.dispose());
    m.castShadow = !mat.isMeshBasicMaterial;
    m.receiveShadow = true;
    parent.add(m);
  }
}

/**
 * A tower: a hexagonal plinth that grows a tier per level, with a head that turns to aim.
 * Returns a Group with userData {head, kind, level}. Each kind and level is built once, merged,
 * and cloned after that (the clones share geometry and materials).
 */
const towerCache = {};
export function makeTower(kind, level) {
  const key = kind + level;
  const proto = towerCache[key] || (towerCache[key] = buildTower(kind, level));
  const g = proto.clone();
  g.userData = { head: g.getObjectByName('head'), kind, level };
  return g;
}

function buildTower(kind, level) {
  const c = TOWER_LOOK[kind].color;
  const g = new THREE.Group();
  const base = new THREE.Mesh(G.base, metal);
  base.position.y = 0.11;
  base.castShadow = base.receiveShadow = true;
  g.add(base);
  let top = 0.22;
  for (let i = 0; i < level; i++) {
    const t = new THREE.Mesh(G.tier, dark);
    t.position.y = top + 0.08;
    t.castShadow = true;
    g.add(t);
    top += 0.16;
  }
  for (let i = 0; i <= level; i++) {
    const b = new THREE.Mesh(G.band, glow(c, 1.6 + level * 0.4));
    b.position.y = 0.2 + i * 0.16;
    b.scale.setScalar(1 - i * 0.08);
    g.add(b);
  }
  const head = new THREE.Group();
  head.name = 'head';
  head.position.y = top;
  g.add(head);
  const s = 1 + level * 0.14;
  if (kind === 'pulse') {
    const ball = new THREE.Mesh(G.ball, litMat(c));
    ball.position.y = 0.17;
    ball.castShadow = true;
    head.add(ball);
    const n = level === 2 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const br = new THREE.Mesh(G.barrel, metal);
      br.position.set((i - (n - 1) / 2) * 0.1, 0.17, 0.25);
      head.add(br);
      const tip = new THREE.Mesh(G.lens, glow(c));
      tip.scale.setScalar(0.45);
      tip.position.set((i - (n - 1) / 2) * 0.1, 0.17, 0.46);
      head.add(tip);
    }
  } else if (kind === 'arc') {
    const tube = new THREE.Mesh(G.tube, metal);
    tube.position.y = 0.3;
    head.add(tube);
    for (let i = 0; i < 3 + level; i++) {
      const r = new THREE.Mesh(G.ring, glow(c, 1.8));
      r.rotation.x = Math.PI / 2;
      r.position.y = 0.06 + i * 0.12;
      r.scale.setScalar(1.1 - i * 0.08);
      head.add(r);
    }
    const orb = new THREE.Mesh(G.ball, glow(c, 2.6));
    orb.position.y = 0.72 + level * 0.12;
    orb.scale.setScalar(0.7 + level * 0.12);
    head.add(orb);
    head.userData.spin = true;
  } else if (kind === 'frost') {
    const cr = new THREE.Mesh(G.crystal, new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.05, metalness: 0, transmission: 0.2, emissive: col(c), emissiveIntensity: 0.9, clearcoat: 1 }));
    cr.scale.set(1, 1.6, 1);
    cr.position.y = 0.5;
    head.add(cr);
    for (let i = 0; i <= level; i++) {
      const r = new THREE.Mesh(G.ring, glow(c, 1.6));
      r.rotation.x = Math.PI / 2;
      r.position.y = 0.5;
      r.scale.setScalar(1.5 + i * 0.35);
      r.userData.tilt = i;
      head.add(r);
    }
    head.userData.spin = true;
  } else if (kind === 'mortar') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.24, 12), litMat('#5a3a2a'));
    body.position.y = 0.12;
    head.add(body);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.48, 14), metal);
    tube.rotation.x = Math.PI / 4;
    tube.position.set(0, 0.32, 0.1);
    head.add(tube);
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.03, 6, 16), glow(c, 2));
    mouth.rotation.x = Math.PI / 4;
    mouth.position.set(0, 0.49, 0.27);
    head.add(mouth);
  } else if (kind === 'lance') {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 0.55, 8), metal);
    mast.position.y = 0.27;
    head.add(mast);
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.7), dark);
    gun.position.set(0, 0.58, 0.12);
    head.add(gun);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.72), glow(c, 2));
    rail.position.set(0, 0.68, 0.12);
    head.add(rail);
    const lens = new THREE.Mesh(G.lens, glow(c, 3));
    lens.position.set(0, 0.58, 0.48);
    head.add(lens);
  }
  head.scale.setScalar(s);
  mergeByMaterial(g);
  mergeByMaterial(head);
  return g;
}

/** The enemy gate: an upright ring with a swirling disc. */
export function makeGate(color) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.07, 10, 40), glow(color, 2.4));
  ring.position.y = 0.6;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.46, 40), new THREE.MeshBasicMaterial({ color: col(color).multiplyScalar(0.9), transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  disc.position.y = 0.6;
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.3), metal);
  foot.position.y = 0.06;
  g.add(ring, disc, foot);
  g.userData = { ring, disc };
  return g;
}

/** The core: a floating crystal in two rings. Its colour shows how many lives are left. */
export function makeCore(color) {
  const g = new THREE.Group();
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), new THREE.MeshPhysicalMaterial({
    color, emissive: col(color), emissiveIntensity: 1.4, roughness: 0.1, metalness: 0.1, clearcoat: 1,
  }));
  crystal.scale.set(1, 1.5, 1);
  crystal.position.y = 1.0;
  crystal.castShadow = true;
  const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.035, 8, 48), glow(color, 2.2));
  const r2 = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.025, 8, 48), glow(color, 1.8));
  r1.position.y = r2.position.y = 1.0;
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.2, 6), metal);
  pad.position.y = 0.1;
  pad.receiveShadow = true;
  g.add(crystal, r1, r2, pad);
  g.userData = { crystal, r1, r2 };
  return g;
}

const rockMats = {};
export function makeRock(color, seed) {
  const g = new THREE.Group();
  const mat = rockMats[color] || (rockMats[color] = new THREE.MeshStandardMaterial({ color: col(color).multiplyScalar(0.5), emissive: col(color), emissiveIntensity: 0.55, roughness: 0.2, metalness: 0.3 }));
  const n = 3 + (seed % 3);
  for (let i = 0; i < n; i++) {
    const a = seed * 1.7 + i * 2.1, r = 0.12 + (i % 2) * 0.16;
    const h = 0.35 + ((seed * 13 + i * 7) % 10) / 14;
    const m = new THREE.Mesh(G.shard, mat);
    m.scale.set(1, h * 3, 1);
    m.position.set(Math.cos(a) * r, h * 0.45, Math.sin(a) * r);
    m.rotation.set(Math.sin(a) * 0.3, a, Math.cos(a) * 0.3);
    m.castShadow = true;
    g.add(m);
  }
  mergeByMaterial(g);
  return g;
}
