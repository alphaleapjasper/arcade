// The race car on screen: one set of geometry for the whole field, a livery each, and a cockpit for yours.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, cos, float, fract, fwidth, max, mix, mrt, normalLocal, normalView, normalWorld, output, positionGeometry, positionLocal, positionPrevious, positionWorld, select, sin, smoothstep, texture, time, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { parts, progress, uploadOnce } from '../realm/assets.js';
import { SPEC } from './car.js';
import { GLASS_ONLY, SHADOW_ONLY } from './film.js';

const ROOT = new URL(`${document.documentElement.dataset.root || '../'}realm/gt/`, document.baseURI);
// finish by part name: colour, roughness, metal, kind (1 carbon, 2 tyre, 3 cloth), lamp (1 head, 2 tail and brake, 3 rain light, 4 day light, 5 shift lights, 6 brake disc, 7 key)
const F = {
  carbon: [[0.020, 0.020, 0.021], 0.36, 0, 1], cabin_carbon: [[0.020, 0.020, 0.021], 0.42, 0, 1], wing: [[0.018, 0.018, 0.019], 0.32, 0, 1], black: [[0.011, 0.011, 0.012], 0.55, 0], under: [[0.012, 0.012, 0.012], 0.8, 0], mesh: [[0.012, 0.012, 0.013], 0.5, 0.3, 4], steel: [[0.42, 0.42, 0.43], 0.32, 0.95],
  pipe: [[0.30, 0.23, 0.19], 0.34, 0.95], tow: [[0.48, 0.02, 0.018], 0.5, 0], lens: [[0.72, 0.75, 0.80], 0.12, 0.9], lamp: [[1, 1, 1], 0.1, 0, 0, 1], drl: [[1, 1, 1], 0.2, 0, 0, 4], tail: [[0.30, 0.008, 0.008], 0.25, 0, 0, 2], rain: [[0.34, 0.01, 0.01], 0.3, 0, 0, 3],
  rim: [[0.15, 0.15, 0.155], 0.30, 0.9], tyre: [[0.024, 0.0235, 0.023], 0.86, 0, 2], nut: [[0.05, 0.16, 0.62], 0.3, 0.8], disc: [[0.10, 0.095, 0.09], 0.42, 0.5, 0, 6], caliper: [[0.42, 0.018, 0.012], 0.32, 0], mirror: [[0.86, 0.87, 0.88], 0.03, 1],
  cabin_black: [[0.013, 0.013, 0.0135], 0.62, 0], cabin_panel: [[0.017, 0.017, 0.018], 0.66, 0], cabin_metal: [[0.44, 0.44, 0.45], 0.36, 0.95], cabin_white: [[0.72, 0.72, 0.70], 0.6, 0], cabin_label: [[0.36, 0.36, 0.35], 0.7, 0], cabin_foam: [[0.022, 0.022, 0.023], 0.95, 0, 3], cabin_cloth: [[0.026, 0.026, 0.029], 0.97, 0, 3],
  cage: [[0.40, 0.41, 0.42], 0.42, 0], suit: [[0.034, 0.040, 0.060], 0.9, 0, 3], helmet: [[0.62, 0.62, 0.62], 0.20, 0], visor: [[0.02, 0.02, 0.025], 0.06, 0.6], belt: [[0.30, 0.016, 0.014], 0.85, 0, 3], glove: [[0.026, 0.026, 0.028], 0.82, 0, 3], glove_trim: [[0.46, 0.47, 0.48], 0.75, 0, 3], grip: [[0.021, 0.0205, 0.020], 0.80, 0, 3], badge: [[0.35, 0.35, 0.36], 0.25, 0.9],
  key_red: [[0.50, 0.014, 0.010], 0.4, 0, 0, 7], key_green: [[0.012, 0.30, 0.04], 0.4, 0, 0, 7], key_amber: [[0.56, 0.20, 0.008], 0.4, 0, 0, 7], key_blue: [[0.014, 0.075, 0.46], 0.4, 0, 0, 7], key_white: [[0.6, 0.6, 0.58], 0.4, 0, 0, 7],
};
const APART = new Set(['paint', 'glass', 'screen', 'cover', 'display', 'leds', 'rearview']);
const C = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1), Ci = C.clone().invert();   // Blender's axes to ours
const LOWER = 0.035, FRONT = 1.560, REAR = -1.400, AHEAD = 0.095;
const lamps = uniform(new THREE.Vector4()).onObjectUpdate(({ object }) => object.userData.lamps || ZERO);
const heat = uniform(0).onObjectUpdate(({ object }) => object.userData.heat || 0);
const ZERO = new THREE.Vector4();
// quarter-turn fasteners that hold the bodywork on, metres from the middle of the car: [x, y, z], and the same again on the left
const PINS = [[0.60, 0.84, 1.66], [0.30, 0.82, 1.86], [0.72, 0.72, 1.98], [0.66, 0.66, -1.98], [0.80, 0.56, -1.86], [0.30, 0.94, -1.74], [0.98, 0.40, 0.62], [0.98, 0.40, -0.42]];
/** A gap this wide, never thinner on screen than it can be drawn: it pales instead. */
const gap = (d, wide = 0.0021) => { const px = fwidth(d).max(1e-5); return float(wide).add(px.mul(0.5)).sub(d.abs()).div(px).clamp(0, 1); };
/** Bodywork: shut lines round the bonnet and the bumpers, and the pins in them. x: how much of a gap, y: a pin's head, z: its slot. */
const joints = Fn(([p, n]) => {
  const x = p.x.abs(), top = smoothstep(0.35, 0.6, n.y), nose = smoothstep(1.52, 1.54, p.z), tail = smoothstep(-1.62, -1.64, p.z);
  const bonnet = max(gap(x.sub(0.66).add(p.z.sub(1.55).mul(0.22))).mul(nose), gap(p.z.sub(1.53).add(x.mul(x).mul(0.12))).mul(smoothstep(0.67, 0.66, x))).mul(top);
  const bumper = max(gap(p.y.sub(0.585)).mul(smoothstep(0.64, 0.65, x)), gap(x.sub(0.645)).mul(smoothstep(0.59, 0.58, p.y))).mul(tail), fender = gap(p.z.sub(1.93).sub(p.y.sub(0.6).mul(0.35))).mul(smoothstep(0.55, 0.3, n.y)).mul(smoothstep(0.74, 0.76, x)).mul(smoothstep(0.30, 0.32, p.y));
  let head = float(0), slot = float(0);
  for (const [a, b, c] of PINS) { const d = vec3(x, p.y, p.z).sub(vec3(a, b, c)), flat = d.sub(n.mul(d.dot(n))), r = flat.length(), on = smoothstep(0.09, 0.07, d.length()); head = max(head, smoothstep(0.0125, 0.0105, r).mul(on)); slot = max(slot, max(smoothstep(0.0022, 0.0012, flat.z.add(flat.x).abs()).mul(smoothstep(0.0075, 0.0065, r)), smoothstep(0.0022, 0.0008, r.sub(0.0128).abs())).mul(on)); }
  return vec3(max(bonnet, max(bumper, fender)), head, slot);
});

