// Pulse: the page. Your songs, charts, judge and bests, played on the stage from the cover.
//   ?song=<id>&diff=easy|normal|hard  straight into a song     ?autoplay  plays itself     ?tier=0|1|2
//   ?simclock=<rate>                  a simulated clock, no audio
import { mergeBest } from '../pulse/best.js';
import { beatTimes, decoderLag } from '../pulse/chart.js';
import { SimClock, SongClock } from '../pulse/clock.js';
import { Stage } from '../realm/stage.js';
import { audio } from '../shared/audio.js';
import { showLoadError } from '../shared/loaderror.js';
import { loading } from '../shared/loading.js';
import { buzz, canVibrate, setPlaying } from '../shared/mobile.js';
import { Profile } from '../shared/profile.js';
import { played } from '../shared/resume.js';
import { quality } from '../shared/quality.js';
import { load, save } from '../shared/store.js';
import { FULL, Show } from './rules.js';
import { Theatre } from './scene.js';

const $ = (id) => document.getElementById(id), q = new URLSearchParams(location.search), AUTO = q.has('autoplay'), SIM = q.has('simclock') ? Math.max(0.1, +q.get('simclock') || 1) : 0, DIFFS = ['easy', 'normal', 'hard'], NAME = { easy: 'Easy', normal: 'Normal', hard: 'Hard' }, KEYS = { KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3, KeyS: 0, KeyL: 3, ArrowLeft: 0, ArrowDown: 1, ArrowUp: 2, ArrowRight: 3 }, num = (v) => Math.round(v).toLocaleString();
const settings = load('pulse.settings', { speed: 5, music: 0.85, sfx: 0.8, inputOffset: 0, hitSounds: true, earlyLate: true, vibrate: true }), bests = load('pulse.best', {}), shows = load('pulse.show', {}), prefs = load('pulse.prefs', { song: 0, diff: 'normal', played: 0 });
const canvas = $('stage'), clock = SIM ? new SimClock(SIM) : new SongClock(audio), charts = new Map(), lags = new Map(), sfx = {}, spec = new Float32Array(64), held = [0, 0, 0, 0], fingers = new Map(), keys = new Map(); clock.inputOffset = settings.inputOffset / 1000;
let songs = [], stage, theatre, screen = 'loading', index = 0, diff = prefs.diff, run = null, preview = null, calib = null, last = 0, seen = {}, busy = false, beatK = null, idle = 0;

const show = (name) => { screen = name; document.body.dataset.screen = name; setPlaying(name === 'play'); }, text = (id, v) => { if (seen[id] !== v) { seen[id] = v; $(id).textContent = v; } }, fill = (id, v) => { const s = Math.max(0, Math.min(1, v)).toFixed(3); if (seen[id] !== s) { seen[id] = s; $(id).style.setProperty('--k', s); } }, cls = (id, c, on) => { const k = `${id}.${c}`; if (seen[k] !== !!on) { seen[k] = !!on; $(id).classList.toggle(c, !!on); } }, again = (id, c) => { const e = $(id); e.classList.remove(c); void e.offsetWidth; e.classList.add(c); };
const play = (n, o) => { if (sfx[n]) audio.play(sfx[n], o); }, say = (t) => { $('says').textContent = t; again('says', 'on'); document.body.classList.add('saying'); clearTimeout(say.t); say.t = setTimeout(() => document.body.classList.remove('saying'), 1000); };
function unlock() { if (SIM) return; audio.unlock(); for (const n of ['fever', 'miss', 'click', 'whoosh', 'fanfare', 'stamp']) if (!sfx[n]) audio.load(`sfx/${n}.mp3`).then((b) => { sfx[n] = b; }).catch(() => {}); volumes(); }
function volumes() { audio.setVolume('music', settings.music); audio.setVolume('sfx', settings.sfx); if (theatre) theatre.speed = (7 + settings.speed * 2.6) * 1.5; }

