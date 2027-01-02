// Skyline Rush's camera and film: a WebGPU renderer (WebGL 2 where there is none), sun shadows in cascades, and the
// picture pipeline: scene -> occlusion, contact shadows and rim -> wet reflections -> haze -> effects -> temporal AA -> lens blur
// -> motion blur -> glare -> ACES film.
// Light is in real proportions: sun and sky come from the same photograph the trees were rendered under.
import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, convertToTexture, exp, float, getViewPosition, int, interleavedGradientNoise, luminance, max, mix, mrt, normalView, output, packNormalToRGB,
  pass, positionWorld, pow, renderOutput, roughness, sample, screenCoordinate, screenSize, screenUV, smoothstep, texture, time, uniform, unpackRGBToNormal, vec2, vec3, vec4, velocity,
} from 'three/tsl';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { aces, contactShadows, grain, rim, setKey, shaded, softLens } from '../realm/lens.js';
import { plainShadows, showAll, warm } from '../realm/warm.js';
import { showStopped } from '../shared/loaderror.js';
import { coarse } from '../shared/quality.js';

const PIXEL_CAP = [1, 1, 1.25];
const CASCADES = [2, 3, 4], SHADOW = [1024, 2048, 2048], REACH = [110, 190, 260];
export const GLASS_ONLY = 6;                       // screens that must not be seen by the camera that feeds them
export const SHADOW_ONLY = 5;                      // layer for shapes that only cast shadows
// how each mood is printed: exposure, haze thickness per metre, warmth, contrast, colour
export const PRINT = {
  evening: { exposure: 0.62, haze: 0.00016, low: 0.00042, contrast: 0.50, colour: 0.90, glow: [0.20, 0.55, 2.4], tint: [1.03, 1.0, 0.95] },
  rain: { exposure: 0.70, haze: 0.0011, low: 0.0017, contrast: 0.50, colour: 0.86, glow: [0.24, 0.65, 1.6], tint: [0.96, 1.0, 1.045] },
  day: { exposure: 0.60, haze: 0.00010, low: 0.00016, contrast: 0.50, colour: 1.02, glow: [0.12, 0.5, 3.0], tint: [1.0, 1.0, 1.0] },
};

export class Film {
  constructor(canvas, { tier = 2, fov = 60 } = {}) {
    this.tier = tier;
    this.renderer = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.scene = new THREE.Scene(); this.fx = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(fov, 1, 0.08, 6000); this.camera.layers.enable(GLASS_ONLY);
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sunDir = uniform(new THREE.Vector3(0, 1, 0)); this.sunColor = uniform(new THREE.Color(1, 1, 1));
    this.smear = uniform(0.5); this.exposure = uniform(0.5); this.fade = uniform(0); this.wet = uniform(0); this.shake = uniform(0); this.focus = uniform(8); this.blur = uniform(0); this.dirt = uniform(0);
    this.scene.add(this.sun, this.sun.target);
  }

  /** An iPad from before iPadOS 26 has no WebGPU, and over a minute of shaders to build at the middle tier: it gets the light one. */
  async init() { await this.renderer.init(); plainShadows(this.renderer); const stopped = this.renderer.onDeviceLost; this.renderer.onDeviceLost = (info) => { stopped.call(this.renderer, info); showStopped(); }; this.webgpu = this.renderer.backend.isWebGPUBackend === true; if (!this.webgpu && coarse) this.tier = 0; this.rich = this.tier >= 1 && this.webgpu; return this; }