/** Give a part its finish in the vertices, so one material dresses them all. */
function finish(geometry, name) {
  const g = geometry.clone(), n = g.attributes.position.count, [c, rough, metal, kind = 0, lamp = 0] = F[name] || F.black, ao = g.attributes.color, look = new Float32Array(n * 4), fin = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { look.set([c[0], c[1], c[2], ao ? ao.getX(i) : 1], i * 4); fin.set([rough, metal, kind, lamp], i * 4); }
  g.deleteAttribute('color'); g.setAttribute('aLook', new THREE.BufferAttribute(look, 4)); g.setAttribute('aFin', new THREE.BufferAttribute(fin, 4));
  return g;
}

/** Lettering for the tyre walls, drawn once. */
function tyreTexture() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 128; const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, 2048, 128); x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.textAlign = 'center';
  for (let k = 0; k < 2; k++) { x.font = '900 92px "Archivo Black", Arial Black, sans-serif'; x.save(); x.translate(300 + k * 1024, 68); x.scale(1.25, 1); x.fillText('HALDEN', 0, 0); x.restore(); x.font = '700 44px Arial, sans-serif'; x.fillText('RACE SLICK  300/680 R18', 780 + k * 1024, 68); }
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; return t;
}

export class Garage {
  constructor(film, probe, far) { Object.assign(this, { film, probe, far }); this.liveries = []; }

