// Skyline Rush: the page. Menus over a race that is already running, your race, the time trial, results and saves.
//   ?autopilot (&timescale=N)  drives itself    ?seed=N  a fixed field    ?tier=0|1|2    ?mood=evening|day|rain
//   ?go=race|trial  straight in    ?view=cockpit|bonnet|chase|far|tv    ?at=metres  start part way round
import * as THREE from 'three/webgpu';
import { progress } from '../realm/assets.js';
import { audio } from '../shared/audio.js';
import { showLoadError } from '../shared/loaderror.js';
import { setPlaying, buzz } from '../shared/mobile.js';
import { Profile } from '../shared/profile.js';
import { played } from '../shared/resume.js';
import { quality } from '../shared/quality.js';
import { load, save } from '../shared/store.js';
import { Cams, VIEWS } from './cams.js';
import { CarView, Garage } from './carview.js';
import { Cockpit } from './cockpit.js';
import { Driver } from './driver.js';
import { Film } from './film.js';
import { Effects } from './fx.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { Probe } from './probe.js';
import { LEVELS, Race } from './race.js';
import { Sound } from './sound.js';
import { MOODS, TEAMS, clock } from './teams.js';
import { signs } from './trackside.js';
import { World, loadWorld } from './world.js';

const $ = (id) => document.getElementById(id), q = new URLSearchParams(location.search), auto = q.has('autopilot'), rate = Math.min(8, Math.max(0.1, +q.get('timescale') || 1)), fixed = q.has('seed') ? +q.get('seed') : null;
const fresh = { team: 0, level: 0, laps: 3, mood: 'evening', start: 8, view: 'chase', assists: { steer: true, gears: true, abs: true, tc: true }, line: true, calm: false, sound: true, best: {}, races: 0, wins: 0, podiums: 0 };
const was = load('racer.gt', {}), prefs = { ...fresh, ...was, assists: { ...fresh.assists, ...was.assists } }, keep = () => save('racer.gt', prefs);
let go = q.get('go'); try { go ||= sessionStorage.getItem('racer.go'); sessionStorage.removeItem('racer.go'); } catch { /* private mode */ }
const mood = MOODS.some((m) => m.id === q.get('mood')) ? q.get('mood') : prefs.mood;
let screen = 'loading', film, world, race, garage, probe, cockpit, cams, fx, hud, input, views = new Map(), last = 0, view = q.get('view') || prefs.view, held = false, back = false, ending = 0, result = null, slow = 0, easy = 0, rises = 0, frames = 0, told = 0, spin = 0.6, sweep = 0, trace = [], passes = 0, placed = 0;
const sound = new Sound();

const show = (n) => { screen = n; document.body.dataset.screen = n; input.live = n === 'drive'; if (n !== 'drive') input.release(); setPlaying(n === 'drive'); };
const mineOf = () => views.get(race.me.team);

// ------------------------------------------------------------------ sessions
/** Put a session's cars on the road. */
function field(o) {
  race = new Race(world.track, { seed: fixed ?? ((Math.random() * 2 ** 31) | 0), wet: film.wet.value, ...o }); hud.reset(race); cams.cut(); cams.tv = -1; ending = 0; trace = []; passes = 0; placed = race.me.place; signs.lights.value = 0; signs.flag.value = 0; back = false;
  for (const v of views.values()) v.root.visible = false;
  for (const e of race.entries) dressed(e.team).root.visible = true;
  return race;
}
/** A team's car, made the first time it is needed. The cockpit is only built for a car you might sit in. */
function dressed(team) { const sit = film.tier >= 2 || team === prefs.team; let v = views.get(team); if (v && sit && !v.rim) { v.dispose(); v = null; } if (!v) { v = new CarView(garage, team, { cockpit: sit }); views.set(team, v); } return v; }

