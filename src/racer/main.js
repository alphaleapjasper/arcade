// Skyline Rush: screens (title, garage, race, pause, wrecked, settings), input (drag, keys, tilt),
// sound, saving and test hooks (window.racer). The world itself is in world.js.
//   ?autopilot      drive itself (tests, previews)      ?seed=N   a fixed course
//   ?tier=0|1|2     force a graphics tier              ?fps      frame stats overlay
import { setPlaying, settingsRows, toggleSetting, canVibrate } from '../shared/mobile.js';
import '../shared/base.css';
import * as ui from '../shared/ui.js';
import { played } from '../shared/resume.js';
import './racer.css';
import { audio } from '../shared/audio.js';
import { makeRenderer, makeComposer } from '../shared/post.js';
import { quality } from '../shared/quality.js';
import { World } from './world.js';
import { ZONES, SKINS, BEND } from './look.js';
const BEND_VALUE = () => BEND.value;
import { ROAD_HALF } from './course.js';
import { Save } from './save.js';
import { sfx, vibrate, playMusic, music, countdown, beep, engine, loadSounds, setPrefs } from './sound.js';
import { openOnline } from '../shared/online.js';
import { Profile } from '../shared/profile.js';
import { xpStrip } from '../shared/xpbar.js';
import { coach, coaching, say, resetTips, onlineTip } from '../shared/coach.js';
import { feedMatch } from '../shared/feed.js';
import * as THREE from 'three';
import { shareScore } from '../shared/share.js';
import '../shared/pwa.js';           // offline play and updates (built site only)

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const AUTO = params.has('autopilot');
const SEED = params.has('seed') ? +params.get('seed') : null;
const TIMESCALE = Math.min(8, Math.max(0.1, +(params.get('timescale') || 1)));   // tests only

// ------------------------------------------------------------------ renderer
const canvas = $('#stage');
const renderer = makeRenderer(canvas);
const world = new World(renderer, {
  seed: SEED ?? undefined, skin: Save.data.skin, tier: quality.tier, autopilot: AUTO, on: events(),
});
const post = makeComposer(renderer, world.scene, world.camera, {
  bloom: { intensity: 0.55, threshold: 0.9, radius: 0.7 }, vignette: 0.5, noise: 0.035, sun: world.sunLight, contact: { reach: 0.5, thick: 0.5, power: 0.5 }, lens: true,
  ao: { tier: 2, radius: 1.1, intensity: 2, falloff: 0.9 }, grade: { saturation: -0.05, contrast: 0.03 },
});

function resize() {
  const w = innerWidth, h = innerHeight;
  post.setSize(w, h);
  world.resize(w, h);
}
addEventListener('resize', resize);
quality.onChange(() => resize());
resize();

// ------------------------------------------------------------------ screens
let screen = 'loading';
const screens = ['title', 'garage', 'hud', 'paused', 'over', 'settings'];
function show(name, { keepHud = false } = {}) {
  for (const s of screens) $('#' + s).classList.toggle('hidden', !(s === name || (keepHud && s === 'hud')));
  $('#back').classList.toggle('hidden', !(name === 'title' || name === 'garage'));
  screen = name;
  setPlaying(name === 'hud');
  ui.screenChanged();
}

const toast = (msg) => ui.toast(msg);

// ------------------------------------------------------------------ garage
function renderGarage() {
  $('#g-best').textContent = Save.data.best.toLocaleString();
  const cur = Save.data.skin;
  $('#skin-name').textContent = SKINS[cur].name;
  $('#skins').innerHTML = SKINS.map((s, i) => {
    const locked = Save.data.done < s.need;
    const bg = s.rainbow ? 'conic-gradient(#ff3d8b, #ffd23d, #3dffb8, #29e7ff, #b85cff, #ff3d8b)' : `linear-gradient(135deg, ${s.body} 45%, ${s.neon})`;
    return `<button class="skin${locked ? ' locked' : ''}" role="radio" aria-checked="${i === cur}" data-i="${i}" style="background:${bg};--n:${s.neon}"
      aria-label="${s.name}${locked ? `, unlocks after ${s.need} missions` : ''}" title="${s.name}${locked ? ` · ${s.need} missions` : ''}"></button>`;
  }).join('');
  $('#missions').innerHTML = [0, 1, 2].map((i) => {
    const m = Save.mission(i);
    return `<li><span>${m.text}</span><small>${m.progress.toLocaleString()} / ${m.goal.toLocaleString()}</small><span class="bar"><i style="width:${(m.progress / m.goal) * 100}%"></i></span></li>`;
  }).join('');
}
$('#skins').addEventListener('click', (e) => {
  const b = e.target.closest('.skin');
  if (!b) return;
  const i = +b.dataset.i;
  if (Save.data.done < SKINS[i].need) { toast(`Finish ${SKINS[i].need} missions to unlock ${SKINS[i].name}`); return; }
  Save.setSkin(i);
  world.setSkin(i);
  sfx('pickup', { volume: 0.6 });
  renderGarage();
});

