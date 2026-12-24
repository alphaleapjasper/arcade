// Property tests for what each game keeps when a run ends: node --test tests/save-props.test.js
// Two promises, checked over random sequences of finished runs:
//   1. a finished run always counts: every result is added exactly once, and is still there after a reload;
//   2. a best never goes down: no later run, good or bad, lowers a best score, stars, a Full Combo or a streak record.
import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';

// The saves use localStorage; give Node a small one.
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
};

const { load } = await import('../src/shared/store.js');
const { Save: Charge } = await import('../src/charge/save.js');
const { Save: Fuse } = await import('../src/fuse/save.js');
const { Save: Racer } = await import('../src/racer/save.js');
const { Save: Guard } = await import('../src/guard/save.js');
const { MAPS } = await import('../src/guard/rules.js');
const { mergeBest } = await import('../src/pulse/best.js');

const RUNS = +(process.env.RUNS || 300);
const clone = (o) => structuredClone(o);

test('Charge: every won level counts once, and a level\'s stars never go down', () => {
  const level = fc.integer({ min: 1, max: 100 });
  const event = fc.oneof(
    fc.record({ kind: fc.constant('win'), n: level, moves: fc.integer({ min: 8, max: 40 }), extra: fc.boolean() }).chain((e) =>
      fc.integer({ min: 0, max: e.moves + (e.extra ? 3 : 0) - 1 }).map((used) => ({ ...e, left: e.moves + (e.extra ? 3 : 0) - used }))),
    fc.constant({ kind: 'loss' }),
  );
  fc.assert(fc.property(fc.array(event, { maxLength: 60 }), (events) => {
    Charge.reset();
    for (const e of events) {
      const before = clone(Charge.data);
      if (e.kind === 'loss') {
        Charge.recordLoss();
        assert.equal(Charge.data.streak, 0);
        assert.deepEqual(Charge.data.stars, before.stars);
        continue;
      }
      const res = Charge.recordWin(e.n, e.left, e.moves);
      assert.ok(res.stars >= 1 && res.stars <= 3);
      assert.equal(Charge.stars(e.n), Math.max(before.stars[e.n - 1] | 0, res.stars), 'the level keeps its best stars');
      for (let i = 0; i < 100; i++) assert.ok((Charge.data.stars[i] | 0) >= (before.stars[i] | 0), `level ${i + 1} lost stars`);
      assert.equal(Charge.data.streak, before.streak + 1, 'a win adds one to the streak');
      // the chest only ever holds less than a full chest, and each star gained goes in once
      const gained = (Charge.stars(e.n)) - (before.stars[e.n - 1] | 0);
      assert.equal(Charge.data.chest + res.chests * 9, before.chest + gained);
      assert.deepEqual(load('charge.save', {}), Charge.data, 'saved to the device');
    }
  }), { numRuns: RUNS });
});

test('Charge: the furthest level you can start never goes backwards', () => {
  fc.assert(fc.property(fc.array(fc.record({ n: fc.integer({ min: 1, max: 100 }), left: fc.integer({ min: 0, max: 20 }) }), { maxLength: 80 }), (wins) => {
    Charge.reset();
    let open = Charge.unlocked();
    for (const w of wins) {
      // you can only win a level that's open
      const n = Math.min(w.n, Charge.unlocked());
      Charge.recordWin(n, w.left, 20);
      assert.ok(Charge.unlocked() >= open);
      open = Charge.unlocked();
    }
  }), { numRuns: RUNS });
});

test('Fuse: every finished match counts once, and records never go down', () => {
  const match = fc.record({
    won: fc.boolean(), rounds: fc.integer({ min: 0, max: 5 }), kos: fc.integer({ min: 0, max: 30 }),
    level: fc.constantFrom('easy', 'normal', 'hard'),
  });
  fc.assert(fc.property(fc.array(match, { maxLength: 60 }), (matches) => {
    Fuse.reset();
    for (const m of matches) {
      const b = clone(Fuse.data);
      const res = Fuse.finishMatch(m);
      const d = Fuse.data;
      assert.equal(d.matches, b.matches + 1);
      assert.equal(d.wins, b.wins + (m.won ? 1 : 0));
      assert.equal(d.rounds, b.rounds + m.rounds);
      assert.equal(d.kos, b.kos + m.kos);
      assert.equal(d.streak, m.won ? b.streak + 1 : 0);
      assert.equal(res.streak, d.streak);
      assert.ok(d.bestStreak >= b.bestStreak && d.bestStreak >= d.streak);
      for (const l of ['easy', 'normal', 'hard']) assert.equal(d.beat[l], b.beat[l] + (m.won && m.level === l ? 1 : 0));
      assert.deepEqual(load('fuse', {}), d, 'saved to the device');
    }
  }), { numRuns: RUNS });
});

