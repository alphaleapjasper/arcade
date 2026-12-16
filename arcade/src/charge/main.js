// Charge: the app. Backdrop, map, level cards, the game, win/lose/so-close, chest, streak, daily
// gift, settings and toasts; a port of game/charge/scripts/main.gd, game_screen.gd and map_screen.gd.
// Test hooks (window.chargeState/chargeAction/chargeStart/chargeTap) match the Godot web build.
import { setPlaying, settingsRows, toggleSetting, canVibrate } from '../shared/mobile.js';
import '../shared/base.css';
import * as ui from '../shared/ui.js';
import { played } from '../shared/resume.js';
import { TOPUP, offersTopup } from './economy.js';
import './charge.css';
import * as THREE from 'three';
import { ToneMappingMode } from 'postprocessing';
import { audio } from '../shared/audio.js';
import { makeRenderer, makeComposer } from '../shared/post.js';
import { shareScore } from '../shared/share.js';
import { quality } from '../shared/quality.js';
import { Save, today } from './save.js';
import { Sfx, Music, Haptics, loadSounds } from './sound.js';
import { PALETTES, CARDS, getLevel, palette, zoneOf, count, Core } from './levels.js';
import { loadMeshes, TIME, zoneEnvironment, renderGemIcons } from './look.js';
import { makeBackdrop } from './backdrop.js';
import { Board } from './board.js';
import { Fx } from './fx.js';
import '../shared/pwa.js';           // offline play and updates (built site only)

import { openOnline } from '../shared/online.js';
import { feedMatch } from '../shared/feed.js';
import { Profile } from '../shared/profile.js';
import { xpStrip } from '../shared/xpbar.js';
import { coach, say, resetTips, onlineTip } from '../shared/coach.js';
const $ = (s) => document.querySelector(s);
const TIPS = {
  1: 'Tap a gem to add a charge. The dots show how full it is.',
  2: 'At 4 charges a gem bursts and charges its neighbours. Tap gems with 3 dots.',
  3: 'Set off 6 in one chain for a Nova, 10 for a Prism.',
};
const BOOSTERS = ['hammer', 'surge', 'prism'];
const BOOSTER_TIPS = { hammer: 'Tap any piece to smash it. No move used.', surge: 'Tap a spot to add a charge to everything around it.', prism: 'Tap a gem to turn it into a Prism.' };
const ICON = (k) => `icons/${k}.png`;
let gemIcons = [];
const goalIcon = (k) => gemIcons[k] || ICON('piece_' + k);
const SVG_CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

// ------------------------------------------------------------------ renderer
const canvas = $('#stage');
const renderer = makeRenderer(canvas);
renderer.shadowMap.enabled = quality.tier >= 1;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;   // redrawn only while pieces move (see frame())
let shadowTick = 0;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 120);
const post = makeComposer(renderer, scene, camera, {
  bloom: { intensity: 1.05, threshold: 0.82, smoothing: 0.2, radius: 0.68 }, vignette: 0.42, noise: 0.025, toneMapping: ToneMappingMode.NEUTRAL,
});
scene.environmentIntensity = 0.6;
const fx = new Fx($('#fx'));

// The zone scene behind everything, painted by a shader, crossfading when the zone changes.
const backdrop = makeBackdrop(scene, renderer, { themeColor: true });

// ------------------------------------------------------------------ state
let screen = 'loading';
let board = null;
let levelN = 1;
let extraUsed = false;
let ended = false;
let lastGot = {};
let actions = {};          // name -> function, for the buttons on the open card (and tests)

function setPalette(n, animate = true) { backdrop.show(zoneOf(n), animate); }

function show(id, on) { $(id).classList.toggle('hidden', !on); }

function toast(text) { ui.toast(text, 2600); }

function clickSound() { Sfx.play('click'); Haptics.tap(); }

// ------------------------------------------------------------------ map
const MAP = { step: 0, gap: 0, node: 0, padB: 0, padT: 0 };

