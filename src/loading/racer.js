// Skyline Rush: the car drives the Skyline Ring's own hills, kerb by kerb, and the title stands on them.
import { CAR, CORNERS, HILLS, LAP, LETTERS } from './art/racer.js';
import { clamp, el, line, mix, set, title } from './draw.js';
import { open } from './poster.js';

const NIGHT = '#0a1130', PAPER = '#f6f4ec', FLARE = '#f4511e', LEAN = 0.13;
const LOW = Math.min(...HILLS), HIGH = Math.max(...HILLS);
const hill = (u) => { const a = clamp(u) * (HILLS.length - 1), i = Math.min(HILLS.length - 2, Math.floor(a)); return mix(HILLS[i], HILLS[i + 1], a - i); };

function scene(svg) {
  let w, h, ground, red, white, beam, car, wheels, tags, size, glow;
  function layout(W, H, floor) {
    w = W; h = H; svg.replaceChildren(); const range = Math.min(h * 0.25, floor * 0.34, w * 0.17), low = floor - 6;
    ground = (x) => low - (hill(x / w) - LOW) / (HIGH - LOW) * range;
    const top = Math.max(72, h * 0.135), pts = Array.from({ length: 161 }, (_, i) => [i / 160 * w, ground(i / 160 * w)]), road = line(pts), kerb = clamp(h * 0.013, 7, 14);
    // the sun going down behind the hill
    el('circle', { cx: w * 0.8, cy: low - range * 0.55, r: Math.min(w, h) * 0.30, fill: '#ff9a3d' }, svg);
    // on one line across a wide screen; on two up a tall one, with only the second on the hill
    const waists = { S: 730, E: 690, K: 860, Y: 760, N: 0, R: 800, U: 500, H: 700, L: 500, I: 500 }, room = low - range - 14, upright = h > w * 1.15, lay = (some, from, foot, more) => { const slip = (foot - from) * LEAN; return title(some, { x: w * 0.045 + slip * 0.9, top: from, width: w * 0.91 - slip * 0.9, track: 34, waists, ...more }); };
    let words; if (upright) { const first = (room - top) * 0.44, one = lay(LETTERS.slice(0, 7), top, top + first, { most: first, tall: 4 }), end = top + one[0].cap, next = end + h * 0.022; words = [...one.map((l) => l.d(() => end, LEAN)), ...lay(LETTERS.slice(7), next, low, { most: room - next, tall: 2 }).map((l) => l.d((x) => ground(x) + 2, LEAN))]; } else words = lay(LETTERS, top, low, { most: room - top, tall: 2, space: [7, 250] }).map((l) => l.d((x) => ground(x) + 2, LEAN));
    el('path', { d: words.join(''), fill: PAPER }, svg);
    beam = el('g', {}, svg); el('path', { d: `M${CAR.w - 14} ${CAR.floor - 82}l520 -70v150h-520z`, fill: '#fff3c4', opacity: 0.4 }, beam);
    el('path', { d: `${road}L${w + 9} ${ground(w)}V${h + 9}H-9V${ground(0)}Z`, fill: NIGHT }, svg);
    el('path', { d: road, fill: 'none', stroke: '#2b3a78', 'stroke-width': kerb }, svg);
    white = el('path', { d: road, fill: 'none', stroke: PAPER, 'stroke-width': kerb }, svg); const len = white.getTotalLength(), n = Math.round(len / (kerb * 3.4) / 2) * 2;
    red = el('path', { d: road, fill: 'none', stroke: '#e3271f', 'stroke-width': kerb, 'stroke-dasharray': `${len / n} ${len / n}` }, svg);
    const id = el('clipPath', { id: 'p-driven' }, svg); glow = el('rect', { x: 0, y: 0, width: 0, height: h }, id); for (const p of [white, red]) p.setAttribute('clip-path', 'url(#p-driven)');
    // the corners, where they come on the lap
    const px = clamp(w * 0.0125, 14, 19); let free = -1; tags = [];
    for (const [name, s] of CORNERS) {
      const x = s / LAP * w, y = ground(x), a = Math.atan2(ground(x + 30) - ground(x - 30), 60), g = el('g', { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(a * 57.3).toFixed(1)})`, fill: PAPER }, svg);
      el('rect', { x: -1.5, y: kerb * 0.5 + 5, width: 3, height: px * 0.8 }, g); const label = el('text', { x: 0, y: kerb * 0.5 + px * 2.2, 'text-anchor': 'middle', 'font-size': px, 'font-weight': 600 }, g); label.textContent = name;
      const half = label.getComputedTextLength() / 2 + 7; if (x - half < free || x + half > w - 4) { label.remove(); } else free = x + half; tags.push([x, g]);
    }
    // the chequered flag at the line
    const fx = w * 0.978, fy = ground(fx), c = clamp(h * 0.011, 6, 11); el('rect', { x: fx, y: fy - c * 11, width: 3, height: c * 11, fill: PAPER }, svg); for (let i = 0; i < 12; i++) el('rect', { x: fx - c * (1 + i % 4), y: fy - c * (11 - Math.floor(i / 4)), width: c, height: c, fill: (i + Math.floor(i / 4)) % 2 ? NIGHT : PAPER }, svg);
    // the car
    size = clamp(w * 0.135, 120, 215) / CAR.w; car = el('g', {}, svg);
    el('path', { d: CAR.body, fill: FLARE, 'fill-rule': 'evenodd' }, car); el('path', { d: CAR.glass, fill: NIGHT, 'fill-rule': 'evenodd' }, car); el('path', { d: CAR.tail, fill: '#ffd9c9' }, car); el('path', { d: CAR.lamp, fill: '#fff6d8' }, car);
    wheels = CAR.axles.map((x) => { const g = el('g', {}, car); el('circle', { cx: x, cy: CAR.floor - CAR.wheel, r: CAR.wheel + 9, fill: NIGHT }, g); const s = el('g', {}, g); el('circle', { cx: x, cy: CAR.floor - CAR.wheel, r: CAR.wheel * 0.62, fill: '#c9ceda' }, s); for (let i = 0; i < 5; i++) el('path', { d: `M${x} ${CAR.floor - CAR.wheel}l-11 -${CAR.wheel * 0.62}h22z`, fill: NIGHT, transform: `rotate(${i * 72} ${x} ${CAR.floor - CAR.wheel})` }, s); return [s, x]; });
  }
  let dist = 0, was = null;
  function draw(k, t) {
    const [front, rear] = CAR.axles, wb = (front - rear) * size, half = CAR.w * size / 2, x = mix(half * 0.7, w - half, k), at = (u) => (u > w ? ground(w) : u < 0 ? ground(0) : ground(u)), ry = at(x - wb / 2), fy = at(x + wb / 2), a = Math.atan2(fy - ry, wb);
    if (was != null) dist += x - was; was = x; const put = { transform: `translate(${(x - wb / 2).toFixed(2)} ${(ry - 3 + Math.sin(t * 11) * 0.5).toFixed(2)}) rotate(${(a * 57.3).toFixed(2)}) scale(${size}) translate(${-rear} ${-CAR.floor})` }; set(car, put); set(beam, put);
    for (const [s, cx] of wheels) set(s, { transform: `rotate(${(dist / size / CAR.wheel + t * 3) * 57.3 % 360} ${cx} ${CAR.floor - CAR.wheel})` });
    set(glow, { width: Math.max(0, x) }); for (const [tx, g] of tags) set(g, { opacity: tx < x ? 1 : 0.42 });
  }
  /** The car goes, and takes the poster with it. */
  function leave(p) { const x = mix(-0.35 * w, 1.05 * w, p * p); draw(1 + p * p * 0.6, 0); return `M${x + h * 0.32} 0L${w * 1.5} 0L${w * 1.5} ${h}L${x} ${h}Z`; }
  return { layout, draw, leave };
}

open('racer', {
  files: 52, color: '#1c46dc', scene, count: (k) => [Math.round(LAP * (1 - k)).toLocaleString('en-US'), 'metres to the finish line'],
  keys: [[['W', 'A', 'S', 'D'], 'Drive'], [['Space'], 'Handbrake'], [['C'], 'Change view'], [['B'], 'Look back'], [['R'], 'Back on track']],
  touch: ['Slide your left thumb to steer. The car accelerates by itself.', 'Hold Brake for the corners.'],
  game: () => import('../circuit/main.js'),
});
