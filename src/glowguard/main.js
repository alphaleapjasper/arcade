// Glowguard, rebuilt: the page. Loads the terrace, runs the rules at 60 Hz, draws the interface.
import { Profile } from '../shared/profile.js';
import { quality } from '../shared/quality.js';
import { showLoadError } from '../shared/loaderror.js';
import { progress } from '../realm/assets.js';
import { Stage } from '../realm/stage.js';
import { bot } from './bot.js';
import { Input } from './input.js';
import { Pace } from './pace.js';
import { FOES, GUARDIANS, GUARDIAN_IDS, Game, HERO, STEP, WAVES } from './rules.js';
import { Save } from './save.js';
import { Theatre } from './scene.js';
import { Sound } from './sound.js';

const $ = (id) => document.getElementById(id), q = new URLSearchParams(location.search);
const auto = q.has('autoplay'), rate = Math.min(20, Math.max(0.1, +q.get('timescale') || 1));
const canvas = $('stage'), sound = new Sound(), input = new Input(canvas), pace = new Pace(STEP);
let stage, theatre, game, screen = 'loading', last = 0, robot = null, choice = 0, tick = 0, result = null, bars = {};

const show = (name) => { screen = name; document.body.dataset.screen = name; input.live = name === 'play'; if (name !== 'play') input.release(); };
const text = (id, v) => { if (bars[id] !== v) { bars[id] = v; $(id).textContent = v; } };
const fill = (id, k) => { const v = Math.max(0, Math.min(1, k)).toFixed(3); if (bars[id] !== v) { bars[id] = v; $(id).style.transform = `scaleX(${v})`; } };
const cls = (id, c, on) => { const k = id + c; if (bars[k] !== on) { bars[k] = on; $(id).classList.toggle(c, on); } };

function begin() {
  game = new Game({ seed: +q.get('seed') || (Date.now() % 1e6) + 1 });
  robot = auto ? bot(+(q.get('skill') || 0.95)) : null;
  theatre.reset(game); theatre.mode = 'play'; theatre.finale = 0; result = null; pace.clear(); tick = 0;
  if (q.has('wave')) { game.wave = Math.min(WAVES.length - 1, +q.get('wave') - 1); game.calm = 3; game.embers = 600; }
  $('says').classList.remove('on'); show('play'); if (!auto && !input.touch) input.grab();
}

function announce(small, big, hold = 2600) { $('says-small').textContent = small; $('says-big').textContent = big; $('says').classList.remove('on'); void $('says').offsetWidth; $('says').classList.add('on'); clearTimeout(announce.t); announce.t = setTimeout(() => $('says').classList.remove('on'), hold); }

function hear(evs) {
  for (const e of evs) {
    if (e.type === 'wave') announce(e.boss ? 'It has come up the road' : `Wave ${e.n} of ${WAVES.length}`, e.name, e.boss ? 3600 : 2600);
    if (e.type === 'clear') announce('The road is quiet', 'Raise your guardians', 2400);
    if (e.type === 'refuse') { const t = { embers: 'Not enough embers', flame: 'The flame is too low', stamina: 'Out of breath', place: 'Stand by a plinth' }[e.why]; if (t) { $('hint').textContent = t; $('hint').classList.remove('flash'); void $('hint').offsetWidth; $('hint').classList.add('flash'); } }
    if (e.type === 'hurt' && Save.data.settings.vibrate) navigator.vibrate?.(e.heavy ? 70 : 35);
    if (e.type === 'won' || e.type === 'lost') setTimeout(finish, e.type === 'won' ? 3600 : 3200);
  }
}