function buildMap() {
  const w = Math.min(window.innerWidth, 900);
  const s = Math.min(0.62, Math.max(0.4, window.innerWidth / 1080));
  Object.assign(MAP, { step: 150 * s, gap: 170 * s, node: 124 * s, padB: 420 * s + 60, padT: 260 * s + 120 });
  const total = MAP.padB + MAP.padT + 99 * MAP.step + 4 * MAP.gap;
  const left = (window.innerWidth - w) / 2;
  const pos = (n) => {
    const zone = Math.floor((n - 1) / 20);
    return { x: left + w / 2 + Math.sin(n * 0.85) * w * 0.27, y: total - MAP.padB - (n - 1) * MAP.step - zone * MAP.gap };
  };
  MAP.pos = pos;
  const open = Save.unlocked();
  const path = $('#map-path');
  path.style.height = total + 'px';
  path.style.setProperty('--n', MAP.node + 'px');
  let html = '';
  // A soft band of each zone's colour behind its levels, and the zone's name.
  PALETTES.forEach((pal, z) => {
    const top = pos(Math.min(z * 20 + 20, 100)).y - 120 * s - 40, bot = pos(z * 20 + 1).y + 140 * s + 30;
    html += `<div class="band" style="top:${top}px;height:${bot - top}px;background:linear-gradient(transparent, ${pal.mid}55 18%, ${pal.mid}55 82%, transparent)"></div>`;
  });
  // The dotted path.
  let dots = '';
  const cur = open;
  for (let i = 2; i <= 100; i++) {
    const a = pos(i - 1), b = pos(i);
    const d = Math.hypot(b.x - a.x, b.y - a.y), steps = Math.floor(d / (26 * s + 4));
    for (let k = 1; k < steps; k++) {
      const x = a.x + (b.x - a.x) * k / steps, y = a.y + (b.y - a.y) * k / steps;
      dots += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(6 * s + 1).toFixed(1)}" fill="rgba(255,255,255,${i <= cur ? 0.45 : 0.18})"/>`;
    }
  }
  html += `<svg class="dots" viewBox="0 0 ${window.innerWidth} ${total}" preserveAspectRatio="none">${dots}</svg>`;
  PALETTES.forEach((pal, z) => {
    const y = pos(z * 20 + 1).y + (z > 0 ? MAP.gap * 0.55 + 20 * s : 150 * s);
    const band = new THREE.Color(pal.band).lerp(new THREE.Color(1, 1, 1), 0.4).getStyle();
    html += `<div class="banner" style="top:${y}px;background:${pal.top}e6;border-color:${pal.band}cc;color:${band}">${pal.name}</div>`;
  });
  for (let n = 1; n <= 100; n++) {
    const p = pos(n), st = Save.stars(n);
    const kind = st > 0 ? 'done' : n > open ? 'locked' : 'open';
    const cls = `node ${kind}${n === open && st === 0 ? ' current' : ''}`;
    html += `<button class="${cls}" data-n="${n}" style="left:${p.x}px;top:${p.y}px;background-image:url(${ICON('node_' + kind)})" aria-label="Level ${n}${st ? `, ${st} stars` : ''}">${n}</button>`;
    html += `<div class="node-stars" style="left:${p.x}px;top:${p.y + MAP.node * 0.42}px">${[0, 1, 2].map((k) => `<img src="${ICON('star')}" class="${k < st ? '' : 'off'}" alt="">`).join('')}</div>`;
  }
  path.innerHTML = html;
  $('#total-stars').textContent = Save.totalStars();
  $('#chest-fill').style.width = `${(Save.data.chest | 0) / 9 * 100}%`;
  $('#chest-count').textContent = `${Save.data.chest | 0}/9`;
  $('#play-next').textContent = `Play level ${open}`;
}

function scrollMapTo(n) {
  const p = MAP.pos(Math.min(Math.max(n, 1), 100));
  $('#map').scrollTop = p.y - window.innerHeight * 0.55;
}

$('#map-path').addEventListener('click', (e) => {
  const b = e.target.closest('.node');
  if (!b) return;
  const n = +b.dataset.n;
  if (n > Save.unlocked()) {
    Sfx.play('stone_hit', 0.8);
    toast(`Finish level ${n - 1} first.`);
    return;
  }
  clickSound();
  showLevelCard(n);
});

