// Glowguard: the page. Your maps, lanterns and Gloom in the garden, with a keeper on the road.
//   ?autoplay (&skill=0..1, &timescale=N)  plays itself   ?map=0..3   ?tier=0|1|2   ?wave=N  ?view=garden
import { Planner } from '../guard/ai.js';
import { Save } from '../guard/save.js';
import { TARGETING, makeWaves } from '../guard/rules.js';
import { Pace } from '../glowguard/pace.js';
import { Sound } from '../glowguard/sound.js';
import { Stage } from '../realm/stage.js';
import { showLoadError } from '../shared/loaderror.js';
import { loading } from '../shared/loading.js';
import { Profile } from '../shared/profile.js';
import { played } from '../shared/resume.js';
import { quality } from '../shared/quality.js';
import { load, save } from '../shared/store.js';
import { walker } from './bot.js';
import { Input } from './input.js';
import { mx, mz } from './plan.js';
import { Garden, KEEPER, MAPS, MOVES, STEP, TOWERS } from './rules.js';
import { Theatre } from './scene.js';

const $ = (id) => document.getElementById(id), q = new URLSearchParams(location.search), KINDS = Object.keys(TOWERS), auto = q.has('autoplay'), rate = Math.min(20, Math.max(0.1, +q.get('timescale') || 1));
const canvas = $('stage'), sound = new Sound(), input = new Input(canvas), pace = new Pace(STEP), NAMES = { swarm: 'Mote', runner: 'Dart', crawler: 'Crawler', wisp: 'Wisp', warden: 'Warden', brute: 'Brute', titan: 'Titan' };
const MEET = { crawler: 'Slow and stubborn. It stops to fight if you stand in its way.', runner: 'Too quick for a mortar. Cut it off, or let Pulse chase it.', swarm: 'They come in clouds. Mortars and lightning thin them.', wisp: 'It flies over your sword. Your blaze reaches it, and so do Pulse, Arc, Frost and Lance.', brute: 'It lifts both arms before it strikes. Roll, or guard just as they fall.', warden: 'Its shell turns light blows. Lance cuts through, and so does a riposte.', titan: 'It does not stop for anyone. Freeze it, shatter it, and stay out from under its fists.' };
let stage, theatre, game, screen = 'loading', planner = null, bot = null, index = 0, tick = 0, last = 0, speed = 1, armed = null, picked = null, hover = null, busy = false, result = null, warmed = false, seen = {}, met = new Set(load('guard.met', { list: [] }).list), prefs = { sound: true, calm: false, sense: 1, ...load('guard.garden', {}) };

const show = (name) => { screen = name; document.body.dataset.screen = name; input.live = name === 'play'; if (name !== 'play') input.release(); };
const text = (id, v) => { if (seen[id] !== v) { seen[id] = v; $(id).textContent = v; } }, cls = (id, c, on) => { const k = `${id}.${c}`; if (seen[k] !== !!on) { seen[k] = !!on; $(id).classList.toggle(c, !!on); } }, fill = (id, v) => { const s = Math.max(0, Math.min(1, v)).toFixed(3); if (seen[id] !== s) { seen[id] = s; $(id).style.transform = `scaleX(${s})`; } };
const say = (small, big, hold = 2400) => { $('says-small').textContent = small; $('says-big').textContent = big; $('says').classList.remove('on'); void $('says').offsetWidth; $('says').classList.add('on'); clearTimeout(say.t); say.t = setTimeout(() => $('says').classList.remove('on'), hold); };
const hint = (t) => { $('hint').textContent = t; $('hint').classList.remove('flash'); void $('hint').offsetWidth; $('hint').classList.add('flash'); };

