// The phone lobby: on touch screens the Arcade's home works like a game's home screen. Swipe the
// portals left and right (the 3D hall's camera follows, see hall.js), the chosen game's card shows
// its name, your best and a big Play button; a tab bar opens Progress and Settings as sheets, and
// Continue takes you back to the last game you played.
// The carousel state lives here (window.lobby) so it works before the 3D hall has loaded.
import * as ui from '../shared/ui.js';
import { quality } from '../shared/quality.js';
import { settingsRows, toggleSetting } from '../shared/mobile.js';
import { load, save } from '../shared/store.js';
import { lastPlayed } from '../shared/resume.js';
import { GAMES } from './games.js';
import { progress } from './progress.js';
import { renderToday, todayCount } from './today.js';
import { Profile } from '../shared/profile.js';

const $ = (s) => document.querySelector(s);
const N = GAMES.length;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function startLobby({ wireOffline, install }) {
  document.body.classList.add('lobby');
  $('#lobby').hidden = false;
  ui.hydrateIcons();

  // ---------------------------------------------------------------- the carousel
  const last = lastPlayed();
  const remembered = +sessionStorage.getItem('arcade.lobby');
  const start = Number.isInteger(remembered) && sessionStorage.getItem('arcade.lobby') != null ? remembered
    : Math.max(0, GAMES.findIndex((g) => g.id === last?.game));
  const lobby = window.lobby = {
    on: true, index: start, offset: start, target: start, dragging: false, dragged: false,
    select(i, dir) { select(i, dir); },
    go: (id) => play(GAMES.find((g) => g.id === id)),
  };

  $('#l-dots').innerHTML = GAMES.map((g, i) => `<button role="tab" aria-label="${g.title}" data-i="${i}"></button>`).join('');
  $('#l-dots').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) select(+b.dataset.i); });

  function paintCard(dir = 1) {
    const g = GAMES[lobby.index], card = $('#l-card');
    card.style.setProperty('--a', g.colors[0]);
    card.style.setProperty('--b', g.colors[1]);
    card.style.setProperty('--dir', dir);
    $('#l-kind').textContent = g.kind;
    $('#l-title').textContent = g.title;
    $('#l-tag').textContent = g.tagline;
    $('#l-best').textContent = progress(g.id).best;
    const play = $('#l-play');
    play.href = g.href;
    play.setAttribute('aria-label', `Play ${g.title}`);
    for (const b of $('#l-dots').children) b.setAttribute('aria-selected', String(+b.dataset.i === lobby.index));
    card.classList.remove('swap'); void card.offsetWidth; card.classList.add('swap');
  }
  function select(i, dir) {
    i = Math.max(0, Math.min(N - 1, i));
    const was = lobby.index;
    lobby.target = i;
    if (i === was) return;
    lobby.index = i;
    sessionStorage.setItem('arcade.lobby', String(i));
    ui.click('tap');
    ui.haptic('light');
    paintCard(dir ?? Math.sign(i - was));
  }
  paintCard();

  // Swipe anywhere on the hall (not on the card, tabs or sheets) to move between portals. The
  // camera follows the finger 1:1, then settles on the nearest portal (a flick moves one).
  let x0 = 0, t0 = 0, base = 0, id = null, lastX = 0, lastT = 0, vx = 0;
  const width = () => Math.min(innerWidth, 520) * 0.62;          // finger travel for one portal
  addEventListener('pointerdown', (e) => {
    if (id != null || e.target.closest('.lobby-card > *, .tabbar, .lobby-top, .continue, .g-sheet-wrap, .sound, .g-dialog')) return;
    id = e.pointerId; x0 = lastX = e.clientX; t0 = lastT = e.timeStamp; base = lobby.offset; vx = 0;
    lobby.dragging = true; lobby.dragged = false;
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - x0;
    if (Math.abs(dx) > 10) lobby.dragged = true;
    let o = base - dx / width();
    if (o < 0) o = -Math.pow(-o, 0.7) * 0.35;                          // rubber band at the ends
    if (o > N - 1) o = N - 1 + Math.pow(o - (N - 1), 0.7) * 0.35;
    lobby.offset = o;
    if (e.timeStamp > lastT) { vx = (e.clientX - lastX) / (e.timeStamp - lastT); lastX = e.clientX; lastT = e.timeStamp; }
    const near = Math.round(Math.max(0, Math.min(N - 1, o)));
    if (near !== lobby.index) select(near, Math.sign(near - lobby.index));
  });
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null; lobby.dragging = false;
    if (!lobby.dragged) return;
    let i = Math.round(lobby.offset);
    if (Math.abs(vx) > 0.35) i = Math.round(base) + (vx < 0 ? 1 : -1);  // a flick: one portal on
    select(i);
    lobby.target = lobby.index;
    setTimeout(() => { lobby.dragged = false; }, 0);
  };
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
  addEventListener('keydown', (e) => {
    if (document.querySelector('.lobby-sheet:not(.hidden)')) return;
    if (e.key === 'ArrowRight') select(lobby.index + 1);
    if (e.key === 'ArrowLeft') select(lobby.index - 1);
  });
  // without the 3D hall (or before it loads) the offset still eases to the chosen portal
  (function ease() {
    if (!lobby.dragging) lobby.offset += (lobby.target - lobby.offset) * (reduced() ? 1 : 0.18);
    requestAnimationFrame(ease);
  })();

  // ---------------------------------------------------------------- Play and Continue
  function play(g) {
    if (!g) return;
    if (window.gallery?.go && !reduced()) {
      const i = GAMES.indexOf(g);
      select(i);
      lobby.target = lobby.offset = i;
      window.gallery.go(g.id);
    } else location.href = g.href;
  }
  $('#l-play').addEventListener('click', (e) => { e.preventDefault(); play(GAMES[lobby.index]); });
  if (last) {
    const g = GAMES.find((x) => x.id === last.game);
    if (g) {
      const c = $('#continue');
      c.hidden = false;
      c.style.setProperty('--a', g.colors[0]); c.style.setProperty('--b', g.colors[1]);
      $('#c-title').textContent = g.title;
      $('#c-label').textContent = last.label || g.tagline;
      c.setAttribute('aria-label', `Continue ${g.title}`);
      c.addEventListener('click', () => play(g));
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
  for (const el of Object.values(sheets)) ui.sheet(el, close);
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
      return `<section class="p-game" style="--a:${g.colors[0]};--b:${g.colors[1]}"><header><h3>${g.title}</h3>${stars}</header>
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
      { k: 'sound', label: 'Game previews play sound', on: !!gallery.sound },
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

  // About: the page's own words (hidden on phones) move into the sheet.
  const credits = document.querySelector('.credits');
  if (credits) $('#about-body').append(...[...credits.children].map((n) => n.cloneNode(true)));
  $('#about-body').insertAdjacentHTML('afterbegin', '<p>Free 3D games that run in your browser. No sign-up, no ads, no downloads.</p>');

  // coming back to the page from a game (bfcache): close any sheet
  addEventListener('pageshow', (e) => { if (e.persisted) { close(); paintToday(); } });
}
