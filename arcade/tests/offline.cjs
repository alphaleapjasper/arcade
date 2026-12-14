// Install and offline play, against the BUILT site (the service worker only runs there):
//   npm run build && npx vite preview --port 4173 &
//   node tests/offline.cjs [baseUrl]
// Checks: the manifest and worker register; "Save for offline" fetches Skyline Rush; with the
// network cut, the gallery and Skyline Rush load from the cache and the racer drives.
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const base = process.argv[2] || 'http://localhost:4173/';
const out = path.join(__dirname, 'shots', 'offline');
const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  // 1. Online: the manifest is valid and the worker takes control.
  await page.goto(base);
  const man = await page.evaluate(async () => {
    const href = document.querySelector('link[rel=manifest]').href;
    const m = await (await fetch(href)).json();
    const icons = await Promise.all(m.icons.map(async (i) => (await fetch(new URL(i.src, href))).ok));
    return { name: m.name, display: m.display, icons: icons.every(Boolean), maskable: m.icons.some((i) => i.purpose === 'maskable') };
  });
  console.log('manifest:', JSON.stringify(man));
  if (!man.icons || !man.maskable || man.display !== 'standalone') fail('manifest incomplete');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
  console.log('service worker: controlling the page');

  // 2. Save Skyline Rush for offline.
  // On a phone the home screen is the lobby: Save for offline sits on each game in the Progress tab.
  await page.locator('#t-progress').click({ timeout: 45000 });   // the page is busy drawing the hall in software GL
  await page.waitForSelector('#s-progress:not(.hidden)');
  const SEL = '#p-list .offline[data-game="racer"]';
  const btn = page.locator(SEL);
  await btn.waitFor({ state: 'visible', timeout: 45000 });   // the page is busy drawing the hall in software GL
  console.log('racer card:', await btn.textContent());
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
  await page.waitForFunction((sel) => document.querySelector(sel).classList.contains('done'), SEL, { timeout: 60000 });
  console.log('racer card:', await btn.textContent());
  await page.screenshot({ path: path.join(out, 'cards.png') });

  // 3. Offline: the gallery and the racer load and play from the cache.
  await ctx.setOffline(true);
  await page.goto(base);
  await page.waitForSelector('#l-play', { state: 'visible', timeout: 15000 });
  await page.waitForFunction(() => window.gallery, null, { timeout: 30000 }).catch(() => fail('offline: the 3D hall did not load'));
  console.log('offline: lobby loaded on', JSON.stringify(await page.locator('#l-title').textContent()), 'with', await page.locator('#l-dots > *').count(), 'games');
  await page.goto(new URL('racer/?autopilot&seed=7&timescale=4&tier=0', base).href);
  await page.waitForFunction(() => window.racer && window.racer.state().dist > 300, null, { timeout: 90000 })
    .catch(() => fail('offline: Skyline Rush did not drive'));
  const st = await page.evaluate(() => window.racer && window.racer.state());
  console.log(`offline: Skyline Rush drove ${Math.round(st?.dist || 0)} m, ${st?.hits ?? "?"} hits`);
  await page.screenshot({ path: path.join(out, 'racer-offline.png') });

  // 4. A game that was never saved still opens its page (its files come when online).
  await page.goto(new URL('charge/', base).href);
  const title = await page.title();
  console.log('offline: charge page title', JSON.stringify(title));
  if (!/Charge/.test(title)) fail('offline: the Charge page did not load from the shell');

  await ctx.setOffline(false);
  if (errors.length) fail(`page errors:\n  ${errors.join('\n  ')}`);
  await browser.close();
  console.log(process.exitCode ? 'offline: FAILED' : 'offline: OK');
})();
