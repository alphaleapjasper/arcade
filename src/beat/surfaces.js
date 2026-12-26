// What Pulse's stadium is made of: LED floor and walls, ring lights, black steel, and an audience lit live by the show.
import * as THREE from 'three/webgpu';
import {
  Fn, If, abs, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, exp, float, floor, fract, fwidth, getViewPosition, hash, max, min, mix, mx_noise_float,
  normalViewGeometry, normalWorldGeometry, positionGeometry, positionLocal, positionPrevious, positionWorld, pow, screenUV, sin, smoothstep, step, texture, time, uniform, uniformArray, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { material as scan } from '../realm/assets.js';

export const LANE = 1.5, HALF = LANE * 2, FRONT = -62, GROUND = -1.35;         // FRONT: where the runway meets the main stage
const colours = () => uniformArray([0, 1, 2, 3].map(() => new THREE.Color('#ffffff')), 'color'), four = () => uniformArray([0, 0, 0, 0]);
/** The show, as the shaders see it. press and flash are per lane; bands is the music's spectrum, low to high; phase counts beats. */
export const show = { lane: colours(), press: four(), flash: four(), bands: uniformArray(Array(12).fill(0)), bass: uniform(0), beat: uniform(0), phase: uniform(0), travel: uniform(0), fever: uniform(0), drop: uniform(0), volume: uniform(0.3), wave: uniform(9), energy: uniform(0.5), strobe: uniform(0), dead: uniform(0), look: uniform(0) };
/** The song's colours: its two, its warm one, and the night behind. */
export const zone = { a: uniform(new THREE.Color('#ff3df2')), b: uniform(new THREE.Color('#29e7ff')), sun: uniform(new THREE.Color('#ff8a3d')), sky: uniform(new THREE.Color('#12022e')) };
const mask = attribute('color', 'vec3'), noise = (p) => mx_noise_float(p), TAU = 6.2832;
const own = (key, value, kind) => uniform(value, kind).onObjectUpdate(({ object }) => object.userData[key] ?? value);
// light on light: it adds and never covers
export const additive = (o = {}) => new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, side: THREE.DoubleSide, ...o });

// ------------------------------------------------------------------ hard things
export function alloy(level = 0.42, rough = 0.34) { const m = new THREE.MeshStandardNodeMaterial({ metalness: 1 }), g = positionGeometry, p = noise(g.mul(5)).mul(0.5).add(0.5); m.colorNode = vec4(vec3(level).mul(p.mul(0.25).add(0.85)).mul(mask.r.mul(0.75).add(0.25)), 1); m.roughnessNode = float(rough).add(p.mul(0.14)); m.aoNode = mask.r; return m; }
/** Road-worn black: paint over wood or steel, rubbed grey at the corners. */
export function black(level = 0.016, rough = 0.52) { const m = new THREE.MeshStandardNodeMaterial(), g = positionGeometry, grain = noise(g.mul(21)).mul(0.5).add(0.5), worn = smoothstep(0.66, 0.90, mask.g.add(noise(g.mul(3)).mul(0.14))); m.colorNode = vec4(mix(vec3(level), vec3(0.10, 0.095, 0.09), worn.mul(0.8)).mul(mask.r.mul(0.8).add(0.2)), 1); m.roughnessNode = float(rough).add(grain.mul(0.14)); m.aoNode = mask.r; return m; }
export function grille() { const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.7 }), g = positionGeometry, h = sin(g.x.mul(260)).mul(sin(g.z.add(g.y).mul(260))), near = smoothstep(9, 3, positionWorld.sub(cameraPosition).length()); m.colorNode = vec4(vec3(0.030).mul(mix(float(1), smoothstep(-0.2, 0.4, h).mul(1.3).add(0.15), near)).mul(mask.r), 1); m.roughnessNode = float(0.5); return m; }
export function rubber() { const m = new THREE.MeshStandardNodeMaterial(); m.colorNode = vec4(vec3(0.012).mul(mask.r), 1); m.roughnessNode = float(0.62); return m; }
export function cloth() { const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, side: THREE.DoubleSide }), p = positionWorld, fold = sin(p.x.add(p.z).mul(9).add(noise(vec3(p.x.add(p.z).mul(1.3), p.y.mul(0.3), 1)).mul(5))); m.colorNode = vec4(vec3(0.006).mul(fold.mul(0.4).add(0.8)), 1); return m; }
export function tarmac() { const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 }); m.colorNode = vec4(0.006, 0.006, 0.007, 1); return m; }

