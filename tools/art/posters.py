#!/usr/bin/env python3
"""Step 2 of the loading screens' artwork: title lettering and silhouettes as vector paths, in src/loading/art/<game>.js.

Letters come from the games' own typefaces, scaled so a capital is 1000 high (top 0, foot 1000); the page stretches
them to fit the scene. Silhouettes are traced from posters.cjs's pictures and from the stadium crowd's sheet.
Needs numpy, opencv-python-headless, pillow, fonttools, brotli. Run from anywhere:  python tools/art/posters.py
"""
import json
import os

import cv2
import numpy as np
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
RAW = os.path.join(HERE, '.raw', 'posters')
OUT = os.path.join(ROOT, 'src', 'loading', 'art')
RED, GREEN, YELLOW, MAGENTA = (255, 0, 0), (0, 255, 0), (255, 255, 0), (255, 0, 255)


def letters(font, text):
    """[[character, advance, path], ...] with capitals 1000 high."""
    t = TTFont(os.path.join(ROOT, font))
    glyphs, cmap, k = t.getGlyphSet(), t.getBestCmap(), 1000 / t['OS/2'].sCapHeight
    out = []
    for c in text:
        name = cmap[ord(c)]
        pen = SVGPathPen(glyphs, ntos=lambda v: str(int(round(v))))
        glyphs[name].draw(TransformPen(pen, (k, 0, 0, -k, 0, 1000)))
        out.append([c, round(glyphs[name].width * k), pen.getCommands()])
    return out


def trace(mask, detail, unit, origin=(0, 0), least=12, flip=0):
    """A yes/no picture as one even-odd path. unit: pixels for one step of the output; flip: mirror about this width."""
    soft = cv2.GaussianBlur(mask.astype(np.uint8) * 255, (0, 0), 1.2) > 127
    found, _ = cv2.findContours(soft.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    d = ''
    for c in found:
        if cv2.contourArea(c) < least * unit * unit:
            continue
        p = (cv2.approxPolyDP(c, detail, True)[:, 0, :].astype(float) - origin) / unit
        if len(p) < 3:
            continue
        if flip:
            p[:, 0] = flip - p[:, 0]
        p = np.round(p).astype(int)
        d += 'M' + 'L'.join(f'{x} {y}' for x, y in p) + 'Z'
    return d


def picture(name):
    im = np.array(Image.open(os.path.join(RAW, f'{name}.png')).convert('RGBA'))
    return im, lambda *cs: np.logical_or.reduce([(im[..., 3] > 0) & np.all(im[..., :3] == c, axis=-1) for c in cs])


def write(game, note, **parts):
    path = os.path.join(OUT, f'{game}.js')
    body = ''.join(f'export const {k} = {json.dumps(v, separators=(",", ":"))};\n' for k, v in parts.items())
    with open(path, 'w') as f:
        f.write(f'// {note} Made by tools/art/posters.py.\n{body}')
    print(f'{os.path.relpath(path, ROOT)}: {os.path.getsize(path) / 1024:.1f} kB')


def racer():
    scale = json.load(open(os.path.join(RAW, 'scale.json')))['car']
    _, pick = picture('car')
    h, w = pick(RED).shape
    solid = pick(RED, GREEN, YELLOW, MAGENTA)
    solid = cv2.morphologyEx(solid.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9))) > 0
    ys = np.where(solid.any(1))[0]
    unit = 2.0                                                       # 800 wide, nose to the right
    glass = pick(GREEN)
    glass[int(h * 0.36):] = False                                    # only the windows, not the cabin seen through the arch
    glass = cv2.morphologyEx(glass.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5))) > 0
    # the wheels' places under the body: FRONT, REAR and AHEAD in src/circuit/carview.js
    mid = w / 2 / unit
    axles = [round(w / unit - (mid - (z - 0.095 - scale['mid'][2]) * scale['metre'] / unit)) for z in (1.560, -1.400)]
    track = json.load(open(os.path.join(ROOT, 'public', 'realm', 'ring', 'track.json')))
    n = len(track['z'])
    hills = [round(track['z'][min(n - 1, round(i * (n - 1) / 120))], 1) for i in range(121)]
    write('racer', 'The lettering, the GT car from the side, and the lap: height every 1/120 and its corners.',
          LETTERS=letters('src/realm/SairaExtraCondensed-Black.woff2', 'SKYLINERUSH'),
          CAR=dict(w=round(w / unit), h=round((ys[-1] + 1) / unit), axles=axles, wheel=round(0.357 * scale['metre'] / unit), metre=round(scale['metre'] / unit),
                   floor=round((h / 2 + (scale['mid'][1] + 0.035) * scale['metre']) / unit),
                   body=trace(solid, 1.3, unit, flip=w / unit), glass=trace(glass, 1.3, unit, flip=w / unit), tail=trace(pick(MAGENTA), 1, unit, least=4, flip=w / unit), lamp=trace(pick(YELLOW), 1, unit, least=4, flip=w / unit)),
          LAP=round(track['lap']), HILLS=hills, CORNERS=[[c['name'], round(c['s'])] for c in track['corners']])


