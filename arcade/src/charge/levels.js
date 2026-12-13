// The 100 levels (shared with the Godot build: game/charge/data/levels.json) and each zone's look.
import data from '../../../game/charge/data/levels.json';
import * as CoreNS from '../../../game/cores/src/charge-core.js';

// The rules file is UMD: as a plain script it sets window.ChargeCore, as CommonJS it exports.
export const Core = (typeof window !== 'undefined' && window.ChargeCore) || CoreNS.default || CoreNS;

export const levels = data.levels;
export const zones = data.zones;

export const PALETTES = [
  { name: 'Dusk', key: 'dusk', top: '#140c38', mid: '#3b1a6b', bot: '#6b2a6e', band: '#ff8a5c', tile: '#2a1760' },
  { name: 'Aurora', key: 'aurora', top: '#051428', mid: '#0c3346', bot: '#17555a', band: '#54f2b4', tile: '#0d2e44' },
  { name: 'Deep Sea', key: 'deep_sea', top: '#020d1f', mid: '#052a4a', bot: '#0a4a66', band: '#4fc3ff', tile: '#06294a' },
  { name: 'Ember', key: 'ember', top: '#17060d', mid: '#44121a', bot: '#7a2e1a', band: '#ffb03b', tile: '#3d1018' },
  { name: 'Cosmos', key: 'cosmos', top: '#04030c', mid: '#170d38', bot: '#361557', band: '#d07bff', tile: '#1d1240' },
];

// The card shown the first time something new appears.
export const CARDS = {
  stone: ['Stones', 'Stones soak up charge. Burst gems next to a stone twice to break it.'],
  ice: ['Frozen gems', "Frozen gems can't be tapped and don't fall. A burst next to one thaws it."],
  holes: ['New shapes', 'Boards now come in different shapes. Gems fall straight past the gaps.'],
  spark: ['Sparks', 'Sparks fall with the gems. Burst the gems under them to bring them to the bottom.'],
  stone3: ['Thick stones', 'These dark stones take three bursts to break.'],
  ice2: ['Double ice', 'Thick ice needs two bursts before the gem inside is free.'],
  smog: ['Smog', "Smog creeps into a neighbouring gem after every move that doesn't clear any. Burst next to it to clear it."],
};

// Orb colours: [highlight, base, shade].
export const PIECES = [
  null,
  ['#ffc2cf', '#ff4d6d', '#a3122f'],
  ['#ffe0a8', '#ffa51f', '#b55a00'],
  ['#c4f7d4', '#36d26f', '#11803c'],
  ['#bfe4ff', '#2ea6ff', '#0a5ea8'],
  ['#e2d0ff', '#a368ff', '#5b23b5'],
];

export const count = () => levels.length;
export const getLevel = (n) => levels[Math.min(Math.max(n, 1), levels.length) - 1];
export const zoneOf = (n) => Math.min(Math.max(Math.floor((n - 1) / 20), 0), PALETTES.length - 1);
export const palette = (n) => PALETTES[zoneOf(n)];
