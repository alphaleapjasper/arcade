// Fuse: the page. Your four Fuselings, arenas, bots and saves, in the arena from the key art.
//   ?autoplay (&timescale=N)  a bot plays for you     ?seed=N  fixed rounds     ?target=N  rounds to win     ?tier=0|1|2     ?arena=0..3
import { Save } from '../fuse/save.js';
import { alarm, blip, countdown, loadSounds, music, playMusic, setPrefs, sfx, vibrate } from '../fuse/sound.js';
import { Stage } from '../realm/stage.js';
import { audio } from '../shared/audio.js';
import { showLoadError } from '../shared/loaderror.js';
import { loading } from '../shared/loading.js';
import { canVibrate, setPlaying } from '../shared/mobile.js';
import { Profile } from '../shared/profile.js';
import { played } from '../shared/resume.js';
import { quality } from '../shared/quality.js';
import { load, save } from '../shared/store.js';
import { Foe } from './ai.js';
import { FUSELINGS, ITEMS, PLACES } from './data.js';
import { Input } from './input.js';
import { ARENAS, Bout, FULL, MOVES, STEP } from './rules.js';
import { Theatre } from './scene.js';

const $ = (id) => document.getElementById(id), q = new URLSearchParams(location.search), AUTO = q.has('autoplay'), rate = Math.min(16, Math.max(0.1, +q.get('timescale') || 1)), LEVELS = { easy: 'Easy', normal: 'Normal', hard: 'Hard' }, ME = 0, face = (i, how = 'win') => `../realm/icons/fuse-${FUSELINGS[i].id}-${how}.webp`;
const canvas = $('stage'), input = new Input($('pad')); let stage, theatre, screen = 'loading', phase = 'idle', bout = null, foes = [], match = null, last = 0, left = 0, after = 0, seen = {}, result = null, lastArena = -1, fast = false, calm = !!load('fuse.view', {}).calm;

const show = (name) => { screen = name; document.body.dataset.screen = name; input.live = name === 'play'; if (name !== 'play') input.release(); setPlaying(name === 'play'); fit(); }, text = (id, v) => { if (seen[id] !== v) { seen[id] = v; $(id).textContent = v; } }, cls = (id, c, on) => { const k = `${id}.${c}`; if (seen[k] !== !!on) { seen[k] = !!on; $(id).classList.toggle(c, !!on); } }, say = (big, small = '', color = '#fff') => { $('says-big').textContent = big; $('says-small').textContent = small; $('says').style.setProperty('--c', color); $('says').classList.remove('on'); void $('says').offsetWidth; $('says').classList.add('on'); };
const note = (t, color = '#fff') => { const e = document.createElement('p'); e.textContent = t; e.style.color = color; $('notes').prepend(e); while ($('notes').children.length > 3) $('notes').lastChild.remove(); setTimeout(() => e.remove(), 1700); }, name = (i) => (i === ME ? 'You' : FUSELINGS[match.looks[i]].name);

