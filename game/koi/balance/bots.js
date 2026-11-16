// Three simulated players of different skill. Each returns a tap point [x, y] for the current pond.
// They use their own random generator, so they never disturb the game's seeded one.
'use strict';
const Koi = require('../src/sim.js');

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomPoint(g, rand) {
  const cfg = g.cfg;
  for (;;) {
    const x = (rand() * 2 - 1) * cfg.hx, y = (rand() * 2 - 1) * cfg.hy;
    if (Koi.sd(cfg, x, y) < -cfg.shallow) return [x, y];
  }
}

// The fish a ripple at (x, y) would call: the lureCount nearest by body edge.
function called(g, x, y) {
  const k = g.cfg.lureCount || 99;
  return g.fish
    .map((f) => ({ f, d: Math.hypot(f.x - x, f.y - y) - f.r }))
    .filter((e) => e.d <= g.cfg.lureR)
    .sort((p, q) => p.d - q.d).slice(0, k).map((e) => e.f);
}
// Can one tap at the midpoint bring this pair together?
function callable(g, p) {
  const c = called(g, (p.a.x + p.b.x) / 2, (p.a.y + p.b.y) / 2);
  return c.includes(p.a) && c.includes(p.b);
}
// A spot between a and b, as far toward b as possible, where the ripple still calls a.
function herdPoint(g, a, b) {
  for (let k = 0.5; k > 0.02; k -= 0.06) {
    const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k;
    if (called(g, x, y).includes(a)) return [x, y];
  }
  return [a.x + (b.x - a.x) * 0.05, a.y + (b.y - a.y) * 0.05];
}

// Every same-kind pair, with how far apart they are and how many other fish sit between them.
function pairs(g) {
  const out = [], fish = g.fish;
  for (let i = 0; i < fish.length; i++) for (let j = i + 1; j < fish.length; j++) {
    const a = fish[i], b = fish[j];
    if (a.tier !== b.tier) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy);
    let blockers = 0;
    for (const c of fish) {
      if (c === a || c === b) continue;
      const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / (d * d || 1)));
      const px = a.x + dx * t - c.x, py = a.y + dy * t - c.y;
      if (Math.sqrt(px * px + py * py) < c.r + a.r * 0.6) blockers++;
    }
    out.push({ a, b, d, blockers, gap: d - a.r - b.r });
  }
  return out;
}

// Is there a pair one tap could plausibly bring together? Used for the "close loss" measure.
function mergeAvailable(g) {
  return pairs(g).some((p) => p.blockers === 0 && callable(g, p));
}

// A toddler: taps anywhere on the water.
function randomBot(seed) {
  const rand = rng(seed);
  return (g) => randomPoint(g, rand);
}

// A casual adult: sees a matching pair, drops the food between them. No planning.
function greedyBot(seed) {
  const rand = rng(seed);
  return (g) => {
    const ps = pairs(g);
    let best = null, bestV = -Infinity;
    for (const p of ps) {
      if (!callable(g, p)) continue;
      const v = p.a.tier * 2 - p.gap / 8 - p.blockers * 6;
      if (v > bestV) { bestV = v; best = p; }
    }
    if (best) return [(best.a.x + best.b.x) / 2, (best.a.y + best.b.y) / 2];
    // No pair can be called together: call one fish of the closest pair toward its partner.
    let far = null;
    for (const p of ps) if (!far || p.d < far.d) far = p;
    if (far) return herdPoint(g, far.a, far.b);
    return randomPoint(g, rand);
  };
}

// An expert: tries each sensible tap in their head, picks the one that leaves the best pond.
function lookaheadBot(seed, breadth) {
  const rand = rng(seed);
  const width = breadth || 10;
  return (g) => {
    const ps = pairs(g);
    const rank = (p) => p.a.tier * 2 - p.gap / 8 - p.blockers * 6;
    const near = ps.filter((p) => callable(g, p)).sort((p, q) => rank(q) - rank(p));
    const far = ps.filter((p) => !callable(g, p)).sort((p, q) => p.d - q.d);
    const cands = [];
    for (const p of near.slice(0, width)) cands.push([(p.a.x + p.b.x) / 2, (p.a.y + p.b.y) / 2]);
    for (const p of far.slice(0, 5)) { cands.push(herdPoint(g, p.a, p.b)); cands.push(herdPoint(g, p.b, p.a)); }
    for (let i = 0; i < 3; i++) cands.push(randomPoint(g, rand));

    let best = cands[0], bestV = -Infinity;
    for (const c of cands) {
      const s = Koi.clone(g);
      Koi.tap(s, c[0], c[1]);
      Koi.settle(s, 6);
      let v = (s.score - g.score) - 400 * Koi.crowd(s);
      if (s.over) v -= 1e6;
      let beach = 0;
      for (const f of s.fish) beach += f.beach;
      v -= 300 * beach;
      // Reward ponds where matching fish have ended up near each other.
      let closeness = 0;
      for (const p of pairs(s)) closeness += Math.max(0, 1 - p.gap / 40) * p.a.tier;
      v += 1.5 * closeness;
      if (v > bestV) { bestV = v; best = c; }
    }
    return best;
  };
}

module.exports = { randomBot, greedyBot, lookaheadBot, pairs, mergeAvailable, called };
