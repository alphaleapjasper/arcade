// Progress, kept in localStorage in the same shape as the Godot build's save.json.
import { load, save as store } from '../shared/store.js';
import { streakHammer } from './economy.js';

const KEY = 'charge.save';

export function blank() {
  return {
    stars: new Array(100).fill(0),
    boosters: { hammer: 2, surge: 1, prism: 1 },
    streak: 0, chest: 0, daily: '',
    sound: true, haptics: true, music: true,
    seen: {}, played_seconds: 0,
  };
}

export const Save = {
  data: Object.assign(blank(), load(KEY, {})),
  write() { store(KEY, this.data); },
  stars(n) { return this.data.stars[n - 1] | 0; },
  totalStars() { return this.data.stars.reduce((a, s) => a + (s | 0), 0); },
  // The furthest level the player may start: the first one without stars.
  unlocked() {
    const i = this.data.stars.findIndex((s) => !(s | 0));
    return i < 0 ? this.data.stars.length : i + 1;
  },
  booster(name) { return this.data.boosters[name] | 0; },
  addBooster(name, n) { this.data.boosters[name] = this.booster(name) + n; this.write(); },
  useBooster(name) {
    if (this.booster(name) <= 0) return false;
    this.data.boosters[name] = this.booster(name) - 1; this.write(); return true;
  },
  seen(key) { return !!this.data.seen[key]; },
  markSeen(key) { this.data.seen[key] = true; this.write(); },
  /** Count a won level, with `left` moves to spare out of the level's `moves`. Returns {stars, gift, chests}. */
  recordWin(n, left, moves) {
    const d = this.data, frac = left / moves;
    const stars = frac >= 0.3 ? 3 : frac >= 0.12 ? 2 : 1;
    const prev = this.stars(n), gain = Math.max(0, stars - prev);
    d.stars[n - 1] = Math.max(prev, stars);
    d.streak = (d.streak | 0) + 1;
    let gift = '';
    if (streakHammer(d.streak, gain)) {
      d.boosters.hammer = this.booster('hammer') + 1;
      gift = `${d.streak} wins in a row: +1 hammer`;
    }
    d.chest = (d.chest | 0) + gain;
    let chests = 0;
    while (d.chest >= 9) { d.chest -= 9; chests++; }
    for (let c = 0; c < chests; c++) {
      d.boosters.hammer = this.booster('hammer') + 2;
      d.boosters.surge = this.booster('surge') + 1;
      d.boosters.prism = this.booster('prism') + 1;
    }
    this.write();
    return { stars, gift, chests };
  },
  /** A lost or abandoned level ends the win streak. */
  recordLoss() { this.data.streak = 0; this.write(); },
  reset() { this.data = blank(); this.write(); },
};
while (Save.data.stars.length < 100) Save.data.stars.push(0);

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
