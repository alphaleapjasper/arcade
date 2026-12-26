"""Fuse's pieces, from its key art and cast sheet: the Fuselings, bombs and strapped crates.
The rooms they fight in are playset.py, props.py and rooms.py.
Usage: blender -b -P tools/forge/toys.py -- <name>. One board cell is 1 m; characters face -y (export as +z)."""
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

NAMES = ['body', 'hand', 'foot', 'ball', 'burner', 'leaf', 'spring', 'bomb', 'crate', 'hedge', 'plank']


def put(o, at=(0, 0, 0), yaw=0.0, tilt=0.0, roll=0.0):
    o.data.transform(Matrix.Translation(at) @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Rotation(tilt, 4, 'X') @ Matrix.Rotation(roll, 4, 'Y'))
    return o


def name_(o, n):
    o.name = o.data.name = n
    return o


def uv(o, f):
    layer = o.data.uv_layers.new(name='UVMap').data if not o.data.uv_layers else o.data.uv_layers[0].data
    for p in o.data.polygons:
        for li in p.loop_indices:
            layer[li].uv = f(o.data.vertices[o.data.loops[li].vertex_index].co, p.normal)


def boolean(o, tool, how, keep=False):
    lib.activate(o)
    m = o.modifiers.new('b', 'BOOLEAN')
    m.operation, m.object, m.solver = how, tool, 'EXACT'
    bpy.ops.object.modifier_apply(modifier=m.name)
    if not keep:
        bpy.data.objects.remove(tool)
    return o


def ball(r, at=(0, 0, 0), s=(1, 1, 1), n=24):
    o = lathe([(math.sin(a) * r, -math.cos(a) * r) for a in np.linspace(0, math.pi, n // 2 + 1)], n)
    o.data.transform(Matrix.Translation(at) @ Matrix.Diagonal((*s, 1)))
    return o


def blob(balls, voxel, name, smooth=6):
    """Lumps melted into one skin."""
    o = lib.join(balls, name)
    lib.modify(o, 'REMESH', mode='VOXEL', voxel_size=voxel)
    lib.modify(o, 'SMOOTH', iterations=smooth, factor=.6)
    return lib.smooth(o, 180)


EGG = [(0, .150), (.100, .152), (.190, .172), (.262, .215), (.312, .285), (.338, .370), (.340, .455), (.322, .545), (.284, .630), (.226, .702), (.150, .752), (.074, .776), (0, .782)]


def egg(grow=0.0, n=64):
    P = lib.arc_profile(EGG, 4) if False else EGG
    fine = []
    for (r0, z0), (r1, z1), (r2, z2), (r3, z3) in zip([(-EGG[1][0], EGG[1][1])] + P, P, P[1:], P[2:] + [(-EGG[-2][0], EGG[-2][1])]):
        for k in range(4):                     # a smooth curve through the profile
            t = k / 4
            f = lambda a, b, c, d: .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
            fine.append((max(0, f(r0, r1, r2, r3)), f(z0, z1, z2, z3)))
    fine.append(P[-1])
    fine[0] = (0, P[0][1])
    return lathe([(r + (grow if 0 < r else 0), z + (grow * (z - .46) / .33)) for r, z in fine], n)


def visor_tool(w, h, depth=.6, z=.505, grow=0):
    """A rounded, slightly drooping window seen from the front."""
    pts = []
    for k in range(56):
        a = k / 56 * TAU
        c, s = math.cos(a), math.sin(a)
        e = .56
        x, y = math.copysign(abs(c) ** e, c) * (w + grow), math.copysign(abs(s) ** e, s) * (h + grow)
        y += .10 * h * (1 - (x / w) ** 2) - (.10 * h if y < 0 else 0) * (x / w) ** 2 * -1
        pts.append((x, y))
    V = [(x, -depth, z + y) for x, y in pts] + [(x * .96, -.05, z + y * .96) for x, y in pts]
    n = len(pts)
    o = lib.new_mesh('v', V, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n, 2 * n))])
    lib.fix_normals(o)
    return o


