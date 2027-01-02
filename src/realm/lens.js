// Steps of light and lens that every rebuilt game shares: the film curve, the small shadows where things touch, the
// light that wraps an edge, the light that goes through soft things, and a cheap lens blur. Stage (stage.js) and
// Film (../circuit/film.js) put them in their pictures; `through` is for materials.
import * as THREE from 'three/webgpu';
import {
  Break, Fn, If, Loop, acesFilmicToneMapping, cameraPosition, convertToTexture, float, fract, getScreenPosition, getViewPosition, int, interleavedGradientNoise,
  luminance, mix, normalWorld, positionWorld, pow, screenCoordinate, screenSize, screenUV, sin, smoothstep, time, uniform, vec2, vec3, vec4,
} from 'three/tsl';

/** The strongest light of the place on screen, for materials that let it through. Stage and Film set it with the mood. */
export const key = { dir: uniform(new THREE.Vector3(0, 1, 0)), color: uniform(new THREE.Color(0, 0, 0)) };
export function setKey(dir, color, power) { key.dir.value.copy(dir).normalize(); key.color.value.copy(color).multiplyScalar(power); }

/** ACES film curve. Its toe is steep: LIFT opens the deep shadows first, so what hides in them in play can still be seen. */
const GAIN = 1.0, LIFT = 0.32;
export const aces = (c) => acesFilmicToneMapping(c.mul(smoothstep(0.30, 0, luminance(c)).mul(LIFT).add(1)), float(GAIN));

/**
 * Film grain on the finished picture: clumps of no pattern, strongest in the middle greys and nearly gone in black and
 * white, as on film. (An ordered dither here shows as a halftone screen in the shadows.)
 */
export function grain(shown, amount) {
  const s = screenCoordinate.xy.floor().add(time.mul(24).floor().mod(97).mul(vec2(13.7, 7.9))), roll = (k) => fract(sin(s.dot(vec2(12.9898 + k, 78.233 - k))).mul(43758.5453));
  const l = luminance(shown).clamp(0, 1);
  return shown.add(roll(0).add(roll(3.1)).sub(1).mul(amount).mul(l.mul(l.oneMinus()).mul(3.2).add(0.12)));
}

/**
 * Contact shadows: from each pixel a few steps toward the sun through the depth picture, to find the thing standing right
 * there. The shadow map is too coarse for the last few centimetres under a foot, a wheel or a pebble.
 * The steps are fixed in number, so a close-up costs no more than a wide shot; temporal AA smooths the jitter.
 * @param {{reach?: number, thick?: number, power?: number, steps?: number}} o metres toward the sun, how deep a thing counts as being, how dark
 * @returns {{node, reach, thick, power}} node is 1 in the light; the rest are uniforms
 */
export function contactShadows(depth, camera, sunDir, { reach = 0.32, thick = 0.22, power = 0.72, steps = 10 } = {}) {
  const o = { reach: uniform(reach), thick: uniform(thick), power: uniform(power) };
  const project = uniform(camera.projectionMatrix), invProj = uniform(camera.projectionMatrixInverse), view = uniform(camera.matrixWorldInverse);
  o.node = Fn(() => {
    const d = depth.sample(screenUV).r.toVar(), light = float(1).toVar();
    If(d.lessThan(0.9999), () => {
      const p = getViewPosition(screenUV, d, invProj).toVar(), away = p.z.negate().toVar();
      // further off a pixel is wider than the shadow: the reach grows with it, and so does the gap that counts
      const ray = view.transformDirection(sunDir).mul(o.reach.max(away.mul(0.014))).toVar(), slack = away.mul(0.0016).add(0.004).toVar(), deep = o.thick.max(away.mul(0.012)).toVar();
      const jitter = interleavedGradientNoise(screenCoordinate.xy.add(time.mul(60).floor().mod(64).mul(5.588)));
      Loop({ start: int(0), end: int(steps), type: 'int' }, ({ i }) => {
        const t = float(i).add(jitter).add(0.35).div(steps).toVar(), q = p.add(ray.mul(t)).toVar(), at = getScreenPosition(q, project).toVar();
        If(at.x.lessThan(0).or(at.x.greaterThan(1)).or(at.y.lessThan(0)).or(at.y.greaterThan(1)), () => { Break(); });
        const gap = getViewPosition(at, depth.sample(at).r, invProj).z.sub(q.z).toVar();
        If(gap.greaterThan(slack).and(gap.lessThan(deep)), () => { light.assign(t.mul(t).mul(0.75)); Break(); });
      });
    });
    return light;
  })().toVar();
  return o;
}

