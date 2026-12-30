// Drawing for the loading screens: SVG elements, and title lettering that is pulled apart at the waist so its feet can
// stand on a hill, a road or a roof line.
const NS = 'http://www.w3.org/2000/svg';
export const set = (e, attrs) => { for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, typeof v === 'number' ? +v.toFixed(2) : v); return e; };
export const el = (tag, attrs = {}, into = null) => { const e = set(document.createElementNS(NS, tag), attrs); into?.append(e); return e; };
export const mix = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const ease = (t) => t * t * (3 - 2 * t);
/** Rises past 1 and settles: things that pop up. */
export const pop = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2);
/** The same numbers every time, so a scene looks the same after a resize. */
export function dice(seed) { let a = seed >>> 0; return (lo = 0, hi = 1) => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return lo + (hi - lo) * (((t ^ (t >>> 14)) >>> 0) / 4294967296); }; }
export const line = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
/** Points on a smooth curve through the given ones. */
export function curve(p, n = 24) {
  const out = []; for (let i = 0; i < p.length - 1; i++) { const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)]; for (let j = 0; j < n; j++) { const t = j / n, u = t * t, v = u * t; out.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * u + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * v))); } }
  out.push(p.at(-1)); return out;
}

/** A glyph's path as straight and curved pieces: [from, control points..., to]. */
function pieces(d) {
  const out = [], tok = d.match(/[MLHVQCZ]|-?\d+/g); let i = 0, at = [0, 0], first = at, op = 'M'; const num = () => +tok[i++], pt = () => [num(), num()];
  while (i < tok.length) {
    if (/[A-Z]/.test(tok[i])) op = tok[i++];
    if (op === 'M') { at = first = pt(); out.push(null); op = 'L'; continue; }
    if (op === 'Z') { if (at[0] !== first[0] || at[1] !== first[1]) out.push([at, first]); at = first; continue; }
    const p = [at]; if (op === 'H') p.push([num(), at[1]]); else if (op === 'V') p.push([at[0], num()]); else for (let n = { L: 1, Q: 2, C: 3 }[op]; n--;) p.push(pt());
    out.push(p); at = p.at(-1);
  }
  return out;
}
function halves(p, t) { const a = [], b = []; let q = p; while (q.length) { a.push(q[0]); b.unshift(q.at(-1)); q = q.slice(1).map((v, i) => [mix(q[i][0], v[0], t), mix(q[i][1], v[1], t)]); } return [a, b]; }
const height = (p, t) => { let q = p.map((v) => v[1]); while (q.length > 1) q = q.slice(1).map((v, i) => mix(q[i], v, t)); return q[0]; };

/**
 * One letter, pulled apart at `waist` (0..1000 down the capital): what is above stays, what is below moves down to its foot,
 * and the strokes between are lengthened. waist 0 stretches the whole letter evenly instead (W, N, M).
 * @param {(x: number, y: number, low: boolean) => [number, number]} place glyph units to the screen
 */
export function pulled(d, waist, place) {
  let out = ''; const say = (op, pts, low) => { out += op + pts.map((p) => place(p[0], p[1], low).map((v) => v.toFixed(1)).join(' ')).join(' '); };
  const send = (p, low) => { if (p.length === 2) { const n = Math.max(1, Math.ceil(Math.abs(p[1][0] - p[0][0]) / 70)); for (let k = 1; k <= n; k++) say('L', [[mix(p[0][0], p[1][0], k / n), mix(p[0][1], p[1][1], k / n)]], low); } else say(p.length === 3 ? 'Q' : 'C', p.slice(1), low); };
  let begin = true;
  for (const p of pieces(d)) {
    if (!p) { begin = true; continue; }
    if (!waist) { if (begin) { out += out ? 'Z' : ''; say('M', [p[0]], false); begin = false; } send(p, false); continue; }
    const cuts = []; for (let k = 0, n = p.length === 2 ? 1 : 12; k < n; k++) { let a = k / n, b = (k + 1) / n; const s = height(p, a) - waist, e = height(p, b) - waist; if (s === 0 || s * e >= 0) continue; for (let j = 0; j < 18; j++) { const m = (a + b) / 2; if ((height(p, m) - waist) * s > 0) a = m; else b = m; } cuts.push((a + b) / 2); }
    let rest = p, from = 0; const parts = cuts.map((t) => { const [x, y] = halves(rest, (t - from) / (1 - from)); rest = y; from = t; return x; }); parts.push(rest);
    parts.forEach((q, i) => { const low = height(q, 0.5) > waist; if (begin) { out += out ? 'Z' : ''; say('M', [q[0]], low); begin = false; } else if (i) say('L', [q[0]], low); send(q, low); });
  }
  return `${out}Z`;
}

/**
 * Sets a title across a width. Each letter comes back as {c, x, w, cap, d(foot, skew)}: `foot` gives the height its feet
 * stand at for any x, `skew` leans it. `tall` draws the capitals higher than the typeface does, so long letters keep strong feet.
 */
export function title(letters, { x, top, width, most = 1e9, tall = 1, track = 0, space = null, waists = {} }) {
  const adv = letters.map(([, a], i) => a + track + (space && space[0] === i ? space[1] : 0)), total = adv.reduce((a, b) => a + b, 0) - track, s = width / total, cap = Math.min(s * 1000 * tall, most); let at = x;
  return letters.map(([c, a, path], i) => {
    if (space && space[0] === i) at += space[1] * s; const x0 = at, waist = waists[c] ?? 600; at += (a + track) * s;
    return { c, x: x0, w: a * s, cap, top, d(foot, skew = 0) {
      return pulled(path, waist, (gx, gy, low) => {
        const px = x0 + gx * s, lean = (y) => (y - top) * skew; let f = foot(px); if (skew) f = foot(px - lean(f)); let y = top + gy / 1000 * cap;
        if (!waist) y = top + gy / 1000 * (f - top); else if (low) y += f - (top + cap); return [px - lean(y), y];
      });
    } };
  });
}
