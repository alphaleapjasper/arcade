// Fetches the CC0 source assets the forge builds from into tools/forge/.raw/ (gitignored).
// Usage (repo root): node tools/forge/fetch.mjs [filter]
// The list is tools/forge/sources.json; files already there with the right size are kept.
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const RAW = join(HERE, '.raw');
const API = 'https://api.polyhaven.com/files/';
const HEADERS = { 'User-Agent': 'asset-fetch/1.0' };
const PARALLEL = 10;
const TRIES = 3;
const src = JSON.parse(readFileSync(join(HERE, 'sources.json'), 'utf8'));
const filter = process.argv[2] || '';

const md5 = (file) => createHash('md5').update(readFileSync(file)).digest('hex');

async function get(url) {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}

/** @param {{url: string, out: string, md5?: string}} job */
async function download(job) {
  if (existsSync(job.out) && (!job.md5 || md5(job.out) === job.md5)) return 0;
  mkdirSync(dirname(job.out), { recursive: true });
  for (let i = 1; ; i++) {
    try {
      const res = await get(job.url);
      await pipeline(Readable.fromWeb(res.body), createWriteStream(`${job.out}.part`));
      if (job.md5 && md5(`${job.out}.part`) !== job.md5) throw new Error(`bad checksum ${job.url}`);
      renameSync(`${job.out}.part`, job.out);
      return 1;
    } catch (err) {
      if (i >= TRIES) throw err;
    }
  }
}

async function jobsFor(kind, id, res) {
  const f = await (await get(API + id)).json();
  const dir = join(RAW, kind, id);
  if (kind === 'textures') {
    const maps = { diff: f.Diffuse, nor: f.nor_gl, arm: f.arm, disp: f.Displacement };
    return Object.entries(maps).filter(([, m]) => m?.[res]?.jpg).map(([n, m]) => ({ url: m[res].jpg.url, md5: m[res].jpg.md5, out: join(dir, `${n}.jpg`) }));
  }
  if (kind === 'hdris') return [{ url: f.hdri[res].hdr.url, md5: f.hdri[res].hdr.md5, out: join(dir, `${id}.hdr`) }];
  const g = f.gltf[res].gltf;
  return [{ url: g.url, md5: g.md5, out: join(dir, `${id}.gltf`) },
    ...Object.entries(g.include || {}).map(([p, v]) => ({ url: v.url, md5: v.md5, out: join(dir, p) }))];
}

async function pool(items, n, work) {
  const queue = [...items], fails = [];
  await Promise.all(Array.from({ length: n }, async () => {
    while (queue.length) { const it = queue.shift(); try { await work(it); } catch (err) { fails.push(err.message); } }
  }));
  return fails;
}

const wanted = Object.entries(src.polyhaven).flatMap(([kind, ids]) => Object.entries(ids).map(([id, res]) => ({ kind, id, res })))
  .filter((w) => w.id.includes(filter));
const jobs = [];
const fails = await pool(wanted, PARALLEL, async (w) => { jobs.push(...await jobsFor(w.kind, w.id, w.res)); });
for (const d of src.direct) if (d.out.includes(filter)) jobs.push({ url: d.url, out: join(RAW, d.out) });
let got = 0;
fails.push(...await pool(jobs, PARALLEL, async (j) => { const n = await download(j); got += n; }));
process.stdout.write(`${jobs.length} files, ${got} new, ${fails.length} failed\n${fails.join('\n')}\n`);
process.exitCode = fails.length ? 1 : 0;
