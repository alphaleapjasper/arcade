// Fuse in a browser: a whole bots-only match plays to the results screen; a person's session
// (title, setup choices, keys move the Fuseling, Space drops a bomb, pause, leave) works on a phone
// and a desktop; touch controls show on a touch screen; results save; no console errors.
// Usage (from the repo root): node tests/fuse.cjs [baseUrl] [outDir]
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, devices } = require('playwright');

const base = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || path.join(__dirname, 'shots', 'fuse');
const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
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

  // 1. A whole match, every Fuseling a bot, sped up: it must reach the results screen.
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    watch(page, 'autoplay');
    await page.goto(new URL('fuse/?autoplay&seed=3&timescale=8&target=2&tier=0', base).href);
    await page.waitForFunction(() => window.fuse && window.fuse.state().phase === 'play', null, { timeout: 60000 });
    const t0 = Date.now();
    await page.waitForFunction(() => window.fuse.state().screen === 'over', null, { timeout: 400000, polling: 500 });
    const r = await page.evaluate(() => window.fuse.state().last);
    const ok = r && Math.max(...r.wins) === 2 && r.rounds >= 2;
    console.log(`${ok ? 'ok  ' : 'BAD '} autoplay match: ${r.rounds} rounds, wins ${r.wins.join('-')}, ${r.won ? 'won' : 'lost'}, ${Math.round((Date.now() - t0) / 1000)} s`);
    if (!ok) fail('autoplay match did not finish properly');
    // the results play out (podium, counted stats) and end on the Rematch button
    await page.waitForSelector('#o-again.g-pop.on', { timeout: 20000 }).then(() => console.log('ok   results sequence ends on Rematch'))
      .catch(() => fail('results sequence did not finish'));
    await page.screenshot({ path: path.join(out, 'results.png') });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('arcade.fuse')));
    if (!saved || saved.matches !== 1) fail(`match not saved: ${JSON.stringify(saved)}`);
    else console.log('ok   match saved');
    await page.close();
  }

  // 2. A person's session.
  for (const [name, opts] of [['desktop', { viewport: { width: 1280, height: 800 } }], ['phone', { ...devices['iPhone 13'], deviceScaleFactor: 1 }]]) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    watch(page, name);
    await page.goto(new URL('fuse/?seed=5&tier=0', base).href);
    await page.waitForSelector('#title:not(.hidden)', { timeout: 60000 });
    await page.screenshot({ path: path.join(out, `${name}-title.png`) });
    await page.click('#start', { force: true });
    await page.waitForSelector('#setup:not(.hidden)');
    // native-style navigation: the settings sheet closes with Back, Back from setup returns to the title
    await page.click('#open-settings');
    await page.waitForSelector('#settings:not(.hidden) .g-row[role="switch"]');
    await page.goBack();
    await page.waitForSelector('#setup:not(.hidden)', { timeout: 5000 }).catch(() => fail(`${name}: Back did not close the settings sheet`));
    await page.goBack();
    await page.waitForSelector('#title:not(.hidden)', { timeout: 5000 }).catch(() => fail(`${name}: Back from setup did not return to the title`));
    if (!page.url().includes('/fuse/')) fail(`${name}: Back left the game (${page.url()})`);
    await page.click('#start', { force: true });
    await page.waitForSelector('#setup:not(.hidden)');
    console.log(`ok   ${name}: Back steps up through the screens`);
    // choices stick
    await page.click('#looks .chip[data-look="2"]');
    await page.click('#levels .chip[data-level="easy"]');
    await page.click('#arenas .chip[data-arena="1"]');
    await page.click('#targets .chip[data-target="1"]');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(out, `${name}-setup.png`) });
    const set = await page.evaluate(() => JSON.parse(localStorage.getItem('arcade.fuse')));
    if (set.look !== 2 || set.level !== 'easy' || set.arena !== 1 || set.target !== 1) fail(`${name}: setup not saved ${JSON.stringify(set)}`);
    await page.click('#play');
    await page.waitForFunction(() => window.fuse.state().phase === 'play', null, { timeout: 60000 });
    const st0 = await page.evaluate(() => window.fuse.state());
    if (st0.arena !== 'gardens') fail(`${name}: arena choice ignored (${st0.arena})`);
    // keys: move down from the corner, drop a bomb
    await page.keyboard.down('ArrowDown'); await page.waitForTimeout(700); await page.keyboard.up('ArrowDown');
    const st1 = await page.evaluate(() => window.fuse.state());
    if (!(st1.me.y > st0.me.y + 0.3)) fail(`${name}: arrow key did not move (${st0.me.y} -> ${st1.me.y})`);
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    const bombs = await page.evaluate(() => window.fuse.round.bombs.filter((b) => b.owner === 0).length);
    if (bombs !== 1) fail(`${name}: Space did not drop a bomb`);
    else console.log(`ok   ${name}: moved ${(st1.me.y - st0.me.y).toFixed(2)} cells and dropped a bomb`);
    // touch controls show only on touch screens
    const bombBtn = await page.isVisible('#bomb');
    if (bombBtn !== (name === 'phone')) fail(`${name}: bomb button visible=${bombBtn}`);
    if (name === 'phone') {
      // take back the bomb from the key check, so it can't knock us out during the touch checks
      await page.evaluate(() => { const r = window.fuse.round; r.bombs = r.bombs.filter((b) => b.owner !== 0); window.fuse.hold = false; });
      const cdp = await ctx.newCDPSession(page);
      const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      const me = () => page.evaluate(() => window.fuse.state().me);
      const moveCheck = async (label, act) => {
        const before = await me();
        await act();
        const after = await me();
        const moved = Math.abs(after.x - before.x) + Math.abs(after.y - before.y);
        if (!after.alive) console.log(`note ${name}: knocked out before the ${label} check`);
        else if (moved < 0.2) fail(`${name}: ${label} did not move the Fuseling`);
        else console.log(`ok   ${name}: ${label} moved ${moved.toFixed(2)} cells`);
      };
      // the D-pad (the default): hold its up arm (back toward the open start corner)
      if (!(await page.isVisible('#dpad'))) fail(`${name}: D-pad not shown`);
      const r = await page.evaluate(() => { const b = document.querySelector('#dpad').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, s: b.width }; });
      await moveCheck('D-pad', async () => {
        await touch('touchStart', r.x, r.y - r.s * 0.32);
        await page.waitForTimeout(800);
        await touch('touchEnd');
      });
      if (!(await page.isVisible('#minimap'))) fail(`${name}: minimap not shown in the close-up view`);
      // the floating stick, from Settings: drag down anywhere on the arena (the D-pad took us up to the wall)
      await page.evaluate(() => window.fuse.setControls('stick'));
      if (await page.isVisible('#dpad')) fail(`${name}: D-pad still shown with the floating stick`);
      await moveCheck('touch stick', async () => {
        await touch('touchStart', 120, 420);
        for (let i = 1; i <= 5; i++) await touch('touchMove', 120, 420 + i * 12);
        await page.waitForTimeout(800);
        await touch('touchEnd');
      });
      await page.evaluate(() => window.fuse.setControls('dpad'));
    }
    await page.screenshot({ path: path.join(out, `${name}-battle.png`) });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#paused:not(.hidden)');
    const t1 = await page.evaluate(() => window.fuse.state().time);
    await page.waitForTimeout(600);
    const t2 = await page.evaluate(() => window.fuse.state().time);
    if (t2 !== t1) fail(`${name}: game ran while paused`);
    await page.click('#resume');
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await page.click('#quit');
    await page.waitForSelector('#setup:not(.hidden)');
    console.log(`ok   ${name}: pause, resume and leave`);
    await ctx.close();
  }

  await browser.close();
  if (errors.length) fail(`console errors:\n  ${errors.join('\n  ')}`);
  else console.log('no console errors');
  console.log(process.exitCode ? 'fuse: FAILED' : 'fuse: OK');
})();