def body():
    """The shell: glossy vinyl in panels, a gasket, a window of black glass set flush, sockets and a neck for the topper."""
    shell = egg()
    boolean(shell, visor_tool(.236, .150, grow=.010), 'DIFFERENCE')
    # panel lines: thin gaps between moulded parts
    for at, tilt, roll in (((0, 0, .300), -.34, 0), ((0, .02, .46), math.pi / 2 - .05, 0)):
        t = box(1.4, 1.4, .0055, (0, 0, -.00275), bevel=0)
        put(t, at, 0, tilt, roll)
        if roll == 0 and tilt > 1:
            keep = box(1.4, 1.4, .33, (0, 0, .02), bevel=0)   # the side seam stops at the belly line
            boolean(t, keep, 'DIFFERENCE')
        boolean(shell, t, 'DIFFERENCE')
    lib.smooth(shell, 34)
    glass = egg(-.004)
    boolean(glass, visor_tool(.236, .150, grow=.004), 'INTERSECT')
    lib.smooth(glass, 50)
    uv(glass, lambda v, n: (v.x / .236, (v.z - .512) / .150))
    core = egg(-.010, 40)                      # seen in the seams
    gasket = egg(.0035)
    boolean(gasket, visor_tool(.236, .150, grow=.016), 'INTERSECT')
    boolean(gasket, visor_tool(.236, .150, grow=.004), 'DIFFERENCE')
    rubber = [core, gasket]
    for s in (-1, 1):
        rubber.append(put(lathe(arc_profile([(0, .0), (.075, .0), (.082, .012), (.075, .024), (.050, .030), (0, .030)], 2), 24), (s * .322, 0, .385), 0, 0, s * math.pi / 2))
        rubber.append(put(lathe([(0, -.05), (.070, -.05), (.070, .03), (0, .03)], 20), (s * .135, .0, .150)))
    rubber.append(lathe(arc_profile([(0, .765), (.066, .765), (.070, .778), (.062, .794), (.040, .800), (0, .800)], 2), 24))
    small = []
    for s in (-1, 1):                          # screws by the seams
        for z, y in ((.62, .19), (.33, .24)):
            r = .30 if z < .5 else .285
            a = math.atan2(y, s * r)
            small.append(put(lathe([(0, 0), (.0095, 0), (.0095, .004), (0, .0045)], 10), (math.cos(a) * (r + .028), math.sin(a) * (r + .028), z), a - math.pi / 2, -math.pi / 2))
    return [name_(shell, 'vinyl'), name_(glass, 'visor'), lib.smooth(lib.join(rubber, 'rubber'), 40), lib.smooth(lib.join(small, 'metal'), 40)]


def hand():
    """A mitten: three stubby fingers and a thumb on a round palm; origin at the wrist, fingers along -z."""
    h = blob([ball(.098, (0, 0, -.100), (1, .92, 1)), ball(.052, (-.060, -.012, -.176)), ball(.056, (0, -.020, -.190)), ball(.050, (.058, -.012, -.174)), ball(.047, (.094, -.040, -.098))], .010, 'vinyl', 4)
    cuff = lathe(arc_profile([(0, .012), (.046, .012), (.060, .004), (.062, -.014), (.050, -.026), (0, -.026)], 3), 24)
    return [h, name_(lib.smooth(cuff, 40), 'rubber')]


def foot():
    """A boot: rounded upper on a thick black sole; origin at the ankle."""
    up = blob([ball(.098, (0, .0, -.045), (1, 1, .92)), ball(.104, (0, -.066, -.066), (1.06, 1.08, .76))], .011, 'vinyl', 4)
    cut = box(.6, .6, .2, (0, -.03, -.305), bevel=0)
    boolean(up, cut, 'DIFFERENCE')
    pts = [(math.cos(a) * .116, -.034 + math.sin(a) * (.150 if math.sin(a) < 0 else .118)) for a in np.linspace(0, TAU, 41)[:-1]]
    V = [(x * k, -.034 + (y + .034) * k, z) for z, k in ((-.130, .90), (-.137, .97), (-.126, 1.0), (-.104, 1.0), (-.098, .96)) for x, y in pts]
    n = len(pts)
    sole = lib.new_mesh('s', V, [(r * n + i, r * n + (i + 1) % n, (r + 1) * n + (i + 1) % n, (r + 1) * n + i) for r in range(4) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(4 * n, 5 * n))])
    lib.fix_normals(sole)
    leg = lathe([(0, .06), (.044, .06), (.050, .03), (.044, .0), (.050, -.02), (0, -.02)], 20)
    return [lib.smooth(up, 45), lib.smooth(lib.join([sole, leg], 'rubber'), 40)]


def stalk(h):
    return lathe(arc_profile([(0, -.005), (.034, -.005), (.034, .012), (.020, .022), (.017, h), (0, h)], 2), 18)


def ball_():
    return [name_(lib.smooth(ball(.062, (0, 0, .160)), 60), 'vinyl'), name_(lib.smooth(stalk(.11), 40), 'rubber')]


