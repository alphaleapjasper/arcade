// The hall's entry: the interface and a still of the hall paint at once; the live hall (hall.js) loads after.
import '../shared/base.css';
import './gallery.css';
import * as pwa from '../shared/pwa.js';
import * as ui from '../shared/ui.js';
import { startLobby } from './lobby.js';
import { GAMES } from './games.js';
import { pageFor, runsHere } from '../shared/device.js';

const $ = (s) => document.querySelector(s);

// ------------------------------------------------------------------ install and offline
const mb = (n) => `${Math.max(0.1, n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB`;
function wireOffline(btn) {
  const g = GAMES.find((x) => x.id === btn.dataset.game);
  if (!pwa.offlineSupported || !pageFor(g)) return;
  const game = runsHere(g) ? g.id : `${g.id}-phone`;      // what this device plays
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

startLobby({
  wireOffline,
  install: {
    available: () => pwa.canPrompt() || ios,
    run: () => { if (pwa.canPrompt()) pwa.promptInstall(); else ui.toast('On iPhone: tap Share, then Add to Home Screen', 4200); },
  },
});

// Start the hall once the first paint is on screen. Without WebGL 2 the still stays, and everything else works.
requestAnimationFrame(() => setTimeout(() => {
  import('./hall.js').catch((err) => { console.warn('live hall unavailable:', err); document.body.classList.add('no-hall'); });
}, 0));
