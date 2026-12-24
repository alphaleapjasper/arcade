// Builds Charge's 100 levels and sets each move limit with the simulated casual player.
// Usage: node charge-core/tools/charge-levels.js [--games 160] [--only 1-20]
// Writes charge-ios/data/levels.json and charge-ios/LEVELS.md.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const Charge = require('../src/charge-core.js');
const Bots = require('./bots.js');

const W = 7, H = 9;
const at = (x, y) => y * W + x;
// Board shapes: the cells that are holes.
const SHAPES = {
  corners: [[0, 0], [1, 0], [0, 1], [6, 0], [5, 0], [6, 1], [0, 8], [1, 8], [0, 7], [6, 8], [5, 8], [6, 7]],
  hourglass: [[0, 3], [0, 4], [0, 5], [1, 4], [6, 3], [6, 4], [6, 5], [5, 4]],
  pillar: [[3, 3], [3, 4], [3, 5]],
  windows: [[1, 2], [5, 2], [1, 6], [5, 6]],
  diamond: [[0, 0], [1, 0], [5, 0], [6, 0], [0, 1], [6, 1], [0, 7], [6, 7], [0, 8], [1, 8], [5, 8], [6, 8]],
  ring: [[2, 3], [3, 3], [4, 3], [2, 4], [4, 4], [2, 5], [3, 5], [4, 5]],
};
const holes = (name) => (name ? SHAPES[name].map(([x, y]) => at(x, y)) : []);

