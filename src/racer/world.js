// Skyline Rush world: the scene (sky, skyline, elevated neon highway, city, obstacles), the car's
// physics and collisions, scoring events, effects and the autopilot. No DOM and no audio: the page
// (main.js) and the gallery preview both drive it through update() and the `on` callbacks.
import * as THREE from 'three';
import {
  Course, LANES, ROAD_HALF, TILE, POD_F, CAR, JUMP, SIZE, speedAt, reachE,
} from './course.js';
import {
  ZONES, ZONE_LEN, zoneAt, SKINS, col, BEND, bent, VERT_HEAD, cityLight,
  makeCar, podGeometry, roadGeometry, barrierGeometry, rampGeometry, archGeometry, glowMaterial,
  lampGeometry, signMaterial, JETS,
} from './look.js';
import { bake } from '../shared/proc/textures.js';
import { weather } from '../shared/proc/photo.js';
import { bevelBox } from '../shared/proc/shapes.js';

const VIEW = 330;                // how far ahead things are drawn (m)
const TILES = Math.ceil(VIEW / TILE) + 3;
const STEP = 1 / 120;            // physics step
const THREAT = 0.5;     // seconds ahead that count for a near miss (see collide)
const SHIELDS = 3;
const ARCH_EVERY = 150;
const TOWERS = 132;
const MAXP = 520;                // particles
const LAMP_EVERY = 24;           // street lamps, both sides
const LAMPS = Math.ceil(VIEW / LAMP_EVERY) * 2 + 4;
const SIGNS = 40;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const CELL_GLOW = new THREE.Color(0.25, 0.9, 1.0);
const BEACON = new THREE.Color(2.4, 0.25, 0.2);
const WHITE = new THREE.Color(1, 1, 1), STEEL = new THREE.Color('#77756f');
const HEAD = new THREE.Color(1.2, 1.35, 1.6);
const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

export class World {
  /**
   * opts: seed, skin (index), tier (0-2), autopilot, preview (gallery: never wrecks),
   * on: {hit, near(gain), cell, smash, boost(on), pad, jump, land, fall, scrape, wreck, over(stats), zone(name), mult(m)}
   */
  constructor(renderer, opts = {}) {
    this.renderer = renderer;
    this.opts = opts;
    this.on = opts.on || {};
    this.tier = opts.tier ?? 2;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(64, 1, 0.1, 900);
    this.zone = 0;
    this.pal = this.palette(ZONES[0]);
    this.env = this.light(ZONES[0]);
    this.scene.environment = this.env;
    this.scene.fog = new THREE.Fog(this.pal.fog.clone(), 70, VIEW);
    this.time = { value: 0 };
    this.carS = { value: 0 };
    this.buildSky();
    this.buildRoad();
    this.buildCity();
    this.buildObstacles();
    this.buildCar(opts.skin || 0);
    this.buildFx();
    const hemi = this.hemi = new THREE.HemisphereLight(col(ZONES[0].sky[1]), 0x1b1a1e, 0.8);
    const key = this.sunLight = new THREE.DirectionalLight(col(ZONES[0].sun), 2.4);          // the sun, low over the end of the road
    key.position.set(-1.6, 3.4, -10);
    this.ghosts = new Map();
    this.goal = 0;
    this.under = new THREE.PointLight(col(this.skin.neon), 1.6, 6, 1.8);
    this.scene.add(hemi, key, this.under);
    this.reset(opts.seed ?? ((Math.random() * 2 ** 31) | 0));
  }

  // ---------------------------------------------------------------- palette and zones
  /** The zone's reflections and sky light now; a better one replaces it when its picture has come. */
  light(zone) { return cityLight(this.renderer, zone, (env) => { if (ZONES[this.zone] === zone) this.relight(env); }); }
  relight(env) { this.env = env; this.scene.environment = env; const c = this.car; if (c) for (const m of [c.bodyMat, c.glassMat, c.trimMat, c.chromeMat]) m.envMap = env; if (this.sunLight) { this.sunLight.color.set(ZONES[this.zone].sun); this.hemi.color.set(ZONES[this.zone].sky[1]); } }
  palette(z) {
    return { sky0: col(z.sky[0]), sky1: col(z.sky[1]), sky2: col(z.sky[2]), a: col(z.a), b: col(z.b), sun: col(z.sun), win: col(z.win), fog: col(z.fog) };
  }

  blendPalette(dt) {
    const target = this.targetPal;
    if (!target) return;
    const k = 1 - Math.exp(-dt * 1.2);
    for (const key of Object.keys(this.pal)) this.pal[key].lerp(target[key], k);
    this.scene.fog.color.copy(this.pal.fog);
  }

