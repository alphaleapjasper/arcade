// The Arcade's hall, live: which exhibit you stand at, its lights, the walk between them, and what the pointer touches.
// photo.js draws; lobby.js is the interface and works before this has loaded (window.lobby holds where you are).
import { audio } from '../shared/audio.js';
import { load, save } from '../shared/store.js';
import { coarse, quality } from '../shared/quality.js';
import { pageFor } from '../shared/device.js';
import { GAMES } from './games.js';
import { Camera, Photo, ROOT } from './photo.js';
import { SONG, Tunes } from './tunes.js';

const $ = (s) => document.querySelector(s), canvas = $('#stage'), lobby = window.lobby, reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, k) => a + (b - a) * k, ease = (k) => k * k * k * (k * (k * 6 - 15) + 10), light = (h) => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2);
const FIRE = [1.815, 0.835, 0.236], SPARK = [1.61, 0.887, 0.32], EDGE = [0.30, 0.75, 1], SUN = [1.1, 1, 0.88], GAIN = 1.45, BLACK = [0, 0, 0], tint = (c, k) => c.map((v) => v * k);
/** Lamps, as shares of how bright they were photographed: at the door, and at each exhibit. */
const LIGHTS = {
  wide: { hall: 0.30, paint: 0.65, race: 0.72, sun: 1.0, key: 0.62, fire: 2.2, spark: 1.6, edge: 1.0, beam: 0.55, led: 0.95, haze: 0.17 },
  race: { hall: 0.52, race: 1.75, beam: 0.35, led: 0.60, haze: 0.16 },
  guard: { hall: 0.26, sun: 0.82, fire: 2.1, beam: 0.30, led: 0.55, haze: 0.30 },
  fuse: { hall: 0.27, key: 0.80, spark: 2.0, edge: 0.9, beam: 0.35, led: 0.60, haze: 0.15 },
  paintball: { hall: 0.18, paint: 0.85, beam: 0.14, led: 0.20, haze: 0.12 },
  pulse: { hall: 0.05, edge: 1.8, beam: 1.0, led: 1.0, haze: 0.60 },
};
const DIMS = { racer: ['race'], guard: ['sun', 'fire'], fuse: ['key', 'spark'], pulse: ['led', 'edge', 'beam'], paintball: ['paint'] };             // whose lamps are whose, for the wide view
const FOCUS = { wide: [0.5, 0.58], race: [0.62, 0.5], guard: [0.57, 0.46], fuse: [0.6, 0.46], pulse: [0.5, 0.46], paintball: [0.61, 0.42], paintball_tall: [0.5, 0.505], wide_tall: [0.5, 0.55], race_tall: [0.5, 0.42], guard_tall: [0.5, 0.42], fuse_tall: [0.5, 0.42], pulse_tall: [0.5, 0.42] };
const SWAY = { wide: [0.42, 0.16], race: [0.16, 0.06], guard: [0.24, 0.09], fuse: [0.28, 0.10], pulse: [0.30, 0.10], paintball: [0.14, 0.055] };          // metres the camera leans with the pointer
/** Each exhibit's box in the hall: corner to corner, in metres. */
const BOXES = { racer: [[3.4, 6.4, 0], [8.8, 12, 1.9]], fuse: [[3.6, 23, 0], [12, 30, 7]], guard: [[-13, 12, 0], [-3.4, 19, 9]], pulse: [[-9, 45, 0], [9, 53, 9.6]], paintball: [[-3.55, 5.16, 0], [0, 7.92, 3.23]] };
const FUSE_TIP = [4.33, 24.61, 2.72];
const TOPS = [-8.8, -6.6, -4.4, -2.2, 2.2, 4.4, 6.6, 8.8], LOWS = [-7.25, -4.35, -1.45, 1.45, 4.35, 7.25];

const photo = new Photo(canvas), tunes = new Tunes(), prefs = load('gallery', { sound: true }), book = await fetch(`${ROOT}hall.json`).then((r) => r.json());
const theme = SONG.theme.map(light), bars = new Float32Array(16), averages = Object.fromEntries(GAMES.map((g) => [g.id, [0, 1, 2].map(() => [0.2, 0.2, 0.2])]));
let tall = false, here = null, coming = null, time = 0, last = 0, hovered = null, cardHover = null, leaving = null, wall = { from: 'racer', to: 'racer', k: 1 }, gestured = false, pointerType = 'mouse', started = 0;
const views = new Map(), loading = new Map(), look = { x: 0, y: 0, tx: 0, ty: 0 }, aim = { index: lobby.index };

