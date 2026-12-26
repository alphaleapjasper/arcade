"""The stadium show Pulse is played in, in metres: truss, lights, barrier, monitors, booth, subs and the rings that come at you.
Run: node tools/forge/build.mjs arena"""
import math
import os
import sys
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402
from lib import TAU, box, fine_lathe, lathe, modify, new_mesh, smooth, torus  # noqa: E402

NAMES = ['truss', 'mover', 'blinder', 'rail', 'wedge', 'booth', 'sub', 'ring', 'jet', 'line']


def name(o, n):
    o.name = o.data.name = n
    return o


def move(o, at=(0, 0, 0), rot=(0, 0, 0)):
    o.data.transform(Matrix.Translation(at) @ Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X'))
    return o


def tube(a, b, r, n=8):
    a, b = Vector(a), Vector(b)
    o = lathe([(r, 0), (r, (b - a).length)], n)
    o.data.transform(Matrix.Translation(a) @ (b - a).to_track_quat('Z', 'Y').to_matrix().to_4x4())
    return o


def done(parts, angle=35):
    return [name(smooth(lib.join(v, k), angle), k) for k, v in parts.items() if v]


def truss():
    """3 m of 52 cm box truss, along x."""
    s, L = .235, 1.5
    p = [tube((-L, y, z), (L, y, z), .026, 10) for y in (-s, s) for z in (-s, s)]
    n = 5
    for f in range(4):
        q = Matrix.Rotation(f * math.pi / 2, 4, 'X')
        for i in range(n):
            x0, x1 = -L + 2 * L * i / n, -L + 2 * L * (i + 1) / n
            a, b = (x0, -s, s), (x1, s, s)
            if i % 2:
                a, b = (x0, s, s), (x1, -s, s)
            o = tube(a, b, .013, 6)
            o.data.transform(q)
            p.append(o)
            o = tube((x0, -s, s), (x0, s, s), .013, 6)
            o.data.transform(q)
            p.append(o)
    for x in (-L + .012, L - .012):
        for y in (-s, s):
            for z in (-s, s):
                p.append(tube((x - .012, y, z), (x + .012, y, z), .036, 10))
    return done(dict(alloy=p))


def mover():
    """A moving-head beam light. base stands on z = 0; head turns about (0, 0, .42), pointing +z."""
    base = [box(.36, .28, .15, (0, 0, 0), 0, .03), lathe([(0, .15), (.13, .15), (.13, .19), (.10, .20), (0, .20)], 28)]
    base += [box(.05, .13, .36, (x, 0, .19), 0, .02) for x in (-.175, .175)] + [box(.38, .13, .05, (0, 0, .19), 0, .02)]
    head = [fine_lathe([(0, .20), (.09, .20), (.125, .24), (.13, .34), (.145, .42), (.150, .60), (.158, .64), (.158, .69), (.142, .69), (.138, .655)], 26, .05)]
    head += [torus(.146, .005, (0, 0, .36 + .035 * i), 26, 5) for i in range(6)]
    lens = lathe([(0, .672), (.07, .668), (.139, .652)], 40)
    return done(dict(case=base)) + done(dict(head=head)) + done(dict(lens=[lens]))


def blinder():
    """Eight big lamps in a frame, facing -y."""
    case, lamp, rim = [], [], []
    case += [box(.80, .05, .06, (0, 0, z), 0, .01) for z in (0, 1.50)] + [box(.05, .05, 1.56, (x, 0, 0), 0, .01) for x in (-.40, 0, .40)]
    for x in (-.20, .20):
        for i in range(4):
            c = (x, -.02, .21 + i * .38)
            r = lathe([(.165, .02), (.172, .06), (.165, .07), (.155, .05), (.09, -.07), (0, -.10)], 28)
            rim.append(move(r, c, (math.pi / 2, 0, 0)))
            lamp.append(move(lathe([(0, .052), (.08, .048), (.154, .036)], 28), c, (math.pi / 2, 0, 0)))
    return done(dict(case=case)) + done(dict(alloy=rim)) + done(dict(lamp=lamp))


def rail():
    """One 1.2 m section of crowd barrier: the crowd leans on -y, the pit is +y."""
    t = [tube((-.58, 0, 1.13), (.58, 0, 1.13), .030, 12), tube((-.58, 0, .10), (.58, 0, .10), .020), *(tube((x, 0, .0), (x, 0, 1.13), .024, 10) for x in (-.58, .58))]
    t += [tube((x, .02, 1.02), (x, .98, .05), .018) for x in (-.52, .52)] + [tube((-.52, .55, .52), (.52, .55, .52), .014)]
    bars = [tube((-.58 + 1.16 * i / 13, 0, .10), (-.58 + 1.16 * i / 13, 0, 1.13), .008, 6) for i in range(1, 13)]
    plate = [box(1.16, 1.0, .006, (0, -.5, .0), 0, 0), box(1.16, .95, .02, (0, .5, .03), 0, .004)]
    return done(dict(alloy=t + bars + plate))


def wedge():
    """A stage monitor lying on its back edge, facing +y and up."""
    prof = [(-.28, 0), (.30, 0), (.34, .05), (.06, .46), (-.02, .47), (-.28, .22)]
    n = len(prof)
    vs = [(x, y, z) for x in (-.36, .36) for y, z in prof]
    fs = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    c = new_mesh('case', vs, fs)
    lib.fix_normals(c)
    modify(c, 'BEVEL', width=.012, segments=2)
    a, b = Vector((0, .34, .05)), Vector((0, .06, .46))
    up = (b - a).normalized()
    nor = Vector((0, up.z, -up.y))
    g = box(.62, .43, .012, (0, 0, 0), 0, .004)
    g.data.transform(Matrix.Translation((a + b) / 2 + nor * .002) @ Matrix((Vector((1, 0, 0)), up, nor)).transposed().to_4x4())
    h = [tube((s * .37, -.10, .17), (s * .37, .08, .17), .014) for s in (-1, 1)]
    return done(dict(case=[c] + h)) + done(dict(grille=[g]))


def sub():
    """Two 18-inch subs in one box, 1.1 m wide, front at -y."""
    c = [box(1.10, .85, .55, (0, .425, 0), 0, .015)]
    g = [box(1.02, .02, .47, (0, -.008, .04), 0, .006)]
    t = [box(.03, .03, .55, (s * .535, 0, 0), 0, .008) for s in (-1, 1)]
    return done(dict(case=c)) + done(dict(grille=g)) + done(dict(alloy=t))


def booth():
    """The DJ's table on its riser: LED front (led), decks and mixer on top. Front at -y."""
    case, led, alloy, knob = [box(7.2, 2.6, .60, (0, .7, 0), 0, .02), box(3.7, .95, 1.02, (0, .35, .60), 0, .03), box(3.9, 1.05, .05, (0, .35, 1.62), 0, .015)], [], [], []
    led.append(box(3.50, .02, .86, (0, -.13, .68), 0, 0))
    led.append(box(7.0, .02, .44, (0, -.61, .08), 0, 0))
    for x in (-1.15, -.45, .45, 1.15):
        case.append(box(.42, .48, .10, (x, .30, 1.67), 0, .012))
        alloy.append(move(fine_lathe([(0, .02), (.13, .02), (.14, .012), (.14, 0)], 40), (x, .24, 1.77)))
        led.append(box(.20, .10, .012, (x, .47, 1.768), 0, .003))
    case.append(box(.38, .48, .12, (0, .30, 1.67), 0, .012))
    r = np.random.default_rng(1)
    for i in range(24):
        knob.append(move(lathe([(.012, 0), (.012, .025), (0, .025)], 8), (-.13 + .052 * (i % 6), .20 + .07 * (i // 6), 1.79)))
    del r
    return done(dict(case=case)) + done(dict(alloy=alloy)) + done(dict(grille=knob)) + done(dict(led=led))


def ring():
    """What you hit: a ring light 1.18 m across, a frosted tube seated in a black alloy channel, over smoked glass."""
    rim = [fine_lathe([(.375, .0), (.370, .085), (.382, .098), (.394, .088), (.398, .055), (.572, .055), (.576, .088), (.588, .098), (.600, .085), (.606, .0)], 60, .02)]
    glow = [fine_lathe([(.398, .062), (.405, .105), (.430, .142), (.485, .158), (.540, .142), (.565, .105), (.572, .062)], 60, .02)]
    glass = [lathe([(0, .040), (.374, .040)], 48)]
    bolt = [move(lathe([(.016, 0), (.016, .010), (.011, .014), (0, .014)], 10), (.591 * math.cos(a), .591 * math.sin(a), .094)) for a in np.arange(8) * TAU / 8 + .2]
    return done(dict(rim=rim), 40) + done(dict(glow=glow), 70) + done(dict(glass=glass)) + done(dict(alloy=bolt))


def line():
    """A hang of fourteen line-array boxes in a J, front at -y, top at z = 0."""
    case, grille, alloy, a, y, z = [], [], [], math.radians(-3), 0.0, -.35
    for i in range(14):
        m = Matrix.Translation((0, y, z)) @ Matrix.Rotation(a, 4, 'X')
        for k, o in ((case, box(1.30, .62, .345, (0, .31, -.345), 0, .02)), (grille, box(1.22, .02, .30, (0, -.006, -.322), 0, .005)), *((alloy, box(.03, .10, .36, (s * .655, .05, -.352), 0, .006)) for s in (-1, 1))):
            o.data.transform(m)
            k.append(o)
        y, z = (m @ Vector((0, 0, -.362)))[1:]
        a += math.radians(.6 + i * .42)
    alloy += [tube((s * .5, .2, -.32), (s * .5, .2, .4), .03) for s in (-1, 1)] + [box(1.2, .9, .10, (0, .25, -.36), 0, .02)]
    return done(dict(case=case)) + done(dict(grille=grille)) + done(dict(alloy=alloy))


def jet():
    """A flame projector: a low box with a nozzle."""
    c = [box(.42, .42, .30, (0, 0, 0), 0, .03), lathe([(.09, .30), (.075, .40), (.05, .40), (.05, .32)], 24)]
    h = [box(.46, .46, .03, (0, 0, .02), 0, .01), torus(.085, .012, (0, 0, .34), 24, 8)]
    return done(dict(case=c)) + done(dict(alloy=h))


if __name__ == '__main__':
    k = sys.argv[-1]
    lib.reset()
    objs = globals()[k]()
    lib.bake_masks(objs, samples=24, distance=.3, ground=k in ('rail', 'wedge', 'sub', 'booth', 'jet', 'ring'), pieces=False)
    lib.export(objs, k)