  async load(teams) {
    const [full, near, distant] = await Promise.all([parts('gt/gt.glb'), parts('gt/gt_near.glb'), parts('gt/gt_far.glb')]);
    const bin = new THREE.ImageBitmapLoader().setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    await Promise.all(teams.map((i) => progress.track(bin.loadAsync(new URL(`car${String(i).padStart(2, '0')}.webp`, ROOT).href)).then((im) => { const t = new THREE.Texture(im); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; t.needsUpdate = true; this.liveries[i] = uploadOnce(t); })));
    this.mats();
    const wheels = /^(wheel|brake)_([fr])/, own = new Set(['steer', 'glove_l', 'glove_r', 'forearm', 'upperarm', 'driver']);
    const level = (set, tail) => {
      const groups = { body: [], driver: [] }, out = { apart: {} };
      for (const [raw, list] of Object.entries(set)) {
        const name = raw.replace(tail, ''), w = wheels.exec(name);
        for (const p of list) {
          const m = (p.material.name || '').replace(/\.\d+$/, '');
          if (APART.has(m)) { const as = tail && (m === 'screen' || m === 'cover') ? 'glass' : m; (out.apart[as] ||= []).push(p.geometry); continue; }
          const g = finish(p.geometry, m), key = tail && w && (w[1] === 'brake' || tail === '_far') ? 'body' : w ? name : own.has(name) && (name !== 'driver' || !tail) ? name : 'body';
          if (key === 'body' && w) { for (const s of [1, -1]) { const q = g.clone(); if (s < 0) q.rotateY(Math.PI); q.translate(s * SPEC.track / 2, w[2] === 'f' ? SPEC.radius[0] : SPEC.radius[2], (w[2] === 'f' ? FRONT : REAR)); (groups.body ||= []).push(q); } if (tail === '_far') (groups[name] ||= []).push(g); continue; }
          (groups[key] ||= []).push(g);
        }
      }
      out.merged = Object.fromEntries(Object.entries(groups).filter(([, l]) => l.length).map(([k, l]) => [k, mergeGeometries(l.map(even))]));
      for (const k of Object.keys(out.apart)) out.apart[k] = mergeGeometries(out.apart[k].map(even));
      return out;
    };
    this.full = level(full, ''); this.near = level(near, '_near'); this.distant = level(distant, '_far');
    return this;
  }

