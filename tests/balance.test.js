// Balance fixes from the exploit sweeps (tools/exploits/). Each test pins one change; if it fails,
// the old balance problem is back. node --test tests/balance.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { drive } from '../tools/exploits/racer-sim.mjs';
import { playGuard } from '../tools/exploits/guard-sweep.mjs';
import { playRound } from '../tools/exploits/fuse-sweep.mjs';
import { LANES } from '../src/racer/course.js';
import { MAPS } from '../src/guard/rules.js';
import { Round, SPIRAL } from '../src/fuse/rules.js';

test('Skyline Rush: driving just off the middle of the outer lanes no longer multiplies the score', () => {
  // The autopilot's lane choices, but parked 0.9 m in from the outer lane centres, so every
  // middle-lane obstacle passes close. It used to score about 4x the autopilot per km.
  const graze = (w) => { const i = w.autopilot(), l = w.autoLane; return { targetX: l === 1 ? 0 : LANES[l] - Math.sign(LANES[l]) * 0.9, boost: i.boost }; };
  let a = 0, ad = 0, g = 0, gd = 0, near = 0;
  for (const seed of [1, 7, 42, 1234]) {
    const x = drive(seed, 'autopilot', { maxS: 4000 }); a += x.score; ad += x.dist;
    const y = drive(seed, graze, { maxS: 4000 }); g += y.score; gd += y.dist; near += y.near;
  }
  const ratio = (g / gd) / (a / ad);
  assert.ok(ratio < 2.5, `grazing scores ${ratio.toFixed(2)}x the autopilot per km`);
  assert.ok(near >= 60, `close passes still count as near misses for missions (${near})`);
});

test('Glowguard: the auto-player wins every map, Crossfire included', () => {
  for (let m = 0; m < MAPS.length; m++) {
    const r = playGuard('planner', m);
    assert.ok(r.won, `${MAPS[m].id}: lost at wave ${r.wave}`);
  }
  const cf = MAPS.findIndex((m) => m.id === 'crossfire');
  assert.ok(playGuard('plannerEager', cf).won, 'Crossfire: calling quiet waves early still wins');
});

test('Fuse: rounds between bots rarely end in a draw', () => {
  let draws = 0, n = 0;
  for (const level of ['easy', 'normal', 'hard']) {
    for (let i = 0; i < 40; i++) { n++; if (playRound('bot', { seed: 7000 + i, arena: i % 4, level }).winner === -1) draws++; }
  }
  // It was 23 to 35%: the last two were crushed together in the final cell.
  assert.ok(draws / n <= 0.2, `${draws} of ${n} rounds were draws`);
});

test('Fuse: when the walls take the last players, the one taken last wins; a shared blast stays a draw', () => {
  const four = () => [0, 1, 2, 3].map((id) => ({ id }));
  const at = (k) => [SPIRAL[k][0], SPIRAL[k][1]];
  // players 0 and 1 stand on the first two cells to fall; 2 and 3 are out already
  const r = new Round(four(), { seed: 1, arena: 0, suddenAt: 0 });
  for (const [i, k] of [[0, 0], [1, 1]]) { const [x, y] = at(k); r.players[i].x = x; r.players[i].y = y; }
  for (const i of [2, 3]) { r.players[i].alive = false; r.players[i].deathT = -10; r.players[i].killedBy = 0; }
  for (let t = 0; t < 3 && !r.over; t += 1 / 60) r.step([{}, {}, {}, {}]);
  assert.ok(r.over);
  assert.equal(r.winner, 1, 'the player crushed second wins');
  // the same two crushed at once, with equal KOs, is a draw
  const q = new Round(four(), { seed: 1, arena: 0, suddenAt: 0 });
  for (const i of [0, 1]) { const [x, y] = at(0); q.players[i].x = x; q.players[i].y = y; }
  for (const i of [2, 3]) { q.players[i].alive = false; q.players[i].deathT = -10; q.players[i].killedBy = 0; }
  for (let t = 0; t < 3 && !q.over; t += 1 / 60) q.step([{}, {}, {}, {}]);
  assert.equal(q.winner, -1);
});
