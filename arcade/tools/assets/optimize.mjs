// Turns the downloaded source assets (tools/assets/.cache, see fetch.mjs) into small game files:
//   textures  -> public/guard/tex/<name>_{diff,nor,arm}.webp  (diffuse a little more saturated)
//   HDRIs     -> public/guard/env/<map>.hdr                    (256x128, RLE Radiance)
//   models    -> public/guard/models/props.glb                 (all props in one file, simplified,
//                                                              256px WebP textures, meshopt)
// Usage: node tools/assets/optimize.mjs
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { simplify, weld, dedup, prune, textureCompress, meshopt, mergeDocuments, flatten, join as joinPrims, center, unpartition } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';

const here = dirname(fileURLToPath(import.meta.url));
const cache = join(here, '.cache');
const out = join(here, '..', '..', 'public', 'guard');
const list = JSON.parse(readFileSync(join(here, 'assets.json'), 'utf8'));

// ------------------------------------------------------------------ textures
mkdirSync(join(out, 'tex'), { recursive: true });
for (const [name, { size, normal = 512, brightness = 1, saturation = 1.3 }] of Object.entries(list.textures)) {
  const src = (k) => join(cache, 'tex', `${name}_${k}.jpg`);
  await sharp(src('diff')).resize(size, size).modulate({ saturation, brightness }).webp({ quality: 72 }).toFile(join(out, 'tex', `${name}_diff.webp`));
  await sharp(src('nor')).resize(normal, normal).webp({ quality: 75 }).toFile(join(out, 'tex', `${name}_nor.webp`));
  await sharp(src('arm')).resize(256, 256).webp({ quality: 80 }).toFile(join(out, 'tex', `${name}_arm.webp`));
  console.log('texture', name);
}

// ------------------------------------------------------------------ HDRIs
function readHDR(buf) {
  let p = 0;
  const line = () => { let s = ''; while (buf[p] !== 10) s += String.fromCharCode(buf[p++]); p++; return s; };
  let l; while ((l = line()) !== '');
  const [, h, , w] = line().split(' ').map((x) => +x || x);
  const data = new Float32Array(w * h * 3);
  const scan = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    if (buf[p] !== 2 || buf[p + 1] !== 2) throw new Error('only RLE HDR supported');
    p += 4;
    for (let c = 0; c < 4; c++) {
      let x = 0;
      while (x < w) {
        let n = buf[p++];
        if (n > 128) { n -= 128; const v = buf[p++]; while (n--) scan[(x++) * 4 + c] = v; }
        else while (n--) scan[(x++) * 4 + c] = buf[p++];
      }
    }
    for (let x = 0; x < w; x++) {
      const e = scan[x * 4 + 3], f = e ? Math.pow(2, e - 136) : 0, o = (y * w + x) * 3;
      data[o] = scan[x * 4] * f; data[o + 1] = scan[x * 4 + 1] * f; data[o + 2] = scan[x * 4 + 2] * f;
    }
  }
  return { w, h, data };
}
function writeHDR({ w, h, data }) {
  const parts = [Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${h} +X ${w}\n`, 'latin1')];
  const rgbe = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 3, m = Math.max(data[o], data[o + 1], data[o + 2]);
      if (m < 1e-32) { rgbe.fill(0, x * 4, x * 4 + 4); continue; }
      const e = Math.ceil(Math.log2(m) + 1e-9), s = 256 / Math.pow(2, e);
      rgbe[x * 4] = Math.min(255, data[o] * s); rgbe[x * 4 + 1] = Math.min(255, data[o + 1] * s); rgbe[x * 4 + 2] = Math.min(255, data[o + 2] * s); rgbe[x * 4 + 3] = e + 128;
    }
    const row = [2, 2, w >> 8, w & 255];
    for (let c = 0; c < 4; c++) {
      let x = 0;
      while (x < w) {
        let run = 1;
        while (x + run < w && run < 127 && rgbe[(x + run) * 4 + c] === rgbe[x * 4 + c]) run++;
        if (run >= 3) { row.push(128 + run, rgbe[x * 4 + c]); x += run; continue; }
        let n = 0; const start = x;
        while (x < w && n < 128) {
          let r = 1; while (x + r < w && r < 3 && rgbe[(x + r) * 4 + c] === rgbe[x * 4 + c]) r++;
          if (r >= 3) break;
          x++; n++;
        }
        row.push(n); for (let k = start; k < start + n; k++) row.push(rgbe[k * 4 + c]);
      }
    }
    parts.push(Buffer.from(row));
  }
  return Buffer.concat(parts);
}
function shrink(img, W, H) {
  const out = new Float32Array(W * H * 3), fx = img.w / W, fy = img.h / H;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = Math.floor(y * fy); j < Math.floor((y + 1) * fy); j++) for (let i = Math.floor(x * fx); i < Math.floor((x + 1) * fx); i++) {
      const o = (j * img.w + i) * 3; r += img.data[o]; g += img.data[o + 1]; b += img.data[o + 2]; n++;
    }
    const o = (y * W + x) * 3; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
  }
  return { w: W, h: H, data: out };
}
mkdirSync(join(out, 'env'), { recursive: true });
for (const name of Object.keys(list.hdris)) {
  const img = readHDR(readFileSync(join(cache, 'hdri', `${name}.hdr`)));
  writeFileSync(join(out, 'env', `${name}.hdr`), writeHDR(shrink(img, 256, 128)));
  console.log('hdri', name, img.w, 'x', img.h);
}

// ------------------------------------------------------------------ models
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const tris = (doc) => doc.getRoot().listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);
const docs = [];
for (const [name, { tris: want }] of Object.entries(list.models)) {
  const dir = join(cache, 'models', name);
  const file = readdirSync(dir).find((f) => f.endsWith('.gltf'));
  const doc = await io.read(join(dir, file));
  await doc.transform(flatten(), joinPrims(), weld());
  const before = tris(doc);
  const ratio = Math.min(1, want / before);
  if (ratio < 1) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.08, lockBorder: false }));
  await doc.transform(center({ pivot: 'below' }));
  // name the scene root node after the prop so the game can find it
  const scene = doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0];
  const root = doc.createNode(name);
  for (const n of scene.listChildren()) { scene.removeChild(n); root.addChild(n); }
  scene.addChild(root);
  console.log('model', name, Math.round(before), '->', Math.round(tris(doc)), 'tris');
  docs.push(doc);
}
const all = new Document();
for (const d of docs) mergeDocuments(all, d);
// one scene holding every prop
const scenes = all.getRoot().listScenes();
const main = scenes[0];
for (const s of scenes.slice(1)) { for (const n of s.listChildren()) { s.removeChild(n); main.addChild(n); } s.dispose(); }
all.getRoot().setDefaultScene(main);
await all.transform(
  unpartition(), dedup(), prune(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [256, 256], quality: 75, slots: /^baseColor/ }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [128, 128], quality: 75, slots: /^(?!baseColor)/ }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
);
mkdirSync(join(out, 'models'), { recursive: true });
await io.write(join(out, 'models', 'props.glb'), all);
console.log('wrote props.glb');
