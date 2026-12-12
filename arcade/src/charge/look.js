// The 3D look: meshes made in Blender (public/charge/models/pieces.glb) and the materials for every
// piece, tile and glow. These are ports of the Godot shaders (game/charge/shaders/*.gdshader) onto
// Three's physical materials, so the pieces keep real lighting, clearcoat and reflections.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PIECES } from './levels.js';

export const ORB_R = 0.4;
export const STONES = ['stone_a', 'stone_b', 'stone_c'];
export const TIME = { value: 0 };          // shared clock for every animated material

const meshes = new Map();

export async function loadMeshes(url) {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.traverse((o) => { if (o.isMesh) meshes.set(o.name, o.geometry); });
  meshes.set('quad', new THREE.PlaneGeometry(1, 1));
}
export const geo = (name) => meshes.get(name);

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

// A glossy candy orb: a soft inner glow that grows with its charge, a coloured rim, and the
// Nova (bright core) and Prism (rainbow swirl) looks.
export function orbMaterial(c) {
  const p = PIECES[Math.min(Math.max(c, 1), 5)];
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 0.9 });
  return patch(m, 'orb', {
    uniforms: {
      uBase: { value: col(p[1]) }, uHi: { value: col(p[0]) }, uLo: { value: col(p[2]) },
      uCharge: { value: 1 }, uGlow: { value: 0 }, uFlash: { value: 0 }, uSpecial: { value: 0 }, uFrozen: { value: 0 },
    },
    fHead: HSV,
    fNormal: `
      vec3 cbase = mix(mix(uBase, uLo, 0.18), uLo, 0.35 * (1.0 - nv));
      diffuseColor.rgb = mix(cbase, vec3(0.7, 0.85, 1.0), uFrozen * 0.35);`,
    fEmit: `
      float fres = pow(1.0 - nv, 2.5);
      float cc = clamp((uCharge - 1.0) / 2.0, 0.0, 1.0);
      vec3 e = uBase * nv * nv * (0.05 + 0.3 * cc + uGlow * 0.75) + uHi * fres * 0.3;
      if (uSpecial > 0.5 && uSpecial < 1.5) {
        e += vec3(1.0, 0.95, 0.8) * pow(nv, 6.0) * (2.2 + 0.6 * sin(uTime * 6.0));
      } else if (uSpecial > 1.5) {
        vec3 wn = inverseTransformDirection(normal, viewMatrix);
        float a = atan(wn.z, wn.x) / 6.2831853 + uTime * 0.3 + wn.y * 0.4;
        e += hsv(fract(a)) * (0.6 + 0.8 * nv);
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
  const m = new THREE.MeshPhysicalMaterial({ flatShading: true, roughness: 0.08, metalness: 0.6 * (1 - rainbow), clearcoat: 0.6, envMapIntensity: 1.2 });
  return patch(m, 'gem', {
    uniforms: { uTint: { value: col(tint) }, uRainbow: { value: rainbow }, uFlash: { value: 0 }, uGlow: { value: glow } },
    fHead: HSV,
    fNormal: `
      vec3 gw = inverseTransformDirection(normal, viewMatrix);
      vec3 rb = hsv(fract(dot(gw, vec3(0.7, 0.4, 0.5)) * 1.3 + uTime * 0.15));
      vec3 gcol = mix(uTint, rb, uRainbow);
      diffuseColor.rgb = gcol * 0.6;`,
    fEmit: 'totalEmissiveRadiance += gcol * (uGlow + 0.5 * pow(1.0 - nv, 2.0)) * 1.3 + vec3(uFlash);',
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

export function tileMaterial(c) {
  return new THREE.MeshPhysicalMaterial({ color: c, vertexColors: true, roughness: 0.55, specularIntensity: 0.35, envMapIntensity: 0.5 });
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