function toGarage() {
  engine.stop();
  world.reset(SEED ?? undefined);
  renderGarage();
  show('garage');
}

// ------------------------------------------------------------------ race
let counting = false;
async function race() {
  if (online || coaching()) return;
  if (!AUTO) audio.unlock();
  zeroTilt();
  world.reset(SEED ?? ((Math.random() * 2 ** 31) | 0));
  counted = null;
  show('hud');
  played('racer', `${SKINS[Save.data.skin].name} · best ${Save.data.best.toLocaleString()}`);
  $('#hud').classList.remove('hidden');
  hudShields();
  counting = true;
  await coach('racer', [
    { title: 'Steering', text: say('Drag left and right anywhere on the screen to steer (or turn on Tilt to steer in Settings).', 'Steer with the arrow keys or A and D.') },
    { el: '#boost', text: say('Energy cells fill this meter. Tap it to boost: you smash through anything while it lasts.', 'Energy cells fill this meter. Press Space to boost: you smash through anything while it lasts.') },
    { el: '#mult', text: 'Pass close to barriers and pods without touching them: near misses build your score multiplier. Ramps launch you over gaps.' },
  ]);
  const words = ['3', '2', '1', 'GO'];
  countdown((i) => {
    $('#count').innerHTML = `<b>${words[i]}</b>`;
    if (i === 3) {
      counting = false;
      world.start();
      engine.start();
      setTimeout(() => { if ($('#count').textContent === 'GO') $('#count').innerHTML = ''; }, 700);
    }
  });
}

function pause() {
  if (online || screen !== 'hud' || world.state !== 'play') return;
  show('paused', { keepHud: true });
  engine.set(0, false, false);
}
function resume() {
  if (screen !== 'paused') return;
  show('hud');
  last = performance.now();
}

let lastSummary = null;
// This run's saved result. A run is over the moment the car wrecks; the 1.7 s crash plays out
// before the results, so if the page is hidden or closed in that time the run is counted then.
let counted = null;
function countRun(sum) {
  if (counted) return counted;
  counted = Save.finishRun(sum);
  counted.award = AUTO ? null : Profile.award('racer', Math.min(40, Math.floor(sum.dist / 100)), { dist: Math.round(sum.dist), near: sum.near, cells: sum.cells });
  return counted;
}
function gameOver(sum) {
  engine.stop();
  sfx('gameover', { volume: 0.8 });
  music.duck(3, 0.3);
  const res = countRun(sum);
  lastSummary = sum;
  $('#o-score').textContent = '0';
  $('#o-stats').innerHTML = [
    [sum.dist, 'distance', (v) => `${Math.round(v).toLocaleString()} m`], [sum.near, 'near misses'], [sum.cells, 'cells'],
    [sum.jumps, 'jumps'], [sum.smash, 'smashed'], [`x${sum.maxMult}`, 'best combo'],
  ].map(([v, l, f], i) => `<div><b data-v="${v}">${i < 3 ? (f ? f(0) : 0) : v}</b><span>${l}</span></div>`).join('');
  $('#o-done').innerHTML = [
    ...res.completed.map((t) => `<li>✓ ${t}</li>`),
    ...res.unlocked.map((n) => `<li>🔓 New colour: ${n}</li>`),
  ].join('');
  setTimeout(() => {
    show('over');
    xpStrip($('#over .over-card'), res.award, $('#o-retry'));
    const b = [...$('#o-stats').querySelectorAll('b')];
    ui.reward({
      counts: [[$('#o-score'), sum.score, (v) => Math.round(v).toLocaleString()], [b[0], sum.dist, (v) => `${Math.round(v).toLocaleString()} m`], [b[1], sum.near], [b[2], sum.cells]],
      pops: $('#o-done').children,
      best: res.best ? $('#o-best') : null, win: res.best, colors: ['#29e7ff', '#ff3df2', '#ffd23d', '#ffffff'],
      after: [$('#o-retry'), $('#o-garage').parentElement],
    });
  }, 500);
}

