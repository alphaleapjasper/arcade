// Pulse: the app. Screens (title, song select, play, pause, results, settings, calibration),
// input, the per-frame loop, saving, and test hooks (window.pulse).
//
// URL options (for tests and demos):
//   ?song=<id>&diff=<easy|normal|hard>  jump straight into a song
//   ?autoplay                           the game plays itself (every note Perfect)
//   ?simclock=<rate>                    run on a simulated clock without audio, rate x real time
import { Profile } from '../shared/profile.js';
import { xpStrip } from '../shared/xpbar.js';
import { coach, coaching, say, resetTips, onlineTip } from '../shared/coach.js';
import { setPlaying, settingsRows, toggleSetting, canVibrate, buzz } from '../shared/mobile.js';
import '../shared/base.css';
import * as ui from '../shared/ui.js';
import { played } from '../shared/resume.js';
import './pulse.css';
import { audio } from '../shared/audio.js';
import { makeRenderer, makeComposer } from '../shared/post.js';
import { quality } from '../shared/quality.js';
import { load, save } from '../shared/store.js';
import { mergeBest } from './best.js';
import { Stage, LANES } from './stage.js';
import { Judge } from './judge.js';
import { SongClock, SimClock } from './clock.js';
import { decoderLag, beatTimes } from './chart.js';
import '../shared/pwa.js';           // offline play and updates (built site only)
import { shareScore } from '../shared/share.js';

import { openOnline } from '../shared/online.js';
import { feedMatch } from '../shared/feed.js';
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const AUTOPLAY = params.has('autoplay');
const SIM = params.has('simclock') ? Math.max(0.1, parseFloat(params.get('simclock')) || 1) : 0;
const DIFFS = ['easy', 'normal', 'hard'];
const KEYS = { KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3, KeyS: 0, KeyL: 3, ArrowLeft: 0, ArrowDown: 1, ArrowUp: 2, ArrowRight: 3 };

const settings = load('pulse.settings', { speed: 5, music: 0.85, sfx: 0.8, inputOffset: 0, hitSounds: true, earlyLate: true, vibrate: true });
ui.configure({ haptics: () => settings.vibrate !== false });
ui.hydrateIcons();
const bests = load('pulse.best', {});
const prefs = load('pulse.prefs', { song: 0, diff: 'normal', played: 0 });

// ---------- renderer ----------
const canvas = $('stage');
const renderer = makeRenderer(canvas);
const stage = new Stage(renderer);
window.pulseStage = stage;          // tests and screenshots look at the 3D stage
const post = makeComposer(renderer, stage.scene, stage.camera, {
  bloom: { intensity: 0.7, threshold: 0.8, radius: 0.74 }, vignette: 0.5, noise: 0.04, lens: true,
  ao: { tier: 2, radius: 0.6, intensity: 2.2, falloff: 0.8 }, grade: { saturation: -0.08, contrast: 0.04 },
});

function resize() {
  const w = innerWidth, h = innerHeight;
  post.setSize(w, h);
  stage.resize(w, h);
}
addEventListener('resize', resize);
quality.onChange(resize);
resize();

// ---------- state ----------
let songs = [];
const charts = new Map();      // id -> chart
const lags = new Map();        // id -> decoder lag (s)
let screen = 'loading';
let songIndex = Math.min(prefs.song, 4);
let diff = prefs.diff;
let run = null;                // the current play: {song, chart, judge, clock, beats, ...}
let preview = null;            // song-select preview {src, gain, startCtx, offset, chart, lag}
const clock = SIM ? new SimClock(SIM) : new SongClock(audio);
clock.inputOffset = settings.inputOffset / 1000;
const sfx = {};

function show(id, on = true) { $(id).classList.toggle('hidden', !on); }
function setScreen(name) {
  screen = name;
  setPlaying(name === 'play');
  show('title', name === 'title');
  show('select', name === 'select');
  show('hud', name === 'play' || name === 'paused');
  show('pause', name === 'paused');
  show('results', name === 'results');
  show('back', name === 'title' || name === 'select');
  ui.screenChanged();
}

function applyVolumes() {
  audio.setVolume('music', settings.music);
  audio.setVolume('sfx', settings.sfx);
  stage.speed = 7 + settings.speed * 2.6;
}

