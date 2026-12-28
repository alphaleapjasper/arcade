// Chromafront · match lifecycle, input and display.
import './paintball.css';
import '../shared/pwa.js';
import { quality, coarse } from '../shared/quality.js';
import { recordDraw } from '../shared/perf.js';
import { Profile } from '../shared/profile.js';
import { xpStrip } from '../shared/xpbar.js';
import { shareScore } from '../shared/share.js';
import { played } from '../shared/resume.js';
import { setPlaying } from '../shared/mobile.js';
import { hydrateIcons, sheet, settingsList, confetti, confirmBox } from '../shared/ui.js';
import { Stage } from '../realm/stage.js';
import { progress as assetProgress } from '../realm/assets.js';
import { Match, STEP, WEAPONS, MODES, DIFFS, TEAM_COLORS } from './rules.js';
import { SquadAI } from './ai.js';
import { PaintballWorld } from './world.js';
import { sfx } from './sound.js';
import { loadSave, writeSave, recordMatch } from './save.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const AUTOPLAY = params.has('autoplay');
const INSPECT = params.has('inspect') || params.has('cam');
const SEED = params.has('seed') ? (+params.get('seed') | 0) : ((Math.random() * 1e6) | 0);
const TIMESCALE = Math.min(8, Math.max(1, +(params.get('timescale') || 1)));

if (coarse) document.body.classList.add('coarse');
if (params.has('fps')) document.body.classList.add('show-fps');
hydrateIcons();

// ------------------------------------------------------------------ Save, WebGPU Stage & World
const saveData = loadSave();
sfx.setMix(saveData.mix);
sfx.preload();
const canvas = $('#stage');
const stage = new Stage(canvas, { tier: quality.tier, fov: saveData.fov || 74 });

// Allocate rigs for a full match even when initially entering free roam.
let match = new Match({ seed: SEED });
if (MODES.some(m => m.id === params.get('mode'))) saveData.mode = params.get('mode');
if (DIFFS.some(d => d.id === params.get('diff'))) saveData.diff = params.get('diff');
let ai = new SquadAI(match, SEED + 77);
const world = new PaintballWorld(stage, match, { tier: quality.tier });
world.baseFov = saveData.fov || 74;
world.autoExposure = saveData.autoExp !== false;

// ------------------------------------------------------------------ Visor Paint Splatter Overlay
const visorCanvas = $('#visor');
const visorCtx = visorCanvas.getContext('2d');
const visorSplats = [];

function addVisorSplat(team) {
  const angle = Math.random() * Math.PI * 2;
  visorSplats.push({
    x: .5 + Math.cos(angle)*.345,
    y: .48 + Math.sin(angle)*.37,
    size: .38 + Math.random()*.32,
    tile: Math.floor(Math.random()*4),
    team, time: 0,
  });
  if (visorSplats.length > 5) visorSplats.shift();
}

function renderVisor(dt) {
  if (!visorSplats.length) return;
  const w = visorCanvas.width, h = visorCanvas.height;
  visorCtx.clearRect(0, 0, w, h);
  for (let i = visorSplats.length - 1; i >= 0; i--) {
    const sp = visorSplats[i];
    sp.time += dt;
    if (sp.time > 2.4) { visorSplats.splice(i, 1); continue; }
    const atlas = world.fx.visor[sp.team], half = atlas.width/2;
    const spread = 1 - .6 * Math.exp(-sp.time * 38);
    const size = Math.min(w,h) * sp.size * spread;
    const sag = size * .035 * sp.time;
    visorCtx.globalAlpha = Math.min(.84, (2.4-sp.time)*.6);
    visorCtx.drawImage(atlas, (sp.tile%2)*half, (sp.tile>>1)*half, half, half,
      sp.x*w-size/2, sp.y*h-size/2 + sag * .35, size, size + sag);
  }
}

// ------------------------------------------------------------------ Tactical Minimap
const mapCanvas = $('#minimap');
const mapCtx = mapCanvas.getContext('2d');
function renderMinimap() {
  const W = mapCanvas.width, H = mapCanvas.height;
  mapCtx.clearRect(0, 0, W, H);
  mapCtx.fillStyle = 'rgba(18, 16, 15, 0.9)';
  mapCtx.fillRect(0, 0, W, H);
  const toX = (x) => ((x + 38) / 76) * W;
  const toY = (z) => ((z + 27) / 54) * H;

  mapCtx.fillStyle = 'rgba(165, 152, 138, 0.34)';
  for (const b of match.boxes) {
    if (b.max[1] < 0.5 || b.min[1] > 4.0) continue;
    const x0 = toX(b.min[0]), y0 = toY(b.min[2]);
    const x1 = toX(b.max[0]), y1 = toY(b.max[2]);
    mapCtx.fillRect(x0, y0, Math.max(1.5, x1 - x0), Math.max(1.5, y1 - y0));
  }
  if (match.mode === 'conquest') for (const f of match.flags) {
    const fx = toX(f.x), fy = toY(f.z);
    mapCtx.strokeStyle = f.owner === 0 ? TEAM_COLORS[0] : (f.owner === 1 ? TEAM_COLORS[1] : '#cbd5e1');
    mapCtx.lineWidth = 1.5;
    mapCtx.beginPath(); mapCtx.arc(fx, fy, 7, 0, Math.PI * 2); mapCtx.stroke();
    mapCtx.fillStyle = mapCtx.strokeStyle;
    mapCtx.font = 'bold 9px sans-serif'; mapCtx.textAlign = 'center'; mapCtx.textBaseline = 'middle';
    mapCtx.fillText(f.id, fx, fy + 0.5);
  }
  const p0 = match.soldiers[0];
  for (const s of match.soldiers) {
    if (!s.alive) continue;
    const sx = toX(s.x), sy = toY(s.z);
    if (s.id === 0) {
      mapCtx.save();
      mapCtx.translate(sx, sy); mapCtx.rotate(-s.yaw);
      mapCtx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      mapCtx.beginPath(); mapCtx.moveTo(0, 0); mapCtx.arc(0, 0, 16, -Math.PI * 0.72, -Math.PI * 0.28); mapCtx.closePath(); mapCtx.fill();
      mapCtx.fillStyle = '#ffffff';
      mapCtx.beginPath(); mapCtx.arc(0, 0, 3.2, 0, Math.PI * 2); mapCtx.fill();
      mapCtx.restore();
    } else if (s.team === 0) {
      mapCtx.fillStyle = TEAM_COLORS[0];
      mapCtx.beginPath(); mapCtx.arc(sx, sy, 2.5, 0, Math.PI * 2); mapCtx.fill();
    } else {
      const d = Math.hypot(s.x - p0.x, s.z - p0.z);
      if (s.muzzleFlash > 0.1 || d < 18) {
        mapCtx.fillStyle = TEAM_COLORS[1];
        mapCtx.beginPath(); mapCtx.arc(sx, sy, 2.6, 0, Math.PI * 2); mapCtx.fill();
      }
    }
  }
}

