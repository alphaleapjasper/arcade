// The Lamp Terrace: a ruined temple court on a mountain ledge. Metres, y up. The great lamp stands at
// the origin, the temple to the north (-z), and the gate the Hush comes through to the south (+z).
import * as THREE from 'three/webgpu';
import { parts, materialsReady } from '../realm/assets.js';
import { at, fbm, many, noise2, rng, smooth } from '../realm/place.js';
import { COLUMNS, LANTERNS, PLINTHS } from './rules.js';
import { bronze, foliage, ground, scanned, stone, tiles, timber } from '../realm/materials.js';

export const COURT = 23;             // radius of the paved court (the arena)
export const GATE_Z = 30;
const TAU = Math.PI * 2;

/** Height of the ground under a point. */
export function groundHeight(x, z) {
  const r = Math.hypot(x, z), path = 1 - smooth(4.5, 9, Math.abs(x)), south = path * smooth(8, 20, z);
  const bank = smooth(COURT + 1, COURT + 15, r) * (2.6 + fbm(x * 0.09 + 3, z * 0.09, 4) * 4.2);
  const rough = fbm(x * 0.55, z * 0.55, 3) * 0.11 * smooth(6, COURT, r) + fbm(x * 0.2 + 40, z * 0.2, 3) * 0.9 * smooth(COURT + 1, COURT + 6, r);
  const north = smooth(-24, -30, z) * (1 - smooth(9, 14, Math.abs(x)));
  let h = -0.07 + (bank + rough) * (1 - south) * (1 - north);
  h -= south * smooth(GATE_Z + 4, GATE_Z + 26, z) * 7;                       // the road drops away past the gate
  h -= smooth(48, 86, r) * (46 + fbm(x * 0.03, z * 0.03, 3) * 18);           // and the ledge ends in cliffs
  return h;
}

