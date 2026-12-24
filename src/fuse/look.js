// Fuse look: arena palettes, the four Fuselings (little round bots), and the textures for the floor,
// crates and power-up tiles, all drawn in code. No model or image files.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { W, H } from './rules.js';

export const col = (h) => new THREE.Color(h);

export const PALETTES = {
  plaza: { floor: '#140a30', floor2: '#1b0f3e', line: '#29e7ff', wall: '#241552', cap: '#ff3df2', crate: '#3a1f6e', seam: '#ffb13b', sky: ['#1a0638', '#05020f', '#ff3df2'], rim: '#29e7ff' },
  gardens: { floor: '#061f1d', floor2: '#092925', line: '#3dffb8', wall: '#10393a', cap: '#ffd23d', crate: '#1d3d2c', seam: '#ff6b9d', sky: ['#04241f', '#020a0a', '#3dffb8'], rim: '#3dffb8' },
  foundry: { floor: '#1c0c08', floor2: '#24100a', line: '#ff8a3d', wall: '#3a1a12', cap: '#ffd23d', crate: '#2d1a14', seam: '#29e7ff', sky: ['#2a0b06', '#0a0302', '#ff6a2a'], rim: '#ff8a3d' },
  orbit: { floor: '#0a0b2c', floor2: '#0f1138', line: '#8a7cff', wall: '#1a1d5a', cap: '#29e7ff', crate: '#2a1648', seam: '#ff3df2', sky: ['#0c0a33', '#02020a', '#8a7cff'], rim: '#b06bff' },
};

export const FUSELINGS = [
  { id: 'blip', name: 'Blip', trait: 'Eager', color: '#29e7ff', glow: '#bff9ff' },
  { id: 'ember', name: 'Ember', trait: 'Hot-headed', color: '#ff7a2f', glow: '#ffd2a8' },
  { id: 'moss', name: 'Moss', trait: 'Calm', color: '#4dff8a', glow: '#c8ffd9' },
  { id: 'pip', name: 'Pip', trait: 'Sneaky', color: '#ff4fd8', glow: '#ffc4f3' },
];

/** A Fuseling's portrait (public/fuse/art/), 'win' or 'lose' face. */
export const portrait = (f, face = 'win') => `art/${f.id}-${face}.webp`;

/** World position of a grid cell's centre. */
export const gx = (x) => x - (W - 1) / 2;
export const gz = (y) => y - (H - 1) / 2;

// ------------------------------------------------------------------ textures
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The arena floor: soft checker tiles with glowing seams. Returns {map, emissive}. */
export function floorTextures(pal) {
  const px = 64;
  const draw = (glowOnly) => (g, w, h) => {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        g.fillStyle = glowOnly ? '#000' : (x + y) % 2 ? pal.floor : pal.floor2;
        g.fillRect(x * px, y * px, px, px);
        if (!glowOnly) {
          const grad = g.createRadialGradient(x * px + px / 2, y * px + px / 2, 4, x * px + px / 2, y * px + px / 2, px * 0.7);
          grad.addColorStop(0, 'rgba(255,255,255,0.05)'); grad.addColorStop(1, 'rgba(0,0,0,0.12)');
          g.fillStyle = grad; g.fillRect(x * px, y * px, px, px);
        }
      }
    }
    g.strokeStyle = pal.line;
    g.globalAlpha = glowOnly ? 0.75 : 0.5;
    g.lineWidth = 2;
    for (let x = 0; x <= W; x++) { g.beginPath(); g.moveTo(x * px, 0); g.lineTo(x * px, h); g.stroke(); }
    for (let y = 0; y <= H; y++) { g.beginPath(); g.moveTo(0, y * px); g.lineTo(w, y * px); g.stroke(); }
    // little corner studs
    g.fillStyle = pal.line;
    g.globalAlpha = glowOnly ? 0.9 : 0.7;
    for (let y = 0; y <= H; y++) for (let x = 0; x <= W; x++) g.fillRect(x * px - 3, y * px - 3, 6, 6);
    g.globalAlpha = 1;
  };
  return { map: canvasTex(W * px, H * px, draw(false)), emissive: canvasTex(W * px, H * px, draw(true)) };
}

