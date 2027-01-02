// Glowguard: screens (title, maps, battle, pause, results, settings), building and upgrading towers
// (mouse, touch, keys), the wave button and game speed, sound, and test hooks (window.guard).
// The rules are in rules.js, the auto-player in ai.js, the 3D view in world.js.
//   ?autoplay        the auto-player builds and calls waves, and a game starts at once (tests, previews)
//   ?map=N           map for ?autoplay (0-3)      ?timescale=N  faster sim (tests)
//   ?tier=0|1|2      force a graphics tier        ?fps  frame stats overlay
import { setPlaying, settingsRows, toggleSetting, canVibrate } from '../shared/mobile.js';
import '../shared/base.css';
import * as ui from '../shared/ui.js';
import { played } from '../shared/resume.js';
import './guard.css';
import { audio } from '../shared/audio.js';
import { makeRenderer, makeComposer } from '../shared/post.js';
import { quality } from '../shared/quality.js';
import { shareScore } from '../shared/share.js';
import '../shared/pwa.js';           // offline play and updates (built site only)
import { Game, MAPS, TOWERS, TOWER_IDS, TARGETING, STEP, W, H, pathCells, ENEMIES } from './rules.js';
import { Planner } from './ai.js';
import { World } from './world.js';
import { TOWER_LOOK, PALETTES } from './look.js';
import { Save } from './save.js';
import { sfx, tick, vibrate, playMusic, music, loadSounds, setPrefs } from './sound.js';
import { openOnline, mountEmotes } from '../shared/online.js';
import { xpStrip } from '../shared/xpbar.js';
import { coach, say, resetTips, onlineTip } from '../shared/coach.js';
import { lockstep } from '../shared/lockstep.js';
import { Profile } from '../shared/profile.js';
import { OWNER_COLORS } from './world.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const AUTO = params.has('autoplay');
const AUTO_MAP = Math.min(MAPS.length - 1, Math.max(0, +(params.get('map') || 0) | 0));
const TIMESCALE = Math.min(30, Math.max(0.1, +(params.get('timescale') || 1)));   // tests only
const TARGET_NAMES = { first: 'First', last: 'Last', strong: 'Strongest', close: 'Closest' };

// ------------------------------------------------------------------ renderer
const canvas = $('#stage');
const renderer = makeRenderer(canvas);
const world = new World(renderer, { tier: quality.tier });
const post = makeComposer(renderer, world.scene, world.camera, {
  bloom: { intensity: 0.45, threshold: 1.0, smoothing: 0.3, radius: 0.55 }, vignette: 0.4, noise: 0.03, sun: world.sun, contact: { reach: 0.3, thick: 0.3, power: 0.55 }, lens: true,
  ao: { radius: 0.8, intensity: 2.4, falloff: 0.8 }, grade: { saturation: -0.06, contrast: 0.05 },
});

let touch = matchMedia('(pointer: coarse)').matches;
document.body.classList.toggle('touch', touch);

/** Space on screen the board must stay clear of (the HUD bars or the map cards). */
function margins() {
  const w = innerWidth, h = innerHeight;
  if (screen === 'hud' || screen === 'paused') {
    const top = $('.hud-top').getBoundingClientRect().bottom + 4;
    const bar = $('.bar-towers').getBoundingClientRect(), next = $('#next').getBoundingClientRect();
    const bottom = h - Math.min(bar.top, next.top) + 6;
    return { top, bottom, left: 10, right: 10 };
  }
  if (screen === 'maps') return { top: 64, bottom: h - $('#maps .panel').getBoundingClientRect().top + 8, left: w * 0.03, right: w * 0.03 };
  return { top: h * 0.08, bottom: h * 0.08, left: w * 0.04, right: w * 0.04 };
}
function resize() {
  const w = innerWidth, h = innerHeight;
  post.setSize(w, h);
  world.resize(w, h, margins());
}
addEventListener('resize', resize);
quality.onChange(() => resize());

// ------------------------------------------------------------------ screens
let screen = 'loading';
const screens = ['title', 'maps', 'hud', 'paused', 'over', 'settings'];
function show(name, { keepHud = false } = {}) {
  for (const s of screens) $('#' + s).classList.toggle('hidden', !(s === name || (keepHud && s === 'hud')));
  $('#back').classList.toggle('hidden', !(name === 'title' || name === 'maps'));
  screen = name;
  setPlaying(name === 'hud');
  resize();
  ui.screenChanged();
}

function toast(msg) { ui.toast(msg, 2200); }

function pop(text, color = '#29e7ff') {
  const el = document.createElement('div');
  el.className = 'pop';
  el.textContent = text;
  el.style.setProperty('--c', color);
  $('#pops').appendChild(el);
  setTimeout(() => el.remove(), 1300);
  while ($('#pops').children.length > 3) $('#pops').firstChild.remove();
}

function banner(html, color = '#29e7ff') {
  const b = $('#banner');
  b.innerHTML = html;
  b.style.setProperty('--c', color);
  b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
}

/** Little numbers that rise from the board (gold for a kill, a lost life). */
function float(x, y, text, bad = false) {
  const box = $('#floats');
  if (box.children.length > 16) box.firstChild.remove();
  const [sx, sy] = world.toScreen(x, y, 0.9);
  const el = document.createElement('div');
  el.className = 'float' + (bad ? ' bad' : '');
  el.textContent = text;
  el.style.left = `${sx}px`; el.style.top = `${sy}px`;
  box.appendChild(el);
  setTimeout(() => el.remove(), 900);
}

// ------------------------------------------------------------------ the game
// phase: 'demo' (the auto-player behind the menus), 'play', 'done'
let phase = 'demo';
let game = null, planner = null, acc = 0, mapIndex = 0, demoMap = 1, demoEnd = 0;
let speed = AUTO ? 1 : Save.data.speed || 1;
let armed = null;                 // tower kind picked in the dock
let selected = null;              // tower whose panel is open
let pending = null;               // touch: the cell tapped once, waiting for a second tap to build
let lastResult = null;

function startDemo() {
  phase = 'demo';
  game = new Game({ map: demoMap });
  planner = new Planner(game, { eager: true });
  demoMap = (demoMap + 1) % MAPS.length;
  world.load(game);
  world.mode = 'show';
  disarm(); deselect();
  acc = 0; demoEnd = 0;
}