function terrain() {
  const rings = 120, seg = 200, pos = [], idx = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings, r = 30 * t + 95 * t ** 3.2;
    for (let j = 0; j < seg; j++) { const a = (j / seg) * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r; pos.push(x, groundHeight(x, z), z); }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
    const a = i * seg + j, b = i * seg + ((j + 1) % seg), c = a + seg, d = b + seg;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const near = (x, z, list, d) => list.some(([a, b]) => Math.hypot(a - x, b - z) < d);

/** Paving: broken courses of stone, thinning out toward the edge and along the road to the gate. */
function pave(rnd) {
  const lists = Array.from({ length: 8 }, () => []);
  const wide = [0, 1, 2, 5], W = [1.18, 0.88, 1.48, 1.18, 0.88, 1.78];
  for (let row = -28; row <= 48; row++) {
    const z = row * 0.93;
    let x = -26 - rnd() * 1.2;
    while (x < 26) {
      const k = wide[Math.floor(rnd() * wide.length)], w = W[k] + 0.04, cx = x + w / 2;
      x += w;
      const r = Math.hypot(cx, z), road = Math.abs(cx) < 3.4 + noise2(z * 0.4, 7) * 0.9 && z > 0;
      const court = r < COURT - 0.4 + fbm(cx * 0.2, z * 0.2, 2) * 2.2;
      if ((!court && !road) || r < 2.6) continue;
      const lost = smooth(0.12, 0.42, fbm(cx * 0.17 + 9, z * 0.17 + 4, 3)) * 0.92 + 0.02 + smooth(COURT - 5, COURT, r) * (road ? 0.05 : 0.35);
      if (rnd() < lost) continue;
      const sink = fbm(cx * 0.3, z * 0.3, 2) * 0.035;
      const y = z > COURT ? groundHeight(cx, z) + 0.07 : 0;
      lists[k].push(at(cx, y + sink + (rnd() - 0.5) * 0.022, z, [(rnd() - 0.5) * 0.03, (rnd() < 0.5 ? Math.PI : 0) + (rnd() - 0.5) * 0.02, (rnd() - 0.5) * 0.03], [1, 1, 1]));
    }
  }
  return lists;
}

/** @returns {Promise<{group: THREE.Group, lamps: number[][], solids: {x: number, z: number, r: number}[]}>} */
export async function buildTerrace({ tier = 2, seed = 5 } = {}) {
  const rnd = rng(seed), group = new THREE.Group(), many_ = (g, m, l, o) => many(group, g, m, l, o);
  const names = ['slabs', 'blocks', 'column', 'steps', 'balustrade', 'lantern', 'plinth', 'brazier', 'gate', 'hall', 'roof', 'timber', 'spires'];
  const props = ['rock_moss_set_01', 'rock_moss_set_02', 'namaqualand_cliff_02', 'coastal_cliff_04', 'fern_02', 'shrub_04', 'weed_plant_02',
    'dead_tree_trunk_02', 'tree_stump_01', 'pine_roots', 'dry_branches_medium_01', 'grass_medium_02', 'island_tree_02', 'fir_sapling_medium', 'fir_far'];
  const A = Object.fromEntries(await Promise.all([...names.map(async (n) => [n, await parts(`arch/${n}.glb`)]), ...props.map(async (n) => [n, await parts(`props/${n}.glb`)])]));
  const one = (set, name) => A[set][name][0].geometry;
  const solids = [{ x: 0, z: 0, r: 3.1 }];

  const paving = stone({ instanced: true, mossy: 0.42, size: 1.9, damp: 0.9, tint: [0.36, 0.35, 0.335] });
  const block = stone({ instanced: true, mossy: 0.62, tint: [0.38, 0.365, 0.34] });
  const carved = stone({ instanced: true, mossy: 0.5, tint: [0.43, 0.415, 0.385] });
  const big = stone({ mossy: 0.55, size: 2.4, tint: [0.39, 0.375, 0.35] });
  const wood = timber({}), wornWood = timber({ lacquer: 0.05 }), roofTiles = tiles(), metal = bronze({});

  const land = new THREE.Mesh(terrain(), ground());
  land.receiveShadow = true;
  group.add(land);
  pave(rnd).forEach((l, i) => many_(one('slabs', `slab${i}`), paving, l));

  // the great lamp
  for (const [n, m] of [['altar', big], ['bowl', metal]]) many_(one('brazier', n), m, [at(0, 0, 0)]);
  many_(one('plinth', 'plinth'), carved, PLINTHS.map(([x, z]) => at(x, -0.02, z, rnd() * TAU)));
  PLINTHS.forEach(([x, z]) => solids.push({ x, z, r: 1.25 }));

  // a ring of columns, some whole, some snapped, some lying where they fell
  const whole = [], broken = [], drums = [];
  for (const [x, z] of COLUMNS) {
    const k = rnd();
    if (k < 0.5) whole.push(at(x, -0.04, z, [(rnd() - 0.5) * 0.03, rnd() * TAU, (rnd() - 0.5) * 0.05], 1.16));
    else broken.push(at(x, -0.04, z, rnd() * TAU, 1.16));
    if (k > 0.72) drums.push(at(x * 0.86 + rnd(), 0.36, z * 0.9 + rnd() * 2, [Math.PI / 2 + 0.03, rnd() * TAU, 0], 0.98));
    solids.push({ x, z, r: 0.62 });
  }
  many_(one('column', 'column'), carved, whole); many_(one('column', 'columnBroken'), carved, broken.concat(drums));

  // balustrade along the drop, with gaps where the wall gave way
  const posts = [], rails = [];
  for (let i = 0; i < 74; i++) {
    const a = i / 74 * TAU, x = Math.sin(a) * COURT, z = Math.cos(a) * COURT;
    if (Math.abs(x) < 5.2 || noise2(i * 0.31, 3) < 0.4) continue;
    const y = groundHeight(x, z);
    posts.push(at(x, y, z, a));
    if (rnd() < 0.82) { const b = (i + 0.5) / 74 * TAU; rails.push(at(Math.sin(b) * COURT, y - 0.02, Math.cos(b) * COURT, [(rnd() < 0.12 ? 0.5 : 0), b, (rnd() - 0.5) * 0.05])); }
  }
  many_(one('balustrade', 'post'), carved, posts); many_(one('balustrade', 'rail'), carved, rails);

  // stairs up to the temple, and down the road beyond the gate
  const steps = [[], [], []];
  for (let i = 0; i < 8; i++) for (let k = -2; k <= 2; k++) steps[Math.floor(rnd() * 3)].push(at(k * 2.41, i * 0.2 - 0.02, -27.6 - i * 0.44, (rnd() - 0.5) * 0.014 + (rnd() < 0.5 ? Math.PI : 0)));
  steps.forEach((l, i) => many_(one('steps', `step${i}`), carved, l));
  many_(one('gate', 'stone'), big, [at(0, -0.1, GATE_Z)]); many_(one('gate', 'crown'), big, [at(0, -0.1, GATE_Z)]);
  solids.push({ x: -3.2, z: GATE_Z, r: 0.9 }, { x: 3.2, z: GATE_Z, r: 0.9 });

  // the temple front, half its roof gone
  const hz = -35.7;
  many_(one('hall', 'base'), big, [at(0, 0, hz)]); many_(one('hall', 'wood'), wood, [at(0, 0, hz)]);
  const bays = [[-6, 0], [-2, 0], [6, 0], [-6, 1], [-2, 1], [2, 1], [6, 1]].map(([x, back]) => at(x, 7.55, hz + 1.4, back ? 0 : Math.PI));
  for (const [n, m] of [['tiles', roofTiles], ['wood', wornWood], ['ridge', big]]) many_(one('roof', n), m, n === 'ridge' ? bays.slice(3) : bays);
  many_(one('timber', 'beam0'), wornWood, [at(2.4, 1.8, hz + 4.4, [0.1, 0.7, 0.42]), at(-19, 0.25, 8, [0, 0.8, 0.04]), at(3.1, 1.7, hz + 2.2, [0, 1.9, 0.2])]);
  many_(one('timber', 'beam1'), wornWood, [at(1.2, 1.75, hz + 3.6, [0, 2.3, 0.1]), at(17, 0.2, -11, [0, 2.1, 0.05])]);

  // stone lanterns by the road and the stairs
  const lamps = [...LANTERNS, [-4.6, 25], [4.6, 25], [-6.8, -24.6], [6.8, -24.6]];
  many_(one('lantern', 'lantern'), carved, lamps.map(([x, z]) => at(x, groundHeight(x, z) - 0.02, z, rnd() * 0.1, 1.05)));
  lamps.forEach(([x, z]) => solids.push({ x, z, r: 0.72 }));

  // rubble from the walls
  const rubble = Array.from({ length: 6 }, () => []);
  for (let i = 0; i < 90; i++) {
    const a = rnd() * TAU, r = COURT - 3.5 + rnd() * 7, x = Math.sin(a) * r, z = Math.cos(a) * r;
    if (Math.abs(x) < 5.5 || near(x, z, lamps, 1.2)) continue;
    const s = 0.4 + rnd() * 0.75;
    rubble[Math.floor(rnd() * 6)].push(at(x, groundHeight(x, z) - 0.1 * s + (r > COURT - 1 ? 0 : 0.03), z, [(rnd() - 0.5) * 0.7, rnd() * TAU, (rnd() - 0.5) * 0.7], s));
  }
  rubble.forEach((l, i) => many_(one('blocks', `block${i}`), block, l));

  nature(A, many_, rnd, tier);
  await materialsReady();
  return { group, lamps, solids };
}

/** Rock, trees, undergrowth, and the mountains beyond. */
function nature(A, put, rnd, tier) {
  const dense = [0.35, 0.65, 1][tier];
  const spot = (r0, r1, ok) => { for (let i = 0; i < 30; i++) { const a = rnd() * TAU, r = r0 + (r1 - r0) * rnd(), x = Math.sin(a) * r, z = Math.cos(a) * r; if (!ok || ok(x, z)) return [x, z]; } return null; };
  const offRoad = (x, z) => !(Math.abs(x) < 6.5 && z > 0) && !(z < -23 && Math.abs(x) < 11);
  const clear = (x, z) => offRoad(x, z) && z > -46;

  for (const [set, n, lo, hi] of [['rock_moss_set_01', 74, 0.8, 2.3], ['rock_moss_set_02', 90, 0.5, 1.5]]) {
    const kinds = Object.values(A[set]), lists = kinds.map(() => []);
    for (let i = 0; i < n; i++) {
      const p = spot(COURT + 1.2, 47, clear);
      if (!p) continue;
      const s = lo + (hi - lo) * rnd() ** 1.8;
      lists[Math.floor(rnd() * kinds.length)].push(at(p[0], groundHeight(...p) - 0.32 * s, p[1], [(rnd() - 0.5) * 0.4, rnd() * TAU, (rnd() - 0.5) * 0.4], s));
    }
    const m = scanned(kinds[0][0].material, { mossy: 0.62, tint: [0.62, 0.62, 0.62] });
    kinds.forEach((k, i) => put(k[0].geometry, m, lists[i]));
  }
  // crags that shoulder the court
  const crag = Object.values(A.namaqualand_cliff_02)[0][0], ridge = Object.values(A.coastal_cliff_04)[0][0];
  const cragMat = scanned(crag.material, { mossy: 0.5, tint: [0.42, 0.44, 0.46] });
  put(crag.geometry, cragMat, [
    at(-37, -1.5, -20, 1.25, [1.3, 1.9, 1.5]), at(38, -2, -16, -1.35, [1.4, 2.1, 1.5]), at(-40, -3, 12, 1.7, [1.2, 1.5, 1.4]), at(40, -3, 17, -1.8, [1.2, 1.35, 1.3]),
    at(-19, -1, -51, 0.2, [1.5, 2.6, 1.8]), at(20, -1, -52, -0.25, [1.5, 2.9, 1.8]), at(0, 2, -58, 0, [1.6, 3.6, 2]),
  ]);
  // pillars of rock standing out of the mist, range behind range
  const spireMat = stone({ rough: true, instanced: true, size: 26, mossy: 0.7, damp: 0, tint: [0.3, 0.31, 0.32] }), pillars = [[], [], []];
  for (let i = 0; i < 44; i++) {
    const a = i / 44 * TAU + rnd() * 0.14, near_ = i % 3 === 0, r = near_ ? 95 + rnd() * 50 : 170 + rnd() * 330;
    const toSun = Math.cos(a - 0.45);
    if (toSun > 0.9 && r < 300) continue;                                       // keep a gap where the sun sets
    const s = near_ ? 5 + rnd() * 4 : 9 + rnd() * 13;
    pillars[i % 3 === 0 ? Math.floor(rnd() * 3) : i % 3].push(at(Math.sin(a) * r, -66 - rnd() * 26, Math.cos(a) * r, [(rnd() - 0.5) * 0.1, rnd() * TAU, (rnd() - 0.5) * 0.1], [s * (0.6 + rnd() * 0.5), s * (0.95 + rnd() * 0.8), s * (0.6 + rnd() * 0.5)]));
  }
  pillars.forEach((l, i) => put(A.spires[`spire${i}`][0].geometry, spireMat, l, { cast: false, receive: false }));
  put(ridge.geometry, scanned(ridge.material, { far: true, tint: [0.3, 0.34, 0.33] }), [0, 1, 2, 3, 4, 5].map((i) => { const a = 1.3 + i * 0.86; return at(Math.sin(a) * 330, -95, Math.cos(a) * 330, a + Math.PI, [5, 7, 4]); }), { cast: false, receive: false });

  // firs: a few in full, the rest light
  const firs = (set, n, r0, r1, lo, hi, cast) => {
    const kinds = Object.values(A[set]), lists = kinds.map(() => []);
    for (let i = 0; i < n; i++) {
      const p = spot(r0, r1, (x, z) => clear(x, z) && groundHeight(x, z) > -14);
      if (p) lists[Math.floor(rnd() * kinds.length)].push(at(p[0], groundHeight(...p) - 0.25, p[1], [(rnd() - 0.5) * 0.08, rnd() * TAU, (rnd() - 0.5) * 0.08], lo + (hi - lo) * rnd()));
    }
    kinds.forEach((k, i) => k.forEach((q) => {
      const leafy = q.material.alphaTest > 0 || q.material.transparent || /twig|dead/.test(q.material.name);
      put(q.geometry, foliage(q.material, { tint: leafy ? [0.62, 0.74, 0.6] : [0.6, 0.55, 0.5], sway: 0.012, height: 8, bark: !leafy, cut: 0.35 }), lists[i], { cast });
    }));
  };
  firs('fir_sapling_medium', Math.round(15 * dense), COURT + 5, 36, 0.9, 1.7, true);
  firs('fir_far', Math.round(50 * dense), 33, 44, 1.3, 2.4, tier >= 1);
  firs('fir_far', Math.round(100 * dense), 44, 74, 1.4, 2.8, false);      // beyond the reach of any shadow you can see

  // the old tree that split the court's corner
  for (const q of Object.values(A.island_tree_02).flat()) {
    const leafy = /leaves/.test(q.material.name);
    put(q.geometry, leafy ? foliage(q.material, { tint: [0.95, 0.72, 0.36], sway: 0.03, height: 2.6, cut: 0.4 }) : scanned(q.material, { mossy: 0.35, tint: [0.55, 0.5, 0.46] }),
      [at(-17.5, -0.3, -14.5, 0.9, 4.6), at(27, 1.2, 22, 2.4, 3.8), at(-30, 1.5, 27, 4.1, 3.4)]);
  }
  const single = (set, places, opt) => Object.values(A[set]).forEach((k, i, all) => k.forEach((q) => put(q.geometry, scanned(q.material, opt), places.filter((_, j) => j % all.length === i))));
  single('pine_roots', [at(-16.2, -0.02, -12.4, 0.4, 2.6), at(-19, -0.02, -12.8, 2.2, 2.4), at(-15.6, 0, -16.4, 1.1, 2.2), at(-19.8, 0, -16.6, 3.6, 2.5)], { mossy: 0.3, tint: [0.5, 0.46, 0.42] });
  single('dead_tree_trunk_02', [at(20.5, 0.1, 10.5, 0.6, 1.5), at(-26, 1.1, -3, 1.3, 1.7), at(26, 1.4, -8, 2.4, 1.6)], { mossy: 0.62, tint: [0.6, 0.56, 0.5] });
  single('tree_stump_01', [at(24.8, 0.4, 2, 0, 1.4), at(-25, 0.6, 14, 2, 1.7), at(-9.5, 0.2, 25.5, 1, 1.2)], { mossy: 0.62, tint: [0.6, 0.56, 0.5] });

  const undergrowth = (set, n, r0, r1, lo, hi, opt, cast = false, ok = offRoad) => {
    const kinds = Object.values(A[set]), lists = kinds.map(() => []);
    for (let i = 0; i < n * dense; i++) {
      const p = spot(r0, r1, ok);
      if (p) lists[Math.floor(rnd() * kinds.length)].push(at(p[0], groundHeight(...p) - 0.03, p[1], [(rnd() - 0.5) * 0.3, rnd() * TAU, (rnd() - 0.5) * 0.3], lo + (hi - lo) * rnd()));
    }
    kinds.forEach((k, i) => k.forEach((q) => put(q.geometry, foliage(q.material, opt), lists[i], { cast })));
  };
  // grass and weeds also push up where the paving has gone
  const gaps = (x, z) => Math.hypot(x, z) > 4 && offRoad(x, z) && (Math.hypot(x, z) > COURT - 1 || fbm(x * 0.17 + 9, z * 0.17 + 4, 3) > 0.24);
  undergrowth('fern_02', 330, COURT - 1, 42, 0.9, 1.9, { tint: [0.72, 0.8, 0.6], sway: 0.05, height: 0.4 }, tier >= 2);
  undergrowth('grass_medium_02', 2600, 5, 38, 1.1, 2.3, { tint: [0.9, 0.86, 0.62], sway: 0.16, height: 0.35, cut: 0.3 }, false, gaps);
  undergrowth('weed_plant_02', 420, 6, 34, 1.2, 2.6, { tint: [0.7, 0.75, 0.55], sway: 0.08, height: 0.3 }, false, gaps);
  undergrowth('shrub_04', 90, COURT + 1, 40, 1.4, 2.8, { tint: [0.68, 0.72, 0.5], sway: 0.06, height: 0.5 }, tier >= 2);
  single('dry_branches_medium_01', Array.from({ length: Math.round(60 * dense) }, () => { const [x, z] = spot(8, 36, offRoad) || [30, 0]; return at(x, groundHeight(x, z) + 0.03, z, [(rnd() - 0.5) * 0.15, rnd() * TAU, (rnd() - 0.5) * 0.15], 0.8 + rnd()); }), { mossy: 0, tint: [0.6, 0.56, 0.5] });
}
