// Key presses in the rebuilt Glowguard reach the game exactly once, whatever the screen's frame rate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Pace } from '../src/glowguard/pace.js';
import { Game, STEP } from '../src/glowguard/rules.js';

for (const hz of [30, 60, 75, 120, 144, 240]) test(`every press lands once at ${hz} Hz`, () => {
  for (let at = 0; at < 24; at++) {
    const pace = new Pace(STEP); let got = 0, ticks = 0;
    for (let i = 0; i < 48; i++) pace.run(1 / hz, { mx: 1, dodge: i === at }, (input) => { ticks++; if (input.dodge) got++; assert.equal(input.mx, 1); });
    assert.equal(got, 1, `pressed in frame ${at}, seen ${got} times`);
    assert.ok(Math.abs(ticks - 48 / hz / STEP) <= 1);
  }
});

test('a press during hit-stop is kept for the next tick', () => {
  const pace = new Pace(STEP), seen = []; pace.run(0.0005, { light: true }, (i) => seen.push(i.light)); assert.deepEqual(seen, []);
  pace.run(0.0005, {}, (i) => seen.push(i.light)); pace.run(STEP, {}, (i) => seen.push(i.light)); assert.deepEqual(seen, [true]);
});

test('a guardian choice survives, and a new game forgets old presses', () => {
  const pace = new Pace(STEP), seen = []; pace.run(0.001, { raise: 'bell' }, () => {}); pace.run(STEP, { raise: null }, (i) => seen.push(i.raise)); assert.deepEqual(seen, ['bell']);
  pace.run(0.001, { dodge: true }, () => {}); pace.clear(); pace.run(STEP * 1.5, {}, (i) => seen.push(i.dodge)); assert.equal(seen.at(-1), false);
});

test('at 144 Hz the Warden rolls every time roll is pressed', () => {
  for (let at = 0; at < 12; at++) { const g = new Game({ seed: 1 }), pace = new Pace(STEP); let rolled = false; for (let i = 0; i < 40; i++) pace.run(1 / 144, { dodge: i === at }, (input) => { g.step(input); rolled ||= g.hero.move === 'dodge'; }); assert.ok(rolled, `press in frame ${at} was lost`); }
});
