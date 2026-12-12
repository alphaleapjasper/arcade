// Koi: drawing. Reads the game state, never changes it.
'use strict';
(function (root) {
  const Koi = root.Koi;

  // The eleven kinds, small to large. Names are real goldfish and koi varieties.
  const KINDS = [
    { name: 'Fry', base: '#a7b39a', fin: '#c9d2bd' },
    { name: 'Medaka', base: '#f3cf7a', fin: '#f8e3ad' },
    { name: 'Wakin', base: '#ef6a2f', fin: '#f79a63' },
    { name: 'Comet', base: '#fbf5ea', fin: '#f6b08f', marks: [['#e2452a', 2, 0.115]], tail: 1.5 },
    { name: 'Shubunkin', base: '#93b4cd', fin: '#c4d7e5', marks: [['#ee7a3a', 3, 0.075], ['#26262b', 8, 0.032]] },
    { name: 'Kohaku', base: '#fdf9f1', fin: '#fbe9dc', marks: [['#e0402a', 3, 0.1]] },
    { name: 'Sanke', base: '#fdf9f1', fin: '#f4ece2', marks: [['#e0402a', 2, 0.105], ['#1d1d22', 5, 0.04]] },
    { name: 'Showa', base: '#222127', fin: '#4a4850', marks: [['#e0402a', 2, 0.11], ['#fbf7ef', 3, 0.07]] },
    { name: 'Asagi', base: '#6585a6', fin: '#e8805f', net: '#3f5b7a', sides: '#de5a3a' },
    { name: 'Tancho', base: '#fffcf5', fin: '#f6efe6', crown: '#e23a26' },
    { name: 'Ogon', base: '#f2bd3d', fin: '#f9db85', shine: '#fff3c4' },
  ];

  // Body half-width along the spine, nose (0) to tail root (1), as a share of the widest point.
  const PROFILE = [0.5, 0.86, 1, 0.96, 0.82, 0.62, 0.4, 0.22, 0.13];
  const N = PROFILE.length - 1;

  function hash(n) { let t = (n * 0x9E3779B1) >>> 0; t ^= t >>> 15; t = Math.imul(t, 0x85EBCA6B); t ^= t >>> 13; return (t >>> 0) / 4294967296; }

  // Draws one fish, nose toward +x, centred on the origin. len is its full body length in pixels.
  function drawFish(ctx, tier, len, phase, sway, seed, opts) {
    const k = KINDS[tier - 1], o = opts || {};
    const W = len * 0.25, body = len * 0.78, x0 = len * 0.44;
    const sx = [], sy = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      sx.push(x0 - u * body);
      sy.push(Math.sin(phase - u * 3.4) * sway * len * Math.pow(u, 1.6));
    }
    const path = new Path2D();
    path.moveTo(sx[0] + W * 0.42, sy[0]);
    for (let i = 0; i <= N; i++) {
      const w = PROFILE[i] * W;
      if (i === 0) path.quadraticCurveTo(sx[0] + W * 0.36, sy[0] - w, sx[0], sy[0] - w);
      else path.quadraticCurveTo(sx[i - 1], sy[i - 1] - PROFILE[i - 1] * W, (sx[i - 1] + sx[i]) / 2, (sy[i - 1] + sy[i]) / 2 - (PROFILE[i - 1] + PROFILE[i]) * W / 2);
    }
    path.lineTo(sx[N], sy[N] - PROFILE[N] * W);
    path.lineTo(sx[N], sy[N] + PROFILE[N] * W);
    for (let i = N; i >= 1; i--) {
      path.quadraticCurveTo(sx[i], sy[i] + PROFILE[i] * W, (sx[i - 1] + sx[i]) / 2, (sy[i - 1] + sy[i]) / 2 + (PROFILE[i - 1] + PROFILE[i]) * W / 2);
    }
    path.quadraticCurveTo(sx[0] + W * 0.36, sy[0] + PROFILE[0] * W, sx[0] + W * 0.42, sy[0]);
    path.closePath();

    // Tail fin: two soft lobes that trail the last spine point.
    const tl = len * 0.2 * (k.tail || 1), ta = Math.sin(phase - 3.9) * sway * 5;
    const tail = new Path2D();
    for (const side of [-1, 1]) {
      const a = Math.PI + ta + side * 0.42;
      tail.moveTo(sx[N], sy[N]);
      tail.quadraticCurveTo(sx[N] + Math.cos(a - side * 0.5) * tl * 0.7, sy[N] + Math.sin(a - side * 0.5) * tl * 0.7, sx[N] + Math.cos(a) * tl, sy[N] + Math.sin(a) * tl);
      tail.quadraticCurveTo(sx[N] + Math.cos(a + side * 0.75) * tl * 0.55, sy[N] + Math.sin(a + side * 0.75) * tl * 0.55, sx[N], sy[N]);
    }

    if (o.silhouette) {
      ctx.fillStyle = o.silhouette;
      ctx.fill(tail); ctx.fill(path);
      return;
    }

    // Fins sit under the body.
    ctx.fillStyle = k.fin;
    ctx.globalAlpha = (o.alpha || 1) * 0.72;
    ctx.fill(tail);
    const fx = sx[2], fy = sy[2], fl = len * 0.17, flap = Math.sin(phase * 0.8) * 0.18;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(fx, fy + side * W * 0.86);
      ctx.rotate(side * (0.95 + flap));
      ctx.beginPath(); ctx.ellipse(-fl * 0.45, 0, fl * 0.62, fl * 0.3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = o.alpha || 1;

    ctx.fillStyle = k.base;
    ctx.fill(path);

    // Markings, clipped to the body. Their places come from the fish's own seed.
    ctx.save();
    ctx.clip(path);
    const at = (u, v) => { const f = Math.min(N - 0.001, u * N), i = Math.floor(f), t = f - i; return [sx[i] + (sx[i + 1] - sx[i]) * t, sy[i] + (sy[i + 1] - sy[i]) * t + v * W]; };
    if (k.sides) { ctx.fillStyle = k.sides; for (const s of [-1, 1]) for (let i = 1; i < N - 1; i++) { const p = at(i / N, s * 0.95); ctx.beginPath(); ctx.arc(p[0], p[1], W * 0.42, 0, 6.3); ctx.fill(); } }
    if (k.net) {
      ctx.strokeStyle = k.net; ctx.lineWidth = Math.max(0.6, len * 0.012);
      for (let i = 2; i < N * 2 - 3; i++) for (const v of [-0.34, 0, 0.34]) { const p = at(i / (N * 2), v + (i % 2) * 0.17 - 0.08); ctx.beginPath(); ctx.arc(p[0], p[1], W * 0.17, 0.9, 5.4); ctx.stroke(); }
    }
    let n = 0;
    for (const [color, count, size] of k.marks || []) {
      ctx.fillStyle = color;
      for (let i = 0; i < count; i++, n++) {
        const u = 0.1 + 0.72 * ((i + hash(seed * 7 + n)) / count), v = (hash(seed * 13 + n) - 0.5) * 1.2;
        const p = at(u, v), r = len * size * (0.75 + hash(seed * 17 + n) * 0.5);
        ctx.beginPath(); ctx.ellipse(p[0], p[1], r * 1.25, r, hash(seed + n) * 3, 0, 6.3); ctx.fill();
      }
    }
    if (k.crown) { const p = at(0.1, 0); ctx.fillStyle = k.crown; ctx.beginPath(); ctx.arc(p[0], p[1], W * 0.5, 0, 6.3); ctx.fill(); }
    if (k.shine) { const g = ctx.createLinearGradient(0, -W, 0, W); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, k.shine); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.globalAlpha = 0.55 * (o.alpha || 1); ctx.fillStyle = g; ctx.fillRect(-len, -W * 0.4, len * 2, W * 0.8); ctx.globalAlpha = o.alpha || 1; }
    // A darker back gives the body some roundness.
    ctx.strokeStyle = 'rgba(20,30,40,0.16)'; ctx.lineWidth = W * 0.3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(sx[2], sy[2]); for (let i = 3; i <= N - 1; i++) ctx.lineTo(sx[i], sy[i]); ctx.stroke();
    ctx.restore();

    if (len > 16) {
      ctx.fillStyle = tier === 8 ? '#f4efe6' : '#16181c';
      const e = at(0.045, 0), er = Math.max(0.9, len * 0.022);
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(e[0], e[1] + s * W * 0.5, er, 0, 6.3); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }

  function Renderer(canvas) {
    const ctx = canvas.getContext('2d');
    const R = { view: { s: 1, ox: 0, oy: 0, w: 0, h: 0, top: 0, bottom: 0 }, fx: [], looks: new Map(), colors: {}, time: 0, calm: false };
    let caustic = null, bank = null;

    R.readTheme = () => {
      const cs = getComputedStyle(document.documentElement);
      for (const n of ['bank', 'bank-2', 'shallow', 'water-1', 'water-2', 'ink', 'accent', 'warn', 'ripple', 'pad', 'pad-2', 'ghost']) R.colors[n] = cs.getPropertyValue('--' + n).trim();
      bank = null;
    };

    // box: the safe area for the pond in CSS pixels {left, top, width, height}; hud/ladder are reserved heights.
    R.resize = (box, hud, ladder) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1), w = window.innerWidth, h = window.innerHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
      const cfg = Koi.DEFAULTS;
      const s = Math.min((box.width - 12) / (2 * cfg.hx), (box.height - hud - ladder - 10) / (2 * cfg.hy));
      R.view = { s, dpr, w, h, ox: box.left + box.width / 2, oy: box.top + hud + (box.height - hud - ladder) / 2, ladderY: box.top + box.height - ladder / 2, box };
      bank = null;
    };

    R.toWorld = (px, py) => [(px - R.view.ox) / R.view.s, (py - R.view.oy) / R.view.s];

    function pondPath(cfg, inset) {
      const v = R.view, p = new Path2D();
      const hx = (cfg.hx - inset) * v.s, hy = (cfg.hy - inset) * v.s, rc = Math.max(0, cfg.rc - inset) * v.s;
      p.roundRect(v.ox - hx, v.oy - hy, hx * 2, hy * 2, rc);
      return p;
    }

    function makeBank() {
      const v = R.view, c = document.createElement('canvas');
      c.width = canvas.width; c.height = canvas.height;
      const x = c.getContext('2d');
      x.scale(v.dpr, v.dpr);
      x.fillStyle = R.colors.bank; x.fillRect(0, 0, v.w, v.h);
      // Moss and pebbles: a few hundred soft specks, denser near the water.
      for (let i = 0; i < 900; i++) {
        const px = hash(i * 3 + 1) * v.w, py = hash(i * 3 + 2) * v.h, r = 0.6 + hash(i * 3 + 3) * 2.4;
        x.globalAlpha = 0.1 + hash(i) * 0.25;
        x.fillStyle = i % 3 ? R.colors['bank-2'] : R.colors.ghost;
        x.beginPath(); x.ellipse(px, py, r * 1.4, r, hash(i * 5) * 3, 0, 6.3); x.fill();
      }
      x.globalAlpha = 1;
      return c;
    }

    function makeCaustic() {
      const c = document.createElement('canvas'); c.width = c.height = 256;
      const x = c.getContext('2d');
      x.strokeStyle = '#fff'; x.lineCap = 'round'; x.filter = 'blur(1.5px)';
      for (let i = 0; i < 46; i++) {
        const px = hash(i * 11) * 256, py = hash(i * 11 + 1) * 256, a = hash(i * 11 + 2) * 6.3, l = 18 + hash(i * 11 + 3) * 34;
        x.lineWidth = 1 + hash(i * 11 + 4) * 2.2; x.globalAlpha = 0.25 + hash(i * 11 + 5) * 0.5;
        for (const [dx, dy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) {
          x.beginPath(); x.moveTo(px + dx, py + dy);
          x.quadraticCurveTo(px + dx + Math.cos(a + 0.8) * l * 0.6, py + dy + Math.sin(a + 0.8) * l * 0.6, px + dx + Math.cos(a) * l, py + dy + Math.sin(a) * l);
          x.stroke();
        }
      }
      return c;
    }

    R.burst = (x, y, color, n, speed) => {
      for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 + hash(i + x) * 0.6, v = speed * (0.5 + hash(i * 3 + y)); R.fx.push({ kind: 'dot', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: 0.5 + hash(i) * 0.4, color }); }
    };
    R.ring = (x, y, r0, r1, life, color, width) => R.fx.push({ kind: 'ring', x, y, r0, r1, t: 0, life, color, width: width || 1.5 });
    R.label = (x, y, text) => R.fx.push({ kind: 'text', x, y, text, t: 0, life: 1.1 });
    R.dragon = (x, y) => R.fx.push({ kind: 'dragon', x, y, t: 0, life: 2.4 });

    R.draw = (g, dt, ui) => {
      const v = R.view, cfg = g.cfg, C = R.colors;
      R.time += dt;
      const t = R.time;
      ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
      if (!bank) bank = makeBank();
      if (!caustic) caustic = makeCaustic();
      ctx.drawImage(bank, 0, 0, v.w, v.h);

      // Stream: a channel from the top of the screen into the pond.
      const chan = 10 * v.s, top = v.oy - cfg.hy * v.s;
      const pond = pondPath(cfg, 0), water = new Path2D(pond);
      water.rect(v.ox - chan, -2, chan * 2, top + cfg.rc * v.s * 0.5 + 2);

      // Soft dark edge where the bank meets the water.
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.28)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 3;
      ctx.fillStyle = C.shallow; ctx.fill(water);
      ctx.restore();

      ctx.save();
      ctx.clip(water);
      const grad = ctx.createRadialGradient(v.ox, v.oy + cfg.hy * v.s * 0.15, 10, v.ox, v.oy, cfg.hy * v.s * 1.05);
      grad.addColorStop(0, C['water-2']); grad.addColorStop(1, C['water-1']);
      ctx.fillStyle = grad; ctx.fill(pondPath(cfg, cfg.shallow * 0.9));
      // Feather the step between shallow and deep water.
      ctx.strokeStyle = C.shallow; ctx.globalAlpha = 0.35; ctx.lineWidth = cfg.shallow * v.s * 1.1; ctx.stroke(pondPath(cfg, cfg.shallow * 0.9));
      ctx.globalAlpha = 0.2; ctx.lineWidth = cfg.shallow * v.s * 2.4; ctx.stroke(pondPath(cfg, cfg.shallow * 0.9));
      ctx.globalAlpha = 1;

      // Caustic light, two layers drifting against each other.
      if (!R.calm || !R._c) { R._c = [(t * 7) % 256, (t * 4) % 256]; }
      ctx.globalCompositeOperation = 'soft-light';
      for (const [k, sc, al] of [[0, 1.5, 0.36], [1, 2.3, 0.26]]) {
        ctx.globalAlpha = al;
        const off = R._c[k] * (k ? -1 : 1);
        ctx.save(); ctx.scale(sc, sc);
        ctx.fillStyle = ctx.createPattern(caustic, 'repeat');
        ctx.translate(off, off * 0.6);
        ctx.fillRect(-off - 300, -off * 0.6 - 300, v.w / sc + 600, v.h / sc + 600);
        ctx.restore();
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;

      // Current lines in the stream.
      ctx.strokeStyle = C.ripple; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
      for (let i = 0; i < 7; i++) {
        const x = v.ox + (hash(i * 9) - 0.5) * chan * 1.5, y = ((hash(i * 9 + 1) * 300 + t * (R.calm ? 0 : 26 + i * 3)) % (top + 40)) - 20;
        ctx.globalAlpha = 0.22; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 10 + hash(i) * 8); ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // The next two fish wait in the stream, nose down.
      const q = g.queue;
      for (let i = 1; i >= 0; i--) {
        if (q[i] == null) continue;
        const len = Koi.radius(cfg, q[i]) * 2.45 * v.s, y = top - (i === 0 ? len * 0.5 + 2 : len * 0.5 + Koi.radius(cfg, q[0]) * 2.45 * v.s + 8);
        ctx.save(); ctx.translate(v.ox + Math.sin(t * 1.3 + i) * 1.5, y + (ui.nudge || 0) * (i ? 0.5 : 1)); ctx.rotate(Math.PI / 2);
        drawFish(ctx, q[i], len, t * 5 + i * 2, 0.05, 900 + g.drawn - 1 + i, { alpha: i ? 0.7 : 1 });
        ctx.restore();
      }

      // Fish, largest first so small ones stay visible.
      const order = g.fish.slice().sort((a, b) => b.r - a.r);
      const seen = new Set();
      for (const f of order) {
        seen.add(f.id);
        let L = R.looks.get(f.id);
        if (!L) { L = { ang: f.entering > 0 ? Math.PI / 2 : hash(f.id) * 6.283, phase: hash(f.id * 3) * 6, pop: f.born > 0 ? 1 : 0 }; R.looks.set(f.id, L); }
        const sp = Math.hypot(f.vx, f.vy);
        if (sp > 2.5) { let d = Math.atan2(f.vy, f.vx) - L.ang; d = Math.atan2(Math.sin(d), Math.cos(d)); L.ang += d * Math.min(1, dt * 9); }
        L.phase += dt * (R.calm ? 1.2 : 2.2 + sp * 0.32);
        L.pop = Math.max(0, L.pop - dt * 3.2);
        L.sway = 0.035 + Math.min(0.07, sp * 0.0022);
      }
      for (const id of R.looks.keys()) if (!seen.has(id)) R.looks.delete(id);

      for (const f of order) {
        const L = R.looks.get(f.id), x = v.ox + f.x * v.s, y = v.oy + f.y * v.s, len = f.r * 2.45 * v.s * (1 + L.pop * 0.22);
        ctx.save(); ctx.translate(x + len * 0.07, y + len * 0.11); ctx.rotate(L.ang);
        drawFish(ctx, f.tier, len, L.phase, L.sway, f.id, { silhouette: 'rgba(8,24,30,0.2)' });
        ctx.restore();
      }
      for (const f of order) {
        const L = R.looks.get(f.id), x = v.ox + f.x * v.s, y = v.oy + f.y * v.s, len = f.r * 2.45 * v.s * (1 + L.pop * 0.22);
        ctx.save(); ctx.translate(x, y); ctx.rotate(L.ang);
        drawFish(ctx, f.tier, len, L.phase, L.sway, f.id);
        ctx.restore();
        if (f.beach > 0) {
          const left = 1 - f.beach / cfg.beachLimit;
          ctx.strokeStyle = C.warn; ctx.lineWidth = 3; ctx.globalAlpha = 0.9;
          ctx.beginPath(); ctx.arc(x, y, f.r * v.s + 4, -Math.PI / 2, -Math.PI / 2 + left * 6.283); ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }

      // Lily pads float above the fish, tucked against the bank.
      for (const [px, py, pr, a] of [[-cfg.hx + 7, cfg.hy - 30, 6.5, 0.6], [cfg.hx - 6, 22, 5, 3.6], [cfg.hx - 13, cfg.hy - 17, 4, 2]]) {
        const x = v.ox + px * v.s, y = v.oy + py * v.s, r = pr * v.s, bob = R.calm ? 0 : Math.sin(t * 0.7 + px) * 0.05;
        ctx.fillStyle = 'rgba(8,24,30,0.2)'; ctx.beginPath(); ctx.arc(x + 3, y + 5, r, 0, 6.3); ctx.fill();
        ctx.fillStyle = C.pad; ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, r, a + bob + 0.25, a + bob + 6.03); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = C['pad-2']; ctx.lineWidth = 1; ctx.globalAlpha = 0.7;
        for (let i = 0; i < 7; i++) { const b = a + bob + 0.7 + i * 0.78; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(b) * r * 0.86, y + Math.sin(b) * r * 0.86); ctx.stroke(); }
        ctx.globalAlpha = 1;
      }

      // Pellets and their ripples.
      for (const p of g.pellets) {
        const x = v.ox + p.x * v.s, y = v.oy + p.y * v.s;
        const done = cfg.lureCount && p.called >= cfg.lureCount, r = (done ? p.reach : Math.min(p.age * cfg.rippleSpeed, 220)) * v.s;
        ctx.strokeStyle = C.ripple; ctx.lineWidth = 2;
        ctx.globalAlpha = done ? Math.max(0, 0.55 - (p.age * cfg.rippleSpeed - p.reach) * 0.012) : 0.55;
        ctx.beginPath(); ctx.arc(x, y, Math.max(1, r), 0, 6.3); ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#7a4a22'; ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 6.3); ctx.fill();
        ctx.fillStyle = '#d99a4e'; ctx.beginPath(); ctx.arc(x - 0.8, y - 0.9, 1.5, 0, 6.3); ctx.fill();
      }

      // Hint ring for the very first tap.
      if (ui.hint) {
        const x = v.ox + ui.hint[0] * v.s, y = v.oy + ui.hint[1] * v.s, k = (t * 0.8) % 1;
        ctx.strokeStyle = C.ripple; ctx.lineWidth = 2;
        ctx.globalAlpha = 0.9 * (1 - k); ctx.beginPath(); ctx.arc(x, y, 6 + k * 26, 0, 6.3); ctx.stroke();
        ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(x, y, 4, 0, 6.3); ctx.stroke(); ctx.globalAlpha = 1;
      }

      // Effects
      for (let i = R.fx.length - 1; i >= 0; i--) {
        const e = R.fx[i]; e.t += dt;
        const k = e.t / e.life;
        if (k >= 1) { R.fx.splice(i, 1); continue; }
        const x = v.ox + e.x * v.s, y = v.oy + e.y * v.s;
        if (e.kind === 'ring') {
          ctx.strokeStyle = e.color; ctx.lineWidth = e.width; ctx.globalAlpha = (1 - k) * 0.8;
          ctx.beginPath(); ctx.arc(x, y, (e.r0 + (e.r1 - e.r0) * (1 - (1 - k) * (1 - k))) * v.s, 0, 6.3); ctx.stroke();
        } else if (e.kind === 'dot') {
          e.x += e.vx * dt; e.y += e.vy * dt; e.vx *= 0.94; e.vy *= 0.94;
          ctx.fillStyle = e.color; ctx.globalAlpha = 1 - k; ctx.beginPath(); ctx.arc(x, y, 2.4 * (1 - k * 0.5), 0, 6.3); ctx.fill();
        } else if (e.kind === 'text') {
          ctx.globalAlpha = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
          ctx.font = '700 ' + Math.round(15 + Math.min(10, e.text.length)) + 'px "Shippori Mincho", "Hiragino Mincho ProN", Georgia, serif';
          ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(8,30,36,0.55)'; ctx.fillStyle = '#fffdf6';
          ctx.strokeText(e.text, x, y - 14 - k * 22); ctx.fillText(e.text, x, y - 14 - k * 22);
        } else if (e.kind === 'dragon') {
          // A golden ribbon climbs from the fusion point up the stream.
          const head = Math.min(1, k * 1.5);
          ctx.strokeStyle = '#f6c544'; ctx.lineCap = 'round'; ctx.globalAlpha = k > 0.75 ? (1 - k) * 4 : 1;
          ctx.shadowColor = '#ffe9a6'; ctx.shadowBlur = 18;
          ctx.beginPath();
          for (let j = 0; j <= 40; j++) {
            const u = head - j * 0.012; if (u < 0) break;
            const yy = y + (-30 - y) * u, xx = x + (v.ox - x) * u + Math.sin(u * 16 + t * 6) * 22 * (1 - u * 0.6);
            ctx.lineWidth = Math.max(1, 12 - j * 0.28);
            if (j === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
          }
          ctx.stroke(); ctx.shadowBlur = 0;
        }
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      // The rim glows when a fish is stuck on the shallows.
      let worst = 0;
      for (const f of g.fish) if (f.beach > worst) worst = f.beach;
      if (worst > 0) {
        ctx.strokeStyle = C.warn; ctx.lineWidth = 5;
        ctx.globalAlpha = Math.min(0.85, 0.25 + (worst / cfg.beachLimit) * 0.6) * (0.75 + 0.25 * Math.sin(t * 9));
        ctx.stroke(pond); ctx.globalAlpha = 1;
      }

      // The ladder of kinds along the bottom: found ones in colour, the rest as shadows.
      const span = Math.min(v.box.width - 28, 2 * cfg.hx * v.s), step = span / 11, y = v.ladderY;
      for (let i = 1; i <= 11; i++) {
        const x = v.ox - span / 2 + step * (i - 0.5), len = Math.min(step * 0.92, 13 + i * 1.5);
        ctx.save(); ctx.translate(x, y); ctx.rotate(-0.35);
        if (i <= ui.found) drawFish(ctx, i, len, 1.2, 0.03, i * 31);
        else drawFish(ctx, i, len, 1.2, 0.03, i, { silhouette: C.ghost });
        ctx.restore();
        if (i === ui.found + 1) { ctx.fillStyle = C.ink; ctx.globalAlpha = 0.55; ctx.font = '700 11px "Zen Maru Gothic", system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('?', x, y + 4); ctx.globalAlpha = 1; }
      }
    };

    return R;
  }

  root.KoiRender = { Renderer, KINDS, drawFish };
})(window);