  mats() {
    const { probe, film } = this, wet = film.wet, letters = tyreTexture();
    const env = film.tier > 0 ? probe.env : null, dust = (n) => n;         // the lightest tier reflects the sky alone
    // carbon, rubber, cloth, lamps and the rest
    const trim = this.trim = new THREE.MeshPhysicalNodeMaterial();
    const look = attribute('aLook', 'vec4'), fin = attribute('aFin', 'vec4'), at = uv(), kind = fin.z, lamp = fin.w, is = (v, k) => v.sub(k).abs().lessThan(0.4), far = positionWorld.sub(cameraPosition).length();
    const w = at.mul(1 / 0.0052), cellA = w.x.floor().add(w.y.floor()).mod(4), warp = select(cellA.lessThan(2), 1, 0), soft = smoothstep(3.6, 0.7, far), sheen = mix(float(0.5), warp, soft);
    const letter = smoothstep(0.30, 0.62, texture(letters, vec2(at.x, select(at.y.lessThan(0.5), at.y.sub(0.035).div(0.135), at.y.oneMinus().sub(0.035).div(0.135)).clamp(0, 1))).r).mul(select(is(kind, 2), 1, 0));
    const weave = sin(at.x.mul(2600)).mul(sin(at.y.mul(2600))).mul(smoothstep(1.4, 0.3, far));
    const hex = Fn(() => { const p = at.mul(1 / 0.021).toVar(), r = vec2(1, 1.732), h = r.mul(0.5), a = p.mod(r).sub(h), b = p.sub(h).mod(r).sub(h), g = select(a.dot(a).lessThan(b.dot(b)), a, b).abs(); return max(g.dot(vec2(0.5, 0.866)), g.x); })();
    const holes = smoothstep(0.40, 0.34, hex).mul(smoothstep(9, 3, far)).mul(select(is(kind, 4), 1, 0));
    const base = look.rgb.mul(select(is(kind, 1), mix(float(0.55), float(1.7), sheen), 1)).mul(select(is(kind, 3), weave.mul(0.22).add(1), 1)).mul(holes.mul(0.85).oneMinus());
    trim.colorNode = mix(base, vec3(0.50, 0.49, 0.46), letter.mul(0.86));
    trim.roughnessNode = fin.x.add(select(is(kind, 1), sheen.mul(0.12).sub(0.06), 0)).sub(select(is(kind, 2), wet.mul(0.35), 0)).clamp(0.03, 1); trim.metalnessNode = fin.y;
    trim.clearcoatNode = select(is(kind, 1), 0.75, select(is(lamp, 0).and(fin.x.lessThan(0.25)), 0.8, 0)); trim.clearcoatRoughnessNode = float(0.06);
    trim.aoNode = look.w.mul(look.w).mul(0.94).add(0.06); trim.envNode = env;
    trim.emissiveNode = Fn(() => {
      const e = vec3(0).toVar();
      e.addAssign(vec3(1.0, 0.93, 0.80).mul(lamps.x.mul(26)).mul(select(is(lamp, 1), 1, 0)));
      e.addAssign(vec3(1.0, 0.95, 0.86).mul(lamps.x.mul(6).add(3)).mul(select(is(lamp, 4), 1, 0)));
      e.addAssign(vec3(1.0, 0.030, 0.016).mul(lamps.y.mul(1.4).add(lamps.z.mul(13))).mul(select(is(lamp, 2), 1, 0)));
      e.addAssign(vec3(1.0, 0.030, 0.016).mul(lamps.w.mul(14)).mul(select(is(lamp, 3), 1, 0)));
      e.addAssign(vec3(1.0, 0.17, 0.022).mul(heat.mul(heat)).mul(7).mul(select(is(lamp, 6).or(is(kind, 6)), 1, 0)));
      e.addAssign(look.rgb.mul(0.35).mul(select(is(lamp, 7), 1, 0)));
      return e;
    })();
    // wheels turn in the shader and tell the motion blur only where the hub went: a tyre looks the same at every angle
    const wheel = this.wheel = trim.clone(), turn = uniform(0).onObjectUpdate(({ object }) => object.userData.turn || 0);
    for (const k of ['colorNode', 'roughnessNode', 'metalnessNode', 'clearcoatNode', 'clearcoatRoughnessNode', 'aoNode', 'envNode', 'emissiveNode']) wheel[k] = trim[k];
    wheel.positionNode = Fn(() => { const c = cos(turn), s = sin(turn), g = positionGeometry, p = vec3(g.x, g.y.mul(c).sub(g.z.mul(s)), g.y.mul(s).add(g.z.mul(c))).toVar(), n = normalLocal.toVar(); normalLocal.assign(vec3(n.x, n.y.mul(c).sub(n.z.mul(s)), n.y.mul(s).add(n.z.mul(c)))); positionPrevious.assign(p); return p; })();
    this.paint = (livery) => {
      const m = new THREE.MeshPhysicalNodeMaterial(), t = texture(livery, uv()).rgb, ao = attribute('color', 'vec3').r, n = this.noise ||= dust(film.noise);
      const p = positionLocal, road = smoothstep(0.62, 0.10, p.y).mul(0.55).add(smoothstep(-1.7, -2.2, p.z).mul(0.30)), spots = n ? texture(n, vec2(p.z.mul(0.31).add(p.x.mul(0.5)), p.y.mul(0.5).add(p.x.mul(0.2)))).r : float(0.5), dirt = road.mul(smoothstep(0.2, 0.9, spots.add(road.mul(0.3)))).mul(0.42);
      // close up: the gaps between panels, the flake in the paint, the ripple in the lacquer, and what the road has chipped off the nose
      const near = smoothstep(13, 6, far), fine = smoothstep(4.5, 1.5, far), made = joints(p, normalLocal).mul(near).toVar(), cut = max(made.x, made.z), pin = made.y.mul(made.z.oneMinus());
      const grit = n ? texture(n, vec2(p.x.mul(5.3).add(p.z), p.y.mul(7.1).add(p.z.mul(2)))).g : float(0), chip = smoothstep(0.80, 0.86, grit.add(smoothstep(0.1, 0.9, normalLocal.z).mul(0.16)).sub(0.10)).mul(smoothstep(0.05, 0.5, normalLocal.z)).mul(smoothstep(1.3, 2.0, p.z)).mul(near);
      const cell = p.mul(620).floor(), roll = (k) => fract(sin(cell.dot(vec3(12.99 + k, 78.23, 37.72 - k))).mul(43758.55)), flake = vec3(roll(0), roll(1.7), roll(3.3)).sub(0.5).mul(fine), ripple = n ? texture(n, vec2(p.x.mul(2.1).add(p.z.mul(2.9)), p.y.mul(3.1).add(p.z.mul(0.7)))).rg.sub(0.5).mul(0.020) : vec2(0);
      m.colorNode = mix(mix(mix(mix(t.mul(flake.x.mul(0.35).add(1)), vec3(0.34, 0.34, 0.33), chip.mul(0.8)), vec3(0.105, 0.088, 0.070), dirt), vec3(0.46, 0.46, 0.47), pin), vec3(0.006), cut); m.metalnessNode = mix(float(0.16), float(0.95), pin); m.roughnessNode = mix(mix(mix(float(0.40), float(0.9), max(dirt, chip)), float(0.30), pin), float(0.9), cut);
      m.clearcoatNode = max(dirt.mul(0.85), max(chip.mul(0.9), max(pin, cut))).oneMinus(); m.clearcoatRoughnessNode = dirt.mul(0.3).add(0.025); m.normalNode = normalView.add(flake.mul(0.16)).normalize(); m.clearcoatNormalNode = normalView.add(vec3(ripple, 0)).normalize();
      m.aoNode = ao.mul(ao).mul(0.92).add(0.08); m.envNode = env; return m;
    };
    const glass = (tint, a, rough = 0.02) => { const m = new THREE.MeshPhysicalNodeMaterial({ transparent: true, depthWrite: false, side: THREE.FrontSide }); const f = normalWorld.dot(positionWorld.sub(cameraPosition).normalize().negate()).clamp(0, 1).oneMinus().pow(5); m.colorNode = vec3(...tint); m.roughnessNode = float(rough); m.metalnessNode = float(0); m.opacityNode = f.mul(0.85).add(a).min(1); if (env) m.envNode = env.mul(2.2); m.mrtNode = mrt({ output, normal: vec4(0), velocity: vec4(0) }); return m; };
    this.glass = glass([0.006, 0.007, 0.007], 0.52); this.screen = glass([0.010, 0.012, 0.012], 0.17); this.cover = glass([0.02, 0.02, 0.02], 0.10);
    if (wet.value > 0) {
      // drops on the windscreen: beads that sit, and runs that the wind drives up the glass
      const m = this.screen; m.side = THREE.DoubleSide; const slide = this.slide = uniform(0), at = uv(), sky = vec3(0.62, 0.63, 0.64), layer = (size, pace, seed) => { const p = vec2(at.x.div(size), at.y.sub(slide.mul(pace)).div(size * (pace ? 2.6 : 1))), c = p.floor(), h = texture(this.noise, c.mul(0.0713).add(seed), 0), f = p.fract().sub(0.5).sub(h.rg.sub(0.5).mul(0.6)), r = h.b.mul(0.30).add(0.05), on = smoothstep(0.42, 0.5, h.a.add(pace ? 0 : sin(time.mul(0.35).add(h.r.mul(40))).mul(0.12))); return vec3(f, smoothstep(r, r.mul(0.55), f.length()).mul(on)); };
      const a = layer(0.020, 0, 0.13), b = layer(0.034, 1, 0.57), c = layer(0.011, 0, 0.81), many = max(max(a.z, b.z), c.z.mul(0.7)), tilt = mix(mix(c.y, b.y.mul(0.6), b.z), a.y, a.z);
      m.opacityNode = m.opacityNode.add(many.mul(0.44)).min(0.9); m.emissiveNode = sky.mul(tilt.negate().mul(2.2).add(0.42).clamp(0.04, 1)).mul(many).mul(0.62);
    }
    const blur = this.blurred = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false }), r = positionLocal.yz.length(), spin = uniform(0).onObjectUpdate(({ object }) => object.userData.blur || 0);
    blur.colorNode = mix(vec3(0.030), vec3(0.055), smoothstep(0.19, 0.225, r)); blur.metalnessNode = float(0.6); blur.roughnessNode = float(0.42); blur.envNode = env; blur.opacityNode = spin.mul(mix(float(0.90), float(0.62), smoothstep(0.05, 0.16, r)));
    this.shade = new THREE.MeshBasicNodeMaterial();
    const gloom = this.gloom = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: false }), e = uv().sub(0.5).abs().mul(vec2(2.9, 5.6)).sub(vec2(0.80, 2.02)), edge = max(e, vec2(0)).length().add(max(e.x, e.y).min(0));
    gloom.colorNode = vec3(0); gloom.opacityNode = smoothstep(0.62, -0.30, edge).mul(0.80); gloom.mrtNode = mrt({ output, normal: vec4(0), velocity: vec4(0) });
  }
}