// ------------------------------------------------------------------ pictures
const nameOf = (i) => (i < 0 ? 'wide' : GAMES[i].view) + (tall ? '_tall' : ''), shrink = () => [0.5, 0.75, 1][quality.tier] * (coarse && quality.tier < 2 ? 0.9 : 1), keepViews = () => (coarse ? 2 : quality.tier >= 2 ? 4 : 3);
function view(name) {
  const had = views.get(name); if (had) { views.delete(name); views.set(name, had); return Promise.resolve(had); }
  if (!loading.has(name)) loading.set(name, photo.load(name, book[name], shrink()).then((v) => { views.set(name, v); loading.delete(name); const pinned = new Set([here?.view.name, coming?.view?.name, name, tall ? '' : 'wide']); for (const [k, q] of views) { if (views.size <= keepViews()) break; if (!pinned.has(k)) { photo.free(q); views.delete(k); } } return v; }, (err) => { loading.delete(name); throw err; }));
  return loading.get(name);
}
const picture = (src) => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error(src)); im.src = src; });
/** The big screen's pictures, and what colour of light each third of them gives. */
async function screens() {
  for (const g of GAMES) {
    const im = await picture(`gallery/screen/${g.id}.webp`).catch(() => null); if (!im) continue; photo.wall(g.id, im);
    const c = Object.assign(document.createElement('canvas'), { width: 3, height: 1 }).getContext('2d', { willReadFrequently: true }); c.imageSmoothingQuality = 'high'; const step = Object.assign(document.createElement('canvas'), { width: 48, height: 16 }), s = step.getContext('2d'); s.drawImage(im, 0, 0, 48, 16); c.drawImage(step, 0, 0, 3, 1);
    const d = c.getImageData(0, 0, 3, 1).data; averages[g.id] = [0, 1, 2].map((i) => { const v = [0, 1, 2].map((k) => (d[i * 4 + k] / 255) ** 2), m = Math.max(...v, 0.001), up = Math.min(1.9, 0.42 / m); return v.map((x) => (m * (x / m) ** 1.5) * up); });
  }
}

// ------------------------------------------------------------------ where you stand
/** One unbroken shot from the wide picture to the close one: how far each camera travels, and how the exhibit crosses the screen. */
function matched(wide, close, id) {
  const a = wide.view.camera.place(mid(id)), b = close.view.camera.place(mid(id)), f = close.view.camera.F[0] / wide.view.camera.F[0], still = (p, q) => { const c = p.view.camera.crop(photo.size[0] / photo.size[1], FOCUS[p.view.name]); return [(q[0] - c[0]) / c[2], (q[1] - c[1]) / c[3]]; }, pa = still(wide, a), pb = still(close, b);
  return (e) => { const at = [0, 1].map((i) => mix(pa[i], pb[i], e)); return { wide: [0, (a[2] - b[2] / f) * e, a, at.map((v, i) => v - pa[i])], close: [0, -(a[2] * f - b[2]) * (1 - e), b, at.map((v, i) => v - pb[i])], at }; };
}
const place = (v) => ({ view: v, lamps: { ...LIGHTS[v.kind], ...Object.fromEntries(Object.keys(LIGHTS[v.kind]).map((k) => [k, 0])) }, on: 0 });
const mid = (id) => { const [a, b] = BOXES[id]; return a.map((v, i) => (v + b[i]) / 2); };
/** Walks to an exhibit, or back to the door (-1). */
async function show(i, fast = false) {
  aim.index = i; const name = nameOf(i); document.body.classList.toggle('waiting', !views.has(name)); let v; try { v = await view(name); } catch (err) { console.warn('hall:', err); return; } finally { if (aim.index === i) document.body.classList.remove('waiting'); }
  if (aim.index !== i) return; if (here?.view === v) { coming = null; return; } if (!here || fast || reduced) { here = place(v); here.index = i; coming = null; return; }
  if (coming) { here = coming.to; } const to = place(v); to.index = i; const into = here.index < 0 && i >= 0, out = here.index >= 0 && i < 0, side = Math.sign(i - here.index);
  coming = { to, view: v, t: 0, into, out, side, match: into ? matched(here, to, GAMES[i].id) : out ? matched(to, here, GAMES[here.index].id) : null }; sound('walk');
}
function go(id) { if (leaving) return; const g = GAMES.find((x) => x.id === id), page = g && pageFor(g); if (!page) return; if (reduced || !here) { location.href = page; return; } leaving = { page, t: 0 }; document.body.classList.add('leaving'); sound('go'); }
addEventListener('pageshow', (e) => { if (!e.persisted) return; leaving = null; document.body.classList.remove('leaving'); });

