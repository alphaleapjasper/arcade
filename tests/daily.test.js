// Daily challenges (src/shared/daily.js): picks, progress, streaks. No browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POOL, picks, fresh, report, today, streakNow, dayKey, prevDay, DAILY_XP, streakBonus } from '../src/shared/daily.js';

const days = (from, n) => { const out = [from]; for (let i = 1; i < n; i++) { const [y, m, d] = out[i - 1].split('-').map(Number); out.push(dayKey(new Date(y, m - 1, d + 1, 12))); } return out; };

test('picks: three challenges for three different games, the same for everyone that day', () => {
  for (const day of days('2026-01-01', 400)) {
    const p = picks(day);
    assert.equal(p.length, 3);
    assert.equal(new Set(p.map((c) => c.game)).size, 3, day);
    assert.deepEqual(picks(day), p);
  }
  // every challenge comes up some day
  const seen = new Set(days('2026-01-01', 400).flatMap((d) => picks(d).map((c) => c.id)));
  assert.equal(seen.size, POOL.length);
  assert.notDeepEqual(picks('2026-03-01').map((c) => c.id), picks('2026-03-02').map((c) => c.id));
});

test('day keys: local dates, and the day before across months and years', () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(prevDay('2026-03-01'), '2026-02-28');
  assert.equal(prevDay('2025-01-01'), '2024-12-31');
});

/** Finish every challenge of a day with stats that meet each one. */
function finishDay(d, day) {
  let last;
  for (const c of picks(day)) last = report(d, day, c.game, { [c.stat]: c.need });
  return last;
}

test('progress: sums add up over runs, a max needs one run, only the right game counts', () => {
  const day = days('2026-02-01', 60).find((x) => picks(x).some((c) => c.mode === 'sum' && c.need > 1));
  const c = picks(day).find((x) => x.mode === 'sum' && x.need > 1);
  const d = fresh();
  assert.equal(report(d, day, c.game === 'fuse' ? 'pulse' : 'fuse', { [c.stat]: 999 }).completed.filter((x) => x.id === c.id).length, 0);
  const r1 = report(d, day, c.game, { [c.stat]: c.need - 1 });
  assert.equal(r1.completed.length, 0);
  assert.equal(today(d, day).find((x) => x.id === c.id).have, c.need - 1);
  const r2 = report(d, day, c.game, { [c.stat]: 1 });
  assert.deepEqual(r2.completed.map((x) => x.id), [c.id]);
  assert.ok(r2.xp >= DAILY_XP);
  assert.equal(report(d, day, c.game, { [c.stat]: 5 }).completed.length, 0, 'a challenge pays once');

  const dm = days('2026-02-01', 60).find((x) => picks(x).some((k) => k.mode === 'max' && k.need > 1));
  const m = picks(dm).find((k) => k.mode === 'max' && k.need > 1);
  const e = fresh();
  report(e, dm, m.game, { [m.stat]: m.need - 1 });
  report(e, dm, m.game, { [m.stat]: m.need - 1 });
  assert.equal(today(e, dm).find((k) => k.id === m.id).done, false, 'max: two short runs do not add up');
  assert.equal(report(e, dm, m.game, { [m.stat]: m.need }).completed.length, 1);
});

test('streak: all three on consecutive days grows it, a missed day starts again, bonus capped', () => {
  const list = days('2026-05-01', 10);
  const d = fresh();
  let r;
  for (let i = 0; i < 7; i++) {
    r = finishDay(d, list[i]);
    assert.equal(r.allDone, true);
    assert.equal(r.streak, i + 1);
    assert.equal(r.xp, DAILY_XP + streakBonus(i + 1));
  }
  assert.equal(streakBonus(7), 250);
  assert.equal(streakNow(d, list[7]), 7, 'still alive the next day');
  assert.equal(streakNow(d, list[8]), 0, 'gone after a missed day');
  r = finishDay(d, list[8]);
  assert.equal(r.streak, 1);
  // a new day clears progress but keeps the record
  assert.equal(today(d, list[9]).every((c) => !c.done && c.have === 0), true);
});
