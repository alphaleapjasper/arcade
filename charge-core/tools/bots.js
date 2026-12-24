// Simulated casual player. It looks one move ahead, prefers moves that help the goals,
// and makes a worse choice now and then, like a person playing fast.
'use strict';
const Charge = require('../src/charge-core.js');

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Best option most of the time; otherwise one of the next few.
function choose(cands, rand) {
  if (!cands.length) return null;
  cands.sort((a, b) => b.v - a.v);
  if (rand() < 0.3) return cands[Math.min(cands.length - 1, Math.floor(rand() * 4))];
  return cands[0];
}

// How far sparks have come: their rows, plus a full board height for each one collected.
function sparkDepth(g) {
  let d = (g.got.spark || 0) * g.h;
  g.cells.forEach((c, i) => { if (c && c.k === 'spark') d += Math.floor(i / g.w); });
  return d;
}

function chargeMove(g, rand) {
  const cands = [], before = Charge.left(g), sparks = 'spark' in g.goals, depth0 = sparks ? sparkDepth(g) : 0;
  for (let i = 0; i < g.cells.length; i++) {
    if (!Charge.tappable(g, i)) continue;
    const c = Charge.clone(g), res = Charge.move(c, i);
    let v;
    if (res.charged) {
      // A plain charge: worth more on an orb that will burst next and sits among full orbs.
      const x = i % g.w, y = (i - x) / g.w;
      let ready = 0;
      for (let d = 0; d < 4; d++) { const nx = x + Charge.DX[d], ny = y + Charge.DY[d]; const o = nx >= 0 && ny >= 0 && nx < g.w && ny < g.h && g.cells[ny * g.w + nx]; if (o && o.k === 'orb' && o.p === 3) ready++; }
      v = (res.charged.p === 3 ? 1 : 0) + ready * 0.4;
    } else {
      v = (before - Charge.left(c)) * 3 + res.chain + (res.special ? 6 : 0);
    }
    if (sparks) v += (sparkDepth(c) - depth0) * 1.5;
    if (res.spread) v -= 2;
    if (c.state === 'win') v += 1000;
    cands.push({ v, play: () => Charge.move(g, i) });
  }
  return choose(cands, rand);
}

// Play one level to the end with no move limit; returns moves used to win, or Infinity.
function playUnlimited(core, def, seed, cap) {
  const rand = rng(seed * 7 + 3);
  const d = Object.assign({}, def, { moves: cap || 120 });
  if (core !== 'charge') throw new Error('unknown core: ' + core);
  const g = Charge.create(d, seed);
  while (g.state === 'play') chargeMove(g, rand).play();
  return g.state === 'win' ? g.used : Infinity;
}

module.exports = { sparkDepth, playUnlimited, chargeMove, rng };
