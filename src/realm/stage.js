// The realm's camera and film: a WebGPU renderer (WebGL 2 where there is none) and one picture pipeline.
//   scene -> bounce light, occlusion, contact shadows and rim -> mist and sun shafts -> effects -> temporal AA
//         -> depth of field -> motion blur -> glare -> ACES film curve, grade, vignette, grain
// Tier 2 runs all of it, tier 1 drops the bounce light's detail, blur and half the shaft steps, and tier 0
// keeps only mist, glare and the grade.
import * as THREE from 'three/webgpu';
import {
  Fn, Loop, convertToTexture, diffuseColor, exp, float, getViewPosition, interleavedGradientNoise, int, luminance, max, mix,
  mrt, mx_noise_float, normalView, output, packNormalToRGB, pass, metalness, roughness, pow, renderOutput, sample, screenCoordinate, screenUV, smoothstep, time, uniform,
  unpackRGBToNormal, vec3, vec4, velocity,
} from 'three/tsl';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { motionBlur } from 'three/addons/tsl/display/MotionBlur.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js';
import { showStopped } from '../shared/loaderror.js';
import { aces, contactShadows, grain, rim, setKey, shaded } from './lens.js';
import { plainShadows, showAll, warm } from './warm.js';

const PIXEL_CAP = [1.0, 1.0, 1.25];          // drawing-buffer pixels per CSS pixel; temporal AA hides the rest
const SHADOW_SIZE = [1024, 2048, 4096];