/** The race that runs behind the title. */
function attract() { field({ mode: 'race', laps: 99, level: 1, auto: true, me: prefs.team, start: 4 }); race.phase = 'live'; race.clock = 1; for (const e of race.entries) { e.driver.go = true; e.lap = 0; const s = 1080 - e.k * 17; e.car.place(s, world.track.rowAt(world.track.line, s), world.track.rowAt(world.track.speed, s) * 0.82); e.s = e.car.at.s; } }
function title() { attract(); show('title'); const b = prefs.best[mood]; $('t-best').textContent = [b && `Best lap ${clock(b.t)}`, prefs.races && `${prefs.races} ${prefs.races === 1 ? 'race' : 'races'}, ${prefs.wins} won`].filter(Boolean).join('.  '); }
let kind = 'race';
/** Stand your car on the grid, turned to the light. */
function showCar() { const c = race.me.car; c.place(world.track.lap - 14, 3); if (mood !== 'rain') c.yaw += Math.PI * 0.86; }
function setup(k) { kind = k; field({ mode: 'trial', me: prefs.team, laps: 1 }); showCar(); $('s-title').textContent = k === 'race' ? 'Race' : 'Time trial'; $('p-level').hidden = $('p-laps').hidden = $('p-start').hidden = k !== 'race'; $('s-go').textContent = k === 'race' ? 'To the grid' : 'Drive'; paint(); show('setup'); }

function begin(k = kind) {
  if (!auto) played('racer', `${MOODS.find((m) => m.id === mood)?.name || 'Skyline Ring'}`); kind = k; sound.start(); sound.set(prefs.sound);
  if (prefs.mood !== mood && !q.has('mood')) { try { sessionStorage.setItem('racer.go', k); } catch { /* private mode */ } keep(); location.reload(); return; }
  field(k === 'race' ? { mode: 'race', laps: prefs.laps, level: prefs.level, me: prefs.team, start: prefs.start, assists: { ...prefs.assists, steer: prefs.assists.steer ? 1 : 0, stable: prefs.assists.steer ? 0.6 : 0.15 }, auto } : { mode: 'trial', laps: 1, me: prefs.team, assists: { ...prefs.assists, steer: prefs.assists.steer ? 1 : 0, stable: prefs.assists.steer ? 0.6 : 0.15 }, auto });
  if (q.has('at')) { race.phase = 'live'; race.clock = 10; for (const e of race.entries) { if (e.driver) { e.driver.go = true; e.driver.fresh = 0; } e.lap = 0; const s = +q.get('at') - (e.k - race.me.k) * 12; e.car.place(s, world.track.rowAt(world.track.line, s), world.track.rowAt(world.track.speed, s) * 0.85); e.s = e.car.at.s; } }
  result = null; show('drive'); if (k === 'race' && !q.has('at')) sweep = 5.2; else sweep = 0;
  if (!auto && !load('coach', {}).racergt && !navigator.webdriver) { $('how').textContent = input.touch ? 'Drag on the left to steer. The car drives itself on; press Brake for the bends.' : 'Steer with the arrow keys or W A S D. Brake when the line turns red. C changes the view.'; $('how').classList.add('on'); save('coach', { ...load('coach', {}), racergt: true }); setTimeout(() => $('how').classList.remove('on'), 12000); }
}

function pause() { if (screen !== 'drive' || ending) return; sound.hush(0); show('paused'); }
function resume() { if (screen !== 'paused') return; sound.hush(1); last = 0; show('drive'); }

/** You have finished: count it, then let the car roll on by itself under the trackside cameras. */
function finish() {
  const me = race.me; me.driver ||= new Driver(me.car, 0.8, 5); me.driver.go = true; me.driver.fresh = 0; ending = 4.2; result = { place: me.place, time: me.done, best: me.best };
  hud.call(me.place === 1 ? 'You win' : `P${me.place}`); buzz([30, 40, 60]);
  if (auto) return; prefs.races++; if (me.place === 1) prefs.wins++; if (me.place < 4) prefs.podiums++; keep();
  const before = Profile.award('racer', 20 + (13 - me.place) * 4 + prefs.level * 10, { dist: Math.round(race.laps * world.track.lap), near: passes, podium: me.place < 4 ? 1 : 0 }); result.award = before;
}
function results() {
  const list = race.results(), me = list.find((r) => r.mine), first = list[0]; $('r-title').textContent = me.place === 1 ? 'You won' : me.place < 4 ? `On the podium, P${me.place}` : `P${me.place}`; $('r-sub').textContent = [`${LEVELS[race.level].name} rivals, ${race.laps} laps.`, me.penalty ? `Includes ${me.penalty} s for track limits.` : ''].join(' ');
  $('r-list').innerHTML = list.map((r) => { const t = TEAMS[r.team], time = r === first ? clock(r.time) : `+${(r.time - first.time).toFixed(r.running ? 1 : 2)}`; return `<tr class="${r.mine ? 'me' : ''}"><td>${r.place}</td><td><i style="background:${t.colour}"></i>${t.n}</td><td>${r.mine ? 'You' : t.driver}</td><td>${time}</td><td>${r.best ? clock(r.best) : ''}</td></tr>`; }).join('');
  const a = result?.award; $('r-xp').textContent = a ? `+${a.xp + (a.dailyXp || 0)} XP${a.levelUp ? `. You reached level ${a.after.level}` : ''}` : ''; show('over');
}

