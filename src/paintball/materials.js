// Material graphs for the foundry, ground water and forged props.
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraViewMatrix, cameraPosition, reflector, pow, clamp, dFdx, dFdy, dot, float, hash, instanceIndex,
  length, max, mix, mx_noise_float, normalize, normalWorldGeometry,
  positionWorld, sin, smoothstep, sqrt, texture, time, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { material as scan, uploadOnce } from '../realm/assets.js';
import { MAT_ALBEDO, PROBE_GRID } from './arena.js';

// The coarse scan supplies variation without evaluating dozens of octaves
// of procedural noise for every material in both camera views.
function blotch(p, s) {
  const q = p.xz.add(p.y.mul(vec2(0.42,0.83))).mul(0.22/s);
  return texture(scan('concrete_moss').a, q).a.sub(0.48).mul(2.9).clamp(-1,1);
}
const vMask = attribute('color', 'vec3');
const aLmUv = attribute('aLmUv', 'vec2');

/** Trilinearly sample the baked 3D irradiance light probe grid for dynamic objects & viewmodels. */
export class ProbeVolume {
  constructor() {
    this.ready = false;
    this.nx = PROBE_GRID.nx; this.ny = PROBE_GRID.ny; this.nz = PROBE_GRID.nz;
    this.min = [...PROBE_GRID.min]; this.max = [...PROBE_GRID.max];
    this.data = null;
  }

  async load(url) {
    try {
      const buf = await fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null));
      if (!buf || buf.byteLength < 36) return;
      const u32 = new Uint32Array(buf, 0, 3);
      const f32 = new Float32Array(buf, 12, 6);
      this.nx = u32[0]; this.ny = u32[1]; this.nz = u32[2];
      this.min = [f32[0], f32[1], f32[2]];
      this.max = [f32[3], f32[4], f32[5]];
      this.data = new Uint8Array(buf, 36);
      this.ready = true;
    } catch { /* neutral fallback */ }
  }

  sample(x, y, z, out) {
    if (!this.ready) {
      out.sky.setRGB(0.35, 0.42, 0.52);
      out.bounceTop.setRGB(0.24, 0.18, 0.12);
      out.bounceBot.setRGB(0.28, 0.20, 0.13);
      out.sunVis = 0.65;
      return out;
    }
    const fx = Math.max(0, Math.min(this.nx - 1.001, ((x - this.min[0]) / (this.max[0] - this.min[0])) * (this.nx - 1)));
    const fy = Math.max(0, Math.min(this.ny - 1.001, ((y - this.min[1]) / (this.max[1] - this.min[1])) * (this.ny - 1)));
    const fz = Math.max(0, Math.min(this.nz - 1.001, ((z - this.min[2]) / (this.max[2] - this.min[2])) * (this.nz - 1)));
    const x0 = fx | 0, y0 = fy | 0, z0 = fz | 0;
    const x1 = Math.min(this.nx - 1, x0 + 1), y1 = Math.min(this.ny - 1, y0 + 1), z1 = Math.min(this.nz - 1, z0 + 1);
    const tx = fx - x0, ty = fy - y0, tz = fz - z0;

    let sr = 0, sg = 0, sb = 0, btr = 0, btg = 0, btb = 0, bbr = 0, bbg = 0, bbb = 0, sv = 0;
    const d = this.data, strideY = this.nx, strideZ = this.nx * this.ny;
    const dec = (v) => { const g = v / 255; return g * g * 3.0; };
    for (let dz = 0; dz <= 1; dz++) {
      const wz = dz ? tz : (1 - tz), iz = (dz ? z1 : z0) * strideZ;
      for (let dy = 0; dy <= 1; dy++) {
        const wy = wz * (dy ? ty : (1 - ty)), iy = iz + (dy ? y1 : y0) * strideY;
        for (let dx = 0; dx <= 1; dx++) {
          const w = wy * (dx ? tx : (1 - tx)), off = (iy + (dx ? x1 : x0)) * 10;
          sr += dec(d[off + 0]) * w; sg += dec(d[off + 1]) * w; sb += dec(d[off + 2]) * w;
          btr += dec(d[off + 3]) * w; btg += dec(d[off + 4]) * w; btb += dec(d[off + 5]) * w;
          bbr += dec(d[off + 6]) * w; bbg += dec(d[off + 7]) * w; bbb += dec(d[off + 8]) * w;
          sv += (d[off + 9] / 255) * w;
        }
      }
    }
    out.sky.setRGB(sr, sg, sb);
    out.bounceTop.setRGB(btr, btg, btb);
    out.bounceBot.setRGB(bbr, bbg, bbb);
    out.sunVis = sv;
    return out;
  }
}

