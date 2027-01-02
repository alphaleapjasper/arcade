// What makes the earlier versions (the ones phones and online play use) look photographed, for next to no download:
// real light from thumbnail-sized pictures of real places, and one patch that weathers any standard material in its
// shader: worn edges, grime in patches, dust on top, roughness that wanders, a fine relief, light that soaks through
// soft things, and the sky's rim. On tier 0 only the light and the cheap part stay.
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

/** How much of it to do. post.js sets this from the quality tier: this file is also read where there is no page (the saves' tests), so it can't ask. */
export const detail = { full: true };

const col = (h) => new THREE.Color(h);

// ------------------------------------------------------------------ light
const pictures = new Map(), ROOT = () => new URL(`${document.documentElement.dataset.root || '../'}realm/light/`, document.baseURI);
/** One of public/realm/light/ (made by tools/forge/lights.mjs): workshop, patio, kitchen, lounge, evening, rain or day. */
export function lightPicture(name) {
  if (!pictures.has(name)) pictures.set(name, new HDRLoader().loadAsync(new URL(`${name}.hdr`, ROOT()).href).then((t) => { t.mapping = THREE.EquirectangularReflectionMapping; return t; }));
  return pictures.get(name);
}
/**
 * Image-based light from a photograph, with any lamps the scene has of its own in front of it.
 * It is the same size as an environment baked from a scene, so it can take that one's place without a shader being rebuilt.
 * @param {{gain?: number, tint?: string, turn?: number, sigma?: number, panels?: {color: string, pos: number[], size: number[], power?: number}[]}} o turn in degrees
 */
export async function photoEnvironment(renderer, name, { gain = 1, tint = '#ffffff', turn = 0, sigma = 0.02, panels = [] } = {}) {
  const map = await lightPicture(name), scene = new THREE.Scene(), dome = new THREE.Mesh(new THREE.SphereGeometry(20, 48, 24).scale(-1, 1, 1), new THREE.MeshBasicMaterial({ map, color: col(tint).multiplyScalar(gain), toneMapped: false }));
  dome.rotation.y = THREE.MathUtils.degToRad(turn); scene.add(dome);
  for (const p of panels) { const m = new THREE.Mesh(new THREE.PlaneGeometry(...p.size), new THREE.MeshBasicMaterial({ color: col(p.color).multiplyScalar(p.power ?? 3), side: THREE.DoubleSide, toneMapped: false })); m.position.set(...p.pos); m.lookAt(0, 0, 0); scene.add(m); }
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(scene, sigma).texture; pm.dispose();
  scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); return env;
}

