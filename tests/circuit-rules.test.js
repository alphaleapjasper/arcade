// Skyline Rush's circuit and car, without a browser: the road, the tyres, the rivals and the rules of a race.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Car, RATE, SPEC, curve, touch } from '../src/circuit/car.js';
import { Driver } from '../src/circuit/driver.js';
import { firing } from '../src/circuit/engine.js';
import { lock, wind } from '../src/circuit/hands.js';
import { FIELD, Race } from '../src/circuit/race.js';
import { GRASS, GRAVEL, KERB, ROAD, Track } from '../src/circuit/track.js';

const plan = JSON.parse(readFileSync(new URL('../public/realm/ring/track.json', import.meta.url)));
const track = () => new Track(plan);
/** A flat endless road, for measuring the car alone. */
const flat = () => { const T = track(); return Object.assign(Object.create(Object.getPrototypeOf(T)), T, { height: () => 0, surface: () => 0, row: () => 0, rowAt: () => 0 }); };
const run = (c, secs, each) => { for (let i = 0; i < secs * RATE; i++) { each?.(i / RATE); c.step(); } };

test('the lap closes and every row is a point on it', () => {
  const T = track(); assert.ok(T.lap > 3000 && T.lap < 3600); const p = {}, at = { i: 0 };
  for (let s = 0; s < T.lap; s += 37) for (const d of [-9, -3, 0, 4, 8]) { T.point(s, d, p); T.locate(p.x, p.y, at); assert.ok(Math.abs(T.gap(s, at.s)) < 0.6, `s ${s} found ${at.s}`); assert.ok(Math.abs(at.d - d) < 0.25, `d ${d} found ${at.d}`); }
});
test('kerbs, grass and gravel are where the plan puts them', () => {
  const T = track(), kinds = new Set(), at = { i: 0 }, p = {}; for (let s = 0; s < T.lap; s += 9) for (let d = -30; d <= 30; d += 0.5) { T.point(s, d, p); at.i = p.i; at.f = p.f; at.s = p.s; at.d = d; kinds.add(T.surface(at)); if (Math.abs(d) < T.half) assert.equal(T.surface(at), ROAD); }
  for (const k of [ROAD, KERB, GRASS, GRAVEL]) assert.ok(kinds.has(k), `surface ${k}`);
});
test('a tyre grips hardest at its peak and keeps most of it when it slides', () => { assert.ok(curve(1) > 0.97 && curve(1) <= 1.02); assert.ok(curve(0.5) > 0.6 && curve(0.5) < 0.9); assert.ok(curve(4) > 0.7 && curve(4) < curve(1)); assert.equal(curve(0), 0); });
test('at rest the car sits still on its springs and carries its own weight', () => { const c = new Car(flat()); c.z = SPEC.cg - 0.019; run(c, 3); const load = c.w.reduce((s, w) => s + w.load, 0); assert.ok(Math.abs(load - SPEC.mass * 9.81) < 60, String(load)); assert.ok(Math.abs(c.vx) < 0.05); assert.ok(c.w[2].load > c.w[0].load, 'more weight behind'); });
test('it goes and stops like a GT car', () => {
  const c = new Car(flat()); c.z = SPEC.cg - 0.019; run(c, 1); c.in.throttle = 1; let t = 0; while (c.vx < 27.78 && t < 9) { c.step(); t += 1 / RATE; } assert.ok(t > 2.4 && t < 3.8, `0 to 100 in ${t.toFixed(2)} s`);
  while (c.vx < 55.56 && t < 20) { c.step(); t += 1 / RATE; } assert.ok(t > 7 && t < 12.5, `0 to 200 in ${t.toFixed(2)} s`); assert.ok(c.gear >= 4); run(c, 25); assert.ok(c.vx * 3.6 > 262 && c.vx * 3.6 < 300, `flat out ${(c.vx * 3.6).toFixed(0)}`);
  const b = new Car(flat()); b.place(100, 0, 55.56); b.z = SPEC.cg - 0.019; b.in.brake = 1; let d = 0; while (b.vx > 0.5) { b.step(); d += b.vx / RATE; } assert.ok(d > 70 && d < 105, `200 to 0 in ${d.toFixed(0)} m`); assert.ok(Math.abs(b.vy) < 0.5, 'stays straight');
});
test('downforce: it corners harder the faster it goes, and less in the wet', () => {
  const g = (v, wet = 0) => { const T = flat(); T.wet = wet; const c = new Car(T); c.place(100, 0, v); c.z = SPEC.cg - 0.019; let s = 0, n = 0; run(c, 5, (t) => { c.in.steer = 0.8; c.in.throttle = Math.max(0, Math.min(1, (v - c.vx) * 0.5)); if (t > 3) { s += Math.abs(c.vx * c.r) / 9.81; n++; } }); return s / n; };
  const slow = g(22), fast = g(55), rain = g(22, 1); assert.ok(slow > 1.25 && slow < 1.7, `slow ${slow}`); assert.ok(fast > slow + 0.2, `fast ${fast}`); assert.ok(rain < slow * 0.85, `rain ${rain}`);
});
test('the anti-lock and traction control do their work', () => { const b = new Car(flat(), { assists: { abs: false } }); b.place(100, 0, 50); b.z = SPEC.cg - 0.019; b.in.brake = 1; run(b, 1); const locked = b.w.filter((w) => w.omega < 5).length; const a = new Car(flat()); a.place(100, 0, 50); a.z = SPEC.cg - 0.019; a.in.brake = 1; run(a, 1); assert.ok(locked >= 1, 'wheels lock without it'); assert.ok(a.w.every((w) => w.omega > 20), 'and roll with it'); });
test('a barrier stops the car and the blow is remembered', () => { const T = track(), c = new Car(T); c.place(1700, 0, 40); c.yaw += 0.5; let blow = 0; for (let i = 0; i < RATE * 3; i++) { c.step(); blow = Math.max(blow, c.walls()); } assert.ok(blow > 6, String(blow)); assert.ok(c.damage > 0); assert.ok(Math.abs(c.at.d) < Math.max(T.wall[0][c.at.i], T.wall[1][c.at.i]) + 0.2, 'kept inside'); });
test('two cars that touch part again and trade speed', () => { const T = flat(), a = new Car(T), b = new Car(T); a.place(100, 0, 40); b.place(103.9, 0, 25); const before = a.vx + b.vx, v = touch(a, b); assert.ok(v > 10, String(v)); assert.ok(a.vx < 40 && b.vx > 25); assert.ok(Math.abs(a.vx + b.vx - before) < 0.01, 'momentum kept'); });
test('a tap on a key is a nudge and a hold is lock, slower at speed', () => { let h = 0; for (let i = 0; i < 10; i++) h = wind(h, 1, 60, 0.01); assert.ok(lock(h) < 0.1, String(lock(h))); let s = 0; for (let i = 0; i < 40; i++) s = wind(s, 1, 5, 0.01); let f = 0; for (let i = 0; i < 40; i++) f = wind(f, 1, 60, 0.01); assert.ok(s === 1 && f < 0.75); assert.equal(wind(0.05, 0, 30, 0.1), 0); });

