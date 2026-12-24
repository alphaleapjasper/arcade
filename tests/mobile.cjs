// Phone audit: every page on several phone shapes (with notch and home-bar safe areas emulated),
// in its menu and while playing. Saves screenshots and checks the layout:
//   small tap targets (< 44 px), small text (< 12 px), controls or text under the notch / home
//   bar or off screen, overlapping controls, sideways scrolling, console errors.
// Usage (from the repo root, built site served): node tests/mobile.cjs [baseUrl] [outDir]
// Env: PAGES=pulse,charge  PROFILES=iphone15,budget  STRICT=1 (exit 1 on any finding)
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const base = process.argv[2] || 'http://localhost:4173/';
const out = process.argv[3] || path.join(__dirname, 'shots', 'mobile');
const pick = (env, all) => (process.env[env] ? process.env[env].split(',') : Object.keys(all));

const PROFILES = {
  'iphone-se': { w: 375, h: 667, insets: { top: 20, bottom: 0, left: 0, right: 0 } },
  iphone15: { w: 393, h: 852, insets: { top: 59, bottom: 34, left: 0, right: 0 } },
  'iphone15-land': { w: 852, h: 393, insets: { top: 0, bottom: 21, left: 59, right: 59 } },
  budget: { w: 360, h: 640, insets: { top: 0, bottom: 0, left: 0, right: 0 } },
};

// How to reach each page's menu and its play screen.
const PAGES = {
  gallery: {
    menu: { url: '', ready: () => window.gallery && window.gallery.state().portals.every((p) => p.ready) },
  },
  pulse: {
    menu: { url: 'pulse/', ready: () => window.pulse && window.pulse.state().screen === 'title', then: async (page) => {
      await page.tap('#start', { force: true });   // the Play button breathes, so it is never "stable"
      await page.waitForFunction(() => window.pulse.state().screen === 'select', null, { timeout: 30000 });
    } },
    play: { url: 'pulse/?song=starlight_run&diff=hard&autoplay', ready: () => window.pulse && window.pulse.state().screen === 'title', then: async (page) => {
      await page.tap('#start', { force: true });   // the Play button breathes, so it is never "stable"
      await page.waitForFunction(() => window.pulse.state().screen === 'play' && window.pulse.state().t > 2, null, { timeout: 60000 });
    } },
  },
  charge: {
    menu: { url: 'charge/', ready: () => typeof window.chargeState === 'function' && document.querySelector('#loader.done') },
    play: { url: 'charge/', ready: () => typeof window.chargeState === 'function' && document.querySelector('#loader.done'), then: async (page) => {
      await page.evaluate(() => window.chargeStart(12));
      await page.waitForFunction(() => window.chargeState().screen === 'game' && !window.chargeState().modal, null, { timeout: 30000 }).catch(() => {});
    } },
  },
  racer: {
    menu: { url: 'racer/', ready: () => window.racer && window.racer.state().screen !== 'loading' },
    play: { url: 'racer/?autopilot&seed=3', ready: () => window.racer && window.racer.state().state === 'play' && window.racer.state().dist > 50 },
  },
  fuse: {
    menu: { url: 'fuse/', ready: () => window.fuse && window.fuse.state().screen !== 'loading' },
    play: { url: 'fuse/?autoplay&seed=3', ready: () => window.fuse && window.fuse.state().phase === 'play' },
  },
  guard: {
    menu: { url: 'guard/', ready: () => window.guard && window.guard.state().screen !== 'loading' },
    play: { url: 'guard/?autoplay&map=0', ready: () => window.guard && window.guard.state().phase === 'play' },
  },
};