// One line per level: colours, shape, pieces, goals, and the card shown the first time something new appears.
// Pieces: st stones (2 hits), st3 thick stones, ice, ice2 double ice, sm smog, sp sparks.
const L = (c, shape, pieces, goals, card) => ({ c, shape, pieces, goals, card });
const RAW = [
  // Zone 1: Dusk
  L(4, null, {}, { 1: 25 }), L(4, null, {}, { 1: 30, 3: 30 }), L(5, null, {}, { 2: 30 }),
  L(4, null, { st: 8 }, { stone: 8 }, 'stone'), L(4, null, { st: 5 }, { stone: 5, 4: 25 }), L(5, null, {}, { 1: 30, 2: 30 }),
  L(5, null, { st: 10 }, { stone: 10, 3: 25 }), L(4, null, { ice: 10 }, { ice: 10 }, 'ice'), L(5, null, { ice: 12, st: 6 }, { ice: 12, stone: 6 }),
  L(5, null, { ice: 14, st: 10 }, { ice: 14, stone: 10, 5: 30 }),
  L(4, null, { st: 6, ice: 6 }, { 1: 35, stone: 6 }), L(5, null, { ice: 16 }, { ice: 16 }), L(5, null, { st: 12 }, { stone: 12 }),
  L(5, null, { ice: 10, st: 8 }, { 3: 30, ice: 10 }), L(4, 'corners', {}, { 2: 35 }, 'holes'), L(5, 'hourglass', { ice: 12 }, { ice: 12 }),
  L(5, 'pillar', { st: 10 }, { stone: 10, 1: 25 }), L(4, 'windows', { ice: 14, st: 6 }, { ice: 14, stone: 6 }),
  L(5, 'diamond', {}, { 4: 40, 5: 40 }), L(5, 'ring', { st: 12, ice: 12 }, { stone: 12, ice: 12 }),
  // Zone 2: Aurora (sparks)
  L(4, null, { sp: 2 }, { spark: 2 }, 'spark'), L(4, null, { sp: 3 }, { spark: 3, 1: 25 }), L(5, 'corners', { sp: 3 }, { spark: 3 }),
  L(4, null, { sp: 3, st: 8 }, { spark: 3, stone: 8 }), L(5, null, { sp: 4, ice: 10 }, { spark: 4 }), L(5, 'hourglass', { sp: 3 }, { spark: 3, 2: 30 }),
  L(5, null, { sp: 4, st: 10, ice: 8 }, { spark: 4, stone: 10 }), L(4, null, { sp: 5 }, { spark: 5 }), L(5, 'windows', { sp: 4, ice: 12 }, { spark: 4, ice: 12 }),
  L(5, 'ring', { sp: 5, st: 10 }, { spark: 5, stone: 10 }),
  L(5, null, { sp: 4 }, { spark: 4, 3: 35 }), L(5, 'diamond', { sp: 5 }, { spark: 5 }), L(5, null, { sp: 4, ice: 16 }, { spark: 4, ice: 16 }),
  L(5, 'pillar', { sp: 4, st: 10 }, { spark: 4, stone: 10 }), L(4, 'corners', { sp: 6 }, { spark: 6 }), L(5, null, { sp: 5, ice: 12, st: 8 }, { spark: 5, ice: 12, stone: 8 }),
  L(5, 'hourglass', { sp: 6, ice: 10 }, { spark: 6, ice: 10 }), L(5, 'windows', { sp: 5 }, { spark: 5, 4: 40 }), L(5, 'ring', { sp: 5, st: 8 }, { spark: 5, stone: 8 }),
  L(5, null, { sp: 7, ice: 14, st: 10 }, { spark: 7, ice: 14, stone: 10 }),
  // Zone 3: Deep sea (thick stones, double ice)
  L(4, null, { st3: 6 }, { stone: 6 }, 'stone3'), L(5, null, { st3: 6 }, { stone: 6, 2: 30 }), L(4, 'corners', { st3: 8 }, { stone: 8 }),
  L(5, null, { st3: 6, st: 6 }, { stone: 12 }), L(4, null, { ice2: 10 }, { ice: 10 }, 'ice2'), L(5, null, { ice2: 10, st3: 4 }, { ice: 10, stone: 4 }),
  L(5, 'hourglass', { ice2: 12 }, { ice: 12 }), L(5, null, { ice2: 8, ice: 8, sp: 3 }, { ice: 16, spark: 3 }), L(5, 'windows', { st3: 8, ice2: 8 }, { stone: 8, ice: 8 }),
  L(5, null, { st3: 10, ice2: 10, sp: 4 }, { stone: 10, ice: 10, spark: 4 }),
  L(5, 'diamond', { st3: 10 }, { stone: 10, 1: 30 }), L(5, null, { ice2: 14 }, { ice: 14 }), L(5, 'pillar', { st3: 6, sp: 3 }, { stone: 6, spark: 3 }),
  L(5, 'ring', { ice2: 10, st3: 5 }, { ice: 10, stone: 5 }), L(4, 'corners', { ice2: 14, sp: 4 }, { ice: 14, spark: 4 }), L(5, null, { st3: 12 }, { stone: 12, 3: 35 }),
  L(5, 'hourglass', { ice2: 14, st3: 8 }, { ice: 14, stone: 8 }), L(5, 'windows', { sp: 5, ice2: 10 }, { spark: 5, ice: 10 }), L(5, 'diamond', { st3: 10, ice2: 12 }, { stone: 10, ice: 12 }),
  L(5, 'ring', { st3: 6, ice2: 8, sp: 4 }, { stone: 6, ice: 8, spark: 4 }),
  // Zone 4: Ember (smog)
  L(4, null, { sm: 6 }, { smog: 6 }, 'smog'), L(4, null, { sm: 6 }, { smog: 6, 1: 30 }), L(5, 'corners', { sm: 7 }, { smog: 7 }),
  L(5, null, { sm: 4, st: 8 }, { smog: 4, stone: 8 }), L(5, null, { sm: 7, ice: 10 }, { smog: 7, ice: 10 }), L(5, null, { sm: 4, sp: 3 }, { smog: 4, spark: 3 }),
  L(5, 'hourglass', { sm: 5, st3: 6 }, { smog: 5, stone: 6 }), L(4, null, { sm: 9 }, { smog: 9, 2: 30 }), L(5, 'windows', { sm: 5, ice2: 10 }, { smog: 5, ice: 10 }),
  L(5, null, { sm: 6, sp: 4, st: 8 }, { smog: 6, spark: 4, stone: 8 }),
  L(5, 'diamond', { sm: 7 }, { smog: 7, 2: 35 }), L(5, null, { sm: 8, ice: 12 }, { smog: 8, ice: 12 }), L(5, 'pillar', { sm: 6, sp: 4 }, { smog: 6, spark: 4 }),
  L(5, null, { sm: 6, st3: 8 }, { smog: 6, stone: 8 }), L(4, 'corners', { sm: 10 }, { smog: 10, 3: 30 }), L(5, null, { sm: 8, ice2: 12 }, { smog: 8, ice: 12 }),
  L(5, 'ring', { sm: 7, sp: 5 }, { smog: 7, spark: 5 }), L(5, 'hourglass', { sm: 8, st3: 6 }, { smog: 8, stone: 6 }), L(5, 'windows', { sm: 9, ice2: 12 }, { smog: 9, ice: 12 }),
  L(5, null, { sm: 8, sp: 5, st3: 8 }, { smog: 8, spark: 5, stone: 8 }),
  // Zone 5: Cosmos (everything)
  L(5, null, { st3: 8, ice2: 8 }, { stone: 8, ice: 8, 1: 30 }), L(5, null, { sp: 6, sm: 4 }, { spark: 6, smog: 4 }), L(5, 'diamond', { ice2: 14, st: 8 }, { ice: 14, stone: 8 }),
  L(5, 'ring', { sm: 6, sp: 4 }, { smog: 6, spark: 4 }), L(5, null, { st3: 12, ice2: 12 }, { stone: 12, ice: 12 }), L(5, 'hourglass', { sp: 6, ice2: 10 }, { spark: 6, ice: 10 }),
  L(5, null, { sm: 6, st3: 8, ice: 8 }, { smog: 6, stone: 8, ice: 8 }), L(5, 'windows', {}, { 1: 40, 2: 40, 3: 40 }), L(5, 'corners', { sp: 7, st3: 8 }, { spark: 7, stone: 8 }),
  L(5, null, { sm: 8, ice2: 14 }, { smog: 8, ice: 14 }),
  L(5, 'pillar', { st3: 8 }, { stone: 8, 4: 20 }), L(5, null, { sp: 7, sm: 5, ice2: 8 }, { spark: 7, smog: 5, ice: 8 }), L(5, 'diamond', { ice2: 16 }, { ice: 16 }),
  L(5, 'ring', { st3: 6, sm: 6 }, { stone: 6, smog: 6 }), L(5, null, { sp: 8 }, { spark: 8, 5: 40 }), L(5, 'hourglass', { ice2: 10, st3: 6, sp: 4 }, { ice: 10, stone: 6, spark: 4 }),
  L(5, null, { sm: 8, st3: 10 }, { smog: 8, stone: 10 }), L(5, 'windows', { sp: 5, ice2: 10, sm: 6 }, { spark: 5, ice: 10, smog: 6 }), L(5, 'diamond', { st3: 14, ice2: 14 }, { stone: 14, ice: 14 }),
  L(5, 'ring', { sm: 6, sp: 4, st3: 6, ice2: 8 }, { smog: 6, spark: 4, stone: 6, ice: 8 }),
];

