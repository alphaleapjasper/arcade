// Gallery entry: everything that can show without 3D (hero, game cards, a still poster of the hall)
// paints at once; the live 3D hall (three.js, effects, the game previews) loads after.
import '../shared/base.css';
import './gallery.css';
import { GAMES } from './games.js';
import * as pwa from '../shared/pwa.js';
import * as ui from '../shared/ui.js';
import { startLobby } from './lobby.js';
import { renderToday } from './today.js';

const $ = (s) => document.querySelector(s);

// your level, streak and today's challenges (above the game cards on the page)
renderToday($('#today-page'));
addEventListener('pageshow', (e) => { if (e.persisted) renderToday($('#today-page')); });

$('#cards').innerHTML = GAMES.map((g) => `
  <article class="card" style="--a:${g.colors[0]};--b:${g.colors[1]}">
    <a class="card-art" href="${g.href}" tabindex="-1" aria-hidden="true"><img src="gallery/key/${g.id}.webp" alt="" loading="lazy" decoding="async" width="360" height="640"></a>
    <span class="kind">${g.kind}</span>
    <h3>${g.title}</h3>
    <p>${g.about}</p>
    <p class="controls">${g.controls}</p>
    <div class="card-actions">
      <a class="play" href="${g.href}">Play ${g.title}</a>
      <button type="button" class="offline" data-game="${g.id}" hidden>Save for offline</button>
    </div>
  </article>`).join('');

// ------------------------------------------------------------------ install and offline
const mb = (n) => `${Math.max(0.1, n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB`;
function wireOffline(btn) {
  if (!pwa.offlineSupported) return;
  const game = btn.dataset.game;
  pwa.gameStatus(game).then((s) => showStatus(btn, s)).catch(() => {});
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Saving…';
    try {
      const s = await pwa.saveGame(game, ({ done, total }) => { btn.textContent = `Saving… ${Math.round((done / total) * 100)}%`; });
      showStatus(btn, s);
      if (s.failed) { btn.disabled = false; btn.textContent = 'Some files failed · try again'; }
    } catch {
      btn.disabled = false;
      btn.textContent = 'Could not save · try again';
    }
  });
}
function showStatus(btn, s) {
  btn.hidden = false;
  btn.disabled = s.ready;
  btn.classList.toggle('done', s.ready);
  btn.textContent = s.ready ? '✓ Ready offline' : `Save for offline · ${mb(s.bytes - s.haveBytes)}`;
}
for (const btn of document.querySelectorAll('.offline')) wireOffline(btn);
// Install: the browser's own prompt where there is one (Android, desktop Chrome/Edge); on iOS a hint.
const ios = pwa.isIOS() && !pwa.isStandalone();
function updateInstall() { $('#install').hidden = !(pwa.canPrompt() || ios); }
pwa.onInstallChange(updateInstall);
$('#install-btn').addEventListener('click', () => {
  if (pwa.canPrompt()) { pwa.promptInstall(); return; }
  const hint = $('#install-ios');
  hint.hidden = !hint.hidden;
  $('#install-btn').setAttribute('aria-expanded', String(!hint.hidden));
});
updateInstall();

// Phones: the home screen becomes a game lobby (lobby.js); it must be up before the hall lays out.
if (matchMedia('(pointer: coarse)').matches && !new URLSearchParams(location.search).has('page')) {
  startLobby({
    wireOffline,
    install: {
      available: () => pwa.canPrompt() || ios,
      run: () => {
        if (pwa.canPrompt()) pwa.promptInstall();
        else ui.toast('On iPhone: tap Share, then Add to Home Screen', 4200);
      },
    },
  });
}

// Start the hall once the first paint is on screen.
requestAnimationFrame(() => setTimeout(() => {
  import('./hall.js').catch((err) => {
    console.warn('3D hall unavailable:', err);
    document.body.classList.add('no-hall');
  });
}, 0));