/** The mood of a place. Colours are linear light. */
export const MOODS = {
  // the gardens: `box` is the half-size of the shadowed area, `high` how far the sun's camera stands off
  golden: { sunDir: [-0.62, 0.50, -0.42], sun: '#ffc27c', sunPower: 8.4, sky: 0.72, exposure: 1.04, mistNear: '#c4ab86', mistSun: '#ffd08a', mist: 0.0030, mistFall: 0.2, mistFloor: 0, shaft: 0.2, haze: 0.0011 },
  morning: { sunDir: [0.58, 0.60, -0.40], sun: '#fff0d2', sunPower: 6.6, sky: 0.78, exposure: 0.98, mistNear: '#a9bcc2', mistSun: '#fff0cf', mist: 0.0052, mistFall: 0.22, mistFloor: 0, shaft: 0.15, haze: 0.0014 },
  desert: { sunDir: [-0.55, 0.62, -0.38], sun: '#ffdca6', sunPower: 8.6, sky: 0.62, exposure: 0.92, mistNear: '#b79b78', mistSun: '#ffdca8', mist: 0.0028, mistFall: 0.12, mistFloor: 0, shaft: 0.08, haze: 0.0026 },
  // Skyline Rush: a huge low sun down the road; the zone colours are laid over this
  neon: { sunDir: [0.20, 0.150, 1], sun: '#ff7a48', sunPower: 1.5, sky: 1, exposure: 1.12, mistNear: '#3a1a52', mistSun: '#ff5c6c', mist: 0.0016, mistFall: 0.045, mistFloor: -30, shaft: 0.07, haze: 0.0011, clear: 0.05 },
  // Pulse: night over a wet stage, the sun straight ahead
  night: { sunDir: [0, 0.165, -1], sun: '#ff7a48', sunPower: 0.7, sky: 0.9, exposure: 1.12, mistNear: '#2a1040', mistSun: '#ff5c9c', mist: 0.0010, mistFall: 0.12, mistFloor: -2, shaft: 0.05, haze: 0.0011, clear: 0.04 },
  // Fuse: a night arena under a cold moon, lit mostly from below
  arena: { sunDir: [-0.42, 0.86, 0.38], sun: '#c0a2ff', sunPower: 2.0, sky: 0.9, exposure: 1.2, mistNear: '#25085a', mistSun: '#a0268c', mist: 0.0022, mistFall: 0.34, mistFloor: 0, shaft: 0.08, haze: 0.0016, clear: 0.05 },
  // Pulse's stadium: the glare of the main stage, straight ahead, through haze
  stadium: { sunDir: [0, 0.36, -1], sun: '#ff8adf', sunPower: 0.22, rim: 0.3, sky: 0.95, exposure: 1.3, mistNear: '#2a1040', mistSun: '#ff5c9c', mist: 0.0020, mistFall: 0.055, mistFloor: -1.3, shaft: 0, haze: 0.0008, clear: 0.12 },
  // Fuse's rooms, at the size of a toy: the strongest light in each photograph, from the left and a little behind
  workshop: { sunDir: [-0.70, 0.64, -0.30], sun: '#ffd9a2', sunPower: 4.6, sky: 0.11, exposure: 1.06, mistNear: '#6e5a40', mistSun: '#ffd9a0', mist: 0.0016, mistFall: 0.08, mistFloor: 0, shaft: 0.16, haze: 0.0010, clear: 0.2 },
  patio: { sunDir: [-0.70, 0.60, -0.36], sun: '#ffe6bc', sunPower: 7.0, sky: 0.62, exposure: 0.92, mistNear: '#8fa2b0', mistSun: '#ffe8c0', mist: 0.0008, mistFall: 0.08, mistFloor: 0, shaft: 0.06, haze: 0.0008, clear: 0.2 },
  kitchen: { sunDir: [-0.66, 0.66, -0.34], sun: '#fff1de', sunPower: 4.0, sky: 0.62, exposure: 0.96, mistNear: '#a5a8ac', mistSun: '#fff0dc', mist: 0.0008, mistFall: 0.08, mistFloor: 0, shaft: 0.08, haze: 0.0006, clear: 0.2 },
  lounge: { sunDir: [-0.72, 0.60, -0.32], sun: '#ffd8a4', sunPower: 5.2, sky: 0.80, exposure: 0.98, mistNear: '#a3978a', mistSun: '#ffe0b0', mist: 0.0010, mistFall: 0.08, mistFloor: 0, shaft: 0.14, haze: 0.0008, clear: 0.2 },
  // Glowguard's groves: little light, most of it in shafts. Sun directions match the path-traced trees round them.
  deepwood: { sunDir: [-0.238, 0.719, -0.653], sun: '#ffe2ad', sunPower: 15, sky: 0.27, exposure: 1.0, mistNear: '#5f7470', mistSun: '#ffe9b8', mist: 0.0130, mistFall: 0.16, mistFloor: 0, shaft: 1.5, haze: 0.0052, clear: 0.9 },
  storm: { sunDir: [-0.35, 0.80, 0.48], sun: '#a9c4e6', sunPower: 2.6, sky: 0.26, exposure: 1.05, mistNear: '#4a5d74', mistSun: '#9fb8d8', mist: 0.0120, mistFall: 0.16, mistFloor: 0, shaft: 0.30, haze: 0.0052, clear: 0.95 },
  gold: { sunDir: [0.347, 0.719, -0.602], sun: '#ffc878', sunPower: 12, sky: 0.24, exposure: 0.98, mistNear: '#8d6f4c', mistSun: '#ffcf86', mist: 0.0060, mistFall: 0.20, mistFloor: 0, shaft: 0.42, haze: 0.0032, clear: 0.9 },
  cinder: { sunDir: [-0.169, 0.30, -0.94], sun: '#ffa060', sunPower: 10, sky: 0.24, exposure: 1.02, mistNear: '#55423f', mistSun: '#ffa66a', mist: 0.0090, mistFall: 0.16, mistFloor: 0, shaft: 0.40, haze: 0.0046, clear: 0.95 },
  autumn: { sunDir: [0.66, 0.34, -0.50], sun: '#ff9f58', sunPower: 7.8, sky: 0.46, exposure: 1.0, mistNear: '#6a5560', mistSun: '#ffa868', mist: 0.0060, mistFall: 0.15, mistFloor: 0, shaft: 0.18, haze: 0.0030 },
  dusk: {
    sunDir: [0.42, 0.27, 0.86], sun: '#ffb070', sunPower: 7.5, sky: 0.42, exposure: 0.86,
    mistNear: '#3b4a63', mistSun: '#ff9f62', mist: 0.0072, mistFall: 0.115, mistFloor: -5, shaft: 0.10,
  },
};

