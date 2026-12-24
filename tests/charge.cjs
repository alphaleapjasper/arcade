// Plays Charge in Chromium by tapping the board like a person (the same flow as the Godot build's
// tests/web_play.js), checks the cards and the save, and saves screenshots.
// Usage (from the repo root): node tests/charge.cjs [baseUrl] [outDir]
//   baseUrl defaults to http://localhost:5173/ (npm run dev); use http://localhost:4173/ for npm run preview.
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const base = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || path.join(__dirname, 'shots', 'charge');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const sizes = process.env.SIZES ? JSON.parse(process.env.SIZES) : [['phone', 390, 844], ['desktop', 1280, 800]];
  for (const [name, width, height] of sizes) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: +(process.env.DPR || 1) });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(new URL('charge/', base).href);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForFunction(() => typeof window.chargeState === 'function' && document.querySelector('#loader.done'), null, { timeout: 90000 });
    await sleep(800);
    const state = () => page.evaluate(() => window.chargeState());
    const shot = (n) => page.screenshot({ path: path.join(out, `${name}-${n}.png`) });
    const act = (a) => page.evaluate((x) => window.chargeAction(x), a);

    let s = await state();
    if (s.modal && s.actions.includes('close')) { await act('close'); await sleep(300); }
    await shot('1-map');
    await act('play');
    await sleep(600);
    s = await state();
    if (!s.modal || !s.actions.includes('start')) fail(`${name}: no level card`);
    await shot('2-level-card');
    await act('start');
    await sleep(900);
    await shot('3-game-start');

    // Tap the fullest orb, specials first, until the level ends.
    async function playLevel(tag, maxMoves) {
      for (let k = 0; k < maxMoves; k++) {
        for (let w = 0; w < 100; w++) { s = await state(); if (!s.busy) break; await sleep(100); }
        if (s.screen !== 'game' || s.modal || s.state !== 'play') break;
        const cand = s.cells.filter((c) => c.tap).sort((a, b) => (b.s * 10 + b.p) - (a.s * 10 + a.p));
        if (!cand.length) break;
        await page.mouse.click(cand[0].x, cand[0].y);
        if (k === 2) { await sleep(240); await shot(`${tag}-mid-chain`); }
        await sleep(120);
      }
      for (let w = 0; w < 80; w++) { s = await state(); if (s.modal) break; await sleep(150); }
      return s;
    }

    s = await playLevel('4', 60);
    await shot('5-end-card');
    const a = s.actions.join(',');
    console.log(`${name}: level 1 ended (${s.state}), card actions: ${a}`);
    if (s.actions.includes('more')) {          // so close: take the free +3
      await act('more'); await sleep(400);
      s = await playLevel('6', 10);
      await shot('6-after-more');
    }
    if (s.actions.includes('next')) {
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('arcade.charge.save')));
      if (!(saved.stars[0] > 0)) fail(`${name}: win did not save stars`);
      await act('next'); await sleep(500); await act('start'); await sleep(800);
      await shot('7-level-2');
    }

    // The win card's Share: falls back to copy + download in a headless browser.
    await page.evaluate(() => window.chargeStart(3)); await sleep(600); await act('start'); await sleep(900);
    const xp0 = await page.evaluate(() => JSON.parse(localStorage.getItem('arcade.profile') || '{}').xp | 0);
    await page.evaluate(() => window.chargeFinish(true)); await sleep(900);
    // a solo win earns arcade XP, shown on the card (see src/shared/xpbar.js)
    const xp1 = await page.evaluate(() => JSON.parse(localStorage.getItem('arcade.profile') || '{}').xp | 0);
    const strip = await page.$eval('#card .g-xp .g-xp-gain', (e) => e.textContent).catch(() => null);
    if (xp1 > xp0 && strip && strip.includes(`+${xp1 - xp0} XP`)) console.log(`${name}: the win earned ${xp1 - xp0} XP, shown on the card`);
    else fail(`${name}: XP after a win: ${xp0} -> ${xp1}, strip ${strip}`);
    await page.waitForSelector('#card .buttons .btn.g-pop.on', { timeout: 6000 }).then(() => console.log(`${name}: win card ends with its buttons popped in`)).catch(() => fail(`${name}: win card buttons never popped in`));
    await shot('8-win-card');
    const dl = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
    await page.click('#w-share');
    const file = await dl;
    if (!file) fail(`${name}: share did not produce a score card`);
    else { await file.saveAs(path.join(out, `${name}-card.png`)); console.log(`${name}: win card shared, score card saved`); }
    await act('map'); await sleep(500);

    // Later levels with every kind of obstacle: holes, ice, stones, sparks, smog.
    for (const n of [45, 100]) {
      await page.evaluate((x) => window.chargeStart(x), n);
      await sleep(1200);
      await shot(`8-level-${n}`);
      s = await playLevel(`9-level-${n}`, 6);
      s = await state();
      if (s.screen !== 'game' || s.level !== n) fail(`${name}: level ${n} did not start`);
      console.log(`${name}: level ${n} after 6 taps: used ${s.used}/${s.moves}, ${s.left} left to collect`);
    }

    // Leave with a confirmation, then open settings.
    await page.click('#leave'); await sleep(300);
    s = await state();
    if (!s.actions.includes('leave')) fail(`${name}: no leave confirmation`);
    await act('leave'); await sleep(500);
    s = await state();
    if (s.screen !== 'map') fail(`${name}: leave did not return to the map`);
    await page.click('#gear'); await sleep(400);
    await shot('10-settings');
    // the phone's Back closes the card and stays on the page
    await page.goBack(); await sleep(400);
    s = await state();
    if (s.modal || !page.url().includes('/charge/')) fail(`${name}: Back did not close the settings card`);
    else console.log(`${name}: Back closes the settings card`);

    if (errors.length) fail(`${name}: console errors:\n  ${errors.join('\n  ')}`);
    else console.log(`${name}: no console errors`);
    await page.close();
  }
  await browser.close();
  console.log(process.exitCode ? 'charge: FAILED' : 'charge: OK');
})();
