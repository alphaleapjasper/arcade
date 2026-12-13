// Downloads the CC0 source assets listed in assets.json from Poly Haven into tools/assets/.cache
// and records what was fetched (urls, md5, licence) in assets.lock.json.
// Usage: node tools/assets/fetch.mjs     (needs network; behind a proxy run with NODE_USE_ENV_PROXY=1)
import { mkdirSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const cache = join(here, '.cache');
const list = JSON.parse(readFileSync(join(here, 'assets.json'), 'utf8'));
const lock = { source: 'Poly Haven (https://polyhaven.com)', license: 'CC0 1.0', assets: {} };

async function json(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}
async function get(url, md5, file) {
  if (existsSync(file) && createHash('md5').update(readFileSync(file)).digest('hex') === md5) return;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const buf = Buffer.from(await r.arrayBuffer());
  const got = createHash('md5').update(buf).digest('hex');
  if (md5 && got !== md5) throw new Error(`md5 mismatch ${url}`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, buf);
}

for (const [name, { id }] of Object.entries(list.textures)) {
  const f = await json(`https://api.polyhaven.com/files/${id}`);
  const files = { diff: f.Diffuse['1k'].jpg, nor: f.nor_gl['1k'].jpg, arm: f.arm['1k'].jpg };
  for (const [k, v] of Object.entries(files)) await get(v.url, v.md5, join(cache, 'tex', `${name}_${k}.jpg`));
  lock.assets[`texture:${name}`] = { id, page: `https://polyhaven.com/a/${id}`, files: Object.values(files).map((v) => v.url) };
  console.log('texture', name, id);
}
for (const [name, id] of Object.entries(list.hdris)) {
  const f = await json(`https://api.polyhaven.com/files/${id}`);
  const v = f.hdri['1k'].hdr;
  await get(v.url, v.md5, join(cache, 'hdri', `${name}.hdr`));
  lock.assets[`hdri:${name}`] = { id, page: `https://polyhaven.com/a/${id}`, files: [v.url] };
  console.log('hdri', name, id);
}
for (const [name, { id }] of Object.entries(list.models)) {
  const f = await json(`https://api.polyhaven.com/files/${id}`);
  const g = f.gltf['1k'].gltf;
  const dir = join(cache, 'models', name);
  await get(g.url, g.md5, join(dir, `${id}.gltf`));
  for (const [rel, v] of Object.entries(g.include)) await get(v.url, v.md5, join(dir, rel));
  lock.assets[`model:${name}`] = { id, page: `https://polyhaven.com/a/${id}`, files: [g.url, ...Object.values(g.include).map((v) => v.url)] };
  console.log('model', name, id);
}
writeFileSync(join(here, 'assets.lock.json'), JSON.stringify(lock, null, 2) + '\n');
