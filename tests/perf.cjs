// Frame cost on a simulated mid-range phone: Pixel-class viewport, touch, and the CPU slowed
// 4x through the DevTools protocol. Plays each page for a while and prints frame stats from
// window.__perf (src/shared/perf.js). Usage (from the repo root): node tests/perf.cjs [baseUrl]
// Env: THROTTLE (default 4), SECONDS (default 12), PAGES (comma list), GPU=1 to use the real GPU.
// Note: in a container without a GPU, WebGL runs in software (SwiftShader), so fps here is far
// below a real phone; the useful numbers are cpu ms (JS + draw submission), draw calls, hitches.
'use strict';
const { chromium, devices } = require('playwright');

const base = process.argv[2] || 'http://localhost:5173/';
const THROTTLE = +(process.env.THROTTLE || 4);
const SECONDS = +(process.env.SECONDS || 12);
const only = process.env.PAGES ? process.env.PAGES.split(',') : null;

const scenarios = {
  gallery: {
    url: '',
    ready: () => window.gallery && window.gallery.state().portals.every((p) => p.ready),
  },
  pulse: {
    url: 'pulse/?song=overdrive&diff=hard&autoplay&simclock=1',
    ready: () => window.pulse && window.pulse.state().screen === 'play' && window.pulse.state().t > 2,
  },
  charge: {
    url: 'charge/',
    ready: () => window.chargeState && window.chargeState().screen,
    async start(page) {
      await page.evaluate(() => window.chargeStart(45));
      await page.waitForFunction(() => window.chargeState().screen === 'game', null, { timeout: 30000 });
      await page.evaluate(() => {   // keep the board busy: tap the best move whenever it settles
        setInterval(() => {
          const { board } = window.chargeDebug();
          if (board && !board.busy()) { const i = board.bestMove(); if (i >= 0) window.chargeTap(i); }
        }, 700);
      });
    },
  },
  racer: {
    url: 'racer/?autopilot&seed=7',
    ready: () => window.racer && window.racer.state().state === 'play' && window.racer.state().dist > 50,
  },
  fuse: {
    url: 'fuse/?autoplay&seed=7',
    ready: () => window.fuse && window.fuse.state().phase === 'play' && window.fuse.state().time > 3,
  },
  guard: {
    url: 'guard/?autoplay&map=1&timescale=2',
    ready: () => window.guard && window.guard.state().wave >= 4 && window.guard.state().enemies >= 8,
  },
};

(async () => {
  const args = process.env.GPU ? [] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const browser = await chromium.launch({ args });
  const rows = [];
  for (const [name, sc] of Object.entries(scenarios)) {
    if (only && !only.includes(name)) continue;
    const ctx = await browser.newContext({ ...devices['Pixel 7'] });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const cdp = await ctx.newCDPSession(page);
    const t0 = Date.now();
    const resp = await page.goto(new URL(sc.url, base).href).catch(() => null);
    if (!resp || resp.status() >= 400) { console.log(`${name}: not available, skipped`); await ctx.close(); continue; }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
    if (sc.start) { await page.waitForFunction(sc.ready, null, { timeout: 120000 }); await sc.start(page); }
    await page.waitForFunction(sc.ready, null, { timeout: 120000, polling: 250 });
    const readyS = (Date.now() - t0) / 1000;
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.__perf.reset());
    await page.waitForTimeout(SECONDS * 1000);
    const s = await page.evaluate(() => window.__perf.snapshot());
    rows.push({ name, readyS, ...s });
    if (errors.length) console.log(`${name}: page errors:\n  ${errors.join('\n  ')}`);
    await ctx.close();
  }
  await browser.close();
  const f = (v, d = 1) => (typeof v === 'number' ? v.toFixed(d) : String(v));
  console.log(`\nCPU x${THROTTLE}, Pixel 7 viewport${process.env.GPU ? '' : ', software WebGL'}`);
  console.log('page      ready s  fps   frame p99  cpu ms  cpu p99  hitches  calls(max)  tris    tier');
  for (const r of rows) {
    console.log(`${r.name.padEnd(9)} ${f(r.readyS).padStart(7)}  ${f(r.fps, 0).padStart(4)}  ${f(r.frameP99, 0).padStart(9)}  ${f(r.cpuMs).padStart(6)}  ${f(r.cpuP99).padStart(7)}  ${String(r.long).padStart(7)}  ${(r.calls + '(' + r.maxCalls + ')').padStart(10)}  ${(Math.round(r.tris / 1000) + 'k').padStart(5)}  ${r.tier}`);
  }
})();
