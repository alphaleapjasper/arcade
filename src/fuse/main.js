// Fuse: screens (title, setup, battle, pause, results, settings), the match (first to N round
// wins against three bots), input (keys, touch stick, gamepad), sound and test hooks (window.fuse).
// The rules are in rules.js, the bots in ai.js, the 3D view in world.js.
//   ?autoplay        your Fuseling is a bot too, and a match starts at once (tests, previews)
//   ?seed=N          fixed rounds     ?target=N  round wins per match     ?timescale=N  faster sim
//   ?tier=0|1|2      force a graphics tier       ?fps  frame stats overlay
import { setPlaying, settingsRows, toggleSetting, canVibrate, setOrientation } from '../shared/mobile.js';
import '../shared/base.css';
import * as ui from '../shared/ui.js';
import { played } from '../shared/resume.js';
import './fuse.css';
import { audio } from '../shared/audio.js';
import { makeRenderer, makeComposer } from '../shared/post.js';
import { quality } from '../shared/quality.js';
import { shareScore } from '../shared/share.js';
import '../shared/pwa.js';
import { openOnline, mountEmotes } from '../shared/online.js';
import { xpStrip } from '../shared/xpbar.js';
import { coach, say, resetTips, onlineTip } from '../shared/coach.js';
import { Profile } from '../shared/profile.js';           // offline play and updates (built site only)
import { Round, ARENAS, STEP } from './rules.js';
import { Bot, LEVELS } from './ai.js';
import { World } from './world.js';
import { FUSELINGS, ITEM_LOOK, portrait } from './look.js';
import { Save } from './save.js';
import { sfx, vibrate, playMusic, music, countdown, alarm, blip, loadSounds, setPrefs } from './sound.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const AUTO = params.has('autoplay');
const SEED = params.has('seed') ? +params.get('seed') : null;
const TARGET = params.has('target') ? Math.max(1, +params.get('target') | 0) : null;
const TIMESCALE = Math.min(16, Math.max(0.1, +(params.get('timescale') || 1)));   // tests only
let HUMAN = 0;                     // the seat you play (online: the seat the server gave you)
const LEVEL_NAMES = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

ui.configure({ haptics: () => Save.data.settings.vibrate !== false });
setOrientation('portrait');
ui.hydrateIcons();

// ------------------------------------------------------------------ renderer
const canvas = $('#stage');
const renderer = makeRenderer(canvas);
const world = new World(renderer, { tier: quality.tier });
const post = makeComposer(renderer, world.scene, world.camera, {
  bloom: { intensity: 0.45, threshold: 0.92, radius: 0.6 }, vignette: 0.5, noise: 0.03, sun: world.key, contact: { reach: 0.34, thick: 0.4, power: 0.6 }, lens: true,
  ao: { tier: 2, radius: 0.7, intensity: 2.2, falloff: 0.8 }, grade: { saturation: -0.06, contrast: 0.04 },
});

let touch = matchMedia('(pointer: coarse)').matches;
document.body.classList.toggle('touch', touch);
const useDpad = () => (Save.data.settings.controls ?? 'dpad') === 'dpad';
const closeView = () => touch && (Save.data.settings.view ?? 'close') === 'close';
function applyControls() {
  document.body.classList.toggle('use-dpad', useDpad());
  document.body.classList.toggle('close-view', closeView());
}
function resize() {
  const w = innerWidth, h = innerHeight;
  post.setSize(w, h);
  applyControls();
  world.setFollow(closeView());
  world.resize(w, h, touch && (screen === 'hud' || screen === 'paused'));
}
addEventListener('resize', resize);
quality.onChange(() => resize());

// ------------------------------------------------------------------ screens
let screen = 'loading';
const screens = ['title', 'setup', 'hud', 'paused', 'over', 'settings'];
function show(name, { keepHud = false } = {}) {
  for (const s of screens) $('#' + s).classList.toggle('hidden', !(s === name || (keepHud && s === 'hud')));
  $('#back').classList.toggle('hidden', !(name === 'title' || name === 'setup'));
  const wasPlay = screen === 'hud' || screen === 'paused';
  screen = name;
  setPlaying(name === 'hud');
  ui.screenChanged();
  const isPlay = name === 'hud' || name === 'paused';
  if (wasPlay !== isPlay) resize();
}

const toast = (msg) => ui.toast(msg);
// The phone's Back gesture goes up one screen: settings → setup → title; in a match it pauses,
// and on the pause card it resumes.
ui.navigation({
  isRoot: () => screen === 'title' || screen === 'loading',
  back() {
    if (screen === 'settings') $('#close-settings').click();
    else if (screen === 'setup') show('title');
    else if (screen === 'hud') pause();
    else if (screen === 'paused') resume();
    else if (screen === 'over') leave();
  },
});

function pop(text, color = '#ff8a3d') {
  const el = document.createElement('div');
  el.className = 'pop';
  el.textContent = text;
  el.style.setProperty('--c', color);
  $('#pops').appendChild(el);
  setTimeout(() => el.remove(), 1100);
  while ($('#pops').children.length > 3) $('#pops').firstChild.remove();
}

function banner(html, color = '#ff8a3d') {
  const b = $('#banner');
  b.innerHTML = html;
  b.style.setProperty('--c', color);
  b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
}

// ------------------------------------------------------------------ the game state
// phase: 'demo' (bots only, behind the menus), 'count', 'play', 'after' (a round just ended), 'done'
let phase = 'demo';
let round = null, bots = [], match = null, acc = 0, fast = false, afterT = 0;
let lastArena = -1;

function lookOrder() {
  const me = Save.data.look;
  return [me, ...[0, 1, 2, 3].filter((i) => i !== me)];
}

/** What to call player i on cards and pops: "You", their online name, or the Fuseling's name. */
function nameOf(i) {
  if (i === HUMAN) return 'You';
  if (net) return ol.names[i] || FUSELINGS[match.looks[i]].name;
  return FUSELINGS[match.looks[i]].name;
}