def guard():
    out = {}
    for k in ('pulse', 'arc', 'frost', 'mortar', 'lance'):
        metre = json.load(open(os.path.join(RAW, 'scale.json')))[f'beacon_{k}']['metre']
        _, pick = picture(f'beacon_{k}')
        solid, light = pick(RED), pick(GREEN)
        both = solid | light
        ys, xs = np.where(both.any(1))[0], np.where(both.any(0))[0]
        unit = metre / 100                                           # one step is a centimetre
        at = ((xs[0] + xs[-1]) / 2, ys[-1])                          # origin: the middle of its foot
        out[k] = dict(h=round((ys[-1] - ys[0]) / unit), w=round((xs[-1] - xs[0]) / unit), solid=trace(solid, 3.4, unit, at, least=40), light=trace(light, 3.4, unit, at, least=40))
    write('guard', "The lettering and the five lanterns (their tallest form), in centimetres from the middle of each foot.", LETTERS=letters('src/realm/Marcellus.ttf', 'GLOWGUARD'), BEACONS=out)


def fuse():
    _, pick = picture('bomb')
    both = pick(RED, GREEN)
    ys, xs = np.where(both.any(1))[0], np.where(both.any(0))[0]
    iron = pick(RED)
    iron = cv2.morphologyEx(iron.astype(np.uint8), cv2.MORPH_OPEN, np.ones((25, 25))) > 0      # without the mould line round its middle
    unit = (xs[-1] - xs[0]) / 1000                                   # a thousand wide
    ball = np.where(iron.sum(1) == iron.sum(1).max())[0].mean()
    at = ((xs[0] + xs[-1]) / 2, ball)                                # origin: the middle of the ball
    write('fuse', 'The lettering and the bomb, a thousand wide, from the middle of its ball.', LETTERS=letters('src/realm/LilitaOne.woff2', 'FUSE'),
          BOMB=dict(iron=trace(iron, 1.4, unit, at), neck=round((np.where(iron.any(1))[0][0] - at[1]) / unit)))


def pulse():
    sheet = np.array(Image.open(os.path.join(ROOT, 'public', 'realm', 'show', 'crowd.webp')))[..., 3] > 110
    rows, cols = 8, 12
    ch, cw = sheet.shape[0] // rows, sheet.shape[1] // cols
    people = []
    for i in range(cols):
        cell = sheet[ch * (i % 3):ch * (i % 3 + 1), cw * i:cw * (i + 1)]
        ys, xs = np.where(cell.any(1))[0], np.where(cell.any(0))[0]
        people.append(trace(cell, 1.0, 1, ((xs[0] + xs[-1]) / 2, ys[-1]), least=30))
    songs = []
    for s in json.load(open(os.path.join(ROOT, 'public', 'pulse', 'songs.json'))):
        loud = np.array(json.load(open(os.path.join(ROOT, 'public', 'pulse', 'charts', f"{s['id']}.json")))['energy'])
        songs.append([s['title'], [round(float(part.mean()), 2) for part in np.array_split(loud, 14)]])
    write('pulse', 'The lettering, twelve people from the stadium crowd, and how loud each song is from start to end.',
          LETTERS=letters('src/realm/TiltNeon.woff2', 'PULSE'), PEOPLE=people, SONGS=songs)


def paintball():
    write('paintball', 'The lettering.', LETTERS=letters('public/paintball/type/Anton.ttf', 'CHROMAFRONT'))


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for f in (racer, guard, fuse, pulse, paintball):
        f()