/** The drum pads: rubber heads that own a lane, sink when you press and light when you hit. */
export function drum() { const m = new THREE.MeshPhysicalNodeMaterial({ sheen: 0.3 }), i = own('lane', 0).toInt(), g = positionGeometry, r = g.xz.length(), press = show.press.element(i), flash = show.flash.element(i), push = vec3(0, press.mul(-0.05), 0); m.positionNode = Fn(() => { positionPrevious.addAssign(push); return positionLocal.add(push); })(); m.colorNode = vec4(vec3(0.022).mul(mask.r).mul(noise(g.mul(60)).mul(0.3).add(1)), 1); m.roughnessNode = float(0.55); m.emissiveNode = show.lane.element(i).mul(flash.mul(2.0).add(press.mul(0.45)).add(0.03)).mul(smoothstep(0.46, 0.05, r).mul(0.8).add(0.2)); return m; }
export function halo() { const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.4 }), i = own('lane', 0).toInt(), c = show.lane.element(i); m.colorNode = vec4(0.05, 0.05, 0.05, 1); m.emissiveNode = mix(c, vec3(1), show.flash.element(i).mul(0.5).add(0.08)).mul(show.press.element(i).mul(1.0).add(show.flash.element(i).mul(2.4)).add(show.beat.mul(0.25)).add(0.95)); return m; }

// ------------------------------------------------------------------ what comes at you. The colour of each one rides on its instance, already times its power.
/** A frosted tube with light in it: hot along the crown, the colour thick at the sides. */
export function tube() { const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.35, clearcoat: 0.7, clearcoatRoughness: 0.15 }), c = attribute('tint', 'vec3'), k = max(c.r, max(c.g, c.b)).max(0.0001), hue = c.div(k), t = abs(normalViewGeometry.z); m.colorNode = vec4(0.10, 0.10, 0.10, 1); m.emissiveNode = mix(hue.mul(hue).mul(1.5), mix(hue, vec3(1), 0.10).mul(2.5), pow(t, 1.4)).add(vec3(pow(t, 9).mul(0.5))).mul(k); return m; }
/** Smoked glass inside the ring; it only shows the tube's own light. */
export function smoke() { const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03 }), c = attribute('tint', 'vec3'), r = positionGeometry.xz.length().div(0.374); m.colorNode = vec4(0.004, 0.004, 0.005, 1); m.emissiveNode = c.mul(pow(r, 3).mul(0.34).add(0.015)); return m; }
export function rod() { const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.12 }), c = attribute('tint', 'vec3'), k = max(c.r, max(c.g, c.b)).max(0.0001), hue = c.div(k), t = abs(normalViewGeometry.z), run = pow(sin(positionWorld.z.mul(1.5).sub(time.mul(14))).mul(0.5).add(0.5), 5); m.colorNode = vec4(0.10, 0.10, 0.10, 1); m.emissiveNode = mix(hue.mul(hue).mul(0.6), mix(hue, vec3(1), 0.08).mul(1.1), pow(t, 1.5)).mul(k).add(hue.mul(run).mul(k.sub(1).max(0)).mul(2.2)); return m; }
export function burnt() { const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.5 }), g = positionGeometry; m.colorNode = vec4(vec3(0.026, 0.024, 0.024).mul(noise(g.mul(9)).mul(0.5).add(1)).mul(mask.r), 1); m.roughnessNode = noise(g.mul(14)).mul(0.25).add(0.5); return m; }
export function hot() { const m = new THREE.MeshBasicNodeMaterial(), z = step(0.35, fract(sin(floor(time.mul(17)).add(positionGeometry.x.mul(9))).mul(43758.5))); m.colorNode = vec4(vec3(1, 0.10, 0.04).mul(z.mul(2.2).add(0.4)), 1); return m; }

