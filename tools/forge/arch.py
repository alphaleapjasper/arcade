"""Models the temple's stone, bronze and timber pieces in code, ages them and bakes their masks.
Usage: blender -b -P tools/forge/arch.py -- <name>   (Blender axes: z up, metres; exported y up)
No textures: the realm's shaders map scanned stone, bronze and wood onto them from three sides, and
use the vertex colour (r occlusion, g edge wear, b random) for grime, bright edges and tint."""
import math
import os
import random
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Euler, Matrix, Vector, noise
import lib
from lib import arc_profile, box, fine_lathe, lathe, relief, torus

NAMES = ['slabs', 'blocks', 'column', 'steps', 'balustrade', 'lantern', 'plinth', 'brazier', 'gate', 'hall', 'roof', 'timber', 'bell', 'drum', 'urn', 'censer', 'mirror', 'spires']
TAU = math.pi * 2


def stone(objs, name, budget, voxel=0.03, **kw):
    o = lib.join(objs, name)
    lib.weather(o, voxel=voxel, **kw)
    lib.decimate(o, budget)
    return lib.smooth(o)


def crisp(objs, name, budget=None, angle=38):
    o = lib.join(objs, name)
    if budget:
        lib.decimate(o, budget)
    return lib.smooth(o, angle)


# ------------------------------------------------------------------ stone
def slabs():
    """Eight worn paving stones, tops at z = 0."""
    out = []
    for i in range(8):
        r = random.Random(i)
        w, d = [(1.18, 0.88), (0.88, 0.88), (1.48, 0.88), (1.18, 1.18), (0.88, 1.18), (1.78, 0.88), (1.18, 0.58), (0.88, 0.58)][i]
        o = box(w, d, 0.3, (0, 0, -0.3), bevel=0.03)
        o = stone([o], f'slab{i}', 420, voxel=0.028, rough=0.010, chip=0.09, scale=1.3 + r.random(), seed=i + 1)
        out.append(o)
    return out


def blocks():
    out = []
    for i in range(6):
        w, d, h = [(0.9, 0.5, 0.42), (0.7, 0.55, 0.42), (1.2, 0.5, 0.42), (0.6, 0.6, 0.5), (0.5, 0.4, 0.3), (1.5, 0.6, 0.5)][i]
        out.append(stone([box(w, d, h, bevel=0.03)], f'block{i}', 520, voxel=0.026, rough=0.016, chip=0.12, scale=2.0, seed=i + 11))
    return out


def column():
    """A banded column on a petalled base; whole, and snapped off."""
    def build(h):
        parts = [box(1.15, 1.15, 0.22, bevel=0.03),
                 lathe([(0, .2), (.52, .2), (.56, .26), (.56, .33), (.5, .42), (.42, .47), (.40, .5), (.44, .53), (.44, .57), (.385, .62), (.38, h * .5), (.355, h), (0, h)], 40)]
        for i in range(12):
            a = i / 12 * TAU
            p = box(.2, .1, .2, (0, 0, 0), bevel=.05)
            p.data.transform(Matrix.Translation((math.cos(a) * .50, math.sin(a) * .50, .22)) @ Matrix.Rotation(a + math.pi / 2, 4, 'Z') @ Matrix.Rotation(-.35, 4, 'X'))
            parts.append(p)
        parts += [torus(.385, .03, (0, 0, z)) for z in (1.0, 1.1) if z < h]
        return parts
    whole = build(5.0) + [lathe([(0, 4.9), (.36, 4.9), (.42, 4.98), (.42, 5.06), (.5, 5.2), (.5, 5.32), (0, 5.32)], 40)]
    a = stone(whole, 'column', 5200, voxel=0.034, rough=0.014, chip=0.09, seed=3)
    b = lib.join(build(2.7), 'columnBroken')
    lib.modify(b, 'REMESH', mode='VOXEL', voxel_size=0.034, adaptivity=0)
    # the break: push the top down to a rough slanted face
    p = lib.coords(b)
    for i, v in enumerate(p):
        cut = 2.25 + v[0] * .75 + noise.noise(Vector((v[0] * 4, v[1] * 4, 2.2))) * .28 + noise.noise(Vector((v[0] * 11, v[1] * 11, 5))) * .09
        if v[2] > cut:
            p[i][2] = cut
    b.data.vertices.foreach_set('co', p.ravel())
    b.data.update()
    b = stone([b], 'columnBroken', 3600, voxel=0.034, rough=0.014, chip=0.09, seed=4)
    return [a, b]