// ---------- loading ----------
async function boot() {
  const bar = $('loadbar');
  bar.style.width = '15%';
  songs = await (await fetch('songs.json')).json();
  bar.style.width = '45%';
  await Promise.all(songs.map(async (s) => charts.set(s.id, await (await fetch(`charts/${s.id}.json`)).json())));
  bar.style.width = '100%';
  applyVolumes();
  buildSelect();
  selectSong(songIndex, false);
  stage.prewarm();
  $('loader').classList.add('done');
  const roomCode = params.get('room');
  if (roomCode) { setScreen('title'); goOnline(roomCode.toUpperCase()); return; }
  const direct = params.get('song');
  if (direct && charts.has(direct)) {
    songIndex = songs.findIndex((s) => s.id === direct);
    diff = DIFFS.includes(params.get('diff')) ? params.get('diff') : 'normal';
    selectSong(songIndex, false);
    if (SIM) { startPlay(); }
    else { setScreen('title'); $('start').lastChild.textContent = 'Play now'; $('start').onclick = () => { unlock(); startPlay(); }; }
    return;
  }
  selectSong(songIndex, false);
  setScreen('title');
}

function unlock() {
  if (SIM) return;
  audio.unlock();
  for (const n of ['fever', 'miss', 'click', 'whoosh', 'fanfare', 'stamp']) {
    audio.load(`sfx/${n}.mp3`).then((b) => { sfx[n] = b; }).catch(() => {});
  }
}
function play(name, opts) { if (sfx[name]) audio.play(sfx[name], opts); }

$('start').onclick = () => { unlock(); play('whoosh', { volume: 0.6 }); setScreen('select'); startPreview(); };
$('title-online').onclick = () => goOnline();
$('select-online').onclick = () => goOnline();

// ---------- online duel ----------
// Two players, one song (picked by the round's seed) at Normal, started at the same moment.
// Each plays their own copy; scores are relayed live and the higher one wins. A failed run ranks
// below any finished one. The run still counts for your own best, like any other.
let duel = null;
const DUEL_COLORS = ['#ff3df2', '#29e7ff'];
function goOnline(joinCode) {
  unlock();
  stopPreview();
  openOnline({
    game: 'pulse', title: 'Pulse', look: 0, joinCode, colors: DUEL_COLORS, botsLabel: 'Play solo instead',
    onRoom: (conn, first) => startDuel(conn, first),
    onBots: () => { setScreen('select'); startPreview(); },
  });
}
function startDuel(conn, first) {
  document.body.classList.add('online');
  let fever = new Map();
  duel = feedMatch(conn, first, {
    game: 'pulse', colors: DUEL_COLORS, hud: $('hud'),
    start: ({ seed, inMs }) => duelRound(seed, inMs),
    value: (d) => `${(d.s || 0).toLocaleString()} · ${d.c || 0}x`,
    rank: (a, b) => (!!a.failed - !!b.failed) || b.score - a.score || b.acc - a.acc,
    label: (r) => `${r.score.toLocaleString()} · ${r.failed ? 'failed' : r.grade}`,
    onRival: (seat, d) => {
      if (d.f && !fever.get(seat)) ui.toast(`${duel?.nameOf(seat) ?? 'Rival'} hit FEVER!`);
      fever.set(seat, !!d.f);
    },
    onLeave: () => {
      duel = null; fever = new Map();
      document.body.classList.remove('online');
      quitToSelect();
    },
  });
}
function duelRound(seed, inMs) {
  const goAt = performance.now() + inMs;
  clock.stop();
  run = null;
  songIndex = seed % songs.length;
  diff = 'normal';
  selectSong(songIndex, false);
  stopPreview();
  ui.toast(`Duel · ${songs[songIndex].title} · Normal`);
  startPlay(goAt);
}

// ---------- song select ----------
function buildSelect() {
  const dots = $('dots');
  dots.innerHTML = songs.map(() => '<i></i>').join('');
  $('prev').onclick = () => selectSong(songIndex - 1);
  $('next').onclick = () => selectSong(songIndex + 1);
  $('play').onclick = () => { unlock(); startPlay(); };
  let sx = null;
  const area = $('card');
  area.addEventListener('pointerdown', (e) => { sx = e.clientX; });
  area.addEventListener('pointerup', (e) => {
    if (sx == null) return;
    const dx = e.clientX - sx; sx = null;
    if (Math.abs(dx) > 50) selectSong(songIndex + (dx < 0 ? 1 : -1));
  });
}

function bestOf(id, d) { return bests[`${id}:${d}`]; }