// ------------------------------------------------------------------ light you can walk on
/** The runway: LED tiles under scuffed glass. Lane lines, held lanes, hits and the beat run through its pixels. */
export function runway() {
  const m = new THREE.MeshStandardNodeMaterial(), p = positionWorld, r = vec2(p.x, p.z.sub(show.travel)), S = scan('concrete_floor_02'), n = texture(S.n, p.xz.mul(0.31)), scuff = texture(S.a, p.xz.mul(0.17)).a, ahead = p.z.negate(), on = step(abs(p.x), HALF + 0.05), d = p.sub(cameraPosition).length();
  const x = p.x.div(LANE).add(2), id = clamp(floor(x), 0, 3).toInt(), f = fract(x), mine = show.lane.element(id), px = fwidth(p.x).mul(0.9);
  const near = abs(x.sub(floor(x.add(0.5)))).mul(LANE), k = clamp(floor(x.add(0.5)), 0, 4), lineC = mix(show.lane.element(clamp(k.sub(1), 0, 3).toInt()), show.lane.element(clamp(k, 0, 3).toInt()), 0.5), dash = mix(1, step(fract(r.y.mul(1 / 5)), 0.62), step(1.5, k).mul(step(k, 2.5)));
  const thread = smoothstep(max(float(0.040), px).add(px), max(float(0.030), px.mul(0.6)), near), lines = lineC.mul(thread.mul(0.95).add(exp(near.mul(-8)).mul(0.05))).mul(dash).mul(show.beat.mul(0.35).add(0.75)).mul(show.fever.mul(0.4).add(1));
  const across = smoothstep(0.5, 0.36, abs(f.sub(0.5))), held = mine.mul(show.press.element(id)).mul(exp(ahead.max(0).mul(-0.13))).mul(across).mul(0.32), burst = mine.mul(show.flash.element(id)).mul(exp(vec2(f.sub(0.5).mul(LANE * 0.9), ahead.mul(0.55)).length().mul(-2.0))).mul(0.95);
  const wave = smoothstep(1.3, 0, abs(ahead.sub(show.wave.mul(30)))).mul(exp(show.wave.mul(-2.4))).mul(mix(0.12, 0.7, show.drop)), drift = smoothstep(0.12, 0.62, noise(vec3(r.x.mul(0.35), r.y.mul(0.07), 4))).mul(0.045).mul(show.energy.add(0.4));
  // the pixels themselves, until they are too far to tell apart; a dark joint round every tile
  const cell = fract(p.xz.mul(22)).sub(0.5), dot_ = mix(smoothstep(0.46, 0.22, max(abs(cell.x), abs(cell.y))).mul(1.9), 1, smoothstep(5, 13, d)), joint = smoothstep(0.012, 0.004, min(abs(fract(p.x.div(LANE).add(0.5)).sub(0.5)).mul(LANE), abs(fract(p.z.div(1.5)).sub(0.5)).mul(1.5))).mul(smoothstep(26, 8, d));
  const glow = lines.add(held).add(burst).add(mine.mul(wave)).add(mix(zone.a, zone.b, noise(vec3(r.x.mul(0.2), r.y.mul(0.05), 9)).mul(0.5).add(0.5)).mul(drift)).mul(dot_).mul(on).mul(joint.oneMinus());
  const xy = n.xy.mul(2).sub(1).mul(0.045); m.normalNode = cameraViewMatrix.transformDirection(vec3(xy.x, 1, xy.y).normalize()); m.colorNode = vec4(vec3(0.010, 0.010, 0.012).mul(joint.mul(-0.6).add(1)), 1); m.emissiveNode = glow.mul(show.dead.mul(0.85).oneMinus()); m.roughnessNode = smoothstep(0.30, 0.85, scuff).mul(0.07).add(n.b.mul(0.05)).add(0.12).add(joint.mul(0.4)); return m;
}

