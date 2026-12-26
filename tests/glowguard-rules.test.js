// The rebuilt Glowguard's rules: moves, guard and parry, guardians, waves, the boss, and that the
// fight can be won by playing and not by standing still. No browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA, FOES, GUARDIANS, HERO, LAMP_R, MOVES, PARRY, PLINTHS, STEP, WAVES, Game } from '../src/glowguard/rules.js';
import { bot } from '../src/glowguard/bot.js';

const quiet = (seed = 1) => { const g = new Game({ seed }); g.phase = 'test'; return g; };
const run = (g, seconds, input = {}) => { const seen = []; for (let i = 0; i < Math.round(seconds / STEP); i++) { g.events.length = 0; g.step(typeof input === 'function' ? input(g, i) : input); seen.push(...g.events); } return seen; };
const once = (g, input, seconds, hold = {}) => { g.events.length = 0; g.step({ ...hold, ...input }); const first = [...g.events]; return first.concat(run(g, seconds, hold)); };
const foeAt = (g, type, x, z, state = 'walk') => { const f = g.spawn(type, 0); Object.assign(f, { x, z, state, t: 0, rest: 99, yaw: Math.atan2(g.hero.x - x, g.hero.z - z) }); return f; };

test('the Warden runs, stops, and stays on the court', () => {
  const g = quiet(); run(g, 1, { mx: 1 });
  assert.ok(Math.abs(g.hero.speed - HERO.run) < 0.3, `speed ${g.hero.speed}`);
  run(g, 12, { mx: 1, sprint: true });
  assert.ok(Math.hypot(g.hero.x, g.hero.z) <= ARENA + 0.01);
  run(g, 0.6); assert.ok(g.hero.speed < 0.1);
});

test('nobody walks through the lamp or a plinth', () => {
  const g = quiet(); run(g, 5, { mz: -1 });
  assert.ok(Math.hypot(g.hero.x, g.hero.z) >= LAMP_R + HERO.radius - 0.02);
  for (const [x, z] of PLINTHS) { const p = quiet(); Object.assign(p.hero, { x: x + 3, z }); run(p, 2, { mx: -1 }); assert.ok(Math.hypot(p.hero.x - x, p.hero.z - z) > 1.4); }
});

test('three light blows chain, and each costs stamina', () => {
  const g = quiet(), f = foeAt(g, 'sentinel', 0, 8.6), names = [];
  for (let i = 0; i < 160; i++) { g.events.length = 0; g.step({ light: i % 6 === 0 }); g.events.filter((e) => e.type === 'move').forEach((e) => names.push(e.move)); }
  assert.deepEqual(names.slice(0, 3), ['light1', 'light2', 'light3']);
  assert.ok(f.hp < f.max && g.hero.stamina < HERO.stamina);
});

test('a blow only reaches what is in front', () => {
  const g = quiet(), front = foeAt(g, 'husk', 0, 8.4), back = foeAt(g, 'husk', 0, 4.4);
  g.hero.yaw = 0; once(g, { light: true }, 0.4);
  assert.ok(front.hp < front.max); assert.equal(back.hp, back.max);
});

test('a roll passes through a strike; standing does not', () => {
  const g = quiet(), f = foeAt(g, 'husk', 0, 8);
  once(g, { dodge: true, mx: 1 }, 0.1); assert.equal(g.strike(20, f), 'evaded'); assert.equal(g.hero.hp, HERO.hp);
  const s = quiet(); assert.equal(s.strike(20, foeAt(s, 'husk', 0, 8)), 'hurt'); assert.equal(s.hero.hp, HERO.hp - 20);
});

test('a late guard blocks, a fresh one parries and opens the foe', () => {
  const g = quiet(), f = foeAt(g, 'husk', 0, 8); g.hero.yaw = 0;
  run(g, 0.5, { guard: true }); const st = g.hero.stamina;
  assert.equal(g.strike(11, f), 'blocked'); assert.equal(g.hero.hp, HERO.hp); assert.ok(g.hero.stamina < st);
  const p = quiet(), q = foeAt(p, 'sentinel', 0, 8.4); p.hero.yaw = 0; run(p, PARRY * 0.5, { guard: true });
  assert.equal(p.strike(24, q), 'parried'); assert.equal(q.state, 'reeling');
  const ev = once(p, { light: true }, 0.5); assert.ok(ev.some((e) => e.type === 'move' && e.move === 'riposte'));
  assert.ok(q.max - q.hp > MOVES.riposte.dmg, 'a riposte ignores armour and hits harder');
});

