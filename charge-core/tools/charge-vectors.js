// Writes charge-ios/tests/vectors.json: seeded games played by the simulated player, with boosters
// mixed in, and the exact board after every action. The Godot port must reproduce every line.
// Usage: node charge-core/tools/charge-vectors.js
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('../src/charge-core.js');
const Bots = require('./bots.js');

// Hand-made boards that between them use every rule.
const CASES = [
  { name: 'basics', def: { colors: 4, goals: { 1: 60, 2: 60 } } },
  { name: 'stones and ice', def: { colors: 5, stones: 6, ice: 8, goals: { stone: 6, ice: 8, 3: 40 } } },
  { name: 'holes', def: { colors: 4, holes: [0, 1, 5, 6, 7, 13, 49, 55, 56, 57, 61, 62], goals: { 2: 50 } } },
  { name: 'sparks', def: { colors: 4, sparks: 4, stones: 4, goals: { spark: 4 } } },
  { name: 'thick and double', def: { colors: 5, stones3: 6, ice2: 8, goals: { stone: 6, ice: 8 } } },
  { name: 'smog', def: { colors: 4, smog: 6, goals: { smog: 6, 1: 40 } } },
  { name: 'everything', def: { colors: 5, holes: [24, 31, 38], stones: 3, stones3: 3, ice: 4, ice2: 4, smog: 4, sparks: 3, goals: { spark: 3, smog: 4, stone: 6, ice: 8 } } },
];
const SEEDS = [7, 2024, 31337];

const cases = [];
for (const k of CASES) {
  for (const seed of SEEDS) {
    const def = Object.assign({ moves: 40 }, k.def), g = C.create(def, seed), rand = Bots.rng(seed * 13 + 5);
    const actions = [], digests = [C.digest(g)];
    for (let step = 0; step < 40 && g.state === 'play'; step++) {
      let a;
      if (step % 9 === 4) {
        a = { type: 'surge', i: Math.floor(rand() * g.cells.length) };
        C.surge(g, a.i);
      } else if (step % 11 === 6) {
        const i = g.cells.findIndex((c) => c && c.k === 'orb' && !c.ice && !c.s);
        a = { type: 'prism', i };
        C.prism(g, i);
      } else if (step % 13 === 9) {
        const i = g.cells.findIndex((c) => c && (c.k === 'stone' || c.k === 'smog' || (c.k === 'orb' && c.ice)));
        a = { type: 'hammer', i: i >= 0 ? i : 10 };
        C.move(g, a.i, true);
      } else {
        // The simulated player's move; find which cell it tapped by trying it on copies.
        const before = C.clone(g), pick = Bots.chargeMove(g, rand);
        pick.play();
        let tapped = -1;
        for (let i = 0; i < before.cells.length && tapped < 0; i++) {
          if (!C.tappable(before, i)) continue;
          const t = C.clone(before);
          C.move(t, i);
          if (C.digest(t) === C.digest(g)) tapped = i;
        }
        a = { type: 'tap', i: tapped };
      }
      actions.push(a);
      digests.push(C.digest(g));
    }
    cases.push({ name: k.name, seed, def: Object.assign({ moves: 40 }, k.def), actions, digests });
  }
}
const out = path.join(__dirname, '..', '..', 'charge-ios', 'tests', 'vectors.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ about: 'Made by charge-core/tools/charge-vectors.js from charge-core/src/charge-core.js. Do not edit by hand.', cases }, null, 0));
console.log('wrote', cases.length, 'games,', cases.reduce((n, c) => n + c.actions.length, 0), 'actions');