/** Same attributes everywhere, no index, so parts can be merged. */
function even(g) {
  const o = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(o.attributes)) if (!['position', 'normal', 'uv', 'color', 'aLook', 'aFin'].includes(k)) o.deleteAttribute(k);
  return o;
}

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), q1 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), m1 = new THREE.Matrix4();

export class CarView {
  /** @param {Garage} g @param {number} team @param {{cockpit?: boolean}} o */
  constructor(g, team, { cockpit = false } = {}) {
    this.g = g; this.team = team; this.root = new THREE.Group(); this.body = new THREE.Group(); this.body.position.z = 0; this.root.add(this.body); g.film.scene.add(this.root);
    this.lamps = new THREE.Vector4(1, 1, 0, 0); this.paint = g.paint(g.liveries[team]); this.levels = [];
    const add = (geo, mat, to, extra = {}) => { const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.userData.lamps = this.lamps; Object.assign(m, extra); to.add(m); return m; };
    for (const [k, L] of [g.full, g.near, g.distant].entries()) {
      if (k === 0 && !cockpit && g.film.tier < 2) { this.levels.push(null); continue; }
      const b = new THREE.Group(); b.position.z = AHEAD; this.body.add(b); const lv = { body: b, wheels: [] };
      add(L.apart.paint, this.paint, b); add(L.merged.body, g.trim, b);
      if (L.merged.driver) lv.driver = add(L.merged.driver, g.trim, b);
      for (const [n, o] of [['glass', 4], ['screen', 5], ['cover', 4]]) if (L.apart[n]) lv[n] = add(L.apart[n], g[n], b, { renderOrder: o });
      if (k === 0) this.cabin(lv, L, b, add);
      for (let i = 0; i < (k === 2 ? 0 : 4); i++) {
        const f = i < 2, wg = new THREE.Group(), spin = new THREE.Group(), geo = L.merged[f ? 'wheel_f' : 'wheel_r'], br = L.merged[f ? 'brake_f' : 'brake_r']; this.root.add(wg); wg.add(spin); add(geo, g.wheel, spin); const disc = br && add(br, g.trim, wg);
        if (i & 1) { spin.children[0].rotation.y = Math.PI; if (disc) disc.rotation.y = Math.PI; }
        const bl = add(BLUR, g.blurred, wg, { renderOrder: 2 }); bl.position.x = (i & 1 ? -1 : 1) * 0.122; if (i & 1) bl.rotation.y = Math.PI;
        lv.wheels.push({ g: wg, spin, disc, bl });
      }
      this.levels.push(lv);
    }
    // one plain shape that only casts the shadow
    const cast = add(g.shape ||= mergeGeometries([g.distant.apart.paint, g.distant.merged.body].map(bare)), g.shade, this.body); cast.position.z = AHEAD; cast.castShadow = true; cast.receiveShadow = false; cast.layers.set(SHADOW_ONLY); this.casters = [cast];
    // and the darkness right under the floor, which no shadow map is fine enough for
    const under = add(FLOOR, g.gloom, this.root, { renderOrder: 1 }); under.receiveShadow = false; this.under = under;
    this.level = -1; this.show(1);
  }

