import { defineConfig } from 'vite';
import { resolve, join, relative, sep } from 'node:path';
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { NEEDS, filesOf } from './src/pwa/needs.js';

// After the build, write dist/sw.js: the template in src/pwa/sw.js with the build's file list.
// The shell (pages, hashed code, fonts, icons, posters) is precached; game files (under each
// game's folder) are listed with a content hash and size, cached on first use or on "Save for offline".
function serviceWorker() {
  let outDir;
  return {
    name: 'arcade-sw',
    apply: 'build',
    configResolved(c) { outDir = resolve(c.root, c.build.outDir); },
    closeBundle() {
      const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
      const shell = [], files = {};
      const all = createHash('sha256');
      for (const full of walk(outDir).sort()) {
        const r = relative(outDir, full).split(sep).join('/');
        if (r === 'sw.js' || r.startsWith('og/') || r.startsWith('splash/') || r.endsWith('.txt')) continue;
        const buf = readFileSync(full);
        const h = createHash('sha256').update(buf).digest('hex').slice(0, 12);
        all.update(r).update(h);
        if (/\.html$/.test(r) || /^(assets|fonts|icons|gallery)\//.test(r) || r === 'manifest.webmanifest' || r === 'paintball/type/Anton.ttf') shell.push(r);
        else files[r] = [h, buf.length];
      }
      const games = Object.fromEntries(Object.keys(NEEDS).map((g) => [g, filesOf(g, Object.keys(files))]));
      const build = { version: all.digest('hex').slice(0, 12), shell, files, games };
      const tpl = readFileSync(resolve(import.meta.dirname, 'src/pwa/sw.js'), 'utf8');
      writeFileSync(join(outDir, 'sw.js'), `const BUILD = ${JSON.stringify(build)};\n${tpl}`);
      const mb = (n) => (n / 1048576).toFixed(1);
      const shellBytes = shell.reduce((t, r) => t + statSync(join(outDir, r)).size, 0);
      console.log(`sw.js: version ${build.version}, shell ${shell.length} files (${mb(shellBytes)} MB), ${Object.keys(files).length} game files`);
    },
  };
}

// Static multi-page site. base './' keeps every URL relative, so the build works at
// https://<user>.github.io/<repo>/ or any other folder.
export default defineConfig({
  base: './',
  plugins: [serviceWorker()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      input: {
        gallery: resolve(import.meta.dirname, 'index.html'),
        pulse: resolve(import.meta.dirname, 'pulse/index.html'),
        racer: resolve(import.meta.dirname, 'racer/index.html'),
        fuse: resolve(import.meta.dirname, 'fuse/index.html'),
        guard: resolve(import.meta.dirname, 'guard/index.html'),
        garden: resolve(import.meta.dirname, 'guard/garden.html'),   // Glowguard rebuilt on its original design
        circuit: resolve(import.meta.dirname, 'racer/circuit.html'),  // Skyline Rush rebuilt as a circuit-racing sim
        live: resolve(import.meta.dirname, 'pulse/live.html'),       // Pulse rebuilt
        arena: resolve(import.meta.dirname, 'fuse/arena.html'),      // Fuse rebuilt
        glowguard: resolve(import.meta.dirname, 'guard/next.html'),   // the rebuild, beside the old game until it takes over
        paintball: resolve(import.meta.dirname, 'paintball/index.html'), // Chromafront photorealistic FPS paintball
      },
    },
  },
});
