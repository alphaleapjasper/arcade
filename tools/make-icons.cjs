// Renders the app icons (public/icons/*.png) from one SVG: a neon "A" on the night-purple tile.
// Usage (from the repo root): node tools/make-icons.cjs
'use strict';
const path = require('path');
const { chromium } = require('playwright');

const out = path.join(__dirname, '..', 'public', 'icons');
// pad: fraction of the canvas kept clear around the mark (maskable icons need a 10% safe zone, more is safer)
const svg = (pad, round) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <radialGradient id="bg" cx="50%" cy="38%" r="75%">
      <stop offset="0" stop-color="#3a1478"/><stop offset=".55" stop-color="#170636"/><stop offset="1" stop-color="#07041a"/>
    </radialGradient>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ff3df2"/><stop offset=".5" stop-color="#ffcf4d"/><stop offset="1" stop-color="#29e7ff"/>
    </linearGradient>
    <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="14" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <rect width="512" height="512" rx="${round ? 112 : 0}" fill="url(#bg)"/>
  <g transform="translate(256 256) scale(${1 - pad * 2}) translate(-256 -256)">
    <g stroke="#ffffff10" stroke-width="2">${Array.from({ length: 7 }, (_, i) => `<line x1="${40 + i * 72}" y1="380" x2="${256 + (i - 3) * 150}" y2="512"/>`).join('')}
      <line x1="0" y1="400" x2="512" y2="400"/><line x1="0" y1="440" x2="512" y2="440"/></g>
    <path d="M256 92 L392 404 H330 L304 342 H208 L182 404 H120 Z M256 196 L226 290 H286 Z" fill="none"
      stroke="url(#g)" stroke-width="26" stroke-linejoin="round" filter="url(#glow)"/>
  </g>
</svg>`;

// [CSS width, CSS height, pixel ratio] of iPhones in use; index.html links each with a media query.
const SPLASH = [[440, 956, 3], [430, 932, 3], [402, 874, 3], [393, 852, 3], [390, 844, 3], [375, 812, 3], [414, 896, 2], [375, 667, 2]];
const FONT = require('fs').readFileSync(path.join(__dirname, '..', 'public', 'fonts', 'Fredoka-Bold.woff2')).toString('base64');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const shots = [
    ['icon-192.png', 192, 0.06, true], ['icon-512.png', 512, 0.06, true],
    ['maskable-512.png', 512, 0.16, false], ['apple-touch-icon.png', 180, 0.1, false],
    ['favicon-64.png', 64, 0.02, true],
  ];
  for (const [name, size, pad, round] of shots) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{width:${size}px;height:${size}px;display:block}</style>${svg(pad, round)}`);
    await page.screenshot({ path: path.join(out, name), omitBackground: true });
    console.log('wrote', name);
  }
  // iPhone launch screens (shown while the installed app opens): the icon and the wordmark on the
  // night background, one per screen size, portrait. Not precached (see vite.config.js).
  const splashDir = path.join(__dirname, '..', 'public', 'splash');
  require('fs').mkdirSync(splashDir, { recursive: true });
  for (const [w, h, dpr] of SPLASH) {
    const p2 = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
    await p2.setContent(`<style>
      @font-face { font-family: F; src: url('data:font/woff2;base64,${FONT}') format('woff2'); }
      html,body{margin:0;height:100%;background:#07041a}
      body{display:grid;place-content:center;justify-items:center;gap:26px}
      svg{width:132px;height:132px;display:block}
      b{font:700 22px F,sans-serif;letter-spacing:.5em;padding-left:.5em;color:#cfc3f2}</style>${svg(0.06, true)}<b>ARCADE</b>`);
    await p2.waitForTimeout(100);
    const name = `splash-${w * dpr}x${h * dpr}.png`;
    await p2.screenshot({ path: path.join(splashDir, name) });
    await p2.close();
    console.log('wrote', name);
  }
  await browser.close();
})();