// The backdrop follows the zone you're looking at.
$('#map').addEventListener('scroll', () => {
  if (screen !== 'map') return;
  const mid = $('#map').scrollTop + window.innerHeight * 0.5;
  let best = 1, bd = 1e9;
  for (let z = 0; z < 5; z++) {
    const d = Math.abs(MAP.pos(z * 20 + 10).y - mid);
    if (d < bd) { bd = d; best = z * 20 + 1; }
  }
  setPalette(best);
}, { passive: true });

function showMap() {
  closeModal();
  endBoard();
  screen = 'map';
  setPlaying(false);
  buildMap();
  show('#map', true); show('#map-top', true); show('#play-next', true); show('#duel', true); show('#game', false);
  backdrop.dim(1);
  actions = { play: () => showLevelCard(Save.unlocked()) };
  setPalette(Save.unlocked());
  scrollMapTo(Save.unlocked());
  Music.forMap();
}
$('#play-next').addEventListener('click', () => { clickSound(); showLevelCard(Save.unlocked()); });
$('#gear').addEventListener('click', () => { clickSound(); showSettings(); });

// ------------------------------------------------------------------ cards
function closeModal() {
  actions = screen === 'map' ? { play: () => showLevelCard(Save.unlocked()) } : {};
  show('#modal', false);
  $('#card').innerHTML = '';
}

/** A card in the middle of the screen. buttons: [[label, kind, action name, fn], ...] */
function showCard(html, buttons, { stack = false } = {}) {
  actions = {};
  const card = $('#card');
  card.innerHTML = html;
  if (buttons.length) {
    const row = document.createElement('div');
    row.className = 'buttons';
    for (const [label, kind, name, fn] of buttons) {
      const b = document.createElement('button');
      b.className = `btn ${kind}`;
      b.textContent = label;
      b.addEventListener('click', () => { clickSound(); fn(); });
      actions[name] = fn;
      row.appendChild(b);
    }
    card.appendChild(row);
  }
  card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
  show('#modal', true);
  ui.screenChanged();
  if (!stack) card.querySelector('.btn.go')?.focus({ preventScroll: true });
  return card;
}

function goalRow(goals, got = {}) {
  return `<div class="goal-row">${Object.keys(goals).map((k) => `<div class="chip"><img src="${goalIcon(k)}" alt="${k}"><b>${Math.max(0, goals[k] - (got[k] | 0))}</b></div>`).join('')}</div>`;
}

function starsRow(n) {
  return `<div class="stars">${[0, 1, 2].map((k) => `<img src="${ICON('star')}" class="g-pop${k < n ? '' : ' off'}" alt="">`).join('')}</div>`;
}

function showLevelCard(n) {
  levelN = n;
  const lv = getLevel(n);
  let html = `<p class="kicker">${palette(n).name.toUpperCase()}</p><h2>Level ${n}</h2>${goalRow(lv.goals)}<p>Collect these in ${lv.moves} moves</p>`;
  const cardKey = lv.card;
  if (cardKey && CARDS[cardKey] && !Save.seen('card_' + cardKey)) {
    html += `<div class="news"><img src="${goalIcon(cardKey)}" alt=""><div><b>New: ${CARDS[cardKey][0]}</b><p>${CARDS[cardKey][1]}</p></div></div>`;
  }
  showCard(html, [['Map', 'ghost', 'close', closeModal], ['Play', 'go', 'start', () => {
    if (cardKey && CARDS[cardKey]) Save.markSeen('card_' + cardKey);
    startLevel(n);
  }]]);
}