/** Shared TSL uniforms driving Dual-GI (C++ Baked GI + Flashlight 1-bounce + Yard Fire Light). */
export function createGIUniforms() {
  const dummy = new THREE.DataTexture(new Uint8Array([80, 88, 98, 110]), 1, 1, THREE.RGBAFormat);
  dummy.needsUpdate = true;
  const dummyB = new THREE.DataTexture(new Uint8Array([105, 86, 66, 85]), 1, 1, THREE.RGBAFormat);
  dummyB.needsUpdate = true;
  return {
    lmSkyTex: dummy,
    lmBounceTex: dummyB,
    uGiBounce: uniform(1.0),
    uGiStrength: uniform(0.52),
    uFlashOn: uniform(0.0),
    uFlashPos: uniform(new THREE.Vector3()),
    uFlashDir: uniform(new THREE.Vector3(0, 0, -1)),
    uFlashBouncePos: uniform(new THREE.Vector3()),
    uFlashBounceCol: uniform(new THREE.Color(0, 0, 0)),
    uWetness: uniform(1.0),
  };
}

/** Load the baked 256-spp RGBM lightmap PNGs into reusable Texture objects. */
export async function loadLightMaps(giU, baseUrl = 'gi/') {
  const loader = new THREE.ImageBitmapLoader();
  loader.setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const loadOne = async (name) => {
    try {
      const img = await loader.loadAsync(baseUrl + name);
      const tex = new THREE.Texture(img);
      tex.flipY = false;
      tex.colorSpace = THREE.NoColorSpace;
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.needsUpdate = true;
      return uploadOnce(tex);
    } catch { return null; }
  };
  const [sky, bounce] = await Promise.all([loadOne('lm_sky.png'), loadOne('lm_bounce.png')]);
  if (sky) giU.lmSkyTex = sky;
  if (bounce) giU.lmBounceTex = bounce;
}

/** Crisp deterministic triplanar sampler (zero frame-dither blur, razor-sharp 2K micro-detail!). */
function triplanar(set, size, p, n, bump = 1.0) {
  const an = abs(n);
  const isX = an.x.greaterThan(an.y).and(an.x.greaterThan(an.z));
  const isY = an.y.greaterThanEqual(an.x).and(an.y.greaterThanEqual(an.z));
  const q = p.mul(1 / size).toVar(), dx = dFdx(q).toVar(), dy = dFdy(q).toVar();
  const side = (v) => isX.select(v.zy, isY.select(v.xz, v.xy));
  const at = side(q).toVar(), gx = side(dx).toVar(), gy = side(dy).toVar();
  const a = texture(set.a, at).grad(gx, gy).toVar();
  const m = texture(set.n, at).grad(gx, gy).toVar();
  const xy = m.xy.mul(2).sub(1).mul(bump);
  const z = sqrt(max(float(1).sub(xy.dot(xy)), 0.02));
  const nx = vec3(z.mul(n.x), xy.y.add(n.y), xy.x.add(n.z));
  const ny = vec3(xy.x.add(n.x), z.mul(n.y), xy.y.add(n.z));
  const nz = vec3(xy.x.add(n.x), xy.y.add(n.y), z.mul(n.z));
  return {
    color: a.rgb,
    height: a.a,
    normal: isX.select(nx, isY.select(ny, nz)).normalize(),
    rough: m.b,
    ao: m.a,
  };
}

