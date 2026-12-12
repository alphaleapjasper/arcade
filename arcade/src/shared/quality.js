// Picks a render quality for the device and steps it down if frames run slow.
// Tiers: 2 high (full bloom, shadows 2048, DPR up to 2), 1 medium, 0 low (no shadows, DPR 1).
// `?tier=0|1|2` in the URL forces a tier for testing.
import { load, save } from './store.js';

const prefs = load('quality', { mode: 'auto' });   // 'auto' | 'high' | 'low'

function guess() {
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && innerWidth < 1100);
  const cores = navigator.hardwareConcurrency || 4;
  if (!mobile && cores >= 8) return 2;
  if (mobile && cores < 6) return 1;
  return mobile ? 1 : 2;
}

function forced() {
  const t = new URLSearchParams(location.search).get('tier');
  return t != null && /^[012]$/.test(t) ? +t : null;
}

export const quality = {
  tier: forced() ?? (prefs.mode === 'high' ? 2 : prefs.mode === 'low' ? 0 : guess()),
  mode: prefs.mode,
  listeners: new Set(),

  pixelRatio() {
    const dpr = window.devicePixelRatio || 1;
    return Math.min(dpr, [1, 1.5, 2][this.tier]);
  },

  setMode(mode) {
    this.mode = mode;
    save('quality', { mode });
    this.tier = mode === 'high' ? 2 : mode === 'low' ? 0 : guess();
    this.listeners.forEach((f) => f(this.tier));
  },

  onChange(f) { this.listeners.add(f); return () => this.listeners.delete(f); },

  // Called once every frame. On auto, after 2 s averaging under 50 fps,
  // drop one tier (at most twice per page). The first 2 s after load (shader compiles, decoding)
  // and single long stalls (tab switches) are ignored; a device that is slow on every frame is not.
  _acc: 0, _n: 0, _drops: 0, _warm: 2,
  sample() {
    // Real elapsed time: pages clamp their own dt for animation, which would hide slowness.
    const now = performance.now(), dt = this._last ? (now - this._last) / 1000 : 0;
    this._last = now;
    if (!dt) return;
    if (this.mode !== 'auto' || this.tier === 0 || this._drops >= 2 || document.hidden) return;
    if (this._warm > 0) { this._warm -= Math.min(dt, 1); return; }
    if (dt > 1) return;
    this._acc += dt; this._n++;
    if (this._acc >= 2) {
      const fps = this._n / this._acc;
      this._acc = 0; this._n = 0;
      if (fps < 50) {
        this.tier--; this._drops++; this._warm = 1;   // let the new tier settle before judging it
        this.listeners.forEach((f) => f(this.tier));
      }
    }
  },
};