// ------------------------------------------------------------------ playing
function areaRect() {
  const r = $('#board-area').getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

function endBoard() {
  if (board) { board.dispose(); board = null; }
  fx.clear();
}

function startLevel(n, seed = (Math.random() * 2 ** 32) >>> 0) {
  closeModal();
  endBoard();
  levelN = n;
  extraUsed = false;
  ended = false;
  winResult = null;
  screen = 'game';
  setPlaying(true);
  played('charge', `Level ${n} · ${palette(n).name}`);
  ui.screenChanged();
  setPalette(n);
  Music.forZone(zoneOf(n));
  show('#map', false); show('#map-top', false); show('#play-next', false); show('#duel', false); show('#game', true);
  backdrop.dim(0.92);
  const lv = getLevel(n);
  renderer.shadowMap.enabled = quality.tier >= 1;
  board = new Board(lv, seed, palette(n), fx, camera, {
    shadows: quality.tier >= 1,
    on: {
      moved: refresh,
      boosterUsed: (name) => { Save.useBooster(name); refresh(); },
      special: (kind) => {
        const key = 'special_' + kind;
        if (!Save.seen(key)) {
          Save.markSeen(key);
          toast(kind === 'nova' ? 'Nova! Tap it to clear its row and column.' : 'Prism! Tap it to burst every gem of its colour.');
        }
      },
      callout: (chain) => { if (chain >= 14) post.setChroma(Math.min(10, chain * 0.35)); },
    },
  });
  scene.add(board.root);
  scene.environment = zoneEnvironment(renderer, palette(n).tile, palette(n).band);
  // HUD
  const goals = $('#goals');
  goals.innerHTML = Object.keys(lv.goals).map((k) => `<div class="chip" data-k="${k}"><img src="${goalIcon(k)}" alt="${k}"><b>0</b><span class="check">${SVG_CHECK}</span></div>`).join('');
  $('#zone-tag').textContent = `${palette(n).name}  ·  Level ${n}`;
  const tip = $('#tip');
  tip.textContent = TIPS[n] || '';
  tip.style.opacity = 1;
  lastGot = Object.assign({}, board.g.got);
  layout();
  refresh();
  if (!duel) setTimeout(() => { if (screen === 'game') coach('charge', [
    { el: '#board-area', title: 'How to play', text: say('Tap a gem to charge it: the dots show how full it is. A full gem bursts and charges its neighbours, which can burst in turn.', 'Click a gem to charge it: the dots show how full it is. A full gem bursts and charges its neighbours, which can burst in turn.') },
    { el: '#goals', text: 'Collect these to clear the level. Long chain reactions collect the most.' },
    { el: '#moves', text: 'Every tap uses a move. Moves left over at the end earn you more stars.' },
  ]); }, 500);
}

function refresh() {
  if (!board) return;
  const g = board.g;
  const left = Math.max(0, g.moves - g.used);
  $('#moves-left').textContent = left;
  $('#moves').classList.toggle('low', left <= 5 && g.state === 'play');
  for (const chip of document.querySelectorAll('#goals .chip')) {
    const k = chip.dataset.k;
    const need = Math.max(0, (g.goals[k] | 0) - (g.got[k] | 0));
    chip.querySelector('b').textContent = need;
    chip.classList.toggle('met', need === 0);
    if ((g.got[k] | 0) !== (lastGot[k] | 0)) { chip.classList.remove('bump'); void chip.offsetWidth; chip.classList.add('bump'); }
  }
  lastGot = Object.assign({}, g.got);
  if (duel) duel.progress({ left: Core.left(g), used: g.used, w: g.state === 'win' ? 1 : 0 });
  for (const b of document.querySelectorAll('.booster')) {
    const name = b.dataset.b, on = board.mode === name;
    b.querySelector('b').textContent = Save.booster(name);
    b.classList.toggle('on', on);
    b.classList.toggle('empty', Save.booster(name) <= 0 && !on);
  }
  const tip = $('#tip');
  if (g.used > 0 && tip.textContent && levelN > 3) tip.textContent = '';
  else if (g.used > 0 && levelN <= 3) tip.style.opacity = 0.7;
}

for (const b of document.querySelectorAll('.booster')) {
  b.addEventListener('click', () => {
    clickSound();
    if (!board || board.busy() || board.g.state !== 'play') return;
    const name = b.dataset.b;
    if (board.mode === name) board.mode = '';
    else if (Save.booster(name) > 0) { board.mode = name; board.clearHint(); toast(BOOSTER_TIPS[name]); }
    else toast(`No ${name} left. Win levels to earn more.`);
    refresh();
  });
}

$('#leave').addEventListener('click', () => { clickSound(); askLeave(); });

function askLeave() {
  if (duel) {
    showCard('<h2>Leave the duel?</h2><p>Your rival wins this one.</p>',
      [['Keep playing', 'ghost', 'close', closeModal], ['Leave', 'go', 'leave', () => { closeModal(); duel?.leave(); }]]);
    return;
  }
  if (board && board.g.state === 'win') commitWin();
  // A won level is already counted; out of moves is still this try, so leaving it ends the streak too.
  if (!board || board.g.used === 0 || board.g.state === 'win') { showMap(); return; }
  const streak = Save.data.streak | 0;
  showCard(`<h2>Leave level?</h2><p>You'll lose this try${streak > 0 ? ` and your ${streak}-win streak` : ''}.</p>`,
    [['Keep playing', 'ghost', 'close', closeModal], ['Leave', 'go', 'leave', () => {
      Save.recordLoss(); showMap();
    }]]);
}

// A win counts the moment the last goal is met, not when the end card shows: the chain can take a
// few seconds to play out, and leaving, Back or closing the page in that time must not lose it.
let winResult = null;
function commitWin(force = false) {
  if (duel) return null;            // a duel never touches the map, stars or streak
  if (winResult || !board || !(force || board.g.state === 'win')) return winResult;
  const g = board.g;
  const had = Save.stars(levelN) | 0;
  winResult = Save.recordWin(levelN, g.moves - g.used, getLevel(levelN).moves);
  winResult.award = Profile.award('charge', 5 + 5 * Math.max(0, winResult.stars - had), { wins: 1, three: winResult.stars === 3 ? 1 : 0, chain: g.best });
  return winResult;
}

function onFinished(win) {
  const g = board.g;
  if (duel) {
    duel.finish({ win: !!win, left: Core.left(g), used: g.used });
    if (win) { Sfx.play('win'); Haptics.success(); fx.confetti(120); toast('Cleared!'); } else { Sfx.play('lose'); toast('Out of moves'); }
    return;
  }
  if (win) {
    const left = g.moves - g.used;
    const { stars, gift, chests, award } = commitWin(true);
    Sfx.play('win');
    Haptics.success();
    fx.confetti(160);

    const title = stars === 3 ? 'Perfect!' : stars === 2 ? 'Great job!' : 'You did it!';
    let html = `<p class="kicker">LEVEL ${levelN} COMPLETE</p><h2>${title}</h2>${starsRow(stars)}<p>${left} move${left === 1 ? '' : 's'} to spare · best chain ${g.best}</p>`;
    if (gift) html += `<p class="gold">${gift}</p>`;
    html += '<button type="button" class="share-link" id="w-share">Share</button>';
    const next = levelN < count();
    const after = (go) => (chests > 0 ? chestCard(chests, go) : go());
    const card = showCard(html, [['Map', 'ghost', 'map', () => after(showMap)],
      [next ? 'Next level' : 'All done', 'go', 'next', () => after(() => (next ? showLevelCard(levelN + 1) : showMap()))]]);
    // the stars pop in one by one (each with its chime), then the off ones and the buttons
    xpStrip(card.querySelector('.buttons').parentElement, award, card.querySelector('.buttons'));
    const imgs = [...card.querySelectorAll('.stars img')], btns = [...card.querySelectorAll('.buttons .btn')];
    btns.forEach((b) => b.classList.add('g-pop'));
    (async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      await wait(200);
      for (let k = 0; k < stars; k++) {
        if (!card.isConnected) return;
        imgs[k].classList.add('on'); Sfx.play('star', 1 + k * 0.12); ui.haptic('light');
        await wait(250);
      }
      imgs.slice(stars).forEach((i) => i.classList.add('on'));
      ui.popIn(btns, { first: 40, gap: 90 });
    })();
    const n = levelN, zone = PALETTES[zoneOf(levelN)]?.name || '';
    card.querySelector('#w-share').addEventListener('click', () => {
      clickSound();
      shareScore({
        game: 'Charge', accent: ['#ffcf4d', '#ff4d6d'], canvas, toast,
        big: `Level ${n} ${'★'.repeat(stars)}`, line: `${zone ? zone + ' · ' : ''}${left} move${left === 1 ? '' : 's'} to spare${g.best > 1 ? ` · chain of ${g.best}` : ''}`,
        text: `I cleared level ${n} of Charge with ${stars} star${stars === 1 ? '' : 's'}. Free in your browser:`,
      });
    });
    return;
  }
  const need = Core.left(g);
  Sfx.play('lose');
  if (offersTopup(need, extraUsed)) {   // see economy.js
    const warn = (Save.data.streak | 0) > 0 ? `Giving up ends your ${Save.data.streak}-win streak.` : 'One free move per try.';
    showCard(`<p class="kicker">OUT OF MOVES</p><h2>So close!</h2><p>You only needed ${need} more.</p>${goalRow(g.goals, g.got)}<p>${warn}</p>`,
      [['Give up', 'ghost', 'giveup', lost], [`+${TOPUP} move · free`, 'go', 'more', () => {
        extraUsed = true;
        closeModal();
        ended = false;
        board.addMoves(TOPUP);
      }]]);
    return;
  }
  lost();
}

