// The 3D look: the meshes (built in code, meshes.js) and the materials for every piece, tile and
// glow, on Three's physical materials so the pieces keep real lighting, clearcoat and reflections.
import * as THREE from 'three';
import { PIECES } from './levels.js';
import { buildMeshes } from './meshes.js';

export const ORB_R = 0.4;
export const STONES = ['stone_a', 'stone_b', 'stone_c'];
export const TIME = { value: 0 };          // shared clock for every animated material

let meshes = null;

export async function loadMeshes() { meshes = buildMeshes(); }
export const geo = (name) => (meshes || (meshes = buildMeshes())).get(name);

export const col = (hex) => new THREE.Color(hex);
// Lighten / darken the way Godot's Color.lightened / darkened do: in sRGB, not linear.
const WHITE = new THREE.Color(1, 1, 1), BLACK = new THREE.Color(0, 0, 0);
export const lighten = (c, k) => c.clone().convertLinearToSRGB().lerp(WHITE, k).convertSRGBToLinear();
export const darken = (c, k) => c.clone().convertLinearToSRGB().lerp(BLACK, k).convertSRGBToLinear();

const HSV = 'vec3 hsv(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }\n';
const NOISE = `
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), u.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), u.x), u.y),
    mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), u.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), u.x), u.y), u.z);
}
float fbm3(vec3 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise3(p); p *= 2.07; a *= 0.5; } return v; }
`;

/**
 * Splice GLSL into a built-in material. parts: uniforms (object of {value}), vHead/vBody (after
 * begin_vertex), fHead, fNormal (after the normal is known: sets diffuseColor), fEmit (adds to
 * totalEmissiveRadiance), fAlpha (just before the final colour is written).
 */
