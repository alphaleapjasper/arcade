// The Fuselings as designed (../fuse/look.js), without its canvas textures and models, and what we call the four places.
export const FUSELINGS = [
  { id: 'blip', name: 'Blip', line: 'Eager. First in, waving.', color: '#0fa6e8', glow: '#7ff0ff', top: 'ball', face: 'open' }, { id: 'ember', name: 'Ember', line: 'Hot-headed. Never backs off.', color: '#f4610c', glow: '#ffc24d', top: 'burner', face: 'angry' },
  { id: 'moss', name: 'Moss', line: 'Calm. Lets you make the mistake.', color: '#23b838', glow: '#8dffa0', top: 'leaf', face: 'calm' }, { id: 'pip', name: 'Pip', line: 'Sneaky. Gone before it goes off.', color: '#ee3fae', glow: '#ff9ce6', top: 'spring', face: 'wink' },
];
export const ITEMS = { bomb: { color: '#ff3df2', label: 'One more bomb' }, fire: { color: '#ff8a3d', label: 'Bigger blast' }, speed: { color: '#29e7ff', label: 'Faster' }, kick: { color: '#ffd23d', label: 'Kick bombs' }, shield: { color: '#3dffb8', label: 'Shield' } };
/** What each arena of ../fuse/rules.js is called here (rooms.js has what stands in it). */
export const PLACES = { plaza: 'The Workbench', gardens: 'The Patio', foundry: 'The Kitchen', orbit: 'The Playroom' };
