// Light and smoke: pooled billboards, sword ribbons, bolts and brief lights. Everything is drawn
// premultiplied (colour already times its cover): fire adds light, smoke hides what is behind it.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraProjectionMatrix, cameraViewMatrix, cos, float, max, mix, mx_noise_float, positionGeometry, screenUV, sin, smoothstep, time, uniform, varying, vec2, vec3, vec4, getViewPosition,
} from 'three/tsl';

export const KIND = { glow: 0, smoke: 1, spark: 2, flame: 3, flake: 4, ring: 5 };
const premultiplied = (m) => Object.assign(m, { transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide });
const c1 = new THREE.Color(), c2 = new THREE.Color();
const pick = (v) => (Array.isArray(v) ? v[0] + (v[1] - v[0]) * Math.random() : v);

export class Sparks {
  constructor(stage, max_ = 1600) {
    this.max = max_; this.n = 0; this.live = [];
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = {};
    for (const k of ['aPos', 'aCol', 'aVel', 'aMisc']) { this.at[k] = new THREE.InstancedBufferAttribute(new Float32Array(max_ * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, this.at[k]); }
    g.instanceCount = 0;
    const m = premultiplied(new THREE.MeshBasicNodeMaterial());
    const pos = attribute('aPos', 'vec4'), col = attribute('aCol', 'vec4'), vel = attribute('aVel', 'vec4'), misc = attribute('aMisc', 'vec4');
    const quad = positionGeometry.xy;
    const view = Fn(() => {
      const c = cameraViewMatrix.mul(vec4(pos.xyz, 1)).toVar(), flat = misc.x.sub(5).abs().lessThan(0.5);
      const cr = cos(misc.y), sr = sin(misc.y), turned = vec2(quad.x.mul(cr).sub(quad.y.mul(sr)), quad.x.mul(sr).add(quad.y.mul(cr))).mul(pos.w);
      const v = cameraViewMatrix.mul(vec4(vel.xyz, 0)).xy, len = v.length(), dir = v.div(max(len, 1e-4)), along = vec2(dir.y, dir.x.negate()).mul(quad.x.mul(pos.w)).add(dir.mul(quad.y.mul(pos.w.add(len.mul(vel.w)))));
      const card = c.add(vec4(mix(turned, along, vel.w.greaterThan(0).select(float(1), float(0))), 0, 0));
      const lying = cameraViewMatrix.mul(vec4(pos.xyz.add(vec3(quad.x, 0, quad.y).mul(pos.w)), 1));
      return flat.select(lying, card);
    })();
    m.vertexNode = cameraProjectionMatrix.mul(view);
    const vq = varying(quad), vc = varying(col), vm = varying(misc), vz = varying(view.z), size = varying(pos.w);
    const sceneZ = getViewPosition(screenUV, stage.depth.sample(screenUV).r, uniform(stage.camera.projectionMatrixInverse)).z;
    m.colorNode = Fn(() => {
      const r = vq.length(), kind = vm.x, life = vm.z, seed = vm.w, soft = smoothstep(0, size.mul(0.6).add(0.05), vz.sub(sceneZ));
      const disc = smoothstep(1, 0, r), n = mx_noise_float(vec3(vq.mul(1.6).add(seed.mul(17)), time.mul(0.5).add(seed.mul(9)))), n2 = mx_noise_float(vec3(vq.x.mul(2.2).add(seed.mul(31)), vq.y.mul(1.3).sub(time.mul(2.6)).add(seed.mul(7)), seed.mul(5)));
      const glow = disc.mul(disc).mul(disc);
      const smoke = smoothstep(0.1, 0.9, disc.add(n.mul(0.55)).mul(disc.mul(1.6).min(1)));
      const spark = smoothstep(1, 0.15, vq.x.abs()).mul(smoothstep(1, 0.2, vq.y.abs()));
      const lick = vq.x.abs().mul(1.25).add(vq.y.add(0.35).max(0).mul(0.5)), tongue = smoothstep(life.mul(0.8).add(0.16), life.mul(0.8).add(0.62), float(1).sub(vec2(lick, vq.y.mul(0.92)).length()).add(n2.mul(0.72)).mul(disc.mul(2.4).min(1)));
      const flake = smoothstep(0.9, 0.7, vq.x.abs().mul(1.4).add(vq.y.abs()));
      // a ring keeps a width of about half a metre however far it has spread
      const thin = float(0.42).div(max(size, 1.5)), band = smoothstep(float(1).sub(thin), float(1).sub(thin.mul(0.3)), r).mul(smoothstep(1, float(1).sub(thin.mul(0.12)), r)).mul(n.mul(0.8).add(0.8));
      const is = (k) => kind.sub(k).abs().lessThan(0.5);
      const shape = is(0).select(glow, is(1).select(smoke, is(2).select(spark, is(3).select(tongue, is(4).select(flake, band)))));
      const a = shape.mul(is(5).select(float(1), soft)).mul(smoothstep(0.5, 2.2, vz.negate())).toVar();     // nothing fills the lens
      // fire by temperature: deep red at the torn edge, orange through the body, pale gold at the heart
      const T = tongue.mul(float(1).sub(life.mul(0.55))).toVar(), fire = mix(vec3(0.55, 0.075, 0.004), mix(vec3(1.0, 0.36, 0.035), vec3(1.0, 0.74, 0.27), T.mul(T).mul(T)), T.mul(1.5).min(1)).mul(T.mul(1.6).add(0.25));
      const cover = is(1).or(is(4)).select(float(1), float(0));
      // what adds light carries no cover; what covers is lit by its own colour
      return vec4(is(3).select(fire.mul(vc.r.mul(0.62)), vc.rgb).mul(a).mul(vc.a), a.mul(vc.a).mul(cover));
    })();
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    stage.fx.add(this.mesh);
  }

  /** One particle. size, alpha: a number or [start, end]; color: hex or [start, end]. */
  add({ kind = KIND.glow, pos, vel = [0, 0, 0], size = 0.1, color = '#ffffff', glow = 1, alpha = 1, life = 1, drag = 0, grav = 0, spin = 0, stretch = 0, floor = null, swirl = 0 }) {
    if (this.live.length >= this.max) this.live.shift();
    c1.set(Array.isArray(color) ? color[0] : color); c2.set(Array.isArray(color) ? color[1] : color);
    const s = Array.isArray(size) ? size : [size, size], a = Array.isArray(alpha) ? alpha : [alpha, 0];
    this.live.push({ kind, x: pos[0], y: pos[1], z: pos[2], vx: vel[0], vy: vel[1], vz: vel[2], s0: s[0], s1: s[1], r0: c1.r * glow, g0: c1.g * glow, b0: c1.b * glow, r1: c2.r * glow, g1: c2.g * glow, b1: c2.b * glow, a0: a[0], a1: a[1], t: 0, life, drag, grav, rot: Math.random() * 6.28, spin, stretch, floor, seed: Math.random(), swirl });
  }

  /** Many at once: speed, life and size may be [min, max] through `each`. cone: 0 all round .. 1 straight along dir. */
  burst(n, { pos, dir = [0, 1, 0], cone = 0, speed = 1, spread = 0, life = 1, ...rest }) {
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, th = Math.random() * 6.283, q = Math.sqrt(1 - u * u);
      let x = q * Math.cos(th), y = u, z = q * Math.sin(th);
      x = x * (1 - cone) + dir[0] * cone; y = y * (1 - cone) + dir[1] * cone; z = z * (1 - cone) + dir[2] * cone;
      const L = Math.hypot(x, y, z) || 1, v = pick(speed);
      this.add({ ...rest, pos: [pos[0] + (Math.random() - 0.5) * spread, pos[1] + (Math.random() - 0.5) * spread * 0.6, pos[2] + (Math.random() - 0.5) * spread], vel: [x / L * v, y / L * v, z / L * v], life: pick(life) });
    }
  }

