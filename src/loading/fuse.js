// Fuse: a spark burns along the cord, in front of one letter and behind the next, to the bomb at the end. The four toys
// watch it come and duck one by one. At 100% it goes off, and the hole it makes is the game.
import { BOMB, LETTERS } from './art/fuse.js';
import { clamp, curve, dice, el, line, mix, pop, set, title } from './draw.js';
import { open } from './poster.js';

const INK = '#22120a', RED = '#ef3d17', CORD = '#fff3d2', TABLE = '#f59a12', LENGTH = 2.4;     // seconds: FUSE in src/fuse/rules.js
const TOYS = [['Blip', '#0fa6e8', 'ball'], ['Ember', '#f4610c', 'burner'], ['Moss', '#23b838', 'leaf'], ['Pip', '#ee3fae', 'spring']];
const star = (n, a, b, turn = 0) => line(Array.from({ length: n * 2 }, (_, i) => { const r = i % 2 ? b : a, q = i / n * Math.PI + turn; return [Math.cos(q) * r, Math.sin(q) * r]; })) + 'Z';

function toy(g, [, colour, top], s) {
  if (top === 'ball') { el('path', { d: `M0 ${-s}V${-s * 1.42}`, stroke: INK, 'stroke-width': s * 0.11 }, g); el('circle', { cy: -s * 1.5, r: s * 0.2, fill: '#ffd23d' }, g); }
  if (top === 'burner') el('path', { d: `M${-s * 0.34} ${-s * 0.9}Q${-s * 0.42} ${-s * 1.35} 0 ${-s * 1.75}Q${s * 0.42} ${-s * 1.35} ${s * 0.34} ${-s * 0.9}Z`, fill: '#fff1c4' }, g);
  if (top === 'leaf') el('path', { d: `M0 ${-s * 0.94}Q${-s * 0.75} ${-s * 1.3} ${-s * 0.62} ${-s * 1.75}Q${s * 0.05} ${-s * 1.65} 0 ${-s * 0.94}Q${s * 0.1} ${-s * 1.5} ${s * 0.66} ${-s * 1.5}Q${s * 0.6} ${-s} 0 ${-s * 0.94}Z`, fill: '#0f7a22' }, g);
  if (top === 'spring') { el('path', { d: `M0 ${-s * 0.95}l${s * 0.22} ${-s * 0.12}l${-s * 0.44} ${-s * 0.14}l${s * 0.44} ${-s * 0.14}l${-s * 0.44} ${-s * 0.14}l${s * 0.22} ${-s * 0.1}`, fill: 'none', stroke: INK, 'stroke-width': s * 0.09, 'stroke-linejoin': 'round' }, g); el('circle', { cy: -s * 1.66, r: s * 0.17, fill: '#fff6e2' }, g); }
  el('rect', { x: -s, y: -s, width: s * 2, height: s * 2.6, rx: s * 0.86, fill: colour }, g); el('rect', { x: -s * 0.76, y: -s * 0.6, width: s * 1.52, height: s * 0.98, rx: s * 0.46, fill: INK }, g);
  return [-1, 1].map((d) => { const e = el('g', {}, g); el('circle', { cx: d * s * 0.34, cy: -s * 0.12, r: s * 0.25, fill: '#fff' }, e); return el('circle', { cx: d * s * 0.34, cy: -s * 0.12, r: s * 0.12, fill: INK }, e); });
}

