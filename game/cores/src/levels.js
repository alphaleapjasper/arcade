// Ten levels per core. Move limits are filled in by tools/tune.js (moves.json), so each level
// lands near its target win rate for a simulated casual player.
// Goal keys: colour numbers 1-5, or an obstacle: stone, ice, crate, cage.
'use strict';
(function (root) {
  // Share of casual players who should clear each level: easy, a spike at each new obstacle, then relief.
  const TARGETS = [0.95, 0.9, 0.85, 0.7, 0.85, 0.75, 0.6, 0.8, 0.65, 0.5];

  const LEVELS = {
    charge: [
      { colors: 4, goals: { 1: 25 } },
      { colors: 4, goals: { 1: 30, 3: 30 } },
      { colors: 5, goals: { 2: 30 } },
      { colors: 4, stones: 8, goals: { stone: 8 }, card: 'stone' },
      { colors: 4, stones: 5, goals: { stone: 5, 4: 25 } },
      { colors: 5, goals: { 1: 30, 2: 30 } },
      { colors: 5, stones: 10, goals: { stone: 10, 3: 25 } },
      { colors: 4, ice: 10, goals: { ice: 10 }, card: 'ice' },
      { colors: 5, ice: 12, stones: 6, goals: { ice: 12, stone: 6 } },
      { colors: 5, ice: 14, stones: 10, goals: { ice: 14, stone: 10, 5: 30 } },
    ],
    lasso: [
      { colors: 4, goals: { 1: 15 } },
      { colors: 4, goals: { 2: 20, 4: 20 } },
      { colors: 5, goals: { 3: 22 } },
      { colors: 4, stones: 6, goals: { stone: 6 }, card: 'stone' },
      { colors: 4, stones: 5, goals: { stone: 5, 1: 25 } },
      { colors: 5, goals: { 2: 18, 5: 18 } },
      { colors: 5, stones: 8, goals: { stone: 8, 3: 15 } },
      { colors: 4, cages: 8, goals: { cage: 8 }, card: 'cage' },
      { colors: 5, cages: 7, stones: 3, goals: { cage: 7, stone: 3 } },
      { colors: 5, cages: 9, stones: 5, goals: { cage: 9, stone: 5, 4: 12 } },
    ],
    gust: [
      { colors: 4, goals: { 1: 9 } },
      { colors: 4, goals: { 2: 10, 3: 10 } },
      { colors: 4, rocks: 3, goals: { 4: 14 } },
      { colors: 4, crates: 8, goals: { crate: 8 }, card: 'crate' },
      { colors: 4, crates: 6, goals: { crate: 6, 1: 10 } },
      { colors: 4, rocks: 4, goals: { 2: 12, 4: 12 } },
      { colors: 5, crates: 8, goals: { crate: 8, 3: 15 } },
      { colors: 4, ice: 6, goals: { ice: 6 }, card: 'ice' },
      { colors: 4, ice: 7, crates: 5, goals: { ice: 7, crate: 5 } },
      { colors: 5, ice: 7, crates: 6, goals: { ice: 7, crate: 6, 4: 12 } },
    ],
  };

  // The card shown the first time an obstacle appears.
  const CARDS = {
    charge: {
      stone: ['Stones', 'Stones soak up charge. Burst orbs next to a stone twice to break it.'],
      ice: ['Frozen orbs', 'Frozen orbs can\'t be tapped and don\'t fall. A burst next to one thaws it.'],
    },
    lasso: {
      stone: ['Stones', 'A stone spoils any loop. Pop marbles right next to a stone twice to break it.'],
      cage: ['Cages', 'A caged marble still counts for its colour, but the first pop only breaks the cage.'],
    },
    gust: {
      crate: ['Crates', 'Crates don\'t slide. Pop blocks next to a crate to smash it.'],
      ice: ['Frozen blocks', 'Frozen blocks stay put. Pop them as part of a group to thaw them.'],
    },
  };

  const api = { TARGETS, LEVELS, CARDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Levels = api;
})(typeof window !== 'undefined' ? window : globalThis);