const ZONES = [
  { name: 'Dusk', from: 1 }, { name: 'Aurora', from: 21 }, { name: 'Deep Sea', from: 41 }, { name: 'Ember', from: 61 }, { name: 'Cosmos', from: 81 },
];
// Win-rate targets: the same rise and fall every 10 levels, a little harder each decade.
const SAW = [0.95, 0.9, 0.85, 0.7, 0.85, 0.75, 0.6, 0.8, 0.65, 0.5];
const target = (n) => Math.max(0.4, SAW[(n - 1) % 10] - 0.015 * Math.floor((n - 1) / 10));

function def(n) {
  const r = RAW[n - 1], p = r.pieces;
  const d = { colors: r.c, goals: r.goals, holes: holes(r.shape) };
  if (p.st) d.stones = p.st;
  if (p.st3) d.stones3 = p.st3;
  if (p.ice) d.ice = p.ice;
  if (p.ice2) d.ice2 = p.ice2;
  if (p.sm) d.smog = p.sm;
  if (p.sp) d.sparks = p.sp;
  return d;
}

// Every goal must be reachable on the board as built.
function check(n) {
  const d = def(n), g = Charge.create(d, 1);
  const have = { stone: 0, ice: 0, smog: 0 };
  for (const c of g.cells) {
    if (!c) continue;
    if (c.k === 'stone') have.stone++;
    if (c.k === 'smog') have.smog++;
    if (c.k === 'orb' && c.ice) have.ice++;
  }
  for (const k of ['stone', 'ice', 'smog']) if (d.goals[k] > have[k]) throw new Error(`level ${n}: goal ${k} ${d.goals[k]} but only ${have[k]} on the board`);
  if (d.goals.spark && d.goals.spark > d.sparks) throw new Error(`level ${n}: more sparks wanted than exist`);
}

