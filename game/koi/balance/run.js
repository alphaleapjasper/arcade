// Plays many seeded games with each simulated player and checks the balance targets.
// Usage: node game/koi/balance/run.js [--games 500] [--expert-games 200] [--set key=value ...] [--quiet]
// Writes balance/REPORT.md unless --no-report is given.
'use strict';
const fs = require('fs');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const Koi = require('../src/sim.js');
const Bots = require('./bots.js');

const MAX_TAPS = 1500;

function playOne(botName, seed, overrides) {
  const g = Koi.create(seed, overrides);
  const bot = botName === 'random' ? Bots.randomBot(seed + 7) : botName === 'greedy' ? Bots.greedyBot(seed + 7) : Bots.lookaheadBot(seed + 7);
  const recent = [];                       // was a merge on offer before each of the last taps?
  while (!g.over && g.turn < MAX_TAPS) {
    recent.push(Bots.mergeAvailable(g));
    if (recent.length > 3) recent.shift();
    const p = bot(g);
    Koi.tap(g, p[0], p[1]);
    g.events.length = 0;
    Koi.settle(g, 8);
  }
  return {
    taps: g.turn, score: g.score, maxTier: g.maxTier, merges: g.merges, dragons: g.dragons,
    firstMerge: g.firstMergeTurn, bestChain: g.bestChain, capped: !g.over,
    close: recent.some(Boolean), seconds: g.time,
  };
}

if (!isMainThread) {
  const { botName, seeds, overrides } = workerData;
  parentPort.postMessage(seeds.map((s) => playOne(botName, s, overrides)));
} else {
  main();
}

function runBot(botName, games, overrides) {
  const threads = Math.max(1, Math.min(require('os').cpus().length, games));
  const chunks = Array.from({ length: threads }, () => []);
  for (let i = 0; i < games; i++) chunks[i % threads].push(1000 + i);
  return Promise.all(chunks.map((seeds) => new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: { botName, seeds, overrides } });
    w.once('message', resolve); w.once('error', reject);
  }))).then((parts) => parts.flat());
}

const sorted = (xs) => xs.slice().sort((a, b) => a - b);
const pct = (xs, p) => { const s = sorted(xs); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const cv = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) / m; };

