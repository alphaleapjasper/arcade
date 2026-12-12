// Gust: rules only. Swipe and every block slides that way until something stops it.
// Three or more of one colour left touching pop, the rest slide on, and that can chain.
// Cell values: 0 empty, -1 rock (permanent), -2 crate (smashed by a pop next to it),
// >0 a block: colour = v & 7, special = v >> 3 (1 row rocket, 2 column rocket, 3 bomb).
// g.ice[i] = 1 marks a frozen block: it does not slide, and popping its group thaws it.
'use strict';
(function (root) {
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];     // up, right, down, left
  const ROCK = -1, CRATE = -2;
  const col = (v) => v & 7, spc = (v) => v >> 3;

  function rand(g) {
    g.rng = (g.rng + 0x6D2B79F5) | 0;
    let t = Math.imul(g.rng ^ (g.rng >>> 15), g.rng | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function groups(g) {
    const seen = new Uint8Array(g.cells.length), out = [];
    for (let i = 0; i < g.cells.length; i++) {
      const v = g.cells[i];
      if (v <= 0 || seen[i]) continue;
      const c = col(v), stack = [i], grp = [];
      seen[i] = 1;
      while (stack.length) {
        const j = stack.pop(), x = j % g.w, y = (j - x) / g.w;
        grp.push(j);
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d], ny = y + DY[d];
          if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
          const k = ny * g.w + nx;
          if (!seen[k] && g.cells[k] > 0 && col(g.cells[k]) === c) { seen[k] = 1; stack.push(k); }
        }
      }
      if (grp.length >= 3) out.push(grp);
    }
    return out;
  }

  const proj = (g, i, dir) => (i % g.w) * DX[dir] + Math.floor(i / g.w) * DY[dir];

  // Slide everything toward dir. Returns [from, to] for each block that moved.
  function slide(g, dir) {
    const moved = [], dx = DX[dir], dy = DY[dir], order = [];
    for (let i = 0; i < g.cells.length; i++) order.push(i);
    order.sort((a, b) => proj(g, b, dir) - proj(g, a, dir));
    for (const i of order) {
      const v = g.cells[i];
      if (v <= 0 || g.ice[i]) continue;
      let x = i % g.w, y = (i - x) / g.w;
      for (;;) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h || g.cells[ny * g.w + nx] !== 0) break;
        x = nx; y = ny;
      }
      const j = y * g.w + x;
      if (j !== i) { g.cells[j] = v; g.cells[i] = 0; moved.push([i, j]); }
    }
    return moved;
  }

  // Put a block of a colour that makes no ready-made group.
  function place(g, i) {
    let c = 1 + Math.floor(rand(g) * g.colors);
    for (let t = 0; t < g.colors; t++) { g.cells[i] = c; if (!groups(g).length) return c; c = 1 + (c % g.colors); }
    return c;
  }

  function spawn(g, n) {
    const made = [];
    for (let k = 0; k < n; k++) {
      const empty = [];
      for (let i = 0; i < g.cells.length; i++) if (g.cells[i] === 0) empty.push(i);
      if (!empty.length) break;
      const i = empty[Math.floor(rand(g) * empty.length)];
      made.push([i, place(g, i)]);
    }
    return made;
  }

  function create(def, seed) {
    const g = {
      w: def.w || 6, h: def.h || 8, colors: def.colors || 4, add: def.add ?? 2, cells: [], ice: null,
      goals: Object.assign({}, def.goals), got: {}, moves: def.moves || 99, used: 0,
      rng: (seed >>> 0) ^ 0x51ED27, best: 0, state: 'play',
    };
    g.cells = new Array(g.w * g.h).fill(0);
    g.ice = new Array(g.w * g.h).fill(0);
    for (const c in g.goals) g.got[c] = 0;
    const empty = (inner) => {
      for (;;) {
        const i = Math.floor(rand(g) * g.cells.length), x = i % g.w, y = (i - x) / g.w;
        if (g.cells[i] === 0 && (!inner || (x > 0 && y > 0 && x < g.w - 1 && y < g.h - 1))) return i;
      }
    };
    for (let k = 0; k < (def.rocks || 0); k++) g.cells[empty(true)] = ROCK;
    for (let k = 0; k < (def.crates || 0); k++) g.cells[empty(false)] = CRATE;
    for (let k = 0; k < (def.ice || 0); k++) { const i = empty(false); place(g, i); g.ice[i] = 1; }
    spawn(g, def.fill ?? 16);
    return g;
  }

  const clone = (g) => Object.assign({}, g, { cells: g.cells.slice(), ice: g.ice.slice(), goals: Object.assign({}, g.goals), got: Object.assign({}, g.got) });
  const left = (g) => { let n = 0; for (const c in g.goals) n += Math.max(0, g.goals[c] - g.got[c]); return n; };
  const bump = (g, k) => { if (k in g.got) g.got[k]++; };
  const canMove = (g) => { for (let d = 0; d < 4; d++) if (slide(clone(g), d).length) return true; return false; };

  // Cells a special clears: its row, its column, or a diamond of radius 2.
  function area(g, i, s) {
    const x = i % g.w, y = (i - x) / g.w, out = [];
    if (s === 1) for (let k = 0; k < g.w; k++) out.push(y * g.w + k);
    else if (s === 2) for (let k = 0; k < g.h; k++) out.push(k * g.w + x);
    else for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = x + dx, ny = y + dy;
      if (Math.abs(dx) + Math.abs(dy) <= 2 && nx >= 0 && ny >= 0 && nx < g.w && ny < g.h) out.push(ny * g.w + nx);
    }
    return out;
  }

  // One swipe. Returns null if nothing would slide; otherwise the steps to animate.
  function move(g, dir) {
    if (g.state !== 'play') return null;
    const first = slide(g, dir);
    if (!first.length) return null;
    const steps = [];
    let st = { slides: first, pops: [], fired: [], crates: [], thawed: [], made: [] }, chain = 0;
    for (;;) {
      const grp = groups(g);
      if (!grp.length) break;
      chain++;
      const hit = new Set(), make = [], crates = new Set();
      for (const cells of grp) {
        for (const i of cells) hit.add(i);
        if (cells.length >= 4) {
          let lead = cells[0], best = -1e9;
          for (const i of cells) { const p = proj(g, i, dir); if (p > best) { best = p; lead = i; } }
          const s = cells.length >= 5 ? 3 : dir % 2 ? 2 : 1;
          make.push({ i: lead, v: col(g.cells[lead]) | (s << 3) });
        }
      }
      // Specials caught in a pop fire, and can set each other off.
      const todo = [...hit].filter((i) => spc(g.cells[i])), done = new Set();
      while (todo.length) {
        const i = todo.pop();
        if (done.has(i)) continue;
        done.add(i);
        st.fired.push({ i, s: spc(g.cells[i]) });
        for (const j of area(g, i, spc(g.cells[i]))) {
          if (g.cells[j] > 0 && !hit.has(j)) { hit.add(j); if (spc(g.cells[j])) todo.push(j); }
          else if (g.cells[j] === CRATE) crates.add(j);
        }
      }
      for (const i of hit) {
        const v = g.cells[i];
        if (g.ice[i]) { g.ice[i] = 0; st.thawed.push(i); bump(g, 'ice'); continue; }
        st.pops.push({ i, v, chain });
        bump(g, col(v));
        g.cells[i] = 0;
        const x = i % g.w, y = (i - x) / g.w;
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d], ny = y + DY[d];
          if (nx >= 0 && ny >= 0 && nx < g.w && ny < g.h && g.cells[ny * g.w + nx] === CRATE) crates.add(ny * g.w + nx);
        }
      }
      for (const j of crates) if (g.cells[j] === CRATE) { g.cells[j] = 0; st.crates.push(j); bump(g, 'crate'); }
      for (const m of make) if (g.cells[m.i] === 0) { g.cells[m.i] = m.v; st.made.push(m); }
      steps.push(st);
      st = { slides: slide(g, dir), pops: [], fired: [], crates: [], thawed: [], made: [] };
    }
    steps.push(st);
    if (chain > g.best) g.best = chain;
    g.used++;
    const spawned = left(g) === 0 ? [] : spawn(g, g.add);
    if (left(g) === 0) g.state = 'win';
    else if (g.used >= g.moves || !canMove(g)) g.state = 'lose';
    return { steps, spawned, chain };
  }

  // Hammer: smash one block, rock or crate without using a move. A special fires.
  function hammer(g, i) {
    if (g.state !== 'play' || g.cells[i] === 0) return null;
    const v = g.cells[i], res = { i, v, cleared: [] };
    const hit = new Set([i]), todo = v > 0 && spc(v) ? [i] : [];
    while (todo.length) {
      const k = todo.pop();
      for (const j of area(g, k, spc(g.cells[k]))) if (g.cells[j] !== 0 && g.cells[j] !== ROCK && !hit.has(j)) { hit.add(j); if (g.cells[j] > 0 && spc(g.cells[j])) todo.push(j); }
    }
    for (const j of hit) {
      const w = g.cells[j];
      res.cleared.push({ i: j, v: w });
      bump(g, w === CRATE ? 'crate' : w > 0 ? col(w) : 'rock');
      if (g.ice[j]) { g.ice[j] = 0; bump(g, 'ice'); }
      g.cells[j] = 0;
    }
    if (left(g) === 0) g.state = 'win';
    return res;
  }

  const api = { DX, DY, ROCK, CRATE, col, spc, create, clone, move, hammer, slide, groups, left, canMove, area, rand };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GustCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
