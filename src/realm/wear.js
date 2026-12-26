// What the characters are made of. Same idea as materials.js, but mapped by UV (in metres) so it
// stays put on a moving body. Vertex colour: r occlusion, g edge wear, b random per plate.
import * as THREE from 'three/webgpu';
import { attribute, clamp, color, float, max, mix, mx_noise_float, normalMap, smoothstep, sqrt, texture, time, uniform, uv, vec3, vec4 } from 'three/tsl';
import { material as scan } from './assets.js';

const mask = attribute('color', 'vec3');
const luma = (c) => c.dot(vec3(0.3, 0.6, 0.1));

/** One packed scan, sampled by UV. `size` is the metres one tile covers. */
function cloth(name, size, bump = 1) {
  const t = scan(name), q = uv().mul(1 / size), a = texture(t.a, q), m = texture(t.n, q), xy = m.xy.mul(2).sub(1).mul(bump);
  const n = vec3(xy, sqrt(max(float(1).sub(xy.dot(xy)), 0.05)));
  return { color: a.rgb, height: a.a, normal: normalMap(n.mul(0.5).add(0.5)), rough: m.b, ao: m.a };
}
const blotch = (s, k = 0) => mx_noise_float(uv().mul(1 / s).add(k)).mul(0.7).add(mx_noise_float(uv().mul(2.9 / s).add(k)).mul(0.3));
const crease = float(1).sub(smoothstep(0.25, 0.9, mask.r)), edge = smoothstep(0.55, 0.85, mask.g);

function build({ base, metal = float(0), rough, normal, ao = float(1), glow = null, side = THREE.FrontSide }, fx) {
  const m = new THREE.MeshStandardNodeMaterial({ side });
  // a struck body flashes, a burning one glows at its edges
  m.colorNode = vec4(base, 1);
  m.metalnessNode = metal; m.roughnessNode = clamp(rough, 0.08, 1); m.normalNode = normal;
  m.aoNode = mask.r.mul(0.85).add(0.15).mul(ao);
  const hit = vec3(1, 0.62, 0.3).mul(fx.hit), e = glow ? glow.add(hit) : hit;
  m.emissiveNode = e;
  return m;
}

