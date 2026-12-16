// The player's arcade profile: a generated name (never typed, see server/src/names.js), arcade XP
// and level, online wins, and a random device id. No account and nothing personal; it lives in
// localStorage['arcade.profile'] like every other save.
import { load, save } from './store.js';
import { randomName } from '../../server/src/names.js';

const fresh = { v: 1, id: '', name: '', xp: 0, online: { played: 0, wins: 0 }, games: {} };

export const Profile = {
  data: load('profile', fresh),
  write() { save('profile', this.data); },
  get name() { return this.data.name; },
  reroll() { this.data.name = randomName(); this.write(); return this.data.name; },
  /** Level from XP: level n needs 50·n·(n+1) XP in total (100, 300, 600...). */
  level() { let n = 0; while (50 * (n + 1) * (n + 2) <= this.data.xp) n++; return n + 1; },
  progress() {
    const n = this.level() - 1, lo = 50 * n * (n + 1), hi = 50 * (n + 1) * (n + 2);
    return (this.data.xp - lo) / (hi - lo);
  },
  /** Count an online match. Returns {xp, levelUp}. */
  addOnline(game, won) {
    const before = this.level();
    const xp = won ? 60 : 25;
    const d = this.data;
    d.xp += xp;
    d.online.played++;
    if (won) d.online.wins++;
    const g = (d.games[game] ??= { played: 0, wins: 0 });
    g.played++;
    if (won) g.wins++;
    this.write();
    return { xp, levelUp: this.level() > before };
  },
};
if (!Profile.data.id) Profile.data.id = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
if (!Profile.data.name) Profile.data.name = randomName();
Profile.write();
