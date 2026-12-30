// Pulse: five letters for the five songs. The title is cut into the bars of an equaliser, each as high as its song is loud at
// that point; the bars light as the set list plays through, and the front rows jump to it.
import { LETTERS, PEOPLE, SONGS } from './art/pulse.js';
import { clamp, dice, el, line, mix, pop, set, title } from './draw.js';
import { open } from './poster.js';

const PINK = '#ff2f86', DEEP = '#d1106a', NIGHT = '#1d0530', PLUM = '#7a0d5c', LIGHT = '#ff5fa3', N = SONGS[0][1].length, BEAT = 0.5;

function scene(svg, calm) {
  let w, h, bars, beams, tags, rows, big;
  function layout(W, H, floor) {
    w = W; h = H; svg.replaceChildren(); const r = dice(4), top = Math.max(74, h * 0.125), crowd = clamp((floor - top) * 0.34, 70, h * 0.24), line1 = floor - crowd * 0.86, foot = line1 - Math.min(14, h * 0.014), left = w * 0.045, right = w * 0.955, tall = foot - top;
    // stage lights from behind the crowd
    beams = Array.from({ length: 7 }, (_, i) => { const x = (i + 0.5) / 7 * w; return [el('path', { d: `M${x - 10} ${floor}L${x - w * 0.055} -40H${x + w * 0.055}L${x + 10} ${floor}Z`, fill: LIGHT, opacity: 0.55 }, svg), x, floor, i]; });
    // each letter fills a fifth of the width; the bars are cut from it
    const cell = (right - left) / 5, gap = cell * 0.07, sizes = LETTERS.map((l, i) => title([l], { x: left + i * cell + gap / 2, top, width: cell - gap, most: tall * 0.9, tall: 9, waists: { P: 0, U: 0, L: 0, S: 0, E: 0 } })[0]), defs = el('defs', {}, svg); bars = [];
    const shapes = sizes.map((l) => l.d(() => foot - tall * 0.02)), fat = clamp(cell * 0.055, 5, 22);
    SONGS.forEach(([, loud], i) => loud.forEach((e, j) => {
      const x0 = left + (i * N + j) * cell / N, bw = cell / N, id = `p-bar${i}-${j}`; el('rect', { x: x0 + bw * 0.07, y: -h, width: bw * 0.86, height: h * 3 }, el('clipPath', { id }, defs));
      const g = el('g', { 'clip-path': `url(#${id})` }, svg), move = el('g', {}, g), p = el('path', { d: shapes[i], fill: DEEP, stroke: DEEP, 'stroke-width': fat, 'stroke-linejoin': 'round' }, move); bars.push({ move, p, e, i, j, lit: 0, seed: r(0, 6.28) });
    }));
    // two rows of people, then everyone behind the words
    rows = []; for (const [fill, size, y, many] of [[PLUM, 0.84, line1 + crowd * 0.62, Math.ceil(w / (crowd * 0.40))], [NIGHT, 1, floor + 4, Math.ceil(w / (crowd * 0.36))]]) { for (let i = 0; i <= many; i++) { const s = crowd * size / 330 * r(0.9, 1.1), x = i / many * w + r(-9, 9), g = el('g', {}, svg); el('path', { d: PEOPLE[Math.floor(r(0, PEOPLE.length))], fill, 'fill-rule': 'evenodd', transform: `translate(${x.toFixed(1)} ${(y + crowd * 0.16).toFixed(1)}) scale(${(r() < 0.5 ? -s : s).toFixed(4)} ${s.toFixed(4)})` }, g); rows.push([g, r(0.5, 1) * crowd * 0.075, r(-0.12, 0.12)]); } if (fill === PLUM) el('rect', { x: -9, y, width: w + 18, height: floor - y + 20, fill }, svg); }
    el('rect', { x: -9, y: floor, width: w + 18, height: h, fill: NIGHT }, svg); big = tall;
    const px = clamp(w * 0.0135, 12, 20); tags = SONGS.map(([name], i) => { const e = el('text', { x: left + (i + 0.5) * cell, y: floor + px * 1.55, 'font-size': px, 'text-anchor': 'middle', fill: '#fff' }, svg); e.textContent = name; return e; });
  }
  function draw(k, t, dt) {
    const hit = calm ? 0 : Math.exp(-((t / BEAT) % 1) * 4.5), at = k * bars.length;
    for (const [n, b] of bars.entries()) {
      const on = n < at; b.lit = clamp(b.lit + (on ? dt : -dt) / 0.28); if (!dt && on) b.lit = 1; const near = Math.exp(-(((n - at) / 6) ** 2)), rest = (1 - b.e) * big * 0.12, jump = calm ? 0 : (hit * (0.018 + 0.05 * near) * (0.6 + 0.4 * Math.sin(b.seed + Math.floor(t / BEAT) * 2.1)) + 0.01 * Math.sin(t * 7 + b.seed)) * big;
      set(b.move, { transform: `translate(0 ${(rest - jump - (pop(b.lit) - b.lit) * big * 0.05).toFixed(2)})` }); const c = on ? '#ffffff' : DEEP; if (b.was !== c) { b.was = c; set(b.p, { fill: c, stroke: c }); }
    }
    tags.forEach((g, i) => set(g, { opacity: at > i * N ? 1 : 0.6 }));
    if (calm) return; for (const [e, x, y, i] of beams) set(e, { transform: `rotate(${(Math.sin(t * 0.8 + i * 1.1) * 15).toFixed(2)} ${x} ${y})`, opacity: 0.32 + 0.36 * hit });
    for (const [g, j, late] of rows) { const b = ((t / BEAT + late) % 1 + 1) % 1; set(g, { transform: `translate(0 ${(-j * 4 * b * (1 - b)).toFixed(2)})` }); }
  }
  /** The bars open from the middle, a few at a time, like a stage curtain made of light. */
  function leave(p) { const n = 20; let d = ''; for (let i = 0; i < n; i++) { const q = clamp((p * 1.7 - Math.abs(i - (n - 1) / 2) / n * 1.4) / 1), y = h * (1 - q ** 2 * (3 - 2 * q)); if (y > 0.5) d += `M${i * w / n - 0.5} ${i % 2 ? h - y : 0}h${w / n + 1}v${y}h${-w / n - 1}Z`; } return d || 'M0 0h0'; }
  return { layout, draw, leave };
}

open('pulse', {
  files: 16, names: true, color: PINK, scene, count: (k) => { const n = Math.round(128 * (1 - k)); return [String(n), n === 1 ? 'beat to showtime' : 'beats to showtime']; },
  keys: [[['D', 'F', 'J', 'K'], 'Play the four lanes'], [['Space'], 'Let the Drop go']],
  touch: ['Tap a lane as its ring lands. Hold for long notes.', 'Tap Drop when the right column is full.'],
  game: () => import('../beat/main.js'),
});