// ------------------------------------------------------------------ Screen Management & Setup UI
let state = 'load';
let awarded = false, ready = false, queued = null;
const art = $('#art');
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  for (let i = 0; i < 44; i++) {
    const mote = document.createElement('i');
    mote.style.cssText = `left:${Math.random()*100}%;top:${Math.random()*110}%;animation-delay:-${Math.random()*10}s`;
    $('.air').append(mote);
  }
  window.addEventListener('pointermove', (e) => {
    if (state !== 'title' || coarse) return;
    art.style.setProperty('--mx', (0.5-e.clientX/innerWidth)*1.25 + 'vw');
    art.style.setProperty('--my', (0.5-e.clientY/innerHeight)*1.25 + 'vh');
  });
}
{
  // Distressed screen printing on the wordmark.
  const mask = document.createElement('canvas');
  mask.width = 480; mask.height = 320;
  const ctx = mask.getContext('2d');
  ctx.fillRect(0,0,480,320);
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 4500; i++) {
    ctx.globalAlpha = Math.random() * .86;
    ctx.fillRect(Math.random()*480, Math.random()*320, Math.pow(Math.random(), 4)*3+.3, Math.random()*1.6);
  }
  $('h1').style.setProperty('--grit', 'url('+mask.toDataURL()+')');
}
function syncMute() {
  sfx.mute(!!saveData.muted);
  $('#mute').classList.toggle('off', sfx.muted);
  $('#mute').setAttribute('aria-label', sfx.muted ? 'Enable sound' : 'Mute sound');
}
function toggleMute() {
  saveData.muted = !sfx.muted;
  syncMute();
  writeSave(saveData);
}
syncMute();
$('#mute').onclick = toggleMute;
$('#fullscreen').classList.toggle('hidden', !document.fullscreenEnabled);
$('#fullscreen').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
$('#retry').onclick = () => location.reload();
const controls = $('#controls');
$('#open-controls').onclick = $('#p-controls').onclick = () => controls.classList.remove('hidden');
$('#close-controls').onclick = () => controls.classList.add('hidden');
controls.onclick = e => { if (e.target === controls) controls.classList.add('hidden'); };
$('#return-title').onclick = () => showScreen('title');
const screens = {
  title: $('#title'), setup: $('#setup'), hud: $('#hud'),
  paused: $('#paused'), over: $('#over'), settings: $('#settings'),
};

let lockPending = false, hadLock = false, hintTimer;
async function requestLockSafe() {
  if (coarse || AUTOPLAY || lockPending || document.pointerLockElement || !canvas.requestPointerLock) return;
  lockPending = true;
  try {
    try {
      await canvas.requestPointerLock({ unadjustedMovement: true });
    } catch (err) {
      if (err.name !== 'NotSupportedError' && !(err instanceof TypeError)) throw err;
      await canvas.requestPointerLock();
    }
  } catch {
    // Embedded browsers may deny capture. Keep free look on the play surface.
    if (state === 'play') $('#lock-hint').classList.add('hidden');
  } finally {
    lockPending = false;
  }
}

function updateLockHint() {
  const hint = $('#lock-hint');
  const show = state === 'play' && !document.pointerLockElement && !!canvas.requestPointerLock && !coarse && !AUTOPLAY && !INSPECT;
  clearTimeout(hintTimer);
  hint.classList.toggle('hidden', !show);
  if (show) hintTimer = setTimeout(() => hint.classList.add('hidden'), 4000);
}

function showScreen(next) {
  state = next;
  canvas.classList.toggle('playing', next === 'play' && !coarse && !AUTOPLAY);
  updateLockHint();
  screens.title.classList.toggle('hidden', next !== 'title');
  screens.setup.classList.toggle('hidden', next !== 'setup');
  screens.hud.classList.toggle('hidden', next !== 'play' && next !== 'pause');
  screens.paused.classList.toggle('hidden', next !== 'pause');
  screens.over.classList.toggle('hidden', next !== 'over');
  art.classList.toggle('hidden', next !== 'title' && next !== 'setup');
  if (next === 'title') renderSetupChips();
  if (next === 'play') {
    setPlaying(true);
    sfx.unlock();
    sfx.start();
  } else {
    setPlaying(false);
    sfx.stop();
    keys.clear();
    touchMove.x = touchMove.y = 0;
    touchFire = touchAds = touchJump = touchCrouch = false;
    Object.assign(mouse, { fire:false, tap:false, ads:false, pitchDelta:0, yawDelta:0, wantWeapon:-1, wantGrenade:false, wantReload:false });
    $('#scoreboard').classList.add('hidden');
    if (document.pointerLockElement === canvas) document.exitPointerLock?.();
  }
}