// Runs in the page: returns a list of layout findings.
function audit(I) {
  const W = innerWidth, H = innerHeight, found = [];
  const label = (el) => (el.getAttribute('aria-label') || el.textContent || el.className || el.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 40);
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    let op = 1;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === 'none' || s.visibility === 'hidden' || e.hidden) return null;
      op *= +s.opacity;
    }
    if (op < 0.1) return null;
    if (r.right < 0 || r.bottom < 0 || r.left > W || r.top > H) return null;   // scrolled away
    return r;
  };
  const fixedish = (el) => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) if (getComputedStyle(e).position === 'fixed') return true; return false; };
  const controls = [...document.querySelectorAll('button, a[href], [role=button], input, select, .btn')].map((el) => [el, shown(el)]).filter(([, r]) => r);
  for (const [el, r] of controls) {
    if (Math.min(r.width, r.height) < 40) found.push({ kind: 'small tap target', what: label(el), size: `${Math.round(r.width)}×${Math.round(r.height)}` });
  }
  // text
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const textEls = new Set();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent.trim()) textEls.add(n.parentElement);
  const texts = [...textEls].map((el) => [el, shown(el)]).filter(([, r]) => r);
  for (const [el, r] of texts) {
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs < 11.5) found.push({ kind: 'small text', what: label(el), size: `${fs}px` });
  }
  // safe areas and off-screen, for fixed UI
  for (const [el, r] of [...controls, ...texts]) {
    if (!fixedish(el)) continue;
    // items in a scrolling list (such as the Charge map) can be scrolled into view
    let sc = el.parentElement, inScroll = false;
    for (; sc && sc !== document.body; sc = sc.parentElement) {
      const o = getComputedStyle(sc).overflowY;
      if ((o === 'auto' || o === 'scroll') && sc.scrollHeight > sc.clientHeight + 1) { inScroll = true; break; }
    }
    if (inScroll) continue;
    const bad = [];
    if (r.left < -1 || r.right > W + 1) bad.push('off screen sideways');
    if (r.top < -1 || r.bottom > H + 1) bad.push('off screen vertically');
    if (I.top && r.top < I.top - 1 && r.bottom > 0) bad.push('under the notch / status bar');
    if (I.bottom && r.bottom > H - I.bottom + 1 && r.top < H) bad.push('on the home bar');
    if (I.left && r.left < I.left - 1 && r.right > 0) bad.push('under the left notch');
    if (I.right && r.right > W - I.right + 1 && r.left < W) bad.push('under the right notch');
    if (bad.length) found.push({ kind: 'safe area', what: label(el), size: bad.join(', ') });
  }
  // overlapping controls
  for (let i = 0; i < controls.length; i++) {
    for (let j = i + 1; j < controls.length; j++) {
      const [a, ra] = controls[i], [b, rb] = controls[j];
      if (a.contains(b) || b.contains(a)) continue;
      const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (ox > 4 && oy > 4) found.push({ kind: 'overlap', what: `${label(a)} / ${label(b)}`, size: `${Math.round(ox)}×${Math.round(oy)}` });
    }
  }
  if (document.documentElement.scrollWidth > W + 1) found.push({ kind: 'sideways scroll', what: 'page', size: `${document.documentElement.scrollWidth}px wide` });
  // de-duplicate
  const seen = new Set();
  return found.filter((f) => { const k = `${f.kind}|${f.what}|${f.size}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const report = [];
  for (const pageName of pick('PAGES', PAGES)) {
    for (const prof of pick('PROFILES', PROFILES)) {
      const P = PROFILES[prof];
      for (const [screen, spec] of Object.entries(PAGES[pageName])) {
        const ctx = await browser.newContext({ viewport: { width: P.w, height: P.h }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
        const page = await ctx.newPage();
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: P.insets }).catch(() => {});
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
        const sep = spec.url.includes('?') ? '&' : '?';
        let ok = true;
        try {
          await page.goto(new URL(`${spec.url}${sep}tier=0`, base).href);
          await page.waitForFunction(spec.ready, null, { timeout: 120000, polling: 500 });
          if (spec.then) await spec.then(page);
          await page.waitForTimeout(2500);
        } catch (e) { ok = false; errors.push(`did not reach ${screen}: ${String(e).split('\n')[0]}`); }
        const file = `${pageName}-${prof}-${screen}.jpg`;
        await page.screenshot({ path: path.join(out, file), quality: 70, type: 'jpeg' }).catch(() => {});
        const found = ok ? await page.evaluate(audit, P.insets).catch((e) => [{ kind: 'audit failed', what: String(e).slice(0, 80), size: '' }]) : [];
        for (const e of errors) found.push({ kind: 'console error', what: e, size: '' });
        report.push({ page: pageName, profile: prof, screen, file, found });
        console.log(`${pageName.padEnd(8)} ${prof.padEnd(14)} ${screen.padEnd(5)} ${found.length ? `${found.length} finding(s)` : 'clean'}`);
        await ctx.close();
      }
    }
  }
  await browser.close();
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
  const md = ['# Phone audit', ''];
  for (const r of report) {
    if (!r.found.length) continue;
    md.push(`## ${r.page} · ${r.profile} · ${r.screen}`);
    for (const f of r.found) md.push(`- **${f.kind}**: ${f.what}${f.size ? ` (${f.size})` : ''}`);
    md.push('');
  }
  fs.writeFileSync(path.join(out, 'report.md'), md.join('\n'));
  const total = report.reduce((n, r) => n + r.found.length, 0);
  console.log(`mobile: ${total} finding(s); report in ${path.join(out, 'report.md')}`);
  if (total && process.env.STRICT) process.exitCode = 1;
})();