/** Crate faces: a dark panel with a glowing inset frame and a cross brace. */
export function crateTextures(pal) {
  const s = 128;
  const draw = (glowOnly) => (g) => {
    g.fillStyle = glowOnly ? '#000' : pal.crate;
    g.fillRect(0, 0, s, s);
    if (!glowOnly) {
      const grad = g.createLinearGradient(0, 0, s, s);
      grad.addColorStop(0, 'rgba(255,255,255,0.14)'); grad.addColorStop(1, 'rgba(0,0,0,0.25)');
      g.fillStyle = grad; g.fillRect(0, 0, s, s);
    }
    g.strokeStyle = pal.seam;
    g.lineWidth = 7;
    g.globalAlpha = glowOnly ? 1 : 0.85;
    g.strokeRect(16, 16, s - 32, s - 32);
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(22, 22); g.lineTo(s - 22, s - 22); g.moveTo(s - 22, 22); g.lineTo(22, s - 22); g.stroke();
    g.globalAlpha = 1;
  };
  return { map: canvasTex(s, s, draw(false)), emissive: canvasTex(s, s, draw(true)) };
}

export const ITEM_LOOK = {
  bomb: { color: '#ff3df2', label: 'Bomb +1' },
  fire: { color: '#ff8a3d', label: 'Blast +1' },
  speed: { color: '#3dffb8', label: 'Speed +1' },
  kick: { color: '#ffd23d', label: 'Kick' },
  shield: { color: '#29e7ff', label: 'Shield' },
};

/** A power-up tile face: a rounded glowing badge with a simple pictogram. */
export function itemTexture(kind) {
  const s = 128, c = ITEM_LOOK[kind].color;
  return canvasTex(s, s, (g) => {
    g.fillStyle = '#0b0420';
    roundRect(g, 4, 4, s - 8, s - 8, 26); g.fill();
    g.lineWidth = 8; g.strokeStyle = c; roundRect(g, 8, 8, s - 16, s - 16, 22); g.stroke();
    g.fillStyle = c; g.strokeStyle = c; g.lineCap = 'round'; g.lineJoin = 'round';
    const m = s / 2;
    if (kind === 'bomb') {
      g.beginPath(); g.arc(m - 4, m + 8, 30, 0, Math.PI * 2); g.fill();
      g.lineWidth = 7; g.beginPath(); g.moveTo(m + 14, m - 14); g.quadraticCurveTo(m + 28, m - 34, m + 40, m - 30); g.stroke();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(m + 42, m - 32, 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(m - 14, m - 2, 8, 0, Math.PI * 2); g.fill();
    } else if (kind === 'fire') {
      g.beginPath(); g.moveTo(m, 22); g.bezierCurveTo(m + 40, 54, m + 34, 104, m, 106); g.bezierCurveTo(m - 34, 104, m - 40, 62, m - 12, 40);
      g.bezierCurveTo(m - 10, 58, m, 62, m + 2, 64); g.bezierCurveTo(m + 8, 50, m - 4, 34, m, 22); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.ellipse(m, 86, 10, 14, 0, 0, Math.PI * 2); g.fill();
    } else if (kind === 'speed') {
      g.beginPath(); g.moveTo(m + 10, 20); g.lineTo(m - 26, 70); g.lineTo(m - 2, 70); g.lineTo(m - 12, 108); g.lineTo(m + 28, 54); g.lineTo(m + 4, 54); g.closePath(); g.fill();
    } else if (kind === 'kick') {
      g.beginPath(); g.moveTo(34, 30); g.lineTo(62, 30); g.lineTo(62, 72); g.lineTo(96, 78); g.quadraticCurveTo(106, 82, 104, 96); g.lineTo(30, 96); g.closePath(); g.fill();
      g.lineWidth = 6; g.beginPath(); g.moveTo(14, 60); g.lineTo(26, 60); g.moveTo(10, 76); g.lineTo(24, 76); g.stroke();
    } else if (kind === 'shield') {
      g.beginPath(); g.moveTo(m, 20); g.lineTo(m + 38, 34); g.quadraticCurveTo(m + 36, 88, m, 108); g.quadraticCurveTo(m - 36, 88, m - 38, 34); g.closePath(); g.fill();
      g.fillStyle = '#0b0420'; g.beginPath(); g.moveTo(m, 38); g.lineTo(m + 22, 46); g.quadraticCurveTo(m + 20, 80, m, 92); g.closePath(); g.fill();
    }
  });
}

/** The glowing inlay on top of each pillar: a framed rune, white on black (tinted per instance). */
export function capTexture() {
  return canvasTex(128, 128, (g, w) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, w);
    g.shadowColor = '#fff'; g.shadowBlur = 10;
    g.strokeStyle = '#fff'; g.lineWidth = 7; roundRect(g, 14, 14, 100, 100, 16); g.stroke();
    g.lineWidth = 5; g.beginPath(); g.moveTo(64, 34); g.lineTo(94, 64); g.lineTo(64, 94); g.lineTo(34, 64); g.closePath(); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 9, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 0.35; g.fillRect(20, 20, 88, 88);
  });
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// ------------------------------------------------------------------ geometry
/** Metal bands on a crate's twelve edges (and a plate on each corner). */
function crateFrameGeometry(size, t) {
  const h = size / 2 - t / 2, parts = [];
  for (const a of [-h, h]) for (const b of [-h, h]) {
    parts.push(new THREE.BoxGeometry(size + 0.01, t, t).translate(0, a, b));
    parts.push(new THREE.BoxGeometry(t, size + 0.01, t).translate(a, 0, b));
    parts.push(new THREE.BoxGeometry(t, t, size + 0.01).translate(a, b, 0));
  }
  for (const x of [-h, h]) for (const y of [-h, h]) for (const z of [-h, h]) parts.push(new THREE.BoxGeometry(t * 1.5, t * 1.5, t * 1.5).translate(x, y, z));
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  g.translate(0, 0, 0);
  return g;
}