  // ---------------------------------------------------------------- sky and skyline
  buildSky() {
    const p = this.pal;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(800, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { c0: { value: p.sky0 }, c1: { value: p.sky1 }, c2: { value: p.sky2 }, sun: { value: p.sun }, uTime: this.time },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`
        uniform vec3 c0, c1, c2, sun; uniform float uTime; varying vec3 vP;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y); }
        void main(){
          vec3 d = normalize(vP); float y = d.y;
          vec3 col = mix(c1, c0, smoothstep(0.0, 0.55, y));
          col += c2 * exp(-abs(y) * 7.0) * 0.62;
          // the sun low over the road, and cloud lit from underneath by it
          vec2 q = vec2(atan(d.x, -d.z), y - 0.115);
          float r = length(q), near = exp(-r * 3.2);
          vec2 cp = d.xz / (abs(y) + 0.16) * vec2(1.1, 0.55) + uTime * 0.004;
          float cl = vn(cp * 1.3) * 0.5 + vn(cp * 2.9 + 4.0) * 0.28 + vn(cp * 6.7 + 9.0) * 0.15 + vn(cp * 14.0) * 0.07;
          float cloud = smoothstep(0.46, 0.74, cl) * smoothstep(0.015, 0.12, y);
          vec3 under = mix(c1 * 0.8, c2 * 1.15, near * 0.9 + 0.1) + sun * near * 0.35;
          col = mix(col, mix(under, c0 * 1.1 + 0.03, smoothstep(0.55, 0.85, cl)), cloud * 0.85);
          col += sun * (1.0 - smoothstep(0.034, 0.040, r)) * 9.0 * (1.0 - cloud * 0.75);
          col += sun * (exp(-r * 16.0) * 0.9 + exp(-r * 5.0) * 0.22);
          // stars
          vec2 g = vec2(atan(d.x, d.z) * 60.0, y * 60.0);
          float s = h(floor(g)); float tw = 0.6 + 0.4 * sin(uTime * 2.0 + s * 40.0);
          col += vec3(0.9, 0.9, 1.0) * 0.45 * step(0.992, s) * smoothstep(0.35, 0.7, y) * (1.0 - cloud) * tw * (1.0 - smoothstep(0.92, 1.0, length(fract(g) - 0.5) * 3.0));
          gl_FragColor = vec4(col, 1.0);
        }`,
    }));
    this.scene.add(this.sky);

    // A distant skyline: a ring of procedural towers with lit windows.
    this.skyline = new THREE.Mesh(new THREE.CylinderGeometry(560, 560, 260, 96, 1, true), new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
      uniforms: { c: { value: p.sky1 }, w: { value: p.win }, haze: { value: p.fog } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`
        uniform vec3 c, w, haze; varying vec2 vUv;
        float h(float x){ return fract(sin(x * 91.7) * 43758.5453); }
        void main(){
          float x = vUv.x * 260.0; float id = floor(x);
          float top = 0.18 + 0.42 * h(id) * h(id * 0.37 + 3.0) + 0.12 * h(floor(x / 7.0));
          float y = vUv.y;
          if (y > top) discard;
          vec2 win = vec2(fract(x * 3.0), fract(y * 90.0));
          float lit = step(0.72, h(floor(x * 3.0) * 7.3 + floor(y * 90.0) * 1.7)) * step(0.3, win.x) * step(win.y, 0.5);
          // kilometres of evening air in front of them
          vec3 base = mix(c * 0.42, haze * 1.25, 0.45 + 0.35 * (1.0 - y)) * (0.86 + 0.28 * h(id * 1.7));
          vec3 col = base + w * lit * 0.20 * smoothstep(0.0, 0.25, top - y + 0.25);
          gl_FragColor = vec4(col, 1.0);
        }`,
    }));
    this.skyline.position.y = 20;
    this.scene.add(this.skyline);

    // The glowing city grid far below the highway.
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 900, 40, 40), new THREE.ShaderMaterial({
      uniforms: { uBend: BEND, uS: this.carS, a: { value: p.a }, b: { value: p.b }, fogC: { value: p.fog } },
      vertexShader: VERT_HEAD + /* glsl */`
        varying vec2 vW; varying float vD;
        void main(){ vW = position.xy; vec4 mv = viewPos(position); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */`
        uniform float uS; uniform vec3 a, b, fogC; varying vec2 vW; varying float vD;
        void main(){
          vec2 g = vec2(vW.x, vW.y + mod(uS, 48.0));
          vec2 f = abs(fract(g / 48.0) - 0.5);
          float line = smoothstep(0.47, 0.5, max(f.x, f.y));
          vec2 f2 = abs(fract(g / 12.0) - 0.5);
          float fine = smoothstep(0.485, 0.5, max(f2.x, f2.y)) * 0.25;
          // streets seen from above: dark blocks, and lamps and traffic strung along the roads between them
          float beads = 0.35 + 0.65 * step(0.55, fract((f.x > f.y ? g.y : g.x) / 3.1)), cars = step(0.72, fract(sin(floor((f.x > f.y ? g.y : g.x) / 2.3) * 91.7) * 43758.5));
          vec3 col = fogC * 0.16 + vec3(1.0, 0.66, 0.34) * (line * beads * 0.55 + fine * beads * 0.5) + vec3(1.0, 0.9, 0.8) * line * cars * 0.25;
          col = mix(col, fogC * 0.9, smoothstep(90.0, 520.0, vD));
          gl_FragColor = vec4(col, 1.0);
        }`,
      fog: false,
    }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -46, -300);
    this.scene.add(ground);
  }

  // ---------------------------------------------------------------- road
  buildRoad() {
    const g = roadGeometry();
    const p = this.pal;
    this.lineA = p.a; this.lineB = p.b;
    // Wet asphalt: baked colour, normal and roughness (puddles are near-mirror), lane paint in emissive.
    const asphalt = bake(this.renderer, 'asphalt', { a: '#232326', b: '#343335', p: [0.10, 0, 0, 0], seed: 11, bump: 0.8 });
    const deckMat = bent(new THREE.MeshStandardMaterial(asphalt.params({ roughness: 0.86, envMapIntensity: 0.9, normalScale: new THREE.Vector2(0.42, 0.42) })), 'deck', (sh) => {
      sh.uniforms.uS = this.carS; sh.uniforms.uA = { value: p.a }; sh.uniforms.uB = { value: p.b };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying float vRS; uniform float uS;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position;\n#ifdef USE_INSTANCING\nvRS = uS - (instanceMatrix * vec4(position, 1.0)).z;\n#else\nvRS = uS - position.z;\n#endif');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying float vRS; uniform vec3 uA, uB;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          if (vLoc.y > -0.01 && vLoc.y < 0.01) {
            float ax = abs(vLoc.x);
            float fw = fwidth(vLoc.x) + 0.004;
            float dash = smoothstep(0.43, 0.45, 1.0 - fract(vRS / 9.0)) * smoothstep(0.0, 0.02, fract(vRS / 9.0));
            float div = (1.0 - smoothstep(0.06 - fw, 0.06 + fw, abs(ax - 1.6))) * dash;
            float edge = 1.0 - smoothstep(0.08 - fw, 0.08 + fw, abs(ax - ${(ROAD_HALF - 0.2).toFixed(2)}));
            float paint = max(div, edge);
            // road paint, scuffed through to the stone, with glass beads that send light back; two polished tracks where tyres run
            float worn = smoothstep(0.012, 0.055, diffuseColor.g + 0.018);
            float track = exp(-pow((fract(ax / 3.2 + 0.5) - 0.5) * 3.2 - 0.0, 2.0) * 1.6);
            diffuseColor.rgb *= 1.0 - track * 0.22;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.61, 0.57), paint * worn * 0.9);
            totalEmissiveRadiance += (vec3(0.16, 0.16, 0.15) * div + mix(vec3(0.16), uA, 0.5) * edge * 0.35) * worn;
          }`);
    });
    deckMat.extensions = { derivatives: true };
    const concrete = bake(this.renderer, 'concrete', { a: '#77736c', b: '#55524d', seed: 4 });
    const wallMat = bent(new THREE.MeshStandardMaterial(concrete.params({ envMapIntensity: 0.4 })), 'wall');
    const steel = bake(this.renderer, 'metal', { a: '#5b5d61', b: '#a9abad', c: '#5a3520', p: [0.42, 0.72, 0.7, 0.42], seed: 9 });
    const capMat = bent(new THREE.MeshStandardMaterial(steel.params({ envMapIntensity: 1.2 })), 'cap');
    this.deck = new THREE.InstancedMesh(g.deck, deckMat, TILES);
    this.walls = new THREE.InstancedMesh(g.walls, wallMat, TILES);
    this.caps = new THREE.InstancedMesh(g.caps, capMat, TILES);
    this.rails = new THREE.InstancedMesh(g.rails, bent(new THREE.MeshBasicMaterial({ color: 0xffffff }), 'rail'), TILES);
    this.railColor = new THREE.Color();
    this.pillars = new THREE.InstancedMesh(g.pillar, wallMat, TILES);
    for (const m of [this.deck, this.walls, this.caps, this.rails, this.pillars]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.scene.add(m); }
    this.rails.setColorAt(0, new THREE.Color());

    // Street lamps: poles, glowing heads, a halo, and a pool of light on the wet road below.
    const lg = lampGeometry();
    const lampInst = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, LAMPS); m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.scene.add(m); return m; };
    this.lampPoles = lampInst(lg.metal, capMat);
    this.lampHeads = lampInst(lg.head, bent(new THREE.MeshBasicMaterial({ color: col('#fff1d6').multiplyScalar(3) }), 'lamphead'));
    this.lampGlow = lampInst(new THREE.PlaneGeometry(1, 1), glowMaterial({ soft: 3.2 }));
    this.lampGlow.setColorAt(0, new THREE.Color());
    const poolTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const x = c.getContext('2d'); const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
      return new THREE.CanvasTexture(c);
    })();
    this.lampPool = lampInst(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), bent(new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.2 }), 'pool'));
    this.lampPool.setColorAt(0, new THREE.Color());

    this.arches = new THREE.InstancedMesh(archGeometry(), bent(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.7, roughness: 0.42, envMapIntensity: 1.1 }), 'arch'), 4);     // painted steel gantries
    weather(this.arches.material, { scale: 0.8, wear: 0.5, bare: '#8d8a86', shine: 1, grime: 0.5, dirt: '#35261c', rough: 0.2, moving: true });
    this.arches.frustumCulled = false;
    this.arches.setColorAt(0, new THREE.Color());
    this.scene.add(this.arches);
  }

  // ---------------------------------------------------------------- city
  buildCity() {
    const p = this.pal;
    const seeds = new Float32Array(TOWERS);
    for (let i = 0; i < TOWERS; i++) seeds[i] = Math.random();
    // Facades: anti-aliased window grids that fade to their average at a distance (no shimmer);
    // seed < 0.45 are glass curtain walls that mirror the neon sky, the rest are concrete with punched windows.
    const facade = (key) => bent(new THREE.MeshStandardMaterial({ color: col('#0b0a14'), roughness: 0.88, metalness: 0, envMapIntensity: 1 }), key, (sh) => {
      sh.uniforms.uWin = { value: p.win }; sh.uniforms.uA = { value: p.a }; sh.uniforms.uB = { value: p.b };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aSeed; varying vec3 vLoc; varying vec3 vN; varying float vSeed; varying float vH;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vLoc = position * sc; vN = normal; vSeed = aSeed; vH = sc.y;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform vec3 uWin, uA, uB; varying vec3 vLoc; varying vec3 vN; varying float vSeed;
          varying float vH;
          #define SEED (floor(vSeed * 4096.0 + 0.5) / 4096.0)
          float hh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
          float band(float x, float a, float b, float w){ return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }
          float vnb(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + 1.0), f.x), f.y); }
          float gWin, gFar, gGlass, gMid;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          gGlass = step(SEED, 0.45);
          {
            float side = step(0.5, abs(vN.x));
            float u = side > 0.5 ? vLoc.z : vLoc.x;
            vec2 cs = gGlass > 0.5 ? vec2(1.4, 3.4) : vec2(1.5, 2.7);
            vec2 g = vec2(u / cs.x, vLoc.y / cs.y);
            vec2 f = fract(g), fw = fwidth(g);
            gFar = smoothstep(0.08, 0.25, max(fw.x, fw.y));
            gMid = smoothstep(0.025, 0.07, max(fw.x, fw.y));
            float wx = gGlass > 0.5 ? band(f.x, 0.06, 0.94, fw.x) : band(f.x, 0.22, 0.78, fw.x);
            float wy = gGlass > 0.5 ? band(f.y, 0.18, 0.92, fw.y) : band(f.y, 0.34, 0.82, fw.y);
            gWin = mix(wx * wy, gGlass > 0.5 ? 0.66 : 0.3, gFar) * step(abs(vN.y), 0.5);
            // concrete gets floor bands and a little colour per tower; glass is dark and blue-black
            float tone = hh(vec2(SEED, 2.0));
            vec3 conc = tone < 0.4 ? vec3(0.24, 0.225, 0.205) : tone < 0.72 ? vec3(0.20, 0.135, 0.105) : vec3(0.165, 0.170, 0.180);
            conc *= 0.82 + 0.18 * band(fract(vLoc.y / cs.y), 0.0, 0.12, fw.y);
            // rain has run down it for years, darkest under the sills and along the foot; panel joints every other window
            float run = vnb(vec2(u * 1.7 + SEED * 40.0, vLoc.y * 0.09)), blot = vnb(vec2(u * 0.16, vLoc.y * 0.11) + SEED * 9.0);
            conc *= (0.62 + 0.5 * run) * (0.80 + 0.35 * blot) * mix(0.70, 1.0, smoothstep(0.0, 9.0, vLoc.y));
            conc *= 1.0 - 0.35 * (1.0 - gFar) * (1.0 - smoothstep(0.0, 0.03 + fw.x, abs(fract(g.x * 0.5) - 0.5)));
            // windows sit back in the wall: the head and one side of each opening are in shade
            conc *= 1.0 - (1.0 - gMid) * 0.45 * band(f.y, 0.80, 0.90, fw.y) * band(f.x, 0.16, 0.84, fw.x);
            vec3 glass = vec3(0.015, 0.02, 0.035);
            diffuseColor.rgb = mix(conc, mix(conc, glass, gWin), gGlass);
            if (gGlass < 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.014, 0.02), gWin);
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, mix(0.55, 0.1, gWin), gGlass);
          roughnessFactor = mix(roughnessFactor, 0.15, gWin * (1.0 - gGlass) * (1.0 - gFar));`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor = mix(metalnessFactor, 0.9, gGlass * gWin);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          if (abs(vN.y) < 0.5) {
            float side = step(0.5, abs(vN.x));
            float u = side > 0.5 ? vLoc.z : vLoc.x;
            vec2 cs = gGlass > 0.5 ? vec2(1.4, 3.4) : vec2(1.5, 2.7);
            vec2 cell = floor(vec2(u / cs.x, vLoc.y / cs.y));
            float r = hh(cell + SEED * 31.7 + side * 7.0);
            float lit = step(gGlass > 0.5 ? 0.84 : 0.76, r);
            float kind = hh(cell * 0.7 + 4.0);
            vec3 tint = kind < 0.45 ? vec3(1.0, 0.72, 0.42) : kind < 0.8 ? vec3(0.62, 0.8, 1.0) : uWin;
            float b = 0.12 + 0.7 * pow(hh(cell * 1.3 + 2.0), 2.0);
            // inside each window: brighter at the bottom, like a lit room seen from below
            vec2 f = fract(vec2(u / cs.x, vLoc.y / cs.y));
            // blinds pulled to a random height, and a warm floor glow
            float blind = step(f.y, 0.4 + 0.6 * hh(cell * 2.1 + 9.0));
            float room = mix(1.0, (0.55 + 0.6 * (1.0 - f.y)) * mix(0.35, 1.0, blind), 1.0 - gMid);
            vec3 near = tint * lit * b * room;
            vec3 far = mix(uWin, vec3(1.0, 0.8, 0.6), 0.5) * (gGlass > 0.5 ? 0.06 : 0.09);
            totalEmissiveRadiance += gWin * mix(near, far, gFar);
            float trim = 1.0 - smoothstep(0.0, 0.45, vH - vLoc.y);
            totalEmissiveRadiance += mix(uA, uB, step(0.5, fract(SEED * 7.0))) * trim * 0.55 * step(0.78, fract(SEED * 3.1));
          }`);
    });
    const box = bevelBox(1, 1, 1, 0.012, 1).translate(0, 0.5, 0);
    box.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    this.towers = new THREE.InstancedMesh(box, facade('tower'), TOWERS);
    // Crowns: a narrower setback on top of most towers, with its own windows and trim.
    const crown = bevelBox(1, 1, 1, 0.02, 1).translate(0, 0.5, 0);
    crown.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds.map((v) => (v * 3.7) % 1), 1));
    this.crowns = new THREE.InstancedMesh(crown, facade('crown'), TOWERS);
    // Rooftop masts with blinking beacons.
    this.masts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.14, 1, 6).translate(0, 0.5, 0), bent(new THREE.MeshStandardMaterial({ color: col('#5c5b5a'), metalness: 0.8, roughness: 0.5 }), 'mast'), TOWERS);
    this.beacons = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), glowMaterial({ soft: 3 }), TOWERS);
    this.beacons.setColorAt(0, new THREE.Color());
    // Neon signs hung on the near towers, facing the road.
    const sg = new THREE.PlaneGeometry(1, 1);
    const sSeeds = new Float32Array(SIGNS);
    for (let i = 0; i < SIGNS; i++) sSeeds[i] = Math.random();
    sg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sSeeds, 1));
    this.signs = new THREE.InstancedMesh(sg, signMaterial(this.time), SIGNS);
    this.signs.setColorAt(0, new THREE.Color());
    for (const m of [this.towers, this.crowns, this.masts, this.beacons, this.signs]) {
      m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.scene.add(m);
    }
    this.towerData = [];
  }

  placeTower(i, s) {
    const r = Math.random;
    const near = i % 3 !== 0;
    const side = i % 2 ? 1 : -1;
    const x = side * (near ? 17 + r() * 10 : 34 + r() * 34);
    const w = 6 + r() * (near ? 7 : 14), d = 6 + r() * 10;
    const h = near ? 26 + r() * 52 : 50 + r() * 110;
    const crown = r() < 0.7 ? { w: 0.45 + r() * 0.35, d: 0.45 + r() * 0.35, h: 6 + r() * 18 } : null;
    const mast = r() < 0.55 ? 4 + r() * 10 : 0;
    const sign = near && r() < 0.75 ? { y: 4 + r() * 18, w: 2.4 + r() * 1.8, h: 7 + r() * 9, z: (r() - 0.5) * 0.6, hue: (r() * 4) | 0 } : null;
    this.towerData[i] = { s, x, w, d, h, crown, mast, sign };
  }

  // ---------------------------------------------------------------- obstacles
  buildObstacles() {
    const p = this.pal;
    const inst = (geo, mat, n) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.frustumCulled = false; m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(m);
      return m;
    };
    // Barriers: cast concrete with reflective chevrons painted on, and a warning lamp along the top.
    const bmat = bent(new THREE.MeshStandardMaterial({ color: col('#8f8b84'), roughness: 0.86, metalness: 0 }), 'barrier', (sh) => {
      sh.uniforms.uA = { value: p.a }; sh.uniforms.uT = this.time;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying vec3 vN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position; vN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uA; uniform float uT; varying vec3 vLoc; varying vec3 vN;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float chev = step(0.5, fract((abs(vLoc.x) * 1.1 - vLoc.y * 1.1) + uT * 0.6));
          float band = step(0.25, vLoc.y) * step(vLoc.y, 0.85);
          float face = step(0.5, vN.z);
          float sign_ = band * face; diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.72, 0.70, 0.66), uA * uA * 0.9, chev), sign_ * 0.94);
          totalEmissiveRadiance += uA * chev * sign_ * 0.42;
          totalEmissiveRadiance += uA * smoothstep(${(SIZE.barrier.h - 0.12).toFixed(2)}, ${SIZE.barrier.h.toFixed(2)}, vLoc.y) * 1.5;`);
    });
    weather(bmat, { scale: 1.4, wear: 0.4, bare: '#b9b4aa', grime: 0.4, dirt: '#33302b', dust: 0.2, bump: 0.006, grain: 22, moving: true });
    this.barriers = inst(barrierGeometry(), bmat, 64);

    const pg = podGeometry();
    const podMat = bent(new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, metalness: 0.6, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.1 }), 'pod');
    weather(podMat, { scale: 1.2, grime: 0.35, dirt: '#26221d', dust: 0.25, rough: 0.14, wear: 0.3, rim: 0.4, moving: true, lines: 'min(abs(vPhP.z + 0.72), min(abs(vPhP.z - 0.62), abs(vPhP.y - 0.30)))' });
    const podLightMat = bent(new THREE.MeshBasicMaterial({ color: 0xffffff }), 'podlight');
    this.podBodies = pg.bodies.map((g) => inst(g, podMat, 24));
    this.podLights = pg.lights.map((g) => inst(g, podLightMat, 24));
    for (const m of [...this.podBodies, ...this.podLights]) m.setColorAt(0, new THREE.Color());

    this.cells = inst(new THREE.OctahedronGeometry(0.42, 0), bent(new THREE.MeshBasicMaterial({ color: col('#7ff9ff').multiplyScalar(2.4) }), 'cell'), 96);
    this.cellGlow = inst(new THREE.PlaneGeometry(1, 1), glowMaterial({ soft: 3 }), 96);
    this.cellGlow.setColorAt(0, new THREE.Color());

    this.pads = inst(new THREE.PlaneGeometry(SIZE.pad.hw * 2, SIZE.pad.len), new THREE.ShaderMaterial({
      uniforms: { uBend: BEND, uT: this.time, uC: { value: p.b } },
      vertexShader: VERT_HEAD + 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * viewPos(position); }',
      fragmentShader: /* glsl */`
        uniform float uT; uniform vec3 uC; varying vec2 vUv;
        void main(){
          vec2 q = vUv - 0.5;
          float chev = fract(vUv.y * 3.0 - abs(q.x) * 1.6 - uT * 2.5);
          float a = smoothstep(0.0, 0.15, chev) * (1.0 - smoothstep(0.35, 0.5, chev));
          float frame = step(0.44, max(abs(q.x), abs(q.y)));
          gl_FragColor = vec4(uC * (a * 1.6 + frame * 1.2 + 0.12), 1.0);
        }`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }), 8);
    this.ramps = inst(rampGeometry(), bent(new THREE.MeshStandardMaterial({ color: col('#6f7073'), roughness: 0.45, metalness: 0.85, emissive: p.a, emissiveIntensity: 0.10 }), 'ramp'), 4);
    weather(this.ramps.material, { scale: 0.9, wear: 0.6, bare: '#c9c8c4', shine: 1, grime: 0.5, dirt: '#4a2f1c', rough: 0.25, bump: 0.003, moving: true });
  }

  // ---------------------------------------------------------------- car
  buildCar(skinIndex) {
    if (this.car) { this.scene.remove(this.car.group); this.car.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }
    const skin = SKINS[skinIndex] || SKINS[0];
    this.skin = skin;
    this.car = makeCar(skin, this.env);
    this.scene.add(this.car.group);
    if (this.under) this.under.color.set(skin.neon);
    if (!this.blob) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const x = c.getContext('2d');
      const gr = x.createRadialGradient(32, 32, 2, 32, 32, 31);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
      const tex = new THREE.CanvasTexture(c);
      this.blob = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 5.2), bent(new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false }), 'blob'));
      this.blob.rotation.x = -Math.PI / 2;
      this.glowUnder = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 5.6), bent(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), 'under'));
      this.glowUnder.rotation.x = -Math.PI / 2;
      this.scene.add(this.blob, this.glowUnder);
      this.jets = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), glowMaterial({ soft: 2.2 }), 4);
      this.jets.frustumCulled = false;
      for (let k = 0; k < 4; k++) this.jets.setColorAt(k, new THREE.Color());
      this.scene.add(this.jets);
    }
    this.glowUnder.material.color.set(skin.neon).multiplyScalar(0.16);
  }

  setSkin(i) { this.buildCar(i); }

  // ---------------------------------------------------------------- online: rival cars and the finish line
  /** Rival cars in an online race, [{id, skin}]: translucent, never collide (lag must not decide a crash). */
  setGhosts(list) {
    for (const g of this.ghosts.values()) {
      this.scene.remove(g.car.group);
      g.car.group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    }
    this.ghosts.clear();
    for (const { id, skin } of list) {
      const car = makeCar(SKINS[skin] || SKINS[0], this.env);
      car.group.traverse((o) => {
        if (!o.isMesh) return;
        o.material.transparent = true; o.material.opacity = 0.6; o.material.depthWrite = false;
      });
      car.group.visible = false;
      this.scene.add(car.group);
      this.ghosts.set(id, { car, s: 0, ts: 0, x: 0, tx: 0, y: 0, ty: 0, v: 0, w: 0, f: 0, seen: false, z: 0, spin: 0 });
    }
  }

  /** A rival's latest progress: {s, x, y, v, w (wrecked), f (finished)}. */
  ghost(id, d) {
    const g = this.ghosts.get(id);
    if (!g || !d) return;
    g.ts = +d.s || 0; g.v = +d.v || 0; g.tx = +d.x || 0; g.ty = +d.y || 0; g.w = d.w ? 1 : 0; g.f = d.f ? 1 : 0;
    if (!g.seen) { g.s = g.ts; g.x = g.tx; g.seen = true; }
  }

  placeGhosts(dt) {
    const T = this.time.value;
    for (const g of this.ghosts.values()) {
      // Between updates (about 8 a second) a rival keeps its speed; small errors ease out.
      if (!g.w) g.ts += g.v * dt;
      g.s += (g.ts - g.s) * (1 - Math.exp(-dt * 5));
      g.x += (g.tx - g.x) * (1 - Math.exp(-dt * 8));
      g.y += (g.ty - g.y) * (1 - Math.exp(-dt * 8));
      if (g.w) g.spin += dt * 6 * Math.max(0, 1 - g.spin / 6);
      g.z = -(g.s - this.s);
      const grp = g.car.group;
      grp.visible = g.seen && !this.flat && g.z < 9 && g.z > -VIEW * 0.9;
      if (!grp.visible) continue;
      grp.position.set(g.x, g.y + 0.36 + Math.sin(T * 7 + g.s) * 0.03, g.z);
      if (g.w) grp.rotation.set(g.spin * 0.4, g.spin * 0.7, g.spin);
      else grp.rotation.set(0, -(g.tx - g.x) * 0.06, -(g.tx - g.x) * 0.12);
    }
  }

  /** Online races end at a line `m` metres down the road (0: no line, the solo run). */
  setGoal(m) {
    this.goal = m || 0;
    if (!this.goalArch && this.goal) {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 64;
      const x = c.getContext('2d');
      for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#fff'; x.fillRect(i * 16, j * 16, 16, 16); }
      x.fillStyle = 'rgba(10,6,30,0.85)'; x.fillRect(150, 6, 212, 52);
      x.fillStyle = '#ffd23d'; x.font = 'bold 44px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText('FINISH', 256, 34);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const w = ROAD_HALF * 2 + 2;
      const grp = new THREE.Group();
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 8), bent(new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.6, 1.6, 1.6), side: THREE.DoubleSide, fog: false }), 'goal'));
      banner.position.y = 6.2;
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(w - 2, 1.6), bent(new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.8, depthWrite: false }), 'goal'));
      stripe.rotation.x = -Math.PI / 2; stripe.position.y = 0.04;
      const postMat = bent(new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.7, 0.4) }), 'goal');
      for (const sx of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.35, 7, 0.35), postMat);
        post.position.set(sx * w / 2, 3.5, 0);
        grp.add(post);
      }
      grp.add(banner, stripe);
      this.goalArch = grp;
      this.scene.add(grp);
    }
    if (this.goalArch) this.goalArch.visible = false;
  }

  // ---------------------------------------------------------------- effects
  buildFx() {
    this.parts = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), glowMaterial({ soft: 2.4 }), MAXP);
    this.parts.frustumCulled = false; this.parts.count = 0;
    this.parts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.parts.setColorAt(0, new THREE.Color());
    this.scene.add(this.parts);
    this.P = { s: new Float32Array(MAXP), x: new Float32Array(MAXP), y: new Float32Array(MAXP), vs: new Float32Array(MAXP), vx: new Float32Array(MAXP), vy: new Float32Array(MAXP), life: new Float32Array(MAXP), max: new Float32Array(MAXP), size: new Float32Array(MAXP), g: new Float32Array(MAXP), col: Array.from({ length: MAXP }, () => new THREE.Color()), n: 0 };

    // Speed lines live in camera space (not bent).
    const SL = this.tier >= 1 ? 70 : 36;
    this.lines = new THREE.InstancedMesh(new THREE.BoxGeometry(0.014, 0.014, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), SL);
    this.lines.frustumCulled = false;
    this.lineData = Array.from({ length: SL }, () => this.newLine({}, true));
    this.camera.add(this.lines);
    this.scene.add(this.camera);

    // Light trails from the two rear jets: ribbons along the car's recent path.
    const N = 28;
    this.trailN = N;
    const pos = new Float32Array(2 * N * 2 * 3), a = new Float32Array(2 * N * 2);
    const idx = [];
    for (let t = 0; t < 2; t++) for (let i = 0; i < N - 1; i++) {
      const o = t * N * 2 + i * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
    for (let t = 0; t < 2; t++) for (let i = 0; i < N; i++) { a[t * N * 2 + i * 2] = 1 - i / (N - 1); a[t * N * 2 + i * 2 + 1] = 1 - i / (N - 1); }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('aA', new THREE.BufferAttribute(a, 1));
    tg.setIndex(idx);
    this.trail = new THREE.Mesh(tg, new THREE.ShaderMaterial({
      uniforms: { uBend: BEND, uC: { value: new THREE.Color() }, uO: { value: 0 } },
      vertexShader: VERT_HEAD + 'attribute float aA; varying float vA; void main(){ vA = aA; gl_Position = projectionMatrix * viewPos(position); }',
      fragmentShader: 'uniform vec3 uC; uniform float uO; varying float vA; void main(){ float a = vA * vA * uO; gl_FragColor = vec4(uC * a, a); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    this.trail.frustumCulled = false;
    this.scene.add(this.trail);
    this.hist = [];    // [{t, x, y}]
  }

  newLine(l, spread) {
    const a = Math.random() * Math.PI * 2, r = 2.2 + Math.random() * 6;
    l.x = Math.cos(a) * r; l.y = Math.sin(a) * r * 0.6 + 0.6;
    l.z = spread ? -5 - Math.random() * 70 : -75 - Math.random() * 10;
    return l;
  }

  burst(s, x, y, color, n, speed = 8, { size = 0.5, life = 0.6, g = 10, up = 2 } = {}) {
    const P = this.P;
    for (let k = 0; k < n; k++) {
      const i = P.n < MAXP ? P.n++ : Math.floor(Math.random() * MAXP);
      const a = Math.random() * Math.PI * 2, b = Math.random() * 2 - 1;
      const sp = speed * (0.4 + Math.random() * 0.6);
      P.s[i] = s; P.x[i] = x; P.y[i] = y;
      P.vs[i] = Math.cos(a) * sp * Math.sqrt(1 - b * b); P.vx[i] = Math.sin(a) * sp * Math.sqrt(1 - b * b); P.vy[i] = b * sp + up;
      P.life[i] = P.max[i] = life * (0.6 + Math.random() * 0.6);
      P.size[i] = size * (0.6 + Math.random() * 0.8);
      P.g[i] = g;
      P.col[i].copy(color);
    }
  }

  // ---------------------------------------------------------------- run state
  reset(seed) {
    this.seed = seed;
    this.course = new Course(seed);
    this.s = 0; this.v = 0; this.x = 0; this.vx = 0; this.y = 0; this.vy = 0;
    this.air = false; this.onRamp = false; this.falling = false;
    this.shields = SHIELDS; this.invuln = 0; this.slowT = 0;
    this.meter = 0.25; this.boosting = false; this.padT = 0; this.boostKick = 0;
    this.score = 0; this.chain = 0; this.mult = 1;
    this.stats = { near: 0, cells: 0, smash: 0, jumps: 0, boosts: 0, maxMult: 1, hits: 0 };
    this.state = 'ready';     // ready | play | wreck | over
    this.wreckT = 0; this.spin = 0;
    this.shake = 0; this.scrape = 0;
    this.zone = 0; this.targetPal = this.palette(ZONES[0]);
    this.raceT = 0; this.finished = false; this.finishT = 0;
    for (const g of this.ghosts.values()) { g.seen = false; g.w = 0; g.f = 0; g.spin = 0; g.car.group.visible = false; }
    for (let i = 0; i < TOWERS; i++) this.placeTower(i, (i / TOWERS) * (VIEW + 60) - 30 + Math.random() * 6);
    this.P.n = 0;
    this.hist.length = 0;
    this.acc = 0;
    this.autoX = 0;
    this.course.ensure(VIEW + 40);
    this.place(0);
  }

  start() { this.state = 'play'; this.v = Math.max(this.v, 12); }

  // ---------------------------------------------------------------- per frame
  /** input: {targetX (number|null), axis (-1..1), boost (bool, held)} */
  update(dt, input = {}) {
    dt = Math.min(dt, 0.5);
    this.time.value += dt;
    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP && steps < 64) { this.step(STEP, input); this.acc -= STEP; steps++; }
    if (steps >= 64) this.acc = 0;
    this.blendPalette(dt);
    this.place(dt);
  }

  step(dt, input) {
    const playing = this.state === 'play';
    const wreck = this.state === 'wreck';
    const cruise = speedAt(this.s);
    if (playing) {
      this.raceT += dt;
      // Online: over the line the car drives itself (a lap of honour) and cannot crash any more.
      if (this.goal && !this.finished && this.s >= this.goal) { this.finished = true; this.finishT = this.raceT; this.on.finish?.(this.finishT); }
    }
    if ((this.opts.autopilot || this.finished) && playing) input = this.autopilot();

    // Boost: hold/tap to spend the meter; pads give a free burst.
    if (playing) {
      if (input.boost && !this.boosting && this.meter >= 0.3) { this.boosting = true; this.stats.boosts++; this.on.boost?.(true); this.boostKick = 1; }
      if (this.boosting) {
        this.meter -= dt * 0.3;
        if (this.meter <= 0) { this.meter = 0; this.boosting = false; if (this.padT <= 0) this.on.boost?.(false); }
      }
      this.padT = Math.max(0, this.padT - dt);
    }
    const boosted = this.boosting || this.padT > 0;

    // Speed.
    let target = this.state === 'ready' ? 0 : cruise * (boosted ? 1.42 : 1) * (this.slowT > 0 ? 0.72 : 1);
    if (wreck) target = 0;
    if (this.air) target = Math.max(target, cruise);
    const rate = target > this.v ? (this.state === 'ready' ? 30 : 16) : (wreck ? 22 : 26);
    this.v += clamp(target - this.v, -rate * dt, rate * dt);
    this.slowT = Math.max(0, this.slowT - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.boostKick = Math.max(0, this.boostKick - dt * 1.5);
    const ds = this.v * dt;
    this.s += ds;

    // Steering.
    if (playing) {
      const lim = ROAD_HALF - CAR.hw - 0.05;
      let want;
      if (input.targetX != null) want = clamp((input.targetX - this.x) * 9, -17, 17);
      else want = (input.axis || 0) * 15;
      if (this.air) want *= 0.5;
      this.vx += clamp(want - this.vx, -90 * dt, 90 * dt);
      this.x += this.vx * dt;
      if (Math.abs(this.x) > lim) {
        this.x = Math.sign(this.x) * lim;
        if (Math.abs(this.vx) > 3) { this.scrape = 0.15; this.on.scrape?.(); }
        this.vx *= 0.2;
      }
    } else if (wreck) {
      this.x += this.vx * dt; this.vx *= 1 - dt * 2;
    }
    if (this.scrape > 0) {
      this.scrape -= dt;
      if (Math.random() < 0.6) this.burst(this.s - 1, Math.sign(this.x) * (ROAD_HALF - 0.1), 0.3, new THREE.Color(1.6, 1.2, 0.6), 2, 6, { life: 0.4, size: 0.3, g: 14 });
    }

    // Vertical: ramps, jumps, gaps.
    const ramp = this.findRamp();
    if (!this.air && !this.falling) {
      if (ramp) {
        const k = clamp((this.s - ramp.e) / SIZE.ramp.len, 0, 1);
        this.y = SIZE.ramp.h * k;
        this.onRamp = ramp;
      } else if (this.onRamp) {
        this.air = true; this.vy = JUMP.vy; this.onRamp = false;
        this.stats.jumps++; this.addScore(200); this.on.jump?.();
      } else {
        this.y = 0;
        if (this.course.gapAt(this.s) && this.state !== 'ready') { this.falling = true; this.vy = 0; }
      }
    }
    if (this.air || this.falling) {
      this.vy -= JUMP.g * dt;
      this.y += this.vy * dt;
      if (this.air && this.y <= 0) {
        if (this.course.gapAt(this.s)) { this.air = false; this.falling = true; }
        else { this.y = 0; this.air = false; this.on.land?.(Math.min(1, -this.vy / 14)); this.shake = Math.max(this.shake, 0.25); }
      }
      if (this.falling && this.y < -3) this.fell();
    }

    if (playing) {
      this.addScore(ds * 2);
      this.collide(boosted);
    }
    if (wreck) {
      this.wreckT += dt; this.spin += dt * 9 * Math.max(0, 1 - this.wreckT);
      if (this.wreckT > 1.7) { this.state = 'over'; this.on.over?.(this.summary()); }
    }

    // Zones.
    const z = zoneAt(this.s);
    if (z !== this.zone) {
      this.zone = z;
      this.targetPal = this.palette(ZONES[z]);
      this.relight(this.light(ZONES[z]));
      this.on.zone?.(ZONES[z].name);
    }
    this.course.ensure(this.s + VIEW + 40);
    this.course.prune(this.s);

    // Remember where the car was, for the light trails.
    this.hist.unshift({ t: this.time.value, x: this.x, y: this.y });
    if (this.hist.length > 90) this.hist.length = 90;
  }

  findRamp() {
    for (const it of this.course.items) {
      if (it.e > this.s) break;
      if (it.type === 'ramp' && this.s <= it.e + SIZE.ramp.len) return it;
    }
    return null;
  }

  addScore(n) { this.score += n * this.mult; }

  setChain(c) {
    this.chain = c;
    const m = Math.min(8, 1 + Math.floor(c / 4));
    if (m !== this.mult) { this.mult = m; this.stats.maxMult = Math.max(this.stats.maxMult, m); this.on.mult?.(m); }
  }

  collide(boosted) {
    const s = this.s, x = this.x, y = this.y;
    const ahead = 8 + Math.max(12, this.v * THREAT) / (1 - POD_F); // far enough to see a pod's threat
    for (const it of this.course.items) {
      if (it.e > s + ahead) break;
      if (it.dead) continue;
      const t = it.type;
      if (t === 'barrier' || t === 'pod') {
        const S = SIZE[t];
        const along = t === 'pod' ? (1 - POD_F) * (it.e - s) : it.e - s;
        const reach = (S.len + CAR.len) / 2;
        const side = Math.abs(x - it.x) - (S.hw + CAR.hw);
        if (!it.hit && Math.abs(along) < reach && side < 0 && y < S.h - 0.1) {
          if (boosted) { this.smash(it); continue; }
          if (this.invuln > 0) continue;
          it.hit = true;
          this.hit(it);
          if (this.state !== 'play') return;
          continue;
        }
        // Every close pass is a near miss (score, meter, missions), but only a dodge builds the
        // chain that raises the multiplier: the car was lined up to hit it in the last stretch
        // before it (THREAT seconds of travel) and got out of the way. Without this, parking just
        // off the middle of an outer lane passed every middle-lane obstacle close, kept the
        // multiplier at x8 with no risk and scored about 6x more per km.
        if (!it.threat && side < 0 && along > 0 && along < reach + Math.max(12, this.v * THREAT)) it.threat = true;
        if (!it.passed && along < -reach) {
          it.passed = true;
          if (!it.hit && side < 0.75 && y < S.h + 0.6) {
            this.stats.near++;
            this.meter = Math.min(1, this.meter + 0.04);
            if (it.threat) this.setChain(this.chain + 1);
            const gain = 150 * (it.threat ? this.mult : 1);
            this.score += gain;
            this.on.near?.(gain, it);
          }
        }
      } else if (t === 'cell') {
        if (Math.abs(it.e - s) < 1.7 && Math.abs(x - it.x) < 1.45 && Math.abs(y + 0.45 - it.y) < 1.4) {
          it.dead = true;
          this.stats.cells++;
          this.meter = Math.min(1, this.meter + 0.085);
          this.addScore(40);
          this.burst(it.e, it.x, it.y, new THREE.Color(0.5, 1.8, 2.0), 10, 4, { life: 0.35, size: 0.2, g: 0 });
          this.on.cell?.(this.stats.cells);
        }
      } else if (t === 'pad') {
        if (!it.used && s >= it.e - SIZE.pad.len / 2 && s <= it.e + SIZE.pad.len / 2 && Math.abs(x - it.x) < SIZE.pad.hw + 0.5 && y < 0.4) {
          it.used = true;
          this.padT = 1.8; this.boostKick = 1;
          this.meter = Math.min(1, this.meter + 0.25);
          this.on.pad?.();
        }
      }
    }
  }

  smash(it) {
    it.dead = true; it.hit = true;
    this.stats.smash++;
    this.setChain(this.chain + 1);
    this.addScore(100);
    const c = it.type === 'pod' ? new THREE.Color(2.2, 0.6, 1.4) : this.pal.a.clone().multiplyScalar(2);
    const s = it.type === 'pod' ? this.s + (1 - POD_F) * (it.e - this.s) : it.e;
    this.burst(s, it.x, 0.6, c, 40, 14, { life: 0.7, size: 0.5, g: 12, up: 4 });
    this.shake = Math.max(this.shake, 0.35);
    this.on.smash?.(it);
  }

  hit(it) {
    this.stats.hits++;
    this.setChain(0);
    this.shake = 1;
    this.burst(this.s - 1.6, this.x, 0.6, new THREE.Color(2.4, 1.2, 0.4), 36, 12, { life: 0.6, size: 0.45, g: 16, up: 3 });
    if (this.opts.preview || this.finished) { this.invuln = 1.2; this.slowT = 0.6; this.on.hit?.(it, this.shields); return; }
    this.shields--;
    if (this.shields <= 0) { this.wreck(); return; }
    this.invuln = 1.6; this.slowT = 0.9;
    this.v *= 0.7;
    this.on.hit?.(it, this.shields);
  }

  fell() {
    const g = this.course.gaps.find((q) => this.s < q.s1 + 20) || { s1: this.s };
    this.falling = false; this.air = false; this.y = 0; this.vy = 0;
    this.s = Math.max(this.s, g.s1 + 6);
    if (this.opts.preview || this.finished) { this.invuln = 1.5; return; }
    this.shields--;
    this.stats.hits++;
    this.setChain(0);
    this.on.fall?.(this.shields);
    if (this.shields <= 0) { this.wreck(); return; }
    this.invuln = 2;
  }

  wreck() {
    this.shields = 0;
    this.state = 'wreck';
    this.wreckT = 0;
    this.boosting = false; this.padT = 0;
    this.vy = 6; this.air = true;
    this.shake = 1.4;
    this.burst(this.s, this.x, 0.8, new THREE.Color(2.6, 1.0, 0.3), 90, 18, { life: 1.1, size: 0.7, g: 10, up: 5 });
    this.burst(this.s, this.x, 0.8, col(this.skin.neon).multiplyScalar(2.2), 50, 10, { life: 0.9, size: 0.5, g: 6 });
    this.on.wreck?.();
  }

  summary() {
    return { score: Math.round(this.score), dist: Math.round(this.s), ...this.stats, seed: this.seed };
  }

  /** Steer by looking ahead: pick the lane whose first obstacle is furthest away. */
  autopilot() {
    const s = this.s, v = Math.max(this.v, 20);
    const look = v * 2.4;
    const block = [look, look, look], bonus = [0, 0, 0];
    for (const it of this.course.items) {
      if (it.e > s + look) break;
      if ((it.type === 'barrier' || it.type === 'pod') && it.e < s - reachE(it.type)) continue;
      if (it.type !== 'barrier' && it.type !== 'pod' && it.e < s - 1) continue;
      if (it.dead || it.hit) continue;
      for (let l = 0; l < 3; l++) {
        const dx = Math.abs(LANES[l] - it.x);
        if ((it.type === 'barrier' || it.type === 'pod') && dx < SIZE[it.type].hw + CAR.hw + 0.25) {
          block[l] = Math.min(block[l], Math.max(0, it.e - s - reachE(it.type) - 1));
        } else if (it.type === 'cell' && dx < 1.2 && it.e - s < 50) bonus[l] += 3;
        else if (it.type === 'pad' && dx < 1.2) bonus[l] += 12;
      }
    }
    let best = this.autoLane ?? 1, bestV = -1e9;
    for (let l = 0; l < 3; l++) {
      // Lanes on the way must stay clear for as long as the move takes.
      // Lanes on the way must stay clear until the car is through them; the lane it is in
      // only until it has slid out of it.
      const from = clamp(Math.round((this.x + 3.2) / 3.2), 0, 2);
      const lo = Math.min(from, l), hi = Math.max(from, l);
      let ok = true;
      for (let k = lo; k <= hi; k++) {
        if (k === l) continue;
        const clearOf = k === from ? 1.7 : Math.abs(LANES[k] - this.x) + 1.7;
        if (block[k] < v * (clearOf / 13 + 0.1) + 1) ok = false;
      }
      if (!ok) continue;
      const val = block[l] + bonus[l] - Math.abs(LANES[l] - this.x) * 0.8 + (l === this.autoLane ? 2 : 0);
      if (val > bestV) { bestV = val; best = l; }
    }
    this.autoLane = best;
    const ahead = block.reduce((a, b) => Math.min(a, b), look);
    return { targetX: LANES[best], boost: this.meter > 0.95 || (this.meter > 0.35 && ahead < v * 0.5 && block[best] < v * 0.6) };
  }

  // ---------------------------------------------------------------- placing everything
  place(dt) {
    const s = this.s, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e3 = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), sc = new THREE.Vector3();
    const Z = (ws) => -(ws - s);
    this.carS.value = s;

    // The bend: gentle curves and crests that drift with distance.
    // Off while the camera is not looking down the road (the garage orbit), where it would warp.
    BEND.value.set(
      0.00085 * Math.sin(s * 0.0019) + 0.0005 * Math.sin(s * 0.0053 + 1.3),
      0.00022 * Math.sin(s * 0.0031 + 0.5) + 0.00016,
    ).multiplyScalar(this.flat ? 0 : 1);

    // Road tiles (with gaps), rails and pillars.
    const first = Math.floor((s - 16) / TILE);
    const rc = this.railColor.copy(this.pal.a).multiplyScalar(0.85);
    let n = 0, np = 0;
    for (let i = 0; i < TILES; i++) {
      const t = first + i, ts = t * TILE + TILE / 2;
      if (this.course.gapAt(ts)) continue;
      m.makeTranslation(0, 0, Z(ts));
      this.deck.setMatrixAt(n, m); this.walls.setMatrixAt(n, m); this.caps.setMatrixAt(n, m); this.rails.setMatrixAt(n, m); this.rails.setColorAt(n, rc);
      n++;
      if (t % 4 === 0) { this.pillars.setMatrixAt(np++, m); }
    }
    for (const mm of [this.deck, this.walls, this.caps, this.rails]) { mm.count = n; mm.instanceMatrix.needsUpdate = true; }
    this.pillars.count = np; this.pillars.instanceMatrix.needsUpdate = true;
    this.rails.instanceColor.needsUpdate = true;

    // Street lamps on both walls, skipping gaps.
    let nl = 0;
    const warm = this.lampCol || (this.lampCol = new THREE.Color());
    warm.set('#ffd9a8').lerp(this.pal.b, 0.25);
    for (let k = Math.ceil((s - 12) / LAMP_EVERY); k * LAMP_EVERY < s + VIEW && nl < LAMPS - 1; k++) {
      const ls = k * LAMP_EVERY;
      if (this.course.gapAt(ls)) continue;
      for (const side of [-1, 1]) {
        e3.set(0, side > 0 ? Math.PI : 0, 0);
        m.compose(p.set(side * (ROAD_HALF + 0.3), 0.42, Z(ls)), q.setFromEuler(e3), one);
        this.lampPoles.setMatrixAt(nl, m); this.lampHeads.setMatrixAt(nl, m);
        const hx = side * (ROAD_HALF + 0.3 - 1.5);
        m.compose(p.set(hx, 6.45, Z(ls)), q.identity(), sc.setScalar(2.6));
        this.lampGlow.setMatrixAt(nl, m); this.lampGlow.setColorAt(nl, warm);
        m.compose(p.set(hx * 0.9, 0.02, Z(ls)), q.identity(), sc.set(6.5, 1, 9));
        this.lampPool.setMatrixAt(nl, m); this.lampPool.setColorAt(nl, warm);
        nl++;
      }
    }
    for (const mm of [this.lampPoles, this.lampHeads, this.lampGlow, this.lampPool]) {
      mm.count = nl; mm.instanceMatrix.needsUpdate = true; if (mm.instanceColor) mm.instanceColor.needsUpdate = true;
    }

    // Arches.
    let na = 0;
    for (let k = Math.ceil((s - 10) / ARCH_EVERY); k * ARCH_EVERY < s + VIEW && na < 4; k++) {
      m.makeTranslation(0, 0, Z(k * ARCH_EVERY));
      this.arches.setMatrixAt(na, m);
      this.arches.setColorAt(na, (k % 2 ? this.pal.a : this.pal.b).clone().lerp(STEEL, 0.55));
      na++;
    }
    this.arches.count = na; this.arches.instanceMatrix.needsUpdate = true; if (this.arches.instanceColor) this.arches.instanceColor.needsUpdate = true;

    // City towers, recycled as they fall behind.
    const T = this.time.value;
    const signCols = this.signCols || (this.signCols = [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()]);
    signCols[0].copy(this.pal.a); signCols[1].copy(this.pal.b); signCols[2].set('#ffd23d'); signCols[3].set('#ff4d6d');
    let ns = 0;
    let far = -1e9;
    for (const d of this.towerData) far = Math.max(far, d.s);
    for (let i = 0; i < TOWERS; i++) {
      const d = this.towerData[i];
      if (d.s < s - 30) { this.placeTower(i, far + (VIEW + 60) / TOWERS * (0.6 + Math.random() * 0.8)); far = this.towerData[i].s; }
      const t = this.towerData[i];
      m.compose(p.set(t.x, -46, Z(t.s)), q.identity(), sc.set(t.w, t.h, t.d));
      this.towers.setMatrixAt(i, m);
      const top = -46 + t.h;
      if (t.crown) m.compose(p.set(t.x, top, Z(t.s)), q.identity(), sc.set(t.w * t.crown.w, t.crown.h, t.d * t.crown.d));
      else m.compose(p.set(t.x, top, Z(t.s)), q.identity(), sc.setScalar(0));
      this.crowns.setMatrixAt(i, m);
      const roof = top + (t.crown ? t.crown.h : 0);
      m.compose(p.set(t.x, roof, Z(t.s)), q.identity(), t.mast ? sc.set(1, t.mast, 1) : sc.setScalar(0));
      this.masts.setMatrixAt(i, m);
      const blink = t.mast && Math.sin(T * 3 + i * 1.7) > 0.2 ? 2.2 : 0;
      m.compose(p.set(t.x, roof + t.mast, Z(t.s)), q.identity(), sc.setScalar(blink));
      this.beacons.setMatrixAt(i, m); this.beacons.setColorAt(i, BEACON);
      if (t.sign && ns < SIGNS) {
        const side = Math.sign(t.x);
        m.compose(p.set(t.x - side * (t.w / 2 + t.sign.w / 2 + 0.4), t.sign.y, Z(t.s + t.sign.z * t.d)), q.identity(), sc.set(t.sign.w, t.sign.h, 1));
        this.signs.setMatrixAt(ns, m);
        this.signs.setColorAt(ns, signCols[t.sign.hue]);
        ns++;
      }
    }
    this.signs.count = ns;
    for (const mm of [this.towers, this.crowns, this.masts, this.beacons, this.signs]) { mm.instanceMatrix.needsUpdate = true; if (mm.instanceColor) mm.instanceColor.needsUpdate = true; }

    // Obstacles and pickups.
    let nb = 0, nc = 0, npad = 0, nr = 0;
    const npod = [0, 0];
    const podCols = ['#ff4d6d', '#ffd23d', '#9b6bff', '#3dffb8'];
    for (const it of this.course.items) {
      if (it.e > s + VIEW) break;
      if (it.dead) continue;
      switch (it.type) {
        case 'barrier':
          if (it.e < s - 12 || nb >= 64) break;
          m.makeTranslation(it.x, 0, Z(it.e));
          this.barriers.setMatrixAt(nb++, m);
          break;
        case 'pod': {
          const ps = s + (1 - POD_F) * (it.e - s);
          const v = it.id % 2, k = npod[v];
          if (ps < s - 14 || k >= 24) break;
          const bob = Math.sin(T * 3 + it.id) * 0.06;
          e3.set(0, 0, Math.sin(T * 1.7 + it.id) * 0.02);
          m.compose(p.set(it.x, 0.3 + bob, Z(ps)), q.setFromEuler(e3), one);
          this.podBodies[v].setMatrixAt(k, m); this.podLights[v].setMatrixAt(k, m);
          const c = col(podCols[it.hue % 4]);
          this.podBodies[v].setColorAt(k, c.clone().multiplyScalar(0.42));
          this.podLights[v].setColorAt(k, c.lerp(WHITE, 0.25).multiplyScalar(1.7));
          npod[v]++;
          break;
        }
        case 'cell':
          if (it.e < s - 4 || nc >= 96) break;
          e3.set(0.4, T * 2.5 + it.id, 0);
          m.compose(p.set(it.x, it.y + Math.sin(T * 4 + it.id) * 0.12, Z(it.e)), q.setFromEuler(e3), one);
          this.cells.setMatrixAt(nc, m);
          m.compose(p, q.identity(), sc.setScalar(2.1));
          this.cellGlow.setMatrixAt(nc, m);
          this.cellGlow.setColorAt(nc, CELL_GLOW);
          nc++;
          break;
        case 'pad':
          if (it.e < s - 8 || npad >= 8) break;
          e3.set(-Math.PI / 2, 0, 0);
          m.compose(p.set(it.x, 0.02, Z(it.e)), q.setFromEuler(e3), one);
          this.pads.setMatrixAt(npad++, m);
          break;
        case 'ramp':
          if (it.e < s - 12 || nr >= 4) break;
          m.makeTranslation(0, 0, Z(it.e + SIZE.ramp.len / 2));
          this.ramps.setMatrixAt(nr++, m);
          break;
      }
    }
    const fin = (mesh, count) => {
      mesh.count = count; mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    fin(this.barriers, nb); for (const v of [0, 1]) { fin(this.podBodies[v], npod[v]); fin(this.podLights[v], npod[v]); } fin(this.cells, nc); fin(this.cellGlow, nc); fin(this.pads, npad); fin(this.ramps, nr);

    this.placeCar(dt);
    this.placeFx(dt);
    if (this.ghosts.size) this.placeGhosts(dt);
    if (this.goalArch && this.goal) {
      const z = -(this.goal - s);
      this.goalArch.position.set(0, 0, z);
      this.goalArch.visible = !this.flat && z < 12 && z > -VIEW;
    }
  }

  placeCar(dt) {
    const g = this.car.group, T = this.time.value;
    const hover = this.state === 'ready' ? 0.42 + Math.sin(T * 2.4) * 0.06 : 0.36 + Math.sin(T * 7) * 0.035;
    g.position.set(this.x, this.y + hover, 0);
    if (this.state === 'wreck' || this.state === 'over') {
      g.rotation.set(this.spin * 0.4, this.spin * 0.7, this.spin);
    } else {
      g.rotation.set(this.air ? clamp(this.vy * 0.022, -0.25, 0.3) : (this.y > 0.05 ? 0.2 : 0), -this.vx * 0.011, -this.vx * 0.032);
    }
    // Blink while shielded after a knock.
    g.visible = !(this.invuln > 0 && this.state === 'play' && Math.floor(this.invuln * 12) % 2 === 0);
    const groundY = this.falling ? -20 : (this.findRamp() ? this.y : 0);
    this.blob.position.set(this.x, groundY + 0.03, 0.1);
    this.blob.material.opacity = 0.55 * clamp(1 - (this.y - groundY) / 6, 0, 1);
    this.glowUnder.position.set(this.x, groundY + 0.05, 0.1);
    this.glowUnder.material.opacity = clamp(1 - (this.y - groundY) / 4, 0, 1);
    this.under.position.set(this.x, this.y + 0.2, 0.2);
    this.under.intensity = this.state === 'over' ? 0 : 5 + (this.boosting || this.padT > 0 ? 4 : 0);

    // Thruster glows.
    const boosted = this.boosting || this.padT > 0;
    const sz = (this.state === 'over' ? 0 : 0.28 + this.v / 220 + (boosted ? 0.25 : 0)) * (0.9 + Math.random() * 0.2);
    const m = new THREE.Matrix4(), c = col(this.skin.neon).lerp(new THREE.Color(1, 1, 1), boosted ? 0.5 : 0.2).multiplyScalar(boosted ? 1.6 : 0.9);
    for (let k = 0; k < 2; k++) {
      const v = new THREE.Vector3(k ? JETS.x : -JETS.x, JETS.y, JETS.z + 0.05).applyEuler(g.rotation).add(g.position);
      m.compose(v, new THREE.Quaternion(), new THREE.Vector3(sz, sz, sz));
      this.jets.setMatrixAt(k, m); this.jets.setColorAt(k, c);
    }
    const hl = this.state === 'over' ? 0 : 0.9;
    for (let k = 0; k < 2; k++) {
      const v = new THREE.Vector3(k ? 0.56 : -0.56, 0.27, -1.72).applyEuler(g.rotation).add(g.position);
      m.compose(v, new THREE.Quaternion(), new THREE.Vector3(hl, hl, hl));
      this.jets.setMatrixAt(2 + k, m); this.jets.setColorAt(2 + k, HEAD);
    }
    this.jets.instanceMatrix.needsUpdate = true; this.jets.instanceColor.needsUpdate = true;
    if (this.skin.rainbow) {
      const h = (T * 0.15) % 1;
      this.car.neonMat.color.setHSL(h, 1, 0.6).multiplyScalar(1.1);
      this.glowUnder.material.color.setHSL(h, 1, 0.5).multiplyScalar(0.16);
      this.under.color.setHSL(h, 1, 0.6);
    }

    // Camera: behind and above, wider with speed, kicked by boosts, shaken by knocks.
    // Close and low (6.2 m back, 2.3 m up, 66 degree base lens), picked on a side-by-side
    // comparison over 7.4 m / 2.75 m / 62 degrees: the car and the speed read better on a phone.
    const cam = this.camera;
    this.shake = Math.max(0, this.shake - dt * 2.2);
    const sh = this.shake * this.shake * 0.35;
    const k = 1 - Math.exp(-dt * 6);
    this.camX = lerp(this.camX ?? 0, this.x * 0.62, k);
    this.camY = lerp(this.camY ?? 2.3, 2.3 + Math.max(0, this.y) * 0.55, 1 - Math.exp(-dt * 4));
    cam.position.set(this.camX + (Math.random() - 0.5) * sh, this.camY + (Math.random() - 0.5) * sh, 6.2 - (boosted ? 0.6 : 0));
    cam.lookAt(this.x * 0.82, 0.9 + Math.max(0, this.y) * 0.65, -16);
    cam.rotation.z += -BEND.value.x * 220 - this.vx * 0.004;
    const fov = 66 + Math.max(0, this.v - 26) * 0.22 + this.boostKick * 9 + (boosted ? 5 : 0);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = lerp(cam.fov, fov, 1 - Math.exp(-dt * 5)); cam.updateProjectionMatrix(); }
    this.sky.position.copy(cam.position);
    this.skyline.position.set(cam.position.x, 20, cam.position.z);
  }

  placeFx(dt) {
    // Particles.
    const P = this.P, m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
    let w = 0;
    for (let i = 0; i < P.n; i++) {
      P.life[i] -= dt;
      if (P.life[i] <= 0) continue;
      P.s[i] += P.vs[i] * dt; P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.vy[i] -= P.g[i] * dt;
      const k = P.life[i] / P.max[i];
      // compact live particles to the front
      if (w !== i) {
        P.s[w] = P.s[i]; P.x[w] = P.x[i]; P.y[w] = P.y[i]; P.vs[w] = P.vs[i]; P.vx[w] = P.vx[i]; P.vy[w] = P.vy[i];
        P.life[w] = P.life[i]; P.max[w] = P.max[i]; P.size[w] = P.size[i]; P.g[w] = P.g[i]; P.col[w].copy(P.col[i]);
      }
      m.compose(p.set(P.x[w], P.y[w], -(P.s[w] - this.s)), q, sc.setScalar(P.size[w] * (0.4 + 0.6 * k)));
      this.parts.setMatrixAt(w, m);
      this.parts.setColorAt(w, c.copy(P.col[w]).multiplyScalar(k));
      w++;
    }
    P.n = w;
    this.parts.count = w;
    this.parts.instanceMatrix.needsUpdate = true;
    if (this.parts.instanceColor) this.parts.instanceColor.needsUpdate = true;

    // Boost exhaust sparks.
    if ((this.boosting || this.padT > 0) && this.state === 'play') {
      this.burst(this.s - 2.4, this.x + (Math.random() - 0.5) * 1.8, this.y + 0.3, col(this.skin.neon).multiplyScalar(1.2), 1, 3, { life: 0.3, size: 0.16, g: -2, up: 0 });
    }

    // Speed lines.
    const fast = clamp((this.v - 30) / 26, 0, 1) * 0.18 + ((this.boosting || this.padT > 0) ? 0.25 : 0);
    this.lines.material.opacity = this.state === 'play' ? fast : 0;
    const len = 2 + this.v * 0.12;
    this.lineData.forEach((l, i) => {
      l.z += this.v * dt * 1.4;
      if (l.z > 2) this.newLine(l, false);
      m.compose(p.set(l.x, l.y, l.z), q, sc.set(1, 1, len));
      this.lines.setMatrixAt(i, m);
    });
    this.lines.instanceMatrix.needsUpdate = true;

    // Light trails: positions from the car's recent path, stretched back by its speed.
    const pos = this.trail.geometry.attributes.position.array, N = this.trailN, H = this.hist;
    const now = this.time.value;
    for (let t = 0; t < 2; t++) {
      const sx = t ? JETS.x : -JETS.x;
      for (let i = 0; i < N; i++) {
        const age = i * 0.012;
        let h = H[0] || { x: this.x, y: this.y };
        for (let j = 0; j < H.length; j++) { if (now - H[j].t >= age) { h = H[j]; break; } h = H[j]; }
        const z = JETS.z + 0.05 + this.v * age, y = h.y + 0.36 + JETS.y, x = h.x + sx, wdt = 0.07 * (1 - i / N);
        const o = (t * N * 2 + i * 2) * 3;
        pos[o] = x - wdt; pos[o + 1] = y; pos[o + 2] = z;
        pos[o + 3] = x + wdt; pos[o + 4] = y; pos[o + 5] = z;
      }
    }
    this.trail.geometry.attributes.position.needsUpdate = true;
    this.trail.material.uniforms.uC.value.copy(this.skin.rainbow ? this.car.neonMat.color : col(this.skin.neon)).multiplyScalar(1.4);
    this.trail.material.uniforms.uO.value = this.state === 'play' ? clamp(this.v / 40, 0, 1) * (this.boosting || this.padT > 0 ? 0.9 : 0.45) : 0;
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    // Portrait screens see less road: pull the view wider so the lanes still fit.
    this.camera.filmGauge = 35;
    this.camera.zoom = w < h ? 0.78 : 1;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    });
  }
}