function startGame(i = mapIndex) {
  if (!AUTO) audio.unlock();
  mapIndex = i;
  game = new Game({ map: i });
  played('guard', `${MAPS[i].name}`);
  planner = AUTO ? new Planner(game, { eager: true }) : null;
  world.load(game);
  world.mode = 'play';
  phase = 'play';
  acc = 0;
  disarm(); deselect();
  $('#floats').innerHTML = '';
  shown = {};
  renderBar();
  show('hud');
  setSpeed(speed);
  const m = MAPS[i];
  banner(`${m.name}<small>${m.waves} waves · build, then start</small>`, PALETTES[m.id].edge);
  updateHud();
  setTimeout(() => { if (phase === 'play' && !co) coach('guard', [
    { el: '#towers', title: 'Building', text: say('Pick a tower here, then tap a free pad beside the road. Tap the pad again to build.', 'Pick a tower here (or press 1 to 5), then click a free pad beside the road.') },
    { el: '#next', text: 'Start the first wave when you are ready. Calling the next wave early pays bonus gold.' },
    { title: 'Your towers', text: say('Tap a tower to upgrade it, choose what it aims at, or sell it to rebuild somewhere else.', 'Click a tower (or press U) to upgrade it, choose what it aims at, or sell it to rebuild somewhere else.') },
    { el: '#speed', text: 'Speed the game up to 2× or 3× once your defence holds.' },
  ]); }, 900);
  // small screens: say once that the board can be zoomed
  if (!AUTO && Math.min(innerWidth, innerHeight) < 520 && matchMedia('(pointer: coarse)').matches && !localStorage.getItem('guard.pinchHint')) {
    localStorage.setItem('guard.pinchHint', '1');
    setTimeout(() => toast('Pinch to zoom in on the board'), 2600);
  }
}

function endGame(won) {
  phase = 'done';
  disarm(); deselect();
  const g = game, m = MAPS[mapIndex];
  const stars = won ? g.stars() : 0;
  const res = Save.finish(mapIndex, { won, stars, kills: g.stats.kills });
  const cleared = won ? g.waves.length : Math.max(0, Math.min(g.wave, g.waves.length) - 1);
  const award = AUTO ? null : Profile.award('guard', 3 * cleared + (won ? 20 : 0), { waves: cleared, wins: won ? 1 : 0, kills: g.stats.kills });
  lastResult = { won, stars, map: m.name, mapIndex, wave: g.wave, waves: g.waves.length, lives: g.lives, maxLives: g.maxLives, kills: g.stats.kills, built: g.stats.built, best: res.best };
  window.guardLast = lastResult;
  const t = $('#o-title');
  t.textContent = won ? 'VICTORY' : 'DEFEAT';
  t.className = 'result ' + (won ? 'win' : 'lose');
  $('#o-stars').innerHTML = won ? [0, 1, 2].map((k) => `<i class="${k < stars ? 'on g-star' : ''}">★</i>`).join('') : '';
  $('#o-stars').classList.toggle('hidden', !won);
  $('#o-sub').textContent = won
    ? `${m.name} held with ${g.lives} of ${g.maxLives} lives${res.best && stars > 0 ? ' · new best!' : ''}`
    : `The core fell on wave ${g.wave} of ${g.waves.length}`;
  $('#o-stats').innerHTML = [
    [g.stats.kills, 'enemies stopped'], [`${Math.min(g.wave, g.waves.length)}/${g.waves.length}`, 'waves'], [g.stats.built, 'towers built'],
    [g.stats.early, 'early-call gold'], [`${Save.totalStars()}/${MAPS.length * 3}`, 'stars'], [Save.data.won, 'maps won'],
  ].map(([v, l], i) => `<div><b data-v="${v}">${i === 0 ? 0 : v}</b><span>${l}</span></div>`).join('');
  const next = mapIndex + 1 < MAPS.length && Save.unlocked(mapIndex + 1);
  $('#o-next').classList.toggle('hidden', !(won && next));
  $('#o-retry').classList.toggle('primary', !(won && next));
  $('#o-retry').classList.toggle('xl', !(won && next));
  if (won) { sfx('win', { volume: 1 }); music.duck(3, 0.3); vibrate([30, 40, 30, 40, 80]); }
  else { sfx('lose', { volume: 0.9 }); vibrate([80, 60, 140]); }
  if (res.unlockedNext) setTimeout(() => toast(`${MAPS[mapIndex + 1].name} unlocked!`), 900);
  setTimeout(() => {
    show('over');
    xpStrip($('#over .over-card'), award, $('#o-next'));
    const k = $('#o-stats').querySelector('b');
    ui.reward({
      pops: $('#o-stars').querySelectorAll('i.on'),
      counts: [[k, g.stats.kills]],
      win: won, colors: ['#3dffb8', '#29e7ff', '#ffd23d', '#ffffff'],
      after: [won && next ? $('#o-next') : $('#o-retry'), won && next ? $('#o-retry') : null, $('#o-maps').parentElement].filter(Boolean),
    });
  }, won ? 900 : 1400);
}

// ------------------------------------------------------------------ player actions
function build(kind, x, y) {
  if (phase !== 'play' || !game || game.over) return null;
  if (co) {
    if (!game.canBuild(x, y) || myGold() < game.cost(kind)) return null;
    co.ls.send([1, TOWER_IDS.indexOf(kind), x, y]);
    vibrate(12);
    return true;                   // it appears when the server confirms its tick
  }
  const t = game.build(kind, x, y);
  if (t) { flush(); vibrate(12); }
  return t;
}

function arm(kind) {
  if (phase !== 'play') return;
  if (armed === kind) { disarm(); return; }
  deselect();
  armed = kind;
  pending = null;
  tick(1300, 0.12);
  renderBar();
  if (myGold() < game.cost(kind)) toast(`${TOWERS[kind].name} costs ◆${game.cost(kind)}`);
  refreshHover();
}
function disarm() { armed = null; pending = null; world.setHover(null); renderBar(); }

function select(t) {
  disarm();
  selected = t;
  world.setSelected(t);
  tick(1000, 0.12);
  renderPanel();
}
function deselect() {
  if (!selected && $('#panel').classList.contains('hidden')) return;
  selected = null;
  world.setSelected(null);
  $('#panel').classList.add('hidden');
  $('.dock').classList.remove('sel');
}