function renderSetupChips() {
  const mkChips = (el, list, current, onPick) => {
    el.innerHTML = '';
    list.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.className = 'choice' + (item.id === current || idx === current ? ' on' : '');
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', btn.classList.contains('on'));
      btn.textContent = item.name;
      btn.title = item.desc || '';
      btn.addEventListener('click', () => { onPick(item, idx); renderSetupChips(); el.children[idx].focus({preventScroll:true}); });
      el.append(btn);
    });
  };
  mkChips($('#modes'), MODES, saveData.mode, (m) => { saveData.mode = m.id; writeSave(saveData); });
  mkChips($('#weapons'), WEAPONS, saveData.weapon, (_, idx) => { saveData.weapon = idx; writeSave(saveData); });
  mkChips($('#diffs'), DIFFS, saveData.diff, (d) => { saveData.diff = d.id; writeSave(saveData); });
  const mode = MODES.find(m => m.id === saveData.mode) || MODES[0];
  const diff = DIFFS.find(d => d.id === saveData.diff) || DIFFS[1];
  const w = WEAPONS[saveData.weapon] || WEAPONS[0];
  $('#match-info').textContent = mode.name + (mode.id === 'roam' ? ' · Solo' : ' · 6v6 · ' + diff.name);
  $('#mission').textContent = mode.desc;
  $('#marker-data').textContent = `${w.auto ? 'Automatic' : 'Semi-auto'} · ${w.rpm} RPM · ${w.speed} m/s · ${w.mag} rounds`;
  $('#bots').classList.toggle('hidden', mode.id === 'roam');
  $('#record').textContent = saveData.matches
    ? `${saveData.wins}W · ${saveData.kills} Tags · Best ${saveData.bestScore.toLocaleString()}`
    : 'First Deployment';
}
renderSetupChips();

function openSettings() { renderSettings(); screens.settings.classList.remove('hidden'); }
function closeSettings() { screens.settings.classList.add('hidden'); }
function renderSettings() {
  const qLabels = { auto: 'Auto', high: 'High', low: 'Low' };
  const fovs = [68, 76, 82, 90];
  const resText = `${canvas.width} × ${canvas.height}${saveData.nativeRes === true ? ' (Native)' : ''}`;
  settingsList($('#set-list'), [
    { head: 'Rendering & Global Illumination' },
    { k: 'gi', label: 'Bounced light (G)', on: world.giBounceOn },
    { k: 'torch', label: 'Flashlight (F)', on: world.flashlightOn },
    { k: 'autoexp', label: 'HDR Eye Auto-Exposure', on: world.autoExposure },
    { k: 'native', label: 'High pixel density (up to 2×)', on: saveData.nativeRes === true },
    { k: 'res', label: 'Active Render Resolution', value: resText },
    { k: 'quality', label: 'Quality on next launch', value: qLabels[quality.mode] || 'Auto' },
    { head: 'Controls & Camera' },
    { k: 'fov', label: 'Field of View', value: `${saveData.fov}°` },
    { k: 'invert', label: 'Invert Look Y', on: !!saveData.invertY },
    { head: 'Audio' },
    { k: 'sound', label: 'Sound Effects & Ambience', on: !sfx.muted },
  ]);
  const list = $('#set-list');
  for (const [key, label] of [['sens', coarse ? 'Look sensitivity' : 'Mouse sensitivity'], ['aimSens', 'Aim sensitivity']]) {
    if (coarse && key === 'aimSens') continue;
    const row = document.createElement('label');
    row.className = 'mix-row';
    const value = Math.round(saveData[key] * 100);
    row.innerHTML = `<span>${label}</span><input type="range" min="10" max="250" step="5" value="${value}" aria-label="${label}"><output>${value}%</output>`;
    const slider = row.querySelector('input');
    slider.oninput = () => {
      saveData[key] = slider.valueAsNumber / 100;
      row.querySelector('output').value = slider.value + '%';
    };
    slider.onchange = () => writeSave(saveData);
    list.querySelector('[data-k=fov]').before(row);
  }
  for (const [bus, label] of Object.entries({ action: 'Markers & impacts', movement: 'Movement & gear', ambience: 'Ambience' })) {
    const row = document.createElement('label');
    row.className = 'mix-row';
    const value = Math.round(sfx.mix[bus]*100);
    row.innerHTML = `<span>${label}</span><input type="range" min="0" max="100" value="${value}" aria-label="${label}"><output>${value}%</output>`;
    const slider = row.querySelector('input');
    slider.disabled = sfx.muted;
    slider.onpointerdown = e => e.stopPropagation();
    slider.oninput = () => {
      sfx.setMix({ [bus]: slider.valueAsNumber/100 });
      row.querySelector('output').value = slider.value + '%';
    };
    slider.onchange = () => {
      saveData.mix = { ...sfx.mix };
      writeSave(saveData);
      sfx.preview(bus);
    };
    list.appendChild(row);
  }
  const credit = document.createElement('a');
  credit.className = 'sfx-credit';
  credit.href = 'https://elevenlabs.io/sound-effects';
  credit.target = '_blank';
  credit.rel = 'noopener';
  credit.textContent = 'Sound effects by ElevenLabs ↗';
  list.appendChild(credit);
  list.onclick = (e) => {
    const row = e.target.closest('[data-k]');
    if (!row) return;
    const k = row.dataset.k;
    if (k === 'gi') { world.giBounceOn = !world.giBounceOn; }
    else if (k === 'torch') world.flashlightOn = !world.flashlightOn;
    else if (k === 'autoexp') { world.autoExposure = !world.autoExposure; saveData.autoExp = world.autoExposure; writeSave(saveData); }
    else if (k === 'native') { saveData.nativeRes = !saveData.nativeRes; writeSave(saveData); resize(); }
    else if (k === 'quality') {
      const order = ['auto', 'high', 'low'];
      quality.setMode(order[(order.indexOf(quality.mode) + 1) % order.length]);
    } else if (k === 'fov') {
      const i = fovs.indexOf(saveData.fov);
      saveData.fov = fovs[(i + 1) % fovs.length]; world.baseFov = saveData.fov; writeSave(saveData);
    } else if (k === 'invert') { saveData.invertY = !saveData.invertY; writeSave(saveData); }
    else if (k === 'sound') toggleMute();
    renderSettings();
  };
}
sheet(screens.settings, closeSettings);
$('#close-settings').addEventListener('click', closeSettings);
$('#open-settings').addEventListener('click', openSettings);
$('#p-settings').addEventListener('click', openSettings);

