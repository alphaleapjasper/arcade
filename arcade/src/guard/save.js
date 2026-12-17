// Glowguard save: stars per map (a map unlocks when the one before it is won), totals, settings.
import { load, save } from '../shared/store.js';
import { MAPS } from './rules.js';

const fresh = {
  stars: {},             // map id -> best stars (1-3)
  played: 0, won: 0, kills: 0,
  speed: 1,
  seen: [],              // enemy types the player has met (each gets an intro card once)
  settings: { sound: true, music: true, vibrate: true },
};

export const Save = {
  data: { ...structuredClone(fresh), ...load('guard', fresh) },
  write() { save('guard', this.data); },
  stars(i) { return this.data.stars[MAPS[i].id] | 0; },
  unlocked(i) { return i === 0 || this.stars(i - 1) > 0; },
  totalStars() { return MAPS.reduce((n, m, i) => n + this.stars(i), 0); },

  /** Count a finished game. Returns {best (new best stars), unlockedNext}. */
  finish(i, { won, stars, kills }) {
    const d = this.data;
    d.played++;
    d.kills += kills;
    const before = this.stars(i), wasLocked = i + 1 < MAPS.length && !this.unlocked(i + 1);
    if (won) { d.won++; d.stars[MAPS[i].id] = Math.max(before, stars); }
    this.write();
    return { best: won && stars > before, unlockedNext: wasLocked && this.unlocked(i + 1) };
  },

  reset() { const s = this.data.settings; this.data = structuredClone(fresh); this.data.settings = s; this.write(); },
};