function upgrade() {
  if (!selected || phase !== 'play') return;
  const t = selected;
  if (t.level >= 2) return;
  if (co) {
    if (!game.owns(co.me, t)) { toast(`That is ${co.names[t.owner]}'s tower`); return; }
    if (myGold() < game.cost(t.kind, t.level + 1)) { toast(`Upgrade costs ◆${game.cost(t.kind, t.level + 1)}`); return; }
    co.ls.send([2, t.id]);
    vibrate(15);
    return;
  }
  if (!game.upgrade(t)) { toast(`Upgrade costs ◆${game.cost(t.kind, t.level + 1)}`); return; }
  flush();
  vibrate(15);
  world.setSelected(t);
  renderPanel();
}
function sell() {
  if (!selected || phase !== 'play') return;
  if (co) {
    if (!game.owns(co.me, selected)) { toast(`That is ${co.names[selected.owner]}'s tower`); return; }
    co.ls.send([3, selected.id]);
    deselect();
    return;
  }
  const v = game.sell(selected);
  flush();
  float(selected.x, selected.y, `+◆${v}`);
  deselect();
}
function cycleTarget() {
  if (!selected) return;
  const t = selected;
  const next = (TARGETING.indexOf(t.target) + 1) % TARGETING.length;
  if (co) { co.ls.send([4, t.id, next]); tick(1200, 0.12); return; }
  t.target = TARGETING[next];
  tick(1200, 0.12);
  renderPanel();
}

function callWave() {
  if (phase !== 'play' || !game || game.over || game.wave >= game.waves.length) return;
  if (co) { co.ls.send([5]); return; }
  const bonus = game.callWave();
  if (bonus > 0) pop(`Early call +◆${bonus}`, '#ffd23d');
  flush();
  updateHud();
}

function setSpeed(s) {
  if (co && !co.applying) { co.ls.send([6, s]); return; }
  speed = s;
  $('#speed').textContent = `${s}×`;
  if (!AUTO && !co) { Save.data.speed = s; Save.write(); }
}

/** Hand the game's queued events (from a step or a player action) to the view and the sound. */
function flush() {
  if (!game.events.length) return;
  const evs = game.events.splice(0);
  world.events(evs);
  onEvents(evs);
}

// ------------------------------------------------------------------ events -> sound and HUD
function onEvents(evs) {
  const live = phase === 'play' && !co?.ls.quiet;
  for (const e of evs) {
    switch (e.type) {
      case 'build':
        if (live) sfx('build', { volume: 0.7 });
        if (co && live && e.tower.owner !== co.me) toast(`${co.names[e.tower.owner]} built ${/^[AEIOU]/.test(TOWERS[e.tower.kind].name) ? 'an' : 'a'} ${TOWERS[e.tower.kind].name}`);
        break;
      case 'upgrade': if (live) { sfx('build', { volume: 0.8, rate: 1.2 }); pop(`${TOWERS[e.tower.kind].name} level ${e.tower.level + 1}`, TOWER_LOOK[e.tower.kind].color); } break;
      case 'sell': if (live) tick(700, 0.2); break;
      case 'fire':
        if (!live) break;
        if (e.tower.kind === 'mortar') sfx('bolt', { volume: 0.35, rate: 0.55 });
        else sfx('bolt', { volume: 0.22, rate: 0.9 + Math.random() * 0.25 });
        break;
      case 'arc': if (live) sfx('arc', { volume: 0.32, rate: 0.95 + Math.random() * 0.15 }); break;
      case 'beam': if (live) sfx('beam', { volume: 0.4 }); break;
      case 'blast': if (live) sfx('blast', { volume: 0.4, rate: 0.9 + Math.random() * 0.2 }); break;
      case 'kill':
        if (!live) break;
        sfx('pop', { volume: e.enemy.type === 'titan' ? 0.9 : 0.25, rate: e.enemy.type === 'titan' ? 0.6 : 0.9 + Math.random() * 0.3 });
        float(e.enemy.x, e.enemy.y, `+${e.enemy.bounty}`);
        if (e.enemy.type === 'titan') { pop('Titan destroyed!', '#c44dff'); post.setChroma(5); vibrate(50); }
        break;
      case 'leak':
        if (!live) break;
        sfx('leak', { volume: 0.8 });
        post.setChroma(6);
        vibrate(60);
        float(game.core[0], game.core[1], `−${e.lives}`, true);
        { const l = $('.lives'); l.classList.remove('hit'); void l.offsetWidth; l.classList.add('hit'); }
        break;
      case 'wave':
        if (!live) break;
        sfx('wave', { volume: e.boss ? 0.9 : 0.5 });
        meetWave(game.waves[e.wave - 1]);
        if (e.boss) banner(`Wave ${e.wave}<small>A Titan is coming</small>`, '#c44dff');
        else if (e.wave === game.waves.length) banner(`Final wave<small>Hold the line</small>`, '#ff6d8a');
        else banner(`Wave ${e.wave}`, PALETTES[game.map.id].edge);
        break;
      case 'income': if (live && e.gold) pop(`+◆${e.gold} for the wave`, '#ffd23d'); break;
      case 'win': if (co) coopEnd(true); else if (live) endGame(true); else demoEnd = 2.5; break;
      case 'lose': if (co) coopEnd(false); else if (live) endGame(false); else demoEnd = 2.5; break;
      case 'adopt': if (co) toast(e.to === co.me ? `${co.names[e.from]} left: their towers and gold are yours` : 'Your towers went to your partner'); break;
    }
  }
}

function stepOnce() {
  game.step();
  flush();
  if (planner) { planner.act(); flush(); }
}

// ------------------------------------------------------------------ HUD
let shown = {};
function set(id, v) { if (shown[id] !== v) { shown[id] = v; $(id).textContent = v; return true; } return false; }

