// Charge backdrop: each zone's scene painted live by one full-screen shader (no image files), so it
// stays sharp at any size and moves: Dusk (sun, clouds, hills), Aurora (curtains over snowy peaks),
// Deep Sea (light shafts, caustics, kelp), Ember (lava glow, smoke) and Cosmos (nebula, ringed
// planet). Zones crossfade when the level map scrolls from one to the next. Drifting motes on top.
import * as THREE from 'three';
import { PALETTES } from './levels.js';
import { TIME } from './look.js';

const FRAG = /* glsl */`
uniform float uTime, aspect, mixK, dim, zA, zB;
uniform vec3 uTop[5], uMid[5], uBot[5], uBand[5];
varying vec2 vUv;

float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
float stars(vec2 p, float dens, float t) {
  vec2 g = floor(p), f = fract(p) - 0.5;
  float r = h21(g); vec2 o = vec2(h21(g + 3.1), h21(g + 7.7)) - 0.5;
  float d = length(f - o * 0.7);
  float tw = 0.6 + 0.4 * sin(t * (1.0 + r * 3.0) + r * 40.0);
  return step(1.0 - dens, r) * smoothstep(0.08, 0.0, d) * tw;
}
float ridge(float x, float base, float amp, float freq, float seed) {
  return base + amp * (fbm(vec2(x * freq + seed, seed)) - 0.5) * 2.0 + amp * 0.6 * abs(sin(x * freq * 0.7 + seed));
}

// jagged mountain line: triangle-wave peaks plus a little noise
float peaks(float x, float base, float amp, float seed) {
  float h = 0.0, a = 1.0, f = 1.0;
  for (int i = 0; i < 3; i++) {
    float tr = 1.0 - abs(2.0 * fract(x * f * 1.3 + seed * (1.0 + float(i) * 0.37)) - 1.0);
    h += a * tr * tr;
    a *= 0.35; f *= 2.2;
  }
  return base + amp * (h / 1.4);
}
float peaksN(float x, float base, float amp, float seed) { return peaks(x, base, amp, seed) + amp * 0.05 * (fbm(vec2(x * 14.0, seed)) - 0.5); }

vec3 sky(int z, vec2 uv) {
  float g = uv.y;
  vec3 c = mix(uBot[z], uMid[z], smoothstep(0.0, 0.55, g));
  return mix(c, uTop[z], smoothstep(0.45, 1.0, g));
}

vec3 scene(int z, vec2 uv, vec2 p, float t) {
  vec3 c = sky(z, uv), band = uBand[z];
  if (z == 0) {            // Dusk
    vec2 sp = vec2(-0.3 * min(aspect, 1.5), 0.3);
    float d = length(p - sp);
    c += band * exp(-d * 4.0) * 0.6 + vec3(1.0, 0.6, 0.35) * exp(-abs(uv.y - 0.2) * 9.0) * 0.25;
    c += vec3(1.0, 0.88, 0.65) * smoothstep(0.062, 0.056, d) * 1.6;
    // layered clouds, lit on the side facing the sun
    for (int k = 0; k < 4; k++) {
      float fk = float(k);
      float y = 0.42 + fk * 0.1;
      vec2 cp = vec2(p.x * (1.6 + fk * 0.6) + t * 0.008 * (fk + 1.0), fk * 3.7);
      float n = fbm(cp + vec2(0.0, uv.y * 2.0));
      float cl = smoothstep(0.07, 0.0, abs(uv.y - y - (n - 0.5) * 0.16)) * smoothstep(0.42, 0.7, n);
      float lit = smoothstep(0.9, 0.0, length(p - sp));
      vec3 cc = mix(uMid[z] * 0.8, mix(band * 1.4, vec3(1.0, 0.85, 0.7), 0.3), lit * 0.9);
      c = mix(c, cc, cl * 0.75);
    }
    // three ranges of hills, hazier with distance
    float h0 = ridge(p.x, 0.25, 0.05, 1.2, 7.0), h1 = ridge(p.x, 0.19, 0.05, 1.7, 2.0), h2 = ridge(p.x, 0.11, 0.04, 2.6, 9.0);
    c = mix(c, mix(uBot[z], band, 0.18) * 0.8, smoothstep(0.002, -0.002, uv.y - h0));
    c = mix(c, mix(uMid[z], uTop[z], 0.4) * 0.75, smoothstep(0.002, -0.002, uv.y - h1));
    c = mix(c, uTop[z] * 0.55, smoothstep(0.002, -0.002, uv.y - h2));
    // a band of lit rim along the nearest ridge
    c += band * 0.25 * smoothstep(0.006, 0.0, abs(uv.y - h2 + 0.003)) * smoothstep(0.6, -0.2, p.x - sp.x);
  } else if (z == 1) {     // Aurora
    c += vec3(0.9, 0.95, 1.0) * (stars(p * 60.0, 0.06, t) + stars(p * 110.0 + 9.0, 0.04, t * 1.3) * 0.6) * smoothstep(0.35, 0.7, uv.y);
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float y0 = 0.62 + fk * 0.07 + 0.07 * sin(p.x * (1.6 + fk * 0.5) + t * 0.12 + fk * 2.0) + 0.05 * (fbm(vec2(p.x * 2.0 + t * 0.05, fk)) - 0.5);
      float streak = pow(fbm(vec2(p.x * 14.0 + t * 0.08 + fk * 5.0, t * 0.03)), 2.0);
      float a = smoothstep(y0 - 0.22, y0, uv.y) * exp(-max(0.0, uv.y - y0) * 12.0) * streak * 2.6;
      vec3 ac = mix(band, vec3(0.65, 0.4, 1.0), smoothstep(y0 - 0.05, y0 + 0.08, uv.y) * 0.8 + fk * 0.1);
      c += ac * a;
    }
    // snowy peaks: far range pale, near range darker, lit on their left faces
    for (int k = 0; k < 2; k++) {
      float fk = float(k);
      float base = mix(0.16, 0.06, fk), amp = mix(0.34, 0.22, fk), sd = 3.0 + fk * 5.0;
      float xs = p.x * mix(0.55, 0.8, fk);
      float h = peaksN(xs, base, amp, sd);
      float hr = peaks(xs + 0.01, base, amp, sd) - peaks(xs - 0.01, base, amp, sd);
      float m = smoothstep(0.0015, -0.0015, uv.y - h);
      float lit = smoothstep(-0.002, 0.002, hr);                 // rising to the right: faces the light
      float snow = smoothstep(h - 0.07 - 0.05 * fbm(p * vec2(30.0, 8.0)), h - 0.04, uv.y) * smoothstep(base + amp * 0.2, base + amp * 0.55, h);
      vec3 rock = mix(uBot[z] * 0.5, uMid[z] * 0.7, 0.5 - 0.5 * fk);
      vec3 sn = mix(vec3(0.55, 0.68, 0.8), vec3(0.85, 0.95, 1.0), lit) * mix(0.75, 0.6, fk);
      vec3 col = mix(rock * mix(0.8, 1.15, lit), sn, snow);
      col = mix(col, uMid[z] * 1.2 + band * 0.08, 0.35 - 0.3 * fk);   // haze on the far range
      c = mix(c, col, m);
    }
    float shore = 0.08;
    c = mix(c, uBot[z] * 0.35, smoothstep(0.002, -0.002, uv.y - shore));
  } else if (z == 2) {     // Deep Sea
    // straight light shafts from the surface, slowly shifting
    vec2 src = vec2(0.2, 1.5);
    vec2 dir = p - src;
    float ang = atan(dir.x, -dir.y);
    float rays = pow(fbm(vec2(ang * 16.0, t * 0.06)), 2.5) * 2.4;
    c += mix(band, vec3(0.8, 1.0, 1.0), 0.3) * rays * smoothstep(0.05, 1.0, uv.y) * 0.35;
    // the rippling surface far above
    vec2 q = vec2(p.x * 9.0, uv.y * 22.0);
    float ca = abs(sin(q.x + sin(q.y * 0.5 + t * 0.9)) + sin(q.y * 0.4 + sin(q.x * 1.7 - t * 0.7)));
    c += band * pow(max(0.0, 1.0 - ca * 0.6), 5.0) * smoothstep(0.86, 1.0, uv.y) * 0.4;
    // a far school of fish crossing
    for (int k = 0; k < 9; k++) {
      float fk = float(k);
      vec2 fp = vec2(mod(t * 0.025 + fk * 0.137, 1.6) - 0.8, 0.62 + 0.06 * sin(fk * 2.3) + 0.01 * sin(t * 1.5 + fk));
      fp.x *= aspect;
      vec2 d = (p - fp) / vec2(0.016, 0.006);
      float body = smoothstep(1.0, 0.7, length(d));
      vec2 tl = p - fp + vec2(0.02, 0.0);
      float tail = step(abs(tl.y) * 1.6, 0.012 - abs(tl.x + 0.006)) * step(abs(tl.x + 0.006), 0.008);
      c = mix(c, uMid[z] * 0.55, max(body, tail) * 0.7);
    }
    // the sea floor: sand ripples fading into the blue haze
    float floorY = 0.16 + 0.035 * fbm(vec2(p.x * 2.5, 1.0));
    float below = smoothstep(0.003, -0.003, uv.y - floorY);
    float depth = clamp((floorY - uv.y) / floorY, 0.0, 1.0);
    float rip = 0.5 + 0.5 * sin((p.x + fbm(p * 4.0) * 0.25) * 70.0 / (0.4 + depth));
    vec3 sand = mix(vec3(0.42, 0.45, 0.42), vec3(0.62, 0.6, 0.5), rip * 0.35 + fbm(p * 25.0) * 0.3);
    vec3 fl = mix(uMid[z] * 1.1, sand * 0.55 + band * 0.06, smoothstep(0.0, 1.0, depth));
    fl += band * pow(max(0.0, 1.0 - ca * 0.5), 6.0) * 0.08 * depth;
    c = mix(c, fl, below);
    // kelp in two layers: far (hazy) and near (dark), swaying
    for (int k = 0; k < 8; k++) {
      float fk = float(k);
      float nearL = step(3.5, fk);
      float side = mod(fk, 2.0) * 2.0 - 1.0;
      float x0 = side * (0.3 + 0.1 * mod(fk, 4.0) + 0.04 * h21(vec2(fk, 7.0))) * aspect * 0.62;
      float baseY = floorY - 0.01 - nearL * 0.08;
      float hgt = baseY + mix(0.32, 0.62, h21(vec2(fk, 2.0))) * mix(0.75, 1.0, nearL);
      float rel = clamp((uv.y - baseY) / (hgt - baseY), 0.0, 1.0);
      float sway = (sin(uv.y * 5.0 + t * 0.7 + fk) * 0.025 + sin(t * 0.45 + fk * 1.7) * 0.03) * rel;
      float sx = x0 + sway;
      float kd = abs(p.x - sx);
      float w = mix(0.006, 0.003, rel) * mix(0.8, 1.3, nearL);
      float inside = step(baseY, uv.y) * step(uv.y, hgt);
      float stalk = smoothstep(w, w * 0.5, kd) * inside;
      float s = 0.05;
      float seg = floor((uv.y - baseY) / s);
      float fy = uv.y - baseY - (seg + 0.5) * s;
      float sd = mod(seg + fk, 2.0) * 2.0 - 1.0;
      float lx = (p.x - sx) * sd;
      vec2 lq = vec2(lx - 0.035, fy - lx * 0.45 + 0.004 * sin(t * 1.5 + seg));
      float lsz = mix(1.0, 0.5, rel) * mix(0.8, 1.2, nearL);
      float leaf = smoothstep(1.0, 0.75, length(lq / (vec2(0.036, 0.0095) * lsz))) * step(0.0, lx) * inside;
      float m = max(stalk, leaf);
      vec3 kc = mix(mix(uMid[z] * 0.75, band * 0.18, 0.2), uBot[z] * 0.22 + vec3(0.02, 0.05, 0.02), nearL);
      kc += band * smoothstep(-0.004, 0.008, lq.y) * leaf * 0.08;       // light catching the top of each blade
      c = mix(c, kc, m);
    }
    c += vec3(0.8, 0.95, 1.0) * stars(p * 40.0 + vec2(0.0, -t * 0.4), 0.05, t) * 0.4;
  } else if (z == 3) {     // Ember
    float sm = fbm(vec2(p.x * 2.0, uv.y * 2.0 - t * 0.06));
    c = mix(c, uMid[z] * 0.6, smoothstep(0.4, 0.8, sm) * 0.6);
    c += band * exp(-uv.y * 4.0) * 0.45;
    // a volcano on the left: glowing crater and a plume of lit smoke
    vec2 vp = vec2(-0.36 * min(aspect, 1.5), 0.0);
    float vx = p.x - vp.x;
    float cone = 0.36 - abs(vx) * 0.75 + 0.02 * (fbm(vec2(vx * 9.0, 2.0)) - 0.5);
    cone = min(cone, 0.3 + 0.01 * sin(vx * 60.0));
    float plume = fbm(vec2(vx * 4.0 - uv.y * 0.6, uv.y * 3.0 - t * 0.15));
    float pw = 0.04 + (uv.y - 0.3) * 0.35;
    float pm = smoothstep(pw, pw * 0.3, abs(vx - (uv.y - 0.3) * 0.25 - (plume - 0.5) * 0.12)) * step(0.29, uv.y) * smoothstep(0.95, 0.5, uv.y);
    c = mix(c, mix(uMid[z] * 0.5, band * 0.9, smoothstep(0.5, 0.3, uv.y) * 0.8) * (0.6 + plume * 0.6), pm * 0.85);
    float far = ridge(p.x, 0.2, 0.05, 1.6, 5.0);
    float mFar = smoothstep(0.002, -0.002, uv.y - max(far, cone));
    c = mix(c, uTop[z] * 0.9 + band * 0.05, mFar);
    c += band * 1.6 * exp(-length(vec2(vx * 3.0, uv.y - 0.3)) * 30.0);   // crater glow
    // lava flows down the cone, thin and bright
    float flow = smoothstep(0.006, 0.0, abs(vx + 0.03 * sin(uv.y * 30.0 + 1.0) * (0.3 - uv.y) * 3.0)) * smoothstep(0.3, 0.12, uv.y) * step(uv.y, cone);
    c += mix(band, vec3(1.0, 0.85, 0.4), 0.3) * flow * 1.4;
    // the near ground: dark crust with a few glowing seams
    float h1 = ridge(p.x, 0.12, 0.03, 2.0, 1.0);
    float m1 = smoothstep(0.002, -0.002, uv.y - h1);
    float seam = smoothstep(0.006, 0.0, abs(fbm(p * vec2(3.0, 9.0) + 4.0) - 0.5)) * smoothstep(h1, h1 - 0.1, uv.y);
    c = mix(c, uTop[z] * 0.6 + mix(band, vec3(1.0, 0.3, 0.1), 0.4) * seam * 0.6, m1);
    c += vec3(1.0, 0.6, 0.2) * stars(p * 50.0 + vec2(0.0, -t * 0.6), 0.04, t * 3.0) * smoothstep(0.7, 0.1, uv.y);
  } else {                 // Cosmos
    vec2 w = p + 0.3 * vec2(fbm(p * 2.0 + t * 0.01), fbm(p * 2.0 + 5.0));
    float n = fbm(w * 2.5);
    c += mix(uMid[z] * 1.6, band, smoothstep(0.45, 0.8, n)) * smoothstep(0.35, 0.75, n) * 0.8;
    c += vec3(0.9, 0.9, 1.0) * (stars(p * 70.0, 0.07, t) + stars(p * 140.0 + 3.0, 0.05, t * 1.2) * 0.6);
    // a ringed planet, lit from the upper right
    float R = 0.11;
    vec2 pp = (p - vec2(-0.3 * min(aspect, 1.5), 0.3)) / R;
    float pr = length(pp);
    vec2 rp = vec2(pp.x * 0.94 + pp.y * 0.34, (pp.y * 0.94 - pp.x * 0.34) * 3.6);
    float rr = length(rp);
    float ringBand = smoothstep(1.35, 1.4, rr) * smoothstep(2.15, 2.1, rr) * (0.55 + 0.45 * sin(rr * 40.0)) * (0.6 + 0.4 * smoothstep(1.6, 1.7, rr));
    vec3 ringC = mix(band, vec3(1.0, 0.9, 0.8), 0.35);
    c += ringC * ringBand * 0.6 * step(0.0, rp.y);                   // far half, behind the planet
    if (pr < 1.0) {
      vec3 nn = vec3(pp, sqrt(1.0 - pr * pr));
      float dif = max(0.0, dot(nn, normalize(vec3(0.6, 0.55, 0.6))));
      float lat = nn.y * 0.94 - nn.x * 0.34;
      float bands = 0.5 + 0.5 * sin(lat * 18.0 + fbm(nn.xy * 4.0 + t * 0.02) * 4.0);
      vec3 pc = mix(mix(uMid[z] * 1.5, band, 0.35), mix(uBot[z] * 1.8, vec3(1.0, 0.85, 0.7), 0.25), bands);
      // the ring's shadow on the planet
      float rs = smoothstep(0.05, 0.0, abs(lat + 0.12)) * 0.5;
      pc *= (0.06 + dif * 1.1) * (1.0 - rs);
      pc += band * pow(1.0 - nn.z, 3.0) * 0.6 * (0.3 + dif);          // atmosphere rim
      c = mix(c, pc, smoothstep(1.0, 0.97, pr));
    }
    c += band * exp(-max(0.0, pr - 1.0) * 14.0) * 0.25 * step(1.0, pr);
    c += ringC * ringBand * 0.75 * step(rp.y, 0.0);                  // near half, over the planet
  }
  return c;
}

void main() {
  vec2 uv = vUv, p = vec2((uv.x - 0.5) * aspect, uv.y);
  float t = uTime;
  vec3 a = scene(int(zA + 0.5), uv, p, t);
  vec3 col = a;
  if (mixK < 0.999) { vec3 b = scene(int(zB + 0.5), uv, p, t); col = mix(a, b, mixK); }
  col += (h21(uv * 1000.0 + t) - 0.5) / 255.0;        // dither so gradients never band
  gl_FragColor = vec4(col * dim, 1.0);
}`;

