"""Packs the frames of blast.py or flame.py into public/realm/fx/<name>.webp (R smoke as lit, G sqrt of heat, A cover).
Usage: tools/forge/.raw/venv/bin/python tools/forge/blast_pack.py blast|flame [preview.jpg]"""
import glob
import os
import sys
import numpy as np
import OpenEXR
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
NAME = sys.argv[1]
WORK, OUT = os.path.join(HERE, '.raw', NAME), os.path.join(HERE, '..', '..', 'public', 'realm', 'fx')
HEAT, LIT = 10.0, .8                                   # what 1.0 stands for in G (before the root) and R


def read(n):
    get = lambda k: next(iter(OpenEXR.File(os.path.join(WORK, f'{k}{n}.exr')).channels().values())).pixels.astype(np.float32)  # noqa: E731
    return get('lit'), get('fire')[..., :3]


def frame(n):
    c, e = read(n)
    a = np.clip(c[..., 3], 0, 1)
    return np.stack([np.clip(c[..., :3].mean(-1) / np.maximum(a, .02) / LIT, 0, 1), np.clip(e.mean(-1) / HEAT, 0, 1) ** .5, np.zeros_like(a), a], -1)


files = sorted(os.path.basename(p)[3:6] for p in glob.glob(os.path.join(WORK, 'lit*.exr')))
if len(sys.argv) > 2:
    row = []
    for p in files:
        c, e = read(p)
        print(p, 'cover', c[..., 3].max().round(2), 'heat', e.max().round(2), 'lit', frame(p)[..., 0].max().round(2))
        q = frame(p)
        row.append(np.concatenate([q[..., [0, 0, 0]] * q[..., 3:], np.repeat(q[..., 1:2], 3, -1)], 0))
    Image.fromarray((np.concatenate(row, 1) * 255).astype(np.uint8)).save(sys.argv[2])
else:
    assert len(files) == 36, f'{len(files)} frames'
    cells = [frame(p) for p in files]
    h, w = cells[0].shape[:2]
    cols = 1920 // w
    s = np.concatenate([np.concatenate(cells[i:i + cols], 1) for i in range(0, 36, cols)], 0)
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray((s * 255 + .5).astype(np.uint8), 'RGBA').save(f'{OUT}/{NAME}.webp', quality=86, alpha_quality=90, method=5, exact=True)
    print(NAME, s.shape, os.path.getsize(f'{OUT}/{NAME}.webp') // 1024, 'kB')
