"""Paints the life of the road onto a long strip: u runs once round the lap, v runs left to right across it.
r = rubber laid by tyres, g = shade of the paving (joints, patches, repairs), b = fine dark lines (skids, cracks, tar), a = marbles and dust.
Run: tools/forge/.raw/venv/bin/python tools/forge/roadmap.py"""
import os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, gaussian_filter1d

HERE = os.path.dirname(os.path.abspath(__file__))
d = np.load(os.path.join(HERE, '.raw', 'ring', 'ring.npz'))
W, H, REACH = 8192, 512, 8.0                  # REACH: metres either side of the centre line
N = len(d['LINE'])
u = np.arange(W) / W * N
row = lambda a: np.interp(u, np.arange(N + 1), np.concatenate([a, a[:1]]))  # noqa: E731
line, speed, curv = row(d['LINE']), row(d['SPEED']), row(d['curv'])
LAP = 3285.0
ds = LAP / W
acc = np.gradient(speed) * speed / ds
brake = np.clip(-acc / 12, 0, 1)
load = np.clip(np.abs(curv) * speed ** 2 / 16, 0, 1)
v = (np.arange(H) + .5) / H * 2 * REACH - REACH
rng = np.random.default_rng(5)
work = gaussian_filter1d(np.clip(.34 + .55 * brake + .45 * load, 0, 1), 40, mode='wrap')
D = v[:, None] - line[None]


def noise(sx, sy, seed):
    a = np.random.default_rng(seed).normal(size=(H, W))
    a = gaussian_filter(a, (sy, sx), mode=('nearest', 'wrap'))
    return a / a.std()


# ---- rubber: many cars, never quite the same line
rub = np.zeros((H, W), np.float32)
for off, wide, amt in ((-.80, .42, .55), (.80, .42, .55), (0, 1.25, .42), (-1.5, .8, .16), (1.5, .8, .16)):
    rub += amt * np.exp(-.5 * ((D - off) / wide) ** 2)
rub *= work[None] * (1 + .14 * noise(160, 1.2, 1) + .10 * noise(30, .8, 2))
rub = np.clip(rub, 0, 1)

# ---- paving: lanes laid side by side, stops and repairs
tone = .5 + .035 * noise(260, 30, 3) + .03 * noise(50, 14, 4)
lines = np.zeros((H, W), np.float32)
for j, at in enumerate((-2.15, 2.05)):
    path = at + .03 * np.interp(u, np.linspace(0, N, 400), rng.normal(size=400))
    lines += .55 * np.exp(-.5 * ((v[:, None] - path[None]) / .022) ** 2) * (np.interp(u, np.linspace(0, N, 90), rng.random(90)) > .25)
lane = np.digitize(v, (-2.15, 2.05))
for k in range(3):
    x = 0
    while x < W:
        n = int(rng.uniform(120, 420) / ds)
        tone[lane == k, x:x + n] += rng.normal(0, .045)
        x += n
        if x < W:
            lines[lane == k, x:x + 1] += .6
for _ in range(64):                           # repairs, sealed with tar round the edge
    x, n = int(rng.integers(W)), int(rng.uniform(3, 26) / ds)
    a, b = sorted(rng.uniform(-6, 6, 2))
    b = max(b, a + .9)
    y0, y1 = np.searchsorted(v, a), np.searchsorted(v, min(b, a + 3.6))
    xs = np.arange(x, x + n) % W
    t = rng.choice([-.13, -.09, .08, .12])
    tone[y0:y1][:, xs] += t
    lines[y0:y1, xs[0]] = lines[y0:y1, xs[-1]] = .75
    lines[max(0, y0 - 1):y0 + 1][:, xs] = .75
    lines[y1 - 1:y1 + 1][:, xs] = .75
for _ in range(150):                          # cracks, wandering
    x, y = int(rng.integers(W)), rng.uniform(-6, 6)
    n = int(rng.uniform(6, 60))
    ang = rng.choice([0, 0, 1])
    for i in range(n):
        if ang:
            y += rng.uniform(.02, .10)
            x += int(rng.integers(-1, 2))
        else:
            x += 1
            y += rng.normal(0, .035)
        j = np.searchsorted(v, y)
        if 0 < j < H - 1:
            lines[j, x % W] = max(lines[j, x % W], rng.uniform(.4, .85))

# ---- skids: pairs of dark stripes where somebody braked late or lost the rear
skid = np.zeros((H, W), np.float32)
heavy = np.where(brake > .45)[0]
for q in range(330):
    x = int(rng.choice(heavy)) if q < 240 else int(rng.integers(W))
    n = int(rng.uniform(10, 72) / ds)
    y = line[x] + rng.normal(0, 1.1)
    slew, s2 = rng.normal(0, .010) if q % 5 else rng.normal(0, .06), rng.normal(0, .0006)
    k = rng.uniform(.18, .62)
    both = rng.random() < .75
    for i in range(n):
        f = min(1, i / 6, (n - i) / 10) * k
        c = y + (line[(x + i) % W] - line[x]) * .8 + slew * i * ds + s2 * (i * ds) ** 2
        for w in ((-.83, .83) if both else (.83,)):
            j0, j1 = np.searchsorted(v, c + w - .13), np.searchsorted(v, c + w + .13)
            if 0 <= j0 < j1 <= H:
                skid[j0:j1, (x + i) % W] = np.maximum(skid[j0:j1, (x + i) % W], f * (.85 + .15 * rng.random()))
skid = gaussian_filter(skid, (.55, .6), mode=('nearest', 'wrap'))
lines = np.clip(np.maximum(lines, skid), 0, 1)

# ---- marbles: rubber crumbs and dust off the line, thickest outside the bends
away = np.clip((np.abs(D) - 1.9) / 2.6, 0, 1)
dust = away * (.30 + .5 * gaussian_filter1d(load, 60, mode='wrap')[None]) * np.clip(.8 + .35 * noise(90, 5, 8) + .3 * noise(12, 2, 9), 0, 1.6)
img = np.stack([rub, np.clip(tone, 0, 1), lines, np.clip(dust, 0, 1)], -1)
im = Image.fromarray((img * 255 + .5).astype(np.uint8), 'RGBA')
out = os.path.join(HERE, '..', '..', 'public', 'realm', 'ring', 'road.webp')
im.save(out, quality=88, alpha_quality=80, method=5, exact=True)
Image.fromarray((np.clip(.42 - rub * .3 - lines * .3 + (tone - .5) * .8, 0, 1)[:, 900:3400] * 255).astype(np.uint8)).save(os.path.join(HERE, '.raw', 'ring', 'road_look.png'))
print('road', os.path.getsize(out) // 1024, 'kB')