export function makeBackdrop(scene, renderer, { themeColor = false } = {}) {
  const arr = (k) => PALETTES.map((p) => new THREE.Color(p[k]));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: TIME, aspect: { value: 1 }, mixK: { value: 1 }, dim: { value: 1 }, zA: { value: 0 }, zB: { value: 0 },
      uTop: { value: arr('top') }, uMid: { value: arr('mid') }, uBot: { value: arr('bot') }, uBand: { value: arr('band') },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy * 2.0, 1.0, 1.0); }',
    fragmentShader: FRAG,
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
  const u = mat.uniforms;
  return {
    preload: () => Promise.resolve(),
    show(z, animate = true) {
      motes.material.uniforms.tint.value.set(PALETTES[z].band).lerp(new THREE.Color(1, 1, 1), 0.3);
      if (z === zone) return;
      if (zone < 0 || !animate) { u.zA.value = z; u.zB.value = z; u.mixK.value = 1; fading = 0; }
      else { u.zA.value = mixDone() ? u.zB.value : u.zA.value; u.zB.value = z; u.mixK.value = 0; fading = 1; }
      zone = z;
      const meta = document.querySelector('meta[name=theme-color]');
      if (meta && themeColor) meta.content = PALETTES[z].top;
    },
    resize(w, h) {
      u.aspect.value = w / h;
      motes.material.uniforms.px.value = renderer.getPixelRatio() * Math.min(1.4, Math.max(0.7, w / 700));
    },
    update(dt) {
      if (fading) { u.mixK.value = Math.min(1, u.mixK.value + dt / 0.6); if (u.mixK.value >= 1) { fading = 0; u.zA.value = u.zB.value; } }
    },
    dim(v) { u.dim.value = v; },
  };
  function mixDone() { return u.mixK.value >= 1; }
}
