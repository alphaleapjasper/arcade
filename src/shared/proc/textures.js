// Surface textures made in code: each recipe is a small GLSL function, rendered once on the GPU
// into colour, normal and ambient-occlusion/roughness/metal maps (plus emissive where a recipe
// glows), with mipmaps and anisotropic filtering. Every map tiles seamlessly and is sized for the
// quality tier, so nothing is downloaded and surfaces stay sharp up close.
//
//   const set = bake(renderer, 'cobble', { tint: '#c9b79c' });
//   new THREE.MeshStandardMaterial(set.params())   // map, normalMap, aoMap, roughnessMap, metalnessMap
//
// A recipe gets `vec2 uv` in [0,1) and fills a Surf; helpers below (tileable noise, fbm, voronoi,
// bricks) take a period so the edges meet.
import * as THREE from 'three';
import { quality } from '../quality.js';

export const NOISE_GLSL = /* glsl */`
uint pcg(uint v) { uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
float h1(vec2 i) { uvec2 u = uvec2(ivec2(i) + 4096); return float(pcg(u.x + pcg(u.y + uSeed))) / 4294967295.0; }
vec2 h2(vec2 i) { uvec2 u = uvec2(ivec2(i) + 4096); uint a = pcg(u.x + pcg(u.y + uSeed)); return vec2(float(a), float(pcg(a))) / 4294967295.0; }
vec2 wrap(vec2 i, vec2 per) { return mod(i, per); }
// gradient noise, tileable with integer period per, roughly in [-0.7, 0.7]
float gnoise(vec2 p, vec2 per) {
  vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 g00 = h2(wrap(i, per)) * 2.0 - 1.0, g10 = h2(wrap(i + vec2(1, 0), per)) * 2.0 - 1.0;
  vec2 g01 = h2(wrap(i + vec2(0, 1), per)) * 2.0 - 1.0, g11 = h2(wrap(i + 1.0, per)) * 2.0 - 1.0;
  return mix(mix(dot(g00, f), dot(g10, f - vec2(1, 0)), u.x), mix(dot(g01, f - vec2(0, 1)), dot(g11, f - 1.0), u.x), u.y);
}
float vnoise(vec2 p, vec2 per) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(wrap(i, per)), h1(wrap(i + vec2(1, 0), per)), u.x), mix(h1(wrap(i + vec2(0, 1), per)), h1(wrap(i + 1.0, per)), u.x), u.y);
}
// fractal sum, about [-0.5, 0.5]; uv in [0,1), base = integer cells across the texture
float fbm(vec2 uv, float base, int oct) {
  float s = 0.0, a = 0.5; vec2 per = vec2(base); vec2 p = uv * base;
  for (int i = 0; i < 9; i++) { if (i >= oct) break; s += a * gnoise(p, per); p *= 2.0; per *= 2.0; a *= 0.5; }
  return s;
}
float ridged(vec2 uv, float base, int oct) {
  float s = 0.0, a = 0.5; vec2 per = vec2(base); vec2 p = uv * base;
  for (int i = 0; i < 9; i++) { if (i >= oct) break; s += a * (1.0 - abs(gnoise(p, per) * 1.6)); p *= 2.0; per *= 2.0; a *= 0.5; }
  return s;
}
// tileable voronoi: x = F1, y = F2, z = cell id hash, w = distance to the cell edge;
// cell receives the offset to the nearest feature point
vec4 voronoi(vec2 uv, float base, float jitter, out vec2 cell) {
  vec2 p = uv * base, n = floor(p), f = fract(p), per = vec2(base);
  float F1 = 8.0, F2 = 8.0, id = 0.0; vec2 mr = vec2(0), mg = vec2(0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(i, j), o = 0.5 + (h2(wrap(n + g, per)) - 0.5) * jitter, r = g + o - f; float d = dot(r, r);
    if (d < F1) { F2 = F1; F1 = d; mr = r; mg = g; id = h1(wrap(n + g, per)); } else if (d < F2) F2 = d;
  }
  float edge = 8.0;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 g = mg + vec2(i, j), o = 0.5 + (h2(wrap(n + g, per)) - 0.5) * jitter, r = g + o - f;
    if (dot(mr - r, mr - r) > 0.00001) edge = min(edge, dot(0.5 * (mr + r), normalize(r - mr)));
  }
  cell = mr;
  return vec4(sqrt(F1), sqrt(F2), id, edge / base);
}
// running-bond bricks: x,y = position inside the brick (0..1), z = brick id, w = distance to the edge (uv units)
vec4 bricks(vec2 uv, vec2 count, float offset) {
  vec2 p = uv * count; float row = floor(p.y); p.x += mod(row, 2.0) * offset;
  vec2 id = floor(p), f = fract(p);
  vec2 e = min(f, 1.0 - f) / count;
  return vec4(f, h1(vec2(mod(id.x, count.x), id.y)), min(e.x, e.y));
}
float sat(float x) { return clamp(x, 0.0, 1.0); }
vec3 lerp3(vec3 a, vec3 b, float t) { return mix(a, b, sat(t)); }
`;

