"""Lays out the Skyline Ring: centre line, elevation, camber, kerbs, run-off, barriers, racing line, land and forest.
Everything the game and Blender need to build the place comes from here, so the two always agree.
Run: tools/forge/.raw/venv/bin/python tools/forge/circuit.py     Axes: x east, y north, z up, metres. Runs clockwise."""
import json
import math
import os
import numpy as np
from PIL import Image, ImageDraw
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from scipy.optimize import lsq_linear
from scipy.sparse import coo_matrix, vstack
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'realm', 'ring')
RAW = os.path.join(HERE, '.raw', 'ring')
STEP = 2.0
# corner points with their radius and height: (x, y, radius, height, name)
CORNERS = [
    (452, 300, 40, 13.5, 'Gantry'), (384, 118, 66, 19.0, ''), (538, -34, 58, 27.0, 'Kestrel Rise'), (452, -236, 78, 24.0, 'Summit'),
    (196, -176, 50, 15.0, 'The Plunge'), (112, -326, 52, 9.0, ''), (-128, -384, 190, 13.0, 'Long Wood'), (-432, -262, 30, 6.0, 'Hollow Hairpin'),
    (-262, -84, 52, 13.0, 'Switchback'), (-352, 84, 74, 21.0, ''), (-566, 104, 62, 18.5, 'Skyline'), (-548, 300, 64, 12.5, 'Last Light'),
]
HALF = 6.3                                    # half the road's width
GRID = dict(x0=-1040.0, y0=-900.0, cell=4.0, nx=521, ny=451)
rng = np.random.default_rng(11)


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def ring(a, s):
    return gaussian_filter1d(a.astype(float), s, mode='wrap')


def centre_line():
    """Straights joined by arcs, then eased so the steering never jumps."""
    P = np.array([(c[0], c[1]) for c in CORNERS], float)
    n, pts = len(P), []
    marks = []
    for i in range(n):
        a, p, b = P[i - 1], P[i], P[(i + 1) % n]
        u, v = (a - p) / np.linalg.norm(a - p), (b - p) / np.linalg.norm(b - p)
        half = math.acos(np.clip(u @ v, -1, 1)) / 2
        r = CORNERS[i][2]
        t = r / math.tan(half)
        c = p + (u + v) / np.linalg.norm(u + v) * r / math.sin(half)
        A, B = p + u * t, p + v * t
        a0, a1 = math.atan2(*(A - c)[::-1]), math.atan2(*(B - c)[::-1])
        d = (a1 - a0 + math.pi) % math.tau - math.pi
        marks.append(len(pts) + 12)
        pts += [c + r * np.array([math.cos(a0 + d * k / 24), math.sin(a0 + d * k / 24)]) for k in range(25)]
    Q = np.array(pts)

    def resample(Q, step):
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.roll(Q, -1, 0) - Q, axis=1))])
        m = int(round(L[-1] / step))
        s = np.arange(m) * L[-1] / m
        R = np.vstack([Q, Q[:1]])
        return np.stack([np.interp(s, L, R[:, k]) for k in (0, 1)], 1)
    Q = resample(Q, 1.0)
    Q = np.stack([ring(Q[:, k], 9) for k in (0, 1)], 1)
    Q = resample(Q, STEP)
    # start the lap on the main straight
    i0 = int(np.argmin(np.linalg.norm(Q - np.array([-60, 300]), axis=1)))
    return np.roll(Q, -i0, 0)


C = centre_line()
N = len(C)
LAP = float(np.linalg.norm(np.roll(C, -1, 0) - C, axis=1).sum())
DS = LAP / N
T = np.roll(C, -1, 0) - np.roll(C, 1, 0)
T /= np.linalg.norm(T, axis=1)[:, None]
NR = np.stack([T[:, 1], -T[:, 0]], 1)         # to the right of travel
head = np.unwrap(np.arctan2(T[:, 1], T[:, 0]))
curv = -(np.roll(head, -1) - np.roll(head, 1)) / (2 * DS)
curv[0] = curv[1]; curv[-1] = curv[-2]
curv = ring(curv, 2)                          # above 0 turns right
S = np.arange(N) * DS


