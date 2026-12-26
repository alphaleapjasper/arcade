// Copies the Fredoka font from charge-ios/ (the iPhone game keeps the one master copy) into
// public/fonts/. Skips files that are already up to date.
// Usage: node tools/prepare-assets.mjs   (run by `npm run dev` and `npm run build`)
import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'charge-ios', 'fonts'), to = join(root, 'public', 'fonts');

const newer = (a, b) => !existsSync(b) || statSync(a).mtimeMs > statSync(b).mtimeMs;
mkdirSync(to, { recursive: true });
const fonts = readdirSync(from).filter((f) => /\.(woff2|txt)$/.test(f));
for (const f of fonts) if (newer(join(from, f), join(to, f))) cpSync(join(from, f), join(to, f));
console.log(`fonts ready: ${fonts.length} files`);