function updateHud() {
  if (!game || (screen !== 'hud' && screen !== 'paused')) return;
  const g = game;
  if (set('#lives', String(g.lives))) { /* flash handled on leak */ }
  if (co) set('#mate-gold', String(g.goldOf(1 - co.me)));
  if (set('#gold', String(myGold()))) {
    const el = $('.gold'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
    renderBar();
    if (selected) renderPanel();
  }
  const n = g.waves.length;
  set('#wave', `Wave ${Math.max(1, Math.min(g.wave, n))}/${n}`);
  const next = g.waves[g.wave];
  const sub = g.wave === 0 ? 'Build towers, then start' : next ? (next.boss ? 'Next: a Titan!' : `${g.enemies.length + g.spawning.reduce((s, x) => s + x.left, 0)} enemies on the board`) : `${g.enemies.length + g.spawning.reduce((s, x) => s + x.left, 0)} left`;
  if (set('#wave-sub', sub)) $('#wave-sub').classList.toggle('boss', !!(next && next.boss && g.wave > 0));
  renderPreview(g);
  const btn = $('#next');
  let head, line, cls;
  if (g.wave === 0) { head = 'Start'; line = 'wave 1'; cls = 'first'; }
  else if (g.wave < n && Number.isFinite(g.timer)) {
    const s = Math.ceil(g.timer), bonus = Math.floor(g.timer * 1.5);
    head = 'Next wave'; line = `in ${s}s · +◆${bonus}`; cls = '';
  } else { head = 'Final wave'; line = 'hold on!'; cls = 'idle'; }
  const key = head + line + cls;
  if (shown.next !== key) {
    shown.next = key;
    btn.innerHTML = `<b>${head}</b><span>${line}</span>`;
    btn.className = 'next-btn ' + cls;
    btn.disabled = cls === 'idle';
  }
}

// ------------------------------------------------------------------ the Gloom: next-wave preview and intro cards
const GLOOM = {
  crawler: 'A steady ground walker. Any tower stops it.',
  runner: 'Fast and fragile. Frost slows it down.',
  swarm: 'Comes in big swarms. Arc and Mortar hit many at once.',
  brute: 'Slow, armoured and tough. Costs 2 lives if it gets through.',
  warden: 'Heavy armour shrugs off small hits. Lance cuts right through.',
  wisp: 'Flies over the path, so Mortar shells miss it.',
  titan: 'The boss: huge health and armour. Costs 5 lives.',
};
const gloomArt = (t) => `art/enemy-${t}.webp`;
/** Enemy types in a wave and how many of each, biggest threat last. */
function waveMix(def) {
  const m = new Map();
  for (const grp of def.groups) m.set(grp.type, (m.get(grp.type) || 0) + grp.n);
  return [...m].sort((a, b) => ENEMIES[a[0]].hp - ENEMIES[b[0]].hp);
}
const seen = new Set(Save.data.seen || []);
function renderPreview(g) {
  const def = g.waves[g.wave];
  const key = def ? `${g.wave}` : '';
  if (shown.preview === key) return;
  shown.preview = key;
  $('#wv-next').innerHTML = def ? `<span class="lbl">Next</span>` + waveMix(def).map(([t, n]) =>
    `<span class="wv-e${seen.has(t) ? '' : ' new'}${t === 'titan' ? ' boss' : ''}" title="${ENEMIES[t].name}"><img src="${gloomArt(t)}" alt="${ENEMIES[t].name}" width="28" height="28"><b>${n}</b></span>`).join('') : '';
}
/** When a wave brings an enemy type for the first time, introduce it with a card (once per player). */
const introQueue = [];
let introTimer = 0;
function meetWave(def) {
  for (const [t] of waveMix(def)) {
    if (seen.has(t)) continue;
    seen.add(t);
    if (!AUTO) introQueue.push(t);
  }
  Save.data.seen = [...seen];
  Save.write();
  shown.preview = null;
  if (!introTimer) nextIntro();
}
function nextIntro() {
  const el = $('#intro');
  const t = introQueue.shift();
  if (!t) { el.classList.remove('show'); introTimer = 0; return; }
  const e = ENEMIES[t];
  el.innerHTML = `<img src="${gloomArt(t)}" alt="" width="96" height="96"><div><small>New enemy</small><b>${e.name}${e.flying ? ' <i>flies</i>' : ''}</b><p>${GLOOM[t]}</p></div>`;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  introTimer = setTimeout(nextIntro, 4200);
}

let icons = {};                    // tower portraits rendered from the 3D models
function renderBar() {
  const g = game;
  $('#towers').innerHTML = TOWER_IDS.map((k, i) => {
    const L = TOWER_LOOK[k], c = TOWERS[k].levels[0].cost;
    const poor = g && myGold() < c;
    return `<button class="tw${armed === k ? ' on' : ''}${poor ? ' poor' : ''}" data-kind="${k}" style="--c:${L.color}" title="${TOWERS[k].name}: ${TOWERS[k].blurb}" aria-pressed="${armed === k}">` +
      `<span class="key">${i + 1}</span><span class="ic"${icons[k] ? ` style="background-image:url(${icons[k]})"` : ''}>${icons[k] ? '' : L.icon}</span><span class="nm">${TOWERS[k].name}</span><span class="cost">◆${c}</span></button>`;
  }).join('');
}

function renderPanel() {
  const t = selected;
  if (!t) return;
  const T = TOWERS[t.kind], s = T.levels[t.level], nx = T.levels[t.level + 1];
  const p = $('#panel');
  p.classList.remove('hidden');
  $('.dock').classList.add('sel');
  p.style.setProperty('--c', TOWER_LOOK[t.kind].color);
  $('#tp-dot').style.setProperty('--c', TOWER_LOOK[t.kind].color);
  $('#tp-name').textContent = T.name;
  $('#tp-level').textContent = `level ${t.level + 1}/3 · ${t.kills} kills`;
  const up = (a, b, f = (v) => v) => (nx && b !== a ? `<em>→ ${f(b)}</em>` : '');
  const stats = [
    [s.dmg, 'damage', up(s.dmg, nx?.dmg)],
    [`${s.rate}/s`, 'speed', up(s.rate, nx?.rate, (v) => `${v}/s`)],
    [s.range.toFixed(1), 'range', up(s.range, nx?.range, (v) => v.toFixed(1))],
  ];
  if (s.chain) stats.push([s.chain, 'jumps', up(s.chain, nx?.chain)]);
  else if (s.slow) stats.push([`${Math.round(s.slow * 100)}%`, 'slow', up(s.slow, nx?.slow, (v) => `${Math.round(v * 100)}%`)]);
  else if (s.splash) stats.push([s.splash.toFixed(1), 'blast', up(s.splash, nx?.splash, (v) => v.toFixed(1))]);
  else stats.push([T.pierce ? 'yes' : T.air ? 'yes' : 'no', T.pierce ? 'pierces' : 'hits air', '']);
  $('#tp-stats').innerHTML = stats.map(([v, l, e]) => `<div><b>${v}</b><span>${l}</span>${e}</div>`).join('');
  const ub = $('#tp-up');
  const mine = game.owns(ME(), t);
  if (!mine) { ub.textContent = `${co?.names[t.owner] || 'Partner'}'s tower`; ub.disabled = true; }
  else if (nx) { ub.textContent = `Upgrade ◆${nx.cost}`; ub.disabled = myGold() < nx.cost; }
  else { ub.textContent = 'Max level'; ub.disabled = true; }
  $('#tp-sell').classList.toggle('hidden', !mine);
  $('#tp-sell').textContent = `Sell +◆${game.sellValue(t)}`;
  const tg = $('#tp-target');
  tg.classList.toggle('hidden', t.kind === 'frost');
  tg.textContent = `Target: ${TARGET_NAMES[t.target]}`;
}

// ------------------------------------------------------------------ board input
function refreshHover(cell = hoverCell) {
  if (phase !== 'play') { world.setHover(null); return; }
  if (!cell) { world.setHover(null); return; }
  if (armed) {
    const ok = game.canBuild(cell[0], cell[1]) && myGold() >= game.cost(armed);
    world.setHover(cell, armed, ok);
  } else if (game.towerAt(cell[0], cell[1])) world.setHover(cell, null, true);
  else world.setHover(null);
}

let hoverCell = null, down = null;
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || phase !== 'play' || screen !== 'hud') return;
  const c = world.pickCell(e.clientX, e.clientY);
  if (String(c) === String(hoverCell)) return;
  hoverCell = c;
  refreshHover();
});
canvas.addEventListener('pointerleave', () => { if (!touch) { hoverCell = null; refreshHover(); } });
// Touch: pinch to zoom, drag to pan once zoomed in (the ground stays under the finger).
const touches = new Map();
let pinch = null, panFrom = null;
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' && !touch) { touch = true; document.body.classList.add('touch'); }
  if (e.pointerType === 'mouse' && touch) { touch = false; document.body.classList.remove('touch'); }
  if (e.pointerType !== 'mouse') {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch { /* fine */ }
    if (touches.size === 2 && screen === 'hud') {
      const [a, b] = [...touches.values()];
      pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: world.zoom };
      if (down) down.multi = true;
      panFrom = null;
      return;
    }
  }
  down = { x: e.clientX, y: e.clientY, id: e.pointerId, button: e.button, multi: touches.size > 1 };
  panFrom = null;
});
canvas.addEventListener('pointermove', (e) => {
  if (!touches.has(e.pointerId) || screen !== 'hud') return;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && touches.size >= 2) {
    const [a, b] = [...touches.values()];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const before = world.groundAt(mx, my);
    world.setView(pinch.z0 * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d0);
    world.updateCamera(0);
    const after = world.groundAt(mx, my);
    if (before && after) { world.setView(world.zoom, world.pan.x + before.x - after.x, world.pan.z + before.z - after.z); world.updateCamera(0); }
    return;
  }
  if (down && e.pointerId === down.id && world.zoom > 1.02 && (panFrom || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 14)) {
    const g = world.groundAt(e.clientX, e.clientY);
    if (!g) return;
    if (!panFrom) { panFrom = g; return; }
    world.setView(world.zoom, world.pan.x + panFrom.x - g.x, world.pan.z + panFrom.z - g.z);
    world.updateCamera(0);
    down.moved = true;
  }
});
const liftTouch = (e) => { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; if (!touches.size) panFrom = null; };
canvas.addEventListener('pointercancel', (e) => { liftTouch(e); if (down && e.pointerId === down.id) down = null; });
canvas.addEventListener('pointerup', (e) => {
  liftTouch(e);
  if (!down || e.pointerId !== down.id) return;
  const moved = down.moved || down.multi || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 14;
  const btn = down.button;
  down = null;
  if (moved || screen !== 'hud' || phase !== 'play') return;
  if (btn === 2) { disarm(); deselect(); return; }
  tap(world.pickCell(e.clientX, e.clientY), e.pointerType !== 'mouse');
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function tap(cell, isTouch) {
  if (!cell) { disarm(); deselect(); return; }
  const [x, y] = cell;
  const t = game.towerAt(x, y);
  if (t) { if (selected === t) deselect(); else select(t); return; }
  if (!armed) {
    deselect();
    if (game.canBuild(x, y)) { hint('Pick a tower below, then tap a pad'); }
    return;
  }
  if (!game.canBuild(x, y)) { hint(game.grid[y * W + x] === 1 ? 'Towers go on the pads, not the path' : 'Nothing can be built on a rock'); return; }
  const cost = game.cost(armed);
  if (myGold() < cost) { toast(`Not enough gold: ${TOWERS[armed].name} costs ◆${cost}`); tick(300, 0.15); return; }
  // On touch, the first tap shows the tower and its range; a second tap on the same pad builds it.
  if (isTouch && String(pending) !== String(cell)) {
    pending = cell;
    world.setHover(cell, armed, true);
    hint('Tap again to build');
    return;
  }
  pending = null;
  const kind = armed;
  if (build(kind, x, y)) {
    if (myGold() - (co ? game.cost(kind) : 0) < game.cost(kind)) disarm();
    else { renderBar(); if (isTouch) world.setHover(null); else refreshHover(cell); }
  }
}

// A quick repeat of the same hint (a double tap) does not restart its toast.
let hintAt = 0, hintMsg = '';
function hint(msg) {
  const now = performance.now();
  if (now - hintAt < 600 && msg === hintMsg) return;
  hintAt = now;
  hintMsg = msg;
  toast(msg);
}

$('#towers').addEventListener('click', (e) => {
  const b = e.target.closest('.tw');
  if (b) arm(b.dataset.kind);
});
$('#next').addEventListener('click', callWave);
$('#speed').addEventListener('click', () => { setSpeed(speed % 3 + 1); tick(900 + speed * 200, 0.15); });
$('#tp-up').addEventListener('click', upgrade);
$('#tp-sell').addEventListener('click', sell);
$('#tp-target').addEventListener('click', cycleTarget);
$('#tp-close').addEventListener('click', deselect);

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (e.repeat) return;
  if (screen === 'hud' && phase === 'play') {
    const n = +k;
    if (n >= 1 && n <= TOWER_IDS.length) { arm(TOWER_IDS[n - 1]); return; }
    if (k === ' ' || k === 'enter' || k === 'n') { e.preventDefault(); callWave(); return; }
    if (k === 'u') { upgrade(); return; }
    if (k === 'delete' || k === 'backspace') { sell(); return; }
    if (k === 't') { cycleTarget(); return; }
    if (k === 'f') { setSpeed(speed % 3 + 1); return; }
    if (k === 'escape' && (armed || selected)) { disarm(); deselect(); return; }
  }
  if (k === 'escape' || k === 'p') { if (screen === 'hud') pause(); else if (screen === 'paused') resume(); }
});

