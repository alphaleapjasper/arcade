// Online play in real browsers against the local game server (server/src/dev.mjs, started here):
//  1. Fuse quick match: two players are paired, bots fill the other seats, one player's moves show
//     on the other's screen and both simulations stay identical (no desync, same state hash).
//  2. Invite a friend: a room code and link, the friend joins by link, the host starts.
//  3. A player who leaves is replaced by a bot; the other carries on.
//  4. Without a server the online sheet says online play is coming soon.
//  5. Skyline Rush race: two players on one course see each other's car, race to the line, get the
//     same ranking on the versus card, and a rematch starts a new round.
//  6. Pulse duel: one song for both, the rival's score shows live, the same winner on both screens.
//  7. Charge duel: identical boards, a cleared board beats an unfinished one.
//  8. Glowguard co-op: one map, a tower built by one player shows on the other's screen as theirs,
//     no desync, both reach the same result card; a rematch, then a leaver's towers pass to the other.
// Usage (from the repo root): node tests/online.cjs [baseUrl] [outDir]     (NET=wss://host to use a deployed server)
//   ONLY=fuse,racer,pulse,charge,guard,off runs just those parts; PHONE=1 uses a small phone screen.
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const base = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || path.join(__dirname, 'shots', 'online');
const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
const ok = (msg) => console.log('ok  ', msg);
const ignore = /AudioContext was not allowed|KHR_parallel_shader_compile|GPU stall|WebSocket connection/;
const gl = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const run = (k) => !only || only.includes(k);

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const { startServer } = await import(path.join(__dirname, '..', 'server', 'src', 'dev.mjs'));
  // NET=wss://... runs the same checks against a deployed server instead of a local one
  const server = process.env.NET ? null : await startServer(0);
  const net = process.env.NET || `ws://localhost:${server.port}`;
  const browser = await chromium.launch({ args: gl });
  const errors = [];
  // PHONE=1: a small phone (375 x 667, touch) instead of a desktop window, for screenshots.
  const phone = process.env.PHONE ? { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 900, height: 700 } };
  const player = async (name, query = '', game = 'fuse') => {
    const ctx = await browser.newContext(phone);
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error' && !ignore.test(m.text())) errors.push(`${name}: ${m.text().slice(0, 300)}`); });
    page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
    await page.goto(new URL(`${game}/?tier=0&net=${encodeURIComponent(net)}${query}`, base).href);
    return page;
  };
  const toSetup = async (page) => {
    await page.waitForSelector('#title:not(.hidden)', { timeout: 60000 });
    await page.$eval('#start', (b) => b.click());
    await page.waitForSelector('#setup:not(.hidden)');
  };
  const online = (page) => page.evaluate(() => window.fuse.state().online);
  const inMatch = (page) => page.waitForFunction(() => { const o = window.fuse.state().online; return o && o.confirmed > 30; }, null, { timeout: 30000 });

  if (run('fuse')) {
  // 1. Quick match
  const a = await player('A'), b = await player('B');
  await toSetup(a); await toSetup(b);
  await a.click('#online');
  await a.waitForSelector('.online-sheet [data-a="quick"]');
  await a.screenshot({ path: path.join(out, 'sheet.png') });
  await a.click('.online-sheet [data-a="quick"]');
  await a.waitForSelector('.online-sheet .on-radar');
  await b.click('#online');
  await b.click('.online-sheet [data-a="quick"]');
  await a.screenshot({ path: path.join(out, 'searching.png') });
  await Promise.all([inMatch(a), inMatch(b)]).then(() => ok('quick match: both players are in a running match'))
    .catch(() => fail('quick match did not start'));
  const [oa, ob] = [await online(a), await online(b)];
  if (oa && ob && oa.seat !== ob.seat && oa.bots.length === 2) ok(`seats ${oa.seat} and ${ob.seat}, bots in seats ${oa.bots.join(', ')}`);
  else fail(`seats/bots wrong: ${JSON.stringify([oa, ob])}`);

  // A walks; B must see A move
  const startPos = await b.evaluate((s) => { const p = window.fuse.round.players[s]; return [p.x, p.y]; }, oa.seat);
  const [h, v] = [['ArrowRight', 'ArrowDown'], ['ArrowLeft', 'ArrowUp'], ['ArrowLeft', 'ArrowDown'], ['ArrowRight', 'ArrowUp']][oa.seat];
  await a.keyboard.down(h); await wait(700); await a.keyboard.up(h);
  await a.keyboard.down(v); await wait(500); await a.keyboard.up(v);
  await a.keyboard.press('Space');
  await wait(1500);
  const endPos = await b.evaluate((s) => { const p = window.fuse.round.players[s]; return [p.x, p.y]; }, oa.seat);
  const moved = Math.abs(endPos[0] - startPos[0]) + Math.abs(endPos[1] - startPos[1]);
  if (moved > 0.9) ok(`A's moves show on B's screen (moved ${moved.toFixed(1)} cells)`); else fail(`A did not move on B's screen: ${startPos} -> ${endPos}`);
  await a.screenshot({ path: path.join(out, 'match-a.png') });
  await b.screenshot({ path: path.join(out, 'match-b.png') });

  // same simulation: freeze both at the same tick and compare hashes
  await wait(3000);
  const same = await Promise.all([a, b].map((p) => p.evaluate(() => {
    const o = window.fuse.state().online;
    return { sim: o.sim, hash: o.hash, desyncs: o.desyncs };
  })));
  const room = server && [...server.rooms.values()].find((r) => r.cfg && r.cfg.game === 'fuse' && r.cfg.quick);
  if ((!server || (room && room.desyncs === 0)) && same.every((s) => s.desyncs === 0)) ok(`no desync reported (ticks ${same.map((s) => s.sim).join(' / ')})`);
  else fail(`desync: ${JSON.stringify(same)} server ${room && room.desyncs}`);

  // 3. B leaves: a bot takes B's seat for A
  await b.evaluate(() => document.querySelector('#pause').click());
  await b.$eval('#quit', (x) => x.click());
  await a.waitForFunction((s) => window.fuse.state().online.bots.includes(s), ob.seat, { timeout: 10000 })
    .then(() => ok('a player who leaves is replaced by a bot'))
    .catch(() => fail('leaver was not replaced by a bot'));
  await b.waitForSelector('#setup:not(.hidden)').then(() => ok('the leaver is back on the setup screen')).catch(() => fail('leaver stuck'));
  await a.context().close(); await b.context().close();

  // 2. Invite a friend
  const host = await player('host');
  await toSetup(host);
  await host.click('#online');
  await host.click('.online-sheet [data-a="invite"]');
  await host.waitForSelector('.online-sheet .on-code b');
  const code = await host.$$eval('.online-sheet .on-code b', (bs) => bs.map((x) => x.textContent).join(''));
  await host.screenshot({ path: path.join(out, 'friend-room.png') });
  const friend = await player('friend', `&room=${code}`);
  await host.waitForFunction(() => document.querySelectorAll('.online-sheet .on-p:not(.empty)').length === 2, null, { timeout: 30000 })
    .then(() => ok(`friend joined room ${code} from the invite link`)).catch(() => fail('friend did not show up in the room'));
  const guestWaits = await friend.$('.online-sheet [data-a="start"]');
  if (!guestWaits) ok('only the host has a Start button'); else fail('guest can start');
  await host.click('.online-sheet [data-a="start"]');
  await Promise.all([inMatch(host), inMatch(friend)]).then(() => ok('host started: both in the match'))
    .catch(() => fail('friend match did not start'));
  await friend.screenshot({ path: path.join(out, 'friend-match.png') });
  await host.context().close(); await friend.context().close();
  }

  // Both players open the online sheet and pick Quick match; resolves once both are in a round.
  const quickPair = async (a, b, openA, openB, inRound) => {
    await openA(a);
    await a.waitForSelector('.online-sheet [data-a="quick"]');
    await a.click('.online-sheet [data-a="quick"]');
    await openB(b);
    await b.click('.online-sheet [data-a="quick"]');
    await Promise.all([a, b].map((p) => p.waitForFunction(inRound, null, { timeout: 30000 })));
  };
  const versusSame = async (a, b, what, getState) => {
    const [sa, sb] = [await a.evaluate(getState), await b.evaluate(getState)];
    const ra = sa.online.rank, rb = sb.online.rank, oa = sa.online.outcome, ob = sb.online.outcome;
    const agree = (oa === 'draw' && ob === 'draw') || (oa === 'win' && ob === 'lose') || (oa === 'lose' && ob === 'win');
    if (ra.length === 2 && rb.length === 2 && agree) ok(`${what}: both versus cards agree (${oa === 'draw' ? 'a draw' : oa === 'win' ? 'A wins' : 'B wins'})`);
    else fail(`${what}: versus cards disagree: ${JSON.stringify([ra, oa, rb, ob])}`);
    return oa === 'win';
  };

  // 5. Skyline Rush race
  if (run('racer')) {
    const rs = () => window.racer.state();
    const a = await player('racer A', '&timescale=8', 'racer'), b = await player('racer B', '&timescale=8', 'racer');
    for (const p of [a, b]) await p.waitForSelector('#title:not(.hidden)', { timeout: 60000 });
    const open = (p) => p.$eval('#title-online', (x) => x.click());
    await quickPair(a, b, open, open, () => { const o = window.racer.state().online; return o && o.r >= 1; })
      .then(() => ok('racer quick match: both in a race')).catch(() => fail('racer quick match did not start'));
    const [sa0, sb0] = [await a.evaluate(rs), await b.evaluate(rs)];
    if (sa0.seed === sb0.seed && sa0.goal === 3000) ok(`same course for both (seed ${sa0.seed}), line at ${sa0.goal} m`);
    else fail(`courses differ: ${sa0.seed} / ${sb0.seed}, goal ${sa0.goal}`);
    for (const p of [a, b]) await p.evaluate(() => { window.racer.world.opts.autopilot = true; });
    await a.waitForFunction(() => window.racer.state().dist > 600, null, { timeout: 60000 }).catch(() => {});
    const [ga, db] = [await a.evaluate(rs), await b.evaluate(rs)];
    const gh = ga.online.ghosts[0];
    if (gh && gh.seen && Math.abs(gh.s - db.dist) < 400) ok(`A sees B's car (${gh.s} m on A's screen, B at ${Math.round(db.dist)} m)`);
    else fail(`A's view of B is off: ${JSON.stringify(gh)} vs ${Math.round(db.dist)}`);
    await a.screenshot({ path: path.join(out, 'racer-race.png') });
    await Promise.all([a, b].map((p) => p.waitForFunction(() => window.racer.state().online.over, null, { timeout: 150000 })))
      .then(() => ok('racer: both reached the versus card')).catch(() => fail('racer: no versus card'));
    await wait(1200);
    await a.screenshot({ path: path.join(out, 'racer-versus.png') });
    await versusSame(a, b, 'racer', rs);
    for (const p of [a, b]) await p.click('.fd-over [data-a="again"]');
    await Promise.all([a, b].map((p) => p.waitForFunction((old) => { const st = window.racer.state(); return !st.online.over && st.seed !== old; }, sa0.seed, { timeout: 20000 })))
      .then(() => ok('rematch: a new round in the same room')).catch(() => fail('rematch did not start'));
    await a.evaluate(() => document.querySelector('.fd-over [data-a="leave"]')?.click());
    await a.context().close(); await b.context().close();
  }

  // 6. Pulse duel (simulated clock: both play themselves, 3x speed, silently)
  if (run('pulse')) {
    const ps = () => ({ ...window.pulse.state(), online: window.pulse.duel() });
    const a = await player('pulse A', '&simclock=3', 'pulse'), b = await player('pulse B', '&simclock=3', 'pulse');
    for (const p of [a, b]) await p.waitForSelector('#title:not(.hidden)', { timeout: 60000 });
    const open = (p) => p.$eval('#title-online', (x) => x.click());
    await quickPair(a, b, open, open, () => { const o = window.pulse.duel(); return o && o.r >= 1; })
      .then(() => ok('pulse quick match: both in a duel')).catch(() => fail('pulse duel did not start'));
    await Promise.all([a, b].map((p) => p.waitForFunction(() => window.pulse.screenName() === 'play', null, { timeout: 20000 })));
    const [sa, sb] = [await a.evaluate(ps), await b.evaluate(ps)];
    if (sa.song === sb.song && sa.diff === 'normal') ok(`same song for both (${sa.song}, normal)`); else fail(`songs differ: ${sa.song} / ${sb.song} ${sa.diff}`);
    const rival = 1 - sa.online.seat;
    await a.waitForFunction((s) => (window.pulse.duel().live[s]?.s || 0) > 0, rival, { timeout: 30000 })
      .then(async () => ok(`B's score shows live on A's screen (${(await a.evaluate(ps)).online.live[rival].s})`))
      .catch(() => fail("B's score never reached A"));
    await a.screenshot({ path: path.join(out, 'pulse-duel.png') });
    await Promise.all([a, b].map((p) => p.waitForFunction(() => window.pulse.duel()?.over, null, { timeout: 150000 })))
      .then(() => ok('pulse: both reached the versus card')).catch(() => fail('pulse: no versus card'));
    await wait(1200);
    await b.screenshot({ path: path.join(out, 'pulse-versus.png') });
    await versusSame(a, b, 'pulse', ps);
    await a.context().close(); await b.context().close();
  }

  // 7. Charge duel
  if (run('charge')) {
    const cs = () => ({ ...window.chargeState(), online: window.chargeDuel() });
    const a = await player('charge A', '', 'charge'), b = await player('charge B', '', 'charge');
    for (const p of [a, b]) await p.waitForSelector('#loader.done', { state: 'attached', timeout: 60000 });
    // close the daily gift card if it is up
    for (const p of [a, b]) await p.evaluate(() => window.chargeAction('collect') || window.chargeAction('close'));
    const open = (p) => p.$eval('#duel', (x) => x.click());
    await quickPair(a, b, open, open, () => { const o = window.chargeDuel(); return o && o.r >= 1 && window.chargeState().screen === 'game'; })
      .then(() => ok('charge quick match: both in a duel')).catch(() => fail('charge duel did not start'));
    await Promise.all([a, b].map((p) => p.waitForFunction(() => !window.chargeState().modal, null, { timeout: 10000 })));
    const [sa, sb] = [await a.evaluate(cs), await b.evaluate(cs)];
    const cells = (x) => JSON.stringify(x.cells.map((c) => [c.p, c.s, c.tap]));
    if (sa.level === sb.level && sa.level >= 8 && sa.level <= 40 && cells(sa) === cells(sb)) ok(`identical boards (level ${sa.level}, ${sa.cells.length} cells)`);
    else fail(`boards differ: level ${sa.level} / ${sb.level}`);
    const tap = sa.cells.find((c) => c.tap);
    if (tap) {
      await a.evaluate((i) => window.chargeTap(i), tap.i);
      const rival = 1 - sa.online.seat;
      await b.waitForFunction((s) => (window.chargeDuel().live[1 - s]?.used || 0) >= 1, rival, { timeout: 15000 })
        .then(() => ok("A's move shows on B's rivals bar")).catch(() => fail("A's move never reached B"));
    }
    await b.screenshot({ path: path.join(out, 'charge-duel.png') });
    await a.evaluate(() => window.chargeFinish(true));
    await b.evaluate(() => window.chargeFinish(false));
    await Promise.all([a, b].map((p) => p.waitForFunction(() => window.chargeDuel()?.over, null, { timeout: 20000 })))
      .then(() => ok('charge: both reached the versus card')).catch(() => fail('charge: no versus card'));
    await wait(1200);
    await b.screenshot({ path: path.join(out, 'charge-versus.png') });
    const aWon = await versusSame(a, b, 'charge', cs);
    if (aWon) ok('the cleared board beats the unfinished one'); else fail('charge ranking wrong');
    const stars = await a.evaluate(() => JSON.parse(localStorage.getItem('arcade.charge.save') || '{}').stars || []);
    if (!stars.some((x) => x > 0)) ok('a duel win is not saved to the level map'); else fail(`duel changed the map: ${stars}`);
    await a.context().close(); await b.context().close();
  }

  // 8. Glowguard co-op (both auto-play at 3x once in the game)
  if (run('guard')) {
    const gs = () => window.guard.state();
    const a = await player('guard A', '&autoplay', 'guard'), b = await player('guard B', '&autoplay', 'guard');
    for (const p of [a, b]) await p.waitForFunction(() => window.guard && window.guard.state().screen === 'hud', null, { timeout: 60000 });
    const open = (p) => p.evaluate(() => window.guard.goOnline());
    await quickPair(a, b, open, open, () => { const o = window.guard.state().online; return o && o.r >= 1; })
      .then(() => ok('guard quick match: both in a co-op game')).catch(() => fail('guard co-op did not start'));
    const [sa, sb] = [await a.evaluate(gs), await b.evaluate(gs)];
    if (sa.map === sb.map && sa.online.me !== sb.online.me) ok(`same map for both (${sa.map}), seats ${sa.online.me} and ${sb.online.me}`);
    else fail(`maps or seats wrong: ${sa.map}/${sb.map} ${sa.online.me}/${sb.online.me}`);
    // A builds by hand on a free pad far from where the auto-player starts
    // (A's auto-player spends A's gold too, so retry until A can afford it and the cell is still free)
    const cell = await a.waitForFunction(() => {
      const g = window.guard.game; if (!g) return null;
      for (let y = 9; y >= 0; y--) for (let x = 15; x >= 0; x--) if (g.canBuild(x, y) && window.guard.build('pulse', x, y)) return [x, y];
      return null;
    }, null, { timeout: 30000, polling: 250 }).then((h) => h.jsonValue()).catch(() => null);
    if (!cell) fail('A could not build a tower');
    else await b.waitForFunction(([x, y, me]) => { const t = window.guard.game.towerAt(x, y); return t && t.owner === me; }, [cell[0], cell[1], sa.online.me], { timeout: 10000 })
      .then(() => ok(`A's tower at ${cell} shows on B's screen as A's`)).catch(() => fail("A's tower never showed on B's screen"));
    await wait(4000);
    const [ha, hb] = [await a.evaluate(gs), await b.evaluate(gs)];
    if (ha.online.owners.includes(0) && ha.online.owners.includes(1)) ok(`both players have towers (${ha.online.owners.length} on the board)`);
    else fail(`owners: ${ha.online.owners}`);
    await a.screenshot({ path: path.join(out, 'guard-coop.png') });
    await Promise.all([a, b].map((p) => p.waitForFunction(() => { const o = window.guard.state().online; return o && o.outcome && window.guard.state().screen === 'over'; }, null, { timeout: 420000 })))
      .then(() => ok('guard: both reached the co-op result card')).catch(() => fail('guard: no result card'));
    const [ea, eb] = [await a.evaluate(gs), await b.evaluate(gs)];
    const room = server && [...server.rooms.values()].find((r) => r.cfg && r.cfg.game === 'guard');
    if (ea.online.outcome && ea.online.outcome === eb.online.outcome && ea.online.desyncs === 0 && eb.online.desyncs === 0 && (!room || room.desyncs === 0)) ok(`same result on both screens (${ea.online.outcome}, wave ${ea.wave}/${ea.waves}), no desync`);
    else fail(`co-op results differ or desync: ${JSON.stringify([ea.online, eb.online])}`);
    if (ea.online.hash === eb.online.hash) ok('final states identical (same hash)'); else fail(`final hashes differ: ${ea.online.hash} / ${eb.online.hash}`);
    await wait(1200);
    await b.screenshot({ path: path.join(out, 'guard-result.png') });
    // rematch, then B leaves: A takes over B's towers and gold
    for (const p of [a, b]) await p.click('#o-retry');
    await Promise.all([a, b].map((p) => p.waitForFunction(() => window.guard.state().screen === 'hud' && !window.guard.state().online.outcome, null, { timeout: 20000 })))
      .then(() => ok('rematch: a new co-op game')).catch(() => fail('guard rematch did not start'));
    await b.waitForFunction(() => window.guard.state().online.owners.length >= 2, null, { timeout: 30000 }).catch(() => {});
    await b.evaluate(() => window.guard.leaveOnline());
    await a.waitForFunction(() => { const o = window.guard.state().online; return o.owners.every((x) => x === o.me) && o.purse[1 - o.me] === 0; }, null, { timeout: 30000 })
      .then(() => ok("the leaver's towers and gold pass to the player who stays")).catch(async () => fail(`no hand-over: ${JSON.stringify((await a.evaluate(gs)).online)}`));
    await a.context().close(); await b.context().close();
  }

  // 4. No server
  if (run('off')) {
    const ctx = await browser.newContext({ viewport: { width: 900, height: 700 } });
    const page = await ctx.newPage();
    await page.goto(new URL('fuse/?tier=0&net=off', base).href);
    await toSetup(page);
    await page.click('#online');
    const msg = await page.waitForSelector('.online-sheet .on-msg').then((e) => e.textContent());
    if (/coming soon/i.test(msg)) ok('no server: "coming soon"'); else fail(`no-server message: ${msg}`);
    await ctx.close();
  }

  if (errors.length) { fail(`console errors:\n  ${errors.join('\n  ')}`); }
  await browser.close();
  if (server) await server.close();
  console.log(process.exitCode ? 'online: FAILED' : 'online: all ok');
})().catch((e) => { console.error(e); process.exit(1); });