function startNewMatch(opts = {}) {
  sfx.unlock();
  if (!AUTOPLAY && !INSPECT && navigator.userActivation?.isActive !== false) requestLockSafe();
  if (!ready) {
    queued = opts;
    $('#loader').classList.remove('hidden');
    return;
  }
  mouse.ads = mouse.fire = mouse.tap = false;
  acc = 0;
  hitmarkTimer = 0;
  document.body.classList.remove('clean');
  $('#hitmark').classList.remove('show');
  $('#toast-feed').replaceChildren();
  const mode = opts.mode || saveData.mode;
  const diff = opts.diff || saveData.diff;
  const weapon = opts.weapon ?? saveData.weapon;
  const seed = opts.seed ?? ((Math.random() * 1e6) | 0);
  match = new Match({ seed, mode, diff, weapon, arena: world.arena });
  ai = new SquadAI(match, seed + 77);
  world.match = match;
  world.fx.clear();
  world.viewmodel.resetMotion();
  world.seedAmbientPaint();
  visorSplats.length = 0;
  visorCtx.clearRect(0,0,visorCanvas.width,visorCanvas.height);
  awarded = false;
  syncWeaponTabs(weapon);
  document.body.classList.toggle('roaming', mode === 'roam');
  if (!AUTOPLAY && !INSPECT) played('paintball', MODES.find(m => m.id === mode).name + ' · Foundry Yard');
  showScreen('play');
}

$('#start').addEventListener('click', () => startNewMatch());
$('#open-setup').addEventListener('click', () => { renderSetupChips(); showScreen('setup'); });
$('#play').addEventListener('click', () => startNewMatch());
$('#pause').addEventListener('click', () => { if (state === 'play') showScreen('pause'); });
$('#resume').addEventListener('click', () => { if (state === 'pause') { showScreen('play'); requestLockSafe(); } });
$('#restart').addEventListener('click', () => startNewMatch());
$('#quit').addEventListener('click', async () => {
  if (match.mode === 'roam' || await confirmBox('Leave this match? Unsaved progress will be lost.', { yes: 'Leave', no: 'Stay' })) {
    showScreen('title');
  }
});
$('#o-again').addEventListener('click', () => startNewMatch());
$('#o-setup').addEventListener('click', () => { renderSetupChips(); showScreen('setup'); });
$('#o-share').addEventListener('click', () => {
  const p0 = match.soldiers[0];
  shareScore({
    canvas,
    title: 'Chromafront · Arcade',
    headline: match.winner === 0 ? 'VICTORY' : 'DEFEAT',
    stats: [['Score', p0.score.toLocaleString()], ['Tags', String(p0.kills)], ['Captures', String(p0.captures)]],
  });
});

// ------------------------------------------------------------------ Input Handling
const keys = new Set();
const mouse = { fire: false, tap: false, ads: false, yawDelta: 0, pitchDelta: 0, wantWeapon: -1, wantGrenade: false, wantReload: false };
const touchMove = { x: 0, y: 0 };
let touchFire = false, touchAds = false, touchJump = false, touchCrouch = false;

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (locked && state !== 'play' && !queued) document.exitPointerLock();
  if (hadLock && !locked && state === 'play') showScreen('pause');
  hadLock = locked;
  updateLockHint();
});
window.addEventListener('blur', () => {
  if (state === 'play' && !AUTOPLAY && !INSPECT) showScreen('pause');
});
document.addEventListener('visibilitychange', () => {
  if (state !== 'play') return;
  if (document.hidden) {
    if (!AUTOPLAY && !INSPECT) showScreen('pause');
    else sfx.stop();
  } else sfx.start();
});
$('#lock-hint').addEventListener('click', () => { sfx.unlock(); requestLockSafe(); });
canvas.addEventListener('mousedown', (e) => {
  if (state !== 'play' || coarse) return;
  sfx.unlock();
  requestLockSafe();
  if (e.button === 0) mouse.fire = mouse.tap = true;
  if (e.button === 2) mouse.ads = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouse.fire = false;
  if (e.button === 2) mouse.ads = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousemove', (e) => {
  if (state !== 'play' || coarse || AUTOPLAY) return;
  const player = match.soldiers[0];
  if (!player.alive) return;
  // Match screen-space travel through the zoom transition, including the long scope.
  const zoom = Math.min(1, Math.tan(world.camera.fov * Math.PI / 360) / Math.tan(world.baseFov * Math.PI / 360));
  const sens = .0021 * saveData.sens * zoom * (1 + (saveData.aimSens - 1) * player.adsBlend);
  mouse.yawDelta -= e.movementX * sens;
  mouse.pitchDelta += (saveData.invertY ? 1 : -1) * e.movementY * sens;
});

function syncWeaponTabs(idx) {
  document.querySelectorAll('#loadout-tabs .ltab').forEach((el) => el.classList.toggle('on', +el.dataset.w === idx));
}
document.querySelectorAll('#loadout-tabs .ltab').forEach((el) => {
  el.addEventListener('click', () => { mouse.wantWeapon = +el.dataset.w; syncWeaponTabs(+el.dataset.w); });
});

