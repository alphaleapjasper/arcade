// Rule tests for the Koi engine. Run: node --test game/koi/test
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Koi = require('../src/sim.js');

// An empty pond with no scripted opening, so each test sets up exactly what it needs.
function empty(seed, extra) {
  return Koi.create(seed || 1, Object.assign({ opening: [], script: [] }, extra || {}));
}
function put(g, tier, x, y) {
  const f = { id: ++g.nextId, tier, r: Koi.radius(g.cfg, tier), x, y, vx: 0, vy: 0, target: 0, mate: 0, mateT: 0, beach: 0, entering: 0, born: 0 };
  g.fish.push(f);
  if (tier > g.maxTier) g.maxTier = tier;
  return f;
}
const count = (g, tier) => g.fish.filter((f) => f.tier === tier).length;

test('two fish of the same kind lured together fuse into the next kind', () => {
  const g = empty(1, { script: [9] });           // the newcomer is a big fish that stays out of the way
  put(g, 3, -12, 30); put(g, 3, 12, 30);
  Koi.tap(g, 0, 30);
  Koi.settle(g);
  assert.strictEqual(count(g, 3), 0);
  assert.strictEqual(count(g, 4), 1);
  assert.strictEqual(g.merges, 1);
  assert.strictEqual(g.score, Koi.tri(4));
});

test('fish of different kinds do not fuse', () => {
  const g = empty(1, { script: [9] });
  put(g, 3, -12, 30); put(g, 4, 12, 30);
  Koi.tap(g, 0, 30);
  Koi.settle(g);
  assert.strictEqual(count(g, 3), 1);
  assert.strictEqual(count(g, 4), 1);
  assert.strictEqual(g.merges, 0);
});

test('a chain in one tap multiplies the score', () => {
  const g = empty(1, { script: [9] });
  put(g, 2, -10, 30); put(g, 2, 10, 30); put(g, 3, 0, 40.5);
  Koi.tap(g, 0, 24);
  Koi.settle(g);
  assert.strictEqual(count(g, 4), 1, 'two 2s make a 3, which joins the 3 waiting nearby and makes a 4');
  assert.strictEqual(g.bestChain, 2);
  assert.strictEqual(g.score, Koi.tri(3) * 1 + Koi.tri(4) * 2);
});

test('the ripple calls only the two nearest fish', () => {
  const g = empty(1, { script: [9] });
  const a = put(g, 3, -12, 30), b = put(g, 5, 12, 30);
  put(g, 4, 0, 62);
  Koi.tap(g, 0, 30);
  const noticed = [];
  while (!g.settled) { Koi.step(g); for (const e of g.events) if (e.type === 'notice') noticed.push(e.id); g.events.length = 0; }
  assert.deepStrictEqual(noticed.sort(), [a.id, b.id].sort());
});

test('resting fish keep their distance, so they never fuse on their own', () => {
  const g = empty(1, { script: [9] });
  const r = Koi.radius(g.cfg, 4);
  const a = put(g, 4, -r - 0.5, 40), b = put(g, 4, r + 0.5, 40);   // side by side, just not touching
  Koi.tap(g, 0, -40);                                     // food far away calls only the newcomer
  Koi.settle(g);
  assert.strictEqual(count(g, 4), 2);
  const gap = Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
  assert.ok(gap > 1, 'they drifted apart instead of fusing (gap ' + gap.toFixed(1) + ')');
});

test('every tap lets exactly one new fish in, and the preview is honest', () => {
  const g = empty(7, { script: [] });
  for (let i = 0; i < 10; i++) {
    const before = g.fish.length + g.merges, next = g.queue[0];
    Koi.tap(g, 0, 50);
    const spawned = g.events.filter((e) => e.type === 'spawn').pop();
    assert.strictEqual(spawned.tier, next);
    Koi.settle(g);
    assert.strictEqual(g.fish.length + g.merges, before + 1);
    assert.strictEqual(g.queue.length, 2);
  }
});