// ------------------------------------------------------------------ recipes
// Each fills Surf s: albedo (linear), alpha, height (0..1), rough, ao, metal, emissive.
// Uniforms every recipe may use: uA, uB, uC, uD (colours), uP (vec4 parameters), uSeed.
export const RECIPES = {
  grass: { bump: 0.014, glsl: `
    float big = fbm(uv, 2.0, 4), mid = fbm(uv + 0.37, 8.0, 5), fine = vnoise(uv * 512.0, vec2(512.0));
    float blades = fbm(uv, 128.0, 2) + fbm(uv + 0.2, 64.0, 2) * 0.6;
    vec2 c; vec4 v = voronoi(uv, 24.0, 1.0, c);
    float clump = sat(1.0 - v.x * 1.6);                                   // tufts
    s.albedo = lerp3(uA, uB, 0.5 + big * 1.8 + clump * 0.25);
    s.albedo = lerp3(s.albedo, uC, sat(-mid * 2.6 + 0.1) * 0.8);          // darker, lusher patches
    s.albedo *= 0.72 + fine * 0.22 + blades * 0.5 + clump * 0.12;
    float dirt = sat((fbm(uv + 0.71, 3.0, 6) - 0.2) * 4.0);
    s.albedo = mix(s.albedo, uD * (0.8 + fine * 0.4), dirt * 0.8);
    float flower = step(0.994, h1(floor(uv * 160.0))) * (1.0 - dirt);
    s.albedo = mix(s.albedo, mix(vec3(0.95, 0.9, 0.6), vec3(0.9, 0.95, 1.0), h1(floor(uv * 160.0) + 3.0)), flower * 0.8);
    s.height = 0.4 + blades * 0.5 + clump * 0.3 + fine * 0.2 - dirt * 0.3;
    s.rough = 0.9 - fine * 0.1; s.ao = 0.6 + 0.4 * sat(s.height);` },
  soil: { bump: 0.02, glsl: `
    float n = fbm(uv, 4.0, 6); vec2 c; vec4 v = voronoi(uv, 12.0, 0.9, c);
    float pebble = sqrt(sat(1.0 - v.x * 2.4)) * step(0.68, v.z);
    vec4 v2 = voronoi(uv + 0.31, 40.0, 1.0, c); float grit = sqrt(sat(1.0 - v2.x * 3.0)) * step(0.5, v2.z);
    n += grit * 0.15;
    s.albedo = lerp3(uA, uB, 0.5 + n * 1.5) * (0.85 + vnoise(uv * 400.0, vec2(400.0)) * 0.3);
    s.albedo = mix(s.albedo, uC * (0.7 + v.z * 0.5), pebble);
    s.height = 0.4 + n * 0.5 + pebble * 0.5; s.rough = 0.92 - pebble * 0.25; s.ao = 0.7 + 0.3 * sat(s.height);` },
  sand: { bump: 0.01, glsl: `
    float w = fbm(uv, 3.0, 3);
    float ripple = sin((uv.y * 40.0 + w * 6.0 + gnoise(uv * 8.0, vec2(8.0)) * 1.5) * 6.2831853) * 0.5 + 0.5;
    float grain = vnoise(uv * 700.0, vec2(700.0));
    s.albedo = lerp3(uA, uB, 0.5 + w * 1.4 + ripple * 0.15) * (0.9 + grain * 0.2);
    s.height = ripple * 0.5 + grain * 0.15; s.rough = 0.95; s.ao = 0.85 + ripple * 0.15;` },
  cobble: { bump: 0.03, glsl: `
    vec2 c; vec4 v = voronoi(uv, uP.x, 0.75, c);
    float stone = smoothstep(0.0, uP.y, v.w);
    float dome = sqrt(sat(v.w * uP.x * 3.2));
    float n = fbm(uv + v.z, 24.0, 5);
    vec3 col = lerp3(uA, uB, v.z) * (0.8 + n * 0.9);
    col = mix(col, uD, sat(fbm(uv, 5.0, 4) * 2.0) * 0.35);       // moss and grime patches
    s.albedo = mix(uC * (0.7 + n), col, stone);
    s.height = stone * (0.45 + dome * 0.45 + n * 0.25);
    s.rough = mix(0.95, 0.7 - n * 0.3, stone); s.ao = mix(0.35, 0.85 + dome * 0.15, stone);` },
  pave: { bump: 0.025, glsl: `
    vec4 b = bricks(uv, uP.xy, 0.5);
    float edge = smoothstep(0.0, uP.z, b.w);
    float n = fbm(uv + b.z * 3.1, 20.0, 5), chip = sat((fbm(uv * 2.0, 30.0, 3) - 0.25) * 6.0);
    float bevel = smoothstep(0.0, uP.z * 3.0, b.w);
    s.albedo = mix(uC, lerp3(uA, uB, b.z + n) * (0.85 + n * 0.6), edge);
    s.height = edge * (0.5 + bevel * 0.35 + n * 0.25 - chip * 0.2);
    s.rough = mix(0.95, 0.72 - n * 0.2, edge); s.ao = mix(0.35, 0.9, bevel);` },
  tiles: { bump: 0.03, glsl: `
    // square floor tiles (uP.xy per texture, uP.z grout width), bevelled, each a slightly different tone
    vec4 b = bricks(uv, uP.xy, 0.0);
    float n = fbm(uv + b.z * 5.3, 12.0, 5), fine = vnoise(uv * 256.0, vec2(256.0));
    float chip = sat((fbm(uv + 0.37, 24.0, 4) - 0.32) * 5.0);
    float edge = smoothstep(0.0, uP.z, b.w - chip * uP.z * 0.8);
    float bevel = smoothstep(0.0, uP.z * 3.0, b.w);
    s.albedo = mix(uC, lerp3(uA, uB, b.z * 0.9 + n * 0.6) * (0.9 + fine * 0.18), edge);
    s.albedo = mix(s.albedo, uD, sat(fbm(uv, 3.0, 4) * 2.2 - 0.3) * 0.3);
    s.height = edge * (0.6 + bevel * 0.3 + n * 0.12 + fine * 0.04);
    s.rough = mix(0.95, 0.5 - n * 0.2, edge); s.metal = 0.0; s.ao = mix(0.35, 1.0, bevel);` },
  stone: { bump: 0.03, glsl: `
    vec4 b = bricks(uv, uP.xy, 0.5);
    float n = fbm(uv + b.z, 10.0, 6), r = ridged(uv + b.z * 2.0, 6.0, 5);
    float edge = smoothstep(0.0, uP.z, b.w + n * 0.004);
    float bevel = smoothstep(0.0, uP.z * 4.0, b.w + n * 0.006);
    s.albedo = mix(uC, lerp3(uA, uB, b.z * 0.8 + n) * (0.8 + r * 0.35), edge);
    s.albedo = mix(s.albedo, uD, sat(fbm(uv, 4.0, 4) * 2.4 - 0.2) * 0.4);
    s.height = edge * (0.55 + bevel * 0.3 + r * 0.25 + n * 0.2);
    s.rough = mix(0.95, 0.78 - r * 0.15, edge); s.ao = mix(0.3, 0.92, bevel);` },
  rock: { bump: 0.035, glsl: `
    float r = ridged(uv, 4.0, 7), n = fbm(uv + 0.3, 8.0, 6);
    float strata = sin((uv.y * 18.0 + n * 3.0) * 6.2831853) * 0.5 + 0.5;
    s.albedo = lerp3(uA, uB, r * 0.9 + n) * (0.85 + strata * 0.2);
    s.albedo = mix(s.albedo, uD, sat(fbm(uv + 0.6, 3.0, 4) * 2.5) * 0.4);
    s.height = r * 0.8 + strata * 0.15 + n * 0.2; s.rough = 0.82 - r * 0.12; s.ao = 0.55 + 0.45 * sat(r);` },
  bark: { bump: 0.04, glsl: `
    vec2 q = vec2(uv.x, uv.y);
    float n = fbm(vec2(q.x, q.y * 0.25), 8.0, 5);
    float grooves = ridged(vec2(q.x + n * 0.15, q.y * 0.2), 10.0, 4);
    s.albedo = lerp3(uA, uB, grooves * 1.2 - 0.3) * (0.8 + n);
    s.height = grooves; s.rough = 0.9; s.ao = 0.4 + 0.6 * grooves;` },
  planks: { bump: 0.02, glsl: `
    vec4 b = bricks(uv, uP.xy, 0.37);
    float grain = fbm(vec2(uv.x * 0.15 + b.z, uv.y * 4.0) + b.z * 3.0, 16.0, 5);
    float rings = sin((b.y * 3.0 + grain * 6.0 + b.z * 10.0) * 6.2831853) * 0.5 + 0.5;
    float edge = smoothstep(0.0, uP.z, b.w);
    s.albedo = mix(uC, lerp3(uA, uB, rings * 0.5 + b.z * 0.5 + grain), edge);
    float knot = sat(1.0 - length((b.xy - vec2(0.5, 0.5 + b.z * 0.3)) * vec2(2.0, 12.0)) * 1.5) * step(0.75, b.z);
    s.albedo *= 1.0 - knot * 0.5;
    s.height = edge * (0.6 + grain * 0.3 + rings * 0.08); s.rough = mix(0.9, 0.62 + grain * 0.2, edge); s.ao = mix(0.4, 1.0, edge);` },
  metal: { bump: 0.006, glsl: `
    float brush = fbm(vec2(uv.x * 0.02, uv.y * 3.0), 64.0, 3);
    float n = fbm(uv, 6.0, 5), wear = sat((fbm(uv + 0.5, 8.0, 6) - uP.x) * 8.0);
    float rust = sat((fbm(uv + 0.2, 5.0, 6) - uP.y) * 5.0);
    vec3 paint = uA * (0.92 + n * 0.3);
    vec3 bare = uB * (0.85 + brush * 0.6);
    s.albedo = mix(mix(paint, bare, wear), uC * (0.6 + n), rust);
    s.metal = mix(mix(uP.z, 1.0, wear), 0.0, rust);
    s.rough = mix(mix(uP.w, 0.32 + brush * 0.4, wear), 0.9, rust);
    s.height = 0.5 - wear * 0.15 + rust * 0.2 + brush * 0.05; s.ao = 1.0 - rust * 0.25;` },
  panel: { bump: 0.012, glsl: `
    vec4 b = bricks(uv, uP.xy, 0.0);
    float seam = smoothstep(0.0, 0.004, b.w);
    vec2 rv = abs(b.xy - 0.5) * 2.0;
    float rivet = 0.0;
    for (int k = 0; k < 4; k++) { vec2 cpos = vec2(k < 2 ? 0.08 : 0.92, mod(float(k), 2.0) < 1.0 ? 0.1 : 0.9); rivet = max(rivet, sat(1.0 - length((b.xy - cpos) * uP.xy * 18.0))); }
    float n = fbm(uv, 8.0, 5), wear = sat((fbm(uv + 0.5, 6.0, 6) * (1.0 + (1.0 - seam) * 2.0) - uP.z) * 6.0);
    s.albedo = mix(uA * (0.9 + n * 0.35) * (0.92 + b.z * 0.12), uB, wear);
    s.metal = mix(0.35, 1.0, max(wear, rivet)); s.rough = mix(0.5 + n * 0.2, 0.3, wear);
    s.height = seam * 0.6 + rivet * 0.4 - wear * 0.05; s.ao = mix(0.4, 1.0, seam);` },
  asphalt: { bump: 0.01, glsl: `
    float g = vnoise(uv * 900.0, vec2(900.0)), g2 = vnoise(uv * 300.0 + 7.0, vec2(300.0));
    float n = fbm(uv, 4.0, 6), crack = (1.0 - smoothstep(0.0, 0.007, abs(fbm(uv + 0.4, 6.0, 5)))) * sat(fbm(uv + 0.13, 2.0, 3) * 4.0);   // only where the ground has moved
    float wet = sat((fbm(uv + 0.9, 3.0, 5) - uP.x) * 4.0);
    s.albedo = lerp3(uA, uB, n + 0.5) * (0.75 + g * 0.35 + step(0.93, g2) * 0.5);
    s.albedo *= 1.0 - crack * 0.5 - wet * 0.35;
    s.height = g * 0.3 + g2 * 0.2 - crack * 0.6 - wet * 0.3;
    s.rough = mix(0.85 - g * 0.15, 0.08, wet); s.ao = 1.0 - crack * 0.5;` },
  concrete: { bump: 0.008, glsl: `
    float n = fbm(uv, 4.0, 7), pores = step(0.965, vnoise(uv * 600.0, vec2(600.0)));
    float stains = sat(fbm(vec2(uv.x * 2.0, uv.y * 0.5), 6.0, 5) * 2.5);
    s.albedo = lerp3(uA, uB, n + 0.5) * (1.0 - pores * 0.4) * (1.0 - stains * 0.25);
    s.height = 0.5 + n * 0.3 - pores * 0.4; s.rough = 0.88; s.ao = 1.0 - pores * 0.4;` },
  ice: { bump: 0.01, glsl: `
    vec2 c; vec4 v = voronoi(uv, 6.0, 1.0, c);
    float crack = 1.0 - smoothstep(0.0, 0.006, v.w), frost = sat(fbm(uv, 8.0, 6) + 0.5);
    s.albedo = mix(uA, uB, frost * 0.6 + crack * 0.4);
    s.height = 0.5 - crack * 0.4 + frost * 0.15; s.rough = 0.1 + frost * 0.35; s.ao = 1.0;` },
  leaves: { bump: 0.02, alpha: true, glsl: `
    // a cluster of leaf shapes on transparent ground, for foliage cards
    s.alpha = 0.0; s.albedo = uA; s.height = 0.0; s.rough = 0.7;
    for (int k = 0; k < 34; k++) {
      vec2 o = h2(vec2(float(k), 3.0)), d = uv - (0.14 + o * 0.72);
      float ang = h1(vec2(float(k), 9.0)) * 6.2831853, ca = cos(ang), sa = sin(ang);
      vec2 q = vec2(ca * d.x - sa * d.y, sa * d.x + ca * d.y) * vec2(13.0, 6.0);
      float leaf = 1.0 - length(vec2(q.x, q.y + q.x * q.x * 0.3));
      if (leaf > 0.0) {
        float vein = 1.0 - smoothstep(0.0, 0.08, abs(q.x));
        s.alpha = 1.0; s.albedo = lerp3(uA, uB, h1(vec2(float(k), 1.0)) + q.y * 0.15) * (0.85 + vein * 0.25);
        s.height = leaf * 0.6 + vein * 0.2; s.ao = 0.6 + leaf * 0.4;
      }
    }` },
};

