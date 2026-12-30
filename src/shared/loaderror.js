import { loading } from './loading.js';

/** The graphics stopped for good, which a device short of memory can do at any time. Nothing more will be drawn: say so, with a way on. */
export function showStopped() {
  const text = 'This device ran out of room for the game’s graphics. Close other apps and tabs, then try again.';
  if (loading.state === 'loading') { showLoadError(text); return; }
  if (document.getElementById('stopped')) return;
  if (document.pointerLockElement) document.exitPointerLock();
  const box = document.createElement('div');
  box.id = 'stopped'; box.setAttribute('role', 'alertdialog'); box.setAttribute('aria-label', 'The game stopped');
  box.style.cssText = 'position:fixed;inset:0;z-index:99;display:grid;place-content:center;justify-items:center;gap:20px;padding:24px;background:#0b0d10;color:#fff;font:600 19px/1.45 system-ui,sans-serif;text-align:center';
  box.innerHTML = '<p style="max-width:26em;margin:0"></p><button type="button" style="min-height:48px;padding:0 24px;border:0;border-radius:6px;background:#fff;color:#0b0d10;font:inherit;cursor:pointer">Try again</button><a href="../" style="padding:12px;color:#fff">Back to the Arcade</a>';
  box.querySelector('p').textContent = text;
  const again = box.querySelector('button'); again.onclick = () => location.reload();
  document.body.append(box); again.focus();
}

// A game whose 3D can't start would otherwise sit on "Loading…" for ever, with its Back button
// hidden under the loader. Say what happened on the loader instead, with a way back.
export function showLoadError(text) {
  const loader = document.getElementById('loader');
  if (!loader || loader.classList.contains('failed')) return;
  if (loader.classList.contains('poster')) { loading.fail(text); return; }   // the rebuilt games: src/loading/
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