def heights():
    at = np.array([int(np.argmin(np.linalg.norm(C - np.array(c[:2]), axis=1))) for c in CORNERS])
    order = np.argsort(at)
    x, z = S[at[order]], np.array([CORNERS[i][3] for i in order], float)
    # keep the main straight almost level
    x, z = np.concatenate([x, [LAP - 330, LAP - 60, 260]]), np.concatenate([z, [12.2, 12.0, 12.6]])
    o = np.argsort(x)
    x, z = x[o], z[o]
    f = CubicSpline(np.concatenate([x, [x[0] + LAP]]), np.concatenate([z, [z[0]]]), bc_type='periodic')
    return ring(f(S % LAP if S[0] >= x[0] else np.where(S < x[0], S + LAP, S)), 14)


Z = heights()
BANK = np.clip(ring(np.clip(curv * 2.6, -.058, .058), 10), -.055, .055)      # fall toward the inside, rise per metre


def corners():
    """Runs of the lap where the road bends enough to count."""
    k = np.abs(ring(curv, 5)) > 1 / 330
    out, i = [], 0
    start = int(np.argmin(k))
    while i < N:
        j = (start + i) % N
        if k[j]:
            m = i
            while k[(start + m) % N] and np.sign(curv[(start + m) % N]) == np.sign(curv[j]):
                m += 1
            if (m - i) * DS > 24:
                a = (start + i) % N
                mid = [(a + q) % N for q in range(m - i)]
                apex = mid[int(np.argmax(np.abs(curv[mid])))]
                out.append(dict(a=a, n=m - i, apex=apex, side=int(np.sign(curv[apex])), radius=float(1 / abs(curv[apex]))))
            i = max(m, i + 1)
        else:
            i += 1
    return sorted(out, key=lambda c: c['a'])


BENDS = corners()


def span(a, b, val=1.0):
    """1 over rows a..b (metres, may wrap), 0 elsewhere."""
    w = np.zeros(N)
    i0, i1 = int(round(a / DS)), int(round(b / DS))
    w[np.arange(i0, i1 + 1) % N] = val
    return w


def dress():
    """Kerbs, run-off and barrier lines along each side. Index 0 is the left of travel, 1 the right."""
    kerb, wall, gravel, tar = np.zeros((2, N)), np.full((2, N), HALF + 7.0), np.zeros((2, N)), np.zeros((2, N))
    tyre = np.zeros((2, N))
    for b in BENDS:
        s0, s1, ap = b['a'] * DS, (b['a'] + b['n']) * DS, b['apex'] * DS
        inside, out = (1, 0) if b['side'] > 0 else (0, 1)
        L = s1 - s0
        kerb[inside] = np.maximum(kerb[inside], span(ap - min(26, L * .42), ap + min(26, L * .42)))
        kerb[out] = np.maximum(kerb[out], span(s0 - 34, s0 + 6))
        kerb[out] = np.maximum(kerb[out], span(s1 - 14, s1 + 48))
        big = np.interp(b['radius'], [30, 60, 120, 260], [30, 27, 20, 12])
        room = span(s0 - 6, s1 + 34)
        wall[out] = np.maximum(wall[out], (HALF + big) * room)
        wall[inside] = np.maximum(wall[inside], (HALF + 9) * span(s0, s1))
        if b['radius'] < 150:
            gravel[out] = np.maximum(gravel[out], span(s0 + 4, s1 + 22))
            tyre[out] = np.maximum(tyre[out], span(s0 + 8, s1 + 14))
            tar[out] = np.maximum(tar[out], 4.5 * span(s0 - 10, s1 + 40))
    # the pits: tarmac all the way to the garages on the right of the main straight
    pit = np.maximum(span(-395, 0), span(0, 215))
    pit_s = np.concatenate([S[S > LAP / 2] - LAP, S[S <= LAP / 2]])
    pit_s = np.roll(pit_s, -int((S > LAP / 2).sum()))
    pit = smooth(pit_s, -420, -330) * (1 - smooth(pit_s, 170, 250))
    wall[1] = np.where(pit > .02, HALF + 3.0 + 0 * pit, wall[1])
    wall[0] = np.where((pit_s > -470) & (pit_s < 300), HALF + 6.0, wall[0])
    wall = np.stack([ring(w, 7) for w in wall])
    kerb = np.stack([np.clip(ring(k, 1.5) * 1.6 - .3, 0, 1) for k in kerb])
    gravel = np.stack([ring(g, 4) for g in gravel])
    tar = np.stack([ring(t, 6) for t in tar])
    return kerb, wall, gravel, tar, np.stack([ring(t, 2) > .5 for t in tyre]).astype(float), pit, pit_s