function newRound({ demo = false } = {}) {
  const seed = SEED ?? ((Math.random() * 2 ** 31) | 0);
  let arena;
  if (!demo && match.arena >= 0) arena = match.arena;
  else arena = lastArena < 0 ? (seed % 4 + 4) % 4 : (lastArena + 1 + (seed % 3 + 3) % 3) % 4;
  lastArena = arena;
  const looks = demo ? [0, 1, 2, 3] : match.looks;
  const players = looks.map((look, i) => ({ id: i, look, name: !demo && i === HUMAN ? 'You' : FUSELINGS[look].name }));
  round = new Round(players, { seed, arena });
  const level = demo ? 'normal' : match.level;
  bots = round.players.map((p, i) => new Bot(round, i, (!demo && i === HUMAN) ? 'normal' : level, seed + i));
  world.load(round, demo ? -1 : HUMAN);
  acc = 0;
  fast = false;
  $('#skip').classList.add('hidden');
}

function startDemo() {
  phase = 'demo';
  world.mode = 'show';
  newRound({ demo: true });
}

function startMatch() {
  if (!AUTO) audio.unlock();
  const d = Save.data;
  match = {
    level: d.level, arena: d.arena, target: TARGET ?? d.target, looks: lookOrder(),
    wins: [0, 0, 0, 0], kos: [0, 0, 0, 0], items: 0, rounds: 0, draws: 0, startArena: null,
  };
  played('fuse', `${LEVEL_NAMES[match.level]} bots · ${match.arena >= 0 ? ARENAS[match.arena].name : 'Mixed arenas'}`);
  show('hud');
  startRound();
}

function startRound() {
  newRound();
  match.rounds++;
  match.startArena ??= round.arena.name;
  world.mode = 'play';
  phase = 'count';
  renderCards();
  renderMe();
  banner(`Round ${match.rounds}<small>${round.arena.name}</small>`, '#29e7ff');
  const words = ['3', '2', '1', 'GO!'];
  const go = (i) => {
    $('#count').innerHTML = `<b>${words[i]}</b>`;
    if (i === 3) {
      phase = 'play';
      setTimeout(() => { if ($('#count').textContent === 'GO!') $('#count').innerHTML = ''; }, 600);
    }
  };
  if (AUTO && TIMESCALE > 1) { go(3); return; }
  const begin = () => setTimeout(() => countdown(go), 700);
  if (net || match.rounds > 1) { begin(); return; }
  coach('fuse', [
    { el: ['#dpad', '#stick'], title: 'Moving', text: say('Move with this pad. Hold a direction and you turn at the next gap.', 'Move with the arrow keys or WASD (or a gamepad).') },
    { el: '#bomb', text: say('Drop a bomb. It blasts in a cross after a few seconds: crates break, rivals in the blast are out, and so are you.', 'Drop a bomb with Space. It blasts in a cross after a few seconds: crates break, rivals in the blast are out, and so are you.') },
    { title: 'Winning', text: 'Crates hide power-ups: more bombs, a bigger blast, speed, kick and a shield. Be the last one standing to win the round.' },
  ]).then(begin);
}

function endRound(winner) {
  phase = 'after';
  afterT = 2.8 / (AUTO ? TIMESCALE : 1);
  fast = false;
  $('#skip').classList.add('hidden');
  round.players.forEach((p, i) => { match.kos[i] += p.kills; });
  if (winner >= 0) match.wins[winner]++; else match.draws++;
  // The round that takes the match decides it: count it now, not after the 2.8 s round banner,
  // so pausing then Quit or Restart, or closing the page, can't lose a finished match.
  if (Math.max(...match.wins) >= match.target) countMatch();
  if (net) net.send({ t: 'end', r: ol.r, w: winner });
  renderCards();
  const lk = winner >= 0 ? FUSELINGS[match.looks[winner]] : null;
  if (winner === HUMAN) { banner('You win the round!', lk.color); sfx('win', { volume: 0.8 }); music.duck(2.5, 0.35); }
  else if (winner >= 0) banner(`${nameOf(winner)} wins the round`, lk.color);
  else banner('Draw!<small>Nobody scores</small>', '#b9addb');
}

/** Save the match result once. Returns what Save.finishMatch returned. */
function countMatch() {
  if (match.counted) return match.counted;
  const w = match.wins;
  const won = w.indexOf(Math.max(...w)) === HUMAN;
  if (net) { const p = Profile.addOnline('fuse', won); match.counted = { won, streak: 0, xp: p.xp, levelUp: p.levelUp, award: p }; return match.counted; }
  match.counted = Save.finishMatch({ won, rounds: w[HUMAN], kos: match.kos[HUMAN], level: match.level });
  match.counted.award = AUTO ? null : Profile.award('fuse', won ? 30 : 15, { matches: 1, wins: won ? 1 : 0, kos: match.kos[HUMAN] });
  return match.counted;
}