  cabin(lv, L, b, add) {
    const g = this.g;
    // the steering wheel's own space, from the forge
    const at = new THREE.Matrix4().makeTranslation(0, -0.815, 0.700 - LOWER).multiply(new THREE.Matrix4().makeRotationZ(Math.PI)).multiply(new THREE.Matrix4().makeRotationX(THREE.MathUtils.degToRad(90 - 22)));
    this.wheelFrame = new THREE.Group(); this.wheelFrame.applyMatrix4(C.clone().multiply(at).multiply(Ci)); b.add(this.wheelFrame);
    this.rim = new THREE.Group(); this.wheelFrame.add(this.rim);
    add(L.merged.steer, g.trim, this.rim); add(L.merged.glove_l, g.trim, this.rim); add(L.merged.glove_r, g.trim, this.rim);
    this.arms = [1, -1].map((s) => ({ s, wrist: new THREE.Vector3(-s * 0.212, 0.086, 0.052), shoulder: new THREE.Vector3(s * 0.185, 0.685 - LOWER, -0.10), fore: add(L.merged.forearm, g.trim, b), upper: add(L.merged.upperarm, g.trim, b) }));
    this.lv0 = lv;
    if (this.g.display && L.apart.display) { add(L.apart.display, g.display, b); add(L.apart.leds, g.leds, b); add(L.apart.rearview, g.rearview, b).layers.set(GLASS_ONLY); }
  }

