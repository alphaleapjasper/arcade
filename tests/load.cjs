// First-visit load times on a slow phone network, against the BUILT site (no cache, no worker):
//   npm run build && npx vite preview --port 4173 &
//   node tests/load.cjs [baseUrl]
// Network: DevTools "Fast 3G" (562.5 ms latency, 1.44 Mbps down, 675 kbps up), CPU x4.
'use strict';
const { chromium, devices } = require('playwright');

const base = process.argv[2] || 'http://localhost:4173/';
const pages = {
  gallery: { url: '', ready: () => document.body.classList.contains('hall-on') },
  pulse: { url: 'pulse/', ready: () => !!document.querySelector('#loader.done') },
  charge: { url: 'charge/', ready: () => !!document.querySelector('#loader.done') },
  racer: { url: 'racer/', ready: () => window.racer && window.racer.state().screen === 'title' },
  fuse: { url: 'fuse/', ready: () => window.fuse && window.fuse.state().screen === 'title' },
  guard: { url: 'guard/', ready: () => window.guard && window.guard.state().screen === 'title' },
};

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const rows = [];
  const only = process.env.PAGES ? process.env.PAGES.split(',') : null;
  for (const [name, p] of Object.entries(pages)) {
    if (only && !only.includes(name)) continue;
    const ctx = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 562.5, downloadThroughput: 1.44e6 / 8, uploadThroughput: 675e3 / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    let bytes = 0;
    cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
    const t0 = Date.now();
    await page.goto(new URL(p.url, base).href, { waitUntil: 'commit' });
    await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0, null, { timeout: 60000, polling: 100 });
    const fcp = await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0].startTime / 1000);
    let ready = NaN;
    try {
      await page.waitForFunction(p.ready, null, { timeout: 180000, polling: 200 });
      ready = (Date.now() - t0) / 1000;
    } catch { /* reported as NaN */ }
    rows.push({ name, fcp, ready, mb: bytes / 1048576 });
    await ctx.close();
  }
  await browser.close();
  console.log('\nFast 3G, CPU x4, first visit (no cache)');
  console.log('page      first paint s  ready s  downloaded');
  for (const r of rows) console.log(`${r.name.padEnd(9)} ${r.fcp.toFixed(2).padStart(13)}  ${r.ready.toFixed(1).padStart(7)}  ${r.mb.toFixed(2).padStart(7)} MB`);
})();
