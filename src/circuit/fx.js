// Smoke, dust, gravel, sparks and rain. Each kind is one instanced mesh with a ring of particles; the shader moves them
// from where and when they were born, so nothing is touched on the CPU after that.
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, exp, float, fract, max, mix, positionGeometry, pow, screenUV, sin, smoothstep, texture, time, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';

const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };

/** A ring of particles: born with place, time, speed, size, life and shade. */
class Ring {
  constructor(n, material, scene, order) {
    this.n = n; this.i = 0; const g = this.g = quad();
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4).fill(-999), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); this.c = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    for (const x of [this.a, this.b, this.c]) x.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aA', this.a); g.setAttribute('aB', this.b); g.setAttribute('aC', this.c); g.instanceCount = n;
    this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; scene.add(this.mesh);
  }
  add(x, y, z, t, vx, vy, vz, size, life, shade, spin, k = 0) { const i = this.i = (this.i + 1) % this.n; this.a.setXYZW(i, x, y, z, t); this.b.setXYZW(i, vx, vy, vz, size); this.c.setXYZW(i, life, shade, spin, k); this.dirty = true; }
  flush() { if (!this.dirty) return; this.dirty = false; this.a.needsUpdate = this.b.needsUpdate = this.c.needsUpdate = true; }
}

export class Effects {
  constructor(film, world) {
    this.film = film; this.world = world; this.now = uniform(0); this.sunny = uniform(new THREE.Color(1, 1, 1)); this.shade = uniform(new THREE.Color(0.5, 0.5, 0.5)); const many = [0.35, 0.7, 1][film.tier], noise = world.ground.noise;
    const info = world.data.sky.info; this.shade.value.setRGB(...info.sky).multiplyScalar(0.30); this.sunny.value.setRGB(...info.sun).multiplyScalar(info.power * 0.13);
    // ---- soft things: tyre smoke, dust, gravel dust, spray
    const soft = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, premultipliedAlpha: true, fog: false });
    const A = attribute('aA', 'vec4'), B = attribute('aB', 'vec4'), C = attribute('aC', 'vec4'), age = this.now.sub(A.w), f = age.div(C.x.max(0.01)), alive = f.greaterThanEqual(0).and(f.lessThan(1)).select(1, 0);
    const drag = float(1.7), run = float(1).sub(exp(age.mul(drag).negate())).div(drag), at = vec3(A.x.add(B.x.mul(run)).add(age.mul(0.5)), A.y.add(B.y.mul(run)).add(age.mul(0.16)), A.z.add(B.z.mul(run)));
    const grown = B.w.mul(mix(float(0.35), float(2.6), pow(f.clamp(0, 1), 0.55))), turn = C.z.add(age.mul(C.z.sub(3)).mul(0.24)), cx = positionGeometry.x.mul(turn.cos()).sub(positionGeometry.y.mul(turn.sin())), cy = positionGeometry.x.mul(turn.sin()).add(positionGeometry.y.mul(turn.cos()));
    soft.vertexNode = Fn(() => { const v = cameraViewMatrix.mul(vec4(at, 1)).toVar(); v.xy.addAssign(vec2(cx, cy).mul(grown).mul(alive)); return cameraProjectionMatrix.mul(v); })();
    const n1 = texture(noise, uv().mul(0.45).add(C.z.mul(0.13)).add(age.mul(0.03).toVarying())), r = uv().sub(0.5).length().mul(2), body = smoothstep(1, 0.15, r.add(n1.r.sub(0.5).mul(0.9))).mul(n1.g.mul(0.7).add(0.45));
    const tint = mix(vec3(0.80, 0.81, 0.84), vec3(0.50, 0.40, 0.28), C.w.toVarying().clamp(0, 1)), wall = this.soft(float(0.7));
    const lit = tint.mul(this.shade.add(this.sunny.mul(mix(float(0.35), float(1), uv().y.add(n1.b.sub(0.5).mul(0.5)))))), op = body.mul(C.y.toVarying()).mul(pow(float(1).sub(f.toVarying().clamp(0, 1)), 1.5)).mul(smoothstep(0, 0.06, f.toVarying())).mul(wall).clamp(0, 0.95);
    soft.outputNode = vec4(lit.mul(op), op); this.puffs = new Ring(Math.round(900 * many), soft, film.fx, 2);
    // ---- hard bright things: sparks, streaked along their flight
    const hot = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), fall = vec3(A.x.add(B.x.mul(age)), A.y.add(B.y.mul(age)).sub(age.mul(age).mul(4.9)), A.z.add(B.z.mul(age))), v = vec3(B.x, B.y.sub(age.mul(9.8)), B.z);
    hot.vertexNode = Fn(() => { const p = cameraViewMatrix.mul(vec4(vec3(fall.x, max(fall.y, C.w.add(0.02)), fall.z), 1)).toVar(), d = cameraViewMatrix.mul(vec4(v, 0)).xyz.toVar(), l = d.xy.length().max(0.01), e = d.xy.div(l), len = l.mul(0.016).add(0.02); p.xy.addAssign(e.mul(positionGeometry.y.mul(len)).add(vec2(e.y.negate(), e.x).mul(positionGeometry.x.mul(B.w))).mul(alive)); return cameraProjectionMatrix.mul(p); })();
    hot.colorNode = mix(vec3(9, 5.4, 2.2), vec3(5, 1.1, 0.16), f.toVarying().clamp(0, 1)).mul(smoothstep(1, 0.2, uv().x.sub(0.5).abs().mul(2))).mul(float(1).sub(f.toVarying()).clamp(0, 1)); this.sparks = new Ring(Math.round(500 * many), hot, film.fx, 3);
    if (film.wet.value > 0) this.rain(many);
    this.t = 0;
  }

  /** Fade where a puff meets something solid, so it doesn't cut a hard edge. */
  soft(range, spot = attribute('aA', 'vec4').xyz) { const d = this.film.depth; if (!d) return float(1); const near = uniform(this.film.camera.near).onRenderUpdate(() => this.film.camera.near), far = uniform(this.film.camera.far), behind = near.mul(far).div(far.sub(d.sample(screenUV).r.mul(far.sub(near)))), here = spot.sub(cameraPosition).length().toVarying(); return behind.sub(here).add(range).div(0.7).clamp(0, 1); }

  /** Falling rain: streaks in a box that travels with the camera. */
  rain(many) {
    const g = quad(), n = Math.round(5200 * many), s = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) s[i] = Math.random(); g.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 4)); g.instanceCount = n;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, premultipliedAlpha: true, fog: false }), S = attribute('aS', 'vec4'), box = vec3(26, 13, 26), speed = float(9.5).add(S.w.mul(2.5)), drop = vec3(S.x.mul(26).add(time.mul(1.1)), S.y.mul(13).sub(time.mul(speed)), S.z.mul(26)), rel = fract(drop.sub(cameraPosition).div(box).add(0.5)).sub(0.5).mul(box), p = cameraPosition.add(rel);
    this.move = uniform(new THREE.Vector3());
    m.vertexNode = Fn(() => { const a = cameraViewMatrix.mul(vec4(p, 1)).toVar(), d = cameraViewMatrix.mul(vec4(vec3(1.1, speed.negate(), 0).sub(this.move), 0)).xyz.toVar(), b = a.xyz.add(d.mul(0.016)).toVar(), dir = b.xy.div(b.z.negate().max(0.2)).sub(a.xy.div(a.z.negate().max(0.2))).toVar(), l = dir.length().max(1e-4), side = vec2(dir.y.negate(), dir.x).div(l), q = mix(a.xyz, b, positionGeometry.y.add(0.5)).toVar(); q.xy.addAssign(side.mul(positionGeometry.x).mul(0.0060)); return cameraProjectionMatrix.mul(vec4(q, 1)); })();
    const o = smoothstep(1, 0, uv().x.sub(0.5).abs().mul(2)).mul(0.34).mul(smoothstep(0.4, 1.6, rel.length().toVarying())).mul(this.soft(float(0), p)); m.outputNode = vec4(this.shade.mul(1.5).mul(o), o); const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; this.film.fx.add(mesh); this.drops = mesh;
  }

  /** Feed the effects from what the tyres are doing. */
  update(cars, dt, eye, calm = 1) {
    this.now.value += dt; const t = this.now.value, wet = this.film.wet.value > 0; this.t += dt; const step = this.t > 0.022; if (step) this.t = 0;
    for (const { car, view } of cars) {
      const away = view.away; if (away > 170 || !view.root.visible) continue; const v = Math.abs(car.vx), few = away > 60 ? 0.35 : 1;
      if (step) for (let i = 0; i < 4; i++) {
        const w = car.w[i], x = w.x, z = -w.y, y = w.z + 0.10, cy = Math.cos(car.yaw), sy = Math.sin(car.yaw), bx = -cy * v * 0.10, bz = sy * v * 0.10; if (Math.random() > few) continue;
        const slip = w.slide * Math.min(1, w.load / 2500);
        if (w.kind < 2 && !wet && slip > 0.42) this.puffs.add(x, y, z, t, bx + rnd(1.2), 0.5 + Math.random() * 0.8, bz + rnd(1.2), 0.65, 1.3 + Math.random() * 0.9, Math.min(0.42, (slip - 0.32) * 0.34) * calm, Math.random() * 6.3, 0);
        else if (w.kind === 2 && v > 6) this.puffs.add(x, y, z, t, bx + rnd(2), 0.9 + Math.random(), bz + rnd(2), 0.6, 0.9 + Math.random() * 0.6, Math.min(0.30, v * 0.006), Math.random() * 6.3, wet ? 0.6 : 0.85);
        else if (w.kind === 3 && v > 3) { this.puffs.add(x, y, z, t, bx + rnd(2.6), 1.4 + Math.random() * 1.5, bz + rnd(2.6), 0.9, 1.6 + Math.random(), Math.min(0.6, 0.12 + v * 0.016), Math.random() * 6.3, 1); }
        if (wet && w.kind !== 3 && v > 14 && i > 1) this.puffs.add(x + rnd(0.3), y + 0.1, z + rnd(0.3), t, cy * v * 0.42 + rnd(1.6), 1.6 + Math.random() * v * 0.035, -sy * v * 0.42 + rnd(1.6), 0.85, 0.75 + Math.random() * 0.5, Math.min(0.30, (v - 10) * 0.0058), Math.random() * 6.3, 0);
      }
      // the floor striking the road over a crest or a kerb
      if (car.w.some((w) => w.comp > 0.043) && v > 34 && Math.random() < 0.5) this.shower(car.x - Math.cos(car.yaw) * 1.9, car.w[2].z + 0.04, -(car.y - Math.sin(car.yaw) * 1.9), car, 3);
    }
    this.puffs.flush(); this.sparks.flush(); eye;
  }

  shower(x, y, z, car, n) { const t = this.now.value, vx = (Math.cos(car.yaw) * car.vx) * 0.72, vz = -(Math.sin(car.yaw) * car.vx) * 0.72; for (let i = 0; i < n; i++) this.sparks.add(x + rnd(0.5), y, z + rnd(0.5), t, vx + rnd(4), 0.6 + Math.random() * 2.6, vz + rnd(4), 0.011 + Math.random() * 0.012, 0.25 + Math.random() * 0.55, 0, 0, y); }

  /** A blow: sparks off steel, dust off the wall. */
  hit(car, v, wall) { const cy = Math.cos(car.yaw), sy = Math.sin(car.yaw), side = wall ? (car.at.d > 0 ? -1 : 1) : 1, x = car.x - sy * side * 1.0, y = car.w[0].z + 0.45, z = -(car.y + cy * side * 1.0); this.shower(x, y, z, car, Math.min(26, 4 + v * 2.4 | 0)); if (v > 5) for (let i = 0; i < 6; i++) this.puffs.add(x + rnd(0.6), y, z + rnd(0.6), this.now.value, rnd(3), 1 + Math.random() * 2, rnd(3), 0.8, 1 + Math.random(), 0.3, Math.random() * 6.3, 0.5); this.puffs.flush(); this.sparks.flush(); }
}
const rnd = (k) => (Math.random() - 0.5) * k;
void sin;
