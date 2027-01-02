// Glowguard look: map palettes and every model in the game, all made in code. Towers, enemies, the
// gate and the core are built from lathe and extrude profiles and bevelled parts, dressed in
// materials whose textures are generated on the GPU at load (src/shared/proc/textures.js): carved
// stone, painted and bare metal with wear, planks, ice. Enemies are articulated: a body plus legs
// or wings that the world animates per instance.
import { weather } from '../shared/proc/photo.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bake } from '../shared/proc/textures.js';
import { bevelBox, lathe } from '../shared/proc/shapes.js';

export const col = (h) => new THREE.Color(h);

/** Kept for callers from before the art was made in code (the gallery). */
export function setRoot() {}

let R = null;
/** The renderer that bakes the textures (set by the world before anything is built). */
export function setRenderer(r) { R = r; }

// sky: dome colours and sun; ground/path: texture recipes and colours; leaf/trunk: foliage;
// crystal: rock crystals; cloud: the sea under the island; edge: UI accent; flow/core: glows.
export const PALETTES = {
  valley: {
    sky: { zenith: '#3d7bd0', horizon: '#f6e2c6', ground: '#8a8f6a', sunColor: '#ffe0b0', sunDir: [-0.55, 0.62, 0.45], clouds: 0.42, haze: 0.5 },
    light: ['day', 2.0], ground: ['grass', { a: '#45592a', b: '#76834a', c: '#33451f', d: '#665640' }],
    path: ['cobble', { a: '#b8ab98', b: '#8a8072', c: '#4a4036', d: '#6a7444', p: [10, 0.012, 0, 0] }],
    grass: ['#37491f', '#98a264'], sun: '#ffe2b8', sunI: 3.0, env: 0.9,
    leaf: ['#39522a', '#6f8540'], trunk: ['#6a4a32', '#2e2016'], crystal: '#3dffb8', rock: ['#a89e92', '#6e665e', '#5f6e3e'],
    cloud: ['#fff1de', '#c9b8d8'], edge: '#3dffb8', flow: '#3dffb8', core: '#3dffb8',
  },
  rivers: {
    sky: { zenith: '#3a86d8', horizon: '#e4eef6', ground: '#7a8a7a', sunColor: '#fff4e0', sunDir: [0.5, 0.7, 0.55], clouds: 0.5, haze: 0.35 },
    light: ['day', 2.2], ground: ['grass', { a: '#3d5a34', b: '#6f8750', c: '#2b452c', d: '#5a5c48' }],
    path: ['pave', { a: '#c4c8cc', b: '#9aa0a6', c: '#4a4c4e', p: [4, 7, 0.006, 0] }],
    grass: ['#2d4a2c', '#8ea56c'], sun: '#fff0dc', sunI: 2.8, env: 1.0,
    leaf: ['#31553a', '#668a48'], trunk: ['#5a4232', '#2a1e16'], crystal: '#29e7ff', rock: ['#9aa2a8', '#646a70', '#4e6a4a'],
    cloud: ['#f4f0ff', '#a9b8de'], edge: '#29e7ff', flow: '#29e7ff', core: '#29e7ff',
  },
  spiral: {
    sky: { zenith: '#4a86c4', horizon: '#f8dcb0', ground: '#b09a78', sunColor: '#ffd49a', sunDir: [-0.4, 0.5, -0.5], clouds: 0.25, haze: 0.7 },
    light: ['evening', 1.0], ground: ['sand', { a: '#cdb88e', b: '#a98a60' }],
    path: ['pave', { a: '#d4bf9c', b: '#a88c68', c: '#4e3e2c', p: [4, 7, 0.006, 0] }],
    grass: ['#6a6a2c', '#d8c070'], sun: '#ffd9a0', sunI: 3.3, env: 0.85,
    leaf: ['#6a7d34', '#a8b84a'], trunk: ['#7a5a3a', '#3a2a1a'], crystal: '#ffd23d', rock: ['#d0b48c', '#9a7a56', '#8a7a4a'],
    cloud: ['#ffe9c8', '#d8a98a'], edge: '#ffb13b', flow: '#ffb13b', core: '#ffd23d',
  },
  crossfire: {
    sky: { zenith: '#3a3a78', horizon: '#ff9e6a', ground: '#5a3a3a', sunColor: '#ff9a5a', sunDir: [0.65, 0.22, 0.4], clouds: 0.55, haze: 0.8, cloudColor: '#ffc0a0', cloudShade: '#6a4a6a' },
    light: ['evening', 0.9], ground: ['soil', { a: '#7a5440', b: '#543a2c', c: '#a89686' }],
    path: ['cobble', { a: '#c0a894', b: '#86705e', c: '#3a2a22', d: '#5a4a3a', p: [10, 0.012, 0, 0] }],
    grass: ['#5a3a1a', '#d08a4a'], sun: '#ffb27a', sunI: 3.0, env: 0.8,
    leaf: ['#8a4424', '#b9753a'], trunk: ['#4a3328', '#1e1410'], crystal: '#ff6a3d', rock: ['#a08070', '#6a5048', '#7a4a3a'],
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
/** Shared materials (baked on first use). */
export function mats() {
  if (M) return M;
  const std = (name, tex, o = {}) => {
    const set = bake(R, name, { scale: 0.5, ...tex });
    const { normalScale = 1, ...rest } = o;
    return new THREE.MeshStandardMaterial(set.params({ normalScale: new THREE.Vector2(normalScale, normalScale), ...rest }));
  };
  const metal = (paint, bare, rust, wear, rustAmt, paintMetal, paintRough, extra) =>
    std('metal', { a: paint, b: bare, c: rust, p: [wear, rustAmt, paintMetal, paintRough], seed: paint.length * 7 + wear * 100 }, extra);
  M = {
    stone: std('stone', { a: '#e0d4c0', b: '#b8aa94', c: '#6a6056', d: '#8a9a62', p: [3, 6, 0.006, 0] }, { normalScale: 1.3 }),
    stoneDark: std('stone', { a: '#a49884', b: '#827664', c: '#463e36', d: '#5a6a3e', p: [3, 6, 0.006, 0], seed: 5 }, { normalScale: 1.3 }),
    carved: std('rock', { a: '#d6cab6', b: '#a8988a', d: '#7a8a56' }, { normalScale: 1.1 }),
    paint: metal('#5a7aa0', '#d0d4dc', '#7a3a1a', 0.12, 0.42, 0.25, 0.42),
    wood: std('planks', { a: '#9a6a3e', b: '#6e4426', c: '#2a1a10', p: [1, 4, 0.004, 0] }),
    steel: metal('#c4c9d2', '#e6e9ee', '#6a4a2a', -0.2, 0.48, 1, 0.3),
    iron: metal('#3a3d46', '#8a8e98', '#6a3a1a', 0.18, 0.3, 0.85, 0.55),
    gold: metal('#e2aa48', '#ffe0a0', '#6a4a1a', 0.2, 0.6, 1, 0.26),
    bronze: metal('#8a5630', '#d8a070', '#3a6a5a', 0.2, 0.32, 1, 0.4),
    copper: metal('#d27b48', '#ffc0a0', '#3a8a6a', 0.25, 0.4, 1, 0.3),
    porcelain: new THREE.MeshPhysicalMaterial({ color: '#f2efe8', metalness: 0, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.1 }),
    ice: (() => {
      const set = bake(R, 'ice', { a: '#8fd0f0', b: '#e8f8ff', scale: 0.5 });
      return new THREE.MeshPhysicalMaterial({ map: set.map, normalMap: set.normalMap, roughnessMap: set.arm, color: '#bfe8ff', metalness: 0, roughness: 1, clearcoat: 1, clearcoatRoughness: 0.05, emissive: '#2a8fd8', emissiveIntensity: 0.35, flatShading: true, envMapIntensity: 1.6 });
    })(),
    armour: metal('#ffffff', '#c8ccd4', '#5a3a2a', 0.08, 0.6, 0.35, 0.45),
    cloth: std('concrete', { a: '#e8e0d0', b: '#c8bca8' }, { metalness: 0, side: THREE.DoubleSide }),
  };
  // years outdoors: lichen and run-off on the stone, rubbed corners on the metal, rust where water sits
  for (const k of ['stone', 'stoneDark', 'carved']) weather(M[k], { scale: 3, wear: 0.3, bare: '#cfc6b4', grime: 0.55, dirt: '#39402a', dust: 0.3, bump: 0.004, grain: 30 });
  for (const k of ['paint', 'steel', 'iron', 'gold', 'bronze', 'copper']) weather(M[k], { scale: 5, wear: 0.6, bare: '#cfcac0', shine: 1, grime: 0.45, dirt: '#3a2416', rough: 0.2, bump: 0.002, rim: 0.25 });
  weather(M.wood, { scale: 4, wear: 0.5, bare: '#b08a5a', grime: 0.4, dirt: '#2b2014', bump: 0.003 }); weather(M.porcelain, { scale: 4, grime: 0.25, dirt: '#6a6152', rough: 0.1, soft: 0.15 });
  weather(M.armour, { scale: 7, wear: 0.5, bare: '#b9b2a4', shine: 0.6, grime: 0.55, dirt: '#241d16', rough: 0.2, bump: 0.003, soft: 0.22, rim: 0.4, moving: true });       // shell: horn, with a little light in it
  return M;
}
const accents = {};
/** A small glowing part in a tower's colour (k scales the glow). */
export function accent(c, k = 2) {
  const key = c + k;
  return accents[key] || (accents[key] = new THREE.MeshStandardMaterial({ color: col(c).multiplyScalar(0.4), emissive: col(c), emissiveIntensity: k * 0.6, roughness: 0.25, metalness: 0 }));
}
const glows = {};
/** Unlit glow (for effects). */
export function glow(c, k = 2.2) {
  const key = c + k;
  return glows[key] || (glows[key] = new THREE.MeshBasicMaterial({ color: col(c).multiplyScalar(k * 0.75) }));
}

// ------------------------------------------------------------------ helpers
/** A barrel: a tube with a reinforced breech, cooling rings and a flared muzzle, along +z. */
function barrelGeo(len, r) {
  const p = [[0, 0], [r * 1.6, 0], [r * 1.6, len * 0.16], [r * 1.25, len * 0.2], [r, len * 0.26]];
  for (let i = 0; i < 3; i++) { const y = len * (0.36 + i * 0.1); p.push([r, y], [r * 1.22, y + len * 0.015], [r * 1.22, y + len * 0.04], [r, y + len * 0.055]); }
  p.push([r, len * 0.82], [r * 1.4, len * 0.86], [r * 1.4, len], [r * 0.72, len], [r * 0.72, len * 0.9]);
  return lathe(p, 20).rotateX(Math.PI / 2);
}
const box = (w, h, d, r = 0.03) => bevelBox(w, h, d, r, 3);
function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}
/** A ring of small rivet heads (merged) at radius r and height y. */
function rivets(n, r, y, size = 0.014) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    parts.push(new THREE.SphereGeometry(size, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(-Math.PI / 2).rotateY(-a).translate(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  return mergeGeometries(parts);
}

/** Merge a group's meshes per material (keeps named children like 'head' as they are). */
export function mergeByMaterial(parent) {
  parent.updateMatrixWorld(true);
  const groups = new Map();
  for (const c of [...parent.children]) {
    if (!c.isMesh || c.name) continue;
    if (!groups.has(c.material)) groups.set(c.material, []);
    groups.get(c.material).push(c);
  }
  for (const [mat, list] of groups) {
    if (list.length < 2) continue;
    const geos = list.map((m) => {
      let g = m.geometry.clone().applyMatrix4(m.matrix);
      g = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      return g;
    });
    const merged = new THREE.Mesh(mergeGeometries(geos), mat);
    merged.castShadow = merged.receiveShadow = true;
    for (const m of list) parent.remove(m);
    parent.add(merged);
  }
}

// ------------------------------------------------------------------ towers
/**
 * A tower: a carved stone plinth that gains a course (and trim) with each level, and a head that
 * turns to aim. Returns a Group with userData {head, kind, level, muzzle}. Each kind and level is
 * built once, merged per material, then cloned (clones share geometry and materials).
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
  // footing: a bevelled octagon on a flagstone pad
  g.add(mesh(lathe([[0, 0], [0.47, 0], [0.48, 0.02], [0.48, 0.05], [0.46, 0.06], [0, 0.06]], 8, Math.PI / 8), m.stoneDark));
  g.add(mesh(lathe([[0, 0.06], [0.43, 0.06], [0.44, 0.08], [0.44, 0.17], [0.4, 0.2], [0, 0.2]], 8, Math.PI / 8), m.stone));
  let top = 0.2;
  for (let i = 0; i <= level; i++) {
    const r = 0.37 - i * 0.025, h = 0.16;
    g.add(mesh(lathe([[0, 0], [r - 0.01, 0], [r + 0.012, 0.015], [r + 0.012, h - 0.025], [r - 0.012, h], [0, h]], 8, Math.PI / 8), m.stone, 0, top));
    g.add(mesh(new THREE.TorusGeometry(r + 0.016, 0.016, 8, 8).rotateX(Math.PI / 2).rotateY(Math.PI / 8), i === 2 ? m.gold : m.iron, 0, top + 0.012));
    g.add(mesh(rivets(16, r + 0.03, top + 0.012, 0.011), i === 2 ? m.gold : m.steel));
    top += h;
  }
  // glowing runes set into the top course, brighter with each level
  const rr = 0.338 - level * 0.025;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const rune = mesh(box(0.035, 0.07, 0.012, 0.005), accent(c, 1.6 + level * 0.6), Math.cos(a) * (rr + 0.04), top - 0.08, Math.sin(a) * (rr + 0.04));
    rune.rotation.y = -a + Math.PI / 2;
    g.add(rune);
  }
  if (level >= 1) {
    // corner buttresses with spikes
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2, r = 0.42;
      const b = mesh(box(0.09, 0.2 + level * 0.08, 0.09, 0.02), m.stoneDark, Math.cos(a) * r, 0.2 + (0.1 + level * 0.04), Math.sin(a) * r);
      b.rotation.y = -a;
      g.add(b);
      g.add(mesh(new THREE.ConeGeometry(0.03, 0.14 + level * 0.04, 8), level === 2 ? m.gold : m.steel, Math.cos(a) * r, 0.4 + level * 0.1 + 0.07, Math.sin(a) * r));
    }
  }
  if (level >= 2) {
    // banners in the tower's colour hanging from the top course
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const flag = mesh(new THREE.PlaneGeometry(0.12, 0.22, 1, 3), accent(c, 0.6), Math.cos(a) * 0.37, top - 0.16, Math.sin(a) * 0.37);
      flag.material = m.cloth.clone(); flag.material.color.set(c).multiplyScalar(0.6);
      flag.rotation.y = -a + Math.PI / 2;
      g.add(flag);
    }
  }
  // the turntable the head sits on
  g.add(mesh(lathe([[0, 0], [0.31, 0], [0.315, 0.015], [0.31, 0.045], [0.27, 0.065], [0, 0.065]], 40), m.iron, 0, top));
  g.add(mesh(rivets(12, 0.29, top + 0.05, 0.012), m.steel));
  top += 0.065;

  const head = new THREE.Group();
  head.name = 'head';
  head.position.y = top;
  g.add(head);
  const s = 1 + level * 0.12;
  let muzzle = [0, 0.2, 0.5];
  if (kind === 'pulse') {
    // a rounded gun housing on a yoke with 1-3 barrels and a glowing sight
    for (const x of [-0.17, 0.17]) {
      head.add(mesh(box(0.08, 0.22, 0.22, 0.03), m.iron, x, 0.11, 0));
      head.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 20).rotateZ(Math.PI / 2), m.steel, x * 1.25, 0.18, 0));
    }
    head.add(mesh(new THREE.SphereGeometry(0.19, 40, 24).scale(1, 0.8, 1.15), m.paint, 0, 0.18, 0));
    head.add(mesh(new THREE.TorusGeometry(0.19, 0.014, 8, 48).rotateX(Math.PI / 2).scale(1, 1, 1.15), accent(c, 2.4), 0, 0.18, 0));
    head.add(mesh(new THREE.SphereGeometry(0.2, 40, 12, 0, Math.PI * 2, 0, 0.5).scale(1, 0.8, 1.15), m.iron, 0, 0.19, 0));
    head.add(mesh(box(0.09, 0.055, 0.12, 0.018), m.iron, 0, 0.34, 0.0));
    head.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.02, 16).rotateX(Math.PI / 2), accent(c, 4), 0, 0.34, 0.065));
    const n = level === 2 ? 3 : level === 1 ? 2 : 1;
    for (let i = 0; i < n; i++) head.add(mesh(barrelGeo(0.38, 0.032), m.steel, (i - (n - 1) / 2) * 0.09, 0.16, 0.1));
    muzzle = [0, 0.16, 0.5];
  } else if (kind === 'arc') {
    // a tesla coil: porcelain insulators, a copper winding and a charged orb in a steel cage
    head.add(mesh(lathe([[0, 0], [0.19, 0], [0.2, 0.02], [0.19, 0.06], [0.12, 0.1], [0, 0.1]], 32), m.iron));
    for (let i = 0; i < 3; i++) head.add(mesh(lathe([[0, 0], [0.1, 0], [0.135, 0.022], [0.13, 0.03], [0.095, 0.05], [0.07, 0.06], [0, 0.06]], 32), m.porcelain, 0, 0.1 + i * 0.06));
    head.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.3 + level * 0.08, 24), m.iron, 0, 0.42 + level * 0.04));
    const turns = 7 + level * 2;
    const coil = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: turns * 12 + 1 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * 0.08, 0.3 + (i / 12) * 0.04, Math.sin(a) * 0.08);
    })), turns * 24, 0.014, 8, false);
    head.add(mesh(coil, m.copper));
    const top2 = 0.62 + level * 0.12;
    head.add(mesh(new THREE.TorusGeometry(0.16, 0.024, 12, 48).rotateX(Math.PI / 2), m.steel, 0, top2));
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const p = mesh(new THREE.CylinderGeometry(0.01, 0.014, 0.24, 10), m.steel, Math.cos(a) * 0.13, top2 + 0.1, Math.sin(a) * 0.13);
      p.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
      head.add(p);
      head.add(mesh(new THREE.SphereGeometry(0.02, 12, 8), m.copper, Math.cos(a) * 0.09, top2 + 0.21, Math.sin(a) * 0.09));
    }
    head.add(mesh(new THREE.IcosahedronGeometry(0.1 + level * 0.015, 3), accent(c, 4), 0, top2 + 0.14));
    head.userData.spin = true;
    muzzle = [0, top2 + 0.14, 0];
  } else if (kind === 'frost') {
    // a carved stone bowl holding a cluster of ice crystals, with shards orbiting it
    head.add(mesh(lathe([[0, 0], [0.15, 0], [0.24, 0.1], [0.28, 0.15], [0.27, 0.17], [0.22, 0.175], [0, 0.12]], 8, Math.PI / 8), m.carved));
    head.add(mesh(new THREE.TorusGeometry(0.275, 0.012, 6, 8).rotateX(Math.PI / 2).rotateY(Math.PI / 8), m.steel, 0, 0.16));
    const prism = (h, r) => mergeGeometries([new THREE.CylinderGeometry(r, r * 0.85, h, 6).translate(0, h / 2, 0), new THREE.ConeGeometry(r, r * 1.8, 6).translate(0, h + r * 0.9, 0)].map((x) => x.toNonIndexed()));
    const shards = [[0, 0, 0.5 + level * 0.12, 0.085, 0, 0], [0.09, 0.03, 0.32, 0.06, 0.35, 0.3], [-0.08, 0.05, 0.36, 0.06, -0.3, 0.4], [0.02, -0.09, 0.28, 0.05, 0.1, -0.4]];
    if (level >= 1) shards.push([-0.06, -0.07, 0.22, 0.045, -0.4, -0.3]);
    if (level >= 2) shards.push([0.1, -0.05, 0.24, 0.045, 0.45, -0.2], [-0.1, 0.0, 0.2, 0.04, -0.5, 0.1]);
    for (const [x, z, h, r, rx, rz] of shards) {
      const p = mesh(prism(h, r), m.ice, x, 0.12, z);
      p.rotation.set(rx, 0, rz);
      head.add(p);
    }
    for (let i = 0; i <= level; i++) {
      const o = mesh(new THREE.OctahedronGeometry(0.045, 0).scale(1, 1.8, 1), accent(c, 2.4), 0, 0, 0);
      o.userData.tilt = i;
      o.name = `shard${i}`;
      head.add(o);
    }
    head.userData.spin = true;
    muzzle = [0, 0.5, 0];
  } else if (kind === 'mortar') {
    // a squat bronze mortar on a planked carriage, banded in iron, its mouth glowing hot
    head.add(mesh(box(0.44, 0.1, 0.38, 0.03), m.wood, 0, 0.05, 0));
    for (const x of [-0.16, 0.16]) {
      head.add(mesh(box(0.06, 0.18, 0.32, 0.02), m.wood, x, 0.17, 0));
      head.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.08, 16).rotateZ(Math.PI / 2), m.iron, x, 0.2, 0));
    }
    for (const z of [-0.15, 0.15]) head.add(mesh(box(0.46, 0.025, 0.03, 0.008), m.iron, 0, 0.1, z));
    const tube = new THREE.Group();
    tube.position.set(0, 0.2, 0);
    tube.rotation.x = -Math.PI / 4;
    tube.add(mesh(lathe([[0, -0.09], [0.12, -0.09], [0.16, -0.02], [0.165, 0.04], [0.15, 0.13], [0.125, 0.25], [0.145, 0.29], [0.15, 0.34], [0.11, 0.34], [0.1, 0.25]], 40), m.bronze));
    tube.add(mesh(new THREE.TorusGeometry(0.158, 0.018, 10, 40).rotateX(Math.PI / 2), m.iron, 0, 0.07));
    tube.add(mesh(new THREE.TorusGeometry(0.135, 0.018, 10, 40).rotateX(Math.PI / 2), m.iron, 0, 0.2));
    tube.add(mesh(new THREE.CircleGeometry(0.1, 24).rotateX(-Math.PI / 2), accent(c, 3), 0, 0.3));
    tube.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 16).rotateZ(Math.PI / 2), m.iron, 0, 0, 0));
    tube.updateMatrixWorld(true);
    for (const o of [...tube.children]) { o.applyMatrix4(tube.matrix); head.add(o); }
    if (level >= 1) head.add(mesh(box(0.1, 0.08, 0.1, 0.02), m.iron, 0.15, 0.28, -0.13));
    if (level >= 2) for (let i = 0; i < 3; i++) head.add(mesh(new THREE.SphereGeometry(0.045, 16, 12), m.iron, -0.12 + i * 0.1, 0.145, -0.21));
    muzzle = [0, 0.43, 0.24];
  } else if (kind === 'lance') {
    // a tall steel mast carrying a focusing lens in a finned housing
    head.add(mesh(lathe([[0, 0], [0.13, 0], [0.135, 0.02], [0.09, 0.08], [0.06, 0.4], [0.08, 0.44], [0, 0.44]], 32), m.steel));
    head.add(mesh(box(0.17, 0.17, 0.52, 0.05), m.paint, 0, 0.52, 0.06));
    for (const x of [-0.115, 0.115]) head.add(mesh(box(0.025, 0.22, 0.32, 0.01), m.iron, x, 0.52, 0));
    head.add(mesh(box(0.04, 0.03, 0.46, 0.01), accent(c, 2.6), 0, 0.62, 0.06));
    head.add(mesh(lathe([[0.06, 0], [0.105, 0], [0.105, 0.06], [0.075, 0.085]], 32).rotateX(Math.PI / 2), m.steel, 0, 0.52, 0.31));
    head.add(mesh(new THREE.SphereGeometry(0.062, 24, 16), accent(c, 4), 0, 0.52, 0.345));
    head.add(mesh(new THREE.TorusGeometry(0.09, 0.008, 6, 32), m.gold, 0, 0.52, 0.37));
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
 * Each enemy kind is instanced in parts: `body` (armour, tinted per instance), `glow` (eyes and
 * cores) and `limb` (one leg or wing, pivoting at its origin) placed at each of `limbs`
 * ([x, y, z, phase, side]) and swung by the world: legs walk (swing about x), wings flap
 * (about z). y: height of the body's centre; size: scale for effects and bars.
 */
const clean = (g) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); return g; };
const merge = (geos) => mergeGeometries(geos.map(clean));
/** A jointed leg hanging from the origin: thigh, knee and a foot, length len. */
function legGeo(len, r, bend = 0.5) {
  const thigh = new THREE.CapsuleGeometry(r, len * 0.45, 4, 10).translate(0, -len * 0.25, 0).rotateX(-bend * 0.5);
  const kx = 0, ky = -Math.cos(bend * 0.5) * len * 0.5, kz = Math.sin(bend * 0.5) * len * 0.5;
  const shin = new THREE.CapsuleGeometry(r * 0.8, len * 0.42, 4, 10).translate(0, -len * 0.22, 0).rotateX(bend * 0.6).translate(kx, ky, kz);
  const knee = new THREE.SphereGeometry(r * 1.15, 12, 8).translate(kx, ky, kz);
  const foot = new THREE.SphereGeometry(r * 1.2, 12, 8).scale(1, 0.5, 1.5).translate(0, -len * 0.92, kz * 0.4 + r);
  return merge([thigh, shin, knee, foot]);
}
/** An insect wing: a thin rounded blade pivoting at its root, spanning +x. */
function wingGeo(len, w) {
  const s = new THREE.Shape();
  s.moveTo(0, -w * 0.15); s.quadraticCurveTo(len * 0.5, -w * 0.7, len, -w * 0.1); s.quadraticCurveTo(len * 0.6, w * 0.45, 0, w * 0.15);
  return new THREE.ShapeGeometry(s, 12).rotateX(Math.PI / 2);
}

export const ENEMY_LOOK = {
  crawler: {
    color: '#7dff5c', y: 0.2, size: 1, gait: 1,
    body: () => merge([
      new THREE.SphereGeometry(0.26, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.72, 1.25),
      new THREE.CylinderGeometry(0.262, 0.23, 0.07, 32).scale(1, 1, 1.25).translate(0, -0.035, 0),
      bevelBox(0.05, 0.05, 0.5, 0.02).translate(0, 0.18, -0.02),
      ...[-1, 1].map((sx) => new THREE.SphereGeometry(0.16, 20, 12, 0, Math.PI, 0, Math.PI / 2).scale(0.9, 0.55, 1.3).rotateZ(sx * 0.4).translate(sx * 0.1, 0.06, -0.06)),
      new THREE.SphereGeometry(0.12, 20, 14).scale(1.1, 0.8, 1).translate(0, 0, 0.3),
      ...[-1, 1].map((sx) => new THREE.ConeGeometry(0.02, 0.14, 8).rotateX(Math.PI / 2).rotateY(-sx * 0.5).translate(sx * 0.06, -0.03, 0.42)),
    ]),
    glow: () => merge([new THREE.SphereGeometry(0.03, 12, 8).translate(-0.06, 0.04, 0.4), new THREE.SphereGeometry(0.03, 12, 8).translate(0.06, 0.04, 0.4), new THREE.BoxGeometry(0.02, 0.012, 0.42).translate(0, 0.207, -0.02)]),
    limb: () => legGeo(0.24, 0.022, 0.9).rotateZ(0),
    limbs: [[-0.2, -0.03, 0.14, 0, -1], [0.2, -0.03, 0.14, 1, 1], [-0.22, -0.03, 0, 1, -1], [0.22, -0.03, 0, 0, 1], [-0.2, -0.03, -0.14, 0, -1], [0.2, -0.03, -0.14, 1, 1]],
    swing: 0.55, splay: 0.75,
  },
  runner: {
    color: '#ffe14d', y: 0.3, size: 0.9, gait: 1.6,
    body: () => merge([
      new THREE.CapsuleGeometry(0.1, 0.24, 6, 16).rotateX(Math.PI / 2).rotateX(-0.2),
      new THREE.ConeGeometry(0.085, 0.22, 16).rotateX(Math.PI / 2).translate(0, 0.07, 0.27),
      new THREE.SphereGeometry(0.075, 16, 12).translate(0, 0.07, 0.17),
      new THREE.ConeGeometry(0.045, 0.3, 10).rotateX(-Math.PI / 2.3).translate(0, 0.04, -0.3),
      ...[0, 1, 2].map((i) => new THREE.ConeGeometry(0.02, 0.08, 6).rotateX(-0.6).translate(0, 0.11 - i * 0.01, 0.05 - i * 0.08)),
    ]),
    glow: () => merge([new THREE.BoxGeometry(0.15, 0.025, 0.03).translate(0, 0.1, 0.3), new THREE.BoxGeometry(0.02, 0.02, 0.22).translate(0, 0.115, -0.02)]),
    limb: () => legGeo(0.3, 0.028, 1.1),
    limbs: [[-0.08, -0.02, -0.02, 0, -1], [0.08, -0.02, -0.02, 1, 1]],
    swing: 0.9, splay: 0.05,
  },
  swarm: {
    color: '#ff6bd6', y: 0.32, size: 0.6, gait: 3, flying: true,
    body: () => merge([
      new THREE.OctahedronGeometry(0.11, 1).scale(0.9, 0.8, 1.3),
      new THREE.SphereGeometry(0.07, 16, 12).scale(1, 1, 1.5).translate(0, -0.01, -0.15),
      new THREE.ConeGeometry(0.02, 0.08, 8).rotateX(-Math.PI / 2).translate(0, -0.02, -0.27),
    ]),
    glow: () => merge([new THREE.SphereGeometry(0.05, 14, 10).translate(0, 0, 0.09), new THREE.TorusGeometry(0.06, 0.008, 6, 20).translate(0, -0.01, -0.15)]),
    limb: () => wingGeo(0.2, 0.12),
    limbs: [[-0.05, 0.06, 0, 0, -1], [0.05, 0.06, 0, 0, 1]],
    swing: 0.9, splay: 0, wings: true,
  },
  brute: {
    color: '#ff5a3d', y: 0.42, size: 1.4, gait: 0.7,
    body: () => merge([
      box(0.42, 0.38, 0.32, 0.08), box(0.48, 0.12, 0.3, 0.05).translate(0, 0.2, 0),
      ...[-1, 1].map((sx) => new THREE.SphereGeometry(0.13, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.2, 0.9, 1.1).translate(sx * 0.27, 0.2, 0)),
      box(0.18, 0.14, 0.16, 0.05).translate(0, 0.3, 0.08),
      ...[-1, 1].map((sx) => new THREE.ConeGeometry(0.03, 0.1, 8).translate(sx * 0.3, 0.3, 0)),
      box(0.3, 0.1, 0.26, 0.04).translate(0, -0.2, 0),
    ]),
    glow: () => merge([new THREE.CylinderGeometry(0.07, 0.07, 0.03, 24).rotateX(Math.PI / 2).translate(0, 0.02, 0.165), new THREE.BoxGeometry(0.12, 0.025, 0.02).translate(0, 0.31, 0.165)]),
    limb: () => merge([box(0.13, 0.26, 0.14, 0.04).translate(0, -0.13, 0), box(0.15, 0.08, 0.2, 0.03).translate(0, -0.28, 0.03)]),
    limbs: [[-0.11, -0.22, 0, 0, -1], [0.11, -0.22, 0, 1, 1], [-0.31, 0.12, 0.02, 1, -1], [0.31, 0.12, 0.02, 0, 1]],
    swing: 0.45, splay: 0.05,
  },
  warden: {
    color: '#7fb2ff', y: 0.34, size: 1.1, gait: 0.9,
    body: () => merge([
      box(0.28, 0.4, 0.24, 0.07), new THREE.SphereGeometry(0.1, 20, 14).translate(0, 0.28, 0),
      new THREE.SphereGeometry(0.11, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2.2).translate(0, 0.29, 0),
      box(0.44, 0.52, 0.05, 0.025).translate(0, 0.02, 0.2),
      box(0.08, 0.4, 0.02, 0.01).translate(0, 0.02, 0.23),
    ]),
    glow: () => merge([new THREE.OctahedronGeometry(0.07, 0).scale(1, 1.4, 0.4).translate(0, 0.04, 0.245), new THREE.BoxGeometry(0.1, 0.02, 0.02).translate(0, 0.3, 0.095)]),
    limb: () => legGeo(0.22, 0.035, 0.4),
    limbs: [[-0.08, -0.18, 0, 0, -1], [0.08, -0.18, 0, 1, 1]],
    swing: 0.5, splay: 0.05,
  },
  wisp: {
    color: '#3dffe0', y: 1.05, size: 0.8, flying: true, gait: 1,
    body: () => merge([new THREE.TorusGeometry(0.2, 0.016, 8, 48), new THREE.TorusGeometry(0.2, 0.016, 8, 48).rotateY(Math.PI / 2), new THREE.TorusGeometry(0.2, 0.016, 8, 48).rotateX(Math.PI / 2), new THREE.ConeGeometry(0.05, 0.14, 12).rotateX(Math.PI).translate(0, -0.25, 0)]),
    glow: () => new THREE.IcosahedronGeometry(0.13, 3),
    limbs: [],
  },
  titan: {
    color: '#c44dff', y: 0.75, size: 2.2, gait: 0.5,
    body: () => merge([
      new THREE.DodecahedronGeometry(0.46, 1).scale(1, 0.95, 0.9),
      ...[-1, 1].map((sx) => new THREE.SphereGeometry(0.22, 20, 12).scale(1.3, 0.8, 1).translate(sx * 0.46, 0.24, 0)),
      ...[[-0.45, 0.42], [0.45, 0.42], [-0.2, 0.52], [0.2, 0.52], [0, 0.5]].map(([x, y]) => new THREE.ConeGeometry(0.06, 0.26, 10).translate(x, y, -0.05)),
      box(0.36, 0.16, 0.36, 0.05).translate(0, -0.42, 0),
    ]),
    glow: () => merge([new THREE.IcosahedronGeometry(0.12, 2).translate(0, 0.02, 0.4), new THREE.BoxGeometry(0.06, 0.03, 0.03).translate(-0.1, 0.22, 0.41), new THREE.BoxGeometry(0.06, 0.03, 0.03).translate(0.1, 0.22, 0.41)]),
    limb: () => merge([box(0.22, 0.34, 0.24, 0.06).translate(0, -0.17, 0), box(0.26, 0.1, 0.3, 0.04).translate(0, -0.36, 0.03)]),
    limbs: [[-0.22, -0.4, 0, 0, -1], [0.22, -0.4, 0, 1, 1], [-0.58, 0.18, 0.02, 1, -1], [0.58, 0.18, 0.02, 0, 1]],
    swing: 0.35, splay: 0.05,
  },
};

// ------------------------------------------------------------------ gate and core
/** The enemy gate: a carved stone archway with a swirling portal (userData.disc). */
export function makeGate(color) {
  const m = mats();
  const g = new THREE.Group();
  for (const x of [-0.48, 0.48]) {
    g.add(mesh(box(0.26, 0.12, 0.34, 0.03), m.stoneDark, x, 0.06, 0));
    g.add(mesh(box(0.18, 0.72, 0.24, 0.03), m.stone, x, 0.48, 0));
    g.add(mesh(box(0.22, 0.06, 0.28, 0.02), m.stoneDark, x, 0.85, 0));
    g.add(mesh(new THREE.TorusGeometry(0.1, 0.012, 6, 24).rotateX(Math.PI / 2), m.iron, x, 0.3, 0));
  }
  // arch of wedge stones
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = Math.PI * (i + 0.5) / n;
    const st = mesh(box(0.16, 0.2, 0.26, 0.025), i === Math.floor(n / 2) ? m.stoneDark : m.stone, Math.cos(a) * 0.48, 0.86 + Math.sin(a) * 0.48, 0);
    st.rotation.z = a - Math.PI / 2;
    g.add(st);
  }
  g.add(mesh(box(0.1, 0.12, 0.27, 0.02), accent(color, 2.6), 0, 1.36, 0));
  for (const x of [-0.48, 0.48]) g.add(mesh(new THREE.OctahedronGeometry(0.05, 0), accent(color, 2.5), x, 0.98, 0.14));
  mergeByMaterial(g);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.4, 48).scale(1, 1.35, 1), portalMaterial(color));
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
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){
        vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = atan(p.y, p.x);
        float sw = n(vec2(a * 3.0 + r * 6.0 - uTime * 2.5, r * 4.0 - uTime)) * 0.6 + n(vec2(a * 6.0 - uTime * 3.0, r * 9.0)) * 0.4;
        float core = smoothstep(1.0, 0.0, r);
        float rim = smoothstep(0.72, 0.97, r) * smoothstep(1.0, 0.96, r);
        vec3 c = uColor * (core * (0.25 + sw * 0.8) * (1.0 + uPulse * 1.5) + rim * 2.5) + vec3(1.0) * pow(core, 4.0) * 0.6;
        gl_FragColor = vec4(c, (core * 0.85 + rim) * smoothstep(1.0, 0.95, r)); }`,
  });
}

/** The core: a crystal floating over a stepped stone altar, circled by rings. */
export function makeCore(color) {
  const m = mats();
  const g = new THREE.Group();
  g.add(mesh(lathe([[0, 0], [0.64, 0], [0.65, 0.02], [0.64, 0.1], [0.53, 0.12], [0.52, 0.22], [0.43, 0.24], [0.42, 0.34], [0, 0.34]], 8, Math.PI / 8), m.stone));
  g.add(mesh(rivets(16, 0.54, 0.17, 0.014), m.gold));
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const p = mesh(box(0.13, 0.52, 0.13, 0.03), m.stoneDark, Math.cos(a) * 0.52, 0.26, Math.sin(a) * 0.52);
    p.rotation.y = -a;
    g.add(p);
    g.add(mesh(box(0.17, 0.05, 0.17, 0.015), m.stone, Math.cos(a) * 0.52, 0.53, Math.sin(a) * 0.52));
    g.add(mesh(new THREE.OctahedronGeometry(0.06, 0), accent(color, 2.5), Math.cos(a) * 0.52, 0.62, Math.sin(a) * 0.52));
  }
  mergeByMaterial(g);
  const crystal = new THREE.Mesh(
    mergeGeometries([new THREE.OctahedronGeometry(0.34, 0).scale(1, 1.6, 1), ...[0, 1, 2].map((i) => new THREE.OctahedronGeometry(0.12, 0).scale(1, 1.8, 1).translate(Math.cos(i * 2.1) * 0.26, -0.25, Math.sin(i * 2.1) * 0.26))]),
    new THREE.MeshPhysicalMaterial({ color, emissive: col(color), emissiveIntensity: 1.2, roughness: 0.05, metalness: 0, clearcoat: 1, flatShading: true, iridescence: 0.6 }),
  );
  crystal.position.y = 1.05;
  crystal.castShadow = true;
  const r1 = mesh(new THREE.TorusGeometry(0.58, 0.028, 12, 96), m.gold, 0, 1.05, 0);
  const r2 = mesh(new THREE.TorusGeometry(0.7, 0.016, 8, 96), accent(color, 2), 0, 1.05, 0);
  g.add(crystal, r1, r2);
  g.userData = { crystal, r1, r2 };
  return g;
}
