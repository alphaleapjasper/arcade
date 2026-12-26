// The rebuilt Glowguard in a browser, played with a real mouse, keys and touch: title, run, strike, roll,
// guard, raise a guardian, pause, fall, results, play again; the old game's stars survive; no console errors.
// Usage (from the repo root, dev server or preview running): node tests/glowguard.cjs [baseUrl] [outDir]
// Runs on the machine's graphics chip on a Mac and in software elsewhere (slow). GPU=0 forces software,
// WEBGL=1 hides WebGPU to test the fallback.
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, devices } = require('playwright');

const base = process.argv[2] || 'http://localhost:5173/', out = process.argv[3] || path.join(__dirname, 'shots', 'glowguard');
const gpu = process.env.GPU ? process.env.GPU !== '0' : process.platform === 'darwin';
const args = gpu ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'BAD '} ${msg}`); if (!ok) process.exitCode = 1; };
const ignore = /WebGPU is not available|AudioContext was not allowed|GPU stall|pointer lock/i;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ ...(gpu ? { channel: 'chromium' } : {}), args });
  const errors = [];
  const session = async (name, opts) => {
    const ctx = await browser.newContext(opts), page = await ctx.newPage(), touch = !!opts.hasTouch;
    page.on('console', (m) => { if (m.type() === 'error' && !ignore.test(m.text())) errors.push(`${name}: ${m.text().slice(0, 300)}`); });
    page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
    if (process.env.WEBGL) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }));
    await page.addInitScript(() => { if (!localStorage.getItem('arcade.guard')) localStorage.setItem('arcade.guard', JSON.stringify({ stars: { valley: 3 }, played: 7, won: 4, kills: 900, settings: { sound: false } })); });
    const S = () => page.evaluate(() => window.guard.state()), until = (f, ms = 15000) => page.waitForFunction(f, null, { timeout: ms }).then(() => true, () => false);
    await page.goto(new URL('guard/next.html?tier=0&seed=5', base).href);
    check(await until(() => window.guard?.state().screen === 'title', 120000), `${name}: reaches the title`);
    await page.screenshot({ path: path.join(out, `${name}-title.png`) });
    if (touch) await page.tap('#start'); else await page.click('#start');
    check((await S()).screen === 'play', `${name}: starts`);
    const a = await S();
    if (touch) {
      const c = await ctx.newCDPSession(page), pt = (x, y) => [{ x, y, id: 1 }];
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(120, 260) }); await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(120, 190) });
      await page.waitForTimeout(900); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else { await page.keyboard.down('KeyW'); await page.waitForTimeout(900); await page.keyboard.up('KeyW'); }
    const b = await S(); check(b.hero.z - a.hero.z > 1.5, `${name}: runs forward (${(b.hero.z - a.hero.z).toFixed(1)} m)`);
    const sawMove = async (want, act) => { await page.evaluate(() => { window.__seen = []; const g = window.guard.game, say = g.constructor.prototype.say; g.say = function (t, d) { if (t === 'move') window.__seen.push(d.move); return say.call(this, t, d); }; }); await act(); await page.waitForTimeout(700); const seen = await page.evaluate(() => window.__seen); check(seen.includes(want), `${name}: ${want} (${seen.join(', ') || 'nothing'})`); await until(() => !window.guard.game.hero.move); };
    await sawMove('light1', () => (touch ? page.tap('[data-press=light]') : page.mouse.click(640, 300)));
    await sawMove('dodge', () => (touch ? page.tap('[data-press=dodge]') : page.keyboard.press('Space')));
    if (!touch) { await page.mouse.down({ button: 'right' }); await page.waitForTimeout(250); check(await page.evaluate(() => window.guard.game.hero.guard), `${name}: guards while the right button is held`); await page.mouse.up({ button: 'right' }); await page.waitForTimeout(150); check(!(await page.evaluate(() => window.guard.game.hero.guard)), `${name}: lowers the guard on release`); }
    await page.evaluate(() => Object.assign(window.guard.game.hero, { x: 4.4, z: 8.6 }));
    check(await until(() => document.querySelector('#plinth').classList.contains('on')), `${name}: the plinth offers guardians`);
    await page.screenshot({ path: path.join(out, `${name}-plinth.png`) });
    if (touch) { await page.tap('#p-list [data-k="0"]'); await page.waitForTimeout(100); await page.tap('#p-act'); } else await page.keyboard.press('Digit1');
    check(await until(() => window.guard.state().guardians.includes('bell1')), `${name}: raises a bell`);
    if (touch) await page.tap('#pause'); else await page.keyboard.press('KeyP');
    check((await S()).screen === 'paused', `${name}: pauses`);
    const t0 = await page.evaluate(() => window.guard.game.time); await page.waitForTimeout(400); check(await page.evaluate((t) => window.guard.game.time === t, t0), `${name}: time stands still`);
    if (touch) await page.tap('#p-resume'); else await page.click('#p-resume'); check((await S()).screen === 'play', `${name}: continues`);
    check(await until(() => window.guard.state().foes > 0, 25000), `${name}: the first wave comes`);
    await page.waitForTimeout(1500); await page.screenshot({ path: path.join(out, `${name}-wave.png`) });
    await page.evaluate(() => { window.guard.game.lamp.hp = 0; });
    check(await until(() => window.guard.state().screen === 'over', 12000), `${name}: the lamp going out ends the game`);
    await page.waitForTimeout(700); await page.screenshot({ path: path.join(out, `${name}-over.png`) });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('arcade.guard')));
    check(saved.stars.valley === 3 && saved.played === 7 && saved.terrace.played === 1, `${name}: saved beside the old stars ${JSON.stringify(saved.terrace)}`);
    if (touch) await page.tap('#again'); else await page.click('#again'); const again = await S(); check(again.screen === 'play' && again.lamp > 300, `${name}: plays again`);
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth); check(fits, `${name}: nothing spills off the screen`);
    await ctx.close();
  };
  const want = process.env.ONLY;
  for (const [n, o] of [['desktop', { viewport: { width: 1280, height: 720 } }], ['phone', { ...devices['iPhone 13 landscape'], deviceScaleFactor: 1 }]]) if (!want || want === n) await session(n, o);
  check(!errors.length, `no console errors${errors.length ? `:\n${[...new Set(errors)].join('\n')}` : ''}`);
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
