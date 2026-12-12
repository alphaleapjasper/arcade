// Charge: the app. Backdrop, map, level cards, the game, win/lose/so-close, chest, streak, daily
// gift, settings and toasts; a port of game/charge/scripts/main.gd, game_screen.gd and map_screen.gd.
// Test hooks (window.chargeState/chargeAction/chargeStart/chargeTap) match the Godot web build.
import '../shared/base.css';
import './charge.css';
import * as THREE from 'three';
import { ToneMappingMode } from 'postprocessing';
import { audio } from '../shared/audio.js';
import { makeRenderer, makeComposer } from '../shared/post.js';
import { shareScore } from '../shared/share.js';
import { quality } from '../shared/quality.js';
import { Save, today } from './save.js';
import { Sfx, Music, Haptics, loadSounds } from './sound.js';
import { PALETTES, CARDS, getLevel, palette, zoneOf, count, Core } from './levels.js';
import { loadMeshes, TIME, zoneEnvironment } from './look.js';
import { Board } from './board.js';
import { Fx } from './fx.js';
import '../shared/pwa.js';           // offline play and updates (built site only)

const $ = (s) => document.querySelector(s);
const TIPS = {
  1: 'Tap an orb to add a charge. The dots show how full it is.',
  2: 'At 4 charges an orb bursts and charges its neighbours. Tap orbs with 3 dots.',
  3: 'Set off 6 in one chain for a Nova, 10 for a Prism.',
};
const BOOSTERS = ['hammer', 'surge', 'prism'];
const BOOSTER_TIPS = { hammer: 'Tap any piece to smash it. No move used.', surge: 'Tap a spot to add a charge to everything around it.', prism: 'Tap an orb to turn it into a Prism.' };
const ICON = (k) => `icons/${k}.png`;
const goalIcon = (k) => ICON('piece_' + k);
const SVG_CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

// ------------------------------------------------------------------ renderer
const canvas = $('#stage');
const renderer = makeRenderer(canvas);
renderer.shadowMap.enabled = quality.tier >= 1;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;   // redrawn only while pieces move (see frame())
let shadowTick = 0;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 120);
const post = makeComposer(renderer, scene, camera, {
  bloom: { intensity: 1.05, threshold: 0.82, smoothing: 0.2, radius: 0.68 }, vignette: 0.42, noise: 0.025, toneMapping: ToneMappingMode.NEUTRAL,
});
scene.environmentIntensity = 0.6;
const fx = new Fx($('#fx'));

