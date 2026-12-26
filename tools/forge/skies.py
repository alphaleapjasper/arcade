"""Turns the photographed skies into the circuit's: turned so their sun stands where ours does, with woods round the
horizon and turf below. Writes a sharp picture to look at, a small one to light by, and the colour of the haze.
Run: tools/forge/.raw/venv/bin/python tools/forge/skies.py"""
import json
import math
import os
os.environ['OPENCV_IO_ENABLE_OPENEXR'] = '1'
import cv2  # noqa: E402
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402
from scipy.ndimage import gaussian_filter, gaussian_filter1d  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'realm', 'ring')
TOP = 4.0                                     # brightest value the picture keeps


def save_hdr(path, a):
    m = a.max(-1)
    e = np.where(m > 1e-9, np.ceil(np.log2(np.maximum(m, 1e-9))), 0)
    q = np.clip(a / (2.0 ** e)[..., None] * 256, 0, 255)
    b = np.concatenate([q, np.where(m > 1e-9, e + 128, 0)[..., None]], -1).astype(np.uint8)
    b[0, 0, 0] = max(b[0, 0, 0], 3)
    with open(path, 'wb') as f:
        f.write(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y %d +X %d\n' % a.shape[:2])
        f.write(b.tobytes())


info = {}
if __name__ != "__main__":
    MOODS_ = {}
else:
    MOODS_ = json.load(open(os.path.join(HERE, "moods.json")))
for mood, M in MOODS_.items():
    k = M['sky']
    a = cv2.imread(os.path.join(HERE, '.raw', 'hdris', k, f'{k}_4k.hdr'), cv2.IMREAD_UNCHANGED)[..., ::-1].astype(np.float32)
    h, w = a.shape[:2]
    turn = M['sunAz'] - (180 - M['skySunAz'])
    a = np.roll(a, -int(round(turn / 360 * w)), axis=1)
    view = a[:h // 2]
    v = np.clip(view / TOP, 0, 1) ** (1 / 2.2)
    v = np.clip(v + np.random.default_rng(1).normal(0, .0022, v.shape), 0, 1)
    Image.fromarray((v * 255 + .5).astype(np.uint8)).save(os.path.join(OUT, f'{mood}_sky.webp'), quality=90, method=5)
    # the light: our own sun lamp stands in for the photograph's
    s = cv2.resize(np.minimum(a, 6.0), (512, 256), interpolation=cv2.INTER_AREA)
    el = 90 - (np.arange(256) + .5) / 256 * 180
    up = np.clip(np.sin(np.radians(el)), 0, 1)
    E = (s * up[:, None, None] * np.cos(np.radians(el))[:, None, None]).sum((0, 1)) * (math.pi / 256) * (2 * math.pi / 512)
    sunE = np.array(M['sun']) * M['sunPower'] * math.sin(math.radians(M['sunEl']))
    turf = np.array([.060, .068, .034]) / math.pi * (E * .8 + sunE * .7)
    wood = np.array([.030, .036, .022]) / math.pi * (E + sunE)
    t = np.clip((3.0 - el) / 5, 0, 1)[:, None, None]
    out = s * (1 - t) + np.where((el < -3)[:, None, None], turf, wood * 1.4) * t
    save_hdr(os.path.join(OUT, f'{mood}_light.hdr'), out)
    # haze takes the colour of the sky low down, all round
    band = s[(el > 2) & (el < 13)].mean(0)
    band = np.stack([gaussian_filter1d(band[:, c], 26, mode='wrap') for c in range(3)], -1)[4::8]
    info[mood] = dict(sun=M['sun'], power=M['sunPower'], az=M['sunAz'], el=M['sunEl'], sky=[round(float(x), 4) for x in E], haze=[[round(float(x), 4) for x in c] for c in band])
    print(mood, 'sky irradiance', E.round(2), 'horizontal sun', sunE.round(2), 'haze', band.mean(0).round(3), os.path.getsize(os.path.join(OUT, f'{mood}_sky.webp')) // 1024, 'kB')
if MOODS_:
    json.dump(info, open(os.path.join(OUT, 'moods.json'), 'w'), separators=(',', ':'))