window.addEventListener('keydown', (e) => {
  const code = e.code;
  if ($('.g-dialog')) {
    if (code === 'Escape') $('.g-dialog [data-a=no]').click();
    return;
  }
  if (queued || !$('#loader').classList.contains('hidden')) return;
  if (!controls.classList.contains('hidden') || !screens.settings.classList.contains('hidden')) {
    if (code === 'Escape') { closeSettings(); controls.classList.add('hidden'); }
    return;
  }
  if (code === 'Escape' && state === 'setup') showScreen('title');
  if (code === 'Enter' && state === 'title' && e.target === document.body) startNewMatch();
  if (state === 'play') {
    if (!e.repeat) sfx.unlock();
    if (code === 'Tab' || code === 'Space') e.preventDefault();
    if (e.repeat) return;
    keys.add(code);
    if (code === 'KeyH' && !coarse) document.body.classList.toggle('clean');
    if (code === 'Escape') { showScreen('pause'); return; }
    if (code === 'Digit1') { mouse.wantWeapon = 0; syncWeaponTabs(0); }
    if (code === 'Digit2') { mouse.wantWeapon = 1; syncWeaponTabs(1); }
    if (code === 'Digit3') { mouse.wantWeapon = 2; syncWeaponTabs(2); }
    if (code === 'KeyG') { world.giBounceOn = !world.giBounceOn; addToast(world.giBounceOn ? 'GLOBAL ILLUMINATION: ON' : 'GLOBAL ILLUMINATION: OFF'); }
    if (code === 'KeyF') { world.flashlightOn = !world.flashlightOn; addToast(world.flashlightOn ? 'FLASHLIGHT ON' : 'FLASHLIGHT OFF'); }
    if (code === 'KeyQ') mouse.wantGrenade = true;
    if (code === 'KeyR') mouse.wantReload = true;
  } else if (state === 'pause' && code === 'Escape' && !e.repeat) {
    $('#resume').click();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

// Touch controls
(() => {
  const stick = $('#t-move'), knob = $('#t-knob');
  let sid = null, sx = 0, sy = 0;
  stick.addEventListener('pointerdown', (e) => {
    sid = e.pointerId; stick.setPointerCapture(sid);
    const r = stick.getBoundingClientRect();
    sx = r.left + r.width / 2; sy = r.top + r.height / 2;
  });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId !== sid) return;
    const dx = e.clientX - sx, dy = e.clientY - sy, max = 40, d = Math.hypot(dx, dy), k = d > max ? max / d : 1;
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    touchMove.x = (dx * k) / max; touchMove.y = -(dy * k) / max;
  });
  const endStick = () => { sid = null; knob.style.transform = ''; touchMove.x = 0; touchMove.y = 0; };
  stick.addEventListener('pointerup', endStick); stick.addEventListener('pointercancel', endStick);

  const lookPad = $('#t-look');
  let lid = null, lx = 0, ly = 0;
  lookPad.addEventListener('pointerdown', (e) => { lid = e.pointerId; lx = e.clientX; ly = e.clientY; lookPad.setPointerCapture(lid); });
  lookPad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lid) return;
    const sens = 0.0055 * (saveData.sens || 1.0);
    mouse.yawDelta -= (e.clientX - lx) * sens; mouse.pitchDelta += (saveData.invertY ? 1 : -1) * (e.clientY - ly) * sens;
    lx = e.clientX; ly = e.clientY;
  });
  lookPad.addEventListener('pointerup', () => { lid = null; });

  const hold = (sel, setter) => {
    const el = $(sel);
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); setter(true); });
    el.addEventListener('pointerup', () => setter(false)); el.addEventListener('pointercancel', () => setter(false));
  };
  hold('#t-fire', (v) => { touchFire = v; });
  $('#t-ads').addEventListener('pointerdown', (e) => { e.preventDefault(); touchAds = !touchAds; });
  hold('#t-jump', (v) => { touchJump = v; });
  hold('#t-crouch', (v) => { touchCrouch = v; });
  $('#t-reload').addEventListener('pointerdown', () => { mouse.wantReload = true; });
  $('#t-gren').addEventListener('pointerdown', () => { mouse.wantGrenade = true; });
})();

// ------------------------------------------------------------------ HUD Updates
let hitmarkTimer = 0;
function triggerHitmarker(hs) {
  hitmarkTimer = 0.22;
  const hm = $('#hitmark'); hm.classList.add('show'); hm.classList.toggle('hs', !!hs);
}
function addToast(text) {
  const el = document.createElement('div');
  el.className = 'score-toast'; el.textContent = text;
  $('#toast-feed').append(el);
  setTimeout(() => el.remove(), 1350);
}

const screenPoint = world.camera.position.clone();
const pins = match.flags.map(f => {
  const pin = document.createElement('div');
  pin.innerHTML = `<b>${f.id}</b><span></span>`;
  $('#pins').append(pin);
  return pin;
});
function updateObjectives(p0) {
  const board = $('#scoreboard');
  const showBoard = keys.has('Tab') && match.mode !== 'roam';
  board.classList.toggle('hidden', !showBoard);
  if (showBoard && board.dataset.tick !== String(match.tick>>3)) {
    board.dataset.tick = String(match.tick>>3);
    board.innerHTML = ['Cobalt','Ember'].map((team, i) => {
      const roster = match.soldiers.filter(s => s.team === i).sort((a,b) => b.score - a.score);
      return `<section class="t${i}"><b>${team}</b><b>Tags</b><b>Outs</b><b>Caps</b><b>Score</b>` +
        roster.map(s => `<span>${s.name}</span><span>${s.kills}</span><span>${s.deaths}</span><span>${s.captures}</span><span>${s.score}</span>`).join('') + '</section>';
    }).join('');
  }
  match.flags.forEach((f,i) => {
    const pin = pins[i];
    const dist = Math.hypot(p0.x-f.x,p0.z-f.z);
    screenPoint.copy(world.flagMeshes[i].g.position);
    screenPoint.y = 4.8;
    screenPoint.project(world.camera);
    const {x,y,z} = screenPoint;
    const hidden = match.mode !== 'conquest' || dist < f.radius || !p0.alive || z>1 || z<0 || Math.abs(x)>.94 || y>.78 || y<-.74;
    pin.hidden = hidden;
    if (hidden) return;
    pin.className = f.owner === -1 ? '' : 't'+f.owner;
    pin.style.left = (50 + 50*x) + '%';
    pin.style.top = (50 - 50*y) + '%';
    pin.style.opacity = Math.hypot(x,y)<.16 || p0.ads ? '.28' : '.9';
    pin.lastElementChild.textContent = Math.round(dist) + ' m';
  });
}

