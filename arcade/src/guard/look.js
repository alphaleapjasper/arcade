// Glowguard look: map palettes and every model in the game. Towers, enemies, the gate and the core
// are modelled here in code (lathe and extrude profiles, bevels) and dressed in PBR materials made
// from CC0 Poly Haven texture sets (public/guard/tex, see tools/assets). The glow colours stay as
// small emissive accents.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { pbr, mergeByMaterial } from '../shared/assets.js';

export const col = (h) => new THREE.Color(h);

/** Where the game's files live, relative to the page ('' in the game, 'guard/' in the gallery). */
export let ROOT = '';
export function setRoot(r) { ROOT = r; }

// ground/path: texture sets; sun: colour, intensity and direction; env: sky lighting strength;
// foliage and accent colours; cloud: the sea of clouds under the island; edge: UI accent.
export const PALETTES = {
  valley: {
    ground: 'grass', path: 'cobble', groundTint: '#b4d47e', pathTint: '#e8dccb',
    sun: '#ffe2b8', sunI: 2.6, sunDir: [-0.55, 1, 0.45], env: 0.85, bg: 0.9,
    leaf: ['#3f7a26', '#4f8f2c', '#356a24'], trunk: '#6b4a31', crystal: '#3dffb8',
    cloud: ['#fff1de', '#c9b8d8'], edge: '#3dffb8', flow: '#3dffb8', core: '#3dffb8',
  },
  rivers: {
    ground: 'grass', path: 'pave', groundTint: '#a9d98e', pathTint: '#d7dde6',
    sun: '#fff0dc', sunI: 2.3, sunDir: [0.5, 1, 0.55], env: 0.95, bg: 0.85,
    leaf: ['#2f6e3e', '#3d8046', '#245a36'], trunk: '#5a4232', crystal: '#29e7ff',
    cloud: ['#f4f0ff', '#a9b8de'], edge: '#29e7ff', flow: '#29e7ff', core: '#29e7ff',
  },
  spiral: {
    ground: 'sand', path: 'pave', groundTint: '#e2d2b4', pathTint: '#e6cfae',
    sun: '#ffd9a0', sunI: 2.9, sunDir: [-0.4, 1, -0.5], env: 0.8, bg: 0.85,
    leaf: ['#6a7d34', '#7e8f3c', '#56692c'], trunk: '#7a5a3a', crystal: '#ffd23d',
    cloud: ['#ffe9c8', '#d8a98a'], edge: '#ffb13b', flow: '#ffb13b', core: '#ffd23d',
  },
  crossfire: {
    ground: 'soil', path: 'cobble', groundTint: '#d9a58a', pathTint: '#d9c2b0',
    sun: '#ffb27a', sunI: 2.5, sunDir: [0.65, 0.7, 0.4], env: 0.75, bg: 0.8,
    leaf: ['#a8481e', '#c0662a', '#8a3a1a'], trunk: '#4a3328', crystal: '#ff6a3d',
    cloud: ['#ffd0a8', '#8a5a7a'], edge: '#ff8a3d', flow: '#ff3d6e', core: '#ff8a3d',
  },
};

export const TOWER_LOOK = {
  pulse: { color: '#29e7ff', icon: '◉' },
  arc: { color: '#b36bff', icon: 'ϟ' },
  frost: { color: '#8fe9ff', icon: '❄' },
  mortar: { color: '#ff9a3d', icon: '✸' },
  lance: { color: '#ff3df2', icon: '➶' },
};

