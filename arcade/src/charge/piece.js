// One piece on the 3D board, a port of game/charge/scripts/game/piece3d.gd: the same animation
// state (falling, bounce, squash, wiggle, flash, hint) and the same look.
import * as THREE from 'three';
import { PIECES } from './levels.js';
import {
  ORB_R, STONES, geo, orbMaterial, stoneMaterial, smogMaterial, gemMaterial, iceMaterial, haloMaterial, sharedMat, col,
} from './look.js';

const moveToward = (a, b, d) => (Math.abs(b - a) <= d ? b : a + Math.sign(b - a) * d);

export class Piece {
  constructor(board) {
    this.board = board;
    this.root = new THREE.Group();
    this.data = {};
    this.gx = 0; this.gy = 0; this.tx = 0; this.ty = 0; this.vy = 0;
    this.grow = 1; this.bounce = 0; this.land = 0; this.wiggle = 0; this.flash = 0;
    this.hint = false; this.chargeShown = 1;
    this.kind = '';
    this.t = Math.random() * 10;
    this.away = 0;
    this.dead = false;
    this.owned = [];          // materials made for this piece only (disposed with it)
    this.halo = new THREE.Mesh(geo('quad'), haloMaterial());
    this.halo.position.y = ORB_R;
    this.halo.renderOrder = 2;
    this.owned.push(this.halo.material);
    this.root.add(this.halo);
  }

  setCell(c, x, y, snap = true) {
    this.tx = x; this.ty = y;
    if (snap) { this.gx = x; this.gy = y; this.chargeShown = c.p || 1; }
    this.refresh(c);
  }

  // Rebuild the look when what the piece is changes (kind, colour, special, ice, hits left).
  refresh(c) {
    const key = [c.k || 'orb', c.c | 0 || 1, c.s | 0, c.ice | 0, c.hp == null ? 2 : c.hp].join('/');
    this.data = Object.assign({}, c);
    if (key === this.kind) return;
    const base = (k) => k.split('/').slice(0, 3).join('/');
    const rebuild = !this.body || base(key) !== base(this.kind);
    this.kind = key;
    if (rebuild) this.build(); else this.paintState();
  }

  add(parent, name, mat, pos) {
    // Symbols and charge dots are drawn instanced by the board: here they are only placeholders.
    if (name === 'pip' || name.startsWith('glyph')) {
      const mk = new THREE.Object3D();
      mk.userData.geo = name;
      mk.userData.mat = name === 'pip' ? 'pip_off' : 'glyph';
      if (pos) mk.position.copy(pos);
      parent.add(mk);
      this.marks.push(mk);
      return mk;
    }
    const m = new THREE.Mesh(geo(name), mat);
    if (pos) m.position.copy(pos);
    parent.add(m);
    return m;
  }

  build() {
    if (this.body) {
      this.root.remove(this.body);
      for (const m of this.owned.splice(1)) m.dispose();   // keep the halo's material
    }
    this.pips = []; this.marks = []; this.ring = null; this.ice = null; this.spin = null; this.iceMat = null;
    this.body = new THREE.Group();
    this.root.add(this.body);
    const d = this.data, k = d.k || 'orb';
    const seed = ((d.id | 0) % 97) * 0.37;
    const c = Math.min(Math.max(d.c | 0 || 1, 1), 5);
    const hu = this.halo.material.uniforms;
    hu.uTint.value.set(PIECES[c][1]);
    const shadow = this.board.shadows;
    if (k === 'orb') {
      const s = d.s | 0;
      const center = new THREE.Group();
      center.position.y = ORB_R;
      this.body.add(center);
      if (s === 2) {
        this.mat = gemMaterial(PIECES[c][1], 0.85, 0.45);
        this.spin = new THREE.Group();
        center.add(this.spin);
        const gem = this.add(this.spin, 'prism', this.mat, new THREE.Vector3(0, -0.42, 0));
        gem.scale.setScalar(1.15);
        gem.castShadow = shadow;
        hu.uTint.value.setRGB(1, 1, 1);
      } else {
        this.mat = orbMaterial(c);
        this.mat.userData.u.uSpecial.value = s;
        this.add(center, 'orb', this.mat).castShadow = shadow;
        const face = new THREE.Group();
        face.rotation.x = this.board.faceTilt;   // the symbol and dots lean toward the camera
        center.add(face);
        if (s === 0) {
          const g = this.add(face, 'glyph' + c, sharedMat('glyph'));
          g.rotation.x = -0.12;
          for (let i = 0; i < 3; i++) {
            const th = 0.98, ph = (i - 1) * 0.36;
            const dir = new THREE.Vector3(Math.sin(th) * Math.sin(ph), Math.cos(th), Math.sin(th) * Math.cos(ph));
            this.pips.push(this.add(face, 'pip', sharedMat('pip_off'), dir.multiplyScalar(ORB_R + 0.012)));
          }
        } else {
          this.ring = this.add(center, 'nova_ring', sharedMat('nova'));
          hu.uTint.value.set('#fff0b3');
        }
      }
      this.owned.push(this.mat);
      if ((d.ice | 0) > 0) {
        const thick = (d.ice | 0) > 1;
        this.iceMat = iceMaterial(thick);
        this.owned.push(this.iceMat);
        this.ice = this.add(this.body, thick ? 'ice2' : 'ice', this.iceMat);
        this.ice.renderOrder = 1;
        if (this.mat.userData.u.uFrozen) this.mat.userData.u.uFrozen.value = 1;
      }
    } else if (k === 'stone') {
      const thick = (d.hp == null ? 2 : d.hp) > 2 || !!d.thick;
      this.mat = stoneMaterial(seed, thick);
      this.owned.push(this.mat);
      const mi = this.add(this.body, STONES[(d.id | 0) % 3], this.mat);
      mi.rotation.y = seed * 5;
      mi.scale.setScalar(thick ? 1.08 : 1);
      mi.castShadow = shadow;
    } else if (k === 'spark') {
      this.mat = gemMaterial('#ffb52e', 0, 0.55);
      this.owned.push(this.mat);
      this.spin = new THREE.Group();
      this.spin.position.y = ORB_R;
      this.body.add(this.spin);
      const sp = this.add(this.spin, 'spark', this.mat, new THREE.Vector3(0, -0.42, 0));
      sp.scale.setScalar(1.15);
      sp.castShadow = shadow;
      hu.uTint.value.set('#ffb52e');
    } else {
      this.mat = smogMaterial(seed);
      this.owned.push(this.mat);
      const mi = this.add(this.body, 'smog', this.mat);
      mi.rotation.y = seed * 3;
      mi.scale.set(1.15, 1, 1.15);
    }
    this.paintState();
  }