def steps():
    out = []
    for i in range(3):
        out.append(stone([box(2.4, .46, .2, bevel=.03)], f'step{i}', 620, voxel=.03, rough=.010, chip=.11, scale=1.7, seed=20 + i))
    return out


def balustrade():
    """A post with a flame-bud finial, and a rail panel with a pierced wave."""
    post = stone([box(.26, .26, 1.05, bevel=.025), box(.32, .32, .09, (0, 0, .98), bevel=.02),
                  lathe(arc_profile([(0, 1.05), (.08, 1.05), (.075, 1.1), (.13, 1.2), (.125, 1.3), (.06, 1.42), (0, 1.5)]), 20)], 'post', 1500, voxel=.018, rough=.007, chip=.05, seed=31)
    parts = [box(1.7, .16, .14, (0, 0, .80), bevel=.03), box(1.7, .14, .12, (0, 0, .06), bevel=.02)]
    for i in range(5):
        x = -.68 + i * .34
        parts.append(box(.09, .1, .66, (x, 0, .16), bevel=.02))
    for i in range(4):
        x = -.51 + i * .34
        parts.append(torus(.1, .035, (x, 0, .48), 24, 8, Matrix.Rotation(math.pi / 2, 3, 'X')))
    rail = stone(parts, 'rail', 2600, voxel=.02, rough=.007, chip=.05, seed=33)
    return [post, rail]


def curved_roof(w, d, rise, lift, at_z, thick=.1, n=22):
    """A small four-sided roof whose corners sweep up."""
    verts, faces = [], []
    for side in (0, 1):
        for i in range(n + 1):
            for j in range(n + 1):
                x, y = i / n * 2 - 1, j / n * 2 - 1
                m = max(abs(x), abs(y))
                corner = (abs(x) * abs(y)) ** 2
                z = rise * (1 - m) ** 1.6 + lift * corner * m ** 3
                verts.append((x * w / 2, y * d / 2, at_z + z - side * thick * (.6 + .4 * m)))
    k = n + 1
    for s in (0, 1):
        for i in range(n):
            for j in range(n):
                a = s * k * k + i * k + j
                f = (a, a + k, a + k + 1, a + 1)
                faces.append(f if s == 0 else f[::-1])
    rim = [i * k for i in range(n + 1)] + [n * k + j for j in range(1, n + 1)] + [i * k + n for i in range(n - 1, -1, -1)] + [j for j in range(n - 1, 0, -1)]
    for a, b in zip(rim, rim[1:] + rim[:1]):
        faces.append((a, b, b + k * k, a + k * k))
    o = lib.new_mesh('roof', verts, faces)
    lib.fix_normals(o)
    return o


def lantern():
    """A stone lantern with an open fire box."""
    parts = [lathe([(0, 0), (.42, 0), (.42, .12), (.36, .2), (.2, .26), (.15, .32), (.14, .7), (.17, .74), (.14, .78), (.14, 1.12), (.2, 1.2), (.36, 1.3), (.38, 1.4), (0, 1.4)], 8, phase=math.pi / 8)]
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        parts.append(box(.1, .1, .42, (math.cos(a) * .29, math.sin(a) * .29, 1.38), rot=a, bevel=.015))
    parts += [box(.56, .56, .06, (0, 0, 1.78), bevel=.015), curved_roof(1.06, 1.06, .36, .16, 1.84, .1),
              lathe(arc_profile([(0, 2.12), (.09, 2.14), (.07, 2.2), (.12, 2.28), (.1, 2.38), (0, 2.5)]), 16)]
    return [stone(parts, 'lantern', 3600, voxel=.02, rough=.008, chip=.05, seed=41)]


