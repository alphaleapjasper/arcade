// Where the picture is taken from: the driver's eye, the bonnet, behind the car, trackside towers and the paddock.
import * as THREE from 'three/webgpu';

const a = new THREE.Vector3(), b = new THREE.Vector3(), u = new THREE.Vector3(), q = new THREE.Quaternion(), m = new THREE.Matrix4();
export const VIEWS = ['cockpit', 'bonnet', 'chase', 'far'];

export class Cams {
  constructor(film, world) { this.film = film; this.world = world; this.cam = film.camera; this.pos = new THREE.Vector3(); this.look = new THREE.Vector3(); this.fresh = true; this.lag = { x: 0, y: 0, z: 0, yaw: 0 }; this.t = 0; this.shake = 0; this.tv = -1; }

  cut() { this.fresh = true; }

  /** @param {string} view @param {import('./carview.js').CarView} v @param {import('./car.js').Car} car */
  update(view, v, car, dt, { calm = false, back = false } = {}) {
    this.film.blur.value = 0;                                  // pixels of lens blur: none where you drive by what is far off
    if (back) return this.behind(v);
    const c = this.cam; this.t += dt; const speed = Math.abs(car.vx), L = this.lag, s = 1 - Math.exp(-dt * 7), bump = calm ? 0.25 : 1;
    // the head is thrown about by the car
    L.x += ((-car.ay) * 0.0024 - L.x) * s; L.z += (-car.ax * 0.0030 - L.z) * s; L.y += (-car.az * 0.0016 - L.y) * Math.min(1, dt * 14); L.yaw += (car.steer * 0.55 - L.yaw) * (1 - Math.exp(-dt * 4));
    this.shake = Math.max(this.shake * Math.exp(-dt * 5), Math.min(1, car.hit / 14));
    const hum = (speed / 80) ** 2 * 0.0016 * bump + this.shake * 0.05, jx = Math.sin(this.t * 71) * hum, jy = Math.sin(this.t * 93 + 1) * hum, rough = car.w.some((w) => w.kind === 1 || w.kind === 2 || w.kind === 3) ? Math.min(1, speed / 30) * 0.006 * bump : 0;
    const body = v.body; body.updateWorldMatrix(true, false);
    if (view === 'cockpit' || view === 'bonnet' || view === 'nose') {
      const inside = view === 'cockpit';
      if (inside) a.set(L.x * 9 * bump * 0.10 + jx, 0.905 + L.y * bump + jy + rough * Math.sin(this.t * 57), 0.27 + 0.095 + L.z * bump); else if (view === 'bonnet') a.set(0, 0.985 + jy * 0.4, 1.62); else a.set(0, 0.42, 2.36);
      c.position.copy(a).applyMatrix4(body.matrixWorld);
      b.set(inside ? Math.sin(L.yaw * 0.62) : L.yaw * 0.18, inside ? -0.118 : -0.055, 1); b.transformDirection(body.matrixWorld);
      u.set(0, 1, 0).transformDirection(body.matrixWorld).lerp(a.set(0, 1, 0), inside ? 0.35 : 0.1).normalize();
      m.lookAt(c.position, b.add(c.position), u); c.quaternion.setFromRotationMatrix(m);
      this.film.lens(inside ? 56 : 54, inside ? 0.05 : 0.08);
      this.film.focus.value = 12; this.fresh = true; return;
    }
    if (view === 'chase' || view === 'far') {
      const far = view === 'far', back = far ? 7.6 : 5.35, up = far ? 2.35 : 1.62, r = v.root;
      // it swings a little wide of the way the car points, toward where it is going
      const slip = Math.atan2(car.vy, Math.max(8, speed)) * 0.55, yaw = r.rotation.y + slip;
      if (this.fresh) { this.yaw = yaw; this.lift = r.position.y; this.far = back; this.fresh = false; }
      let d = yaw - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * (1 - Math.exp(-dt * 6.5)); this.lift += (r.position.y - this.lift) * (1 - Math.exp(-dt * 9));
      const stretch = THREE.MathUtils.clamp(car.ax * 0.018, -0.35, 0.22); this.far += (back + stretch - this.far) * (1 - Math.exp(-dt * 4));
      a.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); c.position.set(r.position.x - a.x * this.far, this.lift + up, r.position.z - a.z * this.far);
      const floor = this.world.height(c.position.x, -c.position.z) + 0.35; if (c.position.y < floor) c.position.y = floor;
      c.position.y += (jy * 3 + rough * Math.sin(this.t * 57)) * 1.2; c.position.x += jx * 3;
      b.set(r.position.x + a.x * 3.4, this.lift + 0.86, r.position.z + a.z * 3.4); c.up.set(Math.sin(L.x) * 0.5 * a.z, 1, 0).normalize(); c.lookAt(b); c.up.set(0, 1, 0);
      this.film.lens((far ? 48 : 50) + Math.min(9, speed * 0.11)); this.film.focus.value = this.far; this.film.blur.value = Math.max(0, 0.8 - speed * 0.04); return;
    }
    this.trackside(v, car, dt);
  }

  /** A look over the shoulder. */
  behind(v) { const b = v.body; b.updateWorldMatrix(true, false); this.cam.position.set(0, 1.32, -2.2).applyMatrix4(b.matrixWorld); a.set(0, -0.07, -1).transformDirection(b.matrixWorld).add(this.cam.position); this.cam.up.set(0, 1, 0); this.cam.lookAt(a); this.film.lens(58); this.fresh = true; }

  /** Long lenses at the trackside, panning with the car and handing over as it passes. */
  trackside(v, car, dt) {
    const T = this.world.track, c = this.cam, s = car.at.s, every = 230, k = Math.floor(((s + 70) % T.lap) / every);
    if (k !== this.tv || this.fresh) {
      this.tv = k; this.fresh = false; const at = (k + 0.42) * every, p = {}; let side = Math.sin(k * 12.9) > 0 ? 1 : 0; const i = Math.floor((at % T.lap) / T.ds); if (T.pit[i] > 0.3) side = 0;
      const d = (side ? 1 : -1) * (T.wall[side][i] + (k % 3 === 0 ? -1.6 : 1.4)); T.point(at, d, p); this.pos.set(p.x, this.world.made(p.i, d) + (k % 3 === 0 ? 0.75 : 1 + (k * 37 % 5) * 0.9), -p.y); this.look.copy(v.root.position); this.zoom = 30;
    }
    a.copy(v.root.position); a.y += 0.55; this.look.lerp(a, 1 - Math.exp(-dt * 16)); c.position.copy(this.pos); c.position.y += Math.sin(this.t * 1.3) * 0.01; c.up.set(0, 1, 0); c.lookAt(this.look);
    const dist = c.position.distanceTo(a); this.zoom += (THREE.MathUtils.clamp(2 * Math.atan(3.6 / dist) * 57.3, 6, 46) - this.zoom) * (1 - Math.exp(-dt * 3)); this.film.lens(this.zoom, 0.3); this.film.focus.value = dist; this.film.blur.value = 2;
  }

  /** Circling a standing car, for the garage and the title. */
  orbit(v, ang, { r = 5.6, h = 1.05, aim = 0.62, fov = 34 } = {}) { const p = v.root.position, w = v.root.rotation.y + ang; this.cam.position.set(p.x + Math.sin(w) * r, p.y + h, p.z + Math.cos(w) * r); this.cam.up.set(0, 1, 0); this.cam.lookAt(p.x, p.y + aim, p.z); this.film.lens(fov); this.film.focus.value = r; this.film.blur.value = 2.4; this.fresh = true; }
}
void q;
