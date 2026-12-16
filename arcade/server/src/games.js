// What each game needs from the server. Shared by the server and the browser (src/shared/online.js).
//   min/max  players in a quick match     wait  ms to hold a match open for more players once `min` are in
//   mode     'lockstep': the server stamps every input with a tick and all clients run the same
//            simulation (Fuse, Glowguard). 'feed': everyone plays their own copy from the same seed
//            and the server relays progress (Skyline Rush, Pulse, Charge).
//   bots     empty seats are filled with bots (every client runs the same seeded bot)
//   looks    how many player colours/characters the game has     target  round wins to take a match
export const GAMES = {
  fuse: { min: 2, max: 4, wait: 6000, mode: 'lockstep', bots: true, looks: 4, target: 3 },
  racer: { min: 2, max: 4, wait: 6000, mode: 'feed', looks: 4, target: 1 },
  pulse: { min: 2, max: 2, wait: 0, mode: 'feed', looks: 2, target: 1 },
  charge: { min: 2, max: 2, wait: 0, mode: 'feed', looks: 2, target: 1 },
  guard: { min: 2, max: 2, wait: 0, mode: 'lockstep', looks: 2, target: 1, coop: true },
};

// Quick emotes: the only thing players can "say" to strangers.
export const EMOTES = ['👍', 'GG', '😮', '🔥', '😂'];

// Room codes: no vowels (no words) and no look-alike characters (0/O, 1/I).
export const CODE_CHARS = 'BCDFGHJKLMNPQRSTVWXZ23456789';
export const CODE_LEN = 5;
export const isCode = (c) => typeof c === 'string' && c.length === CODE_LEN && [...c].every((ch) => CODE_CHARS.includes(ch));

export const TICK_MS = 1000 / 60;     // lockstep simulation step (all lockstep games run at 60 Hz)