const VERT = /* glsl */`
in vec3 position; in vec2 uv; out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function fragment(recipe) {
  return /* glsl */`
precision highp float; precision highp int;
in vec2 vUv;
uniform vec3 uA, uB, uC, uD; uniform vec4 uP; uniform uint uSeed; uniform float uSize, uBump;
layout(location = 0) out vec4 oAlbedo;
layout(location = 1) out vec4 oNormal;
layout(location = 2) out vec4 oArm;
${recipe.emissive ? 'layout(location = 3) out vec4 oEmissive;' : ''}
struct Surf { vec3 albedo; float alpha; float height; float rough; float ao; float metal; vec3 emissive; };
${NOISE_GLSL}
Surf surf(vec2 uv) {
  Surf s = Surf(vec3(0.5), 1.0, 0.5, 0.8, 1.0, 0.0, vec3(0));
  uv = fract(uv);
  ${recipe.glsl}
  return s;
}
void main() {
  float e = 1.0 / uSize;
  Surf s = surf(vUv), sx = surf(vUv + vec2(e, 0.0)), sy = surf(vUv + vec2(0.0, e));
  vec3 n = normalize(vec3(-(sx.height - s.height) / e * uBump, -(sy.height - s.height) / e * uBump, 1.0));
  oAlbedo = vec4(max(s.albedo, 0.0), s.alpha);
  oNormal = vec4(n * 0.5 + 0.5, 1.0);
  oArm = vec4(clamp(s.ao, 0.0, 1.0), clamp(s.rough, 0.03, 1.0), clamp(s.metal, 0.0, 1.0), 1.0);
  ${recipe.emissive ? 'oEmissive = vec4(s.emissive, 1.0);' : ''}
}`;
}

const cache = new Map();
let quad = null, cam = null;

/**
 * Bake a recipe. opts: a, b, c, d (colours), p ([4] parameters), seed, size (px, default by tier,
 * times opts.scale), bump (normal strength multiplier). Returns a cached TextureSet.
 */
export function bake(renderer, name, opts = {}) {
  const recipe = RECIPES[name];
  if (!recipe) throw new Error(`no texture recipe "${name}"`);
  const size = opts.size || Math.max(256, Math.round(quality.texSize() * (opts.scale ?? recipe.scale ?? 1)));
  const key = JSON.stringify([name, opts.a, opts.b, opts.c, opts.d, opts.p, opts.seed, size, opts.bump]);
  if (cache.has(key)) return cache.get(key);
  const count = recipe.emissive ? 4 : 3;
  const rt = new THREE.WebGLRenderTarget(size, size, {
    count, type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
  });
  const aniso = renderer.capabilities.getMaxAnisotropy();
  rt.textures.forEach((t, i) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(aniso, quality.tier >= 2 ? 16 : 8);
    t.colorSpace = i === 0 || i === 3 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.name = `${name}:${['albedo', 'normal', 'arm', 'emissive'][i]}`;
  });
  const col = (v, d) => new THREE.Color(v ?? d);
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: fragment(recipe),
    uniforms: {
      uA: { value: col(opts.a, '#808080') }, uB: { value: col(opts.b, '#606060') },
      uC: { value: col(opts.c, '#404040') }, uD: { value: col(opts.d, '#505030') },
      uP: { value: new THREE.Vector4(...(opts.p || [8, 0.01, 0.004, 0.6])) },
      uSeed: { value: (opts.seed ?? 1) >>> 0 }, uSize: { value: size },
      uBump: { value: (recipe.bump ?? 0.02) * (opts.bump ?? 1) },
    },
    depthTest: false, depthWrite: false,
  });
  if (!quad) {
    quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    quad.frustumCulled = false;
    cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }
  quad.material = mat;
  const prev = renderer.getRenderTarget(), prevAuto = renderer.autoClear;
  renderer.setRenderTarget(rt);
  renderer.autoClear = true;
  renderer.render(quad, cam);
  renderer.setRenderTarget(prev);
  renderer.autoClear = prevAuto;
  mat.dispose();
  const [map, normalMap, arm, emissiveMap] = rt.textures;
  const set = {
    name, size, map, normalMap, arm, emissiveMap: emissiveMap || null, target: rt, alpha: !!recipe.alpha,
    /** Material parameters: map, normalMap, aoMap, roughnessMap, metalnessMap (roughness/metalness multipliers 1). */
    params(extra = {}) {
      const p = { map, normalMap, aoMap: arm, roughnessMap: arm, metalnessMap: arm, roughness: 1, metalness: 1 };
      if (emissiveMap) Object.assign(p, { emissiveMap, emissive: new THREE.Color('#ffffff') });
      if (recipe.alpha) Object.assign(p, { alphaTest: 0.5, transparent: false });
      return Object.assign(p, extra);
    },
  };
  cache.set(key, set);
  return set;
}

/** A MeshStandardMaterial (or Physical with opts.physical) from a recipe. */
export function bakedMaterial(renderer, name, texOpts = {}, matOpts = {}) {
  const set = bake(renderer, name, texOpts);
  const { physical, normalScale, ...rest } = matOpts;
  const params = set.params(rest);
  if (normalScale != null) params.normalScale = new THREE.Vector2(normalScale, normalScale);
  return physical ? new THREE.MeshPhysicalMaterial(params) : new THREE.MeshStandardMaterial(params);
}

/** Forget every baked set (after a context loss, or to free memory between games). */
export function disposeBaked() {
  for (const s of cache.values()) s.target.dispose();
  cache.clear();
}