function finish() {
  if (result) return;
  const o = game.over; result = { ...o, ...(auto ? {} : Save.finish(o)) };
  // the same measures the old game reported, so today's challenges count both
  const cleared = o.won ? o.wave : Math.max(0, o.wave - 1);
  if (!auto) Profile.award('guard', cleared * 6 + (o.won ? 40 : 0), { waves: cleared, wins: o.won ? 1 : 0, kills: o.kills });
  const m = Math.floor(o.time / 60), s = String(Math.floor(o.time % 60)).padStart(2, '0');
  $('o-title').textContent = o.won ? 'The lamp still burns' : o.why === 'dark' ? 'The lamp went out' : 'The Warden has fallen';
  $('o-sub').textContent = o.won ? 'The Bell-Bearer is silent. For tonight, the mountain keeps its light.' : o.why === 'dark' ? 'Guardians near the road slow the Hush before it reaches the lamp.' : 'Watch for the pause before a blow, then roll through it or raise your guard.';
  $('o-wave').textContent = `${o.wave} of ${WAVES.length}`; $('o-kills').textContent = o.kills; $('o-parry').textContent = o.parries; $('o-time').textContent = `${m}:${s}`;
  $('o-best').textContent = result.faster ? 'Your fastest win yet' : result.further ? 'Further than ever before' : '';
  show('over');
}

// ------------------------------------------------------------------ locking on
function nearestFoe(from = null, dir = 0) {
  const h = game.hero, C = theatre.cam, list = game.foes.filter((f) => f.state !== 'dead' && f !== from && Math.hypot(f.x - h.x, f.z - h.z) < 19);
  const off = (f) => { let d = (Math.atan2(f.x - h.x, f.z - h.z) - C.yaw) % 6.283; if (d > Math.PI) d -= 6.283; if (d < -Math.PI) d += 6.283; return d; };
  const pool = dir ? list.filter((f) => Math.sign(off(f)) === -dir) : list;
  return pool.sort((a, b) => Math.abs(off(a)) * 5 + Math.hypot(a.x - h.x, a.z - h.z) * 0.35 - Math.abs(off(b)) * 5 - Math.hypot(b.x - h.x, b.z - h.z) * 0.35)[0] || null;
}

function intent(raw) {
  const yaw = theatre.cam.yaw, s = Math.sin(yaw), c = Math.cos(yaw), P = raw.pressed, L = theatre.locked;
  if (P.has('lock')) theatre.locked = L ? null : nearestFoe();
  if (L && (P.has('next') || P.has('prev'))) theatre.locked = nearestFoe(L, P.has('prev') ? -1 : 1) || L;
  if (theatre.locked && (theatre.locked.state === 'dead' || !game.foes.includes(theatre.locked))) theatre.locked = nearestFoe();
  const site = game.hero.plinth, stands = site >= 0 && game.guardians[site];
  if (site >= 0 && !stands && !L) { if (P.has('next')) choice = (choice + 1) % 5; if (P.has('prev')) choice = (choice + 4) % 5; }
  let raise = null;
  for (let i = 1; i <= 5; i++) if (P.has('raise' + i)) { choice = i - 1; raise = GUARDIAN_IDS[choice]; }
  if (P.has('use')) raise = stands ? stands.kind : GUARDIAN_IDS[choice];
  const f = theatre.locked, h = game.hero;
  return { mx: -raw.x * c - raw.y * s, mz: raw.x * s - raw.y * c, sprint: raw.sprint, guard: raw.guard, light: P.has('light'), heavy: P.has('heavy'), dodge: P.has('dodge'), cast: P.has('cast'), drink: P.has('drink'), call: P.has('call'), raise, face: f ? Math.atan2(f.x - h.x, f.z - h.z) : null };
}

