// Chromafront: the front line. Ember's wet paint pushes across Cobalt's half, takes the three flags and leaves the title
// dripping, while both squads keep firing over it.
import { LETTERS } from './art/paintball.js';
import { clamp, curve, dice, el, line, mix, pop, set, title } from './draw.js';
import { open } from './poster.js';

const COBALT = '#17c3f2', EMBER = '#ff5a1c', INK = '#06202b', PAPER = '#fbf7ee', FLAGS = [['A', 'Turbine Hall', 0.2], ['B', 'Foundry Yard', 0.5], ['C', 'Loading Dock', 0.8]];
/** A splat about 100 across: a wobbling middle with thrown fingers, round at the tips, and the drops that got away. */
function splat(r) {
  const n = 8 + Math.floor(r(0, 4)), p = []; for (let i = 0; i < n; i++) { const a = (i + r(-0.22, 0.22)) / n * 6.283, out = r() < 0.6 ? r(40, 58) : r(29, 34), wide = r(0.09, 0.14); p.push([a - 0.34, r(21, 25)], [a - wide * 1.1, out * 0.62], [a - wide * 1.2, out], [a + wide * 1.2, out], [a + wide * 1.1, out * 0.62]); }
  const q = p.map(([a, d]) => [Math.cos(a) * d, Math.sin(a) * d]), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], f = (v) => `${v[0].toFixed(1)} ${v[1].toFixed(1)}`; let d = `M${f(mid(q.at(-1), q[0]))}`; q.forEach((v, i) => { d += `Q${f(v)} ${f(mid(v, q[(i + 1) % q.length]))}`; }); d += 'Z';
  for (let i = 0; i < 4; i++) { const a = r(0, 6.283), e = r(58, 82), s = r(2, 5.5); d += `M${(Math.cos(a) * e - s).toFixed(1)} ${(Math.sin(a) * e).toFixed(1)}a${s.toFixed(1)} ${s.toFixed(1)} 0 1 0 ${(2 * s).toFixed(1)} 0a${s.toFixed(1)} ${s.toFixed(1)} 0 1 0 ${(-2 * s).toFixed(1)} 0Z`; } return d;
}
/** The wet edge, top to bottom: slow swells with fingers running ahead of them. [y, how far ahead, its own time] */
function shore(r, h, size) {
  const out = [[-60, 0, 0]]; for (let y = -20; y < h + 60;) { const run = r() < 0.4, neck = r(0.026, 0.042) * size, far = run ? r(0.07, 0.15) * size : r(0.012, 0.035) * size, at = r(0, 6.28); out.push([y, r(-0.02, 0.008) * size, at], ...(run ? [[y + neck * 0.75, far * 0.55, at], [y + neck, far, at], [y + neck * 1.9, far, at], [y + neck * 2.15, far * 0.55, at]] : [[y + neck * 1.5, far, at]])); y += neck * (run ? 2.9 : 3.3) + r(0.01, 0.06) * size; } out.push([h + 90, 0, 0]); return out;
}