function summarise(rs) {
  const taps = rs.map((r) => r.taps), score = rs.map((r) => r.score);
  const tiers = {};
  for (const r of rs) tiers[r.maxTier] = (tiers[r.maxTier] || 0) + 1;
  return {
    n: rs.length,
    tapsP10: pct(taps, 0.1), tapsMed: pct(taps, 0.5), tapsP90: pct(taps, 0.9),
    scoreMed: pct(score, 0.5), scoreMean: mean(score), scoreCv: cv(score), tapsCv: cv(taps),
    firstMergeBy2: rs.filter((r) => r.firstMerge >= 1 && r.firstMerge <= 2).length / rs.length,
    close: rs.filter((r) => !r.capped && r.close).length / Math.max(1, rs.filter((r) => !r.capped).length),
    capped: rs.filter((r) => r.capped).length,
    tierMed: pct(rs.map((r) => r.maxTier), 0.5), tiers,
    dragons: rs.filter((r) => r.dragons > 0).length / rs.length,
    secondsMed: pct(rs.map((r) => r.seconds), 0.5),
    chainMed: pct(rs.map((r) => r.bestChain), 0.5),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
  const games = +arg('--games', 500), expertGames = +arg('--expert-games', games);
  const overrides = {};
  args.forEach((a, i) => {
    if (a !== '--set') return;
    const [k, v] = args[i + 1].split('=');
    overrides[k] = JSON.parse(v);
  });
  const t0 = Date.now();
  const res = {};
  for (const [bot, n] of [['random', games], ['greedy', games], ['lookahead', expertGames]]) {
    if (args.includes('--skip-' + bot)) continue;
    res[bot] = summarise(await runBot(bot, n, overrides));
    if (!args.includes('--quiet')) console.error(bot, 'done', ((Date.now() - t0) / 1000).toFixed(0) + 's');
  }
  const R = res.random, G = res.greedy, L = res.lookahead;
  const targets = [];
  const check = (name, target, value, ok) => targets.push({ name, target, value, ok });
  if (R) {
    check('Toddler (random taps): median game length', '25 taps or more', R.tapsMed + ' taps', R.tapsMed >= 25);
    check('Toddler: first fusion within 2 taps', '95% of games or more', (R.firstMergeBy2 * 100).toFixed(1) + '%', R.firstMergeBy2 >= 0.95);
  }
  if (G) check('Casual adult (greedy): median game length', 'about 120 taps (90-160)', G.tapsMed + ' taps', G.tapsMed >= 90 && G.tapsMed <= 160);
  if (L && R) check('Expert vs toddler: median score', '8 times or more', (L.scoreMed / R.scoreMed).toFixed(1) + ' times', L.scoreMed / R.scoreMed >= 8);
  if (G) check('Luck: spread of the casual adult\'s score across seeds', '25-40%', (G.scoreCv * 100).toFixed(0) + '%', G.scoreCv >= 0.25 && G.scoreCv <= 0.40);
  if (G) check('Close losses (casual adult): a fusion was on offer in the last 3 taps', '60% of losses or more', (G.close * 100).toFixed(0) + '%', G.close >= 0.6);

  const rows = Object.entries(res).map(([bot, s]) =>
    `| ${bot} | ${s.n} | ${s.tapsP10} / ${s.tapsMed} / ${s.tapsP90} | ${Math.round(s.scoreMed)} | ${(s.scoreCv * 100).toFixed(0)}% | ${s.tierMed} | ${(s.dragons * 100).toFixed(1)}% | ${(s.firstMergeBy2 * 100).toFixed(0)}% | ${(s.close * 100).toFixed(0)}% | ${s.chainMed} | ${s.capped} |`);
  const table = [
    '| Player | Games | Taps (10th / median / 90th) | Median score | Score spread | Median top kind | Games with a dragon | First fusion by tap 2 | Close losses | Median best chain | Hit the tap cap |',
    '|---|---|---|---|---|---|---|---|---|---|---|', ...rows].join('\n');
  const tgt = ['| Measure | Target | Result | Met? |', '|---|---|---|---|',
    ...targets.map((t) => `| ${t.name} | ${t.target} | ${t.value} | ${t.ok ? 'Yes' : '**No**'} |`)].join('\n');
  const tierRows = Object.entries(res).map(([bot, s]) =>
    `| ${bot} | ${Array.from({ length: 11 }, (_, i) => ((s.tiers[i + 1] || 0) / s.n * 100).toFixed(0) + '%').join(' | ')} |`);
  const tierTable = ['| Player | ' + Array.from({ length: 11 }, (_, i) => i + 1).join(' | ') + ' |', '|---|' + '---|'.repeat(11), ...tierRows].join('\n');

  console.log(tgt + '\n\n' + table + '\n\n' + tierTable);
  if (!args.includes('--no-report')) {
    const cfg = Object.assign({}, Koi.DEFAULTS, overrides);
    const md = `# Koi balance report

Produced by \`node game/koi/balance/run.js --games ${games}${expertGames !== games ? ' --expert-games ' + expertGames : ''}\`. Seeds 1000 upward, so every run of this command gives the same numbers.

These are simulated players, not people. They show whether the rules reward skill and how long games last. They cannot show whether the game is fun.

## Targets

${tgt}

## Results by player

${table}

"Close losses" counts lost games where, before at least one of the last three taps, two fish of the same kind were within one ripple of each other with nothing between them. "Hit the tap cap" counts games stopped at ${MAX_TAPS} taps without a loss.

## Highest kind reached (share of games)

${tierTable}

## The players

- **random**: taps a random spot on the water. Stands in for a very young child.
- **greedy**: finds the best-looking matching pair in reach and drops the food between them; if none is in reach, calls one fish toward its partner. No planning. Stands in for a casual adult.
- **lookahead**: tries up to about 30 candidate taps on a copy of the pond, lets each play out, and picks the one that leaves the best pond. Stands in for an expert.

## Tuning values used

\`\`\`json
${JSON.stringify(cfg, null, 1).replace(/\n\s+(-?[\d.]+,?)(?=\n)/g, ' $1').replace(/\[\s+/g, '[').replace(/\s+\]/g, ']')}
\`\`\`
`;
    fs.writeFileSync(path.join(__dirname, 'REPORT.md'), md);
  }
}
