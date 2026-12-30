// Glowguard: a light walks the forest road at night. Each stone lantern it passes catches, the glow behind it spreads, the
// eyes in the dark shut, and the title, an arch over the road, lights letter by letter.
import { BEACONS, LETTERS } from './art/guard.js';
import { clamp, dice, ease, el, line, mix, pop, set, title } from './draw.js';
import { open } from './poster.js';

const DARK = '#071812', WOOD = '#0f3329', DIM = '#2c6350', CREAM = '#fdf1cf', RINGS = [['#1f5238', 0.27], ['#7f8b34', 0.175], ['#f3b640', 0.095]];
const ROW = [['arc', 0.1, 'Arc'], ['pulse', 0.3, 'Pulse'], ['lance', 0.5, 'Lance'], ['frost', 0.7, 'Frost'], ['mortar', 0.9, 'Mortar']];

function scene(svg, calm) {
  let w, h, road, lamps, words, eyes, me, tail;
  function layout(W, H, floor) {
    w = W; h = H; svg.replaceChildren(); const r = dice(11), top = Math.max(76, h * 0.125), dip = Math.min(16, h * 0.018);
    road = (x) => floor - 34 - dip * Math.sin(x / w * Math.PI * 3 + 0.6); const s = Math.min((floor - top) * 0.56 / 664, w * 0.155 / 200), R = Math.max(w, h) * 0.98;
    // rings first, widest at the back, so neighbours run together
    lamps = ROW.map(([k, u, name]) => ({ x: u * w, y: road(u * w), b: BEACONS[k], name, rings: [], on: 0 }));
    for (const [fill, size] of RINGS) for (const l of lamps) { const c = el('circle', { cx: l.x, cy: l.y - l.b.h * s * 0.5, r: 0, fill }, svg); l.rings.push([c, size * R]); }
    for (let i = 0; i < 13; i++) { const x = (i + r(0.1, 0.9)) / 13 * w, b = r(0.012, 0.03) * Math.max(w, 700), f = road(x) + 20; el('path', { d: `M${x - b * 0.42} -9C${x - b * 0.5} ${f * 0.6} ${x - b * 0.55} ${f * 0.86} ${x - b * 1.3} ${f}H${x + b * 1.3}C${x + b * 0.55} ${f * 0.86} ${x + b * 0.5} ${f * 0.6} ${x + b * 0.42} -9Z`, fill: WOOD, opacity: r(0.5, 0.95) }, svg); }
    // eyes, wherever no lantern stands
    eyes = Array.from({ length: 9 }, (_, i) => { const x = (i + 0.7 + r(-0.12, 0.12)) / 9.3 * w, y = road(x) - r(26, 150) * (h / 900), z = r(5, 9), g = el('g', {}, svg); for (const d of [-1, 1]) el('ellipse', { cx: x + d * z * 1.5, cy: y, rx: z, ry: z * 0.62, fill: '#ff6b4a', transform: `rotate(${d * 14} ${x + d * z * 1.5} ${y})` }, g); return { x, y, g, beat: r(2.6, 5), at: r(0, 5) }; });
    // the title: feet on an arch that clears the lanterns
    const clear = (x) => { const u = Math.abs(x / w - 0.5) * 2; return mix(road(w / 2) - 664 * s - 26, Math.min(road(0), road(w)) - 470 * s - 34, ease(u) * 0.55 + u * 0.45); };
    words = title(LETTERS, { x: w * 0.05, top, width: w * 0.9, most: clear(w / 2) - top, tall: 2, track: 26, waists: { G: 0, L: 500, O: 0, W: 0, U: 0, A: 0, R: 0, D: 0 } }).map((l) => ({ mid: l.x + l.w / 2, p: el('path', { d: l.d(clear), fill: DIM, style: 'transition: fill .5s' }, svg) }));
    const pts = Array.from({ length: 81 }, (_, i) => [i / 80 * w, road(i / 80 * w)]); el('path', { d: `${line(pts)}L${w + 9} ${road(w)}V${h + 9}H-9V${road(0)}Z`, fill: DARK }, svg);
    const px = clamp(w * 0.013, 14, 19); for (const l of lamps) {
      const g = el('g', { transform: `translate(${l.x} ${l.y + 5}) scale(${s})` }, svg); el('path', { d: l.b.solid, fill: DARK, 'fill-rule': 'evenodd' }, g); l.pane = el('path', { d: l.b.light, fill: '#12382c', 'fill-rule': 'evenodd', style: 'transition: fill .35s' }, g);
      l.tag = el('text', { x: l.x, y: l.y + px * 2, 'text-anchor': 'middle', 'font-size': px * 1.15, fill: CREAM, style: 'font-family: var(--big); transition: opacity .4s' }, svg); l.tag.textContent = l.name;
    }
    tail = Array.from({ length: 14 }, () => ({ c: el('circle', { r: 0, fill: '#f3b640' }, svg), life: 0 })); me = el('g', {}, svg); el('circle', { r: 26, fill: '#f3b640', opacity: 0.35 }, me); el('circle', { r: 16, fill: '#f8d47c' }, me); el('circle', { r: 9, fill: '#fffbe9' }, me);
  }
  let drop = 0;
  function draw(k, t, dt) {
    const x = mix(w * 0.015, w * 0.985, k), y = road(x) - 34 - (calm ? 0 : Math.sin(t * 2.4) * 9 + Math.sin(t * 5.3) * 3), still = dt === 0; set(me, { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})` });
    for (const l of lamps) { const on = x > l.x - 6; l.on = clamp(l.on + (on ? dt : -dt) / 0.95); if (still && on) l.on = 1; const p = pop(l.on), b = calm ? 1 : 1 + Math.sin(t * 1.7 + l.x) * 0.018; l.rings.forEach(([c, r], i) => set(c, { r: Math.max(0, r * p * b * (1 + (2 - i) * 0.02)) })); l.pane.style.fill = on ? '#fff3cd' : '#12382c'; l.tag.style.opacity = on ? 1 : 0.5; }
    for (const g of words) g.p.style.fill = x > g.mid ? CREAM : DIM;
    for (const e of eyes) { const near = clamp((e.x - x) / (w * 0.07) - 0.5), blink = calm ? 1 : (t + e.at) % e.beat < 0.13 ? 0.08 : 1; set(e.g, { opacity: near > 0 ? 1 : 0, transform: `translate(0 ${e.y}) scale(1 ${Math.max(0.001, near * blink)}) translate(0 ${-e.y})` }); }
    if (calm) return; drop += dt; if (drop > 0.13) { drop = 0; const s = tail.find((p) => p.life <= 0); if (s) Object.assign(s, { life: 1, x: x - 6, y: y + 4, v: 8 + Math.random() * 20 }); }
    for (const s of tail) { if (s.life <= 0) continue; s.life -= dt / 1.3; s.y += s.v * dt; set(s.c, { cx: s.x, cy: s.y, r: Math.max(0, s.life * 5) }); }
  }
  /** The last light opens and the grove is behind it. */
  function leave(p) { const x = w * 0.985, y = road(x) - 34, r = Math.hypot(w, h) * 1.05 * p * p; return `M-9 -9H${w + 9}V${h + 9}H-9ZM${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`; }
  return { layout, draw, leave };
}

open('guard', {
  files: 74, names: true, color: '#0c2620', scene, count: (k) => { const n = Math.round(240 * (1 - k)); return [String(n), n === 1 ? 'step to the shrine' : 'steps to the shrine']; },
  keys: [[['W', 'A', 'S', 'D'], 'Move'], [['Left click'], 'Strike'], [['Right click'], 'Guard'], [['Space'], 'Roll'], [['F'], 'Blaze'], [['1', 'to', '5'], 'Build a lantern']],
  touch: ['Move with your left thumb, look round with your right.', 'Tap a lantern below to build it.'],
  game: () => import('../glow/main.js'),
});
