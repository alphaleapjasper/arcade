// How a key that is only ever up or down becomes a hand on a wheel: a tap is a nudge, a hold winds on lock, slower at speed.
// Pure, so the tests can drive the car the way a person on a keyboard does.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const ease = (v, to, rate, dt) => v + clamp(to - v, -rate * dt, rate * dt);

/** @param {number} hold where the hand is, -1..1 @param {number} key -1, 0 or 1 @param {number} v speed, m/s */
export function wind(hold, key, v, dt) {
  const fast = Math.min(1, v / 62), back = key === 0 || Math.sign(key) !== Math.sign(hold);
  return ease(hold, key, back ? 6.2 : 3.3 - 1.75 * fast, dt);
}
/** The share of full lock a hand position asks for: gentle near the middle. */
export const lock = (hold) => Math.sign(hold) * Math.abs(hold) ** 1.55;
