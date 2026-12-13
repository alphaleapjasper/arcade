// Picks a render quality for the device and steps it down if frames run slow.
// Tiers: 2 high (MSAA x4, DPR up to 2, 2048 textures), 1 medium (MSAA x2, DPR 1.75), 0 low (SMAA, DPR 1.25).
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

const FORCED = forced();

export const quality = {
  tier: FORCED ?? (prefs.mode === 'high' ? 2 : prefs.mode === 'low' ? 0 : guess()),
  mode: prefs.mode,
  // dynamic resolution: on auto, a slow device first trades a little sharpness (down to 0.7x)
  // before it loses a whole tier of effects
  scale: 1,
  listeners: new Set(),

  pixelRatio() {
    const dpr = window.devicePixelRatio || 1;
    return Math.max(0.5, Math.min(dpr, [1.25, 1.75, 2][this.tier]) * this.scale);
  },

  /** Max MSAA samples for the tier (0 on low, where SMAA alone does the edges). */
  samples() { return [0, 2, 4][this.tier]; },

  /** Procedural texture size for the tier. */
  texSize() { return [512, 1024, 1024][this.tier]; },

  setMode(mode) {
    this.mode = mode;
    save('quality', { mode });
    this.tier = mode === 'high' ? 2 : mode === 'low' ? 0 : guess();
    this.scale = 1;
    this.listeners.forEach((f) => f(this.tier));
  },

  onChange(f) { this.listeners.add(f); return () => this.listeners.delete(f); },

  // Called once every frame. On auto, every 2 s window under 50 fps lowers the render scale by
  // 0.1 (to 0.7); a window over 58 fps raises it again. Only a device still under 40 fps at the
  // lowest scale for 4 s drops a tier (at most twice per page). The first 2 s after load (shader
  // compiles, decoding) and single long stalls (tab switches) are ignored. A tier forced in the
  // URL never adapts.
  _acc: 0, _n: 0, _drops: 0, _warm: 2, _slow: 0,
  sample() {
    // Real elapsed time: pages clamp their own dt for animation, which would hide slowness.
    const now = performance.now(), dt = this._last ? (now - this._last) / 1000 : 0;
    this._last = now;
    if (!dt) return;
    if (this.mode !== 'auto' || FORCED != null || document.hidden) return;
    if (this._warm > 0) { this._warm -= Math.min(dt, 1); return; }
    if (dt > 1) return;
    this._acc += dt; this._n++;
    if (this._acc < 2) return;
    const fps = this._n / this._acc;
    this._acc = 0; this._n = 0;
    const emit = () => { this._warm = 1; this.listeners.forEach((f) => f(this.tier)); };
    if (fps < 50 && this.scale > 0.71) {
      this.scale = Math.round((this.scale - 0.1) * 10) / 10; this._slow = 0; emit();
    } else if (fps < 40 && this.tier > 0 && this._drops < 2) {
      if (++this._slow >= 2) { this.tier--; this._drops++; this.scale = 1; this._slow = 0; emit(); }
    } else if (fps > 58 && this.scale < 1) {
      this.scale = Math.min(1, Math.round((this.scale + 0.1) * 10) / 10); emit();
    } else this._slow = 0;
  },
};