// The zone picture behind everything, crossfading when the zone changes, with glowing motes.
const backdrop = (() => {
  const loader = new THREE.TextureLoader();
  const tex = new Map();
  const get = (z) => {
    if (!tex.has(z)) {
      const t = loader.load(`backdrops/${PALETTES[z].key}.jpg`, (t2) => { t2.userData.ready = true; });
      t.colorSpace = THREE.SRGBColorSpace;
      tex.set(z, t);
    }
    return tex.get(z);
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: { a: { value: null }, b: { value: null }, mixK: { value: 1 }, aspect: { value: 1 }, imgA: { value: 0.5625 }, dim: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy * 2.0, 1.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D a, b; uniform float mixK, aspect, imgA, dim; varying vec2 vUv;
      vec2 cover(vec2 uv) { vec2 s = aspect > imgA ? vec2(1.0, imgA / aspect) : vec2(aspect / imgA, 1.0); return (uv - 0.5) * s + 0.5; }
      void main() {
        vec2 uv = cover(vUv);
        vec3 ca = texture2D(a, uv).rgb, cb = texture2D(b, uv).rgb;
        gl_FragColor = vec4(mix(ca, cb, mixK) * dim, 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  quad.frustumCulled = false;
  quad.renderOrder = -10;
  scene.add(quad);
  // motes
  const N = 30, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { pos[i * 3] = Math.random() * 2 - 1; pos[i * 3 + 1] = Math.random(); pos[i * 3 + 2] = 0.25 + Math.random() * 0.75; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const motes = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { uTime: TIME, tint: { value: new THREE.Color('#ff8a5c') }, px: { value: 1 } },
    vertexShader: `
      uniform float uTime, px; varying float vA;
      void main() {
        float sp = 0.018 + 0.03 * fract(position.x * 7.31);
        float y = fract(position.y + uTime * sp);
        float x = position.x + 0.05 * sin(uTime * 0.3 + position.y * 9.0);
        vA = smoothstep(0.0, 0.2, y) * (1.0 - smoothstep(0.75, 1.0, y)) * 0.6;
        gl_Position = vec4(x, y * 2.2 - 1.1, 0.999, 1.0);
        gl_PointSize = position.z * 26.0 * px;
      }`,
    fragmentShader: `
      uniform vec3 tint; varying float vA;
      void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = exp(-d * d * 3.5) * vA; gl_FragColor = vec4(tint * a * 1.6, a); }`,
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  motes.frustumCulled = false;
  motes.renderOrder = -9;
  scene.add(motes);
  let zone = -1, fading = 0;
  return {
    preload: (z) => new Promise((ok) => { const t = get(z); if (t.userData.ready) ok(); else loader.load(`backdrops/${PALETTES[z].key}.jpg`, () => ok(), undefined, () => ok()); }),
    show(z, animate = true) {
      motes.material.uniforms.tint.value.set(PALETTES[z].band).lerp(new THREE.Color(1, 1, 1), 0.3);
      if (z === zone) return;
      const t = get(z);
      if (zone < 0 || !animate) { mat.uniforms.a.value = t; mat.uniforms.b.value = t; mat.uniforms.mixK.value = 1; fading = 0; }
      else { mat.uniforms.a.value = mat.uniforms.b.value; mat.uniforms.b.value = t; mat.uniforms.mixK.value = 0; fading = 1; }
      zone = z;
      document.querySelector('meta[name=theme-color]').content = PALETTES[z].top;
    },
    resize(w, h) {
      mat.uniforms.aspect.value = w / h;
      motes.material.uniforms.px.value = renderer.getPixelRatio() * Math.min(1.4, Math.max(0.7, w / 700));
    },
    update(dt) {
      if (fading && mat.uniforms.b.value.userData.ready) { mat.uniforms.mixK.value = Math.min(1, mat.uniforms.mixK.value + dt / 0.6); if (mat.uniforms.mixK.value >= 1) fading = 0; }
      const img = mat.uniforms.b.value?.image;
      if (img && img.width) mat.uniforms.imgA.value = img.width / img.height;
    },
    dim(v) { mat.uniforms.dim.value = v; },
  };
})();

// ------------------------------------------------------------------ state
let screen = 'loading';
let board = null;
let levelN = 1;
let extraUsed = false;
let ended = false;
let lastGot = {};
let actions = {};          // name -> function, for the buttons on the open card (and tests)
let toastT = 0;

function setPalette(n, animate = true) { backdrop.show(zoneOf(n), animate); }

function show(id, on) { $(id).classList.toggle('hidden', !on); }

function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  toastT = 2.6;
}

function clickSound() { Sfx.play('click'); Haptics.tap(); }

// ------------------------------------------------------------------ map
const MAP = { step: 0, gap: 0, node: 0, padB: 0, padT: 0 };

function buildMap() {
  const w = Math.min(window.innerWidth, 900);
  const s = Math.min(0.62, Math.max(0.4, window.innerWidth / 1080));
  Object.assign(MAP, { step: 150 * s, gap: 170 * s, node: 124 * s, padB: 420 * s + 60, padT: 260 * s + 120 });
  const total = MAP.padB + MAP.padT + 99 * MAP.step + 4 * MAP.gap;
  const left = (window.innerWidth - w) / 2;
  const pos = (n) => {
    const zone = Math.floor((n - 1) / 20);
    return { x: left + w / 2 + Math.sin(n * 0.85) * w * 0.27, y: total - MAP.padB - (n - 1) * MAP.step - zone * MAP.gap };
  };
  MAP.pos = pos;
  const open = Save.unlocked();
  const path = $('#map-path');
  path.style.height = total + 'px';
  path.style.setProperty('--n', MAP.node + 'px');
  let html = '';
  // A soft band of each zone's colour behind its levels, and the zone's name.
  PALETTES.forEach((pal, z) => {
    const top = pos(Math.min(z * 20 + 20, 100)).y - 120 * s - 40, bot = pos(z * 20 + 1).y + 140 * s + 30;
    html += `<div class="band" style="top:${top}px;height:${bot - top}px;background:linear-gradient(transparent, ${pal.mid}55 18%, ${pal.mid}55 82%, transparent)"></div>`;
  });
  // The dotted path.
  let dots = '';
  const cur = open;
  for (let i = 2; i <= 100; i++) {
    const a = pos(i - 1), b = pos(i);
    const d = Math.hypot(b.x - a.x, b.y - a.y), steps = Math.floor(d / (26 * s + 4));
    for (let k = 1; k < steps; k++) {
      const x = a.x + (b.x - a.x) * k / steps, y = a.y + (b.y - a.y) * k / steps;
      dots += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(6 * s + 1).toFixed(1)}" fill="rgba(255,255,255,${i <= cur ? 0.45 : 0.18})"/>`;
    }
  }
  html += `<svg class="dots" viewBox="0 0 ${window.innerWidth} ${total}" preserveAspectRatio="none">${dots}</svg>`;
  PALETTES.forEach((pal, z) => {
    const y = pos(z * 20 + 1).y + (z > 0 ? MAP.gap * 0.55 + 20 * s : 150 * s);
    const band = new THREE.Color(pal.band).lerp(new THREE.Color(1, 1, 1), 0.4).getStyle();
    html += `<div class="banner" style="top:${y}px;background:${pal.top}e6;border-color:${pal.band}cc;color:${band}">${pal.name}</div>`;
  });
  for (let n = 1; n <= 100; n++) {
    const p = pos(n), st = Save.stars(n);
    const kind = st > 0 ? 'done' : n > open ? 'locked' : 'open';
    const cls = `node ${kind}${n === open && st === 0 ? ' current' : ''}`;
    html += `<button class="${cls}" data-n="${n}" style="left:${p.x}px;top:${p.y}px;background-image:url(${ICON('node_' + kind)})" aria-label="Level ${n}${st ? `, ${st} stars` : ''}">${n}</button>`;
    html += `<div class="node-stars" style="left:${p.x}px;top:${p.y + MAP.node * 0.42}px">${[0, 1, 2].map((k) => `<img src="${ICON('star')}" class="${k < st ? '' : 'off'}" alt="">`).join('')}</div>`;
  }
  path.innerHTML = html;
  $('#total-stars').textContent = Save.totalStars();
  $('#chest-fill').style.width = `${(Save.data.chest | 0) / 9 * 100}%`;
  $('#chest-count').textContent = `${Save.data.chest | 0}/9`;
  $('#play-next').textContent = `Play level ${open}`;
}

function scrollMapTo(n) {
  const p = MAP.pos(Math.min(Math.max(n, 1), 100));
  $('#map').scrollTop = p.y - window.innerHeight * 0.55;
}

$('#map-path').addEventListener('click', (e) => {
  const b = e.target.closest('.node');
  if (!b) return;
  const n = +b.dataset.n;
  if (n > Save.unlocked()) {
    Sfx.play('stone_hit', 0.8);
    toast(`Finish level ${n - 1} first.`);
    return;
  }
  clickSound();
  showLevelCard(n);
});

// The backdrop follows the zone you're looking at.
$('#map').addEventListener('scroll', () => {
  if (screen !== 'map') return;
  const mid = $('#map').scrollTop + window.innerHeight * 0.5;
  let best = 1, bd = 1e9;
  for (let z = 0; z < 5; z++) {
    const d = Math.abs(MAP.pos(z * 20 + 10).y - mid);
    if (d < bd) { bd = d; best = z * 20 + 1; }
  }
  setPalette(best);
}, { passive: true });

function showMap() {
  closeModal();
  endBoard();
  screen = 'map';
  buildMap();
  show('#map', true); show('#map-top', true); show('#play-next', true); show('#game', false);
  backdrop.dim(1);
  actions = { play: () => showLevelCard(Save.unlocked()) };
  setPalette(Save.unlocked());
  scrollMapTo(Save.unlocked());
  Music.forMap();
}
$('#play-next').addEventListener('click', () => { clickSound(); showLevelCard(Save.unlocked()); });
$('#gear').addEventListener('click', () => { clickSound(); showSettings(); });

// ------------------------------------------------------------------ cards
function closeModal() {
  actions = screen === 'map' ? { play: () => showLevelCard(Save.unlocked()) } : {};
  show('#modal', false);
  $('#card').innerHTML = '';
}

/** A card in the middle of the screen. buttons: [[label, kind, action name, fn], ...] */
function showCard(html, buttons, { stack = false } = {}) {
  actions = {};
  const card = $('#card');
  card.innerHTML = html;
  if (buttons.length) {
    const row = document.createElement('div');
    row.className = 'buttons';
    for (const [label, kind, name, fn] of buttons) {
      const b = document.createElement('button');
      b.className = `btn ${kind}`;
      b.textContent = label;
      b.addEventListener('click', () => { clickSound(); fn(); });
      actions[name] = fn;
      row.appendChild(b);
    }
    card.appendChild(row);
  }
  card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
  show('#modal', true);
  if (!stack) card.querySelector('.btn.go')?.focus({ preventScroll: true });
  return card;
}

function goalRow(goals, got = {}) {
  return `<div class="goal-row">${Object.keys(goals).map((k) => `<div class="chip"><img src="${goalIcon(k)}" alt="${k}"><b>${Math.max(0, goals[k] - (got[k] | 0))}</b></div>`).join('')}</div>`;
}

function starsRow(n) {
  return `<div class="stars">${[0, 1, 2].map((k) => `<img src="${ICON('star')}" class="${k < n ? '' : 'off'}" style="animation-delay:${0.15 + k * 0.25}s" alt="">`).join('')}</div>`;
}

function showLevelCard(n) {
  levelN = n;
  const lv = getLevel(n);
  let html = `<p class="kicker">${palette(n).name.toUpperCase()}</p><h2>Level ${n}</h2>${goalRow(lv.goals)}<p>Collect these in ${lv.moves} moves</p>`;
  const cardKey = lv.card;
  if (cardKey && CARDS[cardKey] && !Save.seen('card_' + cardKey)) {
    html += `<div class="news"><img src="${goalIcon(cardKey)}" alt=""><div><b>New: ${CARDS[cardKey][0]}</b><p>${CARDS[cardKey][1]}</p></div></div>`;
  }
  showCard(html, [['Map', 'ghost', 'close', closeModal], ['Play', 'go', 'start', () => {
    if (cardKey && CARDS[cardKey]) Save.markSeen('card_' + cardKey);
    startLevel(n);
  }]]);
}

// ------------------------------------------------------------------ playing
function areaRect() {
  const r = $('#board-area').getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

function endBoard() {
  if (board) { board.dispose(); board = null; }
  fx.clear();
}

function startLevel(n) {
  closeModal();
  endBoard();
  levelN = n;
  extraUsed = false;
  ended = false;
  screen = 'game';
  setPalette(n);
  Music.forZone(zoneOf(n));
  show('#map', false); show('#map-top', false); show('#play-next', false); show('#game', true);
  backdrop.dim(0.92);
  const lv = getLevel(n);
  renderer.shadowMap.enabled = quality.tier >= 1;
  board = new Board(lv, (Math.random() * 2 ** 32) >>> 0, palette(n), fx, camera, {
    shadows: quality.tier >= 1,
    on: {
      moved: refresh,
      boosterUsed: (name) => { Save.useBooster(name); refresh(); },
      special: (kind) => {
        const key = 'special_' + kind;
        if (!Save.seen(key)) {
          Save.markSeen(key);
          toast(kind === 'nova' ? 'Nova! Tap it to clear its row and column.' : 'Prism! Tap it to burst every orb of its colour.');
        }
      },
      callout: (chain) => { if (chain >= 14) post.setChroma(Math.min(10, chain * 0.35)); },
    },
  });
  scene.add(board.root);
  scene.environment = zoneEnvironment(renderer, palette(n).tile, palette(n).band);
  // HUD
  const goals = $('#goals');
  goals.innerHTML = Object.keys(lv.goals).map((k) => `<div class="chip" data-k="${k}"><img src="${goalIcon(k)}" alt="${k}"><b>0</b><span class="check">${SVG_CHECK}</span></div>`).join('');
  $('#zone-tag').textContent = `${palette(n).name}  ·  Level ${n}`;
  const tip = $('#tip');
  tip.textContent = TIPS[n] || '';
  tip.style.opacity = 1;
  lastGot = Object.assign({}, board.g.got);
  layout();
  refresh();
}

function refresh() {
  if (!board) return;
  const g = board.g;
  const left = Math.max(0, g.moves - g.used);
  $('#moves-left').textContent = left;
  $('#moves').classList.toggle('low', left <= 5 && g.state === 'play');
  for (const chip of document.querySelectorAll('#goals .chip')) {
    const k = chip.dataset.k;
    const need = Math.max(0, (g.goals[k] | 0) - (g.got[k] | 0));
    chip.querySelector('b').textContent = need;
    chip.classList.toggle('met', need === 0);
    if ((g.got[k] | 0) !== (lastGot[k] | 0)) { chip.classList.remove('bump'); void chip.offsetWidth; chip.classList.add('bump'); }
  }
  lastGot = Object.assign({}, g.got);
  for (const b of document.querySelectorAll('.booster')) {
    const name = b.dataset.b, on = board.mode === name;
    b.querySelector('b').textContent = Save.booster(name);
    b.classList.toggle('on', on);
    b.classList.toggle('empty', Save.booster(name) <= 0 && !on);
  }
  const tip = $('#tip');
  if (g.used > 0 && tip.textContent && levelN > 3) tip.textContent = '';
  else if (g.used > 0 && levelN <= 3) tip.style.opacity = 0.7;
}

for (const b of document.querySelectorAll('.booster')) {
  b.addEventListener('click', () => {
    clickSound();
    if (!board || board.busy() || board.g.state !== 'play') return;
    const name = b.dataset.b;
    if (board.mode === name) board.mode = '';
    else if (Save.booster(name) > 0) { board.mode = name; board.clearHint(); toast(BOOSTER_TIPS[name]); }
    else toast(`No ${name} left. Win levels to earn more.`);
    refresh();
  });
}

$('#leave').addEventListener('click', () => { clickSound(); askLeave(); });

function askLeave() {
  if (!board || board.g.used === 0 || board.g.state !== 'play') { showMap(); return; }
  const streak = Save.data.streak | 0;
  showCard(`<h2>Leave level?</h2><p>You'll lose this try${streak > 0 ? ` and your ${streak}-win streak` : ''}.</p>`,
    [['Keep playing', 'ghost', 'close', closeModal], ['Leave', 'go', 'leave', () => {
      Save.data.streak = 0; Save.write(); showMap();
    }]]);
}

function onFinished(win) {
  const g = board.g, lv = getLevel(levelN);
  if (win) {
    const left = g.moves - g.used, frac = left / lv.moves;
    const stars = frac >= 0.3 ? 3 : frac >= 0.12 ? 2 : 1;
    const prev = Save.stars(levelN), gain = Math.max(0, stars - prev);
    Save.data.stars[levelN - 1] = Math.max(prev, stars);
    Save.data.streak = (Save.data.streak | 0) + 1;
    let gift = '';
    if (Save.data.streak % 3 === 0) {
      Save.data.boosters.hammer = Save.booster('hammer') + 1;
      gift = `${Save.data.streak} wins in a row: +1 hammer`;
    }
    Save.data.chest = (Save.data.chest | 0) + gain;
    let chests = 0;
    while (Save.data.chest >= 9) { Save.data.chest -= 9; chests++; }
    for (let c = 0; c < chests; c++) {
      Save.data.boosters.hammer = Save.booster('hammer') + 2;
      Save.data.boosters.surge = Save.booster('surge') + 1;
      Save.data.boosters.prism = Save.booster('prism') + 1;
    }
    Save.write();
    Sfx.play('win');
    Haptics.success();
    fx.confetti(160);
    for (let k = 0; k < stars; k++) setTimeout(() => Sfx.play('star', 1 + k * 0.12), 200 + k * 250);
    const title = stars === 3 ? 'Perfect!' : stars === 2 ? 'Great job!' : 'You did it!';
    let html = `<p class="kicker">LEVEL ${levelN} COMPLETE</p><h2>${title}</h2>${starsRow(stars)}<p>${left} move${left === 1 ? '' : 's'} to spare · best chain ${g.best}</p>`;
    if (gift) html += `<p class="gold">${gift}</p>`;
    html += '<button type="button" class="share-link" id="w-share">Share</button>';
    const next = levelN < count();
    const after = (go) => (chests > 0 ? chestCard(chests, go) : go());
    const card = showCard(html, [['Map', 'ghost', 'map', () => after(showMap)],
      [next ? 'Next level' : 'All done', 'go', 'next', () => after(() => (next ? showLevelCard(levelN + 1) : showMap()))]]);
    const n = levelN, zone = PALETTES[zoneOf(levelN)]?.name || '';
    card.querySelector('#w-share').addEventListener('click', () => {
      clickSound();
      shareScore({
        game: 'Charge', accent: ['#ffcf4d', '#ff4d6d'], canvas, toast,
        big: `Level ${n} ${'★'.repeat(stars)}`, line: `${zone ? zone + ' · ' : ''}${left} move${left === 1 ? '' : 's'} to spare${g.best > 1 ? ` · chain of ${g.best}` : ''}`,
        text: `I cleared level ${n} of Charge with ${stars} star${stars === 1 ? '' : 's'}. Free in your browser:`,
      });
    });
    return;
  }
  const need = Core.left(g);
  Sfx.play('lose');
  if (!extraUsed) {
    const warn = (Save.data.streak | 0) > 0 ? `Giving up ends your ${Save.data.streak}-win streak.` : 'One free top-up per level.';
    showCard(`<p class="kicker">OUT OF MOVES</p><h2>${need <= 5 ? 'So close!' : 'Almost!'}</h2><p>${need <= 5 ? `You only needed ${need} more.` : `${need} left to collect.`}</p>${goalRow(g.goals, g.got)}<p>${warn}</p>`,
      [['Give up', 'ghost', 'giveup', lost], ['+3 moves · free', 'go', 'more', () => {
        extraUsed = true;
        closeModal();
        ended = false;
        board.addMoves(3);
      }]]);
    return;
  }
  lost();
}

function lost() {
  const had = Save.data.streak | 0;
  Save.data.streak = 0;
  Save.write();
  showCard(`<p class="kicker">LEVEL ${levelN}</p><h2>Level failed</h2><p>${had > 0 ? `Your ${had}-win streak is over. ` : ''}Every try deals a new board.</p>`,
    [['Map', 'ghost', 'map', showMap], ['Try again', 'go', 'retry', () => startLevel(levelN)]]);
}

function chestCard(n, then) {
  Sfx.play('chest');
  Haptics.success();
  showCard(`<p class="kicker">9 STARS COLLECTED</p><img class="big-icon" src="${ICON('chest')}" alt=""><h2>Chest opened!</h2><p>+${2 * n} hammers, +${n} surge, +${n} prism</p>`,
    [['Collect', 'go', 'collect', then]]);
}

function strHash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return h >>> 0; }

function dailyGift() {
  const d = today();
  if (Save.data.daily === d) return;
  const first = !Save.data.daily;
  Save.data.daily = d;
  const pick = BOOSTERS[strHash(d) % 3];
  Save.data.boosters[pick] = Save.booster(pick) + 1;
  Save.write();
  if (first) return;
  showCard(`<p class="kicker">DAILY GIFT</p><img class="big-icon" src="${ICON(pick)}" alt=""><h2>Welcome back!</h2><p>Here's a free ${pick} for today.</p>`,
    [['Thanks', 'go', 'close', closeModal]]);
}

function showSettings() {
  const on = (v) => (v ? 'on' : 'off');
  const card = showCard(`<h2>Settings</h2><div class="stack">
      <button class="btn" data-s="sound">Sound: ${on(Save.data.sound)}</button>
      <button class="btn" data-s="music">Music: ${on(Save.data.music)}</button>
      ${'vibrate' in navigator ? `<button class="btn" data-s="haptics">Vibration: ${on(Save.data.haptics)}</button>` : ''}
      <button class="btn" data-s="quality">Graphics: ${quality.mode}</button>
      <button class="btn" data-s="reset">Reset progress</button>
    </div>
    <p class="credits">Font: Fredoka (SIL Open Font License). Sound effects and music made with ElevenLabs. Rules shared with the Godot build.</p>`,
  [['Done', 'go', 'close', closeModal]], { stack: true });
  let armed = false;
  card.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', () => {
    clickSound();
    const s = b.dataset.s;
    if (s === 'sound') { Save.data.sound = !Save.data.sound; Save.write(); b.textContent = `Sound: ${on(Save.data.sound)}`; }
    else if (s === 'music') { Music.setEnabled(!Save.data.music); b.textContent = `Music: ${on(Save.data.music)}`; }
    else if (s === 'haptics') { Save.data.haptics = !Save.data.haptics; Save.write(); b.textContent = `Vibration: ${on(Save.data.haptics)}`; }
    else if (s === 'quality') {
      const order = ['auto', 'high', 'low'];
      quality.setMode(order[(order.indexOf(quality.mode) + 1) % 3]);
      b.textContent = `Graphics: ${quality.mode}`;
    } else if (s === 'reset') {
      if (!armed) { armed = true; b.textContent = 'Press again to erase all stars'; return; }
      Save.reset();
      showMap();
    }
  }));
}

