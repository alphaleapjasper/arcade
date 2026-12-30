// Each rebuilt game as an iPad opens it, held sideways: it takes the tablet's quality and not a desktop's, the page is no wider
// than the screen while it loads, every shader is built in the background and before play (Safari stands still for one that
// isn't: a dead poster, or a game that sticks as you enter), it plays on, and when the graphics stop for good it says so.
// Then once more without WebGPU, as an iPad from before iPadOS 26: it must still load and start.
// Needs a real GPU. Usage (repo root, dev server or a served build): node tests/ready.cjs [baseUrl]    GAMES=fuse,pulse  ONLY=new|old
'use strict';
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:5173/', only = process.env.GAMES?.split(',');
const GAMES = {
  racer: { url: 'racer/circuit.html', go: ['#go-race', '#s-go'], playing: 'drive' },
  guard: { url: 'guard/garden.html', go: ['#start'], playing: 'play' },
  fuse: { url: 'fuse/arena.html', go: ['#start', '#s-play'], playing: 'play' },
  pulse: { url: 'pulse/live.html?song=neon_drive', go: ['#start', '#s-play'], playing: 'play' },
  paintball: { url: 'paintball/', go: ['#start'], playing: 'play' },
};
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'BAD '} ${msg}`); if (!ok) process.exitCode = 1; };

/** An iPad's answers, and a note of every shader the game asks for. */
const asIPad = () => {
  Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' }); Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 });
  const loaded = () => document.getElementById('loader')?.classList.contains('done'), seen = window.shaders = { early: new Set(), sync: 0, late: [], baked: 0, unbaked: 0 };
  for (const how of ['createRenderPipeline', 'createRenderPipelineAsync']) {
    const own = window.GPUDevice?.prototype[how]; if (!own) return;
    window.GPUDevice.prototype[how] = function (d) { if (/PMREM/.test(d.label)) seen[/Async/.test(how) ? 'unbaked' : 'baked']++; if (!loaded()) { seen.early.add(d.label); if (!/Async/.test(how)) seen.sync++; } else if (!seen.early.has(d.label)) seen.late.push(d.label); return own.call(this, d); };      // one asked for again comes from the browser's cache
  }
};

(async () => {
  const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] });
  for (const [id, g] of Object.entries(GAMES)) {
    if ((only && !only.includes(id)) || process.env.ONLY === 'old') continue;
    const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, serviceWorkers: 'block' }), page = await ctx.newPage(), errors = [], S = () => page.evaluate((k) => window[k].state(), id);
    page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); }); await page.addInitScript(asIPad);
    let open; const gate = new Promise((r) => { open = r; }); await page.route(/\/main(-[\w-]+)?\.(js|css)/, async (r) => { await gate; await r.continue(); });      // hold the game's code back: this is the page a slow connection sees
    await page.goto(new URL(g.url, base).href, { waitUntil: 'commit' }); await page.waitForSelector('#loader.ready'); await page.waitForTimeout(300);
    const wide = await page.evaluate(() => { const top = document.body; return Math.max(document.documentElement.scrollWidth, top.scrollWidth, ...[...top.querySelectorAll('body > :not(#loader), body > :not(#loader) svg')].map((e) => e.getBoundingClientRect().width)) - innerWidth; }); check(wide <= 0, `${id}: the page fits the screen before the game's code arrives${wide > 0 ? ` (${Math.round(wide)} px over)` : ''}`); open();
    const up = await page.waitForFunction(() => document.getElementById('loader').hidden, null, { timeout: 90000 }).then(() => true, () => false); check(up, `${id}: loads`); if (!up) { console.log(errors.slice(0, 3)); await ctx.close(); continue; }
    const first = await S(); check(first.webgpu === true && first.tier === 1, `${id}: a tablet's quality (tier ${first.tier})`);
    for (const b of g.go) { await page.click(b); await page.waitForTimeout(500); } check(await page.waitForFunction(([k, want]) => window[k].state().screen === want, [id, g.playing], { timeout: 20000 }).then(() => true, () => false), `${id}: starts`); await page.waitForTimeout(5000);
    const { sync, late, early, baked, unbaked } = await page.evaluate(() => ({ ...window.shaders, early: window.shaders.early.size })); check(baked > 0 && !unbaked, `${id}: the sky's light is baked at once, not skipped (${baked}, ${unbaked} put off)`); check(sync <= 8, `${id}: ${early} shaders built in the background, ${sync} not`); check(!late.length, `${id}: none left for play${late.length ? `: ${late.slice(0, 5).join(', ')}` : ''}`);
    check((await S()).screen === g.playing, `${id}: still playing`); check(!errors.length, `${id}: no errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
    await page.evaluate((k) => { const r = (window[k].stage || window[k].film).renderer; r.onDeviceLost({ api: 'WebGPU', message: 'a test', reason: 'unknown' }); }, id); check(await page.locator('#stopped button').isVisible() && await page.locator('#stopped a').getAttribute('href') === '../', `${id}: when the graphics stop it says so, with a way on`); await ctx.close();
  }
  for (const [id, g] of Object.entries(GAMES)) {
    if ((only && !only.includes(id)) || process.env.ONLY === 'new') continue;
    const ctx = await browser.newContext({ viewport: { width: 820, height: 1094 }, hasTouch: true, serviceWorkers: 'block' }), page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(String(e))); await page.addInitScript(asIPad); await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }));
    await page.goto(new URL(g.url, base).href, { waitUntil: 'commit' }); const up = await page.waitForFunction(() => document.getElementById('loader').hidden, null, { timeout: 60000 }).then(() => true, () => false); check(up, `${id}, no WebGPU: loads`); if (!up) { await ctx.close(); continue; }
    for (const b of g.go) { await page.click(b); await page.waitForTimeout(500); } check(await page.waitForFunction(([k, want]) => window[k].state().screen === want, [id, g.playing], { timeout: 20000 }).then(() => true, () => false) && (await page.evaluate((k) => window[k].state().webgpu, id)) === false, `${id}, no WebGPU: starts`); check(!errors.length, `${id}, no WebGPU: no errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`); await ctx.close();
  }
  await browser.close(); console.log(process.exitCode ? 'ready: FAILED' : 'ready: OK');
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
