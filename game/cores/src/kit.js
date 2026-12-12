// Shared look and feel: glossy pieces, obstacles, particles, call-outs, screen shake and sound.
'use strict';
(function (root) {
  // Piece colours. Each also has its own symbol, so colour is never the only difference.
  const COLORS = [
    null,
    { base: '#ff4d6d', hi: '#ffc2cf', lo: '#a3122f', glyph: 'heart' },
    { base: '#ffa51f', hi: '#ffe0a8', lo: '#b55a00', glyph: 'tri' },
    { base: '#36d26f', hi: '#c4f7d4', lo: '#11803c', glyph: 'leaf' },
    { base: '#2ea6ff', hi: '#bfe4ff', lo: '#0a5ea8', glyph: 'drop' },
    { base: '#a368ff', hi: '#e2d0ff', lo: '#5b23b5', glyph: 'star' },
  ];

  function glyph(ctx, kind, x, y, s) {
    ctx.beginPath();
    if (kind === 'heart') {
      ctx.moveTo(x, y + s * 0.75);
      ctx.bezierCurveTo(x - s * 1.25, y - s * 0.05, x - s * 0.55, y - s * 1.05, x, y - s * 0.35);
      ctx.bezierCurveTo(x + s * 0.55, y - s * 1.05, x + s * 1.25, y - s * 0.05, x, y + s * 0.75);
    } else if (kind === 'tri') {
      ctx.moveTo(x, y - s * 0.85); ctx.lineTo(x + s * 0.85, y + s * 0.6); ctx.lineTo(x - s * 0.85, y + s * 0.6);
    } else if (kind === 'leaf') {
      ctx.moveTo(x, y - s * 0.9); ctx.quadraticCurveTo(x + s * 1.0, y, x, y + s * 0.9); ctx.quadraticCurveTo(x - s * 1.0, y, x, y - s * 0.9);
    } else if (kind === 'drop') {
      ctx.moveTo(x, y - s * 0.95); ctx.bezierCurveTo(x + s * 0.2, y - s * 0.5, x + s * 0.8, y, x + s * 0.8, y + s * 0.25);
      ctx.arc(x, y + s * 0.25, s * 0.8, 0, Math.PI); ctx.bezierCurveTo(x - s * 0.8, y, x - s * 0.2, y - s * 0.5, x, y - s * 0.95);
    } else {
      for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? s * 0.42 : s * 0.95; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    }
    ctx.closePath();
  }

  // A glossy ball. o: {scale, glyph (default true), glow, alpha}
  function orb(ctx, x, y, r, c, o) {
    o = o || {};
    const k = COLORS[c] || COLORS[1], sc = o.scale == null ? 1 : o.scale;
    if (sc <= 0.01) return;
    r *= sc;
    ctx.save();
    ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
    if (o.glow) { ctx.shadowColor = k.base; ctx.shadowBlur = r * 0.9 * o.glow; }
    ctx.fillStyle = 'rgba(10,6,40,0.35)';
    ctx.beginPath(); ctx.ellipse(x + r * 0.08, y + r * 0.9, r * 0.8, r * 0.22, 0, 0, 6.283); ctx.fill();
    const gr = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    gr.addColorStop(0, k.hi); gr.addColorStop(0.45, k.base); gr.addColorStop(1, k.lo);
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    ctx.shadowBlur = 0;
    if (o.glyph !== false) { ctx.fillStyle = 'rgba(255,255,255,0.5)'; glyph(ctx, k.glyph, x, y + r * 0.04, r * 0.36); ctx.fill(); }
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.32, y - r * 0.45, r * 0.34, r * 0.18, -0.5, 0, 6.283); ctx.fill();
    ctx.restore();
  }

  // A soft jelly block for Gust.
  function block(ctx, x, y, s, c, o) {
    o = o || {};
    const k = COLORS[c] || COLORS[1], sc = o.scale == null ? 1 : o.scale;
    if (sc <= 0.01) return;
    const w = s * sc * (1 + (o.squash || 0)), h = s * sc * (1 - (o.squash || 0)), rad = s * 0.24 * sc;
    ctx.save();
    ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
    ctx.fillStyle = 'rgba(10,6,40,0.35)';
    ctx.beginPath(); ctx.roundRect(x - w / 2 + s * 0.04, y - h / 2 + s * 0.08, w, h, rad); ctx.fill();
    const gr = ctx.createLinearGradient(x, y - h / 2, x, y + h / 2);
    gr.addColorStop(0, k.hi); gr.addColorStop(0.35, k.base); gr.addColorStop(1, k.lo);
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, rad); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; glyph(ctx, k.glyph, x, y + s * 0.03, s * 0.2 * sc); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.roundRect(x - w * 0.32, y - h * 0.4, w * 0.5, h * 0.14, h * 0.07); ctx.fill();
    ctx.restore();
  }

  // Charge pips: three dots along the bottom of the orb; lit ones are bright, a full orb's glow.
  function pips(ctx, x, y, r, p, t) {
    const pr = Math.max(2, r * 0.15);
    for (let i = 0; i < 3; i++) {
      const px = x + (i - 1) * r * 0.42, py = y + r * 0.5;
      ctx.beginPath(); ctx.arc(px, py, pr, 0, 6.283);
      if (i < p) {
        ctx.fillStyle = '#fffbe6';
        if (p === 3) { ctx.shadowColor = '#fff3a0'; ctx.shadowBlur = 6 + 4 * Math.sin(t * 8); }
      } else ctx.fillStyle = 'rgba(20,8,50,0.45)';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = Math.max(1, pr * 0.45); ctx.strokeStyle = 'rgba(30,10,60,0.55)'; ctx.stroke();
    }
  }

  // Special overlays.
  function nova(ctx, x, y, r, t) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(t * 1.5);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = r * 0.14; ctx.lineCap = 'round'; ctx.shadowColor = '#fff'; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.moveTo(-r * 0.62, 0); ctx.lineTo(r * 0.62, 0); ctx.moveTo(0, -r * 0.62); ctx.lineTo(0, r * 0.62); ctx.stroke();
    ctx.restore();
  }
  function rainbow(ctx, x, y, r, t, sc) {
    r *= sc == null ? 1 : sc;
    if (r <= 0.5) return;
    ctx.save();
    const g = ctx.createConicGradient ? ctx.createConicGradient(t * 2, x, y) : null;
    if (g) { ['#ff4d6d', '#ffa51f', '#ffe34d', '#36d26f', '#2ea6ff', '#a368ff', '#ff4d6d'].forEach((c, i) => g.addColorStop(i / 6, c)); ctx.fillStyle = g; }
    else ctx.fillStyle = '#ffe34d';
    ctx.shadowColor = '#fff'; ctx.shadowBlur = r * 0.8;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; glyph(ctx, 'star', x, y, r * 0.5); ctx.fill();
    ctx.restore();
  }
  function bomb(ctx, x, y, r, t, sc) {
    r *= sc == null ? 1 : sc;
    if (r <= 0.5) return;
    ctx.save();
    const gr = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
    gr.addColorStop(0, '#6f6a8f'); gr.addColorStop(1, '#15122a');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y + r * 0.08, r * 0.9, 0, 6.283); ctx.fill();
    ctx.strokeStyle = '#c9a25c'; ctx.lineWidth = r * 0.12; ctx.beginPath(); ctx.moveTo(x + r * 0.35, y - r * 0.6); ctx.quadraticCurveTo(x + r * 0.6, y - r * 1.05, x + r * 0.9, y - r * 0.95); ctx.stroke();
    const f = 0.5 + 0.5 * Math.sin(t * 18);
    ctx.fillStyle = `rgba(255,${180 + 60 * f | 0},80,1)`; ctx.shadowColor = '#ffcf4d'; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(x + r * 0.92, y - r * 0.96, r * (0.14 + 0.08 * f), 0, 6.283); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.ellipse(x - r * 0.3, y - r * 0.25, r * 0.28, r * 0.15, -0.6, 0, 6.283); ctx.fill();
    ctx.restore();
  }
  function rocket(ctx, x, y, s, vertical, t) {
    ctx.save(); ctx.translate(x, y); if (vertical) ctx.rotate(Math.PI / 2);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    const o = (t * 1.6) % 1;
    for (const d of [-1, 1]) for (let k = 0; k < 2; k++) {
      const px = d * s * (0.12 + 0.18 * ((o + k * 0.5) % 1));
      ctx.beginPath(); ctx.moveTo(px + d * s * 0.12, 0); ctx.lineTo(px, -s * 0.12); ctx.lineTo(px, s * 0.12); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  function stone(ctx, x, y, r, hp, sc) {
    r *= sc == null ? 1 : sc;
    if (r <= 0.5) return;
    ctx.save();
    ctx.fillStyle = 'rgba(10,6,40,0.35)'; ctx.beginPath(); ctx.ellipse(x + r * 0.06, y + r * 0.88, r * 0.82, r * 0.22, 0, 0, 6.283); ctx.fill();
    const gr = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r * 1.05);
    gr.addColorStop(0, '#d9d4e6'); gr.addColorStop(0.55, '#8f8aa3'); gr.addColorStop(1, '#4d4864');
    ctx.fillStyle = gr;
    ctx.beginPath();
    for (let k = 0; k < 9; k++) { const a = k * 0.698 + 0.2, rr = r * (0.86 + 0.12 * Math.sin(k * 2.7)); ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.closePath(); ctx.fill();
    if (hp <= 1) {
      ctx.strokeStyle = '#2b2740'; ctx.lineWidth = Math.max(1.5, r * 0.08); ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(x - r * 0.1, y - r * 0.8); ctx.lineTo(x + r * 0.08, y - r * 0.25); ctx.lineTo(x - r * 0.2, y + r * 0.1); ctx.lineTo(x + r * 0.15, y + r * 0.7);
      ctx.moveTo(x + r * 0.08, y - r * 0.25); ctx.lineTo(x + r * 0.55, y - r * 0.1); ctx.stroke();
    }
    ctx.restore();
  }
  function crate(ctx, x, y, s, sc) {
    s *= sc == null ? 1 : sc;
    if (s <= 1) return;
    ctx.save();
    ctx.fillStyle = 'rgba(10,6,40,0.35)'; ctx.beginPath(); ctx.roundRect(x - s / 2 + s * 0.04, y - s / 2 + s * 0.08, s, s, s * 0.1); ctx.fill();
    ctx.fillStyle = '#c98a4b'; ctx.beginPath(); ctx.roundRect(x - s / 2, y - s / 2, s, s, s * 0.1); ctx.fill();
    ctx.strokeStyle = '#7a4b22'; ctx.lineWidth = s * 0.08;
    ctx.strokeRect(x - s * 0.38, y - s * 0.38, s * 0.76, s * 0.76);
    ctx.beginPath(); ctx.moveTo(x - s * 0.38, y - s * 0.38); ctx.lineTo(x + s * 0.38, y + s * 0.38); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x - s * 0.44, y - s * 0.46, s * 0.88, s * 0.1);
    ctx.restore();
  }
  function ice(ctx, x, y, s, round) {
    ctx.save();
    ctx.fillStyle = 'rgba(200,236,255,0.42)'; ctx.strokeStyle = 'rgba(235,250,255,0.95)'; ctx.lineWidth = Math.max(1.5, s * 0.05);
    ctx.beginPath();
    if (round) ctx.arc(x, y, s / 2, 0, 6.283); else ctx.roundRect(x - s / 2, y - s / 2, s, s, s * 0.18);
    ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = Math.max(1, s * 0.04);
    ctx.beginPath(); ctx.moveTo(x - s * 0.3, y - s * 0.1); ctx.lineTo(x - s * 0.1, y - s * 0.3); ctx.moveTo(x - s * 0.25, y + s * 0.08); ctx.lineTo(x + s * 0.08, y - s * 0.25); ctx.stroke();
    ctx.restore();
  }
  function cage(ctx, x, y, r) {
    ctx.save();
    ctx.strokeStyle = '#e8e4f5'; ctx.lineWidth = Math.max(1.5, r * 0.13); ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 3;
    ctx.beginPath(); ctx.arc(x, y, r * 1.02, 0, 6.283); ctx.stroke();
    for (const dx of [-0.5, 0, 0.5]) { const h = Math.sqrt(1 - dx * dx) * r; ctx.beginPath(); ctx.moveTo(x + dx * r, y - h); ctx.lineTo(x + dx * r, y + h); ctx.stroke(); }
    ctx.restore();
  }
  function rock(ctx, x, y, s) {
    ctx.save();
    ctx.fillStyle = 'rgba(8,5,30,0.55)'; ctx.beginPath(); ctx.roundRect(x - s / 2, y - s / 2, s, s, s * 0.2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
  }

  // ---- Particles, call-outs and shake ----
  const FX = { list: [], shakeT: 0, shakeA: 0 };
  FX.burst = (x, y, color, n, speed, size) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, v = speed * (0.35 + Math.random() * 0.75);
      FX.list.push({ k: 'dot', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3, t: 0, life: 0.45 + Math.random() * 0.35, color, size: size * (0.5 + Math.random() * 0.7) });
    }
  };
  FX.sparkle = (x, y, n, spread) => { for (let i = 0; i < n; i++) FX.list.push({ k: 'spark', x: x + (Math.random() - 0.5) * spread, y: y + (Math.random() - 0.5) * spread, vx: 0, vy: -20 - Math.random() * 30, t: -Math.random() * 0.2, life: 0.6, size: 3 + Math.random() * 4 }); };
  FX.ring = (x, y, r0, r1, color, life, width) => FX.list.push({ k: 'ring', x, y, r0, r1, color, t: 0, life: life || 0.45, width: width || 4 });
  FX.beam = (x0, y0, x1, y1, color, width) => FX.list.push({ k: 'beam', x0, y0, x1, y1, color, t: 0, life: 0.38, width });
  FX.text = (x, y, text, size, color) => FX.list.push({ k: 'text', x, y, text, size, color: color || '#fff', t: 0, life: 1.1 });
  FX.callout = (text, x, y, size) => FX.list.push({ k: 'call', x, y, text, size, t: 0, life: 1.25 });
  FX.confetti = (w, h, n) => {
    const cs = ['#ff4d6d', '#ffa51f', '#ffe34d', '#36d26f', '#2ea6ff', '#a368ff'];
    for (let i = 0; i < n; i++) FX.list.push({ k: 'conf', x: Math.random() * w, y: -20 - Math.random() * h * 0.5, vx: (Math.random() - 0.5) * 80, vy: 120 + Math.random() * 160, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10, t: 0, life: 3.5, color: cs[i % 6], size: 6 + Math.random() * 6 });
  };
  FX.shake = (a) => { FX.shakeA = Math.max(FX.shakeA, a); FX.shakeT = 0.35; };
  FX.offset = () => { if (FX.shakeT <= 0) return [0, 0]; const k = FX.shakeT / 0.35 * FX.shakeA; return [(Math.random() - 0.5) * 2 * k, (Math.random() - 0.5) * 2 * k]; };

  FX.update = (dt) => {
    FX.shakeT = Math.max(0, FX.shakeT - dt);
    if (FX.shakeT === 0) FX.shakeA = 0;
    for (let i = FX.list.length - 1; i >= 0; i--) {
      const e = FX.list[i];
      e.t += dt;
      if (e.t >= e.life) { FX.list.splice(i, 1); continue; }
      if (e.k === 'dot') { e.vy += 420 * dt; e.x += e.vx * dt; e.y += e.vy * dt; }
      else if (e.k === 'spark' || e.k === 'conf') { e.x += e.vx * dt; e.y += e.vy * dt; if (e.k === 'conf') e.rot += e.vr * dt; }
    }
  };
  FX.draw = (ctx) => {
    for (const e of FX.list) {
      if (e.t < 0) continue;
      const k = e.t / e.life;
      ctx.save();
      if (e.k === 'dot') {
        ctx.globalAlpha = 1 - k; ctx.fillStyle = e.color;
        ctx.beginPath(); ctx.arc(e.x, e.y, e.size * (1 - k * 0.6), 0, 6.283); ctx.fill();
      } else if (e.k === 'spark') {
        ctx.globalAlpha = Math.sin(k * Math.PI); ctx.fillStyle = '#fff8d6'; ctx.translate(e.x, e.y); ctx.rotate(k * 3);
        const s = e.size; ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.25, -s * 0.25); ctx.lineTo(s, 0); ctx.lineTo(s * 0.25, s * 0.25); ctx.lineTo(0, s); ctx.lineTo(-s * 0.25, s * 0.25); ctx.lineTo(-s, 0); ctx.lineTo(-s * 0.25, -s * 0.25); ctx.closePath(); ctx.fill();
      } else if (e.k === 'ring') {
        const ease = 1 - (1 - k) * (1 - k);
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = e.color; ctx.lineWidth = e.width * (1 - k * 0.5);
        ctx.beginPath(); ctx.arc(e.x, e.y, e.r0 + (e.r1 - e.r0) * ease, 0, 6.283); ctx.stroke();
      } else if (e.k === 'beam') {
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = e.color; ctx.lineCap = 'round'; ctx.shadowColor = e.color; ctx.shadowBlur = 18;
        ctx.lineWidth = e.width * (1 - k * 0.7); ctx.beginPath(); ctx.moveTo(e.x0, e.y0); ctx.lineTo(e.x1, e.y1); ctx.stroke();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = e.width * 0.35 * (1 - k); ctx.stroke();
      } else if (e.k === 'text') {
        ctx.globalAlpha = k < 0.7 ? 1 : (1 - k) / 0.3;
        ctx.font = `800 ${e.size}px Fredoka, "Arial Rounded MT Bold", ui-rounded, system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.lineWidth = e.size * 0.18; ctx.strokeStyle = 'rgba(30,12,70,0.85)'; ctx.fillStyle = e.color; ctx.lineJoin = 'round';
        const y = e.y - k * 40; ctx.strokeText(e.text, e.x, y); ctx.fillText(e.text, e.x, y);
      } else if (e.k === 'call') {
        const pop = k < 0.15 ? 0.4 + (k / 0.15) * 0.75 : k < 0.25 ? 1.15 - (k - 0.15) / 0.1 * 0.15 : 1;
        ctx.globalAlpha = k < 0.75 ? 1 : (1 - k) / 0.25;
        ctx.translate(e.x, e.y); ctx.scale(pop, pop); ctx.rotate(-0.06);
        ctx.font = `800 ${e.size}px Fredoka, "Arial Rounded MT Bold", ui-rounded, system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
        ctx.lineWidth = e.size * 0.24; ctx.strokeStyle = '#3a1478'; ctx.strokeText(e.text, 0, 0);
        const gr = ctx.createLinearGradient(0, -e.size / 2, 0, e.size / 2); gr.addColorStop(0, '#fff7b0'); gr.addColorStop(1, '#ffb52e');
        ctx.fillStyle = gr; ctx.fillText(e.text, 0, 0);
      } else if (e.k === 'conf') {
        ctx.globalAlpha = k < 0.85 ? 1 : (1 - k) / 0.15; ctx.fillStyle = e.color; ctx.translate(e.x, e.y); ctx.rotate(e.rot);
        ctx.fillRect(-e.size / 2, -e.size / 4, e.size, e.size / 2);
      }
      ctx.restore();
    }
  };

  // ---- Sound: made in the browser, no audio files ----
  const S = { on: true, ctx: null, out: null };
  S.start = () => {
    if (!S.on) return;
    if (S.ctx) { if (S.ctx.state === 'suspended') S.ctx.resume(); return; }
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return;
    try { S.ctx = new AC(); S.out = S.ctx.createGain(); S.out.gain.value = 0.45; S.out.connect(S.ctx.destination); } catch (e) { S.ctx = null; }
  };
  function tone(f, when, dur, vol, type, glide) {
    if (!S.ctx || !S.on) return;
    const t = S.ctx.currentTime + when, o = S.ctx.createOscillator(), g = S.ctx.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(f * glide, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(S.out); o.start(t); o.stop(t + dur + 0.05);
  }
  const SCALE = [0, 2, 4, 7, 9];
  const note = (i) => 261.6 * Math.pow(2, (SCALE[i % 5] + 12 * Math.floor(i / 5)) / 12);
  S.pop = (i) => { const f = note(Math.min(i, 14)); tone(f, 0, 0.22, 0.2, 'triangle'); tone(f * 2, 0.005, 0.12, 0.07, 'sine'); };
  S.tick = (p) => tone(520 + p * 140, 0, 0.08, 0.1, 'square', 1.2);
  S.thud = () => tone(140, 0, 0.18, 0.18, 'triangle', 0.6);
  S.whoosh = () => tone(300, 0, 0.16, 0.06, 'sawtooth', 2.2);
  S.bad = () => { tone(220, 0, 0.18, 0.12, 'square', 0.7); tone(196, 0.09, 0.2, 0.1, 'square', 0.7); };
  S.special = () => { for (let i = 0; i < 5; i++) tone(note(7 + i), i * 0.045, 0.3, 0.14, 'triangle'); };
  S.boom = () => { tone(90, 0, 0.5, 0.3, 'sawtooth', 0.4); tone(60, 0.02, 0.6, 0.25, 'sine', 0.5); };
  S.win = () => { [0, 2, 4, 5, 7, 9, 10].forEach((n, i) => tone(note(n + 3), i * 0.09, 0.45, 0.16, 'triangle')); };
  S.lose = () => { [6, 4, 2, 0].forEach((n, i) => tone(note(n), i * 0.18, 0.5, 0.13, 'triangle')); };
  S.click = () => tone(880, 0, 0.05, 0.06, 'sine');
  S.chest = () => { for (let i = 0; i < 8; i++) tone(note(5 + i), i * 0.06, 0.5, 0.12, 'sine'); };

  root.Kit = { COLORS, glyph, orb, block, pips, nova, rainbow, bomb, rocket, stone, crate, ice, cage, rock, FX, S };
})(window);
