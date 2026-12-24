// Charge's rule tests. Run: node --test charge-core/test/*.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Charge = require('../src/charge-core.js');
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

// ---------- Simulated player ----------
test('the simulated player can win an easy first level', () => {
  const n = Bots.playUnlimited('charge', { colors: 4, goals: { 1: 25 } }, 11, 120);
  assert.ok(Number.isFinite(n), 'the bot never won level 1');
});