  /**
   * @param {string} name evening | rain | day
   * @param {{view: THREE.Texture, light: THREE.Texture, info: object}} sky the photographed sky, already turned to our sun
   * @param {{tex: THREE.Texture, uv: Function}} far baked light past the live shadows
   */
  setMood(name, sky, far) {
    const p = this.print = PRINT[name], m = sky.info, a = THREE.MathUtils.degToRad(m.az), e = THREE.MathUtils.degToRad(m.el);
    const d = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), -Math.sin(a) * Math.cos(e));
    this.mood = name; this.sunDir.value.copy(d); this.sunColor.value.setRGB(...m.sun).multiplyScalar(m.power);
    this.sun.color.setRGB(...m.sun); this.sun.intensity = m.power; this.sun.visible = m.power > 0; setKey(d, this.sun.color, m.power);
    this.sun.position.copy(d).multiplyScalar(200); this.exposure.value = this.base = p.exposure;
    this.scene.environment = sky.light; this.scene.environmentIntensity = 1;
    // the sky itself: the sharp picture above, haze below the horizon, and the sun's own disc
    const dir = positionWorld.sub(uniform(this.camera.position)).normalize();
    this.hazeTex = new THREE.DataTexture(new Float32Array(m.haze.flatMap((c) => [...c, 1])), m.haze.length, 1, THREE.RGBAFormat, THREE.FloatType);
    this.hazeTex.wrapS = THREE.RepeatWrapping; this.hazeTex.magFilter = this.hazeTex.minFilter = THREE.LinearFilter; this.hazeTex.needsUpdate = true;
    this.skyNode = (v) => { const u = v.z.atan(v.x).div(Math.PI * 2).add(0.5), w = v.y.asin().div(Math.PI / 2); return pow(texture(sky.view, vec2(u, w.oneMinus().min(0.998)), 0).rgb, vec3(2.2)).mul(4); };
    this.hazeNode = (v) => {
      const u = v.z.atan(v.x).div(Math.PI * 2).add(0.5), toSun = max(v.dot(this.sunDir), 0);
      return texture(this.hazeTex, vec2(u, 0.5), 0).rgb.mul(0.82).add(this.sunColor.mul(pow(toSun, 20).mul(0.055).add(pow(toSun, 220).mul(0.22))));
    };
    const dome = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
    dome.colorNode = Fn(() => {
      const v = dir.toVar(), toSun = max(v.dot(this.sunDir), 0).toVar();
      const c = this.skyNode(v).toVar();
      c.addAssign(this.sunColor.mul(smoothstep(0.99986, 0.99996, toSun).mul(26).add(pow(toSun, 1800).mul(1.2))));
      return mix(c, this.hazeNode(v), smoothstep(0.075, -0.01, v.y).mul(0.9));
    })();
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(5200, 48, 24), dome); this.dome.renderOrder = -10; this.dome.frustumCulled = false; this.dome.layers.enable(2);
    this.scene.add(this.dome);
    this.shadows(far, name);
    return this;
  }

  /** Cascaded shadows near the camera, the baked map past them. */
  shadows(far, name) {
    const s = this.sun.shadow, t = this.tier;
    this.far = far; this.sun.castShadow = this.sun.visible;
    if (!this.sun.visible) return;
    s.mapSize.set(SHADOW[t], SHADOW[t]); s.bias = -0.00016; s.normalBias = 0.035; s.radius = 1.6;
    s.camera.near = 1; s.camera.far = 900; s.camera.layers.enable(SHADOW_ONLY);
    const csm = this.csm = new CSMShadowNode(this.sun, { cascades: CASCADES[t], maxFar: REACH[t], mode: 'custom', lightMargin: 260, customSplitsCallback: (n, near, reach, out) => { const at = n === 2 ? [0.16] : n === 3 ? [0.055, 0.26] : [0.032, 0.115, 0.38]; out.push(...at, 1); } });
    const std = csm._setupStandard.bind(csm), ch = name === 'day' ? 'b' : 'g', limit = REACH[t];
    // past the cascades the sun is whatever Blender found it to be
    csm._setupStandard = () => { const live = std(); return Fn(() => { const away = positionWorld.sub(uniform(this.camera.position)).length(), baked = texture(far.tex, far.uv(positionWorld), 0)[ch]; return mix(float(live.r ?? live), baked, smoothstep(limit * 0.72, limit * 0.95, away)); })(); };
    s.shadowNode = csm;
  }

  build() {
    const { scene, camera, tier, rich, print: P } = this, wet = this.wet.value > 0;
    const scenePass = this.scenePass = pass(scene, camera);
    if (rich) {
      // glass and smoke leave these two alone (they write nothing with no weight), so what is behind keeps its own
      const targets = mrt({ output, normal: vec4(packNormalToRGB(normalView), roughness), velocity });
      const over = new THREE.BlendMode(THREE.MaterialBlending); targets.setBlendMode('normal', over); targets.setBlendMode('velocity', over);
      scenePass.setMRT(targets);
      scenePass.getTexture('normal').type = THREE.UnsignedByteType;
    }
    const beauty = scenePass.getTextureNode('output'), depth = scenePass.getTextureNode('depth');
    const invProj = uniform(camera.projectionMatrixInverse), toWorld = uniform(camera.matrixWorld), eye = uniform(camera.position);
    let lit = beauty.rgb;
    if (rich) {
      const packed = scenePass.getTextureNode('normal'), normal = sample((at) => unpackRGBToNormal(packed.sample(at)));
      const shade = this.ao = ao(depth, normal, camera);
      shade.resolutionScale = tier >= 2 ? 0.6 : 0.5; shade.radius.value = 0.75; shade.thickness.value = 0.9; shade.scale.value = 1.25; shade.samples.value = tier >= 2 ? 12 : 8; shade.distanceExponent.value = 1.2; shade.useTemporalFiltering = true;
      // occlusion darkens what the sky lights, not what the sun does: bright pixels keep most of theirs
      const at = shade.getTextureNode(), px = vec2(1).div(screenSize).mul(1.7); let a = at.sample(screenUV).r.mul(2);
      for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) a = a.add(at.sample(screenUV.add(px.mul(vec2(x, y)))).r);
      a = a.div(10);
      lit = lit.mul(mix(a, float(1), smoothstep(0.5, 2.2, luminance(lit)).mul(0.6)));
      if (this.sun.visible) { this.contact = contactShadows(depth, camera, this.sunDir, { reach: 0.42, thick: 0.35, power: 0.6, steps: tier >= 2 ? 12 : 7 }); lit = shaded(lit.toVar(), this.contact); }
      const d = depth.sample(screenUV).r, v = getViewPosition(screenUV, d, invProj).normalize().negate();
      lit = lit.add(rim({ n: normal.sample(screenUV), v, colour: this.hazeNode(toWorld.transformDirection(v.negate())).mul(0.10), sunDir: this.sunDir, toWorld, d }).mul(a));
      if (wet && tier >= 2) {
        const rough = packed.a, m = this.mirror = ssr(beauty, depth, normal, { metalnessNode: float(0), roughnessNode: rough, reflectNonMetals: true, camera });
        m.maxDistance.value = 60; m.thickness.value = 0.5; m.quality.value = 0.45; m.resolutionScale = 0.5; m.screenEdgeFade.value = 0.2;
        const n = normal.sample(screenUV), toward = getViewPosition(screenUV, depth.sample(screenUV).r, invProj).normalize().negate();
        const fresnel = pow(float(1).sub(n.dot(toward).clamp(0, 1)), 5).mul(0.96).add(0.03), smooth = smoothstep(0.46, 0.10, rough).mul(rough.greaterThan(0.02).select(1, 0));
        lit = lit.add(m.getTextureNode().rgb.mul(fresnel).mul(smooth));
      }
    }
    const misted = Fn(() => {
      const d = depth.sample(screenUV).r.toVar(), c = lit.max(0).toVar();
      const world = toWorld.mul(vec4(getViewPosition(screenUV, d, invProj), 1)).xyz, ray = world.sub(eye).toVar(), dist = ray.length().toVar(), v = ray.div(dist).toVar();
      If(d.lessThan(0.9999999), () => {
        // thin air everywhere, thicker in the hollows; both integrated along the ray
        const fall = 0.030, k = v.y.mul(fall), run = dist.min(2600);
        const low = k.abs().lessThan(1e-4).select(run, float(1).sub(exp(k.mul(run).negate().clamp(-30, 30))).div(k)).mul(exp(eye.y.sub(6).max(-12).mul(-fall)));
        const amount = float(1).sub(exp(run.mul(P.haze).add(low.max(0).mul(P.low)).negate()));
        c.assign(mix(c, this.hazeNode(v), amount));
      });
      return vec4(c, 1);
    })();
    let pic = misted;
    // smoke, dust, spray and rain are drawn on their own and laid over, dimmed by the same depth
    const fxPass = this.fxPass = pass(this.fx, camera), fx = fxPass.getTextureNode('output');
    this.depth = depth;
    if (rich) { pic = this.aa = traa(misted, depth, scenePass.getTextureNode('velocity'), camera); pic.useSubpixelCorrection = false; }   // the correction leaves a checkerboard on slow pans
    pic = vec4(pic.rgb.mul(float(1).sub(fx.a.clamp(0, 1))).add(fx.rgb), 1);
    if (rich && tier >= 2) pic = softLens(pic, depth, camera, this.focus, this.blur);
    if (rich) {
      const pace = scenePass.getTextureNode('velocity').xy.mul(this.smear), quick = pace.length().max(1e-5);
      // samples are staggered from pixel to pixel, so a streak is smooth instead of a row of ghosts
      const film = convertToTexture(sharpen(convertToTexture(pic), 0.3)), step = pace.mul(quick.min(0.045).div(quick)).toVar(), many = tier >= 2 ? 12 : 7;
      pic = Fn(() => {
        const j = interleavedGradientNoise(screenCoordinate.xy.add(time.mul(60).floor().mod(64).mul(5.588))), sum = vec3(0).toVar(), all = float(0).toVar();
        Loop({ start: int(0), end: int(many), type: 'int' }, ({ i }) => { const c = film.sample(screenUV.add(step.mul(float(i).add(j).div(many).sub(0.5)))).rgb.toVar(), w = float(1).div(luminance(c).mul(0.7).add(1)).toVar(); sum.addAssign(c.mul(w)); all.addAssign(w); });   // bright specks count for less
        return vec4(sum.div(all), 1);
      })();
    }
    const held = convertToTexture(pic), glare = bloom(held, ...P.glow); glare.smoothWidth.value = 0.8;
    this.pipeline = new THREE.RenderPipeline(this.renderer); this.pipeline.outputColorTransform = false;
    const film = Fn(() => {
      const at = screenUV.sub(0.5), r2 = at.dot(at);
      // a touch of colour fringing at the corners, as any lens has
      const off = at.mul(r2).mul(0.0030), c = vec3(held.sample(screenUV.sub(off)).r, held.sample(screenUV).g, held.sample(screenUV.add(off)).b).add(glare.rgb).mul(this.exposure).mul(vec3(...P.tint)).toVar();
      c.mulAssign(float(1).sub(smoothstep(0.08, 0.62, r2).mul(0.42)));
      const s = renderOutput(vec4(aces(c), 1), THREE.NoToneMapping, THREE.SRGBColorSpace).rgb.toVar();
      const l = luminance(s).toVar();
      s.assign(mix(vec3(l), s, float(1.04 * P.colour)));
      s.assign(mix(s, smoothstep(vec3(0.015), vec3(0.985), s), P.contrast * 0.3));
      s.addAssign(mix(vec3(-0.004, 0.001, 0.008), vec3(0.010, 0.003, -0.008), smoothstep(0.08, 0.8, l)));
      return vec4(grain(s.clamp(0, 1), 0.026).mul(float(1).sub(this.fade)), 1);
    })();
    this.pipeline.outputNode = rich ? film : fxaa(convertToTexture(film));
    return this;
  }

  setSize(w, h) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PIXEL_CAP[this.tier]) * (this.scale || 1));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.csm?.camera && this.csm.updateFrustums();
  }

  /** Change the lens: the shadow cascades are cut to fit the view. */
  lens(fov, near = 0.08) { const c = this.camera; if (Math.abs(c.fov - fov) < 0.02 && c.near === near) return; const big = Math.abs((this._cut ?? 0) - fov) > 2.5; c.fov = fov; c.near = near; c.updateProjectionMatrix(); if (big && this.csm?.camera) { this._cut = fov; this.csm.updateFrustums(); } }

  /** Hold the shutter open the same moment whatever the frame rate. */
  shutter(dt, open = 0.0065) { this.smear.value = this.rich ? Math.min(0.9, open / Math.max(0.004, dt)) : 0; }

  /** Behind the loading screen: build every shader the race will need (src/realm/warm.js). */
  async warm(draw, step) { const scenes = [this.scene, this.fx], back = showAll(scenes); try { await warm(this.renderer, draw, { scenes, step }); } finally { back(); } }

  render() { this.dome.position.copy(this.camera.position); this.pipeline.render(); }
}
export { Loop };
