"""Skyline Rush's race car: a CC-BY concept car rebuilt as a GT racer.
The donor's shell is cut open and dressed with a splitter, louvres, wing, diffuser, slicks and centre-lock wheels.
Blender axes: nose along -Y, the car's left is +X, up is +Z, metres. Run: blender -b -P gt.py -- [out.blend]"""
import math
import os
import sys
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gt_cabin  # noqa: E402
import lib  # noqa: E402
from lib import modify, new_mesh, smooth  # noqa: E402

DONOR = os.path.join(lib.RAW, 'car', 'CarConcept.glb')
OUT = os.path.join(lib.RAW, 'car', 'gt.blend')
SCALE = Vector((.925, 1.06, 1.045))          # the donor is squat and very wide; a GT car is not
FRONT, REAR = -1.560, 1.400                  # axles after scaling
LOWER = .035                                 # how far the shell is dropped over the wheels at the end
FR, RR = .352, .362                          # tyre radii
KEEP = {
    'paint': ['BodyDoorLColor1', 'BodyDoorRColor1', 'BodyHood', 'BodyPillars', 'BodyRearPanelsColor1', 'BodyDoorLMirrorColor1', 'BodyDoorRMirrorColor1'],
    'carbon': ['BodyDoorLColor2', 'BodyDoorRColor2', 'BodyPanelsColor2', 'BodyRoofPanel', 'BodyHoodTopgrill', 'BodyDoorLMirrorColor2', 'BodyDoorRMirrorColor2'],
    'black': ['BodyDoorLWindowGasket', 'BodyDoorRWindowGasket', 'BodyWindshieldGasket', 'BodyTaillightsPanels', 'BodyHoodInterior02'],
    'glass': ['BodyDoorLWindow', 'BodyDoorRWindow', 'BodyWindowsRearSides', 'BodyRearwindow'],
    'screen': ['BodyWindshield'],
    'mirror': ['BodyDoorLMirror', 'BodyDoorRMirror'],
    'tail': ['BodyTaillights'],
    'under': ['BodyUnderside'],
}
LOOK = {   # colour, metal, rough, coat, emission: enough for a look in Blender; the game has its own materials
    'paint': ((.02, .09, .32), .2, .35, 1, 0), 'carbon': ((.012, .012, .013), 0, .35, .8, 0), 'black': ((.008, .008, .008), 0, .5, 0, 0),
    'glass': ((.01, .01, .01), 0, .02, 0, 0), 'screen': ((1, 1, 1), 0, .01, 0, 0), 'mirror': ((.9, .9, .9), 1, .02, 0, 0), 'tail': ((.4, 0, 0), 0, .2, 0, 6),
    'under': ((.02, .02, .02), 0, .6, 0, 0), 'mesh': ((.01, .01, .01), .3, .45, 0, 0), 'lamp': ((1, 1, 1), 0, .1, 0, 14), 'drl': ((1, 1, 1), 0, .1, 0, 9),
    'lens': ((.8, .85, .9), 1, .06, 0, 0), 'rain': ((.5, 0, 0), 0, .2, 0, 5), 'steel': ((.45, .45, .46), 1, .3, 0, 0), 'gold': ((.55, .36, .12), 1, .28, 0, 0),
    'rim': ((.03, .03, .032), .9, .3, .5, 0), 'tyre': ((.018, .018, .018), 0, .82, 0, 0), 'disc': ((.09, .08, .08), .5, .45, 0, 0), 'caliper': ((.5, .02, .01), 0, .3, .6, 0),
    'tow': ((.55, .02, .02), 0, .4, 0, 0), 'pipe': ((.32, .24, .2), 1, .3, 0, 0), 'nut': ((.02, .1, .5), .8, .3, 0, 0), 'cover': ((1, 1, 1), 0, .01, 0, 0),
    'cabin_carbon': ((.012, .012, .013), 0, .38, .5, 0), 'cabin_black': ((.010, .010, .010), 0, .55, 0, 0), 'cabin_panel': ((.014, .014, .015), 0, .6, 0, 0), 'cabin_metal': ((.5, .5, .5), 1, .32, 0, 0),
    'cabin_white': ((.8, .8, .8), 0, .5, 0, 0), 'cabin_label': ((.5, .5, .5), 0, .6, 0, 0), 'cabin_foam': ((.018, .018, .018), 0, .9, 0, 0), 'cabin_cloth': ((.02, .02, .022), 0, .95, 0, 0), 'cage': ((.55, .56, .57), 0, .4, .3, 0),
    'key_red': ((.6, .02, .015), 0, .35, .3, .4), 'key_green': ((.02, .4, .06), 0, .35, .3, .4), 'key_amber': ((.7, .25, .01), 0, .35, .3, .4), 'key_blue': ((.02, .1, .6), 0, .35, .3, .4), 'key_white': ((.7, .7, .7), 0, .35, .3, .2),
    'suit': ((.030, .034, .045), 0, .85, 0, 0), 'helmet': ((.7, .7, .72), 0, .2, 1, 0), 'visor': ((.01, .01, .012), .6, .06, 1, 0), 'belt': ((.35, .02, .02), 0, .8, 0, 0),
    'glove': ((.022, .022, .024), 0, .75, 0, 0), 'glove_trim': ((.55, .56, .58), 0, .6, 0, 0), 'grip': ((.016, .016, .016), 0, .7, 0, 0), 'badge': ((.4, .4, .42), 1, .2, .5, 0),
    'display': ((.01, .05, .08), 0, .2, 0, 3), 'leds': ((.1, 1, .2), 0, .2, 0, 6), 'rearview': ((.05, .06, .07), 0, .2, 0, 1), 'wing': ((.012, .012, .013), 0, .32, .8, 0),
}