  paintState() {
    if ((this.data.k || 'orb') === 'stone') this.mat.userData.u.uHp.value = this.data.hp == null ? 2 : this.data.hp;
    if (this.ice && !(this.data.ice | 0)) {
      this.body.remove(this.ice);
      this.ice = null;
      if (this.mat.userData.u.uFrozen) this.mat.userData.u.uFrozen.value = 0;
    }
  }

  moving() { return this.gy < this.ty - 0.001 || Math.abs(this.gx - this.tx) > 0.001; }

  // Lift off and fade, for sparks that reach the bottom.
  flyAway() { this.away = 0.0001; this.awayY = this.root.position.y; }

  step(dt) {
    this.t += dt;
    if (this.away > 0) {
      this.away += dt;
      const k = Math.min(1, this.away / 0.45);
      this.root.position.y = this.awayY + 2.2 * (1 - (1 - k) * (1 - k));
      this.root.scale.setScalar(1 - 0.8 * k * k);
      this.halo.material.uniforms.uStrength.value = 1.2 * (1 - k);
      this.halo.visible = true;
      if (k >= 1) this.dead = true;
      return;
    }
    if (this.gy < this.ty) {
      this.vy += 52 * dt;
      this.gy += this.vy * dt;
      if (this.gy >= this.ty) { this.gy = this.ty; this.vy = 0; this.land = 1; }
    } else { this.gy = this.ty; this.vy = 0; }
    this.gx = moveToward(this.gx, this.tx, dt * 12);
    this.bounce = Math.max(0, this.bounce - dt * 4);
    this.land = Math.max(0, this.land - dt * 5);
    this.wiggle = Math.max(0, this.wiggle - dt);
    this.flash = Math.max(0, this.flash - dt * 5);
    this.grow = Math.min(1, this.grow + dt * 4);
    this.chargeShown = moveToward(this.chargeShown, this.data.p || 1, dt * 8);

    // Pieces still above the board come in over the far edge: hidden until they reach it.
    const enter = Math.min(1, Math.max(0, this.gy + 1));
    const b = this.board;
    this.root.position.set(this.gx + b.ox + Math.sin(this.wiggle * 40) * this.wiggle * 0.12, (1 - enter) * 0.6, this.gy + b.oz);
    let k = this.grow * enter * (1 + Math.sin(this.bounce * Math.PI) * 0.18);
    if (this.hint) k *= 1 + 0.07 * Math.sin(this.t * 7);
    this.body.scale.set(k * (1 + this.land * 0.16), k * (1 - this.land * 0.2), k * (1 + this.land * 0.16));
    this.root.visible = k > 0.01;

    const d = this.data, kind = d.k || 'orb';
    const full = kind === 'orb' && (d.p | 0) === 3 && !(d.ice | 0);
    let glow = 0;
    if ((d.s | 0) > 0) glow = 0.85;
    else if (full) glow = 0.5 + 0.3 * Math.sin(this.t * 7);
    if (this.hint) glow = Math.max(glow, 0.7 + 0.3 * Math.sin(this.t * 7));
    if (kind === 'spark') glow = 0.45 + 0.1 * Math.sin(this.t * 4);
    const u = this.mat.userData.u;
    u.uFlash.value = this.flash;
    if (kind === 'orb' && (d.s | 0) !== 2) { u.uCharge.value = this.chargeShown; u.uGlow.value = glow; }
    if (this.iceMat) this.iceMat.userData.u.uFlash.value = this.flash;
    const strength = glow * 0.9 + this.flash * 0.6;
    this.halo.material.uniforms.uStrength.value = strength;
    this.halo.visible = strength > 0.004;          // most orbs are dark: skip their draw
    this.halo.scale.setScalar(1.7 * k);
    for (let i = 0; i < this.pips.length; i++) {
      const lit = Math.min(1, Math.max(0, this.chargeShown - i)) > 0.5;
      this.pips[i].userData.mat = lit ? 'pip_on' : 'pip_off';
    }
    if (this.ring) this.ring.rotation.set(0.5 + 0.2 * Math.sin(this.t * 1.3), this.t * 2.4, 0);
    if (this.spin) {
      this.spin.rotation.y = this.t * 1.6;
      if (kind === 'spark') this.spin.position.y = ORB_R + 0.04 * Math.sin(this.t * 2.2);
    }
  }

  dispose() {
    for (const m of this.owned) m.dispose();
    this.owned = [];
  }
}

export { col };
