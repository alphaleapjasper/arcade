// The rebuilt Glowguard's rules: the original game still plays as it did, and the keeper, the Gloom's
// blows, overcharge, shattering and the balance between lanterns and sword work as designed. No browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/guard/rules.js';
import { Planner } from '../src/guard/ai.js';
import { walker } from '../src/glow/bot.js';
import { CELL, HX, HZ, cellX, cellY, mx, mz } from '../src/glow/plan.js';
import { ENEMIES, Garden, KEEPER, MAPS, MOVES, OVERCHARGE, PARRY, STEP, TEMPER, TOWERS } from '../src/glow/rules.js';

const run = (g, s, input = {}) => { const seen = []; for (let i = 0; i < Math.round(s / STEP); i++) seen.push(...g.tick(typeof input === 'function' ? input(g, i) : input)); return seen; };
const foe = (g, type, d = 6) => { g.spawning.push({ type, n: 1, left: 1, gap: 1, t: 0, at: 0, w: 1, k: 0, path: 0 }); g.tick(); const e = g.enemies.at(-1); e.d = d; e.speed = 0; e.off = 0; g.tick(); return e; };
const beside = (g, e, gap = 1) => { const k = g.keeper; k.x = e.wx; k.z = e.wz + TEMPER[e.type].r + KEEPER.radius + gap; k.yaw = Math.PI; return [...g.tick()]; };

test('cells and metres agree', () => { for (const [x, y] of [[0, 0], [15, 9], [7, 4]]) assert.deepEqual([cellX(mx(x)), cellY(mz(y))], [x, y]); assert.equal(HX * 2, 16 * CELL); assert.equal(HZ * 2, 10 * CELL); });

test('without the keeper it is the original game, tick for tick', () => {
  for (const map of [0, 3]) { const a = new Game({ map }), b = new Garden({ map, keeper: false }), pa = new Planner(a, { eager: true }), pb = new Planner(b, { eager: true }); for (let i = 0; i < 60 * 90; i++) { pa.act(); a.step(); pb.act(); b.tick(); } assert.equal(a.hash(), b.hash()); }
});

test('the keeper wakes at the shrine, runs, and cannot walk through towers or out of the garden', () => {
  const g = new Garden({ gold: 9999 }), k = g.keeper; assert.ok(Math.hypot(k.x - mx(g.core[0]), k.z - mz(g.core[1])) < 5);
  run(g, 30, { mx: 1, sprint: true }); assert.ok(g.keeper.x <= HX + 1.51); const w = g.build('pulse', 8, 5); Object.assign(g.keeper, { x: mx(8) - 5, z: mz(5) }); run(g, 3, { mx: 1 }); assert.ok(Math.hypot(g.keeper.x - mx(w.x), g.keeper.z - mz(w.y)) >= 1.7);
});

test('a creature that meets the keeper stops, winds up and strikes; left alone it walks on', () => {
  const g = new Garden(), e = foe(g, 'crawler'); e.speed = 1.5; const first = beside(g, e, 0.5), at = e.d, seen = first.concat(run(g, 1.2));
  assert.ok(seen.some((v) => v.type === 'windup') && seen.some((v) => v.type === 'hurt')); assert.ok(e.d - at < 0.1); assert.ok(g.keeper.hp < KEEPER.hp);
  Object.assign(g.keeper, { x: 0, z: HZ }); run(g, 2.5); assert.ok(e.d > at + 1);
});

test('a creature will not be held for ever: it pushes on toward the light', () => {
  const g = new Garden(), e = foe(g, 'crawler'); e.speed = 1.5; e.hp = e.maxHp = 1e6; const at = e.d; for (let i = 0; i < 60 * 9; i++) { g.keeper.hp = 100; g.keeper.down = 0; Object.assign(g.keeper, { x: e.wx, z: e.wz + 1.6 }); g.tick(); } assert.ok(e.d - at > 3, `moved ${e.d - at}`); assert.ok(e.d - at < 1.5 * 9 * 0.8, 'but it was slowed');
});

