// Draws the hall from its photographs (tools/forge/museum_shoot.py, museum_pack.py). Every view was path traced in Blender as
// two layers, the exhibit and what is behind it, with each lamp on its own. Here the lamps are mixed live, the camera moves by
// looking up how near each point is, and beams, smoke, dust and sparks are added in the same space. Plain WebGL 2, no library.

export const ROOT = 'realm/hall/';
/** What each view is made of, in order: 'c' is a coloured picture, 'm' three grey ones in red, green and blue. */
export const PICTURES = {
  wide: [['hall', 'c'], ['paint', 'c'], ['race', 'c'], ['sun', 'c'], ['key', 'c'], ['fire', 'm'], ['led', 'm']],
  race: [['rest', 'c'], ['bar0', 'c'], ['bar1', 'c'], ['bar2', 'c'], ['led', 'm']],
  guard: [['rest', 'c'], ['sun', 'c'], ['fire', 'c'], ['led', 'm']],
  fuse: [['rest', 'c'], ['key', 'c'], ['fire', 'm'], ['led', 'm']],
  paintball: [['rest', 'c'], ['paint', 'c'], ['led', 'm']],
  pulse: [['rest', 'c'], ['fire', 'm'], ['led', 'm']],
};
const BEAMS = 14, DUST = 320, SPARKS = 64;