let lastResult = null;
function endMatch() {
  phase = 'done';
  const w = match.wins;
  const top = Math.max(...w);
  const champ = w.indexOf(top);
  const won = champ === HUMAN;
  const res = countMatch();
  lastResult = { won, champ, wins: [...w], kos: [...match.kos], level: match.level, arena: match.arena >= 0 ? ARENAS[match.arena].name : 'mixed arenas', looks: match.looks, items: match.items, rounds: match.rounds, streak: res.streak };
  window.fuseLast = lastResult;
  const t = $('#o-title');
  t.textContent = won ? 'VICTORY' : 'DEFEAT';
  t.className = 'result ' + (won ? 'win' : 'lose');
  $('#o-sub').textContent = net
    ? (won ? `You won online, ${w[HUMAN]}–${Math.max(...w.filter((_, i) => i !== HUMAN))}` : `${nameOf(champ)} took the match`)
    : won
    ? `You beat three ${LEVEL_NAMES[match.level].toLowerCase()} bots, ${w[HUMAN]}–${Math.max(...w.filter((_, i) => i !== HUMAN))}`
    : `${FUSELINGS[match.looks[champ]].name} took the match`;
  // the champion's victory face, and yours if you lost
  const you = FUSELINGS[match.looks[HUMAN]], top1 = FUSELINGS[match.looks[champ]];
  $('#o-hero').innerHTML = `<img class="o-champ" src="${portrait(top1, 'win')}" alt="${top1.name} celebrates" style="--c:${top1.color}">`
    + (won ? '' : `<img class="o-you" src="${portrait(you, 'lose')}" alt="${you.name}, defeated" style="--c:${you.color}">`);
  const best = $('#o-best');
  best.textContent = res.streak > 1 && won ? `${res.streak} WINS IN A ROW` : 'MATCH WON';
  const order = [0, 1, 2, 3].sort((a, b) => w[b] - w[a] || match.kos[b] - match.kos[a]);
  $('#o-podium').innerHTML = order.map((i) => {
    const lk = FUSELINGS[match.looks[i]];
    return `<div class="${i === champ ? 'first' : ''}"><span class="dot" style="--c:${lk.color}"></span>${nameOf(i)} <b>${w[i]}</b></div>`;
  }).join('');
  $('#o-stats').innerHTML = [
    [w[HUMAN], 'rounds won'], [match.kos[HUMAN], 'knock-outs'], [match.items, 'power-ups'],
    ...(net ? [[match.rounds, 'rounds played'], [Profile.level(), 'arcade level'], [Profile.data.online.wins, 'online wins']]
      : [[match.rounds, 'rounds played'], [res.streak, 'win streak'], [Save.data.wins, 'matches won']]),
  ].map(([v, l], i) => `<div><b data-v="${v}">${i < 3 ? 0 : v}</b><span>${l}</span></div>`).join('');
  if (won) { sfx('win', { volume: 1 }); vibrate([30, 40, 30, 40, 80]); }
  $('#o-again').innerHTML = '';
  $('#o-again').textContent = 'Rematch';
  $('#o-again').disabled = false;
  $('#o-setup').lastChild.textContent = net ? 'Leave' : 'Change setup';
  ui.hydrateIcons($('#over'));
  setTimeout(() => {
    show('over');
    xpStrip($('#over .over-card'), res.award, $('#o-again'));
    ui.reward({
      pops: $('#o-podium').children,
      counts: [...$('#o-stats').querySelectorAll('b')].slice(0, 3).map((b) => [b, +b.dataset.v]),
      best: won ? best : null, win: won, colors: ['#ffd23d', '#ff5e3a', '#ff3df2', '#29e7ff', '#ffffff'],
      after: [$('#o-again'), $('#o-setup').parentElement],
    });
  }, 300);
}

// ------------------------------------------------------------------ HUD
function renderCards() {
  if (!match || !round) return;
  const card = (i) => {
    const p = round.players[i], lk = FUSELINGS[match.looks[i]];
    const stars = Array.from({ length: match.target }, (_, k) => `<i class="${k < match.wins[i] ? 'on' : ''}"></i>`).join('');
    return `<div class="card${i === HUMAN ? ' you' : ''}${p.alive ? '' : ' out'}" style="--c:${lk.color}"><span class="dot" style="--c:${lk.color}"></span><span class="nm">${nameOf(i)}${net && !ol.on[i] && !ol.botSeats.has(i) ? ' 📶' : ''}</span><span class="stars">${stars}</span></div>`;
  };
  $('#cards-l').innerHTML = card(0) + card(3);
  $('#cards-r').innerHTML = card(2) + card(1);
}

function renderMe() {
  if (!match || !round) { $('#me').innerHTML = ''; return; }
  const p = round.players[HUMAN];
  if (!p.alive) { $('#me').innerHTML = ''; return; }
  $('#me').innerHTML = `<span title="Bombs">💣 ${p.bombs}</span><span title="Blast range">🔥 ${p.range}</span><span title="Speed">⚡ ${p.speed}</span>` +
    (p.kick ? '<span title="Kick">👟</span>' : '') + (p.shield ? '<span title="Shield">🛡️</span>' : '');
  const mine = round.bombs.filter((b) => b.owner === HUMAN).length;
  $('#bomb').classList.toggle('empty', mine >= p.bombs);
}

let clockShown = '';
function renderClock() {
  if (!round) return;
  const left = round.suddenAt - round.time;
  let txt, label, hot = false;
  if (left > 0) {
    const s = Math.ceil(left);
    txt = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    label = 'until walls close';
    hot = left < 10;
  } else { txt = '0:00'; label = 'sudden death!'; hot = true; }
  if (txt + label === clockShown) return;
  clockShown = txt + label;
  $('#clock').textContent = txt;
  $('#clock-label').textContent = label;
  $('.clock').classList.toggle('hot', hot);
}

// ------------------------------------------------------------------ events -> sound and HUD
function onEvents(evs) {
  const watching = phase !== 'demo' && !ol.quiet;
  let cards = false, me = false;
  for (const e of evs) {
    switch (e.type) {
      case 'place': if (watching) sfx('place', { volume: e.bomb.owner === HUMAN ? 0.7 : 0.35 }); me = true; break;
      case 'explode':
        if (watching) { sfx('boom', { volume: 0.8, rate: 0.92 + Math.random() * 0.16 }); vibrate(18); post.setChroma(3); }
        me = true;
        break;
      case 'crate': if (watching) sfx('crate', { volume: 0.45, rate: 0.9 + Math.random() * 0.2 }); break;
      case 'kick': if (watching) blip(700, 0.18); break;
      case 'pickup':
        if (!watching) break;
        if (e.player === HUMAN) {
          sfx('pickup', { volume: 0.8 });
          pop(ITEM_LOOK[e.item].label, ITEM_LOOK[e.item].color);
          match.items++;
          me = true;
        } else sfx('pickup', { volume: 0.25, rate: 1.1 });
        break;
      case 'shield':
        if (!watching) break;
        blip(1200, 0.3);
        if (e.player === HUMAN) { pop('Shield saved you!', '#29e7ff'); vibrate(40); me = true; }
        break;
      case 'death': {
        cards = true;
        if (!watching) break;
        sfx('ko', { volume: e.player === HUMAN ? 1 : 0.7 });
        post.setChroma(e.player === HUMAN ? 9 : 5);
        const name = nameOf(e.player);
        if (e.player === HUMAN) {
          pop(e.how === 'crushed' ? 'Crushed!' : 'Knocked out!', '#ff4d6d');
          vibrate([60, 40, 90]);
          document.body.classList.remove('hurt'); void document.body.offsetWidth; document.body.classList.add('hurt');
          if (round.alive().length > 1 && !net) $('#skip').classList.remove('hidden');
        } else if (e.by === HUMAN) { pop(`You knocked out ${name}!`, '#ffd23d'); vibrate(30); }
        else pop(`${name} is out`, FUSELINGS[match.looks[e.player]].color);
        break;
      }
      case 'sudden':
        if (!watching) break;
        alarm();
        banner('SUDDEN DEATH<small>The walls are closing in</small>', '#ff2a4a');
        break;
      case 'end':
        if (phase === 'demo') { afterT = 2.5; phase = 'demo-after'; }
        else endRound(e.winner);
        break;
    }
  }
  if (watching && cards) renderCards();
  if (watching && me) renderMe();
}

