// Which device gets which game (src/shared/device.js), the loading channel (src/shared/loading.js) and the stretched
// lettering (src/loading/draw.js). No browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAMES } from '../src/gallery/games.js';
import { pageFor, phoneLike, runsHere } from '../src/shared/device.js';
import { loading } from '../src/shared/loading.js';
import { pulled, title } from '../src/loading/draw.js';
import { LETTERS } from '../src/loading/art/racer.js';
import { NEEDS } from '../src/pwa/needs.js';
import { readFileSync } from 'node:fs';
import { NOT_ON_PHONES, POOL, picks } from '../src/shared/daily.js';
import { progress } from '../src/gallery/progress.js';

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15';
const DEVICES = [
  ['iPhone', true, { ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', coarse: true, width: 393, height: 852 }],
  ['iPhone sideways', true, { ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', coarse: true, width: 852, height: 393 }],
  ['iPhone asking for the desktop site', true, { ua: MAC, coarse: true, width: 430, height: 932 }],
  ['Android phone', true, { ua: 'Mozilla/5.0 (Linux; Android 16; Pixel 10) Chrome/150 Mobile', coarse: true, mobile: true, width: 412, height: 915 }],
  ['Android phone with a stylus as its pointer', true, { ua: 'Mozilla/5.0 (Linux; Android 16; SM-S948B) Chrome/150 Mobile', coarse: false, width: 412, height: 915 }],
  ['iPad', false, { ua: MAC, coarse: true, width: 820, height: 1180 }],
  ['iPad mini', false, { ua: MAC, coarse: true, width: 744, height: 1133 }],
  ['Android tablet', false, { ua: 'Mozilla/5.0 (Linux; Android 16; SM-X930) Chrome/150', coarse: true, width: 800, height: 1280 }],
  ['MacBook', false, { ua: MAC, coarse: false, width: 1512, height: 982 }],
  ['touch laptop zoomed until its screen is short', false, { ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/150', coarse: false, width: 911, height: 512 }],
];
for (const [name, want, d] of DEVICES) test(`device: ${name} is ${want ? '' : 'not '}a phone`, () => assert.equal(phoneLike(d), want));

test('games: a phone gets Pulse whole, the earlier version of three, and no Chromafront; everything else gets them all', () => {
  assert.deepEqual(GAMES.map((g) => [g.id, pageFor(g, true)]), [['racer', 'racer/'], ['guard', 'guard/'], ['fuse', 'fuse/'], ['pulse', 'pulse/live.html'], ['paintball', null]]);
  for (const g of GAMES) { assert.equal(pageFor(g, false), g.href); assert.equal(runsHere(g, false), true); }
  for (const g of GAMES) if (!runsHere(g, true) && pageFor(g, true)) assert.ok(NEEDS[`${g.id}-phone`], `${g.id} can be saved on a phone`);
});

test('daily: a phone only gets challenges its games can finish, and nobody else sees a change', () => {
  let moved = 0, swapped = 0;
  for (let i = 0; i < 400; i++) {
    const day = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), all = picks(day), some = picks(day, NOT_ON_PHONES), out = all.filter((c) => NOT_ON_PHONES.includes(c.game) || NOT_ON_PHONES.includes(c.id));
    assert.deepEqual(picks(day, []), all); assert.equal(some.length, 3); assert.equal(new Set(some.map((c) => c.game)).size, 3); assert.ok(some.every((c) => c.game !== 'paintball' && c.id !== 'racer-podium'), day);
    if (out.some((c) => c.game === 'paintball')) moved++; else if (out.length) { swapped++; assert.deepEqual(some.map((c) => c.game), all.map((c) => c.game), 'another challenge for the same game'); } else assert.deepEqual(some, all);
  }
  assert.ok(moved > 100 && swapped > 20, 'both cases come up');
});

test('daily: the game a phone plays counts every challenge a phone can get', () => {
  const code = { racer: 'src/racer/main.js', guard: 'src/guard/main.js', fuse: 'src/fuse/main.js', pulse: 'src/beat/main.js', online: 'src/shared/profile.js' };
  for (const c of POOL.filter((x) => !NOT_ON_PHONES.includes(x.game) && !NOT_ON_PHONES.includes(x.id))) {
    const src = readFileSync(new URL(`../${code[c.game]}`, import.meta.url), 'utf8'), calls = src.split(/\baward\('/).slice(1).map((x) => x.slice(0, 260));
    assert.ok(calls.some((x) => x.startsWith(`${c.game}'`) && new RegExp(`\\b${c.stat}:`).test(x)), `${c.id}: ${code[c.game]} reports ${c.stat}`);
  }
});

test('progress: the hall shows the records of the version this device plays', () => {
  const kept = { 'arcade.racer': { best: 48210, bestDist: 3961.4, runs: 12 }, 'arcade.racer.gt': { best: { evening: { t: 74.21 } }, races: 5, wins: 2, podiums: 3 } };
  globalThis.localStorage = { getItem: (k) => (kept[k] ? JSON.stringify(kept[k]) : null) };
  try {
    assert.equal(progress('racer', true).best, 'Best 48,210'); assert.deepEqual(progress('racer', true).rows, [['Best score', '48,210'], ['Longest run', '3,961 m'], ['Runs', '12']]);
    assert.equal(progress('racer', false).best, 'Best lap 1:14.210');
    kept['arcade.racer'] = undefined; assert.equal(progress('racer', true).best, ''); assert.equal(progress('racer', true).rows[0][1], '–');
  } finally { delete globalThis.localStorage; }
});

test('loading: only ever forward, files then steps, and nothing after it has ended', () => {
  const seen = []; loading.listeners.add((l) => seen.push([l.state, l.k])); Object.assign(loading, { expect: 10, share: 0.8 });
  loading.files(1, 1); assert.ok(loading.k < 0.09, 'the first file is not the whole bar'); loading.files(5, 10); const half = loading.k; loading.files(5, 20); assert.equal(loading.k, half, 'more files wanted never pulls it back');
  loading.files(20, 20); assert.equal(loading.k, 0.8); loading.step(0.5); assert.ok(Math.abs(loading.k - 0.9) < 1e-9); loading.done(); assert.deepEqual([loading.state, loading.k], ['done', 1]);
  loading.fail('late'); assert.equal(loading.state, 'done'); assert.ok(seen.every(([, k], i) => !i || k >= seen[i - 1][1]));
});

test('lettering: tops stay in line, feet stand on the ground, whatever its slope', () => {
  const ground = (x) => 500 + x * 0.2, words = title(LETTERS, { x: 40, top: 100, width: 1200, tall: 1.5, most: 330, waists: { N: 0 } });
  for (const l of words) {
    const n = l.d(ground).match(/-?\d+\.\d/g).map(Number), pts = n.reduce((a, v, i) => (i % 2 ? a.at(-1).push(v) : a.push([v]), a), []), foot = Math.max(...pts.map(([x, y]) => y - ground(x)));
    assert.ok(Math.abs(Math.min(...pts.map((p) => p[1])) - 100) < 12, `${l.c} top`); assert.ok(Math.abs(foot) < 16, `${l.c} foot ${foot}`); assert.ok(pts.every((p) => p.every(Number.isFinite)));
  }
  assert.equal(pulled('M0 0H100V1000H0Z', 500, (x, y, low) => [x, y + (low ? 300 : 0)]).match(/M/g).length, 1, 'one outline stays one outline');
});
