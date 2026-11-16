// Builds the Enough fridge sheets from content.json.
// Usage: node build.js   (needs the pre-installed playwright; no network required)
// Output: pdf/enough-<band>-months-<a4|letter>.pdf and preview/enough-<band>.png
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const here = __dirname;
const content = JSON.parse(fs.readFileSync(path.join(here, 'content.json'), 'utf8'));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const css = `
  @page { margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: Inter, "Liberation Sans", Arial, sans-serif; color: #14213d; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .page { width: 100vw; height: 100vh; padding: 13mm 14mm 10mm; display: flex; flex-direction: column; gap: 5mm; }
  header { display: flex; align-items: flex-end; justify-content: space-between; gap: 8mm; border-bottom: 1.2mm solid #14213d; padding-bottom: 4mm; }
  .mark { font-family: "Inter Display", Inter, sans-serif; font-weight: 800; font-size: 34pt; line-height: 0.95; letter-spacing: -0.02em; }
  .mark small { display: block; font-family: Inter, sans-serif; font-weight: 500; font-size: 11pt; letter-spacing: 0; margin-top: 2mm; color: #3d4a66; }
  .band { text-align: right; }
  .band b { display: block; font-family: "Inter Display", Inter, sans-serif; font-size: 17pt; font-weight: 700; }
  .band span { font-size: 9pt; color: #3d4a66; }
  ol { list-style: none; margin: 0; padding: 0; flex: 1; display: flex; flex-direction: column; }
  li { flex: 1; display: grid; grid-template-columns: 27mm 1fr 11mm; column-gap: 5mm; align-items: center; border-bottom: 0.25mm solid #b9c2d3; padding: 2mm 0; }
  li:last-child { border-bottom: 0; }
  .moment { font-size: 8.5pt; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase; color: #0b6e69; }
  .moment em { display: block; font-style: normal; font-weight: 500; letter-spacing: 0.04em; color: #6a7590; margin-top: 1mm; text-transform: none; font-size: 8pt; }
  .head { font-family: "Inter Display", Inter, sans-serif; font-weight: 700; font-size: 15.5pt; line-height: 1.15; }
  .body { font-size: 10.5pt; line-height: 1.38; margin-top: 1.2mm; }
  .try { font-size: 10pt; line-height: 1.35; margin-top: 1.4mm; color: #24304d; }
  .try b { font-weight: 700; color: #0b6e69; }
  .tick { width: 10mm; height: 10mm; border: 0.6mm solid #14213d; border-radius: 50%; justify-self: end; }
  .also { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }
  .also div { border: 0.4mm solid #14213d; border-radius: 2mm; padding: 3mm 4mm; }
  .also b { font-size: 8.5pt; letter-spacing: 0.09em; text-transform: uppercase; display: block; margin-bottom: 1mm; }
  .also p { margin: 0; font-size: 9.8pt; line-height: 1.35; }
  .done { background: #14213d; color: #fff; border-radius: 2mm; padding: 4.5mm 5mm; display: flex; gap: 5mm; align-items: baseline; }
  .done b { font-family: "Inter Display", Inter, sans-serif; font-size: 15pt; font-weight: 700; white-space: nowrap; }
  .done p { margin: 0; font-size: 10.5pt; line-height: 1.35; }
  footer { font-size: 7.1pt; line-height: 1.4; color: #4a556e; }
  footer p { margin: 0 0 0.8mm; }
  .src { font-size: 7pt; color: #6a7590; }
`;

function sheetHtml(band) {
  const lines = band.lines.map((l) => `
    <li>
      <div class="moment">${esc(l.moment)}<em>${esc(l.tag)} &middot; ${esc(l.src)}</em></div>
      <div>
        <div class="head">${esc(l.head)}</div>
        <div class="body">${esc(l.body)}</div>
        <div class="try"><b>Try:</b> ${esc(l.try)}</div>
      </div>
      <div class="tick"></div>
    </li>`).join('');
  const also = band.also.map((a) => `<div><b>${esc(a.head)}</b><p>${esc(a.body)} <span class="src">(${esc(a.src)})</span></p></div>`).join('');
  const sources = content.sources.map((s) => `${esc(s.key)} = ${esc(s.label)}, ${esc(s.url.replace('https://', ''))}`).join('; ');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Enough: ${esc(band.label)}</title><style>${css}</style></head><body>
  <div class="page">
    <header>
      <div class="mark">Enough<small>Five things, in the day you already have.</small></div>
      <div class="band"><b>${esc(band.label)}</b><span>For the fridge. Tick with a pen.</span></div>
    </header>
    <ol>${lines}</ol>
    <div class="also">${also}</div>
    <div class="done"><b>${esc(content.closing.head)}</b><p>${esc(content.closing.body)}</p></div>
    <footer>
      <p>${esc(content.worry)} ${esc(content.honest)}</p>
      <p>Sources. ${sources}.</p>
      <p>${esc(content.status)}</p>
    </footer>
  </div></body></html>`;
}

(async () => {
  fs.mkdirSync(path.join(here, 'pdf'), { recursive: true });
  fs.mkdirSync(path.join(here, 'preview'), { recursive: true });
  const browser = await chromium.launch();
  for (const band of content.bands) {
    const html = sheetHtml(band);
    for (const [fmt, w, h] of [['a4', '210mm', '297mm'], ['letter', '8.5in', '11in']]) {
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      await page.pdf({ path: path.join(here, 'pdf', `enough-${band.id}-months-${fmt}.pdf`), width: w, height: h, printBackground: true });
      await page.close();
    }
    const shot = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 1 });
    await shot.setContent(html, { waitUntil: 'load' });
    const overflow = await shot.evaluate(() => {
      const p = document.querySelector('.page');
      return { scroll: p.scrollHeight, client: p.clientHeight };
    });
    await shot.screenshot({ path: path.join(here, 'preview', `enough-${band.id}.png`) });
    await shot.close();
    console.log(band.id, overflow.scroll > overflow.client + 1 ? `OVERFLOW ${overflow.scroll}/${overflow.client}` : 'fits one page');
  }
  await browser.close();
})();