/** What the screens play. p: metres from the middle of the big screen. One picture per song. */
const picture = Fn(([p]) => {
  const q = p.div(17).toVar(), t = time, B = show.beat, E = show.energy, c = vec3(0).toVar(), A = zone.a, Z = zone.b, W = zone.sun;
  If(show.look.lessThan(0.5), () => {                                                // Neon Drive: a sun going down over a grid
    const s = q.sub(vec2(0, 0.08)), r = s.length(), bars = step(fract(s.y.mul(9).sub(t.mul(0.25))), smoothstep(-0.28, 0.24, s.y).mul(0.8).add(0.25)), sun = smoothstep(0.335, 0.33, r).mul(mix(1, bars, step(s.y, 0.12))), hy = q.y.add(0.20), g = q.x.div(hy.min(-0.004)).mul(0.9), z = float(0.12).div(hy.min(-0.004)).add(t.mul(1.6));
    c.assign(mix(A.mul(0.22), zone.sky.mul(1.2), smoothstep(-0.2, 0.5, q.y))); c.addAssign(mix(A, W.mul(1.3), smoothstep(-0.25, 0.3, s.y)).mul(sun).mul(B.mul(0.4).add(1.05))); c.addAssign(A.mul(exp(r.mul(-4.2))).mul(0.5));
    const line = smoothstep(0.90, 0.99, max(abs(fract(g).sub(0.5)).mul(2), abs(fract(z).sub(0.5)).mul(2))); c.assign(mix(c, zone.sky.mul(0.4).add(Z.mul(line.mul(1.1).add(exp(hy.mul(9)).mul(0.25)))), step(hy, 0)));
  }).ElseIf(show.look.lessThan(1.5), () => {                                         // Starlight Run: flying through stars
    const a = q.y.atan(q.x), r = q.length(), s1 = hash(floor(a.mul(38).add(40))), d = fract(s1.mul(7).add(float(0.09).div(r.max(0.02))).add(t.mul(s1.mul(0.4).add(0.35)))), star = smoothstep(0.93, 1, d).mul(smoothstep(0.5, 0.2, abs(fract(a.mul(38)).sub(0.5)))).mul(smoothstep(0.03, 0.4, r));
    c.assign(mix(zone.sky.mul(1.5), A.mul(0.55), exp(r.mul(-3.4)))); c.addAssign(mix(A, vec3(1), 0.55).mul(star).mul(2.4)); c.addAssign(Z.mul(smoothstep(0.05, 0, abs(r.sub(fract(show.phase.mul(0.5)).mul(1.5))))).mul(0.8)); c.addAssign(W.mul(exp(r.mul(-9))).mul(B.add(0.6)));
  }).ElseIf(show.look.lessThan(2.5), () => {                                         // Overdrive: red arrows and heat
    const v = abs(q.x).mul(1.1).sub(q.y.mul(0.0).add(abs(q.y)).mul(0.7)).sub(t.mul(1.1)), arrow = smoothstep(0.44, 0.5, abs(fract(v.mul(2.6)).sub(0.5)).add(0.18)), heat = noise(vec3(q.x.mul(3), q.y.mul(2.2).sub(t.mul(1.8)), t.mul(0.4))).mul(0.5).add(0.5), block = step(0.82, hash(floor(q.x.mul(14)).add(floor(q.y.mul(18)).mul(31)).add(floor(show.phase.mul(2)).mul(7)).add(500)));
    c.assign(mix(A.mul(0.10), A.mul(0.9), arrow.mul(heat.mul(0.7).add(0.3)))); c.addAssign(W.mul(pow(heat, 4)).mul(smoothstep(0.35, -0.5, q.y)).mul(2.2)); c.addAssign(mix(Z, vec3(1), 0.3).mul(block).mul(B).mul(0.8));
  }).ElseIf(show.look.lessThan(3.5), () => {                                         // Bloom: petals opening on the beat
    const a = q.y.sub(0.04).atan(q.x), r = q.sub(vec2(0, 0.04)).length(), open = fract(show.phase.mul(0.25)), petals = (n, w, s) => smoothstep(0.10, 0, abs(r.sub(cos(a.mul(n).add(t.mul(w))).mul(0.13).add(s)))); c.assign(mix(zone.sky.mul(1.4), Z.mul(0.35), exp(r.mul(-2.2))));
    c.addAssign(A.mul(petals(6, 0.3, 0.30)).mul(0.9)); c.addAssign(Z.mul(petals(6, -0.25, open.mul(0.9).add(0.1))).mul(open.oneMinus()).mul(1.2)); c.addAssign(mix(A, vec3(1), 0.4).mul(petals(12, 0.6, 0.15)).mul(B.mul(0.8).add(0.4))); c.addAssign(W.mul(exp(r.mul(-8))).mul(1.1));
  }).Else(() => {                                                                    // Circuit Breaker: current finding its way
    const g = q.mul(9), i = floor(g), f = fract(g).sub(0.5), flip = step(0.5, hash(i.x.mul(17).add(i.y.mul(57)).add(900))).mul(2).sub(1), u = vec2(f.x.mul(flip), f.y), l = min(abs(u.sub(0.5).length().sub(0.5)), abs(u.add(0.5).length().sub(0.5))), run = pow(sin(i.x.mul(1.7).add(i.y.mul(2.3)).add(u.x.add(u.y).mul(3)).sub(t.mul(5))).mul(0.5).add(0.5), 6);
    c.assign(zone.sky.mul(1.2)); c.addAssign(A.mul(smoothstep(0.09, 0.03, l)).mul(0.42)); c.addAssign(mix(Z, vec3(1), 0.3).mul(smoothstep(0.10, 0.02, l)).mul(run).mul(1.6).mul(E.add(0.5))); c.addAssign(A.mul(exp(l.mul(-9))).mul(0.14)); c.addAssign(Z.mul(step(0.9, hash(i.x.add(i.y.mul(91)).add(floor(show.phase)).add(300)))).mul(B).mul(0.5));
  });
  return c;
});
const played = (p) => { const c = picture(p), lit = c.mul(show.beat.mul(0.18).add(0.80).add(show.fever.mul(0.18)).add(show.drop.mul(0.35))); return mix(lit.add(show.strobe.mul(0.10)), vec3(0.24, 0.012, 0.010).mul(hash(floor(p.y.mul(3)).add(floor(time.mul(20)).mul(13)).add(2000)).mul(0.6).add(0.4)), show.dead); };
/** A screen: `at` moves the picture, `zoom` sizes it, `bars` lays the song's spectrum over it. */
export function screen({ at = [0, 0], zoom = 1, bars = false, power = 1.15 } = {}) {
  const m = new THREE.MeshBasicNodeMaterial(), g = positionGeometry, p = vec2(g.x, g.y), panel = smoothstep(0.02, 0.05, min(abs(fract(p.x.add(0.5)).sub(0.5)), abs(fract(p.y.add(0.5)).sub(0.5)))).mul(0.10).add(0.90); let c = played(p.mul(zoom).add(vec2(...at)));
  if (bars) { const t = uv().mul(vec2(12, 1)), col = floor(t.x), h = show.bands.element(clamp(col, 0, 11).toInt()).mul(0.8).add(0.03), cell = step(abs(fract(t.x).sub(0.5)), 0.38).mul(step(abs(fract(t.y.mul(26)).sub(0.5)), 0.36)); c = mix(c.mul(0.22), mix(zone.b, zone.a, t.y).mul(1.5), step(t.y, h).mul(cell).mul(show.dead.oneMinus())); }
  m.colorNode = vec4(c.mul(panel).mul(power), 1); return m;
}
/** LED strip: a colour that breathes with the bass. */
export function strip(which = 'a', power = 1.6) { const m = new THREE.MeshBasicNodeMaterial(), p = positionWorld, run = pow(sin(p.x.add(p.z).mul(0.5).sub(time.mul(5))).mul(0.5).add(0.5), 3); m.colorNode = vec4(mix(zone[which], vec3(1), show.strobe.mul(0.7)).mul(run.mul(0.6).add(0.45).add(show.bass.mul(0.7))).mul(power).mul(show.dead.mul(0.9).oneMinus()), 1); return m; }
export function lamp() { const m = new THREE.MeshBasicNodeMaterial(); m.colorNode = vec4(mix(vec3(0.035, 0.028, 0.020), vec3(1, 0.80, 0.52).mul(7), max(show.strobe, show.drop.mul(show.beat).mul(0.7))), 1); return m; }
export function lens() { const m = new THREE.MeshBasicNodeMaterial(), c = attribute('tint', 'vec3'); m.colorNode = vec4(c.mul(5).add(0.01), 1); return m; }

