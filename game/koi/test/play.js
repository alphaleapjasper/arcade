// Plays the built prototype in a phone-sized browser and saves screenshots.
// Usage: node game/koi/test/play.js [outDir]   (needs the pre-installed playwright; run build.js first)
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const out = process.argv[2] || path.join(__dirname, 'shots');
const file = 'file://' + path.join(__dirname, '..', 'dist', 'standalone.html');
const sizes = [['iphone', 390, 844], ['small', 375, 667], ['ipad', 820, 1180]];

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  let failed = false;
  for (const scheme of ['light', 'dark']) {
    for (const [name, width, height] of sizes) {
      if (scheme === 'dark' && name !== 'iphone') continue;
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true, colorScheme: scheme });
      const errors = [];
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(file);
      await page.waitForTimeout(600);
      const tag = name + '-' + scheme;
      await page.screenshot({ path: path.join(out, tag + '-1-start.png') });

      // Tap where a casual player would: between the two closest matching fish.
      const tapOnce = () => page.evaluate(() => {
        const g = window.__koi.game, v = window.__koi.render.view;
        if (g.over) return null;
        let best = null;
        for (const a of g.fish) for (const b of g.fish) {
          if (a.id >= b.id || a.tier !== b.tier) continue;
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (!best || d < best.d) best = { d, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        }
        const p = best || { x: 0, y: 20 };
        return [v.ox + p.x * v.s, v.oy + p.y * v.s];
      });
      for (let i = 0; i < 400; i++) {
        const p = await tapOnce();
        if (!p) break;
        await page.mouse.click(p[0], p[1]);
        if (i === 0) { await page.waitForTimeout(450); await page.screenshot({ path: path.join(out, tag + '-2-first-tap.png') }); }
        await page.waitForTimeout(i < 40 ? 260 : 60);
        if (i === 30) await page.screenshot({ path: path.join(out, tag + '-3-mid.png') });
      }
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(out, tag + '-4-late.png') });
      await page.waitForTimeout(1600);
      await page.screenshot({ path: path.join(out, tag + '-5-end.png') });
      const state = await page.evaluate(() => { const g = window.__koi.game; return { taps: g.turn, score: g.score, top: g.maxTier, over: g.over, fish: g.fish.length, endShown: !document.getElementById('end').hidden }; });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      console.log(tag, JSON.stringify(state), 'sideways scroll:', overflow, 'errors:', errors.length ? errors : 'none');
      if (errors.length || overflow) failed = true;
      await page.close();
    }
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
