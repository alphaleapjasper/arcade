// The reward track: what each arcade level unlocks. Data and pure helpers only (no DOM), so the
// tests can check it. For now every reward is a profile picture (public/gallery/avatar/<id>.webp),
// picked in the Today sheet and saved as profile.avatar.
// Levels: level n needs 50·n·(n+1) XP in total (profile.js), so level 5 is 1,000 XP, 10 is 4,500.

export const AVATARS = [
  { id: 'blip', name: 'Blip', level: 1 },
  { id: 'note', name: 'Pulse note', level: 2 },
  { id: 'ruby', name: 'Ruby heart', level: 3 },
  { id: 'hovercar', name: 'Hover car', level: 4 },
  { id: 'ember', name: 'Ember', level: 5 },
  { id: 'mote', name: 'Mote', level: 6 },
  { id: 'moss', name: 'Moss', level: 8 },
  { id: 'wisp', name: 'Wisp', level: 10 },
  { id: 'pip', name: 'Pip', level: 12 },
  { id: 'warden', name: 'Warden', level: 15 },
  { id: 'bomb', name: 'Big bomb', level: 18 },
  { id: 'crown', name: 'Crown', level: 25 },
];

export const DEFAULT_AVATAR = 'blip';

/** Is this picture unlocked at this level? Unknown ids never are. */
export function unlocked(id, level) {
  const a = AVATARS.find((x) => x.id === id);
  return !!a && level >= a.level;
}

/** The picture to show: the saved pick if it is still valid at this level, else the default. */
export function avatarFor(saved, level) {
  return saved && unlocked(saved, level) ? saved : DEFAULT_AVATAR;
}

/** Rewards that a level-up from `from` to `to` unlocked (levels from+1..to). */
export function unlocksBetween(from, to) {
  return AVATARS.filter((a) => a.level > from && a.level <= to);
}

/** The next reward above this level, or null when everything is unlocked. */
export function nextReward(level) {
  return AVATARS.find((a) => a.level > level) || null;
}

/** URL of a picture. Game pages sit one folder below the gallery, so `base` is '../' there. */
export function avatarSrc(id, base = '') {
  return `${base}gallery/avatar/${id}.webp`;
}
