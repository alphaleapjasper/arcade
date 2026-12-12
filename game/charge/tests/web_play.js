// Plays the web build in phone-sized Chromium, tapping the canvas like a person, and saves screenshots.
// Usage (from game/charge): node tests/web_play.js [outDir]
// Needs: godot --headless --path . --export-release "Web" build/web/index.html, and the pre-installed playwright.
'use strict';
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { chromium } = require('playwright');

const out = process.argv[2] || path.join(__dirname, 'shots');
const PORT = 8765;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, '.gdignore'), '');   // keep screenshots out of the Godot project
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', path.join(__dirname, '..', 'build', 'web')], { stdio: 'ignore' });
  await sleep(800);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const sizes = process.env.SIZES ? JSON.parse(process.env.SIZES) : [['iphone', 390, 844]];
  let failed = false;
  for (const [name, width, height] of sizes) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: false });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`http://localhost:${PORT}/index.html`);
    await page.waitForFunction(() => typeof window.chargeState === 'function', null, { timeout: 90000 });
    await sleep(1500);
    const state = () => page.evaluate(() => { window.chargeState(); return JSON.parse(window.chargeLast); });
    const shot = (n) => page.screenshot({ path: path.join(out, `${name}-${n}.png`) });
    const act = (a) => page.evaluate((x) => window.chargeAction(x), a);
    const toCss = async (s, x, y) => {
      const r = await page.evaluate(() => { const c = document.querySelector('canvas'); const b = c.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; });
      return [r[0] + x / s.vp_size[0] * r[2], r[1] + y / s.vp_size[1] * r[3]];
    };
    // Close the daily gift if it shows.
    let s = await state();
    if (s.modal && s.actions.includes('close')) { await act('close'); await sleep(300); }
    await shot('1-map');
    await act('play');
    await sleep(700);
    await shot('2-level-card');
    await act('start');
    await sleep(900);
    await shot('3-game-start');

    // Play by tapping: the fullest orb, specials first.
    async function playLevel(tag, maxMoves) {
      for (let k = 0; k < maxMoves; k++) {
        for (let w = 0; w < 80; w++) { s = await state(); if (!s.busy) break; await sleep(100); }
        if (s.screen !== 'game' || s.modal || s.state !== 'play') break;
        const cand = s.cells.filter((c) => c.tap).sort((a, b) => (b.s * 10 + b.p) - (a.s * 10 + a.p));
        if (!cand.length) break;
        const [x, y] = await toCss(s, cand[0].x, cand[0].y);
        await page.mouse.click(x, y);
        if (k === 2) { await sleep(260); await shot(`${tag}-mid-chain`); }
        await sleep(120);
      }
      for (let w = 0; w < 60; w++) { s = await state(); if (s.modal) break; await sleep(150); }
      await sleep(900);
      await shot(`${tag}-end`);
      return s;
    }
    s = await playLevel('4-level1', 40);
    const report = [`L1 ${s.state} used ${s.used}/${s.moves} card=[${s.actions}]`];

    for (const n of (process.env.LEVELS ? JSON.parse(process.env.LEVELS) : [21, 45, 65, 85])) {
      await page.evaluate((x) => window.chargeStart(x), n);
      await sleep(1200);
      await shot(`5-level${n}-start`);
      s = await playLevel(`6-level${n}`, 6);
      report.push(`L${n} ${s.state} used ${s.used}/${s.moves}`);
    }
    console.log(name, report.join(' | '), '| errors:', errors.length ? errors.slice(0, 5) : 'none');
    if (errors.length) failed = true;
    await page.close();
  }
  await browser.close();
  server.kill();
  process.exit(failed ? 1 : 0);
})();