// ------------------------------------------------------------------ world events
function pop(text, color = '#ff3df2') {
  const el = document.createElement('div');
  el.className = 'pop';
  el.textContent = text;
  el.style.setProperty('--c', color);
  $('#pops').appendChild(el);
  setTimeout(() => el.remove(), 900);
  while ($('#pops').children.length > 3) $('#pops').firstChild.remove();
}

function events() {
  return {
    near(gain) { sfx('whoosh', { volume: 0.7, rate: 0.95 + Math.random() * 0.15 }); pop(`CLOSE! +${gain}`, '#29e7ff'); vibrate(8); },
    cell(n) { sfx('pickup', { volume: 0.45, rate: 1 + (n % 8) * 0.04 }); },
    smash() { sfx('crash', { volume: 0.55, rate: 1.3 }); pop('SMASH!', '#ffd23d'); vibrate(20); post.setChroma(4); },
    boost(on) { if (on) { sfx('boost', { volume: 0.8 }); vibrate(15); post.setChroma(5); } },
    pad() { sfx('boost', { volume: 0.9, rate: 1.1 }); pop('BOOST PAD', '#3dffb8'); post.setChroma(5); },
    jump() { pop('AIR!', '#b85cff'); },
    land(k) { vibrate(10 + k * 20); },
    scrape() { vibrate(6); },
    hit(it, left) { sfx('crash', { volume: 0.8 }); vibrate([40, 30, 40]); post.setChroma(8); hurt(); hudShields(); if (left === 1) pop('LAST SHIELD', '#ff4d6d'); },
    fall(left) { sfx('crash', { volume: 0.6, rate: 0.8 }); hurt(); hudShields(); pop('FELL!', '#ff4d6d'); },
    wreck() { sfx('crash', { volume: 1, rate: 0.85 }); vibrate([80, 40, 120]); post.setChroma(10); hurt(); hudShields(); engine.stop(); },
    over(sum) {
      if (online) { online.finish({ fin: null, dist: sum.dist, score: sum.score }); return; }
      if (AUTO) { lastSummary = sum; window.racerLast = sum; }
      gameOver(sum);
    },
    finish(t) {
      if (!online) return;
      sfx('boost', { volume: 0.9, rate: 1.2 }); vibrate([30, 40, 60]); post.setChroma(5);
      $('#count').innerHTML = '<b class="fin">FINISH</b>';
      setTimeout(() => { if ($('#count').textContent === 'FINISH') $('#count').innerHTML = ''; }, 1800);
      online.finish({ fin: Math.round(t * 1000), dist: GOAL, score: Math.round(world.score) });
    },
    zone(name) { const z = $('#zone'); z.textContent = name; z.classList.remove('show'); void z.offsetWidth; z.classList.add('show'); },
    mult(m) { const el = $('#mult'); el.textContent = m > 1 ? `x${m}` : ''; el.classList.toggle('on', m > 1); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); },
  };
}

function hurt() { document.body.classList.remove('hurt'); void document.body.offsetWidth; document.body.classList.add('hurt'); }
function hudShields() { $('#shields').innerHTML = [0, 1, 2].map((i) => `<i class="${i < world.shields ? '' : 'off'}"></i>`).join(''); }

// ------------------------------------------------------------------ input
const input = { targetX: null, axis: 0, boost: false };
const keys = new Set();
let drag = null;

canvas.addEventListener('pointerdown', (e) => {
  if (screen !== 'hud' || world.state !== 'play') return;
  canvas.setPointerCapture(e.pointerId);
  drag = { id: e.pointerId, x0: e.clientX, car0: world.x, t0: performance.now(), moved: 0 };
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x0;
  drag.moved = Math.max(drag.moved, Math.abs(dx));
  // A drag across part of the screen moves the car across the whole road: measured on the
  // shorter side, so a phone held sideways doesn't need a long swipe. Sensitivity is a setting.
  const span = Math.min(innerWidth, innerHeight * 1.1, 640) * [0.75, 0.55, 0.4][Save.data.settings.steer ?? 1];
  const k = (ROAD_HALF * 2) / span;
  input.targetX = Math.max(-ROAD_HALF, Math.min(ROAD_HALF, drag.car0 + dx * k));
});
const endDrag = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.moved < 12 && performance.now() - drag.t0 < 280) tapBoost();
  drag = null;
  input.targetX = null;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

