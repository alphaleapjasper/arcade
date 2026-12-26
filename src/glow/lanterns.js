// The five lanterns: temple beacons of carved stone and tile, aged bronze, and a fire that burns brighter when it strikes.
import * as THREE from 'three/webgpu';
import { positionGeometry, smoothstep, uniform, vec3 } from 'three/tsl';
import { bronze, crystal, glass, hewn, ownPower, tiles, timber } from '../realm/materials.js';
import { parts } from '../realm/assets.js';
import { CELL } from './plan.js';

/** Light colour; how high the shot leaves (cells) and how far out, by level. */
export const LAMPS = {
  pulse: { color: '#7fdcff', high: [0.58, 0.63, 0.68], out: 0.18, turns: true }, arc: { color: '#b48cff', high: [1.02, 1.14, 1.26], out: 0 }, frost: { color: '#a5e2ff', high: [1.08, 1.22, 1.38], out: 0 },
  mortar: { color: '#ff9c4a', high: [0.92, 0.99, 1.06], out: 0.08, turns: true }, lance: { color: '#ffc96a', high: [0.64, 0.72, 0.80], out: 0.10, turns: true },
};

export class Lanterns {
  constructor(scene, tier) { Object.assign(this, { scene, tier, kits: {}, stand: new Map() }); this.fires = Array.from({ length: [0, 3, 6][tier] }, () => { const l = new THREE.PointLight('#ffffff', 0, 11, 1.7); l.position.set(0, -50, 0); scene.add(l); return l; }); }

  async load() {
    this.mats = { stone: hewn({ tint: [0.36, 0.36, 0.33], mossy: 0.62, size: 1.5 }), bronze: bronze({ green: 0.6 }), tile: tiles(), wood: timber({ lacquer: 0.1 }) };
    await Promise.all(Object.entries(LAMPS).map(async ([kind, L]) => { const set = await parts(`beacon/beacon_${kind}.glb`); this.kits[kind] = { set, L, light: crystal(L.color, ownPower(), { clear: 0.15 }), pane: glass(L.color, ownPower()) }; }));
    // the light each one throws on the ground round it, whether or not it has one of the real lights
    const m = this.pool = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false }), tint = uniform(new THREE.Color()).onObjectUpdate(({ object }) => object.userData.tint), r = positionGeometry.xz.length(); m.colorNode = vec3(tint).mul(ownPower()).mul(smoothstep(1, 0.12, r).pow(2.2)).mul(0.055); this.disc = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
    this.ice = crystal('#bfe9ff', uniform(0.35), { clear: 0.75 });
    return this;
  }

  /** A lantern's model. `head` holds what turns; `power` is its light. */
  make(kind, level) {
    const { set, light, pane } = this.kits[kind], g = new THREE.Group(), head = new THREE.Group(), power = { value: 1.5 + level * 0.5 }, add = (to, name, mat, cast = true) => { const p = set[`${name}${level}`]; if (!p) return; const m = new THREE.Mesh(p[0].geometry, mat); m.userData.power = power; m.castShadow = cast; m.receiveShadow = true; to.add(m); };
    for (const k of ['stone', 'tile', 'wood']) add(g, k, this.mats[k]); add(head, 'bronze', this.mats.bronze); add(head, 'glass', pane, false); add(head, 'crystal', light, false); add(head, 'ice', kind === 'frost' ? this.ice : light); add(head, 'orb', light, false);
    const tint = new THREE.Color(LAMPS[kind].color).lerp(new THREE.Color('#ffd9a0'), 0.38), glow = new THREE.Mesh(this.disc, this.pool); glow.scale.setScalar(3.6 + level * 0.7); glow.position.y = 0.12; glow.renderOrder = 1; Object.assign(glow.userData, { tint, power }); g.add(glow);
    g.add(head); g.userData = { head, power, base: 1.5 + level * 0.5, kind, level, kick: 0, rise: 0, tint };
    return g;
  }

  /** The few real lights go to the lanterns nearest the eye. */
  shine(eye) {
    if (!this.fires.length) return; const near = [...this.stand.values()].sort((a, b) => a.position.distanceToSquared(eye) - b.position.distanceToSquared(eye));
    this.fires.forEach((l, i) => { const g = near[i]; if (!g) { l.intensity = 0; return; } l.position.set(g.position.x, g.position.y + LAMPS[g.userData.kind].high[g.userData.level] * CELL * 0.62 + 0.5, g.position.z); l.color.copy(g.userData.tint); l.intensity = g.userData.power.value * 5.5 * g.userData.rise; });
  }

  /** Keep the models in step with the game's towers. `place(tower)` gives [x, z]. */
  sync(towers, place, dt, t) {
    const seen = new Set();
    for (const w of towers) {
      seen.add(w.id); let g = this.stand.get(w.id);
      if (!g || g.userData.level !== w.level) { if (g) this.scene.remove(g); const n = this.make(w.kind, w.level), [x, z] = place(w); n.position.set(x, 0, z); if (g) { n.userData.rise = 0.45; n.userData.yaw = g.userData.yaw; } this.scene.add(n); this.stand.set(w.id, n); g = n; }
      const u = g.userData, L = LAMPS[w.kind]; u.rise = Math.min(1, u.rise + dt * 1.5); u.kick = Math.max(0, u.kick - dt * 3.4);
      const e = 1 - (1 - u.rise) ** 3; g.position.y = (e - 1) * 5.4; const want = L.turns ? Math.atan2(Math.cos(w.aim), Math.sin(w.aim)) : t * (w.kind === 'arc' ? 0.5 : 0.16); u.yaw ??= want; let d = (want - u.yaw) % 6.28318; if (d > Math.PI) d -= 6.28318; if (d < -Math.PI) d += 6.28318; u.yaw += L.turns ? d * Math.min(1, dt * 9) : d;
      u.head.rotation.y = u.yaw; const k = u.kick * u.kick; u.head.position.set(-Math.sin(u.yaw) * k * 0.03, -k * 0.012, -Math.cos(u.yaw) * k * 0.03);
      const over = w.boost > 0 ? 1 : 0; u.power.value += (u.base * (1 + Math.sin(t * 2.4 + w.id) * 0.1 + k * 2.6 + over * (2.2 + Math.sin(t * 17) * 0.5)) - u.power.value) * Math.min(1, dt * 18);
    }
    for (const [id, g] of this.stand) if (!seen.has(id)) { this.scene.remove(g); this.stand.delete(id); }
  }
  muzzle(w, out = new THREE.Vector3()) { const g = this.stand.get(w.id), L = LAMPS[w.kind], y = g?.userData.yaw || 0, r = L.out * CELL * 1.3; return out.set((g?.position.x || 0) + Math.sin(y) * r, L.high[w.level] * CELL, (g?.position.z || 0) + Math.cos(y) * r); }
  clear() { for (const g of this.stand.values()) this.scene.remove(g); this.stand.clear(); }
}
