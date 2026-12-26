// What stands beside the road: barriers, tyre walls, fences and boards, the pits, the stands and the people in them.
import * as THREE from 'three/webgpu';
import { float, mix, select, sin, smoothstep, texture, time, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { parts } from '../realm/assets.js';
import { picture } from './world.js';

const KINDS = ['garage', 'stand', 'gantry', 'bridge', 'marshal', 'tower', 'screen', 'mast'];
export const signs = { lights: uniform(0), flag: uniform(0) };          // red lights lit on the gantry; 0 green 1 yellow at the posts

/** Fetch the models; call before building the world. */
export async function loadRingside() {
  const [boards, folk, ...models] = await Promise.all([picture('boards.webp', { aniso: 8 }), parts('ringside/people.glb'), ...KINDS.map((k) => parts(`ringside/${k}.glb`))]);
  return { boards, folk, models: Object.fromEntries(KINDS.map((k, i) => [k, models[i]])) };
}

const beam = (h) => [[0.00, 0], [0.03, 0.03], [-0.045, 0.075], [-0.045, 0.115], [0.02, 0.155], [-0.045, 0.195], [-0.045, 0.235], [0.03, 0.28], [0.00, 0.31]].map(([x, y]) => [x, y + h]);

export function furnish(world, kit) {
  const T = world.track, G = world.ground, n = T.n, main = (i) => { const s = i * T.ds; return s > T.lap - 470 || s < 300; }, pitWall = (i) => T.pit[i] > 0.02;
  const steel = G.steel(), post = G.steel([0.30, 0.31, 0.32]), boards = G.boards(kit.boards);
  for (const side of [0, 1]) {
    const keep = side ? (i) => !pitWall(i) : (i) => !main(i), sg = side ? 1 : -1, p = [0, 0], posts = [];
    world.sweep(side, [0.10, 0.45, 0.80].map(beam), steel, { keep });
    for (let i = 0; i < n; i++) { if (!keep(i)) continue; const d = sg * (T.wall[side][i] + 0.10); world.spot(i, d, p); posts.push([p[0], p[1], world.made(i, d) - 0.3, Math.atan2(T.ty[i], T.tx[i])]); }
    world.scatter(new THREE.BoxGeometry(0.06, 1.5, 0.12).translate(0, 0.75, 0), post, posts, { cast: false });
    // catch fence outside the bends and all along the straight
    const bend = (i) => T.gravel[side][i] > 0.1, fenced = side ? (i) => bend(i) || pitWall(i) : (i) => bend(i) || main(i), tall = [];
    world.sweep(side, [[0.45, 0.9], [0.45, 3.1], [0.15, 3.7]], G.mesh(), { keep: fenced, cast: false, layer: 0, order: 3 });
    for (let i = 0; i < n; i += 2) { if (!fenced(i)) continue; const d = sg * (T.wall[side][i] + 0.52); world.spot(i, d, p); tall.push([p[0], p[1], world.made(i, d) - 0.2, Math.atan2(T.ty[i], T.tx[i])]); }
    world.scatter(new THREE.CylinderGeometry(0.038, 0.042, 3.4, 8).translate(0, 1.7, 0), post, tall, { layer: 2 });
    world.sweep(side, [1.25, 1.95, 2.65, 3.1].map((h) => [[0.45, h], [0.46, h + 0.012], [0.47, h]]), post, { keep: fenced, cast: false, layer: 0 });
    // boards: on the walls of the straight, and hung on the fences outside the bends
    const walls = side ? pitWall : main;
    world.sweep(side, [[-0.135, 0.36], [-0.100, 1.0]], boards, { keep: walls, cast: false, u: side ? -1 : 1 });
    world.sweep(side, [[0.36, 1.16], [0.36, 1.80]], boards, { keep: (i) => bend(i) && !walls(i), cast: false, u: side ? -1 : 1 });
  }
  const block = [[-0.30, 0], [-0.26, 0.10], [-0.12, 0.34], [-0.09, 1.02], [0.09, 1.02], [0.12, 0]], concrete = G.concrete([1.0, 0.98, 0.95]);
  world.sweep(0, block, concrete, { keep: main }); world.sweep(1, block, concrete, { keep: pitWall });
  tyres(world); buildings(world, kit); crowd(world, kit); distances(world);
}

/** Tyre walls outside the bends: stacks bolted together, painted in lengths. */
function tyres(world) {
  const T = world.track, G = world.ground, tyre = new THREE.TorusGeometry(0.235, 0.095, 6, 14).rotateX(Math.PI / 2), looks = [G.part([0.022, 0.022, 0.023], { rough: 0.86 }), G.part([0.55, 0.54, 0.52], { rough: 0.8 }), G.part([0.36, 0.022, 0.018], { rough: 0.8 })];
  tyre.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(tyre.attributes.position.count * 3).fill(0.75), 3));
  const lots = [[], [], []], p = {};
  for (const side of [0, 1]) for (let s = 0; s < T.lap; s += 0.66) {
    const i = Math.floor(s / T.ds) % T.n; if (!T.j.tyre[side][i]) continue;
    const sg = side ? 1 : -1, wall = T.rowAt(T.wall[side], s);
    for (let h = 0; h < 5; h++) { const d = sg * (wall - 1.07); T.point(s, d, p); lots[h ? (Math.floor(s / 4) % 2 ? 1 : 2) : 0].push([p.x, p.y, world.made(p.i, d) + 0.095 + h * 0.187, s * 7.1]); }
    const d = sg * (wall - 0.45); T.point(s + 0.33, d, p); lots[0].push([p.x, p.y, world.made(p.i, d) + 0.843, s * 3.3]);     // behind, only the top one shows
  }
  lots.forEach((l, k) => l.length && world.scatter(tyre, looks[k], l, { cast: false, layer: 2, span: 90 }));
}

