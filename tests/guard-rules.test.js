// Glowguard rules: maps, gold, towers, damage, waves and balance (the auto-player must win the
// first three maps; doing nothing must lose every map).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, MAPS, TOWERS, ENEMIES, W, H, pathCells, makeWaves, SELL_BACK, COOP } from '../src/guard/rules.js';
import { Planner } from '../src/guard/ai.js';

const run = (g, sec, each) => { for (let i = 0; i < sec * 60 && !g.over; i++) { if (each) each(); g.step(); } };
const spawn = (g, type, d = 0, path = 0) => {
  const def = ENEMIES[type];
  const e = { id: 999 + g.enemies.length, type, hp: def.hp, maxHp: def.hp, d, path, x: 0, y: 0, slow: 0, slowT: 0, alive: true, speed: def.speed, flying: !!def.flying, armor: def.armor, bounty: def.bounty, lives: def.lives, hitT: 0, off: 0 };
  g.enemies.push(e);
  g.moveEnemies(0);
  return e;
};

test('maps: paths stay on the board in straight runs, start at an edge, leave room to build', () => {
  for (const m of MAPS) {
    const g = new Game({ map: MAPS.indexOf(m) });
    for (const pts of m.paths) {
      for (let i = 0; i < pts.length - 1; i++) assert.ok(pts[i][0] === pts[i + 1][0] || pts[i][1] === pts[i + 1][1], `${m.id}: diagonal run`);
      for (const [x, y] of pathCells(pts)) assert.ok(x >= 0 && y >= 0 && x < W && y < H, `${m.id}: path off the board`);
      const [gx, gy] = pts[0];
      assert.ok(gx === 0 || gy === 0 || gx === W - 1 || gy === H - 1, `${m.id}: gate not on an edge`);
      const cells = pathCells(pts).map(([x, y]) => `${x},${y}`);
      assert.equal(new Set(cells).size, cells.length, `${m.id}: a path crosses itself`);
    }
    for (const [x, y] of m.rocks) assert.notEqual(g.grid[y * W + x], 1, `${m.id}: rock on the path`);
    const free = [...g.grid].filter((c) => c === 0).length;
    assert.ok(free >= 60, `${m.id}: only ${free} free cells`);
    assert.equal(makeWaves(m).length, m.waves);
  }
});

test('towers: every level costs gold and is stronger than the last', () => {
  for (const [id, t] of Object.entries(TOWERS)) {
    assert.equal(t.levels.length, 3);
    for (let i = 1; i < 3; i++) {
      assert.ok(t.levels[i].dmg > t.levels[i - 1].dmg, `${id} damage`);
      assert.ok(t.levels[i].range >= t.levels[i - 1].range, `${id} range`);
    }
  }
});

test('gold: build, upgrade, sell; no building on the path or without gold', () => {
  const g = new Game({ map: 0, gold: 300 });
  assert.equal(g.build('pulse', 0, 2), null, 'path cell');
  assert.equal(g.build('pulse', 1, 5), null, 'rock cell');
  const t = g.build('pulse', 1, 1);
  assert.ok(t);
  assert.equal(g.gold, 240);
  assert.equal(g.build('arc', 1, 1), null, 'occupied');
  assert.ok(g.upgrade(t));
  assert.equal(g.gold, 170);
  assert.equal(g.sell(t), Math.floor(130 * SELL_BACK));
  assert.ok(g.canBuild(1, 1));
  const poor = new Game({ map: 0, gold: 50 });
  assert.equal(poor.build('pulse', 1, 1), null);
});

test('damage: armour blunts hits, the Lance cuts through it, kills pay the bounty', () => {
  const g = new Game({ map: 0 });
  const e = spawn(g, 'warden');
  g.damage(e, 10, null);
  assert.equal(e.hp, ENEMIES.warden.hp - 3);          // 10 - 7 armour
  g.damage(e, 4, null);
  assert.equal(e.hp, ENEMIES.warden.hp - 4);          // floor: a quarter of the hit
  g.damage(e, 10, null, true);
  assert.equal(e.hp, ENEMIES.warden.hp - 14);
  const gold = g.gold;
  g.damage(e, 9999, null, true);
  assert.equal(e.alive, false);
  assert.equal(g.gold, gold + e.bounty);
});

test('frost slows, mortars ignore flyers, pulses hit them', () => {
  const g = new Game({ map: 0, gold: 1000 });
  g.build('frost', 2, 1);                 // next to the first run of the path (row 2)
  const e = spawn(g, 'crawler', 2);
  run(g, 0.4);
  assert.ok(e.slow > 0.3, 'slowed');
  const g2 = new Game({ map: 0, gold: 1000 });
  g2.build('mortar', 2, 3);
  const w = spawn(g2, 'wisp', 1.5);
  w.speed = 0;
  run(g2, 4);
  assert.equal(w.hp, w.maxHp, 'mortar hit a flyer');
  g2.build('pulse', 2, 1);
  run(g2, 2);
  assert.ok(w.hp < w.maxHp || !w.alive, 'pulse missed a flyer');
});