const MAKE = {
  bronze(fx) {
    const f = cloth('metal_plate', 0.35, 0.6), g = cloth('green_metal_rust', 0.5, 0.8);
    const patina = clamp(crease.mul(1.1).add(blotch(0.09).mul(0.6)).add(g.height.mul(0.35)).sub(0.5).sub(edge), 0, 1);
    const metalCol = mix(vec3(0.16, 0.085, 0.036), vec3(0.72, 0.43, 0.17), edge.mul(0.6).add(f.height.mul(0.12)).add(0.05));
    return build({ base: mix(metalCol, vec3(0.10, 0.21, 0.17).mul(g.height.add(0.5)), patina).mul(mask.r.mul(0.7).add(0.3)), metal: float(1).sub(patina.mul(0.9)), rough: mix(mix(0.42, 0.2, edge).add(f.rough.sub(0.5).mul(0.3)), 0.85, patina), normal: f.normal }, fx);
  },
  steel(fx) {
    const f = cloth('rusty_metal_02', 0.4, 0.8), rust = clamp(crease.mul(0.9).add(blotch(0.12, 5).mul(0.8)).add(f.height.mul(0.4)).sub(0.62).sub(edge), 0, 1);
    const plate = mix(vec3(0.05, 0.052, 0.056), vec3(0.34, 0.33, 0.31), edge.mul(0.5).add(f.height.mul(0.10))).mul(mask.b.mul(0.6).add(0.5));
    return build({ base: mix(plate, vec3(0.13, 0.055, 0.028), rust).mul(mask.r.mul(0.75).add(0.25)), metal: float(1).sub(rust.mul(0.85)), rough: mix(mix(0.46, 0.24, edge).add(f.rough.sub(0.5).mul(0.35)), 0.88, rust), normal: f.normal }, fx);
  },
  blade(fx) {
    const f = cloth('metal_plate', 0.5, 0.35), stain = clamp(blotch(0.1).mul(0.8).add(crease.mul(0.6)).sub(0.25), 0, 1);
    return build({ base: mix(vec3(0.62, 0.63, 0.64), vec3(0.2, 0.17, 0.15), stain.mul(0.7)), metal: float(1), rough: mix(0.16, 0.42, stain).add(f.rough.sub(0.5).mul(0.2)), normal: f.normal, glow: vec3(1, 0.36, 0.08).mul(fx.heat) }, fx);
  },
  leather(fx) {
    const f = cloth('brown_leather', 0.4, 1.1);
    const c = f.color.mul(vec3(0.34, 0.26, 0.2)).mul(mix(1, 1.9, edge)).mul(mix(1, 0.3, crease));
    return build({ base: c, rough: f.rough.mul(0.5).add(0.38).sub(edge.mul(0.1)), normal: f.normal, ao: f.ao }, fx);
  },
  linen(fx) {
    const f = cloth('rough_linen', 0.22, 1.2), dirt = clamp(blotch(0.2, 3).add(crease).add(0.1), 0, 1);
    return build({ base: mix(vec3(luma(f.color)), f.color, 0.4).mul(vec3(0.34, 0.31, 0.27)).mul(mix(1, 0.32, dirt)), rough: float(0.96), normal: f.normal, ao: f.ao, side: THREE.DoubleSide }, fx);
  },
  cloth(fx) {
    const f = cloth('rough_linen', 0.26, 1.2), dirt = clamp(blotch(0.24, 8).add(crease.mul(0.8)), 0, 1);
    return build({ base: mix(fx.dye, fx.dye.mul(0.3).add(vec3(0.012, 0.010, 0.006)), dirt).mul(luma(f.color).mul(1.6).add(0.3)), rough: float(0.93), normal: f.normal, ao: f.ao, side: THREE.DoubleSide }, fx);
  },
  hair(fx) {
    return build({ base: mix(fx.plume.mul(0.2), fx.plume, mask.b), rough: float(0.5), normal: undefined, side: THREE.DoubleSide }, fx);
  },
  ash(fx) {
    const f = cloth('rock_boulder_dry', 0.42, 1.4), g = cloth('lichen_rock', 0.6, 1);
    const lines = float(0.055).sub(mx_noise_float(uv().mul(7)).abs()).mul(20).clamp(0, 1).mul(smoothstep(-0.1, 0.35, blotch(0.3, 2)));
    const beat = mx_noise_float(vec3(uv().mul(3), time.mul(0.8))).mul(0.5).add(0.7);
    const crack = lines.add(crease.mul(0.25).mul(lines)).toVar();
    return build({ base: mix(vec3(0.34, 0.325, 0.31).mul(f.height.mul(0.9).add(0.35)), vec3(0.035), crease.mul(0.7).add(g.height.mul(0.3))), rough: float(0.94), normal: f.normal, ao: f.ao, glow: fx.inner.mul(crack).mul(beat).mul(3.4) }, fx);
  },
  stone(fx) {
    const f = cloth('concrete_floor_02', 0.8, 1.3), m = cloth('concrete_moss', 0.5, 1);
    const green = clamp(blotch(0.3, 4).add(crease.mul(0.5)).sub(0.28), 0, 1), lines = float(0.04).sub(mx_noise_float(uv().mul(4.2).add(3)).abs()).mul(26).clamp(0, 1).mul(smoothstep(0, 0.4, blotch(0.5, 6)));
    const c = vec3(0.30, 0.29, 0.27).mul(luma(f.color).mul(1.7).add(0.15)).mul(mix(1, 0.3, crease)).mul(mix(1, 1.35, edge)).mul(mask.b.mul(0.3).add(0.8));
    return build({ base: mix(c, m.color.mul(vec3(0.5, 0.56, 0.3)), green), rough: float(0.92), normal: f.normal, ao: f.ao, glow: fx.inner.mul(lines).mul(3) }, fx);
  },
  rust(fx) {
    const f = cloth('rust_coarse_01', 0.35, 1.1);
    return build({ base: f.color.mul(0.42).mul(mix(1, 0.35, crease)).add(edge.mul(0.06)), metal: edge.mul(0.8), rough: mix(0.9, 0.45, edge), normal: f.normal }, fx);
  },
  wood(fx) {
    const f = cloth('weathered_brown_planks', 0.8, 1.1);
    return build({ base: f.color.mul(vec3(0.42, 0.36, 0.3)).mul(mix(1, 0.35, crease)), rough: float(0.85), normal: f.normal }, fx);
  },
  void: () => { const m = new THREE.MeshBasicNodeMaterial(); m.colorNode = vec4(0.0015, 0.0012, 0.001, 1); return m; },
  glow: (fx) => { const m = new THREE.MeshBasicNodeMaterial(); m.colorNode = vec4(fx.inner.mul(9), 1); return m; },
  flame: () => { const m = new THREE.MeshBasicNodeMaterial(); m.colorNode = vec4(color('#ff8a2e').mul(mx_noise_float(vec3(time.mul(3), 0, 0)).mul(2).add(9)), 1); return m; },
};

/** Per-character shader state: a hit flash, heat on the blade, the light inside. */
export const makeFx = (inner = '#5fb4ff', dye = [0.125, 0.012, 0.008], plume = [0.24, 0.022, 0.012]) => ({ hit: uniform(0), heat: uniform(0), inner: uniform(new THREE.Color(inner)), dye: uniform(new THREE.Vector3(...dye)), plume: uniform(new THREE.Vector3(...plume)) });

/** A material by the name the forge gave the surface. Each character gets its own set, so one can flash alone. */
export function wear(name, fx) {
  const kind = name.split('.')[0];
  return (MAKE[kind] || MAKE.stone)(fx);
}