function buildings(world, kit) {
  const G = world.ground, S = world.track.spots, dim = world.film.mood === 'day' ? 0.35 : 1, name = title(), t = (n) => ({ tex: n });
  const room = new THREE.MeshBasicNodeMaterial(), at = uv();                                            // a lit garage seen from outside: shelves, tool chests, a strip of light
  const shelf = smoothstep(0.03, 0.0, at.y.mul(5).fract().sub(0.5).abs().sub(0.44)), box = texture(G.noise, vec2(at.x.mul(3.1), at.y.mul(5).floor().mul(0.217))).r;
  room.colorNode = vec3(0.62, 0.66, 0.70).mul(mix(float(0.18), float(0.6), at.y)).mul(mix(float(0.5), float(1.25), smoothstep(0.35, 0.7, box))).mul(shelf.mul(0.6).oneMinus()).mul(0.62 * dim);
  const lounge = new THREE.MeshBasicNodeMaterial(); lounge.colorNode = vec3(1.0, 0.76, 0.48).mul(mix(float(0.25), float(1.1), at.y)).mul(texture(G.noise, vec2(at.x.mul(1.7), at.y.mul(0.2))).g.mul(0.9).add(0.35)).mul(1.1 * dim);
  const glass = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false }); glass.colorNode = vec3(0.015, 0.02, 0.022); glass.roughnessNode = float(0.04); glass.metalnessNode = float(0); glass.opacityNode = float(0.55);
  const lamp = (c, g) => { const m = new THREE.MeshBasicNodeMaterial(); m.colorNode = vec3(...c).mul(g * dim); return m; };
  const start = new THREE.MeshBasicNodeMaterial(); start.colorNode = select(signs.lights.mul(0.2).greaterThan(at.x), vec3(18, 0.35, 0.18), vec3(0.05, 0.008, 0.006)).toVec3();
  const flag = new THREE.MeshBasicNodeMaterial(), dots = smoothstep(0.42, 0.30, at.mul(9).fract().sub(0.5).length()); flag.colorNode = mix(vec3(0.05, 1.6, 0.18), vec3(3.4, 1.9, 0.04).mul(sin(time.mul(9)).greaterThan(0).select(1, 0.1)), signs.flag).mul(dots.mul(0.9).add(0.06));
  const flat = (tex, glow) => { const m = new THREE.MeshStandardNodeMaterial(); const c = texture(tex, vec2(at.x, at.y.oneMinus())).rgb; m.colorNode = c.mul(0.42); m.emissiveNode = c.mul(glow); m.roughnessNode = float(0.85); m.metalnessNode = float(0); return m; };
  const M = {
    white: G.part([0.56, 0.55, 0.52], { rough: 0.7, ...t('concrete_wall_006'), scale: 0.22 }), grey: G.part([0.22, 0.22, 0.22], { rough: 0.75, ...t('concrete_floor_02'), scale: 0.2 }), concrete: G.part([0.36, 0.35, 0.33], { rough: 0.8, ...t('concrete_wall_006'), scale: 0.3 }), dark: G.part([0.022, 0.024, 0.027], { rough: 0.82 }), metal: G.part([0.36, 0.37, 0.38], { rough: 0.42, metal: 0.75 }), shutter: G.part([0.24, 0.26, 0.28], { rough: 0.45, metal: 0.5 }),
    red: G.part([0.42, 0.02, 0.016], { rough: 0.4 }), blue: G.part([0.02, 0.07, 0.30], { rough: 0.4 }), orange: G.part([0.60, 0.17, 0.02], { rough: 0.6 }), roof: G.part([0.30, 0.31, 0.32], { rough: 0.5, metal: 0.4 }), rubber: G.part([0.02, 0.02, 0.021], { rough: 0.88 }), seat: G.part([0.03, 0.075, 0.23], { rough: 0.55 }), seat2: G.part([0.40, 0.40, 0.39], { rough: 0.55 }), skin: G.part([0.36, 0.2, 0.13], { rough: 0.7 }), suitdark: G.part([0.05, 0.06, 0.09], { rough: 0.9 }),
    lampwarm: lamp([1, 0.72, 0.40], 14), lampcool: lamp([0.85, 0.95, 1], 9), floodlight: lamp([1, 0.94, 0.82], world.film.mood === 'day' ? 1 : 10), glowroom: room, glowlounge: lounge, window: glass, banner: G.banner(kit.boards), startlamp: start, flagpanel: flag, gantryface: flat(name, 0.35), gantryback: flat(name, 0.35), bigscreen: world.bigscreen = flat(world.board = board(), 1.1),
  };
  start.side = M.dark.side = THREE.DoubleSide;
  for (const k of KINDS) { const places = S[k]; if (!places) continue; for (const list of Object.values(kit.models[k])) for (const p of list) { const m = (p.material.name || '').replace(/\.\d+$/, ''); if (!M[m]) { console.warn('ringside: no finish for', m); continue; } if (!p.geometry.attributes.color) p.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(p.geometry.attributes.position.count * 3).fill(1), 3)); world.scatter(p.geometry, M[m], places.map((q) => q.slice(0, 4)), { layer: 2, cast: !/glow|window|lamp|banner|flag|seat/.test(m), span: 420 }); } }
}