test('a guard does not stop a blow from behind', () => {
  const g = quiet(), f = foeAt(g, 'husk', 0, 3.6); g.hero.yaw = 0; run(g, 0.05, { guard: true });
  assert.equal(g.strike(11, f), 'hurt');
});

test('flame is spent by the blaze and earned by hitting', () => {
  const g = quiet(); g.hero.flame = 10; assert.ok(once(g, { cast: true }, 0.2).some((e) => e.type === 'refuse' && e.why === 'flame'));
  const h = quiet(); h.hero.flame = 60; const a = foeAt(h, 'husk', -1.5, 11), b = foeAt(h, 'husk', 1.5, 11); h.hero.yaw = 0; once(h, { cast: true }, 0.5);
  assert.ok(a.hp < a.max && b.hp < b.max && a.burn > 0 && h.hero.flame < 30);
});

test('a flask heals once and runs out', () => {
  const g = quiet(); g.hero.hp = 30; once(g, { drink: true }, 1.4); assert.equal(g.hero.hp, 30 + HERO.heal); assert.equal(g.hero.flasks, HERO.flasks - 1);
  g.hero.flasks = 0; g.hero.hp = 10; once(g, { drink: true }, 1.4); assert.equal(g.hero.hp, 10);
});

test('guardians are raised beside a plinth, cost embers, and grow twice', () => {
  const g = quiet(); g.embers = 1000; Object.assign(g.hero, { x: PLINTHS[0][0] + 2, z: PLINTHS[0][1] });
  once(g, { raise: 'bell' }, 1.2); assert.equal(g.guardians[0].kind, 'bell'); assert.equal(g.embers, 1000 - GUARDIANS.bell.cost);
  once(g, { raise: 'bell' }, 1.2); once(g, { raise: 'bell' }, 1.2); assert.equal(g.guardians[0].level, 2);
  const left = g.embers; once(g, { raise: 'bell' }, 1.2); assert.equal(g.embers, left, 'no fourth level');
  Object.assign(g.hero, { x: 0, z: 15 }); assert.ok(once(g, { raise: 'drum' }, 0.2).some((e) => e.type === 'refuse' && e.why === 'place'));
});

for (const kind of Object.keys(GUARDIANS)) test(`the ${kind} guardian hurts what comes near`, () => {
  const g = quiet(); g.embers = 999; g.raise(1, kind); Object.assign(g.hero, { x: -18, z: -8 });
  const f = foeAt(g, 'husk', 8, 13); f.rest = 99; run(g, 3.6);
  assert.ok(f.hp < f.max, `${f.hp}`); if (kind === 'urn') assert.ok(f.slow > 0);
});

test('foes left alone reach the lamp and dim it', () => {
  const g = quiet(); Object.assign(g.hero, { x: -20, z: -6 }); g.spawn('husk', 0); run(g, 30); assert.ok(g.lamp.hp < g.lamp.max);
});

test('the boss calls for help at half its strength', () => {
  const g = quiet(), b = foeAt(g, 'bellbearer', 0, 14), n = g.foes.length; g.wound(b, b.max * 0.7, 0, 'beam');
  assert.equal(b.state, 'rage'); assert.ok(g.foes.length >= n + 3); assert.ok(b.hp > 0);
});

test('the same seed and inputs give the same fight', () => {
  const play = () => { const g = new Game({ seed: 9 }); run(g, 60, (_, i) => ({ mx: Math.sign((i % 240) - 120), light: i % 25 === 0, dodge: i % 170 === 0 })); return [g.hero.x, g.hero.z, g.hero.hp, g.kills, g.lamp.hp, g.s]; };
  assert.deepEqual(play(), play());
});

test('waves are well formed and end with the boss', () => {
  for (const w of WAVES) for (const [type, n, gap] of w.groups) assert.ok(FOES[type] && n > 0 && gap > 0);
  assert.ok(WAVES.at(-1).boss);
});

const fight = (seed, input, limit = 900) => { const g = new Game({ seed }); for (let i = 0; i < limit / STEP && !g.over; i++) { g.events.length = 0; g.step(input(g, i)); } return g; };

test('doing nothing loses; mashing without moving loses', () => {
  for (const seed of [1, 2, 3]) { assert.equal(fight(seed, () => ({})).over?.won, false); assert.equal(fight(seed, (_, i) => ({ light: i % 6 === 0 })).over?.won, false); }
});

test('a careful player wins most fights, and a careless one does not', () => {
  const wins = (skill) => [1, 2, 3, 4, 5, 6].filter((s) => fight(s, bot(skill)).over?.won).length;
  const good = wins(0.95), poor = wins(0);
  assert.ok(good >= 4, `careful won ${good} of 6`); assert.ok(poor < good, `careless won ${poor}, careful ${good}`);
});
