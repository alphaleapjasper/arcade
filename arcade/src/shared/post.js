// The shared look: renderer setup and one post-processing chain (bloom, chromatic aberration,
// vignette, film noise, SMAA), scaled to the quality tier.
import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, ChromaticAberrationEffect, VignetteEffect,
  NoiseEffect, SMAAEffect, BlendFunction, ToneMappingEffect, ToneMappingMode, KernelSize,
  HueSaturationEffect, BrightnessContrastEffect,
} from 'postprocessing';
import { quality } from './quality.js';
import { recordDraw } from './perf.js';

// A game whose 3D can't start would otherwise sit on "Loading…" for ever, with its Back button
// hidden under the loader. Say what happened on the loader instead, with a way back.
export function showLoadError(text) {
  const loader = document.getElementById('loader');
  if (!loader || loader.classList.contains('failed')) return;
  loader.classList.add('failed');
  loader.querySelector('.bar')?.remove();
  let p = loader.querySelector('p');
  if (!p) { p = document.createElement('p'); loader.append(p); }
  p.textContent = text;
  const back = document.createElement('a');
  back.href = '../';
  back.className = 'g-btn primary';
  back.textContent = 'Back to the Arcade';
  loader.append(back);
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
 * ao {radius, intensity, falloff}: screen-space ambient occlusion (N8AO) on tiers 1 and 2,
 * grade {saturation, contrast, brightness}: a light colour grade after tone mapping.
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
  const aoReady = opts.ao && quality.tier >= 1 ? loadAo() : Promise.resolve();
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
    baseBloom: bloom.intensity,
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
      if (ao) {
        ao.enabled = tier >= 1;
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
  quality.onChange((t) => { if (opts.ao && t >= 1) loadAo(); api.applyTier(t); });
  return api;
}

export { KernelSize };