// ------------------------------------------------------------------ materials
let M = null;
/** Shared materials (made on first use, after setRoot). */
export function mats() {
  if (M) return M;
  const t = (n, o) => pbr(`${ROOT}tex/${n}`, o);
  M = {
    stone: t('stone', { color: '#f2e8da', metalness: 0, normalScale: 1.2 }),
    stoneDark: t('stone', { color: '#b3aa9c', metalness: 0, normalScale: 1.2 }),
    paint: t('metal', { color: '#b9c3d6', metalness: 0.4, normalScale: 0.6 }),
    wood: t('wood', { color: '#b88a5c', metalness: 0 }),
    steel: new THREE.MeshStandardMaterial({ color: '#c9ced8', metalness: 1, roughness: 0.32 }),
    iron: new THREE.MeshStandardMaterial({ color: '#3d4049', metalness: 0.9, roughness: 0.5 }),
    gold: new THREE.MeshStandardMaterial({ color: '#e0a94a', metalness: 1, roughness: 0.28 }),
    bronze: new THREE.MeshStandardMaterial({ color: '#7d4f2c', metalness: 1, roughness: 0.42 }),
    copper: new THREE.MeshStandardMaterial({ color: '#d27b48', metalness: 1, roughness: 0.3 }),
    porcelain: new THREE.MeshStandardMaterial({ color: '#f2efe8', metalness: 0, roughness: 0.25 }),
    ice: new THREE.MeshPhysicalMaterial({ color: '#7fcdf5', metalness: 0, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08, emissive: '#2a8fd8', emissiveIntensity: 0.25, flatShading: true }),
  };
  return M;
}
const accents = {};
/** A small glowing part in a tower's colour (k scales the glow). */
export function accent(c, k = 2) {
  const key = c + k;
  return accents[key] || (accents[key] = new THREE.MeshStandardMaterial({ color: col(c).multiplyScalar(0.4), emissive: col(c), emissiveIntensity: k, roughness: 0.3, metalness: 0 }));
}
const glows = {};
/** Unlit glow (for effects). */
export function glow(c, k = 2.2) {
  const key = c + k;
  return glows[key] || (glows[key] = new THREE.MeshBasicMaterial({ color: col(c).multiplyScalar(k) }));
}

// ------------------------------------------------------------------ shapes
/** A lathe from a [radius, height] profile, with `seg` sides. */
function lathe(profile, seg = 24) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);
}
/** A barrel: a tube with a reinforced breech and a flared muzzle, along +z. */
function barrelGeo(len, r) {
  return lathe([[0, 0], [r * 1.5, 0], [r * 1.5, len * 0.18], [r * 1.15, len * 0.22], [r, len * 0.3], [r, len * 0.82], [r * 1.35, len * 0.86], [r * 1.35, len], [r * 0.7, len], [r * 0.7, len * 0.9]], 14).rotateX(Math.PI / 2);
}
const box = (w, h, d, r = 0.03) => new RoundedBoxGeometry(w, h, d, 2, r);
function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}

// ------------------------------------------------------------------ towers
/**
 * A tower: a stone plinth that gains a course (and trim) with each level, and a head that turns to
 * aim. Returns a Group with userData {head, kind, level, muzzle}. Each kind and level is built once,
 * merged per material, then cloned (clones share geometry and materials).
 */
const towerCache = {};
export function makeTower(kind, level) {
  const key = kind + level;
  const proto = towerCache[key] || (towerCache[key] = buildTower(kind, level));
  const g = proto.clone();
  g.userData = { head: g.getObjectByName('head'), kind, level, muzzle: proto.userData.muzzle };
  return g;
}