const VERT = `#version 300 es
out vec2 uv;
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;

// Shared by the picture and the things floating in it. Picture space runs 0..1 from the top left.
const SPACE = `
uniform vec4 crop;                     // canvas to picture: offset, size
uniform vec2 F, C;                     // focal length in picture units; the point the camera walks towards
uniform vec3 move;                     // metres right, up, forward
uniform float w0;                      // 1 / the distance that stays still
uniform vec4 range;                    // how near the layers' nearest and farthest points are
uniform vec3 eye, ex, ey, ez;`;

const scene = (list) => `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
${SPACE}
uniform sampler2D NEAR, COVER, AIR, W0, W1;
${list.map(([, k], i) => `uniform sampler2D P${i}; uniform ${k === 'c' ? 'vec3' : 'mat3'} K${i};`).join('\n')}
uniform mat3 A0, A1;
uniform float time, wallMix, show, beat, gain, frame, goal; uniform vec3 ta, tb; uniform float bars[16];
uniform int beams; uniform vec4 BO[${BEAMS}]; uniform vec4 BD[${BEAMS}]; uniform vec3 BC[${BEAMS}];

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
vec3 un(vec3 c) { return pow(c, vec3(2.4)); }
vec3 lit(vec2 s, float layer) {
  vec2 a = vec2(s.x, (clamp(s.y, 0.0008, 0.9992) + layer) * 0.5); vec3 c = vec3(0.0);
  ${list.map(([, k], i) => (k === 'c' ? `c += un(texture(P${i}, a).rgb) * K${i};` : `c += K${i} * un(texture(P${i}, a).rgb);`)).join('\n  ')}
  return c;
}
/** Which point of the photograph is seen at t, once the camera has moved. */
vec2 seek(vec2 t, bool front) {
  vec2 s = t;
  for (int i = 0; i < 6; i++) {
    vec2 n = texture(NEAR, clamp(s, 0.0, 1.0)).rg; float w = front ? mix(range.z, range.w, n.g) : mix(range.x, range.y, n.r);
    s = C + (t - C) * max(1.0 - move.z * w, 0.06) + F * vec2(move.x, -move.y) * (w - w0);
  }
  return s;
}
/** Pulse's picture on the big screen: a sun behind bars of sound. */
vec3 visual(vec2 p) {
  vec2 q = (p - vec2(0.5, 0.46)) * vec2(2.29, 1.0); float r = length(q), a = atan(q.y, q.x);
  vec3 c = mix(ta, tb, smoothstep(-0.9, 0.9, q.x + 0.25 * sin(time * 0.4))) * (0.10 + 0.16 * smoothstep(1.3, 0.0, r));
  float rays = smoothstep(0.55, 1.0, sin(a * 18.0 + time * 0.55)) * smoothstep(0.30, 0.42, r); c += mix(tb, ta, p.x) * rays * (0.20 + 0.55 * beat);
  float R = 0.27 + 0.022 * beat, disc = smoothstep(R, R - 0.006, r), cut = smoothstep(0.0, 0.12, q.y) * step(0.5, fract(q.y * 15.0 - time * 0.35)); c = mix(c, mix(ta * 1.5, vec3(1.0, 0.75, 0.35), smoothstep(0.25, -0.28, q.y)) * (1.05 + 0.5 * beat), disc * (1.0 - cut * smoothstep(-0.02, 0.05, q.y)));
  c += mix(ta, vec3(1.0), 0.4) * smoothstep(0.012, 0.0, abs(r - R - 0.05 - 0.10 * fract(beat * 0.999))) * (0.4 + beat);
  float side = abs(p.x - 0.5) * 2.0, k = floor(side * 16.0), h = bars[int(min(k, 15.0))]; float on = step(0.93 - h * 0.62, p.y) * step(p.y, 0.95) * step(0.16, fract(side * 16.0)) * step(0.22, fract(p.y * 34.0));
  c = mix(c, mix(tb, vec3(1.0), 0.15) * 1.25, on * smoothstep(0.18, 0.32, side)); return c;
}
vec3 screen(vec2 s) {
  vec3 d = ez + ex * (s.x - 0.5) / F.x + ey * (0.5 - s.y) / F.y; vec3 h = eye + d * ((53.0 - eye.y) / d.y); vec2 p = vec2((h.x + 8.6) / 17.2, (9.4 - h.z) / 7.5);
  if (show > 0.99) return visual(p);
  vec2 z = (p - 0.5) * (0.97 - 0.03 * sin(time * 0.13)) + 0.5; vec3 c = mix(texture(W0, z).rgb, texture(W1, z).rgb, wallMix); return mix(c * c, visual(p), show);
}
void main() {
  vec2 t = crop.xy + uv * crop.zw, sb = seek(t, false), sf = seek(t, true);
  vec4 cb = texture(COVER, sb); float wf = mix(range.z, range.w, texture(NEAR, clamp(sf, 0.0, 1.0)).g);
  // Only a walk between the door and a stand has a depth target.
  // Idle camera sway can also move backwards, with the exhibit still in front.
  float here = 1.0;
  if (frame > 0.5) {
    here = smoothstep(0.26, 0.46, 1.0 - move.z * wf) * (1.0 - smoothstep(0.06, 0.20, move.z * (wf - goal)));
  }
  float a = texture(COVER, sf).r * step(abs(sf.x - 0.5), 0.5) * step(abs(sf.y - 0.5), 0.5) * here;
  vec3 c = lit(sb, 0.0); if (cb.g > 0.01) c = mix(c, screen(sb) * gain, smoothstep(0.02, 0.98, cb.g));
  c = c * (1.0 - a) + lit(sf, 1.0) * smoothstep(0.0, 0.03, a) * here;
  float far = 1.0 / (a > 0.5 ? wf : mix(range.x, range.y, texture(NEAR, sb).r));
  // smoke, drifting a little
  float drift = 0.62 + 0.76 * soft(t * vec2(3.2, 2.1) + vec2(time * 0.021, -time * 0.013)) * (0.7 + 0.6 * soft(t * vec2(7.0, 5.0) - vec2(time * 0.034, time * 0.02)));
  c += (A0 * un(texture(AIR, vec2(t.x, clamp(t.y, 0.004, 0.996) * 0.5)).rgb) + A1 * un(texture(AIR, vec2(t.x, clamp(t.y, 0.004, 0.996) * 0.5 + 0.5)).rgb)) * drift;
  // the moving lights
  vec2 q = t + F * vec2(-move.x, move.y) * w0; vec3 R = ez + ex * (q.x - 0.5) / F.x + ey * (0.5 - q.y) / F.y;
  vec3 O = eye + ex * move.x + ey * move.y + (ez + ex * (C.x - 0.5) / F.x + ey * (0.5 - C.y) / F.y) * move.z; float rr = dot(R, R);
  for (int i = 0; i < beams; i++) {
    vec3 P = BO[i].xyz, D = BD[i].xyz, w = O - P; float b = dot(R, D), den = max(rr - b * b, 0.02), s = clamp((rr * dot(D, w) - b * dot(R, w)) / den, 0.0, 30.0), u = dot(R, P + D * s - O) / rr; if (u < 0.3) continue;
    float d = length(O + R * u - P - D * s), r = 0.10 + BD[i].w * s; c += BC[i] * (BO[i].w * exp(-d * d / (r * r) * 1.7) * 0.10 / r * exp(-s * 0.045) * min(3.0, sqrt(rr / den)) * smoothstep(-0.3, 0.7, far - u) * drift);
  }
  // pulled back past its own edges, a photograph fades out there and the other one shows (see FINAL)
  vec2 e = 0.5 - abs(sb - 0.5); o = vec4(max(c, 0.0), mix(1.0, smoothstep(-0.02, 0.16, min(e.x, e.y)), frame));
}`;

// Dust that shows only where light hangs in the air, and the sparks of a fuse.
const POINTS = `#version 300 es
precision highp float;
${SPACE}
uniform sampler2D NEAR, COVER, AIR; uniform mat3 A0, A1; uniform float time, px, sparks;
layout(location = 0) in vec4 p; layout(location = 1) in vec4 k; out vec3 tint; out float core;
void main() {
  vec3 O = eye + ex * move.x + ey * move.y, d; float size;
  if (sparks < 0.5) { vec3 g = fract(p.xyz + vec3(0.010 * sin(time * 0.31 + p.w * 6.3), -0.0035 * time * (0.5 + p.w), 0.006 * cos(time * 0.23 + p.w * 9.0))); float z = 1.2 + g.z * g.z * 13.0; d = ez * z + ex * ((g.x * 1.2 - 0.6) * z / F.x) + ey * ((g.y * 1.2 - 0.6) * z / F.y); size = (0.0035 + 0.0045 * p.w) * k.x; }
  else { d = p.xyz - O; size = 0.055 * p.w; }
  float z = dot(d, ez); vec2 c = vec2(0.5 + F.x * dot(d, ex) / z, 0.5 - F.y * dot(d, ey) / z) + F * vec2(move.x, -move.y) * w0; vec2 n = (c - crop.xy) / crop.zw;
  vec2 g = texture(NEAR, c).rg; float solid = step(0.5, texture(COVER, c).r), far = 1.0 / (solid > 0.5 ? mix(range.z, range.w, g.g) : mix(range.x, range.y, g.r));
  float see = step(0.3, z) * smoothstep(-0.1, 0.4, far - z);
  if (sparks < 0.5) { vec2 a = vec2(c.x, clamp(c.y, 0.01, 0.99) * 0.5); tint = (A0 * pow(texture(AIR, a).rgb, vec3(2.4)) + A1 * pow(texture(AIR, a + vec2(0, 0.5)).rgb, vec3(2.4))) * see * (2.6 + 2.2 * sin(time * (0.7 + p.w) + p.w * 40.0)); }
  else tint = k.rgb * k.a * step(0.3, z);
  gl_PointSize = clamp(size * F.y / z / crop.w * px, 1.0, 22.0); core = sparks; gl_Position = vec4(n.x * 2.0 - 1.0, 1.0 - n.y * 2.0, 0.0, 1.0);
}`;
const POINT = `#version 300 es
precision highp float; in vec3 tint; in float core; out vec4 o;
void main() { float d = length(gl_PointCoord - 0.5) * 2.0; o = vec4(tint * (core > 0.5 ? exp(-d * d * 5.0) : exp(-d * d * 3.0) * smoothstep(1.0, 0.7, d)), 0.0); }`;

const DOWN = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D T, U; uniform vec2 st; uniform float mixed, first;
vec3 at(vec2 p) { vec4 c = texture(T, p); if (first > 0.5) { vec4 u = texture(U, p); c.rgb = min(mix(c.rgb, u.rgb, clamp(mixed * u.a + (1.0 - c.a) * u.a, 0.0, 1.0)), vec3(24.0)); } return c.rgb; }
void main() { vec2 p = vec2(uv.x, 1.0 - uv.y); vec3 c = at(p) * 0.25; for (int i = 0; i < 4; i++) { vec2 d = vec2(i < 2 ? -1.0 : 1.0, (i & 1) == 0 ? -1.0 : 1.0); c += at(p + d * st * 0.5) * 0.125 + at(p + d * st) * 0.0625; } o = vec4(c, 1.0); }`;
const UP = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D T; uniform vec2 st; uniform float k;
void main() { vec2 p = vec2(uv.x, 1.0 - uv.y); vec3 c = texture(T, p).rgb * 4.0; for (int i = 0; i < 4; i++) { vec2 d = vec2(i < 2 ? -1.0 : 1.0, (i & 1) == 0 ? -1.0 : 1.0); c += texture(T, p + d * st).rgb + 2.0 * texture(T, p + (i == 0 ? vec2(st.x, 0) : i == 1 ? vec2(-st.x, 0) : i == 2 ? vec2(0, st.y) : vec2(0, -st.y))).rgb; } o = vec4(c / 16.0 * k, 1.0); }`;
const FINAL = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D T, U, B; uniform float mixed, time, fade, bloom, lift, aspect; uniform vec2 sweep, centre; uniform float zoom;
vec3 at(vec2 p) { vec4 c = texture(T, p); if (mixed < 0.0) return c.rgb; vec4 u = texture(U, p); return mix(c.rgb, u.rgb, clamp(mixed * u.a + (1.0 - c.a) * u.a, 0.0, 1.0)); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
/** AgX (Troy Sobotka), the fit by Benjamin Wrensch, with a firmer middle. */
vec3 film(vec3 c) {
  c = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104) * c;
  c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0); vec3 a = c * c, b = a * a; c = 15.5 * b * a - 40.14 * b * c + 31.96 * b - 6.868 * a * c + 0.4298 * a + 0.1191 * c - 0.00232;
  c = pow(max(c, 0.0), vec3(1.24)); c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.27);
  return clamp(mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * c, 0.0, 1.0);
}
void main() {
  vec2 p = vec2(uv.x, 1.0 - uv.y); vec3 c; vec2 v = sweep + (p - centre) * zoom;
  if (dot(v, v) > 1e-8) { c = vec3(0.0); float j = hash(gl_FragCoord.xy + time) - 0.5; for (int i = 0; i < 12; i++) c += at(p + v * ((float(i) + j) / 11.0 - 0.5)); c /= 12.0; } else c = at(p);
  c = mix(c, texture(B, p).rgb, bloom); vec2 q = (uv - 0.5) * vec2(min(aspect, 1.6), 1.0); c *= mix(1.0, 0.52, smoothstep(0.28, 1.05, length(q)));
  c = film(c * lift); c = mix(c, c * c * (3.0 - 2.0 * c), 0.22); c = pow(c, vec3(1.0)) * (1.0 - fade);
  c += (hash(gl_FragCoord.xy + fract(time) * 61.0) + hash(gl_FragCoord.yx + fract(time) * 37.0) - 1.0) * (0.012 + 0.012 * (1.0 - c.g)); o = vec4(c, 1.0);
}`;

const norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Where a view's camera stood, and how a place in the hall lands in its picture. */
export class Camera {
  constructor(info) {
    const [w, h] = info.size, tall = h > w, f = 0.5 / Math.tan(info.angle * Math.PI / 360);
    this.eye = info.at; this.ez = norm(info.to.map((v, i) => v - info.at[i])); this.ex = norm(cross(this.ez, [0, 0, 1])); this.ey = cross(this.ex, this.ez);
    this.aspect = w / h; this.F = tall ? [f / this.aspect, f] : [f, f * this.aspect]; this.w0 = 1 / info.sharp;
  }
  /** World place to picture space, or null behind the camera. */
  place(p) { const d = p.map((v, i) => v - this.eye[i]), z = dot(d, this.ez); return z > 0.2 ? [0.5 + this.F[0] * dot(d, this.ex) / z, 0.5 - this.F[1] * dot(d, this.ey) / z, z] : null; }
  /** The part of the picture that fills a canvas of this shape, centred on `focus` as far as it goes. */
  crop(shape, focus = [0.5, 0.5], zoom = 1.05) {
    const s = (shape > this.aspect ? [1, this.aspect / shape] : [shape / this.aspect, 1]).map((v) => v / zoom);
    return [...s.map((v, i) => Math.min(1 - v, Math.max(0, focus[i] - v / 2))), ...s];
  }
}