/** Fill the seats, and put a crew by each open garage. */
function crowd(world, kit) {
  const S = world.track.spots, G = world.ground, mat = G.folk(), crewMat = G.folk(true), who = Object.fromEntries(Object.entries(kit.folk).map(([k, l]) => [k, l[0].geometry])), lots = { sit0: [], sit1: [], cheer: [], film: [] }, crew = []; let a = 17; const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  const put = (q, x, y, z, turn, list) => { const c = Math.cos(q[3]), s = Math.sin(q[3]); list.push([q[0] + c * x - s * y, q[1] + s * x + c * y, q[2] + z, q[3] + turn, 0.94 + rnd() * 0.14]); };
  for (const q of S.stand || []) for (let i = 0; i < 13; i++) for (let sec = 0; sec < 4; sec++) for (let k = 0; k < 16; k++) { if (rnd() > (world.film.tier >= 2 ? 0.74 : 0.4)) continue; const x = -18.9 + sec * 9.75 + k * 0.54, y = 5.25 - i * 0.82, z = 0.42 + i * 0.43, r = rnd(); if (r < 0.80) put(q, x, y - 0.06, z - 0.44, (rnd() - 0.5) * 0.5, r < 0.42 ? lots.sit0 : lots.sit1); else put(q, x, y + 0.24, z - 0.06, (rnd() - 0.5) * 0.5, r < 0.90 ? lots.cheer : lots.film); }
  for (const q of S.garage || []) for (let k = 0; k < 7; k++) put(q, -16 + rnd() * 32, 7.6 + rnd() * 1.9, 0, rnd() * 6.28, crew);
  for (const q of S.marshal || []) put(q, 0.4, 0.2, 0.2, (rnd() - 0.5), crew);
  for (const [k, l] of Object.entries(lots)) if (l.length) world.scatter(who[k], mat, l, { layer: 2, cast: false, span: 90 });
  world.scatter(who.crew, crewMat, crew, { layer: 2, span: 120 });
}