// ------------------------------------------------------------------ light
const wave = (t, i) => 0.42 + 0.72 * Math.max(0, Math.cos(t * 0.75 - i * 1.15)) ** 3, flicker = (t) => 0.86 + 0.10 * Math.sin(t * 9.1) * Math.sin(t * 5.3 + 1) + 0.09 * Math.sin(t * 17.3 + 2 * Math.sin(t * 3.1));
function wallLight(id, beat) { if (id !== 'pulse') return averages[id]; const [a, b] = theme, k = 0.20 + 0.26 * beat; return [a.map((v, i) => mix(v, b[i], 0.15) * k), a.map((v, i) => (mix(v, [1, 0.55, 0.2][i], 0.45)) * k * 1.2), a.map((v, i) => mix(v, b[i], 0.85) * k)]; }
function lamps(p, dt) {
  const base = LIGHTS[p.view.kind], hot = p.view.kind === 'wide' ? hovered || cardHover : null; p.on = Math.min(1, p.on + dt / 1.5);
  for (const k of Object.keys(base)) {
    let want = base[k]; if (hot) { const mine = DIMS[hot].includes(k); want *= mine ? 1.35 : k === 'hall' ? 0.55 : k === 'haze' ? 1 : 0.30; }
    const order = { hall: 0, haze: 0, led: 0.12, edge: 0.2, beam: 0.25, race: 0.30, key: 0.30, paint: 0.26, sun: 0.34, fire: 0.42, spark: 0.5 }[k] ?? 0; if (p.on < order) want *= k === 'hall' ? 0.6 : 0; p.lamps[k] += (want - p.lamps[k]) * Math.min(1, dt * (p.on < 1 ? 6 : 4.5));
  }
}
function beams(p, beat, count) {
  const k = p.lamps.beam * (0.40 + 0.85 * beat), t = time, busy = p.view.kind === 'pulse' ? 1 : 0.55, list = [], n = [6, 10, 14][quality.tier]; if (k < 0.004) return list; const swap = count >> 2 & 1;
  TOPS.forEach((x, i) => { const to = [x * 0.8 + Math.sin(t * 0.55 * busy + i * 0.9) * 6, 34 - 5 * Math.sin(t * 0.43 * busy + i * 0.6), 0], d = to.map((v, j) => v - [x, 47.2, 9.5][j]), l = Math.hypot(...d); list.push({ at: [x, 47.2, 9.5], dir: d.map((v) => v / l), spread: 0.030, power: k * 0.75, colour: theme[(i + swap) & 1].map((v) => v * 0.9 + 0.05) }); });
  LOWS.forEach((x, i) => { const d = [Math.sin(t * 0.7 * busy + i * 1.05) * 0.75, -0.45 - 0.2 * Math.cos(t * 0.5 + i), 1], l = Math.hypot(...d); list.push({ at: [x, 52.6, 2.15], dir: d.map((v) => v / l), spread: 0.026, power: k * 0.9, colour: theme[(i + 1 + swap) & 1].map((v) => v * 0.9 + 0.05) }); });
  return list.sort((a, b) => Math.abs(a.at[0]) - Math.abs(b.at[0])).slice(0, n);
}
/** Turns the lamps into what each photograph is multiplied by. */
function mixes(p, beat) {
  const L = p.lamps, f = flicker(time), a = wallLight(wall.from, beat), b = wallLight(wall.to, beat), led = [0, 1, 2].map((i) => [0, 1, 2].map((c) => mix(a[i][c], b[i][c], wall.k) * (GAIN / 2.6) * L.led)), white = (k) => [k, k, k];
  const edge = tint(EDGE, (L.edge ?? 1) * (0.75 + 0.5 * beat)), beam = tint(theme[0].map((v, i) => mix(v, theme[1][i], 0.5) + 0.1), L.beam * (0.4 + beat) * 2.2), m = { led };
  if (p.view.kind === 'wide') Object.assign(m, { hall: tint([1, 0.96, 0.90], L.hall), race: white(L.race), paint: white(L.paint), sun: tint(SUN, L.sun), key: white(L.key), fire: [tint(FIRE, L.fire * f), tint(SPARK, L.spark * f), tint(EDGE, L.edge)] });
  if (p.view.kind === 'paintball') Object.assign(m, { rest: white(L.hall), paint: white(L.paint) });
  if (p.view.kind === 'race') Object.assign(m, { rest: white(L.hall) }, Object.fromEntries([0, 1, 2].map((i) => [`bar${i}`, white(L.race * wave(time, i))])));
  if (p.view.kind === 'guard') Object.assign(m, { rest: white(L.hall), sun: tint(SUN, L.sun), fire: white(L.fire * f) });
  if (p.view.kind === 'fuse') Object.assign(m, { rest: white(L.hall), key: white(L.key), fire: [tint(SPARK, L.spark * (0.55 + 0.6 * Math.random())), beam, edge] });
  if (p.view.kind === 'pulse') Object.assign(m, { rest: white(L.hall), fire: [edge, beam, tint(SUN, L.hall)] });
  const h = L.haze, air = [[tint(SUN, (L.sun ?? 0.3) * h * 1.6), tint(FIRE, ((L.fire ?? 0.8) * f + (L.spark ?? 0) * 0.3) * h), white(((L.race ?? 0.2) * 0.5 + (L.key ?? 0.2) * 0.4) * h)], led.map((c) => tint(c, h * 2.4))];
  return { mix: m, air };
}