/** Take the contact shadow out of what the sun lights: pixels already in shade keep most of theirs, and lamps keep it all. */
export const shaded = (rgb, contact) => { const l = luminance(rgb).toVar(); return rgb.mul(float(1).sub(contact.node.oneMinus().mul(contact.power).mul(smoothstep(0.004, 0.16, l).mul(0.88).add(0.12)).mul(smoothstep(4, 1.6, l)))); };

/**
 * Rim light: the sky behind a thing spills round its edge, most when the sun is back there too. Floors are left out, or the
 * whole ground would shine toward the horizon.
 * @param {{n, v, colour, sunDir, toWorld, d}} o n and v (toward the eye) in view space, d the depth
 */
export function rim({ n, v, colour, sunDir, toWorld, d }) {
  const up = toWorld.transformDirection(n).y, edge = pow(float(1).sub(n.dot(v).clamp(0, 1)), 3.5), behind = toWorld.transformDirection(v.negate()).dot(sunDir).clamp(0, 1);
  return colour.mul(edge).mul(smoothstep(0.9, 0.55, up)).mul(smoothstep(-0.75, -0.1, up)).mul(behind.mul(1.4).add(0.35)).mul(d.lessThan(0.9999).select(1, 0));
}

/**
 * Subsurface light, to add to a material's emissiveNode: sun that enters a soft thing behind and leaves toward the eye, and
 * sun that creeps a little way past the edge of the shade. For skin, wax, rubber, leaves, sugar.
 * @param tint what colour comes out the other side @param {{thin?: number, wrap?: number, tight?: number}} [o] how much gets through, how far it creeps, how narrow the glow
 */
export function through(tint, { thin = 0.5, wrap = 0.45, tight = 3 } = {}) {
  const N = normalWorld, L = key.dir, V = cameraPosition.sub(positionWorld).normalize(), face = N.dot(L);
  const back = pow(V.dot(L.add(N.mul(0.4)).normalize().negate()).clamp(0, 1), tight), creep = face.add(wrap).div(1 + wrap).clamp(0, 1).sub(face.clamp(0, 1)).clamp(0, 1);
  return vec3(tint).mul(key.color).mul(back.add(creep.mul(0.55))).mul(thin / Math.PI);
}

/**
 * A lens blur that costs one pass: taps in a disc whose size grows away from the focus. `blur` is its widest radius in
 * pixels, and at 0 the picture is only copied. For fast games; stage.js uses three.js's heavier dof() for its close-ups.
 */
export function softLens(pic, depth, camera, focus, blur, taps = 16) {
  const src = convertToTexture(pic), invProj = uniform(camera.projectionMatrixInverse);
  const spread = (at) => { const z = getViewPosition(at, depth.sample(at).r, invProj).z.negate(); return smoothstep(0.14, 1.3, z.sub(focus).abs().div(focus.max(0.1))).mul(blur); };
  const spots = Array.from({ length: taps }, (_, i) => { const r = Math.sqrt((i + 0.5) / taps), a = i * 2.39996; return [Math.cos(a) * r, Math.sin(a) * r, r]; });
  return Fn(() => {
    const here = src.sample(screenUV).rgb.toVar(), size = spread(screenUV).toVar(), sum = here.toVar(), all = float(1).toVar();
    If(size.greaterThan(0.35), () => {
      for (const [x, y, r] of spots) {
        const at = screenUV.add(vec2(x, y).mul(size).div(screenSize)).toVar(), w = mix(0.06, 1, smoothstep(-0.3, 0.3, spread(at).sub(size.mul(r * 0.8)))).toVar();   // sharp things don't leak into the blur
        sum.addAssign(src.sample(at).rgb.mul(w)); all.addAssign(w);
      }
    });
    return vec4(sum.div(all), 1);
  })();
}
