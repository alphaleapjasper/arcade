// One Web Audio context for the whole page: decoded buffers, music/SFX buses, one-shot sounds and
// looping music with crossfades. Timing-critical code (Pulse) reads ctx.currentTime directly.

export const OGG_OK = typeof Audio !== 'undefined' && new Audio().canPlayType('audio/ogg; codecs="vorbis"') !== '';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();
    this.loading = new Map();
    this.volumes = { music: 0.8, sfx: 0.9 };
    this.muted = { music: false, sfx: false };
  }

  /** Create or resume the context. Call from a user gesture (tap/click/key) on iOS. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.music = this.ctx.createGain();
      this.sfx = this.ctx.createGain();
      this.music.connect(this.master);
      this.sfx.connect(this.master);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.7;
      this.music.connect(this.analyser);
      this._applyVolumes();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  /** Seconds between scheduling a sound and hearing it. */
  latency() {
    if (!this.ctx) return 0;
    return (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0);
  }

  setVolume(bus, v) { this.volumes[bus] = v; this._applyVolumes(); }
  setMuted(bus, m) { this.muted[bus] = m; this._applyVolumes(); }
  _applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.music.gain.setTargetAtTime(this.muted.music ? 0 : this.volumes.music, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.muted.sfx ? 0 : this.volumes.sfx, t, 0.02);
  }

  /** Fetch and decode a file. For "x.ogg" with an "x.mp3" twin, pass the base and both extensions. */
  async load(url, alts) {
    if (this.buffers.has(url)) return this.buffers.get(url);
    if (this.loading.has(url)) return this.loading.get(url);
    const p = (async () => {
      let real = url;
      if (alts) real = url + (OGG_OK && alts.includes('ogg') ? '.ogg' : '.' + alts.find((a) => a !== 'ogg'));
      const res = await fetch(real);
      if (!res.ok) throw new Error(`${real}: ${res.status}`);
      const data = await res.arrayBuffer();
      const ctx = this.ctx || new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 1, 44100);
      const buf = await new Promise((ok, fail) => ctx.decodeAudioData(data, ok, fail));
      this.buffers.set(url, buf);
      return buf;
    })();
    this.loading.set(url, p);
    try { return await p; } finally { this.loading.delete(url); }
  }

  /** Play a decoded buffer once. Returns the source node (or null before unlock). */
  play(buf, { volume = 1, rate = 1, when = 0, bus = 'sfx', offset = 0 } = {}) {
    if (!this.ctx || !buf) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g).connect(bus === 'music' ? this.music : this.sfx);
    src.start(when || 0, offset);
    return src;
  }

  /** A short synthesized tick, scheduled at an exact time: no file, no decode delay. */
  tick({ when = 0, freq = 1800, volume = 0.35, decay = 0.04, type = 'sine' } = {}) {
    if (!this.ctx) return;
    const t = when || this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.5, t + decay);
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + decay + 0.01);
  }

  /** Spectrum (0-1 per bin) of the music bus, for visuals. */
  spectrum(out) {
    if (!this.analyser) return out.fill(0);
    if (!this._bins) this._bins = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(this._bins);
    for (let i = 0; i < out.length; i++) out[i] = this._bins[Math.min(this._bins.length - 1, i)] / 255;
    return out;
  }
}

/**
 * Looping background music with crossfades and ducking (used by Charge and the gallery).
 * loopEnd is the loop's true length, so mp3 padding at the end doesn't leave a gap.
 */
export class MusicPlayer {
  constructor(engine, fade = 1.2) {
    this.engine = engine;
    this.fade = fade;
    this.current = null;   // {name, src, gain}
    this.level = 0.55;
    this.enabled = true;
  }

  async play(name, url, alts, loopLength, loopStart = 0) {
    if (this.current && this.current.name === name) return;
    const want = name;
    this._want = want;
    let buf;
    try { buf = await this.engine.load(url, alts); } catch { return; }
    if (this._want !== want || !this.engine.ctx) return;
    this.stop();
    const ctx = this.engine.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    if (loopLength && loopLength < buf.duration) { src.loopStart = loopStart; src.loopEnd = loopLength; }
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    src.connect(gain).connect(this.engine.music);
    src.start();
    gain.gain.setTargetAtTime(this.enabled ? this.level : 0, ctx.currentTime, this.fade / 3);
    this.current = { name, src, gain };
  }

  stop() {
    if (!this.current || !this.engine.ctx) return;
    const { src, gain } = this.current;
    const t = this.engine.ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setTargetAtTime(0, t, this.fade / 4);
    src.stop(t + this.fade + 0.2);
    this.current = null;
  }

  duck(seconds, to = 0.15) {
    if (!this.current || !this.engine.ctx) return;
    const g = this.current.gain.gain, t = this.engine.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(this.enabled ? this.level * to : 0, t, 0.08);
    g.setTargetAtTime(this.enabled ? this.level : 0, t + seconds, 0.5);
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.current && this.engine.ctx) this.current.gain.gain.setTargetAtTime(on ? this.level : 0, this.engine.ctx.currentTime, 0.2);
  }
}

export const audio = new AudioEngine();
