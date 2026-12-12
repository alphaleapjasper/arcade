// Skyline Rush course rules: every moment leaves a lane open, items are sorted, gaps are jumpable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Course, LANES, SIZE, CAR, POD_F, JUMP, TILE, speedAt } from '../src/racer/course.js';

function blockedAt(items, s) {
  const lanes = new Set();
  for (const it of items) {
    if (it.type !== 'barrier' && it.type !== 'pod') continue;
    const S = SIZE[it.type];
    const along = it.type === 'pod' ? (1 - POD_F) * (it.e - s) : it.e - s;
    if (Math.abs(along) >= (S.len + CAR.len) / 2) continue;
    LANES.forEach((x, l) => { if (Math.abs(x - it.x) < S.hw + CAR.hw) lanes.add(l); });
  }
  return lanes;
}

for (const seed of [1, 7, 42, 1234, 99999]) {
  test(`seed ${seed}: always an open lane over 20 km`, () => {
    const c = new Course(seed);
    c.ensure(20000);
    for (let i = 1; i < c.items.length; i++) assert.ok(c.items[i].e >= c.items[i - 1].e, 'sorted');
    for (let s = 0; s < 20000; s += 0.5) {
      const b = blockedAt(c.items, s);
      assert.ok(b.size < 3, `all lanes blocked at ${s}`);
    }
  });

  test(`seed ${seed}: gaps are shorter than a cruise-speed jump and land on road`, () => {
    const c = new Course(seed);
    c.ensure(20000);
    const T = 2 * JUMP.vy / JUMP.g;
    for (const g of c.gaps) {
      assert.equal(g.s0 % TILE, 0); assert.equal(g.s1 % TILE, 0);
      const ramp = c.items.filter((it) => it.type === 'ramp' && it.e < g.s0).pop();
      assert.ok(ramp, 'a ramp before every gap');
      const take = ramp.e + SIZE.ramp.len;
      assert.ok(g.s0 >= take, 'gap starts after take-off');
      assert.ok(take + speedAt(take) * T > g.s1 + 2, 'cruise-speed flight clears the gap');
      const inside = c.items.filter((it) => (it.type === 'barrier' || it.type === 'pod') && it.e > take - 5 && it.e < g.s1 + 25);
      assert.equal(inside.length, 0, 'nothing to hit around a jump');
    }
  });
}

test('speed ramps up and stays bounded', () => {
  assert.equal(speedAt(0), 26);
  assert.ok(speedAt(3000) > 35 && speedAt(3000) < 45);
  assert.ok(speedAt(1e6) <= 56);
});