function patch(mat, key, parts) {
  mat.userData.u = parts.uniforms;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, parts.uniforms, { uTime: TIME });
    const decl = Object.keys(parts.uniforms).map((k) => {
      const v = parts.uniforms[k].value;
      return `uniform ${v && v.isColor ? 'vec3' : 'float'} ${k};`;
    }).join('\n') + '\nuniform float uTime;\n';
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${decl}${parts.vHead || ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${parts.vBody || ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${decl}${parts.fHead || ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\nfloat nv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);\n${parts.fNormal || ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${parts.fEmit || ''}`)
      .replace('#include <opaque_fragment>', `${parts.fAlpha || ''}\n#include <opaque_fragment>`);
  };
  return mat;
}

// Shared gem shading: each flat facet gets its own brightness and a twinkle phase (hashed from its
// normal), and light seen through the gem is the environment refracted through the facet.
const FACETS = `
float facetHash(vec3 n) { return fract(sin(dot(floor(n * 23.0 + 0.5), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
vec3 innerLight(vec3 n, vec3 v) {
#ifdef ENVMAP_TYPE_CUBE_UV
  vec3 rv = refract(-v, n, 0.55);
  if (dot(rv, rv) < 1e-4) rv = reflect(-v, n);
  return textureCubeUV(envMap, inverseTransformDirection(rv, viewMatrix), 0.12).rgb;
#else
  return vec3(0.5);
#endif
}
`;

// A cut gem (shape per colour): saturated body, refracted inner light, twinkling facets, a glow
// that grows with its charge, and the Nova (bright core) look.
export function orbMaterial(c) {
  const p = PIECES[Math.min(Math.max(c, 1), 5)];
  const m = new THREE.MeshPhysicalMaterial({
    roughness: 0.05, ior: 2.0, specularIntensity: 1, iridescence: 0.35, iridescenceIOR: 1.5, envMapIntensity: 1.25,
  });
  return patch(m, 'orb', {
    uniforms: {
      uBase: { value: col(p[1]) }, uHi: { value: col(p[0]) }, uLo: { value: col(p[2]) },
      uCharge: { value: 1 }, uGlow: { value: 0 }, uFlash: { value: 0 }, uSpecial: { value: 0 }, uFrozen: { value: 0 },
    },
    fHead: HSV + FACETS,
    fNormal: `
      vec3 gwn = inverseTransformDirection(normal, viewMatrix);
      float fh = facetHash(gwn);
      vec3 cbase = mix(uLo, uBase, 0.45 + 0.55 * fh);
      diffuseColor.rgb = mix(cbase * 0.55, vec3(0.7, 0.85, 1.0), uFrozen * 0.35);`,
    fEmit: `
      vec3 vdir = normalize(vViewPosition);
      vec3 inner = innerLight(normal, vdir);
      float il = dot(inner, vec3(0.3, 0.5, 0.2));
      float fres = pow(1.0 - nv, 3.0);
      float cc = clamp((uCharge - 1.0) / 2.0, 0.0, 1.0);
      vec3 e = uBase * (0.12 + il * 0.55) * (0.6 + 0.8 * fh) + uHi * pow(il, 3.0) * 0.6;
      e += uBase * (0.25 * cc + uGlow * 0.8) * (0.5 + nv);
      e += uHi * fres * 0.25;
      float tw = pow(0.5 + 0.5 * sin(uTime * (1.3 + fh * 1.7) + fh * 60.0), 40.0) * step(0.55, fract(fh * 7.13));
      e += vec3(1.0, 0.97, 0.9) * tw * 2.4 * nv;
      if (uSpecial > 0.5 && uSpecial < 1.5) {
        e += vec3(1.0, 0.92, 0.7) * pow(nv, 4.0) * (2.0 + 0.6 * sin(uTime * 6.0));
      }
      totalEmissiveRadiance += e * (1.0 - uFrozen * 0.6) + vec3(uFlash);`,
  });
}

// Stones: rocky colour from noise and the baked ambient occlusion (vertex colour), cracks that
// appear as the stone takes hits, and gold veins in the thick three-hit stones.
export function stoneMaterial(seed, thick) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: thick ? 0.45 : 0.75, envMapIntensity: 0.6 });
  return patch(m, 'stone', {
    uniforms: { uHp: { value: 2 }, uThick: { value: thick ? 1 : 0 }, uFlash: { value: 0 }, uSeed: { value: seed } },
    vHead: 'varying vec3 vOp;\n', vBody: 'vOp = position;',
    fHead: 'varying vec3 vOp;\n' + NOISE,
    fNormal: `
      vec3 sp = vOp * 6.0 + uSeed;
      float gn = fbm3(sp);
      float ao = vColor.r;
      vec3 dk = mix(vec3(0.34, 0.31, 0.44), vec3(0.13, 0.11, 0.2), uThick);
      vec3 lt = mix(vec3(0.82, 0.79, 0.9), vec3(0.42, 0.38, 0.55), uThick);
      vec3 sc = mix(dk, lt, smoothstep(0.25, 0.75, gn)) * mix(0.35, 1.0, ao);
      float full = mix(2.0, 3.0, uThick);
      float dmg = clamp((full - uHp) / (full - 0.5), 0.0, 1.0);
      float ridge = 1.0 - abs(fbm3(vOp * 3.2 + uSeed * 1.7) * 2.0 - 1.0);
      float crack = smoothstep(1.0 - 0.035 * dmg * 1.6, 1.0, ridge) * step(0.01, dmg);
      diffuseColor.rgb = mix(sc, vec3(0.05, 0.03, 0.1), crack);`,
    fEmit: `
      float vein = smoothstep(0.965, 1.0, 1.0 - abs(fbm3(vOp * 2.5 + 11.0) * 2.0 - 1.0)) * uThick;
      totalEmissiveRadiance += vec3(1.0, 0.72, 0.25) * vein * 2.2 + vec3(1.0, 0.5, 0.3) * crack * dmg * 0.9 + vec3(uFlash);`,
  });
}

// Smog: a lumpy purple cloud that slowly breathes and swirls.
export function smogMaterial(seed) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, transparent: true, opacity: 0.94, envMapIntensity: 0.3 });
  return patch(m, 'smog', {
    uniforms: { uFlash: { value: 0 }, uSeed: { value: seed } },
    vHead: 'varying vec3 vOp;\n',
    vBody: `
      vOp = position;
      float st = uTime * 1.3 + uSeed;
      transformed += objectNormal * (sin(position.x * 9.0 + st) * sin(position.z * 8.0 + st * 0.7) * 0.025 + sin(st * 0.8) * 0.01);`,
    fHead: 'varying vec3 vOp;\n',
    fNormal: `
      float swirl = 0.5 + 0.5 * sin(vOp.x * 14.0 + vOp.y * 9.0 + uTime * 0.9 + uSeed);
      diffuseColor.rgb = mix(vec3(0.33, 0.18, 0.45), vec3(0.72, 0.55, 0.88), swirl * 0.6 + vColor.r * 0.4);`,
    fEmit: 'totalEmissiveRadiance += vec3(0.6, 0.35, 0.85) * pow(1.0 - nv, 2.0) * 0.8 + vec3(uFlash);',
  });
}

