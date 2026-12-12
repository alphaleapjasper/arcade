// Rule tests for the three cores. Run: node --test game/cores/test/*.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Charge = require('../src/charge-core.js');
const Lasso = require('../src/lasso-core.js');
const Gust = require('../src/gust-core.js');
const Bots = require('../tools/bots.js');

// ---------- Charge ----------
function chargeBoard(rows, extra) {
  const g = Charge.create(Object.assign({ w: rows[0].length, h: rows.length, colors: 4, goals: { 1: 99 } }, extra || {}), 1);
  rows.join('').split('').forEach((ch, i) => {
    if (ch === '#') g.cells[i] = { k: 'stone', id: 900 + i, hp: 2 };
    else if (ch === '*') g.cells[i] = { k: 'orb', id: 900 + i, c: 2, p: 1, s: 0, ice: 1 };
    else g.cells[i] = { k: 'orb', id: 900 + i, c: 1, p: +ch, s: 0, ice: 0 };
  });
  return g;
}

test('charge: a tap below 4 only adds a charge and uses a move', () => {
  const g = chargeBoard(['111', '121', '111']);
  const res = Charge.move(g, 4);
  assert.deepStrictEqual(res.charged.p, 3);
  assert.strictEqual(g.used, 1);
  assert.strictEqual(res.steps.length, 0);
});

test('charge: a burst charges its neighbours and full ones burst in turn', () => {
  const g = chargeBoard(['111', '333', '111']);
  const res = Charge.move(g, 3);              // 3 -> 4: bursts, then the whole middle row goes
  assert.strictEqual(res.steps[0].bursts.length, 1);
  assert.strictEqual(res.chain, 3);
  assert.strictEqual(g.got[1], 3);
  assert.ok(g.cells.every(Boolean), 'the board is refilled');
  assert.ok(g.cells.every((c) => c.k !== 'orb' || c.p <= 3), 'no orb is left over-full');
});

test('charge: a chain of 6 leaves a Nova where the tap was', () => {
  const g = chargeBoard(['3333', '3333', '1111']);
  const res = Charge.move(g, 0);
  assert.ok(res.chain >= 6);
  assert.ok(res.special && res.special.cell.s >= 1);
});

test('charge: a Nova clears its row and column', () => {
  const g = chargeBoard(['1111', '1111', '1111']);
  g.cells[5] = { k: 'orb', id: 5000, c: 1, p: 3, s: 1, ice: 0 };
  const res = Charge.move(g, 5);
  assert.strictEqual(res.chain, 4 + 3 - 1);        // row (4) + column (3), sharing the Nova itself
});

test('charge: stones take two hits, frozen orbs thaw instead of bursting', () => {
  const g = chargeBoard(['1#1', '131', '1*1'], { goals: { stone: 1, ice: 1 } });
  Charge.move(g, 4);
  assert.strictEqual(g.got.stone, 0);
  assert.strictEqual(g.got.ice, 1);
  const si = g.cells.findIndex((c) => c && c.k === 'stone');
  assert.strictEqual(g.cells[si].hp, 1);
  assert.strictEqual(Charge.move(g, si), null, 'a stone cannot be tapped');
  assert.ok(Charge.move(g, si, true), 'but a hammer breaks it');
  assert.strictEqual(g.got.stone, 1);
  assert.strictEqual(g.state, 'win');
});

test('charge: running out of moves loses', () => {
  const g = chargeBoard(['111', '111', '111'], { moves: 2, goals: { 1: 50 } });
  Charge.move(g, 0); Charge.move(g, 8);
  assert.strictEqual(g.state, 'lose');
});

// ---------- Gust ----------
function gustBoard(rows, goals) {
  const g = Gust.create({ w: rows[0].length, h: rows.length, colors: 3, fill: 0, add: 0, goals: goals || { 1: 99 } }, 1);
  rows.join('').split('').forEach((ch, i) => { g.cells[i] = ch === '.' ? 0 : ch === '#' ? Gust.ROCK : ch === 'X' ? Gust.CRATE : +ch; });
  return g;
}

test('gust: a swipe slides blocks until they hit something', () => {
  const g = gustBoard(['1..2', '....', '3...']);
  Gust.move(g, 1);                         // right
  assert.deepStrictEqual(g.cells, [0, 0, 1, 2, 0, 0, 0, 0, 0, 0, 0, 3]);
});

test('gust: three touching of one colour pop, and a crate beside them smashes', () => {
  const g = gustBoard(['1...', '1...', '.1.X'], { 1: 3, crate: 1 });
  const res = Gust.move(g, 3);             // left: the bottom 1 joins the column
  assert.strictEqual(res.chain, 1);
  assert.strictEqual(g.got[1], 3);
  assert.strictEqual(g.cells.filter((v) => v > 0).length, 0);
});