// ------------------------------------------------------------------ one frame
function camera(p, extra) {
  const c = p.view.camera, sway = SWAY[p.view.kind], drift = reduced ? 0 : 1, shape = photo.size[0] / photo.size[1];
  const move = [look.x * sway[0] + drift * sway[0] * 0.28 * Math.sin(time * 0.21) + extra[0], look.y * sway[1] + drift * sway[1] * 0.35 * Math.sin(time * 0.17 + 1), extra[1] + drift * 0.05 * Math.sin(time * 0.13)];
  const crop = c.crop(shape, FOCUS[p.view.name]); if (extra[3]) { crop[0] -= extra[3][0] * crop[2]; crop[1] -= extra[3][1] * crop[3]; }
  return { crop, move, centre: (extra[2] || FOCUS[p.view.name]).slice(0, 2), frame: extra[3] ? 1 : 0, goal: extra[3] ? 1.12 / extra[2][2] : 9 };
}
function paint(p, into, extra, beat) {
  const { mix: m, air } = mixes(p, beat.hit), s = camera(p, extra); p.seen = s;
  photo.draw(p.view, { ...s, mix: m, air, time, wall: [wall.from, wall.to], wallMix: wall.k, show: wall.to === 'pulse' ? wall.k : wall.from === 'pulse' ? 1 - wall.k : 0, beat: beat.hit, gain: GAIN * Math.min(1, p.lamps.led * 1.2), theme, bars, beams: beams(p, beat.hit, beat.count), dust: [0.3, 0.6, 1][quality.tier], sparks: p.lamps.spark ?? 0 }, into);
}
function frame(now) {
  requestAnimationFrame(frame); if (photo.lost || document.hidden) return; if (!quality.pace(now, leaving || coming || lobby.dragging ? 0 : quality.menuFps)) return;
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; time += dt; started += dt; quality.sample(dt); if (!here) return;
  const k = 1 - Math.exp(-dt * 3.2); look.x += ((reduced ? 0 : look.tx) - look.x) * k; look.y += ((reduced ? 0 : look.ty) - look.y) * k;
  const b = tunes.beat(time), beat = { hit: Math.exp(-b.phase * 4.2) * (here.view.kind === 'pulse' || coming?.to.view.kind === 'pulse' ? 1 : 0.55), count: b.count }; tunes.bars(time, bars);
  // the big screen: the game you're at, the one you point at, or each in turn
  const at = coming ? coming.to.index : here.index, want = at >= 0 ? GAMES[at].id : hovered || cardHover || GAMES[Math.floor(started / 8 + 3) % GAMES.length].id; if (wall.k >= 1 && want !== wall.to) wall = { from: wall.to, to: want, k: 0 }; wall.k = Math.min(1, wall.k + dt / 0.9);
  lamps(here, dt); if (LIGHTS[here.view.kind].spark || coming?.to.lamps.spark) photo.burn(dt, FUSE_TIP, Math.min(1.2, here.lamps.spark ?? coming?.to.lamps.spark ?? 0));
  const drag = lobby.dragging || Math.abs(lobby.offset - lobby.target) > 0.002 ? clamp(lobby.offset - lobby.index, -1, 1) : 0; let post = { time, lift: 1.36, bloom: 0.085 };
  if (coming) {
    const c = coming; c.t += dt / (c.into || c.out ? 1.55 : 1.25); lamps(c.to, dt); const t = Math.min(1, c.t), e = ease(t), v = Math.sin(t * Math.PI) ** 2; let from, to, centre = [0.5, 0.5];
    if (c.match) { const m = c.match(c.into ? e : 1 - e); [from, to] = c.into ? [m.wide, m.close] : [m.close, m.wide]; centre = m.at; } else { from = [c.side * 0.75 * e, 0]; to = [-c.side * 0.75 * (1 - e), 0]; }
    paint(here, photo.a, from, beat); paint(c.to, photo.b, to, beat); const across = c.into || c.out ? 0 : c.side * 0.13 * v;
    Object.assign(post, { mixed: c.match ? ease(clamp((e - 0.22) / 0.56, 0, 1)) : clamp((e - 0.30) / 0.40, 0, 1), sweep: [across, 0], zoom: c.match ? 0.11 * v : 0, centre }); if (c.t >= 1) { here = c.to; coming = null; }
  } else if (leaving) { leaving.t += dt / 0.85; const e = Math.min(1, leaving.t) ** 2; paint(here, photo.a, [0, 1.5 * e], beat); Object.assign(post, { zoom: 0.12 * e, fade: clamp((leaving.t - 0.35) / 0.6, 0, 1) }); if (leaving.t >= 1 && !leaving.gone) { leaving.gone = true; location.href = leaving.page; } }
  else { paint(here, photo.a, [drag * 0.6, 0], beat); if (drag) post.sweep = [drag * 0.03, 0]; }
  photo.show(post); label(); music();
}
/** Picture space to the canvas, 0..1. */
const spot = (p, q) => { const c = p.seen?.crop || p.view.camera.crop(photo.size[0] / photo.size[1], FOCUS[p.view.name]); return [(q[0] - c[0]) / c[2], (q[1] - c[1]) / c[3]]; };