export const GEO = {
  wall: new RoundedBoxGeometry(0.98, 1, 0.98, 2, 0.1),
  cap: new THREE.PlaneGeometry(0.7, 0.7).rotateX(-Math.PI / 2),
  crate: new RoundedBoxGeometry(0.86, 0.86, 0.86, 3, 0.09),
  tile: new RoundedBoxGeometry(0.62, 0.1, 0.62, 3, 0.05),
  bomb: new THREE.SphereGeometry(0.34, 48, 32),
  band: new THREE.TorusGeometry(0.33, 0.045, 16, 64),
  plate: new RoundedBoxGeometry(0.8, 0.06, 0.8, 1, 0.025),
  crateFrame: crateFrameGeometry(0.88, 0.1),
  rope: new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.36, 0), new THREE.Vector3(0.04, 0.46, 0), new THREE.Vector3(0.13, 0.5, 0), new THREE.Vector3(0.19, 0.45, 0)]), 16, 0.02, 8),
  flame: new RoundedBoxGeometry(1, 0.62, 1, 3, 0.26),
};
GEO.band.rotateX(Math.PI / 2);

/** A Fuseling: a glossy round bot with a visor, blinking eyes, a metal belt, hands, an antenna and feet. */
export function makeFuseling(look, env) {
  const g = new THREE.Group();
  const shell = new THREE.MeshPhysicalMaterial({
    color: look.color, roughness: 0.22, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.08, envMap: env, envMapIntensity: 1.1,
    sheen: 0.4, sheenColor: col(look.glow), sheenRoughness: 0.4, emissive: col(look.color), emissiveIntensity: 0.05,
  });
  const metal = new THREE.MeshStandardMaterial({ color: '#d8dbe6', metalness: 1, roughness: 0.22, envMap: env, envMapIntensity: 1.3 });
  const dark = new THREE.MeshPhysicalMaterial({ color: '#141022', roughness: 0.45, metalness: 0.3, clearcoat: 0.6, envMap: env, envMapIntensity: 0.8 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.34, 48, 32), shell);
  body.scale.set(1, 0.92, 1);
  body.position.y = 0.42;
  body.castShadow = true;
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.345, 48, 24, -1.05, 2.1, 1.0, 0.85), new THREE.MeshPhysicalMaterial({
    color: '#05030c', roughness: 0.04, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0, envMap: env, envMapIntensity: 1.8,
  }));
  visor.position.copy(body.position);
  visor.rotation.y = Math.PI / 2;           // faces +z (the bot's front)
  visor.scale.set(1.02, 0.94, 1.02);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.03, 12, 64), metal);
  belt.rotation.x = Math.PI / 2; belt.position.y = 0.3; belt.scale.set(1, 1, 0.9);
  const eyeMat = new THREE.MeshBasicMaterial({ color: col(look.glow).multiplyScalar(2.6) });
  const eyes = new THREE.Mesh(mergeGeometries([-1, 1].map((s) => new THREE.CapsuleGeometry(0.035, 0.07, 6, 12).translate(s * 0.1, 0, 0))), eyeMat);
  eyes.position.set(0, 0.46, 0.33);
  const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.022, 0.22, 10), metal);
  stalk.position.set(0, 0.83, -0.04);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.055, 20, 14), new THREE.MeshBasicMaterial({ color: col(look.color).multiplyScalar(3) }));
  tip.position.set(0, 0.95, -0.04);
  const ears = [new THREE.Mesh(mergeGeometries([-1, 1].map((s) => new THREE.CylinderGeometry(0.06, 0.07, 0.05, 20).rotateZ(s * Math.PI / 2).translate(s * 0.335, 0.45, 0))), dark)];
  const hands = [-1, 1].map((s) => {
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 14), dark);
    h.position.set(s * 0.4, 0.28, 0.02); h.castShadow = true; return h;
  });
  const feet = [-1, 1].map((s) => {
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 16), dark);
    f.scale.set(1, 0.6, 1.3);
    f.position.set(s * 0.15, 0.07, 0.02);
    f.castShadow = true;
    return f;
  });
  const rig = new THREE.Group();          // bobs and squashes
  rig.add(body, visor, belt, eyes, stalk, tip, ...ears, ...hands);
  g.add(rig, ...feet);
  // shield bubble
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.55, 40, 24), new THREE.MeshPhysicalMaterial({
    color: col('#29e7ff'), transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0, envMap: env, envMapIntensity: 2,
    emissive: col('#29e7ff'), emissiveIntensity: 0.25, depthWrite: false, iridescence: 1, iridescenceIOR: 1.5,
  }));
  bubble.position.y = 0.45;
  bubble.visible = false;
  g.add(bubble);
  g.userData = { rig, body, feet, hands, tip, eyes, bubble };
  return g;
}

/** A gradient sky with a soft horizon glow, used as background and for reflections. */
export function skyMaterial(pal) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { a: { value: col(pal.sky[0]) }, b: { value: col(pal.sky[1]) }, c: { value: col(pal.sky[2]) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 a, b, c; varying vec3 vP;
      void main(){ vec3 d = normalize(vP); float y = d.y;
        vec3 col = mix(b, a, smoothstep(-0.2, 0.8, y));
        col += c * 0.35 * exp(-abs(y + 0.05) * 7.0);
        gl_FragColor = vec4(col, 1.0); }`,
  });
}

/** Image-based light for the glossy bots and bombs. */
export function fuseEnvironment(renderer, pal) {
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMaterial(pal)));
  const panel = (c, x, y, z, w, h, k = 3) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col(c).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); scene.add(m);
  };
  panel('#ffffff', 0, 8, 2, 8, 3, 2.2);
  panel(pal.line, -7, 2, -3, 5, 1.4);
  panel(pal.cap, 7, 2, 3, 5, 1.4);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(scene, 0.04).texture;
  pm.dispose();
  scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  return tex;
}
