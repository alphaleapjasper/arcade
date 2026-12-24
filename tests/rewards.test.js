// The reward track (src/shared/rewards.js): what each level unlocks and which picture to show.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { AVATARS, DEFAULT_AVATAR, unlocked, avatarFor, unlocksBetween, nextReward, avatarSrc } from '../src/shared/rewards.js';

test('every picture has a file, a unique id and levels in order', () => {
  const ids = new Set();
  let last = 0;
  for (const a of AVATARS) {
    assert.ok(!ids.has(a.id), `duplicate ${a.id}`);
    ids.add(a.id);
    assert.ok(a.level >= last, `${a.id} out of order`);
    last = a.level;
    assert.ok(existsSync(new URL(`../public/${avatarSrc(a.id)}`, import.meta.url)), `missing file for ${a.id}`);
  }
  assert.equal(AVATARS[0].level, 1);
  assert.equal(AVATARS[0].id, DEFAULT_AVATAR);
});

test('a picture is only usable from its level', () => {
  assert.ok(unlocked('blip', 1));
  assert.ok(!unlocked('crown', 24));
  assert.ok(unlocked('crown', 25));
  assert.ok(!unlocked('nope', 99));
});

test('an old save with no avatar, or an unknown or locked one, shows the default', () => {
  assert.equal(avatarFor(undefined, 1), DEFAULT_AVATAR);
  assert.equal(avatarFor('nope', 50), DEFAULT_AVATAR);
  assert.equal(avatarFor('crown', 3), DEFAULT_AVATAR);
  assert.equal(avatarFor('ember', 5), 'ember');
});

test('a level-up lists exactly what it unlocked', () => {
  assert.deepEqual(unlocksBetween(1, 1), []);
  assert.deepEqual(unlocksBetween(1, 2).map((a) => a.id), ['note']);
  assert.deepEqual(unlocksBetween(4, 8).map((a) => a.id), ['ember', 'mote', 'moss']);
  assert.equal(nextReward(1).id, 'note');
  assert.equal(nextReward(25), null);
});
