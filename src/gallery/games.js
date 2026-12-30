// The games in the hall, in the order you walk past them. Adding one: a folder with its page (and an input in vite.config.js),
// an entry here, a card and a screen picture in public/gallery/, and an exhibit in tools/forge/museum.py.
//   view    its exhibit's photographs (src/gallery/photo.js)
//   face    the class that sets its name in its own lettering (gallery.css)
//   online  the earlier version, which still has online play and is light enough for a phone
//   heavy   wants a laptop, a desktop or a tablet (src/shared/device.js). Measured at phone size, medium quality: 500 to 860 MB of
//           graphics memory and 22 to 44 MB to download, against Pulse's 170 MB and 3 MB
export const GAMES = [
  {
    id: 'racer', title: 'Skyline Rush', kind: 'Racing', view: 'race', face: 'f-race', href: 'racer/circuit.html', online: 'racer/', heavy: true,
    tagline: 'Twelve GT cars, one circuit, and tyres that remember every mistake.',
    about: 'A circuit-racing sim on the Skyline Ring. Tyres, springs, slipstream and gearbox are worked out 400 times a second, for you and for eleven rivals. Race at evening, by day or in the rain, from the cockpit or from outside.',
    controls: 'Arrows or W A S D to drive · touch on an iPad',
    colors: ['#e8551c', '#7fb2ff'],
  },
  {
    id: 'guard', title: 'Glowguard', kind: 'Action defence', view: 'guard', face: 'f-guard', href: 'guard/garden.html', online: 'guard/', heavy: true,
    tagline: 'Raise stone lanterns, draw your blade and keep the grove lit.',
    about: 'Creatures of the Gloom come down the forest road, wave after wave. Build five kinds of lantern beside it, then fight among them yourself: strike, parry, dodge. Four groves, from first light to a burning dusk.',
    controls: 'W A S D and mouse · touch on an iPad',
    colors: ['#ffb54d', '#9fd08a'],
  },
  {
    id: 'fuse', title: 'Fuse', kind: 'Battle', view: 'fuse', face: 'f-fuse', href: 'fuse/arena.html', online: 'fuse/', heavy: true,
    tagline: 'Four vinyl toys, one tabletop, and far too many bombs.',
    about: 'Blast your way across a workbench, a patio, a kitchen and a playroom floor. Drop bombs, throw them, set off chains, and use your toy’s own move. After a minute the walls close in. The last toy standing takes the round.',
    controls: 'Arrows and Space · touch on an iPad',
    colors: ['#ff7a2f', '#29e7ff'],
  },
  {
    id: 'pulse', title: 'Pulse', kind: 'Rhythm', view: 'pulse', face: 'f-pulse', href: 'pulse/live.html', online: 'pulse/',
    tagline: 'Your song, your stage, and a crowd that moves on the beat.',
    about: 'Play five original songs at the end of a runway through a stadium. Hit the rings as they reach you, fill the meter and let the Drop go when the song is loudest. Three levels for every song.',
    controls: 'D F J K · or tap the rings',
    colors: ['#ff3df2', '#29e7ff'],
  },
  {
    id: 'paintball', title: 'Chromafront', kind: 'Tactical paintball', view: 'paintball', face: 'f-paintball', href: 'paintball/', online: '', heavy: true,
    tagline: 'Two squads of six fight for three flags in a sunlit foundry.',
    about: 'Battle for three flags in an abandoned foundry, race to 30 tags in Elimination, or practice solo in Free roam. Choose from three paintball markers and lead moving targets as paintballs drop over distance.',
    controls: 'W A S D and mouse · R to reload · Q to throw a paint grenade · touch on an iPad',
    colors: ['#ff621a', '#19d3ff'],
  },
];
