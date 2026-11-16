// Charge: rules only. Tap an orb to add a charge; at 4 it bursts and charges its four neighbours,
// which can burst in turn. Orbs then fall and new ones drop in.
// A cell is null, an orb {k:'orb', id, c, p, s, ice} or a stone {k:'stone', id, hp}.
// s: 0 plain, 1 Nova (clears its row and column), 2 Prism (bursts every orb of its colour).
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

  function create(def, seed) {
    const g = {
      w: def.w || 7, h: def.h || 9, colors: def.colors || 4, pw: def.pw || [0.4, 0.35, 0.25],
      cells: [], goals: Object.assign({}, def.goals), got: {}, moves: def.moves || 99, used: 0,
      rng: (seed >>> 0) ^ 0x2C1B3C6D, ids: 0, state: 'play', best: 0,
    };
    for (const k in g.goals) g.got[k] = 0;
    for (let i = 0; i < g.w * g.h; i++) g.cells.push(orb(g));
    const free = () => {
      for (;;) {
        const i = Math.floor(rand(g) * g.cells.length), c = g.cells[i];
        if (i >= g.w && c.k === 'orb' && !c.ice) return i;
      }
    };
    for (let n = 0; n < (def.stones || 0); n++) g.cells[free()] = { k: 'stone', id: ++g.ids, hp: 2 };
    for (let n = 0; n < (def.ice || 0); n++) g.cells[free()].ice = 1;
    return g;
  }

  const clone = (g) => Object.assign({}, g, { cells: g.cells.map((c) => c && Object.assign({}, c)), goals: Object.assign({}, g.goals), got: Object.assign({}, g.got) });
  const left = (g) => { let n = 0; for (const k in g.goals) n += Math.max(0, g.goals[k] - g.got[k]); return n; };
  const count = (g, k) => { if (k in g.got) g.got[k]++; };
  const tappable = (g, i) => { const c = g.cells[i]; return !!c && c.k === 'orb' && !c.ice; };

  function finish(g, hammer) {
    if (!hammer) g.used++;
    if (left(g) === 0) g.state = 'win';
    else if (g.used >= g.moves) g.state = 'lose';
  }

  // Tap cell i (hammer: break or burst it without using a move). Returns null if nothing happens.
  function move(g, i, hammer) {
    if (g.state !== 'play') return null;
    const cell = g.cells[i];
    if (!cell || (!hammer && !tappable(g, i))) return null;
    const res = { steps: [], special: null, falls: [], spawns: [], chain: 0, tapped: i, charged: null };
    let queue = [];
    if (hammer && cell.k === 'stone') {
      g.cells[i] = null; count(g, 'stone');
      res.steps.push({ bursts: [], blasts: [], charged: [], thawed: [], cracked: [{ i, id: cell.id, hp: 0 }] });
    } else if (hammer && cell.ice) {
      cell.ice = 0; count(g, 'ice');
      res.steps.push({ bursts: [], blasts: [], charged: [], thawed: [{ i, id: cell.id }], cracked: [] });
    } else if (hammer || cell.s) {
      queue = [i];
    } else {
      cell.p++;
      if (cell.p < 4) { res.charged = { i, id: cell.id, p: cell.p }; finish(g, false); return res; }
      queue = [i];
    }

    const gone = new Set();
    while (queue.length) {
      const st = { bursts: [], blasts: [], charged: [], thawed: [], cracked: [] }, next = [];
      const push = (j) => { if (!gone.has(j) && !next.includes(j) && !queue.includes(j)) next.push(j); };
      const hitStone = (j, c) => {
        c.hp--;
        if (c.hp <= 0) { g.cells[j] = null; count(g, 'stone'); }
        st.cracked.push({ i: j, id: c.id, hp: c.hp });
      };
      const charge = (j) => {
        const c = g.cells[j];
        if (!c || gone.has(j)) return;
        if (c.k === 'stone') return hitStone(j, c);
        if (c.ice) { c.ice = 0; count(g, 'ice'); st.thawed.push({ i: j, id: c.id }); return; }
        if (c.s) return push(j);
        if (c.p < 4) { c.p++; st.charged.push({ i: j, id: c.id, p: c.p }); }
        if (c.p >= 4) push(j);
      };
      const blast = (j) => {
        const c = g.cells[j];
        if (!c || gone.has(j)) return;
        if (c.k === 'stone') return hitStone(j, c);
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
          for (let k = 0; k < g.w; k++) blast(y * g.w + k);
          for (let k = 0; k < g.h; k++) blast(k * g.w + x);
        } else if (c.s === 2) {
          for (let k = 0; k < g.cells.length; k++) { const o = g.cells[k]; if (o && o.k === 'orb' && o.c === c.c) blast(k); }
        } else {
          for (let d = 0; d < 4; d++) {
            const nx = x + DX[d], ny = y + DY[d];
            if (nx >= 0 && ny >= 0 && nx < g.w && ny < g.h) charge(ny * g.w + nx);
          }
        }
      }
      res.steps.push(st);
      queue = next;
    }
    if (res.chain > g.best) g.best = res.chain;

    // A big chain started by a plain tap leaves a special orb where the tap was.
    if (!hammer && !cell.s) {
      const s = res.chain >= 10 ? 2 : res.chain >= 6 ? 1 : 0;
      if (s && !g.cells[i]) {
        g.cells[i] = { k: 'orb', id: ++g.ids, c: cell.c, p: 3, s, ice: 0 };
        res.special = { i, cell: Object.assign({}, g.cells[i]) };
      }
    }

    // Everything but frozen orbs falls; new orbs drop in from the top.
    for (let x = 0; x < g.w; x++) {
      const slots = [], items = [];
      for (let y = 0; y < g.h; y++) {
        const j = y * g.w + x, c = g.cells[j];
        if (c && c.ice) continue;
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
        const o = orb(g);
        g.cells[slots[s]] = o;
        res.spawns.push({ i: slots[s], cell: Object.assign({}, o), drop });
      }
    }
    finish(g, hammer);
    return res;
  }

  const api = { DX, DY, create, clone, move, left, tappable, rand };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ChargeCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