test('a rival laps cleanly at every skill, faster with more of it', () => {
  const lapOf = (skill) => { const T = track(), c = new Car(T); c.place(T.lap - 60, 0, 40); const d = new Driver(c, skill, 1); d.go = true; d.fresh = 0; let t = 0, start = null, last = c.at.s, off = 0; for (let i = 0; i < RATE * 180; i++) { if (i % 8 === 0) d.think(8 / RATE, [c]); c.step(); assert.ok(c.walls() < 1, 'never hits a wall'); t += 1 / RATE; if (c.w.every((w) => w.kind > 1 && w.kind < 4)) off++; if (last > T.lap * 0.9 && c.at.s < T.lap * 0.1) { if (start !== null) { assert.equal(off, 0, 'stays on the road'); return t - start; } start = t; } last = c.at.s; } throw new Error('no lap'); };
  const slow = lapOf(0.82), quick = lapOf(0.95); assert.ok(slow > quick + 2, `${slow} ${quick}`); assert.ok(quick > 68 && quick < 80, String(quick));
});
/** Somebody at a keyboard: 130 ms late, whole keys, judging the brakes by eye. */
test('a person on a keyboard can lap it, dry and wet, without spinning', () => {
  for (const wet of [0, 1]) {
    const T = track(); T.wet = wet; const c = new Car(T, { assists: { steer: 1, stable: 0.6 } }), q = [], aim = {}, clamp = (v, a, b) => Math.max(a, Math.min(b, v)); c.place(T.lap - 300, 0, 35); let t = 0, st = 0, gas = 0, br = 0, key = 0, g = 0, b = 0, start = null, last = c.at.s, lap = 0, slide = 0;
    for (let i = 0; i < RATE * 150 && !lap; i++) {
      if (i % 8 === 0) { const v = Math.max(1, c.vx), look = 6 + v * 0.42; T.point(c.at.s + look, clamp(T.rowAt(T.line, c.at.s + look), -5, 5), aim); const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), dx = aim.x - c.x, dy = aim.y - c.y, fx = cy * dx + sy * dy, fy = -sy * dx + cy * dy, err = (2 * fy / (fx * fx + fy * fy) - c.r / Math.max(v, 5)) * v * v / 9.81, edge = 0.1 + 0.16 * Math.min(1, v / 60), k = 0.8 * (wet ? 0.8 : 1); let need = T.rowAt(T.speed, c.at.s + v * 0.25) * k; for (const m of [0.4, 0.8, 1.2]) need = Math.min(need, T.rowAt(T.speed, c.at.s + v * (m + 0.13)) * k + v * m * 0.36); q.push([t, err > edge ? 1 : err < -edge ? -1 : 0, v < need - 0.5 ? 1 : 0, v > need + 1.2 ? 1 : 0]); while (q.length && q[0][0] < t - 0.13) [, key, g, b] = q.shift(); }
      const v = Math.abs(c.vx), dt = 1 / RATE; st = wind(st, key, v, dt); gas += clamp(g - gas, -9 * dt, 5 * dt); br += clamp(b - br, -11 * dt, 5.5 * dt); Object.assign(c.in, { steer: lock(st), throttle: gas, brake: br }); c.step(); c.walls(); t += dt; if (v > 12) slide = Math.max(slide, Math.abs(Math.atan2(c.vy, v)) * 57.3); if (last > T.lap * 0.9 && c.at.s < T.lap * 0.1) { if (start !== null) lap = t - start; start = t; } last = c.at.s;
    }
    assert.ok(lap > 70 && lap < 115, `${wet ? 'wet' : 'dry'} lap ${lap}`); assert.ok(slide < 25, `slide ${slide}`); assert.equal(c.damage, 0);
  }
});

