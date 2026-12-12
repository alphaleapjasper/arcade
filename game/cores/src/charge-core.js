// Charge: rules only. Tap an orb to add a charge; at 4 it bursts and charges its four neighbours,
// which can burst in turn. Orbs then fall and new ones drop in.
// This file is the master copy of the rules: game/charge/scripts/core/board.gd is a line-by-line
// port, and game/charge/tests/vectors.json (made by tools/charge-vectors.js) keeps the two identical.
//
// A cell is null (empty for a moment), or:
//   orb   {k:'orb', id, c, p, s, ice}   c colour 1-5, p charge 1-3, s 0 plain / 1 Nova / 2 Prism, ice 0-2
//   stone {k:'stone', id, hp}           hp 1-3; each neighbouring burst takes one
//   spark {k:'spark', id}               falls with the orbs; collected when it reaches the bottom
//   smog  {k:'smog', id}                fixed; cleared by a neighbouring burst; spreads when a move clears none
// g.mask[i] = 0 marks a hole: no cell there at all.
'use strict';
(function (root) {
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];

  function rand(g) {
    g.rng = (g.rng + 0x6D2B79F5) | 0;
    let t = Math.imul(g.rng ^ (g.rng >>> 15), g.rng | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function orb(g) {
    const r = rand(g), w = g.pw, c = 1 + Math.floor(rand(g) * g.colors);
    return { k: 'orb', id: ++g.ids, c, p: r < w[0] ? 1 : r < w[0] + w[1] ? 2 : 3, s: 0, ice: 0 };
  }

  const fixed = (c) => !!c && (c.k === 'smog' || (c.k === 'orb' && c.ice > 0));
  const plain = (c) => !!c && c.k === 'orb' && !c.ice && !c.s;

  function create(def, seed) {
    const g = {
      w: def.w || 7, h: def.h || 9, colors: def.colors || 4, pw: def.pw || [0.4, 0.35, 0.25],
      cells: [], mask: [], goals: Object.assign({}, def.goals), got: {}, moves: def.moves || 99, used: 0,
      rng: (seed >>> 0) ^ 0x2C1B3C6D, ids: 0, state: 'play', best: 0,
      sparksLeft: def.sparks || 0, sparkMax: def.sparkMax || 2, sparkRate: def.sparkRate || 0.12,
    };
    for (const k in g.goals) g.got[k] = 0;
    const holes = new Set(def.holes || []);
    for (let i = 0; i < g.w * g.h; i++) {
      g.mask.push(holes.has(i) ? 0 : 1);
      g.cells.push(holes.has(i) ? null : orb(g));
    }
    // A free cell for an obstacle: a plain orb, not in the top row, and not in a column's bottom cell
    // (sparks leave from there), optionally only in rows lo..hi.
    const free = (lo, hi) => {
      for (let guard = 0; guard < 5000; guard++) {
        const i = Math.floor(rand(g) * g.cells.length), y = Math.floor(i / g.w);
        if (y < (lo == null ? 1 : lo) || y > (hi == null ? g.h - 1 : hi)) continue;
        if (!plain(g.cells[i]) || i === bottom(g, i % g.w)) continue;
        return i;
      }
      return -1;
    };
    const put = (n, make, lo, hi) => { for (let k = 0; k < (n || 0); k++) { const i = free(lo, hi); if (i >= 0) make(i); } };
    put(def.stones, (i) => { g.cells[i] = { k: 'stone', id: ++g.ids, hp: def.stoneHp || 2 }; });
    put(def.stones3, (i) => { g.cells[i] = { k: 'stone', id: ++g.ids, hp: 3 }; });
    put(def.ice, (i) => { g.cells[i].ice = 1; });
    put(def.ice2, (i) => { g.cells[i].ice = 2; });
    put(def.smog, (i) => { g.cells[i] = { k: 'smog', id: ++g.ids }; }, Math.floor(g.h / 2));
    const start = Math.min(g.sparksLeft, def.sparkStart == null ? 2 : def.sparkStart);
    put(start, (i) => { g.cells[i] = { k: 'spark', id: ++g.ids }; g.sparksLeft--; }, 0, 2);
    return g;
  }

  // The lowest real cell of column x (sparks are collected there).
  function bottom(g, x) { for (let y = g.h - 1; y >= 0; y--) if (g.mask[y * g.w + x]) return y * g.w + x; return -1; }

  const clone = (g) => Object.assign({}, g, { cells: g.cells.map((c) => c && Object.assign({}, c)), goals: Object.assign({}, g.goals), got: Object.assign({}, g.got) });
  const left = (g) => { let n = 0; for (const k in g.goals) n += Math.max(0, g.goals[k] - g.got[k]); return n; };
  const count = (g, k) => { if (k in g.got) g.got[k]++; };
  const tappable = (g, i) => { const c = g.cells[i]; return !!c && c.k === 'orb' && !c.ice; };
  const step0 = () => ({ bursts: [], blasts: [], charged: [], thawed: [], cracked: [], smog: [] });

  function newRes(i) { return { steps: [], special: null, falls: [], spawns: [], sparks: [], spread: null, chain: 0, tapped: i, charged: null, cleared: 0 }; }

  // Burst everything in `queue`, wave by wave, until nothing more goes off.
  function chain(g, queue, res) {
    const gone = new Set();
    while (queue.length) {
      const st = step0(), next = [];
      const push = (j) => { if (!gone.has(j) && !next.includes(j) && !queue.includes(j)) next.push(j); };
      const hitStone = (j, c) => {
        c.hp--;
        if (c.hp <= 0) { g.cells[j] = null; count(g, 'stone'); }
        st.cracked.push({ i: j, id: c.id, hp: c.hp });
      };
      const clearSmog = (j, c) => { g.cells[j] = null; count(g, 'smog'); res.cleared++; st.smog.push({ i: j, id: c.id }); };
      const charge = (j) => {
        const c = g.cells[j];
        if (!c || gone.has(j)) return;
        if (c.k === 'stone') return hitStone(j, c);
        if (c.k === 'smog') return clearSmog(j, c);
        if (c.k === 'spark') return;
        if (c.ice) { c.ice--; if (!c.ice) count(g, 'ice'); st.thawed.push({ i: j, id: c.id, ice: c.ice }); return; }
        if (c.s) return push(j);
        if (c.p < 4) { c.p++; st.charged.push({ i: j, id: c.id, p: c.p }); }
        if (c.p >= 4) push(j);
      };
      const blast = (j) => {
        const c = g.cells[j];
        if (!c || gone.has(j)) return;
        if (c.k === 'stone') return hitStone(j, c);
        if (c.k === 'smog') return clearSmog(j, c);
        if (c.k === 'spark') return;
        if (c.s) return push(j);
        if (c.ice) { c.ice = 0; count(g, 'ice'); }
        g.cells[j] = null; gone.add(j); count(g, c.c); res.chain++;
        st.blasts.push({ i: j, id: c.id, c: c.c });
      };
      for (const j of queue) {
        const c = g.cells[j];
        if (!c || gone.has(j)) continue;
        g.cells[j] = null; gone.add(j); count(g, c.c); res.chain++;
        st.bursts.push({ i: j, id: c.id, c: c.c, s: c.s });
        const x = j % g.w, y = (j - x) / g.w;
        if (c.s === 1) {
          for (let k = 0; k < g.w; k++) if (g.mask[y * g.w + k]) blast(y * g.w + k);
          for (let k = 0; k < g.h; k++) if (g.mask[k * g.w + x]) blast(k * g.w + x);
        } else if (c.s === 2) {
          for (let k = 0; k < g.cells.length; k++) { const o = g.cells[k]; if (o && o.k === 'orb' && o.c === c.c) blast(k); }
        } else {
          for (let d = 0; d < 4; d++) {
            const nx = x + DX[d], ny = y + DY[d];
            if (nx >= 0 && ny >= 0 && nx < g.w && ny < g.h && g.mask[ny * g.w + nx]) charge(ny * g.w + nx);
          }
        }
      }
      res.steps.push(st);
      queue = next;
    }
    if (res.chain > g.best) g.best = res.chain;
  }

  function spawnPiece(g, onBoard) {
    if (g.sparksLeft > 0 && onBoard.n < g.sparkMax && rand(g) < g.sparkRate) {
      g.sparksLeft--; onBoard.n++;
      return { k: 'spark', id: ++g.ids };
    }
    return orb(g);
  }

  // Everything but frozen orbs and smog falls; new pieces drop in from the top.
  function gravity(g, res) {
    const onBoard = { n: 0 };
    for (const c of g.cells) if (c && c.k === 'spark') onBoard.n++;
    for (let x = 0; x < g.w; x++) {
      const slots = [], items = [];
      for (let y = 0; y < g.h; y++) {
        const j = y * g.w + x, c = g.cells[j];
        if (!g.mask[j] || fixed(c)) continue;
        slots.push(j);
        if (c) items.push([j, c]);
      }
      let s = slots.length - 1;
      for (let k = items.length - 1; k >= 0; k--, s--) {
        const [from, c] = items[k], to = slots[s];
        g.cells[to] = c;
        if (to !== from) res.falls.push({ id: c.id, from, to });
      }
      const drop = s + 1;
      for (; s >= 0; s--) {
        const o = spawnPiece(g, onBoard);
        g.cells[slots[s]] = o;
        res.spawns.push({ i: slots[s], cell: Object.assign({}, o), drop });
      }
    }
  }

  // Let things fall, collect sparks that reached the bottom, and repeat until nothing changes.
  function settle(g, res) {
    for (let pass = 0; pass < 12; pass++) {
      gravity(g, res);
      let got = false;
      for (let x = 0; x < g.w; x++) {
        const b = bottom(g, x), c = b >= 0 ? g.cells[b] : null;
        if (c && c.k === 'spark') { g.cells[b] = null; count(g, 'spark'); res.sparks.push({ i: b, id: c.id }); got = true; }
      }
      if (!got) break;
    }
  }

  // After a move that used a turn: smog spreads if none was cleared, then win or lose.
  function endMove(g, res, free) {
    if (!free && res.cleared === 0) {
      const cand = [];
      for (let i = 0; i < g.cells.length; i++) {
        if (!plain(g.cells[i])) continue;
        const x = i % g.w, y = (i - x) / g.w;
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d], ny = y + DY[d];
          if (nx >= 0 && ny >= 0 && nx < g.w && ny < g.h && g.cells[ny * g.w + nx] && g.cells[ny * g.w + nx].k === 'smog') { cand.push(i); break; }
        }
      }
      if (cand.length) {
        const i = cand[Math.floor(rand(g) * cand.length)], old = g.cells[i];
        g.cells[i] = { k: 'smog', id: ++g.ids };
        res.spread = { i, id: g.cells[i].id, from: old.id };
      }
    }
    if (!free) g.used++;
    if (left(g) === 0) g.state = 'win';
    else if (g.used >= g.moves) g.state = 'lose';
  }

  // Tap cell i (hammer: break or burst it without using a move). Returns null if nothing happens.
  function move(g, i, hammer) {
    if (g.state !== 'play') return null;
    const cell = g.cells[i];
    if (!cell || (!hammer && !tappable(g, i)) || cell.k === 'spark') return null;
    const res = newRes(i);
    let queue = [];
    if (hammer && cell.k === 'stone') {
      g.cells[i] = null; count(g, 'stone');
      res.steps.push(Object.assign(step0(), { cracked: [{ i, id: cell.id, hp: 0 }] }));
    } else if (hammer && cell.k === 'smog') {
      g.cells[i] = null; count(g, 'smog'); res.cleared++;
      res.steps.push(Object.assign(step0(), { smog: [{ i, id: cell.id }] }));
    } else if (hammer && cell.ice) {
      cell.ice = 0; count(g, 'ice');
      res.steps.push(Object.assign(step0(), { thawed: [{ i, id: cell.id, ice: 0 }] }));
    } else if (hammer || cell.s) {
      queue = [i];
    } else {
      cell.p++;
      if (cell.p < 4) { res.charged = { i, id: cell.id, p: cell.p }; endMove(g, res, false); return res; }
      queue = [i];
    }
    chain(g, queue, res);

    // A big chain started by a plain tap leaves a special orb where the tap was.
    if (!hammer && !cell.s) {
      const s = res.chain >= 10 ? 2 : res.chain >= 6 ? 1 : 0;
      if (s && !g.cells[i]) {
        g.cells[i] = { k: 'orb', id: ++g.ids, c: cell.c, p: 3, s, ice: 0 };
        res.special = { i, cell: Object.assign({}, g.cells[i]) };
      }
    }
    settle(g, res);
    endMove(g, res, !!hammer);
    return res;
  }

  // Booster: add a charge to every plain orb in the 3x3 around i. Uses no move.
  function surge(g, i) {
    if (g.state !== 'play' || !g.mask[i]) return null;
    const res = newRes(i), st = step0(), queue = [];
    const x0 = i % g.w, y0 = (i - x0) / g.w;
    for (let y = y0 - 1; y <= y0 + 1; y++) for (let x = x0 - 1; x <= x0 + 1; x++) {
      if (x < 0 || y < 0 || x >= g.w || y >= g.h) continue;
      const j = y * g.w + x, c = g.cells[j];
      if (!plain(c)) continue;
      c.p++; st.charged.push({ i: j, id: c.id, p: Math.min(c.p, 4) });
      if (c.p >= 4) queue.push(j);
    }
    res.steps.push(st);
    if (queue.length) { chain(g, queue, res); settle(g, res); }
    endMove(g, res, true);
    return res;
  }

  // Booster: turn a plain orb into a Prism. Uses no move.
  function prism(g, i) {
    if (g.state !== 'play' || !plain(g.cells[i])) return null;
    const c = g.cells[i];
    c.s = 2; c.p = 3;
    return { i, cell: Object.assign({}, c) };
  }

  // One line per board, for comparing this file with the Godot port.
  function digest(g) {
    const cells = g.cells.map((c, i) => {
      if (!g.mask[i]) return '#';
      if (!c) return '.';
      if (c.k === 'stone') return 'S' + c.hp;
      if (c.k === 'spark') return '*';
      if (c.k === 'smog') return '~';
      return 'o' + c.c + c.p + c.s + c.ice;
    }).join(' ');
    const got = Object.keys(g.got).sort().map((k) => k + '=' + g.got[k]).join(',');
    return `${cells} | used=${g.used} state=${g.state} best=${g.best} sl=${g.sparksLeft} ids=${g.ids} got=${got}`;
  }

  const api = { DX, DY, create, clone, move, surge, prism, left, tappable, bottom, digest, rand };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ChargeCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