// ------------------------------------------------------------------ the interface
function draw() {
  const h = game.hero, L = game.lamp;
  fill('hp', h.hp / HERO.hp); fill('st', h.stamina / HERO.stamina); fill('fl', h.flame / HERO.flame); fill('lampbar', L.hp / L.max);
  cls('vitals', 'low', h.hp < 28); cls('lampbox', 'low', L.hp / L.max < 0.35); cls('flamebar', 'ready', h.flame >= 40);
  text('embers', String(game.embers)); text('flasks', String(h.flasks));
  text('wave', game.phase === 'calm' ? (game.wave ? `Next wave in ${Math.ceil(game.calm)}` : `The first wave in ${Math.ceil(game.calm)}`) : `Wave ${game.wave} of ${WAVES.length}`);
  cls('call', 'on', game.phase === 'calm' && game.wave > 0 && game.calm > 2);
  const boss = game.foes.find((f) => FOES[f.type].boss && f.state !== 'dead'); cls('boss', 'on', !!boss); if (boss) fill('bosshp', boss.hp / boss.max);
  const f = theatre.locked, p = f && theatre.toScreen(f.x, (f.type === 'bellbearer' ? 2.6 : 1.25), f.z); cls('mark', 'on', !!p); if (p) $('mark').style.transform = `translate(${(p[0] * innerWidth).toFixed(1)}px,${(p[1] * innerHeight).toFixed(1)}px)`;
  const site = h.plinth, g = site >= 0 ? game.guardians[site] : null; cls('plinth', 'on', site >= 0 && !h.move && !game.over);
  if (site >= 0) {
    const key = `${site}|${g?.kind}|${g?.level}|${choice}|${GUARDIAN_IDS.map((k) => game.price(site, k) <= game.embers).join()}`;
    if (bars.plinth !== key) {
      bars.plinth = key; const id = g ? g.kind : GUARDIAN_IDS[choice], G = GUARDIANS[id], cost = game.price(site, id);
      $('p-list').innerHTML = g ? '' : GUARDIAN_IDS.map((k, i) => `<button type="button" data-k="${i}" class="${i === choice ? 'sel' : ''} ${game.price(site, k) > game.embers ? 'dear' : ''}"><i>${i + 1}</i><b>${GUARDIANS[k].name}</b><span>${GUARDIANS[k].cost}</span></button>`).join('');
      $('p-name').textContent = g ? `${G.name}, ${['first', 'second', 'third'][g.level]} rank` : G.name; $('p-role').textContent = G.role;
      $('p-act').textContent = g ? (cost === Infinity ? 'At full strength' : `Strengthen for ${cost}`) : `Raise for ${cost}`; $('p-act').disabled = cost > game.embers;
    }
  }
}

function frame(now) {
  const real = Math.min(0.1, last ? (now - last) / 1000 : 0.016); last = now;
  if (screen === 'paused') { stage.render(); return; }
  let dt = Math.min(0.05, real);
  if (theatre.hold > 0) { theatre.hold -= real; dt *= 0.06; }
  if (game.over) dt *= game.over.won ? 0.6 : 0.45;
  const raw = input.read(real);
  if (raw.pressed.has('pause') && screen === 'play') { pause(); return; }
  const want = screen === 'play' ? intent(raw) : {};
  if (screen === 'play' || screen === 'over') {
    pace.run(dt * rate, want, (wish) => {
      game.events.length = 0;
      game.step(robot ? robot(game, tick) : wish); tick++;
      if (game.events.length) { const evs = game.events.slice(); theatre.events(evs); hear(evs); }
    });
    if (robot && game.foes.length) { const f = nearestFoe(); if (f) theatre.locked = f; }
    draw();
  }
  theatre.update(dt * Math.min(rate, 3), raw);
  sound.update(screen === 'play' ? (game.phase === 'wave' ? (game.wave === WAVES.length ? 1 : 0.45 + game.wave * 0.05) : 0.12) : 0.05);
  stage.render();
}

function pause() { if (screen !== 'play') return; show('paused'); sound.hush(true); }
function resume() { show('play'); sound.hush(false); last = 0; if (!input.touch) input.grab(); }

