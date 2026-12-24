// Song time, measured as what the player is hearing right now.
//
// AudioContext.getOutputTimestamp() tells us which context time is leaving the speakers at a given
// performance.now() moment, so it already includes the output latency (Bluetooth too, where the
// browser reports it). Input events carry event.timeStamp on the same performance clock, so a tap
// maps to the exact song position the player heard when tapping. Without getOutputTimestamp we
// fall back to currentTime minus the reported latency.

export class SongClock {
  constructor(engine) {
    this.engine = engine;
    this.src = null;
    this.startCtx = 0;
    this.running = false;
    this.inputOffset = 0;     // player's own tap delay (from calibration), seconds
  }

  _heardCtxAt(perfMs) {
    const ctx = this.engine.ctx;
    if (ctx.getOutputTimestamp) {
      const ts = ctx.getOutputTimestamp();
      if (ts.contextTime > 0 && ts.performanceTime > 0) {
        return ts.contextTime + (perfMs - ts.performanceTime) / 1000;
      }
    }
    return ctx.currentTime - this.engine.latency() + (perfMs - performance.now()) / 1000;
  }

  /** Start the song `lead` seconds from now (time 0 = first sample of the song). */
  start(buffer, lead = 1.5, rate = 1) {
    const ctx = this.engine.ctx;
    this.stop();
    this.src = ctx.createBufferSource();
    this.src.buffer = buffer;
    this.src.playbackRate.value = rate;
    this.gain = ctx.createGain();
    this.src.connect(this.gain).connect(this.engine.music);
    this.startCtx = ctx.currentTime + lead;
    this.src.start(this.startCtx);
    this.running = true;
    this._last = -Infinity;
  }

  stop() {
    if (this.src) { try { this.src.stop(); } catch { /* not started */ } this.src.disconnect(); }
    this.src = null;
    this.running = false;
  }

  /** Song position being heard now (monotonic). */
  now() {
    if (!this.running) return 0;
    const t = this._heardCtxAt(performance.now()) - this.startCtx;
    // getOutputTimestamp moves in audio blocks; never let drawn time step backwards
    this._last = Math.max(this._last, t);
    return this._last;
  }

  /** Song position the player heard at an input event's timeStamp, minus their tap delay. */
  at(eventTimeStamp) {
    if (!this.running) return 0;
    return this._heardCtxAt(eventTimeStamp) - this.startCtx - this.inputOffset;
  }

  pause() { return this.engine.ctx.suspend(); }
  resume() { return this.engine.ctx.resume(); }

  fadeOut(seconds = 1.2, slow = false) {
    if (!this.src) return;
    const ctx = this.engine.ctx, t = ctx.currentTime;
    this.gain.gain.setTargetAtTime(0, t, seconds / 3);
    if (slow) this.src.playbackRate.setTargetAtTime(0.35, t, seconds / 2);
  }
}

/** A clock for tests and autoplay demos: no audio, time moves with frames at `rate`x. */
export class SimClock {
  constructor(rate = 1) { this.rate = rate; this.t = 0; this.running = false; this.inputOffset = 0; this.paused = false; }
  start(_buffer, lead = 1.5) { this.t = -lead; this.running = true; }
  stop() { this.running = false; }
  tick(dt) { if (this.running && !this.paused) this.t += dt * this.rate; }
  now() { return this.running ? this.t : 0; }
  at() { return this.now(); }
  pause() { this.paused = true; return Promise.resolve(); }
  resume() { this.paused = false; return Promise.resolve(); }
  fadeOut() {}
}
