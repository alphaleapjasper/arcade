// Arcade game UI kit (with ui.css): what makes the menus feel like a game rather than a web page.
// - every button, chip and row presses in, clicks and gives a light haptic tick;
// - an icon set (inline SVG) for back, pause, settings, share...;
// - bottom sheets you can drag down or tap outside to close;
// - the phone's Back gesture steps up through the game's screens instead of leaving the page;
// - the results sequence: numbers count up, stars pop in one by one, NEW BEST, confetti;
// - a toast and a confirm dialog in the same style.
import './ui.css';
import { audio } from './audio.js';
import { buzz } from './mobile.js';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------------ icons
const PATHS = {
  back: '<path d="M14.5 5 7.5 12l7 7"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  pause: '<rect class="fill" x="6" y="5" width="4.2" height="14" rx="1.6"/><rect class="fill" x="13.8" y="5" width="4.2" height="14" rx="1.6"/>',
  play: '<path class="fill" d="M8 5.2v13.6c0 .8.9 1.3 1.6.8l10-6.8c.6-.4.6-1.2 0-1.6l-10-6.8C8.9 3.9 8 4.4 8 5.2z"/>',
  settings: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M21.2 12h-2.6M5.4 12H2.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8M18.5 18.5l-1.8-1.8M7.3 7.3 5.5 5.5"/><circle cx="12" cy="12" r="6.4"/>',
  home: '<path d="M4 11.2 12 4.5l8 6.7"/><path d="M6.5 9.5V19h11V9.5"/><path d="M10 19v-5h4v5"/>',
  share: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M5 12.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-6.5"/>',
  restart: '<path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5"/><path d="M4.5 4.5v4h4"/>',
  star: '<path class="fill" d="M12 2.6l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4"/>',
  sound: '<path class="fill" d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  next: '<path d="M9.5 5l7 7-7 7"/>',
  games: '<rect x="3" y="7" width="18" height="11" rx="5"/><path d="M7.5 12.5h3M9 11v3"/><circle class="fill" cx="15.5" cy="11.5" r="1.1"/><circle class="fill" cx="17.5" cy="13.5" r="1.1"/>',
  chart: '<path d="M5 19V11M12 19V5M19 19v-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle class="fill" cx="12" cy="7.6" r="1.3"/>',
  bolt: '<path class="fill" d="M13.5 2.5 5 13.5h6l-1 8 8.5-11h-6z"/>',
};
/** Inline SVG for an icon name (aria-hidden; give the button an aria-label). */
export function icon(name, cls = '') {
  return `<svg class="g-svg ${cls}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name] || ''}</svg>`;
}
/** Fill every [data-icon] element under root with its icon (once). */
export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    if (el.querySelector(':scope > .g-svg')) continue;
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
  }
}

// ------------------------------------------------------------------ settings for feedback
// A game can say whether its sound and vibration settings are on (the tick plays on the sfx bus,
// so a muted game is already silent; haptics need the game's own switch).
const cfg = { haptics: () => true };
export function configure(o) { Object.assign(cfg, o); }

/** A short UI click, pitched up for main buttons. */
export function click(kind = 'tap') {
  if (!audio.ctx || audio.ctx.state !== 'running') return;
  const f = { tap: 1250, primary: 820, toggle: 1600, back: 700 }[kind] ?? 1250;
  audio.tick({ freq: f, volume: 0.11, decay: 0.045, type: 'triangle' });
}
export function haptic(p = 'tap') { if (cfg.haptics()) buzz(p); }

// ------------------------------------------------------------------ press feedback on everything
const PRESSABLE = '.g-btn, .g-icon, .g-chip, .g-row, .g-tap, .g-kit .btn, .g-kit .icon-btn';
let pressed = null;
function release() { if (pressed) pressed.classList.remove('is-pressed'); pressed = null; }
addEventListener('pointerdown', (e) => {
  const el = e.target.closest?.(PRESSABLE);
  if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
  release();
  pressed = el;
  el.classList.add('is-pressed');
  click(el.classList.contains('primary') || el.classList.contains('go') ? 'primary' : el.getAttribute('role') === 'switch' ? 'toggle' : el.dataset.icon === 'back' ? 'back' : 'tap');
  haptic('tap');
}, { capture: true, passive: true });
addEventListener('pointerup', release, { capture: true, passive: true });
addEventListener('pointercancel', release, { capture: true, passive: true });