function stepOnce() {
  const inputs = round.players.map((p, i) => (phase !== 'demo' && phase !== 'demo-after' && i === HUMAN && !AUTO ? humanInput() : bots[i].input()));
  const evs = round.step(inputs);
  world.events(evs);
  onEvents(evs);
}

// ------------------------------------------------------------------ online (lockstep)
// The room's clock says "simulate up to tick N; here are everyone's inputs". Every client runs the
// same Round with the same inputs, so all screens agree. Seats are you, other players (inputs from
// the network) or bots (the same seeded Bot on every client). See server/src/room.js.
let net = null, emotes = null, netBadge = null;
const ol = {
  r: 0, sim: 0, confirmed: -1, acc: 0, buf: new Map(), dir: [0, 0, 0, 0], bomb: [false, false, false, false],
  botSeats: new Set(), on: [true, true, true, true], names: [], sentDir: 0, quiet: false, desyncs: 0,
};
const DEC = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]];
const encode = ({ dx, dy, bomb }) => (dx < 0 ? 1 : dx > 0 ? 2 : dy < 0 ? 3 : dy > 0 ? 4 : 0) + (bomb ? 8 : 0);

function startOnline(conn, first) {
  net = conn;
  HUMAN = conn.seat;
  audio.unlock(); setPrefs(Save.data.settings); playMusic();
  conn.on('round', onNetRound);
  conn.on('tk', (m) => {
    if (m.r !== ol.r) return;
    for (const e of m.i) queueNet(e);
    ol.confirmed = Math.max(ol.confirmed, m.n);
  });
  conn.on('players', (m) => { m.players.forEach((p, i) => { ol.on[i] = p.on || p.bot; ol.names[i] = p.name; }); renderCards(); });
  conn.on('desync', () => { ol.desyncs++; console.warn('fuse online: desync'); });
  conn.on('state', (st) => {
    if (st === 'closed' && net === conn) { toast('Lost the connection to the match'); netBadge?.classList.add('lost'); }
    if (netBadge) { netBadge.classList.toggle('lost', st === 'lost' || st === 'closed'); if (st === 'lost') netBadge.textContent = 'Reconnecting…'; }
  });
  emotes = mountEmotes(conn, $('#hud'), (seat) => (seat === HUMAN ? 'You' : ol.names[seat] || 'Player'));
  netBadge = document.createElement('div');
  netBadge.className = 'net-badge';
  $('#hud').appendChild(netBadge);
  played('fuse', 'Online match');
  show('hud');
  onNetRound(first);
}

function endOnline() {
  if (!net) return;
  net.leave();
  net = null;
  emotes?.destroy(); emotes = null;
  netBadge?.remove(); netBadge = null;
  HUMAN = 0;
}

function queueNet([tick, seat, k]) {
  let list = ol.buf.get(tick);
  if (!list) ol.buf.set(tick, (list = []));
  list.push([seat, k]);
}

function onNetRound(m) {
  if (m.r === 1 || !match || !match.online) {
    match = {
      online: true, level: 'normal', arena: -1, target: net.info?.target ?? 3, looks: m.players.map((p) => p.look),
      wins: m.players.map(() => 0), kos: m.players.map(() => 0), items: 0, rounds: 0, draws: 0, startArena: null,
    };
  }
  match.wins = [...m.wins];
  match.looks = m.players.map((p) => p.look);
  match.rounds = m.r;
  ol.names = m.players.map((p) => p.name);
  ol.on = m.players.map((p) => p.on || p.bot);
  Object.assign(ol, { r: m.r, sim: 0, confirmed: -1, acc: 0, sentDir: 0, dir: [0, 0, 0, 0], bomb: [false, false, false, false], botSeats: new Set(m.bots) });
  ol.buf.clear();
  const players = m.players.map((p, i) => ({ id: i, look: p.look, name: nameOf(i) }));
  round = new Round(players, { seed: m.seed, arena: m.seed % ARENAS.length });
  bots = [];
  for (const i of ol.botSeats) bots[i] = new Bot(round, i, 'normal', m.seed + i);
  world.load(round, HUMAN);
  world.mode = 'play';
  acc = 0;
  fast = false;
  $('#skip').classList.add('hidden');
  if (screen !== 'hud' && screen !== 'paused') show('hud');
  renderCards();
  renderMe();
  if (m.log) { for (const e of m.log) queueNet(e); ol.confirmed = m.n; }
  if (m.in > 0) {
    phase = 'count';
    banner(`Round ${m.r}<small>${round.arena.name}</small>`, '#29e7ff');
    const words = ['3', '2', '1', 'GO!'];
    const go = (i) => {
      $('#count').innerHTML = `<b>${words[i]}</b>`;
      if (i === 3) { phase = 'play'; setTimeout(() => { if ($('#count').textContent === 'GO!') $('#count').innerHTML = ''; }, 600); }
    };
    setTimeout(() => countdown(go), Math.max(0, m.in - 1910));
  } else { phase = 'play'; $('#count').innerHTML = ''; }
}

