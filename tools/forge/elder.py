"""The old trees of Glowguard's groves: trunks wider than a door, roots like walls, broken limbs. Three standing, one fallen,
one hollow stump. Built from noise and lofts; the bark itself comes from a scan in the game's shader.
Run: node tools/forge/build.mjs elder"""
import math
import os
import sys
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402
from lib import TAU, modify, new_mesh, smooth  # noqa: E402

NAMES = ['elder']


def fold(a, k, seed):
    """Buttresses: rounded ridges round the trunk, uneven."""
    s = 0
    for i in range(k):
        c = TAU * (i + .35 * noise.noise(Vector((i * 3.1, seed, 0)))) / k
        d = (a - c + math.pi) % TAU - math.pi
        s = max(s, math.exp(-(d / (.30 + .10 * noise.noise(Vector((i * 1.7, seed, 4))))) ** 2) * (.75 + .5 * abs(noise.noise(Vector((i, seed * 2, 9))))))
    return s


def trunk(r0, h, seed, ridges=7, lean=(0, 0), top=.62):
    """A standing trunk of base radius r0 that swells into buttresses at the foot."""
    n, rows, v = 72, 64, []
    for i in range(rows + 1):
        t = i / rows
        z = h * t ** 1.35
        r = r0 * (top + (1 - top) * math.exp(-z / (h * .30)))
        flare = 1.45 * math.exp(-z / 1.05)
        cx = lean[0] * z / h + .22 * noise.noise(Vector((z * .16, seed, 1)))
        cy = lean[1] * z / h + .22 * noise.noise(Vector((z * .16, seed, 7)))
        for j in range(n):
            a = TAU * j / n + z * .035
            f = fold(a - z * .035, ridges, seed)
            q = Vector((math.cos(a) * 1.1, math.sin(a) * 1.1, z * .10 + seed * 5))
            rr = r * (1 + .13 * noise.noise(q * 1.3) + .10 * (f - .4) * math.exp(-z / 6)) + flare * r0 * (.18 + .95 * f)
            v.append((cx + rr * math.cos(a), cy + rr * math.sin(a), z - .25))
    f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(rows) for j in range(n)]
    f += [tuple(rows * n + j for j in range(n)), tuple(range(n))[::-1]]
    return new_mesh('trunk', v, f)


def limb(points, radii, seed=0, n=12):
    """A tapering, knotted branch or root along a path."""
    P, out = [Vector(p) for p in points], []
    C = []
    for i in range(len(P) - 1):                               # soften the path
        for k in range(5):
            t = k / 5
            a, b, c, d = P[max(0, i - 1)], P[i], P[i + 1], P[min(len(P) - 1, i + 2)]
            C.append((.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3), radii[i] + (radii[i + 1] - radii[i]) * t))
    C.append((P[-1], radii[-1]))
    for i, (p, r) in enumerate(C):
        d = (C[min(i + 1, len(C) - 1)][0] - C[max(0, i - 1)][0]).normalized()
        s = d.cross(Vector((0, 0, 1)))
        s = s.normalized() if s.length > .1 else Vector((1, 0, 0))
        u = s.cross(d)
        for j in range(n):
            a = TAU * j / n
            k = r * (1 + .28 * noise.noise(Vector((p.x * 1.1 + math.cos(a), p.y * 1.1 + math.sin(a), p.z * 1.1 + seed))))
            out.append(p + s * math.cos(a) * k + u * math.sin(a) * k)
    m = len(C)
    f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(m - 1) for j in range(n)]
    f += [tuple(range(n))[::-1], tuple((m - 1) * n + j for j in range(n))]
    return new_mesh('limb', out, f)