export class Photo {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.half = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'); gl.getExtension('OES_texture_float_linear');
    Object.assign(this, { canvas, gl, programs: {}, walls: {}, lost: false, size: [0, 0] });
    this.vao = gl.createVertexArray(); this.down = this.program(VERT, DOWN); this.up = this.program(VERT, UP); this.final = this.program(VERT, FINAL); this.points = this.program(POINTS, POINT);
    const cloud = (n, dynamic) => { const v = gl.createVertexArray(), b = gl.createBuffer(), data = new Float32Array(n * 8); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW); for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); } return { v, b, data, n }; };
    this.dust = cloud(DUST); for (let i = 0; i < DUST * 8; i++) this.dust.data[i] = Math.random(); gl.bindBuffer(gl.ARRAY_BUFFER, this.dust.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.dust.data);
    this.sparks = cloud(SPARKS, true); this.live = Array.from({ length: SPARKS }, () => ({ t: 9, life: 1 })); gl.bindVertexArray(null);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
  }
  program(v, f) {
    const { gl } = this, p = gl.createProgram();
    for (const [kind, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(kind); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    const at = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(p, i), name = u.name.replace('[0]', ''); at[name] = gl.getUniformLocation(p, u.name); } return { p, at };
  }
  texture(source, filter = this.gl.LINEAR) {
    const { gl } = this, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t;
  }
  target(w, h) { const { gl } = this, t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); if (this.half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h }; }
  resize(w, h) {
    if (this.size[0] === w && this.size[1] === h) return; const { gl } = this; for (const q of [this.a, this.b, ...(this.mips || [])]) if (q) { gl.deleteTexture(q.t); gl.deleteFramebuffer(q.f); }
    this.canvas.width = w; this.canvas.height = h; this.size = [w, h]; this.a = this.target(w, h); this.b = this.target(w, h); this.mips = []; for (let i = 0, x = w, y = h; i < 6; i++) { x = Math.max(2, x >> 1); y = Math.max(2, y >> 1); this.mips.push(this.target(x, y)); }
  }
  /** Fetches and uploads a view. `shrink` keeps weak graphics chips to a share of the size. */
  async load(name, info, shrink, step = () => {}) {
    const kind = name.replace('_tall', ''), list = PICTURES[kind], files = [...list.map(([n]) => `${name}_${n}.avif`), `${name}_air.avif`, `${name}_near.webp`, `${name}_cover.webp`];
    const got = await Promise.all(files.map(async (f) => {
      const r = await fetch(ROOT + f); if (!r.ok) throw new Error(`${f}: ${r.status}`); const blob = await r.blob(), raw = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' };
      let map = await createImageBitmap(blob, raw); if (shrink < 1 && map.width > 900) { const s = await createImageBitmap(map, { ...raw, resizeWidth: Math.round(map.width * shrink), resizeHeight: Math.round(map.height * shrink), resizeQuality: 'high' }); map.close(); map = s; } step(); return map;
    }));
    const tex = []; for (const m of got) { tex.push(this.texture(m)); m.close(); await new Promise((r) => { requestAnimationFrame(r); setTimeout(r, 60); }); }    // one upload a frame, so nothing stutters
    this.programs[kind] ||= this.program(VERT, scene(list)); const n = list.length; return { name, kind, info, list, camera: new Camera(info), pictures: tex.slice(0, n), air: tex[n], near: tex[n + 1], cover: tex[n + 2], bytes: 0 };
  }
  free(v) { for (const t of [...v.pictures, v.air, v.near, v.cover]) this.gl.deleteTexture(t); }
  wall(id, image) { this.walls[id] = this.texture(image); }
  space(at, v, s) { const { gl } = this, c = v.camera; gl.uniform4fv(at.crop, s.crop); gl.uniform2fv(at.F, c.F); if (at.C) gl.uniform2fv(at.C, s.centre); gl.uniform3fv(at.move, s.move); gl.uniform1f(at.w0, c.w0); gl.uniform4fv(at.range, v.info.depth); gl.uniform3fv(at.eye, c.eye); gl.uniform3fv(at.ex, c.ex); gl.uniform3fv(at.ey, c.ey); gl.uniform3fv(at.ez, c.ez); }
  bind(at, name, unit, t) { const { gl } = this; if (!at[name]) return; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(at[name], unit); }
  /** One view into one buffer. `s`: crop, centre, move and the light: {mix: {picture: colour or three colours}, air, wall, beams...}. */
  draw(v, s, into) {
    const { gl } = this, { p, at } = this.programs[v.kind], P = v.info.pictures; gl.bindFramebuffer(gl.FRAMEBUFFER, into.f); gl.viewport(0, 0, into.w, into.h); gl.disable(gl.BLEND); gl.useProgram(p); gl.bindVertexArray(this.vao); this.space(at, v, s);
    v.list.forEach(([n, k], i) => { this.bind(at, `P${i}`, i, v.pictures[i]); const m = s.mix[n], q = P[n]; if (k === 'c') gl.uniform3f(at[`K${i}`], m[0] * q, m[1] * q, m[2] * q); else gl.uniformMatrix3fv(at[`K${i}`], false, m.flat().map((x) => x * q)); });
    const n = v.list.length, any = Object.values(this.walls)[0]; this.bind(at, 'NEAR', n, v.near); this.bind(at, 'COVER', n + 1, v.cover); this.bind(at, 'AIR', n + 2, v.air); this.bind(at, 'W0', n + 3, this.walls[s.wall[0]] || any); this.bind(at, 'W1', n + 4, this.walls[s.wall[1]] || any);
    const air = s.air.map((m) => m.flat().map((x) => x * P.air)); gl.uniformMatrix3fv(at.A0, false, air[0]); gl.uniformMatrix3fv(at.A1, false, air[1]);
    gl.uniform1f(at.time, s.time); gl.uniform1f(at.frame, s.frame || 0); gl.uniform1f(at.goal, s.goal ?? 9); gl.uniform1f(at.wallMix, s.wallMix); gl.uniform1f(at.show, any ? s.show : 1); gl.uniform1f(at.beat, s.beat); gl.uniform1f(at.gain, s.gain); gl.uniform3fv(at.ta, s.theme[0]); gl.uniform3fv(at.tb, s.theme[1]); gl.uniform1fv(at.bars, s.bars);
    const B = s.beams.slice(0, BEAMS); gl.uniform1i(at.beams, B.length); if (B.length) { gl.uniform4fv(at.BO, B.flatMap((b) => [...b.at, b.power])); gl.uniform4fv(at.BD, B.flatMap((b) => [...b.dir, b.spread])); gl.uniform3fv(at.BC, B.flatMap((b) => b.colour)); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // dust and sparks over it
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); const q = this.points; gl.useProgram(q.p); this.space(q.at, v, s); this.bind(q.at, 'NEAR', 0, v.near); this.bind(q.at, 'COVER', 1, v.cover); this.bind(q.at, 'AIR', 2, v.air); gl.uniformMatrix3fv(q.at.A0, false, air[0]); gl.uniformMatrix3fv(q.at.A1, false, air[1]); gl.uniform1f(q.at.time, s.time); gl.uniform1f(q.at.px, into.h);
    if (s.dust) { gl.uniform1f(q.at.sparks, 0); gl.bindVertexArray(this.dust.v); gl.drawArrays(gl.POINTS, 0, Math.round(DUST * s.dust)); }
    if (s.sparks > 0.02) { gl.uniform1f(q.at.sparks, 1); gl.bindVertexArray(this.sparks.v); gl.drawArrays(gl.POINTS, 0, SPARKS); } gl.disable(gl.BLEND);
  }
  /** The fuse: hot specks thrown from `from`, falling. */
  burn(dt, from, power) {
    const { gl } = this, D = this.sparks.data; let due = dt * 60 * power;
    this.live.forEach((q, i) => {
      q.t += dt; if (q.t > q.life && due > 0 && Math.random() < 0.7) { due--; const a = Math.random() * 6.283, up = 0.6 + Math.random() * 2.0, out = 0.5 + Math.random() * 1.3; Object.assign(q, { t: 0, life: 0.25 + Math.random() * 0.55, p: [...from], v: [Math.cos(a) * out, Math.sin(a) * out, up] }); }
      const on = q.p && q.t < q.life; if (on) { q.v[2] -= 5.2 * dt; for (let k = 0; k < 3; k++) q.p[k] += q.v[k] * dt; } const f = on ? 1 - q.t / q.life : 0; D.set(on ? [...q.p, 0.35 + 0.65 * f, 1, 0.42 + 0.4 * f, 0.10 + 0.25 * f, 26 * f * power] : [0, -100, 0, 0, 0, 0, 0, 0], i * 8);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sparks.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, D);
  }
  /** Bloom, blur while moving, film response, to the canvas. */
  show({ mixed = -1, sweep = [0, 0], zoom = 0, centre = [0.5, 0.5], fade = 0, lift = 1, time = 0, bloom = 0.075 }) {
    const { gl, mips } = this, full = (q, f) => { gl.useProgram(q.p); f(q.at); gl.drawArrays(gl.TRIANGLES, 0, 3); }; gl.bindVertexArray(this.vao); gl.disable(gl.BLEND); let from = this.a;
    mips.forEach((m, i) => { gl.bindFramebuffer(gl.FRAMEBUFFER, m.f); gl.viewport(0, 0, m.w, m.h); full(this.down, (at) => { this.bind(at, 'T', 0, from.t); this.bind(at, 'U', 1, i ? from.t : this.b.t); gl.uniform1f(at.mixed, Math.max(0, mixed)); gl.uniform1f(at.first, i || mixed < 0 ? 0 : 1); gl.uniform2f(at.st, 1 / from.w, 1 / from.h); }); from = m; });
    gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, 0.5); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); for (let i = mips.length - 2; i >= 0; i--) { const m = mips[i], s = mips[i + 1]; gl.bindFramebuffer(gl.FRAMEBUFFER, m.f); gl.viewport(0, 0, m.w, m.h); full(this.up, (at) => { this.bind(at, 'T', 0, s.t); gl.uniform2f(at.st, 1 / s.w, 1 / s.h); gl.uniform1f(at.k, 1); }); } gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, ...this.size); full(this.final, (at) => { this.bind(at, 'T', 0, this.a.t); this.bind(at, 'U', 1, this.b.t); this.bind(at, 'B', 2, mips[0].t); gl.uniform1f(at.mixed, mixed); gl.uniform1f(at.time, time % 97); gl.uniform1f(at.fade, fade); gl.uniform1f(at.bloom, bloom); gl.uniform1f(at.lift, lift); gl.uniform1f(at.aspect, this.size[0] / this.size[1]); gl.uniform2fv(at.sweep, sweep); gl.uniform2f(at.centre, centre[0], 1 - centre[1]); gl.uniform1f(at.zoom, zoom); });
  }
}