def plinth():
    """Where a guardian stands: an eight-sided stepped base with a sunken fire channel."""
    parts = [lathe([(0, 0), (1.25, 0), (1.25, .16), (1.12, .2), (1.02, .2), (1.02, .46), (.96, .52), (.84, .52), (.84, .44), (.72, .44), (.72, .56), (0, .56)], 8, phase=math.pi / 8)]
    for i in range(8):
        a = i / 8 * TAU
        parts.append(box(.3, .06, .16, (math.cos(a) * .965, math.sin(a) * .965, .25), rot=a + math.pi / 2, bevel=.02))
    return [stone(parts, 'plinth', 3400, voxel=.026, rough=.009, chip=.07, seed=51)]


# ------------------------------------------------------------------ bronze
def beast_leg(a, r, h, s=1):
    """A cast leg that bulges at the shoulder and ends in a paw."""
    prof = [(.05, 0), (.17, .0), (.19, .07), (.12, .16), (.09, .3), (.1, .5), (.17, .72), (.22, .9), (.12, 1.0), (0, 1.02)]
    o = lathe(arc_profile([(x * s, z * h) for x, z in prof], 4), 14)
    o.data.transform(Matrix.Translation((math.cos(a) * r, math.sin(a) * r, 0)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(.12, 4, 'Y'))
    return o


def studs(n, r, z, s=.03):
    out = []
    for i in range(n):
        a = i / n * TAU
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=s, location=(math.cos(a) * r, math.sin(a) * r, z))
        o = bpy.context.object
        lib.activate(o)
        bpy.ops.object.transform_apply()
        out.append(o)
    return out


def brazier():
    """The great lamp: a three-legged bronze fire bowl on a stepped altar."""
    altar = stone([lathe([(0, 0), (3.1, 0), (3.1, .24), (2.98, .3), (2.5, .3), (2.5, .58), (2.4, .64), (1.95, .64), (1.95, .96), (1.86, 1.02), (0, 1.02)], 8, phase=math.pi / 8)]
                  + [box(.62, .1, .2, (math.cos(i / 8 * TAU) * 2.31, math.sin(i / 8 * TAU) * 2.31, .36), rot=i / 8 * TAU + math.pi / 2, bevel=.03) for i in range(8)], 'altar', 7000, voxel=.042, rough=.014, chip=.09, seed=61)
    bowl = fine_lathe(arc_profile([(0, 2.0), (.5, 2.02), (1.0, 2.22), (1.32, 2.7), (1.36, 3.1), (1.24, 3.4), (1.24, 3.4), (1.44, 3.46), (1.46, 3.58), (1.4, 3.62), (1.24, 3.58), (1.1, 3.3), (1.0, 2.9), (0, 2.7)], 5), 220, .03)
    relief(bowl, .035, z0=2.62, z1=3.28)
    parts = [bowl] + [beast_leg(math.pi / 2 + i * TAU / 3, 1.0, 1.75, 1.3) for i in range(3)]
    for o in parts[1:]:
        o.data.transform(Matrix.Translation((0, 0, 1.0)))
    for s in (-1, 1):
        h = torus(.34, .07, (s * 1.62, 0, 3.62), 32, 10, Matrix.Rotation(math.pi / 2, 3, 'X'))
        parts.append(h)
    parts += studs(24, 1.45, 3.52, .035)
    b = crisp(parts, 'bowl', 24000)
    return [altar, b]


def bell():
    """Pulse guardian: a ribbed bronze bell hung in a timber and stone frame."""
    prof = arc_profile([(0, 2.62), (.18, 2.62), (.36, 2.54), (.44, 2.36), (.48, 1.9), (.52, 1.5), (.6, 1.28), (.6, 1.28), (.62, 1.22), (.56, 1.22), (.48, 1.4), (.42, 2.2), (0, 2.45)], 5)
    b = fine_lathe(prof, 200, .02)
    relief(b, .022, z0=1.78, z1=2.3)
    parts = [b, torus(.5, .018, (0, 0, 1.7)), torus(.545, .02, (0, 0, 1.46)), torus(.455, .016, (0, 0, 2.34)), torus(.11, .032, (0, 0, 2.7), 24, 8, Matrix.Rotation(math.pi / 2, 3, 'X'))] + studs(20, .5, 1.6, .02)
    metal = crisp(parts, 'metal', 15000)
    frame = []
    for s in (-1, 1):
        frame += [box(.15, .2, 2.75, (s * .82, 0, .1), tilt=(0, -s * .05), bevel=.02), box(.24, .62, .18, (s * .85, 0, 0), bevel=.03)]
    frame += [box(2.15, .2, .2, (0, 0, 2.78), bevel=.03), box(1.6, .1, .12, (0, 0, .5), bevel=.02)]
    return [metal, crisp(frame, 'timber', None)]


