// The shared look: renderer setup and one post-processing chain (occlusion, contact shadows, lens blur, bloom, ACES film,
// chromatic aberration, vignette, film grain, SMAA), scaled to the quality tier.
import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, ChromaticAberrationEffect, VignetteEffect,
  NoiseEffect, SMAAEffect, BlendFunction, ToneMappingEffect, ToneMappingMode, KernelSize,
  HueSaturationEffect, BrightnessContrastEffect, Effect, EffectAttribute,
} from 'postprocessing';
import { detail } from './proc/photo.js';
import { quality } from './quality.js';
import { recordDraw } from './perf.js';

detail.full = quality.tier >= 1;
export { showLoadError } from './loaderror.js';
import { showLoadError } from './loaderror.js';

/**
 * Small shadows where things touch: a few steps toward the sun through the depth picture. The shadow map is too coarse for
 * the last few centimetres under a foot or a wheel. Only what is lit loses light, so glowing things stay as they are.
 */
class ContactEffect extends Effect {
  constructor(camera, sun, { reach = 0.4, thick = 0.35, power = 0.55 } = {}) {
    const steps = quality.tier >= 2 ? 8 : 5;
    super('ContactEffect', /* glsl */`
      uniform mat4 uProject, uInverse; uniform vec3 uSun, uShape;
      vec3 seen(vec2 at) { vec4 v = uInverse * vec4(vec3(at, readDepth(at)) * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
      void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
        outputColor = inputColor; if (depth > 0.9999) return;
        vec3 p = seen(uv); float away = -p.z, slack = away * 0.002 + 0.004, deep = max(uShape.y, away * 0.012), shade = 0.0;
        vec3 ray = uSun * max(uShape.x, away * 0.014);
        float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        for (int i = 0; i < ${steps}; i++) {
          float t = (float(i) + 0.3 + j * 0.7) / ${steps}.0; vec3 q = p + ray * t; vec4 c = uProject * vec4(q, 1.0); vec2 at = c.xy / c.w * 0.5 + 0.5;
          if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) break;
          float gap = seen(at).z - q.z; if (gap > slack && gap < deep) { shade = 1.0 - t * t * 0.75; break; }
        }
        float l = luminance(inputColor.rgb); outputColor.rgb *= 1.0 - shade * uShape.z * (smoothstep(0.004, 0.16, l) * 0.88 + 0.12) * (1.0 - smoothstep(1.0, 2.2, l));
      }`, { attributes: EffectAttribute.DEPTH, uniforms: new Map([['uProject', new THREE.Uniform(camera.projectionMatrix)], ['uInverse', new THREE.Uniform(camera.projectionMatrixInverse)], ['uSun', new THREE.Uniform(new THREE.Vector3(0, 1, 0))], ['uShape', new THREE.Uniform(new THREE.Vector3(reach, thick, power))]]) });
    this.eye = camera; this.sun = sun;
  }
  update() { this.uniforms.get('uSun').value.copy(this.sun.position).sub(this.sun.target?.position || ORIGIN).normalize().transformDirection(this.eye.matrixWorldInverse); }
}
const ORIGIN = new THREE.Vector3();

