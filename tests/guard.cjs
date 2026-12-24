// Glowguard in a browser: a whole map played by the auto-player reaches the results screen and
// saves its stars; a person's session (title, map choice, locked maps, pick a tower and build it
// with a click or two taps, select, upgrade, target, sell, call a wave early, speed, pause, leave)
// works on a desktop and a phone; no console errors.
// Usage (from the repo root): node tests/guard.cjs [baseUrl] [outDir]
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, devices } = require('playwright');

const base = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || path.join(__dirname, 'shots', 'guard');
const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'BAD '} ${msg}`); if (!ok) fail(msg); };
const ignore = /AudioContext was not allowed|KHR_parallel_shader_compile|GPU stall/;
const gl = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: gl });
  const errors = [];
  const watch = (page, name) => {
    page.on('console', (m) => { if (m.type() === 'error' && !ignore.test(m.text())) errors.push(`${name}: ${m.text().slice(0, 300)}`); });
    page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
  };

  // 1. A whole map, played by the auto-player and sped up: it must reach the results screen.
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    watch(page, 'autoplay');
    await page.goto(new URL('guard/?autoplay&map=0&timescale=25&tier=0', base).href);
    await page.waitForFunction(() => window.guard && window.guard.state().phase === 'play', null, { timeout: 60000 });
    const t0 = Date.now();
    await page.waitForFunction(() => window.guard.state().screen === 'over', null, { timeout: 400000, polling: 500 });
    const r = await page.evaluate(() => window.guard.state().last);
    check(r && r.won && r.stars >= 1 && r.wave === 15, `autoplay: Glow Valley ${r.won ? 'won' : 'lost'} on wave ${r.wave}, ${r.stars} stars, ${r.kills} kills, ${Math.round((Date.now() - t0) / 1000)} s`);
    await page.screenshot({ path: path.join(out, 'results.png') });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('arcade.guard')));
    check(saved && saved.stars.valley === r.stars && saved.won === 1, `result saved: ${JSON.stringify(saved && saved.stars)}`);
    check(await page.isVisible('#o-next'), 'Next map offered after a win');
    check(await page.waitForSelector('#o-next.g-pop.on', { timeout: 15000 }).then(() => true).catch(() => false), 'results end with Next map popped in');
    await page.close();
  }

  // 2. A person's session.
  for (const [name, opts] of [['desktop', { viewport: { width: 1280, height: 800 } }], ['phone', { ...devices['iPhone 13'], deviceScaleFactor: 1 }]]) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    watch(page, name);
    const phone = name === 'phone';
    const tap = async (x, y) => { if (phone) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); };
    await page.goto(new URL('guard/?tier=0', base).href);
    await page.waitForSelector('#title:not(.hidden)', { timeout: 60000 });
    await page.screenshot({ path: path.join(out, `${name}-title.png`) });
    await page.click('#start', { force: true });
    await page.waitForSelector('#maps:not(.hidden)');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(out, `${name}-maps.png`) });
    // a locked map does not start
    await page.click('.map-card[data-i="2"]', { force: true });
    await page.waitForTimeout(200);
    check(await page.evaluate(() => window.guard.state().screen === 'maps'), `${name}: a locked map stays locked`);
    await page.click('.map-card[data-i="0"]');
    await page.waitForFunction(() => window.guard.state().screen === 'hud' && window.guard.state().phase === 'play');
    const gold0 = await page.evaluate(() => window.guard.state().gold);

    // pick Pulse, build it next to the path (a click, or two taps on a phone)
    if (phone) await page.tap('.tw[data-kind="pulse"]'); else await page.keyboard.press('1');
    check(await page.evaluate(() => window.guard.state().armed === 'pulse'), `${name}: Pulse picked`);
    const [px, py] = await page.evaluate(() => window.guard.screenOf(4, 4));
    await tap(px, py);
    if (phone) {
      check(await page.evaluate(() => window.guard.state().towers === 0), 'phone: first tap only shows the tower');
      await tap(px, py);
    }
    let s = await page.evaluate(() => window.guard.state());
    check(s.towers === 1 && s.gold === gold0 - 60, `${name}: built a Pulse (gold ${gold0} → ${s.gold})`);
    // a tap on the path builds nothing
    const [qx, qy] = await page.evaluate(() => window.guard.screenOf(3, 4));
    await tap(qx, qy); if (phone) await tap(qx, qy);
    check(await page.evaluate(() => window.guard.state().towers === 1), `${name}: nothing built on the path`);

    // select the tower, upgrade it, change its target
    if (!phone) await page.keyboard.press('Escape');
    await tap(px, py);
    await page.waitForSelector('#panel:not(.hidden)');
    await page.click('#tp-up');
    s = await page.evaluate(() => ({ ...window.guard.state(), level: window.guard.game.towers[0].level, target: window.guard.game.towers[0].target }));
    check(s.level === 1 && s.gold === gold0 - 130, `${name}: upgraded to level 2 (gold ${s.gold})`);
    await page.click('#tp-target');
    check(await page.evaluate(() => window.guard.game.towers[0].target === 'last'), `${name}: target set to Last`);
    await page.screenshot({ path: path.join(out, `${name}-panel.png`) });

    // start, then call the next wave early for gold
    await page.click('#next', { force: true });
    await page.waitForFunction(() => window.guard.state().wave === 1 && window.guard.state().enemies > 0, null, { timeout: 20000 });
    await page.waitForTimeout(1500);
    const g1 = await page.evaluate(() => window.guard.state().gold);
    await page.click('#next', { force: true });
    s = await page.evaluate(() => window.guard.state());
    check(s.wave === 2 && s.gold > g1, `${name}: called wave 2 early (gold ${g1} → ${s.gold})`);
    await page.click('#speed');
    check(await page.evaluate(() => window.guard.state().speed === 2), `${name}: speed 2×`);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(out, `${name}-play.png`) });

    // sell it (the panel is still open from before; a tap on the chosen tower would close it)
    if (!(await page.isVisible('#panel'))) await tap(px, py);
    await page.waitForSelector('#panel:not(.hidden)');
    const g2 = await page.evaluate(() => window.guard.state().gold);
    await page.click('#tp-sell');
    s = await page.evaluate(() => window.guard.state());
    check(s.towers === 0 && s.gold >= g2 + Math.floor(130 * 0.7), `${name}: sold for ◆${s.gold - g2}`);

    // pause, resume, leave
    await page.click('#pause');
    await page.waitForSelector('#paused:not(.hidden)');
    const w0 = await page.evaluate(() => window.guard.game.time);
    await page.waitForTimeout(600);
    check(await page.evaluate((w) => window.guard.game.time === w, w0), `${name}: pause stops the game`);
    await page.click('#resume');
    await page.waitForTimeout(400);
    check(await page.evaluate((w) => window.guard.game.time > w, w0), `${name}: resume`);
    await page.click('#pause');
    await page.click('#quit');
    await page.waitForSelector('#maps:not(.hidden)');
    check(await page.evaluate(() => window.guard.state().phase === 'demo'), `${name}: back to the maps`);
    await ctx.close();
  }

  if (errors.length) fail(`console errors:\n  ${errors.join('\n  ')}`);
  else console.log('no console errors');
  await browser.close();
  console.log(process.exitCode ? 'guard: FAILED' : 'guard: OK');
})();