  /** Bend the arms from the shoulders to wherever the hands are on the wheel. */
  reach(steer) {
    if (!this.rim) return;
    this.rim.rotation.y = steer * 4.6;
    this.rim.updateMatrix(); this.wheelFrame.updateMatrix();
    for (const a of this.arms) {
      v1.copy(a.wrist).applyMatrix4(m1.multiplyMatrices(this.wheelFrame.matrix, this.rim.matrix));
      v2.subVectors(a.shoulder, v1); const L = Math.min(v2.length(), 0.56), up = 0.30, lo = 0.27; v2.normalize();
      const along = (lo * lo - up * up + L * L) / (2 * L), h = Math.sqrt(Math.max(0.0004, lo * lo - along * along));
      v3.set(a.s * 0.55, -1, 0.05).addScaledVector(v2, -v3.dot(v2)).normalize();            // elbows hang down and out
      const elbow = v3.multiplyScalar(h).addScaledVector(v2, along).add(v1);
      a.fore.position.copy(v1); a.fore.quaternion.copy(q1.setFromUnitVectors(UP, v2.subVectors(elbow, v1).normalize()));
      a.upper.position.copy(elbow); a.upper.quaternion.copy(q1.setFromUnitVectors(UP, v2.subVectors(a.shoulder, elbow).normalize()));
    }
  }

