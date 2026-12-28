// The music at each exhibit: a loop from the game, and for Pulse the song itself, so the stage can move to its beat.
import { audio, MusicPlayer } from '../shared/audio.js';
import { LOOP as RACER } from '../racer/sound.js';
import { LOOP as FUSE } from '../fuse/sound.js';
import { LOOP as GUARD } from '../guard/sound.js';

export const SONG = { id: 'neon_drive', bpm: 99.997, theme: ['#ff3df2', '#29e7ff'] };
const LOOPS = { paintball: ['paintball/sfx/hall.mp3', { start: 0, end: 17 }, 0.21], racer: ['racer/music/skyline.mp3', RACER, 0.30], fuse: ['fuse/music/fuse.mp3', FUSE, 0.32], guard: ['guard/music/guard.mp3', GUARD, 0.30] };

export class Tunes {
  constructor() { this.player = new MusicPlayer(audio, 0.9); this.on = null; this.song = null; this.levels = new Float32Array(64); }
  /** Play this game's music, or nothing. */
  play(id) {
    if (id === this.on || !audio.ctx) return; this.on = id; this.quiet();
    if (LOOPS[id]) { const [url, loop, level] = LOOPS[id]; this.player.level = level; this.player.setEnabled(true); this.player.play(id, url, null, loop.end, loop.start); } else this.player.stop();
    if (id === 'pulse') this.stage().catch((err) => console.warn('song:', err));
  }
  async stage() {
    const [chart, buffer] = await Promise.all([fetch(`pulse/charts/${SONG.id}.json`).then((r) => r.json()), audio.load(`pulse/songs/${SONG.id}.mp3`)]); if (this.on !== 'pulse' || this.song) return;
    const bar = chart.period * 4, from = chart.offset + Math.round((chart.duration * 0.34 - chart.offset) / bar) * bar, to = from + bar * 16, { ctx } = audio, src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = buffer; src.loop = true; src.loopStart = from; src.loopEnd = to; gain.gain.value = 0.0001; gain.gain.setTargetAtTime(0.7, ctx.currentTime, 0.3); src.connect(gain).connect(audio.music); src.start(0, from); this.song = { src, gain, at: ctx.currentTime, period: chart.period };
  }
  quiet() { const s = this.song; if (!s) return; const t = audio.ctx.currentTime; s.gain.gain.cancelScheduledValues(t); s.gain.gain.setTargetAtTime(0, t, 0.18); s.src.stop(t + 1); this.song = null; }
  /** Where the beat is: 0 on it, up to 1 just before the next. Without sound, a clock keeps the same time. */
  beat(time) { const p = this.song?.period || 60 / SONG.bpm, t = this.song ? audio.ctx.currentTime - this.song.at - audio.latency() : time; return { phase: ((t / p) % 1 + 1) % 1, count: Math.floor(t / p) }; }
  /** Sixteen bars for the big screen. */
  bars(time, out) { if (this.song) audio.spectrum(this.levels); const { phase, count } = this.beat(time); for (let i = 0; i < 16; i++) { const v = this.song ? this.levels[2 + i * 3] : (0.35 + 0.65 * Math.abs(Math.sin(i * 1.7 + count * 2.3))) * (0.45 + 0.55 * Math.exp(-phase * 3)); out[i] += (Math.min(1, v) - out[i]) * 0.3; } return out; }
}