function lost() {
  const had = Save.data.streak | 0;
  if (board) Profile.award('charge', 0, { chain: board.g.best });   // a long chain still counts for today's challenge
  Save.recordLoss();
  showCard(`<p class="kicker">LEVEL ${levelN}</p><h2>Level failed</h2><p>${had > 0 ? `Your ${had}-win streak is over. ` : ''}Every try deals a new board.</p>`,
    [['Map', 'ghost', 'map', showMap], ['Try again', 'go', 'retry', () => startLevel(levelN)]]);
}

function chestCard(n, then) {
  Sfx.play('chest');
  Haptics.success();
  showCard(`<p class="kicker">9 STARS COLLECTED</p><img class="big-icon" src="${ICON('chest')}" alt=""><h2>Chest opened!</h2><p>+${2 * n} hammers, +${n} surge, +${n} prism</p>`,
    [['Collect', 'go', 'collect', then]]);
}

function strHash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return h >>> 0; }

function dailyGift() {
  const d = today();
  if (Save.data.daily === d) return;
  const first = !Save.data.daily;
  Save.data.daily = d;
  const pick = BOOSTERS[strHash(d) % 3];
  Save.data.boosters[pick] = Save.booster(pick) + 1;
  Save.write();
  if (first) return;
  showCard(`<p class="kicker">DAILY GIFT</p><img class="big-icon" src="${ICON(pick)}" alt=""><h2>Welcome back!</h2><p>Here's a free ${pick} for today.</p>`,
    [['Thanks', 'go', 'close', closeModal]]);
}