function scene(svg, calm) {
  let w, h, path, cord, twist, edge, ash, spark, flare, bits, puffs, toys, bomb, at, R;
  function layout(W, H, floor) {
    w = W; h = H; svg.replaceChildren(); const upright = h > w, table = floor - 8, stand = table - Math.min(64, h * 0.06), top = Math.max(78, h * 0.13);
    R = upright ? Math.min(w * 0.2, (stand - top) * 0.2) : Math.min(w * 0.11, (stand - top) * 0.32); at = [upright ? w * 0.7 : w * 0.95 - R, stand - R * 0.96]; const right = upright ? w * 0.95 : at[0] - R * 1.32, feet = upright ? at[1] - R * 1.95 : stand;
    el('rect', { x: -9, y: stand - 10, width: w + 18, height: h, fill: TABLE }, svg);
    const under = el('g', {}, svg), set1 = title(LETTERS, { x: w * 0.045, top, width: right - w * 0.045, most: feet - top, tall: 1.75, track: 18, waists: { F: 720, U: 480, S: 700, E: 700 } }), m = set1.map((l) => l.x + l.w / 2), H1 = feet - top, y = (u) => top + H1 * u, tip = [at[0], at[1] + (BOMB.neck + 30) * R / 500];
    // over F, behind U, over S, behind E, and up to the bomb
    const gap = set1.map((l, i) => (i < 3 ? (l.x + l.w + set1[i + 1].x) / 2 : right)), wander = [[-30, y(0.42)], [m[0] - set1[0].w * 0.1, y(0.6)], [gap[0], y(0.4)], [m[1], y(0.24)], [gap[1], y(0.52)], [m[2], y(0.74)], [gap[2], y(0.52)], [m[3], y(0.26)]];
    path = curve(upright ? [...wander, [w * 0.965, y(0.4)], [w * 0.95, y(0.98)], [mix(tip[0], w, 0.42), mix(y(1), tip[1], 0.36)], [tip[0] + R * 0.05, tip[1] - R * 0.2], tip] : [...wander, [mix(right, tip[0], 0.3), Math.max(top - 6, tip[1] - R * 1.25)], [mix(right, tip[0], 0.84), Math.max(top, tip[1] - R * 0.8)], tip], 30);
    const wide = clamp(Math.min(w, h) * 0.017, 9, 17), cords = [0, 1].map((i) => { const g = el('g', { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, i ? svg : under); return { ash: el('path', { stroke: i ? '#8f1f08' : '#c98a08', 'stroke-width': wide * 0.42, 'stroke-dasharray': `1 ${wide * 0.95}` }, g), edge: el('path', { stroke: INK, 'stroke-width': wide + 7 }, g), cord: el('path', { stroke: CORD, 'stroke-width': wide }, g), twist: el('path', { stroke: '#d7702a', 'stroke-width': wide * 0.92, 'stroke-linecap': 'butt', 'stroke-dasharray': `${wide * 0.34} ${wide * 0.82}` }, g), g }; });
    const letters = el('path', { d: set1.map((l) => l.d(() => feet)).join(''), fill: RED }); under.after(letters);
    // the part that passes in front of F and S, and everything past the last letter
    const cut = el('clipPath', { id: 'p-front' }, svg); for (const i of [0, 2]) el('rect', { x: set1[i].x - 4, y: 0, width: set1[i].w + 8, height: h }, cut); el('rect', { x: set1[3].x + set1[3].w + 2, y: 0, width: w, height: h }, cut); if (upright) el('rect', { x: 0, y: feet + 4, width: w, height: h }, cut); cords[1].g.setAttribute('clip-path', 'url(#p-front)');
    [ash, edge, cord, twist] = ['ash', 'edge', 'cord', 'twist'].map((k) => cords.map((c) => c[k]));
    bomb = el('g', {}, svg); const b = el('g', { transform: `scale(${R / 500})` }, bomb); el('path', { d: BOMB.iron, fill: INK, 'fill-rule': 'evenodd' }, b); el('path', { d: 'M-330 -120A350 350 0 0 1 -120 -330', fill: 'none', stroke: '#fff6e2', 'stroke-width': 62, 'stroke-linecap': 'round' }, b);
    // the toys at the edge of the table
    const z = clamp(Math.min(w * 0.052, h * 0.058), 24, 46), spots = upright ? [0.09, 0.22, 0.35, 0.48] : [0.09, 0.27, 0.45, 0.62], px = clamp(z * 0.46, 14, 20); toys = TOYS.map((c, i) => { const g = el('g', {}, svg); return { x: spots[i] * w, y: table - z * 0.42, z, g, eyes: toy(g, c, z), down: 0, name: c[0] }; });
    el('rect', { x: -9, y: table, width: w + 18, height: h, fill: INK }, svg); for (const o of toys) { o.tag = el('text', { x: o.x, y: table + px * 1.5, 'text-anchor': 'middle', 'font-size': px, fill: '#fff6e2' }, svg); o.tag.textContent = o.name; }
    puffs = Array.from({ length: 10 }, () => ({ c: el('circle', { r: 0, fill: '#fff6e2', opacity: 0.55 }, svg), life: 0 })); bits = Array.from({ length: 22 }, (_, i) => ({ c: el('circle', { r: 0, fill: i % 3 ? '#fff6e2' : RED }, svg), life: 0 })); flare = el('g', {}, svg); spark = [el('path', { d: star(9, 40, 17), fill: RED }, flare), el('path', { d: star(8, 29, 12), fill: '#ffd23d' }, flare), el('path', { d: star(7, 16, 8), fill: '#fff' }, flare)];
  }
  let due = 0, puff = 0; const r = dice(5);
  function draw(k, t, dt) {
    const i = clamp(k) * (path.length - 1), a = Math.floor(i), p = path[a], q = path[Math.min(a + 1, path.length - 1)], x = mix(p[0], q[0], i - a), y = mix(p[1], q[1], i - a), left = line([[x, y], ...path.slice(a + 1)].reverse()), gone = line([...path.slice(0, a + 1), [x, y]]);
    for (const set2 of [edge, cord, twist]) for (const e of set2) e.setAttribute('d', left); for (const e of ash) e.setAttribute('d', gone);
    const f = calm ? 1 : 1 + 0.18 * Math.sin(t * 31) * Math.sin(t * 13), big = clamp(Math.min(w, h) / 900, 0.62, 1.15); set(flare, { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(f * big).toFixed(3)})` }); spark.forEach((e, n) => set(e, { transform: `rotate(${calm ? 0 : (t * [90, -140, 220][n]) % 360})` }));
    const swell = calm ? 0 : clamp((k - 0.8) / 0.2) * (0.5 + 0.5 * Math.sin(t * (10 + k * 14))) * 0.05; set(bomb, { transform: `translate(${at[0]} ${at[1]}) scale(${1 + swell} ${1 + swell * 0.7})` });
    for (const [n, o] of toys.entries()) {
      const scared = k > 0.4 + n * 0.17; o.down = clamp(o.down + (scared ? dt : -dt) / 0.28); if (!dt && scared) o.down = 1; const bob = calm ? 0 : Math.sin(t * 3 + n * 1.3) * 2, sink = pop(o.down) * o.z * 2.5; set(o.g, { transform: `translate(${o.x} ${(o.y + bob + sink).toFixed(1)})` }); o.tag.setAttribute('opacity', scared ? 0.45 : 1);
      const dx = x - o.x, dy = y - o.y, l = Math.hypot(dx, dy) || 1; for (const e of o.eyes) set(e, { transform: `translate(${dx / l * o.z * 0.11} ${dy / l * o.z * 0.11})` });
    }
    if (calm) return; due += dt; puff += dt;
    if (due > 0.035) { due = 0; const b = bits.find((v) => v.life <= 0); if (b) { const g = r(0, 6.283), v = r(90, 260); Object.assign(b, { life: 1, x, y, vx: Math.cos(g) * v, vy: Math.sin(g) * v - 60 }); } } if (puff > 0.16) { puff = 0; const b = puffs.find((v) => v.life <= 0); if (b) Object.assign(b, { life: 1, x, y, vx: r(-14, 14), vy: r(-60, -34) }); }
    for (const b of bits) { if (b.life <= 0) continue; b.life -= dt / 0.42; b.vy += 620 * dt; b.x += b.vx * dt; b.y += b.vy * dt; set(b.c, { cx: b.x, cy: b.y, r: Math.max(0, b.life * 4.4) }); } for (const b of puffs) { if (b.life <= 0) { continue; } b.life -= dt / 1.4; b.x += b.vx * dt; b.y += b.vy * dt; set(b.c, { cx: b.x, cy: b.y, r: Math.max(0, Math.sin(Math.max(0, b.life) * Math.PI) * 15) }); }
  }
  let bang = null;
  function leave(p) {
    if (!bang) { bang = [el('path', { fill: RED }, svg), el('path', { fill: '#fff6e2' }, svg)]; } const far = Math.hypot(Math.max(at[0], w - at[0]), Math.max(at[1], h - at[1])) * 1.5, burst = (r, t) => { const n = 13; return line(Array.from({ length: n * 2 }, (_, i) => { const q = i / n * Math.PI + t, d = r * (i % 2 ? 0.62 : 1 + 0.14 * Math.sin(i * 2.4)); return [at[0] + Math.cos(q) * d, at[1] + Math.sin(q) * d]; })) + 'Z'; }, u = p ** 1.7;
    bang[0].setAttribute('d', burst(far * u * 1.35 + R * 1.3, 0.1)); bang[1].setAttribute('d', burst(far * u * 1.17 + R * 0.8, 0.2)); return `M-9 -9H${w + 9}V${h + 9}H-9Z${burst(Math.max(0, far * u - R * 0.1 * (1 - p)), 0.3)}`;
  }
  return { layout, draw, leave };
}

open('fuse', {
  files: 77, names: true, color: '#ffc21a', scene, count: (k) => [(LENGTH * (1 - k)).toFixed(2), 'seconds of fuse left'],
  keys: [[['←', '↑', '↓', '→'], 'Move'], [['Space'], 'Drop a bomb, again to throw it'], [['Shift'], 'Your toy’s own move']],
  touch: ['Slide your left thumb to move.', 'Tap Bomb to drop one, and again to throw it.'],
  game: () => import('../boom/main.js'),
});
