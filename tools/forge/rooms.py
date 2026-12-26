"""Turns photographed rooms into Fuse's: a sharp picture to see past the table, a small one to light by, and where the
strongest light in the room comes from. Run: tools/forge/.raw/venv/bin/python tools/forge/rooms.py"""
import json
import math
import os
import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from skies import save_hdr

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'realm', 'rooms')
os.makedirs(OUT, exist_ok=True)
# room: source, turn (degrees), exposure, what the table throws back
ROOMS = {'workshop': ('carpentry_shop_02', 142, 1.0, (.20, .13, .08)), 'lounge': ('glasshouse_interior', 163, 1.0, (.22, .17, .15)), 'kitchen': ('brown_photostudio_02', 165, 1.0, (.42, .41, .40)), 'patio': ('garden_nook', 161, 1.0, (.17, .16, .12))}
TOP, info = 5.0, {}
for room, (src, turn, gain, table) in ROOMS.items():
    p = os.path.join(HERE, '.raw', 'hdris', src, src + '.hdr')
    a = cv2.imread(p, cv2.IMREAD_UNCHANGED)[..., ::-1].astype(np.float32)
    h, w = a.shape[:2]
    a = np.roll(a, -int(turn / 360 * w), axis=1)                  # so the strongest light comes from behind, on the left
    a = a / np.median(a.mean(-1)[h // 4:h // 2 + h // 8]) * .30 * gain
    s = cv2.resize(a, (1024, 512), interpolation=cv2.INTER_AREA)
    el = (90 - (np.arange(512) + .5) / 512 * 180)[:, None]
    lum = gaussian_filter(s.mean(-1), 2) * (el > 8)
    y, x = np.unravel_index(lum.argmax(), lum.shape)
    az, ev = (.5 - (x + .5) / 1024) * 360, float(el[y, 0])
    near = (lum > lum.max() * .25)
    d = np.cos(np.radians(el)) * (math.pi / 512) * (2 * math.pi / 1024)
    base = np.percentile(s.mean(-1), 97)
    power = (np.maximum(s - base, 0) * (near * d)[..., None]).sum((0, 1))
    v = np.clip(cv2.resize(a, (3072, 1536), interpolation=cv2.INTER_AREA) / TOP, 0, 1) ** (1 / 2.2)
    Image.fromarray((v * 255 + .5).astype(np.uint8)).save(f'{OUT}/{room}.webp', quality=82, method=5)
    q = np.minimum(cv2.resize(a, (512, 256), interpolation=cv2.INTER_AREA), base * 2.2)
    e2 = 90 - (np.arange(256) + .5) / 256 * 180
    up = np.clip(np.sin(np.radians(e2)), 0, 1)
    E = (q * up[:, None, None] * np.cos(np.radians(e2))[:, None, None]).sum((0, 1)) * (math.pi / 256) * (2 * math.pi / 512)
    k = np.clip((2 - e2) / 6, 0, 1)[:, None, None]
    save_hdr(f'{OUT}/{room}.hdr', q * (1 - k) + np.array(table) / math.pi * E * 1.3 * k)
    c = power / max(power.max(), 1e-6)
    info[room] = dict(az=round(float(az), 1), el=round(ev, 1), colour=[round(float(t), 3) for t in c], power=round(float(power.max()), 2), sky=[round(float(t), 3) for t in E])
    print(room, info[room], os.path.getsize(f'{OUT}/{room}.webp') // 1024, 'kB')
json.dump(info, open(f'{OUT}/rooms.json', 'w'))