test('blows chain and hurt; flyers are out of a sword\'s reach but not out of the blaze\'s', () => {
  const g = new Garden(), e = foe(g, 'titan'); beside(g, e); const names = []; for (let i = 0; i < 150; i++) names.push(...g.tick({ light: i % 6 === 0, face: Math.PI }).filter((v) => v.type === 'move').map((v) => v.move)); assert.deepEqual(names.slice(0, 3), ['light1', 'light2', 'light3']); assert.ok(e.hp < e.maxHp);
  const h = new Garden(), f = foe(h, 'wisp'); beside(h, f); run(h, 0.6, (_, i) => ({ light: i === 0 })); assert.equal(f.hp, f.maxHp); h.keeper.flame = 100; run(h, 0.6, (_, i) => ({ cast: i === 0, face: Math.PI })); assert.ok(f.hp < f.maxHp);
});

test('a roll slips a blow, a fresh guard parries it and earns a riposte', () => {
  const g = new Garden(), e = foe(g, 'brute'); beside(g, e); run(g, 0.1, (_, i) => ({ dodge: i === 0, mx: 1 })); assert.equal(g.hurt(20, e), 'evaded');
  const p = new Garden(), b = foe(p, 'brute'); beside(p, b); p.keeper.yaw = Math.PI; run(p, PARRY / 2, { guard: true, face: Math.PI }); assert.equal(p.hurt(20, b), 'parried'); assert.ok(b.stun > 1); assert.ok(run(p, 0.5, (_, i) => ({ light: i === 0 })).some((v) => v.type === 'move' && v.move === 'riposte'));
});

test('a fallen keeper wakes at the shrine, and the game goes on', () => {
  const g = new Garden(), e = foe(g, 'crawler'); g.keeper.hp = 1; assert.equal(g.hurt(9, e), 'fell'); assert.equal(g.over, false); const seen = run(g, KEEPER.wake + 0.1); assert.ok(seen.some((v) => v.type === 'wake')); assert.equal(g.keeper.hp, KEEPER.hp); assert.equal(g.keeper.falls, 1);
});

test('the blaze overcharges a lantern, which then fires twice as fast', () => {
  const fired = (boost) => { const g = new Garden({ gold: 9999 }), w = g.build('pulse', 5, 6), e = foe(g, 'titan', 12); Object.assign(g.keeper, { x: -HX, z: HZ }); e.hp = e.maxHp = 1e6; if (boost) w.boost = OVERCHARGE; return run(g, 5).filter((v) => v.type === 'fire').length; };
  assert.ok(fired(true) >= fired(false) * 1.8, `${fired(true)} against ${fired(false)}`);
  const g = new Garden({ gold: 9999 }), w = g.build('pulse', 8, 5); Object.assign(g.keeper, { x: mx(8), z: mz(5) + 5, flame: 100 }); run(g, 0.5, (_, i) => ({ cast: i === 0, face: Math.PI })); assert.ok(w.boost > 0);
});

test('frozen Gloom shatter under mortar fire', () => {
  const g = new Garden({ gold: 9999 }), w = g.build('mortar', 5, 6), a = foe(g, 'titan', 6), b = foe(g, 'titan', 9); b.slow = 0.4; b.slowT = 9; const [x, y] = [a.hp, b.hp]; g.damage(a, 60, w); g.damage(b, 60, w); assert.ok(y - b.hp > (x - a.hp) * 1.5); assert.equal(g.shatters, 1);
});

test('every creature in the waves knows how to fight', () => { for (const t of Object.keys(ENEMIES)) assert.ok(TEMPER[t]); for (const M of Object.values(MOVES)) assert.ok(!M.hit || M.hit < M.t); assert.equal(Object.keys(TOWERS).length, 5); });

test('the same play gives the same game', () => { const play = () => { const g = new Garden({ map: 1 }), p = new Planner(g, { eager: true }), w = walker(0.8); for (let i = 0; i < 60 * 120; i++) { p.act(); g.tick(w(g, i)); } return [g.hash(), g.keeper.x, g.keeper.hp, g.keeper.flame]; }; assert.deepEqual(play(), play()); });

/** Play a map out. build: the original auto-player; skill: the keeper's, or null to stand still. */
export const fight = (map, build, skill) => { const g = new Garden({ map }), p = build && new Planner(g, { eager: true }), w = skill == null ? () => ({}) : walker(skill); for (let i = 0; i < 60 * 60 * 25 && !g.over; i++) { if (p) p.act(); else if (g.wave === 0 && i === 60) g.callWave(); g.tick(w(g, i)); } return g; };

test('neither sword nor nothing holds a map alone; lanterns and sword together do', () => {
  assert.equal(fight(0, false, null).won, false); assert.equal(fight(0, false, 0.95).won, false); const both = fight(0, true, 0.9); assert.ok(both.won, `lost on wave ${both.wave}`);
});
