// How long does the water take to go still after a tap? Long waits make the game feel slow.
// Usage: node game/koi/balance/settle.js [--set key=value ...]
'use strict';
const Koi = require('../src/sim.js');
const Bots = require('./bots.js');

const overrides = {};
process.argv.forEach((a, i, all) => { if (a === '--set') { const [k, v] = all[i + 1].split('='); overrides[k] = JSON.parse(v); } });

const times = [];
let taps = 0;
for (let seed = 1; seed <= 20; seed++) {
  const g = Koi.create(seed, overrides), bot = Bots.greedyBot(seed);
  while (!g.over && g.turn < 1500) {
    const p = bot(g);
    Koi.tap(g, p[0], p[1]);
    g.events.length = 0;
    times.push(Koi.settle(g, 8) * Koi.DT);
  }
  taps += g.turn;
}
times.sort((a, b) => a - b);
const at = (p) => times[Math.floor(times.length * p)].toFixed(2);
console.log(JSON.stringify(overrides), '| seconds to settle: 10th', at(0.1), 'median', at(0.5), '90th', at(0.9), 'max', at(0.999), '| taps per game', Math.round(taps / 20));