// ------------------------------------------------------------------ rounds and matches
function round({ quiet = false } = {}) {
  const seed = q.has('seed') ? +q.get('seed') : (Math.random() * 2 ** 31) | 0, arena = q.has('arena') ? +q.get('arena') % 4 : match?.arena >= 0 ? match.arena : lastArena < 0 ? seed % 4 : (lastArena + 1 + (seed % 3)) % 4, looks = match?.looks || [0, 1, 2, 3]; lastArena = quiet ? lastArena : arena;
  bout = new Bout(looks.map((look, id) => ({ id, look, kind: FUSELINGS[look].id, name: FUSELINGS[look].name })), { seed, arena: quiet ? 0 : arena }); foes = bout.players.map((_, i) => new Foe(bout, i, i === ME && AUTO ? 'hard' : match?.level || 'normal', seed + i)); left = 0; fast = false; seen = {}; $('notes').innerHTML = '';
  if (quiet) for (let i = 0; i < bout.grid.length; i++) if (Math.floor(i / 15) >= 7 && Math.floor(i / 15) < 12 && i % 15 > 0 && i % 15 < 14) bout.grid[i] = 0;        // the title needs room to stand
  theatre.play(bout, quiet ? -1 : ME);
}
function title() { match = null; phase = 'idle'; theatre.look('title'); round({ quiet: true }); theatre.look('title'); theatre.cam.fresh = true; show('title'); }
function setup() { match = null; phase = 'idle'; if (screen !== 'title') round({ quiet: true }); theatre.chosen = Save.data.look; theatre.look('pick'); paintSetup(); show('setup'); }
function begin() {
  audio.unlock(); setPrefs(Save.data.settings); playMusic(); const d = Save.data; match = { level: d.level, arena: d.arena, target: q.has('target') ? Math.max(1, +q.get('target')) : d.target, looks: [d.look, ...[0, 1, 2, 3].filter((i) => i !== d.look)], wins: [0, 0, 0, 0], kos: [0, 0, 0, 0], items: 0, rounds: 0, moves: 0, counted: null }; result = null; if (!AUTO) played('fuse', match.arena >= 0 ? PLACES[ARENAS[match.arena].id] : 'Every room in turn'); next();
}
function next() {
  match.rounds++; theatre.look('play'); round(); phase = 'count'; show('play'); chips(); draw(); say(`Round ${match.rounds}`, PLACES[bout.arena.id]); if (AUTO) { phase = 'play'; return; }
  const mine = bout; setTimeout(() => { if (bout !== mine) return; countdown((i) => { if (bout !== mine) return; $('count').textContent = ['3', '2', '1', 'Go'][i]; $('count').classList.remove('on'); void $('count').offsetWidth; $('count').classList.add('on'); if (i === 3 && phase === 'count') phase = 'play'; }); }, 1000); $('how').classList.toggle('on', Save.data.matches === 0 && match.rounds === 1); setTimeout(() => $('how').classList.remove('on'), 9000);
}
/** The round that takes the match counts at once, so quitting during its last seconds can't lose a win. */
function count() { if (match.counted || AUTO) return match.counted; const won = match.wins[ME] >= match.target; match.counted = Save.finishMatch({ won, rounds: match.wins[ME], kos: match.kos[ME], level: match.level }); Profile.award('fuse', won ? 30 : 15, { matches: 1, wins: won ? 1 : 0, kos: match.kos[ME] }); return match.counted; }
function ended(winner) { phase = 'after'; after = 3.2; fast = false; cls('skip', 'on', false); bout.players.forEach((p, i) => { match.kos[i] += p.kills; }); if (winner >= 0) match.wins[winner]++; if (Math.max(...match.wins) >= match.target) count(); chips(); if (winner === ME) { say('Your round', '', FUSELINGS[match.looks[ME]].glow); sfx('win', { volume: 0.8 }); music.duck(2.5, 0.35); } else if (winner >= 0) say(`${name(winner)} takes it`, '', FUSELINGS[match.looks[winner]].glow); else say('Nobody left', 'No one scores this round'); }
function over() {
  phase = 'done'; const w = match.wins, champ = w.indexOf(Math.max(...w)), won = champ === ME, r = count() || { streak: 0 }, look = match.looks[champ]; result = { won, champ, wins: [...w], kos: [...match.kos], rounds: match.rounds, level: match.level }; $('o-face').src = won ? face(look) : face(match.looks[ME], 'lose'); $('o-title').textContent = won ? 'You win the match' : `${FUSELINGS[look].name} wins the match`; $('o-sub').textContent = won ? (r.streak > 1 ? `${r.streak} matches in a row.` : `Against three bots on ${LEVELS[match.level]}.`) : `You took ${w[ME]} of ${match.rounds} rounds.`;
  $('o-list').innerHTML = [0, 1, 2, 3].sort((a, b) => w[b] - w[a] || match.kos[b] - match.kos[a]).map((i) => `<li><img src="${face(match.looks[i], w[i] === w[champ] ? 'win' : 'lose')}" alt=""><b>${name(i)}</b><span>${w[i]} ${w[i] === 1 ? 'round' : 'rounds'}</span><span>${match.kos[i]} knocked out</span></li>`).join(''); if (won) { sfx('win', { volume: 1 }); vibrate([30, 40, 30, 40, 80]); } show('over');
}