// ------------------------------------------------------------------ bottom sheets
/**
 * Make `wrap` (a full-screen .g-screen.g-sheet-wrap holding a .g-sheet) close on a tap outside the
 * sheet or a drag down on it. onClose runs the game's own close (usually its Done button).
 */
export function sheet(wrap, onClose) {
  const panel = wrap.querySelector('.g-sheet');
  wrap.addEventListener('click', (e) => { if (e.target === wrap) onClose(); });
  let y0 = null, dy = 0, id = null, dragged = false;
  panel.addEventListener('pointerdown', (e) => {
    if (panel.scrollTop > 2 || (e.pointerType === 'mouse' && e.target.closest('button'))) return;
    y0 = e.clientY; dy = 0; id = e.pointerId; dragged = false;
  });
  panel.addEventListener('pointermove', (e) => {
    if (y0 == null || e.pointerId !== id) return;
    dy = Math.max(0, e.clientY - y0);
    if (dy > 8) { dragged = true; panel.style.transition = 'none'; panel.style.transform = `translateY(${dy}px)`; }
  });
  const end = () => {
    if (y0 == null) return;
    y0 = null;
    panel.style.transition = 'transform .28s cubic-bezier(.16,1,.3,1)';
    panel.style.transform = '';
    if (dy > Math.min(120, panel.offsetHeight * 0.25)) onClose();
    setTimeout(() => { panel.style.transition = ''; }, 300);
  };
  panel.addEventListener('pointerup', end);
  panel.addEventListener('pointercancel', end);
  // a drag that ends over a button is not a tap on it
  panel.addEventListener('click', (e) => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);
}

// ------------------------------------------------------------------ settings list
/**
 * Render settings rows into el. Each row is one of:
 *   { k, label, on: true|false }       a switch
 *   { k, label, value: 'High' }        a value that changes on tap
 *   { k, label, danger: true }         a red action (reset)
 *   { head: 'Sound' }                  a small heading
 * Rows keep data-k so the game's click handler still works.
 */
export function settingsList(el, rows) {
  el.classList.add('g-list');
  el.innerHTML = rows.filter(Boolean).map((r) => {
    if (r.head) return `<p class="g-label g-head">${r.head}</p>`;
    if (r.danger) return `<button class="g-row danger" data-k="${r.k}">${r.label}</button>`;
    if (typeof r.on === 'boolean') return `<button class="g-row" role="switch" aria-checked="${r.on}" data-k="${r.k}"><span>${r.label}</span><span class="g-toggle"><i></i></span></button>`;
    return `<button class="g-row" data-k="${r.k}"><span>${r.label}</span><b class="g-val">${r.value}</b></button>`;
  }).join('');
}

// ------------------------------------------------------------------ the Back gesture
// While the game is on any screen but its first, one history entry is ours: Back (the Android
// gesture, the browser button) calls nav.back() to go up one screen instead of leaving the page.
let nav = null, armed = false;
/** nav = { isRoot(): bool, back(): void }. Call screenChanged() after every screen change. */
export function navigation(o) { nav = o; screenChanged(); }
export function screenChanged() {
  if (!nav || nav.isRoot() || armed) return;
  try { history.pushState({ arcade: 1 }, ''); armed = true; } catch { /* sandboxed */ }
}
addEventListener('popstate', () => {
  if (!nav || !armed) return;
  armed = false;
  if (nav.isRoot()) { history.back(); return; }   // our entry was spare: leave as asked
  click('back');
  nav.back();
  screenChanged();
});

// ------------------------------------------------------------------ toast and confirm
let toastEl = null, toastTimer = 0;
export function toast(msg, ms = 2400) {
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'g-toast';
    toastEl.setAttribute('role', 'status');
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = msg;
  toastEl.classList.remove('show');
  void toastEl.offsetWidth;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

/** A game-style yes/no dialog. Resolves true for yes. */
export function confirmBox(msg, { yes = 'Yes', no = 'Cancel', danger = true } = {}) {
  return new Promise((done) => {
    const d = document.createElement('div');
    d.className = 'g-dialog g-scrim';
    d.innerHTML = `<div class="g-card g-panel" role="alertdialog" aria-modal="true"><p class="g-sub">${msg}</p>
      <div class="g-btns"><button class="g-btn ghost" data-a="no">${no}</button><button class="g-btn ${danger ? 'danger' : 'primary'}" data-a="yes">${yes}</button></div></div>`;
    const end = (v) => { d.remove(); done(v); };
    d.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (b) end(b.dataset.a === 'yes'); else if (e.target === d) end(false);
    });
    document.body.appendChild(d);
    d.querySelector('[data-a="no"]').focus({ preventScroll: true });
  });
}