/** One lockstep tick: apply the inputs stamped for it, then step the shared simulation. */
function stepOnline() {
  const list = ol.buf.get(ol.sim);
  if (list) {
    for (const [seat, k] of list) {
      if (k === 'bot') {
        if (!ol.botSeats.has(seat)) { ol.botSeats.add(seat); bots[seat] = new Bot(round, seat, 'normal', round.seed + seat); }
      } else if (Number.isInteger(k)) { ol.dir[seat] = k & 7; if (k & 8) ol.bomb[seat] = true; }
    }
    ol.buf.delete(ol.sim);
  }
  const inputs = round.players.map((p, i) => {
    if (ol.botSeats.has(i)) return bots[i].input();
    const d = DEC[ol.dir[i]] || DEC[0];
    return { dx: d[0], dy: d[1], bomb: ol.bomb[i] };
  });
  ol.bomb.fill(false);
  const evs = round.step(inputs);
  ol.sim++;
  world.events(evs);
  onEvents(evs);
  if (ol.sim % 60 === 0) net.send({ t: 'h', r: ol.r, n: ol.sim, h: hashRound() });
}

/** Send your input when it changes (direction) or when you drop a bomb. */
function sendInput() {
  if (!round || ol.botSeats.has(HUMAN) || !round.players[HUMAN].alive || round.over) return;
  const k = encode(humanInput());
  if ((k & 7) !== ol.sentDir || k & 8) { ol.sentDir = k & 7; net.send({ t: 'in', r: ol.r, k }); }
}

/** Run the ticks the server has confirmed, at real-time pace; catch up quickly when behind. */
function runOnline(dt) {
  if (!round || round.over) return;
  if (phase === 'play' || phase === 'count') sendInput();
  const ready = ol.confirmed + 1 - ol.sim;
  if (ready <= 0) { ol.acc = Math.min(ol.acc + dt, STEP * 2); return; }
  ol.acc += dt;
  let want = Math.floor(ol.acc / STEP);
  if (ready > 90) want = ready;                     // back from the background: catch up at once
  else if (ready > 6) want += Math.ceil((ready - 6) / 3);
  const n = Math.min(ready, want, 6000);
  ol.acc = Math.max(0, Math.min(ol.acc - n * STEP, STEP * 2));
  ol.quiet = n > 90;
  for (let i = 0; i < n && !round.over; i++) stepOnline();
  ol.quiet = false;
  if (netBadge) {
    const ms = Math.round(net.rtt);
    netBadge.textContent = `${ms} ms`;
    netBadge.classList.toggle('bad', ms > 180);
    netBadge.classList.toggle('hidden', ms < 150);   // only worth showing when the connection is slow
  }
}

/** A cheap fingerprint of the round, compared between players to catch any drift. */
function hashRound() {
  let h = 2166136261;
  const mix = (v) => { h = Math.imul(h ^ (v | 0), 16777619); };
  for (const p of round.players) { mix(Math.round(p.x * 1000)); mix(Math.round(p.y * 1000)); mix(p.alive ? 1 : 0); mix(p.bombs); mix(p.range); mix(p.speed); }
  for (const b of round.bombs) { mix(b.cx); mix(b.cy); mix(Math.round(b.t * 1000)); }
  for (let k = 0; k < round.grid.length; k++) mix(round.grid[k]);
  return h >>> 0;
}

// ------------------------------------------------------------------ input
const held = [];                   // direction keys, most recent last
let bombQueued = false;
const KEYDIR = { arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0], arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1] };

function queueBomb() {
  if (phase !== 'play') return;
  bombQueued = true;
  vibrate(8);
  const b = $('#bomb');
  b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit');
  setTimeout(() => b.classList.remove('hit'), 120);
}

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (KEYDIR[k] || k === ' ') e.preventDefault();
  if (e.repeat) return;
  if (KEYDIR[k]) { const i = held.indexOf(k); if (i >= 0) held.splice(i, 1); held.push(k); }
  if (screen === 'hud' && (k === ' ' || k === 'x' || k === 'enter' || k === 'e')) queueBomb();
  if (k === 'escape' || k === 'p') { if (screen === 'hud') pause(); else if (screen === 'paused') resume(); }
  if (k === 'enter' && screen === 'setup') startMatch();
  if (k === 'enter' && screen === 'over' && !net) startMatch();
});
addEventListener('keyup', (e) => { const i = held.indexOf(e.key.toLowerCase()); if (i >= 0) held.splice(i, 1); });
addEventListener('blur', () => { held.length = 0; });

// touch stick: appears where the thumb lands (anywhere but the bomb button)
let stick = null;
const STICK_R = 44;
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || screen !== 'hud') return;
  if (!touch) { touch = true; document.body.classList.add('touch'); resize(); }
  if (stick || useDpad()) return;
  canvas.setPointerCapture(e.pointerId);
  stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 };
  const el = $('#stick');
  el.style.left = `${e.clientX}px`; el.style.top = `${e.clientY}px`;
  el.classList.add('on');
  $('#knob').style.transform = '';
});
canvas.addEventListener('pointermove', (e) => {
  if (!stick || e.pointerId !== stick.id) return;
  let dx = e.clientX - stick.x0, dy = e.clientY - stick.y0;
  const len = Math.hypot(dx, dy);
  // a far drag pulls the stick along, so the thumb never runs out of room
  if (len > STICK_R * 1.6) {
    const k = (len - STICK_R * 1.6) / len;
    stick.x0 += dx * k; stick.y0 += dy * k;
    dx = e.clientX - stick.x0; dy = e.clientY - stick.y0;
    const el = $('#stick');
    el.style.left = `${stick.x0}px`; el.style.top = `${stick.y0}px`;
  }
  const l2 = Math.hypot(dx, dy);
  stick.dx = l2 > 12 ? dx / Math.max(l2, STICK_R) : 0;
  stick.dy = l2 > 12 ? dy / Math.max(l2, STICK_R) : 0;
  const s = Math.min(1, l2 / STICK_R);
  $('#knob').style.transform = `translate(${(dx / (l2 || 1)) * s * STICK_R}px, ${(dy / (l2 || 1)) * s * STICK_R}px)`;
});
const endStick = (e) => {
  if (!stick || e.pointerId !== stick.id) return;
  stick = null;
  $('#stick').classList.remove('on');
};
canvas.addEventListener('pointerup', endStick);
canvas.addEventListener('pointercancel', endStick);
$('#bomb').addEventListener('pointerdown', (e) => { e.preventDefault(); queueBomb(); });