// Faceted gems (the Prism and the spark): hard facets, sharp highlights, colour that shifts with the view.
export function gemMaterial(tint, rainbow, glow) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.04, ior: 2.2, metalness: 0.3 * (1 - rainbow), iridescence: 0.5, envMapIntensity: 1.4 });
  return patch(m, 'gem', {
    uniforms: { uTint: { value: col(tint) }, uRainbow: { value: rainbow }, uFlash: { value: 0 }, uGlow: { value: glow } },
    fHead: HSV + FACETS,
    fNormal: `
      vec3 gw = inverseTransformDirection(normal, viewMatrix);
      float fh = facetHash(gw);
      vec3 rb = hsv(fract(dot(gw, vec3(0.7, 0.4, 0.5)) * 1.3 + uTime * 0.15 + fh * 0.2));
      vec3 gcol = mix(uTint, rb, uRainbow);
      diffuseColor.rgb = gcol * (0.35 + 0.3 * fh);`,
    fEmit: `
      vec3 inner = innerLight(normal, normalize(vViewPosition));
      float tw = pow(0.5 + 0.5 * sin(uTime * (1.5 + fh * 2.0) + fh * 60.0), 30.0) * step(0.5, fract(fh * 7.13));
      totalEmissiveRadiance += gcol * (uGlow + 0.4 * pow(1.0 - nv, 2.0) + dot(inner, vec3(0.33)) * 0.8) * (0.7 + 0.6 * fh) * 1.2 + vec3(tw * 2.5 * nv) + vec3(uFlash);`,
  });
}

// Ice around a frozen orb: clear in the middle, frosty and bright at the edges.
export function iceMaterial(thick) {
  const m = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.78, 0.92, 1), roughness: thick ? 0.25 : 0.06, clearcoat: 1, transparent: true, envMapIntensity: 1.4 });
  return patch(m, 'ice', {
    uniforms: { uThick: { value: thick ? 1 : 0 }, uFlash: { value: 0 } },
    fEmit: `
      float edge = pow(1.0 - nv, 2.0);
      totalEmissiveRadiance += vec3(0.55, 0.8, 1.0) * edge * (0.6 + 0.4 * uThick) + vec3(uFlash);`,
    fAlpha: 'diffuseColor.a = clamp(0.22 + 0.18 * uThick + edge * 0.7, 0.0, 0.95);',
  });
}