/** Height-blended layering (fills low hollows of under-surface first — puddles, mud, moss, rust!). */
function layer(under, over, amount, sharp = 4.2) {
  const k = clamp(amount.mul(2).sub(1).add(over.height.sub(under.height).mul(0.55)).mul(sharp).add(0.5).mul(smoothstep(0, 0.05, amount)), 0, 1).toVar();
  return {
    k,
    color: mix(under.color, over.color, k),
    height: mix(under.height, over.height, k),
    normal: mix(under.normal, over.normal, k).normalize(),
    rough: mix(under.rough, over.rough, k),
    ao: mix(under.ao, over.ao, k),
  };
}

/** Standing rainwater puddles with ragged pebble/crack shorelines (height-modulated, ZERO cartoon cutouts!). */
function puddleMask(p, n, height) {
  const up = smoothstep(0.90, 0.99, n.y).mul(smoothstep(0.20, 0.0, p.y));
  const macroN = blotch(p, 1.6).mul(0.29).add(blotch(p,0.42).mul(0.14));
  // Subtract underlying stone/gravel height so water pools strictly inside ruts, cracks & hollows!
  const grit = height.sub(0.45).mul(0.62);
  const ell = (cx, cz, rx, rz) => {
    const d = vec2(p.x.sub(cx).div(rx), p.z.sub(cz).div(rz));
    return smoothstep(1.02, 0.72, length(d).add(macroN).add(grit));
  };
  let pool = ell(-24.2, -6.6, 5.2, 4.6);
  pool = max(pool, ell(-25.0, 7.2, 4.8, 4.0));
  pool = max(pool, ell(-1.8, -7.2, 4.4, 3.4));
  pool = max(pool, ell(1.8, 7.2, 4.8, 3.8));
  pool = max(pool, ell(23.4, 0.2, 4.2, 3.4));
  const microPool = smoothstep(0.46, 0.82, blotch(p.add(vec3(19, 0, 7)), 3.8)).mul(smoothstep(0.50, 0.22, height)).mul(0.85);
  return clamp(max(pool, microPool).mul(up), 0, 1);
}

/** Calibrated Afterlight C++ 256-spp 4-bounce GI + Prop Hemisphere GI + 1-Bounce Tactical Flashlight! */
function computeGI(giU, p, n, albedo, useLightmap) {
  let indirect = vec3(0, 0, 0);
  if (useLightmap) {
    const rawS = texture(giU.lmSkyTex, aLmUv);
    const rawB = texture(giU.lmBounceTex, aLmUv);
    const skyRgb = rawS.rgb.mul(rawS.a);
    const bncRgb = rawB.rgb.mul(rawB.a);
    const skyLin = skyRgb.mul(skyRgb).mul(6);
    const bncLin = bncRgb.mul(bncRgb).mul(6);
    indirect = skyLin.mul(0.26).add(bncLin.mul(1.05).mul(giU.uGiBounce)).mul(giU.uGiStrength);
  } else {
    // Dynamic / forged 3D props receive crisp hemispheric sky fill + warm sunlit ground bounce so containers never crush black!
    const upK = n.y.mul(0.5).add(0.5);
    const skyHemi = vec3(0.24, 0.28, 0.34).mul(upK);
    const groundBounce = vec3(0.30, 0.22, 0.14).mul(float(1.0).sub(upK).mul(0.75).add(0.25)).mul(giU.uGiBounce);
    indirect = skyHemi.add(groundBounce).mul(0.72);
  }

  // Real-time 1-bounce tactical weapon flashlight (F key)
  const toF = p.sub(giU.uFlashPos);
  const dF = length(toF);
  const lDir = toF.div(max(float(0.001), dF));
  const spot = smoothstep(0.86, 0.972, dot(lDir, giU.uFlashDir));
  const halo = smoothstep(0.72, 0.90, dot(lDir, giU.uFlashDir)).mul(0.18);
  const atten = float(1.0).div(float(1.0).add(dF.mul(0.045)).add(dF.mul(dF).mul(0.009)));
  const ndl = max(float(0.0), dot(n, lDir.negate()));
  const directFlash = vec3(6.2, 5.7, 4.9).mul(spot.add(halo)).mul(atten).mul(ndl);

  const toB = giU.uFlashBouncePos.sub(p);
  const dB = length(toB);
  const bDir = toB.div(max(float(0.001), dB));
  const bNdl = max(float(0.0), dot(n, bDir).mul(0.75).add(0.25));
  const bAtten = float(1.0).div(float(1.0).add(dB.mul(dB).mul(0.14)));
  const bounceFlash = giU.uFlashBounceCol.mul(bNdl).mul(bAtten).mul(3.6).mul(giU.uGiBounce);

  return indirect.add(directFlash.add(bounceFlash).mul(giU.uFlashOn)).mul(albedo);
}