// D-pad: fixed under the board; the direction is the arm under the thumb (slide round without lifting)
let dpad = null;
const dpadEl = $('#dpad');
function dpadAim(e) {
  const r = dpadEl.getBoundingClientRect();
  const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const dead = r.width * 0.09;
  let main = null, alt = null;
  if (Math.hypot(dx, dy) > dead) {
    if (Math.abs(dx) >= Math.abs(dy)) { main = [Math.sign(dx), 0]; if (Math.abs(dy) > Math.abs(dx) * 0.5) alt = [0, Math.sign(dy)]; }
    else { main = [0, Math.sign(dy)]; if (Math.abs(dx) > Math.abs(dy) * 0.5) alt = [Math.sign(dx), 0]; }
  }
  const name = main ? (main[0] > 0 ? 'right' : main[0] < 0 ? 'left' : main[1] > 0 ? 'down' : 'up') : '';
  if (name !== dpad.name) {
    dpadEl.dataset.dir = name;
    if (name) vibrate(6);
  }
  Object.assign(dpad, { main, alt, name });
}
dpadEl.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (screen !== 'hud' || dpad) return;
  if (!touch) { touch = true; document.body.classList.add('touch'); resize(); }
  dpadEl.setPointerCapture(e.pointerId);
  dpad = { id: e.pointerId, main: null, alt: null, name: '' };
  dpadAim(e);
});
dpadEl.addEventListener('pointermove', (e) => { if (dpad && e.pointerId === dpad.id) dpadAim(e); });
const endDpad = (e) => {
  if (!dpad || e.pointerId !== dpad.id) return;
  dpad = null;
  dpadEl.dataset.dir = '';
};
dpadEl.addEventListener('pointerup', endDpad);
dpadEl.addEventListener('pointercancel', endDpad);
dpadEl.addEventListener('contextmenu', (e) => e.preventDefault());

// gamepad
let padBomb = false, padPause = false;
function readPad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const g of pads) {
    if (!g) continue;
    const b = (i) => !!(g.buttons[i] && g.buttons[i].pressed);
    let ax = g.axes[0] || 0, ay = g.axes[1] || 0;
    if (Math.hypot(ax, ay) < 0.3) { ax = 0; ay = 0; }
    if (b(14)) ax = -1; if (b(15)) ax = 1; if (b(12)) ay = -1; if (b(13)) ay = 1;
    const bomb = b(0) || b(2);
    if (bomb && !padBomb) { if (screen === 'hud') queueBomb(); else if (screen === 'setup' || (screen === 'over' && !net)) startMatch(); }
    padBomb = bomb;
    if (b(9) && !padPause) { if (screen === 'hud') pause(); else if (screen === 'paused') resume(); }
    padPause = b(9);
    if (ax || ay) return [ax, ay];
  }
  return null;
}

/** Pick the move: the main direction, or the other one if the main way is shut and the other is open. */
let lastDir = null, pendTurn = null;
const TURN_MS = 120;
function humanInput() {
  const p = round.players[HUMAN];
  let main = null, alt = null;
  const pad = readPad();
  const steer = !!(dpad && dpad.main) || !!(stick && (stick.dx || stick.dy));
  if (dpad && dpad.main) { main = dpad.main; alt = dpad.alt; }
  else if (stick && (stick.dx || stick.dy)) {
    const { dx, dy } = stick;
    if (Math.abs(dx) >= Math.abs(dy)) { main = [Math.sign(dx), 0]; if (Math.abs(dy) > 0.35) alt = [0, Math.sign(dy)]; }
    else { main = [0, Math.sign(dy)]; if (Math.abs(dx) > 0.35) alt = [Math.sign(dx), 0]; }
  } else if (held.length) {
    main = KEYDIR[held[held.length - 1]];
    const other = held.slice(0, -1).reverse().map((k) => KEYDIR[k]).find((d) => d[0] !== main[0] && d[1] !== main[1] && (d[0] === 0) !== (main[0] === 0));
    if (other) alt = other;
  } else if (pad) {
    const [dx, dy] = pad;
    if (Math.abs(dx) >= Math.abs(dy)) { main = [Math.sign(dx), 0]; if (Math.abs(dy) > 0.35) alt = [0, Math.sign(dy)]; }
    else { main = [0, Math.sign(dy)]; if (Math.abs(dx) > 0.35) alt = [Math.sign(dx), 0]; }
  }
  // a turn tapped a moment before the gap still counts: a released turn is kept for TURN_MS
  const now = performance.now();
  const across = (a, b) => a && b && (a[0] === 0) !== (b[0] === 0);
  let buffered = false;
  if (main) pendTurn = across(main, lastDir) ? { d: main, t: now } : null;
  else if (pendTurn && now - pendTurn.t < TURN_MS && across(pendTurn.d, lastDir)) { main = pendTurn.d; buffered = true; }
  else pendTurn = null;
  let dir = main || [0, 0];
  const cx = Math.round(p.x), cy = Math.round(p.y);
  const shut = (d) => round.blocked(cx + d[0], cy + d[1], p);
  if (main && alt && shut(main) && !shut(alt)) dir = alt;
  // turn buffer: asked to turn where there is no gap yet, keep going the way we were and
  // take the turn at the next opening
  else if ((steer || buffered || held.length) && main && shut(main) && lastDir && across(main, lastDir) && !shut(lastDir)) dir = lastDir;
  if (buffered && dir === main) pendTurn = null;
  if (dir[0] || dir[1]) lastDir = dir; else if (!main) lastDir = null;
  const bomb = bombQueued;
  bombQueued = false;
  return { dx: dir[0], dy: dir[1], bomb };
}

// ------------------------------------------------------------------ pause
function pause() {
  if (screen !== 'hud' || phase === 'done') return;
  $('#restart').classList.toggle('hidden', !!net);
  $('#quit').lastChild.textContent = net ? 'Leave online match' : 'Leave match';
  show('paused', { keepHud: true });
}
function resume() {
  if (screen !== 'paused') return;
  show('hud');
  last = performance.now();
}
function leave() {
  endOnline();
  match = null;
  show('setup');
  renderSetup();
  startDemo();
}

