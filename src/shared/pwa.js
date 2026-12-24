// Install and offline play: registers the service worker (built site only), shows an "update
// ready" toast, and talks to the worker for each game's "Save for offline". Shared by all pages.
import { OGG_OK } from './audio.js';

const manifest = document.querySelector('link[rel="manifest"]');
const root = manifest ? new URL('.', manifest.href) : new URL('./', location.href);
const supported = 'serviceWorker' in navigator && import.meta.env.PROD && window.isSecureContext;
let reg = null, wantReload = false;
export const ready = supported
  ? navigator.serviceWorker.register(new URL('sw.js', root), { scope: root.href }).then((r) => { reg = r; watch(r); return r; }).catch((err) => { console.warn('service worker:', err); return null; })
  : Promise.resolve(null);

// ------------------------------------------------------------------ update toast
function watch(r) {
  const offer = (w) => {
    if (!navigator.serviceWorker.controller) return;              // first install: nothing to update
    toast('A new version is ready', 'Reload', () => { wantReload = true; w.postMessage({ type: 'skip' }); });
  };
  if (r.waiting) offer(r.waiting);
  r.addEventListener('updatefound', () => {
    const w = r.installing;
    w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); });
  });
  // Reload only when the player asked for the new version (a first install also changes the controller).
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!wantReload) return;
    wantReload = false;
    location.reload();
  });
}

let style = false;
function toast(msg, action, onAction) {
  if (!style) {
    style = true;
    const s = document.createElement('style');
    s.textContent = `.pwa-toast{position:fixed;left:50%;bottom:calc(18px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:9999;
      display:flex;gap:14px;align-items:center;white-space:nowrap;max-width:calc(100vw - 24px);padding:10px 12px 10px 18px;border-radius:999px;background:#1a0f38ee;color:#fff;
      font:600 15px/1.2 Fredoka,system-ui,sans-serif;box-shadow:0 8px 30px #0008,0 0 0 1px #ffffff22;backdrop-filter:blur(8px)}
      .pwa-toast button{font:inherit;border:0;border-radius:999px;padding:8px 14px;color:#140430;background:linear-gradient(90deg,#29e7ff,#ff3df2);cursor:pointer}
      .pwa-toast .x{background:none;color:#cfc4ef;padding:4px 6px}`;
    document.head.appendChild(s);
  }
  document.querySelector('.pwa-toast')?.remove();
  const el = document.createElement('div');
  el.className = 'pwa-toast';
  el.setAttribute('role', 'status');
  el.innerHTML = `<span></span><button class="go"></button><button class="x" aria-label="Dismiss">✕</button>`;
  el.querySelector('span').textContent = msg;
  el.querySelector('.go').textContent = action;
  el.querySelector('.go').onclick = () => { onAction(); el.remove(); };
  el.querySelector('.x').onclick = () => el.remove();
  document.body.appendChild(el);
}

// ------------------------------------------------------------------ offline games
function ask(msg, onMessage) {
  return ready.then((r) => new Promise((resolve, reject) => {
    const w = r && (r.active || r.waiting || r.installing);
    if (!w) { reject(new Error('offline play is not available here')); return; }
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => {
      if (onMessage && e.data.type === 'progress') onMessage(e.data);
      else resolve(e.data);
    };
    w.postMessage({ ...msg, ogg: OGG_OK }, [ch.port2]);
  }));
}

export const offlineSupported = supported;
/** {files, have, bytes, haveBytes, ready} for one game's folder. */
export const gameStatus = (game) => ask({ type: 'status', game });
/** Fetch every file of a game into the cache. onProgress({done, total}). */
export function saveGame(game, onProgress) {
  navigator.storage?.persist?.().catch(() => {});
  return ask({ type: 'download', game }, onProgress);
}

// ------------------------------------------------------------------ install
let deferred = null;
const installListeners = new Set();
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; installListeners.forEach((f) => f()); });
window.addEventListener('appinstalled', () => { deferred = null; installListeners.forEach((f) => f()); });
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const canPrompt = () => !!deferred;
export function onInstallChange(f) { installListeners.add(f); }
export async function promptInstall() {
  if (!deferred) return false;
  deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  installListeners.forEach((f) => f());
  return outcome === 'accepted';
}