KERB, WALL, GRAVEL, TAR, TYRE, PIT, PIT_S = dress()


def racing_line():
    """The path of least curvature inside the road, then how fast a GT car can take it."""
    lim = HALF - 1.15
    kerbroom = np.stack([KERB[0], KERB[1]])
    lo, hi = -(lim + .45 * kerbroom[0]), lim + .45 * kerbroom[1]
    i = np.arange(N)
    rows, cols, vals, rhs = [], [], [], []
    A = []
    for k in (0, 1):
        r = np.concatenate([i, i, i]); c = np.concatenate([(i - 1) % N, i, (i + 1) % N])
        v = np.concatenate([NR[(i - 1) % N, k], -2 * NR[i, k], NR[(i + 1) % N, k]])
        A.append(coo_matrix((v, (r, c)), (N, N)))
        rhs.append(-(C[(i - 1) % N, k] - 2 * C[i, k] + C[(i + 1) % N, k]))
    e = .012                                   # a touch of shortest path keeps it from wandering on the straights
    A.append(coo_matrix((np.concatenate([np.full(N, -e), np.full(N, e)]), (np.concatenate([i, i]), np.concatenate([i, (i + 1) % N]))), (N, N)))
    rhs.append(np.zeros(N))
    res = lsq_linear(vstack(A).tocsr(), np.concatenate(rhs), bounds=(lo, hi), max_iter=120, lsmr_tol='auto', tol=1e-9)
    off = ring(res.x, 3)
    L = C + NR * off[:, None]
    d = np.roll(L, -1, 0) - L
    ds = np.linalg.norm(d, axis=1)
    h = np.unwrap(np.arctan2(d[:, 1], d[:, 0]))
    kv = ring(np.gradient(h) / ds, 3)
    kv[:2] = kv[2]; kv[-2:] = kv[-3]
    grade = np.gradient(Z) / DS
    # grip grows with speed: mu (g + downforce v^2)
    mu, g, df = 1.52, 9.81, .0021
    vmax = np.sqrt(np.clip(mu * g / np.maximum(np.abs(kv) - mu * df, 1e-4), 0, 78 ** 2))
    v = vmax.copy()
    for _ in range(3):
        for j in range(N - 1, -1, -1):         # braking, walked backwards
            q = (j + 1) % N
            lat = v[q] ** 2 * abs(kv[q]); tot = mu * (g + df * v[q] ** 2)
            a = math.sqrt(max(0, tot * tot - lat * lat)) * .93 + .0009 * v[q] ** 2 + g * grade[q]
            v[j] = min(v[j], math.sqrt(v[q] ** 2 + 2 * a * ds[j]))
        for j in range(N):                     # power, walked forwards
            p = j - 1
            lat = v[p] ** 2 * abs(kv[p]); tot = mu * (g + df * v[p] ** 2)
            a = min(math.sqrt(max(0, tot * tot - lat * lat)) * .62, 430e3 / 1320 / max(v[p], 12)) - .00062 * v[p] ** 2 - g * grade[p]
            v[j] = min(v[j], math.sqrt(max(25, v[p] ** 2 + 2 * a * ds[p])))
    return off, v, float((ds / v).sum())


LINE, SPEED, LAPTIME = racing_line()


