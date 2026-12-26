"""Paints the race liveries. Each point of the car's paint map knows where it sits on the car (gt_export.py baked that),
so stripes and sponsors are laid on in car space and run across panel seams without a break.
Run: tools/forge/.raw/venv/bin/python tools/forge/livery.py [number]    Every team and sponsor here is invented."""
import math
import os
import sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter, map_coordinates

HERE = os.path.dirname(os.path.abspath(__file__))
CAR = os.path.join(HERE, '.raw', 'car')
FONTS = os.path.join(HERE, '.raw', 'fonts')
OUT = os.path.join(HERE, '..', '..', 'public', 'realm', 'gt')
PX = .0024                                    # metres a texel covers, for soft edges
DPM = 620                                     # decal pixels per metre


def hexa(c):
    return np.array([int(c[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)


def font(name, size):
    return ImageFont.truetype(os.path.join(FONTS, name + '.ttf'), size)


# ---- sponsors: a mark and a word --------------------------------------------------------------------------------
def mark(d, kind, x, y, s, c):
    """Draw a small emblem in a box of side s; returns its width."""
    P = lambda *pts: [(x + a * s, y + b * s) for a, b in pts]  # noqa: E731
    if kind == 'wing':
        d.polygon(P((0, .55), (.5, .2), (1.1, .1), (.62, .42), (1.0, .42), (.45, .78)), fill=c)
        return 1.2
    if kind == 'hex':
        d.polygon(P(*[(.5 + .5 * math.cos(math.radians(60 * i + 30)), .5 + .5 * math.sin(math.radians(60 * i + 30))) for i in range(6)]), fill=c)
        d.polygon(P(*[(.5 + .24 * math.cos(math.radians(60 * i + 30)), .5 + .24 * math.sin(math.radians(60 * i + 30))) for i in range(6)]), fill=(0, 0, 0, 0))
        return 1.15
    if kind == 'bolt':
        d.polygon(P((.55, 0), (.12, .56), (.42, .56), (.28, 1), (.80, .38), (.48, .38), (.72, 0)), fill=c)
        return .95
    if kind == 'ring':
        d.ellipse((x + .02 * s, y + .02 * s, x + .98 * s, y + .98 * s), outline=c, width=max(2, int(s * .17)))
        d.line(P((.0, .98), (1.0, .02)), fill=c, width=max(2, int(s * .13)))
        return 1.2
    if kind == 'bars':
        for i, h in enumerate((.35, .7, 1, .55, .8)):
            d.rectangle((x + i * .19 * s, y + (.5 - h / 2) * s, x + (i * .19 + .12) * s, y + (.5 + h / 2) * s), fill=c)
        return 1.08
    if kind == 'gem':
        d.polygon(P((.5, 0), (1, .36), (.5, 1), (0, .36)), fill=c)
        d.line(P((0, .36), (1, .36)), fill=(0, 0, 0, 0), width=max(2, int(s * .07)))
        return 1.15
    if kind == 'peak':
        d.polygon(P((0, .95), (.42, .1), (.62, .5), (.74, .32), (1.15, .95)), fill=c)
        return 1.3
    if kind == 'sun':
        d.pieslice((x, y + .1 * s, x + s, y + 1.1 * s), 180, 360, fill=c)
        d.rectangle((x, y + .72 * s, x + s, y + .84 * s), fill=c)
        return 1.15
    return 0


LOGO = {
    'KESTREL': ('wing', 'BarlowCondensed-BoldItalic'), 'OKTAN': ('hex', 'RussoOne-Regular'), 'VOLTA': ('bolt', 'KronaOne-Regular'), 'NORDVIK': ('peak', 'ArchivoBlack-Regular'),
    'MERIDIAN': ('ring', 'Audiowide-Regular'), 'HALDEN': ('', 'ArchivoBlack-Regular'), 'TORQ': ('', 'RacingSansOne-Regular'), 'PULSE': ('bars', 'KronaOne-Regular'), 'FUSE': ('', 'RussoOne-Regular'),
    'CHARGE': ('gem', 'Audiowide-Regular'), 'GLOWGUARD': ('hex', 'BarlowCondensed-Black'), 'SOLARA': ('sun', 'Audiowide-Regular'), 'BRANDT': ('', 'BarlowCondensed-Black'), 'ARCADE': ('', 'RacingSansOne-Regular'),
    'VEGA': ('wing', 'KronaOne-Regular'), 'ONYX': ('gem', 'KronaOne-Regular'), 'SABLE': ('ring', 'BarlowCondensed-Black'), 'LUMEN': ('sun', 'ArchivoBlack-Regular'),
}


def logo(word, colour, height):
    """A sponsor's name as an image `height` metres tall."""
    kind, f = LOGO[word]
    h = int(height * DPM * 2)
    ft = font(f, int(h * 1.12))
    probe = ImageDraw.Draw(Image.new('L', (8, 8)))
    x0, y0, x1, y1 = probe.textbbox((0, 0), word, font=ft)
    im = Image.new('RGBA', (int(x1 - x0 + h * 1.9), int(h * 1.3)), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    c = tuple(int(v * 255) for v in hexa(colour)) + (255,)
    x = h * .1
    if kind:
        x += mark(d, kind, x, h * .15, h, c) * h + h * .06
    d.text((x - x0, h * .65 - (y0 + y1) / 2), word, font=ft, fill=c)
    im = im.crop(im.getbbox())
    return im.resize((max(1, im.width // 2), max(1, im.height // 2)), Image.LANCZOS)


def plate(n, ink, ground, edge, w=.40, h=.30):
    """The race number on its panel."""
    W, H = int(w * DPM * 2), int(h * DPM * 2)
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    q = lambda c: tuple(int(v * 255) for v in hexa(c)) + (255,)  # noqa: E731
    s = int(H * .10)
    d.polygon([(s, 0), (W - 1, 0), (W - 1 - s, H - 1), (0, H - 1)], fill=q(edge))
    k = int(H * .035)
    d.polygon([(s + k, k), (W - 1 - k * 1.4, k), (W - 1 - s - k, H - 1 - k), (k * 1.4, H - 1 - k)], fill=q(ground))
    ft = font('SairaExtraCondensed-Black', int(H * 1.06))
    x0, y0, x1, y1 = d.textbbox((0, 0), n, font=ft)
    d.text((W * .49 - (x0 + x1) / 2, H * .43 - (y0 + y1) / 2), n, font=ft, fill=q(ink))
    f2 = font('BarlowCondensed-BoldItalic', int(H * .13))
    d.rectangle((k * 2, int(H * .845), W - 1 - s - k, H - 1 - k), fill=q(edge))
    d.text((W * .47, H * .905), 'SKYLINE GT SERIES', font=f2, fill=q(ground), anchor='mm')
    return im.resize((W // 2, H // 2), Image.LANCZOS)


# ---- painting ---------------------------------------------------------------------------------------------------
class Car:
    def __init__(self):
        p = np.load(os.path.join(CAR, 'paint_pos.npy')).astype(np.float32)
        n = np.load(os.path.join(CAR, 'paint_nor.npy')).astype(np.float32)
        self.p = p[..., :3]
        self.n = n[..., :3] * 2 - 1 if n[..., :3].min() >= 0 else n[..., :3]
        self.x, self.y, self.z = self.p[..., 0], self.p[..., 1], self.p[..., 2]
        self.ax = np.abs(self.x)
        self.c = np.zeros((*self.x.shape, 3), np.float32)

    def fill(self, colour, field=None, soft=PX):
        """Lay a colour wherever `field` (in metres) is above zero."""
        a = 1 if field is None else np.clip(field / soft + .5, 0, 1)[..., None]
        self.c = self.c * (1 - a) + hexa(colour) * a

    def band(self, colour, field, w):
        self.fill(colour, w / 2 - np.abs(field))

    def decal(self, im, view, at, turn=0, only=None):
        """Press an image on, seen from one side: 'left', 'right', 'top', 'front' or 'rear'. at = its centre (m)."""
        n, x, y, z = self.n, self.x, self.y, self.z
        u, v, face = {'left': (y, z, n[..., 0]), 'right': (-y, z, -n[..., 0]), 'top': (x, y, n[..., 2]), 'front': (x, z, -n[..., 1]), 'rear': (-x, z, n[..., 1])}[view]
        a = math.radians(turn)
        du, dv = u - at[0], v - at[1]
        du, dv = du * math.cos(a) + dv * math.sin(a), -du * math.sin(a) + dv * math.cos(a)
        arr = np.asarray(im, np.float32) / 255
        col, row = du * DPM + arr.shape[1] / 2, -dv * DPM + arr.shape[0] / 2
        hit = (face > .30) & (col > -1) & (row > -1) & (col < arr.shape[1]) & (row < arr.shape[0])
        if view in ('left', 'right'):
            hit &= (x > 0) if view == 'left' else (x < 0)
        if only is not None:
            hit &= only
        if not hit.any():
            return
        pre = arr.copy()
        pre[..., :3] *= pre[..., 3:]
        at_ = np.stack([row[hit] - .5, col[hit] - .5])
        s = np.stack([map_coordinates(gaussian_filter(pre[..., k], .55), at_, order=1, mode='constant') for k in range(4)], -1)
        self.c[hit] = self.c[hit] * (1 - s[:, 3:]) + s[:, :3]


def shards(car, colours, seed, edge, dense=7):
    """Broken-glass facets crowding toward the tail."""
    rng = np.random.default_rng(seed)
    for i in range(26):
        y0 = edge + rng.random() ** .7 * 2.2
        a, b = rng.uniform(-1.2, 1.2), rng.uniform(-1.2, 1.2)
        side = np.where(car.x > 0, 1, -1)
        f1 = (car.y - y0) + a * (car.z - .7) + .4 * b * car.ax
        w = rng.uniform(.08, .34)
        f2 = w - f1 + (b - .3) * (car.z - .5) + .15 * side * a
        f3 = rng.uniform(.10, .5) - np.abs(car.z - rng.uniform(.4, 1.0)) - .3 * (car.y - y0)
        car.fill(colours[i % len(colours)], np.minimum(np.minimum(f1, f2), f3))


def design(car, L):
    """The base colours, before sponsors."""
    a, b, c = L['c']
    y, z, ax = car.y, car.z, car.ax
    k = L['style']
    car.fill(a)
    if k == 'slash':
        f = y - .35 + .95 * (z - .62) - .25 * (ax - .8)
        car.fill(b, f)
        car.band(c, f + .035, .045)
        car.band(b, f + .115, .030)
        car.band(b, f + .165, .012)
        g = -(y + 2.02) - .55 * (z - .5) + .35 * (ax - .5)
        car.fill(b, g)
        car.band(c, g + .03, .03)
    elif k == 'centre':
        car.band(b, ax, .44)
        car.band(c, ax - .255, .022)
        car.fill(b, .600 + .035 * np.sin(y * 1.7) - z - .5 * np.maximum(0, y - 1.2))
        car.band(c, .622 + .035 * np.sin(y * 1.7) - z - .5 * np.maximum(0, y - 1.2), .016)
    elif k == 'wave':
        for i, (col, w) in enumerate(((b, .22), (c, .055), (a, .03), (b, .025))):
            car.band(col, z - (.66 - i * .0 + [0, -.15, -.10, .145][i]) - .10 * np.sin(y * 1.55 + .9) - .06 * y, w)
        car.band(b, ax - .33 - .07 * np.sin(y * 1.3), .20 * (z > .62) + 1e-6)
    elif k == 'shards':
        car.fill(b, y - .95 + .5 * (z - .7))
        shards(car, [b, c, b, a], L.get('seed', 3), -.55)
    elif k == 'hexfade':
        s = .058
        for (cu, cv), sel in (((y, z), np.abs(car.n[..., 0]) > .55), ((car.x, y), (np.abs(car.n[..., 0]) <= .55) & (np.abs(car.n[..., 2]) >= .5)), ((car.x, z), (np.abs(car.n[..., 0]) <= .55) & (np.abs(car.n[..., 2]) < .5))):
            q = np.stack([cu / s, cv / s / .866], -1)
            r = np.round(q[..., 1])
            qx = q[..., 0] - .5 * (r % 2)
            dx, dy = (qx - np.round(qx)) * s, (q[..., 1] - r) * s * .866
            d = np.maximum(np.abs(dx), np.abs(dx) * .5 + np.abs(dy) * .866)
            size = np.clip((y + .55) / 1.7, 0, 1) * s * .56
            car.fill(b, np.where(sel, size - d, -1))
        car.fill(b, y - 1.25)
        car.band(c, ax - .62 - .10 * np.sin(y), .018 * (z > .6) + 1e-6)
        car.fill(c, .150 - z)
    elif k == 'split':
        f = z - .735 + .16 * (y + .2) * (y < -.2) - .12 * np.maximum(0, y - .4)
        car.fill(b, -f)
        car.band(c, f, .020)
        car.band(b, f - .040, .010)
        car.band(b, ax - .40, .12 * (z > .7) + 1e-6)
        car.band(c, ax - .315, .014 * (z > .7) + 1e-6)
    elif k == 'chevron':
        for i, (col, w) in enumerate(((b, .30), (c, .05), (b, .10), (c, .025))):
            f = y - .15 - i * .0 + 1.0 * np.abs(z - .68) + [0, .235, .345, .43][i]
            car.band(col, np.where(z > .30, f, 9), w)
        car.fill(b, np.minimum(-(y + 2.05) + .8 * (.5 - ax), .9 - ax))
        car.fill(c, y - 1.55 - .35 * (z - .5))
    sharp = [L['plate'][2]]
    car.fill(sharp[0], np.minimum(car.y - 1.70, car.z - 1.02))      # end plates carry the team colour


def sponsors(car, L):
    ink, alt = L['ink'], L['alt']
    title, second, third, fourth = L['by']
    num = plate(L['n'], *L['plate'])
    for v, s in (('left', 1), ('right', -1)):
        car.decal(num, v, (s * -.22, .725))
        car.decal(logo(title, alt, .115), v, (s * .92, .800), turn=s * -2)
        car.decal(logo(second, ink, .052), v, (s * -.76, .842), turn=s * 4)
        car.decal(logo(third, alt, .046), v, (s * 1.62, .560))
        car.decal(logo('HALDEN', ink, .034), v, (s * -1.98, .33))
        car.decal(logo('KESTREL', ink, .032), v, (s * -1.985, .275))
        car.decal(logo(fourth, alt, .040), v, (s * .62, .625))
        car.decal(logo(title, L['wing'], .070), v, (s * 1.985, 1.17), only=car.z > 1.02)
        car.decal(logo(L['driver'], ink, .001) if False else name_tag(L['driver'], ink), v, (s * -.06, .905), turn=s * 2.5)
    car.decal(logo(title, L.get('nose', ink), .072), 'front', (0, .520))
    car.decal(logo(second, L.get('nose', ink), .050), 'top', (-.70, -1.78), turn=0)
    car.decal(logo(third, L.get('nose', ink), .050), 'top', (.70, -1.78), turn=0)
    car.decal(logo(title, alt, .105), 'rear', (0, .800))
    car.decal(num.resize((num.width * 45 // 100, num.height * 45 // 100), Image.LANCZOS), 'rear', (-.70, .860))
    car.decal(logo(fourth, alt, .040), 'rear', (.72, .840))


def name_tag(name, colour):
    ft = font('BarlowCondensed-BoldItalic', int(.045 * DPM * 2.4))
    d = ImageDraw.Draw(Image.new('L', (8, 8)))
    x0, y0, x1, y1 = d.textbbox((0, 0), name, font=ft)
    im = Image.new('RGBA', (x1 - x0 + 8, y1 - y0 + 8), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((4 - x0, 4 - y0), name, font=ft, fill=tuple(int(v * 255) for v in hexa(colour)) + (255,))
    return im.resize((im.width // 2, im.height // 2), Image.LANCZOS)


W, K = '#f1f0ec', '#0c0d10'
TEAMS = [
    dict(n='27', driver='A. ROOK', style='slash', c=('#0d2f6b', W, '#e8551c'), ink=W, alt='#0d2f6b', wing=W, nose='#0d2f6b', plate=(K, W, '#0d2f6b'), by=('ARCADE', 'OKTAN', 'VOLTA', 'TORQ')),
    dict(n='7', driver='J. VEGA', style='wave', c=(W, '#0f6f78', '#11223c'), ink='#11223c', alt='#11223c', wing=W, plate=(W, '#11223c', '#0f6f78'), by=('VEGA', 'NORDVIK', 'MERIDIAN', 'BRANDT')),
    dict(n='88', driver='K. ONYX', style='split', c=('#17181b', '#0b0b0d', '#c39a45'), ink='#d9b765', alt='#d9b765', wing='#17181b', plate=('#d9b765', K, '#c39a45'), by=('ONYX', 'KESTREL', 'LUMEN', 'TORQ')),
    dict(n='19', driver='M. SABLE', style='centre', c=('#12382a', '#e9dfc4', '#b98a33'), ink='#e9dfc4', alt='#e9dfc4', wing='#e9dfc4', nose='#12382a', plate=('#12382a', '#e9dfc4', '#12382a'), by=('SABLE', 'BRANDT', 'OKTAN', 'NORDVIK')),
    dict(n='4', driver='R. LYRA', style='shards', c=('#5a1a86', '#12101a', '#e23f8e'), ink=W, alt=W, wing=W, plate=(K, W, '#12101a'), by=('PULSE', 'LUMEN', 'VOLTA', 'KESTREL'), seed=5),
    dict(n='63', driver='T. EMBER', style='chevron', c=('#dd5a12', '#15151a', '#f3ead9'), ink='#15151a', alt='#15151a', wing=W, nose=W, plate=(W, K, '#15151a'), by=('FUSE', 'TORQ', 'OKTAN', 'BRANDT')),
    dict(n='11', driver='E. FERN', style='hexfade', c=('#d9b90f', '#143a24', '#143a24'), ink='#143a24', alt='#f1d94a', wing='#143a24', plate=(W, '#143a24', '#143a24'), by=('GLOWGUARD', 'NORDVIK', 'LUMEN', 'VOLTA')),
    dict(n='52', driver='S. PRISM', style='shards', c=(W, '#b3121f', '#1c3f9b'), ink='#1b1c22', alt=W, wing='#b3121f', plate=(W, '#b3121f', '#1b1c22'), by=('CHARGE', 'MERIDIAN', 'KESTREL', 'TORQ'), seed=9),
    dict(n='31', driver='H. NORD', style='slash', c=('#a9c9d8', '#14233f', '#c3202c'), ink='#14233f', alt=W, wing='#a9c9d8', nose=W, plate=('#14233f', W, '#c3202c'), by=('NORDVIK', 'VOLTA', 'BRANDT', 'OKTAN')),
    dict(n='90', driver='O. HALE', style='split', c=('#e0a800', '#17171a', W), ink='#17171a', alt='#17171a', wing='#17171a', plate=('#e0a800', K, '#17171a'), by=('HALDEN', 'OKTAN', 'TORQ', 'MERIDIAN')),
    dict(n='5', driver='C. MARLOW', style='wave', c=('#a4101a', W, '#1a1a1f'), ink=W, alt='#a4101a', wing=W, plate=('#a4101a', W, '#1a1a1f'), by=('MERIDIAN', 'KESTREL', 'NORDVIK', 'LUMEN')),
    dict(n='44', driver='P. SOL', style='chevron', c=('#a7abb0', '#8e2f10', '#1b1d22'), ink='#1b1d22', alt=W, wing='#a7abb0', plate=(K, W, '#8e2f10'), by=('SOLARA', 'LUMEN', 'CHARGE', 'BRANDT')),
]


def paint(i):
    car, L = Car(), TEAMS[i]
    design(car, L)
    sponsors(car, L)
    im = Image.fromarray((np.clip(car.c, 0, 1) * 255 + .5).astype(np.uint8))
    path = os.path.join(OUT, f'car{i:02d}.webp')
    im.save(path, quality=86, method=5)
    return f"{L['n']:>3} {L['by'][0]}: {os.path.getsize(path) // 1024} kB"


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    which = [int(sys.argv[1])] if len(sys.argv) > 1 else range(len(TEAMS))
    with ProcessPoolExecutor(6) as ex:
        for line in ex.map(paint, which):
            print(line)
