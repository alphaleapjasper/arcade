// Explosions: gas simulated and path traced in Blender (tools/forge/blast.py), played back on cards that face the eye.
// The sheet holds smoke as lit by daylight, the heat of the fire, and cover, so both can be coloured here.
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraProjectionMatrix, cameraViewMatrix, cos, float, floor, fract, getViewPosition, max, mix, positionGeometry, pow, screenUV, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { picture } from './assets.js';

const LAST = 35;
/** What can be played: the file, frames across and down, half width for a half height of 1, and where the ground is in a frame (-1 foot .. 1 head). */
export const REELS = { blast: { file: 'fx/blast.webp', cols: 6, rows: 6, wide: 1, foot: 0 }, flame: { file: 'fx/flame.webp', cols: 12, rows: 3, wide: 0.4, foot: -0.96 } };

export class Blasts {
  /** @param {{fx: THREE.Scene, depth: any, camera: THREE.Camera}} stage @param {number} max how many cards can burn at once @param {'blast'|'flame'} reel */
  constructor(stage, max = 96, reel = 'blast') {
    this.reel = REELS[reel]; this.max = max; this.live = []; this.smoke = uniform(new THREE.Color(0.17, 0.135, 0.105));
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.at = {};
    for (const k of ['aPos', 'aLook']) { this.at[k] = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, this.at[k]); } g.instanceCount = 0; this.geometry = g; this.stage = stage;
  }

  async load() {
    const { file, cols, rows, wide, foot } = this.reel, sheet = await picture(file); sheet.wrapS = sheet.wrapT = THREE.ClampToEdgeWrapping; sheet.generateMipmaps = false; sheet.minFilter = THREE.LinearFilter;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide });
    const pos = attribute('aPos', 'vec4'), look = attribute('aLook', 'vec4'), quad = positionGeometry.xy, big = vec2(quad.x.mul(wide), quad.y.sub(foot)), c = cos(look.y), s = sin(look.y);        // look: frame, roll, heat, cover
    const view = cameraViewMatrix.mul(vec4(pos.xyz, 1)).add(vec4(vec2(big.x.mul(c).sub(big.y.mul(s)), big.x.mul(s).add(big.y.mul(c))).mul(pos.w), 0, 0)); m.vertexNode = cameraProjectionMatrix.mul(view);
    const q = varying(quad), v = varying(look), vz = varying(view.z), size = varying(pos.w.mul(wide)), sceneZ = getViewPosition(screenUV, this.stage.depth.sample(screenUV).r, uniform(this.stage.camera.projectionMatrixInverse)).z;
    m.colorNode = Fn(() => {
      const cell = q.mul(0.496).add(0.5), at = (f) => vec2(cell.x.add(f.mod(cols)).div(cols), float(rows - 1).sub(floor(f.div(cols))).add(cell.y).div(rows)), f0 = floor(v.x), k = fract(v.x), t = mix(texture(sheet, at(f0)).level(0), texture(sheet, at(f0.add(1).min(LAST))).level(0), k).toVar();
      const edge = smoothstep(1, 0.86, max(q.x.abs(), q.y.negate())).mul(smoothstep(1, 0.55, q.y)), deep = smoothstep(size.mul(-0.55), size.mul(0.35), vz.sub(sceneZ)), a = pow(t.a, 0.62).mul(v.w).mul(edge).mul(deep).toVar(), h = t.g.mul(t.g).mul(v.z).mul(edge).mul(smoothstep(size.mul(-0.9), 0, vz.sub(sceneZ))).toVar();
      // what glows at that heat: a dull red skin, orange through the body, near white only in the first instant
      const x = pow(h.mul(1.18), 1.7).mul(smoothstep(0.05, 0.40, t.r).mul(0.8).add(0.42)), fire = mix(mix(vec3(0.85, 0.13, 0.004), vec3(1, 0.40, 0.018), smoothstep(0.03, 0.30, x)), vec3(1, 0.76, 0.26), smoothstep(0.40, 1.0, x)).mul(x).mul(4.6);   // the lit smoke gives the fire its folds
      const soot = this.smoke.mul(t.r.mul(1.15).add(0.05)).add(vec3(0.42, 0.085, 0.012).mul(smoothstep(0, 0.10, x)).mul(0.35));
      return vec4(soot.mul(a).add(fire), a);
    })();
    this.mesh = new THREE.Mesh(this.geometry, m); this.mesh.frustumCulled = false; this.stage.fx.add(this.mesh); return this;
  }

  /** pos: where it goes off; size: half the width of the card; life: seconds; wait: seconds before it starts; heat, cover: 0..1; rise: units a second */
  add({ pos, size = 1, life = 1.3, wait = 0, heat = 1, cover = 1, rise = 0.25, roll = (Math.random() - 0.5) * 0.7 }) { if (this.live.length >= this.max) this.live.shift(); this.live.push({ x: pos[0], y: pos[1], z: pos[2], size, life, heat, cover, rise, roll, t: -wait / life }); }

  update(dt, eye) {
    const { aPos, aLook } = this.at; this.live = this.live.filter((b) => (b.t += dt / b.life) < 1); this.live.sort((a, b) => dist(b, eye) - dist(a, eye)); let n = 0;
    for (const b of this.live) { if (b.t < 0) continue; const t = b.t; b.y += b.rise * dt; aPos.array.set([b.x, b.y, b.z, b.size * (1 + t * 0.12)], n * 4); aLook.array.set([1 + t * (LAST - 1.01), b.roll, b.heat, b.cover * (1 - Math.max(0, t - 0.55) / 0.45) ** 1.3], n * 4); n++; }
    aPos.needsUpdate = aLook.needsUpdate = true; this.geometry.instanceCount = n;
  }
}
const dist = (b, e) => (b.x - e.x) ** 2 + (b.y - e.y) ** 2 + (b.z - e.z) ** 2;