# ---- the land ----------------------------------------------------------------------------------------------------
def fbm(nx, ny, scale, octaves, seed):
    """Smooth random hills on a grid, tiling not needed."""
    r = np.random.default_rng(seed)
    out = np.zeros((ny, nx))
    for o in range(octaves):
        s = scale / 2 ** o
        gx, gy = int(nx / s) + 4, int(ny / s) + 4
        g = r.normal(size=(gy, gx))
        yy, xx = np.arange(ny) / s + 1, np.arange(nx) / s + 1
        x0, y0 = xx.astype(int), yy.astype(int)
        fx, fy = xx - x0, yy - y0
        fx, fy = fx ** 3 * (fx * (6 * fx - 15) + 10), fy ** 3 * (fy * (6 * fy - 15) + 10)
        a = g[np.ix_(y0, x0)] * (1 - fx) + g[np.ix_(y0, x0 + 1)] * fx
        b = g[np.ix_(y0 + 1, x0)] * (1 - fx) + g[np.ix_(y0 + 1, x0 + 1)] * fx
        out += (a * (1 - fy[:, None]) + b * fy[:, None]) * .5 ** o
    return out


def edge_heights(side, d):
    """Height of the made ground at distance d (rows, stations) from the centre line."""
    sg = 1 if side else -1
    base = Z[:, None] - BANK[:, None] * sg * np.minimum(d, HALF + 1.4)
    out = np.maximum(0, d - HALF - 1.4)
    fall = .030 * np.minimum(out, 16) * (1 - PIT[:, None] * side)                   # verges drain away from the road
    return base - fall


def land():
    g = GRID
    X = g['x0'] + np.arange(g['nx']) * g['cell']
    Y = g['y0'] + np.arange(g['ny']) * g['cell']
    XX, YY = np.meshgrid(X, Y)
    fine = np.arange(N * 1)
    tree = cKDTree(C)
    dist, idx = tree.query(np.stack([XX.ravel(), YY.ravel()], 1))
    dist, idx = dist.reshape(XX.shape), idx.reshape(XX.shape)
    rel = np.stack([XX, YY], -1) - C[idx]
    lat = (rel * NR[idx]).sum(-1)
    side = (lat > 0).astype(int)
    d = np.abs(lat) + np.maximum(0, dist - np.abs(lat)) * .5
    wall = WALL[side, idx] + np.where(side == 1, PIT[idx] * 32, 0)
    sg = np.where(side == 1, 1, -1)
    made = Z[idx] - BANK[idx] * sg * np.minimum(d, HALF + 1.4) - .030 * np.minimum(np.maximum(0, d - HALF - 1.4), 16) * (1 - PIT[idx] * side)
    # hills: gentle inside the lap, a wooded bowl round it, high ridges on the skyline
    near = gaussian_filter(Z[idx], 16)
    roll = fbm(g['nx'], g['ny'], 62, 5, 3)
    r = np.sqrt((XX / 1.18) ** 2 + (YY + 40) ** 2)
    hills = near + roll * (3.5 + 11 * smooth(dist, 40, 330)) + 74 * smooth(dist, 120, 620) ** 1.15 + 30 * smooth(r, 620, 980)
    k = smooth(dist, wall + 7, wall + 62)
    H = made * (1 - k) + hills * k
    return XX, YY, gaussian_filter(H, .8) * smooth(dist, 26, 46) + H * (1 - smooth(dist, 26, 46)), dist, idx, side, wall


XX, YY, H, DIST, NEAR, SIDE, WALLG = land()


def at_land(x, y, A=None):
    A = H if A is None else A
    g = GRID
    fx, fy = (np.asarray(x) - g['x0']) / g['cell'], (np.asarray(y) - g['y0']) / g['cell']
    i, j = np.clip(fx.astype(int), 0, g['nx'] - 2), np.clip(fy.astype(int), 0, g['ny'] - 2)
    fx, fy = fx - i, fy - j
    return (A[j, i] * (1 - fx) + A[j, i + 1] * fx) * (1 - fy) + (A[j + 1, i] * (1 - fx) + A[j + 1, i + 1] * fx) * fy


STATIONS = 15