let boostPulse = 0;
function tapBoost() { boostPulse = 0.15; }
$('#boost').addEventListener('pointerdown', (e) => { e.preventDefault(); tapBoost(); });

addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (['arrowleft', 'a', 'arrowright', 'd', ' ', 'arrowup', 'w'].includes(k)) e.preventDefault();
  keys.add(k);
  if (k === ' ' || k === 'arrowup' || k === 'w') tapBoost();
  if (k === 'escape' || k === 'p') { if (screen === 'hud') pause(); else if (screen === 'paused') resume(); }
  if (k === 'enter' && screen === 'garage') race();
  if (k === 'enter' && screen === 'over') race();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

// Optional tilt steering.
let tilt = null, tiltRaw = 0, tiltZero = null;
// left/right lean of the phone, whichever way up it is held
function lean(e) {
  const a = (window.screen.orientation && window.screen.orientation.angle) ?? window.orientation ?? 0;
  if (a === 90) return e.beta;
  if (a === -90 || a === 270) return -e.beta;
  if (a === 180) return -e.gamma;
  return e.gamma;
}
function onTilt(e) {
  if (e.gamma == null || e.beta == null) return;
  tiltRaw = lean(e);
  if (tiltZero == null) tiltZero = tiltRaw;
  tilt = Math.max(-1, Math.min(1, (tiltRaw - tiltZero) / 22));
}
// the way the phone is held when a race starts counts as straight ahead
function zeroTilt() { tiltZero = null; }
async function enableTilt(on) {
  if (!on) { removeEventListener('deviceorientation', onTilt); tilt = null; return true; }
  if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
    try { if (await DeviceOrientationEvent.requestPermission() !== 'granted') return false; } catch { return false; }
  }
  addEventListener('deviceorientation', onTilt);
  return true;
}

function readInput(dt) {
  const left = keys.has('arrowleft') || keys.has('a'), right = keys.has('arrowright') || keys.has('d');
  input.axis = (right ? 1 : 0) - (left ? 1 : 0);
  if (input.axis) input.targetX = drag ? input.targetX : null;
  if (!drag && !input.axis && tilt != null && Save.data.settings.tilt) input.targetX = tilt * ROAD_HALF;
  else if (!drag && !input.axis) input.targetX = null;
  boostPulse -= dt;
  input.boost = boostPulse > 0;
  return input;
}

// ------------------------------------------------------------------ settings
function renderSettings() {
  const s = Save.data.settings;
  ui.settingsList($('#set-list'), [
    { head: 'Sound' },
    { k: 'sound', label: 'Sound effects', on: !!s.sound },
    { k: 'music', label: 'Music', on: !!s.music },
    canVibrate && { k: 'vibrate', label: 'Vibration', on: !!s.vibrate },
    { head: 'Controls' },
    { k: 'tilt', label: 'Tilt to steer', on: !!s.tilt },
    { k: 'steer', label: 'Steering', value: ['Gentle', 'Normal', 'Quick'][s.steer ?? 1] },
    { k: 'lefty', label: 'Boost button', value: s.lefty ? 'Left' : 'Right' },
    { head: 'Device' },
    ...settingsRows().map(([k, label, on]) => ({ k, label, on })),
    { k: 'quality', label: 'Graphics', value: quality.mode[0].toUpperCase() + quality.mode.slice(1) },
    { k: 'tips', label: 'Show tips again', value: 'Reset' },
    { k: 'reset', label: 'Reset progress', danger: true },
  ]);
}
$('#set-list').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const k = b.dataset.k, s = Save.data.settings;
  if (toggleSetting(k)) { renderSettings(); return; }
  if (k === 'quality') { const o = ['auto', 'high', 'low']; quality.setMode(o[(o.indexOf(quality.mode) + 1) % 3]); }
  else if (k === 'tips') { resetTips('racer'); toast('Tips will show before your next run'); }
  else if (k === 'reset') { if (await ui.confirmBox('Reset your best score, missions and colours?', { yes: 'Reset' })) { Save.reset(); world.setSkin(0); toast('Progress reset'); } }
  else if (k === 'steer') s.steer = ((s.steer ?? 1) + 1) % 3;
  else if (k === 'lefty') { s.lefty = !s.lefty; document.body.classList.toggle('lefty', s.lefty); }
  else if (k === 'tilt') { const want = !s.tilt; if (await enableTilt(want)) s.tilt = want; else toast('Tilt is not available on this device'); }
  else s[k] = !s[k];
  Save.write();
  setPrefs(s);
  renderSettings();
});
$('#open-settings').addEventListener('click', () => { renderSettings(); show('settings'); });
$('#close-settings').addEventListener('click', () => { renderGarage(); show('garage'); });
ui.sheet($('#settings'), () => $('#close-settings').click());