// ------------------------------------------------------------------ pause
function pause() {
  if (co || screen !== 'hud' || phase !== 'play') return;
  show('paused', { keepHud: true });
}
function resume() {
  if (screen !== 'paused') return;
  show('hud');
  last = performance.now();
}
function leave() {
  renderMaps();
  show('maps');
  startDemo();
}

// ------------------------------------------------------------------ map choice
function thumb(m) {
  const pal = PALETTES[m.id];
  const cells = m.paths.flatMap((p) => pathCells(p));
  const rects = cells.map(([x, y]) => `<rect x="${x}" y="${y}" width="1" height="1" fill="${pal.flow}" opacity=".85"/>`).join('');
  const rocks = m.rocks.map(([x, y]) => `<rect x="${x + 0.2}" y="${y + 0.2}" width=".6" height=".6" rx=".15" fill="${pal.rock}" opacity=".7"/>`).join('');
  const [cx, cy] = m.paths[0][m.paths[0].length - 1];
  return `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><rect width="${W}" height="${H}" fill="${pal.pad}"/>${rects}${rocks}` +
    `<circle cx="${cx + 0.5}" cy="${cy + 0.5}" r=".7" fill="${pal.core}"/></svg>`;
}
function starRow(n) { return `<span class="stars">${[0, 1, 2].map((k) => `<i class="${k < n ? 'on' : ''}">★</i>`).join('')}</span>`; }