def strips():
    """The ground beside the road: rows of points from the road's edge outward, never crossing a neighbour's."""
    reach = np.zeros((2, N))
    tree = cKDTree(C)
    for side in (0, 1):
        sg = 1 if side else -1
        want = WALL[side] + 16 + PIT * 34 * side
        for i in range(N):
            m = want[i]
            r = curv[i] * sg
            if r > 1e-4:
                m = min(m, .86 / r)
            for t in np.arange(HALF + 4, m, 2.0):                # stop halfway to any other part of the lap
                p = C[i] + NR[i] * sg * t
                dd, j = tree.query(p)
                gap = min((j - i) % N, (i - j) % N) * DS
                if gap > 60 and dd < t + 1.0:
                    m = t - 1.5
                    break
            reach[side, i] = max(m, HALF + 6)
        reach[side] = np.minimum(reach[side], ring(reach[side], 4))
        q = reach[side].copy()
        for _ in range(3):
            q = np.minimum(q, np.minimum(np.roll(q, 1), np.roll(q, -1)) + .8)
        reach[side] = q
    k = (np.arange(STATIONS) / (STATIONS - 1)) ** 1.55
    zs = np.zeros((2, N, STATIONS))
    for side in (0, 1):
        sg = 1 if side else -1
        d = HALF + (reach[side][:, None] - HALF) * k[None]
        p = C[:, None] + NR[:, None] * (sg * d)[..., None]
        made = edge_heights(side, d)
        wild = at_land(p[..., 0], p[..., 1])
        wl = WALL[side][:, None] + PIT[:, None] * 34 * side
        w = smooth(d, wl - 1, wl + 8)
        zs[side] = made * (1 - w) + wild * w
        zs[side][:, -1] = np.where(reach[side] > WALL[side] + 6, wild[:, -1], zs[side][:, -1])
    return reach, zs


REACH, STRIPZ = strips()
BLOCK = []                                    # places kept clear of trees: (x, y, radius)


def spots():
    """Where the buildings and trackside furniture stand: name -> [(x, y, z, heading, extra)]"""
    out = {}

    def put(name, s, side, d, extra=0, clear=0, face=0):
        i = int(round((s % LAP) / DS)) % N
        sg = 1 if side else -1
        p = C[i] + NR[i] * sg * d
        h = math.atan2(T[i][1], T[i][0]) + (math.pi if side == 0 else 0) + face
        zz = float(edge_heights(side, np.full((N, 1), d))[i, 0]) if d < WALL[side, i] + 1 + PIT[i] * 34 * side else float(at_land(p[0], p[1]))
        out.setdefault(name, []).append([round(float(p[0]), 2), round(float(p[1]), 2), round(zz, 2), round(h, 4), extra])
        if clear:
            BLOCK.append((p[0], p[1], clear))
    for k in range(11):
        put('garage', -258 + k * 36, 1, HALF + 30, k, 36)
    for k in range(6):
        put('stand', -190 + k * 40, 0, HALF + 15.5, k, 28)
    put('gantry', 8, 0, 0)
    put('bridge', 168, 0, 0)
    put('bridge', LAP - 1160, 0, 0, 1)
    for b in BENDS:
        if b['radius'] > 150:
            continue
        s0 = b['a'] * DS
        o = 0 if b['side'] > 0 else 1
        for m in (200, 150, 100, 50):
            if (s0 - m) % LAP < LAP - 450 or m < 150:
                put('board', s0 - m, o, HALF + 2.6, m)
        ap = b['apex'] * DS
        put('marshal', s0 - 14, o, WALL[o, b['a']] + 3.0, 0, 6)
        if b['radius'] < 70:
            put('screen' if len(out.get('screen', [])) < 3 else 'tower', ap + 12, o, WALL[o, b['apex']] + 9, 0, 12)
    for s in (640, 1130, 1700, 2320, 2790):
        put('tower', s, int(rng.integers(2)), HALF + 15, 0, 8)
    for k in range(7):
        put('mast', -330 + k * 88, 0, HALF + 31, 0, 5)
    return out


SPOTS = spots()


