// Simulated casual players, one per core. Each looks one move ahead, prefers moves that
// help the goals, and makes a worse choice now and then, like a person playing fast.
'use strict';
const Charge = require('../src/charge-core.js');
const Lasso = require('../src/lasso-core.js');
const Gust = require('../src/gust-core.js');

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

function gustMove(g, rand) {
  const cands = [], before = Gust.left(g);
  for (let d = 0; d < 4; d++) {
    const c = Gust.clone(g), res = Gust.move(c, d);
    if (!res) continue;
    let pops = 0, made = 0, empty = 0;
    for (const st of res.steps) { pops += st.pops.length; made += st.made.length; }
    for (const v of c.cells) if (v === 0) empty++;
    let v = (before - Gust.left(c)) * 3 + pops + made * 3 + empty * 0.3;
    if (c.state === 'win') v += 1000;
    if (c.state === 'lose' && c.used < c.moves) v -= 500;
    cands.push({ v, play: () => Gust.move(g, d) });
  }
  return choose(cands, rand);
}

// Convex hull (monotone chain) of points [[x, y], ...].
function hull(pts) {
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function ring(members, r) {
  const pts = [];
  for (const p of members) for (let k = 0; k < 8; k++) pts.push([p.x + Math.cos(k * 0.785) * r, p.y + Math.sin(k * 0.785) * r]);
  return hull(pts);
}

function lassoMove(g, rand) {
  const r = g.r, ps = g.pieces.filter((p) => p.y > 0), cands = [], before = Lasso.left(g);
  const value = (n, c) => {
    const want = c in g.goals ? Math.max(0, g.goals[c] - g.got[c]) : 0;
    return Math.min(n, want) * 3 + n + (n >= 7 ? 8 : n >= 5 ? 4 : 0);
  };
  // Groups of touching marbles of one colour.
  const seen = new Set();
  for (const p of ps) {
    if (seen.has(p) || p.s || p.c === 0) continue;
    const comp = [p], stack = [p];
    seen.add(p);
    while (stack.length) {
      const a = stack.pop();
      for (const b of ps) if (!seen.has(b) && !b.s && b.c === p.c && (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < (2.3 * r) ** 2) { seen.add(b); comp.push(b); stack.push(b); }
    }
    if (comp.length < 2) continue;
    // Try the whole group, then smaller pieces of it, until a loop catches only this colour.
    let members = comp.slice();
    while (members.length >= 2) {
      const caught = Lasso.inside(g, ring(members, r * 0.7));
      if (Lasso.judge(caught) === 'good') {
        const stonesNear = g.pieces.filter((s) => s.c === 0 && caught.some((m) => (m.x - s.x) ** 2 + (m.y - s.y) ** 2 < (2.5 * r) ** 2)).length;
        let v = value(caught.length, p.c) + stonesNear * (('stone' in g.goals) ? 3 : 0) + caught.filter((m) => m.cage).length * (('cage' in g.goals) ? 3 : 0);
        if (before - caught.length <= 0) v += 1000;
        cands.push({ v, play: () => Lasso.loop(g, caught) });
        break;
      }
      const cx = members.reduce((s, m) => s + m.x, 0) / members.length, cy = members.reduce((s, m) => s + m.y, 0) / members.length;
      members.sort((a, b) => (a.x - cx) ** 2 + (a.y - cy) ** 2 - ((b.x - cx) ** 2 + (b.y - cy) ** 2));
      members.pop();
    }
  }
  for (const p of ps) if (p.s) cands.push({ v: 10, play: () => Lasso.loop(g, [p]) });
  const pick = choose(cands, rand);
  if (pick) return pick;
  // Nothing clean to catch: a wasted loop.
  return { v: 0, play: () => { g.used++; if (g.used >= g.moves) g.state = 'lose'; } };
}

// Play one level to the end with no move limit; returns moves used to win, or Infinity.
function playUnlimited(core, def, seed, cap) {
  const rand = rng(seed * 7 + 3);
  const d = Object.assign({}, def, { moves: cap || 120 });
  if (core === 'charge') {
    const g = Charge.create(d, seed);
    while (g.state === 'play') chargeMove(g, rand).play();
    return g.state === 'win' ? g.used : Infinity;
  }
  if (core === 'gust') {
    const g = Gust.create(d, seed);
    while (g.state === 'play') { const m = gustMove(g, rand); if (!m) break; m.play(); }
    return g.state === 'win' ? g.used : Infinity;
  }
  const g = Lasso.create(d, seed);
  while (g.state === 'play') { lassoMove(g, rand).play(); Lasso.settle(g, 300); }
  return g.state === 'win' ? g.used : Infinity;
}

module.exports = { sparkDepth, playUnlimited, chargeMove, gustMove, lassoMove, hull, ring, rng };