// ------------------------------------------------------------------ screens and games
async function grow(i, opts = {}) { busy = true; document.body.classList.add('growing'); await new Promise((r) => setTimeout(r, 60)); const g = new Garden({ map: i, ...opts }); if (await theatre.plant(g, i) && warmed) await theatre.warm(); game = g; index = i; busy = false; document.body.classList.remove('growing'); return g; }
async function title() { theatre.look('title'); show('title'); await demo(0); }
async function demo(i) { await grow(i, { gold: 520 }); planner = new Planner(game, { eager: true }); bot = null; for (let k = 0; k < 260; k++) { planner.act(); game.tick({}); } theatre.look(screen === 'maps' ? 'garden' : 'title'); }
async function begin(i) {
  if (!auto) played('guard', MAPS[i].name); show('growing'); await grow(i); seen = {}; result = null; tick = 0; pace.clear(); armed = picked = null; speed = 1; planner = auto ? new Planner(game, { eager: true }) : null; bot = auto ? walker(+(q.get('skill') || 0.9)) : null;
  if (q.has('wave')) { game.gold = 900 + +q.get('wave') * 160; for (let k = 0; k < +q.get('wave') - 1; k++) { game.startWave(); game.spawning = []; } }
  theatre.look(q.get('view') === 'garden' ? 'garden' : auto ? 'keeper' : 'garden'); input.above = theatre.view === 'garden'; input.release(); show('play'); $('map-name').textContent = MAPS[i].name; dock(); panel();
  if (!auto) say(MAPS[i].name, 'Place your first lanterns', 3200);
}
function look(view) { if (!game.keeper) return; theatre.look(view); input.above = view === 'garden'; armed = picked = null; hover = null; theatre.mark(null); input.release(); if (view === 'keeper' && !input.touch && !auto) input.grab(); dock(); panel(); cls('hud', 'above', view === 'garden'); }

function finish() {
  if (result) return; const stars = game.won ? game.stars() : 0, r = auto ? {} : Save.finish(index, { won: game.won, stars, kills: game.stats.kills }); result = { won: game.won, stars, wave: game.wave, kills: game.stats.kills, parries: game.parries, shatters: game.shatters, ...r };
  const cleared = game.won ? game.waves.length : Math.max(0, game.wave - 1); if (!auto) Profile.award('guard', 3 * cleared + (game.won ? 20 : 0), { waves: cleared, wins: game.won ? 1 : 0, kills: game.stats.kills });
  $('o-title').textContent = game.won ? `${MAPS[index].name} is safe` : 'The light went out'; $('o-sub').textContent = game.won ? (stars === 3 ? 'Hardly a scratch on the crystal.' : 'The crystal still glows. A brighter one earns more stars.') : `You held until wave ${game.wave} of ${game.waves.length}. Freeze them near a mortar, and keep your blaze for the lanterns that matter.`;
  $('o-stars').innerHTML = [1, 2, 3].map((n) => `<i class="${n <= stars ? 'on' : ''}"></i>`).join(''); $('o-kills').textContent = result.kills; $('o-parry').textContent = result.parries; $('o-shatter').textContent = result.shatters; $('o-falls').textContent = game.keeper?.falls ?? 0;
  $('o-next').hidden = !(game.won && index < MAPS.length - 1); $('o-best').textContent = r.unlockedNext ? `${MAPS[index + 1].name} is open` : r.best ? 'Your best yet' : ''; show('over');
}

function maps() { $('m-list').innerHTML = MAPS.map((m, i) => { const open = Save.unlocked(i), s = Save.stars(i); return `<button type="button" data-map="${i}" ${open ? '' : 'disabled'}><b>${m.name}</b><span>${open ? `${m.waves} waves` : `Win ${MAPS[i - 1].name} first`}</span><span class="stars">${[1, 2, 3].map((n) => `<i class="${n <= s ? 'on' : ''}"></i>`).join('')}</span></button>`; }).join(''); show('maps'); theatre.look('garden'); }

