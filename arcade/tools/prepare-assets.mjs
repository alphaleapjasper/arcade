// Copies Charge's art, models, sounds and fonts from game/charge into public/ (the Godot project
// stays the single source). Ogg Vorbis files are also turned into mp3 for browsers that can't
// decode Ogg (older Safari). Skips files that are already up to date. Needs ffmpeg on PATH.
// Usage: node tools/prepare-assets.mjs   (run by `npm run dev` and `npm run build`)
import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const arcade = join(here, '..');
const src = join(arcade, '..', 'game', 'charge');
const out = join(arcade, 'public', 'charge');

const newer = (a, b) => !existsSync(b) || statSync(a).mtimeMs > statSync(b).mtimeMs;
function copyDir(from, to, ext) {
  mkdirSync(to, { recursive: true });
  for (const f of readdirSync(from)) {
    if (!ext.some((e) => f.endsWith(e))) continue;
    if (newer(join(from, f), join(to, f))) cpSync(join(from, f), join(to, f));
  }
}
function probe(file) {
  return parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
}

copyDir(join(src, 'models'), join(out, 'models'), ['.glb']);
copyDir(join(src, 'art', 'backdrops'), join(out, 'backdrops'), ['.jpg']);
copyDir(join(src, 'art', 'icons'), join(out, 'icons'), ['.png']);
copyDir(join(src, 'fonts'), join(arcade, 'public', 'fonts'), ['.woff2', '.txt']);

const manifest = { sfx: {}, music: {} };
for (const [kind, dir] of [['sfx', join(src, 'audio')], ['music', join(src, 'audio', 'music')]]) {
  const to = join(out, kind);
  mkdirSync(to, { recursive: true });
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.ogg')) continue;
    const name = basename(f, '.ogg');
    const ogg = join(to, f), mp3 = join(to, name + '.mp3');
    if (newer(join(dir, f), ogg)) cpSync(join(dir, f), ogg);
    if (newer(ogg, mp3)) {
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', ogg, '-c:a', 'libmp3lame', '-b:a', kind === 'music' ? '160k' : '128k', mp3]);
    }
    manifest[kind][name] = Math.round(probe(ogg) * 10000) / 10000;
  }
}
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`charge assets ready: ${Object.keys(manifest.sfx).length} sounds, ${Object.keys(manifest.music).length} music loops`);
