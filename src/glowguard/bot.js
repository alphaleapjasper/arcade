// A player that plays itself: for ?autoplay, the gallery and the balance tests. No DOM.
import { FOES, PLINTHS } from './rules.js';

/**
 * A plain player: raises and strengthens guardians, drinks when hurt, faces the nearest foe and strikes
 * in reach. `skill` is how often it answers a blow or a shockwave it can see coming.
 */
export function bot(skill = 0.8) {
  const kinds = ['bell', 'censer', 'drum', 'mirror', 'urn', 'bell'];
  const answered = new Map();
  const go = (h, x, z, more = {}) => {              // walk to a point, round the lamp if it is in the way
    const a = Math.atan2(x - h.x, z - h.z), lamp = Math.atan2(-h.x, -h.z), block = Math.hypot(h.x, h.z) < 5.5 && Math.cos(a - lamp) > 0.6 && Math.hypot(x, z) > 3;
    const side = Math.sin(a - lamp) >= 0 ? 1 : -1, t = block ? lamp + side * 1.45 : a;
    return { mx: Math.sin(t), mz: Math.cos(t), ...more };
  };
  return (g, i) => {
    const h = g.hero, alive = g.foes.filter((f) => f.state !== 'dead' && f.state !== 'spawn');
    const near = alive.map((f) => [Math.hypot(f.x - h.x, f.z - h.z) - FOES[f.type].radius, f]).sort((a, b) => a[0] - b[0])[0];
    // each blow is judged once: seen in time or not
    const sees = (key) => { if (!answered.has(key)) answered.set(key, ((key * 7919) % 97) / 97 < skill); return answered.get(key); };
    const ring = g.rings.find((r) => !r.hit && Math.abs(Math.hypot(h.x - r.x, h.z - r.z) - r.r) < 1.5 && Math.hypot(h.x - r.x, h.z - r.z) > r.r);
    if (ring && sees(Math.round(ring.x * 100 + ring.z * 10))) { const a = Math.atan2(ring.x - h.x, ring.z - h.z); return { dodge: true, mx: Math.sin(a), mz: Math.cos(a) }; }
    const threat = alive.find((f) => { const A = f.attack; if (f.state !== 'attack' || f.landed || f.aim !== 'hero' || !A.reach) return false; const left = A.windup + (A.go ? 0.12 : 0) - f.t; return left < 0.24 && left > 0.04 && Math.hypot(f.x - h.x, f.z - h.z) < A.reach + (A.go || 0) + 1.2; });
    if (threat && h.stamina > 1 && sees(threat.id * 131 + Math.round((g.time - threat.t) * 10))) { const a = Math.atan2(h.x - threat.x, h.z - threat.z) + 1.25; return { dodge: true, mx: Math.sin(a), mz: Math.cos(a) }; }
    if (h.flasks && h.hp < (near ? 45 : 70) && (!near || near[0] > 3.5)) return { drink: i % 20 === 0 };
    if (g.phase === 'calm' || !near || near[0] > 9) {
      const site = PLINTHS.findIndex((_, k) => !g.guardians[k]), want = site >= 0 ? site : g.guardians.findIndex((x) => x.level < 1) >= 0 ? g.guardians.findIndex((x) => x.level < 1) : g.guardians.findIndex((x) => x.level < 2);
      if (want >= 0 && g.embers >= g.price(want, kinds[want])) { if (h.plinth === want) return { raise: i % 30 === 0 ? kinds[want] : null }; return go(h, ...PLINTHS[want], { sprint: true }); }
    }
    if (!near) return {};
    const [d, f] = near, boss = FOES[f.type].boss, out = d > 1.8 ? go(h, f.x, f.z) : {};
    const busy = f.state === 'attack' && !f.landed;
    if (boss && h.stamina < 45 && f.state !== 'reeling') { const a = Math.atan2(h.x - f.x, h.z - f.z); return d < 7 ? { mx: Math.sin(a), mz: Math.cos(a) } : {}; }
    if (d < 2.2 && h.stamina > 32 && !(boss && busy && skill > 0)) out.light = i % 8 === 0;
    if (d < 6 && h.flame >= 60) out.cast = i % 30 === 0;
    return out;
  };
}