// ------------------------------------------------------------------ choosing a song
async function songBuffer(id) { const b = await audio.load(`songs/${id}.mp3`); if (!lags.has(id)) lags.set(id, decoderLag(b, charts.get(id).anchor).lag); return b; }
function hush() { if (preview && audio.ctx) { const t = audio.ctx.currentTime; preview.gain.gain.cancelScheduledValues(t); preview.gain.gain.setTargetAtTime(0, t, 0.15); preview.src.stop(t + 0.8); } preview = null; }
async function listen() {
  if (SIM || !audio.ctx) return; const s = songs[index]; hush(); let buf; try { buf = await songBuffer(s.id); } catch { return; } if (screen !== 'select' || songs[index].id !== s.id || preview) return;
  const c = charts.get(s.id), lag = lags.get(s.id), from = c.offset + lag + Math.round((c.duration * 0.36 - c.offset) / (c.period * 4)) * c.period * 4, src = audio.ctx.createBufferSource(), gain = audio.ctx.createGain(); src.buffer = buf; src.loop = true; src.loopStart = from; src.loopEnd = Math.min(buf.duration - 0.1, from + c.period * 64); gain.gain.value = 0.0001; src.connect(gain).connect(audio.music); const at = audio.ctx.currentTime + 0.05; src.start(at, from); gain.gain.setTargetAtTime(0.75, at, 0.35); preview = { src, gain, at, from, chart: c, lag };
}
/** Where the preview is, or a silent stand-in, so notes ride by to something. */
function loiter(dt) { if (preview) { const len = preview.src.loopEnd - preview.src.loopStart, h = audio.ctx.currentTime - audio.latency() - preview.at; return { t: h < 0 ? preview.from + h : preview.from + (h % len), chart: preview.chart, lag: preview.lag, sound: true }; } idle = (idle + dt) % 60; return { t: 20 + idle, chart: charts.get(songs[index].id), lag: 0, sound: false }; }

function choose(i, sound = true) {
  index = (i + songs.length) % songs.length; const s = songs[index], b = bests[`${s.id}:${diff}`], w = shows[`${s.id}:${diff}`]; prefs.song = index; save('pulse.prefs', prefs); theatre.theme(s, screen === 'loading'); document.documentElement.style.setProperty('--a', s.theme.a); document.documentElement.style.setProperty('--b', s.theme.b); attract = null;
  $('s-title').textContent = s.title; $('s-meta').textContent = `${s.genre}, ${Math.round(s.bpm)} BPM, ${Math.floor(s.duration / 60)}:${String(Math.round(s.duration % 60)).padStart(2, '0')}`; $('s-best').textContent = b ? `Best ${num(b.score)}, grade ${b.grade}${b.ap ? ', all perfect' : b.fc ? ', full combo' : ''}${w ? `. Best show ${num(w.total)}` : ''}` : `${s.counts[diff]} notes, not played yet`;
  $('covers').innerHTML = songs.map((o, k) => `<button type="button" role="radio" aria-checked="${k === index}" data-song="${k}" aria-label="${o.title}"><img src="art/${o.id}.webp" alt=""></button>`).join(''); $('levels').innerHTML = DIFFS.map((d) => { const r = bests[`${s.id}:${d}`]; return `<button type="button" role="radio" aria-checked="${d === diff}" data-diff="${d}"><b>${NAME[d]}</b><span>Level ${s.levels[d]}${r ? `, ${r.grade}` : ''}</span></button>`; }).join('');
  if (sound) play('whoosh', { volume: 0.3, rate: 1.4 }); if (screen === 'select') listen();
}
const level = (d) => { diff = d; prefs.diff = d; save('pulse.prefs', prefs); play('click', { volume: 0.5 }); choose(index, false); };
function select() { clock.stop(); run = null; theatre.look('select'); show('select'); choose(index, false); }
function title() { hush(); theatre.look('title'); show('title'); }

// ------------------------------------------------------------------ playing
async function begin() {
  if (busy) return; busy = true; unlock(); hush(); const s = songs[index], chart = charts.get(s.id); if (!AUTO) played('pulse', s.title); let buf = null, lag = 0; show('wait'); $('wait-name').textContent = s.title; if (!SIM) { try { buf = await songBuffer(s.id); } catch { busy = false; select(); say('That song did not load. Try again.'); return; } lag = lags.get(s.id); }
  clock.stop(); const game = new Show(chart, diff, lag); run = { song: s, diff, game, beats: beatTimes(chart, lag), k: 0, shown: 0, failedAt: null, ended: false, counted: null, auto: new Map() }; for (let l = 0; l < 4; l++) held[l] = 0; fingers.clear(); keys.clear(); seen = {}; $('judge').className = ''; theatre.play(game); theatre.look('play'); show('play'); $('how').classList.toggle('on', prefs.played === 0 && !AUTO); cls('hud', 'easy', diff === 'easy'); draw(0.016, true); play('whoosh', { volume: 0.5 }); clock.start(buf, 2.2); busy = false;
}
function down(lane, ts) { if (screen !== 'play' || !run || AUTO || run.failedAt != null) return; held[lane]++; if (settings.hitSounds && !SIM) audio.tick({ freq: 1400 + lane * 160, volume: 0.16, decay: 0.035 }); run.game.press(lane, clock.at(ts)); }
function up(lane, ts) { if (!run) return; held[lane] = Math.max(0, held[lane] - 1); if (!held[lane]) run.game.release(lane, clock.at(ts)); }
function drop() { if (screen !== 'play' || !run) return; const t = clock.now(); if (!run.game.letGo(t) && !AUTO && !run.game.drop) again('charge', 'no'); }

