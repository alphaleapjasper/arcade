"""Packs the photographed trees (groves.py) into the game's sheets: one lit by the sky with the outline in alpha, one lit
by the sun. Also writes the baked ground light. Run: tools/forge/.raw/venv/bin/python tools/forge/pack_groves.py [mood ...]"""
import json
import os
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'realm', 'ring')
ORDER = ['fir_a', 'fir_b', 'pine', 'fir_c', 'broad', 'small', 'scrub']     # the forest's kinds 0..6
GAIN = {'evening': (.20, .32), 'rain': (.24, 0), 'day': (.16, .42)}        # what full white stands for: sky sheet, sun sheet
SHEET, PAD = 4096, 4


def bleed(rgb, a):
    """Carry leaf colour out past the outline so no dark rim shows when the sheet is shrunk."""
    solid = a > .35
    if not solid.any():
        return rgb
    idx = distance_transform_edt(~solid, return_distances=False, return_indices=True)
    return np.where(solid[..., None], rgb, rgb[idx[0], idx[1]])


def pack(mood):
    d = os.path.join(HERE, '.raw', 'groves', mood)
    have = [t for t in ORDER if os.path.exists(f'{d}/{t}.json')]
    if not have:
        return
    kinds, cells = {}, []
    for t in have:
        m = json.load(open(f'{d}/{t}.json'))
        sky = np.load(f'{d}/{t}_sky.npy').astype(np.float32)
        sun = np.load(f'{d}/{t}_sun.npy').astype(np.float32) if GAIN[mood][1] else None
        a = sky[..., 3]
        # the tightest box that holds every view, kept centred on the trunk
        cols = np.where(a.max((0, 1)) > .1)[0]
        half = max(a.shape[2] / 2 - cols[0], cols[-1] - a.shape[2] / 2) + 2
        x0, x1 = int(max(0, a.shape[2] / 2 - half)), int(min(a.shape[2], a.shape[2] / 2 + half))
        rows = np.where(a.max((0, 2)) > .1)[0]
        y0 = max(0, rows[0] - 2)
        kinds[t] = dict(w=(x1 - x0) / m['ppm'], h=(a.shape[1] - y0) / m['ppm'], cells=[])
        for v in range(len(sky)):
            cells.append((t, v, sky[v, y0:, x0:x1], None if sun is None else sun[v, y0:, x0:x1]))
    cells.sort(key=lambda c: (-c[2].shape[0], c[0], c[1]))
    x = y = row = 0
    place = []
    for t, v, s, _ in cells:
        h, w = s.shape[:2]
        if x + w + PAD > SHEET:
            x, y, row = 0, y + row, 0
        place.append((x + PAD // 2, y + PAD // 2))
        x, row = x + w + PAD, max(row, h + PAD)
    high = -(-(y + row) // 256) * 256
    A, B = np.zeros((high, SHEET, 4), np.float32), np.zeros((high, SHEET, 3), np.float32)
    gs, gu = GAIN[mood]
    for (t, v, s, u), (px, py) in zip(cells, place):
        h, w = s.shape[:2]
        al = np.clip(s[..., 3], 0, 1)
        un = 1 / np.maximum(al, .08)[..., None]
        A[py:py + h, px:px + w, :3] = np.clip(bleed(s[..., :3] * un, al) / gs, 0, 1) ** (1 / 2.2)
        A[py:py + h, px:px + w, 3] = al
        if u is not None:
            B[py:py + h, px:px + w] = np.clip(bleed(u[..., :3] * un, al) / gu, 0, 1) ** (1 / 2.2)
        kinds[t]['cells'].append((v, [round(px / SHEET, 6), round(py / high, 6), round(w / SHEET, 6), round(h / high, 6)]))
    for k in kinds.values():
        k['cells'] = [c for _, c in sorted(k['cells'])]
    Image.fromarray((A * 255 + .5).astype(np.uint8), 'RGBA').save(f'{OUT}/{mood}_trees.webp', quality=84, alpha_quality=88, method=5, exact=True)
    kb = os.path.getsize(f'{OUT}/{mood}_trees.webp') // 1024
    if GAIN[mood][1]:
        Image.fromarray((B * 255 + .5).astype(np.uint8)).save(f'{OUT}/{mood}_trees_sun.webp', quality=82, method=5)
        kb += os.path.getsize(f'{OUT}/{mood}_trees_sun.webp') // 1024
    json.dump(dict(gain=GAIN[mood], kinds=[kinds.get(t) for t in ORDER]), open(f'{OUT}/{mood}_trees.json', 'w'), separators=(',', ':'))
    print(f'{mood}: {SHEET}x{high}, {len(cells)} pictures of {len(have)} trees, {kb} kB')


def light():
    d = np.load(os.path.join(HERE, '.raw', 'ring', 'light.npz'))
    im = np.stack([d['sky'], d['evening'], d['day']], -1)            # row 0 is the south edge
    Image.fromarray((np.clip(im, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{OUT}/light.webp', quality=90, method=5)
    print('ground light', os.path.getsize(f'{OUT}/light.webp') // 1024, 'kB')


if __name__ == '__main__':
    light()
    for m in sys.argv[1:] or ['evening', 'rain', 'day']:
        pack(m)