/** The night over the stadium, warmed by what is burning below. */
export function night() { const d = normalWorldGeometry.normalize(), up = d.y.max(0), cloud = smoothstep(-0.15, 0.75, noise(vec3(d.x.div(up.add(0.22)).mul(1.5), d.z.div(up.add(0.22)).mul(1.5), time.mul(0.01)))), glow = exp(up.mul(-5.5)).mul(smoothstep(0.4, -1, d.z).mul(0.8).add(0.2)); return vec4(mix(zone.sky.mul(0.10), vec3(0.004, 0.005, 0.010), smoothstep(0, 0.6, up)).add(mix(zone.a, zone.b, 0.4).mul(glow).mul(cloud.mul(0.7).add(0.35)).mul(show.energy.mul(0.06).add(0.05))), 1); }

// ------------------------------------------------------------------ people
const PEOPLE = 12, STEPS = 8, SCALE = [1.6, 0.75, 0.8];
/**
 * One of the twelve people of crowd.py on a card. The sheet holds three lightings: the stage's glare, a beam from
 * above, the runway's glow. Each is coloured here by what the show is doing where that person stands.
 * aSpot: x, y, z, size. aWho: person when calm, person when wild, when they go wild 0..1, offset in the beat; the sign of size flips them.
 * phones: a texel per person and step: middle and half size of a phone's screen.
 */