test('Skyline Rush: every run counts once, and the best score and longest run never go down', () => {
  const run = fc.record({
    score: fc.integer({ min: 0, max: 200000 }), dist: fc.integer({ min: 0, max: 20000 }),
    near: fc.nat(60), cells: fc.nat(200), boosts: fc.nat(30), jumps: fc.nat(30), smash: fc.nat(40),
  });
  fc.assert(fc.property(fc.array(run, { maxLength: 60 }), (runs) => {
    Racer.reset();
    for (const r of runs) {
      const b = clone(Racer.data);
      const res = Racer.finishRun(r);
      const d = Racer.data;
      assert.equal(d.runs, b.runs + 1);
      assert.equal(d.totalDist, b.totalDist + r.dist);
      assert.equal(d.best, Math.max(b.best, r.score));
      assert.equal(d.bestDist, Math.max(b.bestDist, r.dist));
      assert.equal(res.best, r.score > b.best);
      assert.ok(d.done >= b.done, 'missions completed never go down');
      assert.equal(d.done, b.done + res.completed.length);
      assert.ok(Racer.unlockedSkins().length >= SkinsBefore(b), 'unlocked colours stay unlocked');
      assert.deepEqual(load('racer', {}), d, 'saved to the device');
    }
  }), { numRuns: RUNS });
  function SkinsBefore(b) { const saved = Racer.data; Racer.data = b; const n = Racer.unlockedSkins().length; Racer.data = saved; return n; }
});

test('Glowguard: every game counts once, a map\'s stars never go down, and unlocked maps stay unlocked', () => {
  const game = fc.record({ i: fc.integer({ min: 0, max: MAPS.length - 1 }), won: fc.boolean(), stars: fc.integer({ min: 1, max: 3 }), kills: fc.nat(500) });
  fc.assert(fc.property(fc.array(game, { maxLength: 60 }), (games) => {
    Guard.reset();
    for (const g of games) {
      const b = clone(Guard.data);
      const open = MAPS.map((_, i) => Guard.unlocked(i));
      const was = Guard.stars(g.i);
      const res = Guard.finish(g.i, { won: g.won, stars: g.won ? g.stars : 0, kills: g.kills });
      const d = Guard.data;
      assert.equal(d.played, b.played + 1);
      assert.equal(d.won, b.won + (g.won ? 1 : 0));
      assert.equal(d.kills, b.kills + g.kills);
      MAPS.forEach((m, i) => {
        assert.ok((d.stars[m.id] | 0) >= (b.stars[m.id] | 0), `${m.id} lost stars`);
        if (open[i]) assert.ok(Guard.unlocked(i), `${m.id} locked again`);
      });
      if (g.won) assert.equal(Guard.stars(g.i), Math.max(was, g.stars));
      assert.equal(res.best, g.won && g.stars > was);
      assert.deepEqual(load('guard', {}), d, 'saved to the device');
    }
  }), { numRuns: RUNS });
});

// A Pulse result as the judge makes it: stars come from accuracy, the score also counts Fever's
// double points, so a run can score higher than an earlier one with fewer stars or a miss.
const pulseResult = fc.record({
  score: fc.integer({ min: 0, max: 1e6 }), accuracy: fc.double({ min: 0, max: 1, noNaN: true }),
  miss: fc.boolean(), perfectAll: fc.boolean(), failed: fc.boolean(),
}).map(({ score, accuracy, miss, perfectAll, failed }) => {
  const fullCombo = !miss, allPerfect = fullCombo && perfectAll;
  const stars = failed ? 0 : accuracy >= 0.95 ? 3 : accuracy >= 0.9 ? 2 : 1;
  const grade = failed ? 'F' : allPerfect ? 'P' : accuracy >= 0.95 ? 'S' : accuracy >= 0.9 ? 'A' : 'B';
  return { score, accuracy, grade, stars, fullCombo, allPerfect, failed };
});

test('Pulse: a song\'s best score, stars, Full Combo and All Perfect never go down', () => {
  fc.assert(fc.property(fc.array(pulseResult, { maxLength: 40 }), (results) => {
    let rec = undefined;
    for (const r of results) {
      const before = rec;
      const { record, isNew } = mergeBest(rec, r);
      rec = record ?? undefined;
      if (r.failed) { assert.deepEqual(rec, before, 'a failed run changes nothing'); assert.equal(isNew, false); continue; }
      assert.ok(rec, 'a cleared song has a record');
      assert.equal(isNew, !before || r.score > before.score, 'NEW BEST means a higher score');
      assert.equal(rec.score, Math.max(before?.score ?? -1, r.score));
      assert.ok(rec.stars >= (before?.stars | 0) && rec.stars >= r.stars, 'stars never go down');
      if (before?.fc || r.fullCombo) assert.equal(rec.fc, true, 'a Full Combo is kept');
      if (before?.ap || r.allPerfect) assert.equal(rec.ap, true, 'an All Perfect is kept');
      if (isNew) assert.equal(rec.grade, r.grade, 'the grade goes with the top score');
    }
  }), { numRuns: RUNS });
});
