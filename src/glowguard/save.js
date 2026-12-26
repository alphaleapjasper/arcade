// Saved beside the old game's stars under the same key, so nothing a player earned is lost.
import { load, save } from '../shared/store.js';

const fresh = { terrace: { played: 0, won: 0, bestWave: 0, bestTime: 0, parries: 0 }, settings: { sound: true, music: true, vibrate: true }, comfort: { calmCamera: false, sense: 1 } };
const old = load('guard', fresh);
export const Save = {
  data: { ...old, terrace: { ...fresh.terrace, ...old.terrace }, settings: { ...fresh.settings, ...old.settings }, comfort: { ...fresh.comfort, ...old.comfort } },
  write() { save('guard', this.data); },
  /** Count a finished fight. Bests never go down. */
  finish({ won, wave, time, parries }) {
    const t = this.data.terrace, faster = won && (!t.bestTime || time < t.bestTime), further = t.played > 0 && wave > t.bestWave;
    this.data = { ...this.data, terrace: { played: t.played + 1, won: t.won + (won ? 1 : 0), bestWave: Math.max(t.bestWave, wave), bestTime: faster ? time : t.bestTime, parries: t.parries + parries } };
    this.write();
    return { faster, further };
  },
};
