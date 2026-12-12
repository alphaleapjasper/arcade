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
];
