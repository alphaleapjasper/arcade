// Flat effects drawn over the 3D board on a 2D canvas: particles, rings, zaps, floating text,
// call-outs and confetti. A port of game/charge/scripts/game/fx.gd, in CSS pixels.
const CONFETTI = ['#ff4d6d', '#ffa51f', '#ffe34d', '#36d26f', '#2ea6ff', '#a368ff'];
const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);

export class Fx {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.list = [];
    this.w = 1; this.h = 1; this.dpr = 1;
    this.ox = 0; this.oy = 0;     // shake offset
  }

  resize(w, h) {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = w; this.h = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
  }

  clear() { this.list.length = 0; }

  burst(p, color, n, speed, size) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = speed * rnd(0.35, 1.1);
      this.list.push({ k: 'dot', x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3, g: speed * 1.6, t: 0, life: rnd(0.45, 0.8), c: color, s: size * rnd(0.5, 1.2) });
    }
  }

  sparkle(p, n, spread) {
    for (let i = 0; i < n; i++) {
      this.list.push({ k: 'spark', x: p.x + (Math.random() - 0.5) * spread, y: p.y + (Math.random() - 0.5) * spread, vy: -rnd(12, 30), t: -Math.random() * 0.2, life: 0.6, s: rnd(3, 7) });
    }
  }

  ring(p, r0, r1, color, life = 0.45, width = 3) { this.list.push({ k: 'ring', x: p.x, y: p.y, r0, r1, c: color, t: 0, life, w: width }); }
  beam(a, b, color, width) { this.list.push({ k: 'beam', a, b, c: color, t: 0, life: 0.4, w: width }); }
  zap(a, b, color) { this.list.push({ k: 'zap', a, b, c: color, t: 0, life: 0.22 }); }
  text(p, s, size, color = '#fff') { this.list.push({ k: 'text', x: p.x, y: p.y, s, size, c: color, t: 0, life: 1.1 }); }
  callout(s, p, size) { this.list.push({ k: 'call', x: p.x, y: p.y, s, size, t: 0, life: 1.3 }); }

  confetti(n) {
    for (let i = 0; i < n; i++) {
      this.list.push({ k: 'conf', x: Math.random() * this.w, y: -20 - Math.random() * this.h * 0.5, vx: rnd(-40, 40), vy: rnd(90, 200),
        rot: Math.random() * TAU, vr: rnd(-10, 10), t: 0, life: 3.6, c: CONFETTI[i % CONFETTI.length], s: rnd(6, 11) });
    }
  }

  get busy() { return this.list.length > 0; }

  update(dt) {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const e = L[i];
      e.t += dt;
      if (e.t >= e.life) { L.splice(i, 1); continue; }
      if (e.k === 'dot') { e.vy += e.g * dt; e.x += e.vx * dt; e.y += e.vy * dt; }
      else if (e.k === 'spark') e.y += e.vy * dt;
      else if (e.k === 'conf') { e.x += e.vx * dt; e.y += e.vy * dt; e.rot += e.vr * dt; }
    }
    this.draw();
  }

  draw() {
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, this.dpr * this.ox, this.dpr * this.oy);
    c.clearRect(-50, -50, this.w + 100, this.h + 100);
    if (!this.list.length) return;
    for (const e of this.list) {
      if (e.t < 0) continue;
      const k = e.t / e.life;
      switch (e.k) {
        case 'dot':
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = 1 - k;
          c.fillStyle = e.c;
          c.beginPath(); c.arc(e.x, e.y, Math.max(0.1, e.s * (1 - k * 0.6)), 0, TAU); c.fill();
          break;
        case 'spark': {
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = Math.sin(k * Math.PI);
          c.fillStyle = '#fff7d6';
          c.beginPath();
          for (let j = 0; j < 8; j++) {
            const r = j % 2 === 0 ? e.s : e.s * 0.28, a = j * Math.PI / 4 + k * 3;
            const x = e.x + Math.cos(a) * r, y = e.y + Math.sin(a) * r;
            if (j) c.lineTo(x, y); else c.moveTo(x, y);
          }
          c.fill();
          break;
        }
        case 'ring': {
          c.globalCompositeOperation = 'lighter';
          const out = 1 - (1 - k) * (1 - k);
          c.globalAlpha = 1 - k;
          c.strokeStyle = e.c;
          c.lineWidth = e.w * (1 - k * 0.5);
          c.beginPath(); c.arc(e.x, e.y, e.r0 + (e.r1 - e.r0) * out, 0, TAU); c.stroke();
          break;
        }
        case 'beam':
          c.globalCompositeOperation = 'lighter';
          c.lineCap = 'round';
          c.globalAlpha = (1 - k) * 0.6; c.strokeStyle = e.c; c.lineWidth = e.w * (1 - k * 0.7) * 1.8;
          c.beginPath(); c.moveTo(e.a.x, e.a.y); c.lineTo(e.b.x, e.b.y); c.stroke();
          c.globalAlpha = 1 - k; c.strokeStyle = '#fff'; c.lineWidth = e.w * 0.35 * (1 - k);
          c.beginPath(); c.moveTo(e.a.x, e.a.y); c.lineTo(e.b.x, e.b.y); c.stroke();
          break;
        case 'zap': {
          c.globalCompositeOperation = 'lighter';
          const mx = (e.a.x + e.b.x) / 2 + (Math.random() - 0.5) * 6, my = (e.a.y + e.b.y) / 2 + (Math.random() - 0.5) * 6;
          c.globalAlpha = 1 - k; c.strokeStyle = e.c; c.lineWidth = 2.5 * (1 - k); c.lineJoin = 'round';
          c.beginPath(); c.moveTo(e.a.x, e.a.y); c.lineTo(mx, my); c.lineTo(e.b.x, e.b.y); c.stroke();
          break;
        }
        case 'text': {
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = k < 0.7 ? 1 : (1 - k) / 0.3;
          c.font = `700 ${e.size}px Fredoka, system-ui, sans-serif`;
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.lineWidth = e.size * 0.28; c.strokeStyle = '#2a0f5c'; c.lineJoin = 'round';
          c.strokeText(e.s, e.x, e.y - k * 30); c.fillStyle = e.c; c.fillText(e.s, e.x, e.y - k * 30);
          break;
        }
        case 'call': {
          c.globalCompositeOperation = 'source-over';
          const pop = k < 0.15 ? 0.4 + k / 0.15 * 0.75 : k < 0.25 ? 1.15 - (k - 0.15) / 0.1 * 0.15 : 1;
          c.globalAlpha = k < 0.75 ? 1 : (1 - k) / 0.25;
          const size = e.size * pop;
          c.save();
          c.translate(e.x, e.y); c.rotate(-0.06);
          c.font = `700 ${size}px Fredoka, system-ui, sans-serif`;
          c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
          c.shadowColor = 'rgba(255, 190, 60, .8)'; c.shadowBlur = size * 0.4;
          c.lineWidth = size * 0.3; c.strokeStyle = '#3a1478'; c.strokeText(e.s, 0, 0);
          c.shadowBlur = 0;
          const g = c.createLinearGradient(0, -size * 0.5, 0, size * 0.5);
          g.addColorStop(0, '#fff7b0'); g.addColorStop(0.5, '#ffd84a'); g.addColorStop(1, '#ff9a2e');
          c.fillStyle = g; c.fillText(e.s, 0, 0);
          c.restore();
          break;
        }
        case 'conf':
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = k < 0.85 ? 1 : (1 - k) / 0.15;
          c.save(); c.translate(e.x, e.y); c.rotate(e.rot);
          c.fillStyle = e.c; c.fillRect(-e.s / 2, -e.s / 4, e.s, e.s / 2);
          c.restore();
          break;
      }
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }
}
