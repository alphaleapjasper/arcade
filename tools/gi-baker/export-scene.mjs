// Exports the shared Foundry Yard arena geometry & lightmap UV charts into a JSON manifest
// consumed by the offline C++ multi-bounce Global Illumination path tracer (bake.cpp).
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildArena, MAT_ALBEDO, LIGHTMAP_SIZE, PROBE_GRID, SUN_DIR } from '../../src/paintball/arena.js';

const arena = buildArena();
const outDir = resolve(import.meta.dirname, '.build');
mkdirSync(outDir, { recursive: true });

// Convert every giBlock solid (boxes & ramps) into triangles for BVH raytracing.
const tris = [];
const pushQuad = (a, b, c, d, albedo) => {
  tris.push({ a, b, c, albedo });
  tris.push({ a, b: c, c: d, albedo });
};

for (const s of arena.solids) {
  if (!s.giBlock) continue;
  const col = MAT_ALBEDO[s.mat] || [0.4, 0.4, 0.4];
  if (s.kind === 'box') {
    const [x0, y0, z0] = s.min, [x1, y1, z1] = s.max;
    // +X
    pushQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col);
    // -X
    pushQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col);
    // +Y
    pushQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], col);
    // -Y
    pushQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col);
    // +Z
    pushQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col);
    // -Z
    pushQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col);
  } else if (s.kind === 'ramp') {
    const { o, u, v } = arena.lmMap.get(s.id + ':2');
    const plus = (a,b) => a.map((c,i) => c + b[i]);
    pushQuad(o, plus(o,u), plus(plus(o,u),v), plus(o,v), col);
  }
}

const manifest = {
  lightmapSize: LIGHTMAP_SIZE,
  texelsPerMeter: arena.texelsPerMeter,
  sunDir: SUN_DIR,
  probeGrid: PROBE_GRID,
  tris,
  quads: arena.quads.map((q) => ({
    o: q.o, u: q.u, v: q.v, n: q.n,
    rect: q.rect,
    albedo: MAT_ALBEDO[q.mat] || [0.4, 0.4, 0.4],
  })),
};

const outPath = resolve(outDir, 'scene.json');
writeFileSync(outPath, JSON.stringify(manifest));
console.log(`Exported GI scene: ${tris.length} triangles, ${arena.quads.length} lightmap quads (${arena.texelsPerMeter.toFixed(2)} texels/m) -> ${outPath}`);