function hear(list, t) { for (const e of list) switch (e.type) {
  case 'judge': { if (e.kind === 'miss') { if (e.part === 'head') { play('miss', { volume: 0.35 }); if (settings.vibrate && !SIM) buzz([18]); } } else if (settings.vibrate && !SIM && e.part === 'head') buzz(e.kind === 'perfect' ? 6 : 4); if (e.part === 'tail' && e.kind === 'perfect') break; $('judge').className = ''; void $('judge').offsetWidth; $('judge').className = `on ${e.kind}`; $('j-word').textContent = { perfect: 'Perfect', great: 'Great', good: 'Good', miss: 'Miss' }[e.kind]; $('j-when').textContent = settings.earlyLate && e.part === 'head' && (e.kind === 'great' || e.kind === 'good') ? (e.dt < 0 ? 'early' : 'late') : ''; break; }
  case 'fever': cls('hud', 'fever', e.on); if (e.on) { play('fever', { volume: 0.7 }); say('Fever'); if (settings.vibrate && !SIM) buzz('success'); } break; case 'zap': play('miss', { volume: 0.6, rate: 0.7 }); $('judge').className = ''; void $('judge').offsetWidth; $('judge').className = 'on miss'; $('j-word').textContent = 'Dead ring'; $('j-when').textContent = 'leave those alone'; if (settings.vibrate && !SIM) buzz([40, 30, 40]); break;
  case 'drop': cls('hud', 'drop', e.on); if (e.on) { say('The Drop'); play('fever', { volume: 0.9, rate: 0.75 }); if (settings.vibrate && !SIM) buzz([20, 30, 60]); } else if (e.paid) say(`+${num(e.paid)}`); break; case 'fail': run.failedAt = t; clock.fadeOut(1.6, true); break;
} }

function draw(dt, force) {
  const g = run.game, j = g.judge; run.shown += (g.total - run.shown) * Math.min(1, dt * 12); if (force) run.shown = 0; text('score', num(run.shown)); text('acc', `${(j.accuracy * 100).toFixed(1)}%`); fill('life', j.hp / 100); cls('life', 'low', j.hp < 30); fill('charge', g.drop ? (g.drop.to - g.now) / (g.drop.to - g.drop.from) : g.charge / FULL); cls('charge', 'ready', g.ready); cls('b-drop', 'ready', g.ready); if (seen.combo !== j.combo) { seen.combo = j.combo; $('combo').textContent = j.combo >= 4 ? j.combo : ''; again('combo', 'pop'); } $('through').style.setProperty('--k', Math.max(0, Math.min(1, clock.now() / run.game.chart.duration)).toFixed(4));
}

