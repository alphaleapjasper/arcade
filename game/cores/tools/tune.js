// Sets each level's move limit so a simulated casual player clears it at the target rate.
// Usage: node tools/tune.js [core ...] [--games 120]
// Each game is played with no real move limit; the limit is then the number of moves that
// the target share of games needed. Writes src/moves.json and LEVELS.md.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const Bots = require('./bots.js');
const { LEVELS, TARGETS } = require('../src/levels.js');

if (!isMainThread) {
  const { core, level, seeds } = workerData;
  parentPort.postMessage(seeds.map((s) => Bots.playUnlimited(core, LEVELS[core][level], s, 120)));
  return;
}

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const gi = args.indexOf('--games');
const games = gi >= 0 ? +args[gi + 1] : 120;
const cores = args.filter((a, i) => !a.startsWith('--') && (i === 0 || args[i - 1] !== '--games'));
const todo = cores.length ? cores : ['charge', 'gust', 'lasso'];

function play(core, level) {
  const threads = Math.max(1, os.cpus().length);
  const chunks = Array.from({ length: threads }, () => []);
  for (let i = 0; i < games; i++) chunks[i % threads].push(5000 + level * 1000 + i);
  return Promise.all(chunks.filter((c) => c.length).map((seeds) => new Promise((ok, bad) => {
    const w = new Worker(__filename, { workerData: { core, level, seeds } });
    w.once('message', ok); w.once('error', bad);
  }))).then((parts) => parts.flat());
}

(async () => {
  const file = path.join(root, 'src', 'moves.json');
  let moves = {};
  try { moves = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* first run */ }
  let report = {};
  try { report = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'tune-report.json'), 'utf8')); } catch (e) { /* first run */ }
  for (const core of todo) {
    moves[core] = [];
    report[core] = [];
    for (let l = 0; l < LEVELS[core].length; l++) {
      const t0 = Date.now();
      const need = (await play(core, l)).sort((a, b) => a - b);
      const target = TARGETS[l];
      const k = Math.min(need.length - 1, Math.ceil(target * need.length) - 1);
      // Never fewer than 5 moves; a level nobody could clear keeps the cap so the miss is visible.
      const limit = Math.max(5, Number.isFinite(need[k]) ? need[k] : 120);
      const rate = need.filter((n) => n <= limit).length / need.length;
      const med = need[Math.floor(need.length / 2)];
      moves[core].push(limit);
      report[core].push({ level: l + 1, limit, target, rate, median: Number.isFinite(med) ? med : null, never: need.filter((n) => !Number.isFinite(n)).length / need.length });
      console.error(core, 'level', l + 1, 'limit', limit, 'win', (rate * 100).toFixed(0) + '%', 'target', target * 100 + '%', ((Date.now() - t0) / 1000).toFixed(0) + 's');
      fs.writeFileSync(file, JSON.stringify(moves));
      fs.writeFileSync(path.join(root, 'tools', 'tune-report.json'), JSON.stringify(report, null, 1));
    }
  }

  const names = { charge: 'Charge', lasso: 'Lasso', gust: 'Gust' };
  let md = `# Level tuning

Produced by \`node game/cores/tools/tune.js --games ${games}\`. A simulated casual player (looks one move ahead, prefers moves that help the goals, picks a worse move 30% of the time) plays each level ${games} times with no real limit. The move limit is then set so the target share of those games would have won.

These are simulated players, not people. The limits are a starting point for testing with people, not final numbers.

`;
  for (const core of ['charge', 'lasso', 'gust']) {
    if (!report[core]) continue;
    md += `## ${names[core]}\n\n| Level | Goals | Move limit | Target win rate | Simulated win rate | Median moves to win | Games never won |\n|---|---|---|---|---|---|---|\n`;
    for (const r of report[core]) {
      const goals = Object.entries(LEVELS[core][r.level - 1].goals).map(([k, v]) => v + ' ' + (isNaN(k) ? k : 'colour ' + k)).join(', ');
      md += `| ${r.level} | ${goals} | ${r.limit} | ${Math.round(r.target * 100)}% | ${Math.round(r.rate * 100)}%${r.rate + 0.005 < r.target ? ' (missed)' : ''} | ${r.median ?? 'never'} | ${Math.round(r.never * 100)}% |\n`;
    }
    md += '\n';
  }
  fs.writeFileSync(path.join(root, 'LEVELS.md'), md);
  console.error('wrote src/moves.json and LEVELS.md');
})();
