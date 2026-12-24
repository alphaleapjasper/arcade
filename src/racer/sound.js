// Skyline Rush sound: the music loop, effects (ElevenLabs), a synthesized engine and countdown.
import { buzz } from '../shared/mobile.js';
import { audio, MusicPlayer } from '../shared/audio.js';

const FILES = ['boost', 'crash', 'pickup', 'whoosh', 'gameover'];
const BEAT = 60 / 143.55, FIRST = 0.441;
// Loop the body of the song on bar lines: from the build (bar 8) to the end of the last theme.
export const LOOP = { start: FIRST + 32 * BEAT, end: FIRST + 256 * BEAT };

export const music = new MusicPlayer(audio, 1.0);
music.level = 0.5;

/** Resolves once the effects are in; the music (3 MB) keeps loading behind the title screen. */
export function loadSounds() {
  audio.load('music/skyline.mp3').catch((err) => console.warn('music:', err));
  return Promise.all(FILES.map((f) => audio.load(`sfx/${f}.mp3`)));
}

const prefs = { sound: true, music: true, vibrate: true };
export function setPrefs(p) {
  Object.assign(prefs, p);
  audio.setMuted('sfx', !prefs.sound);
  music.setEnabled(prefs.music);
  if (!prefs.sound) engine.stop();
}

export function sfx(name, { volume = 1, rate = 1 } = {}) {
  if (!prefs.sound) return;
  audio.play(audio.buffers.get(`sfx/${name}.mp3`), { volume, rate });
}

export function vibrate(ms) {
  if (prefs.vibrate) buzz(ms);
}

export function playMusic() { music.play('skyline', 'music/skyline.mp3', null, LOOP.end, LOOP.start); }

/** Countdown beeps: three short, one long, exactly on time. */
export function countdown(onStep) {
  if (!audio.ctx) { [0, 1, 2, 3].forEach((i) => setTimeout(() => onStep(i), i * 700)); return; }
  const t0 = audio.ctx.currentTime + 0.05;
  for (let i = 0; i < 4; i++) {
    if (prefs.sound) audio.tick({ when: t0 + i * 0.7, freq: i < 3 ? 880 : 1760, volume: 0.32, decay: i < 3 ? 0.12 : 0.45, type: 'square' });
    setTimeout(() => onStep(i), 50 + i * 700);
  }
}

/** One beep of the countdown (i: 0-2 ticks, 3 GO), for online races that start on the server's clock. */
export function beep(i) {
  if (audio.ctx && prefs.sound) audio.tick({ freq: i < 3 ? 880 : 1760, volume: 0.32, decay: i < 3 ? 0.12 : 0.45, type: 'square' });
}

// A hovering engine: two detuned saws and a sub through a low-pass that opens with speed.
export const engine = {
  nodes: null,
  start() {
    if (this.nodes || !audio.ctx || !prefs.sound) return;
    const ctx = audio.ctx;
    const out = ctx.createGain(); out.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 6;
    const a = ctx.createOscillator(); a.type = 'sawtooth';
    const b = ctx.createOscillator(); b.type = 'sawtooth'; b.detune.value = 14;
    const sub = ctx.createOscillator(); sub.type = 'sine';
    const subG = ctx.createGain(); subG.gain.value = 0.6;
    a.connect(lp); b.connect(lp); sub.connect(subG).connect(lp);
    lp.connect(out).connect(audio.sfx);
    [a, b, sub].forEach((o) => o.start());
    this.nodes = { out, lp, a, b, sub };
  },
  set(speed, boost, on) {
    const n = this.nodes;
    if (!n) return;
    const t = audio.ctx.currentTime;
    const f = 42 + speed * 1.15 + (boost ? 18 : 0);
    n.a.frequency.setTargetAtTime(f, t, 0.08);
    n.b.frequency.setTargetAtTime(f * 1.005, t, 0.08);
    n.sub.frequency.setTargetAtTime(f / 2, t, 0.08);
    n.lp.frequency.setTargetAtTime(260 + speed * 18 + (boost ? 900 : 0), t, 0.1);
    n.out.gain.setTargetAtTime(on ? 0.05 + (boost ? 0.03 : 0) : 0, t, 0.15);
  },
  stop() {
    const n = this.nodes;
    if (!n) return;
    const t = audio.ctx.currentTime;
    n.out.gain.setTargetAtTime(0, t, 0.1);
    [n.a, n.b, n.sub].forEach((o) => o.stop(t + 0.5));
    this.nodes = null;
  },
};