if (!isMainThread) {
  const { n, seeds } = workerData;
  parentPort.postMessage(seeds.map((s) => Bots.playUnlimited('charge', def(n), s, 150)));
  return;
}

function play(n, games) {
  const threads = Math.max(1, os.cpus().length);
  const chunks = Array.from({ length: threads }, () => []);
  for (let i = 0; i < games; i++) chunks[i % threads].push(90000 + n * 1000 + i);
  return Promise.all(chunks.filter((c) => c.length).map((seeds) => new Promise((ok, bad) => {
    const w = new Worker(__filename, { workerData: { n, seeds } });
    w.once('message', ok); w.once('error', bad);
  }))).then((parts) => parts.flat());
}

(async () => {
  if (RAW.length !== 100) throw new Error('expected 100 levels, have ' + RAW.length);
  for (let n = 1; n <= 100; n++) check(n);
  const args = process.argv.slice(2);
  const gi = args.indexOf('--games'), games = gi >= 0 ? +args[gi + 1] : 160;
  const oi = args.indexOf('--only'), [lo, hi] = oi >= 0 ? args[oi + 1].split('-').map(Number) : [1, 100];
  const out = path.join(__dirname, '..', '..', 'charge-ios');
  fs.mkdirSync(path.join(out, 'data'), { recursive: true });
  const file = path.join(out, 'data', 'levels.json');
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* first run */ }
  const levels = [];
  for (let n = 1; n <= 100; n++) {
    const d = def(n), r = RAW[n - 1];
    if (n < lo || n > hi) { levels.push(prev ? prev.levels[n - 1] : Object.assign(d, { n, moves: 30 })); continue; }
    const t0 = Date.now(), need = (await play(n, games)).sort((a, b) => a - b), t = target(n);
    const k = Math.min(need.length - 1, Math.ceil(t * need.length) - 1);
    const moves = Math.max(8, Number.isFinite(need[k]) ? need[k] : 150);
    const rate = need.filter((m) => m <= moves).length / need.length, med = need[Math.floor(need.length / 2)];
    levels.push(Object.assign(d, { n, moves, card: r.card || undefined, sim: { target: t, rate: +rate.toFixed(3), median: Number.isFinite(med) ? med : null, never: +(need.filter((m) => !Number.isFinite(m)).length / need.length).toFixed(3), games } }));
    console.error(`level ${n} moves ${moves} win ${(rate * 100).toFixed(0)}% target ${(t * 100).toFixed(0)}% median ${med} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    fs.writeFileSync(file, JSON.stringify({ zones: ZONES, levels: levels.concat(prev ? prev.levels.slice(n) : []) }, null, 0));
  }
  fs.writeFileSync(file, JSON.stringify({ zones: ZONES, levels }, null, 0));

  const names = { stone: 'stones', ice: 'ice', smog: 'smog', spark: 'sparks' };
  let md = `# Charge: level tuning

Produced by \`node charge-core/tools/charge-levels.js --games ${games}\`. A simulated casual player (looks one move ahead, prefers moves that help the goals, pushes sparks down, avoids letting smog spread, and picks a worse move 30% of the time) plays each level ${games} times with no real limit. The move limit is then set so the target share of those games would have won.

These are simulated players, not people. Treat the limits as a starting point for testing with people.

`;
  for (const z of ZONES) {
    md += `## ${z.name} (levels ${z.from}-${z.from + 19})\n\n| Level | Board | Goals | Moves | Target win rate | Simulated | Median moves to win |\n|---|---|---|---|---|---|---|\n`;
    for (const lv of levels.slice(z.from - 1, z.from + 19)) {
      const goals = Object.entries(lv.goals).map(([k, v]) => v + ' ' + (names[k] || 'colour ' + k)).join(', ');
      const s = lv.sim || { target: target(lv.n), rate: 0, median: null };
      md += `| ${lv.n}${lv.card ? ' (new)' : ''} | ${RAW[lv.n - 1].shape || 'full'} | ${goals} | ${lv.moves} | ${Math.round(s.target * 100)}% | ${Math.round(s.rate * 100)}%${s.rate + 0.005 < s.target ? ' (missed)' : ''} | ${s.median ?? 'never'} |\n`;
    }
    md += '\n';
  }
  fs.writeFileSync(path.join(out, 'LEVELS.md'), md);
  console.error('wrote charge-ios/data/levels.json and charge-ios/LEVELS.md');
})();
