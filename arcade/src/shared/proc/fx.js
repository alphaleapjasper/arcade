// Effects made in code: billboard particles from a sprite atlas drawn on a canvas (glow, smoke,
// sparks, rings, glints, debris, flame), velocity-stretched sparks, shockwave rings, fireballs,
// ground decals, ribbon trails and a small pool of flash lights. Each pool is one draw call.
import * as THREE from 'three';

// ------------------------------------------------------------------ sprite atlas
export const SPRITE = { glow: 0, smoke: 1, spark: 2, ring: 3, star: 4, chunk: 5, flame: 6, dot: 7 };
let atlasTex = null;
function atlas() {
  if (atlasTex) return atlasTex;
  const S = 128, c = document.createElement('canvas');
  c.width = S * 4; c.height = S * 2;
  const g = c.getContext('2d');
  const cell = (i, draw) => { g.save(); g.translate((i % 4) * S + S / 2, Math.floor(i / 4) * S + S / 2); draw(); g.restore(); };
  const radial = (r, stops) => { const gr = g.createRadialGradient(0, 0, 0, 0, 0, r); stops.forEach(([o, col]) => gr.addColorStop(o, col)); return gr; };
  // glow
  cell(0, () => { g.fillStyle = radial(S / 2, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]); g.fillRect(-S / 2, -S / 2, S, S); });
  // smoke: lumpy puff from many soft blobs
  cell(1, () => {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 26; k++) {
      const a = rnd() * Math.PI * 2, d = rnd() * S * 0.22, r = S * (0.12 + rnd() * 0.16);
      g.fillStyle = radial(r, [[0, `rgba(255,255,255,${0.22 + rnd() * 0.2})`], [1, 'rgba(255,255,255,0)']]);
      g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, r, 0, Math.PI * 2); g.fill();
    }
  });
  // spark: a thin bright streak (stretched along motion by the shader)
  cell(2, () => { g.fillStyle = radial(S / 2, [[0, 'rgba(255,255,255,1)'], [0.15, 'rgba(255,255,255,0.8)'], [0.5, 'rgba(255,255,255,0.1)'], [1, 'rgba(255,255,255,0)']]); g.scale(1, 0.18); g.beginPath(); g.arc(0, 0, S / 2, 0, Math.PI * 2); g.fill(); });
  // ring
  cell(3, () => { g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = S * 0.06; g.shadowColor = '#fff'; g.shadowBlur = S * 0.08; g.beginPath(); g.arc(0, 0, S * 0.4, 0, Math.PI * 2); g.stroke(); });
  // star glint
  cell(4, () => {
    g.fillStyle = radial(S * 0.2, [[0, 'rgba(255,255,255,1)'], [1, 'rgba(255,255,255,0)']]); g.fillRect(-S / 2, -S / 2, S, S);
    for (const rot of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
      g.save(); g.rotate(rot); const k = rot % (Math.PI / 2) ? 0.5 : 1;
      g.fillStyle = radial(S / 2 * k, [[0, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']]); g.scale(1, 0.06); g.beginPath(); g.arc(0, 0, S / 2 * k, 0, Math.PI * 2); g.fill(); g.restore();
    }
  });
  // chunk: an irregular solid shard with a lit edge
  cell(5, () => {
    g.beginPath(); const n = 7;
    for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, r = S * (0.25 + ((k * 37) % 11) / 11 * 0.18); g[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); const gr = g.createLinearGradient(-S / 3, -S / 3, S / 3, S / 3); gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#777'); g.fillStyle = gr; g.fill();
  });
  // flame tongue
  cell(6, () => {
    g.fillStyle = radial(S / 2, [[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']]);
    g.scale(0.6, 1); g.beginPath(); g.arc(0, S * 0.08, S * 0.42, 0, Math.PI * 2); g.fill();
  });
  // hard dot (embers, pixels of debris)
  cell(7, () => { g.fillStyle = radial(S * 0.3, [[0, 'rgba(255,255,255,1)'], [0.6, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']]); g.beginPath(); g.arc(0, 0, S * 0.3, 0, Math.PI * 2); g.fill(); });
  atlasTex = new THREE.CanvasTexture(c);
  atlasTex.colorSpace = THREE.SRGBColorSpace;
  atlasTex.generateMipmaps = true; atlasTex.minFilter = THREE.LinearMipmapLinearFilter;
  return atlasTex;
}

// ------------------------------------------------------------------ particles
const P_VERT = /* glsl */`
attribute vec3 iPos; attribute vec4 iColor; attribute vec4 iData; attribute vec3 iVel;
varying vec2 vUv; varying vec4 vColor;
void main() {
  float size = iData.x, rot = iData.y, frame = iData.z, stretch = iData.w;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  vec2 corner = position.xy;
  vec2 off;
  if (stretch > 0.0) {
    vec3 vv = (modelViewMatrix * vec4(iVel, 0.0)).xyz;
    vec2 dir = length(vv.xy) > 1e-4 ? normalize(vv.xy) : vec2(1.0, 0.0);
    float len = size + length(vv.xy) * stretch;
    off = dir * corner.x * len + vec2(-dir.y, dir.x) * corner.y * size;
  } else {
    float c = cos(rot), s = sin(rot);
    off = vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y) * size;
  }
  mv.xy += off;
  gl_Position = projectionMatrix * mv;
  vec2 cell = vec2(mod(frame, 4.0), floor(frame / 4.0));
  vUv = vec2((cell.x + position.x + 0.5) / 4.0, 1.0 - (cell.y + 0.5 - position.y) / 2.0);
  vColor = iColor;
}`;
const P_FRAG = /* glsl */`
uniform sampler2D uMap;
varying vec2 vUv; varying vec4 vColor;
void main() {
  vec4 t = texture2D(uMap, vUv);
  gl_FragColor = vec4(vColor.rgb * t.rgb, vColor.a * t.a);
  if (gl_FragColor.a < 0.004) discard;
}`;

/**
 * A pool of billboard particles. blending: 'add' (glows, sparks) or 'alpha' (smoke, debris).
 * spawn({ pos, vel, life, size: [from, to], color: [from, to], alpha: [from, to], frame, drag,
 *         grav, spin, stretch, glow }) — colours may be any THREE.Color input; glow > 1 feeds bloom.
 */
export class FX {
  constructor(max = 2000, { blending = 'add' } = {}) {
    this.max = max; this.n = 0;
    const quad = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index; g.attributes.position = quad.attributes.position;
    this.iPos = new Float32Array(max * 3); this.iVel = new Float32Array(max * 3);
    this.iColor = new Float32Array(max * 4); this.iData = new Float32Array(max * 4);
    const attr = (arr, k) => new THREE.InstancedBufferAttribute(arr, k).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos = attr(this.iPos, 3));
    g.setAttribute('iVel', this.aVel = attr(this.iVel, 3));
    g.setAttribute('iColor', this.aColor = attr(this.iColor, 4));
    g.setAttribute('iData', this.aData = attr(this.iData, 4));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: P_VERT, fragmentShader: P_FRAG, uniforms: { uMap: { value: atlas() } },
      transparent: true, depthWrite: false,
      blending: blending === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = blending === 'add' ? 20 : 10;
    // simulation state
    this.p = []; for (let i = 0; i < max; i++) this.p.push({});
    this._c0 = new THREE.Color(); this._c1 = new THREE.Color();
  }

  clear() { this.n = 0; this.mesh.geometry.instanceCount = 0; }

  spawn(o) {
    if (this.n >= this.max) return null;
    const q = this.p[this.n++];
    const pos = o.pos, vel = o.vel || [0, 0, 0];
    q.x = pos.x ?? pos[0]; q.y = pos.y ?? pos[1]; q.z = pos.z ?? pos[2];
    q.vx = vel.x ?? vel[0]; q.vy = vel.y ?? vel[1]; q.vz = vel.z ?? vel[2];
    q.life = q.span = o.life ?? 1;
    const sz = o.size ?? 0.3; q.s0 = Array.isArray(sz) ? sz[0] : sz; q.s1 = Array.isArray(sz) ? sz[1] : sz;
    const col = o.color ?? '#ffffff', glow = o.glow ?? 1;
    this._c0.set(Array.isArray(col) ? col[0] : col).multiplyScalar(glow);
    this._c1.set(Array.isArray(col) ? col[1] : col).multiplyScalar(glow);
    q.r0 = this._c0.r; q.g0 = this._c0.g; q.b0 = this._c0.b; q.r1 = this._c1.r; q.g1 = this._c1.g; q.b1 = this._c1.b;
    const al = o.alpha ?? [1, 0]; q.a0 = Array.isArray(al) ? al[0] : al; q.a1 = Array.isArray(al) ? al[1] : al;
    q.frame = o.frame ?? SPRITE.glow; q.drag = o.drag ?? 0; q.grav = o.grav ?? 0;
    q.rot = o.rot ?? Math.random() * Math.PI * 2; q.spin = o.spin ?? 0; q.stretch = o.stretch ?? 0;
    q.fadeIn = o.fadeIn ?? 0; q.floor = o.floor ?? -1e9; q.bounce = o.bounce ?? 0;
    return q;
  }

  /** n particles from a point, flying outwards (speed range, upward bias). */
  burst(pos, n, o = {}) {
    const [smin, smax] = o.speed || [1, 4];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, u = (o.up ?? 0.5) + (Math.random() - 0.5) * (o.cone ?? 1.6);
      const sp = smin + Math.random() * (smax - smin), h = Math.sqrt(Math.max(0, 1 - Math.min(1, u * u)));
      const life = (o.life ?? 0.8) * (0.6 + Math.random() * 0.7);
      const spread = o.spread ?? 0;
      this.spawn({
        ...o, life,
        pos: [(pos.x ?? pos[0]) + (Math.random() - 0.5) * spread, (pos.y ?? pos[1]) + (Math.random() - 0.5) * spread * 0.5, (pos.z ?? pos[2]) + (Math.random() - 0.5) * spread],
        vel: [Math.cos(a) * h * sp, u * sp, Math.sin(a) * h * sp],
        size: Array.isArray(o.size) ? o.size.map((s) => s * (0.7 + Math.random() * 0.6)) : (o.size ?? 0.3) * (0.7 + Math.random() * 0.6),
      });
    }
  }

  update(dt) {
    let i = 0;
    const P = this.iPos, V = this.iVel, C = this.iColor, D = this.iData;
    while (i < this.n) {
      const q = this.p[i];
      q.life -= dt;
      if (q.life <= 0) { this.n--; const last = this.p[this.n]; this.p[this.n] = q; this.p[i] = last; continue; }
      const k = Math.max(0, 1 - q.drag * dt);
      q.vx *= k; q.vy = q.vy * k - q.grav * dt; q.vz *= k;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      if (q.y < q.floor) { q.y = q.floor; q.vy = -q.vy * q.bounce; q.vx *= 0.6; q.vz *= 0.6; }
      q.rot += q.spin * dt;
      const t = 1 - q.life / q.span, e = t;
      const fin = q.fadeIn > 0 ? Math.min(1, t / q.fadeIn) : 1;
      P[i * 3] = q.x; P[i * 3 + 1] = q.y; P[i * 3 + 2] = q.z;
      V[i * 3] = q.vx; V[i * 3 + 1] = q.vy; V[i * 3 + 2] = q.vz;
      C[i * 4] = q.r0 + (q.r1 - q.r0) * e; C[i * 4 + 1] = q.g0 + (q.g1 - q.g0) * e; C[i * 4 + 2] = q.b0 + (q.b1 - q.b0) * e;
      C[i * 4 + 3] = (q.a0 + (q.a1 - q.a0) * e) * fin;
      D[i * 4] = q.s0 + (q.s1 - q.s0) * e; D[i * 4 + 1] = q.rot; D[i * 4 + 2] = q.frame; D[i * 4 + 3] = q.stretch;
      i++;
    }
    this.mesh.geometry.instanceCount = this.n;
    for (const a of [this.aPos, this.aVel, this.aColor, this.aData]) { a.needsUpdate = true; a.addUpdateRange(0, this.n * a.itemSize); }
  }
}

// ------------------------------------------------------------------ shockwave rings and fireballs
const RING_FRAG = /* glsl */`
uniform vec3 uColor; uniform float uT, uWidth;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float band = smoothstep(1.0, 1.0 - uWidth, r) * smoothstep(1.0 - uWidth * 2.5, 1.0 - uWidth, r);
  float a = band * (1.0 - uT) * (1.0 - uT);
  gl_FragColor = vec4(uColor * a, a);
}`;
const FB_VERT = /* glsl */`
uniform float uT, uSeed; varying vec3 vN; varying float vD; varying vec3 vP;
float h(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main() {
  vec3 p = position;
  float d = n3(p * 2.3 + uSeed + vec3(0.0, -uT * 3.0, 0.0)) * 0.6 + n3(p * 5.1 + uSeed * 2.0) * 0.3;
  vD = d;
  p *= 0.75 + d * 0.55;
  vN = normalize(normalMatrix * normal); vP = p;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FB_FRAG = /* glsl */`
uniform float uT; uniform vec3 uHot, uMid, uSmoke; varying vec3 vN; varying float vD; varying vec3 vP;
void main() {
  // additive, soft at the silhouette: a glowing ball of flame that cools from white through orange to red
  float heat = clamp(1.0 - uT * 1.8 + (vD - 0.45) * 0.9, 0.0, 1.0);
  vec3 col = mix(uSmoke * 4.0, mix(uMid, uHot, smoothstep(0.6, 1.0, heat)), smoothstep(0.05, 0.5, heat));
  float facing = abs(vN.z);
  float soft = smoothstep(0.0, 0.7, facing) * (0.55 + vD * 0.8);
  float fade = 1.0 - smoothstep(0.35, 1.0, uT);
  float k = soft * fade * (0.6 + heat * 2.2);
  gl_FragColor = vec4(col * k, k);
}`;
/** Pools of shockwave rings (ground-aligned or camera-facing) and noisy fireballs. */
export class Blasts {
  constructor(scene, { rings = 16, balls = 10 } = {}) {
    this.group = new THREE.Group(); scene.add(this.group);
    this.rings = []; this.balls = [];
    const ringGeo = new THREE.PlaneGeometry(1, 1), vert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';
    for (let i = 0; i < rings; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.ShaderMaterial({
        vertexShader: vert, fragmentShader: RING_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color() }, uT: { value: 0 }, uWidth: { value: 0.12 } }, side: THREE.DoubleSide,
      }));
      m.visible = false; m.renderOrder = 21; this.group.add(m); this.rings.push({ m, t: 1, dur: 1, size: 1 });
    }
    const ballGeo = new THREE.IcosahedronGeometry(1, 4);
    for (let i = 0; i < balls; i++) {
      const m = new THREE.Mesh(ballGeo, new THREE.ShaderMaterial({
        vertexShader: FB_VERT, fragmentShader: FB_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uT: { value: 0 }, uSeed: { value: Math.random() * 10 }, uHot: { value: new THREE.Color('#fff3c4') }, uMid: { value: new THREE.Color('#ff7a1c') }, uSmoke: { value: new THREE.Color('#2a2420') } },
      }));
      m.visible = false; m.renderOrder = 15; this.group.add(m); this.balls.push({ m, t: 1, dur: 1, size: 1 });
    }
  }

  /** A ring: flat on the ground (default) or facing up the given normal. */
  ring(pos, { color = '#ffffff', size = 3, dur = 0.5, width = 0.12, glow = 2, flat = true } = {}) {
    const r = this.rings.find((x) => x.t >= 1) || this.rings[0];
    r.t = 0; r.dur = dur; r.size = size;
    r.m.position.set(pos.x ?? pos[0], (pos.y ?? pos[1]) + 0.03, pos.z ?? pos[2]);
    r.m.rotation.set(flat ? -Math.PI / 2 : 0, 0, 0);
    r.m.material.uniforms.uColor.value.set(color).multiplyScalar(glow);
    r.m.material.uniforms.uWidth.value = width;
    r.m.visible = true;
  }

  fireball(pos, { size = 1.2, dur = 0.9, hot = '#fff3c4', mid = '#ff7a1c', smoke = '#2a2420' } = {}) {
    const b = this.balls.find((x) => x.t >= 1) || this.balls[0];
    b.t = 0; b.dur = dur; b.size = size;
    b.m.position.set(pos.x ?? pos[0], pos.y ?? pos[1], pos.z ?? pos[2]);
    const u = b.m.material.uniforms; u.uSeed.value = Math.random() * 10;
    u.uHot.value.set(hot); u.uMid.value.set(mid); u.uSmoke.value.set(smoke);
    b.m.visible = true;
  }

  update(dt) {
    for (const r of this.rings) {
      if (r.t >= 1) continue;
      r.t = Math.min(1, r.t + dt / r.dur);
      const e = 1 - Math.pow(1 - r.t, 3);
      r.m.scale.setScalar(r.size * (0.15 + e));
      r.m.material.uniforms.uT.value = r.t;
      if (r.t >= 1) r.m.visible = false;
    }
    for (const b of this.balls) {
      if (b.t >= 1) continue;
      b.t = Math.min(1, b.t + dt / b.dur);
      const e = 1 - Math.pow(1 - b.t, 2.5);
      b.m.scale.setScalar(b.size * (0.35 + e * 0.9));
      b.m.position.y += dt * 0.6 * b.size;
      b.m.material.uniforms.uT.value = b.t;
      if (b.t >= 1) b.m.visible = false;
    }
  }

  clear() { for (const x of [...this.rings, ...this.balls]) { x.t = 1; x.m.visible = false; } }
}

// ------------------------------------------------------------------ decals
let decalTex = null;
function scorchTexture() {
  if (decalTex) return decalTex;
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); g.translate(S / 2, S / 2);
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 60; k++) {
    const a = rnd() * Math.PI * 2, d = rnd() * S * 0.3, r = S * (0.05 + rnd() * 0.14);
    const gr = g.createRadialGradient(Math.cos(a) * d, Math.sin(a) * d, 0, Math.cos(a) * d, Math.sin(a) * d, r);
    gr.addColorStop(0, `rgba(20,14,10,${0.08 + rnd() * 0.1})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, r, 0, Math.PI * 2); g.fill();
  }
  decalTex = new THREE.CanvasTexture(c);
  return decalTex;
}

/** Fading marks on the ground (scorch by default). One InstancedMesh. */
export class Decals {
  constructor(scene, max = 48) {
    this.max = max; this.i = 0; this.life = new Float32Array(max); this.span = new Float32Array(max);
    const mat = new THREE.MeshBasicMaterial({ map: scorchTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, opacity: 0.7 });
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float iFade; varying float vFade;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = iFade;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vFade;');
    };
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iFade', this.fade);
    this.mesh = new THREE.InstancedMesh(g, mat, max);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    const m = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, m);
    scene.add(this.mesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3(); this._up = new THREE.Vector3(0, 1, 0);
  }

  add(pos, size = 1.5, life = 8) {
    const i = this.i; this.i = (this.i + 1) % this.max;
    this._q.setFromAxisAngle(this._up, Math.random() * Math.PI * 2);
    this._p.set(pos.x ?? pos[0], (pos.y ?? pos[1]) + 0.02, pos.z ?? pos[2]);
    this._s.set(size, 1, size);
    this._m.compose(this._p, this._q, this._s);
    this.mesh.setMatrixAt(i, this._m); this.mesh.instanceMatrix.needsUpdate = true;
    this.life[i] = this.span[i] = life;
  }

  update(dt) {
    const f = this.fade.array;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] > 0) this.life[i] = Math.max(0, this.life[i] - dt);
      f[i] = this.span[i] ? Math.min(1, this.life[i] / Math.min(2, this.span[i])) : 0;
    }
    this.fade.needsUpdate = true;
  }

  clear() { this.life.fill(0); this.span.fill(0); }
}

// ------------------------------------------------------------------ trails
/** Camera-facing ribbons that follow moving things (bolts, shells). One draw call for all. */
export class Trails {
  constructor(scene, { max = 64, points = 12, width = 0.12 } = {}) {
    this.max = max; this.pts = points; this.width = width;
    this.items = [];
    const verts = max * points * 2;
    this.pos = new Float32Array(verts * 3); this.col = new Float32Array(verts * 4);
    const idx = [];
    for (let t = 0; t < max; t++) for (let i = 0; i < points - 1; i++) {
      const a = (t * points + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 19;
    scene.add(this.mesh);
    for (let i = 0; i < max; i++) this.items.push({ on: false, hist: [], color: new THREE.Color(), fade: 0, w: width });
    this._v = new THREE.Vector3(); this._d = new THREE.Vector3(); this._s = new THREE.Vector3();
  }

  /** Start a trail; returns a handle. push(handle, pos) each frame; end(handle) lets it fade. */
  start(color, { width = this.width, glow = 2 } = {}) {
    const it = this.items.find((x) => !x.on) || this.items[0];
    it.on = true; it.live = true; it.hist.length = 0; it.fade = 1; it.w = width;
    it.color.set(color).multiplyScalar(glow);
    return it;
  }
  push(it, p) { if (!it.live) return; it.hist.unshift([p.x, p.y, p.z]); if (it.hist.length > this.pts) it.hist.length = this.pts; }
  end(it) { it.live = false; }

  update(dt, camera) {
    const P = this.pos, C = this.col, cam = camera.position;
    for (let t = 0; t < this.max; t++) {
      const it = this.items[t];
      if (it.on && !it.live) { it.fade -= dt * 4; if (it.fade <= 0) { it.on = false; } }
      for (let i = 0; i < this.pts; i++) {
        const k = (t * this.pts + i) * 2;
        const len = it.hist.length;
        if (!it.on || len < 2) { P.fill(0, k * 3, k * 3 + 6); C.fill(0, k * 4, k * 4 + 8); continue; }
        const h = it.hist[Math.min(i, len - 1)];
        const nx = it.hist[Math.min(i + 1, len - 1)], pv = it.hist[Math.max(Math.min(i, len - 1) - 1, 0)];
        this._d.set(pv[0] - nx[0], pv[1] - nx[1], pv[2] - nx[2]);
        this._v.set(h[0] - cam.x, h[1] - cam.y, h[2] - cam.z);
        this._s.crossVectors(this._d, this._v).normalize().multiplyScalar(it.w * (1 - i / this.pts));
        P[k * 3] = h[0] + this._s.x; P[k * 3 + 1] = h[1] + this._s.y; P[k * 3 + 2] = h[2] + this._s.z;
        P[k * 3 + 3] = h[0] - this._s.x; P[k * 3 + 4] = h[1] - this._s.y; P[k * 3 + 5] = h[2] - this._s.z;
        const a = (1 - i / this.pts) * it.fade;
        for (const o of [0, 4]) { C[k * 4 + o] = it.color.r * a; C[k * 4 + o + 1] = it.color.g * a; C[k * 4 + o + 2] = it.color.b * a; C[k * 4 + o + 3] = a; }
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }

  clear() { for (const it of this.items) { it.on = false; it.live = false; it.hist.length = 0; } }
}

// ------------------------------------------------------------------ flash lights
/** A fixed set of point lights (so shaders never recompile) lent out for muzzle flashes and blasts. */
export class Flashes {
  constructor(scene, n = 4) {
    this.lights = [];
    for (let i = 0; i < n; i++) {
      const l = new THREE.PointLight('#ffffff', 0, 6, 2);
      l.userData = { t: 1, dur: 0.2, peak: 0 };
      scene.add(l); this.lights.push(l);
    }
  }
  flash(pos, color = '#ffb060', { intensity = 30, range = 6, dur = 0.18 } = {}) {
    if (!this.lights.length) return;
    const l = this.lights.reduce((a, b) => (a.userData.t > b.userData.t ? a : b));
    l.position.set(pos.x ?? pos[0], pos.y ?? pos[1], pos.z ?? pos[2]);
    l.color.set(color); l.distance = range;
    l.userData.t = 0; l.userData.dur = dur; l.userData.peak = intensity;
  }
  update(dt) {
    for (const l of this.lights) {
      const u = l.userData;
      if (u.t >= 1) { l.intensity = 0; continue; }
      u.t = Math.min(1, u.t + dt / u.dur);
      l.intensity = u.peak * (1 - u.t) * (1 - u.t);
    }
  }
}

// ------------------------------------------------------------------ animation helpers
/** Critically damped spring towards a target (value, velocity) — for recoil, squash, lean. */
export function spring(state, target, dt, freq = 10, damp = 0.7) {
  const w = freq * Math.PI * 2, f = 1 + 2 * dt * damp * w, oo = w * w, hoo = dt * oo, hhoo = dt * hoo;
  const det = 1 / (f + hhoo);
  const x = (f * state.x + dt * state.v + hhoo * target) * det;
  state.v = (state.v + hoo * (target - state.x)) * det;
  state.x = x;
  return x;
}
