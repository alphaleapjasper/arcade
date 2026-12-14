// The 3D hall: a dark room with a glowing portal for each game. Each portal shows its game
// playing live; hover to hear it, click to fly in. Loaded by main.js after the page has painted.
import * as THREE from 'three';
import { audio } from '../shared/audio.js';
import { makeRenderer, makeComposer } from '../shared/post.js';
import { quality, coarse } from '../shared/quality.js';
import { load, save } from '../shared/store.js';
import { GAMES } from './games.js';
import { SCENES } from './portals.js';
import { buildRoom } from './room.js';

const $ = (s) => document.querySelector(s);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const prefs = load('gallery', { sound: true });

// ------------------------------------------------------------------ renderer + hall
const canvas = $('#stage');
const renderer = makeRenderer(canvas);
renderer.shadowMap.enabled = quality.tier >= 1;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x07041a, 18, 46);
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
const post = makeComposer(renderer, scene, camera, { bloom: { intensity: 1.25, threshold: 0.72, radius: 0.75 }, vignette: 0.6, noise: 0.045 });
const TIME = { value: 0 };

const dust = (() => {
  const N = 220, p = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) p.set([(Math.random() - 0.5) * 24, Math.random() * 9, (Math.random() - 0.5) * 14], i * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { uTime: TIME, px: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uTime, px; varying float vA;
      void main(){
        vec3 q = position; q.y = mod(q.y + uTime * (0.12 + fract(q.x * 3.7) * 0.2), 9.0); q.x += sin(uTime * 0.3 + q.z) * 0.3;
        vA = smoothstep(0.0, 1.5, q.y) * (1.0 - smoothstep(6.0, 9.0, q.y));
        vec4 mv = modelViewMatrix * vec4(q, 1.0);
        gl_Position = projectionMatrix * mv; gl_PointSize = px * 40.0 / -mv.z;
      }`,
    fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(1.0, 0.75, 1.0) * exp(-d * d * 4.0) * vA * 0.5, 1.0); }',
  }));
  scene.add(m);
  return m;
})();

// ------------------------------------------------------------------ portals
function roundedRect(w, h, r) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2); s.absarc(w / 2 - r, -h / 2 + r, r, -Math.PI / 2, 0);
  s.lineTo(w / 2, h / 2 - r); s.absarc(w / 2 - r, h / 2 - r, r, 0, Math.PI / 2);
  s.lineTo(-w / 2 + r, h / 2); s.absarc(-w / 2 + r, h / 2 - r, r, Math.PI / 2, Math.PI);
  s.lineTo(-w / 2, -h / 2 + r); s.absarc(-w / 2 + r, -h / 2 + r, r, Math.PI, Math.PI * 1.5);
  return s;
}

const screenShader = {
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D map; uniform float uHover, uReady, uTime, uLoad; uniform vec3 uA, uB; uniform vec2 uSize; varying vec2 vUv;
    float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
    void main(){
      vec2 p = (vUv - 0.5) * uSize;
      float d = box(p, uSize * 0.5, 0.22);
      if (d > 0.0) discard;
      vec3 c = texture2D(map, vUv).rgb * uReady;
      // while loading: a soft moving shimmer in the game's colours
      vec3 wait = mix(uA, uB, vUv.y + 0.2 * sin(uTime * 1.5 + vUv.x * 4.0)) * 0.08 * (0.6 + 0.4 * sin(uTime * 3.0 - vUv.y * 8.0));
      c = mix(wait, c, uReady);
      c *= 0.78 + 0.32 * uHover;
      c *= 1.0 - smoothstep(0.42, 0.0, vUv.y) * 0.55;               // darker at the foot, for the label
      float edge = exp(d * 9.0);
      c += mix(uA, uB, vUv.y) * edge * (0.55 + 0.6 * uHover);
      float streak = smoothstep(0.035, 0.0, abs(vUv.x + vUv.y * 0.55 - fract(uTime * 0.07) * 2.4 + 0.6)) * 0.07;
      gl_FragColor = vec4(c + streak, 1.0);
    }`,
};

const portals = GAMES.map((game, k) => {
  const group = new THREE.Group();
  scene.add(group);
  const A = new THREE.Color(game.colors[0]), B = new THREE.Color(game.colors[1]);
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: quality.tier >= 2 ? 4 : 0 });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    uniforms: { map: { value: rt.texture }, uHover: { value: 0 }, uReady: { value: 0 }, uTime: TIME, uLoad: { value: 0 }, uA: { value: A }, uB: { value: B }, uSize: { value: new THREE.Vector2(1, 1) } },
    vertexShader: screenShader.vertexShader, fragmentShader: screenShader.fragmentShader,
  }));
  screen.userData.id = game.id;
  group.add(screen);
  const frameMat = new THREE.MeshPhysicalMaterial({ color: '#2a2040', metalness: 0.9, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.6, iridescence: quality.tier >= 2 ? 0.25 : 0 });
  const neonMat = new THREE.ShaderMaterial({
    uniforms: { uA: { value: A }, uB: { value: B }, uTime: TIME, uHover: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uA, uB; uniform float uTime, uHover; varying vec2 vUv;
      void main(){ float k = 0.5 + 0.5 * sin(vUv.x * 6.2831853 * 2.0 + uTime * 1.2);
        float run = pow(0.5 + 0.5 * sin(vUv.x * 6.2831853 * 3.0 - uTime * (2.0 + uHover * 4.0)), 8.0);
        gl_FragColor = vec4(mix(uA, uB, k) * (2.2 + uHover * 2.5 + run * 2.5), 1.0); }`,
  });
  const light = new THREE.PointLight(A.clone().lerp(B, 0.5), 6, 9, 1.6);
  group.add(light);
  return { game, group, rt, screen, frameMat, neonMat, A, B, light, hover: 0, mini: null, w: 3, h: 4, frame: null, neon: null, index: k };
});

const room = buildRoom({ renderer, scene, TIME, portals, tier: quality.tier });
const floorU = room.floorU;

function buildFrame(p) {
  if (p.frame) { p.group.remove(p.frame, p.neon); p.frame.geometry.dispose(); p.neon.geometry.dispose(); }
  const { w, h } = p;
  const outer = roundedRect(w + 0.34, h + 0.34, 0.42);
  outer.holes.push(roundedRect(w - 0.02, h - 0.02, 0.22));
  const fg = new THREE.ExtrudeGeometry(outer, { depth: 0.26, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.06, bevelSegments: 5, curveSegments: 20 });
  fg.translate(0, 0, -0.26);
  p.frame = new THREE.Mesh(fg, p.frameMat);
  const pts = roundedRect(w + 0.17, h + 0.17, 0.33).getPoints(24).map((v) => new THREE.Vector3(v.x, v.y, 0.1));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.1);
  p.neon = new THREE.Mesh(new THREE.TubeGeometry(curve, 240, 0.035, 8, true), p.neonMat);
  p.group.add(p.frame, p.neon);
  p.screen.scale.set(w, h, 1);
  p.screen.material.uniforms.uSize.value.set(w, h);
  p.light.position.set(0, -h / 2 + 0.3, 1.4);
}

// ------------------------------------------------------------------ layout
// The safe-area insets (notch, rounded corners) in CSS pixels, read through a probe element.
const probe = document.createElement('div');
probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
document.body.appendChild(probe);
function safeInsets() {
  const s = getComputedStyle(probe);
  return { top: parseFloat(s.paddingTop) || 0, right: parseFloat(s.paddingRight) || 0, bottom: parseFloat(s.paddingBottom) || 0, left: parseFloat(s.paddingLeft) || 0 };
}
let view = { portrait: false };
const camBase = new THREE.Vector3(), lookBase = new THREE.Vector3();

// Phones (the lobby, see lobby.js): the portals stand in a row and the camera frames one at a time,
// between the header and the game's card, sliding along as you swipe.
const lobby = window.lobby?.on ? window.lobby : null;
let step = 0;
function layoutLobby(W, H, portrait) {
  const n = portals.length;
  const pw = portrait ? 3.3 : 4.0, ph = portrait ? 3.9 : 2.8, gap = portrait ? 0.9 : 1.1;
  step = pw + gap;
  portals.forEach((p, k) => {
    p.w = pw; p.h = ph;
    p.group.position.set((k - (n - 1) / 2) * step, 0.45 + ph / 2, 0);
    buildFrame(p);
  });
  room.layout({ portrait: false });
  // the free band: below the header (and the Continue card), above the game's card
  const r = (sel) => document.querySelector(sel)?.getBoundingClientRect();
  const cont = r('#continue'), headB = Math.max(r('.lobby-top')?.bottom || 0, cont && cont.height ? cont.bottom : 0);
  const cardT = r('#l-kind')?.top ?? H * 0.62;
  const top = Math.min(0.4, (headB + 10) / H), bottom = Math.min(0.55, Math.max(0.08, (H - cardT + 4) / H));
  const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const fy = Math.max(0.2, 1 - top - bottom);
  const d = Math.max((ph / 2 + 0.3) / (tv * fy), (pw / 2 + 0.35) / (tv * camera.aspect));
  // the camera looks straight ahead, so the portal's centre lands exactly in the middle of the band
  const cy = 0.45 + ph / 2 - 0.12, centreNdc = 1 - 2 * (top + fy / 2);
  camBase.set(0, cy - centreNdc * d * tv, d);
  lookBase.set(0, camBase.y, 0);
  return d;
}

function layout() {
  const W = window.innerWidth, H = window.innerHeight;
  post.setSize(W, H);
  const aspect = W / H;
  const portrait = aspect < 0.95;
  view.portrait = portrait;
  camera.aspect = aspect;
  camera.fov = portrait ? 50 : 40;
  camera.updateProjectionMatrix();
  if (lobby) { sizeTargets(H, layoutLobby(W, H, portrait)); return; }
  const n = portals.length;
  // in portrait the portals stack, so with more of them each one gets shorter (and so wider on screen)
  const pw = portrait ? 3.3 : 3.1, ph = portrait ? (n > 4 ? 1.88 : n > 3 ? 2.3 : n > 2 ? 2.7 : 3.35) : 4.3, gap = portrait ? (n > 4 ? 0.46 : n > 3 ? 0.42 : n > 2 ? 0.5 : 0.75) : 0.9;
  portals.forEach((p, k) => {
    p.w = pw; p.h = ph;
    if (portrait) p.group.position.set(0, 0.45 + ph / 2 + (n - 1 - k) * (ph + gap), 0);
    else p.group.position.set((k - (n - 1) / 2) * (pw + gap), 0.45 + ph / 2, 0);
    buildFrame(p);
  });
  room.layout(view);
  refit = true;
  // Frame every portal, leaving the top of the screen for the title.
  const bw = portrait ? pw + 0.6 : n * pw + (n - 1) * gap + 0.8;
  const bh = portrait ? n * ph + (n - 1) * gap + 0.6 : ph + 0.6;
  const cy = portrait ? 0.45 + (n * ph + (n - 1) * gap) / 2 : 0.45 + ph / 2;
  let top = portrait ? (n > 4 ? 0.25 : 0.235) : 0.33, bottom = 0.035;                   // screen fractions kept free
  // short landscape (a phone on its side): keep just the header's real height free
  const tag = document.querySelector('.hero p');
  if (!portrait && H < 500 && tag) top = Math.max(0.16, Math.min(0.4, (tag.getBoundingClientRect().bottom + window.scrollY + 8) / H));
  // the notch and rounded corners: fit the portals between the side safe areas
  const inset = safeInsets();
  const aspectFit = aspect * Math.max(0.5, (W - inset.left - inset.right - (inset.left + inset.right ? 24 : 0)) / W);
  const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  // portrait: the camera looks slightly down, so the top of the stack lands higher than the band says;
  // measure where it lands and push it below the subtitle (which wraps to more lines on narrow phones)
  const tagBottom = portrait && tag ? (tag.getBoundingClientRect().bottom + window.scrollY + 8) / H : 0;
  const v = new THREE.Vector3(), stackTop = cy + bh / 2 - 0.3;
  let d = 1;
  for (let i = 0; i < 4; i++) {
    const fy = 1 - top - bottom;
    d = Math.max(bh / 2 / (tv * fy), bw / 2 / (tv * aspectFit * 0.94));
    const centreNdc = 1 - 2 * (top + fy / 2);                          // centre of the kept band, in NDC
    camBase.set(0, cy - centreNdc * d * tv, d);
    lookBase.set(0, camBase.y - 0.08 * d, 0);
    if (!tagBottom) break;
    camera.position.copy(camBase); camera.lookAt(lookBase); camera.updateMatrixWorld();
    const y = (1 - v.set(0, stackTop, 0).project(camera).y) / 2;      // screen fraction from the top
    if (y >= tagBottom - 0.003 || top > 0.4) break;
    top += tagBottom - y;
  }
  sizeTargets(H, d);
}
// portal render targets: the screen's size in pixels (capped)
function sizeTargets(H, d) {
  const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const pxPerUnit = H / (2 * d * tv) * Math.min(window.devicePixelRatio || 1, quality.tier >= 2 ? 1.5 : 1);
  for (const p of portals) {
    const rw = Math.max(64, Math.min(900, Math.round(p.w * pxPerUnit))), rh = Math.max(64, Math.min(1100, Math.round(p.h * pxPerUnit)));
    p.rt.setSize(rw, rh);
    if (p.mini) p.mini.resize(rw, rh);
  }
  const pr = renderer.getPixelRatio();
  scene.traverse((o) => { if (o.isPoints && o.material.uniforms?.px) o.material.uniforms.px.value = pr; });
}
window.addEventListener('resize', layout);
quality.onChange(layout);

// ------------------------------------------------------------------ labels (HTML over each portal)
const labelsEl = $('#labels');
const labels = portals.map((p) => {
  const el = document.createElement('div');
  el.className = 'portal-label';
  el.style.setProperty('--a', p.game.colors[0]);
  el.style.setProperty('--b', p.game.colors[1]);
  el.innerHTML = `<span class="kind">${p.game.kind}</span><h2>${p.game.title}</h2><p>${p.game.tagline}</p><a class="play" href="${p.game.href}">Play ${p.game.title}</a>`;
  const a = el.querySelector('a');
  a.addEventListener('click', (e) => { e.preventDefault(); go(p); });
  a.addEventListener('focus', () => { focused = p; });
  a.addEventListener('blur', () => { if (focused === p) focused = null; });
  el.addEventListener('pointerenter', () => { labelHover = p; });
  el.addEventListener('pointerleave', () => { if (labelHover === p) labelHover = null; });
  $('#labels').appendChild(el);
  return el;
});

// measuring the labels forces a page layout, so only do it after the hall's layout changes
// (not every frame: on desktop the camera drifts with the mouse)
let refit = true;
function placeLabels() {
  const W = window.innerWidth, H = window.innerHeight, v = new THREE.Vector3();
  portals.forEach((p, k) => {
    p.group.updateMatrixWorld();
    const toPx = (x, y) => { v.set(x, y, 0).applyMatrix4(p.group.matrixWorld).project(camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; };
    const [lx, by] = toPx(-p.w / 2, -p.h / 2), [rx] = toPx(p.w / 2, -p.h / 2), [, ty] = toPx(-p.w / 2, p.h / 2);
    const el = labels[k];
    const w = rx - lx, h = by - ty;
    el.style.transform = `translate(${lx}px, ${by}px) translateY(-100%)`;
    el.style.width = `${w}px`;
    // fit the label in the portal: by width, and by height when the portals are short (stacked)
    // very short portals (five stacked on a phone) keep just the name and the Play button
    // (and narrow ones, such as a row of five on a phone held sideways)
    const compact = h < 150 || w < 190;
    el.classList.toggle('compact', compact);
    el.style.fontSize = `${Math.max(12, Math.min(17, w / 20, compact ? h / 7 : h / 12))}px`;
    // a long name in a narrow portal: shrink the title until it fits inside the frame
    const t = el.querySelector('h2');
    if (t && refit) {
      t.style.fontSize = '';
      el.classList.remove('bare');
      if (t.scrollWidth > w * 0.94) t.style.fontSize = `${parseFloat(getComputedStyle(t).fontSize) * w * 0.94 / t.scrollWidth}px`;
      // still taller than the portal: the Play button already names the game, so drop the title
      if (view.portrait && el.offsetHeight > h * 0.95) el.classList.add('bare');
    }
  });
  refit = false;
}

// ------------------------------------------------------------------ interaction
let hovered = null, labelHover = null, focused = null, flying = null;
const pointer = new THREE.Vector2(), target = new THREE.Vector2();
const ray = new THREE.Raycaster();
let pointerType = 'mouse';

function pick(x, y) {
  pointer.set(x / window.innerWidth * 2 - 1, 1 - y / window.innerHeight * 2);
  ray.setFromCamera(pointer, camera);
  const hit = ray.intersectObjects(portals.map((p) => p.screen))[0];
  return hit ? portals.find((p) => p.screen === hit.object) : null;
}

canvas.addEventListener('pointermove', (e) => {
  pointerType = e.pointerType;
  target.set(e.clientX / window.innerWidth * 2 - 1, e.clientY / window.innerHeight * 2 - 1);
  if (e.pointerType === 'mouse') {
    hovered = pick(e.clientX, e.clientY);
    canvas.style.cursor = hovered ? 'pointer' : '';
  }
});
canvas.addEventListener('pointerleave', () => { hovered = null; target.set(0, 0); });
canvas.addEventListener('click', (e) => {
  if (lobby?.dragged) return;
  const p = pick(e.clientX, e.clientY);
  if (!p) return;
  if (lobby && p.index !== lobby.index) lobby.select(p.index);   // a side portal: bring it to the middle
  else go(p);
});
window.addEventListener('deviceorientation', (e) => {
  if (e.gamma == null || pointerType === 'mouse') return;
  target.set(Math.max(-1, Math.min(1, e.gamma / 30)), Math.max(-1, Math.min(1, (e.beta - 45) / 40)));
});

// Sound: hover a portal to hear its game (after the first click or tap, as browsers require).
const soundBtn = $('#sound');
function paintSound() { soundBtn.classList.toggle('off', !prefs.sound); soundBtn.setAttribute('aria-label', prefs.sound ? 'Sound on' : 'Sound off'); }
paintSound();
soundBtn.addEventListener('click', () => { prefs.sound = !prefs.sound; save('gallery', prefs); paintSound(); });
let gestured = false;
window.addEventListener('pointerdown', () => { audio.unlock(); gestured = true; }, { capture: true });
window.addEventListener('keydown', () => { audio.unlock(); gestured = true; });
let playing = null;
function updateMusic() {
  // phones: the game in the middle plays its music once the carousel settles
  const here = lobby ? (lobby.dragging ? playing : portals[lobby.index]) : hovered || labelHover || focused;
  const want = prefs.sound && gestured && !flying ? here : null;
  if (want === playing) return;
  if (playing?.mini) playing.mini.playMusic(false);
  playing = want;
  if (playing?.mini) playing.mini.playMusic(true);
}

function go(p) {
  if (flying) return;
  if (reduced) { location.href = p.game.href; return; }
  flying = { p, t: 0, from: camera.position.clone(), look: lookBase.clone().add(new THREE.Vector3(look.x, look.y, 0)) };
  document.body.classList.add('leaving');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
// Coming back with the browser's back button restores this page as it was: reset it.
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  flying = null;
  document.body.classList.remove('leaving');
});

// ------------------------------------------------------------------ loop
const look = new THREE.Vector2();
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
let last = performance.now(), frameN = 0;
function frame(now) {
  // phones run the hall at 30 fps; once it is scrolled away it only ticks over
  const away = window.scrollY >= window.innerHeight * 0.98;
  if (!quality.pace(now, flying ? 0 : away ? 4 : quality.menuFps)) { requestAnimationFrame(frame); return; }
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  frameN++;
  TIME.value += dt;
  quality.sample(dt);
  const active = lobby ? (flying ? flying.p : portals[lobby.index]) : hovered || labelHover || focused;
  // parallax
  look.x += ((reduced ? 0 : target.x) - look.x) * Math.min(1, dt * 3);
  look.y += ((reduced ? 0 : target.y) - look.y) * Math.min(1, dt * 3);
  const scrollK = Math.min(1, window.scrollY / window.innerHeight);
  if (flying) {
    const f = flying, p = f.p;
    f.t += dt / 0.95;
    const k = ease(Math.min(1, f.t));
    const end = p.group.position.clone().add(new THREE.Vector3(0, 0, view.portrait ? 2.2 : 2.6));
    camera.position.lerpVectors(f.from, end, k);
    camera.lookAt(new THREE.Vector3().lerpVectors(f.look, p.group.position, k));
    if (f.t >= 1 && !f.done) { f.done = true; location.href = p.game.href; }
  } else if (lobby) {
    const ox = (lobby.offset - (portals.length - 1) / 2) * step;
    camera.position.set(ox + look.x * 0.3, camBase.y - look.y * 0.2, camBase.z);
    camera.lookAt(ox + look.x * 0.08, lookBase.y - look.y * 0.05, 0);
  } else {
    camera.position.set(camBase.x + look.x * 0.7, camBase.y - look.y * 0.35 - scrollK * 1.2, camBase.z);
    camera.lookAt(lookBase.x + look.x * 0.15, lookBase.y - look.y * 0.1 - scrollK * 0.6, 0);
  }
  for (const p of portals) {
    const on = p === active || (flying && flying.p === p);
    p.hover += ((on ? 1 : 0) - p.hover) * Math.min(1, dt * 7);
    const s = 1 + p.hover * 0.035;
    p.group.scale.setScalar(s);
    if (lobby) p.group.rotation.y = Math.max(-1, Math.min(1, p.index - lobby.offset)) * -0.5;   // side portals turn in
    else p.group.rotation.y = -look.x * 0.06 * (view.portrait ? 0.5 : 1) + (view.portrait ? 0 : (p.index - (portals.length - 1) / 2) * -0.12);
    p.screen.material.uniforms.uHover.value = p.hover;
    p.neonMat.uniforms.uHover.value = p.hover;
    p.light.intensity = 5 + p.hover * 8;
  }
  room.update(dt, TIME.value);
  updateMusic();
  // the portals' live scenes: every frame on fast machines, every other frame on slow ones; on
  // phones the one you touch every frame and two of the others in turn (none once scrolled away)
  const every = quality.tier >= 2 ? 1 : 2;
  const turn = coarse ? new Set([0, 1].map((i) => (frameN * 2 + i) % portals.length)) : null;
  for (const p of portals) {
    if (!p.mini) continue;
    p.accum = (p.accum || 0) + dt;
    if (lobby) {
      // phones' lobby: the middle portal every frame, its neighbours on alternate frames, the rest
      // (off screen) not at all
      const off = Math.abs(p.index - lobby.offset);
      if (p !== active && (off > 1.6 || (frameN + p.index) % 2 !== 0)) continue;
    } else if (p !== active && (away || (turn ? !turn.has(p.index) : (frameN + p.index) % every !== 0))) continue;
    p.mini.update(p.accum);
    p.accum = 0;
    renderer.setRenderTarget(p.rt);
    renderer.clear();                    // the composer turns autoClear off
    renderer.render(p.mini.scene, p.mini.camera);
    p.screen.material.uniforms.uReady.value = Math.min(1, p.screen.material.uniforms.uReady.value + 0.06);
  }
  renderer.setRenderTarget(null);
  if (!lobby) placeLabels();
  // the labels belong to the hall: fade them out as the page scrolls over it
  const lk = Math.max(0, 1 - scrollK * 3);
  labelsEl.style.opacity = lk;
  labelsEl.style.visibility = lk > 0.02 ? 'visible' : 'hidden';
  post.render(dt);
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ boot
layout();
requestAnimationFrame((t) => {
  last = t; frame(t);
  // The poster stays until the live hall has drawn a frame, then the canvas fades in over it.
  requestAnimationFrame(() => document.body.classList.add('hall-on'));
});
for (const p of portals) {
  const make = SCENES[p.game.id];
  if (!make) continue;
  make(renderer).then((mini) => {
    p.mini = mini;
    mini.resize(p.rt.width, p.rt.height);
  }).catch((err) => console.warn(`${p.game.id} preview:`, err));
}

// For automated tests.
window.gallery = {
  state: () => ({ portals: portals.map((p) => ({ id: p.game.id, ready: !!p.mini, rt: [p.rt.width, p.rt.height] })), tier: quality.tier, flying: !!flying }),
  go: (id) => go(portals.find((p) => p.game.id === id)),
  portals, renderer,
};
