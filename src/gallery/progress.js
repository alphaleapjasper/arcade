// Progress across the Arcade, read straight from each game's save on this device (no game code
// loads): a one-line "best" for each game's card, and the rows of the Progress sheet.
import { load } from '../shared/store.js';
import { phone } from '../shared/device.js';

const n = (v) => (v | 0).toLocaleString();

/** { best: short line or '', stars: [have, of] or null, rows: [[label, value]...] } for a game id. */
export function progress(id, onPhone = phone) {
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
  if (id === 'racer' && onPhone) {      // a phone plays the earlier version, which keeps its own save
    const d = load('racer', { best: 0, bestDist: 0, runs: 0 });
    return {
      best: d.best ? `Best ${n(d.best)}` : '',
      stars: null,
      rows: [['Best score', d.best ? n(d.best) : '–'], ['Longest run', d.bestDist ? `${n(d.bestDist)} m` : '–'], ['Runs', n(d.runs)]],
    };
  }
  if (id === 'racer') {
    const d = load('racer.gt', { best: {}, races: 0, wins: 0, podiums: 0 }), laps = Object.values(d.best || {}).map((b) => b?.t).filter(Boolean), t = Math.min(...laps);
    const lap = laps.length ? `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}` : '';
    return {
      best: lap ? `Best lap ${lap}` : '',
      stars: null,
      rows: [['Best lap', lap || '–'], ['Races won', `${n(d.wins)} of ${n(d.races)}`], ['Podiums', n(d.podiums)]],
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
  if (id === 'paintball') {
    const d = load('paintball', { matches: 0, wins: 0, kills: 0, captures: 0, bestScore: 0 });
    return {
      best: d.bestScore ? `Best ${n(d.bestScore)}` : (d.wins ? `${n(d.wins)} win${d.wins === 1 ? '' : 's'}` : ''),
      stars: null,
      rows: [['Matches won', `${n(d.wins)} of ${n(d.matches)}`], ['Tags scored', n(d.kills)], ['Flags captured', n(d.captures)]],
    };
  }
  return { best: '', stars: null, rows: [] };
}