function buildTower(kind, level) {
  const m = mats();
  const c = TOWER_LOOK[kind].color;
  const g = new THREE.Group();
  // plinth: a bevelled octagonal footing, then one stone course per level, iron bands between
  g.add(mesh(lathe([[0, 0], [0.44, 0], [0.45, 0.03], [0.45, 0.13], [0.41, 0.17], [0, 0.17]], 8), m.stoneDark));
  let top = 0.17;
  for (let i = 0; i <= level; i++) {
    const r = 0.37 - i * 0.025, h = 0.15;
    g.add(mesh(lathe([[0, 0], [r, 0], [r + 0.012, 0.02], [r + 0.012, h - 0.02], [r - 0.01, h], [0, h]], 8), m.stone, 0, top));
    const band = mesh(new THREE.TorusGeometry(r + 0.015, 0.018, 6, 8).rotateX(Math.PI / 2).rotateY(Math.PI / 8), i === 2 ? m.gold : m.iron, 0, top + 0.01);
    g.add(band);
    top += h;
  }
  // a glowing rune band in the tower's colour, brighter with each level
  g.add(mesh(new THREE.CylinderGeometry(0.335 - level * 0.025, 0.335 - level * 0.025, 0.03, 8, 1, true).rotateY(Math.PI / 8), accent(c, 1.4 + level * 0.5), 0, top - 0.075));
  if (level >= 1) {
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2, r = 0.39;
      g.add(mesh(new THREE.ConeGeometry(0.035, 0.12 + level * 0.04, 6), level === 2 ? m.gold : m.iron, Math.cos(a) * r, 0.23 + level * 0.02, Math.sin(a) * r));
    }
  }
  // the turntable the head sits on
  g.add(mesh(lathe([[0, 0], [0.3, 0], [0.3, 0.04], [0.26, 0.06], [0, 0.06]], 20), m.iron, 0, top));
  top += 0.06;

  const head = new THREE.Group();
  head.name = 'head';
  head.position.y = top;
  g.add(head);
  const s = 1 + level * 0.12;
  let muzzle = [0, 0.2, 0.5];
  if (kind === 'pulse') {
    // a rounded gun housing on a yoke with 1-3 barrels and a glowing sight
    head.add(mesh(box(0.16, 0.2, 0.2, 0.04), m.iron, -0.17, 0.1, 0));
    head.add(mesh(box(0.16, 0.2, 0.2, 0.04), m.iron, 0.17, 0.1, 0));
    const housing = mesh(new THREE.SphereGeometry(0.19, 24, 16).scale(1, 0.82, 1.15), m.paint, 0, 0.18, 0);
    head.add(housing);
    head.add(mesh(new THREE.TorusGeometry(0.19, 0.012, 6, 32).rotateX(Math.PI / 2).scale(1, 1, 1.15), accent(c, 2.2), 0, 0.18, 0));
    head.add(mesh(box(0.08, 0.05, 0.1, 0.015), accent(c, 3), 0, 0.33, 0.02));
    const n = level === 2 ? 3 : level === 1 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 0.09;
      head.add(mesh(barrelGeo(0.36, 0.032), m.steel, x, 0.16, 0.1));
    }
    muzzle = [0, 0.16, 0.48];
  } else if (kind === 'arc') {
    // a tesla coil: porcelain insulators, a copper winding and a charged orb in a steel cage
    head.add(mesh(lathe([[0, 0], [0.18, 0], [0.18, 0.06], [0.12, 0.1], [0, 0.1]], 20), m.iron));
    for (let i = 0; i < 3; i++) head.add(mesh(lathe([[0, 0], [0.1, 0], [0.13, 0.025], [0.1, 0.05], [0.07, 0.06], [0, 0.06]], 20), m.porcelain, 0, 0.1 + i * 0.06));
    head.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.3 + level * 0.08, 14), m.iron, 0, 0.42 + level * 0.04));
    for (let i = 0; i < 6 + level * 2; i++) head.add(mesh(new THREE.TorusGeometry(0.085 - i * 0.002, 0.016, 6, 20).rotateX(Math.PI / 2), m.copper, 0, 0.3 + i * 0.04));
    const top2 = 0.62 + level * 0.12;
    head.add(mesh(new THREE.TorusGeometry(0.16, 0.025, 10, 28).rotateX(Math.PI / 2), m.steel, 0, top2));
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const p = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 6), m.steel, Math.cos(a) * 0.13, top2 + 0.1, Math.sin(a) * 0.13);
      p.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
      head.add(p);
    }
    head.add(mesh(new THREE.SphereGeometry(0.1 + level * 0.015, 20, 14), accent(c, 4), 0, top2 + 0.14));
    head.userData.spin = true;
    muzzle = [0, top2 + 0.14, 0];
  } else if (kind === 'frost') {
    // a carved stone bowl holding a cluster of ice crystals, with shards orbiting it
    head.add(mesh(lathe([[0, 0], [0.15, 0], [0.24, 0.1], [0.27, 0.16], [0.22, 0.17], [0, 0.12]], 8), m.stone));
    const prism = (h, r) => mergeGeometries([new THREE.CylinderGeometry(r, r * 0.85, h, 6).translate(0, h / 2, 0), new THREE.ConeGeometry(r, r * 1.8, 6).translate(0, h + r * 0.9, 0)]);
    const shards = [[0, 0, 0.5 + level * 0.12, 0.085, 0, 0], [0.09, 0.03, 0.32, 0.06, 0.35, 0.3], [-0.08, 0.05, 0.36, 0.06, -0.3, 0.4], [0.02, -0.09, 0.28, 0.05, 0.1, -0.4]];
    if (level >= 1) shards.push([-0.06, -0.07, 0.22, 0.045, -0.4, -0.3]);
    if (level >= 2) shards.push([0.1, -0.05, 0.24, 0.045, 0.45, -0.2]);
    for (const [x, z, h, r, rx, rz] of shards) {
      const p = mesh(prism(h, r), m.ice, x, 0.12, z);
      p.rotation.set(rx, 0, rz);
      head.add(p);
    }
    for (let i = 0; i <= level; i++) {
      const o = mesh(new THREE.OctahedronGeometry(0.045, 0).scale(1, 1.8, 1), accent(c, 2.2), 0, 0, 0);
      o.userData.tilt = i;
      head.add(o);
    }
    head.userData.spin = true;
    muzzle = [0, 0.5, 0];
  } else if (kind === 'mortar') {
    // a squat bronze mortar on a wooden carriage, banded in iron, its mouth glowing hot
    head.add(mesh(box(0.42, 0.1, 0.36, 0.03), m.wood, 0, 0.05, 0));
    head.add(mesh(box(0.06, 0.16, 0.3, 0.02), m.wood, -0.15, 0.16, 0));
    head.add(mesh(box(0.06, 0.16, 0.3, 0.02), m.wood, 0.15, 0.16, 0));
    const tube = new THREE.Group();
    tube.position.set(0, 0.2, 0);
    tube.rotation.x = -Math.PI / 4;
    tube.add(mesh(lathe([[0, -0.08], [0.13, -0.08], [0.16, 0], [0.15, 0.12], [0.12, 0.26], [0.14, 0.3], [0.14, 0.34], [0.1, 0.34], [0.1, 0.25]], 20), m.bronze));
    tube.add(mesh(new THREE.TorusGeometry(0.152, 0.018, 6, 20).rotateX(Math.PI / 2), m.iron, 0, 0.08));
    tube.add(mesh(new THREE.TorusGeometry(0.13, 0.018, 6, 20).rotateX(Math.PI / 2), m.iron, 0, 0.2));
    tube.add(mesh(new THREE.CircleGeometry(0.1, 16).rotateX(-Math.PI / 2), accent(c, 3), 0, 0.31));
    tube.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 8).rotateZ(Math.PI / 2), m.iron, 0, 0, 0));
    tube.updateMatrixWorld(true);
    for (const o of [...tube.children]) { o.applyMatrix4(tube.matrix); head.add(o); }
    if (level >= 1) head.add(mesh(box(0.1, 0.08, 0.1, 0.02), m.iron, 0.15, 0.27, -0.12));
    if (level >= 2) for (let i = 0; i < 3; i++) head.add(mesh(new THREE.SphereGeometry(0.045, 10, 8), m.iron, -0.12 + i * 0.1, 0.13, -0.2));
    muzzle = [0, 0.43, 0.24];
  } else if (kind === 'lance') {
    // a tall steel mast carrying a focusing lens in a finned housing
    head.add(mesh(lathe([[0, 0], [0.12, 0], [0.09, 0.08], [0.06, 0.4], [0.08, 0.44], [0, 0.44]], 12), m.steel));
    const body = mesh(box(0.16, 0.16, 0.5, 0.05), m.paint, 0, 0.52, 0.06);
    head.add(body);
    for (const x of [-0.11, 0.11]) head.add(mesh(box(0.03, 0.2, 0.3, 0.01), m.iron, x, 0.52, 0));
    head.add(mesh(box(0.04, 0.03, 0.44, 0.01), accent(c, 2.5), 0, 0.615, 0.06));
    head.add(mesh(lathe([[0.06, 0], [0.1, 0], [0.1, 0.06], [0.07, 0.08]], 16).rotateX(Math.PI / 2), m.steel, 0, 0.52, 0.31));
    head.add(mesh(new THREE.SphereGeometry(0.06, 16, 10), accent(c, 4), 0, 0.52, 0.34));
    muzzle = [0, 0.52, 0.4];
  }
  head.scale.setScalar(s);
  muzzle = muzzle.map((v) => v * s);
  mergeByMaterial(g);
  mergeByMaterial(head);
  g.userData.muzzle = muzzle;
  return g;
}