// ------------------------------------------------------------------ what you read and hear
function chips() { $('chips').innerHTML = [0, 1, 2, 3].map((i) => { const p = bout.players[i], f = FUSELINGS[match.looks[i]]; return `<div class="${p.alive ? '' : 'out'}${i === ME ? ' me' : ''}" style="--c:${f.color}"><img src="${face(match.looks[i], p.alive ? 'win' : 'lose')}" alt=""><span><b>${name(i)}</b><span class="pips">${Array.from({ length: match.target }, (_, k) => `<i class="${k < match.wins[i] ? 'on' : ''}"></i>`).join('')}</span></span></div>`; }).join(''); }
function draw() { const p = bout.players[ME], s = Math.max(0, Math.ceil(bout.suddenAt - bout.time)); text('clock', s > 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Walls closing'); cls('clock', 'hot', s < 10); text('st-bomb', String(p.bombs)); text('st-fire', String(p.range)); text('st-speed', String(p.speed + 1)); cls('st-kick', 'on', p.kick); cls('st-shield', 'on', p.shield > 0); const k = (p.charge / FULL).toFixed(2); if (seen.k !== k) { seen.k = k; $('move').style.setProperty('--k', k); $('b-move').style.setProperty('--k', k); } cls('move', 'ready', p.charge >= FULL && p.alive); cls('b-move', 'ready', p.charge >= FULL && p.alive); text('move-name', MOVES[p.kind].name); text('b-move-name', MOVES[p.kind].name); }
function hear(list) {
  let c = false; for (const e of list) switch (e.type) {
    case 'place': sfx('place', { volume: e.bomb.owner === ME ? 0.7 : 0.35 }); break; case 'explode': sfx('boom', { volume: 0.85, rate: 0.9 + Math.random() * 0.16 }); vibrate(18); break; case 'crate': sfx('crate', { volume: 0.45, rate: 0.9 + Math.random() * 0.2 }); break; case 'kick': blip(700, 0.18); break; case 'throw': blip(e.player === ME ? 520 : 420, 0.2); break;
    case 'pickup': if (e.player === ME) { sfx('pickup', { volume: 0.8 }); note(ITEMS[e.item].label, ITEMS[e.item].color); match.items++; } else sfx('pickup', { volume: 0.2, rate: 1.1 }); break; case 'shield': blip(1200, 0.3); if (e.player === ME) { note('The shield took it', '#7dffd8'); vibrate(40); } break; case 'ready': if (e.player === ME) { blip(1600, 0.2); note(`${MOVES[bout.players[ME].kind].name} is ready`, FUSELINGS[match.looks[ME]].glow); } break;
    case 'power': sfx('pickup', { volume: e.player === ME ? 0.9 : 0.45, rate: 0.6 }); if (e.player === ME) match.moves++; break; case 'death': c = true; sfx('ko', { volume: e.player === ME ? 1 : 0.7 }); if (e.player === ME) { note(e.how === 'crushed' ? 'Flattened' : e.by === ME ? 'Your own bomb' : e.by >= 0 ? `${name(e.by)} got you` : 'Out', '#ff8a7a'); vibrate([60, 40, 90]); if (bout.alive().length > 1) cls('skip', 'on', true); } else note(e.by === ME ? `You got ${name(e.player)}` : `${name(e.player)} is out`, FUSELINGS[match.looks[e.player]].glow); break;
    case 'sudden': alarm(); say('Walls closing', 'Get to the middle', '#ffb060'); break; case 'end': ended(e.winner); break;
  } if (c) chips();
}

// ------------------------------------------------------------------ each frame
function frame(now) {
  if (!quality.pace(now, screen === 'paused' ? 10 : screen === 'play' ? 0 : quality.menuFps)) return; const real = Math.min(0.1, last ? (now - last) / 1000 : 0.016); last = now; if (screen === 'play') quality.sample(); if (screen === 'paused') { stage.render(); return; } let dt = Math.min(0.05, real); if (theatre.hold > 0) { theatre.hold -= real; dt *= 0.08; } const speed = rate * (fast ? 4 : 1);
  if (screen === 'play') { if (phase === 'play') { left += dt * speed; const evs = []; while (left >= STEP && phase === 'play') { left -= STEP; const wish = AUTO ? foes[ME].input() : input.read(bout, ME); evs.push(...bout.step(bout.players.map((_, i) => (i === ME ? wish : foes[i].input())))); if (bout.over) break; } if (evs.length) { theatre.events(evs); hear(evs); } } else if (phase === 'after') { after -= real * (AUTO ? rate : 1); if (after <= 0) { if (Math.max(...match.wins) >= match.target) over(); else next(); } } if (match) draw(); }
  theatre.update(dt * Math.min(speed, 3), { running: phase === 'play' }); stage.render();
}

// ------------------------------------------------------------------ setup, settings, controls
function paintSetup() {
  const d = Save.data, f = FUSELINGS[d.look]; $('f-list').innerHTML = FUSELINGS.map((x, i) => `<button type="button" role="radio" aria-checked="${i === d.look}" aria-label="${x.name}" data-look="${i}" style="--c:${x.color}"><img src="${face(i)}" alt=""></button>`).join(''); $('f-name').textContent = f.name; $('f-line').textContent = f.line; $('f-move').textContent = MOVES[f.id].name; $('f-text').textContent = MOVES[f.id].text;
  const row = (id, list, on) => { $(id).innerHTML = list.map(([v, t]) => `<button type="button" role="radio" aria-checked="${String(v) === String(on)}" data-v="${v}">${t}</button>`).join(''); }; row('o-level', Object.entries(LEVELS), d.level); row('o-arena', [[-1, 'Any'], ...ARENAS.map((a, i) => [i, PLACES[a.id].replace('The ', '')])], d.arena); row('o-target', [[1, '1'], [3, '3'], [5, '5']], d.target);
}
function pause() { if (screen !== 'play' || phase === 'done') return; show('paused'); }
function resume() { if (screen !== 'paused') return; last = 0; show('play'); }
function fit() { if (!stage) return; stage.setSize(innerWidth, innerHeight); }
function wire() {
  const go = (f) => () => { audio.unlock(); setPrefs(Save.data.settings); playMusic(); f(); }; $('start').onclick = go(setup); $('s-back').onclick = title; $('s-play').onclick = begin; $('pause').onclick = pause; $('p-resume').onclick = resume; $('p-again').onclick = begin; $('p-quit').onclick = setup; $('o-again').onclick = begin; $('o-setup').onclick = setup; $('skip').onclick = () => { fast = true; cls('skip', 'on', false); };
  const pick = (id, key, f) => { $(id).onclick = (e) => { const b = e.target.closest('button'); if (!b) return; Save.data[key] = f(b.dataset); Save.write(); theatre.chosen = Save.data.look; if (key === 'look') { blip(900 + Save.data.look * 120, 0.2); theatre.feel(Save.data.look, 'happy', 1.2); } paintSetup(); $(id).querySelector('[aria-checked=true]')?.focus({ preventScroll: true }); }; }; pick('f-list', 'look', (d) => +d.look); pick('o-level', 'level', (d) => d.v); pick('o-arena', 'arena', (d) => +d.v); pick('o-target', 'target', (d) => +d.v);
  for (const [id, k] of [['b-bomb', 'bomb'], ['b-move', 'power']]) $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); input[k] = 2; }); addEventListener('keydown', (e) => { if (e.repeat) return; if (e.code === 'Escape' || e.code === 'KeyP') { if (screen === 'play') pause(); else if (screen === 'paused') resume(); else if (screen === 'setup') title(); } else if (e.code === 'Enter' && !(e.target instanceof HTMLButtonElement)) { if (screen === 'title') $('start').click(); else if (screen === 'setup' || screen === 'over') begin(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && !AUTO) pause(); }); addEventListener('blur', () => { if (!AUTO) pause(); }); const S = Save.data.settings, apply = () => { setPrefs(S); theatre.calmCamera = calm; $('i-sound').checked = S.sound; $('i-music').checked = S.music; $('i-vibrate').checked = S.vibrate !== false; $('l-vibrate').hidden = !canVibrate; $('i-calm').checked = calm; }; for (const k of ['sound', 'music', 'vibrate']) $(`i-${k}`).onchange = (e) => { S[k] = e.target.checked; Save.write(); apply(); }; $('i-calm').onchange = (e) => { calm = e.target.checked; save('fuse.view', { calm }); apply(); }; apply();
}