export function people(sheet, phones, { cut = 0.42 } = {}) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), spot = attribute('aSpot', 'vec4'), who = attribute('aWho', 'vec4'), size = abs(spot.w), q = positionGeometry.xy, wild = step(who.z, show.energy.mul(0.85).add(show.fever.mul(0.25)).add(show.drop.mul(0.6))), one = mix(who.x, who.y, wild), late = fract(show.phase.add(who.w)), hop = abs(sin(late.mul(3.1416))).mul(wild).mul(show.energy.mul(0.05).add(show.drop.mul(0.16)));
  const eye = cameraPosition.xz.sub(spot.xz).normalize(), side = vec3(eye.y, 0, eye.x.negate()), at = spot.xyz.add(side.mul(q.x.mul(1.376).mul(size))).add(vec3(0, q.y.mul(1.72).add(1.66).mul(size).add(hop), 0)); m.positionNode = Fn(() => { positionPrevious.assign(at); return at; })();
  const V = varying(vec4(one, late.mul(STEPS), sign(spot.w), who.z)), P = varying(spot.xyz), t = vec2(uv().x.sub(0.5).mul(V.z).add(0.5).clamp(0.004, 0.996), uv().y.clamp(0.004, 0.996)), cell = (s) => vec2(t.x.add(V.x).div(PEOPLE), float(1).sub(s.mod(STEPS).add(1).sub(t.y).div(STEPS))), a = texture(sheet, cell(floor(V.y))), b = texture(sheet, cell(floor(V.y).add(1))), s = mix(a, b, smoothstep(0.35, 0.65, fract(V.y)));
  const e = s.rgb.mul(s.rgb).mul(vec3(...SCALE)), near = exp(P.z.sub(FRONT).negate().div(-30)), wall = mix(zone.a, zone.sun, noise(vec3(P.x.mul(0.05), time.mul(0.3), 3)).mul(0.3).add(0.25)).mul(show.beat.mul(0.4).add(0.6)).mul(near.mul(1.5).add(0.62));
  const sweep = (k, w) => smoothstep(0.24, 0.52, noise(vec3(P.x.mul(0.10).add(sin(time.mul(w).add(k)).mul(1.6)), P.z.mul(0.07).add(time.mul(w * 0.6)), k))), beams = zone.a.mul(sweep(2, 0.7)).add(zone.b.mul(sweep(7, 0.9))).mul(show.energy.mul(0.9).add(show.fever.mul(0.6)).add(0.25)), lane = clamp(P.x.div(LANE).add(2), 0, 3).toInt(), floor_ = mix(show.lane.element(lane), vec3(1), 0.12).mul(exp(abs(P.x).sub(HALF).mul(-0.22))).mul(show.flash.element(lane).mul(exp(abs(P.z).mul(-0.16))).mul(3.4).add(0.45));
  const flash = vec3(1, 0.92, 0.82).mul(show.strobe).mul(1.0), k = texture(phones, vec2(floor(V.x).add(0.5).div(PEOPLE), floor(V.y).mod(STEPS).add(0.5).div(STEPS))), f = abs(t.sub(k.xy)).div(k.zw.max(0.001)).min(2), phone = step(max(f.x, f.y), 1).mul(step(0.0002, k.z));
  m.colorNode = vec4(e.r.mul(wall.add(flash)).mul(1.15).add(e.g.mul(beams.mul(2.6).add(flash).add(zone.b.mul(zone.b).mul(0.10)).add(zone.sky.mul(0.5)).add(0.008))).add(e.b.mul(floor_).mul(2.6)).add(mix(vec3(0.75, 0.85, 1), picture(vec2(f.x, f.y).mul(4)), 0.7).mul(phone).mul(0.62)), 1); m.opacityNode = s.a; m.alphaTest = cut; return m;
}
const sign = (v) => step(0, v).mul(2).sub(1);
/** Torches held up in the dark: they come out when the song is quiet. */
export function torches() { const m = additive({ depthTest: true }), at = attribute('aSpot', 'vec4'), on = smoothstep(0.55, 0.25, show.energy.add(at.w.mul(0.3))).mul(0.85).add(0.15), sway = vec3(sin(show.phase.mul(3.1416).add(at.w.mul(TAU))).mul(0.12), 0, 0), c = cameraViewMatrix.mul(vec4(at.xyz.add(sway), 1)), d = c.z.negate(), r = positionGeometry.xy.length(); m.vertexNode = cameraProjectionMatrix.mul(c.add(vec4(positionGeometry.xy.mul(max(float(0.05), d.mul(0.0030))), 0, 0))); m.colorNode = vec4(vec3(0.85, 0.93, 1).mul(exp(r.mul(r).mul(-7))).mul(on).mul(step(0.25, fract(at.w.mul(77)).add(sin(time.mul(at.w.mul(3).add(1))).mul(0.2)))).mul(1.6), 0); return m; }

