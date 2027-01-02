// Where the toys fight: four real places at their size. One square of the board is six centimetres, so a hammer is as
// long as five of them and a vice stands like a house. Each room has its own surface, walls, light and photographed surroundings.
import * as THREE from 'three/webgpu';
import { equirectUV, positionWorld, pow, texture, uniform, vec2, vec3 } from 'three/tsl';
import { loadSky, material, parts, picture } from '../realm/assets.js';
import { litter } from './litter.js';
import { H, W } from './rules.js';
import { abcLetter, board, can, clay, enamelPaint, graphite, rawWood, steel, sugar } from './surfaces.js';

const UNIT = 1 / 0.06, TOP = 5, V = (x, y, z) => new THREE.Vector3(x, y, z), HIDE = new THREE.Matrix4().makeScale(0, 0, 0);
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();

/**
 * photo, back: the room, how bright its picture is and how far to turn it (degrees) so the good side is behind the toys
 * light: what the sun shines through on its way in
 * wall, fall, edge: which pieces stand on the board, drop on it when the walls close, and lie round it
 * things: [model, x, z, turn (degrees), {part, size, y, tip, roll}]
 */
export const ROOMS = {
  plaza: {
    photo: 'workshop', light: 'lamp', back: { gain: 0.52, turn: -128 }, sky: 0.145, wall: 'nut', fall: 'tin', edge: 'rule',
    floor: { tex: 'wood_table_worn', scale: 0.085, tint: [1.25, 1.12, 1.0], line: 'chalk', shine: 0.92 },
    things: [
      ['bench_vice_01', -7.2, -12.2, 24], ['metal_toolbox', 7.6, -12.6, -16], ['cross_pein_hammer', 9.7, -1.5, 8], ['screwdrivers_02', -9.2, -1.6, 14, { part: 0 }], ['screwdrivers_02', -10.6, 0.2, 32, { part: 1 }],
      ['adjustable_wrench', -10.0, 5.0, -12], ['measuring_tape_01', 9.8, 4.6, -36], ['spray_paint_bottles', -12.4, -8.4, 40], ['spray_paint_bottles', 1.8, -11.2, -20, { part: 0 }], ['small_oil_can_01', -1.6, -11.6, 30], ['desk_lamp_arm_01', 14.6, -8.6, -128], ['pliers', 12.6, 1.6, 20],
    ],
  },
  gardens: {
    photo: 'patio', light: 'leaves', back: { gain: 0.92, turn: 20 }, sky: 0.62, wall: 'brick', fall: 'brick', edge: 'stick',
    floor: { tex: 'large_floor_tiles_02', cells: 3, at: [-0.003, 0.997], tint: [1.15, 1.12, 1.02], shine: 1 },
    things: [
      ['garden_gnome', 5.6, -11.4, -14], ['watering_can_metal_01', -7.4, -12.2, 62], ['planter_pot_clay', 11.8, -9.4, 0], ['planter_pot_clay', -13.6, -7.4, 30, { size: 0.7 }], ['potted_plant_04', -11.4, -3.2, 40], ['garden_gloves_01', -11.2, 4.6, 66],
      ['football', 12.6, 0.4, 20, { part: 1 }], ['baseball_01', 10.2, 5.2, 80], ['wicker_basket_01', -0.6, -13.4, 6],
    ],
  },
  foundry: {
    photo: 'kitchen', light: 'window', back: { gain: 1.25, turn: -112 }, sky: 0.62, wall: 'sugar', fall: 'tin', edge: 'stick',
    floor: { tex: 'floor_tiles_06', cells: 4, at: [0.006, 0.82], tint: [1.12, 1.10, 1.08], shine: 0.62 },
    things: [
      ['pot_enamel_01', -7.6, -11.8, 20], ['brass_pan_01', 8.4, -12.4, 130], ['jug_01', 1.2, -11.2, -30], ['wooden_cutting_board', -12.0, 0.6, 84], ['croissant', -11.6, -1.0, 30, { y: 0.42 }], ['food_apple_01', 10.0, -4.8, 0], ['lemon', 10.4, 1.6, 40], ['lemon', 11.7, 3.2, 130],
      ['wine_bottles_01', 13.2, -9.8, 0, { part: 0 }], ['tea_set_01', -11.0, 6.4, 10, { part: 'cup' }], ['tea_set_01', 10.6, 6.6, -20, { part: 'cup' }],
    ],
  },
  orbit: {
    photo: 'lounge', light: 'window', back: { gain: 1.15, turn: 24 }, sky: 0.80, wall: 'abc', fall: 'blocks', edge: 'pencil',
    floor: { tex: 'poly_wool_herringbone', scale: 0.21, tint: [1.5, 1.42, 1.28], check: [0.42, 0.62, 0.95], line: 'seam', shine: 1 },
    things: [
      ['boombox', 6.6, -12.8, -12], ['book_encyclopedia_set_01', -7.6, -12.2, 10], ['rubber_duck_toy', 11.4, -6.4, -34], ['throw_pillows_01', -17.5, -5.4, 70, { part: 0 }], ['gamepad', 11.6, 2.2, -24], ['baseball_01', -10.2, 5.8, 30],
      ['chess_set', -10.4, -4.8, 0, { part: 'king_white' }], ['chess_set', -11.4, -2.8, 30, { part: 'knight_black' }], ['chess_set', -9.9, -1.2, 0, { part: 'pawn_white', size: 1.0 }], ['chess_set', 0.4, -10.4, 0, { part: 'queen_black' }], ['chess_set', 1.9, -9.8, 0, { part: 'pawn_black' }],
    ],
  },
};
const REACH = 52, COOKIES = {
  lamp: (g, s) => { const k = g.createRadialGradient(s * 0.49, s * 0.485, s * 0.05, s * 0.49, s * 0.485, s * 0.33); k.addColorStop(0, '#fff'); k.addColorStop(0.45, '#d4d4d4'); k.addColorStop(0.72, '#6a6a6a'); k.addColorStop(1, '#141414'); g.fillStyle = k; g.fillRect(0, 0, s, s); },
  leaves: (g, s) => { g.fillStyle = '#fff'; g.fillRect(0, 0, s, s); let q = 7; const r = () => (q = (q * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 520; i++) { const x = r() * s, y = r() * s, near = Math.hypot(x - s * 0.52, y - s * 0.5) / s; if (r() > near * 2.1 + 0.10) continue; g.save(); g.translate(x, y); g.rotate(r() * 6.3); g.fillStyle = `rgb(20 22 20 / ${0.35 + r() * 0.4})`; g.beginPath(); g.ellipse(0, 0, 5 + r() * 13, 3 + r() * 6, 0, 0, 7); g.fill(); g.restore(); } },
  window: (g, s) => { g.fillStyle = '#262626'; g.fillRect(0, 0, s, s); g.save(); g.translate(s * 0.5, s * 0.5); g.transform(1, 0.10, 0.34, 1, 0, 0); g.fillStyle = '#fff'; for (let i = -2; i < 2; i++) for (let j = -2; j < 2; j++) g.fillRect(i * s * 0.155 + 3, j * s * 0.135 + 3, s * 0.155 - 6, s * 0.135 - 6); g.restore(); },
};
/** Draw a cookie and soften it. */
function cookie(draw) { const s = 512, c = document.createElement('canvas'), d = document.createElement('canvas'); c.width = c.height = d.width = d.height = s; draw(c.getContext('2d'), s); const g = d.getContext('2d'); for (let i = 0; i < 24; i++) { const a = i * 2.4, r = Math.sqrt(i / 24) * 5; g.globalAlpha = 1 / (i + 1); g.drawImage(c, Math.cos(a) * r, Math.sin(a) * r); } const t = new THREE.CanvasTexture(d); t.colorSpace = THREE.NoColorSpace; t.flipY = false; return t; }
const PIECES = ['nut', 'blocks', 'tin', 'abc', 'sugar', 'pencil', 'rule', 'brick', 'stick'];

export class Rooms {
  constructor(stage) { this.stage = stage; this.sets = {}; this.now = null; this.gain = uniform(1); this.turn = uniform(0);
    // the sun reaches the table through a window, a tree or a lampshade: a soft picture of that, laid along its rays
    this.cookies = Object.fromEntries(Object.entries(COOKIES).map(([k, f]) => [k, cookie(f)])); this.sunlight = uniform(new THREE.Color()); this.slant = uniform(new THREE.Vector2()); this.cookie = texture(this.cookies.lamp, positionWorld.xz.sub(this.slant.mul(positionWorld.y)).div(REACH).add(0.5)); stage.sun.colorNode = this.sunlight.mul(this.cookie.r);
  }

  /** @param {THREE.DataTexture} state one texel a square: burning, about to burn, scorched, closing */
  async load(state) {
    const ids = Object.keys(ROOMS), models = [...new Set(ids.flatMap((id) => ROOMS[id].things.map(([n]) => n)))]; ids.forEach((id) => material(ROOMS[id].floor.tex)); material('plywood'); material('concrete_wall_008');
    const [skies, photos, kits, props] = await Promise.all([Promise.all(ids.map((id) => loadSky(ROOMS[id].photo, 'rooms'))), Promise.all(ids.map((id) => picture(`rooms/${ROOMS[id].photo}.webp`))), Promise.all(PIECES.map((n) => parts(`playset/${n}.glb`))), Promise.all(models.map((n) => parts(`props/${n}.glb`)))]);
    this.kit = Object.fromEntries(PIECES.map((n, i) => [n, kits[i]])); this.props = Object.fromEntries(models.map((n, i) => [n, props[i]]));
    this.skins = { steel: steel(), tin: can(), wood: rawWood(), letter: abcLetter(), sugar: sugar(), clay: clay(), dark: graphite(), rubber: graphite('#c8604f', 0.8), paintA: enamelPaint(0), paintB: enamelPaint(1), paintC: enamelPaint(2) };
    const S = this.stage.scene; this.photo = texture(photos[0], equirectUV().add(vec2(this.turn, 0))); S.backgroundNode = pow(this.photo.rgb, vec3(2.2)).mul(TOP).mul(this.gain);
    ids.forEach((id, i) => { this.sets[id] = this.furnish(ROOMS[id], state); Object.assign(this.sets[id], { sky: skies[i], photo: photos[i] }); });
  }

  furnish(R, state) {
    const g = new THREE.Group(), floor = new THREE.Mesh(new THREE.PlaneGeometry(64, 52).rotateX(-Math.PI / 2), board(state, R.floor)); floor.receiveShadow = true; g.add(floor);
    for (const [name, x, z, turn, o = {}] of R.things) {
      const all = Object.entries(this.props[name]), chosen = o.part === undefined ? all : typeof o.part === 'number' ? [all[o.part]] : all.filter(([n]) => n.includes(o.part)).slice(0, 1), k = UNIT * (o.size || 1), at = M.compose(V(x, o.y || 0, z), Q.setFromEuler(E.set(o.tip || 0, turn * Math.PI / 180, o.roll || 0, 'YXZ')), V(k, k, k)).clone();
      if (!chosen.length) throw new Error(`${name} has no part called ${o.part}`);
      for (const [, list] of chosen) for (const p of list) { const m = new THREE.Mesh(p.geometry, p.material); m.applyMatrix4(at); m.castShadow = m.receiveShadow = true; g.add(m); }
    }
    this.edge(R.edge).forEach((m) => g.add(m)); litter(Object.keys(ROOMS).find((id) => ROOMS[id] === R), this.stage.tier).forEach((m) => g.add(m)); const wall = this.pieces(R.wall, W * H, g), fall = this.pieces(R.fall, W * H, g); this.stage.scene.add(g); return { g, wall, fall, R };
  }

  pieces(name, n, g) { return Object.entries(this.kit[name]).map(([part, [p]]) => { const o = new THREE.InstancedMesh(p.geometry, name === 'tin' ? this.skins.tin : this.skins[part], n); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; for (let i = 0; i < n; i++) o.setMatrixAt(i, HIDE); g.add(o); return o; }); }

  /** Rules, pencils or sticks laid end to end round the squares you can walk on. */
  edge(name) {
    const at = [], hw = W / 2 - 1, hh = H / 2 - 1, wide = (2 * hw) / 4, deep = (2 * hh) / 4, off = name === 'rule' ? 0.27 : 0.17;
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { at.push([-hw + wide * (i + 0.5), s * (hh + off), s > 0 ? Math.PI : 0, wide]); at.push([s * (hw + off), -hh + deep * (i + 0.5), s * Math.PI / 2, deep]); }
    const list = Object.entries(this.kit[name]), box = new THREE.Box3(); list.forEach(([, [p]]) => { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox); }); const long = box.max.x - box.min.x, mid = (box.max.x + box.min.x) / 2;
    return list.map(([part, [p]]) => { const o = new THREE.InstancedMesh(p.geometry, this.skins[part], at.length); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; at.forEach(([x, z, yaw, len], i) => { const k = (len - 0.05) / long; o.setMatrixAt(i, new THREE.Matrix4().compose(V(x, 0, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw), V(k, 1, 1)).multiply(new THREE.Matrix4().makeTranslation(-mid, 0, 0))); }); return o; });
  }

  /** @param {string} id a key of ROOMS */
  show(id) {
    const s = this.sets[id], S = this.stage.scene; this.now = s; for (const [k, r] of Object.entries(this.sets)) r.g.visible = k === id;
    this.stage.setMood(s.R.photo, s.sky); S.background = null; S.environmentRotation.set(0, 0, 0); S.environmentIntensity = s.R.sky; this.photo.value = s.photo; this.gain.value = s.R.back.gain; this.turn.value = s.R.back.turn / 360;
    const { sun, sunDir } = this.stage; this.sunlight.value.copy(sun.color).multiplyScalar(sun.intensity); this.slant.value.set(sunDir.x / sunDir.y, sunDir.z / sunDir.y); this.cookie.value = this.cookies[s.R.light]; return s;
  }
}