// ------------------------------------------------------------------ building
const price = (k) => TOWERS[k].levels[0].cost;
function place(kind, cell) { if (!cell) return false; if (!game.canBuild(...cell)) { hint(game.towerAt(...cell) ? 'A lantern stands there' : 'Not on the road or a rock'); sound.no(); return false; } if (game.gold < price(kind)) { hint('Not enough gold'); sound.no(); return false; } const w = game.build(kind, ...cell); if (w) { theatre.events([{ type: 'build', tower: w }]); game.events.length = 0; } return !!w; }
function raise(w) { if (!w || w.level >= 2) return; if (!game.upgrade(w)) { hint('Not enough gold'); sound.no(); return; } theatre.events([{ type: 'upgrade', tower: w }]); game.events.length = 0; panel(); }
function sell(w) { if (!w) return; game.sell(w); theatre.events([{ type: 'sell', tower: w }]); game.events.length = 0; picked = null; panel(); }
function wave() { if (game.wave < game.waves.length && !game.over) { game.callWave(); hear(game.events); theatre.events(game.events); game.events.length = 0; } }
const arm = (k) => { armed = armed === k ? null : k; picked = null; hover = null; dock(); panel(); };

function dock() { $('dock').innerHTML = KINDS.map((k, i) => `<button type="button" data-kind="${k}" class="${armed === k ? 'on' : ''}" title="${TOWERS[k].blurb}"><img src="../realm/icons/beacon-${k}.webp" alt=""><b>${TOWERS[k].name}</b><span>${price(k)}</span><kbd>${i + 1}</kbd></button>`).join(''); seen.afford = ''; }
function panel() {
  const w = picked && game.towers.includes(picked) ? picked : null; $('card').classList.toggle('on', !!w || !!armed); const k = w ? w.kind : armed; if (!k) return; const T = TOWERS[k], L = T.levels[w ? w.level : 0], N = w && w.level < 2 ? T.levels[w.level + 1] : null, cell = (n, v, u) => `<div><dt>${n}</dt><dd>${v}${N && u !== v ? ` <em>${u}</em>` : ''}</dd></div>`;
  $('c-name').textContent = w ? `${T.name}, level ${w.level + 1}` : T.name; $('c-blurb').textContent = T.blurb; $('c-stats').innerHTML = cell('Damage', L.dmg, N?.dmg) + cell('Reach', L.range, N?.range) + cell('Per second', L.rate, N?.rate) + (L.chain ? cell('Jumps', L.chain, N?.chain) : '') + (L.splash ? cell('Blast', L.splash, N?.splash) : '') + (L.slow ? cell('Slows', `${Math.round(L.slow * 100)}%`, N && `${Math.round(N.slow * 100)}%`) : '');
  $('c-tools').hidden = !w; if (w) { $('c-up').disabled = !N; $('c-up').textContent = N ? `Upgrade ${N.cost}` : 'Fully grown'; $('c-sell').textContent = `Sell ${game.sellValue(w)}`; $('c-aim').textContent = `Aims at the ${{ first: 'first', last: 'last', strong: 'strongest', close: 'closest' }[w.target]}`; $('c-aim').hidden = w.kind === 'frost'; }
}

// the garden view's pointer: hover, place, pick, drag, zoom
let down = null; const pts = new Map();
canvas.addEventListener('pointermove', (e) => {
  if (screen !== 'play' || theatre.view !== 'garden') return; if (pts.has(e.pointerId)) pts.set(e.pointerId, [e.clientX, e.clientY]);
  if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (down?.d) theatre.zoom = Math.max(1, Math.min(3, theatre.zoom * d / down.d)); down = { d }; return; }
  if (down && down.x != null && (down.moved || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 9)) { down.moved = true; const p = theatre.ground(e.clientX, e.clientY); if (p && down.p) { theatre.panX -= p[0] - down.p[0]; theatre.panZ -= p[1] - down.p[1]; } return; }
  hover = theatre.cell(e.clientX, e.clientY);
});
canvas.addEventListener('pointerdown', (e) => { if (screen !== 'play' || theatre.view !== 'garden') return; pts.set(e.pointerId, [e.clientX, e.clientY]); down = pts.size === 1 ? { x: e.clientX, y: e.clientY, p: theatre.ground(e.clientX, e.clientY) } : {}; });
const lift = (e) => { const had = pts.delete(e.pointerId); if (!had || screen !== 'play' || theatre.view !== 'garden') { down = null; return; } const tap = down && down.x != null && !down.moved; down = null; if (!tap || e.type === 'pointercancel') return; const c = theatre.cell(e.clientX, e.clientY), w = c && game.towerAt(...c); if (w) { picked = picked === w ? null : w; armed = null; dock(); panel(); return; } if (armed && c) { const same = hover && hover[0] === c[0] && hover[1] === c[1] && hover.sure; if (e.pointerType !== 'mouse' && !same) { hover = Object.assign([...c], { sure: true }); hint('Tap again to place'); return; } if (place(armed, c)) { if (!e.shiftKey) { armed = null; } hover = null; dock(); panel(); } return; } picked = null; panel(); };
canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('wheel', (e) => { if (screen === 'play' && theatre.view === 'garden') { e.preventDefault(); theatre.zoom = Math.max(1, Math.min(3, theatre.zoom * Math.exp(-e.deltaY * 0.0014))); } }, { passive: false });