// ------------------------------------------------------------------ results sequence
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Count a number up in el over ms (eased), with soft ticks. fmt formats the shown value. */
export function countUp(el, to, { from = 0, ms = 900, fmt = (v) => String(v) } = {}) {
  to = +to || 0;
  if (reduced() || to === from) { el.textContent = fmt(to); return Promise.resolve(); }
  return new Promise((done) => {
    const t0 = performance.now();
    let lastTick = 0;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      const v = Math.round(from + (to - from) * e);
      el.textContent = fmt(v);
      if (now - lastTick > 70 && k < 1) { lastTick = now; if (audio.ctx) audio.tick({ freq: 1500 + 900 * e, volume: 0.05, decay: 0.025, type: 'sine' }); }
      if (k < 1) requestAnimationFrame(step); else { el.classList.remove('g-bump'); void el.offsetWidth; el.classList.add('g-bump'); done(); }
    };
    requestAnimationFrame(step);
  });
}

/** Pop elements in one by one (each with a rising note and a buzz). */
export async function popIn(els, { gap = 170, first = 120 } = {}) {
  els = [...els];
  els.forEach((el) => { el.classList.add('g-pop'); el.classList.remove('on'); });
  if (reduced()) { els.forEach((el) => el.classList.add('on')); return; }
  await wait(first);
  for (let i = 0; i < els.length; i++) {
    els[i].classList.add('on');
    if (audio.ctx) audio.tick({ freq: 660 * Math.pow(1.26, i), volume: 0.14, decay: 0.16, type: 'triangle' });
    haptic('light');
    await wait(gap);
  }
}

/** A short neon confetti burst over the page. */
export function confetti(colors = ['#ff3df2', '#29e7ff', '#ffd23d', '#7dff6a', '#ffffff'], { count = 110 } = {}) {
  if (reduced()) return;
  const c = document.createElement('canvas');
  c.className = 'g-confetti';
  document.body.appendChild(c);
  const dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight;
  c.width = W * dpr; c.height = H * dpr;
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const bits = Array.from({ length: count }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    return {
      x: W / 2 + side * W * 0.42, y: H * 0.62, vx: -side * (180 + Math.random() * 420), vy: -(520 + Math.random() * 560),
      r: Math.random() * 6, vr: (Math.random() - 0.5) * 14, w: 6 + Math.random() * 7, h: 4 + Math.random() * 5, col: colors[i % colors.length],
    };
  });
  const t0 = performance.now();
  let last = t0;
  const step = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const age = (now - t0) / 1000;
    g.clearRect(0, 0, W, H);
    g.globalAlpha = Math.max(0, Math.min(1, (2.6 - age) / 0.6));
    for (const b of bits) {
      b.vy += 900 * dt; b.vx *= 1 - 1.2 * dt; b.vy *= 1 - 0.6 * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.r += b.vr * dt;
      g.save(); g.translate(b.x, b.y); g.rotate(b.r); g.scale(1, Math.cos(b.r * 1.7));
      g.fillStyle = b.col; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); g.restore();
    }
    if (age < 2.6) requestAnimationFrame(step); else c.remove();
  };
  requestAnimationFrame(step);
}

/**
 * Play a results screen: count each [el, value] up in turn, pop in `pops` (stars, podium rows),
 * show `best` (an element revealed as NEW BEST) and fire confetti when `win`.
 * Elements in `after` (the buttons) rise in at the end. Returns when the sequence is over.
 */
export async function reward({ counts = [], pops = [], best = null, win = false, colors, after = [] } = {}) {
  for (const el of after) el.classList.add('g-pop');
  if (best) best.classList.add('hidden');
  if (pops.length) await popIn(pops);
  for (const [el, v, fmt] of counts) await countUp(el, v, { ms: 650, fmt });
  if (best) { best.classList.remove('hidden'); haptic('success'); if (audio.ctx) audio.tick({ freq: 1320, volume: 0.18, decay: 0.4, type: 'triangle' }); }
  if (win) confetti(colors);
  await wait(reduced() ? 0 : 120);
  for (const el of after) el.classList.add('on');
}