function renderMaps() {
  $('#map-list').innerHTML = MAPS.map((m, i) => {
    const open = Save.unlocked(i);
    return `<button class="map-card${open ? '' : ' locked'}" data-i="${i}" style="--c:${PALETTES[m.id].edge}" aria-disabled="${!open}">${thumb(m)}` +
      `<span class="nm">${m.name}</span><span class="meta"><span>${m.waves} waves${m.paths.length > 1 ? ' · 2 gates' : ''}</span>${starRow(Save.stars(i))}</span></button>`;
  }).join('');
  const d = Save.data, total = Save.totalStars();
  $('#record').innerHTML = d.played ? `Stars <b>${total}</b>/${MAPS.length * 3} · maps won <b>${d.won}</b> · enemies stopped <b>${d.kills}</b>` : 'Win a map to unlock the next';
}
$('#map-list').addEventListener('click', (e) => {
  const b = e.target.closest('.map-card');
  if (!b) return;
  const i = +b.dataset.i;
  if (!Save.unlocked(i)) { toast(`Win ${MAPS[i - 1].name} to unlock ${MAPS[i].name}`); tick(300, 0.15); return; }
  startGame(i);
});

// ------------------------------------------------------------------ settings
function renderSettings() {
  const s = Save.data.settings;
  ui.settingsList($('#set-list'), [
    { head: 'Sound' },
    { k: 'sound', label: 'Sound effects', on: !!s.sound },
    { k: 'music', label: 'Music', on: !!s.music },
    canVibrate && { k: 'vibrate', label: 'Vibration', on: !!s.vibrate },
    { head: 'Device' },
    ...settingsRows().map(([k, label, on]) => ({ k, label, on })),
    { k: 'quality', label: 'Graphics', value: quality.mode[0].toUpperCase() + quality.mode.slice(1) },
    { k: 'tips', label: 'Show tips again', value: 'Reset' },
    { k: 'reset', label: 'Reset progress', danger: true },
  ]);
}
$('#set-list').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const k = b.dataset.k, s = Save.data.settings;
  if (toggleSetting(k)) { renderSettings(); return; }
  if (k === 'quality') { const o = ['auto', 'high', 'low']; quality.setMode(o[(o.indexOf(quality.mode) + 1) % 3]); }
  else if (k === 'tips') { resetTips('guard'); toast('Tips will show on your next map'); }
  else if (k === 'reset') {
    ui.confirmBox('Reset your stars, unlocked maps and totals?', { yes: 'Reset' }).then((ok) => { if (ok) { Save.reset(); toast('Progress reset'); renderSettings(); } });
    return;
  }
  else s[k] = !s[k];
  Save.write();
  setPrefs(s);
  renderSettings();
});
$('#open-settings').addEventListener('click', () => { renderSettings(); show('settings'); });
$('#close-settings').addEventListener('click', () => { renderMaps(); show('maps'); });
ui.sheet($('#settings'), () => $('#close-settings').click());

// The phone's Back gesture goes up one screen: settings → maps → title; in a game it closes the
// tower panel or pauses, and on the pause card it resumes.
ui.configure({ haptics: () => Save.data.settings.vibrate !== false });
ui.hydrateIcons();
ui.navigation({
  isRoot: () => screen === 'title' || screen === 'loading',
  back() {
    if (screen === 'settings') $('#close-settings').click();
    else if (screen === 'maps') show('title');
    else if (screen === 'hud') {
      if (!$('#panel').classList.contains('hidden')) deselect();
      else if (co) ui.confirmBox('Leave the co-op game?', { yes: 'Leave' }).then((y) => y && endOnline());
      else pause();
    }
    else if (screen === 'paused') resume();
    else if (screen === 'over') { if (co) endOnline(); else leave(); }
  },
});