// ------------------------------------------------------------------ setup
function chips(el, items, cur, attr) {
  $(el).innerHTML = items.map((it) => `<button class="chip g-chip" role="radio" aria-checked="${it.v === cur}" data-${attr}="${it.v}" ${it.c ? ` style="--c:${it.c}"` : ''}>${it.html}</button>`).join('');
}
function renderSetup() {
  const d = Save.data;
  chips('#looks', FUSELINGS.map((f, i) => ({ v: i, c: f.color, html: `<img src="${portrait(f, 'win')}" alt="" width="128" height="128" decoding="async"><b>${f.name}</b><small>${f.trait}</small>` })), d.look, 'look');
  chips('#levels', Object.keys(LEVELS).map((k) => ({ v: k, html: `${LEVEL_NAMES[k]}${d.beat[k] ? `<small>${d.beat[k]} won</small>` : ''}` })), d.level, 'level');
  chips('#arenas', [{ v: -1, html: 'Mixed' }, ...ARENAS.map((a, i) => ({ v: i, html: a.name }))], d.arena, 'arena');
  chips('#targets', [1, 3, 5].map((n) => ({ v: n, html: n === 1 ? '1 win' : `First to ${n}` })), d.target, 'target');
  $('#record').innerHTML = d.matches ? `Matches won <b>${d.wins}</b> of ${d.matches} · KOs <b>${d.kos}</b>` : 'Outlast 3 bots to win';
}
$('#setup .panel').addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  const d = Save.data;
  if (b.dataset.look != null) d.look = +b.dataset.look;
  if (b.dataset.level != null) d.level = b.dataset.level;
  if (b.dataset.arena != null) d.arena = +b.dataset.arena;
  if (b.dataset.target != null) d.target = +b.dataset.target;
  Save.write();
  blip(1100, 0.15);
  renderSetup();
});

// ------------------------------------------------------------------ settings
function renderSettings() {
  const s = Save.data.settings;
  ui.settingsList($('#set-list'), [
    { head: 'Sound' },
    { k: 'sound', label: 'Sound effects', on: !!s.sound },
    { k: 'music', label: 'Music', on: !!s.music },
    canVibrate && { k: 'vibrate', label: 'Vibration', on: !!s.vibrate },
    { head: 'Controls' },
    touch && { k: 'controls', label: 'Move with', value: (s.controls ?? 'dpad') === 'dpad' ? 'D-pad' : 'Floating stick' },
    touch && { k: 'view', label: 'View', value: (s.view ?? 'close') === 'close' ? 'Close-up' : 'Whole board' },
    { k: 'lefty', label: 'Bomb button', value: s.lefty ? 'Left' : 'Right' },
    { head: 'Device' },
    ...settingsRows().map(([k, label, on]) => ({ k, label, on })),
    { k: 'quality', label: 'Graphics', value: quality.mode[0].toUpperCase() + quality.mode.slice(1) },
    { k: 'tips', label: 'Show tips again', value: 'Reset' },
    { k: 'reset', label: 'Reset stats', danger: true },
  ]);
}
$('#set-list').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const k = b.dataset.k, s = Save.data.settings;
  if (toggleSetting(k)) { renderSettings(); return; }
  if (k === 'quality') { const o = ['auto', 'high', 'low']; quality.setMode(o[(o.indexOf(quality.mode) + 1) % 3]); }
  else if (k === 'controls') s.controls = (s.controls ?? 'dpad') === 'dpad' ? 'stick' : 'dpad';
  else if (k === 'view') s.view = (s.view ?? 'close') === 'close' ? 'whole' : 'close';
  else if (k === 'tips') { resetTips('fuse'); ui.toast('Tips will show in your next match'); }
  else if (k === 'reset') {
    ui.confirmBox('Reset your matches, wins and knock-outs?', { yes: 'Reset' }).then((ok) => { if (ok) { Save.reset(); toast('Stats reset'); renderSettings(); } });
    return;
  }
  else s[k] = !s[k];
  Save.write();
  setPrefs(s);
  document.body.classList.toggle('lefty', !!s.lefty);
  resize();
  renderSettings();
});
$('#open-settings').addEventListener('click', () => { renderSettings(); show('settings'); });
$('#close-settings').addEventListener('click', () => { if (screen !== 'settings') return; renderSetup(); show('setup'); });
ui.sheet($('#settings'), () => $('#close-settings').click());