// ------------------------------------------------------------------ what happens, said and heard
function hear(list) {
  for (const n of list) {
    const live = screen === 'drive';
    switch (n.kind) {
      case 'light': if (live) { hud.lights(n.n); sound.beep(640, 0.16); } signs.lights.value = n.n; break;
      case 'go': signs.lights.value = 0; if (live) { hud.lights(-1); sound.beep(1180, 0.5); hud.call('Go'); setTimeout(() => hud.lights(0), 1300); } break;
      case 'hit': { const e = n.e, d = views.get(e.team)?.away ?? 99; fx.hit(e.car, n.v, n.wall); if (d < 60 && live) sound.crash(n.v * (d < 8 ? 1 : 6 / d)); if ((e.mine || n.o?.mine) && n.v > 2 && live) buzz(Math.min(80, n.v * 8)); break; }
      case 'sector': if (live) { const good = n.delta <= 0; hud.note(n.delta ? `Sector ${n.i + 1}  ${clock(n.t)}  ${n.delta > 0 ? '+' : ''}${n.delta.toFixed(2)}` : `Sector ${n.i + 1}  ${clock(n.t)}`, n.delta ? (good ? 'good' : 'bad') : ''); } break;
      case 'lap': if (live) lap(n); break;
      case 'last': if (live) hud.note('Last lap'); break;
      case 'limits': if (live) hud.note(race.mode === 'race' ? (n.n < 3 ? `Track limits. Warning ${n.n} of 3` : 'Track limits. Next one costs 5 seconds') : 'Off the track. This lap will not count', 'bad'); break;
      case 'penalty': if (live) hud.note('5 second penalty', 'bad'); break;
      case 'finish': if (live) finish(); break;
    }
  }
}
function lap(n) {
  const best = prefs.best[mood]; if (n.valid && !auto && (!best || n.t < best.t)) { prefs.best = { ...prefs.best, [mood]: { t: +n.t.toFixed(3), trace: trace.map((v) => +v.toFixed(2)) } }; keep(); hud.note(`${clock(n.t)}  Your best lap here`, 'gold'); } else hud.note(`${clock(n.t)}${n.valid ? '' : '  Not counted'}`, n.valid ? (n.best ? 'gold' : '') : 'bad');
  if (race.mode === 'trial' && !auto) Profile.award('racer', 6, { dist: Math.round(world.track.lap) }); trace = [];
}
/** Seconds up or down on your best lap, right now. */
function delta() { const me = race.me, k = Math.floor(me.car.at.s / 20), t = race.clock - me.t0, b = prefs.best[mood]?.trace; if (me.lap < 0 || race.phase !== 'live') return null; if (trace[k] === undefined) { for (let i = trace.length; i <= k; i++) trace[i] = t; } return b?.[k] === undefined || k < 1 ? null : t - b[k]; }

