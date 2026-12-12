// Lasso: rules only. Marbles lie in a tray. Draw a loop: if every marble inside is one colour, they pop.
// World units: the tray is 100 wide and H tall, y grows downward.
// A piece: {id, c, x, y, px, py, s, cage, hp}. c 0 is a stone (hp 2); s 1 Bomb, 2 Rainbow.
'use strict';
(function (root) {
  const DT = 1 / 60;

  function rand(g) {
    g.rng = (g.rng + 0x6D2B79F5) | 0;
    let t = Math.imul(g.rng ^ (g.rng >>> 15), g.rng | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function drop(g, c, k, s) {
    const r = g.r, x = r + rand(g) * (100 - 2 * r), y = -r - (k || 0) * r * 2.2 - rand(g) * r;
    const p = { id: ++g.ids, c, x, y, px: x, py: y - 0.6, s: s || 0, cage: 0, hp: c === 0 ? 2 : 0 };
    g.pieces.push(p);
    return p;
  }

  function create(def, seed) {
    const g = {
      H: 124, r: def.r || 7.4, colors: def.colors || 4, pieces: [], ids: 0,
      goals: Object.assign({}, def.goals), got: {}, moves: def.moves || 99, used: 0,
      rng: (seed >>> 0) ^ 0x7A11CE, state: 'play', best: 0,
    };
    for (const c in g.goals) g.got[c] = 0;
    const count = def.count || 52, stones = def.stones || 0;
    for (let i = 0; i < count; i++) drop(g, i < stones ? 0 : 1 + Math.floor(rand(g) * g.colors), i * 0.35);
    for (let i = 0; i < 480; i++) step(g);
    for (let n = 0, guard = 0; n < (def.cages || 0) && guard < 999; guard++) {
      const p = g.pieces[Math.floor(rand(g) * g.pieces.length)];
      if (p.c && !p.cage) { p.cage = 1; n++; }
    }
    return g;
  }

  // Marbles fall, push each other apart and rest on the floor and walls.
  function step(g) {
    const ps = g.pieces, r = g.r, H = g.H;
    for (const p of ps) {
      const vx = (p.x - p.px) * 0.985, vy = (p.y - p.py) * 0.985 + 300 * DT * DT;
      p.px = p.x; p.py = p.y; p.x += vx; p.y += vy;
    }
    for (let it = 0; it < 5; it++) {
      for (let i = 0; i < ps.length; i++) {
        const a = ps[i];
        for (let j = i + 1; j < ps.length; j++) {
          const b = ps[j], dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
          if (d2 >= 4 * r * r) continue;
          const d = Math.sqrt(d2) || 0.01, push = (2 * r - d) / 2, nx = dx / d, ny = dy / d;
          a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        }
      }
      for (const p of ps) {
        if (p.x < r) p.x = r; else if (p.x > 100 - r) p.x = 100 - r;
        if (p.y > H - r) { p.y = H - r; p.px = p.x - (p.x - p.px) * 0.6; }
      }
    }
  }
  const still = (g) => g.pieces.every((p) => Math.abs(p.x - p.px) + Math.abs(p.y - p.py) < 0.05);
  function settle(g, max) { for (let i = 0; i < (max || 300) && !still(g); i++) step(g); }

  // Pieces whose centre lies inside the closed loop poly = [[x, y], ...].
  function inside(g, poly) {
    const out = [];
    if (poly.length < 3) return out;
    for (const p of g.pieces) {
      let hit = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i], b = poly[j];
        if ((a[1] > p.y) !== (b[1] > p.y) && p.x < ((b[0] - a[0]) * (p.y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
      }
      if (hit) out.push(p);
    }
    return out;
  }

  // 'none' (costs nothing), 'good' (one colour, or specials) or 'mixed' (wastes the move).
  function judge(caught) {
    if (!caught.length) return 'none';
    const normal = caught.filter((p) => !p.s);
    if (normal.some((p) => p.c === 0)) return 'mixed';
    if (normal.some((p) => p.c !== normal[0].c)) return 'mixed';
    if (normal.length < 2 && normal.length === caught.length) return 'none';
    return 'good';
  }

  const left = (g) => { let n = 0; for (const c in g.goals) n += Math.max(0, g.goals[c] - g.got[c]); return n; };
  const bump = (g, k) => { if (k in g.got) g.got[k]++; };
  const near = (a, b, d) => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y) < d * d;

  // Pop a set of pieces: specials fire, stones crack, cages break, stones beside a pop crack too.
  function resolve(g, set) {
    const out = { removed: [], freed: [], cracked: [], fired: [] };
    const todo = [...set].filter((p) => p.s), done = new Set();
    while (todo.length) {
      const sp = todo.pop();
      if (done.has(sp)) continue;
      done.add(sp);
      out.fired.push({ x: sp.x, y: sp.y, s: sp.s, c: sp.c });
      for (const p of g.pieces) {
        if (set.has(p)) continue;
        if (sp.s === 1 ? near(p, sp, g.r * 3.4) : p.c === sp.c && p.c !== 0) { set.add(p); if (p.s) todo.push(p); }
      }
    }
    const gone = new Set();
    const crack = (p) => { p.hp--; out.cracked.push(p); if (p.hp <= 0) { gone.add(p); bump(g, 'stone'); } };
    for (const p of set) {
      if (p.c === 0) crack(p);
      else if (p.cage) { p.cage = 0; out.freed.push(p); bump(g, 'cage'); }
      else { gone.add(p); bump(g, p.c); }
    }
    for (const s of g.pieces) {
      if (s.c !== 0 || set.has(s) || gone.has(s)) continue;
      for (const p of gone) if (p.c !== 0 && near(p, s, g.r * 2.5)) { crack(s); break; }
    }
    out.removed = [...gone];
    g.pieces = g.pieces.filter((p) => !gone.has(p));
    return out;
  }

  function refill(g, n, special, c) {
    const fresh = [];
    for (let k = 0; k < n; k++) fresh.push(k === 0 && special ? drop(g, c, k * 0.5, special) : drop(g, 1 + Math.floor(rand(g) * g.colors), k * 0.5));
    return fresh;
  }

  function end(g) {
    if (left(g) === 0) g.state = 'win';
    else if (g.used >= g.moves) g.state = 'lose';
  }

  // Close a loop around `caught`. A tap on a special is a loop around just that special.
  function loop(g, caught) {
    if (g.state !== 'play') return { verdict: 'none' };
    const verdict = judge(caught);
    if (verdict === 'none') return { verdict };
    g.used++;
    if (verdict === 'mixed') { end(g); return { verdict }; }
    const normal = caught.filter((p) => !p.s), n = normal.length, c = n ? normal[0].c : caught[0].c;
    const out = resolve(g, new Set(caught));
    out.verdict = 'good'; out.n = n; out.c = c;
    if (n > g.best) g.best = n;
    const special = n >= 7 ? 2 : n >= 5 ? 1 : 0;
    out.special = special;
    out.fresh = left(g) > 0 ? refill(g, out.removed.length, special, c) : [];
    end(g);
    return out;
  }

  // Hammer: remove one piece (a stone in one blow) without using a move.
  function hammer(g, p) {
    if (g.state !== 'play') return null;
    if (p.c === 0) p.hp = 1;
    const out = resolve(g, new Set([p]));
    out.fresh = left(g) > 0 ? refill(g, out.removed.length, 0, 0) : [];
    if (left(g) === 0) g.state = 'win';
    return out;
  }

  const api = { DT, create, step, still, settle, inside, judge, loop, hammer, left, rand };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LassoCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
