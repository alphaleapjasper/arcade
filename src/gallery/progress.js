// Progress across the Arcade, read straight from each game's save on this device (no game code
// loads): a one-line "best" for each game's card, and the rows of the Progress sheet.
import { load } from '../shared/store.js';

const n = (v) => (v | 0).toLocaleString();

/** { best: short line or '', stars: [have, of] or null, rows: [[label, value]...] } for a game id. */
export function progress(id) {
  if (id === 'pulse') {
    const b = load('pulse.best', {});
    const list = Object.values(b).filter(Boolean);
    const top = list.reduce((m, r) => (r.score > (m?.score ?? -1) ? r : m), null);
    const stars = list.reduce((t, r) => t + (r.stars | 0), 0);
    return {
      best: top ? `Best ${n(top.score)} · ${top.grade}` : '',
      stars: [stars, 45],
      rows: [['Songs cleared', `${list.length} of 15`], ['Best score', top ? n(top.score) : '–'], ['Full combos', String(list.filter((r) => r.fc).length)]],
    };
  }
  if (id === 'charge') {
    const s = load('charge.save', { stars: [] }).stars || [];
    const cleared = s.filter((x) => x | 0).length;
    const stars = s.reduce((t, x) => t + (x | 0), 0);
    return {
      best: cleared ? `Level ${Math.min(100, cleared + 1)} next` : '',
      stars: [stars, 300],
      rows: [['Levels cleared', `${cleared} of 100`], ['Three-star levels', String(s.filter((x) => (x | 0) >= 3).length)]],
    };
  }
  if (id === 'racer') {
    const d = load('racer', { best: 0, bestDist: 0, runs: 0, totalDist: 0 });
    return {
      best: d.best ? `Best ${n(d.best)}` : '',
      stars: null,
      rows: [['Best score', d.best ? n(d.best) : '–'], ['Longest run', d.bestDist ? `${n(d.bestDist)} m` : '–'], ['Runs', n(d.runs)]],
    };
  }
  if (id === 'fuse') {
    const d = load('fuse', { matches: 0, wins: 0, kos: 0, bestStreak: 0 });
    return {
      best: d.wins ? `${n(d.wins)} match${d.wins === 1 ? '' : 'es'} won` : '',
      stars: null,
      rows: [['Matches won', `${n(d.wins)} of ${n(d.matches)}`], ['Knock-outs', n(d.kos)], ['Best win streak', n(d.bestStreak)]],
    };
  }
  if (id === 'guard') {
    const d = load('guard', { stars: {}, won: 0 });
    const stars = Object.values(d.stars || {}).reduce((t, x) => t + (x | 0), 0);
    return {
      best: stars ? `${stars} of 12 stars` : '',
      stars: [stars, 12],
      rows: [['Maps won', `${Object.values(d.stars || {}).filter((x) => x | 0).length} of 4`], ['Games won', n(d.won)]],
    };
  }
  return { best: '', stars: null, rows: [] };
}
