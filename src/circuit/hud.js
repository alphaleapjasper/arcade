// The lines and numbers over the picture: order, times, the map, the rev counter and the calls.
import { TEAMS, clock } from './teams.js';

const $ = (id) => document.getElementById(id), INK = '#f3f1ea', FACE = '"Barlow Condensed", Arial, sans-serif';

export class Hud {
  constructor(track) {
    this.track = track; this.seen = {}; this.m = $('map').getContext('2d'); this.r = $('revs').getContext('2d'); this.t = 0; this.path = this.plan();
  }

  text(id, v) { if (this.seen[id] !== v) { this.seen[id] = v; $(id).textContent = v; } }
  on(id, c, v) { const k = `${id}.${c}`; if (this.seen[k] !== !!v) { this.seen[k] = !!v; $(id).classList.toggle(c, !!v); } }
  reset(race) { this.seen = {}; this.race = race; $('tower').innerHTML = ''; this.rows = null; $('call').className = ''; $('note').className = ''; $('hud').classList.toggle('solo', race.mode !== 'race'); $('lights').className = ''; }

  /** Fit the lap into the map's box. */
  plan() { const T = this.track; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = 0; i < T.n; i += 4) { x0 = Math.min(x0, T.x[i]); x1 = Math.max(x1, T.x[i]); y0 = Math.min(y0, T.y[i]); y1 = Math.max(y1, T.y[i]); } const k = Math.min(316 / (x1 - x0), 256 / (y1 - y0)); this.at = (x, y) => [180 + (x - (x0 + x1) / 2) * k, 150 - (y - (y0 + y1) / 2) * k]; const p = new Path2D(); for (let i = 0; i < T.n; i += 4) { const [a, b] = this.at(T.x[i], T.y[i]); if (i) p.lineTo(a, b); else p.moveTo(a, b); } p.closePath(); return p; }

  call(t, kind = '') { const e = $('call'); e.textContent = t; e.className = ''; void e.offsetWidth; e.className = `on ${kind}`; }
  note(t, kind = '') { const e = $('note'); e.textContent = t; e.className = ''; void e.offsetWidth; e.className = `on ${kind}`; }
  lights(n) { const e = $('lights'); e.className = n > 0 ? 'on' : n < 0 ? 'on go' : ''; [...e.children].forEach((c, i) => c.classList.toggle('lit', i < n)); }

  update(race, dt, { inside = false } = {}) {
    const me = race.me, c = me.car; this.t += dt; if (this.t < 0.05) return; this.t = 0;
    this.text('h-place', String(me.place)); this.text('h-of', `of ${race.entries.length}`); this.text('h-lap', String(Math.max(1, Math.min(race.laps, me.lap + 1)))); this.text('h-laps', race.mode === 'race' ? `of ${race.laps} laps` : 'lap');
    const now = race.phase === 'live' && me.lap >= 0 && !me.done ? race.clock - me.t0 : 0; this.text('h-now', now ? clock(now) : ''); this.on('h-now', 'void', !me.valid); this.text('h-last', me.last ? clock(me.last) : ''); this.text('h-best', me.best ? clock(me.best) : ''); this.on('times', 'fresh', !me.last);
    this.on('dash', 'inside', inside); this.text('h-gear', c.gear > 0 ? String(c.gear) : c.gear < 0 ? 'R' : 'N'); this.text('h-kmh', String(Math.round(c.speed * 3.6))); this.on('l-tc', 'on', c.tc > 0.05); this.on('l-abs', 'on', c.abs > 0.3); this.on('h-gear', 'hot', c.rpm > 8150);
    if (!inside) this.revs(c); this.map(race); if (race.mode === 'race') this.tower(race);
    // someone alongside
    let l = 0, r = 0; for (const o of race.cars) { if (o === c) continue; const g = this.track.gap(c.at.s, o.at.s); if (Math.abs(g) > 7) continue; const d = o.at.d - c.at.d; if (Math.abs(d) < 5.5) { if (d < 0) l = 1; else r = 1; } } this.on('near-l', 'on', l); this.on('near-r', 'on', r);
  }

  tower(race) {
    if (!this.rows) { $('tower').innerHTML = race.order.map(() => '<li><b></b><i></i><span></span><em></em></li>').join(''); this.rows = [...$('tower').children]; }
    race.order.forEach((e, i) => { const t = TEAMS[e.team], gap = i === 0 ? 'Leader' : e.done ? 'Finish' : `+${Math.max(0, e.behind).toFixed(1)}`, key = `${e.team}${gap}${e.mine}`, li = this.rows[i]; if (li.k === key) return; li.k = key; li.className = e.mine ? 'me' : ''; const [b, bar, s, m] = li.children; b.textContent = i + 1; bar.style.background = t.colour; s.textContent = t.driver; m.textContent = race.phase === 'grid' ? t.n : gap; });
  }

  map(race) {
    const x = this.m, P = this.path; x.clearRect(0, 0, 360, 300); x.lineJoin = 'round'; x.strokeStyle = 'rgba(8,9,11,.55)'; x.lineWidth = 11; x.stroke(P); x.strokeStyle = INK; x.lineWidth = 4.5; x.stroke(P); const [a, b] = this.at(this.track.x[0], this.track.y[0]); x.fillStyle = '#e8551c'; x.fillRect(a - 2, b - 9, 4, 18);
    const dot = (e, r) => { const [u, v] = this.at(e.car.x, e.car.y); x.beginPath(); x.arc(u, v, r, 0, 7); x.fillStyle = e.mine ? '#ffffff' : TEAMS[e.team].colour; x.fill(); x.lineWidth = e.mine ? 4 : 2; x.strokeStyle = e.mine ? '#e8551c' : '#0a0b0d'; x.stroke(); };
    for (const e of [...race.order].reverse()) if (!e.mine) dot(e, 6); dot(race.me, 9);
  }

  /** A sweep of ticks round the gear. */
  revs(c) {
    const x = this.r, k = Math.min(1, c.rpm / 8800); x.clearRect(0, 0, 640, 320); const n = 53, a0 = Math.PI * 1.02, a1 = Math.PI * 1.98;
    for (let i = 0; i < n; i++) { const f = i / (n - 1), a = a0 + (a1 - a0) * f, big = i % 6 === 0, on = f <= k, r0 = big ? 244 : 258, r1 = 292; x.beginPath(); x.moveTo(320 + Math.cos(a) * r0, 310 + Math.sin(a) * r0); x.lineTo(320 + Math.cos(a) * r1, 310 + Math.sin(a) * r1); x.lineWidth = big ? 7 : 5; x.strokeStyle = f > 0.925 ? (on ? '#ff3b2e' : 'rgba(255,80,60,.42)') : on ? INK : 'rgba(243,241,234,.24)'; x.stroke(); if (big) { x.fillStyle = 'rgba(243,241,234,.72)'; x.font = `600 27px ${FACE}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(Math.round(f * 8.8)), 320 + Math.cos(a) * 216, 310 + Math.sin(a) * 216); } }
    const bar = (px, v, col) => { x.fillStyle = 'rgba(243,241,234,.18)'; x.fillRect(px, 196, 12, 108); x.fillStyle = col; x.fillRect(px, 196 + 108 * (1 - v), 12, 108 * v); }; bar(176, c.in.brake, '#ff3b2e'); bar(452, c.gas, '#4fd17a');
  }
}
