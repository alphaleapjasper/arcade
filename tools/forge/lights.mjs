// Thumbnail copies of the photographed skies and rooms, to light the earlier versions of the games that phones play:
//   node tools/forge/lights.mjs
// Light needs no detail (three.js blurs it anyway), so 256 x 128 is plenty: about 130 kB each, and only the one a game
// uses is fetched. Source and result are flat RGBE.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { FloatType } from 'three';

const IN = new URL('../../public/realm/', import.meta.url), OUT = new URL('light/', IN), W = 256, H = 128;
const FROM = { workshop: 'rooms/workshop', patio: 'rooms/patio', kitchen: 'rooms/kitchen', lounge: 'rooms/lounge', evening: 'ring/evening_light', rain: 'ring/rain_light', day: 'ring/day_light' };
mkdirSync(OUT, { recursive: true });
for (const [name, from] of Object.entries(FROM)) {
  const raw = readFileSync(new URL(`${from}.hdr`, IN)), { data, width, height } = new HDRLoader().setDataType(FloatType).parse(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const px = Buffer.alloc(W * H * 4), kx = width / W, ky = height / H;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = [0, 0, 0]; let n = 0;
    for (let v = Math.floor(y * ky); v < (y + 1) * ky; v++) for (let u = Math.floor(x * kx); u < (x + 1) * kx; u++) { const i = (v * width + u) * 4; for (let k = 0; k < 3; k++) c[k] += data[i + k]; n++; }
    const [r, g, b] = c.map((s) => s / n), top = Math.max(r, g, b), at = (y * W + x) * 4;
    if (top > 1e-32) { const e = Math.ceil(Math.log2(top) + 1e-9), s = 256 / 2 ** e; px[at] = Math.min(255, r * s); px[at + 1] = Math.min(255, g * s); px[at + 2] = Math.min(255, b * s); px[at + 3] = e + 128; }
  }
  const file = Buffer.concat([Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${H} +X ${W}\n`), px]); writeFileSync(new URL(`${name}.hdr`, OUT), file);
  console.log(name, `${width}x${height} -> ${W}x${H}`, `${(file.length / 1024).toFixed(0)} kB`);
}