// ------------------------------------------------------------------ pointing at things
function box(p, id) { const [a, b] = BOXES[id], pts = []; for (let i = 0; i < 8; i++) { const q = p.view.camera.place([0, 1, 2].map((j) => (i >> j & 1 ? b[j] : a[j]))); if (q) pts.push(spot(p, q)); } return pts.length ? [Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))] : null; }
function pick(x, y) { if (!here || coming || leaving) return null; const p = [x / innerWidth, y / innerHeight], ids = here.index < 0 ? ['paintball', 'racer', 'fuse', 'guard', 'pulse'] : [GAMES[here.index].id]; return ids.find((id) => { const b = box(here, id); return b && p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3]; }) || null; }
const tag = $('#h-tag'); let tagged = null;
function label() {
  const id = here?.index < 0 && !coming && !leaving ? hovered || cardHover : null; if (id !== tagged) { tagged = id; tag.classList.toggle('on', !!id); if (id) { const g = GAMES.find((x) => x.id === id); tag.className = `h-tag on ${g.face}`; tag.innerHTML = `<b>${g.title}</b><span>${g.kind}</span>`; } }
  if (id) { const b = box(here, id), x = clamp((b[0] + b[2]) / 2, 0.08, 0.92), y = clamp(b[1] - 0.012, 0.13, 0.8); tag.style.transform = `translate(${(x * innerWidth).toFixed(1)}px, ${(y * innerHeight).toFixed(1)}px) translate(-50%, -100%)`; }
}
canvas.addEventListener('pointermove', (e) => { pointerType = e.pointerType; if (e.pointerType !== 'mouse') return; look.tx = e.clientX / innerWidth * 2 - 1; look.ty = 1 - e.clientY / innerHeight * 2; hovered = pick(e.clientX, e.clientY); canvas.style.cursor = hovered ? 'pointer' : ''; if (hovered && here.index < 0) view(nameOf(GAMES.findIndex((g) => g.id === hovered))).catch(() => {}); });
canvas.addEventListener('pointerleave', () => { hovered = null; look.tx = look.ty = 0; });
canvas.addEventListener('click', (e) => { if (lobby.dragged) return; const id = pick(e.clientX, e.clientY); if (!id) return; if (here.index < 0) lobby.select(GAMES.findIndex((g) => g.id === id)); else lobby.go(id); });
addEventListener('deviceorientation', (e) => { if (e.gamma == null || pointerType === 'mouse') return; look.tx = clamp(e.gamma / 28, -1, 1); look.ty = clamp((45 - e.beta) / 40, -1, 1); });

