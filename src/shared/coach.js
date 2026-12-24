// First-time tips ("coach marks"): a few short steps shown once per game. A step can spotlight an
// element (the rest of the screen dims) or stand alone in the middle. Seen tips are stored in
// localStorage['arcade.coach'] as { <game>: true }; Settings, "Show tips again", clears one game.
// Skipped automatically under ?autoplay / ?autopilot and in automated browsers; ?tips=on forces them.
//
//   await coach('fuse', [{ el: '#bomb', text: 'Drop a bomb here' }, { text: 'Last one standing wins' }]);
import { load, save } from './store.js';
import { click, haptic } from './ui.js';

// Tips stay out of the way of the auto-players and of browser tests (navigator.webdriver), unless
// the page asks for them with ?tips=on (the tests that check the tips themselves).
const FORCE = /[?&]tips=on\b/.test(location.search);
const AUTO = /[?&](autoplay|autopilot)\b/.test(location.search) || (!FORCE && navigator.webdriver === true);
const touch = matchMedia('(pointer: coarse)').matches;

export const seen = (game) => !!load('coach', {})[game];
export function markSeen(game, on = true) { const d = load('coach', {}); if (on) d[game] = true; else delete d[game]; save('coach', d); }
/** Settings row helper: forget this game's tips so they show again. */
export function resetTips(game) { markSeen(game, false); }
/** Pick the touch or the keyboard wording. */
export const say = (touchText, keysText) => (touch ? touchText : keysText);

let active = null;
export const coaching = () => !!active;

/**
 * Show the steps once (unless force). Resolves when the player is done or skips.
 * step: { el?: Element|selector|[...], text, title?, pad? }
 */
export function coach(game, steps, { force = false } = {}) {
  if (AUTO || (!force && seen(game)) || active) return Promise.resolve(false);
  steps = steps.filter(Boolean);
  if (!steps.length) return Promise.resolve(false);
  return new Promise((done) => {
    const root = document.createElement('div');
    root.className = 'g-coach';
    root.innerHTML = '<div class="g-coach-hole"></div><div class="g-coach-tip g-panel" role="dialog" aria-live="polite"><p class="g-coach-k"></p><p class="g-coach-t"></p><div class="g-coach-b"><button class="g-btn ghost sm" data-a="skip">Skip tips</button><button class="g-btn primary sm" data-a="next">Got it</button></div></div>';
    document.body.appendChild(root);
    const hole = root.querySelector('.g-coach-hole'), tip = root.querySelector('.g-coach-tip');
    let i = 0, raf = 0;
    // el: an element, a selector, or a list of them (the first one on screen is used)
    const target = () => [].concat(steps[i].el ?? []).map((x) => (typeof x === 'string' ? document.querySelector(x) : x))
      .find((x) => x && x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden');
    const fit = (r, p) => Object.assign(hole.style, { left: `${r.left - p}px`, top: `${r.top - p}px`, width: `${r.width + 2 * p}px`, height: `${r.height + 2 * p}px` });
    // the spotlight follows its target while menus slide in or the page settles
    const follow = () => {
      const el = steps[i] && target();
      if (el) fit(el.getBoundingClientRect(), steps[i].pad ?? 8);
      raf = requestAnimationFrame(follow);
    };
    const place = () => {
      const s = steps[i];
      const el = target();
      const r = el ? el.getBoundingClientRect() : null;
      root.classList.toggle('free', !r);
      if (r) {
        const p = s.pad ?? 8;
        fit(r, p);
        // the tip goes on whichever side has more room
        const below = r.top + r.height / 2 < innerHeight / 2;
        tip.style.top = below ? `${Math.min(innerHeight - 20, r.bottom + p + 14)}px` : '';
        tip.style.bottom = below ? '' : `${Math.min(innerHeight - 20, innerHeight - r.top + p + 14)}px`;
      } else { tip.style.top = ''; tip.style.bottom = ''; }
    };
    const show = () => {
      const s = steps[i];
      root.querySelector('.g-coach-k').textContent = s.title || (steps.length > 1 ? `Tip ${i + 1} of ${steps.length}` : 'Tip');
      root.querySelector('.g-coach-t').textContent = s.text;
      root.querySelector('[data-a="next"]').textContent = i === steps.length - 1 ? "Let's go" : 'Got it';
      root.querySelector('[data-a="skip"]').hidden = i === steps.length - 1;
      place();
      // keep the tip on screen: a big target (a whole board) leaves no room beside it
      const t = tip.getBoundingClientRect();
      if (t.top < 8) { tip.style.bottom = ''; tip.style.top = '8px'; }
      else if (t.bottom > innerHeight - 8) { tip.style.top = ''; tip.style.bottom = '8px'; }
      tip.classList.remove('in'); void tip.offsetWidth; tip.classList.add('in');
    };
    const end = () => {
      removeEventListener('resize', place);
      cancelAnimationFrame(raf);
      root.remove();
      active = null;
      markSeen(game);
      done(true);
    };
    root.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      e.stopPropagation();
      click('tap'); haptic('light');
      if (a === 'skip' || ++i >= steps.length) end(); else show();
    });
    // keep taps and keys from reaching the game underneath
    for (const t of ['pointerdown', 'touchstart']) root.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
    const keys = (e) => {
      if (!active) { removeEventListener('keydown', keys, true); return; }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); root.querySelector('[data-a="next"]').click(); }
      else if (e.key === 'Escape') root.querySelector('[data-a="skip"]').click();
      e.stopImmediatePropagation();
    };
    addEventListener('keydown', keys, true);
    addEventListener('resize', place);
    active = { game, root };
    show();
    follow();
    root.querySelector('[data-a="next"]').focus({ preventScroll: true });
  });
}

/** Once across the whole Arcade: point at a game's Play online button once it has been on screen a moment. */
export function onlineTip(sel, delay = 1500) {
  if (AUTO || seen('online')) return;
  // on screen and on top: not under a menu or sliding away behind another screen
  const on = () => {
    const el = document.querySelector(sel);
    if (!el || !el.getClientRects().length) return null;
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit && el.contains(hit) ? el : null;
  };
  let since = 0, tries = 0;
  const timer = setInterval(() => {
    tries++;
    if (seen('online') || tries > 120) { clearInterval(timer); return; }   // give up after a minute
    const el = on();
    if (!el || active) { since = 0; return; }
    since ||= performance.now();
    if (performance.now() - since < delay) return;
    clearInterval(timer);
    coach('online', [{ el, title: 'New: online', text: 'Play with anyone in a quick match, or send a friend a code or link. Free, no sign-up.' }]);
  }, 500);
}
