// The games in the gallery. Adding one: a folder with its index.html (and an input in
// vite.config.js), an entry here, and optionally a live mini-scene in portals.js.
export const GAMES = [
  {
    id: 'pulse',
    title: 'Pulse',
    kind: 'Rhythm',
    href: 'pulse/',
    tagline: 'Tap on the beat down a neon highway.',
    about: 'Five original tracks from synthwave to drum & bass, three difficulties each, every note placed on the music. Holds, chords, Fever and a life gauge, with timing judged against the audio clock to the millisecond.',
    controls: 'Tap the lanes · keyboard D F J K',
    colors: ['#ff3df2', '#29e7ff'],
  },
  {
    id: 'charge',
    title: 'Charge',
    kind: 'Puzzle',
    href: 'charge/',
    tagline: 'Set off chain reactions across 100 levels.',
    about: 'Tap an orb to charge it. At four it bursts and charges its neighbours, which can burst in turn. Make Novas and Prisms, break stones, thaw ice, clear smog and bring sparks home across five glowing zones.',
    controls: 'Tap or click an orb',
    colors: ['#ffcf4d', '#ff4d6d'],
  },
  {
    id: 'racer',
    title: 'Skyline Rush',
    kind: 'Racing',
    href: 'racer/',
    tagline: 'Fly a hover-car through a neon city at full speed.',
    about: 'An endless elevated highway that gets faster as you go. Weave past barriers and traffic pods, hit ramps to clear gaps, grab energy cells and boost through anything. Near misses build your multiplier; missions unlock six car skins across five city zones.',
    controls: 'Drag or arrows to steer · tap or Space to boost',
    colors: ['#29e7ff', '#ff3df2'],
  },
  {
    id: 'fuse',
    title: 'Fuse',
    kind: 'Battle',
    href: 'fuse/',
    tagline: 'Bomb your way through a neon arena. Last bot standing wins.',
    about: 'Drop bombs to blast crates and trap three rival bots. Grab power-ups for more bombs, bigger blasts, speed, kicks and shields, and set off chain reactions. After a minute the walls close in. Four arenas, three bot levels, first to three round wins.',
    controls: 'Drag or arrows to move · tap BOMB or Space',
    colors: ['#ff8a3d', '#ff3df2'],
  },
];
