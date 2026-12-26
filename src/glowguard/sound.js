// The sound of the fight, made on the spot: steel, stone, the bell, wind over the ledge, and a low
// score that gathers as the wave does. One context, started by the first tap.
const N = 2;            // seconds of noise in the shared buffer

export class Sound {
  constructor() { this.on = true; this.heat = 0; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    const c = this.ctx = new C();
    this.master = c.createDynamicsCompressor(); this.master.threshold.value = -16; this.master.ratio.value = 5;
    this.vol = c.createGain(); this.vol.gain.value = this.on ? 0.9 : 0;
    this.master.connect(this.vol).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * N, c.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // a stone hall made of decaying noise
    const ir = c.createBuffer(2, c.sampleRate * 2.6, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const x = ir.getChannelData(ch); for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * (1 - i / x.length) ** 3.2; }
    this.hall = c.createConvolver(); this.hall.buffer = ir; const wet = c.createGain(); wet.gain.value = 0.32; this.hall.connect(wet).connect(this.master);
    this.dry = c.createGain(); this.dry.connect(this.master); this.dry.connect(this.hall);
    this.weather(); this.score();
  }

  setOn(on) { this.on = on; if (this.vol) this.vol.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.05); }
  hush(on) { if (this.ctx) (on ? this.ctx.suspend() : this.ctx.resume()); }

  /** Filtered noise with a moving pitch: whooshes, thuds, dust. */
  air({ f0 = 800, f1 = f0, q = 1, gain = 0.4, dur = 0.2, attack = 0.01, type = 'bandpass', at = 0 }) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.dry); s.start(t, Math.random() * (N - 0.1), dur + 0.05);
  }

  /** Struck metal or wood: a handful of partials that ring and die. */
  ring({ f = 440, parts = [[1, 1, 1]], gain = 0.3, dur = 0.6, at = 0, bend = 0, type = 'sine' }) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + at;
    for (const [mul, amp, len] of parts) {
      const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f * mul * (1 + bend), t); o.frequency.exponentialRampToValueAtTime(f * mul, t + 0.05);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain * amp, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur * len);
      o.connect(g).connect(this.dry); o.start(t); o.stop(t + dur * len + 0.05);
    }
  }

  swing(heavy) { this.air({ f0: heavy ? 380 : 620, f1: heavy ? 1700 : 2600, q: 1.6, gain: heavy ? 0.5 : 0.32, dur: heavy ? 0.34 : 0.22, attack: heavy ? 0.13 : 0.07 }); }
  cut(stone, heavy) { this.air({ f0: 2400, f1: 300, q: 0.7, gain: heavy ? 0.8 : 0.5, dur: 0.13, attack: 0.002 }); this.ring({ f: stone ? 150 : 95, gain: heavy ? 0.9 : 0.55, dur: 0.17, bend: 1.4, parts: [[1, 1, 1], [2.3, 0.3, 0.6]] }); if (stone) this.ring({ f: 1900 + Math.random() * 500, gain: 0.10, dur: 0.35, parts: [[1, 1, 1], [1.52, 0.7, 0.7], [2.41, 0.4, 0.4]] }); }
  clang(bright) { this.ring({ f: bright ? 1240 : 520, gain: bright ? 0.24 : 0.22, dur: bright ? 1.5 : 0.5, parts: [[1, 1, 1], [1.47, 0.7, 0.8], [2.09, 0.6, 0.6], [2.93, 0.4, 0.45], [4.1, 0.25, 0.3]] }); this.air({ f0: 5200, f1: 1800, gain: 0.35, dur: 0.09, attack: 0.001 }); }
  toll(size = 1, at = 0) { this.ring({ f: 74 / size, gain: 0.75, dur: 4.6, at, parts: [[1, 1, 1], [2.0, 0.55, 0.8], [2.4, 0.5, 0.65], [2.99, 0.35, 0.5], [4.1, 0.26, 0.35], [5.4, 0.15, 0.22]] }); }
  boom(gain = 0.9) { this.ring({ f: 44, gain, dur: 0.7, bend: 1.8 }); this.air({ f0: 420, f1: 60, q: 0.4, type: 'lowpass', gain: gain * 0.9, dur: 0.75, attack: 0.004 }); }
  fire(gain = 0.6) { this.air({ f0: 260, f1: 1500, q: 0.5, gain, dur: 0.7, attack: 0.09 }); this.air({ f0: 90, f1: 60, type: 'lowpass', gain, dur: 0.6, attack: 0.02 }); }
  step(fast) { this.air({ f0: 260 + Math.random() * 120, f1: 110, q: 0.8, gain: fast ? 0.13 : 0.075, dur: 0.075, attack: 0.002 }); this.air({ f0: 4200, f1: 2600, gain: 0.014, dur: 0.05, attack: 0.004, at: 0.02 }); }
  roll() { this.air({ f0: 420, f1: 200, q: 0.6, gain: 0.3, dur: 0.42, attack: 0.06 }); }
  spark() { this.air({ f0: 6000, f1: 2200, q: 2, gain: 0.22, dur: 0.12, attack: 0.001 }); this.ring({ f: 180, type: 'sawtooth', gain: 0.08, dur: 0.14 }); }
  growl(deep) { this.ring({ f: deep ? 46 : 86 + Math.random() * 20, type: 'sawtooth', gain: deep ? 0.22 : 0.05, dur: deep ? 1.3 : 0.5, bend: 0.5, parts: [[1, 1, 1], [1.51, 0.6, 0.9], [2.02, 0.4, 0.7]] }); this.air({ f0: 320, f1: 140, q: 3, gain: deep ? 0.3 : 0.08, dur: deep ? 1.1 : 0.4, attack: 0.1 }); }
  warm() { [0, 0.09, 0.2].forEach((at, i) => this.ring({ f: [330, 415, 494][i], gain: 0.12, dur: 1.4, at, parts: [[1, 1, 1], [2, 0.3, 0.5]] })); }
  no() { this.ring({ f: 130, gain: 0.16, dur: 0.16, parts: [[1, 1, 1], [1.06, 1, 1]] }); }

  weather() {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain();
    s.buffer = this.noise; s.loop = true; f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.6; g.gain.value = 0.05;
    l.frequency.value = 0.09; lg.gain.value = 190; l.connect(lg).connect(f.frequency); s.connect(f).connect(g).connect(this.master); s.start(); l.start();
  }

  /** A drone and slow drums. `heat` 0..1 brings the drums in and lifts the drone. */
  score() {
    const c = this.ctx; this.bed = c.createGain(); this.bed.gain.value = 0.0; this.bed.connect(this.master); this.bed.connect(this.hall);
    this.tone = c.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 240; this.tone.connect(this.bed);
    for (const [f, a] of [[55, 0.5], [55.3, 0.5], [82.4, 0.3], [110.2, 0.18]]) { const o = c.createOscillator(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.value = f; g.gain.value = a; o.connect(g).connect(this.tone); o.start(); }
    this.bed.gain.setTargetAtTime(0.10, c.currentTime, 2); this.beat = 0; this.next = c.currentTime + 1;
  }
  update(heat) {
    if (!this.ctx || !this.bed) return; const c = this.ctx; this.heat += (heat - this.heat) * 0.01;
    this.tone.frequency.setTargetAtTime(200 + this.heat * 520, c.currentTime, 0.5); this.bed.gain.setTargetAtTime(0.07 + this.heat * 0.07, c.currentTime, 1);
    while (this.next < c.currentTime + 0.12) {
      const at = Math.max(0, this.next - c.currentTime), b = this.beat++ % 16, h = this.heat, pattern = h > 0.75 ? [1, 0, 0.4, 0.6, 0, 0.5, 0.8, 0, 1, 0, 0.5, 0.3, 0.7, 0, 0.6, 0.6] : [1, 0, 0, 0.4, 0, 0, 0.7, 0, 0.8, 0, 0, 0, 0.5, 0, 0.3, 0];
      const v = pattern[b] * Math.max(0, h - 0.12) * 0.62;
      if (v > 0.02) { this.ring({ f: b % 8 === 0 ? 52 : 74, gain: v, dur: 0.42, bend: 0.9, at }); this.air({ f0: 700, f1: 130, q: 0.5, gain: v * 0.28, dur: 0.1, attack: 0.002, at }); }
      this.next += 0.21;
    }
  }
}
