// Share images (public/og/<game>.jpg, 1200x630) from each game's key art: the poster's subject
// cropped wide with the game's name and tagline on the left, in the Arcade's own font.
// Run from arcade/ after tools/art/normalize.py:  node tools/art/og.cjs
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..', '..');
const pub = path.join(root, 'public');
const url = (p) => 'file://' + p;

(async () => {
  const { GAMES } = await import(url(path.join(root, 'src', 'gallery', 'games.js')));
  const font = url(path.join(root, '..', 'game', 'charge', 'fonts', 'Fredoka-Bold.woff2'));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  for (const g of GAMES) {
    const art = url(path.join(pub, g.id, 'art', 'key.webp'));
    const html = `<!doctype html><style>
      @font-face { font-family: F; src: url(${font}); }
      html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; background: #05030f; font-family: F, sans-serif; }
      .bg { position: absolute; inset: 0; background: url(${art}) 50% 24% / 100% auto no-repeat; }
      .shade { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(5,3,15,.92) 0%, rgba(5,3,15,.7) 34%, rgba(5,3,15,0) 62%); }
      .t { position: absolute; left: 64px; top: 50%; transform: translateY(-50%); width: 520px; color: #fff; }
      .k { font-size: 22px; letter-spacing: .3em; text-transform: uppercase; color: ${g.colors[0]}; margin: 0 0 10px; }
      h1 { font-size: ${g.title.length > 8 ? 84 : 112}px; line-height: .95; margin: 0 0 18px; text-shadow: 0 6px 30px ${g.colors[0]}88; }
      p { font-size: 30px; line-height: 1.25; margin: 0; color: #e8e0ff; }
      .a { position: absolute; left: 64px; bottom: 40px; font-size: 20px; letter-spacing: .4em; color: #b9addb; }
    </style><div class="bg"></div><div class="shade"></div>
    <div class="t"><p class="k">${g.kind}</p><h1>${g.title}</h1><p>${g.tagline}</p></div><div class="a">ARCADE · FREE · NO SIGN-UP</div>`;
    const tmp = path.join(require('os').tmpdir(), `og-${g.id}.html`);
    fs.writeFileSync(tmp, html);
    await page.goto(url(tmp));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(150);
    const out = path.join(pub, 'og', `${g.id}.jpg`);
    await page.screenshot({ path: out, type: 'jpeg', quality: 86 });
    console.log(`${out} ${Math.round(fs.statSync(out).size / 1024)} KB`);
  }
  await browser.close();
})();
