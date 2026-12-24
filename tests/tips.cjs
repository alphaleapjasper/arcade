// First-time tips (src/shared/coach.js) on a phone screen. Tips are skipped in automated browsers
// unless the page has ?tips=on, so every page here carries it.
//  1. The "Play online" tip shows once on a title screen, then never again (in any game).
//  2. Glowguard and Skyline Rush show their tips at the first start, step by step, and not the second time.
//  3. Settings, "Show tips again", brings Glowguard's back. With ?autoplay, no tip ever shows.
// Usage (from the repo root): node tests/tips.cjs http://localhost:5173/ [outDir]
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');

const base = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || path.join(__dirname, 'shots', 'tips');
fs.mkdirSync(out, { recursive: true });
const ok = (m) => console.log('ok  ', m);
const fail = (m) => { console.error('FAIL', m); process.exitCode = 1; };
const check = (c, m) => (c ? ok(m) : fail(m));

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const tipShown = (ms = 4000) => page.waitForSelector('.g-coach', { timeout: ms }).then(() => true).catch(() => false);
  const tipText = () => page.$eval('.g-coach-tip', (e) => e.textContent).catch(() => '');
  /** Click through every step; returns how many there were. */
  async function through(shot) {
    let n = 0;
    while (await page.$('.g-coach')) {
      if (shot && n === 0) await page.screenshot({ path: path.join(out, shot) });
      await page.click('.g-coach [data-a="next"]');
      n++;
      await page.waitForTimeout(250);
      if (n > 8) break;
    }
    return n;
  }
  const url = (p) => new URL(`${p}${p.includes('?') ? '&' : '?'}tips=on&tier=0`, base).href;

  try {
    // ---------------------------------------------------------------- Glowguard
    await page.goto(url('guard/'));
    await page.waitForSelector('#title:not(.hidden)', { timeout: 60000 });
    check(await tipShown(8000) && /online/i.test(await tipText()), 'the "Play online" tip shows on the title screen');
    check(await through('online-tip.png') === 1, 'it is one step');
    await page.click('#start', { force: true });
    await page.waitForSelector('#maps:not(.hidden)');
    await page.click('.map-card[data-i="0"]');
    check(await tipShown(), 'Glowguard: tips show at the first map');
    const hole = await page.$eval('.g-coach-hole', (e) => e.getBoundingClientRect().width);
    const bar = await page.$eval('#towers', (e) => e.getBoundingClientRect().width);
    check(Math.abs(hole - bar - 16) < 4, `Glowguard: the first tip spotlights the tower bar (${Math.round(hole)} vs ${Math.round(bar)} px)`);
    check(await through('guard-tip.png') === 4, 'Glowguard: four steps, clicked through');
    check(await page.evaluate(() => window.guard.state().screen === 'hud' && !document.querySelector('.g-coach')), 'Glowguard: back to the game after the last tip');

    await page.reload();
    await page.waitForSelector('#title:not(.hidden)', { timeout: 60000 });
    check(!(await tipShown(3000)), 'the online tip does not show twice');
    await page.click('#start', { force: true });
    await page.waitForSelector('#maps:not(.hidden)');
    await page.click('.map-card[data-i="0"]');
    check(!(await tipShown(2500)), 'Glowguard: no tips at the second start');

    await page.reload();
    await page.waitForSelector('#title:not(.hidden)', { timeout: 60000 });
    await page.$eval('#open-settings', (e) => e.click());
    await page.waitForSelector('#set-list [data-k="tips"]');
    await page.$eval('#set-list [data-k="tips"]', (e) => e.click());
    await page.$eval('#close-settings', (e) => e.click());
    await page.waitForTimeout(400);
    await page.goto(url('guard/'));
    await page.waitForSelector('#title:not(.hidden)', { timeout: 60000 });
    await page.click('#start', { force: true });
    await page.waitForSelector('#maps:not(.hidden)');
    await page.click('.map-card[data-i="0"]');
    check(await tipShown(), 'Glowguard: "Show tips again" brings them back');
    await through();

    // ---------------------------------------------------------------- Skyline Rush
    await page.goto(url('racer/?seed=5'));
    await page.waitForSelector('#start', { state: 'visible', timeout: 60000 });
    await page.click('#start', { force: true });
    await page.waitForSelector('#garage:not(.hidden)');
    await page.click('#race');
    check(await tipShown(), 'Skyline Rush: tips show before the first run');
    await page.waitForTimeout(1500);
    check(await page.evaluate(() => window.racer.state().state !== 'play'), 'Skyline Rush: the run waits while a tip is open');
    check(await through('racer-tip.png') === 3, 'Skyline Rush: three steps');
    await page.waitForFunction(() => window.racer.state().state === 'play', null, { timeout: 15000 })
      .then(() => ok('Skyline Rush: the run starts after the tips')).catch(() => fail('Skyline Rush: the run never started'));

    // ---------------------------------------------------------------- autoplay never shows tips
    await page.evaluate(() => localStorage.removeItem('arcade.coach'));
    await page.goto(new URL('guard/?autoplay&tips=on&timescale=4', base).href);
    check(!(await tipShown(5000)), 'autoplay: no tips');

    check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  } catch (e) { fail(e.message); }
  await browser.close();
  console.log(process.exitCode ? 'tips: FAILED' : 'tips: OK');
})();