export class Stage {
  constructor(canvas, { tier = 2, fov = 46 } = {}) {
    this.tier = tier;
    this.renderer = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance', trackTimestamp: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.scene = new THREE.Scene();
    this.fx = new THREE.Scene();             // sparks, smoke and glows, drawn over the misted scene
    this.camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 900);
    this.focus = uniform(6); this.blur = uniform(0); this.smear = uniform(tier >= 1 ? 0.16 : 0);
    this.exposure = uniform(1); this.fade = uniform(0); this.hurt = uniform(0); this.cold = uniform(0);
    this.look = { sunDir: uniform(new THREE.Vector3(0, 1, 0)), near: uniform(new THREE.Color()), glow: uniform(new THREE.Color()), mist: uniform(0.01), fall: uniform(0.1), floor: uniform(0), shaft: uniform(0.5), haze: uniform(0.0024), clear: uniform(1), rim: uniform(0.2) };
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sun.castShadow = true;
    const s = this.sun.shadow, size = SHADOW_SIZE[tier];
    s.mapSize.set(size, size);
    Object.assign(s.camera, { left: -38, right: 38, top: 34, bottom: -26, near: 1, far: 190 });
    s.camera.layers.enable(5);                // shapes on layer 5 cast shadows and are never seen
    s.bias = -0.0004; s.normalBias = 0.045; s.radius = tier >= 2 ? 2.4 : 1.6;
    this.scene.add(this.sun, this.sun.target);
  }

  async init() {
    await this.renderer.init(); plainShadows(this.renderer);
    const stopped = this.renderer.onDeviceLost; this.renderer.onDeviceLost = (info) => { stopped.call(this.renderer, info); showStopped(); };
    this.webgpu = this.renderer.backend.isWebGPUBackend === true;
    return this;
  }

  /** Light the place: sun, sky and mist. `sky` is an equirectangular HDR with its sun at `skySun` degrees. */
  setMood(name, sky, skySun = 38) {
    const m = MOODS[name], L = this.look;
    const d = new THREE.Vector3(...m.sunDir).normalize();
    this.sunDir = d;
    L.sunDir.value.copy(d); L.near.value.set(m.mistNear); L.glow.value.set(m.mistSun);
    L.mist.value = m.mist; L.fall.value = m.mistFall; L.floor.value = m.mistFloor; L.shaft.value = m.shaft; L.haze.value = m.haze ?? 0.0024; L.clear.value = m.clear ?? 1; L.rim.value = m.rim ?? Math.min(0.5, m.sunPower * 0.05);
    this.sun.color.set(m.sun); this.sun.intensity = m.sunPower; setKey(d, this.sun.color, m.sunPower);
    this.exposure.value = this.base = m.exposure;
    this.scene.environment = this.scene.background = sky;
    this.scene.environmentIntensity = m.sky; this.scene.backgroundIntensity = m.sky * 0.9;
    // turn the sky so its bright spot sits behind our sun
    const turn = Math.atan2(d.x, d.z) - THREE.MathUtils.degToRad(90 - skySun);
    this.scene.environmentRotation.y = this.scene.backgroundRotation.y = turn;
    this.followSun(new THREE.Vector3());
  }

  /** Keep the sharp part of the shadow map around a point, moving in whole texels so edges don't swim. */
  followSun(p) {
    const cam = this.sun.shadow.camera, texel = (cam.right - cam.left) / this.sun.shadow.mapSize.x * 8;
    const x = Math.round(p.x / texel) * texel, z = Math.round(p.z / texel) * texel;
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x, 0, z).addScaledVector(this.sunDir, 95);
    this.sun.target.updateMatrixWorld(); this.sun.updateMatrixWorld();
  }

  /**
   * mirror: trace reflections on wet and polished surfaces ({far, thick, power}).
   * glow: how lights bloom ([strength, spread, threshold]); bounce: how strongly surfaces light each other; colour: saturation; shafts: sun rays through the mist
   * clean: for hard light on close things: bounce light from more directions over a shorter reach ({reach}), smoothed along each surface
   * contact: small shadows where things touch ({reach, thick, power}, see lens.js), or null
   */
  build({ mirror = null, glow = [0.16, 0.7, 2.6], bounce = 14, colour = 1.12, shafts = true, clean = null, lensBlur = true, contact = {} } = {}) {
    const { scene, camera, tier } = this, L = this.look;
    const rich = tier >= 1 && this.webgpu;
    const scenePass = pass(scene, camera);
    if (rich) {
      const wet = mirror && tier >= 2;
      // roughness and metalness ride in spare alpha channels: a buffer of their own would pass the 32 bytes
      // a pixel that every WebGPU device is sure to allow
      scenePass.setMRT(mrt({ output, diffuse: wet ? vec4(diffuseColor.rgb, metalness) : diffuseColor, normal: wet ? vec4(packNormalToRGB(normalView), roughness) : packNormalToRGB(normalView), velocity }));
      scenePass.getTexture('diffuse').type = THREE.UnsignedByteType;
      scenePass.getTexture('normal').type = THREE.UnsignedByteType;
    }
    this.scenePass = scenePass;
    const beauty = scenePass.getTextureNode('output'), depth = scenePass.getTextureNode('depth');
    this.depth = depth;
    let lit = beauty.rgb;
    if (rich) {
      const packed = scenePass.getTextureNode('normal'), normal = sample((at) => unpackRGBToNormal(packed.sample(at)));
      const gi = this.gi = ssgi(beauty, depth, normal, camera);
      gi.sliceCount.value = 1; gi.stepCount.value = tier >= 2 ? 10 : 6;
      gi.radius.value = 9; gi.giIntensity.value = bounce; gi.aoIntensity.value = 1.35; gi.thickness.value = 0.9; gi.expFactor.value = 1.7;
      if (clean) { gi.sliceCount.value = tier >= 2 ? 2 : 1; gi.stepCount.value = 8; gi.radius.value = clean.reach; }
      const soft = clean ? denoise(gi.getGINode(), depth, normal, camera) : null; if (soft) { soft.radius.value = 7; soft.lumaPhi.value = 8; soft.depthPhi.value = 0.6; }
      const albedo = scenePass.getTextureNode('diffuse').rgb; this.contact = contact && contactShadows(depth, camera, L.sunDir, { steps: tier >= 2 ? 10 : 6, ...contact });
      const direct = beauty.rgb.mul(gi.getAONode()).toVar(), d = depth.sample(screenUV).r;
      lit = (this.contact ? shaded(direct, this.contact) : direct).add(albedo.mul((soft || gi.getGINode()).rgb));
      lit = lit.add(rim({ n: normal.sample(screenUV), v: getViewPosition(screenUV, d, uniform(camera.projectionMatrixInverse)).normalize().negate(), colour: L.glow.mul(L.rim).mul(albedo.mul(0.8).add(0.06)), sunDir: L.sunDir, toWorld: uniform(camera.matrixWorld), d }).mul(gi.getAONode()));
      if (mirror && tier >= 2) {
        const rough = packed.a, m = this.mirror = ssr(beauty, depth, normal, { metalnessNode: scenePass.getTextureNode('diffuse').a, roughnessNode: rough, reflectNonMetals: true, camera });
        m.maxDistance.value = mirror.far ?? 40; m.thickness.value = mirror.thick ?? 0.35; m.quality.value = 0.4; m.resolutionScale = 0.5; m.screenEdgeFade.value = 0.25;
        // water is a poor mirror from above and a good one along the road
        const n = normal.sample(screenUV), toward = getViewPosition(screenUV, depth.sample(screenUV).r, uniform(camera.projectionMatrixInverse)).normalize().negate(), grazing = pow(float(1).sub(n.dot(toward).clamp(0, 1)), 4).mul(0.9).add(0.06), smoothness = smoothstep(0.42, 0.08, rough).mul(rough.greaterThan(0.02).select(1, 0));   // unlit things leave 0 there
        lit = lit.add(m.getTextureNode().rgb.mul(grazing).mul(smoothness).mul(mirror.power ?? 1.4));
      }
    }

    // mist: thicker near the valley floor, drifting in banks, gold toward the sun
    const invProj = uniform(camera.projectionMatrixInverse), toWorld = uniform(camera.matrixWorld), eye = uniform(camera.position);
    const rays = tier >= 1 && shafts ? (this.rays = godrays(depth, camera, this.sun)) : null;
    if (rays) { rays.raymarchSteps.value = tier >= 2 ? 40 : 24; rays.density.value = 0.9; rays.maxDensity.value = 1; rays.distanceAttenuation.value = 1.2; rays.resolutionScale = 0.5; }
    const beam = rays ? rays.getTextureNode() : null;
    const misted = Fn(() => {
      const d = depth.sample(screenUV).r;
      const world = toWorld.mul(vec4(getViewPosition(screenUV, d, invProj), 1)).xyz;
      const ray = world.sub(eye).toVar(), dist = ray.length().min(620).toVar(), dir = ray.normalize().toVar();
      const steps = tier >= 1 ? 7 : 3, jitter = interleavedGradientNoise(screenCoordinate.xy.add(time.mul(60).floor().mod(64).mul(5.588)));
      const thick = float(0).toVar();
      Loop({ start: int(0), end: int(steps), type: 'int' }, ({ i }) => {
        const f = float(i).add(jitter).div(steps), t = f.mul(f).mul(dist), p = eye.add(dir.mul(t)).toVar();
        const bank = mx_noise_float(vec3(p.x.mul(0.035).add(time.mul(0.03)), p.y.mul(0.11), p.z.mul(0.035).sub(time.mul(0.018)))).mul(0.75).add(0.85).max(0.12);
        thick.addAssign(exp(max(p.y.sub(L.floor), -14).mul(L.fall).negate()).mul(bank).mul(f.mul(2)));
      });
      // banks of mist, plus the plain blue of distance that sets one range behind another
      const amount = float(1).sub(exp(thick.div(steps).mul(dist).mul(L.mist).add(dist.mul(L.haze)).negate())).toVar();
      amount.mulAssign(mix(float(1), L.clear, d.greaterThanEqual(0.99999).select(1, 0)));   // how much of the mist the open sky keeps
      const toSun = max(dir.dot(L.sunDir), 0).toVar();
      const haze = pow(toSun, 9).mul(0.13).add(pow(toSun, 60).mul(0.85)).add(0.004);
      const veil = mix(L.near.mul(0.42), L.near.mul(0.75), smoothstep(-0.1, 0.35, dir.y)).add(L.glow.mul(haze));
      const seen = mix(lit.max(0), veil, amount).toVar();
      if (beam) seen.addAssign(L.glow.mul(beam.sample(screenUV).r).mul(L.shaft).mul(pow(toSun, 3).mul(0.9).add(0.1)));
      return vec4(seen, 1);
    })();

    let pic = misted;
    if (rich) { pic = this.aa = traa(misted, depth, scenePass.getTextureNode('velocity'), camera); pic.useSubpixelCorrection = false; }   // the correction leaves a checkerboard on slow pans
    if (lensBlur && tier >= 2) pic = dof(pic, scenePass.getViewZNode(), this.focus, this.focus.mul(0.9), this.blur);
    if (rich) {
      // a short shutter: a hard turn of the camera streaks a little, never enough to lose the fight
      const pace = scenePass.getTextureNode('velocity').xy.mul(this.smear), quick = pace.length().max(1e-5);
      if (lensBlur) pic = motionBlur(convertToTexture(pic), pace.mul(quick.min(0.011).div(quick)), int(tier >= 2 ? 10 : 6));
      pic = sharpen(convertToTexture(pic), 0.35);
    }
    // sparks and smoke are drawn on their own and laid over last: no mist swallows them, no lens blurs them
    const fxPass = this.fxPass = pass(this.fx, camera);
    fxPass.setClearColor?.(0x000000, 0);
    const fx = fxPass.getTextureNode('output');
    pic = vec4(pic.rgb.mul(float(1).sub(fx.a.clamp(0, 1))).add(fx.rgb), 1);
    const held = convertToTexture(pic);
    const glare = bloom(held, ...glow);
    glare.smoothWidth.value = 0.6;

    this.pipeline = new THREE.RenderPipeline(this.renderer);
    this.pipeline.outputColorTransform = false;
    const print = Fn(() => {
      const at = screenUV.sub(0.5), r2 = at.dot(at);
      const c = held.sample(screenUV).rgb.add(glare.rgb).mul(this.exposure).toVar();
      c.mulAssign(float(1).sub(smoothstep(0.12, 0.62, r2).mul(0.62)));                                    // lens falloff
      const film = renderOutput(vec4(aces(c), 1), THREE.NoToneMapping, THREE.SRGBColorSpace).rgb.toVar();
      // the print, graded as seen on screen: a gentle S-curve, cool shadows, warm lights
      const l = luminance(film).toVar();
      film.assign(mix(vec3(l), film, colour * 0.9));                                                          // ACES brings colour of its own
      film.assign(mix(film, smoothstep(vec3(0.0), vec3(1.0), film), 0.10));
      film.addAssign(mix(vec3(-0.006, 0.0, 0.012), vec3(0.014, 0.004, -0.012), smoothstep(0.1, 0.75, l)));
      film.assign(mix(film, vec3(l).mul(vec3(0.72, 0.86, 1.1)), this.cold.mul(0.7)));
      film.assign(mix(film, film.mul(vec3(1.05, 0.25, 0.2)), this.hurt.mul(smoothstep(0.05, 0.42, r2))));
      const shown = film.clamp(0, 1);
      return vec4(grain(shown, 0.03).mul(float(1).sub(this.fade)), 1);
    })();
    // without temporal AA the edges are smoothed on the finished picture
    this.pipeline.outputNode = rich ? print : fxaa(convertToTexture(print));
    return this;
  }

  setSize(w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, PIXEL_CAP[this.tier]) * (this.scale || 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render() {
    if (this.spare) { const s = this.sun.shadow; s.autoUpdate = false; s.needsUpdate = (this.turns = (this.turns || 0) + 1) % 2 === 0; }
    this.pipeline.render();
  }

  /**
   * Behind the loading screen: build every shader the game will need (warm.js). Show one of everything first.
   * @param {{draw?: () => void, views?: (() => void)[], step?: (k: number) => void}} [o] draw: a frame, when it takes more than render()
   */
  async warm({ draw = () => this.render(), views, step } = {}) { const scenes = [this.scene, this.fx], back = showAll(scenes); try { await warm(this.renderer, draw, { scenes, views, step }); } finally { back(); } }

  /** Follow the device (src/shared/quality.js): fewer pixels first, then bounce light and sun shafts worked out more coarsely and shadows drawn every other frame. Builds no shaders. */
  ease({ scale, tier }) {
    const down = Math.max(0, this.tier - tier);
    this.scale = Math.min(scale, [1, 0.85, 0.7][down]);
    if (!down) return;
    this.spare = true;
    if (this.gi) { this.gi.resolutionScale = 0.5; this.gi.sliceCount.value = 1; this.gi.stepCount.value = down > 1 ? 4 : 6; }
    if (this.rays) this.rays.raymarchSteps.value = down > 1 ? 10 : 16;
  }
}
