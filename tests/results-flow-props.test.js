// Property tests for the order of events around a game's end: node --test tests/results-flow-props.test.js
//
// "A finished run always counts": once a run's result is final (the match-winning round ends, the last
// goal is met, the last note is judged, the car wrecks), no ordering of pause, resume, quit, restart,
// Back, hiding the tab, closing the page or waiting may lose it or count it twice.
//
// The games' screens need WebGL, so these tests run small models of each game's end flow in Node.
// Each model copies its main.js guards and timers line for line (the functions named in the comments)
// and saves through the game's real Save code. `fixed: false` is the flow before this change and must
// fail with the bug it had; `fixed: true` is the flow now and must hold for every ordering.
import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
};
const { Save: Fuse } = await import('../src/fuse/save.js');
const { Save: Racer } = await import('../src/racer/save.js');
const { mergeBest } = await import('../src/pulse/best.js');

const RUNS = +(process.env.RUNS || 500);
const EVENTS = ['pause', 'resume', 'quit', 'restart', 'back', 'escape', 'hide', 'show', 'unload'];
const event = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(...EVENTS) },
  { weight: 2, arbitrary: fc.integer({ min: 1, max: 40 }).map((n) => n / 20) },   // wait 0.05 to 2 s
);
const orderings = fc.array(event, { maxLength: 8 });

/** Play the events, then let the game run on (unpaused) until the results would show. */
function drive(flow, events) {
  for (const e of events) {
    if (flow.unloaded) break;
    if (typeof e === 'number') flow.tick(e); else flow[e]?.();
  }
  if (!flow.unloaded) { flow.show?.(); flow.resume?.(); for (let k = 0; k < 200; k++) flow.tick(0.05); }
}

function check(name, make, counted) {
  const run = (fixed) => fc.check(fc.property(orderings, (events) => {
    const flow = make(fixed);
    drive(flow, events);
    const n = counted(flow);
    if (n !== 1) throw new Error(`${name}: counted ${n} times after ${JSON.stringify(events)}`);
  }), { numRuns: RUNS, seed: 42 });
  /** How many times one given ordering counted the run. */
  run.once = (fixed, events) => { const flow = make(fixed); drive(flow, events); return counted(flow); };
  return run;
}

// ------------------------------------------------------------------ Fuse (fuse/main.js)
// endRound: phase 'after' for 2.8 s; then endMatch saves and shows results. pause() works in any
// phase but 'done'; #quit (leave) and #restart (startMatch) are on the pause card; Back pauses/resumes;
// the page pauses when hidden.
function fuseFlow(fixed) {
  Fuse.reset();
  const f = {
    screen: 'hud', phase: 'play', afterT: 0, match: { wins: [0, 0, 0, 0], kos: [0, 0, 0, 0], target: 1, level: 'normal', counted: null }, unloaded: false,
    countMatch() {                                   // countMatch()
      if (this.match.counted) return this.match.counted;
      return (this.match.counted = Fuse.finishMatch({ won: true, rounds: this.match.wins[0], kos: 0, level: 'normal' }));
    },
    endRound() {                                     // endRound(winner = you), the round that takes the match
      this.phase = 'after'; this.afterT = 2.8; this.match.wins[0]++;
      if (fixed && Math.max(...this.match.wins) >= this.match.target) this.countMatch();
    },
    endMatch() { this.phase = 'done'; this.countMatch(); this.screen = 'over'; },
    tick(dt) {
      if (this.screen !== 'hud' || !this.match) return;
      if (this.phase === 'after' && (this.afterT -= dt) <= 0) this.endMatch();
    },
    pause() { if (this.screen === 'hud' && this.phase !== 'done') this.screen = 'paused'; },
    resume() { if (this.screen === 'paused') this.screen = 'hud'; },
    quit() { if (this.screen === 'paused') { this.match = null; this.screen = 'setup'; } },
    restart() { if (this.screen === 'paused') { this.match = { wins: [0, 0, 0, 0], kos: [0, 0, 0, 0], target: 1, counted: null }; this.phase = 'play'; this.screen = 'hud'; } },
    back() { if (this.screen === 'hud') this.pause(); else if (this.screen === 'paused') this.resume(); },
    escape() { this.back(); },
    hide() { this.pause(); },
    unload() { this.unloaded = true; },
  };
  f.endRound();
  return f;
}
const fuseCheck = check('Fuse', fuseFlow, () => Fuse.data.matches);

test('Fuse: before this change, pausing during the match-winning round\'s banner could lose the match', () => {
  const r = fuseCheck(false);
  assert.ok(r.failed, 'expected the old flow to lose a match');
  console.log('  old Fuse flow, smallest failing order:', JSON.stringify(r.counterexample[0]));
  assert.equal(fuseCheck.once(false, ["pause", "quit"]), 0, 'old flow: ["pause", "quit"] loses it');
  assert.equal(fuseCheck.once(true, ["pause", "quit"]), 1, 'new flow: ["pause", "quit"] counts it');
});
test('Fuse: a decided match always counts, once, whatever happens during its banner', () => {
  const r = fuseCheck(true);
  assert.ok(!r.failed, r.errorInstance?.message);
});

