"""Packs crowd.py's renders into public/realm/show/crowd.webp (a column per person, a row per step of the beat; R stage glare,
G beam from above, B runway glow, square roots; A cover) and crowd.json (where each phone's screen is).
Usage: tools/forge/.raw/venv/bin/python tools/forge/crowd_pack.py [preview.jpg]"""
import glob
import json
import os
import sys
import numpy as np
import OpenEXR
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
WORK, OUT = os.path.join(HERE, '.raw', 'crowd'), os.path.join(HERE, '..', '..', 'public', 'realm', 'show')
W, H, SCALE = 320, 400, np.array([1.6, .75, .8], np.float32)


def cell(path):
    a = next(iter(OpenEXR.File(path).channels().values())).pixels.astype(np.float32)
    cover = np.clip(a[..., 3:], 0, 1)
    rgb = np.clip(a[..., :3] / np.maximum(cover, .05) / SCALE, 0, 1) ** .5
    # carry colour past the edge, so a thumbnail of the sheet never frames anyone in black
    im = np.concatenate([rgb * (cover > .02), cover], -1)
    for _ in range(3):
        m = im[..., 3:] > .02
        s, n = np.zeros_like(rgb), np.zeros_like(cover)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            s += np.roll(im[..., :3] * m, (dy, dx), (0, 1))
            n += np.roll(m.astype(np.float32), (dy, dx), (0, 1))
        im[..., :3] = np.where(m, im[..., :3], s / np.maximum(n, 1))
    return im


files = sorted(glob.glob(os.path.join(WORK, 'p??_?.exr')))
if len(sys.argv) > 1:
    c = [cell(p) for p in files]
    print([tuple((x[..., :3] ** 2 * SCALE * (x[..., 3:] > .5)).reshape(-1, 3).max(0).round(2)) for x in c][:6])
    look = lambda x: np.clip((x[..., :1] ** 2 * [2.2, .75, 1.9] + x[..., 1:2] ** 2 * [.35, .8, 1.1] + x[..., 2:3] ** 2 * [1.0, .55, .25]) * x[..., 3:] + (1 - x[..., 3:]) * [.03, .02, .05], 0, 1) ** (1 / 2.2)  # noqa: E731
    n = 6
    c += [np.zeros((H, W, 4), np.float32)] * (-len(c) % n)
    rows = [np.concatenate([np.concatenate([look(x), np.repeat(x[..., 3:], 3, -1)], 0) if len(files) <= n else look(x) for x in c[i:i + n]], 1) for i in range(0, len(c), n)]
    Image.fromarray((np.concatenate(rows, 0) * 255).astype(np.uint8)).save(sys.argv[1], quality=92)
else:
    who = sorted({os.path.basename(p)[1:3] for p in files})
    s = np.zeros((8 * H, len(who) * W, 4), np.float32)
    for p in files:
        i, k = who.index(os.path.basename(p)[1:3]), int(os.path.basename(p)[4])
        s[k * H:(k + 1) * H, i * W:(i + 1) * W] = cell(p)
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray((s * 255 + .5).astype(np.uint8), 'RGBA').save(f'{OUT}/crowd.webp', quality=80, alpha_quality=88, method=5, exact=True)
    phones = {str(int(w)): json.load(open(q)) for w in who if os.path.exists(q := os.path.join(WORK, f'p{w}.json'))}
    json.dump(dict(people=len(who), steps=8, phones=phones), open(f'{OUT}/crowd.json', 'w'))
    print('crowd.webp', s.shape, os.path.getsize(f'{OUT}/crowd.webp') // 1024, 'kB')
