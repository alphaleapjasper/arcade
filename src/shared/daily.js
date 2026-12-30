// Daily challenges: three a day, each for a different game (or online play), the same for every
// player on the same date. No DOM and no clock: the day key is passed in, so Node tests can drive it.
// State lives in the profile (localStorage['arcade.profile'].daily), see profile.js.
//
// Games report what a finished run did, e.g. report(d, day, 'racer', { dist: 2350, near: 12 }).
// A challenge sums a stat over the day ('sum') or wants it once in a single run ('max'). `lite` is how it reads on a phone,
// where Skyline Rush is its earlier version: an endless run, with no laps and no podium.

export const POOL = [
  { id: 'pulse-clear', game: 'pulse', stat: 'clears', mode: 'sum', need: 2, text: 'Clear 2 songs in Pulse' },
  { id: 'pulse-a', game: 'pulse', stat: 'gradeA', mode: 'max', need: 1, text: 'Get an A or better in Pulse' },
  { id: 'pulse-combo', game: 'pulse', stat: 'combo', mode: 'max', need: 100, text: 'Hit a 100 combo in Pulse' },
  { id: 'racer-dist', game: 'racer', stat: 'dist', mode: 'max', need: 3200, text: 'Drive a full lap in Skyline Rush', lite: 'Drive 3,200 m in one run in Skyline Rush' },
  { id: 'racer-near', game: 'racer', stat: 'near', mode: 'sum', need: 8, text: 'Overtake 8 cars in Skyline Rush', lite: 'Make 8 near misses in Skyline Rush' },
  { id: 'racer-podium', game: 'racer', stat: 'podium', mode: 'max', need: 1, text: 'Finish on the podium in Skyline Rush' },
  { id: 'fuse-win', game: 'fuse', stat: 'wins', mode: 'sum', need: 1, text: 'Win a Fuse match' },
  { id: 'fuse-ko', game: 'fuse', stat: 'kos', mode: 'sum', need: 5, text: 'Knock out 5 rivals in Fuse' },
  { id: 'fuse-play', game: 'fuse', stat: 'matches', mode: 'sum', need: 2, text: 'Play 2 Fuse matches' },
  { id: 'guard-waves', game: 'guard', stat: 'waves', mode: 'sum', need: 8, text: 'Clear 8 waves in Glowguard' },
  { id: 'guard-win', game: 'guard', stat: 'wins', mode: 'sum', need: 1, text: 'Win a Glowguard map' },
  { id: 'guard-kills', game: 'guard', stat: 'kills', mode: 'sum', need: 150, text: 'Stop 150 enemies in Glowguard' },
  { id: 'paintball-win', game: 'paintball', stat: 'wins', mode: 'sum', need: 1, text: 'Win a Chromafront match' },
  { id: 'paintball-kills', game: 'paintball', stat: 'kills', mode: 'sum', need: 10, text: 'Tag 10 rivals in Chromafront' },
  { id: 'paintball-cap', game: 'paintball', stat: 'captures', mode: 'sum', need: 3, text: 'Capture 3 flags in Chromafront' },
  { id: 'online-play', game: 'online', stat: 'matches', mode: 'sum', need: 1, text: 'Play an online match in any game' },
  { id: 'online-win', game: 'online', stat: 'wins', mode: 'sum', need: 1, text: 'Win an online match in any game' },
];

/** What a phone can't finish, by game or by challenge: Chromafront doesn't run there, and the earlier Skyline Rush has no podium. */
export const NOT_ON_PHONES = ['paintball', 'racer-podium'];

export const DAILY_XP = 50;
/** Bonus for finishing all three: 50 per day of streak, at most 250. */
export const streakBonus = (streak) => Math.min(250, 50 * streak);

/** 'YYYY-MM-DD' for a Date, in the player's own time zone. */
export function dayKey(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** The day before a day key. */
export function prevDay(day) {
  const [y, m, d] = day.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d - 1, 12));
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The three challenges of a day: three different games, the same for everyone. `without` leaves out what this device can't
 * finish (NOT_ON_PHONES), so nobody's streak hangs on it: for a game, the next one in the day's order steps in; for a single
 * challenge, another one for the same game.
 */
export function picks(day, without = []) {
  let h = 2166136261;
  for (const c of 'arcade-daily:' + day) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const r = rng(h);
  const games = [...new Set(POOL.map((c) => c.game))];
  for (let i = games.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [games[i], games[j]] = [games[j], games[i]]; }
  return games.filter((g) => !without.includes(g)).slice(0, 3).map((g) => {
    const list = POOL.filter((c) => c.game === g), at = Math.floor(r() * list.length);
    return [...list.slice(at), ...list.slice(0, at)].find((c) => !without.includes(c.id));
  });
}

export const fresh = () => ({ day: '', prog: {}, done: [], streak: 0, last: '' });

/** Bring the state to this day (new picks, progress cleared). Keeps the streak record. */
export function roll(d, day) {
  if (d.day !== day) Object.assign(d, { day, prog: {}, done: [] });
  return d;
}

/** The streak as it stands today: alive if the last full day was today or yesterday. */
export function streakNow(d, day) {
  return d.last === day || d.last === prevDay(day) ? d.streak : 0;
}

/** Today's challenges with progress: [{...challenge, have, done}]. */
export function today(d, day, without) {
  roll(d, day);
  return picks(day, without).map((c) => ({ ...c, have: Math.min(c.need, d.prog[c.id] || 0), done: d.done.includes(c.id) }));
}

/**
 * Count a run. stats: { stat: value }. Returns { xp, completed: [challenge], allDone, streak }.
 * Online runs also count for the 'online' challenges: pass online: { matches: 1, wins }.
 */
export function report(d, day, game, stats = {}, without = []) {
  roll(d, day);
  const out = { xp: 0, completed: [], allDone: false, streak: streakNow(d, day) };
  const list = picks(day, without);
  for (const c of list) {
    if (c.game !== game || d.done.includes(c.id)) continue;
    const v = +stats[c.stat] || 0;
    if (v <= 0) continue;
    d.prog[c.id] = c.mode === 'max' ? Math.max(d.prog[c.id] || 0, v) : (d.prog[c.id] || 0) + v;
    if (d.prog[c.id] >= c.need) { d.done.push(c.id); out.completed.push(c); out.xp += DAILY_XP; }
  }
  if (out.completed.length && list.every((c) => d.done.includes(c.id))) {
    d.streak = d.last === prevDay(day) ? d.streak + 1 : d.last === day ? d.streak : 1;
    d.last = day;
    out.allDone = true;
    out.streak = d.streak;
    out.xp += streakBonus(d.streak);
  }
  return out;
}