function selectSong(i, sound = true) {
  songIndex = (i + songs.length) % songs.length;
  const s = songs[songIndex];
  prefs.song = songIndex; save('pulse.prefs', prefs);
  const root = document.documentElement.style;
  root.setProperty('--a', s.theme.a); root.setProperty('--b', s.theme.b);
  stage.setTheme(s.theme);
  stage.setEmblem(s.id);
  stage.emblem.userData.pop = 1;
  $('s-cover').src = `art/${s.id}.webp`;
  $('s-genre').textContent = s.genre;
  $('s-title').textContent = s.title;
  $('s-meta').textContent = `${Math.round(s.bpm)} BPM · ${Math.floor(s.duration / 60)}:${String(Math.round(s.duration % 60)).padStart(2, '0')}`;
  $('diffs').innerHTML = DIFFS.map((d) => {
    const b = bestOf(s.id, d);
    return `<button class="diff ${d}" role="radio" aria-checked="${d === diff}" data-d="${d}"><b>${d[0].toUpperCase() + d.slice(1)}</b><span>Lv ${s.levels[d]}${b ? ' · ' + b.grade : ''}</span></button>`;
  }).join('');
  $('diffs').querySelectorAll('.diff').forEach((el) => {
    el.onclick = () => { diff = el.dataset.d; prefs.diff = diff; save('pulse.prefs', prefs); play('click', { volume: 0.5 }); selectSong(songIndex, false); };
  });
  const b = bestOf(s.id, diff);
  $('s-best').textContent = b ? `Best ${b.score.toLocaleString()} · ${b.grade}${b.ap ? ' · All Perfect' : b.fc ? ' · Full Combo' : ''}` : `${s.counts[diff]} notes`;
  [...$('dots').children].forEach((d, k) => d.classList.toggle('on', k === songIndex));
  const card = $('card');
  card.classList.add('swap'); setTimeout(() => card.classList.remove('swap'), 160);
  if (sound) play('whoosh', { volume: 0.35, rate: 1.4 });
  if (screen === 'select') startPreview();
}

async function songBuffer(id) {
  const buf = await audio.load(`songs/${id}.mp3`);
  if (!lags.has(id)) lags.set(id, decoderLag(buf, charts.get(id).anchor).lag);
  return buf;
}

function stopPreview() {
  if (!preview || !audio.ctx) { preview = null; return; }
  const t = audio.ctx.currentTime;
  preview.gain.gain.cancelScheduledValues(t);
  preview.gain.gain.setTargetAtTime(0, t, 0.15);
  preview.src.stop(t + 0.8);
  preview = null;
}

async function startPreview() {
  if (SIM || !audio.ctx) return;
  const s = songs[songIndex];
  const want = s.id;
  stopPreview();
  let buf;
  try { buf = await songBuffer(s.id); } catch { return; }
  if (screen !== 'select' || songs[songIndex].id !== want) return;
  stopPreview();
  const chart = charts.get(s.id), lag = lags.get(s.id);
  // start at a bar line about a third in, loop 16 bars
  const bars = Math.round((chart.duration * 0.36 - chart.offset) / (chart.period * 4));
  const from = chart.offset + lag + bars * chart.period * 4;
  const src = audio.ctx.createBufferSource();
  src.buffer = buf; src.loop = true; src.loopStart = from; src.loopEnd = Math.min(buf.duration - 0.1, from + chart.period * 64);
  const gain = audio.ctx.createGain();
  gain.gain.value = 0.0001;
  src.connect(gain).connect(audio.music);
  const startCtx = audio.ctx.currentTime + 0.05;
  src.start(startCtx, from);
  gain.gain.setTargetAtTime(0.75, startCtx, 0.35);
  preview = { src, gain, startCtx, from, chart, lag };
  stage.setSong(chart, lag);
  stage._beatIdx = 0;
}

function previewTime() {
  if (!preview) return stage.time;
  const p = preview, len = p.src.loopEnd - p.src.loopStart;
  const heard = audio.ctx.currentTime - audio.latency() - p.startCtx;
  return heard < 0 ? p.from + heard : p.from + (heard % len);
}