/** Build a WebGPU MeshStandardNodeMaterial with dark mirror puddles, triplanar normal, AO & Dual-GI! */
function buildNodeMat(giU, surf, { metal = float(0), occlusion = float(1), wetness = float(0), floor = false, useLightmap = true, doubleSide = false } = {}) {
  const mat = new THREE.MeshStandardNodeMaterial({ side: doubleSide ? THREE.DoubleSide : THREE.FrontSide });
  const p = positionWorld, n = normalWorldGeometry;
  const wet = clamp(wetness.mul(giU.uWetness), 0, 1).toVar();
  const rip = floor ? mx_noise_float(vec3(p.x.mul(6.5).add(time.mul(0.42)), float(0), p.z.mul(6.5).sub(time.mul(0.30)))).mul(0.012) : float(0);
  const waterN = normalize(vec3(rip, float(1.0), rip.negate()));
  const inPool = smoothstep(0.52, 0.88, wet);
  const dampRim = smoothstep(0.08, 0.55, wet);
  const finalN = mix(surf.normal, waterN, inPool).normalize();
  // Damp shoreline darkens to 0.38x; standing water bed absorbs down to deep dark 0.22x with TRUE dielectric Fresnel (metal=0)!
  const finalCol = surf.color.mul(mix(float(1.0), float(0.38), dampRim)).mul(mix(float(1.0), float(0.22), inPool));
  const finalRough = clamp(mix(mix(surf.rough, surf.rough.mul(0.55), dampRim), float(0.022), inPool), 0.020, 0.98);

  mat.colorNode = vec4(finalCol, 1.0);
  mat.roughnessNode = finalRough;
  mat.metalnessNode = mix(metal, float(0.0), inPool);
  mat.normalNode = cameraViewMatrix.transformDirection(finalN);
  mat.aoNode = clamp(surf.ao.mul(occlusion), 0.12, 1.0);
  // Suppress diffuse GI glow on mirror water surface so puddles never look like matte pale-blue paint!
  mat.emissiveNode = computeGI(giU, p, finalN, finalCol, useLightmap).mul(float(1.0).sub(inPool.mul(0.90)));
  if (floor && giU.mirror) {
    const eye = cameraPosition.sub(p).normalize();
    const glancing = pow(eye.y.clamp(0,1).oneMinus(), 4);
    const fresnel = glancing.mul(0.84).add(0.055);
    const film = mix(float(0.04), float(0.90), inPool);
    mat.emissiveNode = mat.emissiveNode.add(giU.mirror.rgb.min(9).mul(fresnel).mul(film));
  }
  return mat;
}

