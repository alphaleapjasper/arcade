// Rule tests for Pulse's judge (node --test tests/).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Judge, classify, maxPoints, FEVER_AT } from '../src/pulse/judge.js';

const chart = (n, gap = 0.25) => Array.from({ length: n }, (_, i) => [1 + i * gap, i % 4, 0]);

test('timing windows', () => {
  assert.equal(classify(0.01), 'perfect');
  assert.equal(classify(-0.04), 'perfect');
  assert.equal(classify(0.07), 'great');
  assert.equal(classify(-0.11), 'good');
  assert.equal(classify(0.13), null);
});

test('a perfect run scores exactly 1,000,000 with fever', () => {
  const j = new Judge(chart(120), 'hard');
  for (const n of j.notes) j.press(n.lane, n.t + 0.01);
  j.update(100);
  const r = j.result();
  assert.equal(r.score, 1000000);
  assert.equal(r.allPerfect, true);
  assert.equal(r.maxCombo, 120);
  assert.equal(j.feverCount, 1);
  assert.equal(maxPoints(120), FEVER_AT + (120 - FEVER_AT) * 2);
});

test('holds: head + end, letting go early breaks the end', () => {
  const j = new Judge([[1, 0, 1], [3, 1, 1]], 'normal');
  assert.equal(j.units, 4);
  j.press(0, 1.0); j.update(2.05);                 // held to the end: completes on its own
  assert.equal(j.notes[0].tail, 'perfect');
  j.press(1, 3.02); j.release(1, 3.4);             // let go far too early
  assert.equal(j.notes[1].tail, 'miss');
  assert.equal(j.counts.perfect, 3);
  assert.equal(j.counts.miss, 1);
  assert.equal(j.combo, 0);
});

test('missed notes, early/late, ghost taps and failing', () => {
  const j = new Judge(chart(60, 0.5), 'hard');
  assert.equal(j.press(0, 0.2), null);              // nothing near: no penalty
  j.press(0, 1.07);                                  // great, late
  j.press(1, 1.5 - 0.1);                             // good, early
  assert.equal(j.late, 1); assert.equal(j.early, 1);
  let failed = false;
  j.events.onFail = () => { failed = true; };
  j.update(100);                                     // everything else missed
  assert.equal(j.counts.miss, 58);
  assert.ok(failed && j.result().grade === 'F');
});

test('easy can not fail', () => {
  const j = new Judge(chart(40), 'easy');
  j.update(100);
  assert.equal(j.failed, false);
  assert.equal(j.result().grade, 'D');
});