// ---------- play ----------
async function startPlay(goAt = 0) {
  if ((duel && !goAt) || coaching()) return;
  if (!duel && !SIM) {
    await coach('pulse', [
      { title: 'How to play', text: say('Notes slide down four lanes. Tap a lane just as its note reaches the line.', 'Notes slide down four lanes. Press D, F, J or K just as a note reaches the line.') },
      { title: 'Long notes', text: say('A note with a tail is a hold: keep your finger down until the tail passes the line.', 'A note with a tail is a hold: keep the key down until the tail passes the line.') },
      { title: 'Fever', text: 'Keep a combo going to fill the Fever meter. During Fever every hit scores double. Misses drain your life.' },
    ]);
  }
  const s = songs[songIndex];
  const chart = charts.get(s.id);
  stopPreview();
  play('whoosh', { volume: 0.5 });
  let buf = null, lag = 0;
  if (!SIM) {
    $('loadmsg').textContent = `Loading ${s.title}…`;
    try { buf = await songBuffer(s.id); } catch (e) { alert('Could not load the song: ' + e.message); return; }
    lag = lags.get(s.id);
  }
  if (run) clock.stop();
  played('pulse', `${s.title} · ${diff[0].toUpperCase() + diff.slice(1)}`);
  const raw = chart.charts[diff].map(([t, l, len]) => [t + lag, l, len]);
  const judge = new Judge(raw, diff, {
    onJudge: (n, kind, part, dt) => onJudge(n, kind, part, dt),
    onFever: (on) => onFever(on),
    onFail: () => onFail(),
  });
  // chords: notes that share a time
  const times = new Map();
  for (const n of judge.notes) times.set(n.t, (times.get(n.t) || 0) + 1);
  for (const n of judge.notes) n.chord = times.get(n.t) > 1;
  const last = judge.notes.reduce((m, n) => Math.max(m, n.t + n.len), 0);
  run = {
    song: s, chart, judge, lag, beats: beatTimes(chart, lag), beatIdx: 0, last, ended: false, failedAt: null,
    shownScore: 0, autoHeld: new Map(), hintUntil: prefs.played === 0 ? 7 : 0,
  };
  stage.setSong(chart, lag);
  stage.fever = 0;
  post.setChroma(0);
  run.judge.reset();
  updateHud(true);
  $('hint').classList.toggle('hidden', !run.hintUntil);
  $('h-fever').classList.remove('on');
  setScreen('play');
  // A duel starts the song at the shared moment (goAt, performance.now() time) for both players.
  clock.start(buf, goAt ? Math.max(0.4, (goAt - performance.now()) / 1000) : 2.2);
}

function laneAt(clientX) {
  // the four lanes as they appear on the hit line, the outer ones stretched to the screen edges
  const w = innerWidth;
  const left = stage._ndcX(-LANES / 2), right = stage._ndcX(LANES / 2);
  const x = (clientX / w) * 2 - 1;
  return Math.max(0, Math.min(LANES - 1, Math.floor(((x - left) / (right - left)) * LANES)));
}

const pointerLane = new Map();
const keyLane = new Map();
const held = [0, 0, 0, 0];

function down(lane, ts) {
  if (screen !== 'play' || !run || AUTOPLAY) return;
  held[lane]++;
  stage.lanePress[lane] = 1;
  if (settings.hitSounds && !SIM) audio.tick({ freq: 1400 + lane * 160, volume: 0.16, decay: 0.035 });
  run.judge.press(lane, clock.at(ts));
}
function up(lane, ts) {
  if (!run) return;
  held[lane] = Math.max(0, held[lane] - 1);
  if (!held[lane]) { stage.lanePress[lane] = 0; run.judge.release(lane, clock.at(ts)); }
}

canvas.addEventListener('pointerdown', (e) => {
  if (screen === 'calib') return calibTap(e.timeStamp);
  if (screen !== 'play') return;
  e.preventDefault();
  const lane = laneAt(e.clientX);
  pointerLane.set(e.pointerId, lane);
  try { canvas.setPointerCapture(e.pointerId); } catch { /* fine */ }
  down(lane, e.timeStamp);
});
const lift = (e) => {
  const lane = pointerLane.get(e.pointerId);
  if (lane == null) return;
  pointerLane.delete(e.pointerId);
  up(lane, e.timeStamp);
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
addEventListener('keydown', (e) => {
  if (screen === 'calib') { if (!e.repeat) calibTap(e.timeStamp); return; }
  if (screen === 'play') {
    if (e.code === 'Escape' || e.code === 'Space') { e.preventDefault(); pause(); return; }
    const lane = KEYS[e.code];
    if (lane == null || e.repeat) return;
    e.preventDefault();
    keyLane.set(e.code, lane);
    down(lane, e.timeStamp);
  } else if (screen === 'select') {
    if (e.code === 'ArrowLeft') selectSong(songIndex - 1);
    else if (e.code === 'ArrowRight') selectSong(songIndex + 1);
    else if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      const k = DIFFS.indexOf(diff) + (e.code === 'ArrowUp' ? 1 : -1);
      diff = DIFFS[Math.max(0, Math.min(2, k))]; selectSong(songIndex, false);
    } else if (e.code === 'Enter') { unlock(); startPlay(); }
  } else if (screen === 'paused' && (e.code === 'Escape' || e.code === 'Space')) resume();
  else if (screen === 'title' && (e.code === 'Enter' || e.code === 'Space')) $('start').click();
});
addEventListener('keyup', (e) => {
  const lane = keyLane.get(e.code);
  if (lane == null) return;
  keyLane.delete(e.code);
  up(lane, e.timeStamp);
});