/** Build the complete 2K PolyHaven photorealistic material library for the Foundry Yard & Blender kit. */
export function buildMaterials(giU, scene, tier, plaster) {
  const p = positionWorld, n = normalWorldGeometry;
  const mossTex = scan('concrete_moss');
  if (tier > 0) {
    // A single world-space water plane for all three ground slabs. Offset the
    // reflected image with two slowly crossing ripples in the surface.
    const mirror = giU.mirror = reflector({resolutionScale:tier === 2 ? 0.52 : 0.32, bounces:false});
    mirror.target.rotateX(-Math.PI/2);
    mirror.target.position.y = 0.006;
    scene.add(mirror.target);
    const n1 = texture(scan('concrete_floor_02').n, p.xz.mul(0.24).add(time.mul(0.012)));
    const n2 = texture(scan('concrete_floor_02').n, p.zx.mul(0.38).sub(time.mul(0.018)));
    mirror.uvNode = mirror.uvNode.add(n1.xy.add(n2.xy).sub(1).mul(vec2(0.014,0.042)));
  }

  const makeArchMat = (scanName, size, tint, { roughBias = 0.0, bump = 1.15, weathered = false, slab = false, tiles = false, asphalt = false, corrugated = false, mossAmt = 0.22 } = {}) => {
    const base = triplanar(scan(scanName), size, p, n, bump);
    const detail = triplanar(scan('rock_boulder_dry'), size * 0.42, p.add(vec3(7, 3, 11)), n, 0.45);
    const macro = clamp(blotch(p, 4.2).mul(0.55).add(0.5), 0, 1);

    let col = base.color.mul(vec3(...tint)).mul(mix(0.74, 1.20, macro)).mul(detail.height.mul(0.30).add(0.84));
    let rough = clamp(base.rough.add(roughBias), 0.06, 0.98);
    let norm = base.normal;

    // Vertical rainwater runoff stains under broken windows & roof beams
    const wallMask = float(1).sub(abs(n.y));
    const streak = smoothstep(0.06, 0.72, mx_noise_float(vec3(p.x.mul(2.8), p.y.mul(0.30), p.z.mul(2.8)))).mul(wallMask);
    col = mix(col, col.mul(vec3(0.40, 0.38, 0.35)), streak.mul(0.52));

    // Dark damp rising moisture along lower wall baseboards (y < 0.85m)
    const dampBase = smoothstep(0.90, 0.0, p.y).mul(0.52).mul(wallMask);
    col = mix(col, col.mul(0.48), dampBase);
    rough = mix(rough, rough.mul(0.65), dampBase);

    let surf = { color: col, height: base.height, normal: norm, rough, ao: base.ao };
    if (mossAmt > 0) {
      const mScan = triplanar(mossTex, 1.45, p, n, 0.95);
      const mAmt = clamp(smoothstep(1.15, 0.0, p.y).mul(0.55).add(blotch(p.add(13), 2.2).mul(0.5)).sub(0.56 - mossAmt), 0, 1);
      surf = layer(surf, { ...mScan, color: mScan.color.mul(vec3(0.48, 0.58, 0.28)), rough: float(0.92) }, mAmt, 3.4);
    }

    // Turbine Hall Floor: Afterlight-style glossy dark glazed emerald-slate ceramic tiles + broken concrete & wet mud!
    if (tiles) {
      const chip = triplanar(scan('concrete_floor_02'), 1.55, p, n, 1.2);
      const mud = triplanar(scan('brown_mud_leaves_01'), 1.40, p.add(vec3(3, 0, -5)), n, 1.1);
      const chipAmt = smoothstep(0.18, 0.54, blotch(p.add(vec3(5, 0, -9)), 3.0));
      const mudAmt = smoothstep(0.32, 0.68, blotch(p.add(vec3(-8, 0, 4)), 4.2));
      const groutDark = smoothstep(0.10, 0.44, surf.ao);
      surf = layer(
        { ...surf, color: surf.color.mul(vec3(0.32, 0.49, 0.46)).mul(groutDark.mul(0.52).add(0.48)), rough: clamp(surf.rough.mul(0.28), 0.06, 0.28) },
        { ...chip, color: chip.color.mul(vec3(0.34, 0.33, 0.31)), rough: float(0.84) },
        chipAmt.mul(0.78),
        4.5
      );
      surf = layer(surf, { ...mud, color: mud.color.mul(vec3(0.44, 0.38, 0.32)), rough: float(0.72) }, mudAmt.mul(0.69), 3.6);
    }

    // Courtyard Ground: Battlefield 6 dark wet rain-soaked asphalt + muddy vehicle ruts + crushed gravel!
    if (asphalt) {
      const mud = triplanar(scan('brown_mud_leaves_01'), 1.55, p, n, 1.25);
      const grav = triplanar(scan('gravel_floor_02'), 1.45, p.add(vec3(4, 0, 9)), n, 1.3);
      const mudWear = smoothstep(0.16, 0.56, blotch(p.add(vec3(-11, 0, 6)), 3.8));
      const gravWear = smoothstep(0.26, 0.64, blotch(p.add(vec3(8, 0, -7)), 2.9));
      surf = { ...surf, color: surf.color.mul(vec3(0.52, 0.51, 0.50)), rough: clamp(surf.rough.mul(0.82), 0.24, 0.88) };
      surf = layer(surf, { ...mud, color: mud.color.mul(vec3(0.52, 0.44, 0.36)), rough: float(0.64) }, mudWear.mul(0.52), 3.4);
      surf = layer(surf, { ...grav, color: grav.color.mul(0.48) }, gravWear.mul(0.42), 3.2);
      const stripe = smoothstep(0.13, 0.06, abs(abs(p.x).sub(9.6))).mul(smoothstep(0.36, 0.48, sin(p.z.mul(1.8)).mul(0.5).add(0.5)));
      surf.color = mix(surf.color, vec3(0.42, 0.32, 0.11).mul(surf.ao), stripe.mul(0.34));
    }

    if (weathered) {
      const along = abs(n.x).greaterThan(0.5).select(p.z, p.x);
      const grain = texture(plaster, vec2(along.div(8.25).add(p.x.mul(0.054)),p.y.div(10.8)));
      const wear = smoothstep(0.12, 0.82, macro).mul(0.26).add(0.65);
      surf.color = mix(surf.color, grain.rgb.mul(0.76).mul(surf.ao), wear);
    }

    // Industrial Warehouse Cladding: 3D vertical corrugated steel siding ribs + weathered rust under eaves!
    if (corrugated) {
      const horizCoord = p.z.add(p.x);
      const ribWave = sin(horizCoord.mul(24.0));
      const ribNormalShift = sin(horizCoord.mul(24.0).add(1.5708)).mul(0.38).mul(wallMask);
      const ribShade = ribWave.mul(0.18).add(0.86);
      const eaveRust = smoothstep(5.4, 7.6, p.y).mul(blotch(p, 2.2).mul(0.5).add(0.5)).mul(wallMask);
      surf.color = mix(surf.color.mul(ribShade), vec3(0.38, 0.22, 0.13), eaveRust.mul(0.55));
      surf.normal = normalize(surf.normal.add(vec3(float(0), float(0), ribNormalShift)));
      surf.rough = clamp(surf.rough.sub(0.12), 0.22, 0.86);
    }

    const floor = tiles || asphalt || slab;
    const wet = floor ? puddleMask(p,n,surf.height) : float(0);
    return buildNodeMat(giU, surf, {wetness:wet, floor});
  };

  const makeForgedMat = (scanName, size, tint, { rustAmt = 0.32, metalVal = 0.0, roughBias = 0.0, bump = 1.1, pillar = false, instanced = false, useMask = true, wetVal = 0.16 } = {}) => {
    const id = instanced ? hash(instanceIndex).toVarying() : float(0.27);
    const mp = p.add(vec3(id.mul(13), id.mul(5), id.mul(17))).toVar();
    const m = useMask ? vMask : vec3(1, 0.5, 0.5);
    const crease = float(1).sub(smoothstep(0.20, 0.86, m.r)).toVar();
    const edge = smoothstep(0.55, 0.89, m.g).toVar();

    const base = triplanar(scan(scanName), size, mp, n, bump);
    let col = base.color.mul(vec3(...tint)).mul(m.b.mul(0.16).add(id.mul(0.14)).add(0.84));
    // Deep soot/dirt in Cycles baked cavities + worn chipped highlights along beveled edges!
    col = mix(col, col.mul(vec3(0.24, 0.22, 0.20)), crease.mul(0.78));
    col = mix(col, col.mul(1.36).add(0.025), edge.mul(0.52));

    if (pillar) {
      const side = abs(n.x).greaterThan(0.6).select(p.z,p.x);
      const damage = texture(plaster,vec2(side.mul(0.21).add(id.mul(3)),p.y.mul(0.103)));
      const stripe = smoothstep(0.1,0.065,abs(p.y.sub(2.06))).mul(smoothstep(0.28,0.55,base.height));
      col = mix(col.mul(0.28).add(damage.rgb.mul(0.43)),vec3(0.66,0.28,0.052),stripe);
      col = col.mul(smoothstep(0,1.55,p.y).mul(0.65).add(0.35));
    }
    let surf = { color: col, height: base.height, normal: base.normal, rough: clamp(base.rough.add(roughBias), 0.08, 0.98), ao: base.ao };
    let metal = float(metalVal);

    if (rustAmt > 0) {
      const rust = triplanar(scan('rust_coarse_01'), size * 0.82, mp, n, 1.1);
      const rMask = clamp(crease.mul(0.85).add(blotch(mp, 1.1).mul(0.65)).sub(0.54 - rustAmt * 0.65).sub(edge.mul(0.35)), 0, 1);
      surf = layer(surf, { ...rust, color: rust.color.mul(vec3(0.76, 0.48, 0.34)), rough: float(0.88) }, rMask, 3.2);
      metal = mix(metal, float(0.06), surf.k);
    }
    return buildNodeMat(giU, surf, { metal, occlusion: m.r.mul(0.85).add(0.15), wetness: float(wetVal), useLightmap: false });
  };

  return {
    // Lightmapped Arena Architecture (tight 1.35m–1.80m 2K PolyHaven PBR scans!)
    asphalt:       makeArchMat('asphalt_04', 1.60, [0.90, 0.90, 0.92], { asphalt: true, mossAmt: 0.10, bump: 1.35 }),
    tile_teal:     makeArchMat('large_floor_tiles_02', 2.55, [0.74, 0.90, 0.88], { tiles: true, mossAmt: 0.12, bump: 0.85 }),
    tile_ivory:    makeArchMat('concrete_floor_02', 1.45, [0.64, 0.61, 0.57], { roughBias: -0.06, mossAmt: 0.18, bump: 1.05 }),
    concrete:      makeArchMat('concrete_floor_02', 1.55, [0.68, 0.66, 0.63], { mossAmt: 0.22, bump: 1.20 }),
    concrete_dark: makeArchMat('concrete_panels', 1.85, [0.42, 0.41, 0.39], { mossAmt: 0.08, bump: 1.10 }),
    plaster:       makeArchMat('concrete_wall_008', 3.8, [0.78, 0.74, 0.67], { weathered:true, mossAmt: 0.20, bump: 0.85 }),
    dock_floor:    makeArchMat('concrete_floor_02', 2.35, [0.68, 0.66, 0.63], { slab:true, bump:1.10 }),
    brick:         makeArchMat('concrete_wall_006', 1.55, [0.72, 0.44, 0.35], { mossAmt: 0.26, bump: 1.35 }),
    metal_steel:   makeArchMat('concrete_panels', 1.75, [0.64, 0.67, 0.71], { corrugated: true, roughBias: -0.06, mossAmt: 0.0, bump: 0.85 }),
    metal_rust:    makeArchMat('rusty_metal_02', 1.45, [0.68, 0.46, 0.34], { roughBias: 0.0, mossAmt: 0.0, bump: 1.15 }),

    // Blender-Forged Architectural Columns, Battlefield Cover Props & Skyline Structures
    prop_pillar:        makeForgedMat('concrete_wall_008', 1.35, [0.74, 0.72, 0.68], { pillar:true, rustAmt: 0.12, metalVal: 0.0, roughBias: 0.06, bump: 1.25, instanced: true }),
    prop_container_org: makeForgedMat('concrete_panels', 1.45, [1.05, 0.40, 0.15], { rustAmt: 0.42, metalVal: 0.08, roughBias: -0.08, bump: 0.75 }),
    prop_container_blu: makeForgedMat('concrete_panels', 1.45, [0.22, 0.50, 0.72], { rustAmt: 0.40, metalVal: 0.08, roughBias: -0.08, bump: 0.75 }),
    prop_sandbag:       makeForgedMat('rough_linen', 0.46, [0.32, 0.26, 0.17], { rustAmt: 0.0, metalVal: 0.0, roughBias: 0.18, bump: 1.35, instanced: true, wetVal: 0.18 }),
    prop_pallet:        makeForgedMat('weathered_brown_planks', 0.90, [0.72, 0.60, 0.45], { rustAmt: 0.0, metalVal: 0.0, roughBias: 0.10, bump: 1.25, instanced: true }),
    prop_crate:         makeForgedMat('weathered_brown_planks', 1.05, [0.68, 0.56, 0.42], { rustAmt: 0.0, metalVal: 0.0, roughBias: 0.08, bump: 1.20, instanced: true }),
    prop_culvert:       makeForgedMat('concrete_floor_02', 1.25, [0.74, 0.72, 0.68], { rustAmt: 0.08, metalVal: 0.0, roughBias: 0.08, bump: 1.25, instanced: true, wetVal: 0.20 }),
    prop_cinderblock:   makeForgedMat('concrete_wall_006', 1.15, [0.72, 0.70, 0.66], { rustAmt: 0.0, metalVal: 0.0, roughBias: 0.10, bump: 1.30, instanced: true, wetVal: 0.18 }),
    prop_drum:          makeForgedMat('rusty_metal_02', 0.95, [0.72, 0.40, 0.24], { rustAmt: 0.50, metalVal: 0.35, roughBias: -0.04, instanced: true }),
    prop_bunker:        makeForgedMat('concrete_panels', 1.25, [0.46, 0.48, 0.42], { rustAmt: 0.38, metalVal: 0.22, roughBias: 0.02 }),
    prop_turbine:       makeForgedMat('green_metal_rust', 1.20, [0.58, 0.56, 0.50], { rustAmt: 0.48, metalVal: 0.48, roughBias: -0.06 }),
    prop_steel_detail:  makeForgedMat('rusty_metal_02', 1.20, [0.44, 0.45, 0.47], { rustAmt: 0.35, metalVal: 0.52, roughBias: -0.04, useMask: false }),
    prop_crane:         makeForgedMat('rusty_metal_02', 2.20, [0.88, 0.64, 0.18], { rustAmt: 0.32, metalVal: 0.35, roughBias: 0.04, wetVal: 0.0 }),
    prop_tower:         makeForgedMat('concrete_panels', 2.80, [0.64, 0.62, 0.59], { rustAmt: 0.10, metalVal: 0.0, roughBias: 0.10, wetVal: 0.0 }),
  };
}

export function albedoColorFor(matId, target) {
  const a = MAT_ALBEDO[matId] || [0.4, 0.4, 0.4];
  return target.setRGB(a[0], a[1], a[2]);
}