test('bigger kinds enter the stream only after the player has made big enough fish', () => {
  const g = empty(3);
  // Draw the next fish without letting the pond fill up or the fish fuse.
  const draw = () => { Koi.tap(g, 0, 0); g.fish.length = 0; g.pellets.length = 0; return g.queue[1]; };
  const seen = new Set();
  for (let i = 0; i < 300; i++) seen.add(draw());
  assert.deepStrictEqual([...seen].sort(), [1, 2]);
  g.maxTier = 4;
  for (let i = 0; i < 300; i++) seen.add(draw());
  assert.deepStrictEqual([...seen].sort(), [1, 2, 3]);
  g.maxTier = 8;
  for (let i = 0; i < 600; i++) seen.add(draw());
  assert.deepStrictEqual([...seen].sort(), [1, 2, 3, 4, 5]);
});

test('the same seed and the same taps give exactly the same game', () => {
  const play = (seed) => {
    const g = Koi.create(seed);
    const taps = Koi.create(999);            // a second generator, only to pick tap points
    for (let i = 0; i < 60 && !g.over; i++) {
      taps.rng = (taps.rng + 0x6D2B79F5) | 0;
      const x = ((taps.rng >>> 8) % 60) - 30, y = ((taps.rng >>> 16) % 110) - 55;
      Koi.tap(g, x, y);
      Koi.settle(g);
    }
    return JSON.stringify([g.score, g.turn, g.fish.map((f) => [f.tier, f.x, f.y])]);
  };
  assert.strictEqual(play(42), play(42));
  assert.notStrictEqual(play(42), play(43));
});

test('a clone plays on independently of the original', () => {
  const g = Koi.create(5);
  Koi.tap(g, 0, 10); Koi.settle(g);
  const c = Koi.clone(g);
  Koi.tap(c, 0, 10); Koi.settle(c);
  assert.strictEqual(g.turn, 1);
  assert.strictEqual(c.turn, 2);
  assert.notStrictEqual(c.fish.length + c.merges, g.fish.length + g.merges);
});

test('nothing happens while the water is still: waiting never ends or changes the game', () => {
  const g = Koi.create(11);
  Koi.tap(g, 0, 0); Koi.settle(g);
  const snap = JSON.stringify(g.fish);
  for (let i = 0; i < 600; i++) Koi.step(g);
  assert.strictEqual(JSON.stringify(g.fish), snap);
  assert.strictEqual(g.over, false);
});

test('an overcrowded pond ends the game, and only after the grace period', () => {
  const g = empty(1, { script: [] });
  // Fill the pond with big fish of all-different kinds, so nothing can fuse.
  const kinds = [11, 10, 9, 8, 7, 6];
  let n = 0;
  for (let y = -50; y <= 50; y += 25) for (let x = -24; x <= 24; x += 24) put(g, kinds[n++ % kinds.length], x, y);
  let taps = 0;
  while (!g.over && taps < 40) { Koi.tap(g, 0, 0); Koi.settle(g); taps++; }
  assert.strictEqual(g.over, true);
  assert.ok(g.time >= g.cfg.beachLimit, 'never ends before a fish has been stuck for the full limit');
});

test('a healthy pond does not end the game', () => {
  const g = Koi.create(2);
  for (let i = 0; i < 12; i++) { Koi.tap(g, 0, 0); Koi.settle(g); }
  assert.strictEqual(g.over, false);
  assert.ok(g.fish.every((f) => f.beach === 0));
});

test('two top fish fusing leave the pond as a dragon', () => {
  const g = empty(1, { script: [1] });
  put(g, 11, -22, 30); put(g, 11, 22, 30);
  Koi.tap(g, 0, 30);
  Koi.settle(g);
  assert.strictEqual(g.dragons, 1);
  assert.strictEqual(count(g, 11), 0);
  assert.strictEqual(g.score, g.cfg.dragonBonus);
});

test('fish always stay inside the bank', () => {
  const g = Koi.create(9);
  for (let i = 0; i < 80 && !g.over; i++) {
    Koi.tap(g, (i * 37) % 80 - 40, (i * 53) % 140 - 70);
    Koi.settle(g);
    for (const f of g.fish) assert.ok(Koi.sd(g.cfg, f.x, f.y) + f.r < 0.5, 'fish ' + f.tier + ' is out of the water');
  }
});