// ------------------------------------------------------------------ Pulse (pulse/main.js)
// After the last note is judged, finish() runs 1.6 s later and saved the best. In that tail, pause()
// still works (screen 'play', run not ended); the pause card's Quit (quitToSelect) and Retry
// (startPlay) drop the run; Back pauses; hiding the tab or losing focus pauses.
function pulseFlow(fixed) {
  mem.delete('arcade.pulse.best');
  const result = { score: 912345, accuracy: 0.96, grade: 'S', stars: 3, fullCombo: true, allPerfect: false, failed: false };
  const p = {
    screen: 'play', run: { tail: 1.6, ended: false, counted: null, judged: true }, best: undefined, saves: 0, unloaded: false,
    commit() {
      if (!this.run || this.run.counted) return;
      this.run.counted = mergeBest(this.best, result);
      this.best = this.run.counted.record; this.saves++;
    },
    finish() { if (!this.run || this.run.ended) return; this.run.ended = true; if (fixed) this.commit(); else { this.best = mergeBest(this.best, result).record; this.saves++; } this.screen = 'results'; },
    tick(dt) {
      if (this.screen !== 'play' || !this.run || this.run.ended) return;
      if (fixed && this.run.judged) this.commit();  // judge.finished: every note judged
      if ((this.run.tail -= dt) < 0) this.finish();
    },
    pause() { if (this.screen === 'play' && this.run && !this.run.ended) this.screen = 'paused'; },
    resume() { if (this.screen === 'paused') this.screen = 'play'; },
    quit() { if (this.screen === 'paused') { this.run = null; this.screen = 'select'; } },
    restart() { if (this.screen === 'paused') { this.run = { tail: 999, ended: false, counted: null, judged: false }; this.screen = 'play'; } },
    back() { if (this.screen === 'play') this.pause(); else if (this.screen === 'paused') this.resume(); },
    escape() { this.pause(); },
    hide() { this.pause(); },
    unload() { this.unloaded = true; },
  };
  p.tick(0.016);                                    // the frame where the last note is judged
  return p;
}
const pulseCheck = check('Pulse', pulseFlow, (p) => p.saves);

test('Pulse: before this change, quitting from pause in the last 1.6 s of a song lost the score', () => {
  const r = pulseCheck(false);
  assert.ok(r.failed, 'expected the old flow to lose a score');
  console.log('  old Pulse flow, smallest failing order:', JSON.stringify(r.counterexample[0]));
  assert.equal(pulseCheck.once(false, ["pause", "quit"]), 0, 'old flow: ["pause", "quit"] loses it');
  assert.equal(pulseCheck.once(true, ["pause", "quit"]), 1, 'new flow: ["pause", "quit"] counts it');
});
test('Pulse: a song whose notes are all judged always counts, once', () => {
  const r = pulseCheck(true);
  assert.ok(!r.failed, r.errorInstance?.message);
});

// ------------------------------------------------------------------ Skyline Rush (racer/main.js)
// wreck() sets state 'wreck'; 1.7 s of crash later (world time, which stops while hidden or paused)
// gameOver() saved the run. pause() needs state 'play', so it can't pause a crash; Back pauses only
// through pause(); hiding the tab stops the frames, and the phone may then close the page.
function racerFlow(fixed) {
  Racer.reset();
  const sum = { score: 4321, dist: 900, near: 2, cells: 3, boosts: 1, jumps: 0, smash: 0 };
  const r = {
    screen: 'hud', state: 'wreck', wreckT: 0, counted: null, hidden: false, unloaded: false,
    countRun() { if (!this.counted) this.counted = Racer.finishRun(sum); },
    tick(dt) {
      if (this.hidden || this.screen !== 'hud') return;
      if (this.state === 'wreck' && (this.wreckT += dt) > 1.7) { this.state = 'over'; if (fixed) this.countRun(); else Racer.finishRun(sum); this.screen = 'over'; }
    },
    pause() { if (this.screen === 'hud' && this.state === 'play') this.screen = 'paused'; },
    back() { if (this.screen === 'hud') this.pause(); },
    escape() { this.pause(); },
    hide() { this.hidden = true; this.pause(); if (fixed && this.state === 'wreck') this.countRun(); },
    show() { this.hidden = false; },
    unload() { if (fixed && this.state === 'wreck') this.countRun(); this.unloaded = true; },  // pagehide
  };
  return r;
}
const racerCheck = check('Skyline Rush', racerFlow, () => Racer.data.runs);

test('Skyline Rush: before this change, closing the page during the 1.7 s crash lost the run', () => {
  const r = racerCheck(false);
  assert.ok(r.failed, 'expected the old flow to lose a run');
  console.log('  old Skyline Rush flow, smallest failing order:', JSON.stringify(r.counterexample[0]));
  assert.equal(racerCheck.once(false, ["hide", "unload"]), 0, 'old flow: ["hide", "unload"] loses it');
  assert.equal(racerCheck.once(true, ["hide", "unload"]), 1, 'new flow: ["hide", "unload"] counts it');
});
test('Skyline Rush: a wrecked run always counts, once, even if the page closes mid-crash', () => {
  const r = racerCheck(true);
  assert.ok(!r.failed, r.errorInstance?.message);
});