// ---------- judgement feedback ----------
let judgeTimer = 0;
function onJudge(n, kind, part) {
  if (kind === 'miss') {
    stage.miss(n.lane);
    if (part === 'head') { play('miss', { volume: 0.35 }); if (settings.vibrate && !SIM) buzz([18]); }
  } else {
    stage.burst(n.lane, kind);
    if (settings.vibrate && !SIM && part === 'head') buzz(kind === 'perfect' ? 6 : 4);
    if (n.chord && part === 'head') stage.shake = Math.max(stage.shake, 0.5);
  }
  if (part === 'tail' && kind === 'perfect') return updateHud();
  const el = $('h-judge');
  const label = { perfect: 'PERFECT', great: 'GREAT', good: 'GOOD', miss: 'MISS' }[kind];
  const el2 = settings.earlyLate && part === 'head' && kind !== 'perfect' && kind !== 'miss' ? `<small>${n.dt < 0 ? 'EARLY' : 'LATE'}</small>` : '';
  el.className = 'judgement';
  void el.offsetWidth;
  el.className = `judgement show ${kind}`;
  el.innerHTML = label + el2;
  clearTimeout(judgeTimer);
  updateHud();
}

function onFever(on) {
  $('h-fever').classList.toggle('on', on);
  if (on) { play('fever', { volume: 0.7 }); stage.shake = 1; if (settings.vibrate && !SIM) buzz('success'); }
}

function onFail() {
  if (!run || run.failedAt != null) return;
  run.failedAt = clock.now();
  clock.fadeOut(1.6, true);
}

function updateHud(force) {
  if (!run) return;
  const j = run.judge;
  const combo = $('h-combo');
  combo.classList.toggle('on', j.combo >= 3);
  const b = combo.querySelector('b');
  if (b.textContent !== String(j.combo) || force) {
    b.textContent = j.combo;
    combo.classList.remove('pop'); void combo.offsetWidth; combo.classList.add('pop');
  }
  $('h-acc').textContent = (j.accuracy * 100).toFixed(2) + '%';
  $('h-life').style.width = j.hp + '%';
  $('h-life').parentElement.classList.toggle('low', j.hp < 30);
  $('h-life').parentElement.style.visibility = diff === 'easy' ? 'hidden' : 'visible';
}

