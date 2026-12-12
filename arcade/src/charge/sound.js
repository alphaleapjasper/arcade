// Sound effects and zone music, the same names, levels and behaviour as the Godot build
// (scripts/autoload/sfx.gd and music.gd). Files come from public/charge/{sfx,music}.
import { audio, MusicPlayer } from '../shared/audio.js';
import { Save } from './save.js';

const PENTATONIC = [0, 2, 4, 7, 9];
const VOLUME_DB = { pop: -4, charge: -8, click: -10, smog_spread: -6, win: -3, lose: -5 };
const DUCK = { win: 3.0, lose: 2.5, chest: 2.0 };
const TRACKS = ['map', 'dusk', 'aurora', 'deep_sea', 'ember', 'cosmos'];

let manifest = { sfx: {}, music: {} };
export const music = new MusicPlayer(audio, 1.2);
music.level = Math.pow(10, -9 / 20) * 1.1;

export async function loadSounds() {
  manifest = await (await fetch('manifest.json')).json();
  // Decode in the background; a sound that isn't ready yet is simply skipped.
  for (const name of Object.keys(manifest.sfx)) audio.load('sfx/' + name, ['ogg', 'mp3']).catch(() => {});
}

// The gallery's live preview runs a real board: it must stay quiet and never vibrate.
let silent = false;
export function setSilent(on) { silent = on; }

export const Sfx = {
  play(name, pitch = 1, volumeDb = 0) {
    if (silent || !Save.data.sound || !audio.ctx) return;
    const buf = audio.buffers.get('sfx/' + name);
    if (!buf) return;
    if (DUCK[name]) music.duck(DUCK[name]);
    const db = (VOLUME_DB[name] || 0) + volumeDb;
    audio.play(buf, { rate: Math.min(4, Math.max(0.25, pitch)), volume: Math.pow(10, db / 20) });
  },
  // A pop whose note climbs a five-note scale with each link of a chain.
  pop(step) {
    const s = Math.min(step, 14);
    const semis = PENTATONIC[s % 5] + 12 * Math.floor(s / 5);
    this.play('pop', Math.pow(2, semis / 12) * 0.9);
  },
};

export const Music = {
  want: '',
  play(name) {
    this.want = name;
    if (!audio.ctx) return;
    music.setEnabled(!!Save.data.music);
    music.play(name, 'music/' + name, ['ogg', 'mp3'], manifest.music[name]);
  },
  forMap() { this.play('map'); },
  forZone(z) { this.play(TRACKS[Math.min(Math.max(z, 0), TRACKS.length - 2) + 1]); },
  setEnabled(on) {
    Save.data.music = on; Save.write();
    music.setEnabled(on);
    if (on && this.want) this.play(this.want);
  },
  // After the first user gesture: start whatever should be playing.
  resume() { if (this.want) this.play(this.want); },
};

// Vibration where the browser has it (Android); a no-op elsewhere.
const canBuzz = typeof navigator !== 'undefined' && 'vibrate' in navigator;
const buzz = (p) => { if (canBuzz && !silent && Save.data.haptics) try { navigator.vibrate(p); } catch { /* ignore */ } };
export const Haptics = {
  tap: () => buzz(10),
  burst: (step) => buzz(14 + Math.min(step, 8) * 4),
  thud: () => buzz(40),
  heavy: () => buzz(70),
  success: () => buzz([25, 95, 25, 95, 25]),
};