def forest():
    """Scatter the trees: thick woods with clearings, thinner where the land climbs away."""
    area = lambda r: math.pi * r * r  # noqa: E731
    pts = []
    n = 90000
    x = rng.uniform(GRID['x0'] + 30, GRID['x0'] + (GRID['nx'] - 1) * GRID['cell'] - 30, n)
    y = rng.uniform(GRID['y0'] + 30, GRID['y0'] + (GRID['ny'] - 1) * GRID['cell'] - 30, n)
    glade = fbm(GRID['nx'], GRID['ny'], 34, 3, 21)
    d, w = at_land(x, y, DIST), at_land(x, y, WALLG)
    g = at_land(x, y, glade)
    back = d - w
    dens = np.where(back < 60, .95, np.where(back < 200, .62, .34)) * smooth(back, 5.5, 9)
    dens *= np.where(back < 45, smooth(g, -.75, -.25), smooth(g, -1.1, -.6))
    keep = rng.random(n) < dens
    x, y, g, back = x[keep], y[keep], g[keep], back[keep]
    # no two trunks closer than their crowns allow
    order = rng.permutation(len(x))
    cell, seen, chosen = 5.2, {}, []
    for i in order:
        gap = 3.6 if back[i] < 60 else 5.2 if back[i] < 200 else 7.0
        cx, cy = int(x[i] // cell), int(y[i] // cell)
        ok = True
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                for j in seen.get((cx + a, cy + b), ()):
                    if (x[i] - x[j]) ** 2 + (y[i] - y[j]) ** 2 < gap * gap:
                        ok = False
                        break
        if ok and all((x[i] - bx) ** 2 + (y[i] - by) ** 2 > br * br for bx, by, br in BLOCK):
            seen.setdefault((cx, cy), []).append(i)
            chosen.append(i)
    c = np.array(chosen)
    x, y, g, back = x[c], y[c], g[c], back[c]
    mixn = at_land(x, y, fbm(GRID['nx'], GRID['ny'], 44, 3, 33))
    u = rng.random(len(x))
    # kinds: 0 1 fir, 2 3 pine, 4 broadleaf, 5 small broadleaf, 6 scrub
    broad = smooth(mixn, .0, .9) * np.where(back < 40, .85, .45)
    kind = np.where(u < broad * .55, 4, np.where(u < broad, 5, np.where(rng.random(len(x)) < .55 + .3 * np.sign(mixn), rng.integers(0, 2, len(x)), rng.integers(2, 4, len(x)))))
    kind = np.where((back < 16) & (rng.random(len(x)) < .35), 6, kind)
    size = np.clip(rng.normal(1.0, .16, len(x)), .62, 1.42) * np.where(back < 14, .86, 1)
    z = at_land(x, y)
    return np.stack([x, y, z, kind, size, rng.random(len(x)), rng.random(len(x)) * math.tau, back], 1)


FOREST = forest()


def preview():
    k = 1.0
    im = Image.fromarray(np.uint8(np.clip((H - H.min()) / (H.max() - H.min()) * 150 + 30, 0, 255))[::-1]).convert('RGB').resize((2084, 1804))
    d = ImageDraw.Draw(im)
    f = lambda p: ((p[0] - GRID['x0']) * k, 1804 - (p[1] - GRID['y0']) * k)  # noqa: E731
    cols = ['#1f4a2a', '#22552f', '#2f5a34', '#37633a', '#a06a24', '#8a7a2c', '#5c6b30']
    for t in FOREST:
        q = f(t)
        r = 1.6 if t[3] != 4 else 3
        d.ellipse((q[0] - r, q[1] - r, q[0] + r, q[1] + r), fill=cols[int(t[3])])
    for side in (0, 1):
        sg = 1 if side else -1
        d.polygon([f(p) for p in np.vstack([C + NR * (sg * REACH[side])[:, None], (C + NR * sg * HALF)[::-1]])], fill='#66804a')
        for i in range(N):
            if GRAVEL[side, i] > .5:
                d.line([f(C[i] + NR[i] * sg * (HALF + TAR[side, i])), f(C[i] + NR[i] * sg * (WALL[side, i] - 1))], fill='#c9b48a', width=3)
        d.line([f(p) for p in C + NR * (sg * WALL[side])[:, None]], fill='#e8e8f0', width=1)
    d.line([f(p) for p in np.vstack([C, C[:1]])], fill='#1c1c20', width=13)
    for side in (0, 1):
        for i in range(N):
            if KERB[side, i] > .5:
                p = f(C[i] + NR[i] * (1 if side else -1) * (HALF + .6))
                d.ellipse((p[0] - 1.6, p[1] - 1.6, p[0] + 1.6, p[1] + 1.6), fill='#e03020')
    L = C + NR * LINE[:, None]
    for i in range(N):
        t = (SPEED[i] - 18) / 58
        d.line([f(L[i]), f(L[(i + 1) % N])], fill=(int(255 * (1 - t)), int(255 * min(1, t * 1.4)), 60), width=2)
    for name, ps in SPOTS.items():
        for p in ps:
            q = f(p)
            d.rectangle((q[0] - 3, q[1] - 3, q[0] + 3, q[1] + 3), fill='#40c0ff')
    for i in range(0, N, 250):
        d.text(f(C[i] + NR[i] * 12), f'{int(S[i])}m {SPEED[i] * 3.6:.0f}', fill='#ffffff')
    im.save(os.path.join(RAW, 'map.png'))


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(RAW, exist_ok=True)
    r = lambda a, n=3: np.round(np.asarray(a, float), n).tolist()  # noqa: E731
    track = dict(name='Skyline Ring', lap=round(LAP, 3), n=N, ds=DS, half=HALF, x=r(C[:, 0]), y=r(C[:, 1]), z=r(Z), bank=r(BANK, 4), curv=r(curv, 5),
                 kerb=[r(k, 2) for k in KERB], wall=[r(w, 2) for w in WALL], gravel=[r(g, 2) for g in GRAVEL], tar=[r(t, 2) for t in TAR], tyre=[r(t, 0) for t in TYRE], pit=r(PIT, 2),
                 line=r(LINE, 2), speed=r(SPEED, 1), reach=[r(q, 2) for q in REACH], bends=[dict(s=round(b['a'] * DS, 1), len=round(b['n'] * DS, 1), apex=round(b['apex'] * DS, 1), side=b['side'], radius=round(b['radius'], 1)) for b in BENDS],
                 corners=[dict(name=c[4], s=round(float(np.argmin(np.linalg.norm(C - np.array(c[:2]), axis=1)) * DS), 1)) for c in CORNERS if c[4]],
                 stations=STATIONS, grid=GRID, spots=SPOTS)
    json.dump(track, open(os.path.join(OUT, 'track.json'), 'w'), separators=(',', ':'))
    zmin, zstep = float(np.floor(H.min() - 2)), .005
    np.round((np.concatenate([H.ravel(), STRIPZ.ravel()]) - zmin) / zstep).astype('<u2').tofile(os.path.join(OUT, 'land.bin'))
    track_meta = dict(zmin=zmin, zstep=zstep)
    F = FOREST
    f32 = np.stack([F[:, 0], F[:, 1], F[:, 2], F[:, 3] + np.clip(F[:, 5], 0, .999), F[:, 4], F[:, 6]], 1).astype('<f4')
    f32.tofile(os.path.join(OUT, 'forest.bin'))
    track.update(track_meta)
    json.dump(track, open(os.path.join(OUT, 'track.json'), 'w'), separators=(',', ':'))
    np.savez(os.path.join(RAW, 'ring.npz'), C=C, Z=Z, NR=NR, T=T, BANK=BANK, WALL=WALL, KERB=KERB, GRAVEL=GRAVEL, TAR=TAR, REACH=REACH, STRIPZ=STRIPZ, H=H, FOREST=FOREST, LINE=LINE, SPEED=SPEED, curv=curv, PIT=PIT, TYRE=TYRE)
    preview()
    print(f'RING lap {LAP:.0f} m, {N} rows, ideal lap {LAPTIME:.1f} s, top {SPEED.max() * 3.6:.0f} km/h, slowest {SPEED.min() * 3.6:.0f}, grade {np.abs(np.gradient(Z) / DS).max() * 100:.1f}%, trees {len(FOREST)}, land {H.min():.0f}..{H.max():.0f} m')
    for b in BENDS:
        print('  bend at', round(b['a'] * DS), 'm len', round(b['n'] * DS), 'R', round(b['radius']), 'right' if b['side'] > 0 else 'left', f"{SPEED[b['apex']] * 3.6:.0f} km/h")
