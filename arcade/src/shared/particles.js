// Shared effects: additive glowing particles with gravity, and two soft sprite textures.
import * as THREE from 'three';

// ------------------------------------------------------------------ particles
/** Additive glowing points with gravity: blasts, crate splinters, pickups. */
export class Particles {
  constructor(max) {
    this.max = max;
    this.n = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.base = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.span = new Float32Array(max);
    this.grav = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.2, map: dotTexture(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    }));
    this.points.frustumCulled = false;
    geo.setDrawRange(0, 0);
    this.c = new THREE.Color();
  }

  clear() { this.n = 0; this.points.geometry.setDrawRange(0, 0); }

  add(x, y, z, vx, vy, vz, color, life, grav = 9) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.c.set(color).multiplyScalar(2.2);
    this.base.set([this.c.r, this.c.g, this.c.b], i * 3);
    this.life[i] = this.span[i] = life;
    this.grav[i] = grav;
  }

  burst(x, y, z, n, colors, speed, life, grav = 4) {
    for (let j = 0; j < n; j++) {
      const a = Math.random() * Math.PI * 2, up = Math.random();
      const s = speed * (0.35 + Math.random() * 0.65);
      this.add(x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4,
        Math.cos(a) * s * (1 - up * 0.5), up * s * 0.9 + 1, Math.sin(a) * s * (1 - up * 0.5),
        colors[j % colors.length], life * (0.6 + Math.random() * 0.6), grav);
    }
  }

  ring(x, y, z, n, color) {
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2;
      this.add(x, y, z, Math.cos(a) * 2.6, 1.6, Math.sin(a) * 2.6, color, 0.55, 3);
    }
  }

  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        // swap the last one in
        const last = --this.n;
        if (i !== last) {
          for (const a of [this.pos, this.vel, this.base]) a.copyWithin(i * 3, last * 3, last * 3 + 3);
          this.life[i] = this.life[last]; this.span[i] = this.span[last]; this.grav[i] = this.grav[last];
        }
        continue;
      }
      const j = i * 3;
      this.vel[j + 1] -= this.grav[i] * dt;
      const drag = Math.exp(-dt * 2.2);
      this.vel[j] *= drag; this.vel[j + 2] *= drag;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] = Math.max(0.03, this.pos[j + 1] + this.vel[j + 1] * dt);
      this.pos[j + 2] += this.vel[j + 2] * dt;
      const k = this.life[i] / this.span[i];
      this.col[j] = this.base[j] * k; this.col[j + 1] = this.base[j + 1] * k; this.col[j + 2] = this.base[j + 2] * k;
      i++;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ small textures
let dotTex, glowTex;
export function dotTexture() {
  if (dotTex) return dotTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,0.8)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return (dotTex = new THREE.CanvasTexture(c));
}
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,0.9)'); r.addColorStop(0.5, 'rgba(255,255,255,0.25)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return (glowTex = new THREE.CanvasTexture(c));
}
