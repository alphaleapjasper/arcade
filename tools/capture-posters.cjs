// Renders still images from the live pages for the fast-loading poster and link previews.
// Usage (from the repo root, dev server running): node tools/capture-posters.cjs [baseUrl]
// Writes public/gallery/poster-{wide,tall}.webp and public/og/gallery.jpg (1200x630).
// The games' link previews are drawn from their key art by tools/art/og.cjs; ONLY=og-live captures
// them from gameplay here instead (overwriting the key-art ones).
'use strict';
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const base = process.argv[2] || 'http://localhost:5173/';
const pub = path.join(__dirname, '..', 'public');
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);

// PNG -> WebP/JPEG with Pillow (installed with the chart tools).
function convert(png, outFile, quality) {
  execFileSync('python3', ['-c', `from PIL import Image; Image.open(${JSON.stringify(png)}).convert('RGB').save(${JSON.stringify(outFile)}, quality=${quality})`]);
  fs.unlinkSync(png);
}

const hideUi = `main, .labels, .sound, .poster, .fade, #loader { display: none !important; }
  body.gallery canvas.stage { opacity: 1 !important; transition: none !important; }`;

(async () => {
  fs.mkdirSync(path.join(pub, 'gallery'), { recursive: true });
  fs.mkdirSync(path.join(pub, 'og'), { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const shoot = async (url, w, h, ready, file, { css = '', wait = 3500, setup } = {}) => {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await page.goto(new URL(url, base).href);
    await page.waitForFunction(ready, null, { timeout: 600000, polling: 250 });
    if (setup) await setup(page);
    if (css) await page.addStyleTag({ content: css });
    await page.waitForTimeout(wait);
    const png = file.replace(/\.\w+$/, '.png');
    await page.screenshot({ path: png });
    await page.close();
    convert(png, file, file.endsWith('.webp') ? 78 : 85);
    console.log('wrote', path.relative(pub, file));
  };
  const hallReady = () => window.gallery && window.gallery.state().portals.every((p) => p.ready);
  if (want('poster')) {
    await shoot('?tier=2', 1600, 900, hallReady, path.join(pub, 'gallery', 'poster-wide.webp'), { css: hideUi });
    await shoot('?tier=2', 900, 1600, hallReady, path.join(pub, 'gallery', 'poster-tall.webp'), { css: hideUi });
  }
  if (want('og')) {
    // Link previews keep the page's own text (title, labels), as a visitor would see it.
    await shoot('?tier=2', 1200, 630, hallReady, path.join(pub, 'og', 'gallery.jpg'), { css: '.sound { display: none !important; }' });
  }
  if (only?.includes('og-live')) {
    await shoot('pulse/?tier=2&song=overdrive&diff=hard&autoplay&simclock=1', 1200, 630,
      () => window.pulse && window.pulse.state().screen === 'play' && window.pulse.state().t > 20, path.join(pub, 'og', 'pulse.jpg'), { wait: 300 });
    await shoot('charge/?tier=2', 1200, 630, () => window.chargeState && window.chargeState().screen, path.join(pub, 'og', 'charge.jpg'), {
      setup: async (page) => {
        await page.evaluate(() => window.chargeStart(45));
        await page.waitForFunction(() => window.chargeState().screen === 'game' && !window.chargeState().modal, null, { timeout: 30000 }).catch(() => {});
        await page.waitForTimeout(6000);   // let the backdrop finish crossfading into the level's zone
        await page.evaluate(() => { const { board } = window.chargeDebug(); const i = board.bestMove(); if (i >= 0) window.chargeTap(i); });
      }, wait: 900,
    });
    if (fs.existsSync(path.join(__dirname, '..', 'racer', 'index.html'))) {
      await shoot('racer/?tier=2&autopilot&seed=3', 1200, 630,
        () => window.racer && window.racer.state().state === 'play' && window.racer.state().dist > 400, path.join(pub, 'og', 'racer.jpg'), { wait: 200 });
    }
    // Fuse: mid-battle with bombs and blasts on the board; the battle is frozen for the shot.
    await shoot('fuse/?tier=2&autoplay&seed=21&timescale=2', 1200, 630,
      () => window.fuse && window.fuse.round && window.fuse.round.time > 14 && window.fuse.round.flames.some((f) => f > 0.3) && window.fuse.round.bombs.length >= 2 && (window.fuse.hold = true),
      path.join(pub, 'og', 'fuse.jpg'), { wait: 400, css: '.pause-btn { display: none !important; }' });
  }
  if (only?.includes('og-live')) {
    // Glowguard: a late wave on Spiral Core with a full defence firing; frozen for the shot.
    await shoot('guard/?tier=2&autoplay&map=2&timescale=20', 1200, 630,
      () => window.guard && window.guard.state().wave >= 11 && window.guard.state().enemies >= 14 && (window.guard.hold = true),
      path.join(pub, 'og', 'guard.jpg'), { wait: 500, css: '.banner, .pops, .floats { display: none !important; }' });
  }
  await browser.close();
})();
