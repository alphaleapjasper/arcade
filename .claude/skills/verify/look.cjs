// Opens one Arcade page in headless Chromium, waits, then prints the game's state as JSON,
// any console errors, and the frame numbers, and saves a screenshot. Evidence for a change.
// Usage (from arcade/, with the dev server or preview running):
//   node ../.claude/skills/verify/look.cjs "<page>/?<flags>" [seconds=8] [out.png] [base=http://localhost:5173/]
// Examples:
//   node ../.claude/skills/verify/look.cjs "racer/?autopilot&seed=7&timescale=4" 15
//   node ../.claude/skills/verify/look.cjs "guard/?autoplay&map=2&timescale=20" 20 /tmp/guard.png
// Set W/H for the viewport (default 390x844, a phone). Exit code 1 on a page error or a missing state.
'use strict';
const { chromium } = require('playwright');

const [, , target = '', secs = '8', outArg, baseArg] = process.argv;
const base = baseArg || process.env.BASE || 'http://localhost:5173/';
const width = +(process.env.W || 390), height = +(process.env.H || 844);
const out = outArg || `/tmp/arcade-look-${(target.split('/')[0] || 'gallery')}.png`;

// Each page exposes its state on window for tests (see arcade/CLAUDE.md).
const STATE = `(() => {
  const s = (f) => { try { return f(); } catch (e) { return { error: String(e) }; } };
  if (window.pulse) return s(() => window.pulse.state());
  if (window.racer) return s(() => window.racer.state());
  if (window.fuse) return s(() => window.fuse.state());
  if (window.guard) return s(() => window.guard.state());
  if (typeof window.chargeState === 'function') return s(() => window.chargeState());
  if (window.gallery) return s(() => window.gallery.state());
  if (window.lobby) return { lobby: true };
  return null;
})()`;

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const url = new URL(target, base).href;
  await page.goto(url);
  await page.waitForTimeout(+secs * 1000);
  const state = await page.evaluate(STATE);
  const perf = await page.evaluate(() => (window.__perf ? window.__perf.snapshot() : null));
  await page.screenshot({ path: out });
  console.log(JSON.stringify({ url, state, perf, errors, screenshot: out }, null, 2));
  if (errors.length || state == null) process.exitCode = 1;
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
