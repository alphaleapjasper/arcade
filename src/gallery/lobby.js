// The hall's interface, on every screen: the exhibit you stand at (its name, your best, Play), the game cards, and the sheets for
// Progress, Settings, Today and About. Arrow keys, the wheel, a swipe or a card take you from one to the next; the wordmark or
// Escape takes you back to the door. Where you are lives here (window.lobby), so it works before the pictures have loaded.
import * as ui from '../shared/ui.js';
import { quality } from '../shared/quality.js';
import { settingsRows, toggleSetting } from '../shared/mobile.js';
import { load, save } from '../shared/store.js';
import { lastPlayed } from '../shared/resume.js';
import { GAMES } from './games.js';
import { progress } from './progress.js';
import { renderToday, todayCount } from './today.js';
import { Profile } from '../shared/profile.js';
import { pageFor, runsHere, sendLink } from '../shared/device.js';

const $ = (s) => document.querySelector(s);
const N = GAMES.length;

export function startLobby({ wireOffline, install }) {
  const touch = matchMedia('(pointer: coarse)').matches || innerWidth / innerHeight < 0.82;
  document.body.classList.add('lobby');
  ui.hydrateIcons();

  // ---------------------------------------------------------------- where you are: -1 is the door
  const last = lastPlayed(), kept = sessionStorage.getItem('arcade.lobby');
  const start = kept != null && Number.isInteger(+kept) && +kept < N ? +kept : touch ? Math.max(0, GAMES.findIndex((g) => g.id === last?.game)) : -1;
  const lobby = window.lobby = {
    on: true, index: start, offset: start, target: start, dragging: false, dragged: false, show: null, launch: null, point: null,
    select(i, dir) { select(i, dir); },
    go: (id) => play(GAMES.find((g) => g.id === id)),
  };

  $('#l-dots').innerHTML = GAMES.map((g, i) => `<div class="h-pick" style="--a:${g.colors[0]}"><button type="button" role="tab" data-i="${i}" aria-label="${g.title}"><img src="gallery/cards/${g.id}.webp" alt="" width="800" height="500" decoding="async"><span class="${g.face}">${g.title}</span></button></div>`).join('');
  $('#l-dots').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; const i = +b.dataset.i; if (i === lobby.index && !touch) play(GAMES[i]); else select(i); });
  for (const b of $('#l-dots').querySelectorAll('[data-i]')) { const id = GAMES[+b.dataset.i].id; b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') lobby.point?.(id); }); b.addEventListener('pointerleave', () => lobby.point?.(null)); b.addEventListener('focus', () => { if (b.matches(':focus-visible')) lobby.point?.(id); }); b.addEventListener('blur', () => lobby.point?.(null)); }

  function paintCard(dir = 1) {
    const g = GAMES[lobby.index], card = $('#l-card'); document.body.classList.toggle('at-door', !g); document.body.dataset.at = g?.id || 'door';
    for (const b of $('#l-dots').querySelectorAll('[data-i]')) b.setAttribute('aria-selected', String(+b.dataset.i === lobby.index));
    card.style.setProperty('--dir', dir);
    if (g) {
      card.style.setProperty('--a', g.colors[0]); card.style.setProperty('--b', g.colors[1]);
      $('#l-kind').textContent = g.kind; $('#l-title').textContent = g.title; $('#l-title').className = g.face; $('#l-tag').textContent = g.tagline; $('#l-best').textContent = progress(g.id).best; $('#l-keys').textContent = g.controls;
      const p = $('#l-play'), page = pageFor(g), full = runsHere(g); p.hidden = !page; if (page) p.href = page; p.setAttribute('aria-label', `Play ${g.title}`); $('#l-send').hidden = !!page;
      $('#l-where').textContent = full ? '' : page ? 'Phone version. The full game runs on a laptop or iPad.' : 'Too heavy for a phone. Open it on a laptop or iPad.';
      const o = $('#l-online'); o.hidden = !g.online || !full; if (g.online) { o.href = g.online; o.setAttribute('aria-label', `Play ${g.title} online, in its earlier version`); }
    }
    card.classList.remove('swap'); void card.offsetWidth; card.classList.add('swap');
  }
  function select(i, dir) {
    i = Math.max(-1, Math.min(N - 1, i)); const was = lobby.index; lobby.target = i; if (i === was) return;
    lobby.index = lobby.offset = i; sessionStorage.setItem('arcade.lobby', String(i)); ui.click('tap'); ui.haptic('light'); paintCard(dir ?? Math.sign(i - was)); lobby.point?.(null); lobby.show?.(i);
  }
  paintCard();
  $('#h-home').addEventListener('click', () => { close(); select(-1); });

  // A swipe on the hall moves between exhibits; the camera leans with the finger, then walks.
  let x0 = 0, id = null, lastX = 0, lastT = 0, vx = 0;
  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || id != null || e.target.closest('button, a, .g-sheet-wrap, .g-dialog, .tabbar')) return;
    id = e.pointerId; x0 = lastX = e.clientX; lastT = e.timeStamp; vx = 0; lobby.dragging = true; lobby.dragged = false;
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return; const dx = e.clientX - x0; if (Math.abs(dx) > 10) lobby.dragged = true;
    let o = -dx / (Math.min(innerWidth, 520) * 0.62); if (lobby.index + o < 0 || lobby.index + o > N - 1) o *= 0.3; lobby.offset = lobby.index + Math.max(-1, Math.min(1, o));
    if (e.timeStamp > lastT) { vx = (e.clientX - lastX) / (e.timeStamp - lastT); lastX = e.clientX; lastT = e.timeStamp; }
  });
  const end = (e) => {
    if (e.pointerId !== id) return; id = null; lobby.dragging = false; if (!lobby.dragged) return;
    const o = lobby.offset - lobby.index, step = Math.abs(vx) > 0.35 ? -Math.sign(vx) : Math.abs(o) > 0.32 ? Math.sign(o) : 0, to = Math.max(0, Math.min(N - 1, lobby.index + step));
    if (to !== lobby.index) select(to); else settle(); setTimeout(() => { lobby.dragged = false; }, 0);
  };
  function settle() { lobby.offset += (lobby.index - lobby.offset) * 0.2; if (Math.abs(lobby.offset - lobby.index) > 0.002 && !lobby.dragging) requestAnimationFrame(settle); else if (!lobby.dragging) lobby.offset = lobby.index; }
  addEventListener('pointerup', end); addEventListener('pointercancel', end);
  addEventListener('keydown', (e) => {
    if (document.querySelector('.lobby-sheet:not(.hidden)')) { if (e.key === 'Escape') close(); return; }
    if (e.key === 'ArrowRight') select(lobby.index + 1); if (e.key === 'ArrowLeft') select(lobby.index < 0 ? N - 1 : lobby.index - 1); if (e.key === 'Escape') select(-1);
    if (e.key === 'Enter' && lobby.index >= 0 && !e.target.closest('button, a')) play(GAMES[lobby.index]);
  });
  let wheel = 0; addEventListener('wheel', (e) => { if (e.target.closest('.g-sheet-wrap') || e.ctrlKey) return; const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX; if (Math.abs(d) < 12 || e.timeStamp - wheel < 1100) return; wheel = e.timeStamp; select(lobby.index + Math.sign(d)); }, { passive: true });

  // ---------------------------------------------------------------- Play and Continue
  function play(g) { if (!g) return; const page = pageFor(g); if (!page) { send(g); return; } if (lobby.launch) lobby.launch(g.id); else location.href = page; }
  async function send(g) { const said = await sendLink(g, './'); if (said) ui.toast(said); }
  $('#l-send').addEventListener('click', () => send(GAMES[lobby.index]));
  $('#l-play').addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); play(GAMES[lobby.index]); });
  if (last) {
    const g = GAMES.find((x) => x.id === last.game);
    if (g && pageFor(g)) {      // nothing to continue where the game can't run
      const c = $('#continue'); c.hidden = false; c.style.setProperty('--a', g.colors[0]);
      $('#c-title').textContent = g.title; $('#c-label').textContent = last.label || ''; c.setAttribute('aria-label', `Continue ${g.title}`); c.addEventListener('click', () => play(g));
    }
  }

  // ---------------------------------------------------------------- sheets and tabs
  const sheets = { progress: $('#s-progress'), settings: $('#s-settings'), about: $('#s-about'), today: $('#s-today') };
  // the Today button: level ring and how many of today's challenges are done
  function paintToday() {
    const [d, n] = todayCount();
    $('#l-lv').textContent = Profile.level();
    $('#l-ring').style.setProperty('--p', `${(Profile.progress() * 100).toFixed(1)}%`);
    $('#l-count').textContent = `${d}/${n}`;
    $('#l-today').classList.toggle('all', d === n);
  }
  paintToday();
  let open = null;
  function openSheet(name) {
    if (open === name) return;
    for (const [k, el] of Object.entries(sheets)) el.classList.toggle('hidden', k !== name);
    open = name;
    for (const t of ['games', 'progress', 'settings']) $('#t-' + t).classList.toggle('on', t === (name === 'about' ? 'games' : name || 'games'));
    ui.screenChanged();
  }
  const close = () => openSheet(null);
  for (const el of Object.values(sheets)) { ui.sheet(el, close); const x = Object.assign(document.createElement('button'), { type: 'button', className: 'h-close', innerHTML: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' }); x.setAttribute('aria-label', 'Close'); x.addEventListener('click', close); el.querySelector('.g-sheet').prepend(x); }
  ui.navigation({ isRoot: () => !open, back: close });
  $('#t-games').addEventListener('click', close);
  $('#t-progress').addEventListener('click', () => { renderProgress(); openSheet('progress'); });
  $('#t-settings').addEventListener('click', () => { renderSettings(); openSheet('settings'); });
  $('#l-about').addEventListener('click', () => openSheet('about'));
  $('#l-today').addEventListener('click', () => { renderToday($('#today-sheet')); openSheet('today'); });

  // Progress: each game's records, read from its save, and its Save for offline button.
  function renderProgress() {
    $('#p-list').innerHTML = GAMES.map((g) => {
      const p = progress(g.id);
      const stars = p.stars ? `<span class="p-stars">${ui.icon('star')}${p.stars[0]} / ${p.stars[1]}</span>` : '';
      return `<section class="p-game" style="--a:${g.colors[0]};--b:${g.colors[1]}"><header><h3 class="${g.face}">${g.title}</h3>${stars}</header>
        <dl>${p.rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
        <button type="button" class="offline g-btn sm ghost" data-game="${g.id}" hidden>Save for offline</button></section>`;
    }).join('');
    for (const b of $('#p-list').querySelectorAll('.offline')) wireOffline(b);
  }

  // Settings: sound, screen, graphics and installing the app.
  const gallery = load('gallery', { sound: true });
  function renderSettings() {
    gallery.sound = load('gallery', { sound: true }).sound;
    ui.settingsList($('#set-list'), [
      { k: 'sound', label: 'Sound in the hall', on: !!gallery.sound },
      ...settingsRows().map(([k, label, on]) => ({ k, label, on })),
      { k: 'quality', label: 'Graphics', value: quality.mode[0].toUpperCase() + quality.mode.slice(1) },
      install.available() && { k: 'install', label: 'Install the Arcade app', value: 'Install' },
    ]);
  }
  $('#set-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    const k = b.dataset.k;
    if (toggleSetting(k)) { renderSettings(); return; }
    if (k === 'sound') {
      const btn = $('#sound');
      if (btn && window.gallery) btn.click();                          // the hall keeps its own switch in step
      else { gallery.sound = !gallery.sound; save('gallery', gallery); }
    } else if (k === 'quality') {
      const o = ['auto', 'high', 'low'];
      quality.setMode(o[(o.indexOf(quality.mode) + 1) % 3]);
    } else if (k === 'install') { install.run(); return; }
    setTimeout(renderSettings, 0);
  });

  // About: each game in a few lines, then the page's own words.
  const credits = document.querySelector('.credits');
  if (credits) $('#about-body').append(...[...credits.children].map((n) => n.cloneNode(true)));
  $('#about-body').insertAdjacentHTML('afterbegin', `<p>Free 3D games that run in your browser. No sign-up, no ads, no downloads.</p>${GAMES.map((g) => `<section><h3 class="${g.face}">${g.title}</h3><p>${g.about}</p><p class="controls">${g.controls}</p></section>`).join('')}`);

  // coming back to the page from a game (bfcache): close any sheet
  addEventListener('pageshow', (e) => { if (e.persisted) { close(); paintToday(); } });
}