def mat(name):
    m = bpy.data.materials.get(name)
    if m and m.get('ours'):
        return m
    if m:
        m.name = name + '_donor'
    m = bpy.data.materials.new(name)
    m['ours'] = 1
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    c, metal, rough, coat, glow = LOOK[name.split('.')[0]]
    b.inputs['Base Color'].default_value = (*c, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = .03
    if glow:
        b.inputs['Emission Color'].default_value = (*c, 1)
        b.inputs['Emission Strength'].default_value = glow
    if name in ('screen', 'glass', 'cover'):
        b.inputs['Transmission Weight'].default_value = 1 if name != 'glass' else .75
        b.inputs['IOR'].default_value = 1.05
        b.inputs['Base Color'].default_value = (.9, .95, .95, 1) if name != 'glass' else (.25, .27, .28, 1)
    return m


def paint_with(o, name):
    o.data.materials.clear()
    o.data.materials.append(mat(name))
    o.data.polygons.foreach_set('material_index', np.zeros(len(o.data.polygons), np.int32))
    return o


def free(o):
    """Bake an object's placement into its mesh."""
    w = o.matrix_world.copy()
    o.parent = None
    o.matrix_world = Matrix()
    o.data = o.data.copy()
    o.data.transform(w)
    if w.determinant() < 0:
        o.data.flip_normals()
    return o


# ---- cutting openings into the shell ---------------------------------------------------------------------------
AX = {'x': (1, 2), 'y': (0, 2), 'z': (0, 1)}


def rounded(pts, r=.03, n=4):
    """Round the corners of a convex polygon."""
    out, N = [], len(pts)
    for i in range(N):
        p, a, b = Vector(pts[i]), Vector(pts[i - 1]), Vector(pts[(i + 1) % N])
        da, db = (a - p), (b - p)
        k = min(r, da.length * .45, db.length * .45)
        A, B = p + da.normalized() * k, p + db.normalized() * k
        for j in range(n + 1):
            t = j / n
            out.append(tuple(A * (1 - t) ** 2 + p * 2 * t * (1 - t) + B * t * t))
    return out


def ccw(p):
    s = sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))
    return p if s > 0 else p[::-1]


def cut(objs, poly, axis, where, push, lip='black', back='mesh', cover=False):
    """Cut a convex window through every shell in `objs`, seen along `axis`; `where(face centre, normal)` picks the side.
    `push` is the vector the lip runs inward along; `back` closes the hole with a panel of the same curve."""
    ia, ib = AX[axis]
    poly = ccw(poly)
    n = len(poly)
    lo = [min(p[k] for p in poly) - .03 for k in (0, 1)]
    hi = [max(p[k] for p in poly) + .03 for k in (0, 1)]
    push = Vector(push)
    lipv, lipf, backv, backf = [], [], [], []
    for o in objs:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        near = lambda f: where(f.calc_center_median(), f.normal) and not (max(v.co[ia] for v in f.verts) < lo[0] or min(v.co[ia] for v in f.verts) > hi[0]   # noqa: E731
                                                                         or max(v.co[ib] for v in f.verts) < lo[1] or min(v.co[ib] for v in f.verts) > hi[1])
        for i in range(n):
            a, b = poly[i], poly[(i + 1) % n]
            d = (b[0] - a[0], b[1] - a[1])
            L = math.hypot(*d)
            if L < 1e-5:
                continue
            co, no = Vector((0, 0, 0)), Vector((0, 0, 0))
            co[ia], co[ib] = a
            no[ia], no[ib] = d[1] / L, -d[0] / L
            fs = [f for f in bm.faces if near(f)]
            geom = list({e for f in fs for e in f.edges} | {v for f in fs for v in f.verts}) + fs
            bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=co, plane_no=no)

        def inside(c, slack=0.0):
            return all((poly[(i + 1) % n][0] - poly[i][0]) * (c[ib] - poly[i][1]) - (poly[(i + 1) % n][1] - poly[i][1]) * (c[ia] - poly[i][0]) > -slack for i in range(n))
        gone = [f for f in bm.faces if near(f) and inside(f.calc_center_median())]
        gs = set(gone)
        rim = [e for f in gone for e in f.edges if any(g not in gs for g in e.link_faces) or len(e.link_faces) == 1]
        for e in set(rim):
            f = next(f for f in e.link_faces if f in gs)
            vs = [v.co.copy() for v in f.verts]
            a, b = e.verts[0].co.copy(), e.verts[1].co.copy()
            k = len(lipv)
            steps = 5
            for s in range(steps + 1):
                t = s / steps
                lipv += [a + push * t, b + push * t]
            order = [v.index for v in f.verts]
            ia_, ib_ = [list(f.verts).index(e.verts[0]), list(f.verts).index(e.verts[1])]
            fwd = (ia_ + 1) % len(order) == ib_
            for s in range(steps):
                q = (k + s * 2, k + s * 2 + 1, k + s * 2 + 3, k + s * 2 + 2)
                lipf.append(q if not fwd else q[::-1])
        if back:
            for f in gone:
                k = len(backv)
                backv += [v.co + push * .86 for v in f.verts]
                backf.append(tuple(range(k, k + len(f.verts))))
        bmesh.ops.delete(bm, geom=gone, context='FACES')
        bm.to_mesh(o.data)
        bm.free()
    parts = []
    if lipf:
        q = new_mesh('lip', lipv, lipf)
        modify(q, 'WELD', merge_threshold=.0002)
        parts.append(paint_with(smooth(q, 50), lip))
    if backf:
        q = new_mesh('back', backv, backf)
        modify(q, 'WELD', merge_threshold=.0002)
        parts.append(paint_with(smooth(q, 50), back))
        if cover:                                             # a clear lens where the skin was
            q = new_mesh('cover', [v - push * .82 for v in backv], backf)
            modify(q, 'WELD', merge_threshold=.0002)
            parts.append(paint_with(smooth(q, 50), 'cover'))
    return parts


