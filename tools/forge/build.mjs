// Runs the forge: Blender scripts, several at a time, then mesh compression into public/realm/.
// Usage (repo root): node tools/forge/build.mjs <props|arch|...> [name filter]
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', '..', 'public', 'realm');
const TMP = join(HERE, '.raw', 'build');
const PARALLEL = Math.max(2, Math.min(6, Math.floor(cpus().length / 2)));

/** Names a Blender script can build: the keys of its RECIPES table. */
function recipes(script) {
  const src = readFileSync(join(HERE, `${script}.py`), 'utf8');
  const listed = /^NAMES = \[([^\]]*)\]/m.exec(src);
  if (listed) return [...listed[1].matchAll(/'([\w.-]+)'/g)].map((m) => m[1]);
  return [...src.matchAll(/^\s+'([\w.-]+)': dict\(|, '([\w.-]+)': dict\(/gm)].map((m) => m[1] || m[2]);
}

async function buildOne(script, name) {
  const log = await run('blender', ['-b', '--factory-startup', '-P', join(HERE, `${script}.py`), '--', name], { maxBuffer: 1 << 28 })
    .then((r) => r.stdout + r.stderr, (err) => `${err.stdout || ''}${err.stderr || ''}\n${err.message}`);
  const lines = log.split('\n').filter((l) => /^FORGE|Error/.test(l));
  const glb = join(TMP, `${name}.glb`);
  if (!lines.some((l) => l.startsWith('FORGE')) || !existsSync(glb)) return { name, ok: false, text: log.split('\n').slice(-14).join('\n') };
  const dir = join(OUT, script);
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `${name}.glb`);
  const cli = (...args) => run('npx', ['-y', '@gltf-transform/cli', ...args]);
  const err = await (async () => {
    if (script === 'motion') await cli('resample', glb, `${glb}.webp.glb`);
    else await cli('webp', glb, `${glb}.webp.glb`, '--quality', '80');
    await cli('meshopt', `${glb}.webp.glb`, out);
  })().then(() => null, (e) => `${e.stdout}${e.stderr}`);
  if (err) return { name, ok: false, text: err.trim().slice(0, 400) };
  return { name, ok: true, text: `${Math.round(statSync(out).size / 1024)} kB  ${lines.join(' ').slice(0, 400)}` };
}

const [script, filter = ''] = process.argv.slice(2);
if (!script || !readdirSync(HERE).includes(`${script}.py`)) throw new Error('usage: build.mjs <props|arch|...> [filter]');
const queue = recipes(script).filter((n) => n.includes(filter));
let bad = 0;
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  while (queue.length) {
    const r = await buildOne(script, queue.shift());
    if (!r.ok) bad++;
    process.stdout.write(`${r.ok ? 'ok ' : 'BAD'} ${r.name}: ${r.text}\n`);
  }
}));
process.exitCode = bad ? 1 : 0;