/** A run is saved the moment its last note is judged, so leaving during the tail can't lose it. */
function commit() {
  if (!run) return null; if (run.counted) return run.counted; const g = run.game; g.judge.update(Infinity); const r = g.result(), key = `${run.song.id}:${run.diff}`; if (AUTO) return (run.counted = { r, isNew: false }); const { record, isNew } = mergeBest(bests[key], r); if (record) { bests[key] = record; save('pulse.best', bests); } const old = shows[key]; let best = false; if (!r.failed && (!old || r.total > old.total)) { best = true; shows[key] = { total: r.total, bonus: r.bonus }; save('pulse.show', shows); } prefs.played++; save('pulse.prefs', prefs);
  Profile.award('pulse', r.failed ? 5 : 10 + 5 * r.stars, { clears: r.failed ? 0 : 1, gradeA: !r.failed && ['A', 'S', 'S+'].includes(r.grade) ? 1 : 0, combo: r.maxCombo }); return (run.counted = { r, isNew: isNew || best });
}
function finish() {
  if (!run || run.ended) return; run.ended = true; const { r, isNew } = commit(); run.result = r; $('r-cover').src = `art/${run.song.id}.webp`; $('r-song').textContent = `${run.song.title}, ${NAME[run.diff]}`; $('r-grade').textContent = r.grade; $('r-head').textContent = r.failed ? 'The lights went out' : r.allPerfect ? 'All perfect' : r.fullCombo ? 'Full combo' : isNew ? 'Your best show yet' : 'Good show'; $('r-total').textContent = num(r.total); $('r-sum').textContent = `${num(r.score)} for the notes, ${num(r.bonus)} from ${r.drops === 1 ? 'one Drop' : `${r.drops} Drops`}`;
  $('r-list').innerHTML = [['Perfect', r.counts.perfect], ['Great', r.counts.great], ['Good', r.counts.good], ['Miss', r.counts.miss], ['Longest combo', r.maxCombo], ['Accuracy', `${(r.accuracy * 100).toFixed(2)}%`], ['Early, late', `${r.early}, ${r.late}`], ['Clean bars', r.bars]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join(''); show('results'); clock.fadeOut(1.5); if (!r.failed) play('fanfare', { volume: 0.8 }); else play('stamp', { volume: 0.7 });
}
function pause() { if (screen !== 'play' || !run || run.ended) return; clock.pause(); show('paused'); }
async function resume() { if (screen !== 'paused') return; show('play'); for (const n of ['3', '2', '1']) { $('count').textContent = n; await new Promise((r) => setTimeout(r, SIM ? 60 : 450)); if (screen !== 'play') { $('count').textContent = ''; return; } } $('count').textContent = ''; for (let l = 0; l < 4; l++) held[l] = 0; fingers.clear(); keys.clear(); clock.resume(); }

// ------------------------------------------------------------------ each frame
let attract = null;
function autoplay(t) { const g = run.game, j = g.judge; for (let l = 0; l < 4; l++) { const n = j.byLane[l][j.cursor[l]]; if (n && !n.head && t >= n.t) { g.press(l, n.t); held[l] = 1; run.auto.set(l, n.len > 0 ? n.t + n.len : n.t + 0.07); } const u = run.auto.get(l); if (u != null && t >= u) { held[l] = 0; run.auto.delete(l); } } if (g.ready && (g.energy(t) > 0.72 || t > g.last - 14)) g.letGo(t); }
function frame(now) {
  if (!quality.pace(now, screen === 'paused' ? 10 : screen === 'play' || calib ? 0 : quality.menuFps)) return; const dt = Math.min(0.1, last ? (now - last) / 1000 : 0.016); last = now; if (screen === 'play') quality.sample(); if (SIM) clock.tick(dt); audio.spectrum(spec);
  if (run && ['play', 'paused', 'results'].includes(screen)) {
    const g = run.game, t = clock.now(); let kick = 0; if (screen === 'play' && !run.ended) {
      if (AUTO) { for (let s = (run.at ?? t) + 0.01; s < t; s += 0.01) { autoplay(s); if (run.failedAt == null) g.update(s - clock.inputOffset); } run.at = t; autoplay(t); } if (run.failedAt == null) g.update(t - clock.inputOffset); if (g.judge.finished && !g.judge.failed) commit(); const evs = g.events.splice(0); if (evs.length) { theatre.events(evs); hear(evs, t); }
      while (run.k < run.beats.length && run.beats[run.k] <= t) { kick = Math.round(g.beat(run.beats[run.k]) - g.chart.downbeat) % 4 === 0 ? 1 : 0.6; run.k++; } draw(dt); if (t > 9) $('how').classList.remove('on'); if (run.failedAt != null ? t > run.failedAt + 1.6 : t > g.last + 1.8 || t > g.chart.duration - 0.2) finish();
    } theatre.update(dt, t, { kick, phase: g.beat(t), notes: g.notes, dead: g.static, held, energy: g.energy(t), spectrum: spec, sound: !SIM && !!audio.ctx, running: screen === 'play', rate: SIM || 1 });
  } else { const p = loiter(dt), c = p.chart; if (attract?.id !== c.id || attract.lag !== p.lag) attract = { id: c.id, lag: p.lag, notes: c.charts.normal.map(([t, lane, len], i) => ({ i, t: t + p.lag, lane, len, head: null, tail: null })) }; const b = (p.t - c.offset - p.lag) / c.period, k = Math.floor(b), kick = k !== beatK ? ((k - c.downbeat) % 4 === 0 ? 1 : 0.55) : 0; beatK = k; theatre.update(dt, p.t, { kick, phase: b, notes: attract.notes.filter((n) => n.t + n.len > p.t && n.t < p.t + 5), dead: [], held: [], energy: c.energy[Math.max(0, k)] ?? 0.5, spectrum: spec, sound: p.sound, running: true }); }
  stage.render();
}

// ------------------------------------------------------------------ settings, calibration, controls
const ms = (v) => `${v > 0 ? '+' : ''}${Math.round(v)} ms`;
function sync() { for (const [id, k] of [['i-speed', 'speed'], ['i-music', 'music'], ['i-sfx', 'sfx'], ['i-offset', 'inputOffset']]) $(id).value = settings[k]; $('i-hits').checked = settings.hitSounds; $('i-el').checked = settings.earlyLate; $('i-vib').checked = settings.vibrate !== false; $('l-vib').hidden = !canVibrate; $('i-calm').checked = !!settings.calm; $('o-offset').textContent = ms(settings.inputOffset); clock.inputOffset = settings.inputOffset / 1000; theatre.calmCamera = !!settings.calm; volumes(); }
function calibrate() { unlock(); hush(); const P = 0.6, first = audio.ctx.currentTime + 0.8, ticks = Array.from({ length: 16 }, (_, k) => first + k * P), tc = new SongClock(audio); ticks.forEach((t, k) => audio.tick({ when: t, freq: k % 4 ? 1500 : 2200, volume: 0.5, decay: 0.05 })); calib = { ticks, taps: [], heard: (ts) => tc._heardCtxAt(ts) }; $('c-text').textContent = 'Tap, or press any key, on every click. There are 16.'; const look = () => { if (!calib) return; const now = calib.heard(performance.now()); $('c-lamp').classList.toggle('on', ticks.some((t) => now >= t && now < t + 0.12)); if (now < ticks[15] + 0.8) requestAnimationFrame(look); else settle(); }; look(); }
function tap(ts) { if (!calib) return; const h = calib.heard(ts), near = calib.ticks.reduce((a, t) => (Math.abs(t - h) < Math.abs(a - h) ? t : a), calib.ticks[0]); if (Math.abs(near - h) < 0.3) calib.taps.push(h - near); }
function settle() { const taps = calib.taps.slice(3).sort((a, b) => a - b); calib = null; $('c-lamp').classList.remove('on'); if (taps.length < 6) { $('c-text').textContent = 'Too few taps to tell. Try again.'; return; } settings.inputOffset = Math.max(-150, Math.min(150, Math.round(taps[taps.length >> 1] * 1000))); save('pulse.settings', settings); sync(); $('c-text').textContent = `You tap ${ms(settings.inputOffset)} from the click. Saved.`; }

function wire() {
  $('start').onclick = () => { unlock(); select(); }; $('s-back').onclick = title; $('covers').onclick = (e) => { const b = e.target.closest('[data-song]'); if (b) { if (+b.dataset.song === index) begin(); else { choose(+b.dataset.song); $('covers').children[index].focus({ preventScroll: true }); } } }; $('levels').onclick = (e) => { const b = e.target.closest('[data-diff]'); if (b) level(b.dataset.diff); }; $('s-play').onclick = begin; $('pause').onclick = pause; $('p-resume').onclick = resume; $('p-again').onclick = () => { clock.resume(); begin(); }; $('p-quit').onclick = () => { clock.resume(); select(); }; $('r-again').onclick = begin; $('r-songs').onclick = select; $('b-drop').addEventListener('pointerdown', (e) => { e.preventDefault(); drop(); });
  $('open-set').onclick = () => { sync(); show('settings'); }; $('close-set').onclick = () => { if (calib) { calib = null; } show('select'); listen(); }; $('c-go').onclick = calibrate; const set = (id, k, f) => $(id).addEventListener('input', (e) => { settings[k] = f(e.target); save('pulse.settings', settings); sync(); }); for (const [id, k] of [['i-speed', 'speed'], ['i-music', 'music'], ['i-sfx', 'sfx'], ['i-offset', 'inputOffset']]) set(id, k, (t) => +t.value); for (const [id, k] of [['i-hits', 'hitSounds'], ['i-el', 'earlyLate'], ['i-vib', 'vibrate'], ['i-calm', 'calm']]) set(id, k, (t) => t.checked); sync();
  canvas.addEventListener('pointerdown', (e) => { if (screen !== 'play') return; e.preventDefault(); const [a, b] = theatre.edges(), lane = Math.max(0, Math.min(3, Math.floor(((e.clientX - a) / (b - a)) * 4))); fingers.set(e.pointerId, lane); try { canvas.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ } down(lane, e.timeStamp); }); const lift = (e) => { const l = fingers.get(e.pointerId); if (l == null) return; fingers.delete(e.pointerId); up(l, e.timeStamp); }; canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift); addEventListener('pointerdown', (e) => { if (calib && !(e.target instanceof HTMLButtonElement)) tap(e.timeStamp); });
  addEventListener('keydown', (e) => {
    if (calib) { if (!e.repeat) tap(e.timeStamp); return; } if (screen === 'play') { if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); pause(); return; } if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) drop(); return; } const l = KEYS[e.code]; if (l == null || e.repeat) return; e.preventDefault(); keys.set(e.code, l); down(l, e.timeStamp); return; }
    if (screen === 'paused' && (e.code === 'Escape' || e.code === 'KeyP')) resume(); else if (screen === 'select') { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.code], d = { ArrowUp: 1, ArrowDown: -1 }[e.code]; if (k) { e.preventDefault(); choose(index + k); } else if (d) { e.preventDefault(); level(DIFFS[Math.max(0, Math.min(2, DIFFS.indexOf(diff) + d))]); } else if (e.code === 'Enter' && !(e.target instanceof HTMLButtonElement)) begin(); else if (e.code === 'Escape') title(); } else if (screen === 'title' && e.code === 'Enter' && !(e.target instanceof HTMLButtonElement)) $('start').click();
  }); addEventListener('keyup', (e) => { const l = keys.get(e.code); if (l == null) return; keys.delete(e.code); up(l, e.timeStamp); }); document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); }); addEventListener('blur', () => { if (!SIM) pause(); });
}