def burner():
    o = lathe(arc_profile([(0, -.005), (.040, -.005), (.040, .012), (.024, .024), (.022, .066), (.034, .078), (.034, .096), (.024, .098), (.020, .080), (0, .074)], 2), 24)
    return [name_(lib.smooth(o, 40), 'rubber')]


def leaf():
    V, F, n, m = [], [], 15, 9
    for i in range(n):
        t = i / (n - 1)
        w = .092 * math.sin(math.pi * min(1, t * .94 + .02) ** .80) ** .9
        for j in range(m):
            u = j / (m - 1) * 2 - 1
            V.append((u * w, -.03 - t * .085 + .17 * t * t * -.35, .085 + t * .215 - abs(u) * w * .30 - t * t * .05))
    F = [(i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j) for i in range(n - 1) for j in range(m - 1)]
    o = lib.new_mesh('leaf', V, F)
    lib.modify(o, 'SOLIDIFY', thickness=.012, offset=0)
    lib.modify(o, 'SUBSURF', levels=1, render_levels=1)
    uv(o, lambda v, q: (v.x / .092, (v.z - .085) / .215))
    return [lib.smooth(o, 80), name_(lib.smooth(stalk(.095), 40), 'rubber')]


def spring():
    V, F, N, S = [], [], 92, 8
    for i in range(N + 1):
        t = i / N
        a, r = t * TAU * 3.6, .040
        c, d = Vector((math.cos(a) * r, math.sin(a) * r, .014 + t * .128)), Vector((-math.sin(a), math.cos(a), .128 / (TAU * 3.6 * r))).normalized()
        out = Vector((math.cos(a), math.sin(a), 0))
        up = d.cross(out)
        V += [tuple(c + (out * math.cos(b) + up * math.sin(b)) * .0085) for b in np.linspace(0, TAU, S + 1)[:-1]]
        if i:
            F += [((i - 1) * S + j, (i - 1) * S + (j + 1) % S, i * S + (j + 1) % S, i * S + j) for j in range(S)]
    coil = lib.new_mesh('c', V, F)
    lib.fix_normals(coil)
    base = lathe(arc_profile([(0, -.005), (.052, -.005), (.052, .012), (.030, .018), (0, .018)], 2), 20)
    return [name_(lib.smooth(ball(.056, (0, 0, .188)), 60), 'vinyl'), lib.smooth(lib.join([coil, base], 'rubber'), 50)]


def bomb():
    """Cast iron: sand-pitted, with a casting line, a collar and a twisted rope."""
    shell = [lib.modify(ball(.335, (0, 0, .335), n=56), 'BEVEL', width=.0005, segments=1) or ball(.335, (0, 0, .335), n=56)]
    o = shell[0]
    lib.smooth(o, 60)
    seam = torus(.336, .0045, (0, 0, .335), 64, 6)
    collar = lathe(arc_profile([(0, .640), (.105, .640), (.118, .655), (.118, .705), (.105, .722), (.070, .722), (.066, .700), (0, .696)], 3), 32)
    iron = lib.join([o, seam, lib.smooth(collar, 40)], 'iron')
    V, F, N, S = [], [], 26, 10
    for i in range(N + 1):
        t = i / N
        c = Vector((.115 * t * t, -.03 * math.sin(t * 3), .690 + .175 * t - .035 * t * t))
        for j in range(S):
            a = j / S * TAU + t * 7
            r = .0225 * (1 + .22 * math.cos(3 * (j / S * TAU)))
            V.append((c.x + math.cos(a) * r, c.y + math.sin(a) * r, c.z + math.cos(a) * r * -.4 * t))
        if i:
            F += [((i - 1) * S + j, (i - 1) * S + (j + 1) % S, i * S + (j + 1) % S, i * S + j) for j in range(S)]
    F.append(tuple(N * S + j for j in range(S)))
    rope = lib.new_mesh('rope', V, F)
    lib.fix_normals(rope)
    return [lib.smooth(iron, 50), lib.smooth(rope, 60)]