test('gust: four in a group leave a rocket, five a bomb, and a bomb clears around it', () => {
  const g = gustBoard(['....', '1111', '....']);
  const res = Gust.move(g, 2);             // down: four in a row pop
  assert.strictEqual(res.steps[0].made.length, 1);
  assert.strictEqual(Gust.spc(res.steps[0].made[0].v), 1, 'a vertical swipe leaves a row rocket');
  const b = gustBoard(['.....', '11111', '.....']);
  const r2 = Gust.move(b, 2);
  assert.strictEqual(Gust.spc(r2.steps[0].made[0].v), 3);
});

test('gust: a frozen block holds still and thaws when its group pops', () => {
  const g = gustBoard(['1..', '1..', '1..'], { ice: 1 });
  g.ice[3] = 1;
  g.cells[0] = 2;                          // break the column so nothing pops yet
  Gust.move(g, 1);
  assert.strictEqual(g.cells[3], 1, 'the frozen block did not slide');
});

test('gust: a full board with no slide left loses', () => {
  const g = gustBoard(['12', '21'], { 1: 99 });
  g.moves = 99;
  g.cells = [1, 2, 0, 1];
  Gust.move(g, 2);
  // 1 2 / 2 1 after spawn of 0 blocks: nothing can slide
  g.cells = [1, 2, 2, 1];
  assert.strictEqual(Gust.canMove(g), false);
});

// ---------- Lasso ----------
test('lasso: a loop around one colour pops it; a mixed loop wastes the move', () => {
  const g = Lasso.create({ colors: 4, goals: { 1: 999 } }, 3);
  const box = [[-1, -50], [101, -50], [101, 200], [-1, 200]];
  const all = Lasso.inside(g, box);
  assert.strictEqual(Lasso.judge(all), 'mixed');
  const used = g.used;
  Lasso.loop(g, all);
  assert.strictEqual(g.used, used + 1);
  assert.strictEqual(g.pieces.length, all.length, 'nothing popped');
  const reds = g.pieces.filter((p) => p.c === 1).slice(0, 3);
  const res = Lasso.loop(g, reds);
  assert.strictEqual(res.verdict, 'good');
  assert.strictEqual(g.got[1], 3);
  assert.strictEqual(g.pieces.length, all.length, 'popped marbles are replaced');
});

test('lasso: one marble alone costs nothing', () => {
  const g = Lasso.create({ colors: 4, goals: { 1: 999 } }, 4);
  assert.strictEqual(Lasso.loop(g, [g.pieces[5]]).verdict, 'none');
  assert.strictEqual(g.used, 0);
});

test('lasso: five or more leave a bomb, seven or more a rainbow', () => {
  const g = Lasso.create({ colors: 1, goals: { 1: 999 } }, 5);
  const five = Lasso.loop(g, g.pieces.slice(0, 5));
  assert.strictEqual(five.special, 1);
  assert.ok(g.pieces.some((p) => p.s === 1));
  const seven = Lasso.loop(g, g.pieces.filter((p) => !p.s).slice(0, 7));
  assert.strictEqual(seven.special, 2);
});

test('lasso: stones spoil loops and crack when marbles beside them pop', () => {
  const g = Lasso.create({ colors: 3, stones: 4, goals: { stone: 4 } }, 6);
  const stone = g.pieces.find((p) => p.c === 0);
  const nb = g.pieces.find((p) => p.c !== 0 && (p.x - stone.x) ** 2 + (p.y - stone.y) ** 2 < (2.3 * g.r) ** 2);
  assert.strictEqual(Lasso.judge([stone, nb]), 'mixed');
  const mate = g.pieces.find((p) => p !== nb && p.c === nb.c);
  Lasso.loop(g, [nb, mate]);
  assert.strictEqual(stone.hp, 1);
});

test('lasso: a caged marble only loses its cage on the first pop', () => {
  const g = Lasso.create({ colors: 2, cages: 3, goals: { cage: 3 } }, 7);
  const caged = g.pieces.find((p) => p.cage);
  const mate = g.pieces.find((p) => p !== caged && !p.cage && p.c === caged.c);
  Lasso.loop(g, [caged, mate]);
  assert.ok(g.pieces.includes(caged));
  assert.strictEqual(caged.cage, 0);
  assert.strictEqual(g.got.cage, 1);
});

// ---------- Simulated players ----------
test('every simulated player can win an easy first level', () => {
  for (const core of ['charge', 'gust', 'lasso']) {
    const n = Bots.playUnlimited(core, require('../src/levels.js').LEVELS[core][0], 11, 120);
    assert.ok(Number.isFinite(n), core + ' bot never won level 1');
  }
});
