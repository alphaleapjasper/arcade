// Photographs the four Fuselings in the running game for the interface: happy, and singed.
// Usage: NODE_PATH=<playwright> node tools/forge/portraits.cjs [http://localhost:5173/] ; writes public/realm/icons/fuse-<id>-<win|lose>.webp
const { chromium } = require('playwright'), { mkdtempSync } = require('node:fs'), { execFileSync } = require('node:child_process'), { join } = require('node:path'), { tmpdir } = require('node:os');
const base = process.argv[2] || 'http://localhost:5173/', out = join(__dirname, '..', '..', 'public', 'realm', 'icons'), tmp = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'portraits-'));
(async () => {
  const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] }), p = await b.newPage({ viewport: { width: 720, height: 720 } });
  await p.goto(`${base}fuse/arena.html?tier=2`); await p.waitForFunction("window.fuse?.state && window.fuse.state().screen === 'title'", null, { timeout: 60000 }); await p.addStyleTag({ content: 'body > *:not(canvas) { visibility: hidden !important } canvas { visibility: visible !important }' });
  for (const [i, id] of ['blip', 'ember', 'moss', 'pip'].entries()) for (const how of ['win', 'lose']) {
    await p.evaluate(async ([i, how]) => {
      const f = window.fuse, t = f.theatre, cam = f.stage.camera; f.stage.renderer.setAnimationLoop(null); t.view = 'pick'; t.chosen = i; t.show = 99; t.camera = () => {}; t.blasts.live = []; t.sparks.live = []; t.blasts.update(0, cam.position); t.sparks.update(0.001, cam.position, { x: 0, y: 0 }); t.toys.forEach((o, k) => { o.root.visible = k === i; }); const toy = t.toys[i];
      cam.position.set(0.60, 0.98, 7.6); cam.fov = 16.5; cam.lookAt(0, 0.63, 4.2); cam.updateProjectionMatrix(); f.stage.focus.value = 3.1; f.stage.blur.value = 0.8; f.stage.followSun(cam.position.clone().set(0, 0, 0));
      for (let n = 0; n < 50; n++) { toy.set = true; toy.x = 0; toy.z = 4.2; toy.yaw = how === 'win' ? 0.10 : -0.22; toy.next = 9; toy.coat.soot = how === 'win' ? 0 : 0.8; t.feel(i, how === 'win' ? (i === 3 ? 'star' : 'happy') : (i === 2 ? 'dizzy' : 'hurt'), 9); t.t += 1 / 60; t.pose(toy, 1 / 60, { cheer: 0, wave: 0, gaze: cam.position.clone().set(0, 0, 0) }); toy.root.position.set(0, 0, 4.2); toy.root.rotation.set(0, toy.yaw, how === 'win' ? 0 : -0.10); if (i === 1 && t.sparks.live.length < 90) t.sparks.update(1 / 60, cam.position, { x: 0, y: 0 }); f.stage.render(); await new Promise((r) => requestAnimationFrame(r)); }
    }, [i, how]);
    const png = join(tmp, `${id}-${how}.png`); await p.screenshot({ path: png }); execFileSync(join(__dirname, '.raw', 'venv', 'bin', 'python'), ['-c', 'import sys; from PIL import Image; Image.open(sys.argv[1]).convert("RGB").resize((256, 256), Image.LANCZOS).save(sys.argv[2], quality=86)', png, join(out, `fuse-${id}-${how}.webp`)]);
  }
  await b.close(); console.log('portraits', tmp);
})();
