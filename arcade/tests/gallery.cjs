// The gallery loads without errors, every live portal renders, and each Play opens its game.
// Usage (from arcade/): node tests/gallery.cjs [baseUrl] [outDir]
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const base = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || path.join(__dirname, 'shots', 'gallery');
const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  for (const [name, width, height] of [['phone', 390, 844], ['desktop', 1280, 800]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: +(process.env.DPR || 1) });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base);
    await page.waitForFunction(() => window.gallery && window.gallery.state().portals.every((p) => p.ready), null, { timeout: 60000 });
    await page.waitForTimeout(3500);
    await page.screenshot({ path: path.join(out, `${name}-hall.png`) });
    await page.evaluate(() => window.scrollTo(0, innerHeight));
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(out, `${name}-about.png`) });
    await page.evaluate(() => window.scrollTo(0, 0));
    for (const id of ['pulse', 'charge', 'racer', 'fuse', 'guard']) {
      await page.goto(base);
      await page.waitForFunction(() => window.gallery, null, { timeout: 30000 });
      await page.click(`.portal-label a[href="${id}/"]`);
      await page.waitForURL(new RegExp(`/${id}/`), { timeout: 15000, waitUntil: "commit" });   // the URL is the check; the game may still be loading
      console.log(`${name}: Play ${id} opened ${new URL(page.url()).pathname}`);
    }
    if (errors.length) fail(`${name}: console errors:\n  ${errors.join('\n  ')}`);
    else console.log(`${name}: no console errors`);
    await page.close();
  }
  await browser.close();
  console.log(process.exitCode ? 'gallery: FAILED' : 'gallery: OK');
})();