def crate():
    """Planks in an iron frame: corner castings, straps, rivets and one diagonal brace a side, as in the key art."""
    r, wood, iron = random.Random(5), [], []
    H = .47
    for side in range(5):                      # four walls and a lid
        m = Matrix.Rotation(side * math.pi / 2, 4, 'Z') if side < 4 else Matrix.Rotation(-math.pi / 2, 4, 'X')
        P = []
        for k in range(4):
            b = box(.205, .04, .84, (-.321 + k * .214, -.408 + r.uniform(-.004, .004), -.42), bevel=.010)
            P.append(b)
        a = math.atan2(.80, .80)
        d = box(.13, .036, 1.06, (0, 0, -.53), bevel=.010)
        P.append(put(d, (0, -.436, 0), 0, 0, a if side % 2 else -a))
        for o in P:
            o.data.transform(Matrix.Translation((0, 0, H)) @ m)
        wood += P
        if side < 4:
            for s in (-1, 1):
                e = box(.085, .03, .94, (s * .4275, -.459, -.47), bevel=.008)
                f = box(.80, .03, .085, (0, -.459, s * .4275 - .0425), bevel=.008)
                for o in (e, f):
                    o.data.transform(Matrix.Translation((0, 0, H)) @ m)
                    iron.append(o)
                for t in (-1, 1):
                    c = box(.15, .038, .15, (s * .395, -.466, t * .395 - .075), bevel=.010)
                    v = lathe([(0, 0), (.021, 0), (.018, .012), (.008, .017), (0, .018)], 12)
                    v.data.transform(Matrix.Translation((s * .395, -.484, t * .395)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
                    for o in (c, v):
                        o.data.transform(Matrix.Translation((0, 0, H)) @ m)
                        iron.append(o)
    for s in (-1, 1):                          # the lid's frame
        iron += [box(.94, .085, .03, (0, s * .4275, .915), bevel=.008), box(.085, .80, .03, (s * .4275, 0, .915), bevel=.008)]
    core = box(.80, .80, .84, (0, 0, .05), bevel=0)
    return [lib.smooth(lib.join(wood + [core], 'wood'), 34), lib.smooth(lib.join(iron, 'iron'), 34)]


def hedge():
    """Moss's thicket: a knot of vines and broad leaves the size of a crate."""
    r, L, V = random.Random(11), [], []
    F = []
    for k in range(9):
        a0, h = r.uniform(0, TAU), r.uniform(.5, .95)
        pts = [Vector((math.cos(a0 + t * 4.2) * (.34 - .12 * t), math.sin(a0 + t * 4.2) * (.34 - .12 * t), h * t)) for t in np.linspace(0, 1, 16)]
        base = len(V)
        for i, p in enumerate(pts):
            rad = .034 * (1 - .6 * i / 15)
            V += [(p.x + math.cos(b) * rad, p.y + math.sin(b) * rad, p.z) for b in np.linspace(0, TAU, 8)[:-1]]
            if i:
                F += [(base + (i - 1) * 7 + j, base + (i - 1) * 7 + (j + 1) % 7, base + i * 7 + (j + 1) % 7, base + i * 7 + j) for j in range(7)]
    vine = lib.new_mesh('vine', V, F)
    lib.fix_normals(vine)
    for k in range(74):
        a, z = r.uniform(0, TAU), r.uniform(.06, .92)
        R = .42 * math.sqrt(max(.1, 1 - ((z - .42) / .60) ** 2))
        size = r.uniform(.13, .22)
        base, out = Vector((math.cos(a) * R * .8, math.sin(a) * R * .8, z)), Vector((math.cos(a), math.sin(a), r.uniform(-.1, .9))).normalized()
        side = out.cross(Vector((0, 0, 1))).normalized()
        n = side.cross(out)
        W = [(0, 0), (.42, .22), (.50, .5), (.30, .82), (0, 1)]
        vs = [base + out * size * t + side * size * w * s + n * (-.10 * size * w * 2) for s in (-1, 1) for w, t in W]
        L.append(lib.new_mesh('l', vs, [(0, 1, 6, 5), (1, 2, 7, 6), (2, 3, 8, 7), (3, 4, 9, 8)]))
    return [lib.smooth(vine, 60), lib.smooth(lib.join(L, 'leaf'), 60)]


def plank():
    a = box(.20, .035, .42, (0, 0, -.21), bevel=.008)
    return [name_(a, 'wood')]


name = sys.argv[sys.argv.index('--') + 1]
lib.reset()
made = ball_() if name == 'ball' else globals()[name]()
lib.bake_masks(made, samples=20, distance={'body': .14, 'hand': .10, 'foot': .10}.get(name, .5), ground=name.startswith(('crate', 'hedge')), pieces=False)
for o in made:
    if not o.data.uv_layers:
        uv(o, lambda v, n: ((v.y, v.z) if abs(n.x) > .6 else (v.x, v.z) if abs(n.y) > .6 else (v.x, v.y)))
lib.export(made, name)
