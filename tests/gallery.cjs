// The gallery loads without errors, every live portal renders, and each Play opens its game.
// Usage (from the repo root): node tests/gallery.cjs [baseUrl] [outDir]
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, devices } = require('playwright');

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
  // 3. A real phone (touch): the lobby. Swipe between portals, Play from the card, Continue.
  {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base);
    await page.waitForFunction(() => window.gallery && window.gallery.state().portals.every((p) => p.ready), null, { timeout: 60000 });
    if (!(await page.isVisible('#lobby'))) fail('lobby: not shown on a touch phone');
    if (await page.isVisible('.hero')) fail('lobby: the scrolling page still shows');
    const i0 = await page.evaluate(() => window.lobby.index);
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const swipe = async (dx) => {
      await touch('touchStart', 195, 330);
      for (let k = 1; k <= 8; k++) { await touch('touchMove', 195 + (dx * k) / 8, 330); await page.waitForTimeout(16); }
      await touch('touchEnd');
      await page.waitForTimeout(500);
    };
    await swipe(i0 < 4 ? -170 : 170);
    const i1 = await page.evaluate(() => window.lobby.index);
    if (i1 !== i0 + (i0 < 4 ? 1 : -1)) fail(`lobby: a swipe did not move one game (${i0} -> ${i1})`);
    else console.log(`lobby: swipe moved from game ${i0} to ${i1}`);
    await page.screenshot({ path: path.join(out, 'lobby.png') });
    // the tabs open sheets; Back closes them without leaving
    await page.click('#t-progress');
    await page.waitForSelector('#s-progress:not(.hidden) .p-game');
    await page.goBack();
    await page.waitForSelector('#s-progress.hidden', { state: 'attached', timeout: 5000 }).catch(() => fail('lobby: Back did not close Progress'));
    if (new URL(page.url()).pathname !== new URL(base).pathname) fail(`lobby: Back left the page (${page.url()})`);
    else console.log('lobby: Progress sheet opens, Back closes it');
    for (const [i, id] of ['pulse', 'charge', 'racer', 'fuse', 'guard'].entries()) {
      await page.goto(base);
      await page.waitForFunction(() => window.lobby, null, { timeout: 30000 });
      await page.click(`#l-dots [data-i="${i}"]`);
      await page.click('#l-play');
      await page.waitForURL(new RegExp(`/${id}/`), { timeout: 20000, waitUntil: 'commit' });
      console.log(`lobby: Play ${id} opened ${new URL(page.url()).pathname}`);
    }
    // Continue: the last game played comes back as a card at the top
    await page.goto(base);
    await page.evaluate(() => localStorage.setItem('arcade.last', JSON.stringify({ game: 'guard', label: 'Glow Valley', at: Date.now() })));
    await page.reload();
    await page.waitForSelector('#continue:not([hidden])', { timeout: 15000 }).catch(() => fail('lobby: no Continue card after playing'));
    await page.click('#continue');
    await page.waitForURL(/\/guard\//, { timeout: 20000, waitUntil: 'commit' }).then(() => console.log('lobby: Continue opened /guard/'))
      .catch(() => fail('lobby: Continue did not open the game'));
    if (errors.length) fail(`lobby: console errors:\n  ${errors.join('\n  ')}`);
    else console.log('lobby: no console errors');
    await ctx.close();
  }

  await browser.close();
  console.log(process.exitCode ? 'gallery: FAILED' : 'gallery: OK');
})();