class Shell:
    """Finds the skin of the finished car, to seat parts on."""
    def __init__(self, objs):
        vs, fs = [], []
        for o in objs:
            k = len(vs)
            vs += [v.co.copy() for v in o.data.vertices]
            fs += [tuple(i + k for i in p.vertices) for p in o.data.polygons]
        self.t = BVHTree.FromPolygons(vs, fs)

    def hit(self, at, along):
        p, n, _, _ = self.t.ray_cast(Vector(at), Vector(along).normalized())
        return (p, n) if p else (None, None)


# ---- small builders --------------------------------------------------------------------------------------------
def plate(outline, z, thick, name='plate', bevel=.003):
    """A flat plate from a top-view outline [(x, y)]."""
    n = len(outline)
    o = new_mesh(name, [(x, y, z) for x, y in outline] + [(x, y, z + thick) for x, y in outline],
                 [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)])
    lib.fix_normals(o)
    if bevel:
        modify(o, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE')
    return smooth(o, 30)


def sheet(rows, thick, name='sheet', bevel=0):
    """A curved panel from a grid of points, given thickness."""
    R, C = len(rows), len(rows[0])
    o = new_mesh(name, [p for r in rows for p in r], [(i * C + j, i * C + j + 1, (i + 1) * C + j + 1, (i + 1) * C + j) for i in range(R - 1) for j in range(C - 1)])
    modify(o, 'SOLIDIFY', thickness=thick, offset=0)
    if bevel:
        modify(o, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE')
    lib.fix_normals(o)
    return smooth(o, 35)


def tube(points, r, n=10, name='tube', closed=False):
    """A round bar along a path."""
    P = [Vector(p) for p in points]
    rings, up = [], Vector((0, 0, 1))
    for i, p in enumerate(P):
        a, b = P[max(0, i - 1)], P[min(len(P) - 1, i + 1)]
        t = (b - a).normalized()
        s = t.cross(up)
        s = s.normalized() if s.length > .05 else t.cross(Vector((0, 1, 0))).normalized()
        u = s.cross(t)
        rr = r[i] if isinstance(r, (list, tuple)) else r
        rings.append([p + (s * math.cos(k / n * math.tau) + u * math.sin(k / n * math.tau)) * rr for k in range(n)])
    fs = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(P) - 1) for k in range(n)]
    fs += [tuple(range(n))[::-1], tuple((len(P) - 1) * n + k for k in range(n))]
    o = new_mesh(name, [q for ring in rings for q in ring], fs)
    lib.fix_normals(o)
    return smooth(o, 50)


def wing_section(chord, thick, camber, n=22):
    """An upside-down aerofoil as (along, up), leading edge at 0."""
    top, bot = [], []
    for i in range(n + 1):
        t = (1 - math.cos(math.pi * i / n)) / 2
        y = 5 * thick * (.2969 * math.sqrt(t) - .126 * t - .3516 * t * t + .2843 * t ** 3 - .1036 * t ** 4) * chord
        c = -camber * 4 * t * (1 - t) * chord
        top.append((t * chord, c + y))
        bot.append((t * chord, c - y))
    return top + bot[::-1][1:-1]