// ------------------------------------------------------------------ input
canvas.addEventListener('pointerdown', (e) => {
  if (screen !== 'game' || !board || !$('#modal').classList.contains('hidden')) return;
  board.tapAt(e.clientX, e.clientY);
});

let unlocked = false;
function unlockAudio() {
  audio.unlock();
  if (!unlocked) { unlocked = true; Music.resume(); }
}
window.addEventListener('pointerdown', unlockAudio, { capture: true });
window.addEventListener('keydown', (e) => {
  unlockAudio();
  if (e.key === 'Escape') {
    if (!$('#modal').classList.contains('hidden') && actions.close) actions.close();
    else if (screen === 'game') askLeave();
  }
});
document.addEventListener('visibilitychange', () => {
  if (!audio.ctx) return;
  if (document.hidden) audio.ctx.suspend(); else audio.ctx.resume();
});

// ------------------------------------------------------------------ layout + loop
function layout() {
  const w = window.innerWidth, h = window.innerHeight;
  post.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  fx.resize(w, h);
  backdrop.resize(w, h);
  if (board) board.fit(areaRect(), w, h);
}
let resizeTimer = 0;
window.addEventListener('resize', () => {
  layout();
  clearTimeout(resizeTimer);
  if (screen === 'map') resizeTimer = setTimeout(() => { const top = $('#map').scrollTop; buildMap(); $('#map').scrollTop = top; }, 150);
});
quality.onChange(() => layout());

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  TIME.value += dt;
  quality.sample(dt);
  backdrop.update(dt);
  if (board) {
    board.update(dt);
    if (!ended && board.g.state !== 'play' && !board.busy()) {
      ended = true;
      const win = board.g.state === 'win';
      setTimeout(() => { if (board) onFinished(win); }, 450);
    }
    Save.data.played_seconds = (+Save.data.played_seconds || 0) + dt;
  }
  if (post.chromaAmount > 0) { const v = post.chromaAmount * Math.exp(-dt * 4); post.setChroma(v < 0.02 ? 0 : v); }
  fx.update(dt);
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('#toast').classList.remove('show'); }
  // The shadow map costs a second pass over every piece; while the board is still it changes
  // only by idle wobble, so refresh it every 6th frame then.
  renderer.shadowMap.needsUpdate = !board || !board.settled || (shadowTick++ % 6 === 0);
  post.render(dt);
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ test hooks
function debugState() {
  const d = { screen };
  if (screen === 'game' && board) {
    const g = board.g;
    Object.assign(d, {
      level: levelN, state: g.state, used: g.used, moves: g.moves, busy: board.busy(), left: Core.left(g),
      cells: g.cells.map((c, i) => {
        const p = board.cpos(i);
        return { i, x: p.x, y: p.y, tap: Core.tappable(g, i), p: c && c.k === 'orb' ? c.p : 0, s: c && c.k === 'orb' ? c.s : 0 };
      }),
    });
  } else Object.assign(d, { unlocked: Save.unlocked(), stars: Save.totalStars() });
  d.modal = !$('#modal').classList.contains('hidden');
  d.actions = Object.keys(actions);
  d.win_size = [window.innerWidth, window.innerHeight];
  d.vp_size = [window.innerWidth, window.innerHeight];
  return d;
}
Object.assign(window, {
  chargeDebug: () => ({ board, scene, renderer, post, camera }),
  chargeState() { const d = debugState(); window.chargeLast = JSON.stringify(d); return d; },
  chargeAction(name) { if (actions[name]) actions[name](); },
  chargeStart(n) {
    for (let i = 0; i < n - 1; i++) if (!Save.stars(i + 1)) Save.data.stars[i] = 1;
    Save.data.seen.card_stone = true;
    startLevel(n);
  },
  chargeTap(i) { if (board) { const p = board.cpos(i); board.tapAt(p.x, p.y); } },
  chargeFinish(win) { if (board) { ended = true; onFinished(!!win); } },        // tests: show the end card now
});