// ------------------------------------------------------------------ enemies
/**
 * Each enemy kind is two geometries for instancing: `body` (armour, tinted per instance) and `glow`
 * (eyes and cores). y: height of the body's centre; size: scale for effects and bars.
 */
const legs = (n, len, r, spread, y, z0, dz) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1, row = Math.floor(i / 2);
    out.push(new THREE.CylinderGeometry(r, r * 0.7, len, 6).translate(0, -len / 2, 0).rotateZ(side * 0.9).translate(side * spread, y, z0 + row * dz));
  }
  return out;
};
const merge = (geos) => mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); return g; }));

export const ENEMY_LOOK = {
  crawler: {
    color: '#7dff5c', y: 0.18, size: 1,
    body: () => merge([
      new THREE.SphereGeometry(0.26, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1.25).translate(0, -0.02, 0),
      new THREE.CylinderGeometry(0.26, 0.24, 0.06, 18).scale(1, 1, 1.25).translate(0, -0.04, 0),
      new THREE.SphereGeometry(0.12, 12, 8).scale(1.1, 0.8, 1).translate(0, 0, 0.3),
      ...legs(6, 0.2, 0.025, 0.18, -0.02, -0.14, 0.14),
    ]),
    glow: () => merge([new THREE.SphereGeometry(0.03, 8, 6).translate(-0.06, 0.04, 0.4), new THREE.SphereGeometry(0.03, 8, 6).translate(0.06, 0.04, 0.4), new THREE.BoxGeometry(0.05, 0.02, 0.5).translate(0, 0.18, -0.02)]),
  },
  runner: {
    color: '#ffe14d', y: 0.24, size: 0.9,
    body: () => merge([
      new THREE.CapsuleGeometry(0.1, 0.26, 4, 10).rotateX(Math.PI / 2),
      new THREE.ConeGeometry(0.09, 0.2, 10).rotateX(Math.PI / 2).translate(0, 0.03, 0.26),
      new THREE.ConeGeometry(0.04, 0.22, 6).rotateX(-Math.PI / 2.4).translate(0, 0.06, -0.26),
      ...legs(4, 0.2, 0.025, 0.08, -0.05, -0.1, 0.2),
    ]),
    glow: () => merge([new THREE.BoxGeometry(0.14, 0.03, 0.04).translate(0, 0.06, 0.3), new THREE.BoxGeometry(0.03, 0.02, 0.24).translate(0, 0.11, -0.02)]),
  },
  swarm: {
    color: '#ff6bd6', y: 0.28, size: 0.6,
    body: () => merge([
      new THREE.OctahedronGeometry(0.11, 0).scale(1, 0.8, 1.3),
      new THREE.BoxGeometry(0.34, 0.015, 0.1).translate(0, 0.03, -0.02),
      new THREE.CylinderGeometry(0.03, 0.03, 0.03, 8).translate(-0.17, 0.05, -0.02),
      new THREE.CylinderGeometry(0.03, 0.03, 0.03, 8).translate(0.17, 0.05, -0.02),
    ]),
    glow: () => new THREE.SphereGeometry(0.05, 10, 8).translate(0, 0, 0.08),
  },
  brute: {
    color: '#ff5a3d', y: 0.36, size: 1.4,
    body: () => merge([
      box(0.42, 0.4, 0.34, 0.08), box(0.5, 0.12, 0.3, 0.05).translate(0, 0.2, 0),
      box(0.14, 0.36, 0.16, 0.05).translate(-0.3, -0.06, 0.04), box(0.14, 0.36, 0.16, 0.05).translate(0.3, -0.06, 0.04),
      box(0.18, 0.14, 0.16, 0.04).translate(0, 0.29, 0.08),
      box(0.12, 0.2, 0.14, 0.04).translate(-0.11, -0.28, 0), box(0.12, 0.2, 0.14, 0.04).translate(0.11, -0.28, 0),
    ]),
    glow: () => merge([new THREE.CylinderGeometry(0.07, 0.07, 0.03, 12).rotateX(Math.PI / 2).translate(0, 0.02, 0.17), new THREE.BoxGeometry(0.12, 0.025, 0.02).translate(0, 0.3, 0.165)]),
  },
  warden: {
    color: '#7fb2ff', y: 0.3, size: 1.1,
    body: () => merge([
      box(0.3, 0.42, 0.26, 0.07), new THREE.SphereGeometry(0.1, 12, 8).translate(0, 0.28, 0),
      box(0.42, 0.5, 0.06, 0.03).translate(0, 0.02, 0.2),
      box(0.1, 0.2, 0.12, 0.03).translate(-0.08, -0.26, 0), box(0.1, 0.2, 0.12, 0.03).translate(0.08, -0.26, 0),
    ]),
    glow: () => merge([new THREE.OctahedronGeometry(0.07, 0).scale(1, 1.4, 0.4).translate(0, 0.04, 0.235), new THREE.BoxGeometry(0.1, 0.02, 0.02).translate(0, 0.3, 0.09)]),
  },
  wisp: {
    color: '#3dffe0', y: 1.05, size: 0.8, flying: true,
    body: () => merge([new THREE.TorusGeometry(0.2, 0.018, 6, 28), new THREE.TorusGeometry(0.2, 0.018, 6, 28).rotateY(Math.PI / 2), new THREE.ConeGeometry(0.05, 0.14, 8).rotateX(Math.PI).translate(0, -0.24, 0)]),
    glow: () => new THREE.IcosahedronGeometry(0.13, 2),
  },
  titan: {
    color: '#c44dff', y: 0.6, size: 2.2,
    body: () => merge([
      new THREE.DodecahedronGeometry(0.46, 0).scale(1, 0.95, 0.9),
      new THREE.SphereGeometry(0.2, 12, 8).scale(1.3, 0.8, 1).translate(-0.45, 0.22, 0), new THREE.SphereGeometry(0.2, 12, 8).scale(1.3, 0.8, 1).translate(0.45, 0.22, 0),
      ...[[-0.45, 0.4], [0.45, 0.4], [-0.2, 0.5], [0.2, 0.5], [0, 0.48]].map(([x, y]) => new THREE.ConeGeometry(0.06, 0.24, 6).translate(x, y, -0.05)),
      box(0.22, 0.4, 0.24, 0.06).translate(-0.22, -0.5, 0), box(0.22, 0.4, 0.24, 0.06).translate(0.22, -0.5, 0),
    ]),
    glow: () => merge([new THREE.IcosahedronGeometry(0.12, 1).translate(0, 0.02, 0.38), new THREE.BoxGeometry(0.06, 0.03, 0.03).translate(-0.1, 0.22, 0.4), new THREE.BoxGeometry(0.06, 0.03, 0.03).translate(0.1, 0.22, 0.4)]),
  },
};

