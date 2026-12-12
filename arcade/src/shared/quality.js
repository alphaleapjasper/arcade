// Picks a render quality for the device and steps it down if frames run slow.
// Tiers: 2 high (full bloom, shadows 2048, DPR up to 2), 1 medium, 0 low (no shadows, DPR 1).
import { load, save } from './store.js';

const prefs = load('quality', { mode: 'auto' });   // 'auto' | 'high' | 'low'

function guess() {
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && innerWidth < 1100);
  const cores = navigator.hardwareConcurrency || 4;
  if (!mobile && cores >= 8) return 2;
  if (mobile && cores < 6) return 1;
  return mobile ? 1 : 2;
}

export const quality = {
  tier: prefs.mode === 'high' ? 2 : prefs.mode === 'low' ? 0 : guess(),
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

  // Called every frame with the frame time in seconds. After 3 s averaging under 45 fps on auto,
  // drop one tier (at most twice per page).
  _acc: 0, _n: 0, _drops: 0,
  sample(dt) {
    if (this.mode !== 'auto' || this.tier === 0 || this._drops >= 2 || document.hidden) return;
    if (dt > 0.25) return;   // a stall (tab switch, loading), not slowness
    this._acc += dt; this._n++;
    if (this._acc >= 3) {
      const fps = this._n / this._acc;
      this._acc = 0; this._n = 0;
      if (fps < 45) {
        this.tier--; this._drops++;
        this.listeners.forEach((f) => f(this.tier));
      }
    }
  },
};