function showSettings() {
  const card = showCard(`<h2>Settings</h2><div id="set-list" class="set-list"></div>
    <p class="credits">Font: Fredoka (SIL Open Font License). Sound effects and music made with ElevenLabs. Rules shared with the Godot build.</p>`,
  [['Done', 'go', 'close', closeModal]], { stack: true });
  card.classList.add('settings-card');
  const list = card.querySelector('#set-list');
  const render = () => ui.settingsList(list, [
    { head: 'Sound' },
    { k: 'sound', label: 'Sound effects', on: !!Save.data.sound },
    { k: 'music', label: 'Music', on: !!Save.data.music },
    canVibrate && { k: 'haptics', label: 'Vibration', on: !!Save.data.haptics },
    { head: 'Device' },
    ...settingsRows().map(([k, label, on]) => ({ k, label, on })),
    { k: 'quality', label: 'Graphics', value: quality.mode[0].toUpperCase() + quality.mode.slice(1) },
    { k: 'tips', label: 'Show tips again', value: 'Reset' },
    { k: 'reset', label: 'Reset progress', danger: true },
  ]);
  render();
  list.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]');
    if (!b) return;
    clickSound();
    const s = b.dataset.k;
    if (toggleSetting(s)) { render(); return; }
    if (s === 'sound') { Save.data.sound = !Save.data.sound; Save.write(); }
    else if (s === 'music') Music.setEnabled(!Save.data.music);
    else if (s === 'haptics') { Save.data.haptics = !Save.data.haptics; Save.write(); }
    else if (s === 'quality') { const order = ['auto', 'high', 'low']; quality.setMode(order[(order.indexOf(quality.mode) + 1) % 3]); }
    else if (s === 'tips') { resetTips('charge'); toast('Tips will show on your next level'); return; }
    else if (s === 'reset') {
      ui.confirmBox('Erase all your stars and start again from level 1?', { yes: 'Erase', danger: true }).then((ok) => { if (ok) { Save.reset(); showMap(); } });
      return;
    }
    render();
  });
}