// ------------------------------------------------------------------ each frame
function lockable(from = null, dir = 0) { const k = game.keeper, C = theatre.cam, off = (e) => { let d = (Math.atan2(e.wx - k.x, e.wz - k.z) - C.yaw) % 6.283; if (d > Math.PI) d -= 6.283; if (d < -Math.PI) d += 6.283; return d; }; return game.enemies.filter((e) => e.alive && e !== from && e.near < 17 && (!dir || Math.sign(off(e)) === -dir)).sort((a, b) => Math.abs(off(a)) * 6 + a.near * 0.5 - Math.abs(off(b)) * 6 - b.near * 0.5)[0] || null; }
function intent(raw) {
  const P = raw.pressed, k = game.keeper; if (P.has('view')) look(theatre.view === 'garden' ? 'keeper' : 'garden'); if (P.has('wave')) wave(); if (P.has('speed')) { speed = speed === 1 ? 2 : 1; text('speed', `${speed}×`); }
  const above = theatre.view === 'garden', ahead = !above && k && !(k.down > 0) ? game.facing() : null; for (let i = 1; i <= 5; i++) if (P.has(`kind${i}`)) { if (above) arm(KINDS[i - 1]); else if (ahead) place(KINDS[i - 1], ahead); }
  const w = above ? picked : ahead && game.towerAt(...ahead); if (P.has('up1')) raise(w); if (P.has('sell') && above) sell(w); if (above || !k) return {};
  if (P.has('lock')) theatre.locked = theatre.locked ? null : lockable(); if (theatre.locked && P.has('next')) theatre.locked = lockable(theatre.locked, 1) || theatre.locked; if (theatre.locked && (!theatre.locked.alive || theatre.locked.near > 22)) theatre.locked = lockable();
  const yaw = theatre.cam.yaw, s = Math.sin(yaw), c = Math.cos(yaw), f = theatre.locked; return { mx: -raw.x * c - raw.y * s, mz: raw.x * s - raw.y * c, sprint: raw.sprint, guard: raw.guard, light: P.has('light'), heavy: P.has('heavy'), dodge: P.has('dodge'), cast: P.has('cast'), face: f ? Math.atan2(f.wx - k.x, f.wz - k.z) : null };
}

function hear(evs) { for (const e of evs) { if (e.type === 'wave') say(`Wave ${e.wave} of ${game.waves.length}`, e.boss ? 'A Titan is coming' : e.wave === 1 ? 'They have found the gate' : waveName(e.wave)); if (e.type === 'income') hint(`${e.gold} gold for holding the road`); if (e.type === 'refuse') hint({ flame: 'The flame is too low', stamina: 'Out of breath' }[e.why]); if (e.type === 'fall') say('You fell', 'The crystal will wake you', 3600); if (e.type === 'spawn' && !met.has(e.enemy.type) && !auto) { met.add(e.enemy.type); save('guard.met', { list: [...met] }); $('meet-art').src = `art/enemy-${e.enemy.type}.webp`; $('meet-name').textContent = NAMES[e.enemy.type]; $('meet-text').textContent = MEET[e.enemy.type]; $('meet').classList.add('on'); clearTimeout(hear.t); hear.t = setTimeout(() => $('meet').classList.remove('on'), 7000); } if (e.type === 'win' || e.type === 'lose') setTimeout(finish, e.type === 'win' ? 2600 : 3000); } }
const waveName = (n) => { const c = {}; for (const g of game.waves[n - 1].groups) c[g.type] = (c[g.type] || 0) + g.n; const t = Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]; return { swarm: 'A cloud of Motes', runner: 'Darts on the road', crawler: 'Crawlers', wisp: 'Wisps overhead', brute: 'Brutes', warden: 'Wardens', titan: 'A Titan' }[t]; };