function updateHUD(dt) {
  const p0 = match.soldiers[0];
  if (!p0) return;
  updateObjectives(p0);
  const maxVal = match.mode === 'conquest' ? 120 : match.targetKills;
  const v0 = match.mode === 'conquest' ? match.tickets[0] : match.kills[0];
  const v1 = match.mode === 'conquest' ? match.tickets[1] : match.kills[1];
  $('#score-0').textContent = v0; $('#score-1').textContent = v1;
  $('#bar-0').style.width = `${Math.max(0, Math.min(100, (v0 / maxVal) * 100))}%`;
  $('#bar-1').style.width = `${Math.max(0, Math.min(100, (v1 / maxVal) * 100))}%`;
  const rem = Math.max(0, Math.ceil(match.timeLimit - match.time));
  $('#clock').textContent = `${(rem / 60) | 0}:${String(rem % 60).padStart(2, '0')}`;

  $('#flags-row').style.display = match.mode === 'conquest' ? 'flex' : 'none';
  let nearFlag = null;
  match.flags.forEach((f, i) => {
    const el = $(`#flag-${i}`);
    el.className = 'flag-pill' + (f.owner === 0 ? ' t0' : f.owner === 1 ? ' t1' : '') + (f.contested ? ' contested' : '');
    if (p0.alive && Math.hypot(p0.x - f.x, p0.z - f.z) <= f.radius) nearFlag = f;
  });
  const capBar = $('#cap-bar');
  if (nearFlag && match.mode === 'conquest') {
    capBar.classList.remove('hidden');
    $('#cap-label').textContent = nearFlag.contested
      ? `CONTESTED · ${nearFlag.id} ${nearFlag.name.toUpperCase()}`
      : (nearFlag.owner === 0 ? `SECURED · ${nearFlag.id} ${nearFlag.name.toUpperCase()}` : `CAPTURING · ${nearFlag.id} ${nearFlag.name.toUpperCase()}`);
    const fill = $('#cap-fill');
    fill.style.width = `${Math.round(Math.abs(nearFlag.progress) * 100)}%`;
    fill.style.background = nearFlag.progress <= 0 ? TEAM_COLORS[0] : TEAM_COLORS[1];
  } else capBar.classList.add('hidden');

  $('#zone-name').textContent = p0.x < -12 ? 'TURBINE HALL [A]' : (p0.x > 12 ? 'LOADING DOCK [C]' : 'FOUNDRY YARD [B]');
  $('#hp-val').textContent = Math.ceil(p0.hp);
  $('#hp-fill').style.width = `${Math.max(0, p0.hp)}%`;
  $('#hp-fill').style.background = p0.hp < 35 ? '#ff4d2e' : '#f3f6f4';
  $('#stam-fill').style.width = `${Math.round(p0.stamina * 100)}%`;

  const w = WEAPONS[p0.weaponIdx];
  $('#ammo-cur').textContent = p0.ammo;
  $('#reload-status').classList.toggle('hidden', p0.reloadTimer <= 0);
  if (p0.reloadTimer > 0) $('#reload-status').textContent = 'Reloading · ' + p0.reloadTimer.toFixed(1) + 's';
  syncWeaponTabs(p0.weaponIdx);
  $('#ammo-max').textContent = `/ ${w.mag}`;
  $('#gren-cnt').textContent = p0.grenades;

  const ch = $('#crosshair');
  const scopeOn = p0.alive && p0.weaponIdx === 1 && p0.adsBlend > 0.65;
  $('#scope-overlay').classList.toggle('hidden', !scopeOn);
  ch.classList.toggle('aiming',p0.adsBlend > .65);
  ch.style.opacity = p0.alive ? '.92' : '0';
  const spd = Math.hypot(p0.vx, p0.vz);
  const focal = innerHeight / (2 * Math.tan(world.camera.fov * Math.PI / 360));
  const spread = p0.ads ? w.spreadAds : w.spreadHip * (p0.grounded ? 1 : 1.75);
  const gap = Math.max(6, focal * spread) + spd * .85 + world.cameraPitchKick * 380;
  ch.style.setProperty('--gap', `${Math.round(gap)}px`);

  if (hitmarkTimer > 0) { hitmarkTimer -= dt; if (hitmarkTimer <= 0) $('#hitmark').classList.remove('show'); }
  const rb = $('#respawn-bar');
  rb.classList.toggle('hidden', p0.alive);
  if (!p0.alive) $('#respawn-text').textContent = `Redeploying in ${Math.max(0, p0.respawnTimer).toFixed(1)}s…`;

  const feed = $('#killfeed');
  const recent = match.killFeed.slice(0,4);
  if (feed.newest !== recent[0] || feed.childElementCount !== recent.length) {
    feed.newest = recent[0];
    feed.innerHTML = recent.map((k) =>
    `<div class="kf-row"><span class="t${k.killerTeam}">${k.killer}</span><span>${k.via === 'grenade' ? '✹' : '▸'}</span>${k.headshot ? '<span class="hs">HS</span>' : ''}<span class="t${k.victimTeam}">${k.victim}</span></div>`
    ).join('');
  }
  renderMinimap();
}