// A soft, mostly additive glow that always faces the camera.
const haloShader = {
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float s = length(modelMatrix[0].xyz);
      mv.xy += position.xy * s;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform vec3 uTint; uniform float uStrength;
    varying vec2 vUv;
    void main() {
      float d = length(vUv - 0.5) * 2.0;
      float a = exp(-d * d * 4.0) * (1.0 - smoothstep(0.8, 1.0, d));
      gl_FragColor = vec4(uTint * a * uStrength * 1.4, a * uStrength * 0.3);
    }`,
};
export function haloMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTint: { value: new THREE.Color(1, 1, 1) }, uStrength: { value: 0 } },
    vertexShader: haloShader.vertexShader, fragmentShader: haloShader.fragmentShader,
    transparent: true, depthWrite: false, blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide,
  });
}

const shared = new Map();
export function sharedMat(key) {
  if (shared.has(key)) return shared.get(key);
  let m;
  switch (key) {
    case 'glyph': m = new THREE.MeshStandardMaterial({ color: col('#fff6ea'), roughness: 0.25, emissive: col('#fff2dc'), emissiveIntensity: 0.4 }); break;
    case 'pip_off': m = new THREE.MeshStandardMaterial({ color: col('#1b0d33'), roughness: 0.2, metalness: 0.2 }); break;
    case 'pip_on': m = new THREE.MeshStandardMaterial({ color: col('#fff7d6'), emissive: col('#ffe9a8'), emissiveIntensity: 3.2 }); break;
    case 'nova': m = new THREE.MeshBasicMaterial({ color: col('#fff3c4').multiplyScalar(3) }); break;
    default: throw new Error(key);
  }
  shared.set(key, m);
  return m;
}

// Board tiles: a soft lit centre, a bevelled inset line round each tile with a faint glowing
// inlay in the zone's colour, and a fine brushed grain.
export function tileMaterial(c, band, ox = 0, oz = 0) {
  const m = new THREE.MeshPhysicalMaterial({ color: c, vertexColors: true, roughness: 0.42, specularIntensity: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 0.6 });
  return patch(m, 'tile', {
    uniforms: { uBand: { value: col(band || '#ffffff') }, uOx: { value: ox }, uOz: { value: oz } },
    vHead: 'varying vec3 vWp;\n', vBody: 'vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    fHead: 'varying vec3 vWp;\n' + NOISE,
    fNormal: `
      vec2 tf = fract(vec2(vWp.x - uOx, vWp.z - uOz) + 0.5) - 0.5;
      float top = smoothstep(0.6, 0.9, inverseTransformDirection(normal, viewMatrix).y);
      float sq = max(abs(tf.x), abs(tf.y));
      float line = smoothstep(0.012, 0.0, abs(sq - 0.36)) * top;
      float grain = noise3(vec3(vWp.x * 3.0, vWp.z * 160.0, 0.0)) * 0.08 + noise3(vWp * 40.0) * 0.06;
      diffuseColor.rgb *= (0.86 + 0.26 * (1.0 - smoothstep(0.0, 0.48, sq)) * top + grain) * (1.0 - line * 0.35);`,
    fEmit: 'totalEmissiveRadiance += uBand * line * (0.22 + 0.08 * sin(uTime * 1.5 + vWp.x * 0.7 + vWp.z * 0.5));',
  });
}

// The rail round the board: polished metal with a lit strip running along its groove (vertex
// colour above 1 marks the groove; below 1 it is baked shade).
export function frameMaterial(c, band) {
  const m = new THREE.MeshPhysicalMaterial({ color: c, vertexColors: true, metalness: 0.75, roughness: 0.24, clearcoat: 0.8, clearcoatRoughness: 0.1, envMapIntensity: 1.2 });
  return patch(m, 'frame', {
    uniforms: { uBand: { value: col(band || '#ffffff') } },
    vHead: 'varying vec3 vWp;\n', vBody: 'vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    fHead: 'varying vec3 vWp;\n',
    fNormal: `
      float gl = clamp(vColor.r - 1.0, 0.0, 1.0);
      diffuseColor.rgb = diffuseColor.rgb / max(vColor.r, 1.0) * mix(1.0, 0.2, gl);`,
    fEmit: 'totalEmissiveRadiance += uBand * gl * (2.4 + 0.8 * sin(uTime * 2.0 - (vWp.x + vWp.z) * 0.8));',
  });
}

// The light the pieces reflect: a sky tinted by the zone's colours (as the Godot build's
// procedural sky was), plus two soft panels so glossy orbs keep crisp highlights.
const envCache = new Map();
export function zoneEnvironment(renderer, tileHex, bandHex) {
  const key = tileHex + bandHex;
  if (envCache.has(key)) return envCache.get(key);
  const tile = col(tileHex), band = col(bandHex);
  const scene = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { top: { value: lighten(tile, 0.25) }, hor: { value: lighten(tile, 0.45) }, bot: { value: darken(tile, 0.4) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top, hor, bot; varying vec3 vP;
      void main(){ float y = normalize(vP).y; vec3 c = y > 0.0 ? mix(hor, top, pow(y, 0.6)) : mix(hor, bot, pow(-y, 0.5)); gl_FragColor = vec4(c * 1.6, 1.0); }`,
  }));
  scene.add(sky);
  const panel = (color, k, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.copy(pos);
    m.lookAt(0, 0, 0);
    scene.add(m);
    return m;
  };
  panel(col('#fff1e0'), 6, new THREE.Vector3(-4, 7, 4)).scale.set(5, 3, 1);
  panel(band.clone().lerp(new THREE.Color(1, 1, 1), 0.3), 3, new THREE.Vector3(5, 3, -6)).scale.set(6, 2, 1);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(scene, 0.02).texture;
  pmrem.dispose();
  scene.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  envCache.set(key, tex);
  return tex;
}

/** Pictures of the five gems (data URLs), rendered once with the game's own meshes and materials. */
export function renderGemIcons(renderer, env, size = 160) {
  const scene = new THREE.Scene();
  scene.environment = env;
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 10);
  cam.position.set(0, 1.55, 0.9);
  cam.lookAt(0, 0, 0);
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(-1, 3, 2);
  scene.add(key, new THREE.HemisphereLight(0xffffff, 0x333344, 0.6));
  const rt = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  const px = new Uint8Array(size * size * 4);
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(size, size);
  const prev = { target: renderer.getRenderTarget(), color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
  const out = [null];
  for (let c = 1; c <= 5; c++) {
    const mat = orbMaterial(c);
    mat.userData.u.uGlow.value = 0.25;
    const mesh = new THREE.Mesh(geo('gem' + c), mat);
    mesh.rotation.x = 0.35;
    mesh.scale.setScalar(1.12);
    scene.add(mesh);
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
    for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
    ctx.putImageData(img, 0, 0);
    out.push(cv.toDataURL('image/png'));
    scene.remove(mesh);
    mat.dispose();
  }
  renderer.setRenderTarget(prev.target);
  renderer.setClearColor(prev.color, prev.alpha);
  rt.dispose();
  return out;
}
