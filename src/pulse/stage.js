// The Pulse 3D world: a glossy neon highway with four lanes, glass capsule notes and hold trails,
// barriers, speaker stacks and lighting trusses that move with the beat, a retro sun, a beat-synced
// grid floor, LED-meter towers, stars, particles and shockwaves. Everything that glows is
// drawn brighter than 1.0 so the bloom pass picks it up.
import * as THREE from 'three';
import { bakeEnvironment } from '../shared/proc/sky.js';
import { weather } from '../shared/proc/photo.js';
import {
  archGeometry, headGeometry, beamGeometry, beamMaterial, cabinetGeometry, coneGeometry, surroundGeometry,
  barrierGeometry, tubeGeometry, towerMaterial, capsuleGeometry, capsuleMaterial,
} from './props.js';

export const LANES = 4;
export const LANE_W = 1.0;
const ROAD_W = LANES * LANE_W + 0.3;
const FAR = 70;                 // notes appear this far up the road
const PARTICLES = 1400;

const laneX = (l) => (l - (LANES - 1) / 2) * LANE_W;

// ---------- shaders ----------
const roadVert = `
  varying vec3 vW; varying vec2 vUv;
  void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

const roadFrag = `
  uniform float uNow, uPeriod, uOffset, uSpeed, uBeat, uFever, uLanes[4];
  uniform vec3 uA, uB, uSky, uSun; varying vec3 vW; varying vec2 vUv;
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }
  float aline(float d, float w){ float fw = fwidth(d); return smoothstep(w + fw, max(w - fw, 0.0), abs(d)); }
  void main(){
    float x = vW.x, z = vW.z;
    float dist = clamp(-z / ${FAR.toFixed(1)}, 0.0, 1.0);
    // a touring stage deck: black-stained plywood in steel trays, walked on for years, that streams by with the song
    vec2 ap = vec2(x, z - uNow * uSpeed);
    float grain = vn(ap * 9.0) * 0.6 + vn(ap * 31.0) * 0.4;
    float fadeGrain = 1.0 - smoothstep(4.0, 30.0, -z);
    vec2 tray = vec2(x / ${LANE_W.toFixed(2)} + 2.0, ap.y / 2.4), inTray = fract(tray); float sheet = h21(floor(tray));
    float ply = vn(vec2(ap.x * 34.0, ap.y * 2.2) + sheet * 31.0) * 0.6 + vn(vec2(ap.x * 90.0, ap.y * 5.0)) * 0.4;
    float walked = smoothstep(0.42, 0.78, vn(ap * vec2(1.3, 0.55) + 3.0) * 0.6 + vn(ap * 5.2) * 0.4), scrape = smoothstep(0.90, 0.97, vn(vec2(ap.x * 26.0 + ap.y * 3.0, ap.y * 0.8))) * fadeGrain;
    vec2 rim = min(inTray, 1.0 - inTray) * vec2(${LANE_W.toFixed(2)}, 2.4); float joint = (1.0 - smoothstep(0.004, 0.010 + fwidth(ap.y), min(rim.x, rim.y))) * fadeGrain;
    vec2 bolt = abs(rim - vec2(0.06)); float head = (1.0 - smoothstep(0.010, 0.016, length(bolt))) * fadeGrain;
    vec3 col = vec3(0.021, 0.020, 0.021) * (0.55 + ply * 0.65 * fadeGrain + 0.35 * grain) * (0.85 + sheet * 0.3);
    col = mix(col, vec3(0.060, 0.054, 0.047) * (0.6 + ply * 0.6), walked * 0.55 + scrape * 0.5); col = mix(col, vec3(0.16), head * 0.8); col *= 1.0 - joint * 0.85;
    float shine = (1.0 - walked * 0.55) * (1.0 - joint);
    // wet reflections: the sun down the middle, the sky toward the horizon, the neon rails at the edges
    float wob = 0.8 + 0.4 * vn(vec2(x * 3.0, (z - uNow * uSpeed) * 0.6));
    col += uSun * exp(-x * x * 0.55) * smoothstep(0.05, 0.9, dist) * 0.26 * wob * shine;
    col += uSky * smoothstep(0.2, 1.0, dist) * 0.4;
    col += uA * exp(-pow(x + ${(LANES * LANE_W / 2).toFixed(2)}, 2.0) * 5.0) * 0.10 * wob * shine;
    col += uB * exp(-pow(x - ${(LANES * LANE_W / 2).toFixed(2)}, 2.0) * 5.0) * 0.10 * wob * shine;
    // lane dividers and edges, crisp at any distance
    float lanes = 0.0;
    for (int i = 0; i <= 4; i++) {
      float lx = (float(i) - 2.0) * ${LANE_W.toFixed(2)};
      bool edge = (i == 0 || i == 4);
      lanes += aline(x - lx, edge ? 0.022 : 0.012) * (edge ? 1.3 : 0.8);
    }
    vec3 laneCol = mix(mix(uA, uB, smoothstep(-2.0, 2.0, x)), vec3(1.0), 0.22);
    col += laneCol * lanes * 0.55;                         // LED tape let into the joints
    // beat lines rolling toward the camera, exactly on the song's beats
    float songT = uNow + (-z) / uSpeed;
    float ph = (songT - uOffset) / uPeriod;
    float beatLine = aline((fract(ph + 0.5) - 0.5) * uPeriod * uSpeed, 0.03);
    float bar = step(0.5, 1.0 - abs(mod(floor(ph + 0.5), 4.0)));
    col += laneCol * beatLine * (0.2 + 0.5 * bar) * (0.5 + uBeat * 0.6);
    // pressed lanes light up from the hit line
    int li = int(clamp(floor(x / ${LANE_W.toFixed(2)} + 2.0), 0.0, 3.0));
    float press = uLanes[li];
    col += laneCol * press * exp(z * 0.18) * 0.8;
    // fever: a sweeping rainbow along the beat lines
    vec3 rb = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + ph * 0.25 + x * 0.08));
    col += rb * uFever * (0.05 + beatLine * 0.6);
    col *= 1.0 - dist * 0.7;
    gl_FragColor = vec4(clamp(col, 0.0, 32.0), 1.0);                // one bad pixel would spread to a black square in the bloom
  }`;

const floorFrag = `
  uniform float uNow, uSpeed, uBeat, uFever, uPeriod, uOffset; uniform vec3 uA, uB, uSky;
  varying vec3 vW;
  float fh(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float fn(vec2 p){ vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1, 0)), u.x), mix(fh(i + vec2(0, 1)), fh(i + vec2(1, 1)), u.x), u.y); }
  void main(){
    vec2 p = vW.xz; p.y += uNow * uSpeed;
    float fade = exp(-max(0.0, -vW.z) * 0.028) * smoothstep(2.4, 5.0, abs(vW.x));
    vec3 c = mix(uB, uA, clamp(-vW.z / 80.0, 0.0, 1.0));
    float ph = (uNow - uOffset) / uPeriod;
    vec3 rb = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + ph * 0.25 + vW.z * 0.01));
    c = mix(c, rb * 1.4, uFever * 0.7);
    // the hall's floor: sealed concrete, sawn into bays, in the pools of the lights overhead
    float mott = fn(p * 0.5) * 0.5 + fn(p * 2.1 + 3.0) * 0.3 + fn(p * 9.0) * 0.2, bay = 1.0 - smoothstep(0.0, 1.4, min(abs(fract(p.x / 6.0) - 0.5) / max(fwidth(p.x / 6.0), 1e-4), abs(fract(p.y / 6.0) - 0.5) / max(fwidth(p.y / 6.0), 1e-4)));
    vec3 slab = vec3(0.050, 0.048, 0.047) * (0.55 + mott * 0.9) * (1.0 - bay * 0.6);
    vec2 a1 = vec2(vW.x - 9.0 * sign(vW.x), mod(vW.z + 14.0, 28.0) - 14.0), a2 = vec2(vW.x - 17.0 * sign(vW.x), mod(vW.z, 28.0) - 14.0);
    float pool = exp(-dot(a1, a1) * 0.045), pool2 = exp(-dot(a2, a2) * 0.030), sealed = smoothstep(0.35, 0.7, mott);
    vec3 left = vW.x < 0.0 ? uA : uB, right = vW.x < 0.0 ? uB : uA;
    vec3 lamp = (left * pool * 2.2 + right * pool2 * 1.4) * (0.55 + uBeat * 0.55) + vec3(1.0, 0.93, 0.84) * 0.10;
    vec3 col = uSky * 0.12 + slab * (lamp + 0.5) + lamp * sealed * 0.030 + c * bay * fade * 0.05 * (0.4 + uBeat) + c * uFever * (pool + pool2) * 0.12;
    float horizon = smoothstep(-160.0, -60.0, vW.z);
    gl_FragColor = vec4(clamp(mix(uSky * 0.9, col, horizon), 0.0, 32.0), 1.0);
  }`;

const skyFrag = `
  uniform vec3 uSky, uSun, uA; varying vec3 vW;
  void main(){
    vec3 d = normalize(vW - cameraPosition);
    float h = d.y;
    vec3 col = mix(uA * 0.22 + uSun * 0.12, uSky * 0.8, smoothstep(-0.02, 0.22, h));
    col = mix(col, uSky * 0.25, smoothstep(0.22, 0.8, h));
    gl_FragColor = vec4(col, 1.0);
  }`;

const sunFrag = `
  uniform vec3 uSun, uA; uniform float uBeat, uTime; varying vec2 vUv;
  void main(){
    vec2 p = (vUv * 2.0 - 1.0) * 2.0;      // the sun is the middle half of its card: the rest is room for the glow to die away in
    float r = length(p);
    float disc = smoothstep(1.0, 0.985, r);
    // a low sun through the haze over the hall: dimmer and redder toward the ground, a little darker at its rim
    float limb = sqrt(max(0.0, 1.0 - min(r * r, 1.0))) * 0.35 + 0.65;
    vec3 col = mix(mix(uSun, uA, 0.35) * 0.55, mix(uSun, vec3(1.0, 0.93, 0.82), 0.55) * 1.7, smoothstep(-1.0, 0.7, p.y)) * limb;
    float glow = exp(-max(0.0, r - 1.0) * 5.0) * 0.5 * smoothstep(2.0, 1.4, r);
    float a = disc;
    gl_FragColor = vec4(col * (a * (1.0 + uBeat * 0.5)) + uSun * glow * (0.6 + uBeat), max(a, glow));
  }`;

const trailVert = `
  varying vec3 vColor; varying vec2 vUv; varying float vZ;
  void main(){
    vColor = instanceColor; vUv = uv;
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vZ = w.z;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const trailFrag = `
  uniform float uTime; varying vec3 vColor; varying vec2 vUv; varying float vZ;
  void main(){
    float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x);
    float core = exp(-pow((vUv.x - 0.5) * 5.0, 2.0));
    float stripes = 0.75 + 0.25 * sin(vZ * 6.0 + uTime * 18.0);
    float fade = 1.0 - smoothstep(${(FAR * 0.7).toFixed(1)}, ${FAR.toFixed(1)}, -vZ);
    vec3 col = vColor * (edge * 0.55 + core * 1.3) * stripes;
    gl_FragColor = vec4(col * fade, (edge * 0.6 + core) * fade);
  }`;

const particleVert = `
  attribute float aSize; attribute vec4 aColor; varying vec4 vC;
  void main(){
    vC = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (300.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const particleFrag = `
  varying vec4 vC;
  void main(){
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d = dot(p, p);
    if (d > 1.0) discard;
    float a = exp(-d * 3.5);
    gl_FragColor = vec4(vC.rgb * a * vC.a * 2.2, a * vC.a);
  }`;

export class Stage {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.1, 400);
    this.theme = { a: new THREE.Color('#ff3df2'), b: new THREE.Color('#29e7ff'), sky: new THREE.Color('#12022e'), sun: new THREE.Color('#ff8a3d') };
    this.speed = 16;
    this.time = 0;
    this.beat = 0;            // 1 on a beat, decays
    this.fever = 0;
    this.lanePress = [0, 0, 0, 0];
    this.mode = 'select';     // 'select' | 'play'
    this.camBlend = 0;        // 0 select framing, 1 play framing
    this.shake = 0;
    this.spectrum = new Float32Array(64);
    this._build();
    // Additive glows add colour only: letting them pile up alpha as well darkens them in post.
    this.scene.traverse((o) => {
      const m = o.material;
      if (!m || m.blending !== THREE.AdditiveBlending) return;
      Object.assign(m, {
        blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor,
        blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      });
    });
  }

  _uniforms() {
    return {
      uNow: { value: 0 }, uPeriod: { value: 0.5 }, uOffset: { value: 0 }, uSpeed: { value: this.speed },
      uBeat: { value: 0 }, uFever: { value: 0 }, uTime: { value: 0 },
      uA: { value: this.theme.a }, uB: { value: this.theme.b }, uSky: { value: this.theme.sky }, uSun: { value: this.theme.sun },
      uLanes: { value: this.lanePress },
    };
  }

  _build() {
    const S = this.scene;
    this.u = this._uniforms();
    // sky dome
    const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false,
    }));
    S.add(sky);
    // stars
    const sp = [];
    for (let i = 0; i < 900; i++) {
      const th = Math.random() * Math.PI * 2, ph = Math.random() * 0.45 + 0.04;
      sp.push(Math.cos(th) * Math.cos(ph) * 250, Math.sin(ph) * 250, Math.sin(th) * Math.cos(ph) * 250 - 40);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.1, color: 0xffffff, transparent: true, opacity: 0.75, sizeAttenuation: true, depthWrite: false }));
    S.add(this.stars);
    // sun
    this.sun = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: sunFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.sun.scale.set(80, 80, 1);
    this.sun.position.set(0, 13, -190);
    S.add(this.sun);
    // floor grid
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: floorFrag,
    }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -0.02, -150);
    S.add(floor);
    // the road
    const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, FAR + 40), new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: roadVert, fragmentShader: roadFrag }));
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0, -(FAR + 40) / 2 + 26);
    S.add(road);
    // barriers along both edges, a neon tube on each
    const RL = FAR + 40, RZ = -(FAR + 40) / 2 + 26;
    this.metal = new THREE.MeshStandardMaterial({ color: 0x8b8d90, metalness: 0.95, roughness: 0.36 });                 // aluminium, as trusses and crash barriers are
    weather(this.metal, { scale: 2.5, wear: 0.3, grime: 0.5, dirt: '#1f1d1b', rough: 0.25, bump: 0.002, moving: true });
    const walls = barrierGeometry(RL);
    for (const side of [-1, 1]) {
      const w = new THREE.Mesh(walls, this.metal);
      w.position.set(side * (ROAD_W / 2 + 0.16), 0, RZ);
      S.add(w);
    }
    this.rails = [];
    const tube = tubeGeometry(RL);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      rail.position.set(side * (ROAD_W / 2 + 0.16), 0, RZ);
      S.add(rail);
      this.rails.push(rail);
    }
    this._buildRig(S);
    // hit line and receptors
    this.hitLine = new THREE.Mesh(new THREE.BoxGeometry(ROAD_W, 0.03, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this.hitLine.position.set(0, 0.03, 0);
    S.add(this.hitLine);
    this.receptors = [];
    for (let l = 0; l < LANES; l++) {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.36, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      const fill = new THREE.Mesh(new THREE.CircleGeometry(0.3, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      fill.rotation.x = -Math.PI / 2;
      fill.position.y = 0.005;
      g.add(ring, fill);
      g.position.set(laneX(l), 0.04, 0);
      S.add(g);
      // light column when a lane is hit
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(LANE_W * 0.9, 6), new THREE.ShaderMaterial({
        uniforms: { uC: { value: new THREE.Color() }, uA: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 uC; uniform float uA; varying vec2 vUv; void main(){ float a = (1.0 - vUv.y) * (1.0 - vUv.y) * exp(-pow((vUv.x - 0.5) * 3.2, 2.0)) * uA; gl_FragColor = vec4(uC * a * 2.0, a); }',
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }));
      beam.position.set(laneX(l), 3, 0);
      S.add(beam);
      this.receptors.push({ group: g, ring, fill, beam, flash: 0 });
    }
    // notes
    this.gems = new THREE.InstancedMesh(capsuleGeometry(), capsuleMaterial(FAR), 512);
    this.gems.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(512 * 3), 3);
    this.gems.frustumCulled = false;
    this.gems.count = 0;
    S.add(this.gems);
    const trailGeo = new THREE.PlaneGeometry(1, 1);
    trailGeo.rotateX(-Math.PI / 2);
    trailGeo.translate(0, 0, -0.5);       // grows away from the camera from its start
    this.trails = new THREE.InstancedMesh(trailGeo, new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: trailVert, fragmentShader: trailFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }), 64);
    this.trails.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(64 * 3), 3);
    this.trails.frustumCulled = false;
    this.trails.count = 0;
    S.add(this.trails);
    // LED-meter towers: the skyline is the song's spectrum
    const barGeo = new THREE.BoxGeometry(1, 1, 1);
    barGeo.translate(0, 0.5, 0);
    this.levels = new Float32Array(64);
    barGeo.setAttribute('aLevel', new THREE.InstancedBufferAttribute(this.levels, 1).setUsage(THREE.DynamicDrawUsage));
    this.bars = new THREE.InstancedMesh(barGeo, towerMaterial(), 64);
    this.bars.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(64 * 3), 3);
    this.barBase = [];
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 64; i++) {
      const side = i % 2 ? 1 : -1, k = i >> 1;
      const x = side * (9.5 + (k % 4) * 3.6 + Math.random() * 1.2);
      const z = -14 - Math.floor(k / 4) * 9 - Math.random() * 3;
      const b = { x, z, w: 1.6 + Math.random() * 1.2, bin: 2 + ((k * 7) % 40), h: 1.5 + Math.random() * 4 };
      b.H = b.h + 3.5;
      this.barBase.push(b);
      m4.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(b.w, b.H, b.w));
      this.bars.setMatrixAt(i, m4);
    }
    S.add(this.bars);
    // particles
    const pg = new THREE.BufferGeometry();
    this.pPos = new Float32Array(PARTICLES * 3);
    this.pCol = new Float32Array(PARTICLES * 4);
    this.pSize = new Float32Array(PARTICLES);
    this.pVel = new Float32Array(PARTICLES * 3);
    this.pLife = new Float32Array(PARTICLES);
    this.pMax = new Float32Array(PARTICLES);
    pg.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('aColor', new THREE.BufferAttribute(this.pCol, 4).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('aSize', new THREE.BufferAttribute(this.pSize, 1).setUsage(THREE.DynamicDrawUsage));
    this.particles = new THREE.Points(pg, new THREE.ShaderMaterial({
      vertexShader: particleVert, fragmentShader: particleFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.particles.frustumCulled = false;
    S.add(this.particles);
    this.pNext = 0;
    // shockwave rings: a soft bright edge with a faint fill, expanding and fading
    this.rings = [];
    const ringGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.ShaderMaterial({
        uniforms: { uT: { value: 1 }, uC: { value: new THREE.Color() } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `uniform float uT; uniform vec3 uC; varying vec2 vUv;
          void main(){
            float r = length(vUv * 2.0 - 1.0);
            float R = 0.25 + 0.7 * (1.0 - pow(1.0 - uT, 2.0)), w = 0.025 + 0.06 * uT;
            float edge = exp(-pow((r - R) / w, 2.0));
            float fill = smoothstep(R, 0.0, r) * 0.18;
            float a = (edge + fill) * (1.0 - uT) * smoothstep(1.0, 0.95, r);
            gl_FragColor = vec4(uC * a * 1.6, a);
          }`,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      m.scale.setScalar(1.25);
      m.visible = false;
      S.add(m);
      this.rings.push({ m, t: 1 });
    }
    // the song's emblem on the select screen
    this.emblem = new THREE.Group();
    this.emblem.position.set(0, 3.1, -7);
    S.add(this.emblem);
    S.add(new THREE.HemisphereLight(0xbfd8ff, 0x220033, 0.8));
    const key = new THREE.PointLight(0xffffff, 60, 40);
    key.position.set(3, 7, -2);
    S.add(key);
    this.envCache = new Map();
    this.setTheme(this.theme);
  }

  // Speaker stacks beside the road and lighting trusses over it (moving with the song).
  _buildRig(S) {
    const dark = new THREE.MeshStandardMaterial({ color: 0x17171a, metalness: 0.0, roughness: 0.62 });
    weather(dark, { scale: 2.2, wear: 0.8, bare: '#6d6252', grime: 0.3, dirt: '#2a2622', dust: 0.35, bump: 0.005, grain: 46, rough: 0.15, rim: 0.3, moving: true });     // textured cabinet paint, knocked on the corners
    const rubber = new THREE.MeshStandardMaterial({ color: 0x121214, metalness: 0.0, roughness: 0.72, side: THREE.DoubleSide });
    weather(rubber, { scale: 3, dust: 0.6, rough: 0.15, bump: 0.002, moving: true });
    this.rigMats = [dark, rubber];
    // speakers: two stacks a side, 2 x 3 cabinets each
    this.cabs = [];
    for (const side of [-1, 1]) for (const z0 of [-9, -27]) {
      const x0 = side * (ROAD_W / 2 + 2.6), ry = side * -0.55;
      for (let c = 0; c < 2; c++) for (let r = 0; r < 3; r++) {
        const local = new THREE.Vector3((c - 0.5) * 1.22, 0.56 + r * 1.02, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
        this.cabs.push({ p: new THREE.Vector3(x0 + local.x, local.y, z0 + local.z), ry, k: this.cabs.length });
      }
    }
    const n = this.cabs.length, m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    this.cabMesh = new THREE.InstancedMesh(cabinetGeometry(), dark, n);
    this.coneMesh = new THREE.InstancedMesh(coneGeometry(), rubber, n);
    this.surMesh = new THREE.InstancedMesh(surroundGeometry(), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
    this.cabs.forEach((c, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), c.ry);
      m.compose(c.p, q, one);
      this.cabMesh.setMatrixAt(i, m); this.coneMesh.setMatrixAt(i, m); this.surMesh.setMatrixAt(i, m);
      c.q = q.clone();
    });
    this.coneMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.surMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    S.add(this.cabMesh, this.coneMesh, this.surMesh);
    // trusses
    this.ARCHES = 4; this.ARCH_GAP = 28; this.ARCH_H = 4.6;
    const span = ROAD_W + 1.6;
    this.archMesh = new THREE.InstancedMesh(archGeometry(span, this.ARCH_H), this.metal, this.ARCHES);
    this.archMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.archMesh.frustumCulled = false;
    const H = this.ARCHES * 4;
    this.headMesh = new THREE.InstancedMesh(headGeometry(), dark, H);
    this.beamMesh = new THREE.InstancedMesh(beamGeometry(), beamMaterial(), H);
    this.beamMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(H * 3), 3);
    for (const im of [this.headMesh, this.beamMesh]) { im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; }
    S.add(this.archMesh, this.headMesh, this.beamMesh);
  }

  _envFor(t) {
    const key = ['a', 'b', 'sky', 'sun'].map((k) => t[k].getHexString()).join();
    if (!this.envCache.has(key)) {
      const hex = (c) => '#' + c.getHexString();
      this.envCache.set(key, bakeEnvironment(this.renderer, {
        zenith: hex(t.sky), horizon: hex(t.sky.clone().lerp(t.sun, 0.35)), ground: '#050308', sunColor: hex(t.sun),
        sunDir: [0, 0.12, -1], clouds: 0, stars: 0, haze: 0.2,
      }, { panels: [
        { pos: [-7, 3, -3], size: [3, 6], color: hex(t.a), intensity: 3 },
        { pos: [7, 3, -3], size: [3, 6], color: hex(t.b), intensity: 3 },
        { pos: [0, 9, 2], size: [8, 2], color: '#ffffff', intensity: 1.5 },
      ] }));
    }
    return this.envCache.get(key);
  }

  setTheme(t) {
    for (const k of ['a', 'b', 'sky', 'sun']) this.theme[k].set(t[k]);
    this.rails[0].material.color.copy(this.theme.a).multiplyScalar(1.1);
    this.rails[1].material.color.copy(this.theme.b).multiplyScalar(1.1);
    this.hitLine.material.color.set(0xffffff).multiplyScalar(2.4);
    this.receptors.forEach((r, l) => {
      const c = this.laneColor(l);
      r.ring.material.color.copy(c).multiplyScalar(1.8);
      r.fill.material.color.copy(c);
      r.beam.material.uniforms.uC.value.copy(c);
    });
    for (let i = 0; i < 64; i++) {
      const c = (i >> 1) % 3 === 0 ? this.theme.b : this.theme.a;
      this.bars.setColorAt(i, c);
    }
    this.bars.instanceColor.needsUpdate = true;
    const c = new THREE.Color();
    this.cabs.forEach((cab, i) => this.surMesh.setColorAt(i, c.copy(i % 2 ? this.theme.a : this.theme.b).multiplyScalar(2)));
    this.surMesh.instanceColor.needsUpdate = true;
    for (let i = 0; i < this.ARCHES * 4; i++) this.beamMesh.setColorAt(i, (i % 2 ? this.theme.a : this.theme.b));
    this.beamMesh.instanceColor.needsUpdate = true;
    if (this.renderer) { try { this.scene.environment = this._envFor(this.theme); } catch { /* lit without reflections */ } }
  }

  /** Compile every shader up front (hidden effects included) so the first beats never hitch. */
  prewarm() {
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    try { this.renderer.compile(this.scene, this.camera); } catch { /* compiled on first use instead */ }
    for (const o of hidden) o.visible = false;
  }

  laneColor(l) { return l === 0 || l === 3 ? this.theme.a : this.theme.b; }

  /** Build the select-screen emblem for a song id. */
  setEmblem(id) {
    this.emblem.clear();
    const geos = {
      neon_drive: () => new THREE.TorusGeometry(1.1, 0.34, 24, 64),
      starlight_run: () => {
        const s = new THREE.Shape();
        for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.55 : 1.35, a = i / 10 * Math.PI * 2 + Math.PI / 2; (i ? s.lineTo : s.moveTo).call(s, Math.cos(a) * r, Math.sin(a) * r); }
        const g = new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 3 });
        g.center();
        return g;
      },
      overdrive: () => new THREE.IcosahedronGeometry(1.25, 0),
      bloom: () => new THREE.TorusKnotGeometry(0.85, 0.26, 160, 20, 2, 5),
      circuit_breaker: () => new THREE.BoxGeometry(1.5, 1.5, 1.5),
    };
    const geo = (geos[id] || geos.overdrive)();
    const mat = new THREE.MeshPhysicalMaterial({
      color: this.theme.a.clone().multiplyScalar(0.5), emissive: this.theme.a, emissiveIntensity: 0.6, metalness: 0.4, roughness: 0.15,
      clearcoat: 1, iridescence: 1, iridescenceIOR: 1.5, sheen: 1, sheenColor: this.theme.b,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const wire = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), new THREE.LineBasicMaterial({ color: this.theme.b.clone().multiplyScalar(2.5) }));
    wire.scale.setScalar(1.03);
    this.emblem.add(mesh, wire);
    this.emblem.userData.pop = 0;
  }

  /** Fit the camera: in play, the hit line fills the width (portrait) and sits low on screen. */
  resize(w, h) {
    this.w = w; this.h = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const portrait = h > w;
    this.camera.fov = portrait ? 62 : 50;
    this.camera.updateProjectionMatrix();
    // Find a camera distance s so the hit line spans the wanted screen fraction.
    const want = portrait ? 1.86 : Math.min(1.1, 1.86 * (h / w) * 1.15);
    const pitch = THREE.MathUtils.degToRad(portrait ? 31 : 27);
    let lo = 1, hi = 40;
    for (let k = 0; k < 40; k++) {
      const s = (lo + hi) / 2;
      this._place(s, pitch, 1);
      const span = this._ndcX(ROAD_W / 2) - this._ndcX(-ROAD_W / 2);
      if (span > want) lo = s; else hi = s;
    }
    this.playCam = { s: (lo + hi) / 2, pitch };
    this.selectCam = { s: this.playCam.s * 1.15, pitch: pitch * 0.55 };
    this.applyCamera();
  }

  _ndcX(x) { return new THREE.Vector3(x, 0, 0).project(this.camera).x; }

  _place(s, pitch, lowness) {
    // Camera looks down at `pitch`; the hit line lands at NDC y = -0.62 (play).
    const cam = this.camera;
    const dir = new THREE.Vector3(0, -Math.sin(pitch), -Math.cos(pitch));
    cam.position.set(0, 0, 0);
    cam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
    // Place the camera so the hit line point (0,0,0) projects to y = -0.62*lowness.
    const vfov = THREE.MathUtils.degToRad(cam.fov);
    const ang = Math.atan(Math.tan(vfov / 2) * 0.62 * lowness);    // angle below the view axis
    const down = pitch + ang;                                       // angle below horizontal to the hit line
    const h = s * Math.sin(down), back = s * Math.cos(down);
    cam.position.set(0, h, back);
    cam.updateMatrixWorld(true);
  }

  applyCamera() {
    if (!this.playCam) return;
    const k = this.camBlend * this.camBlend * (3 - 2 * this.camBlend);
    const s = THREE.MathUtils.lerp(this.selectCam.s, this.playCam.s, k);
    const p = THREE.MathUtils.lerp(this.selectCam.pitch, this.playCam.pitch, k);
    this._place(s * (1 - this.fever * 0.04), p, THREE.MathUtils.lerp(0.2, 1, k));
    if (this.shake > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.12;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.08;
    }
  }

  /** Set the clock-related uniforms (song time, grid). */
  setSong(chart, lag = 0) {
    this.u.uPeriod.value = chart ? chart.period : 0.5;
    this.u.uOffset.value = chart ? chart.offset + lag : 0;
  }

  // ---------- effects ----------
  burst(lane, kind) {
    const colors = { perfect: [1.0, 0.92, 0.6], great: null, good: [0.5, 0.75, 1.0] };
    const base = colors[kind] || this.laneColor(lane).toArray();
    const n = kind === 'perfect' ? 30 : kind === 'great' ? 20 : 10;
    const x = laneX(lane);
    for (let k = 0; k < n; k++) {
      const i = this.pNext; this.pNext = (this.pNext + 1) % PARTICLES;
      this.pPos[i * 3] = x + (Math.random() - 0.5) * 0.5;
      this.pPos[i * 3 + 1] = 0.1;
      this.pPos[i * 3 + 2] = (Math.random() - 0.5) * 0.3;
      const a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 4.5;
      this.pVel[i * 3] = Math.cos(a) * sp * 0.6;
      this.pVel[i * 3 + 1] = 2 + Math.random() * 5;
      this.pVel[i * 3 + 2] = Math.sin(a) * sp * 0.4 + 1.5;
      const tint = Math.random() * 0.35;
      this.pCol[i * 4] = base[0] + tint; this.pCol[i * 4 + 1] = base[1] + tint; this.pCol[i * 4 + 2] = base[2] + tint; this.pCol[i * 4 + 3] = 1;
      this.pSize[i] = 0.06 + Math.random() * 0.12;
      this.pLife[i] = this.pMax[i] = 0.45 + Math.random() * 0.5;
    }
    const r = this.receptors[lane];
    r.flash = kind === 'perfect' ? 1.4 : 1;
    if (kind === 'perfect') this.ring(lane, 1, 1, 0.75);
    else if (kind === 'great') this.ring(lane, ...this.laneColor(lane).toArray());
  }

  ring(lane, r, g, b) {
    const ring = this.rings.find((x) => x.t >= 1) || this.rings[0];
    ring.t = 0;
    ring.m.visible = true;
    ring.m.position.set(laneX(lane), 0.06, 0);
    ring.m.material.uniforms.uC.value.setRGB(r, g, b);
  }

  sparkle(lane) {
    // a few rising sparks while a hold is held
    const x = laneX(lane);
    for (let k = 0; k < 2; k++) {
      const i = this.pNext; this.pNext = (this.pNext + 1) % PARTICLES;
      this.pPos.set([x + (Math.random() - 0.5) * 0.4, 0.1, 0], i * 3);
      this.pVel.set([(Math.random() - 0.5) * 0.8, 2 + Math.random() * 3, 0.5], i * 3);
      const c = this.laneColor(lane);
      this.pCol.set([c.r + 0.3, c.g + 0.3, c.b + 0.3, 1], i * 4);
      this.pSize[i] = 0.05 + Math.random() * 0.06;
      this.pLife[i] = this.pMax[i] = 0.35 + Math.random() * 0.25;
    }
  }

  miss(lane) {
    this.receptors[lane].flash = -0.6;
  }

  confetti() {
    for (let k = 0; k < 260; k++) {
      const i = this.pNext; this.pNext = (this.pNext + 1) % PARTICLES;
      this.pPos.set([(Math.random() - 0.5) * 6, 0.2, -2 - Math.random() * 6], i * 3);
      this.pVel.set([(Math.random() - 0.5) * 7, 4 + Math.random() * 9, (Math.random() - 0.5) * 4], i * 3);
      const c = new THREE.Color().setHSL(Math.random(), 0.9, 0.6);
      this.pCol.set([c.r, c.g, c.b, 1], i * 4);
      this.pSize[i] = 0.08 + Math.random() * 0.12;
      this.pLife[i] = this.pMax[i] = 1.4 + Math.random() * 1.2;
    }
  }

  // ---------- per frame ----------
  /**
   * t: song time used for drawing; notes: Judge notes; dt: frame seconds; holdingLanes: lanes held.
   */
  _updateRig(dt, t) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), scl = new THREE.Vector3(1, 1, 1);
    // speaker cones push out on the beat (low bins drive the bottom row harder)
    const low = (this.spectrum[2] || 0) + (this.spectrum[4] || 0);
    for (const c of this.cabs) {
      const k = 1 + (this.beat * 0.55 + low * 0.2) * (c.k % 3 === 0 ? 1.2 : 0.8);
      scl.set(1, 1, k);
      m.compose(c.p, c.q, scl);
      this.coneMesh.setMatrixAt(c.k, m);
    }
    this.coneMesh.instanceMatrix.needsUpdate = true;
    // trusses roll toward the camera with the song; heads sweep their beams across the road
    const loop = this.ARCHES * this.ARCH_GAP, travel = (t || 0) * this.speed;
    const span = ROAD_W + 1.6;
    for (let a = 0; a < this.ARCHES; a++) {
      const z = 14 - ((((a * this.ARCH_GAP - travel) % loop) + loop) % loop);
      const grow = THREE.MathUtils.smoothstep(z, 14 - loop, 14 - loop + 10);
      pos.set(0, 0, z); scl.set(1, grow, 1); q.identity();
      m.compose(pos, q, scl);
      this.archMesh.setMatrixAt(a, m);
      for (let h = 0; h < 4; h++) {
        const i = a * 4 + h, x = (h - 1.5) * (span / 4.6);
        const sw = Math.sin(this.time * (0.7 + 0.13 * h) + a * 1.9 + h) * 0.42 + (h - 1.5) * -0.12;
        const tilt = 0.35 + Math.sin(this.time * 0.5 + i) * 0.2;
        e.set(-tilt, 0, sw);
        q.setFromEuler(e);
        pos.set(x, (this.ARCH_H - 0.2) * grow, z);
        scl.set(1, 1, 1);
        m.compose(pos, q, scl);
        this.headMesh.setMatrixAt(i, m);
        const L = 8 * grow, r = 1.2 + this.beat * 0.25;
        pos.y -= 0.55 * grow;
        scl.set(r, L, r);
        m.compose(pos, q, scl);
        this.beamMesh.setMatrixAt(i, m);
      }
    }
    for (const im of [this.archMesh, this.headMesh, this.beamMesh]) im.instanceMatrix.needsUpdate = true;
    this.beamMesh.material.uniforms.uBeat.value = this.beat + this.fever * 0.5;
    this.gems.material.uniforms.uTime.value = this.time;
  }

  update(dt, t, notes, audioSpectrum) {
    this.time += dt;
    const u = this.u;
    u.uNow.value = t;
    u.uSpeed.value = this.speed;
    u.uTime.value = this.time;
    u.uBeat.value = this.beat;
    u.uFever.value = this.fever;
    this.beat = Math.max(0, this.beat - dt * 4);
    this.shake = Math.max(0, this.shake - dt * 3);
    for (let l = 0; l < LANES; l++) {
      const r = this.receptors[l];
      r.flash += (0 - r.flash) * Math.min(1, dt * 9);
      const p = this.lanePress[l];
      r.fill.material.opacity = Math.max(0, p * 0.35 + Math.max(0, r.flash) * 0.8);
      r.group.scale.setScalar(1 + Math.max(0, r.flash) * 0.18 + p * 0.06);
      r.beam.material.uniforms.uA.value = Math.max(0, r.flash) * 0.9 + p * 0.15;
      r.ring.material.color.copy(this.laneColor(l)).multiplyScalar(1.6 + p * 1.5 + Math.max(0, r.flash) * 2 + Math.min(0, r.flash) * 2);
    }
    // sun pulse
    const sc = 70 * (1 + this.beat * 0.03);
    this.sun.scale.set(sc, sc, 1);
    // emblem
    if (this.emblem.children.length) {
      this.emblem.rotation.y += dt * 0.6;
      this.emblem.rotation.x = Math.sin(this.time * 0.7) * 0.25;
      this.emblem.userData.pop = Math.max(0, (this.emblem.userData.pop || 0) - dt * 2.5);
      this.emblem.scale.setScalar((1 + this.beat * 0.08 + this.emblem.userData.pop * 0.25) * (1 - this.camBlend));
      this.emblem.visible = this.camBlend < 0.99;
      this.emblem.position.y = 3.1 + Math.sin(this.time * 1.3) * 0.12;
    }
    // notes
    let gi = 0, ti = 0;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
    const white = new THREE.Color(), col = new THREE.Color();
    if (notes) {
      const horizon = t + FAR / this.speed;
      for (const n of notes) {
        if (n.t > horizon) break;
        const end = n.t + n.len;
        const headDone = !!n.head && n.head !== 'miss';
        if (n.len > 0) {
          if (n.tail || end < t - 0.3) continue;
          // trail from the head (or the hit line while held) to the end
          const from = n.holding ? t : n.t;
          if (!(headDone && !n.holding) && end > from && ti < 64) {
            const z0 = -(from - t) * this.speed, z1 = -(end - t) * this.speed;
            pos.set(laneX(n.lane), 0.02, z0);
            scl.set(LANE_W * 0.42, 1, Math.max(0.01, z0 - z1));
            m.compose(pos, q, scl);
            this.trails.setMatrixAt(ti, m);
            col.copy(this.laneColor(n.lane)).multiplyScalar(n.holding ? 1.6 : n.head === 'miss' ? 0.25 : 0.9);
            this.trails.setColorAt(ti, col);
            ti++;
          }
          if (n.head) {
            if (n.holding && gi < 512) {            // a gem rides the hit line while held
              pos.set(laneX(n.lane), 0, 0); scl.set(1.05, 1, 1.05); m.compose(pos, q, scl);
              this.gems.setMatrixAt(gi, m); col.copy(this.laneColor(n.lane)).lerp(white.set(1, 1, 1), 0.5); this.gems.setColorAt(gi, col); gi++;
            }
            continue;
          }
        } else if (n.head) continue;
        if (n.t < t - 0.25 || gi >= 512) continue;
        const z = -(n.t - t) * this.speed;
        pos.set(laneX(n.lane), 0, z);
        const late = Math.max(0, t - n.t);
        scl.set(1, 1, 1).multiplyScalar(1 - late * 2);
        m.compose(pos, q, scl);
        this.gems.setMatrixAt(gi, m);
        col.copy(n.chord ? white.set(1, 0.92, 0.7) : this.laneColor(n.lane));
        if (late > 0) col.multiplyScalar(1 - late * 3);
        this.gems.setColorAt(gi, col);
        gi++;
      }
    }
    this.gems.count = gi;
    this.trails.count = ti;
    this.gems.instanceMatrix.needsUpdate = true;
    if (this.gems.instanceColor) this.gems.instanceColor.needsUpdate = true;
    this.trails.instanceMatrix.needsUpdate = true;
    if (this.trails.instanceColor) this.trails.instanceColor.needsUpdate = true;
    // LED towers show the spectrum
    if (audioSpectrum) this.spectrum.set(audioSpectrum);
    for (let i = 0; i < 64; i++) {
      const b = this.barBase[i];
      const v = this.spectrum[b.bin] || 0;
      const target = Math.min(1, (b.h * 0.5 + v * v * 11 + this.beat * 0.6) / b.H);
      this.levels[i] += (target - this.levels[i]) * Math.min(1, dt * (target > this.levels[i] ? 30 : 6));
    }
    this.bars.geometry.attributes.aLevel.needsUpdate = true;
    this.bars.material.uniforms.uBeat.value = this.beat;
    this._updateRig(dt, t);
    // particles
    for (let i = 0; i < PARTICLES; i++) {
      if (this.pLife[i] <= 0) { this.pCol[i * 4 + 3] = 0; continue; }
      this.pLife[i] -= dt;
      this.pVel[i * 3 + 1] -= 9 * dt;
      this.pPos[i * 3] += this.pVel[i * 3] * dt;
      this.pPos[i * 3 + 1] += this.pVel[i * 3 + 1] * dt;
      this.pPos[i * 3 + 2] += this.pVel[i * 3 + 2] * dt;
      this.pCol[i * 4 + 3] = Math.max(0, this.pLife[i] / this.pMax[i]);
    }
    const pg = this.particles.geometry;
    pg.attributes.position.needsUpdate = true;
    pg.attributes.aColor.needsUpdate = true;
    pg.attributes.aSize.needsUpdate = true;
    for (const r of this.rings) {
      if (r.t >= 1) { r.m.visible = false; continue; }
      r.t = Math.min(1, r.t + dt * 2.6);
      r.m.material.uniforms.uT.value = r.t;
    }
    this.stars.material.opacity = 0.55 + this.beat * 0.3;
    this.applyCamera();
  }
}