// The phone's Back gesture goes up one screen: settings → garage → title; in a race it pauses,
// and on the pause card it resumes.
ui.configure({ haptics: () => Save.data.settings.vibrate !== false });
ui.hydrateIcons();
ui.navigation({
  isRoot: () => screen === 'title' || screen === 'loading',
  back() {
    if (screen === 'settings') $('#close-settings').click();
    else if (screen === 'garage') show('title');
    else if (screen === 'hud' && online) ui.confirmBox('Leave the race?', { yes: 'Leave' }).then((y) => y && online?.leave());
    else if (screen === 'hud') pause();
    else if (screen === 'paused') resume();
    else if (screen === 'over') toGarage();
  },
});

// ------------------------------------------------------------------ buttons
$('#start').addEventListener('click', () => { audio.unlock(); setPrefs(Save.data.settings); playMusic(); toGarage(); });
$('#race').addEventListener('click', race);
$('#pause').addEventListener('click', pause);
$('#resume').addEventListener('click', resume);
$('#quit').addEventListener('click', toGarage);
$('#restart').addEventListener('click', race);
$('#o-retry').addEventListener('click', race);
$('#o-garage').addEventListener('click', toGarage);
$('#o-share').addEventListener('click', () => {
  if (!lastSummary) return;
  shareScore({
    game: 'Skyline Rush', path: 'racer/', accent: ['#29e7ff', '#ff3df2'],
    big: lastSummary.score.toLocaleString(), line: `${lastSummary.dist.toLocaleString()} m · ${lastSummary.near} near misses`,
    text: `I scored ${lastSummary.score.toLocaleString()} in Skyline Rush (${lastSummary.dist.toLocaleString()} m). Free in your browser:`,
    canvas, toast,
  });
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); if (world.state === 'wreck' && !online) countRun(world.summary()); } });
addEventListener('pagehide', () => { if (world.state === 'wreck' && !online) countRun(world.summary()); });
addEventListener('blur', () => pause());