function draw() {
  const k = game.keeper, above = theatre.view === 'garden'; text('lives', String(game.lives)); text('gold', String(Math.floor(game.gold))); text('wave', game.wave ? `Wave ${game.wave} of ${game.waves.length}` : 'Before the first wave'); cls('hud', 'above', above);
  if (k) { fill('hp', k.hp / KEEPER.hp); fill('st', k.stamina / KEEPER.stamina); fill('fl', k.flame / KEEPER.flame); cls('vitals', 'low', k.hp < 28); cls('fl', 'ready', k.flame >= MOVES.cast.flame); }
  const more = game.wave < game.waves.length; cls('next', 'on', more && !game.over); if (more) { const key = `n${game.wave}`; if (seen.next !== key) { seen.next = key; const c = {}; for (const g of game.waves[game.wave].groups) c[g.type] = (c[g.type] || 0) + g.n; $('n-list').innerHTML = Object.entries(c).map(([t, n]) => `<li title="${NAMES[t]}"><img src="art/enemy-${t}.webp" alt="${NAMES[t]}"><b>${n}</b></li>`).join(''); } text('n-go', game.wave ? `Call wave ${game.wave + 1} now` : 'Open the gate'); text('n-gift', game.wave && Number.isFinite(game.timer) ? `${Math.ceil(game.timer)} s, +${Math.floor(game.timer * 1.5)} gold` : ''); }
  const key = KINDS.map((t) => +(game.gold >= price(t))).join(''); if (seen.afford !== key) { seen.afford = key; [...$('dock').children].forEach((b, i) => b.classList.toggle('dear', key[i] === '0')); }
  if (picked) { const u = picked.level < 2 && game.gold < game.cost(picked.kind, picked.level + 1); cls('c-up', 'dear', u); }
  // what the marks on the ground show
  if (above) { const c = armed ? hover : picked ? [picked.x, picked.y] : hover, w = c && game.towerAt(...c), T = armed ? TOWERS[armed].levels[0] : w ? game.stat(w) : null; theatre.mark(c && (armed || w || game.canBuild(...c)) ? c : null, armed || w?.kind || null, armed ? !!c && game.canBuild(...c) && game.gold >= price(armed) : !w || false, T ? T.range : 0); if (w && !armed) theatre.ghost && theatre.mark(null); } else { const c = k && !(k.down > 0) && !game.enemies.some((e) => e.near < 5) ? game.facing() : null, w = c && game.towerAt(...c); theatre.mark(c && (w || game.canBuild(...c)) ? c : null, null, true, 0); cls('ahead', 'on', !!c && (w || game.canBuild(...c)) && k.speed < 1 && !k.move); text('ahead', w ? (w.level < 2 ? `U upgrades this ${TOWERS[w.kind].name} for ${game.cost(w.kind, w.level + 1)}` : `${TOWERS[w.kind].name}, fully grown`) : 'Keys 1 to 5 raise a lantern here'); } if (above) cls('ahead', 'on', false);
  const f = above ? null : theatre.locked, p = f && theatre.toScreen(f.wx, { wisp: 4.2, titan: 3.4, brute: 1.7 }[f.type] || 0.9, f.wz); cls('mark', 'on', !!p); if (p) $('mark').style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)`;
  bars();
}
/** Health over hurt Gloom. */
function bars() { const box = $('bars'), list = (theatre.shown || []).filter((c) => c.e && c.hp < 1 && c.gone === 0).slice(0, 40); while (box.children.length < list.length) box.append(Object.assign(document.createElement('i'), { innerHTML: '<b></b>' })); [...box.children].forEach((el, i) => { const c = list[i], p = c && theatre.toScreen(c.x, { swarm: 1.0, runner: 1.9, crawler: 1.6, wisp: 5.2, warden: 2.5, brute: 3.1, titan: 6.6 }[c.kind], c.z); el.hidden = !p; if (p) { el.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)`; el.className = c.kind === 'titan' ? 'big' : ''; el.firstChild.style.transform = `scaleX(${Math.max(0, c.hp).toFixed(3)})`; } }); }

