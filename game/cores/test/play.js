// Plays the built prototype in phone-sized browsers and saves screenshots.
// Usage: node game/cores/test/play.js [outDir]   (run build.js first; uses the pre-installed playwright)
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const out = process.argv[2] || path.join(__dirname, 'shots');
const file = 'file://' + path.join(__dirname, '..', 'dist', 'standalone.html');
const sizes = [['iphone', 390, 844], ['small', 375, 667], ['ipad', 820, 1180]];

// One sensible move for each core, as screen coordinates.
const pick = () => {
  const s = window.__trio.screen, g = s.g;
  if (g.cells && g.cells[0] && typeof g.cells[0] === 'object' || (g.cells && g.cells.some((c) => c && c.k))) {
    let best = -1, bv = -1;
    g.cells.forEach((c, i) => { if (c && c.k === 'orb' && !c.ice) { const v = c.s ? 9 : c.p; if (v > bv) { bv = v; best = i; } } });
    return { kind: 'tap', p: s.at(best) };
  }
  if (g.pieces) {
    // Loop the two closest marbles of one colour.
    let best = null;
    for (const a of g.pieces) for (const b of g.pieces) {
      if (a.id >= b.id || !a.c || a.c !== b.c || a.s || b.s || a.y < 0 || b.y < 0) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (!best || d < best.d) best = { d, a, b };
    }
    const cx = (best.a.x + best.b.x) / 2, cy = (best.a.y + best.b.y) / 2, rx = best.d / 2 + g.r * 0.7, ry = g.r * 0.8, ang = Math.atan2(best.b.y - best.a.y, best.b.x - best.a.x);
    const pts = [];
    for (let k = 0; k <= 24; k++) { const t = k / 24 * 6.283; const x = cx + Math.cos(t) * rx * Math.cos(ang) - Math.sin(t) * ry * Math.sin(ang), y = cy + Math.cos(t) * rx * Math.sin(ang) + Math.sin(t) * ry * Math.cos(ang); pts.push(s.at(x, y)); }
    return { kind: 'path', pts };
  }
  const dir = [2, 3, 0, 1][Math.floor(Math.random() * 4)];
  return { kind: 'key', key: ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'][dir] };
};

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  let failed = false;
  for (const [name, width, height] of sizes) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(file);
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(out, name + '-0-home.png') });
    const report = [];
    for (const core of ['charge', 'lasso', 'gust']) {
      if (name !== 'iphone' && core !== 'charge') continue;
      await page.click(`.core:nth-child(${['charge', 'lasso', 'gust'].indexOf(core) + 1})`);
      await page.waitForTimeout(400);
      if (core === 'charge') await page.screenshot({ path: path.join(out, name + '-1-map.png') });
      await page.click('.node.current', { force: true });
      await page.waitForTimeout(400);
      if (core === 'charge') await page.screenshot({ path: path.join(out, name + '-2-intro.png') });
      await page.click('#i-go', { force: true });
      await page.waitForTimeout(500);
      let n = 0;
      for (; n < 60; n++) {
        const st = await page.evaluate(() => ({ state: window.__trio.screen && window.__trio.screen.g.state, modal: !document.getElementById('modal').hidden }));
        if (st.modal || !st.state) break;
        await page.waitForFunction(() => !window.__trio.screen || !window.__trio.screen.busy(), null, { timeout: 8000 }).catch(() => {});
        const m = await page.evaluate(pick);
        if (m.kind === 'tap') { await page.mouse.click(m.p[0], m.p[1]); }
        else if (m.kind === 'key') { await page.keyboard.press(m.key); }
        else { await page.mouse.move(m.pts[0][0], m.pts[0][1]); await page.mouse.down(); for (const p of m.pts.slice(1)) await page.mouse.move(p[0], p[1], { steps: 2 }); await page.mouse.up(); }
        if (n === 1) { await page.waitForTimeout(160); await page.screenshot({ path: path.join(out, `${name}-3-${core}-action.png`) }); }
        await page.waitForTimeout(core === 'lasso' ? 500 : 250);
        if (n === 5) await page.screenshot({ path: path.join(out, `${name}-4-${core}-mid.png`) });
      }
      await page.waitForTimeout(1500);
      await page.screenshot({ path: path.join(out, `${name}-5-${core}-end.png`) });
      const result = await page.evaluate(() => { const g = window.__trio.screen && window.__trio.screen.g; return { state: g ? g.state : 'none', used: g ? g.used : 0, card: document.getElementById('card').innerText.split('\n')[0] }; });
      report.push(core + ': ' + JSON.stringify(result));
      // Back to the home screen for the next core.
      await page.evaluate(() => { document.getElementById('modal').hidden = true; });
      await page.click('#quit').catch(() => {});
      await page.waitForTimeout(200);
      if (await page.isVisible('#q-yes')) await page.click('#q-yes');
      await page.waitForTimeout(200);
      if (await page.isVisible('#map-back')) await page.click('#map-back');
      await page.waitForTimeout(300);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    console.log(name, report.join(' | '), '| sideways scroll:', overflow, '| errors:', errors.length ? errors : 'none');
    if (errors.length || overflow) failed = true;
    await page.close();
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
