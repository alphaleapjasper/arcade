// Skyline Rush in a browser: autopilot drives a fixed course to 3,000 m with no hits; a forced crash
// shows the wrecked screen and saves the best score; pause and resume; no console errors.
// Usage (from the repo root): node tests/racer.cjs [baseUrl] [outDir]
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const base = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || path.join(__dirname, 'shots', 'racer');
const SEEDS = (process.env.SEEDS || '7,21').split(',').map(Number);
const GOAL = +(process.env.GOAL || 3000);
const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
const ignore = /AudioContext was not allowed|KHR_parallel_shader_compile|GPU stall/;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  const watch = (page, name) => {
    page.on('console', (m) => { if (m.type() === 'error' && !ignore.test(m.text())) errors.push(`${name}: ${m.text().slice(0, 300)}`); });
    page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
  };

  // 1. Autopilot runs.
  for (const seed of SEEDS) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    watch(page, `seed ${seed}`);
    await page.goto(new URL(`racer/?autopilot&seed=${seed}&timescale=4&tier=0`, base).href);
    await page.waitForFunction(() => window.racer && window.racer.state().state === 'play', null, { timeout: 60000 });
    let shot = false;
    const t0 = Date.now();
    for (;;) {
      const st = await page.evaluate(() => window.racer.state());
      if (!shot && st.dist > 900) { await page.screenshot({ path: path.join(out, `run-${seed}.png`) }); shot = true; }
      if (st.state !== 'play' || st.dist >= GOAL || Date.now() - t0 > 600000) {
        const ok = st.dist >= GOAL && st.hits === 0;
        console.log(`${ok ? 'ok  ' : 'BAD '} seed ${seed}: ${Math.round(st.dist)} m, score ${st.score}, hits ${st.hits}, near ${st.near}, cells ${st.cells}, jumps ${st.jumps}, smash ${st.smash}, zone ${st.zone}`);
        if (!ok) fail(`seed ${seed}: autopilot did not reach ${GOAL} m cleanly`);
        break;
      }
      await page.waitForTimeout(1000);
    }
    await page.close();
  }

  // 2. A human-style session: title, garage, race, pause, crash, wrecked screen, saved best.
  for (const [name, w, h] of [['phone', 390, 844], ['desktop', 1280, 800]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    watch(page, name);
    await page.goto(new URL('racer/?seed=5&tier=0', base).href);
    await page.waitForSelector('#start', { state: 'visible', timeout: 60000 });
    await page.screenshot({ path: path.join(out, `${name}-title.png`) });
    await page.click('#start', { force: true });
    await page.waitForSelector('#garage:not(.hidden)');
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(out, `${name}-garage.png`) });
    await page.click('#race');
    await page.waitForFunction(() => window.racer.state().state === 'play', null, { timeout: 15000 });
    await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(500); await page.keyboard.up('ArrowLeft');
    const x = await page.evaluate(() => window.racer.world.x);
    if (!(x < -0.5)) fail(`${name}: steering left did not move the car (x=${x})`);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(out, `${name}-race.png`) });
    await page.click('#pause');
    const d1 = await page.evaluate(() => window.racer.state().dist);
    await page.waitForTimeout(700);
    const d2 = await page.evaluate(() => window.racer.state().dist);
    if (d2 !== d1) fail(`${name}: car moved while paused`);
    await page.click('#resume');
    await page.waitForTimeout(400);
    await page.evaluate(() => window.racer.crash());
    await page.waitForSelector('#over:not(.hidden)', { timeout: 15000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(out, `${name}-over.png`) });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('arcade.racer') || '{}'));
    const st = await page.evaluate(() => window.racer.state());
    if (!(saved.best > 0 && saved.best === st.last.score)) fail(`${name}: best score not saved (${saved.best} vs ${st.last && st.last.score})`);
    else console.log(`${name}: wrecked at ${Math.round(st.last.dist)} m, score ${st.last.score} saved as best`);
    // Share falls back to copy + download in a headless browser. The card grabs the next frame,
    // which software WebGL can take several seconds to draw at desktop size.
    if (await page.waitForSelector('#o-retry.g-pop.on', { timeout: 15000 }).then(() => true).catch(() => false)) console.log(`${name}: results end with Race again popped in`);
    else fail(`${name}: Race again never popped in`);
    const dl = page.waitForEvent('download', { timeout: 30000 }).catch(() => null);
    const t0 = Date.now();
    await page.click('#o-share');
    const file = await dl;
    if (!file) fail(`${name}: share did not produce a score card`);
    else { await file.saveAs(path.join(out, `${name}-card.png`)); console.log(`${name}: score card saved (${((Date.now() - t0) / 1000).toFixed(1)} s)`); }
    await page.click('#o-retry');
    await page.waitForFunction(() => window.racer.state().state === 'play', null, { timeout: 15000 });
    console.log(`${name}: race again works`);
    await page.close();
  }
  if (errors.length) fail(`console errors:\n  ${errors.join('\n  ')}`);
  await browser.close();
  console.log(process.exitCode ? 'racer: FAILED' : 'racer: OK');
})();
