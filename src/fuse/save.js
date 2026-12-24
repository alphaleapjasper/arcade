// Fuse save: match settings, the Fuseling you play as, totals and sound settings (localStorage).
import { load, save } from '../shared/store.js';

const fresh = {
  look: 0,               // which Fuseling you play as
  level: 'normal',       // bot level
  arena: -1,             // arena index, or -1 for a different one each round
  target: 3,             // round wins to take the match
  matches: 0, wins: 0, rounds: 0, kos: 0, streak: 0, bestStreak: 0,
  beat: { easy: 0, normal: 0, hard: 0 },   // matches won per level
  settings: { sound: true, music: true, vibrate: true, lefty: false },
};

export const Save = {
  data: { ...structuredClone(fresh), ...load('fuse', fresh) },
  write() { save('fuse', this.data); },

  /** Count a finished match. Returns {won, streak}. */
  finishMatch({ won, rounds, kos, level }) {
    const d = this.data;
    d.matches++;
    d.rounds += rounds;
    d.kos += kos;
    if (won) { d.wins++; d.streak++; d.beat[level] = (d.beat[level] | 0) + 1; } else d.streak = 0;
    d.bestStreak = Math.max(d.bestStreak, d.streak);
    this.write();
    return { won, streak: d.streak };
  },

  reset() { const s = this.data.settings; this.data = structuredClone(fresh); this.data.settings = s; this.write(); },
};