// ---------- pause / end ----------
function pause() {
  if (duel || screen !== 'play' || !run || run.ended) return;
  clock.pause();
  setScreen('paused');
}
async function resume() {
  setScreen('play');
  const c = $('count');
  for (const n of ['3', '2', '1']) { c.textContent = n; await new Promise((r) => setTimeout(r, 450)); if (screen !== 'play') { c.textContent = ''; return; } }
  c.textContent = '';
  // let go of anything held before the pause
  for (let l = 0; l < LANES; l++) { held[l] = 0; stage.lanePress[l] = 0; }
  pointerLane.clear(); keyLane.clear();
  clock.resume();
}
$('pause-btn').onclick = pause;
// The phone's Back gesture goes up one screen: settings → song list → title; in a song it pauses,
// and on the pause card it resumes.
ui.navigation({
  isRoot: () => screen === 'title' || screen === 'loading',
  back() {
    if (!$('settings').classList.contains('hidden')) $('close-settings').click();
    else if (screen === 'calib' || !$('calib').classList.contains('hidden')) $('c-cancel').click();
    else if (screen === 'select') { stopPreview(); setScreen('title'); }
    else if ((screen === 'play' || screen === 'results') && duel) ui.confirmBox('Leave the duel?', { yes: 'Leave' }).then((y) => y && duel?.leave());
    else if (screen === 'play') pause();
    else if (screen === 'paused') resume();
    else if (screen === 'results') quitToSelect();
  },
});
$('resume').onclick = resume;
$('retry').onclick = () => { clock.resume(); startPlay(); };
$('quit').onclick = () => { clock.resume(); quitToSelect(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
// (a duel never pauses: the rival's song keeps playing)
addEventListener('blur', () => { if (!SIM) pause(); });

function quitToSelect() {
  clock.stop();
  run = null;
  stage.fever = 0; post.setChroma(0);
  setScreen('select');
  selectSong(songIndex, false);
  startPreview();
}

// Save a run once its result is final: as soon as every note is judged, before the results screen,
// so pausing, quitting, retrying or closing the page during the last notes' tail can't lose it.
function commit() {
  if (!run) return null;
  if (run.counted) return run.counted;
  const j = run.judge;
  // anything not judged yet counts as missed (only possible after a fail)
  j.update(Infinity);
  const r = j.result();
  const key = `${run.song.id}:${diff}`;
  const { record, isNew } = mergeBest(bests[key], r);
  if (record && JSON.stringify(record) !== JSON.stringify(bests[key])) {
    bests[key] = record;
    save('pulse.best', bests);
  }
  prefs.played++; save('pulse.prefs', prefs);
  // a duel counts once for both players in feed.js (online XP); autoplay earns nothing
  const award = duel || AUTOPLAY ? null : Profile.award('pulse', r.failed ? 5 : 10 + 5 * r.stars,
    { clears: r.failed ? 0 : 1, gradeA: !r.failed && ['A', 'S', 'S+'].includes(r.grade) ? 1 : 0, combo: r.maxCombo });
  run.counted = { r, isNew, award };
  return run.counted;
}

function finish() {
  if (!run || run.ended) return;
  run.ended = true;
  const { r, isNew, award } = commit();
  run.result = r;
  xpStrip($('results').querySelector('.panel'), award, $('r-retry'));
  $('r-cover').src = `art/${run.song.id}.webp`;
  $('r-song').textContent = `${run.song.title} · ${diff.toUpperCase()} Lv ${run.song.levels[diff]}`;
  const g = $('r-grade');
  g.textContent = r.grade; g.className = 'grade' + (r.grade === 'F' ? ' F' : '');
  $('r-acc').textContent = r.failed ? 'Life ran out' : `${(r.accuracy * 100).toFixed(2)}% accuracy`;
  $('r-badges').innerHTML = (r.allPerfect ? '<span>ALL PERFECT</span>' : r.fullCombo ? '<span>FULL COMBO</span>' : '') + (isNew ? '<span class="new">NEW BEST</span>' : '');
  $('r-stars').innerHTML = [0, 1, 2].map((k) => (k < r.stars ? '<b class="g-star">★</b>' : '<i>★</i>')).join('');
  for (const k of ['perfect', 'great', 'good', 'miss']) $('r-' + k).textContent = r.counts[k];
  $('r-combo').textContent = r.maxCombo;
  $('r-el').textContent = `${r.early} / ${r.late}`;
  setScreen('results');
  duel?.finish({ score: r.score, acc: Math.round(r.accuracy * 10000) / 10000, grade: r.grade, failed: !!r.failed });
  if (!r.failed) { play('fanfare', { volume: 0.8 }); stage.confetti(); }
  // count the score up, then stamp the grade
  const el = $('r-score'), t0 = performance.now();
  g.style.visibility = 'hidden';
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / 1100);
    el.textContent = Math.round(r.score * (1 - (1 - k) ** 3)).toLocaleString();
    if (k < 1) requestAnimationFrame(step);
    else {
      g.style.visibility = 'visible'; g.classList.add('stamp'); play('stamp', { volume: 0.8 }); stage.shake = 0.8;
      ui.popIn($('r-stars').querySelectorAll('b')).then(() => ui.popIn([$('r-retry')], { first: 60 }));
    }
  };
  step();
  clock.fadeOut(1.5);
}
$('r-retry').onclick = () => startPlay();
$('r-share').onclick = () => {
  const r = run && run.result;
  if (!r) return;
  const what = `${run.song.title} · ${diff[0].toUpperCase() + diff.slice(1)}`;
  const badge = r.allPerfect ? ' · All Perfect' : r.fullCombo ? ' · Full Combo' : '';
  shareScore({
    game: 'Pulse', accent: ['#ff3df2', '#29e7ff'], canvas,
    big: r.score.toLocaleString(),
    line: r.failed ? what : `${what} · Grade ${r.grade} · ${(r.accuracy * 100).toFixed(2)}%${badge}`,
    text: r.failed ? `I played ${what} in Pulse. Free in your browser:` : `I scored ${r.score.toLocaleString()} (grade ${r.grade}) on ${what} in Pulse. Free in your browser:`,
  });
};
$('r-songs').onclick = () => quitToSelect();