// ------------------------------------------------------------------ each frame
const eye = new THREE.Vector3(), fwd = new THREE.Vector3(), rel = new THREE.Vector3();
function frame(now) {
  const real = last ? (now - last) / 1000 : 0.016, dt = Math.min(0.05, real); last = now; frames++; film.shutter(dt); pace(real);
  const still = screen === 'paused' || (screen === 'options' && from === 'paused'), me = race.me, mine = mineOf(), run = !still && screen !== 'setup' && !(screen === 'options' && from === 'setup');
  if (run) {
    if (screen === 'drive' && !me.done && !auto) { input.read(me.car, dt); for (const a of input.acts.splice(0)) act(a); if (race.phase === 'grid') me.car.in.brake = 1; }
    race.advance(dt * (auto || q.has('timescale') ? rate : 1)); if (race.news.length) hear(race.news.splice(0));
    if (screen === 'drive' && race.mode === 'race' && me.place < placed && race.phase === 'live') passes += placed - me.place; placed = me.place;
    if (ending > 0) { ending -= dt; if (ending <= 0) results(); }
  } else if (screen === 'setup') { race.settle(me.car); me.car.rpm = 1500; }
  const tv = ['title', 'over'].includes(screen) || (screen === 'options' && from === 'title') || (ending > 0 && ending < 3) || view === 'tv', inside = !tv && screen !== 'setup' && !(screen === 'options' && from === 'setup') && view === 'cockpit' && !back && sweep <= 0;
  const lead = still ? 0 : race.acc, rain = film.wet.value > 0;
  for (const e of race.entries) views.get(e.team).pose(e.car, lead, film.camera.position, { inside: inside && e.mine, rain });
  if (screen === 'setup' || (screen === 'options' && from === 'setup')) { spin += dt * 0.10; cams.orbit(mine, spin, { r: innerWidth < innerHeight ? 8.6 : 6.4, h: 1.15, aim: 0.42, fov: 34 }); }
  else if (sweep > 0 && !still) { sweep -= dt; const k = 1 - sweep / 5.2; cams.orbit(mine, 2.5 - k * 1.9, { r: 6.4 - k * 1.2, h: 0.55 + k * 0.9, aim: 0.62, fov: 36 }); if (sweep <= 0) cams.cut(); }
  else cams.update(tv ? 'tv' : view, mine, me.car, still ? 0 : dt, { calm: prefs.calm, back });
  film.camera.updateMatrixWorld(); world.update(film.camera); fx.update(race.entries.map((e) => ({ car: e.car, view: views.get(e.team) })), still ? 0 : dt * (auto ? rate : 1), film.camera.position, inside ? 0.6 : 1); if (fx.move) fx.move.value.copy(cams.speed || rel.set(0, 0, 0));
  world.guide?.(me.car, prefs.line && screen === 'drive' && !tv && !me.done && !auto);
  if (screen === 'drive') hud.update(race, dt, { inside });
  told += dt; if (told > 0.1 && screen === 'drive') { told = 0; const d = delta(), el = $('h-delta'), s = d == null ? '' : `${d > 0 ? '+' : ''}${d.toFixed(2)}`; if (el.textContent !== s) { el.textContent = s; el.className = d > 0 ? 'bad' : 'good'; } }
  if (garage.slide && !still) garage.slide.value += dt * Math.min(1.6, Math.max(0, me.car.vx - 6) * 0.022);
  if (inside) { const c = me.car; cockpit.update({ gear: c.gear > 0 ? String(c.gear) : c.gear < 0 ? 'R' : 'N', kmh: Math.round(c.speed * 3.6), rpm: c.rpm / 8600, lap: race.mode === 'race' ? `${Math.max(1, Math.min(race.laps, me.lap + 1))}/${race.laps}` : String(Math.max(1, me.lap + 1)), last: clock(me.last), best: clock(me.best), delta: delta(), place: `P${me.place}`, temps: c.w.map((w) => w.temp), tc: c.tc > 0.05, abs: c.abs > 0.3 }, dt); }
  if (frames % 60 === 0) world.board?.show(race.order.map((e) => [e.place, TEAMS[e.team].n, TEAMS[e.team].driver, e.place === 1 ? 'Leader' : `+${Math.max(0, e.behind).toFixed(1)}`, TEAMS[e.team].colour]), race.mode === 'race' && race.laps < 50 ? `Lap ${Math.max(1, race.order[0].lap + 1)}/${race.laps}` : 'Practice');
  if (film.tier > 0) { eye.copy(mine.root.position); eye.y += 0.8; const seen = mine.root.visible; mine.root.visible = false; probe.update(eye, 2, frames < 8); mine.root.visible = seen; if (inside && frames % 2 === 0) cockpit.mirror(mine); }
  if (!still) listen(inside, tv);
  film.render();
}
/** Tell the ears where everything is. */
function listen(inside, tv) {
  const me = race.me, cam = film.camera; if (!sound.up) return; fwd.set(1, 0, 0).applyQuaternion(cam.quaternion); const T = world.track, near = Math.abs(T.gap(T.lap - 60, me.car.at.s)), crowd = Math.max(0, 1 - near / 330);
  const others = race.entries.filter((e) => !e.mine).map((e) => { const p = views.get(e.team).root.position; rel.subVectors(p, cam.position); const d = rel.length(), was = e.far ?? d; e.far = d; e.closing = (e.closing || 0) * 0.8 + Math.max(-60, Math.min(60, (d - was) * 60)) * 0.2; return { car: e.car, d, side: rel.dot(fwd), closing: e.closing }; });
  sound.update(me.car, { inside, wet: film.wet.value > 0, others, crowd, silent: screen === 'setup' || screen === 'options' }); if (tv && screen !== 'drive') sound.hush(0.35); else if (screen === 'drive') sound.hush(1);
}
/** If the machine can't keep up, draw fewer pixels before anything else goes; if it was only busy for a while, bring them back. */
function pace(real) {
  if (frames < 240 || document.hidden || auto) return; slow += ((real > 0.0215 ? 1 : 0) - slow) * 0.012; easy = slow < 0.04 ? easy + real : 0; const now = film.scale || 1, to = slow > 0.6 && now > 0.62 ? now * 0.86 : easy > 9 && now < 0.999 && rises < 3 ? Math.min(1, now / 0.86) : now;
  if (to !== now) { if (to > now) rises++; film.scale = to; film.setSize(innerWidth, innerHeight); slow = 0.3; easy = 0; }
}
function act(a) { if (a === 'view') { view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]; prefs.view = view; keep(); cams.cut(); } if (a === 'pause') pause(); if (a === 'reset' && race.phase === 'live' && !held) { held = true; setTimeout(() => { held = false; }, 2500); race.rescue(race.me); cams.cut(); } }

