// Plays the rebuilt Glowguard by itself: your auto-player builds, and this walks the keeper. For ?autoplay,
// the menus and the balance tests. No DOM.
import { TEMPER } from './rules.js';
import { mx, mz } from './plan.js';

/** @param {number} skill how many of the blows it could see coming it answers, 0..1 */
export function walker(skill = 0.8) {
  const seen = new Map();
  return (g, i) => {
    const k = g.keeper; if (!k || k.down > 0) return {};
    const foes = g.enemies.filter((e) => e.alive && !e.flying), go = (x, z, more) => { const a = Math.atan2(x - k.x, z - k.z); return { mx: Math.sin(a), mz: Math.cos(a), ...more }; };
    const threat = foes.find((e) => e.blow && !e.blow.landed && TEMPER[e.type].windup - e.blow.t < 0.22 && TEMPER[e.type].windup - e.blow.t > 0.04 && e.near < TEMPER[e.type].reach + 0.6);
    if (threat) { const key = threat.id * 100 + Math.round((g.time - threat.blow.t) * 4); if (!seen.has(key)) seen.set(key, (key * 7919 % 97) / 97 < skill); if (seen.get(key)) { const a = Math.atan2(k.x - threat.wx, k.z - threat.wz) + 1.2; return { dodge: true, mx: Math.sin(a), mz: Math.cos(a) }; } }
    const c = [mx(g.core[0]), mz(g.core[1])]; if (k.hp < 34 && skill > 0.3) return Math.hypot(k.x - c[0], k.z - c[1]) > 4 ? go(...c, { sprint: true }) : {};
    // the one nearest the shrine, if it is worth the walk
    const e = foes.sort((a, b) => (Math.hypot(a.wx - k.x, a.wz - k.z) - a.d * 0.9) - (Math.hypot(b.wx - k.x, b.wz - k.z) - b.d * 0.9))[0];
    if (!e) return {};
    const out = e.near > 1.7 ? go(e.wx, e.wz, { sprint: e.near > 9 && k.stamina > 50 }) : {};
    if (e.near < 2.1 && k.stamina > 26) out.light = i % 8 === 0;
    if (k.flame > 70 && e.near < 6) out.cast = i % 30 === 0;
    return out;
  };
}
