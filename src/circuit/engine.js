// The sound of a flat-crank V8, made from its own firings: eight cylinders over two turns of the crank, each a sharp burst
// ringing down the exhaust, no two quite alike. Pure numbers, no audio context, so it can be tested.
/** One seamless loop at a steady speed. @param {number} rate samples a second @param {number} load 1 pulling, 0 on the overrun */
export function firing(rate, rpm, load, turns = 44, seed = 1) {
  let a = seed * 7919 + Math.round(rpm); const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  const cycle = 120 / rpm * rate, n = Math.round(cycle * turns), out = new Float32Array(n), raw = new Float32Array(n);
  const cyl = Array.from({ length: 8 }, () => ({ g: 0.86 + rnd() * 0.28, late: (rnd() - 0.5) * 0.020, sign: 1 }));
  const long = (load ? 0.0021 : 0.0030) * rate, short = 0.00016 * rate, tail = Math.round(long * 6);
  for (let t = 0; t < turns; t++) for (let k = 0; k < 8; k++) {
    const c = cyl[k], at = (t + (k + c.late) / 8) * cycle, g = c.g * (1 + (rnd() - 0.5) * (load ? 0.10 : 0.34)) * (load ? 1 : 0.42 + (rnd() < 0.05 ? 1.5 : 0)), hiss = load ? 0.34 : 0.22, i0 = Math.floor(at), f = at - i0;
    for (let i = 0; i < tail; i++) { const x = i - f; if (x < 0) continue; const e = Math.exp(-x / long) - Math.exp(-x / short); raw[(i0 + i + n) % n] += g * (e * (1 - 1.25 * Math.min(1, x / (long * 1.9))) + (rnd() - 0.5) * hiss * Math.exp(-x / (long * 0.7))); }
  }
  // the pipes ring at a few pitches; run round twice so the loop meets itself
  const pipes = [[92, 0.9, 1.0], [185, 1.6, 0.95], [410, 2.2, 0.75], [880, 2.6, load ? 0.62 : 0.34], [1750, 3.0, load ? 0.46 : 0.16], [3300, 3.4, load ? 0.26 : 0.06]];
  for (const [hz, q, gain] of pipes) {
    const w = 2 * Math.PI * hz / rate, al = Math.sin(w) / (2 * q), a0 = 1 + al, b0 = al / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - al) / a0; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < n * 2; i++) { const x = raw[i % n], y = b0 * (x - x2) - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; if (i >= n) out[i - n] += y * gain; }
  }
  let sum = 0; for (let i = 0; i < n; i++) { out[i] += raw[i] * (load ? 0.20 : 0.08); sum += out[i] * out[i]; }
  const k = (load ? 0.95 : 0.75) / Math.sqrt(sum / n); for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * k) * (load ? 0.62 : 0.52);
  return out;
}