// The phone's Back gesture: closes the open card; in a level it asks to leave.
ui.configure({ haptics: () => Save.data.haptics !== false });
ui.hydrateIcons();
ui.navigation({
  isRoot: () => screen !== 'game' && $('#modal').classList.contains('hidden'),
  back() {
    if (!$('#modal').classList.contains('hidden')) (actions.close || actions.map || actions.giveup || actions.collect || closeModal)();
    else if (screen === 'game') askLeave();
  },
});

// ------------------------------------------------------------------ input
canvas.addEventListener('pointerdown', (e) => {
  if (screen !== 'game' || !board || !$('#modal').classList.contains('hidden')) return;
  board.tapAt(e.clientX, e.clientY);
});

let unlocked = false;
function unlockAudio() {
  audio.unlock();
  if (!unlocked) { unlocked = true; Music.resume(); }
}
window.addEventListener('pointerdown', unlockAudio, { capture: true });
window.addEventListener('keydown', (e) => {
  unlockAudio();
  if (e.key === 'Escape') {
    if (!$('#modal').classList.contains('hidden') && actions.close) actions.close();
    else if (screen === 'game') askLeave();
  }
});
document.addEventListener('visibilitychange', () => {
  if (!audio.ctx) return;
  if (document.hidden) audio.ctx.suspend(); else audio.ctx.resume();
});

// ------------------------------------------------------------------ layout + loop
function layout() {
  const w = window.innerWidth, h = window.innerHeight;
  post.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  fx.resize(w, h);
  backdrop.resize(w, h);
  if (board) board.fit(areaRect(), w, h);
}
let resizeTimer = 0;
window.addEventListener('resize', () => {
  layout();
  clearTimeout(resizeTimer);
  if (screen === 'map') resizeTimer = setTimeout(() => { const top = $('#map').scrollTop; buildMap(); $('#map').scrollTop = top; }, 150);
});
quality.onChange(() => layout());