def blade(section, stations, name='blade'):
    """Loft a section across the car. stations: [(x, y, z, pitch in degrees, scale)]."""
    n, vs, fs = len(section), [], []
    for x, y, z, pitch, k in stations:
        a = math.radians(pitch)
        vs += [(x, y + (s * math.cos(a) + h * math.sin(a)) * k, z + (h * math.cos(a) + s * math.sin(a)) * k) for s, h in section]
    for i in range(len(stations) - 1):
        fs += [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for j in range(n)]
    fs += [tuple(range(n)), tuple((len(stations) - 1) * n + j for j in range(n))[::-1]]
    o = new_mesh(name, vs, fs)
    lib.fix_normals(o)
    return smooth(o, 40)


def flat(outline, x, thick, name='plate'):
    """An upright plate from a side-view outline [(y, z)], centred on x."""
    n = len(outline)
    o = new_mesh(name, [(x - thick / 2, y, z) for y, z in outline] + [(x + thick / 2, y, z) for y, z in outline],
                 [tuple(range(n)), tuple(range(n, 2 * n))[::-1]] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)])
    lib.fix_normals(o)
    modify(o, 'BEVEL', width=.002, segments=2, limit_method='ANGLE')
    return smooth(o, 30)


def arc(c, r, a0, a1, n):
    return [(c[0] + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), c[1] + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


# ---- the car ---------------------------------------------------------------------------------------------------
def donor():
    lib.reset()
    bpy.ops.import_scene.gltf(filepath=DONOR)
    want = {n: k for k, ns in KEEP.items() for n in ns}
    body = {k: [] for k in KEEP}
    for o in list(bpy.data.objects):
        if o.type == 'MESH' and o.name in want:
            free(o)
            o.data.transform(Matrix.Diagonal((*SCALE, 1)))
            paint_with(o, want[o.name])
            body[want[o.name]].append(o)
    kept = {o for os_ in body.values() for o in os_}
    for o in list(bpy.data.objects):
        if o not in kept:
            bpy.data.objects.remove(o, do_unlink=True)
    return body


def refine(o, src):
    """Keep the donor's exact shading after cutting, so highlights still flow."""
    lib.activate(o)
    m = o.modifiers.new('n', 'DATA_TRANSFER')
    m.object = src
    m.use_loop_data = True
    m.data_types_loops = {'CUSTOM_NORMAL'}
    m.loop_mapping = 'POLYINTERP_NEAREST'
    bpy.ops.object.modifier_apply(modifier=m.name)


def openings(body):
    """Cut the shell for cooling, lights and louvres."""
    shell = body['paint'] + body['carbon']
    out = []
    ahead = lambda lim: (lambda c, n: c.y < lim and n.y < -.05)  # noqa: E731
    # the nose: a wide central mouth and a brake duct each side
    out += cut(shell, rounded([(-.60, .245), (.60, .245), (.70, .43), (.50, .515), (-.50, .515), (-.70, .43)], .05), 'y', ahead(-1.7), (0, .11, 0))
    for s in (-1, 1):
        out += cut(shell, rounded([(s * .735, .245), (s * .90, .27), (s * .925, .44), (s * .80, .47)], .035), 'y', ahead(-1.5), (0, .13, 0))
        # headlamps: a deep swept pocket
        out += cut(shell, rounded([(s * .36, .600), (s * .52, .572), (s * .83, .668), (s * .865, .745), (s * .74, .735)], .02), 'y', ahead(-1.5), (0, .13, -.01), lip='black', back='black', cover=True)
        # louvres over the front wheels and out of the bonnet
        out += cut(shell, rounded([(s * .775, FRONT - .19), (s * .955, FRONT - .15), (s * .955, FRONT + .17), (s * .775, FRONT + .20)], .02), 'z', lambda c, n: n.z > .2 and c.z > .5, (0, 0, -.05), lip='carbon', back='black')
        out += cut(shell, rounded([(s * .16, -2.02), (s * .43, -1.98), (s * .46, -1.80), (s * .16, -1.84)], .02), 'z', lambda c, n: n.z > .2 and c.z > .5, (0, 0, -.05), lip='carbon', back='black')
        # hot air out behind the front wheels, cool air in ahead of the rear ones
        side = lambda c, n, s=s: c.x * s > .5 and n.x * s > .2  # noqa: E731
        out += cut(shell, rounded([(-.93, .40), (-.80, .36), (-.74, .60), (-.86, .66)], .03), 'x', side, (-s * .07, .03, 0), lip='carbon', back='black')
        out += cut(shell, rounded([(.60, .60), (.83, .70), (.86, .80), (.62, .76)], .03), 'x', side, (-s * .09, .05, 0), lip='carbon', back='black')
    # the tail: a wide mesh opening between the lights, and a slot each side for the lamps
    aft = lambda c, n: c.y > 1.5 and n.y > .05  # noqa: E731
    out += cut(shell, rounded([(-.56, .56), (.56, .56), (.62, .755), (-.62, .755)], .04), 'y', aft, (0, -.09, 0))
    for s in (-1, 1):
        out += cut(shell, rounded([(s * .655, .690), (s * .955, .690), (s * .955, .755), (s * .675, .755)], .012), 'y', aft, (0, -.05, 0), lip='black', back='black')
    out += cut(shell, rounded([(-.70, .20), (.70, .20), (.62, .44), (-.62, .44)], .03), 'y', aft, (0, -.12, 0))
    for s in (-1, 1):                              # the bumper is cut away behind the rear tyres, as on any GT car
        out += cut(shell + body['under'], rounded([(s * .735, -.05), (s * 1.20, -.05), (s * 1.20, .37), (s * .80, .37)], .02), 'y', lambda c, n: c.y > 1.62, (0, -.05, 0), lip='carbon', back=None)
    return out


def louvres(sh):
    """Slats across the vents."""
    out = []
    for s in (-1, 1):
        for i in range(6):
            y = FRONT - .145 + i * .058
            rows = []
            for d, dz in ((0, .010), (.028, -.002), (.052, -.032)):
                rows.append([Vector((s * x, y + d, (sh.hit((s * x, y + d, 2), (0, 0, -1))[0] or Vector((0, 0, .9))).z + dz)) for x in np.linspace(.77, .96, 7)])
            out.append(paint_with(sheet(rows, .004), 'carbon'))
        for i in range(3):
            y = -1.965 + i * .056
            rows = []
            for d, dz in ((0, .008), (.026, -.002), (.05, -.03)):
                rows.append([Vector((s * x, y + d, (sh.hit((s * x, y + d, 2), (0, 0, -1))[0] or Vector((0, 0, .8))).z + dz)) for x in np.linspace(.15, .47, 7)])
            out.append(paint_with(sheet(rows, .004), 'carbon'))
    return out


def aero(sh):
    out = []
    # splitter: follows the nose seen from above, one hand's width further out
    nose = []
    for x in np.linspace(-.985, .985, 41):
        p, _ = sh.hit((x, -4, .20), (0, 1, 0))
        nose.append((x, (p.y if p and p.y < -1.6 else -1.80) - .075 + .02 * (abs(x) > .93)))
    out.append(paint_with(plate(nose + [(.985, -1.93), (.72, -1.80), (-.72, -1.80), (-.985, -1.93)], .072, .016, 'splitter', .004), 'carbon'))
    out.append(paint_with(plate([(x * .97, y + .045) for x, y in nose] + [(.95, -1.9), (-.95, -1.9)], .088, .055, 'chin', .006), 'black'))
    for s in (-1, 1):
        out.append(paint_with(flat([(-2.33, .075), (-1.95, .075), (-1.95, .20), (-2.10, .215), (-2.30, .13)], s * .985, .008), 'carbon'))
        for z0, l in ((.33, .34), (.47, .27)):            # dive planes
            rows = []
            for k in np.linspace(0, 1, 9):
                y = -2.12 + k * l
                p, n = sh.hit((s * 2, y, z0 + k * .10), (-s, 0, 0))
                if not p:
                    p = Vector((s * .95, y, z0 + k * .1))
                w = .085 * math.sin(math.pi * min(1, .25 + k * .72)) + .012
                rows.append([p + Vector((-s * .01, 0, 0)), p + Vector((s * w * .5, 0, .004)), p + Vector((s * w, 0, .022))])
            out.append(paint_with(sheet(rows, .005), 'carbon'))
        # side blade with a fin
        out.append(paint_with(plate([(s * .80, -1.10), (s * .99, -1.09), (s * 1.035, -.98), (s * 1.035, .86), (s * 1.0, .95), (s * .80, .95)], .070, .016, 'skirt', .004), 'carbon'))
        out.append(paint_with(flat([(.62, .08), (.94, .08), (.94, .30), (.86, .30)], s * 1.022, .007), 'carbon'))
        out.append(paint_with(flat([(-1.08, .08), (-.86, .08), (-.94, .19), (-1.07, .21)], s * 1.022, .007), 'carbon'))
    # rear wing: swan necks, main plane, flap, end plates
    main, flap = wing_section(.30, .11, .07), wing_section(.115, .10, .08)
    Y, Z = 1.80, 1.235
    span = np.linspace(-.90, .90, 25)
    out.append(paint_with(blade(main, [(x, Y - .02 * math.cos(x * 1.6), Z - .018 * (1 - (x / .9) ** 2), 7, 1) for x in span], 'mainplane'), 'wing'))
    out.append(paint_with(blade(flap, [(x, Y + .275, Z + .052 - .010 * (1 - (x / .9) ** 2), 30, 1) for x in span], 'flap'), 'wing'))
    for s in (-1, 1):
        o = flat([(Y - .055, Z - .16), (Y + .30, Z - .20), (Y + .405, Z - .16), (Y + .405, Z + .135), (Y + .33, Z + .145), (Y - .02, Z + .075), (Y - .055, Z + .03)], s * .905, .010, 'endplate')
        out.append(paint_with(o, 'paint'))
        x = s * .33
        p, _ = sh.hit((x, 1.52, 3), (0, 0, -1))
        zb = (p.z if p else 1.0) - .03
        neck = [(1.40, zb), (1.42, zb + .10), (1.50, zb + .235), (1.62, Z + .095), (1.75, Z + .115), (1.90, Z + .085), (2.00, Z + .025), (1.965, Z + .015), (1.88, Z + .040), (1.76, Z + .060), (1.67, Z + .035), (1.60, Z - .06), (1.575, zb + .06), (1.585, zb)]
        out.append(paint_with(flat(neck, x, .012, 'neck'), 'carbon'))
    # diffuser: a rising floor with strakes
    rows = [[Vector((x, y, z)) for x in np.linspace(-.80, .80, 9)] for y, z in ((1.42, .085), (1.70, .11), (1.95, .19), (2.155, .30))]
    out.append(paint_with(sheet(rows, .010), 'carbon'))
    for x in (-.80, -.52, -.26, .26, .52, .80):
        out.append(paint_with(flat([(1.45, .072), (2.14, .072), (2.175, .12), (2.175, .285), (1.95, .19), (1.7, .115)], x, .008), 'carbon'))
    rows = [[Vector((x, y, z)) for x in np.linspace(-.80, .80, 9)] for y, z in ((2.04, .325), (2.13, .318), (2.19, .30))]
    out.append(paint_with(sheet(rows, .012), 'carbon'))
    return out


def lamps(sh):
    out = []
    for s in (-1, 1):
        # three projectors in the pocket and a light guide along its brow
        for x, y, z, r in ((.50, -2.215, .618, .030), (.605, -2.150, .650, .034), (.715, -2.055, .684, .034)):
            g = lib.lathe([(0, 0), (r * .55, .003), (r * .72, .0)], 24, name='bulb')
            c = lib.lathe([(r * .72, -.006), (r * .80, .004), (r * 1.02, .020), (r * 1.10, .020), (r * 1.12, -.03), (0, -.03)], 32, name='reflector')
            for o, m in ((g, 'lamp'), (c, 'lens')):
                o.data.transform(Matrix.Translation((s * x, y, z)) @ Matrix.Rotation(s * math.radians(14), 4, 'Z') @ Matrix.Rotation(math.radians(90), 4, 'X'))
                out.append(paint_with(smooth(o, 40), m))
        path = [(s * x, y, z) for x, y, z in ((.40, -2.265, .604), (.50, -2.245, .594), (.62, -2.185, .622), (.74, -2.09, .660), (.82, -1.99, .690), (.845, -1.95, .725))]
        out.append(paint_with(tube(path, .0065, 8, 'drl'), 'drl'))
        rows = []
        for x in np.linspace(.668, .945, 9):
            q, _ = sh.hit((s * x, 4, .722), (0, -1, 0))
            y = (q.y if q else 1.95) - .030
            rows.append([Vector((s * x, y, z)) for z in (.703, .710, .735, .742)])
        out.append(paint_with(sheet(rows, .012), 'tail'))
    out.append(paint_with(lib.box(.13, .012, .055, (0, 2.10, .345), 0, .006), 'rain'))
    for x in (-.13, .13):                                 # twin pipes in the rear mesh
        p = lib.lathe([(.040, -.12), (.046, 0), (.050, .002), (.050, -.12)], 32)
        p.data.transform(Matrix.Translation((x, 2.10, .645)) @ Matrix.Rotation(math.radians(-90), 4, 'X'))
        out.append(paint_with(smooth(p, 40), 'pipe'))
    return out


def fittings(sh):
    out = []
    for at, rot in (((.36, -2.30, .19), 0), ((-.52, 2.12, .47), math.pi)):          # tow straps
        o = lib.torus(.030, .007, (0, 0, 0), 28, 8)
        o.data.transform(Matrix.Translation(at) @ Matrix.Rotation(rot, 4, 'Z') @ Matrix.Rotation(math.radians(90), 4, 'Y'))
        out.append(paint_with(smooth(o), 'tow'))
    p, _ = sh.hit((.30, .22, 3), (0, 0, -1))
    top = p.z if p else 1.19
    out.append(paint_with(tube([(.30, .22, top - .01), (.30, .24, top + .10), (.30, .29, top + .30)], [.006, .004, .0015], 8), 'black'))
    # roof scoop
    rows = []
    for k in np.linspace(0, 1, 9):
        y = -.02 + k * .46
        q, _ = sh.hit((0, y, 3), (0, 0, -1))
        zz = (q.z if q else 1.19)
        w, h = .13 * (1 - k * .55), .065 * (1 - k) ** .7
        rows.append([Vector((w * math.cos(a), y, zz - .004 + max(0, h * math.sin(a)))) for a in np.linspace(math.pi, 0, 15)])
    out.append(paint_with(sheet(rows, .005), 'carbon'))
    # one tall wiper
    out.append(paint_with(tube([(.02, -1.70, .845), (.035, -1.60, .885), (.06, -1.05, 1.060)], [.009, .008, .005], 8), 'black'))
    out.append(paint_with(tube([(.055, -1.62, .872), (.09, -1.20, 1.012), (.105, -.80, 1.105)], [.006, .008, .005], 6), 'black'))
    for s in (-1, 1):                                    # bonnet pins
        for x, y in ((.62, -2.0), (.55, -1.80)):
            q, n = sh.hit((s * x, y, 3), (0, 0, -1))
            if q:
                o = lib.lathe([(0, .006), (.010, .006), (.013, .002), (.016, 0), (.016, -.004)], 16)
                o.data.transform(Matrix.Translation(q) @ n.to_track_quat('Z', 'Y').to_matrix().to_4x4())
                out.append(paint_with(smooth(o), 'steel'))
    return out


# ---- wheels ----------------------------------------------------------------------------------------------------
def wheel(R, W, rim, name):
    """A slick on a forged centre-lock rim, axle along X, outer face at +X. Origin at the hub."""
    parts = []
    turn = Matrix.Rotation(math.radians(90), 4, 'Y')          # lathe axis z -> +x
    h = W / 2
    prof = [(rim - .004, -h * .80), (rim + .010, -h * .86), (rim + .030, -h * .97), (rim + .065, -h * 1.02), (R - .030, -h * .985), (R - .010, -h * .90), (R - .002, -h * .76), (R, -h * .5), (R, 0)]
    prof = prof + [(r, -z) for r, z in prof[::-1][1:]]
    prof = lib.arc_profile(prof, 4)
    n = 96
    o = lib.lathe(prof, n, name=name + '_tyre')
    uv = o.data.uv_layers.new(name='UVMap')               # u goes round, v runs bead to bead
    run = np.concatenate([[0], np.cumsum([math.dist(a, b) for a, b in zip(prof, prof[1:])])])
    run /= run[-1]
    vi = np.array([l.vertex_index for l in o.data.loops])
    ring, seg = vi // n, vi % n
    U = seg / n
    li = 0
    out = np.zeros((len(vi), 2), np.float32)
    for p in o.data.polygons:
        us = U[p.loop_start:p.loop_start + p.loop_total].copy()
        if us.max() - us.min() > .5:
            us[us < .5] += 1
        out[p.loop_start:p.loop_start + p.loop_total, 0] = us
        out[p.loop_start:p.loop_start + p.loop_total, 1] = run[ring[p.loop_start:p.loop_start + p.loop_total]]
        li += 1
    uv.data.foreach_set('uv', out.ravel())
    o.data.transform(turn)
    parts.append(paint_with(smooth(o, 60), 'tyre'))
    # barrel
    b = lib.lathe([(rim + .004, h * .84), (rim + .006, h * .80), (rim - .006, h * .78), (rim - .012, h * .60), (rim - .030, h * .30), (rim - .034, -h * .5), (rim - .010, -h * .78), (rim + .004, -h * .84)], 72)
    modify(b, 'SOLIDIFY', thickness=.006, offset=1)
    b.data.transform(turn)
    parts.append(paint_with(smooth(b, 40), 'rim'))
    lipr = lib.lathe([(rim + .008, h * .85), (rim + .004, h * .885), (rim - .010, h * .88), (rim - .013, h * .74)], 72)
    lipr.data.transform(turn)
    parts.append(paint_with(smooth(lipr, 50), 'rim'))
    # ten forked spokes
    face = h * .80
    for k in range(10):
        a0 = k * math.tau / 10
        for side in (-1, 1):
            st = [(.045, face - .055, .000, .016, .030), (.085, face - .040, .004, .0125, .026), (.135, face - .024, .013, .0095, .022), (.185, face - .014, .024, .0085, .020), (rim - .006, face - .012, .034, .0100, .024)]
            vs, fs = [], []
            for r, x, off, w, t in st:
                for dx, dw in ((0, -.62), (0, .62), (-t * .35, 1), (-t, .8), (-t, -.8), (-t * .35, -1)):
                    c = side * off + dw * w
                    vs.append((x + dx, r * math.cos(a0) - c * math.sin(a0), r * math.sin(a0) + c * math.cos(a0)))
            m = 6
            for i in range(len(st) - 1):
                fs += [(i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j) for j in range(m)]
            fs += [tuple(range(m)), tuple((len(st) - 1) * m + j for j in range(m))]
            q = new_mesh('spoke', vs, fs)
            lib.fix_normals(q)
            modify(q, 'BEVEL', width=.0022, segments=2, limit_method='ANGLE')
            parts.append(paint_with(smooth(q, 45), 'rim'))
    hub = lib.lathe([(0, face - .035), (.050, face - .035), (.058, face - .045), (.062, face - .075), (.062, face - .12)], 48)
    hub.data.transform(turn)
    parts.append(paint_with(smooth(hub, 40), 'rim'))
    nut = lib.lathe([(0, face - .020), (.018, face - .020), (.020, face - .006), (.030, face - .004), (.036, face - .012), (.038, face - .040)], 12)
    nut.data.transform(turn)
    parts.append(paint_with(smooth(nut, 25), 'nut'))
    w = lib.join(parts, name)
    # the brake stays still while the wheel turns, so it is a part of its own
    br = []
    d = lib.lathe([(.075, .010), (.180, .010), (.186, .006), (.186, -.006), (.180, -.010), (.075, -.010)], 64)
    d.data.transform(turn)
    br.append(paint_with(smooth(d, 30), 'disc'))
    bell = lib.lathe([(0, .035), (.060, .035), (.074, .020), (.078, .0)], 40)
    bell.data.transform(turn)
    br.append(paint_with(smooth(bell, 40), 'steel'))
    v, f = [], []
    A = np.radians(np.linspace(-35, 35, 13))
    for a in A:
        for r, x in ((.118, .034), (.196, .034), (.206, .022), (.206, -.022), (.196, -.034), (.118, -.034)):
            v.append((x, r * math.sin(a), r * math.cos(a)))
    m = 6
    for i in range(len(A) - 1):
        f += [(i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j) for j in range(m)]
    f += [tuple(range(m)), tuple((len(A) - 1) * m + j for j in range(m))]
    c = new_mesh('caliper', v, f)
    lib.fix_normals(c)
    modify(c, 'BEVEL', width=.004, segments=2, limit_method='ANGLE')
    br.append(paint_with(smooth(c, 40), 'caliper'))
    return w, lib.join(br, name.replace('wheel', 'brake'))


def build():
    body = donor()
    whole = {o.name: o.copy() for o in body['paint'] + body['carbon']}
    for k, o in whole.items():
        o.data = o.data.copy()
        bpy.context.collection.objects.link(o)
    sh = Shell(list(whole.values()) + body['screen'] + body['glass'])
    extra = openings(body)
    for o in body['paint'] + body['carbon']:
        refine(o, whole[o.name.split('.')[0]] if o.name.split('.')[0] in whole else whole[o.name])
    for o in whole.values():
        bpy.data.objects.remove(o, do_unlink=True)
    extra += louvres(sh) + aero(sh) + lamps(sh) + fittings(sh)
    groups = {}
    for o in [q for os_ in body.values() for q in os_] + extra:
        groups.setdefault(o.data.materials[0].name, []).append(o)
    for k, os_ in groups.items():
        lib.join(os_, 'body_' + k)
    for o in bpy.data.objects:
        if o.name.startswith('body_'):
            p = lib.coords(o)
            p[:, 2] -= LOWER * np.clip(p[:, 2] / .12 - .35, 0, 1)
            o.data.vertices.foreach_set('co', p.ravel())
            o.data.update()
    for k, parts in gt_cabin.build(tube).items():
        for o, m in parts:
            paint_with(o, m)
        o = lib.join([o for o, _ in parts], k)
        if k in ('cabin', 'driver'):
            o.data.transform(Matrix.Translation((0, 0, -LOWER)))
    fw, fb = wheel(FR, .300, .236, 'wheel_f')
    rw, rb = wheel(RR, .315, .236, 'wheel_r')
    return fw, fb, rw, rb


def stand(fw, fb, rw, rb):
    """Copies of the wheels on their axles, for looking at the car in Blender only."""
    for w, b, y, r, x in ((fw, fb, FRONT, FR, .880), (rw, rb, REAR, RR, .875)):
        for s in (-1, 1):
            for src in (w, b):
                o = src.copy()
                bpy.context.collection.objects.link(o)
                o['preview'] = 1
                o.location = (s * x, y, r)
                if s < 0:
                    o.rotation_euler = (0, 0, math.pi)
        for src in (w, b):
            src.hide_render = True
    # hands on the wheel and arms to the shoulders
    turn = Matrix.Translation(gt_cabin.WHEEL_AT - Vector((0, 0, LOWER))) @ gt_cabin.FACE @ Matrix.Rotation(math.radians(90 - gt_cabin.WHEEL_TILT), 4, 'X')
    for k in ('steer', 'glove_l', 'glove_r'):
        o = bpy.data.objects[k].copy()
        bpy.context.collection.objects.link(o)
        o['preview'] = 1
        o.matrix_world = turn
        bpy.data.objects[k].hide_render = True
    for s in (-1, 1):
        wrist = turn @ Vector((s * .212, -.052, .086))
        elbow, shoulder = Vector((-s * .285, -.235, .50)), Vector((-s * .185, .10, .685))
        for k, a, b in (('forearm', wrist, elbow), ('upperarm', elbow, shoulder)):
            o = bpy.data.objects[k].copy()
            bpy.context.collection.objects.link(o)
            o['preview'] = 1
            o.matrix_world = Matrix.Translation(a) @ (b - a).to_track_quat('Z', 'Y').to_matrix().to_4x4()
    for k in ('forearm', 'upperarm'):
        bpy.data.objects[k].hide_render = True


if __name__ == '__main__':
    stand(*build())
    print('FORGE gt', {o.name: lib.tris(o) for o in bpy.data.objects if o.type == 'MESH' and not o.get('preview')})
    bpy.ops.wm.save_as_mainfile(filepath=OUT)
