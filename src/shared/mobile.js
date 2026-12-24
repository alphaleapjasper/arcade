// Phone features shared by every game:
// - keep the screen on while a game is being played (Screen Wake Lock), released in menus;
// - full screen when play starts from a tap, where the browser allows it (Android; not iPhone Safari);
// - haptics through one helper, with presets;
// - sound that comes back after an interruption (a call, Control Centre, switching apps).
// Each game calls setPlaying(true/false) as play starts and stops, and adds the toggles from
// settingsRows() to its settings screen.
import { load, save } from './store.js';
import { audio } from './audio.js';

const prefs = load('mobile', { awake: true, fullscreen: true });

export const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isTouch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
const standalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
export const canVibrate = typeof navigator.vibrate === 'function' && !isIOS;
export const canWake = 'wakeLock' in navigator;
export const canFullscreen = isTouch && !isIOS && typeof document.documentElement.requestFullscreen === 'function';

// ------------------------------------------------------------------ screen awake
let playing = false, lock = null, asking = false;
async function syncWake() {
  const want = playing && prefs.awake && canWake && !document.hidden;
  if (want && !lock && !asking) {
    asking = true;
    try {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } catch { /* not allowed now (battery saver, not visible) */ }
    asking = false;
    if (!(playing && prefs.awake) && lock) { lock.release().catch(() => {}); lock = null; }
  } else if (!want && lock) {
    lock.release().catch(() => {});
    lock = null;
  }
}
document.addEventListener('visibilitychange', syncWake);

// ------------------------------------------------------------------ full screen
function enterFullscreen() {
  if (!prefs.fullscreen || !canFullscreen || standalone() || document.fullscreenElement) return;
  // only inside a tap or key press; the browser refuses otherwise
  if (navigator.userActivation && !navigator.userActivation.isActive) return;
  document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(lockOrientation).catch(() => {});
}

// ------------------------------------------------------------------ orientation
// Each game names the way it is best held; the lock only takes where the browser allows it
// (Android in full screen or installed). Elsewhere it does nothing.
let orientation = null;
/** 'portrait', 'landscape' or null (any). */
export function setOrientation(o) { orientation = o; }
function lockOrientation() {
  const so = screen.orientation;
  if (!orientation || !so || typeof so.lock !== 'function') return;
  so.lock(orientation).catch(() => {});
}

/** Call when a run starts (true) and when it pauses or ends (false). */
export function setPlaying(on) {
  playing = !!on;
  if (playing) { enterFullscreen(); if (standalone()) lockOrientation(); }
  syncWake();
}

// ------------------------------------------------------------------ haptics
const PRESETS = { tap: 8, light: 12, hit: 22, heavy: [40, 30, 40], success: [30, 40, 30, 40, 80], fail: [60, 40, 90] };
/** Vibrate with a preset name or a pattern. Silent where unsupported or before the first tap. */
export function buzz(p) {
  if (!canVibrate) return;
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  try { navigator.vibrate(typeof p === 'string' ? PRESETS[p] ?? 10 : p); } catch { /* ignore */ }
}

// ------------------------------------------------------------------ sound after interruptions
// iOS moves the audio context to 'interrupted' (or 'suspended') after a call or when the app
// goes to the background; it can only be resumed from a user gesture.
let audioWasRunning = false;
document.addEventListener('visibilitychange', () => {
  const ctx = audio.ctx;
  if (!ctx) return;
  if (document.hidden) { audioWasRunning = ctx.state === 'running'; ctx.suspend().catch(() => {}); }
  else if (audioWasRunning) ctx.resume().catch(() => {});
});
const revive = () => {
  const ctx = audio.ctx;
  if (ctx && ctx.state !== 'running' && ctx.state !== 'closed' && !document.hidden) ctx.resume().catch(() => {});
};
window.addEventListener('pointerdown', revive, { capture: true, passive: true });
window.addEventListener('touchend', revive, { capture: true, passive: true });
window.addEventListener('keydown', revive, { capture: true });

// ------------------------------------------------------------------ settings
/** Extra settings rows for this device, as [key, label, on] (only what the device supports). */
export function settingsRows() {
  const rows = [];
  if (canWake) rows.push(['awake', 'Keep screen on', prefs.awake]);
  if (canFullscreen) rows.push(['fullscreen', 'Full screen', prefs.fullscreen]);
  return rows;
}
/** Flip one of the rows from settingsRows(). Returns true if the key was a mobile setting. */
export function toggleSetting(key) {
  if (!(key in prefs)) return false;
  prefs[key] = !prefs[key];
  save('mobile', prefs);
  if (key === 'fullscreen' && !prefs.fullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  syncWake();
  return true;
}
export const mobilePrefs = prefs;