/** Braking boards before the bends. */
function distances(world) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const x = c.getContext('2d'), list = [200, 150, 100, 50];
  list.forEach((n, i) => { x.fillStyle = '#e9e7e0'; x.fillRect(i * 256, 0, 256, 256); x.fillStyle = '#111317'; x.font = '900 150px "Archivo Black", Arial Black, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.save(); x.translate(i * 256 + 128, 138); x.scale(0.82, 1); x.fillText(String(n), 0, 0); x.restore(); x.fillRect(i * 256, 0, 256, 18); });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; const mat = world.ground.print(tex, { glow: 0.05 }), post = world.ground.steel([0.3, 0.3, 0.31]);
  list.forEach((n, i) => { const places = (world.track.spots.board || []).filter((p) => p[4] === n); if (!places.length) return; const g = new THREE.PlaneGeometry(0.9, 0.9).rotateY(-Math.PI / 2).translate(-0.06, 1.15, 0), u = g.attributes.uv; for (let k = 0; k < u.count; k++) u.setXY(k, (u.getX(k) + i) / 4, u.getY(k)); const turned = places.map((p) => { const k = Math.floor(world.track.nearest(p[0], p[1])); return [p[0], p[1], p[2], Math.atan2(world.track.ty[k], world.track.tx[k])]; }); world.scatter(g, mat, turned, { layer: 2 }); world.scatter(new THREE.BoxGeometry(0.06, 1.6, 0.06).translate(0, 0.8, 0), post, turned, { cast: false }); });
}

function title() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 152; const x = c.getContext('2d'), t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const draw = () => { x.fillStyle = '#0b0d12'; x.fillRect(0, 0, 2048, 152); x.fillStyle = '#e8551c'; x.fillRect(0, 132, 2048, 20); x.fillStyle = '#f3f1ea'; x.font = '700 104px "Chakra Petch", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('SKYLINE RING', 1024, 70); x.font = '600 46px "Chakra Petch", Arial, sans-serif'; x.fillText('GT SERIES', 300, 72); x.fillText('3.285 KM', 1748, 72); t.needsUpdate = true; };
  draw(); document.fonts?.ready.then(draw); return t;
}

/** The order on the big screens. world.board.show([[place, number, name, gap]], lap, laps) */
function board() {
  const c = document.createElement('canvas'); c.width = 896; c.height = 504; const x = c.getContext('2d'), t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.show = (rows, head) => { x.fillStyle = '#070a10'; x.fillRect(0, 0, 896, 504); x.fillStyle = '#e8551c'; x.fillRect(0, 0, 896, 58); x.fillStyle = '#fff'; x.font = '700 38px "Chakra Petch", Arial, sans-serif'; x.textBaseline = 'middle'; x.textAlign = 'left'; x.fillText('SKYLINE GT', 24, 31); x.textAlign = 'right'; x.fillText(head, 872, 31); rows.slice(0, 10).forEach((r, i) => { const y = 84 + i * 43; if (i % 2) { x.fillStyle = '#101722'; x.fillRect(0, y - 21, 896, 43); } x.fillStyle = '#fff'; x.textAlign = 'left'; x.font = '700 32px "Chakra Petch", Arial, sans-serif'; x.fillText(String(r[0]), 24, y); x.fillStyle = r[4]; x.fillRect(82, y - 15, 10, 30); x.fillStyle = '#9fb0c0'; x.fillText(r[1], 110, y); x.fillStyle = '#fff'; x.fillText(r[2], 200, y); x.textAlign = 'right'; x.fillText(r[3], 872, y); }); t.needsUpdate = true; };
  t.show([], 'LIVE'); return t;
}
void vec4;