test('a race: lights, a start, laps, an order and a finish', () => {
  const T = track(), r = new Race(T, { laps: 1, level: 1, seed: 3, auto: true, start: 6 }), said = {}; let lights = 0;
  assert.equal(r.entries.length, FIELD); assert.equal(r.me.place, 6); assert.equal(new Set(r.entries.map((e) => e.team)).size, FIELD);
  for (let i = 0; i < 60 * 130 && !r.entries.every((e) => e.done); i++) { r.advance(1 / 60); if (r.phase === 'grid') { lights = Math.max(lights, r.lights); assert.ok(r.cars.every((c) => c.vx === 0), 'held on the grid'); } for (const n of r.news.splice(0)) said[n.kind] = (said[n.kind] || 0) + 1; }
  assert.equal(lights, 5); assert.equal(said.go, 1); assert.equal(said.light, 5); assert.ok(said.finish === 1 && said.lap >= 1 && said.sector >= 2); const out = r.results(); assert.ok(out.every((e, i) => e.place === i + 1 && (i === 0 || e.time >= out[i - 1].time)), 'in order'); assert.ok(out[0].time > 70 && out[0].time < 100, String(out[0].time));
});
test('the same seed gives the same race', () => { const go = () => { const r = new Race(track(), { laps: 1, level: 2, seed: 8, auto: true }); for (let i = 0; i < 60 * 25; i++) r.advance(1 / 60); return r.order.map((e) => e.team).join() + r.me.car.x.toFixed(6); }; assert.equal(go(), go()); });
test('running wide spoils the lap, warns, then costs time', () => { const T = track(), r = new Race(T, { laps: 5, seed: 1, auto: false, start: 12 }); r.phase = 'live'; const e = r.me, kinds = []; e.lap = 0; for (let k = 0; k < 5; k++) { e.car.place(700 + k * 9, 12, 40); for (let i = 0; i < 30; i++) r.advance(1 / 60); e.car.place(700 + k * 9, 0, 40); for (let i = 0; i < 6; i++) r.advance(1 / 60); kinds.push(...r.news.splice(0).map((n) => n.kind)); } assert.equal(kinds.filter((k) => k === 'limits').length, 3); assert.ok(kinds.includes('penalty')); assert.ok(e.penalty >= 5); assert.equal(e.valid, false); });
test('a stranded rival is put back on the road', () => { const T = track(), r = new Race(T, { laps: 5, seed: 1, auto: true, start: 12 }); r.phase = 'live'; r.clock = 20; const e = r.entries[0]; for (const o of r.entries) o.driver.go = true; e.car.place(2000, 14, 0); e.car.yaw += Math.PI; e.driver.back = 0; for (let i = 0; i < 60 * 12; i++) r.advance(1 / 60); assert.ok(Math.abs(e.car.at.d) < T.half + 3 && e.car.vx > 10, `${e.car.at.d} ${e.car.vx}`); });
test('the engine loops meet themselves and are never silent or clipped', () => { for (const [rpm, load] of [[2200, 1], [5700, 1], [8000, 1], [4500, 0]]) { const d = firing(24000, rpm, load, 12); let p = 0, s = 0, step = 0; for (let i = 0; i < d.length; i++) { p = Math.max(p, Math.abs(d[i])); s += d[i] ** 2; step = Math.max(step, Math.abs(d[i] - d[(i + 1) % d.length])); } const rms = Math.sqrt(s / d.length); assert.ok(p < 0.8 && rms > 0.1, `${rpm} ${p} ${rms}`); assert.ok(Math.abs(d[0] - d[d.length - 1]) <= step); } });
