// Pulse end-to-end: every chart played on a simulated clock with autoplay must finish all
// Perfect (1,000,000, no misses); then a real-audio run checks the song clock follows the
// AudioContext. Usage (from arcade/): node tests/pulse.cjs [baseUrl] [outDir]
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const base = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || path.join(__dirname, 'shots', 'pulse');
const RATE = +(process.env.RATE || 12);
const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.push(String(e)));
  const songs = await (await fetch(new URL('pulse/songs.json', base))).json();
  const only = process.env.SONGS ? process.env.SONGS.split(',') : null;
  for (const s of songs) {
    if (only && !only.includes(s.id)) continue;
    for (const diff of ['easy', 'normal', 'hard']) {
      await page.goto(new URL(`pulse/?song=${s.id}&diff=${diff}&autoplay&simclock=${RATE}`, base).href);
      await page.waitForFunction(() => window.pulse && window.pulse.state().result, null, { timeout: 180000, polling: 500 });
      const st = await page.evaluate(() => window.pulse.state());
      const r = st.result, miss = st.counts.miss || 0;
      const ok = st.score === 1000000 && miss === 0;
      console.log(`${ok ? 'ok  ' : 'BAD '} ${s.id.padEnd(16)} ${diff.padEnd(6)} score ${st.score} max combo ${st.maxCombo} perfect ${st.counts.perfect} miss ${miss} grade ${r.grade}`);
      if (!ok) fail(`${s.id} ${diff}: not all perfect`);
      if (s.id === songs[0].id && diff === 'easy') {
        await page.screenshot({ path: path.join(out, 'results.png') });
        // Share falls back to copy + download in a headless browser.
        const dl = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
        await page.click('#r-share');
        const file = await dl;
        if (!file) fail('share did not produce a score card');
        else { await file.saveAs(path.join(out, 'score-card.png')); console.log('     score card saved'); }
      }
    }
  }
  // Real audio: the song clock must run at the AudioContext's pace.
  await page.goto(new URL('pulse/?song=starlight_run&diff=hard&autoplay', base).href);
  await page.waitForSelector('#start', { state: 'visible', timeout: 60000 });
  await page.click('#start');
  await page.waitForFunction(() => window.pulse.state().screen === 'play' && window.pulse.state().t > 1, null, { timeout: 30000 });
  const a = await page.evaluate(() => ({ t: window.pulse.state().t, w: performance.now() }));
  await page.waitForTimeout(8000);
  await page.screenshot({ path: path.join(out, 'play.png') });
  const b = await page.evaluate(() => ({ t: window.pulse.state().t, w: performance.now(), s: window.pulse.state() }));
  const ratio = (b.t - a.t) / ((b.w - a.w) / 1000);
  console.log(`real audio: song time / wall time = ${ratio.toFixed(3)}, combo ${b.s.combo}, misses ${b.s.counts.miss || 0}`);
  if (Math.abs(ratio - 1) > 0.03) fail('song clock does not follow real time');
  if ((b.s.counts.miss || 0) > 0) fail('autoplay missed with real audio');
  if (errors.length) fail(`console errors:\n  ${errors.join('\n  ')}`);
  await browser.close();
  console.log(process.exitCode ? 'pulse: FAILED' : 'pulse: OK');
})();