/** A light lens blur: taps in a disc that grows away from the focus. `blur` is its widest radius in pixels. */
class LensEffect extends Effect {
  constructor(camera) {
    super('LensEffect', /* glsl */`
      uniform vec2 uLens, uRange;
      float away(vec2 at) { float z = readDepth(at) * 2.0 - 1.0; return 2.0 * uRange.x * uRange.y / (uRange.y + uRange.x - z * (uRange.y - uRange.x)); }
      float spread(vec2 at) { return smoothstep(0.14, 1.3, abs(away(at) - uLens.x) / uLens.x) * uLens.y; }
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        float size = spread(uv), all = 1.0; vec3 sum = inputColor.rgb; outputColor = inputColor; if (size < 0.35) return;
        for (int i = 0; i < 14; i++) { float r = sqrt((float(i) + 0.5) / 14.0), a = float(i) * 2.39996; vec2 at = uv + vec2(cos(a), sin(a)) * r * size * texelSize;
          float w = mix(0.06, 1.0, smoothstep(-0.3, 0.3, spread(at) - size * r * 0.8)); sum += texture2D(inputBuffer, at).rgb * w; all += w; }
        outputColor.rgb = sum / all;
      }`, { attributes: EffectAttribute.DEPTH | EffectAttribute.CONVOLUTION, uniforms: new Map([['uLens', new THREE.Uniform(new THREE.Vector2(10, 0))], ['uRange', new THREE.Uniform(new THREE.Vector2(0.1, 100))]]) });
    this.eye = camera;
  }
  update() { this.uniforms.get('uRange').value.set(this.eye.near, this.eye.far); }
}

export function makeRenderer(canvas, { alpha = false } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, alpha, stencil: false, depth: true, powerPreference: 'high-performance',
    });
  } catch (err) {
    showLoadError('This game needs 3D graphics (WebGL), and this browser can\'t start them. '
      + 'Turn on hardware acceleration in your browser settings, or try another browser.');
    throw err;
  }
  renderer.setPixelRatio(quality.pixelRatio());
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;   // tone mapping happens in the effect chain
  renderer.info.autoReset = false;               // counted per frame in render() below
  return renderer;
}

/**
 * opts: bloom {intensity, threshold, smoothing, radius}, chroma (offset px), vignette (darkness),
 * noise (opacity), toneMapping (ACES by default),
 * ao {radius, intensity, falloff, tier}: screen-space ambient occlusion (N8AO) from that tier up (1 unless it says 2:
 *   phones sit on tier 1, where it adds a third to a frame, so a game that never had it there leaves it to the contact shadows),
 * grade {saturation, contrast, brightness}: a light colour grade after tone mapping.
 * sun: the light that casts contact shadows (tiers 1 and 2), contact {reach, thick, power}: their shape.
 * lens: true for a blur away from the focus on tier 2; set it with api.focus(distance, pixels).
 */
