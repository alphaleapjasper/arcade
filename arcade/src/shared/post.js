// The shared look: renderer setup and one post-processing chain (bloom, chromatic aberration,
// vignette, film noise, SMAA), scaled to the quality tier.
import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, ChromaticAberrationEffect, VignetteEffect,
  NoiseEffect, SMAAEffect, BlendFunction, ToneMappingEffect, ToneMappingMode, KernelSize,
} from 'postprocessing';
import { quality } from './quality.js';
import { recordDraw } from './perf.js';

export function makeRenderer(canvas, { alpha = false } = {}) {
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: false, alpha, stencil: false, depth: true, powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(quality.pixelRatio());
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;   // tone mapping happens in the effect chain
  renderer.info.autoReset = false;               // counted per frame in render() below
  return renderer;
}

/**
 * opts: bloom {intensity, threshold, smoothing, radius}, chroma (offset px), vignette (darkness),
 * noise (opacity), toneMapping (AGX by default).
 */
export function makeComposer(renderer, scene, camera, opts = {}) {
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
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
  const effects = new EffectPass(camera, bloom, tone, vignette, noise);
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
    composer, bloom, chroma, vignette, noise, renderPass,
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
      bloom.mipmapBlurPass.levels = tier >= 2 ? 7 : tier === 1 ? 5 : 4;
      bloom.resolution.scale = tier >= 2 ? 0.5 : 0.35;
      smaa.enabled = tier >= 1;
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
  quality.onChange((t) => { api.applyTier(t); });
  return api;
}

export { KernelSize };