function frame(now) {
  const real = Math.min(0.1, last ? (now - last) / 1000 : 0.016); last = now; if (busy) return; if (screen === 'play') quality.sample(); if (screen === 'paused') { stage.render(); return; }
  let dt = Math.min(0.05, real); if (theatre.hold > 0) { theatre.hold -= real; dt *= 0.06; } if (game.over) dt *= 0.55; const raw = input.read(real); if (raw.pressed.has('pause') && screen === 'play') { pause(); return; }
  if (screen === 'play' || screen === 'over') {
    const want = screen === 'play' ? intent(raw) : {}, slow = theatre.view === 'garden' && game.keeper && game.wave > 0 && !auto ? 0.4 : 1;       // the garden view gives you time to think
    pace.run(dt * rate * speed * slow, want, (wish) => { if (planner) planner.act(); const pre = game.events.splice(0), evs = pre.concat(game.tick(bot ? bot(game, tick) : wish)); tick++; if (evs.length) { theatre.events(evs); hear(evs); } }); game.events.length = 0;
    if (bot && theatre.view === 'keeper') theatre.locked = game.enemies.filter((e) => e.alive && !e.flying && e.near < 13).sort((a, b) => a.near - b.near)[0] || null; draw();
  } else { pace.run(dt, {}, () => { planner?.act(); const evs = game.tick(screen === 'title' ? {} : {}).slice(); if (evs.length) theatre.events(evs.filter((e) => !['move', 'hurt', 'fall', 'wake'].includes(e.type))); if (game.over) demo(index); }); }
  if (!game.over || screen === 'over') theatre.update(dt * (screen === 'play' ? Math.min(2.5, rate * speed) : 1), raw); else theatre.update(dt, raw);
  sound.update(screen === 'play' ? (game.enemies.length ? Math.min(1, 0.3 + game.enemies.length * 0.02 + (game.enemies.some((e) => e.type === 'titan') ? 0.5 : 0)) : 0.1) : 0.04); stage.render();
}

function pause() { if (screen !== 'play') return; show('paused'); sound.hush(true); }
function resume() { show('play'); sound.hush(false); last = 0; input.above = theatre.view === 'garden'; if (!input.above && !input.touch) input.grab(); }

