// Fixed game ticks under any screen's frame rate. No DOM.
// A press belongs to the next tick, not to the frame it arrived in: on a fast screen many frames pass
// without a tick, and a press read in one of those must wait rather than be lost.
const ONCE = ['light', 'heavy', 'dodge', 'cast', 'drink', 'raise', 'call'];

export class Pace {
  constructor(step) { this.step = step; this.clear(); }

  /** Forget leftover time and presses (a new game, a pause). */
  clear() { this.left = 0; this.kept = {}; }

  /**
   * @param {number} dt seconds of game time in this frame
   * @param {object} want this frame's intentions; presses in it are true for one frame only
   * @param {(input: object) => void} tick called once per game step; a press reaches exactly one of them
   */
  run(dt, want, tick) {
    for (const k of ONCE) if (want[k]) this.kept[k] = want[k];
    this.left += dt;
    while (this.left >= this.step) {
      this.left -= this.step;
      const input = { ...want };
      for (const k of ONCE) input[k] = this.kept[k] ?? (k === 'raise' ? null : false);
      this.kept = {};
      tick(input);
    }
  }
}
