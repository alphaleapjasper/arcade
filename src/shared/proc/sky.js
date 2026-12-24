// Skies and image-based lighting made in code. A sky dome shader (gradient, sun disc and glow,
// drifting fbm clouds, optional stars) is drawn as the background; the same dome, plus any light
// panels, is rendered once through PMREM to give scene.environment, so metal, glass and paint pick
// up real reflections without any HDR files.
import * as THREE from 'three';

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;   // on the far plane
}`;

const SKY_FRAG = /* glsl */`
uniform vec3 uZenith, uHorizon, uGround, uSunColor, uSunDir, uCloudColor, uCloudShade;
uniform float uSunSize, uSunGlow, uClouds, uCloudScale, uTime, uStars, uHaze, uExposure;
varying vec3 vDir;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * noise(p); p = p * 2.03 + 0.17; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(max(h, 0.0), 0.55));
  col = mix(col, uGround, smoothstep(0.0, -0.12, h));
  // haze band at the horizon
  col = mix(col, uHorizon * 1.08, exp(-abs(h) * 14.0) * uHaze);
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * (pow(sd, 8.0) * 0.25 + pow(sd, 64.0) * 0.6) * uSunGlow;
  col += uSunColor * smoothstep(1.0 - uSunSize, 1.0 - uSunSize * 0.6, sd) * 12.0;
  if (uStars > 0.0 && h > 0.0) {
    vec3 sp = d * 380.0; vec3 ip = floor(sp);
    float st = step(0.9975, hash(ip)) * smoothstep(0.5, 0.0, length(fract(sp) - 0.5));
    col += vec3(st) * uStars * (0.6 + 0.4 * sin(uTime * 3.0 + hash(ip + 7.0) * 40.0)) * smoothstep(0.0, 0.3, h);
  }
  if (uClouds > 0.0 && h > -0.02) {
    vec2 uv = d.xz / (h + 0.18) * uCloudScale;
    vec3 p = vec3(uv + uTime * 0.012, uTime * 0.004);
    float c = fbm(p);
    float cov = smoothstep(1.0 - uClouds, 1.15 - uClouds * 0.5, c);
    float lit = fbm(p + normalize(uSunDir) * 0.08);
    vec3 cc = mix(uCloudColor, uCloudShade, clamp((lit - c) * 4.0 + 0.4, 0.0, 1.0));
    cc += uSunColor * pow(sd, 6.0) * 0.6 * cov;
    col = mix(col, cc, cov * smoothstep(-0.02, 0.15, h) * 0.95);
  }
  gl_FragColor = vec4(col * uExposure, 1.0);
}`;

const DEFAULTS = {
  zenith: '#3a74c8', horizon: '#cfe2f0', ground: '#6a6458', sunColor: '#fff0d0', sunDir: [0.5, 0.45, -0.4],
  sunSize: 0.0008, sunGlow: 1, clouds: 0.45, cloudScale: 1.4, cloudColor: '#ffffff', cloudShade: '#9aa8bc',
  stars: 0, haze: 0.4, exposure: 1,
};

/** A sky dome (background) and its uniforms; update(t) drifts the clouds and twinkles the stars. */
export function makeSkyDome(opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const c = (v) => new THREE.Color(v);
  const uniforms = {
    uZenith: { value: c(o.zenith) }, uHorizon: { value: c(o.horizon) }, uGround: { value: c(o.ground) },
    uSunColor: { value: c(o.sunColor) }, uSunDir: { value: new THREE.Vector3(...o.sunDir).normalize() },
    uSunSize: { value: o.sunSize }, uSunGlow: { value: o.sunGlow }, uClouds: { value: o.clouds },
    uCloudScale: { value: o.cloudScale }, uCloudColor: { value: c(o.cloudColor) }, uCloudShade: { value: c(o.cloudShade) },
    uStars: { value: o.stars }, uHaze: { value: o.haze }, uExposure: { value: o.exposure }, uTime: { value: 0 },
  };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.onBeforeRender = (r, s, camera) => { mesh.position.copy(camera.position); mesh.updateMatrixWorld(); };
  mesh.userData.update = (t) => { uniforms.uTime.value = t; };
  return { mesh, uniforms, update: (t) => { uniforms.uTime.value = t; } };
}

/**
 * Bake an environment map from a sky (same options as makeSkyDome) plus optional light panels
 * [{ pos:[x,y,z], size:[w,h], color, intensity }] facing the centre, and an optional ground
 * colour disc. Returns a PMREM texture for scene.environment.
 */
export function bakeEnvironment(renderer, skyOpts = {}, { panels = [], ground = null, sigma = 0.02 } = {}) {
  const scene = new THREE.Scene();
  const dome = makeSkyDome({ ...skyOpts, clouds: (skyOpts.clouds ?? DEFAULTS.clouds) * 0.8 });
  dome.mesh.onBeforeRender = () => {};
  dome.mesh.scale.setScalar(50);
  scene.add(dome.mesh);
  for (const p of panels) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(...(p.size || [4, 4])),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(p.color || '#ffffff').multiplyScalar(p.intensity ?? 4), side: THREE.DoubleSide }));
    m.position.set(...p.pos);
    m.lookAt(0, 0, 0);
    scene.add(m);
  }
  if (ground) {
    const g = new THREE.Mesh(new THREE.CircleGeometry(40, 32), new THREE.MeshBasicMaterial({ color: ground }));
    g.rotation.x = -Math.PI / 2; g.position.y = -3;
    scene.add(g);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(scene, sigma, 0.1, 100).texture;
  pm.dispose();
  dome.mesh.geometry.dispose(); dome.mesh.material.dispose();
  scene.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  return env;
}

/**
 * A sun DirectionalLight whose shadow box is fitted to a target area: size (half-extent), centre,
 * map size and softness per tier. Returns the light (add light and light.target to the scene).
 */
export function makeSun({ color = '#fff2dc', intensity = 2.5, dir = [0.5, 0.8, 0.3], center = [0, 0, 0], extent = 12, mapSize = 2048, radius = 3, bias = -0.0004, normalBias = 0.02 } = {}) {
  const sun = new THREE.DirectionalLight(color, intensity);
  const d = new THREE.Vector3(...dir).normalize();
  sun.position.set(center[0] + d.x * 40, center[1] + d.y * 40, center[2] + d.z * 40);
  sun.target.position.set(...center);
  if (mapSize > 0) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(mapSize, mapSize);
    const c = sun.shadow.camera;
    c.left = -extent; c.right = extent; c.top = extent; c.bottom = -extent; c.near = 1; c.far = 100;
    sun.shadow.radius = radius;
    sun.shadow.blurSamples = 16;
    sun.shadow.bias = bias;
    sun.shadow.normalBias = normalBias;
  }
  return sun;
}