// ------------------------------------------------------------------ beams
/** Shafts from the moving lights. aFrom: xyz, power. aTo: direction, length. tint: colour. Drawn over the picture, hidden by what stands in front. */
export function shaft(stage) {
  const m = additive(), from = attribute('aFrom', 'vec4'), to = attribute('aTo', 'vec4'), tint = attribute('tint', 'vec3'), g = positionGeometry, along = g.y, mid = from.xyz.add(to.xyz.mul(along.mul(to.w))), eye = cameraPosition.sub(mid), side = to.xyz.cross(eye).normalize(), wide = along.mul(to.w).mul(0.030).add(0.13), at = mid.add(side.mul(g.x.mul(wide).mul(2.2)));
  m.vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(at, 1))); const P = varying(at), O = varying(from.xyz), D = varying(to.xyz).normalize(), far = P.sub(O).dot(D).max(0), x = P.sub(O).cross(D).length().div(far.mul(0.030).add(0.13)), y = far.div(varying(to.w)), k = varying(from.w), len = varying(to.w), c = varying(tint), vz = varying(cameraViewMatrix.mul(vec4(at, 1)).z), z = getViewPosition(screenUV, stage.depth.sample(screenUV).r, uniform(stage.camera.projectionMatrixInverse)).z;
  const facing = varying(to.xyz.dot(cameraPosition.sub(from.xyz).normalize()).max(0)), haze = noise(P.mul(vec3(0.16, 0.22, 0.16)).add(vec3(time.mul(0.35), time.mul(-0.12), 0))).mul(0.55).add(0.75), core = exp(x.mul(x).mul(-5.5)).add(exp(x.mul(x).mul(-26)).mul(0.9)), fall = float(1).div(y.mul(len).mul(0.055).add(1)).mul(smoothstep(1, 0.6, y));
  m.colorNode = vec4(mix(c, vec3(1), core.mul(0.12)).mul(core).mul(fall).mul(haze).mul(k).mul(pow(facing, 10).mul(2.2).add(0.42)).mul(smoothstep(0, 1.2, vz.sub(z))), 0); return m;
}
/** The glare of a lamp that is turned your way. */
export function glare(stage) { const m = additive(), from = attribute('aFrom', 'vec4'), to = attribute('aTo', 'vec4'), tint = attribute('tint', 'vec3'), c = cameraViewMatrix.mul(vec4(from.xyz, 1)), facing = to.xyz.dot(cameraPosition.sub(from.xyz).normalize()).max(0), hit = pow(facing, 26), size = hit.mul(3.4).add(0.35); m.vertexNode = cameraProjectionMatrix.mul(c.add(vec4(positionGeometry.xy.mul(size), 0.4, 0))); const q = varying(positionGeometry.xy), r = q.length(), z = getViewPosition(screenUV, stage.depth.sample(screenUV).r, uniform(stage.camera.projectionMatrixInverse)).z, star = exp(abs(q.y).mul(-46)).mul(exp(abs(q.x).mul(-3.2))).mul(0.5); m.colorNode = vec4(mix(varying(tint), vec3(1), 0.45).mul(varying(from.w)).mul(exp(r.mul(-6.5)).mul(smoothstep(1, 0.6, r)).add(star)).mul(varying(hit).mul(5).add(0.5)).mul(smoothstep(-1.4, 0, varying(c.z).sub(z).add(0.6))), 0); return m; }
