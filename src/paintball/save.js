// Persistent save stats & preferences for Chromafront via src/shared/store.js.
import { load, save } from '../shared/store.js';

const FRESH = {
  matches: 0,
  wins: 0,
  kills: 0,
  headshots: 0,
  captures: 0,
  bestScore: 0,
  bestStreak: 0,
  streak: 0,
  mode: 'conquest',
  diff: 'veteran',
  weapon: 0,
  sens: 1.0,
  aimSens: 1.0,
  fov: 76,
  invertY: false,
  autoExp: true,
};

export function loadSave() {
  return { ...FRESH, ...load('paintball', FRESH) };
}

export function writeSave(d) {
  save('paintball', d);
}

/** Record a finished match into the save (monotonic bests, never decrease). */
export function recordMatch(d, { won, kills, headshots, captures, score }) {
  d.matches = (d.matches | 0) + 1;
  if (won) {
    d.wins = (d.wins | 0) + 1;
    d.streak = (d.streak | 0) + 1;
    d.bestStreak = Math.max(d.bestStreak | 0, d.streak);
  } else {
    d.streak = 0;
  }
  d.kills = (d.kills | 0) + (kills | 0);
  d.headshots = (d.headshots | 0) + (headshots | 0);
  d.captures = (d.captures | 0) + (captures | 0);
  const newBest = score > (d.bestScore | 0);
  d.bestScore = Math.max(d.bestScore | 0, score | 0);
  writeSave(d);
  return { newBest };
}