// ------------------------------------------------------------------ weather
const NOISE = /* glsl */`
  float phH(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float phN(vec3 p) { vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(phH(i), phH(i + vec3(1,0,0)), f.x), mix(phH(i + vec3(0,1,0)), phH(i + vec3(1,1,0)), f.x), f.y), mix(mix(phH(i + vec3(0,0,1)), phH(i + vec3(1,0,1)), f.x), mix(phH(i + vec3(0,1,1)), phH(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

/**
 * Weather a MeshStandardMaterial or MeshPhysicalMaterial. It keeps whatever patch the material already has.
 * @param {THREE.MeshStandardMaterial} mat
 * @param {object} o
 * @param {number} [o.scale] patches per unit of the model
 * @param {number} [o.wear] 0..1 how far rounded edges are rubbed through to `bare` @param {string} [o.bare] @param {number} [o.shine] how metallic what shows there is
 * @param {number} [o.grime] 0..1 dirt in patches and low down @param {string} [o.dirt]
 * @param {number} [o.dust] 0..1 pale dust on what faces up
 * @param {number} [o.rough] how far roughness wanders @param {number} [o.bump] relief, in units of the model @param {number} [o.grain] bumps per unit
 * @param {number} [o.soft] 0..1 light soaking through (skin, vinyl, wax, leaves)
 * @param {string} [o.lines] GLSL: how far vPhP (a point on the model) is from the nearest gap between two panels
 * @param {boolean} [o.moving] for instances that travel: the pattern stays with the model instead of following where it stands
 * @param {number} [o.rim] how much sky spills round the edges @param {string} [o.sky] its colour
 */
export function weather(mat, { scale = 2, wear = 0, bare = '#b9b4aa', shine = 0, grime = 0, dirt = '#1d1813', dust = 0, rough = 0.15, bump = 0, grain = 40, soft = 0, rim = 0, sky = '#cfdcec', lines = '', moving = false } = {}) {
  if (mat.userData.weathered) return mat;
  const { full } = detail, before = mat.onBeforeCompile, key = mat.customProgramCacheKey.bind(mat);
  const uniforms = { phA: { value: new THREE.Vector4(scale, wear, grime, dust) }, phB: { value: new THREE.Vector4(rough, bump, grain, soft) }, phC: { value: new THREE.Vector2(rim, shine) }, phBare: { value: col(bare) }, phDirt: { value: col(dirt) }, phSky: { value: col(sky) } };
  mat.userData.weathered = uniforms;
  mat.onBeforeCompile = function (sh, r) {
    before?.call(this, sh, r); Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPhP; varying float vPhUp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPhP = position;
        #ifdef USE_INSTANCING
          vPhP = position * length(instanceMatrix[0].xyz)${moving ? '' : ' + fract(instanceMatrix[3].xxz * vec3(0.731, 0.377, 0.913)) * 17.0'};
          vPhUp = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal).y;
        #else
          vPhUp = normalize(mat3(modelMatrix) * normal).y;
        #endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vPhP; varying float vPhUp;\nuniform vec4 phA, phB; uniform vec2 phC; uniform vec3 phBare, phDirt, phSky; float phWorn, phPatch, phFine;\n${NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        phPatch = phN(vPhP * phA.x) * 0.65 + phN(vPhP * phA.x * 3.7) * 0.35;
        ${full ? `phFine = phN(vPhP * phB.z) * 0.6 + phN(vPhP * phB.z * 2.3) * 0.4;
        float phEdge = length(fwidth(normalize(vNormal))) / max(length(fwidth(vViewPosition)), 1e-5);` : 'phFine = phPatch; float phEdge = 0.0;'}
        phWorn = phA.y * smoothstep(6.0, 16.0, phEdge * (0.55 + phPatch * 0.9)) * smoothstep(0.30, 0.55, phFine + phPatch * 0.25);
        diffuseColor.rgb *= 0.90 + phFine * 0.20;
        diffuseColor.rgb = mix(diffuseColor.rgb, phDirt, phA.z * smoothstep(0.48, 0.78, phPatch + phFine * 0.14));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.39, 0.34), phA.w * smoothstep(0.35, 0.95, vPhUp) * smoothstep(0.28, 0.75, phPatch) * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, phBare * (0.75 + phFine * 0.5), phWorn);
        ${lines ? 'float phLine = abs(' + lines + '), phWide = max(fwidth(phLine), 1e-5), phGap = clamp((0.005 + phWide * 0.5 - phLine) / phWide, 0.0, 1.0) * smoothstep(0.05, 0.012, phWide); diffuseColor.rgb *= 1.0 - phGap * 0.92;' : ''}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (phPatch - 0.5) * phB.x * 2.0 + phA.z * 0.25 * smoothstep(0.48, 0.78, phPatch) - phWorn * 0.12, 0.04, 1.0);' + (lines ? ' roughnessFactor = mix(roughnessFactor, 0.9, phGap);' : ''))
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, phC.y, phWorn);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${full ? `if (phB.y > 0.0) {                                       // relief from the height alone, by screen slopes
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), a = cross(sy, normal), b = cross(normal, sx); float det = dot(sx, a), h = phFine - phWorn * 0.8;
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(h) * a + dFdy(h) * b) * phB.y);
        }` : ''}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float phEdgeOn = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
        #if NUM_DIR_LIGHTS > 0
          if (phB.w > 0.0) {                                                     // sun that comes out on the other side, and creeps past the edge of the shade
            vec3 sunV = directionalLights[0].direction; float face = dot(normal, sunV);
            float through = pow(saturate(dot(normalize(vViewPosition), -normalize(sunV + normal * 0.4))), 3.0), creep = saturate((face + 0.45) / 1.45) - saturate(face);
            reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * (through + max(creep, 0.0) * 0.6) * phB.w * RECIPROCAL_PI;
          }
        #endif
        reflectedLight.indirectSpecular += phSky * pow(phEdgeOn, 3.5) * phC.x * smoothstep(-0.6, 0.2, vPhUp) * smoothstep(0.98, 0.7, vPhUp);`);
  };
  mat.customProgramCacheKey = () => `${key()}|weather${full ? 1 : 0}${moving ? 'm' : ''}${lines}`; mat.needsUpdate = true; return mat;
}