def drum():
    """Arc guardian: a war drum slung in bronze horns."""
    rx = Matrix.Rotation(math.pi / 2, 4, 'X')
    shell = lathe(arc_profile([(0, -.5), (.6, -.5), (.6, -.5), (.72, -.25), (.76, 0), (.72, .25), (.6, .5), (.6, .5), (0, .5)], 5), 64)
    shell.data.transform(Matrix.Translation((0, 0, 1.5)) @ rx)
    metal = []
    for y in (-.44, .44):
        metal.append(torus(.64, .045, (0, y, 1.5), 64, 10, Matrix.Rotation(math.pi / 2, 3, 'X')))
        for i in range(24):
            a = i / 24 * TAU
            bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=.026, location=(math.cos(a) * .66, y * .9, 1.5 + math.sin(a) * .66))
            lib.activate(bpy.context.object)
            bpy.ops.object.transform_apply()
            metal.append(bpy.context.object)
    for s in (-1, 1):       # horns that rise from the base and hook over the drum
        pts = [Vector((s * (.55 + .42 * math.sin(t * 2.4)), 0, .05 + t * 2.75)) for t in [k / 22 for k in range(23)]]
        verts, faces = [], []
        for k, p in enumerate(pts):
            r = .16 * (1 - k / 22) ** .7 + .012
            verts += [(p.x + math.cos(q / 10 * TAU) * r, math.sin(q / 10 * TAU) * r * 1.3, p.z) for q in range(10)]
        for k in range(22):
            faces += [(k * 10 + q, k * 10 + (q + 1) % 10, (k + 1) * 10 + (q + 1) % 10, (k + 1) * 10 + q) for q in range(10)]
        h = lib.new_mesh('horn', verts, faces)
        lib.fix_normals(h)
        metal.append(h)
    metal.append(lathe([(0, 0), (.8, 0), (.8, .12), (.7, .2), (0, .2)], 8, phase=math.pi / 8))
    return [crisp(metal, 'metal', 9000), crisp([shell], 'hide', 3000)]


