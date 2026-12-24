// Tests for Charge's later mechanics: holes, sparks, thick stones, double ice, smog, and the boosters.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/charge-core.js');

// Build a board from rows. o<n> isn't needed: digits are plain colour-1 orbs with that charge.
// '#' stone (hp from opts), 'x' hole, '*' spark, '~' smog, 'i'/'I' colour-2 orb frozen once/twice.
function board(rows, opts) {
  opts = opts || {};
  const w = rows[0].length, h = rows.length, holes = [];
  rows.join('').split('').forEach((ch, i) => { if (ch === 'x') holes.push(i); });
  const g = C.create(Object.assign({ w, h, colors: 4, goals: { 1: 99 }, holes }, opts), opts.seed || 1);
  rows.join('').split('').forEach((ch, i) => {
    let c;
    if (ch === 'x') c = null;
    else if (ch === '#') c = { k: 'stone', id: 900 + i, hp: opts.hp || 2 };
    else if (ch === '*') c = { k: 'spark', id: 900 + i };
    else if (ch === '~') c = { k: 'smog', id: 900 + i };
    else if (ch === 'i' || ch === 'I') c = { k: 'orb', id: 900 + i, c: 2, p: 1, s: 0, ice: ch === 'i' ? 1 : 2 };
    else c = { k: 'orb', id: 900 + i, c: 1, p: +ch, s: 0, ice: 0 };
    g.cells[i] = c;
  });
  return g;
}

test('holes stay empty, block charge and are skipped by falling orbs', () => {
  const g = board(['111', '1x1', '131', '111']);
  assert.strictEqual(g.cells[4], null);
  C.move(g, 7);                                   // the 3 below the hole bursts
  assert.strictEqual(g.cells[4], null, 'the hole is still a hole');
  assert.ok(g.cells.every((c, i) => i === 4 || c), 'every real cell is filled again');
  assert.ok(C.digest(g).split(' ')[4] === '#');
});

test('a spark falls with the orbs and is collected at the bottom', () => {
  const g = board(['1*1', '111', '131'], { goals: { spark: 1 } });
  C.move(g, 7);                                   // bursts the cell under the spark's column bottom
  // the spark dropped one row; burst the column below it twice more
  let guard = 0;
  while (g.got.spark === 0 && guard++ < 20) {
    const sp = g.cells.findIndex((c) => c && c.k === 'spark');
    const below = sp + g.w;
    if (below >= g.cells.length) break;
    g.cells[below].p = 3;
    C.move(g, below);
  }
  assert.strictEqual(g.got.spark, 1);
  assert.strictEqual(g.state, 'win');
  assert.ok(!g.cells.some((c) => c && c.k === 'spark'));
});

test('a spark cannot be tapped and is not destroyed by bursts', () => {
  const g = board(['111', '3*1', '111']);
  assert.strictEqual(C.move(g, 4), null);
  C.move(g, 3);                                   // burst right beside it
  assert.ok(g.cells.some((c) => c && c.k === 'spark'));
});

test('thick stones take three hits', () => {
  const g = board(['111', '1#1', '111'], { hp: 3, goals: { stone: 1 } });
  g.cells[1].p = 3; C.move(g, 1);
  let s = g.cells.find((c) => c && c.k === 'stone');
  assert.strictEqual(s.hp, 2);
  const si = () => g.cells.findIndex((c) => c && c.k === 'stone');
  for (let k = 0; k < 2; k++) { const i = si() - 1; g.cells[i].p = 3; C.move(g, i); }
  assert.strictEqual(g.got.stone, 1);
});

test('double ice needs two bursts and only then counts', () => {
  const g = board(['131', '1I1', '111'], { goals: { ice: 1 } });
  C.move(g, 1);
  assert.strictEqual(g.cells[4].ice, 1);
  assert.strictEqual(g.got.ice, 0);
  g.cells[3].p = 3; C.move(g, 3);
  assert.strictEqual(g.cells[4].ice, 0);
  assert.strictEqual(g.got.ice, 1);
});

test('frozen orbs and smog do not fall; others fall past them', () => {
  const g = board(['121', '1i1', '111', '131']);
  const frozenId = g.cells[4].id, topId = g.cells[1].id;
  C.move(g, 10);                                  // burst two rows under the frozen orb: the orb above it must drop past it
  assert.strictEqual(g.cells[4].id, frozenId, 'the frozen orb stayed put');
  assert.strictEqual(g.cells[4].ice, 1);
  assert.notStrictEqual(g.cells[1].id, topId, 'the orb above it fell past it');
});

test('smog is cleared by a neighbouring burst', () => {
  const g = board(['111', '3~1', '111'], { goals: { smog: 1 } });
  C.move(g, 3);
  assert.strictEqual(g.got.smog, 1);
  assert.ok(!g.cells.some((c) => c && c.k === 'smog'));
});

test('smog spreads to a neighbouring orb when a move clears none', () => {
  const g = board(['1111', '1111', '1~11'], { goals: { smog: 5 } });
  const res = C.move(g, 3);                       // a plain charge far away
  assert.ok(res.spread, 'it spread');
  assert.strictEqual(g.cells.filter((c) => c && c.k === 'smog').length, 2);
  const res2 = C.move(g, 0, true);                // a hammer uses no move, so no spread
  assert.strictEqual(res2.spread, null);
});

test('surge adds a charge around a cell and can start a chain, without using a move', () => {
  const g = board(['333', '333', '111']);
  const res = C.surge(g, 4);
  assert.ok(res.chain >= 6);
  assert.strictEqual(g.used, 0);
});

test('prism booster turns an orb into a Prism that bursts its colour', () => {
  const g = board(['111', '222'.replace(/2/g, '1'), '111']);
  g.cells[8].c = 2;
  assert.ok(C.prism(g, 0));
  assert.strictEqual(g.cells[0].s, 2);
  const res = C.move(g, 0);
  assert.strictEqual(res.chain, 8, 'every colour-1 orb burst, the colour-2 one stayed');
});

test('the digest is stable for the same seed and taps', () => {
  const play = () => {
    const g = C.create({ colors: 5, stones: 4, ice2: 3, smog: 2, sparks: 3, holes: [0, 6], goals: { spark: 3, smog: 4 } }, 77);
    for (let k = 0; k < 15 && g.state === 'play'; k++) {
      const i = g.cells.findIndex((c, j) => C.tappable(g, j) && c.p === 3);
      C.move(g, i >= 0 ? i : g.cells.findIndex((c, j) => C.tappable(g, j)));
    }
    return C.digest(g);
  };
  assert.strictEqual(play(), play());
});
