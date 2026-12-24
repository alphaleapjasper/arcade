#!/usr/bin/env python3
"""Cut the approved art sheets in tools/art/.raw/ into the webp files the games load.

The raw sheets are generated images (see docs/art/manifest.json for prompts and generation ids)
and stay out of git. Run from the repo root:  python3 tools/art/normalize.py
Writes public/<game>/art/..., public/gallery/{key,avatar}/... and tools/art/.raw/contact.jpg.
"""
import json
import os
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, '.raw')
PUB = os.path.normpath(os.path.join(HERE, '..', '..', 'public'))
written = []


def save(img, rel, size=None, q=80):
    """Save img (resized to size) as webp under public/."""
    if size:
        img = img.resize(size, Image.LANCZOS)
    path = os.path.join(PUB, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, 'WEBP', quality=q, method=6)
    written.append((rel, img.size, os.path.getsize(path)))


def grid(img, cols, rows):
    """Even grid cells of a sheet, row by row."""
    w, h = img.size
    cw, ch = w / cols, h / rows
    return [img.crop((round(c * cw), round(r * ch), round((c + 1) * cw), round((r + 1) * ch)))
            for r in range(rows) for c in range(cols)]


def square(cell, inset=0.0):
    """The centred square of a cell, shrunk by inset (a fraction of its side) to drop gutters."""
    w, h = cell.size
    s = min(w, h)
    d = s * inset
    l, t = (w - s) / 2 + d, (h - s) / 2 + d
    return cell.crop((round(l), round(t), round(l + s - 2 * d), round(t + s - 2 * d)))


def runs(profile, thresh, min_len):
    """[start, end) runs where profile > thresh, at least min_len long."""
    out, start = [], None
    for i, v in enumerate(profile + [0]):
        if v > thresh and start is None:
            start = i
        elif v <= thresh and start is not None:
            if i - start >= min_len:
                out.append((start, i))
            start = None
    return out


def boxes(img, bg, tol=26, min_len=40):
    """Find artwork panels on a flat background: columns, then rows inside each column band."""
    px = img.convert('RGB').load()
    w, h = img.size
    off = lambda x, y: max(abs(a - b) for a, b in zip(px[x, y], bg)) > tol
    colp = [sum(off(x, y) for y in range(0, h, 2)) for x in range(w)]
    found = []
    for x0, x1 in runs(colp, h * 0.05, min_len):
        rowp = [sum(off(x, y) for x in range(x0, x1, 2)) for y in range(h)]
        for y0, y1 in runs(rowp, (x1 - x0) * 0.1, min_len):
            found.append((x0, y0, x1, y1))
    return found


def round_badge(cell, frac=0.47):
    """Keep the round badge of an avatar cell; outside the circle becomes transparent."""
    s = cell.size[0]
    big = Image.new('L', (s * 4, s * 4), 0)
    r = frac * s * 4
    ImageDraw.Draw(big).ellipse((s * 2 - r, s * 2 - r, s * 2 + r, s * 2 + r), fill=255)
    mask = big.resize((s, s), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.6))
    out = cell.convert('RGBA')
    out.putalpha(mask)
    return out


def main():
    # key art: one per game, 720x1280 (title screens) and 360x640 (lobby and hall cards)
    for g in ['pulse', 'racer', 'charge', 'guard', 'fuse']:
        im = Image.open(os.path.join(RAW, f'key-{g}.png')).convert('RGB')
        save(im, f'{g}/art/key.webp', (720, 1280), q=74)        # the game's loading screen (saved offline with it)
        save(im, f'gallery/key/{g}.webp', (360, 640), q=74)     # the gallery's cards (in the app shell)

    # Fuse: win row then lose row, Blip, Ember, Moss, Pip
    cells = grid(Image.open(os.path.join(RAW, 'fuse-faces.png')).convert('RGB'), 4, 2)
    for i, name in enumerate(['blip', 'ember', 'moss', 'pip']):
        save(square(cells[i], 0.02), f'fuse/art/{name}-win.webp', (256, 256))
        save(square(cells[4 + i], 0.02), f'fuse/art/{name}-lose.webp', (256, 256))

    # Glowguard enemy cards (the last cell is the "unknown" card) and tower icons
    cells = grid(Image.open(os.path.join(RAW, 'guard-cards.png')).convert('RGB'), 4, 2)
    for i, kind in enumerate(['swarm', 'runner', 'crawler', 'wisp', 'warden', 'brute', 'titan', 'unknown']):
        save(square(cells[i], 0.025), f'guard/art/enemy-{kind}.webp', (192, 192))
    cells = grid(Image.open(os.path.join(RAW, 'guard-towers.png')).convert('RGB'), 3, 2)
    for i, kind in enumerate(['pulse', 'arc', 'frost', 'mortar', 'lance', 'pad']):
        save(square(cells[i], 0.03), f'guard/art/tower-{kind}.webp', (160, 160))

    # Pulse covers: five panels on a dark band, found by scanning for the background
    im = Image.open(os.path.join(RAW, 'pulse-covers.png')).convert('RGB')
    bg = im.getpixel((8, 8))
    found = sorted(boxes(im, bg), key=lambda b: b[0])
    ids = ['neon_drive', 'starlight_run', 'overdrive', 'bloom', 'circuit_breaker']
    assert len(found) == 5, f'expected 5 covers, found {found}'
    for sid, b in zip(ids, found):
        save(square(im.crop(b), 0.01), f'pulse/art/{sid}.webp', (256, 256))

    # profile pictures: round badges with a transparent corner
    cells = grid(Image.open(os.path.join(RAW, 'avatars.png')).convert('RGB'), 4, 3)
    for i, aid in enumerate(['blip', 'ember', 'moss', 'pip', 'mote', 'wisp', 'warden', 'hovercar',
                             'ruby', 'note', 'bomb', 'crown']):
        save(round_badge(square(cells[i], 0.0)), f'gallery/avatar/{aid}.webp', (128, 128), q=82)

    # contact sheet of everything written, for review
    thumbs = [Image.open(os.path.join(PUB, rel)).convert('RGBA') for rel, _, _ in written]
    cs = 120
    sheet = Image.new('RGB', (cs * 10, cs * ((len(thumbs) + 9) // 10)), (20, 12, 40))
    for i, t in enumerate(thumbs):
        t.thumbnail((cs - 6, cs - 6))
        sheet.paste(t, ((i % 10) * cs + 3, (i // 10) * cs + 3), t)
    sheet.save(os.path.join(RAW, 'contact.jpg'), quality=85)

    total = sum(b for _, _, b in written)
    print(json.dumps({'files': len(written), 'bytes': total}, indent=None))
    for rel, size, b in written:
        print(f'{rel:40s} {size[0]}x{size[1]} {b // 1024} KB')


if __name__ == '__main__':
    main()