(async () => {
  try { stage = await new Stage(canvas, { tier: quality.tier, fov: 34 }).init(); } catch (err) { showLoadError('This game needs 3D graphics, and this browser can\'t start them. Turn on hardware acceleration, or try another browser.'); throw err; }
  theatre = new Theatre(stage, quality.tier); const sounds = loadSounds().catch((err) => console.warn('sounds:', err)); await theatre.load(); addEventListener('resize', fit); fit(); document.body.classList.toggle('touch', input.touch); round({ quiet: true }); loading.step(0.1); await Promise.all([theatre.warm((k) => loading.step(0.1 + 0.85 * k)), sounds]); quality.onChange(() => { stage.ease(quality); fit(); }); wire(); stage.renderer.setAnimationLoop(frame); if (AUTO) begin(); else title(); loading.done();
})().catch((err) => { console.error(err); showLoadError('Something went wrong while loading. Check your connection and try again.'); });

window.fuse = {
  state: () => ({ screen, phase, arena: bout?.arena.id, time: bout && +bout.time.toFixed(2), alive: bout?.alive().length, bombs: bout?.bombs.length, me: bout && match && (({ x, y, bombs, range, speed, charge, alive }) => ({ x: +x.toFixed(2), y: +y.toFixed(2), bombs, range, speed, charge: +charge.toFixed(2), alive }))(bout.players[ME]), wins: match?.wins, rounds: match?.rounds, moves: match?.moves, last: result, look: Save.data.look, tier: stage?.tier, webgpu: stage?.webgpu }),
  get bout() { return bout; }, get theatre() { return theatre; }, get stage() { return stage; }, input, begin,
};
