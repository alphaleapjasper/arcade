// Glowguard sound: the battle music loop and effects (ElevenLabs), plus a synthesized tick.
import { audio, MusicPlayer } from '../shared/audio.js';

const FILES = ['bolt', 'arc', 'blast', 'beam', 'build', 'pop', 'leak', 'wave', 'win', 'lose'];
const BEAT = 0.624715, FIRST = 10.1048;
// The track measures 96 BPM; loop 40 bars of the body, from the first full groove to the ending.
export const LOOP = { start: FIRST, end: FIRST + 160 * BEAT };

export const music = new MusicPlayer(audio, 1.0);
music.level = 0.42;

export function loadSounds() {
  audio.load('music/guard.mp3').catch((err) => console.warn('music:', err));
  return Promise.all(FILES.map((f) => audio.load(`sfx/${f}.mp3`)));
}

const prefs = { sound: true, music: true, vibrate: true };
export function setPrefs(p) {
  Object.assign(prefs, p);
  audio.setMuted('sfx', !prefs.sound);
  music.setEnabled(prefs.music);
}

// Busy battles fire many towers at once: each sound plays at most every `gap` seconds.
const GAP = { bolt: 0.07, pop: 0.05, arc: 0.09, blast: 0.08, beam: 0.08 };
const lastPlayed = new Map();
export function sfx(name, { volume = 1, rate = 1 } = {}) {
  if (!prefs.sound || !audio.ctx) return;
  const now = audio.ctx.currentTime;
  if (now - (lastPlayed.get(name) ?? -1) < (GAP[name] ?? 0.04)) return;
  lastPlayed.set(name, now);
  audio.play(audio.buffers.get(`sfx/${name}.mp3`), { volume, rate });
}

export function tick(freq = 1200, volume = 0.18) {
  if (!prefs.sound || !audio.ctx) return;
  audio.tick({ freq, volume, decay: 0.07, type: 'triangle' });
}

export function vibrate(ms) {
  if (prefs.vibrate && navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(ms);
}

export function playMusic() { music.play('guard', 'music/guard.mp3', null, LOOP.end, LOOP.start); }
