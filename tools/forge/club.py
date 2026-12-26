"""Pulse's drum pads at the hit line, and the broken rings. The rest of its stage is arena.py and crowd.py.
Usage: blender -b -P tools/forge/club.py -- <name>. Metres; fronts face -y (export as +z)."""
import math
import os
import random
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector
import lib
from lib import TAU, arc_profile, box, lathe, torus

NAMES = ['pad', 'static']


def put(o, at=(0, 0, 0), yaw=0.0, tilt=0.0, roll=0.0):
    o.data.transform(Matrix.Translation(at) @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Rotation(tilt, 4, 'X') @ Matrix.Rotation(roll, 4, 'Y'))
    return o


def uv(o, f):
    layer = o.data.uv_layers.new(name='UVMap').data if not o.data.uv_layers else o.data.uv_layers[0].data
    for p in o.data.polygons:
        for li in p.loop_indices:
            layer[li].uv = f(o.data.vertices[o.data.loops[li].vertex_index].co, p.normal)


def parts():
    return {k: [] for k in ('cab', 'trim', 'rubber', 'cone', 'neon', 'neonb', 'led', 'grille')}


def finish(out, angle=36):
    return [lib.smooth(lib.join(v, k), angle) for k, v in out.items() if v]


def pad():
    """The drum you play: a machined ring set in the road, a rubber roll, and a cone that kicks. 1.5 m lane."""
    up = lambda pr, n=64: lathe(pr, n)
    ring = up(arc_profile([(.50, -.04), (.50, .035), (.525, .055), (.63, .055), (.665, .03), (.67, -.04)], 3))
    bolts = [lathe([(0, .05), (.013, .05), (.013, .064), (0, .067)], 8, at=(math.cos(a) * .596, math.sin(a) * .596, 0)) for a in np.linspace(0, TAU, 17)[:-1]]
    rubber = up([(.41, .005)] + [(.455 + .042 * math.cos(a), .012 + .032 * math.sin(a)) for a in np.linspace(math.pi, 0, 8)] + [(.502, .0)])
    cone = up([(.415, .008), (.36, -.012), (.30, -.028), (.24, -.046), (.17, -.064), (.165, -.045), (.12, -.026), (.06, -.016), (0, -.013)])
    glow = torus(.512, .010, (0, 0, .052), 72, 8)
    return [lib.smooth(lib.join([ring] + bolts, 'trim'), 35), rename(lib.smooth(rubber, 60), 'rubber'), rename(lib.smooth(cone, 40), 'cone'), rename(lib.smooth(glow, 60), 'neon')]


def rename(o, n):
    o.name = o.data.name = n
    return o


def static():
    """A dead ring: seven burnt shards that no longer meet, with the last of the light along the breaks."""
    r, shard, hot = random.Random(3), [], []
    cuts = [0]
    while cuts[-1] < TAU - .7:
        cuts.append(cuts[-1] + r.uniform(.62, 1.05))
    cuts[-1] = TAU
    for a0, a1 in zip(cuts, cuts[1:]):
        V, F, n, m = [], [], 9, 9
        off, tilt = Vector((r.uniform(-.05, .05), r.uniform(-.05, .05), r.uniform(-.03, .07))), r.uniform(-.22, .22)
        for i in range(n):
            a = a0 + .05 + (a1 - a0 - .1) * i / (n - 1)
            for j in range(m):
                b = j / m * TAU
                rr = .145 * (1 + .16 * math.sin(a * 13 + b * 3) + .10 * math.sin(a * 29 - b * 5))
                V.append(((.47 + rr * math.cos(b)) * math.cos(a), (.47 + rr * math.cos(b)) * math.sin(a), rr * math.sin(b) + math.sin((a - (a0 + a1) / 2)) * tilt))
        F += [(i * m + j, (i + 1) * m + j, (i + 1) * m + (j + 1) % m, i * m + (j + 1) % m) for i in range(n - 1) for j in range(m)]
        F += [tuple(range(m)), tuple((n - 1) * m + j for j in range(m))[::-1]]
        o = lib.new_mesh('s', V, F)
        lib.fix_normals(o)
        o.data.transform(Matrix.Translation(off))
        shard.append(o)
        for a in (a0 + .045, a1 - .045):
            e = lathe([(0, 0), (.105, 0), (.085, .012), (0, .016)], 9)
            e.data.transform(Matrix.Translation(off) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation((.47, 0, math.sin(a - (a0 + a1) / 2) * tilt)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
            hot.append(e)
    return [lib.smooth(lib.join(shard, 'burnt'), 34), lib.join(hot, 'hot')]


name = sys.argv[sys.argv.index('--') + 1]
lib.reset()
made = globals()[name]()
lib.bake_masks(made, samples=16, distance=.12, ground=False, pieces=False)
for o in made:
    if not o.data.uv_layers:
        uv(o, lambda v, n: ((v.y, v.z) if abs(n.x) > .6 else (v.x, v.z) if abs(n.y) > .6 else (v.x, v.y)))
lib.export(made, name)
