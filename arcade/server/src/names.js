// Generated player names ("Neon Fox"). Players pick from these and can reroll, but never type a
// name, so strangers can't put words on each other's screens. Shared by the server and the browser.
export const ADJ = ['Neon', 'Turbo', 'Pixel', 'Cosmic', 'Laser', 'Electric', 'Lucky', 'Swift', 'Sunny', 'Stormy',
  'Rocket', 'Crystal', 'Glitch', 'Velvet', 'Atomic', 'Mighty', 'Sparky', 'Frosty', 'Golden', 'Shadow',
  'Bouncy', 'Mystic', 'Solar', 'Lunar', 'Hyper', 'Zippy', 'Brave', 'Jolly', 'Clever', 'Dizzy'];
export const NOUN = ['Fox', 'Otter', 'Comet', 'Panda', 'Falcon', 'Tiger', 'Koala', 'Dragon', 'Penguin', 'Rabbit',
  'Wolf', 'Gecko', 'Moose', 'Badger', 'Raven', 'Lynx', 'Shark', 'Yak', 'Owl', 'Mantis',
  'Llama', 'Beetle', 'Squid', 'Hornet', 'Bison', 'Ferret', 'Puffin', 'Walrus', 'Cobra', 'Hedgehog'];
export const BOT_NAMES = ['Bolt', 'Ember', 'Fizz', 'Volt'];

export function randomName(rand = Math.random) {
  return ADJ[Math.floor(rand() * ADJ.length)] + ' ' + NOUN[Math.floor(rand() * NOUN.length)];
}

export function isName(s) {
  if (typeof s !== 'string' || s.length > 24) return false;
  const [a, n, ...rest] = s.split(' ');
  return !rest.length && ADJ.includes(a) && NOUN.includes(n);
}

/** A name from a client: kept if it is one of ours, otherwise replaced with a generated one. */
export const cleanName = (s, rand) => (isName(s) ? s : randomName(rand));