def roots(r0, seed, k=7):
    """Roots that run out over the ground and dive."""
    out, rng = [], np.random.default_rng(seed)
    for i in range(k):
        a = TAU * (i + rng.uniform(-.25, .25)) / k
        p, d, pts, rad = Vector((math.cos(a), math.sin(a), 0)) * r0 * 1.2, a, [], []
        L = rng.uniform(2.2, 4.6)
        w = r0 * rng.uniform(.20, .34)
        pts.append((p.x * .7, p.y * .7, .55))
        rad.append(w * 1.25)
        for s in range(5):
            d += rng.uniform(-.42, .42)
            p = p + Vector((math.cos(d), math.sin(d), 0)) * L / 5
            pts.append((p.x, p.y, max(-.5, .20 - s * .085 + rng.uniform(-.05, .12))))
            rad.append(w * (1 - s * .17))
        pts.append((p.x + math.cos(d) * .8, p.y + math.sin(d) * .8, -.55))
        rad.append(w * .12)
        out.append(limb(pts, rad, seed + i))
    return out


def finish(parts, name, voxel, budget, rough=.035):
    o = lib.join(parts, name)
    modify(o, 'REMESH', mode='VOXEL', voxel_size=voxel, adaptivity=0)
    modify(o, 'SMOOTH', iterations=3, factor=.5)
    p, nr = lib.coords(o), lib.normals(o)
    d = np.empty(len(p), np.float32)
    for i, v in enumerate(p):                                  # plates of bark run up the trunk
        q = Vector((v[0] * 3.2, v[1] * 3.2, v[2] * .75))
        d[i] = (abs(noise.noise(q)) * -1.6 + .5 * noise.noise(q * 2.3)) * rough
    o.data.vertices.foreach_set('co', (p + nr * d[:, None]).ravel())
    o.data.update()
    lib.decimate(o, budget)
    return smooth(o, 180)


def elder():
    objs = []
    for i, (r, h, k, lean) in enumerate(((.92, 15, 7, (.5, .2)), (.70, 14, 6, (-.4, .5)), (1.22, 16, 9, (.2, -.6)))):
        parts = [trunk(r, h, i + 1, k, lean)] + roots(r, i + 3, k)
        rng = np.random.default_rng(i + 20)
        for b in range(4 + i):                                  # boughs, some snapped short
            z, a = rng.uniform(6.5, h - 1), rng.uniform(0, TAU)
            L, up = rng.uniform(1.4, 5.0), rng.uniform(.05, .5)
            c, s = math.cos(a), math.sin(a)
            j = lambda k_: rng.uniform(-.25, .25) * k_  # noqa: E731
            parts.append(limb([(c * r * .3, s * r * .3, z), (c * (r + L * .3), s * (r + L * .3), z + L * up * .4), (c * (r + L * .65) + j(1), s * (r + L * .65) + j(1), z + L * up * .5 + j(1)), (c * (r + L) + j(2), s * (r + L) + j(2), z + L * up)], [r * .30, r * .24, r * .16, r * .05], b))
        objs.append(finish(parts, f'elder{i}', .075, 15000))
    lying = trunk(.62, 9, 9, 5, (.3, .2), .72)
    lying.data.transform(Matrix.Translation((0, 0, .55)) @ Matrix.Rotation(math.radians(84), 4, 'X'))
    objs.append(finish([lying], 'fallen', .06, 6000))
    st = finish([trunk(1.05, 1.5, 12, 8, (0, 0), .9)] + roots(1.05, 15, 8), 'stump', .055, 8000)
    p = lib.coords(st)
    c = np.hypot(p[:, 0], p[:, 1]) < .62                        # rotted out in the middle
    p[c, 2] = np.minimum(p[c, 2], .35 + p[c, 2] * .12)
    p[:, 2] += np.where(p[:, 2] > 1.0, .22 * np.sin(p[:, 0] * 7) + .18 * np.sin(p[:, 1] * 9 + 1), 0)
    st.data.vertices.foreach_set('co', p.ravel())
    st.data.update()
    objs.append(st)
    return objs


if __name__ == '__main__':
    lib.reset()
    objs = elder()
    lib.bake_masks(objs, samples=32, distance=1.6, ground=True)
    lib.export(objs, 'elder')