  /** Forget which detail level is up, after something else has changed what is visible. */
  reset() { this.level = -1; }

  show(k) { if (k === 0 && !this.levels[0]) k = 1; if (k === this.level) return; this.level = k; this.levels.forEach((l, i) => { if (!l) return; l.body.visible = i === k; for (const w of l.wheels) w.g.visible = i === k; }); }

  /** Put the picture where the physics says, `lead` seconds past its last step. */
  pose(car, lead, eye, { inside = false, rain = false } = {}) {
    const cy = Math.cos(car.yaw), sy = Math.sin(car.yaw), x = car.x + (cy * car.vx - sy * car.vy) * lead, y = car.y + (sy * car.vx + cy * car.vy) * lead, z = car.z + car.vz * lead;
    this.root.position.set(x, z - SPEC.cg + 0.019, -y); this.root.rotation.y = car.yaw + car.r * lead + Math.PI / 2;
    this.body.rotation.x = -(car.pitch + car.vp * lead); this.body.rotation.z = car.roll + car.vr * lead;
    this.root.updateMatrixWorld(true);
    const d = eye ? eye.distanceTo(this.root.position) : 0; this.away = d;
    this.show(inside || d < 13 ? 0 : d < 58 ? 1 : 2);
    const L = this.levels[this.level], v = Math.abs(car.vx), blur = Math.min(1, Math.max(0, (v - 11) / 22)), climb = -this.body.rotation.x;
    this.under.position.y = (car.w[0].z + car.w[1].z + car.w[2].z + car.w[3].z) / 4 - (car.z - SPEC.cg + 0.019) + 0.012; this.under.rotation.set(-((car.w[0].z + car.w[1].z) - (car.w[2].z + car.w[3].z)) / 2 / (SPEC.a + SPEC.b), 0, ((car.w[0].z + car.w[2].z) - (car.w[1].z + car.w[3].z)) / 2 / SPEC.track);
    for (let i = 0; i < 4; i++) {
      const w = car.w[i], f = i < 2, s = i & 1 ? -1 : 1, lx = s * SPEC.track / 2, lz = f ? SPEC.a : -SPEC.b, p = L.wheels[i]; if (!p) break;
      const h = w.z - (car.z - SPEC.cg + 0.019) + SPEC.radius[i] - 0.004;
      p.g.position.set(lx, h, lz); p.g.rotation.set(-climb * 0, f ? car.steer : 0, this.body.rotation.z * 0.4 - s * 0.045);
      p.spin.children[0].userData.turn = (w.turn + w.omega * lead) * s; const dim = blur * (L === this.levels[2] ? 0 : 1); p.bl.visible = dim > 0.02; p.bl.userData.blur = dim; if (p.disc) p.disc.userData.heat = Math.max(0, Math.min(1, (w.brakeT - 420) / 420));
    }
    this.lamps.set(1, 1, car.in.brake > 0.05 ? 1 : 0, rain ? (Math.sin(performance.now() * 0.025) > 0 ? 1 : 0.15) : 0);
    if (this.level === 0 && this.rim) { this.reach(car.steer); }
    if (this.levels[0]?.driver) this.levels[0].driver.visible = !inside;
    for (const c of this.casters) c.visible = d < 260;
  }

  dispose() { this.root.removeFromParent(); this.paint.dispose(); }
}
const BLUR = new THREE.CircleGeometry(0.226, 40).rotateY(Math.PI / 2), FLOOR = new THREE.PlaneGeometry(2.9, 5.6).rotateX(-Math.PI / 2);
/** Only the points, for shapes that are never seen. */
function bare(g) { const o = new THREE.BufferGeometry(); o.setAttribute('position', g.attributes.position); return o; }
export { FRONT, REAR };