test('waves: calling one early pays for the time saved, leaks cost lives', () => {
  const g = new Game({ map: 0 });
  assert.equal(g.callWave(), 0, 'no bonus for the first wave');
  run(g, 3);
  const gold = g.gold;
  const left = g.timer;
  const bonus = g.callWave();
  assert.equal(bonus, Math.floor(left * 1.5));
  assert.ok(g.gold >= gold + bonus);
  const g2 = new Game({ map: 0 });
  const e = spawn(g2, 'brute', g2.routes[0].length - 0.05);
  e.speed = 5;
  run(g2, 0.1);
  assert.equal(g2.lives, 18);
});

test('balance: doing nothing loses every map early', () => {
  for (let m = 0; m < MAPS.length; m++) {
    const g = new Game({ map: m });
    g.callWave();
    run(g, 600);
    assert.ok(g.over && !g.won, `${MAPS[m].id}: survived without towers`);
    assert.ok(g.wave <= 5, `${MAPS[m].id}: lasted to wave ${g.wave}`);
  }
});

test('balance: the auto-player wins the first three maps, and the same game plays out the same way', () => {
  const results = [];
  for (let m = 0; m < 3; m++) {
    const g = new Game({ map: m });
    const p = new Planner(g);
    while (!g.over && g.time < 3600) { p.act(); g.step(); }
    assert.ok(g.won, `${MAPS[m].id}: auto-player lost at wave ${g.wave}`);
    results.push([g.lives, g.gold, g.stats.kills]);
  }
  const again = new Game({ map: 0 });
  const p = new Planner(again);
  while (!again.over) { p.act(); again.step(); }
  assert.deepEqual([again.lives, again.gold, again.stats.kills], results[0]);
});

// ------------------------------------------------------------------ online co-op (two players)
test('co-op: two purses share income, towers belong to who built them, a leaver hands over', () => {
  const g = new Game({ map: 0, players: 2 });
  const start = Math.round(MAPS[0].gold * COOP.share);
  assert.deepEqual(g.purse, [start, start]);
  const free = [];
  for (let y = 0; y < H && free.length < 2; y++) for (let x = 0; x < W && free.length < 2; x++) if (g.canBuild(x, y)) free.push([x, y]);
  const a = g.build('pulse', free[0][0], free[0][1], 0);
  assert.ok(a && a.owner === 0);
  assert.equal(g.purse[0], start - TOWERS.pulse.levels[0].cost);
  assert.equal(g.purse[1], start, "player 1's gold is untouched");
  assert.equal(g.upgrade(a, 1), false, 'only the owner upgrades');
  assert.equal(g.sell(a, 1), 0, 'only the owner sells');
  const before = [...g.purse];
  g.earn(10);
  assert.deepEqual(g.purse, before.map((v) => v + Math.round(10 * COOP.share)));
  g.adopt(0, 1);
  assert.equal(a.owner, 1);
  assert.equal(g.purse[0], 0);
  assert.ok(g.upgrade(a, 1) || g.purse[1] < g.cost('pulse', 1));
  const kept = g.purse[1];
  g.earn(10);
  assert.equal(g.purse[0], 0, 'the leaver earns nothing more');
  assert.equal(g.purse[1], kept + 2 * Math.round(10 * COOP.share), "the one who stays gets the leaver's share too");
});

test('co-op: the same actions give the same game (online lockstep relies on it)', () => {
  const play = () => {
    const g = new Game({ map: 1, players: 2 });
    const bots = [0, 1].map((owner) => new Planner(g, { owner, eager: true }));
    const hashes = [];
    while (!g.over && g.time < 3600) { for (const b of bots) b.act(); g.step(); if (Math.round(g.time * 60) % 600 === 0) hashes.push(g.hash()); }
    return { hashes, won: g.won, lives: g.lives, purse: g.purse };
  };
  assert.deepEqual(play(), play());
});

test('co-op balance: two auto-players win Glow Valley with tougher enemies', () => {
  const g = new Game({ map: 0, players: 2 });
  const bots = [0, 1].map((owner) => new Planner(g, { owner }));
  while (!g.over && g.time < 3600) { for (const b of bots) b.act(); g.step(); }
  assert.ok(g.won, `co-op auto-players lost at wave ${g.wave}`);
  assert.ok(g.towers.some((t) => t.owner === 0) && g.towers.some((t) => t.owner === 1), 'both players built');
});

test('co-op online auto-players start the first wave on every map (no stall when both purses run dry)', () => {
  for (let map = 0; map < MAPS.length; map++) {
    const g = new Game({ map, players: 2 });
    const queue = [];                      // actions land 6 ticks later, as through the server
    let tick = 0;
    const bots = [0, 1].map((owner) => new Planner(g, { owner, eager: true, send: (a) => queue.push({ at: tick + 6, owner, a }) }));
    while (g.wave === 0 && tick < 60 * 120) {
      for (const b of bots) b.act();
      for (let i = queue.length - 1; i >= 0; i--) {
        const { at, owner, a } = queue[i];
        if (tick < at) continue;
        queue.splice(i, 1);
        if (a.op === 'build') g.build(a.kind, a.x, a.y, owner);
        else if (a.op === 'up') g.upgrade(g.towerById(a.id), owner);
        else if (a.op === 'wave') g.callWave(owner);
      }
      g.step(); tick++;
    }
    assert.ok(g.wave > 0, `${MAPS[map].name}: wave 1 never started (towers ${g.towers.length}, purses ${g.purse})`);
  }
});