def urn():
    """Frost guardian: a cracked stone urn with ice pushing out of it."""
    body = stone([lathe(arc_profile([(0, 0), (.4, 0), (.42, .08), (.3, .2), (.42, .5), (.7, .95), (.74, 1.3), (.58, 1.62), (.44, 1.72), (.5, 1.82), (.52, 1.88), (.42, 1.88), (.36, 1.7), (0, 1.5)], 4), 48),
                  torus(.735, .035, (0, 0, 1.22)), torus(.6, .03, (0, 0, .8))], 'stone', 4600, voxel=.026, rough=.01, chip=.06, seed=71)
    ice = []
    r = random.Random(5)
    for i in range(15):
        h, w = r.uniform(.5, 1.35) * (1 if i else 1.4), r.uniform(.07, .15)
        o = lathe([(0, 0), (w, .02), (w * .86, h * .72), (0, h)], 6, phase=r.random())
        a, t = r.random() * TAU, (0 if i == 0 else r.uniform(.2, .85))
        o.data.transform(Matrix.Translation((math.cos(a) * .22 * (i > 0), math.sin(a) * .22 * (i > 0), 1.5)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(t, 4, 'Y'))
        ice.append(o)
    return [body, crisp(ice, 'ice', None, 20)]


def censer():
    """Mortar guardian: a squat bronze beast-mouth that spits fire pots."""
    body = fine_lathe(arc_profile([(0, .35), (.55, .4), (.86, .7), (.9, 1.05), (.72, 1.4), (.55, 1.62), (.55, 1.62), (.7, 1.72), (.72, 1.86), (.62, 1.9), (.46, 1.8), (.42, 1.4), (0, 1.1)], 5), 200, .025)
    relief(body, .03, z0=.72, z1=1.22, freq=7)
    parts = [body] + [beast_leg(math.pi / 4 + i * math.pi / 2, .66, .72, 1.05) for i in range(4)] + studs(18, .71, 1.8, .03)
    for i in range(6):      # flame-shaped flanges round the mouth
        a = i / 6 * TAU
        o = box(.05, .26, .42, (0, 0, 0), bevel=.02)
        o.data.transform(Matrix.Translation((math.cos(a) * .72, math.sin(a) * .72, 1.62)) @ Matrix.Rotation(a + math.pi / 2, 4, 'Z') @ Matrix.Rotation(-.35, 4, 'X'))
        parts.append(o)
    return [crisp(parts, 'metal', 16000)]


def mirror():
    """Lance guardian: a tall bronze sun mirror held by a forked stand."""
    rx = Matrix.Rotation(math.pi / 2, 4, 'X')
    disc = fine_lathe([(0, .05), (.62, .02), (.64, .07), (.8, .07), (.84, .03), (.84, -.05), (.7, -.07), (0, -.07)], 160, .03)
    disc.data.transform(Matrix.Translation((0, 0, 2.1)) @ rx.inverted())
    parts = [disc]
    for i in range(16):
        a = i / 16 * TAU
        o = lathe([(0, 0), (.055, 0), (.035, .16), (0, .34 if i % 2 else .22)], 8)
        o.data.transform(Matrix.Translation((math.sin(a) * .83, 0, 2.1 + math.cos(a) * .83)) @ Matrix.Rotation(a, 4, 'Y'))
        parts.append(o)
    parts += [lathe(arc_profile([(0, 0), (.6, 0), (.6, .1), (.34, .2), (.12, .34), (.09, .7), (.16, .84), (.08, .95), (.08, 1.12), (0, 1.14)], 4), 40)]
    parts.append(torus(.95, .05, (0, 0, 2.1), 64, 10, Matrix.Rotation(math.pi / 2, 3, 'X')))
    return [crisp(parts, 'metal', 13000)]


# ------------------------------------------------------------------ timber and roofs
def tiles_on(surface, w, d, pitch=.2, tile=.34):
    """Rows of barrel tiles following a roof surface z = surface(x, y); y runs down the slope."""
    out = []
    nx, ny = int(w / pitch), int(d / tile)
    verts, faces = [], []
    r = random.Random(9)
    for i in range(nx):
        x = (i + .5) / nx * w - w / 2
        for j in range(ny):
            if r.random() < .035:
                continue            # a tile has slid off
            y0, y1 = j / ny * d, (j + 1.12) / ny * d
            z0, z1 = surface(x, y0), surface(x, min(y1, d))
            if z0 is None or z1 is None:
                continue
            k = len(verts)
            jx, jz = r.uniform(-.008, .008), r.uniform(0, .012)
            for y, z, rad in ((y0, z0, .07), (y1, z1, .082)):
                verts += [(x + jx + math.cos(q / 5 * math.pi) * rad, y, z + jz + math.sin(q / 5 * math.pi) * rad) for q in range(6)]
            faces += [(k + q, k + q + 1, k + 7 + q, k + 6 + q) for q in range(5)] + [tuple(k + 6 + q for q in range(6))]
    o = lib.new_mesh('tiles', verts, faces)
    return o


def roof():
    """One bay of a temple roof: a sagging tiled slope with rafters and a ridge."""
    w, d = 4.0, 4.6
    def surf(x, y):
        t = y / d
        return 2.3 * (1 - t) ** 1.45 - .06 * math.sin(x * .8 + 1) * t
    n, verts, faces = 24, [], []
    for i in range(n + 1):
        for j in range(n + 1):
            x, y = i / n * w - w / 2, j / n * d
            verts.append((x, y, surf(x, y) - .02))
    for i in range(n):
        for j in range(n):
            a = i * (n + 1) + j
            faces.append((a, a + n + 1, a + n + 2, a + 1))
    deck = lib.new_mesh('deck', verts, faces)
    lib.modify(deck, 'SOLIDIFY', thickness=.06, offset=-1)
    tiles = crisp([tiles_on(surf, w, d)], 'tiles', None, 60)
    raft = [deck]
    for i in range(9):
        x = -w / 2 + (i + .5) * w / 9
        for j in range(8):
            y0, y1 = j / 8 * (d + .25), (j + 1.02) / 8 * (d + .25)
            z0, z1 = surf(x, min(y0, d)) - .17, surf(x, min(y1, d)) - .17
            o = box(.1, math.dist((y0, z0), (y1, z1)), .11, bevel=.01)
            o.data.transform(Matrix.Translation((x, (y0 + y1) / 2, (z0 + z1) / 2 - .05)) @ Matrix.Rotation(math.atan2(z1 - z0, y1 - y0), 4, 'X'))
            raft.append(o)
    wood = crisp(raft, 'wood', None)
    ridge = stone([box(w, .3, .42, (0, 0, 2.24), bevel=.04), ridge_cap(w)], 'ridge', 900, voxel=.04, rough=.012, chip=.06, seed=81)
    return [tiles, wood, ridge]


def ridge_cap(w):
    o = lathe([(0, -w / 2), (.13, -w / 2), (.13, w / 2), (0, w / 2)], 14)
    o.data.transform(Matrix.Translation((0, 0, 2.7)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'))
    return o


def bracket(x, z, s=1.0):
    """A stepped timber bracket set, as under old eaves."""
    out = [box(.34 * s, .34 * s, .16 * s, (x, 0, z), bevel=.02)]
    for k in range(3):
        L = (.8 + k * .42) * s
        y = z + (.16 + k * .26) * s
        out += [box(L, .13 * s, .14 * s, (x, 0, y), bevel=.03), box(.13 * s, L, .14 * s, (x, 0, y), bevel=.03)]
        for q in (-1, 1):
            out += [box(.18 * s, .18 * s, .12 * s, (x + q * (L / 2 - .09 * s), 0, y + .14 * s), bevel=.02), box(.18 * s, .18 * s, .12 * s, (x, q * (L / 2 - .09 * s), y + .14 * s), bevel=.02)]
    return out


def timber():
    """Fallen and standing beams, and one bracket set."""
    out = []
    for i, (L, w) in enumerate([(4.2, .3), (3.0, .26), (2.0, .22)]):
        o = box(L, w, w, bevel=.03)
        out.append(stone([o], f'beam{i}', 700, voxel=.03, rough=.012, chip=.10, scale=2.4, seed=90 + i))
    return out + [crisp(bracket(0, 0), 'bracket', None)]


def hall():
    """The temple front: a deep stone base, six timber columns, beams and bracket sets. 15 m wide."""
    base = stone([box(17, 9, 1.5, (0, 0, 0), bevel=.05), box(17.5, 9.5, .22, (0, 0, 1.36), bevel=.05), box(17.4, 9.4, .25, bevel=.05)], 'base', 9000, voxel=.09, rough=.03, chip=.16, seed=95)
    wood, x = [], [-7, -4.4, -1.8, 1.8, 4.4, 7]
    for px in x:
        wood.append(lathe([(0, 1.5), (.27, 1.5), (.3, 2.2), (.29, 4.6), (.25, 6.3), (0, 6.3)], 24, at=(px, -3.4, 0)))
        wood.append(lathe([(0, 1.5), (.27, 1.5), (.27, 6.3), (0, 6.3)], 16, at=(px, .6, 0)))
        for o in bracket(px, 6.7, 1.05):
            o.data.transform(Matrix.Translation((0, -3.4, 0)))
            wood.append(o)
    wood += [box(15, .24, .42, (0, -3.4, 5.55), bevel=.04), box(15.4, .3, .4, (0, -3.4, 6.3), bevel=.04), box(15, .2, .5, (0, .6, 6.0), bevel=.03)]
    for k in range(5):       # back wall and lattice doors, broken in the middle bay
        a, b = x[k], x[k + 1]
        if k == 2:
            continue
        wood.append(box(b - a - .5, .1, .12, ((a + b) / 2, .6, 4.9), bevel=.01))
        for i in range(7):
            wood.append(box(.05, .06, 3.4, (a + .3 + (b - a - .6) * i / 6, .6, 1.5), bevel=.005))
        for z in (2.2, 2.9, 3.6, 4.3):
            wood.append(box(b - a - .5, .06, .05, ((a + b) / 2, .6, z), bevel=.005))
    return [base, crisp(wood, 'wood', None)]


def gate():
    """The gate the Hush comes through: two great pillars, crossbeams and a broken crown."""
    st = []
    for s in (-1, 1):
        st += [box(1.3, 1.3, .7, (s * 3.2, 0, 0), bevel=.05), box(1.12, 1.12, .2, (s * 3.2, 0, .7), bevel=.04), box(.72, .72, 6.4, (s * 3.2, 0, .8), bevel=.05)]
        for z in (2.4, 4.9):
            st.append(box(.84, .84, .16, (s * 3.2, 0, z), bevel=.03))
    st += [box(8.6, .56, .62, (0, 0, 5.5), bevel=.05), box(7.2, .46, .44, (0, 0, 4.4), bevel=.04), box(1.5, .3, .75, (0, 0, 4.8), bevel=.04)]
    body = stone(st, 'stone', 12000, voxel=.05, rough=.02, chip=.12, seed=97)
    crown = curved_roof(9.8, 2.2, .75, .7, 6.95, .22, 34)
    p = lib.coords(crown)
    for i, v in enumerate(p):       # one end has fallen
        t = max(0.0, (v[0] - 2.6) / 2.3)
        p[i][2] -= t * t * (.9 + .5 * noise.noise(Vector(v) * 1.7))
    crown.data.vertices.foreach_set('co', p.ravel())
    return [body, stone([crown, box(8.2, .4, .4, (0, 0, 7.5), bevel=.05)], 'crown', 4200, voxel=.05, rough=.02, chip=.14, seed=98)]


def spires():
    """Three weathered rock pillars for the distance, about 10 m tall (scaled up in the game)."""
    out = []
    for i in range(3):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=110, radius=1)
        o = bpy.context.object
        off = Vector((i * 13.7, i * 5.1, 3.3))
        p = lib.coords(o)
        for k, v in enumerate(p):
            h = (v[2] + 1) / 2                                    # 0 at the foot, 1 at the crown
            a = math.atan2(v[1], v[0])
            r = (1.25 - .28 * h) * min(1, (1 - h) * 9) ** .5 * (1 + .22 * math.sin(a * 2 + i))
            d = Vector((math.cos(a), math.sin(a), h * 5.2))
            crack = abs(noise.noise(Vector((d.x * 2.6, d.y * 2.6, h * 1.1)) + off))          # tall clefts
            shelf = noise.noise(Vector((d.x * .7, d.y * .7, h * 15)) + off)                  # ledges
            lump = noise.noise(d * 1.1 + off) * .5 + noise.noise(d * 2.9 + off) * .22 + noise.noise(d * 7 + off) * .09
            r *= 1 + lump * .8 - max(0, .10 - crack) * 2.2 + shelf * .16 + max(0, noise.noise(d * 4.3 + off)) * .22
            p[k] = (math.cos(a) * r * 2, math.sin(a) * r * 1.7, h * 10 + (noise.noise(Vector((d.x * r, d.y * r, 9)) * .9 + off) * 2.6 + noise.noise(Vector((d.x * r, d.y * r, 9)) * 2.6 + off) * .8) * h * h)
        o.data.vertices.foreach_set('co', p.ravel())
        o.data.update()
        o.name = o.data.name = f'spire{i}'
        lib.decimate(o, 5200)
        out.append(lib.smooth(o, 60))
    return out


name = sys.argv[sys.argv.index('--') + 1]
lib.reset()
made = globals()[name]()
lib.bake_masks(made, samples=20, distance=2.0 if name in ('hall', 'gate', 'brazier', 'spires') else .8, ground=name not in ('slabs', 'roof', 'spires'))
lib.export(made, name)
