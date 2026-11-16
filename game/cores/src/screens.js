// The three game screens. Each one: create(def, seed, hooks) -> {g, layout, frame, down, move, up, key, busy, addMoves, hammer}.
// hooks: onMove(), onHammerUsed(), onSpecial(kind), sfx timing is handled here.
'use strict';
(function (root) {
  const K = root.Kit, FX = K.FX, S = K.S;
  const Screens = {};

  // A small queue of timed animation steps, shared by the grid screens.
  function Timeline() {
    const q = [];
    let wait = 0;
    return {
      add(fn, after, settle) { q.push({ fn, after: after || 0, settle }); },
      tick(dt, moving) {
        if (wait > 0) { wait -= dt; return; }
        while (q.length) {
          const e = q[0];
          if (e.settling) { if (moving()) return; q.shift(); wait = e.after; if (wait > 0) return; continue; }
          e.fn && e.fn();
          if (e.settle) { e.settling = true; return; }
          q.shift(); wait = e.after;
          if (wait > 0) return;
        }
      },
      get busy() { return q.length > 0 || wait > 0; },
    };
  }

  function callout(n, levels, x, y, size) {
    const words = ['Nice!', 'Great!', 'Amazing!', 'Incredible!'];
    let k = -1;
    for (let i = 0; i < levels.length; i++) if (n >= levels[i]) k = i;
    if (k < 0) return;
    FX.callout(words[k], x, y, size * (1 + k * 0.12));
    if (k >= 2) FX.sparkle(x, y, 12 + k * 6, size * 4);
  }

  // ================= Charge =================
  Screens.charge = function (def, seed, hooks) {
    const C = root.ChargeCore, g = C.create(def, seed), tl = Timeline(), items = new Map();
    const me = { g, hammer: false };
    let L = { x: 0, y: 0, cs: 40, w: 0, h: 0 }, t = 0;
    const pos = (i) => [i % g.w, Math.floor(i / g.w)];
    const px = (x) => L.x + (x + 0.5) * L.cs, py = (y) => L.y + (y + 0.5) * L.cs;
    function view(c, x, y) { return { k: c.k, c: c.c, p: c.p, s: c.s, ice: c.ice, hp: c.hp, x, y, tx: x, ty: y, vy: 0, scale: 1, bounce: 0, land: 0, wiggle: 0 }; }
    function sync(hard) {
      const seen = new Set();
      g.cells.forEach((c, i) => {
        if (!c) return;
        const [x, y] = pos(i);
        seen.add(c.id);
        let it = items.get(c.id);
        if (!it) { it = view(c, x, y); items.set(c.id, it); }
        Object.assign(it, { k: c.k, c: c.c, p: c.p, s: c.s, ice: c.ice, hp: c.hp, tx: x, ty: y });
        if (hard) { it.x = x; it.y = y; it.vy = 0; }
      });
      for (const id of [...items.keys()]) if (!seen.has(id)) items.delete(id);
    }
    sync(true);
    const moving = () => { for (const it of items.values()) if (it.y < it.ty - 0.001) return true; return false; };

    me.layout = (r) => {
      const cs = Math.floor(Math.min(r.w / g.w, r.h / g.h));
      L = { cs, w: cs * g.w, h: cs * g.h, x: r.x + (r.w - cs * g.w) / 2, y: r.y + (r.h - cs * g.h) / 2 };
    };
    me.busy = () => tl.busy || moving();
    me.addMoves = (n) => { g.moves += n; g.state = 'play'; };
    me.at = (i) => [px(i % g.w), py(Math.floor(i / g.w))];

    function burstFx(i, c, k, special) {
      const [x, y] = pos(i), X = px(x), Y = py(y), col = (K.COLORS[c] || K.COLORS[1]).base;
      FX.burst(X, Y, col, 10, L.cs * 4.2, L.cs * 0.09);
      FX.ring(X, Y, L.cs * 0.25, L.cs * (0.85 + Math.min(k, 6) * 0.06), col, 0.4, 4);
      if (special === 1) { FX.beam(L.x, Y, L.x + L.w, Y, col, L.cs * 0.5); FX.beam(X, L.y, X, L.y + L.h, col, L.cs * 0.5); FX.shake(10); S.boom(); }
      if (special === 2) { FX.ring(X, Y, L.cs * 0.5, L.cs * 9, '#fff', 0.7, 10); FX.shake(14); S.boom(); }
    }

    function tap(i) {
      const res = C.move(g, i, me.hammer);
      if (!res) {
        const c = g.cells[i], it = c && items.get(c.id);
        if (it) it.wiggle = 0.35;
        S.thud();
        return;
      }
      S.start();
      if (me.hammer) {
        me.hammer = false; hooks.onHammerUsed();
        const [x, y] = pos(i); FX.ring(px(x), py(y), 4, L.cs * 1.4, '#ffe34d', 0.45, 8); FX.shake(8); S.thud();
      }
      if (res.charged) {
        const it = items.get(res.charged.id);
        if (it) { it.p = res.charged.p; it.bounce = 1; }
        S.tick(res.charged.p);
        hooks.onMove();
        return;
      }
      let n = 0;
      res.steps.forEach((st, k) => {
        tl.add(() => {
          for (const b of st.bursts) { burstFx(b.i, b.c, k, b.s); items.delete(b.id); }
          for (const b of st.blasts) { burstFx(b.i, b.c, k, 0); items.delete(b.id); }
          for (const c of st.charged) { const it = items.get(c.id); if (it) { it.p = c.p; it.bounce = 1; } }
          for (const c of st.thawed) {
            const it = items.get(c.id);
            if (it) { it.ice = 0; const [x, y] = pos(c.i); FX.burst(px(x), py(y), '#dff6ff', 10, L.cs * 3, L.cs * 0.08); }
          }
          for (const c of st.cracked) {
            const it = items.get(c.id), [x, y] = pos(c.i);
            FX.burst(px(x), py(y), '#a9a3bd', 8, L.cs * 3, L.cs * 0.1);
            if (it) { it.hp = c.hp; it.wiggle = 0.3; if (c.hp <= 0) items.delete(c.id); }
          }
          if (st.bursts.length + st.blasts.length) S.pop(n++);
          if (k >= 3) FX.shake(Math.min(9, k * 1.5));
        }, 0.11);
      });
      tl.add(() => {
        if (res.special) {
          const [x, y] = pos(res.special.i), c = res.special.cell, it = view(c, x, y);
          it.scale = 0; items.set(c.id, it);
          S.special();
          FX.sparkle(px(x), py(y), 14, L.cs * 1.5);
          hooks.onSpecial(c.s === 2 ? 'prism' : 'nova');
        }
        for (const f of res.falls) { const it = items.get(f.id); if (it) { const [x, y] = pos(f.to); it.tx = x; it.ty = y; } }
        for (const s of res.spawns) {
          const [x, y] = pos(s.i), it = view(s.cell, x, y);
          it.y = y - s.drop - 0.4; items.set(s.cell.id, it);
        }
        callout(res.chain, [5, 9, 14, 22], L.x + L.w / 2, L.y + L.h * 0.42, L.cs * 0.95);
      }, 0, true);
      tl.add(() => { sync(false); hooks.onMove(); });
    }

    me.down = (x, y) => {
      if (me.busy() || g.state !== 'play') return;
      const cx = Math.floor((x - L.x) / L.cs), cy = Math.floor((y - L.y) / L.cs);
      if (cx < 0 || cy < 0 || cx >= g.w || cy >= g.h) return;
      tap(cy * g.w + cx);
    };
    me.move = me.up = me.key = () => {};

    me.frame = (ctx, dt) => {
      t += dt;
      tl.tick(dt, moving);
      for (const it of items.values()) {
        if (it.y < it.ty) {
          it.vy += 42 * dt; it.y += it.vy * dt;
          if (it.y >= it.ty) { it.y = it.ty; it.vy = 0; it.land = 1; }
        }
        it.bounce = Math.max(0, it.bounce - dt * 4);
        it.land = Math.max(0, it.land - dt * 5);
        it.wiggle = Math.max(0, it.wiggle - dt);
        if (it.scale < 1) it.scale = Math.min(1, it.scale + dt * 4);
      }
      // Board
      ctx.save();
      ctx.fillStyle = 'rgba(12,6,48,0.5)';
      ctx.beginPath(); ctx.roundRect(L.x - 8, L.y - 8, L.w + 16, L.h + 16, 18); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 2; ctx.stroke();
      for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if ((x + y) % 2) { ctx.fillStyle = 'rgba(255,255,255,0.035)'; ctx.fillRect(L.x + x * L.cs, L.y + y * L.cs, L.cs, L.cs); }
      ctx.beginPath(); ctx.rect(L.x - 6, L.y - 2, L.w + 12, L.h + 8); ctx.clip();
      const r = L.cs * 0.4;
      for (const it of items.values()) {
        const X = px(it.x) + Math.sin(it.wiggle * 40) * it.wiggle * 10, Y = py(it.y);
        const sc = it.scale * (1 + Math.sin(it.bounce * Math.PI) * 0.18);
        ctx.save();
        ctx.translate(X, Y); ctx.scale(1 + it.land * 0.12, 1 - it.land * 0.12); ctx.translate(-X, -Y);
        if (it.k === 'stone') K.stone(ctx, X, Y, r * 1.05, it.hp, it.scale);
        else {
          const glow = it.s ? 0.8 : it.p === 3 ? 0.55 + 0.35 * Math.sin(t * 7) : 0;
          K.orb(ctx, X, Y, r, it.c, { scale: sc, glow, glyph: !it.s });
          if (it.s === 1) K.nova(ctx, X, Y, r * sc, t);
          else if (it.s === 2) K.rainbow(ctx, X, Y, r * 0.5, t, sc);
          else K.pips(ctx, X, Y, r * sc, it.p, t);
          if (it.ice) K.ice(ctx, X, Y, L.cs * 0.9, false);
        }
        ctx.restore();
      }
      ctx.restore();
    };
    return me;
  };

  // ================= Gust =================
  Screens.gust = function (def, seed, hooks) {
    const G = root.GustCore, g = G.create(def, seed), tl = Timeline();
    const me = { g, hammer: false };
    let L = { x: 0, y: 0, cs: 40, w: 0, h: 0 }, t = 0, start = null;
    const grid = new Array(g.cells.length).fill(null);
    const pos = (i) => [i % g.w, Math.floor(i / g.w)];
    const px = (x) => L.x + (x + 0.5) * L.cs, py = (y) => L.y + (y + 0.5) * L.cs;
    const mk = (v, i, sc) => { const [x, y] = pos(i); return { v, ice: g.ice[i], x, y, tx: x, ty: y, scale: sc == null ? 1 : sc, land: 0 }; };
    function rebuild() { for (let i = 0; i < g.cells.length; i++) grid[i] = g.cells[i] !== 0 && g.cells[i] !== G.ROCK ? mk(g.cells[i], i) : null; }
    rebuild();
    const moving = () => grid.some((it) => it && (it.x !== it.tx || it.y !== it.ty));

    me.layout = (r) => {
      const cs = Math.floor(Math.min(r.w / g.w, r.h / g.h));
      L = { cs, w: cs * g.w, h: cs * g.h, x: r.x + (r.w - cs * g.w) / 2, y: r.y + (r.h - cs * g.h) / 2 };
    };
    me.busy = () => tl.busy || moving();
    me.addMoves = (n) => { g.moves += n; g.state = 'play'; };
    me.at = (i) => [px(i % g.w), py(Math.floor(i / g.w))];

    function swipe(dir) {
      const res = G.move(g, dir);
      if (!res) { FX.shake(4); S.thud(); return; }
      S.start(); S.whoosh();
      let n = 0;
      for (const st of res.steps) {
        tl.add(() => {
          for (const [from, to] of st.slides) { const it = grid[from]; grid[from] = null; grid[to] = it; if (it) { const [x, y] = pos(to); it.tx = x; it.ty = y; } }
        }, 0.02, true);
        if (!(st.pops.length + st.crates.length + st.thawed.length)) continue;
        tl.add(() => {
          for (const p of st.pops) {
            const [x, y] = pos(p.i), col = K.COLORS[G.col(p.v)].base;
            FX.burst(px(x), py(y), col, 9, L.cs * 4, L.cs * 0.1);
            FX.ring(px(x), py(y), L.cs * 0.2, L.cs * 0.8, col, 0.35, 4);
            grid[p.i] = null;
          }
          for (const f of st.fired) {
            const [x, y] = pos(f.i), X = px(x), Y = py(y);
            if (f.s === 1) FX.beam(L.x, Y, L.x + L.w, Y, '#fff3a8', L.cs * 0.6);
            else if (f.s === 2) FX.beam(X, L.y, X, L.y + L.h, '#fff3a8', L.cs * 0.6);
            else FX.ring(X, Y, L.cs * 0.4, L.cs * 2.6, '#ffcf4d', 0.5, 10);
            FX.shake(9); S.boom();
          }
          for (const i of st.crates) { const [x, y] = pos(i); FX.burst(px(x), py(y), '#c98a4b', 12, L.cs * 4, L.cs * 0.12); grid[i] = null; }
          for (const i of st.thawed) { const [x, y] = pos(i); if (grid[i]) grid[i].ice = 0; FX.burst(px(x), py(y), '#dff6ff', 10, L.cs * 3, L.cs * 0.08); }
          for (const m of st.made) { grid[m.i] = mk(m.v, m.i, 0); FX.sparkle(px(pos(m.i)[0]), py(pos(m.i)[1]), 10, L.cs); S.special(); hooks.onSpecial(G.spc(m.v) === 3 ? 'gbomb' : 'rocket'); }
          S.pop(n++);
          if (n >= 2) callout(n, [2, 3, 4, 5], L.x + L.w / 2, L.y + L.h * 0.4, L.cs * 0.85);
        }, 0.16);
      }
      tl.add(() => {
        for (const [i, v] of res.spawned) grid[i] = mk(v, i, 0);
        // Safety: the picture must match the rules.
        if (grid.some((it, i) => (it ? it.v : (g.cells[i] === G.ROCK ? G.ROCK : 0)) !== g.cells[i])) rebuild();
        hooks.onMove();
      });
    }

    function smash(i) {
      const res = G.hammer(g, i);
      if (!res) return;
      me.hammer = false; hooks.onHammerUsed(); S.start(); S.thud(); FX.shake(8);
      for (const c of res.cleared) { const [x, y] = pos(c.i); FX.burst(px(x), py(y), c.v > 0 ? K.COLORS[G.col(c.v)].base : '#c98a4b', 12, L.cs * 4, L.cs * 0.1); grid[c.i] = null; }
      hooks.onMove();
    }

    const cellAt = (x, y) => { const cx = Math.floor((x - L.x) / L.cs), cy = Math.floor((y - L.y) / L.cs); return cx < 0 || cy < 0 || cx >= g.w || cy >= g.h ? -1 : cy * g.w + cx; };
    me.down = (x, y) => { start = [x, y]; };
    me.move = () => {};
    me.up = (x, y) => {
      if (!start) return;
      const dx = x - start[0], dy = y - start[1], d = Math.hypot(dx, dy);
      const s0 = start; start = null;
      if (me.busy() || g.state !== 'play') return;
      if (d < Math.max(14, L.cs * 0.3)) { if (me.hammer) { const i = cellAt(s0[0], s0[1]); if (i >= 0) smash(i); } return; }
      swipe(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
    };
    me.key = (dir) => { if (!me.busy() && g.state === 'play') swipe(dir); };

    me.frame = (ctx, dt) => {
      t += dt;
      tl.tick(dt, moving);
      const sp = 24 * dt;
      for (const it of grid) {
        if (!it) continue;
        if (it.scale < 1) it.scale = Math.min(1, it.scale + dt * 4.5);
        const dx = it.tx - it.x, dy = it.ty - it.y, d = Math.hypot(dx, dy);
        if (d > 0) { if (d <= sp) { it.x = it.tx; it.y = it.ty; it.land = 1; } else { it.x += dx / d * sp; it.y += dy / d * sp; } }
        it.land = Math.max(0, it.land - dt * 6);
      }
      ctx.save();
      ctx.fillStyle = 'rgba(12,6,48,0.5)';
      ctx.beginPath(); ctx.roundRect(L.x - 8, L.y - 8, L.w + 16, L.h + 16, 18); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 2; ctx.stroke();
      for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
        const i = y * g.w + x;
        if (g.cells[i] === G.ROCK) K.rock(ctx, px(x), py(y), L.cs * 0.94);
        else if ((x + y) % 2) { ctx.fillStyle = 'rgba(255,255,255,0.035)'; ctx.fillRect(L.x + x * L.cs, L.y + y * L.cs, L.cs, L.cs); }
      }
      const s = L.cs * 0.86;
      for (const it of grid) {
        if (!it) continue;
        const X = px(it.x), Y = py(it.y);
        if (it.v === G.CRATE) { K.crate(ctx, X, Y, s, it.scale); continue; }
        K.block(ctx, X, Y, s, G.col(it.v), { scale: it.scale, squash: it.land * 0.1 });
        const sp2 = G.spc(it.v);
        if (sp2 === 1 || sp2 === 2) K.rocket(ctx, X, Y, s * it.scale, sp2 === 2, t);
        else if (sp2 === 3) K.bomb(ctx, X, Y + s * 0.05, s * 0.28, t, it.scale);
        if (it.ice) K.ice(ctx, X, Y, L.cs * 0.94, false);
      }
      ctx.restore();
    };
    return me;
  };

  // ================= Lasso =================
  Screens.lasso = function (def, seed, hooks) {
    const Lc = root.LassoCore, g = Lc.create(def, seed);
    const me = { g, hammer: false };
    let T = { s: 3, ox: 0, oy: 0 }, acc = 0, t = 0, path = null, live = { verdict: 'none', caught: [] }, flash = null;
    const toW = (x, y) => [(x - T.ox) / T.s, (y - T.oy) / T.s];
    const X = (x) => T.ox + x * T.s, Y = (y) => T.oy + y * T.s;

    me.layout = (r) => {
      const s = Math.min(r.w / 100, r.h / g.H);
      T = { s, ox: r.x + (r.w - 100 * s) / 2, oy: r.y + (r.h - g.H * s) / 2 };
    };
    me.busy = () => !Lc.still(g);
    me.at = (x, y) => [X(x), Y(y)];
    me.addMoves = (n) => { g.moves += n; g.state = 'play'; };

    function pieceAt(wx, wy) {
      let best = null, bd = g.r * 1.1;
      for (const p of g.pieces) { const d = Math.hypot(p.x - wx, p.y - wy); if (d < bd) { bd = d; best = p; } }
      return best;
    }

    function effects(res) {
      const col = (c) => (K.COLORS[c] || { base: '#cfc8e6' }).base;
      res.removed.forEach((p, k) => {
        if (p.c === 0) { FX.burst(X(p.x), Y(p.y), '#a9a3bd', 14, T.s * 30, T.s * 1.2); return; }
        FX.burst(X(p.x), Y(p.y), col(p.c), 9, T.s * 32, T.s * 0.9);
        FX.ring(X(p.x), Y(p.y), T.s * 2, T.s * 7, col(p.c), 0.35, 4);
      });
      for (const p of res.freed) { FX.burst(X(p.x), Y(p.y), '#e8e4f5', 10, T.s * 26, T.s * 0.7); FX.ring(X(p.x), Y(p.y), T.s * 4, T.s * 10, '#fff', 0.4, 3); }
      for (const p of res.cracked) if (p.hp > 0) FX.burst(X(p.x), Y(p.y), '#a9a3bd', 6, T.s * 20, T.s * 0.8);
      for (const f of res.fired) {
        if (f.s === 1) { FX.ring(X(f.x), Y(f.y), T.s * 3, T.s * 26, '#ffcf4d', 0.5, 10); FX.shake(12); }
        else { FX.ring(X(f.x), Y(f.y), T.s * 3, T.s * 60, '#fff', 0.7, 8); FX.shake(10); }
        S.boom();
      }
      const n = res.removed.length;
      for (let k = 0; k < Math.min(n, 10); k++) setTimeout(() => S.pop(k), k * 45);
    }

    function close() {
      const pts = path; path = null;
      if (!pts) return;
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (len < g.r * 0.8) {
        const p = pieceAt(pts[0][0], pts[0][1]);
        if (!p) return;
        if (me.hammer) {
          const res = Lc.hammer(g, p);
          if (res) { me.hammer = false; hooks.onHammerUsed(); FX.shake(8); S.thud(); effects(res); hooks.onMove(); }
          return;
        }
        if (p.s) { const res = Lc.loop(g, [p]); if (res.verdict === 'good') { effects(res); hooks.onMove(); } }
        return;
      }
      const caught = Lc.inside(g, pts), res = Lc.loop(g, caught);
      if (res.verdict === 'none') return;
      S.start();
      if (res.verdict === 'mixed') {
        flash = { pts, t: 0.5 }; S.bad(); FX.shake(6);
        const c = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
        FX.text(X(c[0]), Y(c[1]), 'Mixed!  −1 move', T.s * 6, '#ff9db0');
        hooks.onMove();
        return;
      }
      effects(res);
      if (res.special) { S.special(); hooks.onSpecial(res.special === 2 ? 'rainbow' : 'bomb'); }
      callout(res.n, [4, 5, 7, 10], X(50), Y(g.H * 0.35), T.s * 9);
      hooks.onMove();
    }

    me.down = (x, y) => { if (g.state !== 'play') return; path = [toW(x, y)]; live = { verdict: 'none', caught: [] }; };
    me.move = (x, y) => {
      if (!path) return;
      const p = toW(x, y), q = path[path.length - 1];
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.2) return;
      path.push(p);
      if (path.length % 2 === 0) { const caught = Lc.inside(g, path); live = { verdict: Lc.judge(caught), caught }; }
    };
    me.up = () => close();
    me.key = () => {};

    me.frame = (ctx, dt) => {
      t += dt;
      acc += dt;
      let n = 0;
      while (acc >= Lc.DT && n++ < 4) { Lc.step(g); acc -= Lc.DT; }
      if (acc > Lc.DT) acc = 0;
      // Tray
      ctx.save();
      const tx = X(0), ty = Y(0), tw = 100 * T.s, th = g.H * T.s;
      ctx.fillStyle = 'rgba(12,6,48,0.5)';
      ctx.beginPath(); ctx.roundRect(tx - 8, ty - 8, tw + 16, th + 16, 22); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.roundRect(tx - 4, ty - 4, tw + 8, th + 8, 18); ctx.clip();
      const r = g.r * T.s, caught = path ? new Set(live.caught) : null;
      for (const p of g.pieces) {
        const x = X(p.x), y = Y(p.y);
        if (p.c === 0) K.stone(ctx, x, y, r, p.hp);
        else if (p.s === 1) K.bomb(ctx, x, y, r, t);
        else if (p.s === 2) { K.orb(ctx, x, y, r, p.c, { glow: 1 }); K.rainbow(ctx, x, y, r * 0.55, t); }
        else K.orb(ctx, x, y, r, p.c);
        if (p.cage) K.cage(ctx, x, y, r);
        if (caught && caught.has(p)) { ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, r * 1.08, 0, 6.283); ctx.stroke(); }
      }
      ctx.restore();
      // The loop being drawn: white while empty, the catch's colour when clean, red when mixed.
      const drawPath = (pts, color, alpha) => {
        ctx.save();
        ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = Math.max(4, T.s * 1.4); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.shadowColor = color; ctx.shadowBlur = 14;
        ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1])))); ctx.stroke();
        if (pts.length > 2) { ctx.setLineDash([6, 8]); ctx.globalAlpha = alpha * 0.6; ctx.beginPath(); ctx.moveTo(X(pts[pts.length - 1][0]), Y(pts[pts.length - 1][1])); ctx.lineTo(X(pts[0][0]), Y(pts[0][1])); ctx.stroke(); }
        ctx.restore();
      };
      if (path && path.length > 1) {
        const v = live.verdict, first = live.caught.find((p) => !p.s);
        drawPath(path, v === 'mixed' ? '#ff4d6d' : v === 'good' ? (first ? K.COLORS[first.c].hi : '#fff') : '#ffffff', 0.95);
      }
      if (flash) { flash.t -= dt; if (flash.t <= 0) flash = null; else drawPath(flash.pts, '#ff4d6d', flash.t * 2); }
    };
    return me;
  };

  root.Screens = Screens;
})(window);
