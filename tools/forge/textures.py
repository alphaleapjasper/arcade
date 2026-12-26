"""Packs scanned materials into two webp files each, for the realm's shaders.
Usage (repo root): python3 tools/forge/textures.py [name filter]
  <name>_a.webp  rgb = colour (sRGB), a = height
  <name>_n.webp  r, g = normal x, y (OpenGL), b = roughness, a = ambient occlusion
Reads tools/forge/.raw/textures/<name>/, writes public/realm/tex/."""
import os
import sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, '.raw', 'textures')
OUT = os.path.join(HERE, '..', '..', 'public', 'realm', 'tex')
# what the shaders use (src/realm/materials.js, wear.js); the rest stays in .raw
SHIPPED = {'black_walnut_veneer_01', 'crepe_satin', 'scuba_suede', 'fabric_leather_01', 'wood_table_worn', 'floor_tiles_06', 'large_floor_tiles_02', 'poly_wool_herringbone', 'plywood', 'rough_linen', 'bark_brown_02', 'asphalt_track', 'asphalt_pit_lane', 'gravel_floor_02', 'leaves_forest_ground', 'concrete_wall_006', 'sparse_grass',
           'aerial_rocks_02', 'asphalt_02', 'asphalt_04', 'concrete_panels', 'concrete_wall_008', 'brown_leather', 'brown_mud_leaves_01', 'concrete_floor_02', 'concrete_moss', 'curly_teddy_natural', 'forest_ground_04', 'forest_leaves_04', 'forrest_ground_01', 'leafy_grass', 'green_metal_rust',
           'lichen_rock', 'metal_plate', 'rock_boulder_dry', 'rough_linen', 'rust_coarse_01', 'rusty_metal_02', 'weathered_brown_planks'}
SIZE = 1024
SMALL = {'brown_leather', 'rough_linen', 'rust_coarse_01', 'rusty_metal_02', 'metal_plate', 'curly_teddy_natural', 'lichen_rock'}   # worn on bodies, tiled small


def channel(path, size, mode, index=None):
    im = Image.open(path)
    if index is not None:
        im = im.convert('RGB').getchannel(index)
    elif im.mode.startswith('I'):          # 16-bit height
        a = np.asarray(im, np.float32)
        im = Image.fromarray((a / max(a.max(), 1) * 255).astype(np.uint8))
    return im.convert(mode).resize((size, size), Image.LANCZOS)


def stretch(im):
    a = np.asarray(im, np.float32)
    lo, hi = np.percentile(a, (0.5, 99.5))
    return Image.fromarray((np.clip((a - lo) / max(hi - lo, 1), 0, 1) * 255).astype(np.uint8))


def pack(name):
    d = os.path.join(RAW, name)
    size = SIZE // 2 if name in SMALL else SIZE
    colour = channel(f'{d}/diff.jpg', size, 'RGB')
    height = stretch(channel(f'{d}/disp.jpg', size, 'L')) if os.path.exists(f'{d}/disp.jpg') else colour.convert('L')
    has_arm = os.path.exists(f'{d}/arm.jpg')
    ao, rough = (channel(f'{d}/arm.jpg', size, 'L', i) for i in (0, 1)) if has_arm else (Image.new('L', (size, size), v) for v in (255, 200))
    nx, ny = (channel(f'{d}/nor.jpg', size, 'L', i) for i in (0, 1))
    Image.merge('RGBA', (*colour.split(), height)).save(f'{OUT}/{name}_a.webp', quality=74, alpha_quality=60, method=6, exact=True)
    Image.merge('RGBA', (nx, ny, rough, ao)).save(f'{OUT}/{name}_n.webp', quality=80, alpha_quality=60, method=6, exact=True)
    kb = sum(os.path.getsize(f'{OUT}/{name}_{k}.webp') for k in 'an') // 1024
    return f'{name} {size} {kb} kB{"" if has_arm else "  (no arm map)"}'


if __name__ == '__main__':
    want = sys.argv[1] if len(sys.argv) > 1 else ''
    os.makedirs(OUT, exist_ok=True)
    with ProcessPoolExecutor(6) as pool:
        for line in pool.map(pack, sorted(n for n in os.listdir(RAW) if want in n and n in SHIPPED)):
            print(line)
