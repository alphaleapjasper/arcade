"""Turns the hall's photographs (museum_shoot.py) into what the page loads, in public/realm/hall/.
Each picture holds one lighting, or three told apart by red, green and blue, with the background on top and the exhibit in
front below it. Values are light, stored as (value / peak) ^ (1 / 2.4). Also writes hall.json: cameras, peaks and mixes.
Run: tools/forge/.raw/venv/bin/python tools/forge/museum_pack.py [view ...]"""
import json
import os
import re
import sys
import numpy as np
import OpenEXR
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
RAW, OUT = os.path.join(HERE, '.raw', 'museum'), os.path.join(HERE, '..', '..', 'public', 'realm', 'hall')
Array = np.ndarray
Mix = dict[str, float | tuple[float, float, float]]
GAMMA, SCREEN_BLUE = 2.4, (.30, .75, 1.0)
BARS = ('bar0', 'bar1', 'bar2')
# view -> picture -> what goes in it. A dict is one coloured picture, a tuple of names three grey ones.
PICTURES: dict[str, dict[str, Mix | tuple[Mix, Mix, Mix]]] = {
    'wide': {
        'hall': {'hall': 1.0}, 'paint': {'paint': 1.0}, 'race': {'race': 1.0, 'lamps': 1.0, **{b: 1.0 for b in BARS}}, 'sun': {'sun': 1.0}, 'key': {'key': 1.0},
        'fire': ({'fire': 1.0}, {'spark': 1.0}, {'edge': 1.0, 'beam': 1.0}), 'led': ({'led0': 1.0}, {'led1': 1.0}, {'led2': 1.0}),
    },
    'race': {
        'rest': {'hall': .62, 'sun': .8, 'key': .13, 'fire': 1.6, 'race': 2.6, 'lamps': 3.0, 'edge': SCREEN_BLUE}, 'bar0': {'bar0': 1.0}, 'bar1': {'bar1': 1.0}, 'bar2': {'bar2': 1.0},
        'led': ({'led0': 1.0}, {'led1': 1.0}, {'led2': 1.0}),
    },
    'guard': {
        'rest': {'hall': .85, 'key': .7, 'race': .9, **{b: .9 for b in BARS}, 'edge': SCREEN_BLUE}, 'sun': {'sun': 1.0}, 'fire': {'fire': 1.0}, 'led': ({'led0': 1.0}, {'led1': 1.0}, {'led2': 1.0}),
    },
    'fuse': {
        'rest': {'hall': .85, 'sun': .8, 'race': .6, 'fire': 1.6, **{b: .6 for b in BARS}, 'edge': SCREEN_BLUE}, 'key': {'key': 1.0}, 'fire': ({'spark': 1.0}, {'beam': 1.0}, {'edge': 1.0}),
        'led': ({'led0': 1.0}, {'led1': 1.0}, {'led2': 1.0}),
    },
    'paintball': {
        'rest': {'hall': .75, 'sun': .6, 'key': .25, 'race': .45, 'fire': 1.4, **{b: .4 for b in BARS}, 'edge': SCREEN_BLUE},
        'paint': {'paint': 1.0}, 'led': ({'led0': 1.0}, {'led1': 1.0}, {'led2': 1.0}),
    },
    'pulse': {'rest': {'hall': 1.0, 'sun': .5, 'key': .5, 'race': .3, 'fire': .8}, 'fire': ({'edge': 1.0}, {'beam': 1.0}, {'sun': 1.0}), 'led': ({'led0': 1.0}, {'led1': 1.0}, {'led2': 1.0})},
}
HALF = {('paintball', 'led'), ('wide', 'fire'), ('wide', 'led'), ('race', 'led'), ('guard', 'led'), ('fuse', 'led'), ('fuse', 'fire')}
GREY = np.array([.2126, .7152, .0722], np.float32)


def develop(name: str) -> dict[str, Array]:
    """Every layer of one EXR as float arrays."""
    got: dict[str, dict[str, Array]] = {}
    for p in OpenEXR.File(os.path.join(RAW, name + '.exr')).parts:
        for k, c in p.channels.items():
            head, _, tail = k.partition('.')
            a = np.asarray(c.pixels, np.float32)
            got.setdefault(head, {}).update({t: a[..., i] for i, t in enumerate('RGBA'[:a.shape[-1]])} if a.ndim == 3 else {tail: a})
    return {k: np.nan_to_num(np.stack([v[c] for c in 'RGB'], -1) if 'R' in v else next(iter(v.values()))) for k, v in got.items()}


def blend(d: dict[str, Array], mix: Mix) -> Array:
    return sum(d[k] * np.asarray(w, np.float32) for k, w in mix.items())


def grey(d: dict[str, Array], parts: tuple[Mix, Mix, Mix]) -> Array:
    return np.stack([blend(d, m) @ GREY for m in parts], -1)


