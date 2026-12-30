// The Arcade's hall (index.html) in a browser. Desktop: it starts at the door, pointing at an exhibit raises its lamps, a click
// walks up to it, keys, wheel and the wordmark move about, every Play and card opens its game, sheets open and close, old saves show.
// Phone: it starts at an exhibit, a swipe moves one along, Back closes a sheet, Continue. Last: a browser without WebGL 2 still
// gets the still picture and working links. No console errors anywhere.
// Usage (repo root, dev server or a served build): node tests/hall.cjs [baseUrl] [outDir]    ONLY=desktop|phone|plain
'use strict';
const path = require('path'), fs = require('fs'), { chromium, devices } = require('playwright');
const base = process.argv[2] || 'http://localhost:5173/', out = process.argv[3] || path.join(__dirname, 'shots', 'hall'), gpu = process.env.GPU ? process.env.GPU !== '0' : process.platform === 'darwin', only = process.env.ONLY;
const args = gpu ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], ignore = /GPU stall|GL Driver Message|AudioContext was not allowed/;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'BAD '} ${msg}`); if (!ok) process.exitCode = 1; return ok; };
const IDS = ['racer', 'guard', 'fuse', 'pulse', 'paintball'], PAGES = { racer: '/racer/circuit.html', guard: '/guard/garden.html', fuse: '/fuse/arena.html', pulse: '/pulse/live.html', paintball: '/paintball/' };
const PHONE = { racer: 'racer/', guard: 'guard/', fuse: 'fuse/', pulse: 'pulse/live.html' };      // what a phone opens (src/shared/device.js)
const SAVES = { 'arcade.racer.gt': { best: { evening: { t: 74.21 } }, races: 5, wins: 2, podiums: 3 }, 'arcade.guard': { stars: { valley: 3, rivers: 2 }, won: 4 }, 'arcade.fuse': { matches: 9, wins: 4, kos: 31, bestStreak: 3 }, 'arcade.pulse.best': { 'neon_drive:normal': { score: 912345, grade: 'S', stars: 3, fc: true } }, 'arcade.charge.save': { stars: [3, 2] } };

(async () => {
  fs.mkdirSync(out, { recursive: true }); const browser = await chromium.launch({ ...(gpu ? { channel: 'chromium' } : {}), args }), errors = [];
  const open = async (name, opts, { saves = SAVES, last, url = '' } = {}) => {
    const ctx = await browser.newContext(opts), page = await ctx.newPage(); page.on('console', (m) => { if (m.type() === 'error' && !ignore.test(m.text())) errors.push(`${name}: ${m.text().slice(0, 300)}`); }); page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
    await page.addInitScript(([s, l]) => { if (localStorage['arcade.seeded']) return; localStorage['arcade.seeded'] = 1; for (const [k, v] of Object.entries(s)) localStorage[k] = JSON.stringify(v); if (l) localStorage['arcade.last'] = JSON.stringify(l); }, [saves, last]);
    await page.goto(base + url); return { ctx, page };
  };
  const live = (p) => p.waitForFunction(() => document.body.classList.contains('hall-on'), null, { timeout: 60000 }), state = (p) => p.evaluate(() => window.gallery.state()), at = (p, id) => p.waitForFunction((x) => { const s = window.gallery.state(); return s.at === x && !s.moving; }, id, { timeout: 30000 }).then(() => true, () => false);
  const shot = (p, n) => p.screenshot({ path: path.join(out, `${n}.png`) }), opens = async (p, id) => p.waitForURL((u) => u.pathname.endsWith(PAGES[id]), { timeout: 15000, waitUntil: 'commit' }).then(() => true, () => false);

  if (!only || only === 'desktop') {
    const { ctx, page } = await open('desktop', { viewport: { width: 1440, height: 900 } }); await live(page);
    check((await state(page)).at === 'hall', 'desktop: starts at the door, with the whole hall in view'); check(await page.locator('.h-hello').isVisible() && !(await page.locator('#l-card').isVisible()), 'no game is chosen yet'); check(await page.locator('#l-dots > *').count() === IDS.length && !/charge/i.test(await page.evaluate(() => document.body.innerText)), 'five cards, none of them Charge'); await page.waitForTimeout(2500); await shot(page, 'door');
    // pointing at an exhibit
    const box = await page.evaluate(() => window.gallery.box('guard')); const before = (await state(page)).lamps; await page.mouse.move(1440 * (box[0] + box[2]) / 2, 900 * (box[1] * 0.35 + box[3] * 0.65)); await page.waitForTimeout(1600); const after = (await state(page)).lamps;
    check(after.sun > before.sun * 1.15 && after.key < before.key * 0.6, `pointing at the lantern raises its light (${before.sun.toFixed(2)} to ${after.sun.toFixed(2)}) and dims the rest`); check(/Glowguard/.test(await page.locator('#h-tag').innerText()), 'its name shows over it'); await shot(page, 'pointing');
    await page.mouse.click(1440 * (box[0] + box[2]) / 2, 900 * (box[1] * 0.35 + box[3] * 0.65)); check(await at(page, 'guard'), 'a click walks up to it'); check(await page.locator('#l-title').innerText() === 'Glowguard' && await page.locator('#l-play').isVisible(), 'its name and Play are there'); await page.waitForTimeout(1500); await shot(page, 'guard');
    await page.keyboard.press('ArrowRight'); check(await at(page, 'fuse'), 'right arrow: the next one'); check(/4 matches won/.test(await page.locator('#l-best').innerText()), 'your record shows'); await page.waitForTimeout(1500); await shot(page, 'fuse');
    await page.mouse.move(700, 300); await page.mouse.wheel(0, 120); check(await at(page, 'pulse'), 'the wheel: the next one'); await page.waitForTimeout(1500); await shot(page, 'pulse'); await page.waitForTimeout(500);
    await page.keyboard.press('Escape'); check(await at(page, 'hall'), 'Escape: back to the door'); await page.click('#l-dots [data-i="0"]'); check(await at(page, 'racer'), 'a card walks to its exhibit'); check(/1:14\.210/.test(await page.locator('#l-best').innerText()), 'best lap shows'); await page.waitForTimeout(1500); await shot(page, 'racer');
    await page.click('#h-home'); check(await at(page, 'hall'), 'the wordmark: back to the door');
    // The physical display is independently lit and clickable, in front of the stage.
    const paint = await page.evaluate(() => window.gallery.box('paintball'));
    const px = 720 * (paint[0] + paint[2]), py = 450 * (paint[1] + paint[3]);
    await page.mouse.move(px, py);
    await page.waitForTimeout(1200);
    check((await state(page)).lamps.paint > .8 && /chromafront/i.test(await page.locator('#h-tag').innerText()), 'the mask lights up and identifies Chromafront');
    await page.mouse.click(px, py);
    check(await at(page, 'paintball') && (await state(page)).views.includes('paintball'), 'the stand has a dedicated view');
    check(await page.locator('#l-title').evaluate(e => getComputedStyle(e).fontFamily.startsWith('Anton') && document.fonts.check('32px Anton')), 'the game title uses Anton');
    check(!await page.locator('#l-online').isVisible(), 'no stale online link');
    // Sample the amber lens at the backwards extreme of idle movement.
    await page.evaluate(() => window.gallery.hold(36));
    await page.waitForTimeout(500);
    const lens = await page.screenshot({ clip: { x: 860, y: 218, width: 140, height: 60 } });
    const amber = await page.evaluate(async encoded => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + encoded;
      await img.decode();
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(img, 0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return r > 135 && r > g * 1.25 && g > b;
    }, lens.toString('base64'));
    check(amber, 'the amber lens stays visible when the camera drifts back');
    await shot(page, 'paintball');
    // walking about faster than the camera can follow
    await page.evaluate(() => { for (const i of [0, 1, 2, 3, 2, 1]) window.lobby.select(i); }); check(await at(page, 'guard'), 'changing your mind quickly ends where you last chose');
    // sheets
    await page.click('#t-progress'); await page.waitForSelector('#s-progress:not(.hidden) .p-game'); check(await page.locator('.p-game').count() === IDS.length && /2 of 5/.test(await page.locator('#p-list').innerText()), 'Progress lists the five games and your races'); await shot(page, 'progress'); await page.keyboard.press('Escape'); await page.waitForTimeout(300); check(!(await page.locator('#s-progress').isVisible()) && (await state(page)).at === 'guard', 'Escape closes the sheet and leaves you where you were');
    await page.click('#l-today'); await page.waitForSelector('#s-today:not(.hidden) .td-list li'); check(await page.locator('.td-list li').count() === 3, 'Today shows three challenges'); await page.click('#s-today .h-close'); await page.click('#t-settings'); await page.waitForSelector('#s-settings:not(.hidden) [data-k="sound"]'); await page.click('#s-settings .h-close'); await page.click('#l-about'); check(/Skyline Ring/.test(await page.locator('#about-body').innerText()), 'About describes the games'); await page.click('#s-about .h-close');
    const kept = await page.evaluate(() => [localStorage['arcade.charge.save'], localStorage['arcade.guard']]); check(kept[0] === JSON.stringify(SAVES['arcade.charge.save']) && kept[1] === JSON.stringify(SAVES['arcade.guard']), 'saves are left as they were');
    await page.setViewportSize({ width: 700, height: 1000 }); await page.waitForTimeout(400); check(await at(page, 'guard') && (await state(page)).views.some((v) => v === 'guard_tall'), 'a tall window gets the tall picture'); await page.setViewportSize({ width: 1440, height: 900 }); await at(page, 'guard'); await ctx.close();
    await Promise.all(IDS.map(async (id, i) => { const q = await open(`play ${id}`, { viewport: { width: 1280, height: 800 } }); await live(q.page); await q.page.click(`#l-dots [data-i="${i}"]`); await at(q.page, id); await q.page.click('#l-play'); check(await opens(q.page, id), `Play opens ${PAGES[id]}`); if (id === 'fuse') { await q.page.goBack(); await q.page.waitForFunction(() => window.gallery?.state().at, null, { timeout: 30000 }).catch(() => {}); const s = await q.page.evaluate(() => ({ at: window.gallery?.state().at, gone: document.body.classList.contains('leaving') })); check(s.at === 'fuse' && !s.gone, 'coming back from a game: still at its exhibit'); } await q.ctx.close(); }));
  }

  if (!only || only === 'phone') {
    const { ctx, page } = await open('phone', { ...devices['iPhone 13'], deviceScaleFactor: 2 }, { last: { game: 'guard', label: 'Glow Valley', at: Date.now() } }); await live(page); let s = await state(page);
    check(s.at === 'guard' && s.views.every((v) => /_tall$/.test(v)), 'phone: starts at the game you last played, in tall pictures only'); check(await page.locator('#continue').isVisible() && /Glowguard/.test(await page.locator('#continue').innerText()), 'Continue is offered');
    const cdp = await ctx.newCDPSession(page), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }), swipe = async (dx) => { await touch('touchStart', 195, 260); for (let k = 1; k <= 8; k++) { await touch('touchMove', 195 + dx * k / 8, 260); await page.waitForTimeout(16); } await touch('touchEnd'); };
    await swipe(-170); check(await at(page, 'fuse'), 'a swipe moves one along'); await swipe(170); check(await at(page, 'guard'), 'and back'); await swipe(-20); await page.waitForTimeout(700); check((await state(page)).at === 'guard' && await page.evaluate(() => Math.abs(window.lobby.offset - window.lobby.index) < 0.01), 'a nudge settles back'); await page.waitForTimeout(1200); await shot(page, 'phone');
    await page.tap('#t-progress'); await page.waitForSelector('#s-progress:not(.hidden) .p-game'); await page.goBack(); await page.waitForSelector('#s-progress.hidden', { state: 'attached', timeout: 5000 }).catch(() => {}); check(!(await page.locator('#s-progress').isVisible()) && new URL(page.url()).pathname === new URL(base).pathname, 'Back closes the sheet and stays in the hall');
    const small = await page.evaluate(() => [...document.querySelectorAll('.h-ui button, .h-ui a')].filter((e) => e.offsetParent && getComputedStyle(e).visibility !== 'hidden').map((e) => [e.id || e.className || e.dataset.i, e.getBoundingClientRect()]).filter(([, r]) => r.height < 44 || r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1).map(([n, r]) => `${n} ${Math.round(r.width)}x${Math.round(r.height)}`)); check(!small.length, `every control is at least 44 px and on the screen${small.length ? ': ' + small.join(', ') : ''}`);
    await page.tap('#l-dots [data-i="4"]');
    check(await at(page, 'paintball') && (await state(page)).views.includes('paintball_tall'), 'Chromafront has a portrait display');
    await shot(page, 'paintball-phone');
    const stand = await page.evaluate(() => { navigator.share = async (d) => { window.sent = d.url; }; return window.gallery.box('paintball'); }); await page.touchscreen.tap(390 * (stand[0] + stand[2]) / 2, page.viewportSize().height * (stand[1] + stand[3]) / 2); check(await page.waitForFunction(() => /\/paintball\/$/.test(window.sent), null, { timeout: 4000 }).then(() => true, () => false), 'a tap on the picture shares the link too');
    check(!(await page.locator('#l-play').isVisible()) && await page.locator('#l-send').isVisible() && /laptop or iPad/.test(await page.locator('#l-where').innerText()), 'Chromafront: no Play on a phone, the link to send instead, and why');
    for (const [i, id] of IDS.entries()) if (id !== 'paintball') { await page.tap(`#l-dots [data-i="${i}"]`); await at(page, id); const href = await page.locator('#l-play').getAttribute('href'); check(href === PHONE[id] && (await page.locator('#l-where').innerText() !== '') === (id !== 'pulse'), `${id}: a phone plays ${href}`); }
    await page.tap('#continue'); check(await page.waitForURL((u) => u.pathname.endsWith('/guard/'), { timeout: 15000, waitUntil: 'commit' }).then(() => true, () => false), 'Continue opens the version a phone can play'); await ctx.close();
    const lite = await open('phone, Chromafront last', { ...devices['iPhone 13'], deviceScaleFactor: 1 }, { saves: { ...SAVES, 'arcade.racer': { best: 48210, bestDist: 3961, runs: 12 } }, last: { game: 'paintball', label: 'Foundry Yard', at: Date.now() } }); await live(lite.page); check(!(await lite.page.locator('#continue').isVisible()), 'no Continue for a game the phone can\'t open'); await lite.page.tap('#l-dots [data-i="0"]'); check(/48,210/.test(await lite.page.locator('#l-best').innerText()), 'Skyline Rush shows the phone version\'s record'); await lite.ctx.close();
    const pad = await open('iPad', { ...devices['iPad (gen 7)'], deviceScaleFactor: 1 }); await live(pad.page); await pad.page.tap('#l-dots [data-i="4"]'); await at(pad.page, 'paintball'); check(await pad.page.locator('#l-play').getAttribute('href') === 'paintball/' && !(await pad.page.locator('#l-send').isVisible()), 'an iPad gets Chromafront, and the rest whole'); await pad.ctx.close();
    const side = await open('phone sideways', { ...devices['iPhone 13 landscape'], deviceScaleFactor: 2 }); await live(side.page); check(await side.page.locator('#l-play').isVisible() && await side.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sideways: Play is on the screen'); await side.page.waitForTimeout(1500); await shot(side.page, 'sideways'); await side.ctx.close();
  }

  if (!only || only === 'plain') {
    const { ctx, page } = await open('plain', { viewport: { width: 1280, height: 800 } }); await page.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return k === 'webgl2' ? null : get.call(this, k, ...a); }; }); await page.goto(base); await page.waitForFunction(() => document.body.classList.contains('no-hall'), null, { timeout: 20000 });
    check(await page.evaluate(() => +getComputedStyle(document.querySelector('.poster')).opacity === 1), 'without WebGL 2: the still picture stays'); await page.click('#l-dots [data-i="3"]'); await page.click('#l-play'); check(await opens(page, 'pulse'), 'and Play still works'); await ctx.close();
  }
  check(!errors.length, `no console errors${errors.length ? `:\n  ${[...new Set(errors)].slice(0, 6).join('\n  ')}` : ''}`); await browser.close(); console.log(process.exitCode ? 'hall: FAILED' : 'hall: OK');
})();