function finishMatch() {
  if (awarded) return;
  awarded = true;
  const p0 = match.soldiers[0], won = match.winner === 0;
  showScreen('over');
  sfx.result(won);
  $('#o-title').textContent = won ? 'VICTORY' : (match.winner === 1 ? 'DEFEAT' : 'DRAW');
  $('#o-sub').textContent = match.mode === 'conquest'
    ? `Cobalt ${match.tickets[0]} — ${match.tickets[1]} Ember · Foundry Yard`
    : `Cobalt ${match.kills[0]} — ${match.kills[1]} Ember · Team Elimination`;
  const acc = p0.shotsFired ? Math.round((p0.shotsHit / p0.shotsFired) * 100) : 0;
  $('#o-stats').innerHTML = [
    ['Score', p0.score], ['Tags', p0.kills], ['Headshots', p0.headshots], ['Captures', p0.captures], ['Accuracy', `${acc}%`],
  ].map(([l, v]) => `<div><span>${l}</span><b>${v}</b></div>`).join('');

  if (!AUTOPLAY && !INSPECT) {
    const { newBest } = recordMatch(saveData, { won, kills: p0.kills, headshots: p0.headshots, captures: p0.captures, score: p0.score });
    $('#o-best').classList.toggle('hidden', !newBest);
    const xpEarned = (won ? 80 : 35) + Math.min(90, p0.kills * 5 + p0.captures * 15);
    const award = Profile.award('paintball', xpEarned, { matches: 1, wins: won ? 1 : 0, kills: p0.kills, captures: p0.captures, headshots: p0.headshots });
    xpStrip($('.over-card'), award, award.before);
  }
  if (won) confetti();
}

function processEvents(evs) {
  sfx.handleEvents(evs, match);
  for (const ev of evs) {
    if (ev.type === 'flag_cap') {
      addToast(`${ev.team === 0 ? 'COBALT' : 'EMBER'} CAPTURED ${ev.flag} · ${ev.name.toUpperCase()}`);
    } else if (ev.type === 'hit') {
      if (ev.shooter === 0) {
        triggerHitmarker(ev.headshot);
        if (ev.killed) addToast(ev.headshot ? '+150 HEADSHOT TAG!' : '+100 TAG ELIMINATION');
      }
      if (ev.victim === 0) {
        if (!INSPECT || params.get('visor') === '1') addVisorSplat(ev.team);
      }
    }
  }
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  if (!stage.renderer.hasInitialized()) return;
  stage.scale = quality.scale;
  stage.setSize(w, h);
  if (saveData.nativeRes === true) {
    const nativeDpr = Math.min(window.devicePixelRatio || 1, 2.0) * (quality.scale || 1);
    stage.renderer.setPixelRatio(nativeDpr);
    stage.renderer.setSize(w, h, false);
  }
  visorCanvas.width = w;
  visorCanvas.height = h;
}
window.addEventListener('resize', resize);
quality.onChange(resize);

// ------------------------------------------------------------------ Main Loop
let lastT = performance.now(), acc = 0;
function loop(now) {
  requestAnimationFrame(loop);
  if (state !== 'play') { lastT = now; return; }
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  quality.sample();

  // Consume look input once per displayed frame, even between simulation ticks.
  const player = match.soldiers[0];
  if (!AUTOPLAY && player.alive) {
    player.yaw += mouse.yawDelta;
    player.pitch = Math.max(-1.42, Math.min(1.42, player.pitch + mouse.pitchDelta));
  }
  mouse.yawDelta = mouse.pitchDelta = 0;
  acc += dt * TIMESCALE;
  let steps = 0;
  while (acc >= STEP && steps < 10 && !match.over) {
    acc -= STEP;
    const inputs = match.soldiers.map((_, i) => {
      if (i === 0 && !AUTOPLAY) {
        const p0 = match.soldiers[0];
        const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0)
                  - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) + touchMove.y;
        const strafe = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0)
                     - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + touchMove.x;
        const inp = {
          fwd: Math.max(-1, Math.min(1, fwd)),
          strafe: Math.max(-1, Math.min(1, strafe)),
          yaw: p0.yaw,
          pitch: p0.pitch,
          fire: mouse.fire || mouse.tap || touchFire,
          ads: mouse.ads || touchAds,
          sprint: keys.has('ShiftLeft') || keys.has('ShiftRight') || touchMove.y > .94,
          crouch: keys.has('KeyC') || keys.has('ControlLeft') || touchCrouch,
          jump: keys.has('Space') || touchJump,
          reload: mouse.wantReload,
          grenade: mouse.wantGrenade,
          weapon: mouse.wantWeapon,
        };
        mouse.tap = false;
        mouse.wantWeapon = -1; mouse.wantGrenade = false; mouse.wantReload = false;
        return inp;
      }
      return ai.inputFor(i, STEP);
    });
    const evs = match.step(inputs);
    world.handleEvents(evs);
    processEvents(evs);
    steps++;
  }
  if (steps >= 10) acc = 0;
  if (match.over) { finishMatch(); return; }

  sfx.update(match);
  world.update(dt, acc / STEP);
  stage.render();
  const rInfo = stage.renderer.info.render;
  recordDraw({ render: { calls: rInfo.drawCalls || rInfo.frameCalls || 0, triangles: rInfo.triangles } });
  stage.renderer.info.reset();

  updateHUD(dt);
  renderVisor(dt);
}