(async () => {
  try { stage = await new Stage(canvas, { tier: quality.tier, fov: 50 }).init(); } catch (err) { showLoadError('This game needs 3D graphics, and this browser can\'t start them. Turn on hardware acceleration, or try another browser.'); throw err; }
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); }; songs = await get('songs.json'); await Promise.all(songs.map(async (s) => charts.set(s.id, await get(`charts/${s.id}.json`)))); theatre = new Theatre(stage, quality.tier); theatre.songs = songs; await theatre.load(); const fit = () => stage.setSize(innerWidth, innerHeight); addEventListener('resize', fit); fit(); document.body.classList.toggle('touch', matchMedia('(pointer: coarse)').matches); index = Math.max(0, q.has('song') ? songs.findIndex((s) => s.id === q.get('song')) : Math.min(prefs.song, songs.length - 1)); if (DIFFS.includes(q.get('diff'))) diff = q.get('diff'); choose(index, false); loading.step(0.1); await theatre.warm((k) => loading.step(0.1 + 0.85 * k)); quality.onChange(() => { stage.ease(quality); fit(); }); wire(); stage.renderer.setAnimationLoop(frame); if (q.has('song') && SIM) await begin(); else title(); loading.done();
})().catch((err) => { console.error(err); showLoadError('Something went wrong while loading. Check your connection and try again.'); });

window.pulse = {
  state() { const g = run?.game, j = g?.judge; return { screen, song: songs[index]?.id, diff, t: run ? clock.now() : 0, score: j?.score ?? 0, total: g?.total ?? 0, bonus: Math.round(g?.bonus ?? 0), combo: j?.combo ?? 0, maxCombo: j?.maxCombo ?? 0, counts: j?.counts, fever: j?.fever ?? false, hp: j?.hp, charge: g?.charge, volume: g?.volume, drop: !!g?.drop, drops: g?.drops, zaps: g?.zaps, result: run?.result ?? null, lag: run?.game.lag ?? null, tier: stage?.tier, webgpu: stage?.webgpu }; },
  get game() { return run?.game; }, get theatre() { return theatre; }, get stage() { return stage; }, get clock() { return clock; }, start(id, d = 'normal') { index = songs.findIndex((s) => s.id === id); diff = d; choose(index, false); return begin(); }, drop,
};