function wire() {
  $('start').onclick = () => { sound.start(); begin(); };
  $('again').onclick = begin; $('p-resume').onclick = resume; $('p-again').onclick = () => { sound.hush(false); begin(); };
  for (const id of ['p-quit', 'o-quit']) $(id).onclick = () => { sound.hush(false); game = new Game({ seed: 3 }); theatre.reset(game); theatre.mode = 'title'; show('title'); };
  $('pause').onclick = pause;
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && screen === 'play' && !auto && !input.touch) pause(); });
  addEventListener('keydown', (e) => { if (e.code === 'Escape' || e.code === 'KeyP') { if (screen === 'play') pause(); else if (screen === 'paused' && e.code === 'KeyP') resume(); } if (e.code === 'Enter' && document.activeElement === document.body) ({ title: $('start'), over: $('again'), paused: $('p-resume') })[screen]?.click(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && !auto) pause(); });
  $('p-list').onclick = (e) => { const b = e.target.closest('button'); if (b) { choice = +b.dataset.k; bars.plinth = ''; } }; $('p-act').onclick = () => input.pressed.add('use'); $('call').onclick = () => input.pressed.add('call');
  document.querySelectorAll('[data-press]').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); input.pressed.add(b.dataset.press); }));
  const gb = $('t-guard'); gb.addEventListener('pointerdown', (e) => { e.preventDefault(); input.held.add('guard'); }); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) gb.addEventListener(n, () => input.held.delete('guard'));
  const S = Save.data.settings, C = Save.data.comfort, apply = () => { sound.setOn(S.sound); theatre.calmCamera = C.calmCamera; input.sense = C.sense; $('s-sound').checked = S.sound; $('s-calm').checked = C.calmCamera; $('s-sense').value = C.sense; };
  $('s-sound').onchange = (e) => { S.sound = e.target.checked; Save.write(); apply(); }; $('s-calm').onchange = (e) => { C.calmCamera = e.target.checked; Save.write(); apply(); }; $('s-sense').oninput = (e) => { C.sense = +e.target.value; Save.write(); apply(); };
  apply();
}

(async () => {
  progress.listeners.add((k) => { $('loadbar').style.transform = `scaleX(${k})`; });
  const tier = quality.tier;
  try { stage = await new Stage(canvas, { tier, fov: 50 }).init(); } catch (err) { showLoadError('This game needs 3D graphics, and this browser can\'t start them. Turn on hardware acceleration, or try another browser.'); throw err; }
  theatre = new Theatre(stage, sound, tier);
  await theatre.load();
  const fit = () => stage.setSize(innerWidth, innerHeight); addEventListener('resize', fit); fit();
  game = new Game({ seed: 3 }); theatre.reset(game); theatre.mode = 'title';
  await theatre.prewarm();
  wire(); document.body.classList.toggle('touch', input.touch);
  const t = Save.data.terrace; $('record').textContent = t.won ? `Held ${t.won} time${t.won > 1 ? 's' : ''}. Fastest ${Math.floor(t.bestTime / 60)}:${String(Math.floor(t.bestTime % 60)).padStart(2, '0')}` : t.bestWave ? `Furthest wave: ${t.bestWave} of ${WAVES.length}` : '';
  show('title'); if (auto) begin();
  stage.renderer.setAnimationLoop(frame);
})().catch((err) => { console.error(err); showLoadError('Something went wrong while loading. Check your connection and try again.'); });

window.guard = {
  state: () => ({ screen, phase: game?.phase, wave: game?.wave, embers: game?.embers, lamp: Math.round(game?.lamp.hp ?? 0), hero: game && { x: +game.hero.x.toFixed(2), z: +game.hero.z.toFixed(2), hp: Math.round(game.hero.hp), stamina: Math.round(game.hero.stamina), flame: Math.round(game.hero.flame), move: game.hero.move, plinth: game.hero.plinth }, foes: game?.foes.filter((f) => f.state !== 'dead').length, guardians: game?.guardians.map((g) => g && `${g.kind}${g.level + 1}`), over: game?.over, last: result, tier: stage?.tier, webgpu: stage?.webgpu }),
  get game() { return game; }, get theatre() { return theatre; }, get stage() { return stage; }, input,
};