function wire() {
  $('start').onclick = () => { sound.start(); if (Save.data.played || Save.totalStars()) maps(); else begin(0); }; $('choose').onclick = () => { sound.start(); maps(); }; $('m-back').onclick = title; $('m-list').onclick = (e) => { const b = e.target.closest('[data-map]'); if (b && !b.disabled) begin(+b.dataset.map); };
  $('again').onclick = () => begin(index); $('o-next').onclick = () => begin(index + 1); $('o-maps').onclick = maps; $('p-resume').onclick = resume; $('p-again').onclick = () => { sound.hush(false); begin(index); }; $('p-quit').onclick = () => { sound.hush(false); maps(); };
  $('pause').onclick = pause; $('view').onclick = () => look(theatre.view === 'garden' ? 'keeper' : 'garden'); $('n-go').onclick = wave; $('speed').onclick = () => { speed = speed === 1 ? 2 : 1; text('speed', `${speed}×`); }; $('dock').onclick = (e) => { const b = e.target.closest('[data-kind]'); if (!b) return; if (theatre.view === 'garden') arm(b.dataset.kind); else place(b.dataset.kind, game.facing()); };
  $('c-up').onclick = () => raise(picked); $('c-sell').onclick = () => sell(picked); $('c-aim').onclick = () => { game.setTarget(picked, TARGETING[(TARGETING.indexOf(picked.target) + 1) % 4]); panel(); };
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && screen === 'play' && theatre.view === 'keeper' && !auto && !input.touch) pause(); }); document.addEventListener('visibilitychange', () => { if (document.hidden && !auto) pause(); });
  addEventListener('keydown', (e) => { if (e.code === 'Escape' && screen === 'play' && (armed || picked)) { armed = picked = null; dock(); panel(); } else if (e.code === 'Escape' || e.code === 'KeyP') { if (screen === 'play') pause(); else if (screen === 'paused' && e.code === 'KeyP') resume(); } });
  document.querySelectorAll('[data-press]').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); input.pressed.add(b.dataset.press); })); const g = $('t-guard'); g.addEventListener('pointerdown', (e) => { e.preventDefault(); input.held.add('guard'); }); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) g.addEventListener(n, () => input.held.delete('guard'));
  const apply = () => { sound.setOn(prefs.sound); theatre.calmCamera = prefs.calm; input.sense = prefs.sense; $('s-sound').checked = prefs.sound; $('s-calm').checked = prefs.calm; $('s-sense').value = prefs.sense; }, set = (k, v) => { prefs = { ...prefs, [k]: v }; save('guard.garden', prefs); apply(); }; $('s-sound').onchange = (e) => set('sound', e.target.checked); $('s-calm').onchange = (e) => set('calm', e.target.checked); $('s-sense').oninput = (e) => set('sense', +e.target.value); apply();
}

function fit() { stage.setSize(innerWidth, innerHeight); const small = innerHeight < 520 || innerWidth < 700; theatre.margins = screen === 'maps' ? { top: 60, bottom: innerHeight * 0.36, left: 0, right: 0 } : { top: small ? 54 : 70, bottom: small ? 96 : 138, left: 8, right: 8 }; }

(async () => {
  const tier = quality.tier;
  try { stage = await new Stage(canvas, { tier, fov: 50 }).init(); } catch (err) { showLoadError('This game needs 3D graphics, and this browser can\'t start them. Turn on hardware acceleration, or try another browser.'); throw err; }
  theatre = new Theatre(stage, sound, tier); await theatre.load(); addEventListener('resize', fit); fit(); await grow(auto ? +(q.get('map') || 0) : 0, { gold: 520 }); loading.step(0.1); await theatre.warm((k) => loading.step(0.1 + 0.85 * k)); warmed = true; quality.onChange(() => { stage.ease(quality); fit(); }); wire(); document.body.classList.toggle('touch', input.touch); stage.renderer.setAnimationLoop(frame); if (auto) await begin(+(q.get('map') || 0)); else await title(); loading.done();
})().catch((err) => { console.error(err); showLoadError('Something went wrong while loading. Check your connection and try again.'); });

window.guard = {
  state: () => ({ screen, view: theatre?.view, map: game?.map.id, wave: game?.wave, waves: game?.waves.length, lives: game?.lives, gold: game && Math.floor(game.gold), towers: game?.towers.map((w) => `${w.kind}${w.level + 1}`), enemies: game?.enemies.length, over: game?.over, won: game?.won, last: result, armed, picked: picked?.kind || null, keeper: game?.keeper && { x: +game.keeper.x.toFixed(2), z: +game.keeper.z.toFixed(2), hp: Math.round(game.keeper.hp), flame: Math.round(game.keeper.flame), move: game.keeper.move, down: game.keeper.down > 0, falls: game.keeper.falls }, tier: stage?.tier, webgpu: stage?.webgpu, busy }),
  get game() { return game; }, get theatre() { return theatre; }, get stage() { return stage; }, input, look, begin, screenOf: (x, y) => theatre.toScreen(mx(x), 0.4, mz(y)), waves: makeWaves,
};