// ------------------------------------------------------------------ buttons
$('#start').addEventListener('click', () => { audio.unlock(); setPrefs(Save.data.settings); playMusic(); renderMaps(); show('maps'); });
$('#pause').addEventListener('click', pause);
$('#resume').addEventListener('click', resume);
$('#restart').addEventListener('click', () => startGame(mapIndex));
$('#quit').addEventListener('click', leave);
$('#o-retry').addEventListener('click', () => {
  if (!co) { startGame(mapIndex); return; }
  co.conn.send({ t: 'again' });
  $('#o-retry').disabled = true;
  $('#o-retry').lastChild.textContent = 'Waiting for your partner…';
});
$('#o-next').addEventListener('click', () => startGame(mapIndex + 1));
$('#o-maps').addEventListener('click', () => { if (co) endOnline(); else leave(); });
$('#o-share').addEventListener('click', () => {
  const r = lastResult;
  if (!r) return;
  shareScore({
    game: 'Glowguard', path: 'guard/', accent: ['#3dffb8', '#29e7ff'],
    big: r.won ? '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars) : `Wave ${r.wave}`,
    line: r.won ? `${r.map} held · ${r.lives}/${r.maxLives} lives` : `${r.map} · ${r.kills} enemies stopped`,
    text: r.won
      ? `I held ${r.map} in Glowguard and earned ${r.stars} star${r.stars === 1 ? '' : 's'}. Free in your browser:`
      : `I reached wave ${r.wave} of ${r.waves} on ${r.map} in Glowguard. Free in your browser:`,
    canvas, toast,
  });
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ------------------------------------------------------------------ online co-op (lockstep)
// Two players defend one map: shared core and lives, a purse each, towers tinted by owner (see
// rules.js COOP). Every action is an input the server stamps with a tick; both screens run the
// same Game on the same inputs (src/shared/lockstep.js). No pause online.
//   inputs: [1, kind, x, y] build · [2, id] upgrade · [3, id] sell · [4, id, mode] target
//           [5] call wave · [6, speed] game speed · [7, seat] adopt (a partner left for good)
let co = null;
const myGold = () => (game ? game.goldOf(co ? co.me : 0) : 0);
const ME = () => (co ? co.me : 0);

function goOnline(joinCode) {
  audio.unlock();
  openOnline({
    game: 'guard', title: 'Glowguard', look: 0, joinCode, colors: OWNER_COLORS, botsLabel: 'Play solo instead',
    onRoom: (conn, first) => startOnline(conn, first),
    onBots: () => { renderMaps(); show('maps'); },
  });
}

function startOnline(conn, first) {
  setPrefs(Save.data.settings); playMusic();
  document.body.classList.add('online');
  co = { conn, me: conn.seat, names: [], applying: false, ended: false, outcome: null, adopted: false, counted: null, off: [] };
  co.emotes = mountEmotes(conn, $('#hud'), (s) => (s === co?.me ? 'You' : co?.names[s] || 'Partner'));
  co.off.push(conn.on('players', (m) => {
    co.names = m.players.map((p, i) => (i === co.me ? 'You' : p.name));
    const mate = m.players[1 - co.me];
    // the partner has gone for good: take over their towers and gold (one input, so both agree)
    if (mate?.left && game && !game.over && !co.adopted && !co.ended) { co.adopted = true; co.ls.send([7, 1 - co.me]); }
  }));
  co.off.push(conn.on('over', () => { if (co && game?.over) showCoopCard(); }));
  co.off.push(conn.on('state', (st) => { if (st === 'closed' && co?.conn === conn) toast('Lost the connection to the game'); }));
  co.ls = lockstep(conn, first, {
    onRound: coopRound,
    apply: coopInput,
    step: coopStep,
    hash: () => game.hash(),
    done: () => !game || game.over,
  });
}

function coopRound(m) {
  co.names = m.players.map((p, i) => (i === co.me ? 'You' : p.name));
  co.ended = false; co.outcome = null; co.adopted = false; co.counted = null;
  mapIndex = m.seed % MAPS.length;
  game = new Game({ map: mapIndex, players: 2 });
  planner = AUTO ? new Planner(game, { owner: co.me, eager: true, send: (a) => co.ls.send(a.op === 'build' ? [1, TOWER_IDS.indexOf(a.kind), a.x, a.y] : a.op === 'up' ? [2, a.id] : [5]) }) : null;
  played('guard', `Co-op · ${MAPS[mapIndex].name}`);
  world.load(game);
  world.mode = 'play';
  phase = 'play';
  speed = 1; $('#speed').textContent = '1×';
  disarm(); deselect();
  $('#floats').innerHTML = '';
  shown = {};
  const mate = $('#mate');
  mate.classList.remove('hidden');
  mate.style.setProperty('--c', OWNER_COLORS[1 - co.me]);
  mate.title = `${co.names[1 - co.me]}'s gold`;
  $('.gold').style.setProperty('--c', OWNER_COLORS[co.me]);
  $('#o-retry').disabled = false;
  renderBar();
  show('hud');
  const mp = MAPS[mapIndex];
  banner(`${mp.name}<small>Co-op with ${co.names[1 - co.me]} · your towers ring ${co.me === 0 ? 'blue' : 'pink'}</small>`, PALETTES[mp.id].edge);
  updateHud();
  if (AUTO) setTimeout(() => co?.ls?.send([6, 3]), 0);   // tests: play the whole map at 3x
}

function coopInput(seat, k) {
  if (!Array.isArray(k) || !game) return;
  const [op, a, b, c] = k;
  co.applying = true;
  if (op === 1 && TOWER_IDS[a]) game.build(TOWER_IDS[a], b, c, seat);
  else if (op === 2) game.upgrade(game.towerById(a), seat);
  else if (op === 3) { const t = game.towerById(a); const v = game.sell(t, seat); if (v && seat === co.me && !co.ls.quiet) float(t.x, t.y, `+◆${v}`); }
  else if (op === 4) game.setTarget(game.towerById(a), TARGETING[b]);
  else if (op === 5) { const bonus = game.callWave(seat); if (bonus > 0 && seat === co.me && !co.ls.quiet) pop(`Early call +◆${bonus}`, '#ffd23d'); }
  else if (op === 6 && a >= 1 && a <= 3) setSpeed(a);
  else if (op === 7) game.adopt(a, seat);
  co.applying = false;
  flush();
  if (selected) { if (!game.towers.includes(selected)) deselect(); else renderPanel(); }
}

/** One lockstep tick: the game speed (1-3x) is how many rule steps a tick runs. */
function coopStep() {
  for (let i = 0; i < speed && !game.over; i++) {
    game.step();
    flush();
    if (planner) planner.act();
  }
}

function coopEnd(won) {
  if (!co || co.ended) return;
  co.ended = true;
  co.outcome = won ? 'win' : 'lose';
  phase = 'done';
  disarm(); deselect();
  co.ls.end(won ? 0 : -1);
  if (won) { sfx('win', { volume: 1 }); music.duck(3, 0.3); vibrate([30, 40, 30, 40, 80]); }
  else { sfx('lose', { volume: 0.9 }); vibrate([80, 60, 140]); }
  setTimeout(showCoopCard, won ? 900 : 1400);
}

function showCoopCard() {
  if (!co || !game?.over || screen === 'over') return;
  const g = game, m = MAPS[mapIndex], won = g.won, stars = won ? g.stars() : 0;
  if (!co.counted) co.counted = Profile.addOnline('guard', won);
  const kills = [0, 1].map((p) => g.towers.filter((t) => t.owner === p).reduce((s, t) => s + t.kills, 0));
  const t = $('#o-title');
  t.textContent = won ? 'VICTORY' : 'DEFEAT';
  t.className = 'result ' + (won ? 'win' : 'lose');
  $('#o-stars').innerHTML = won ? [0, 1, 2].map((k) => `<i class="${k < stars ? 'on g-star' : ''}">★</i>`).join('') : '';
  $('#o-stars').classList.toggle('hidden', !won);
  $('#o-sub').textContent = won ? `${m.name} held together` : `The core fell on wave ${g.wave} of ${g.waves.length}`;
  $('#o-stats').innerHTML = [
    [kills[co.me], 'your kills'], [kills[1 - co.me], `${co.names[1 - co.me]}'s kills`], [`${Math.min(g.wave, g.waves.length)}/${g.waves.length}`, 'waves'],
    [`${g.lives}/${g.maxLives}`, 'lives left'], [g.stats.built, 'towers built'], [Profile.level(), 'your level'],
  ].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
  $('#o-next').classList.add('hidden');
  $('#o-retry').classList.add('primary', 'xl');
  $('#o-retry').lastChild.textContent = 'Rematch';
  $('#o-maps').lastChild.textContent = 'Leave';
  show('over');
  xpStrip($('#over .over-card'), co.counted, $('#o-next'));
  ui.reward({ pops: $('#o-stars').querySelectorAll('i.on'), win: won, colors: ['#3dffb8', '#29e7ff', '#ffd23d', '#ffffff'], after: [$('#o-retry'), $('#o-maps').parentElement] });
}

function endOnline() {
  if (!co) return;
  const c = co;
  co = null;
  c.off.forEach((f) => f());
  c.ls.destroy();
  c.emotes.destroy();
  c.conn.leave();
  document.body.classList.remove('online');
  $('#mate').classList.add('hidden');
  $('#o-retry').disabled = false;
  $('#o-retry').lastChild.textContent = 'Play again';
  $('#o-maps').lastChild.textContent = 'Maps';
  speed = Save.data.speed || 1; $('#speed').textContent = `${speed}×`;
  leave();
}

$('#title-online').addEventListener('click', () => { audio.unlock(); setPrefs(Save.data.settings); playMusic(); renderMaps(); show('maps'); goOnline(); });
$('#maps-online').addEventListener('click', () => goOnline());

// ------------------------------------------------------------------ frame
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  if (!quality.pace(now, screen === 'paused' ? 10 : screen === 'hud' ? 0 : quality.menuFps)) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  quality.sample();
  if (screen === 'loading') return;
  if (screen === 'paused') { post.focus(world.camera.position.length(), 2.4); post.render(0); return; }

  if (co) { if (!window.guard.hold) co.ls.run(dt); }
  else if (game && !game.over && !window.guard.hold && (phase === 'play' || phase === 'demo')) {
    const mult = phase === 'demo' ? 1.5 : speed * TIMESCALE;
    acc += dt * mult;
    let n = 0;
    while (acc >= STEP && n < 600 && !game.over) { acc -= STEP; stepOnce(); n++; }
    if (n >= 600) acc = 0;
  }
  if (phase === 'demo' && game.over) {
    demoEnd -= dt;
    if (demoEnd <= 0) startDemo();
  }
  world.update(dt);
  updateHud();
  if (post.chromaAmount > 0) { const v = post.chromaAmount * Math.exp(-dt * 5); post.setChroma(v < 0.02 ? 0 : v); }
  post.focus(world.camera.position.length(), 2.4); post.render(dt);
}

// ------------------------------------------------------------------ test hooks
window.guard = {
  state: () => ({
    screen, phase, map: game ? game.map.id : null, wave: game ? game.wave : 0, waves: game ? game.waves.length : 0,
    lives: game ? game.lives : 0, gold: game ? game.gold : 0, towers: game ? game.towers.length : 0, enemies: game ? game.enemies.length : 0,
    over: game ? game.over : false, won: game ? game.won : false, armed, selected: selected ? selected.id : null, speed, last: lastResult,
    online: co?.ls ? { me: co.me, ...co.ls.state(), purse: [...game.purse], hash: game.hash(), owners: game.towers.map((t) => t.owner), ended: co.ended, outcome: co.outcome } : null,
  }),
  goOnline, leaveOnline: () => endOnline(),
  start: startGame, world, get game() { return game; },
  hold: false,                      // tests: freeze the simulation (the view keeps animating)
  build, arm, select, upgrade, sell, callWave, tap,
  screenOf: (x, y) => world.toScreen(x, y, 0.14),
};

// ------------------------------------------------------------------ boot
async function boot() {
  const bar = $('#loadbar');
  bar.style.width = '25%';
  renderBar();
  startDemo();
  resize();
  const sounds = loadSounds().catch((err) => console.warn('sounds:', err));
  // Compile every shader (all towers at all levels, every enemy, the effects) before the first frame.
  world.prewarm();
  bar.style.width = '45%';
  await world.whenReady();          // the sky and the textures, so the first frame is lit and dressed
  await renderer.compileAsync(world.scene, world.camera).catch(() => {});
  world.endPrewarm();
  bar.style.width = '70%';
  await sounds;
  bar.style.width = '100%';
  $('#loader').classList.add('done');
  setPrefs(Save.data.settings);
  $('#title-help').textContent = touch
    ? 'Pick a tower below, then tap a pad twice to build it'
    : 'Pick a tower (1–5), click a pad to build · Space sends the next wave';
  const roomCode = params.get('room');
  if (roomCode) { renderMaps(); show('maps'); goOnline(roomCode.toUpperCase()); }
  else if (AUTO) startGame(AUTO_MAP); else show('title');
  requestAnimationFrame((t) => { last = t; frame(t); });
  world.loadProps();                // rocks and foliage stream in after the title is up
  // tower portraits for the dock, once the first frames are out
  setTimeout(() => { try { icons = world.towerIcons(); renderBar(); } catch (err) { console.warn('icons:', err); } }, 600);
}
boot();
onlineTip('#title-online');