// ------------------------------------------------------------------ gate and core
/** The enemy gate: a stone archway with a swirling portal (userData.disc, userData.keystone). */
export function makeGate(color) {
  const m = mats();
  const g = new THREE.Group();
  for (const x of [-0.46, 0.46]) {
    g.add(mesh(box(0.22, 0.12, 0.3, 0.03), m.stoneDark, x, 0.06, 0));
    g.add(mesh(box(0.16, 0.7, 0.22, 0.03), m.stone, x, 0.47, 0));
  }
  const arch = mesh(new THREE.TorusGeometry(0.46, 0.09, 6, 16, Math.PI), m.stone, 0, 0.82, 0);
  arch.scale.set(1, 1, 1.2);
  g.add(arch);
  g.add(mesh(box(0.14, 0.18, 0.26, 0.03), accent(color, 2.5), 0, 1.3, 0));
  mergeByMaterial(g);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.4, 40).scale(1, 1.35, 1), portalMaterial(color));
  disc.position.y = 0.72;
  g.add(disc);
  g.userData = { disc };
  return g;
}

function portalMaterial(color) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uColor: { value: col(color) }, uPulse: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime, uPulse; uniform vec3 uColor; varying vec2 vUv;
      void main(){
        vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = atan(p.y, p.x);
        float swirl = sin(a * 5.0 + r * 10.0 - uTime * 4.0) * 0.5 + 0.5;
        float core = smoothstep(1.0, 0.0, r);
        float rim = smoothstep(0.75, 0.98, r) * smoothstep(1.0, 0.97, r);
        vec3 c = uColor * (core * (0.35 + swirl * 0.5) * (1.0 + uPulse) + rim * 2.5);
        gl_FragColor = vec4(c, (core * 0.8 + rim) * smoothstep(1.0, 0.95, r)); }`,
  });
}

/** The core: a crystal floating over a stepped stone altar, circled by a gold ring. */
export function makeCore(color) {
  const m = mats();
  const g = new THREE.Group();
  g.add(mesh(lathe([[0, 0], [0.62, 0], [0.62, 0.1], [0.52, 0.12], [0.5, 0.22], [0.42, 0.24], [0.4, 0.34], [0, 0.34]], 8), m.stone));
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    g.add(mesh(box(0.12, 0.5, 0.12, 0.03), m.stoneDark, Math.cos(a) * 0.5, 0.25, Math.sin(a) * 0.5));
    g.add(mesh(new THREE.OctahedronGeometry(0.06, 0), accent(color, 2.5), Math.cos(a) * 0.5, 0.56, Math.sin(a) * 0.5));
  }
  mergeByMaterial(g);
  const crystal = new THREE.Mesh(
    mergeGeometries([new THREE.OctahedronGeometry(0.34, 0).scale(1, 1.6, 1), ...[0, 1, 2].map((i) => new THREE.OctahedronGeometry(0.12, 0).scale(1, 1.8, 1).translate(Math.cos(i * 2.1) * 0.26, -0.25, Math.sin(i * 2.1) * 0.26))]),
    new THREE.MeshPhysicalMaterial({ color, emissive: col(color), emissiveIntensity: 1.2, roughness: 0.08, metalness: 0, clearcoat: 1, flatShading: true }),
  );
  crystal.position.y = 1.05;
  crystal.castShadow = true;
  const r1 = mesh(new THREE.TorusGeometry(0.58, 0.03, 8, 48), m.gold, 0, 1.05, 0);
  const r2 = mesh(new THREE.TorusGeometry(0.7, 0.018, 8, 48), accent(color, 2), 0, 1.05, 0);
  g.add(crystal, r1, r2);
  g.userData = { crystal, r1, r2 };
  return g;
}

// ------------------------------------------------------------------ foliage
/** A stylised tree: a tapered trunk and a canopy of lumpy blobs. Returns {trunk, canopy} geometries. */
export function treeGeometry(seed, tall = 1) {
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const h = (0.7 + rnd() * 0.4) * tall;
  const trunk = new THREE.CylinderGeometry(0.05, 0.09, h, 7).translate(0, h / 2, 0);
  const blobs = [];
  const n = 3 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) {
    const r = (0.3 + rnd() * 0.18) * tall;
    const b = new THREE.IcosahedronGeometry(r, 2);
    const p = b.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
      const d = 1 + 0.12 * Math.sin(x * 9 + seed) * Math.cos(z * 8 + y * 7);
      p.setXYZ(k, x * d, y * d * 0.85, z * d);
    }
    const a = (i / n) * Math.PI * 2 + rnd();
    b.translate(i === 0 ? 0 : Math.cos(a) * r * 0.7, h + r * 0.5 + (i === 0 ? r * 0.35 : 0), i === 0 ? 0 : Math.sin(a) * r * 0.7);
    blobs.push(b);
  }
  const canopy = mergeGeometries(blobs);
  canopy.computeVertexNormals();
  return { trunk, canopy };
}

/** Adds a gentle wind sway to a material (vertices sway more the higher they are). */
export function addWind(material, strength = 0.06, uniforms = windUniforms) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = uniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec3 wp = vec3(0.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix[3].xyz;
          #endif
          float h = max(position.y, 0.0);
          float w = sin(uWind * 1.7 + wp.x * 0.7 + wp.z * 0.5) * 0.6 + sin(uWind * 3.1 + wp.x * 1.3) * 0.4;
          transformed.x += w * h * h * ${strength.toFixed(3)};
          transformed.z += w * h * h * ${(strength * 0.6).toFixed(3)}; }`);
  };
  material.customProgramCacheKey = () => `wind${strength}`;
  return material;
}
export const windUniforms = { uWind: { value: 0 } };