// ------------------------------------------------------------------ Showcase Presets & Boot
const CAM_PRESETS = {
  hall:     { x: -19.5, y: 0,   z: -12.5, yaw: 2.38,  pitch:  0.03, weapon: 0 },
  graffiti: { x: -24.5, y: 0,   z:   2.5, yaw: 1.52,  pitch: -0.02, weapon: 0 },
  puddle:   { x: -19.8, y: 0,   z: -12.8, yaw: 2.22,  pitch: -0.18, weapon: 0 },
  yard:     { x:  -1.2, y: 0,   z: -15.2, yaw: 3.10,  pitch: -0.04, weapon: 0 },
  catwalk:  { x: -16.2, y: 3.7, z:  -4.2, yaw: 1.92,  pitch: -0.22, weapon: 1 },
  dock:     { x:  18.8, y: 0,   z: -12.5, yaw: -2.82, pitch: -0.02, weapon: 2 },
  flash:    { x:  15.5, y: 0,   z: -14.5, yaw: -2.15, pitch: -0.04, weapon: 0, light: true },
  ads0:     { x:  -1.5, y: 0,   z: -12.5, yaw: 3.12,  pitch: -0.02, weapon: 0, ads: true },
  ads1:     { x: -16.2, y: 3.7, z:  -4.2, yaw: 1.92,  pitch: -0.20, weapon: 1, ads: true },
  ads2:     { x:  18.8, y: 0,   z: -12.5, yaw: -2.82, pitch: -0.03, weapon: 2, ads: true },
};

// Compile against the same render targets and attachment formats as the
// first frame. Asynchronous pipeline creation keeps the menu interactive.
async function prepareFrame(bar) {
  const { renderer, scene, camera, scenePass } = stage;
  const restore = stage.drawAll();
  try {
    if (stage.webgpu) {
      const target = renderer.getRenderTarget();
      const mrt = renderer.getMRT();
      try {
        const mirror = world.giU.mirror?.reflector;
        if (mirror) {
          const virtual = mirror.getVirtualCamera(camera);
          renderer.setRenderTarget(mirror.getRenderTarget(virtual));
          await renderer.compileAsync(scene,virtual,null,event => {
            bar.style.width = (40 + 21*event.loaded/event.total) + '%';
          });
        }
        $('#loading-text').textContent = 'Preparing materials';
        renderer.setRenderTarget(scenePass.renderTarget);
        renderer.setMRT(scenePass.getMRT());
        await renderer.compileAsync(scene,camera,null,event => {
          bar.style.width = (62 + 33*event.loaded/event.total) + '%';
        });
      } finally {
        renderer.setMRT(mrt);
        renderer.setRenderTarget(target);
      }
    }
    $('#loading-text').textContent = 'Preparing lighting';
    bar.style.width = '96%';
    stage.render();
    stage.renderer.info.reset();
    await stage.renderer.backend.device?.queue.onSubmittedWorkDone();
  } finally {
    restore();
  }
}

showScreen('title');
(async () => {
  const camKey = params.get('cam');
  if (AUTOPLAY || CAM_PRESETS[camKey]) $('#loader').classList.remove('hidden');
  const bar = $('#loadbar');
  const onProg = (f) => { bar.style.width = `${Math.round(6 + f * 32)}%`; };
  assetProgress.listeners.add(onProg);
  try {
    await stage.init();
    stage.renderer.info.autoReset = false;
    resize();
    await world.load();
    assetProgress.listeners.delete(onProg);
    $('#loading-text').textContent = 'Preparing reflections';
    bar.style.width = '40%';
    world.update(1/60);
    await prepareFrame(bar);
  } catch (err) {
    console.error('Chromafront boot failed:', err);
    $('#loading-text').textContent = 'Could not load the arena. Check graphics acceleration and retry.';
    $('#retry').classList.remove('hidden');
    $('#loader').classList.remove('hidden');
    document.exitPointerLock?.();
    return;
  } finally {
    assetProgress.listeners.delete(onProg);
  }
  ready = true;
  bar.style.width = '100%';
  $('#loader').classList.add('hidden');
  if (queued) {
    const opts = queued;
    queued = null;
    startNewMatch(opts);
  } else if (camKey && Object.hasOwn(CAM_PRESETS, camKey)) {
    const c = CAM_PRESETS[camKey];
    startNewMatch({ seed: SEED, weapon: /^[0-2]$/.test(params.get('weapon')) ? Number(params.get('weapon')) : (c.weapon ?? 0) });
    const p0 = match.soldiers[0];
    p0.x = c.x; p0.y = c.y; p0.z = c.z; p0.yaw = c.yaw; p0.pitch = c.pitch;
    if (params.get('gi') === '0') world.giBounceOn = false;
    if (params.get('light') === '1' || c.light) world.flashlightOn = true;
    if (params.get('exp') === 'fixed') world.autoExposure = false;
    if (params.get('ads') === '1' || c.ads) mouse.ads = true;
    if (params.get('visor') === '1') { addVisorSplat(1); addVisorSplat(1); addVisorSplat(1); }
  } else if (AUTOPLAY) startNewMatch({ seed: SEED });
  requestAnimationFrame((t) => { lastT = t; loop(t); });
})();

window.paintball = {
  state: () => {
    const p0 = match.soldiers[0];
    return {
      screen: state, webgpu: !!stage.webgpu, mode: match.mode, time: +match.time.toFixed(2),
      tickets: [...match.tickets], kills: [...match.kills],
      flags: match.flags.map((f) => ({ id: f.id, owner: f.owner, progress: +f.progress.toFixed(2) })),
      player: {
        x: +p0.x.toFixed(2), y: +p0.y.toFixed(2), z: +p0.z.toFixed(2),
        hp: Math.round(p0.hp), ammo: p0.ammo, weapon: WEAPONS[p0.weaponIdx].id,
        kills: p0.kills, captures: p0.captures, score: p0.score, alive: p0.alive,
      },
      giBounce: world.giBounceOn, flashlight: world.flashlightOn,
      exposure: +world.exposure.toFixed(3), splats: world.fx.splatCount,
      tier: quality.tier,
    };
  },
  start: (opts) => startNewMatch(opts),
  setGI: (on) => { world.giBounceOn = !!on; },
  setFlashlight: (on) => { world.flashlightOn = !!on; },
  world,
  stage,
  sound: sfx,
  get match() { return match; },
};
