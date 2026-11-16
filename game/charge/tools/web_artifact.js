// Packs the web export (build/web) for a page host that limits file sizes and types: the 40 MB engine
// is gzipped (about 10 MB) and, like the game data, stored as base64 text; a small fetch wrapper
// turns them back into the files Godot asks for.
// Usage (from game/charge): node tools/web_artifact.js   ->  build/artifact/
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const root = path.join(__dirname, '..');
const src = path.join(root, 'build', 'web');
const out = path.join(root, 'build', 'artifact');
fs.mkdirSync(out, { recursive: true });

const wasm = fs.readFileSync(path.join(src, 'index.wasm'));
for (const f of fs.readdirSync(out)) fs.unlinkSync(path.join(out, f));
fs.writeFileSync(path.join(out, 'engine.wasm.gz.b64.txt'), zlib.gzipSync(wasm, { level: 9 }).toString('base64'));
fs.writeFileSync(path.join(out, 'game.pck.b64.txt'), fs.readFileSync(path.join(src, 'index.pck')).toString('base64'));
for (const f of ['index.js', 'index.audio.worklet.js', 'index.audio.position.worklet.js']) {
  fs.copyFileSync(path.join(src, f), path.join(out, f));
}
const pck = fs.statSync(path.join(src, 'index.pck')).size;
const config = {
  args: [], canvasResizePolicy: 2, emscriptenPoolSize: 8, ensureCrossOriginIsolationHeaders: false,
  executable: 'index', experimentalVK: false, fileSizes: { 'index.pck': pck, 'index.wasm': wasm.length },
  focusCanvas: true, gdextensionLibs: [], godotPoolSize: 4,
};

const page = `<title>Charge</title>
<style>
  :root { color-scheme: dark; --night: #140c38; --dusk: #3b1a6b; --gold: #ffcf4d; --ink: #fff7ec; --ink-soft: #cdbfe9; }
  html, body { height: 100%; }
  body { margin: 0; background: var(--night); color: var(--ink); overflow: hidden; font: 600 16px/1.4 ui-rounded, system-ui, sans-serif; }
  #canvas { display: block; width: 100%; height: 100%; touch-action: none; outline: none; }
  #status { position: fixed; inset: 0; display: grid; place-content: center; gap: 14px; justify-items: center; text-align: center;
    background: linear-gradient(180deg, var(--night), var(--dusk)); padding-inline: 24px; }
  #status b { font-size: 44px; color: var(--gold); letter-spacing: 0.01em; }
  .bar { width: min(280px, 70vw); height: 10px; border-radius: 6px; background: rgba(255, 255, 255, 0.12); overflow: hidden; }
  #fill { height: 100%; width: 0; background: var(--gold); border-radius: 6px; transition: width 0.2s; }
  #msg { margin: 0; color: var(--ink-soft); max-width: 34ch; }
</style>
<canvas id="canvas"></canvas>
<div id="status"><b>Charge</b><div class="bar"><div id="fill"></div></div><p id="msg">Loading the game (about 14 MB)…</p></div>
<script>
// The engine (gzipped) and the game data are published as base64 text; turn them back into the
// files Godot asks for.
(function () {
  const realFetch = window.fetch.bind(window);
  function bytes(name) {
    return realFetch(name).then(function (r) {
      if (!r.ok) throw new Error('could not load ' + name + ' (' + r.status + ')');
      return r.text();
    }).then(function (t) {
      const bin = atob(t.trim()), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return u;
    });
  }
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input.url;
    if (/index\\.wasm(\\?|$)/.test(url)) {
      return bytes('engine.wasm.gz.b64.txt').then(function (u) {
        return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip')), { status: 200, headers: { 'Content-Type': 'application/wasm' } });
      });
    }
    if (/index\\.pck(\\?|$)/.test(url)) {
      return bytes('game.pck.b64.txt').then(function (u) { return new Response(u, { status: 200 }); });
    }
    return realFetch(input, init);
  };
})();
</script>
<script src="index.js"></script>
<script>
const GODOT_CONFIG = ${JSON.stringify(config)};
const engine = new Engine(GODOT_CONFIG);
const status = document.getElementById('status'), fill = document.getElementById('fill'), msg = document.getElementById('msg');
const missing = Engine.getMissingFeatures({ threads: false });
if (missing.length) {
  msg.textContent = 'This browser cannot run the game here (' + missing.join(', ') + '). Run it in Godot on a Mac instead.';
} else {
  engine.startGame({
    onProgress: function (current, total) { if (total > 0) fill.style.width = Math.round(current / total * 100) + '%'; },
  }).then(function () { status.remove(); }, function (err) {
    console.error(err);
    msg.textContent = 'The game could not start in this page: ' + (err && err.message ? err.message : err) + '. Run it in Godot on a Mac instead.';
  });
}
</script>
`;
fs.writeFileSync(path.join(out, 'index.html'), page);
// A copy with a document shell, for testing the page locally.
fs.writeFileSync(path.join(out, 'local.html'), '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"></head><body>' + page + '</body></html>');
console.log('build/artifact written:', fs.readdirSync(out).map((f) => f + ' ' + Math.round(fs.statSync(path.join(out, f)).size / 1024) + ' KB').join(', '));