// ------------------------------------------------------------------ sound
const soundButton = $('#sound'), paintSound = () => { soundButton.classList.toggle('off', !prefs.sound); soundButton.setAttribute('aria-label', prefs.sound ? 'Sound on' : 'Sound off'); };
paintSound(); soundButton.addEventListener('click', () => { prefs.sound = !prefs.sound; save('gallery', prefs); paintSound(); });
for (const k of ['pointerdown', 'keydown']) addEventListener(k, () => { audio.unlock(); gestured = true; }, { capture: true });
function music() { const i = coming ? coming.to.index : here.index; tunes.play(prefs.sound && gestured && !leaving && !document.hidden && i >= 0 ? GAMES[i].id : null); }
document.addEventListener('visibilitychange', () => { if (document.hidden) tunes.play(null); });
/** Steps in a big room: a soft rush of air, and the thud of the lamps coming on. */
function sound(kind) {
  if (!prefs.sound || !gestured || !audio.ctx) return; const { ctx } = audio, t = ctx.currentTime, out = audio.sfx || audio.music; if (!out) return;
  const n = ctx.createBufferSource(), len = Math.floor(ctx.sampleRate * 1.1), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; n.buffer = buf; const f = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = 'bandpass'; f.Q.value = 0.7; f.frequency.setValueAtTime(180, t); f.frequency.linearRampToValueAtTime(kind === 'go' ? 900 : 520, t + 0.5); f.frequency.linearRampToValueAtTime(160, t + 1.1); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.10, t + 0.4); g.gain.linearRampToValueAtTime(0.0001, t + 1.1); n.connect(f).connect(g).connect(out); n.start(t);
  if (kind === 'walk') { const o = ctx.createOscillator(), q = ctx.createGain(); o.frequency.setValueAtTime(92, t + 0.75); o.frequency.exponentialRampToValueAtTime(44, t + 0.95); q.gain.setValueAtTime(0.0001, t + 0.75); q.gain.exponentialRampToValueAtTime(0.16, t + 0.765); q.gain.exponentialRampToValueAtTime(0.0001, t + 1.15); o.connect(q).connect(out); o.start(t + 0.75); o.stop(t + 1.2); }
}

// ------------------------------------------------------------------ start
function layout() {
  const W = innerWidth, H = innerHeight, was = tall; tall = W / H < 0.82; const most = [1280, 1920, 2560][quality.tier], r = Math.min(quality.pixelRatio(), most / Math.max(W, tall ? 1 : H)); photo.resize(Math.max(2, Math.round(W * r)), Math.max(2, Math.round(H * r))); if (was !== tall && here) { here = null; coming = null; show(lobby.index, true); }
}
layout(); addEventListener('resize', layout); quality.onChange(layout);
await view(nameOf(lobby.index)); await show(lobby.index, true); screens().catch((err) => console.warn('screens:', err)); requestAnimationFrame((t) => { last = t; frame(t); requestAnimationFrame(() => document.body.classList.add('hall-on')); });
lobby.show = (i) => show(i); lobby.launch = go; lobby.point = (id) => { cardHover = id; if (id && here && !coming) view(nameOf(GAMES.findIndex((g) => g.id === id))).catch(() => {}); };
// the other exhibits come over the network once this one stands, so walking up to them is quick
setTimeout(async () => { for (const i of [-1, ...GAMES.keys()]) { const n = nameOf(i); if (views.has(n) || loading.has(n) || (tall && i < 0)) continue; for (const f of [...document.querySelectorAll('link[data-hall]')]) f.remove(); await Promise.all([...new Set(['near.webp', 'cover.webp', 'air.avif', ...Object.keys(book[n].pictures).map((k) => `${k}.avif`)])].map((f) => fetch(`${ROOT}${n}_${f}`, { priority: 'low' }).then((r) => r.blob()).catch(() => {}))); } }, 1500);

// For automated tests.
window.gallery = { state: () => ({ portals: GAMES.map((g) => ({ id: g.id, ready: !!here })), at: here ? (here.index < 0 ? 'hall' : GAMES[here.index].id) : null, moving: !!coming, leaving: !!leaving, tier: quality.tier, size: photo.size, views: [...views.keys()], wall: wall.to, lamps: here && { ...here.lamps } }), go, show: (i) => lobby.select(i), box: (id) => box(here, id), photo, hold: (t) => { time = t; }, Camera };
