// What you hear: your engine and gearbox, rivals passing, tyres, wind, kerbs, gravel, rain, knocks and the crowd.
import { audio } from '../shared/audio.js';
import { firing } from './engine.js';

const BANDS = [2200, 3300, 4500, 5700, 6900, 8000], clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const looped = (ctx, data, rate) => { const b = ctx.createBuffer(1, data.length, rate); b.copyToChannel(data, 0); const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; return s; };
const noise = (ctx, secs, colour) => { const n = Math.round(ctx.sampleRate * secs), d = new Float32Array(n); let b = 0, c = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (colour === 'brown') { b = (b + 0.02 * w) / 1.02; d[i] = b * 3.5; } else if (colour === 'pink') { b = 0.985 * b + w * 0.12; c = 0.86 * c + w * 0.2; d[i] = (b + c) * 0.7; } else d[i] = w; } const f = Math.min(4000, n >> 2); for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[n - f + i] * (1 - k); } return looped(ctx, d.subarray(0, n - f), ctx.sampleRate); };

export class Sound {
  constructor() { this.on = true; this.up = false; }

  /** Make every loop; needs a tap or key first, as browsers insist. */
  start() {
    const ctx = audio.unlock(); if (this.up) return; this.up = true; this.ctx = ctx; const rate = ctx.sampleRate;
    const g = (v = 0, to = this.out) => { const n = ctx.createGain(); n.gain.value = v; n.connect(to); return n; }, filter = (type, hz, q, to) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q; f.connect(to); return f; };
    const press = ctx.createDynamicsCompressor(); press.threshold.value = -14; press.ratio.value = 4; press.attack.value = 0.004; press.release.value = 0.16; press.connect(audio.sfx); this.out = ctx.createGain(); this.out.gain.value = this.on ? 0.85 : 0; this.out.connect(press);
    // your engine: loops at six speeds, pulling and coasting, faded into one another
    this.tone = filter('lowpass', 9000, 0.4, this.out); this.boom = filter('peaking', 120, 0.9, this.tone); this.boom.gain.value = 5; this.mine = g(0.6, this.boom); this.loops = []; this.data = {};
    for (const load of [1, 0]) for (const rpm of BANDS) { const d = this.data[`${rpm}.${load}`] = firing(rate, rpm, load, 40), s = looped(ctx, d, rate), v = g(0, this.mine); s.connect(v); s.start(0, Math.random() * d.length / rate); this.loops.push({ rpm, load, s, v }); }
    // straight-cut gears sing with road speed
    this.whine = g(0, this.out); const wf = filter('bandpass', 1400, 2.2, this.whine); this.gear = ctx.createOscillator(); this.gear.type = 'sawtooth'; this.gear2 = ctx.createOscillator(); this.gear2.type = 'triangle'; this.gear.connect(wf); this.gear2.connect(wf); this.gear.start(); this.gear2.start(); this.wf = wf;
    const bed = (src, chain) => { const v = g(0, chain ? chain : this.out); src.connect(v); src.start(); return v; };
    this.windF = filter('bandpass', 700, 0.5, this.out); this.wind = bed(noise(ctx, 3, 'pink'), this.windF); this.roadF = filter('lowpass', 240, 0.6, this.out); this.road = bed(noise(ctx, 3, 'brown'), this.roadF);
    this.squealF = filter('bandpass', 950, 9, this.out); this.squealG = filter('bandpass', 1480, 14, this.out); this.squeal = g(0, this.squealF); this.squeal2 = g(0, this.squealG); const sn = noise(ctx, 2, 'white'); sn.connect(this.squeal); sn.connect(this.squeal2); sn.start(); this.scrubF = filter('bandpass', 420, 0.8, this.out); this.scrub = bed(noise(ctx, 2, 'pink'), this.scrubF);
    this.gravelF = filter('highpass', 900, 0.4, this.out); this.gravel = bed(this.crackle(), this.gravelF); this.rumbleO = ctx.createOscillator(); this.rumbleO.type = 'square'; const rf = filter('lowpass', 260, 1.2, this.out); this.rumble = g(0, rf); this.rumbleO.connect(this.rumble); this.rumbleO.start();
    this.rainF = filter('highpass', 1800, 0.3, this.out); this.rain = bed(noise(ctx, 3, 'white'), this.rainF); this.crowdF = filter('bandpass', 620, 0.6, this.out); this.crowd = bed(noise(ctx, 4, 'pink'), this.crowdF);
    // rivals: four voices given to the nearest cars
    this.voices = Array.from({ length: 4 }, () => { const pan = ctx.createStereoPanner(); pan.connect(this.out); const lp = filter('lowpass', 5000, 0.3, pan), v = g(0, lp), s = looped(ctx, this.data['5700.1'], rate); s.connect(v); s.start(0, Math.random()); return { s, v, lp, pan, who: null }; });
  }

  crackle() { const { ctx } = this, n = ctx.sampleRate * 2, d = new Float32Array(n); for (let k = 0; k < 2600; k++) { const i = Math.random() * n | 0, a = (Math.random() ** 3) * 0.9, l = 20 + Math.random() * 120; for (let j = 0; j < l; j++) d[(i + j) % n] += (Math.random() * 2 - 1) * a * Math.exp(-j / l * 4); } return looped(ctx, d, ctx.sampleRate); }

  set(on) { this.on = on; if (this.up) this.out.gain.setTargetAtTime(on ? 0.85 : 0, this.ctx.currentTime, 0.05); }
  hush(k = 0) { if (this.up) this.out.gain.setTargetAtTime(this.on ? 0.85 * k : 0, this.ctx.currentTime, 0.12); }

  /** @param {object} car yours @param {Array<{car, at: {x: number, z: number, d: number}}>} others with places relative to the listener */
  update(car, { inside, wet, others = [], crowd = 0, silent = false }) {
    if (!this.up || this.ctx.state !== 'running') return; const t = this.ctx.currentTime, to = (p, v, k = 0.04) => p.setTargetAtTime(v, t, k), v = Math.abs(car.vx), rpm = Math.max(1200, car.rpm), pull = clamp(car.gas * (1 - car.tc * 0.6), 0, 1), cut = car.shift > 0 ? 0.35 : 1;
    let i = 0; while (i < BANDS.length - 1 && BANDS[i + 1] < rpm) i++; const j = Math.min(BANDS.length - 1, i + 1), f = clamp((rpm - BANDS[i]) / Math.max(1, BANDS[j] - BANDS[i]), 0, 1);
    for (const l of this.loops) { const b = BANDS.indexOf(l.rpm), w = b === i ? Math.cos(f * Math.PI / 2) : b === j ? Math.sin(f * Math.PI / 2) : 0, m = l.load ? Math.sqrt(pull) : Math.sqrt(1 - pull); to(l.v.gain, silent ? 0 : w * m * cut, 0.02); to(l.s.playbackRate, clamp(rpm / l.rpm, 0.45, 1.9), 0.015); }
    to(this.mine.gain, (inside ? 0.62 : 0.72) * (0.55 + 0.45 * rpm / 8500)); to(this.tone.frequency, inside ? 2600 + pull * 3000 : 5200 + pull * 6500);
    const teeth = v / 0.362 / (Math.PI * 2); to(this.gear.frequency, clamp(teeth * 31, 30, 5000)); to(this.gear2.frequency, clamp(teeth * 47, 30, 6000)); to(this.wf.frequency, clamp(teeth * 34, 200, 4500)); to(this.whine.gain, silent ? 0 : (inside ? 0.055 : 0.014) * clamp(v / 30, 0, 1) * (0.5 + 0.5 * pull));
    to(this.wind.gain, clamp(v / 78, 0, 1) ** 2 * (inside ? 0.34 : 0.46)); to(this.windF.frequency, 420 + v * 9); to(this.road.gain, clamp(v / 60, 0, 1) * (inside ? 0.62 : 0.34));
    let slide = 0, kerb = 0, loose = 0; for (const w of car.w) { if (w.kind < 2) slide = Math.max(slide, w.slide * clamp(w.load / 3000, 0, 1.3)); if (w.kind === 1) kerb++; if (w.kind === 2 || w.kind === 3) loose += w.kind === 3 ? 1 : 0.4; }
    const cry = wet ? 0 : clamp((slide - 0.12) * 1.5, 0, 1); to(this.squeal.gain, cry * 0.85, 0.05); to(this.squeal2.gain, cry * cry * 0.5, 0.05); to(this.squealF.frequency, 820 + v * 4 + slide * 160 + Math.sin(t * 23) * 26); to(this.squealG.frequency, 1380 + v * 5 + Math.sin(t * 31) * 40); to(this.scrub.gain, clamp(slide, 0, 1) * 0.55);
    to(this.rumbleO.frequency, clamp(v / 0.34, 12, 190)); to(this.rumble.gain, Math.min(kerb, 2) * 0.13 * clamp(v / 25, 0, 1), 0.015); to(this.gravel.gain, Math.min(loose, 3) * 0.30 * clamp(v / 18, 0, 1)); to(this.rain.gain, wet ? (inside ? 0.055 : 0.03) + clamp(v / 70, 0, 1) * 0.05 : 0, 0.3); to(this.crowd.gain, crowd * 0.20, 0.3);
    if (car.shifted) { const d = car.shifted; car.shifted = 0; this.knock(d > 0 ? 0.16 : 0.12, d > 0 ? 160 : 120, 0.07); }
    // the nearest rivals, panned to where they are, their pitch bent as they pass
    const near = others.filter((o) => o.d < 130).sort((a, b) => a.d - b.d).slice(0, 4);
    this.voices.forEach((c, k) => { const o = near[k]; if (!o || silent) { to(c.v.gain, 0, 0.1); return; } const swap = c.who !== o.car; c.who = o.car; to(c.v.gain, 0.95 / (1 + (o.d / 7.5) ** 1.35) * (0.35 + 0.65 * o.car.gas) * (inside ? 0.72 : 1), swap ? 0.09 : 0.04); to(c.s.playbackRate, clamp(o.car.rpm / 5700 * (340 / (340 + o.closing)), 0.3, 1.8), swap ? 0.05 : 0.02); to(c.pan.pan, clamp(o.side / 9, -0.95, 0.95), 0.05); to(c.lp.frequency, clamp(9000 - o.d * 60, 900, 9000) * (inside ? 0.5 : 1)); });
  }

  /** A short thump. */
  knock(vol, hz = 90, len = 0.14) { if (!this.up || !this.on) return; const { ctx } = this, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(hz * 2.2, t); o.frequency.exponentialRampToValueAtTime(hz, t + len * 0.4); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(g).connect(this.out); o.start(t); o.stop(t + len + 0.02); }

  /** Metal on metal, louder with speed. */
  crash(v) {
    if (!this.up || !this.on) return; const { ctx } = this, t = ctx.currentTime, k = clamp(v / 16, 0.05, 1); this.knock(0.5 * k + 0.1, 62, 0.22 + 0.2 * k);
    const s = ctx.createBufferSource(), n = Math.round(ctx.sampleRate * (0.18 + 0.5 * k)), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); const ring = [312, 587, 941, 1630, 2480].map((h) => [h * (0.9 + Math.random() * 0.2), Math.random() * 6]);
    for (let i = 0; i < n; i++) { const x = i / ctx.sampleRate, e = Math.exp(-x * (9 - 5 * k)); let m = (Math.random() * 2 - 1) * Math.exp(-x * 22) * 1.3 + (Math.random() < 0.004 ? (Math.random() - 0.5) * 1.6 : 0) * e; for (const [h, p] of ring) m += Math.sin(x * h * 6.283 + p) * e * 0.16; d[i] = Math.tanh(m); }
    s.buffer = b; const g = ctx.createGain(); g.gain.value = 0.25 + 0.6 * k; s.connect(g).connect(this.out); s.start(t);
  }

  beep(hz, len = 0.22, vol = 0.22) { if (!this.up || !this.on) return; audio.tick({ freq: hz, volume: vol, decay: len, type: 'square' }); }
}
