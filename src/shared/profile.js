// The player's arcade profile: a generated name (never typed, see server/src/names.js), arcade XP
// and level, online wins, and a random device id. No account and nothing personal; it lives in
// localStorage['arcade.profile'] like every other save.
import { load, save } from './store.js';
import { randomName } from '../../server/src/names.js';
import * as Daily from './daily.js';
import { phone } from './device.js';
import { avatarFor, unlocked, unlocksBetween } from './rewards.js';

const ELSEWHERE = phone ? Daily.NOT_ON_PHONES : [], worded = (c) => (phone && c.lite ? { ...c, text: c.lite } : c);      // today's challenges, as this device plays them
const fresh = { v: 1, id: '', name: '', xp: 0, online: { played: 0, wins: 0 }, games: {}, daily: Daily.fresh() };

export const Profile = {
  data: load('profile', fresh),
  write() { save('profile', this.data); },
  get name() { return this.data.name; },
  /** The profile picture id (src/shared/rewards.js): the saved pick if this level has it, else the default. */
  avatar() { return avatarFor(this.data.avatar, this.level()); },
  setAvatar(id) { if (!unlocked(id, this.level())) return false; this.data.avatar = id; this.write(); return true; },
  reroll() { this.data.name = randomName(); this.write(); return this.data.name; },
  /** Level from XP: level n needs 50·n·(n+1) XP in total (100, 300, 600...). */
  level() { let n = 0; while (50 * (n + 1) * (n + 2) <= this.data.xp) n++; return n + 1; },
  progress() {
    const n = this.level() - 1, lo = 50 * n * (n + 1), hi = 50 * (n + 1) * (n + 2);
    return (this.data.xp - lo) / (hi - lo);
  },
  /** Where the XP bar stood: { level, progress }. */
  snapshot() { return { level: this.level(), progress: this.progress(), xp: this.data.xp }; },
  /** Today's daily challenges with progress, and the streak. */
  daily(day = Daily.dayKey()) {
    return { list: Daily.today(this.data.daily, day, ELSEWHERE).map(worded), streak: Daily.streakNow(this.data.daily, day) };
  },
  /**
   * Count a finished run: xp for the run itself, and stats for today's challenges (see daily.js).
   * Returns { xp, dailyXp, completed, allDone, streak, before, after, levelUp, unlocks }.
   */
  award(game, xp, stats = {}, day = Daily.dayKey()) {
    const before = this.snapshot();
    const d = this.data;
    const r = Daily.report(d.daily, day, game, stats, ELSEWHERE);
    d.xp += Math.max(0, Math.round(xp)) + r.xp;
    this.write();
    const after = this.snapshot();
    return { xp: Math.max(0, Math.round(xp)), dailyXp: r.xp, completed: r.completed.map(worded), allDone: r.allDone, streak: r.streak, before, after, levelUp: after.level > before.level, unlocks: unlocksBetween(before.level, after.level) };
  },
  /** Count an online match. Returns {xp, levelUp} (and the rest of award()). */
  addOnline(game, won) {
    const d = this.data;
    d.online.played++;
    if (won) d.online.wins++;
    const g = (d.games[game] ??= { played: 0, wins: 0 });
    g.played++;
    if (won) g.wins++;
    return this.award('online', won ? 60 : 25, { matches: 1, wins: won ? 1 : 0 });
  },
};
if (!Profile.data.id) Profile.data.id = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
if (!Profile.data.name) Profile.data.name = randomName();
Profile.write();