// ------------------------------------------------------------------ menus
let from = 'title';
function choice(id, list, now, pick) { const box = $(id), old = box.querySelector('.opt'); old?.remove(); const d = document.createElement('div'); d.className = 'opt'; d.setAttribute('role', 'radiogroup'); d.setAttribute('aria-label', box.querySelector('legend').textContent); d.innerHTML = list.map(([v, t]) => `<button type="button" role="radio" data-v="${v}" aria-checked="${v === now}">${t}</button>`).join(''); d.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; pick(list.find(([v]) => String(v) === b.dataset.v)[0]); keep(); paint(); $(id).querySelector('[aria-checked="true"]').focus(); }; box.append(d); }
function paint() {
  const t = TEAMS[prefs.team]; $('car-n').textContent = t.n; $('car-n').style.color = t.colour; $('car-name').textContent = t.team;
  choice('p-mood', MOODS.map((m) => [m.id, m.name]), prefs.mood, (v) => { prefs.mood = v; }); choice('p-level', LEVELS.map((l, i) => [i, l.name]), prefs.level, (v) => { prefs.level = v; }); choice('p-laps', [2, 3, 5, 8].map((n) => [n, n]), prefs.laps, (v) => { prefs.laps = v; }); choice('p-start', [[1, 'Pole'], [5, '5th'], [8, '8th'], [12, 'Last']], prefs.start, (v) => { prefs.start = v; });
}
function wire() {
  const tap = (id, f) => { $(id).onclick = () => { sound.start(); sound.set(prefs.sound); f(); }; };
  tap('go-race', () => setup('race')); tap('go-trial', () => setup('trial')); tap('go-options', () => { from = 'title'; show('options'); }); tap('s-go', () => begin()); $('setup').querySelector('[data-back]').onclick = title;
  const turn = (d) => { prefs.team = (prefs.team + d + TEAMS.length) % TEAMS.length; keep(); field({ mode: 'trial', me: prefs.team, laps: 1 }); showCar(); paint(); }; tap('car-prev', () => turn(-1)); tap('car-next', () => turn(1));
  tap('pause', pause); tap('p-resume', resume); tap('p-again', () => begin()); tap('p-quit', () => { sound.hush(0.35); title(); }); tap('r-again', () => begin()); tap('r-quit', title); tap('o-done', () => (from === 'title' ? title() : show(from)));
  const b = $('b-brake'); b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); input.pad.brake = 1; }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => { input.pad.brake = 0; }); $('b-view').onclick = () => act('view');
  addEventListener('keydown', (e) => { if (e.repeat) return; const k = e.code; if (k === 'Escape' || k === 'KeyP') { if (screen === 'drive') pause(); else if (screen === 'paused') resume(); else if (screen === 'setup') title(); else if (screen === 'options') $('o-done').click(); } if (screen === 'drive') { if (k === 'KeyC') act('view'); if (k === 'KeyR') act('reset'); if (k === 'KeyB') { back = true; cams.cut(); } } if (k === 'Enter' && !(e.target instanceof HTMLButtonElement)) { if (screen === 'title') $('go-race').click(); else if (screen === 'setup') $('s-go').click(); else if (screen === 'over') $('r-again').click(); } });
  addEventListener('keyup', (e) => { if (e.code === 'KeyB' && back) { back = false; cams.cut(); } }); document.addEventListener('visibilitychange', () => { if (document.hidden && !auto) pause(); if (document.hidden) sound.hush(0); else if (screen === 'drive') sound.hush(1); }); addEventListener('blur', () => { if (!auto) pause(); });
  for (const [id, get, set] of [['steer', () => prefs.assists.steer, (v) => { prefs.assists.steer = v; }], ['gears', () => prefs.assists.gears, (v) => { prefs.assists.gears = v; }], ['abs', () => prefs.assists.abs, (v) => { prefs.assists.abs = v; }], ['tc', () => prefs.assists.tc, (v) => { prefs.assists.tc = v; }], ['line', () => prefs.line, (v) => { prefs.line = v; }], ['calm', () => prefs.calm, (v) => { prefs.calm = v; }], ['sound', () => prefs.sound, (v) => { prefs.sound = v; sound.set(v); }]]) { const el = $(`o-${id}`); el.checked = get(); el.onchange = () => { set(el.checked); keep(); }; }
}