// ---------- settings ----------
function fmtOffset(ms) { return (ms > 0 ? '+' : '') + Math.round(ms) + ' ms'; }
function syncSettings() {
  $('i-speed').value = settings.speed; $('o-speed').textContent = settings.speed.toFixed(1);
  $('i-music').value = settings.music; $('o-music').textContent = Math.round(settings.music * 100) + '%';
  $('i-sfx').value = settings.sfx; $('o-sfx').textContent = Math.round(settings.sfx * 100) + '%';
  $('i-offset').value = settings.inputOffset; $('o-offset').textContent = fmtOffset(settings.inputOffset);
  ui.settingsList($('set-list'), [
    { head: 'Play' },
    { k: 'hits', label: 'Hit sounds', on: !!settings.hitSounds },
    { k: 'el', label: 'Early / late marks', on: !!settings.earlyLate },
    canVibrate && { k: 'vib', label: 'Vibration', on: !!settings.vibrate },
    { head: 'Device' },
    ...settingsRows().map(([k, label, on]) => ({ k, label, on })),
    { k: 'quality', label: 'Graphics', value: quality.mode[0].toUpperCase() + quality.mode.slice(1) },
    { k: 'tips', label: 'Show tips again', value: 'Reset' },
  ]);
}
function saveSettings() { save('pulse.settings', settings); clock.inputOffset = settings.inputOffset / 1000; applyVolumes(); syncSettings(); }
$('open-settings').onclick = () => { syncSettings(); show('settings'); };
$('close-settings').onclick = () => { show('settings', false); ui.screenChanged(); };
ui.sheet($('settings'), () => $('close-settings').click());
for (const [id, key, num] of [['i-speed', 'speed', 1], ['i-music', 'music', 1], ['i-sfx', 'sfx', 1], ['i-offset', 'inputOffset', 1]]) {
  $(id).addEventListener('input', (e) => { settings[key] = num ? parseFloat(e.target.value) : e.target.value; saveSettings(); });
}
$('set-list').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-k]');
  if (!b) return;
  const k = b.dataset.k;
  if (toggleSetting(k)) { syncSettings(); return; }
  if (k === 'hits') settings.hitSounds = !settings.hitSounds;
  else if (k === 'el') settings.earlyLate = !settings.earlyLate;
  else if (k === 'vib') { settings.vibrate = !settings.vibrate; if (settings.vibrate) buzz('hit'); }
  else if (k === 'tips') { resetTips('pulse'); ui.toast('Tips will show before your next song'); return; }
  else if (k === 'quality') { quality.setMode({ auto: 'high', high: 'low', low: 'auto' }[quality.mode]); syncSettings(); return; }
  saveSettings();
});

// ---------- calibration ----------
let calib = null;
$('calibrate').onclick = () => { show('settings', false); show('calib'); $('c-result').textContent = ''; $('c-msg').textContent = 'Tap anywhere (or press any key) on every click. 16 clicks.'; };
$('c-cancel').onclick = () => { calib = null; screen = 'select'; show('calib', false); };
$('c-go').onclick = () => {
  unlock();
  stopPreview();
  const ctx = audio.ctx, P = 0.6, first = ctx.currentTime + 0.8;
  const ticks = [];
  for (let k = 0; k < 16; k++) { const t = first + k * P; ticks.push(t); audio.tick({ when: t, freq: k % 4 ? 1500 : 2200, volume: 0.5, decay: 0.05 }); }
  calib = { ticks, taps: [] };
  screen = 'calib';
  $('c-result').textContent = '';
  const tc = new SongClock(audio);
  calib.heard = (ts) => tc._heardCtxAt(ts);
  const blink = () => {
    if (!calib) return;
    const now = calib.heard(performance.now());
    const on = ticks.some((t) => now >= t && now < t + 0.12);
    $('c-metro').classList.toggle('on', on);
    if (now < ticks[15] + 0.8) requestAnimationFrame(blink); else endCalib();
  };
  blink();
};
document.getElementById('calib').addEventListener('pointerdown', (e) => {
  if (calib && e.target.tagName !== 'BUTTON') calibTap(e.timeStamp);
});
function calibTap(ts) {
  if (!calib) return;
  const h = calib.heard(ts);
  const near = calib.ticks.reduce((a, t) => (Math.abs(t - h) < Math.abs(a - h) ? t : a), calib.ticks[0]);
  if (Math.abs(near - h) < 0.3) calib.taps.push(h - near);
}
function endCalib() {
  const taps = calib.taps.slice(3).sort((a, b) => a - b);
  $('c-metro').classList.remove('on');
  if (taps.length < 6) { $('c-result').textContent = 'Not enough taps. Try again.'; calib = null; screen = 'select'; return; }
  const med = taps[taps.length >> 1];
  settings.inputOffset = Math.max(-150, Math.min(150, Math.round(med * 1000)));
  saveSettings();
  $('c-result').textContent = `Your tap offset: ${fmtOffset(settings.inputOffset)}. Saved.`;
  calib = null;
  screen = 'select';
}