// ------------------------------------------------------------------ buttons
$('#start').addEventListener('click', () => { audio.unlock(); setPrefs(Save.data.settings); playMusic(); renderSetup(); show('setup'); });
$('#play').addEventListener('click', startMatch);
$('#pause').addEventListener('click', pause);
$('#resume').addEventListener('click', resume);
$('#quit').addEventListener('click', leave);
$('#restart').addEventListener('click', () => { if (screen === 'paused') startMatch(); });
$('#skip').addEventListener('click', () => { fast = true; $('#skip').classList.add('hidden'); });
$('#o-again').addEventListener('click', () => {
  if (!net) { startMatch(); return; }
  net.send({ t: 'again' });
  const b = $('#o-again');
  b.disabled = true;
  b.lastChild.textContent = 'Waiting for the others…';
});
$('#online').addEventListener('click', () => goOnline());
$('#title-online').addEventListener('click', () => { setPrefs(Save.data.settings); playMusic(); renderSetup(); show('setup'); goOnline(); });
function goOnline(joinCode) {
  audio.unlock();
  openOnline({
    game: 'fuse', title: 'Fuse', look: Save.data.look, joinCode, colors: FUSELINGS.map((f) => f.color),
    onRoom: (conn, first) => startOnline(conn, first),
    onBots: () => startMatch(),
  });
}
$('#o-setup').addEventListener('click', leave);
$('#o-share').addEventListener('click', () => {
  const r = lastResult;
  if (!r) return;
  const champ = FUSELINGS[r.looks[r.champ]].name;
  shareScore({
    game: 'Fuse', path: 'fuse/', accent: ['#ffd23d', '#ff3df2'],
    big: r.won ? 'VICTORY' : `${r.wins[0]} win${r.wins[0] === 1 ? '' : 's'}`,
    line: r.won ? `Beat 3 ${r.level} bots · ${r.kos[0]} KOs` : `${champ} took it · ${r.kos[0]} KOs`,
    text: r.won
      ? `I won a Fuse bomb battle against three ${r.level} bots with ${r.kos[0]} knock-outs. Free in your browser:`
      : `I fought three ${r.level} bots in Fuse and scored ${r.wins[0]} round win${r.wins[0] === 1 ? '' : 's'}. Free in your browser:`,
    canvas, toast,
  });
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', () => pause());

// ------------------------------------------------------------------ frame
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  if (!quality.pace(now, screen === 'paused' ? 10 : screen === 'hud' ? 0 : quality.menuFps)) return;
  // (bots-only test runs may take bigger steps, so a slow software renderer can still speed them up)
  const dt = Math.min(AUTO && TIMESCALE > 1 ? 0.4 : 0.1, (now - last) / 1000);
  last = now;
  quality.sample();
  if (screen === 'loading') return;
  if (net) {
    // online games never pause: the menu opens over the running match
    runOnline(dt);
    if (phase === 'after') {
      afterT -= dt;
      if (afterT <= 0 && Math.max(...match.wins) >= match.target && phase !== 'done') endMatch();
    }
    world.update(dt);
    if (screen === 'hud' || screen === 'paused') renderClock();
    if ((screen === 'hud' || screen === 'paused') && closeView() && (miniT -= dt) <= 0) { miniT = 0.1; drawMini(); }
    if (post.chromaAmount > 0) { const v = post.chromaAmount * Math.exp(-dt * 5); post.setChroma(v < 0.02 ? 0 : v); }
    post.focus(world.camera.position.distanceTo(world.target), 1.8); post.render(dt);
    return;
  }
  if (screen === 'paused') { post.render(0); return; }

  const sim = phase === 'play' || phase === 'demo' || phase === 'demo-after' || (phase === 'after' && !round.over);
  if (sim && !round.over && !window.fuse.hold) {
    acc += dt * (AUTO ? TIMESCALE : 1) * (fast ? 5 : 1);
    let n = 0;
    while (acc >= STEP && n < 200 && !round.over) { acc -= STEP; stepOnce(); n++; }
    if (n >= 200) acc = 0;
  }
  if (phase === 'after') {
    afterT -= dt;
    if (afterT <= 0) {
      if (Math.max(...match.wins) >= match.target) endMatch();
      else startRound();
    }
  }
  if (phase === 'demo-after') {
    afterT -= dt;
    if (afterT <= 0) startDemo();
  }
  world.update(dt);
  if (screen === 'hud') renderClock();
  // minimap (close-up view): the whole board, about 10 times a second
  if (screen === 'hud' && closeView() && (miniT -= dt) <= 0) { miniT = 0.1; drawMini(); }
  if (post.chromaAmount > 0) { const v = post.chromaAmount * Math.exp(-dt * 5); post.setChroma(v < 0.02 ? 0 : v); }
  post.focus(world.camera.position.distanceTo(world.target), 1.8); post.render(dt);
}

// ------------------------------------------------------------------ minimap
let miniT = 0;
const mini = $('#minimap'), miniCtx = mini.getContext('2d');
function drawMini() {
  const cell = 6, dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(15 * cell * dpr), h = Math.round(13 * cell * dpr);
  if (mini.width !== w) { mini.width = w; mini.height = h; }
  miniCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  world.drawMinimap(miniCtx, cell);
}

// ------------------------------------------------------------------ test hooks
window.fuse = {
  state: () => ({
    screen, phase, time: round ? round.time : 0, alive: round ? round.alive().length : 0, arena: round ? round.arena.id : null,
    wins: match ? [...match.wins] : null, rounds: match ? match.rounds : 0, last: lastResult, bombs: round ? round.bombs.length : 0,
    online: net ? { seat: HUMAN, r: ol.r, sim: ol.sim, confirmed: ol.confirmed, bots: [...ol.botSeats], desyncs: ol.desyncs, hash: round ? hashRound() : 0, rtt: net.rtt } : null,
    me: round && match ? (({ x, y, alive, bombs, range, speed }) => ({ x, y, alive, bombs, range, speed }))(round.players[HUMAN]) : null,
  }),
  start: startMatch, world, get round() { return round; },
  setControls(v) { Save.data.settings.controls = v; resize(); },
  hold: false,                      // tests: freeze the simulation (the view keeps animating)
  press(dir, ms = 300) { const k = { left: 'arrowleft', right: 'arrowright', up: 'arrowup', down: 'arrowdown' }[dir]; held.push(k); setTimeout(() => { const i = held.indexOf(k); if (i >= 0) held.splice(i, 1); }, ms); },
  bomb: queueBomb,
};

// ------------------------------------------------------------------ boot
async function boot() {
  const bar = $('#loadbar');
  bar.style.width = '25%';
  startDemo();
  resize();
  const sounds = loadSounds().catch((err) => console.warn('sounds:', err));
  // Compile every shader (bombs, items, flames included) before the first visible frame.
  world.prewarm();
  await renderer.compileAsync(world.scene, world.camera).catch(() => {});
  world.endPrewarm();
  bar.style.width = '70%';
  await sounds;
  bar.style.width = '100%';
  $('#loader').classList.add('done');
  setPrefs(Save.data.settings);
  document.body.classList.toggle('lefty', !!Save.data.settings.lefty);
  if (!touch) $('#title-help').textContent = 'Arrows or WASD to move · Space to drop a bomb';
  else $('#title-help').textContent = useDpad() ? 'Move with the D-pad · tap BOMB to drop one' : 'Drag anywhere to move · tap BOMB to drop one';
  const roomCode = params.get('room');
  if (AUTO) startMatch();
  else if (roomCode) { renderSetup(); show('setup'); goOnline(roomCode.toUpperCase()); }
  else show('title');
  requestAnimationFrame((t) => { last = t; frame(t); });
}
boot();
onlineTip('#title-online');