(async () => {
  progress.listeners.add((k) => { const b = $('loadbar'); if (b) b.style.transform = `scaleX(${k})`; });
  try { film = await new Film($('stage'), { tier: quality.tier }).init(); } catch (err) { showLoadError('This game needs 3D graphics, and this browser can\'t start them. Turn on hardware acceleration, or try another browser.'); throw err; }
  film.wet.value = mood === 'rain' ? 1 : 0; const data = await loadWorld(mood); $('loadnote').textContent = 'Rolling out the cars'; probe = new Probe(film, film.tier >= 2 ? 256 : 128); world = new World(film, data); garage = new Garage(film, probe, null); garage.noise = world.ground.noise; await garage.load(TEAMS.map((_, i) => i)); $('loadnote').textContent = 'Lighting the forest'; await new Promise(requestAnimationFrame);
  film.setMood(mood, data.sky, world.far); world.build(); cockpit = new Cockpit(film); Object.assign(garage, { display: cockpit.display, leds: cockpit.leds, rearview: cockpit.rearview });
  film.build(); fx = new Effects(film, world); cams = new Cams(film, world); hud = new Hud(data.track); input = new Input($('stage')); document.body.classList.toggle('touch', input.touch); const fit = () => film.setSize(innerWidth, innerHeight); addEventListener('resize', fit); fit(); wire(); attract();
  // draw everything once behind the loading screen, so nothing is built for the first time mid-corner
  const undo = film.drawAll(); view = 'cockpit'; for (let i = 0; i < 4; i++) { frame(performance.now()); const m = mineOf(); m.root.visible = true; if (film.tier > 0) cockpit.mirror(m); await new Promise(requestAnimationFrame); } undo(); for (const v of views.values()) v.reset(); view = q.get('view') || prefs.view; if (!VIEWS.includes(view) && view !== 'tv') view = 'chase';
  film.renderer.setAnimationLoop(frame); if (go === 'race' || go === 'trial' || auto) begin(go === 'trial' ? 'trial' : 'race'); else title();
})().catch((err) => { console.error(err); showLoadError('Something went wrong while loading. Check your connection and try again.'); });

window.racer = {
  state: () => ({ screen, phase: race?.phase, mode: race?.mode, mood, view, clock: race && +race.clock.toFixed(2), place: race?.me.place, lap: race?.me.lap, laps: race?.laps, s: race && +race.me.car.at.s.toFixed(1), d: race && +race.me.car.at.d.toFixed(2), kmh: race && +(race.me.car.vx * 3.6).toFixed(1), gear: race?.me.car.gear, rpm: race && Math.round(race.me.car.rpm), lights: race?.lights, best: prefs.best[mood]?.t || 0, last: result, cars: race?.entries.length, damage: race && +race.me.car.damage.toFixed(2), tier: film?.tier, webgpu: film?.webgpu, scale: film?.scale || 1 }),
  get race() { return race; }, get film() { return film; }, get world() { return world; }, get views() { return views; }, get input() { return input; }, get sound() { return sound; }, get cams() { return cams; }, get fx() { return fx; }, begin, setup, title, audio,
};