def shrink(a: Array, k: int) -> Array:
    h, w = a.shape[0] // k * k, a.shape[1] // k * k
    return a[:h, :w].reshape(h // k, k, w // k, k, -1).mean((1, 3))


def write(a: Array, name: str, quality: int, peak: float, lossless: bool = False) -> int:
    """8-bit AVIF; a little noise first, so slow gradients in the dark don't step."""
    e = np.clip(np.maximum(a, 0) / peak, 0, 1) ** (1 / GAMMA) * 255
    e = np.clip(e + np.random.default_rng(1).triangular(-.6, 0, .6, e.shape), 0, 255)
    path = os.path.join(OUT, name + '.avif')
    Image.fromarray(np.round(e).astype(np.uint8)).save(path, quality=quality, subsampling='4:4:4' if lossless else '4:2:0', speed=4)
    return os.path.getsize(path)


def nearness(depth: Array, solid: Array | None = None) -> tuple[Array, float, float]:
    """1 / distance, stretched to 0..1. Where there is nothing, the nearest value there is."""
    inv = 1 / np.clip(depth, .3, 90)
    if solid is not None:                                       # a soft edge has no true distance: take it from further in
        solid = ndimage.binary_erosion(solid, iterations=3) | (ndimage.uniform_filter(solid.astype(np.float32), 25) < .35) & ndimage.binary_erosion(solid)
        if not solid.any():
            return np.zeros_like(inv), 0.0, 1.0
        at = ndimage.distance_transform_edt(~solid, return_distances=False, return_indices=True)
        inv = inv[tuple(at)]
    # in the background, wires and rails move with what is behind them; in an exhibit, a thin part keeps its own distance and a little round it
    inv = ndimage.gaussian_filter(ndimage.grey_opening(inv, size=(7, 7)), 2.5) if solid is None else ndimage.gaussian_filter(ndimage.grey_dilation(ndimage.grey_closing(inv, size=(9, 9)), size=(7, 7)), 3.0)
    lo, hi = float(np.percentile(inv, .05)), float(np.percentile(inv, 99.95))
    return np.clip((inv - lo) / max(hi - lo, 1e-6), 0, 1), lo, hi


def camera(view: str) -> dict[str, list[float] | float]:
    """The camera, read from museum_shoot.py so there is one place that says it."""
    src = open(os.path.join(HERE, 'museum_shoot.py'), encoding='utf8').read()
    m = re.search(rf"'{view}': \(\(([^)]*)\), \(([^)]*)\), ([\d.]+), ([\d.]+)", src)
    if not m:
        raise SystemExit(f'no camera for {view}')
    at, to = ([float(v) for v in m[i].split(',')] for i in (1, 2))
    return {'at': at, 'to': to, 'angle': float(m[3]), 'sharp': float(m[4])}


def pack(view: str) -> dict[str, object]:
    back, front = develop(view + '_behind'), develop(view + '_front')
    alpha = np.clip(front['alpha'], 0, 1)
    size, info = 0, {**camera(view), 'pictures': {}}
    for name, mix in PICTURES[view.replace('_tall', '')].items():
        a = np.concatenate([(grey if isinstance(mix, tuple) else blend)(d, mix) for d in (back, front)], 0)
        half = (view.replace('_tall', ''), name) in HALF
        a = shrink(a, 2) if half else a
        peak = float(np.clip(np.percentile(a, 99.95), .05, 6))
        size += write(a, f'{view}_{name}', 76 if isinstance(mix, tuple) else 82, peak)
        info['pictures'][name] = round(peak, 4)
    # what is near, what is in front, where the big screen shows
    near, lo, hi = nearness(back['depth'])
    fnear, flo, fhi = nearness(np.where(alpha > .97, front['depth'], 90), alpha > .97)
    screen = np.asarray(Image.open(os.path.join(RAW, view + '_matte.png')).convert('L'), np.float32) / 255
    guide = np.stack([near, fnear, np.zeros_like(near)], -1)
    Image.fromarray(np.round(shrink(guide, 2) * 255).astype(np.uint8)).save(os.path.join(OUT, f'{view}_near.webp'), lossless=True, quality=100, method=6)
    cover = np.stack([alpha, screen, np.zeros_like(alpha)], -1)
    Image.fromarray(np.round(cover * 255).astype(np.uint8)).save(os.path.join(OUT, f'{view}_cover.webp'), quality=88, method=6)
    size += sum(os.path.getsize(os.path.join(OUT, f'{view}_{n}.webp')) for n in ('near', 'cover'))
    info.update(depth=[round(v, 5) for v in (lo, hi, flo, fhi)], size=[alpha.shape[1], alpha.shape[0]])
    # smoke: small and soft
    h = develop(view + '_haze')
    white: Mix = {'hall': .5, 'key': 1.0, 'race': 1.0, **{b: 1.0 for b in BARS}}
    air = np.concatenate([grey(h, ({'sun': 1.0}, {'fire': 1.0, 'spark': 1.0}, white)), grey(h, ({'led0': 1.0}, {'led1': 1.0}, {'led2': 1.0}))], 0)
    air = np.stack([ndimage.gaussian_filter(air[..., i], 1.2) for i in range(3)], -1)
    peak = float(np.percentile(air, 99.9))
    size += write(air, f'{view}_air', 70, peak)
    info['pictures']['air'] = round(peak, 5)
    print(f'{view}: {size / 1e6:.2f} MB, peaks {info["pictures"]}', flush=True)
    return info


def main() -> None:
    """With names, packs those views; always ends by gathering what has been packed into hall.json (so several can run at once)."""
    os.makedirs(OUT, exist_ok=True)
    every = [f'{v}{t}' for t in ('', '_tall') for v in PICTURES]
    for view in sys.argv[1:] or every:
        json.dump(pack(view), open(os.path.join(RAW, view + '.json'), 'w', encoding='utf8'))
    book = {v: json.load(open(os.path.join(RAW, v + '.json'), encoding='utf8')) for v in every if os.path.exists(os.path.join(RAW, v + '.json'))}
    json.dump(book, open(os.path.join(OUT, 'hall.json'), 'w', encoding='utf8'), separators=(',', ':'))


if __name__ == '__main__':
    main()