function scene(svg, calm) {
  let w, h, floor, wave, edge, lumps, drips, flags, marks, balls, box; const r = dice(21), kinds = Array.from({ length: 6 }, () => splat(r));
  function layout(W, H, F) {
    w = W; h = H; floor = F; svg.replaceChildren(); const d = dice(8), upright = h > w, low = floor - Math.min(40, h * 0.045), post = clamp((floor - 80) * 0.27, 74, h * 0.2), top = Math.max(76, h * (upright ? 0.16 : 0.135)), S = Math.min(w, h);
    el('rect', { x: -9, y: -9, width: w + 18, height: h + 18, fill: COBALT }, svg);
    // the wave: everything left of 0, and the lumps along its edge
    const defs = el('defs', {}, svg), clip = el('clipPath', { id: 'p-wave' }, defs), paint = el('g', {}, svg);
    const q = dice(8); wave = [el('path', { fill: EMBER }, paint), el('path', {}, clip)]; edge = shore(q, h, S); lumps = Array.from({ length: 9 }, (_, i) => { const y = (i + q()) / 9 * h, z = q(0.006, 0.019) * S, out = q(0.09, 0.22) * S, at = q(0, 6.28); return [paint, clip].map((into) => [el('circle', { cy: y, r: z, fill: EMBER }, into), out, at]); }).flat();
    marks = Array.from({ length: 16 }, () => ({ e: el('path', { d: '' }, svg), life: 0 })); paint.remove(); svg.insertBefore(paint, marks[0].e);
    // the title: ink where Cobalt holds, wet and white where the wave has been
    const feet = upright ? mix(top, low - post, 0.62) : low - post - Math.min(74, h * 0.085), set1 = title(LETTERS, { x: w * 0.045 + (feet - top) * 0.1, top, width: w * 0.905 - (feet - top) * 0.1, most: feet - top, tall: 2.2, track: 16, waists: { C: 500, H: 640, R: 760, O: 500, M: 0, A: 0, F: 700, N: 0, T: 500 } }), word = set1.map((l) => l.d(() => feet, 0.1)).join('');
    el('path', { d: word, fill: INK }, svg); const wet = el('g', { 'clip-path': 'url(#p-wave)' }, svg); drips = []; for (const l of set1) for (let i = 0; i < 2; i++) { const round = 'CO'.includes(l.c), x = l.x + l.w * (round ? (i ? d(0.52, 0.62) : d(0.34, 0.44)) : i ? d(0.66, 0.8) : d(0.16, 0.3)) - (feet - top) * 0.1, b = clamp(l.w * d(0.07, 0.12), 4, 13), long = d(0.25, 1) * Math.min(66, (low - post - feet) * 0.85 + 18); drips.push([el('path', { fill: PAPER }, wet), x, feet - (round ? 12 : 6), b, long, 0]); } el('path', { d: word, fill: PAPER }, wet);
    // the flags stand where the front will be
    const px = clamp(w * 0.0145, 14, 21); flags = FLAGS.map(([id, name, u]) => { const x = u * w, g = el('g', { transform: `translate(${x} ${low + 6})` }, svg); el('rect', { x: -3, y: -post, width: 6, height: post, rx: 3, fill: INK }, g); const cloth = el('g', {}, g), a = post * 0.62, c = post * 0.42, sheet = el('path', { d: `M0 0H${a}L${a * 0.86} ${c / 2}L${a} ${c}H0Z`, fill: INK }, cloth), letter = el('text', { x: a * 0.41, y: c * 0.79, 'text-anchor': 'middle', 'font-size': c * 0.78, fill: COBALT, style: 'font-family: Anton, Impact, sans-serif; font-weight: 400' }, cloth); letter.textContent = id; return { x, cloth, sheet, letter, post, on: 0, name }; });
    el('rect', { x: -9, y: low, width: w + 18, height: h, fill: INK }, svg); for (const f of flags) { f.tag = el('text', { x: f.x, y: low + px * 1.55, 'text-anchor': 'middle', 'font-size': px, fill: PAPER }, svg); f.tag.textContent = f.name; }
    balls = Array.from({ length: 6 }, () => ({ e: el('circle', { r: 0 }, svg), life: 0 })); box = { top, low, S };
  }
  let wait = 0, side = 0, next = 0;
  function draw(k, t, dt) {
    const x = mix(-0.09 * w, 1.1 * w, k); const live = edge.map(([y, out, at]) => [x + out * (calm ? 1 : 1 + 0.22 * Math.sin(t * 1.5 + at)), y]), body = `${line(curve(live, 7))}L${-2 * w} ${h + 90}L${-2 * w} -60Z`; for (const e of wave) e.setAttribute('d', body);
    for (const [e, out, at] of lumps) set(e, { cx: x + out * (calm ? 1 : 1 + 0.12 * Math.sin(t * 2.1 + at)) });
    for (const v of drips) { v[5] = clamp(v[5] + (x > v[1] + 12 ? dt / 2.6 : 0)); if (!dt && x > v[1]) v[5] = 1; const l = v[4] * v[5] ** 0.6; v[0].setAttribute('d', l < 1 ? '' : `M${v[1] - v[3] / 2} ${v[2]}h${v[3]}v${l}a${v[3] * 0.56} ${v[3] * 0.56} 0 1 1 ${-v[3]} 0Z`); }
    for (const f of flags) { const on = x > f.x; f.on = clamp(f.on + (on ? dt : -dt) / 0.6); if (!dt && on) f.on = 1; const down = Math.sin(clamp(f.on) * Math.PI) * f.post * 0.5; set(f.cloth, { transform: `translate(2 ${-f.post + down}) skewY(${calm ? 0 : (Math.sin(t * 3 + f.x) * 2.4).toFixed(2)})` }); const mine = f.on > 0.5; set(f.sheet, { fill: mine ? PAPER : INK }); set(f.letter, { fill: mine ? EMBER : COBALT }); f.tag.setAttribute('opacity', on ? 1 : 0.6); }
    if (calm || !dt) return; wait -= dt;
    if (wait < 0 && k < 0.97) { wait = r(0.22, 0.6); side = r() < 0.62 ? 1 : 0; const b = balls.find((v) => v.life <= 0); if (b) { const to = side ? x + r(0.07, 0.34) * w : x - r(0.10, 0.36) * w, y = r(box.top * 0.6, box.low - 60); Object.assign(b, { life: 1, side, x0: side ? -30 : w + 30, y0: y + r(40, 160), x1: to, y1: y }); set(b.e, { fill: side ? EMBER : COBALT, stroke: INK, 'stroke-width': 2 }); } }
    for (const b of balls) { if (b.life <= 0) continue; b.life -= dt / 0.34; const p = 1 - Math.max(0, b.life), arc = -4 * p * (1 - p) * 70; set(b.e, { cx: mix(b.x0, b.x1, p), cy: mix(b.y0, b.y1, p) + arc, r: b.life > 0 ? box.S * 0.0105 : 0 }); if (b.life <= 0) { const m = marks[next++ % marks.length]; Object.assign(m, { life: 1e-3, x: b.x1, y: b.y1, s: r(0.9, 2) * box.S / 900, a: r(0, 360) }); set(m.e, { d: kinds[Math.floor(r(0, kinds.length))], fill: b.side ? EMBER : COBALT }); } }
    for (const m of marks) if (m.life > 0 && m.life < 1) { m.life = Math.min(1, m.life + dt / 0.16); set(m.e, { transform: `translate(${m.x} ${m.y}) rotate(${m.a}) scale(${(m.s * pop(m.life)).toFixed(3)})` }); }
  }
  /** The paint runs on past the edge and takes the poster with it. */
  function leave(p) { const x = mix(-0.16 * w, 1.16 * w, p ** 1.5), n = 9; let d = `M${w + 200} -40V${h + 40}H${x}`; for (let i = n; i > 0; i--) { const y0 = h * i / n + 20, y1 = h * (i - 1) / n - 20, out = (i % 2 ? 1 : -0.6) * Math.min(w, h) * (0.05 + 0.03 * Math.sin(i * 2.3)); d += `C${x - out} ${mix(y0, y1, 0.2)} ${x - out} ${mix(y0, y1, 0.8)} ${x} ${y1}`; } return `${d}Z`; }
  return { layout, draw, leave };
}

open('paintball', {
  files: 55, share: 0.45, color: COBALT, scene, count: (k) => { const n = Math.round(120 * (1 - k)); return [String(n), n === 1 ? 'Cobalt ticket left' : 'Cobalt tickets left']; },
  keys: [[['W', 'A', 'S', 'D'], 'Move'], [['Left click'], 'Fire'], [['Right click'], 'Aim'], [['Shift'], 'Sprint'], [['R'], 'Reload'], [['Q'], 'Paint grenade']],
  touch: ['Move with the left stick. Push it all the way to sprint.', 'Drag on the right to aim, and hold the button to fire.'],
  game: () => import('../paintball/main.js'),
});