// ------------------------------------------------------------------ boot
async function boot() {
  const bar = $('#loader .bar i');
  let done = 0;
  const step = (p) => p.then((v) => { done++; bar.style.width = `${done / 3 * 100}%`; return v; });
  await Promise.all([
    step(loadMeshes('models/pieces.glb')),
    step(loadSounds().catch(() => {})),
    step(backdrop.preload(zoneOf(Save.unlocked()))),
  ]);
  layout();
  showMap();
  dailyGift();
  // Compile the board's shaders up front so the first level opens without a hitch.
  const warm = new Board(getLevel(41), 1, PALETTES[0], fx, camera, { shadows: quality.tier >= 1 });
  scene.add(warm.root);
  scene.environment = zoneEnvironment(renderer, PALETTES[0].tile, PALETTES[0].band);
  warm.fit({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }, window.innerWidth, window.innerHeight);
  try { renderer.compile(scene, camera); } catch { /* fine: compiled on first use */ }
  warm.dispose();
  layout();
  $('#loader').classList.add('done');
  PALETTES.forEach((_, z) => backdrop.preload(z));
  requestAnimationFrame((t) => { last = t; frame(t); });
}
boot().catch((err) => {
  console.error(err);
  $('#loader p').textContent = 'Could not load the game. Please reload.';
});