export function makeComposer(renderer, scene, camera, opts = {}) {
  const msaa = renderer.capabilities.isWebGL2 !== false ? Math.min(4, renderer.capabilities.maxSamples || 0) : 0;
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: Math.min(msaa, quality.samples()) });
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
  // N8AO is large (about 100 kB gzipped), so it is loaded only by the games that ask for it, and only
  // once the quality tier can use it: tier 0 (budget phones) never downloads it
  let ao = null, aoLoad = null;
  const loadAo = () => (aoLoad ??= import('n8ao').then(({ N8AOPostPass }) => {
    ao = new N8AOPostPass(scene, camera, 1, 1);
    Object.assign(ao.configuration, {
      aoRadius: opts.ao.radius ?? 1.2, distanceFalloff: opts.ao.falloff ?? 0.6, intensity: opts.ao.intensity ?? 2.5,
      gammaCorrection: false, halfRes: true,
    });
    composer.addPass(ao, 1);
    api.ao = ao;
    api.applyTier(quality.tier);
  }).catch((err) => console.warn('ao:', err)));
  const aoFrom = opts.ao?.tier ?? 1, aoReady = opts.ao && quality.tier >= aoFrom ? loadAo() : Promise.resolve();
  const b = opts.bloom || {};
  const bloom = new BloomEffect({
    intensity: b.intensity ?? 1.4,
    luminanceThreshold: b.threshold ?? 0.75,
    luminanceSmoothing: b.smoothing ?? 0.25,
    mipmapBlur: true,
    radius: b.radius ?? 0.72,
    levels: 7,
  });
  const chroma = new ChromaticAberrationEffect({ offset: new THREE.Vector2(0, 0), radialModulation: true, modulationOffset: 0.25 });
  const vignette = new VignetteEffect({ darkness: opts.vignette ?? 0.55, offset: 0.3 });
  const noise = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
  noise.blendMode.opacity.value = opts.noise ?? 0.06;
  // what the light and the lens do, before the film sees it
  const contact = opts.sun ? new EffectPass(camera, new ContactEffect(camera, opts.sun, opts.contact)) : null, lens = opts.lens ? new LensEffect(camera) : null, lensPass = lens && new EffectPass(camera, lens);
  if (contact) composer.addPass(contact);
  if (lensPass) composer.addPass(lensPass);
  const tone = new ToneMappingEffect({ mode: opts.toneMapping ?? ToneMappingMode.ACES_FILMIC });
  const grade = [];
  if (opts.grade) {
    grade.push(new HueSaturationEffect({ saturation: opts.grade.saturation ?? 0 }));
    grade.push(new BrightnessContrastEffect({ brightness: opts.grade.brightness ?? 0, contrast: opts.grade.contrast ?? 0 }));
  }
  const effects = new EffectPass(camera, bloom, tone, ...grade, vignette, noise);
  composer.addPass(effects);
  const chromaPass = new EffectPass(camera, chroma);
  composer.addPass(chromaPass);
  const smaa = new EffectPass(camera, new SMAAEffect());
  composer.addPass(smaa);

  // Only the last enabled pass may draw to the screen. Passes switch on and off (chroma kicks,
  // SMAA by quality tier), so re-pick it whenever that changes.
  const fixOutput = () => {
    const on = composer.passes.filter((p) => p.enabled);
    composer.passes.forEach((p) => { p.renderToScreen = false; });
    if (on.length) on[on.length - 1].renderToScreen = true;
  };

  const api = {
    composer, bloom, chroma, vignette, noise, renderPass, ao, aoReady,
    baseBloom: bloom.intensity, contact,
    /** Where the lens is sharp, in units of the scene, and how many pixels wide it blurs elsewhere. */
    focus(distance, blur = 1.5) { if (!lens) return; lens.uniforms.get('uLens').value.set(Math.max(0.1, distance), blur); const want = blur > 0.05 && quality.tier >= 2; if (lensPass.enabled !== want) { lensPass.enabled = want; fixOutput(); } },
    chromaAmount: 0,
    setChroma(px) {
      this.chromaAmount = px;
      const s = 1 / Math.max(1, renderer.domElement.width);
      chroma.offset.set(px * s, px * s * 0.6);
      const want = px > 0.01;
      if (chromaPass.enabled !== want) { chromaPass.enabled = want; fixOutput(); }
    },
    applyTier(tier) {
      renderer.setPixelRatio(quality.pixelRatio());
      const want = Math.min(msaa, quality.samples());
      if (composer.multisampling !== want) composer.multisampling = want;
      composer.setSize();
      bloom.mipmapBlurPass.levels = tier >= 2 ? 7 : tier === 1 ? 5 : 4;
      bloom.resolution.scale = tier >= 2 ? 0.5 : 0.35;
      smaa.enabled = true;
      if (contact) contact.enabled = tier >= 1;
      if (lensPass) lensPass.enabled = tier >= 2 && lens.uniforms.get('uLens').value.y > 0.05;
      if (ao) {
        ao.enabled = tier >= aoFrom;
        ao.setQualityMode(tier >= 2 ? 'Medium' : 'Performance');
      }
      fixOutput();
      noise.blendMode.opacity.value = tier >= 1 ? (opts.noise ?? 0.06) : 0;
    },
    setSize(w, h) {
      renderer.setSize(w, h, false);
      composer.setSize(w, h, false);
    },
    render(dt) {
      composer.render(dt);
      recordDraw(renderer.info);
      renderer.info.reset();
    },
  };
  api.setChroma(0);
  api.applyTier(quality.tier);
  quality.onChange((t) => { if (opts.ao && t >= aoFrom) loadAo(); api.applyTier(t); });
  return api;
}

export { KernelSize };