// ------------------------------------------------------------------ online race
// A sprint to GOAL metres on one course (the round's seed) for up to four players. Rivals are
// translucent cars drawn from their progress messages; there are no collisions between players,
// so lag never decides a crash. Online runs don't count for the best score or missions.
const GOAL = 3000;
const LOOK_SKINS = [0, 1, 2, 3];               // online colour (server "look") -> car skin
let online = null, startTimers = [];
const tagEls = new Map();
const fmtTime = (ms) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(1).padStart(4, '0')}`;

function goOnline(joinCode) {
  audio.unlock();
  openOnline({
    game: 'racer', title: 'Skyline Rush', look: Math.min(3, Save.data.skin), joinCode,
    colors: LOOK_SKINS.map((k) => SKINS[k].neon), botsLabel: 'Race solo instead',
    onRoom: (conn, first) => startOnline(conn, first),
    onBots: () => race(),
  });
}

function startOnline(conn, first) {
  setPrefs(Save.data.settings);
  document.body.classList.add('online');
  const players = conn.players || [];
  world.setSkin(LOOK_SKINS[players[conn.seat]?.look ?? 0]);
  world.setGoal(GOAL);
  world.setGhosts(players.filter((p) => p.seat !== conn.seat).map((p) => ({ id: p.seat, skin: LOOK_SKINS[p.look] ?? 0 })));
  $('#tags').innerHTML = '';
  tagEls.clear();
  for (const p of players) {
    if (p.seat === conn.seat) continue;
    const el = document.createElement('span');
    el.className = 'tag-n';
    el.textContent = p.name;
    el.style.setProperty('--c', SKINS[LOOK_SKINS[p.look] ?? 0].neon);
    el.style.display = 'none';
    $('#tags').appendChild(el);
    tagEls.set(p.seat, el);
  }
  online = feedMatch(conn, first, {
    game: 'racer', colors: LOOK_SKINS.map((k) => SKINS[k].neon), hud: $('#hud'),
    start: ({ seed, inMs }) => onlineRace(seed, inMs),
    value: (d) => (d.f ? 'finished' : `${Math.round(d.s || 0).toLocaleString()} m${d.w ? ' · out' : ''}`),
    rank: (a, b) => (a.fin != null && b.fin != null ? a.fin - b.fin : a.fin != null ? -1 : b.fin != null ? 1 : b.dist - a.dist),
    label: (r) => (r.fin != null ? fmtTime(r.fin) : `${(r.dist || 0).toLocaleString()} m`),
    onRival: (seat, d) => world.ghost(seat, d),
    onLeave: endOnline,
  });
}

function onlineRace(seed, inMs) {
  startTimers.forEach(clearTimeout);
  startTimers = [];
  zeroTilt();
  engine.stop();
  world.reset(seed);
  counted = null;
  show('hud');
  $('#race-pos').classList.add('hidden');
  hudShields();
  counting = true;
  $('#count').innerHTML = '';
  const words = ['3', '2', '1', 'GO'];
  // Everyone's GO is the server's start moment; a late joiner skips the ticks already gone.
  for (let i = 0; i < 4; i++) {
    const at = inMs - (3 - i) * 1000;
    if (i < 3 && at < 0) continue;
    startTimers.push(setTimeout(() => {
      $('#count').innerHTML = `<b>${words[i]}</b>`;
      beep(i);
      if (i === 3) {
        counting = false;
        world.start();
        engine.start();
        startTimers.push(setTimeout(() => { if ($('#count').textContent === 'GO') $('#count').innerHTML = ''; }, 700));
      }
    }, Math.max(0, at)));
  }
}

const tagV = new THREE.Vector3();
function onlineFrame() {
  if (world.state !== 'ready') {
    online.progress({
      s: Math.round(world.s * 10) / 10, x: Math.round(world.x * 100) / 100, y: Math.round(world.y * 100) / 100,
      v: Math.round(world.v * 10) / 10, w: world.state === 'wreck' || world.state === 'over' ? 1 : 0, f: world.finished ? 1 : 0,
    });
  }
  // Name tags over rival cars: project like the road's bend (look.js bendView) does.
  const cam = world.camera, bx = BEND_VALUE().x, by = BEND_VALUE().y;
  for (const [id, g] of world.ghosts) {
    const el = tagEls.get(id);
    if (!el) continue;
    if (!g.car.group.visible) { el.style.display = 'none'; continue; }
    tagV.set(g.x, g.y + 1.5, g.z).applyMatrix4(cam.matrixWorldInverse);
    const d = Math.max(0, -tagV.z);
    tagV.x += bx * d * d; tagV.y -= by * d * d;
    tagV.applyMatrix4(cam.projectionMatrix);
    if (tagV.z > 1) { el.style.display = 'none'; continue; }
    el.style.display = '';
    el.style.transform = `translate(${((tagV.x + 1) / 2) * innerWidth}px, ${((1 - tagV.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
    el.style.opacity = Math.max(0.35, Math.min(1, 1 - d / 260)).toFixed(2);
  }
  // Your place: finished players first (by result), then by distance.
  const me = online.seat, st = online.state();
  const mine = world.finished ? Infinity : world.s;
  let place = 1, n = 1;
  for (const [id, g] of world.ghosts) {
    n++;
    const theirs = st.done[id]?.fin != null || g.f ? Infinity : g.s;
    if (theirs > mine || (theirs === Infinity && mine === Infinity && st.done[id] && (!st.done[me] || st.done[id].fin < st.done[me].fin))) place++;
  }
  const pos = $('#race-pos');
  pos.classList.toggle('hidden', world.state === 'ready');
  const html = `P${place}<small>/${n}</small>`;
  if (pos.innerHTML !== html) pos.innerHTML = html;
}

function endOnline() {
  startTimers.forEach(clearTimeout);
  startTimers = [];
  online = null;
  document.body.classList.remove('online');
  world.setGhosts([]);
  world.setGoal(0);
  world.setSkin(Save.data.skin);
  $('#tags').innerHTML = '';
  tagEls.clear();
  $('#race-pos').classList.add('hidden');
  $('#count').innerHTML = '';
  counting = false;
  toGarage();
}

$('#title-online').addEventListener('click', () => { audio.unlock(); setPrefs(Save.data.settings); playMusic(); renderGarage(); show('garage'); goOnline(); });
$('#garage-online').addEventListener('click', () => goOnline());

// ------------------------------------------------------------------ frame
let last = performance.now();
let orbit = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (!quality.pace(now, screen === 'paused' ? 10 : screen === 'hud' ? 0 : quality.menuFps)) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  quality.sample();
  if (screen === 'paused' || screen === 'loading') { post.focus(7, 0.9); post.render(0); return; }
  world.flat = screen === 'garage' || screen === 'title' || screen === 'settings';
  world.update(Math.min(0.1, dt) * TIMESCALE, readInput(dt));
  if (screen === 'garage' || screen === 'title' || screen === 'settings') {
    // Show the car off: a slow orbit.
    // Show the car off: a slow orbit, framed above the garage panel.
    orbit += dt * 0.35;
    const cam = world.camera, tall = innerWidth < innerHeight;
    const r = tall ? 8.2 : 8.8;
    cam.position.set(Math.sin(orbit) * r, tall ? 3.4 : 3.0, Math.cos(orbit) * r);
    cam.lookAt(0, tall ? -1.9 : -1.6, 0);
    cam.fov = 50; cam.updateProjectionMatrix();
  }
  if (screen === 'hud' || screen === 'over') {
    const boosted = world.boosting || world.padT > 0;
    $('#score').textContent = Math.round(world.score).toLocaleString();
    $('#dist').textContent = `${Math.round(world.s).toLocaleString()} m`;
    $('#speed').textContent = Math.round(world.v * 3.6);
    $('#meter').style.height = `${world.meter * 100}%`;
    const b = $('#boost');
    b.classList.toggle('ready', world.meter >= 0.3 && !boosted);
    b.classList.toggle('on', boosted);
    engine.set(world.v, boosted, world.state === 'play');
  }
  if (online && screen === 'hud') onlineFrame();
  if (post.chromaAmount > 0) { const v = post.chromaAmount * Math.exp(-dt * 4); post.setChroma(v < 0.02 ? 0 : v); }
  post.focus(7, 0.9); post.render(dt);
}

// ------------------------------------------------------------------ test hooks
window.racer = {
  state: () => ({
    screen, state: world.state, dist: world.s, score: Math.round(world.score), speed: world.v, shields: world.shields,
    zone: ZONES[world.zone].name, mult: world.mult, meter: world.meter, ...world.stats, seed: world.seed, last: lastSummary,
    finished: world.finished, goal: world.goal,
    online: online ? { ...online.state(), ghosts: [...world.ghosts].map(([id, g]) => ({ id, s: Math.round(g.s), seen: g.seen, visible: g.car.group.visible })) } : null,
  }),
  race, crash: () => world.wreck(), world, goOnline,
};

// ------------------------------------------------------------------ boot
async function boot() {
  const bar = $('#loadbar');
  bar.style.width = '30%';
  await loadSounds().catch((err) => console.warn('sounds:', err));
  bar.style.width = '80%';
  // Compile every shader before the first visible frame, so the race never stutters on one.
  await renderer.compileAsync(world.scene, world.camera).catch(() => {});
  bar.style.width = '100%';
  $('#loader').classList.add('done');
  setPrefs(Save.data.settings);
  if (Save.data.settings.tilt) enableTilt(true);
  document.body.classList.toggle('lefty', !!Save.data.settings.lefty);
  const roomCode = params.get('room');
  if (roomCode) { renderGarage(); show('garage'); goOnline(roomCode.toUpperCase()); }
  else if (AUTO) race(); else show('title');
  requestAnimationFrame((t) => { last = t; frame(t); });
}
boot();
onlineTip('#title-online');
