// Progress, kept in localStorage in the same shape as the Godot build's save.json.
import { load, save as store } from '../shared/store.js';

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
  reset() { this.data = blank(); this.write(); },
};
while (Save.data.stars.length < 100) Save.data.stars.push(0);

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