// ---------- frame loop ----------
const spec = new Float32Array(64);
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  if (!quality.pace(now, screen === 'paused' ? 10 : screen === 'play' || screen === 'calib' ? 0 : quality.menuFps)) return;
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  quality.sample(dt);
  if (SIM) clock.tick(dt);
  let t, notes = null;
  if (run && (screen === 'play' || screen === 'paused' || screen === 'results')) {
    t = clock.now();
    const j = run.judge;
    if (screen === 'play' && !run.ended) {
      if (AUTOPLAY || SIM) {
        // A slow frame (or a fast simulated clock) can span several notes: play it in 10 ms slices
        // so presses and hold ends happen in order, as they would for a person.
        const from = run.autoT ?? t;
        for (let s = from + 0.01; s < t; s += 0.01) {
          autoplay(s);
          if (run.failedAt == null) j.update(s - clock.inputOffset);
        }
        run.autoT = t;
        autoplay(t);
      }
      if (run.failedAt == null) j.update(t - clock.inputOffset);
      if (j.finished && !j.failed) commit();
      // beats drive the pulsing visuals
      while (run.beatIdx < run.beats.length && run.beats[run.beatIdx] <= t) {
        const k = Math.round((run.beats[run.beatIdx] - run.chart.offset - run.lag) / run.chart.period);
        stage.beat = (k - run.chart.downbeat) % 4 === 0 ? 1 : 0.6;
        run.beatIdx++;
      }
      for (let l = 0; l < LANES; l++) if (j.holding[l] && Math.random() < dt * 30) stage.sparkle(l);
      const prog = Math.max(0, Math.min(1, t / run.chart.duration));
      $('h-progress').style.width = (prog * 100).toFixed(2) + '%';
      run.shownScore += (j.score - run.shownScore) * Math.min(1, dt * 12);
      $('h-score').textContent = Math.round(run.shownScore).toLocaleString();
      if (duel && t > 0) duel.progress({ s: j.score, c: j.combo, a: Math.round(j.accuracy * 10000) / 10000, f: j.fever ? 1 : 0 });
      if (run.hintUntil && t > run.hintUntil) { $('hint').classList.add('hidden'); run.hintUntil = 0; }
      if (run.failedAt != null && t > run.failedAt + 1.6) finish();
      else if (t > run.last + 1.6 || t > run.chart.duration - 0.2) finish();
    }
    stage.fever += ((j.fever ? 1 : 0) - stage.fever) * Math.min(1, dt * 3);
    notes = j.notes;
  } else {
    t = previewTime();
    if (preview) {
      const c = preview.chart;
      const ph = (t - c.offset - preview.lag) / c.period;
      const k = Math.floor(ph);
      if (k !== stage._lastBeatK) { stage._lastBeatK = k; stage.beat = (k - c.downbeat) % 4 === 0 ? 1 : 0.55; }
    }
  }
  stage.camBlend += ((screen === 'play' || screen === 'paused' || screen === 'results' ? 1 : 0) - stage.camBlend) * Math.min(1, dt * 2.4);
  audio.spectrum(spec);
  stage.update(dt, t, notes, spec);
  post.bloom.intensity = 1.45 + stage.beat * 0.35 + stage.fever * 0.5;
  post.setChroma(stage.fever * (1.2 + stage.beat * 2.2) + stage.shake * 2);
  post.focus(8, 0.9); post.render(dt);
}

function autoplay(t) {
  const j = run.judge;
  for (let l = 0; l < LANES; l++) {
    const list = j.byLane[l];
    const k = j.cursor[l];
    const n = list[k];
    if (n && !n.head && t >= n.t) {
      j.press(l, n.t);
      stage.lanePress[l] = 1;
      run.autoHeld.set(l, n.len > 0 ? n.t + n.len : n.t + 0.06);
    }
    const until = run.autoHeld.get(l);
    if (until != null && t >= until) { stage.lanePress[l] = 0; run.autoHeld.delete(l); }
  }
}

// ---------- test hooks ----------
window.pulse = {
  state() {
    const j = run?.judge;
    return {
      screen, song: songs[songIndex]?.id, diff, t: run ? clock.now() : 0,
      score: j?.score ?? 0, combo: j?.combo ?? 0, maxCombo: j?.maxCombo ?? 0, counts: j?.counts, units: j?.units,
      fever: j?.fever ?? false, hp: j?.hp, result: run?.result ?? null, lag: run?.lag ?? null, quality: quality.tier,
    };
  },
  duel: () => duel?.state() ?? null,
  start(id, d = 'normal') { songIndex = songs.findIndex((s) => s.id === id); diff = d; unlock(); return startPlay(); },
  select(i) { selectSong(i); },
  screenName: () => screen,
};

requestAnimationFrame(frame);
boot().catch((e) => { $('loadmsg').textContent = 'Could not load: ' + e.message; console.error(e); });
onlineTip('#title-online');