  update(dt, eye, wind) {
    const { aPos, aCol, aVel, aMisc } = this.at, L = this.live;
    let w = 0;
    for (const p of L) {
      p.t += dt / p.life;
      if (p.t >= 1) continue;
      const d = Math.exp(-p.drag * dt);
      p.vx = p.vx * d + (p.kind === 1 ? wind.x * dt * 0.5 : 0); p.vy = p.vy * d - p.grav * dt; p.vz = p.vz * d + (p.kind === 1 ? wind.y * dt * 0.5 : 0);
      if (p.swirl) { p.vx += Math.sin(p.t * 9 + p.seed * 40) * p.swirl * dt; p.vz += Math.cos(p.t * 8 + p.seed * 60) * p.swirl * dt; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt;
      if (p.floor != null && p.y < p.floor) { p.y = p.floor; p.vy *= -0.32; p.vx *= 0.6; p.vz *= 0.6; }
      L[w++] = p;
    }
    L.length = w;
    // far to near, so smoke covers what is behind it
    for (const p of L) p.far = (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2;
    L.sort((a, b) => b.far - a.far);
    L.forEach((p, i) => {
      const t = p.t, k = i * 4, fadeIn = Math.min(1, t * (p.kind === 1 ? 7 : 30)), s = p.s0 + (p.s1 - p.s0) * (1 - (1 - t) ** 2);
      aPos.array.set([p.x, p.y, p.z, s], k);
      aCol.array.set([p.r0 + (p.r1 - p.r0) * t, p.g0 + (p.g1 - p.g0) * t, p.b0 + (p.b1 - p.b0) * t, (p.a0 + (p.a1 - p.a0) * t) * fadeIn], k);
      aVel.array.set([p.vx, p.vy, p.vz, p.stretch], k);
      aMisc.array.set([p.kind, p.rot, t, p.seed], k);
    });
    for (const a of Object.values(this.at)) a.needsUpdate = true;
    this.mesh.geometry.instanceCount = L.length;
  }
}

/** A glowing strip through pairs of points: the path of a blade, or a bolt that fades. */
class Strip {
  constructor(scene, points, soft = false) {
    this.max = points;
    const g = new THREE.BufferGeometry(), idx = [];
    this.pos = new THREE.BufferAttribute(new Float32Array(points * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(points * 8), 4).setUsage(THREE.DynamicDrawUsage);
    const side = new Float32Array(points * 2).map((_, i) => (i % 2 ? 1 : -1));
    g.setAttribute('position', this.pos); g.setAttribute('tint', this.col); g.setAttribute('side', new THREE.BufferAttribute(side, 1));
    for (let i = 0; i < points - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx); g.setDrawRange(0, 0);
    const m = premultiplied(new THREE.MeshBasicNodeMaterial()), t = attribute('tint', 'vec4');
    const u = varying(attribute('side', 'float')), fade = soft ? float(1).sub(u.mul(u)).pow(2) : float(1);
    m.colorNode = vec4(t.rgb.mul(t.a).mul(fade), 0);
    m.depthTest = false;
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.visible = false;
    scene.add(this.mesh);
  }

  draw(rows) {
    const n = Math.min(rows.length, this.max);
    this.mesh.visible = n > 1;
    if (n < 2) return;
    rows.slice(-n).forEach(([a, b, col, ka, kb], i) => {
      this.pos.array.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
      this.col.array.set([col.r, col.g, col.b, ka, col.r, col.g, col.b, kb], i * 8);
    });
    this.pos.needsUpdate = this.col.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
  }
}

export class BladeTrail {
  constructor(scene) { this.strip = new Strip(scene, 40); this.rows = []; this.color = new THREE.Color('#ffb878'); }
  /** @param {boolean} on whether the blade is cutting */
  push(base, tip, on, hot = 0) { this.rows.push({ a: base.clone().lerp(tip, 0.45), b: tip.clone(), t: 0, on, hot }); }
  update(dt) {
    for (const r of this.rows) r.t += dt / 0.13;
    this.rows = this.rows.filter((r) => r.t < 1);
    this.strip.draw(this.rows.map((r) => { const k = r.on ? (1 - r.t) ** 2 : 0; return [r.a, r.b, r.hot ? HOT : COOL, k * 0.03, k * (r.hot ? 2.4 : 0.42)]; }));
  }
}
const HOT = new THREE.Color('#ff7a2a'), COOL = new THREE.Color('#d8dfee');

export class Bolts {
  constructor(scene, n = 10) { this.pool = Array.from({ length: n }, () => ({ strip: new Strip(scene, 34, true), t: 1 })); }
  /** A bolt through points. jag: how far it wanders; width in metres. */
  add(points, { color = '#ffd9a0', glow = 6, width = 0.06, jag = 0, life = 0.22 }, eye) {
    const b = this.pool.reduce((x, y) => (x.t >= y.t ? x : y)), line = [];
    points.slice(1).forEach((p, i) => { const s = points[i], n = jag ? 8 : 2; for (let k = i ? 1 : 0; k <= n; k++) { const q = s.clone().lerp(p, k / n); if (jag && k && k < n) q.add(new THREE.Vector3((Math.random() - 0.5) * jag, (Math.random() - 0.5) * jag, (Math.random() - 0.5) * jag)); line.push(q); } });
    b.t = 0; b.life = life; b.color = new THREE.Color(color).multiplyScalar(glow);
    b.rows = line.map((q, i) => { const d = line[Math.min(line.length - 1, i + 1)].clone().sub(line[Math.max(0, i - 1)]), s = d.cross(eye.clone().sub(q)).normalize().multiplyScalar(width); return [q.clone().add(s), q.clone().sub(s)]; });
  }
  update(dt) { for (const b of this.pool) { if (b.t >= 1) { b.strip.mesh.visible = false; continue; } b.t += dt / b.life; const k = Math.max(0, 1 - b.t) ** 1.5; b.strip.draw(b.rows.map(([p, q]) => [p, q, b.color, k, k])); } }
}

/** A few lights shared by every flash; the count never changes, so shaders never recompile. */
export class Flashes {
  constructor(scene, n) { this.pool = Array.from({ length: n }, () => { const l = new THREE.PointLight(0xffffff, 0, 9, 2); scene.add(l); return { l, t: 1, dur: 1, power: 0 }; }); }
  add(pos, color, power = 40, dur = 0.25, range = 9) { if (!this.pool.length) return; const f = this.pool.reduce((a, b) => (a.t >= b.t ? a : b)); f.l.position.set(...pos); f.l.color.set(color); f.l.distance = range; Object.assign(f, { t: 0, dur, power }); }
  update(dt) { for (const f of this.pool) { f.t = Math.min(1, f.t + dt / f.dur); f.l.intensity = f.power * (1 - f.t) ** 2; } }
}