let last = performance.now();
function frame(now) {
  if (!quality.pace(now, screen === 'game' ? 0 : quality.menuFps)) { requestAnimationFrame(frame); return; }
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  TIME.value += dt;
  quality.sample(dt);
  backdrop.update(dt);
  if (board) {
    board.update(dt);
    if (board.g.state === 'win') commitWin();
    if (!ended && board.g.state !== 'play' && !board.busy()) {
      ended = true;
      const win = board.g.state === 'win', b = board;
      setTimeout(() => { if (board === b) onFinished(win); }, 450);
    }
    Save.data.played_seconds = (+Save.data.played_seconds || 0) + dt;
  }
  if (post.chromaAmount > 0) { const v = post.chromaAmount * Math.exp(-dt * 4); post.setChroma(v < 0.02 ? 0 : v); }
  fx.update(dt);
  // The shadow map costs a second pass over every piece; while the board is still it changes
  // only by idle wobble, so refresh it every 6th frame then.
  renderer.shadowMap.needsUpdate = !board || !board.settled || (shadowTick++ % 6 === 0);
  post.render(dt);
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ online duel
// Two players, one level (8-40, picked by the round's seed) dealt from the same seed, so both boards
// start identical. No boosters and no free extra move; nothing is saved to the map. Clearing beats
// not clearing (fewer moves used wins between two clears); otherwise fewer goals left wins.
let duel = null, duelTimers = [];
const DUEL_COLORS = ['#ffcf4d', '#29e7ff'];
function goOnline(joinCode) {
  unlockAudio();
  openOnline({
    game: 'charge', title: 'Charge', look: 0, joinCode, colors: DUEL_COLORS, botsLabel: 'Play solo instead',
    onRoom: (conn, first) => startDuel(conn, first),
    onBots: () => showLevelCard(Save.unlocked()),
  });
}
function startDuel(conn, first) {
  document.body.classList.add('duel');
  duel = feedMatch(conn, first, {
    game: 'charge', colors: DUEL_COLORS, hud: $('#game'),
    start: ({ seed, inMs }) => duelRound(seed, inMs),
    value: (d) => (d.w ? 'cleared!' : `${d.left} left · ${d.used} move${d.used === 1 ? '' : 's'}`),
    rank: (a, b) => (a.win && b.win ? a.used - b.used : a.win ? -1 : b.win ? 1 : a.left - b.left || a.used - b.used),
    label: (r) => (r.win ? `cleared · ${r.used} move${r.used === 1 ? '' : 's'}` : `${r.left} left`),
    onLeave: () => {
      duelTimers.forEach(clearTimeout); duelTimers = [];
      duel = null;
      document.body.classList.remove('duel');
      showMap();
    },
  });
  refresh();
}
function duelRound(seed, inMs) {
  duelTimers.forEach(clearTimeout); duelTimers = [];
  const n = 8 + (seed % 33);
  startLevel(n, seed);
  // The board waits under a card until the shared start.
  showCard(`<p class="kicker">DUEL · LEVEL ${n}</p><h2>Same board, same moves</h2><p class="duel-count" id="duel-count">3</p>`, []);
  for (let i = 3; i >= 1; i--) {
    duelTimers.push(setTimeout(() => { const c = $('#duel-count'); if (c) c.textContent = String(i); clickSound(); }, Math.max(0, inMs - i * 1000)));
  }
  duelTimers.push(setTimeout(() => { closeModal(); Sfx.play('star', 1.3); }, Math.max(0, inMs)));
}
$('#duel').addEventListener('click', () => { clickSound(); goOnline(); });

// ------------------------------------------------------------------ test hooks
function debugState() {
  const d = { screen };
  if (screen === 'game' && board) {
    const g = board.g;
    Object.assign(d, {
      level: levelN, state: g.state, used: g.used, moves: g.moves, busy: board.busy(), left: Core.left(g),
      cells: g.cells.map((c, i) => {
        const p = board.cpos(i);
        return { i, x: p.x, y: p.y, tap: Core.tappable(g, i), p: c && c.k === 'orb' ? c.p : 0, s: c && c.k === 'orb' ? c.s : 0 };
      }),
    });
  } else Object.assign(d, { unlocked: Save.unlocked(), stars: Save.totalStars() });
  d.modal = !$('#modal').classList.contains('hidden');
  d.actions = Object.keys(actions);
  d.win_size = [window.innerWidth, window.innerHeight];
  d.vp_size = [window.innerWidth, window.innerHeight];
  return d;
}
Object.assign(window, {
  chargeDebug: () => ({ board, scene, renderer, post, camera }),
  chargeState() { const d = debugState(); window.chargeLast = JSON.stringify(d); return d; },
  chargeAction(name) { if (actions[name]) actions[name](); },
  chargeStart(n) {
    for (let i = 0; i < n - 1; i++) if (!Save.stars(i + 1)) Save.data.stars[i] = 1;
    Save.data.seen.card_stone = true;
    startLevel(n);
  },
  chargeTap(i) { if (board) { const p = board.cpos(i); board.tapAt(p.x, p.y); } },
  chargeDuel: () => duel?.state() ?? null,
  chargeFinish(win) { if (board) { ended = true; onFinished(!!win); } },        // tests: show the end card now
});

// ------------------------------------------------------------------ boot
async function boot() {
  const bar = $('#loader .bar i');
  let done = 0;
  const step = (p) => p.then((v) => { done++; bar.style.width = `${done / 3 * 100}%`; return v; });
  await Promise.all([
    step(loadMeshes()),
    step(loadSounds().catch(() => {})),
    step(backdrop.preload(zoneOf(Save.unlocked()))),
  ]);
  layout();
  showMap();
  const roomCode = new URLSearchParams(location.search).get('room');
  if (roomCode) goOnline(roomCode.toUpperCase());
  else dailyGift();
  // Compile the board's shaders up front so the first level opens without a hitch.
  const warm = new Board(getLevel(41), 1, PALETTES[0], fx, camera, { shadows: quality.tier >= 1 });
  scene.add(warm.root);
  scene.environment = zoneEnvironment(renderer, PALETTES[0].tile, PALETTES[0].band);
  try { gemIcons = renderGemIcons(renderer, scene.environment); } catch { /* keep the picture files */ }
  warm.fit({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }, window.innerWidth, window.innerHeight);
  try { renderer.compile(scene, camera); } catch { /* fine: compiled on first use */ }
  warm.dispose();
  layout();
  $('#loader').classList.add('done');
  PALETTES.forEach((_, z) => backdrop.preload(z));
  requestAnimationFrame((t) => { last = t; frame(t); });
}
boot().catch((err) => {
  console.error(err);
  $('#loader p').textContent = 'Could not load the game. Please reload.';
});
onlineTip('#duel');
