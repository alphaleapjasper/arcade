// "Continue where you left off": each game notes what you last played, and the Arcade home screen
// offers it back as a Continue card. Stored under arcade.last as { game, label, at }.
import { load, save } from './store.js';

/** Call when a run starts. game: the folder name ('fuse'); label: what to show ('Hard bots · Neon Yard'). */
export function played(game, label) {
  save('last', { game, label: String(label || ''), at: Date.now() });
}

/** The last game played, or null. */
export function lastPlayed() {
  const d = load('last', { game: null });
  return d.game ? d : null;
}
