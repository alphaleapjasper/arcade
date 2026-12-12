// Fuse sound: the battle music loop and effects (ElevenLabs), plus synthesized countdown, alarm
// and shield blips.
import { audio, MusicPlayer } from '../shared/audio.js';

const FILES = ['boom', 'place', 'pickup', 'ko', 'win', 'crate'];
const BEAT = 60 / 128, FIRST = 0.735;
// Loop from bar 5 (after the drum intro) to the end of the final theme, on bar lines.
export const LOOP = { start: FIRST + 16 * BEAT, end: FIRST + 240 * BEAT };

export const music = new MusicPlayer(audio, 1.0);
music.level = 0.45;

/** Resolves once the effects are in; the music keeps loading behind the title screen. */
export function loadSounds() {
  audio.load('music/fuse.mp3').catch((err) => console.warn('music:', err));
  return Promise.all(FILES.map((f) => audio.load(`sfx/${f}.mp3`)));
}

const prefs = { sound: true, music: true, vibrate: true };
export function setPrefs(p) {
  Object.assign(prefs, p);
  audio.setMuted('sfx', !prefs.sound);
  music.setEnabled(prefs.music);
}

// The same sound many times in one step (a chain of six blasts) plays once, a little louder.
const lastPlayed = new Map();
export function sfx(name, { volume = 1, rate = 1 } = {}) {
  if (!prefs.sound || !audio.ctx) return;
  const now = audio.ctx.currentTime;
  if (now - (lastPlayed.get(name) ?? -1) < 0.05) return;
  lastPlayed.set(name, now);
  audio.play(audio.buffers.get(`sfx/${name}.mp3`), { volume, rate });
}

export function vibrate(ms) {
  if (prefs.vibrate && navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(ms);
}

export function playMusic() { music.play('fuse', 'music/fuse.mp3', null, LOOP.end, LOOP.start); }

/** Countdown blips: three short, one long, exactly on time. */
export function countdown(onStep, gap = 0.62) {
  if (!audio.ctx) { [0, 1, 2, 3].forEach((i) => setTimeout(() => onStep(i), i * gap * 1000)); return; }
  const t0 = audio.ctx.currentTime + 0.05;
  for (let i = 0; i < 4; i++) {
    if (prefs.sound) audio.tick({ when: t0 + i * gap, freq: i < 3 ? 660 : 1320, volume: 0.3, decay: i < 3 ? 0.12 : 0.5, type: 'square' });
    setTimeout(() => onStep(i), 50 + i * gap * 1000);
  }
}

/** Sudden death: a rising two-tone alarm. */
export function alarm() {
  if (!prefs.sound || !audio.ctx) return;
  const t0 = audio.ctx.currentTime + 0.02;
  for (let i = 0; i < 6; i++) audio.tick({ when: t0 + i * 0.16, freq: i % 2 ? 990 : 740, volume: 0.22, decay: 0.14, type: 'sawtooth' });
}

export function blip(freq = 1500, volume = 0.25) {
  if (!prefs.sound || !audio.ctx) return;
  audio.tick({ freq, volume, decay: 0.09, type: 'triangle' });
}
