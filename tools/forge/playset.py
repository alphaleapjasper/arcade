"""What the toys fight over, at their size: one unit is one square of the board, about six centimetres. Steel nuts, painted
building blocks, tins, alphabet cubes, sugar, pencils, rules, bricks, sticks and enamel badges.
Run: node tools/forge/build.mjs playset"""
import math
import os
import sys
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402
from lib import TAU, box, fine_lathe, lathe, modify, new_mesh, smooth, torus  # noqa: E402

NAMES = ['nut', 'blocks', 'tin', 'abc', 'sugar', 'pencil', 'rule', 'brick', 'stick', 'badge']


def move(o, at=(0, 0, 0), rot=(0, 0, 0)):
    o.data.transform(Matrix.Translation(at) @ Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X'))
    return o


def name(o, n):
    o.name = o.data.name = n
    return o


def nut():
    """A big steel nut on a square washer."""
    n, hole = 96, .235
    prof = []
    vs, fs = [], []
    H0, H1 = .13, .70

    def outer(a, k):                                   # hexagon with the corners turned off top and bottom
        h = .435 / math.cos((a + TAU / 12) % (TAU / 6) - TAU / 12)
        return min(h, .468 + .10 * k)
    rows = [(hole + .035, H0, 0), ('o', H0, .15), ('o', H0 + .045, 1), ('o', H1 - .045, 1), ('o', H1, .15), (hole + .045, H1, 0), (hole, H1 - .045, 0)]
    turns = 26
    rows += [(hole + .016 * (i % 2), H1 - .045 - (H1 - H0 - .05) * i / turns, 0) for i in range(1, turns)]
    for r, z, k in rows:
        for j in range(n):
            a = TAU * j / n
            q = outer(a, k) if r == 'o' else r + (.0 if k else .008 * math.sin(a))
            vs.append((q * math.cos(a), q * math.sin(a), z))
    m = len(rows)
    for i in range(m):
        for j in range(n):
            a, b = i * n + j, i * n + (j + 1) % n
            c, d = ((i + 1) % m) * n + (j + 1) % n, ((i + 1) % m) * n + j
            fs.append((a, b, c, d))
    o = new_mesh('nut', vs, fs)
    lib.fix_normals(o)
    smooth(o, 28)
    w = box(.96, .96, .12, (0, 0, 0), 0, .03)
    del prof
    return [name(lib.join([o, smooth(w, 30)], 'steel'), 'steel')]


def blocks():
    """Two painted wooden bricks, one across the other."""
    a = box(.92, .92, .44, (0, 0, 0), 0, .035)
    b = box(.90, .43, .40, (0, -.235, .445), .03, .035)
    c = box(.90, .43, .40, (0, .235, .445), -.02, .035)
    return [name(smooth(a, 30), 'paintA'), name(smooth(b, 30), 'paintB'), name(smooth(c, 30), 'paintC')]


def tin():
    body = fine_lathe([(0, 0), (.40, 0), (.43, .02), (.43, .05), (.415, .07), (.415, .20), (.425, .215), (.415, .23), (.415, .46), (.425, .475), (.415, .49), (.415, .60), (.43, .615), (0, .615)], 72, .03)
    lid = fine_lathe([(.445, .60), (.45, .61), (.45, .69), (.43, .71), (.16, .725), (.10, .74), (.06, .75), (.06, .78), (.10, .80), (.11, .83), (.08, .86), (0, .87)], 72, .03)
    return [name(smooth(lib.join([smooth(body, 40), smooth(lid, 40)], 'steel'), 40), 'steel')]


def abc():
    """An alphabet cube: a raised frame and a letter on every face (its uv says which part of the face you see)."""
    s, k = .43, .335
    vs, fs, uv, mat = [], [], [], []
    axes = [((1, 0, 0), (0, 1, 0)), ((-1, 0, 0), (0, -1, 0)), ((0, 1, 0), (-1, 0, 0)), ((0, -1, 0), (1, 0, 0)), ((0, 0, 1), (1, 0, 0)), ((0, 0, -1), (1, 0, 0))]
    faces = []
    for f, (n, u) in enumerate(axes):
        n, u = Vector(n), Vector(u)
        v = n.cross(u)
        q = lambda a, b, h: n * (s - h) + u * a + v * b + Vector((0, 0, s))  # noqa: E731
        b0 = len(vs)
        vs += [q(-k, -k, .028), q(k, -k, .028), q(k, k, .028), q(-k, k, .028)]
        faces.append((b0, f))
    body = box(s * 2, s * 2, s * 2, (0, 0, 0), 0, 0)
    modify(body, 'BEVEL', width=.045, segments=3)
    for n, u in axes:                                  # sink the panels
        n, u = Vector(n), Vector(u)
        t = box(k * 2, k * 2, .20, (0, 0, -.10), 0, .012)
        t.data.transform(Matrix.Translation(n * (s + .10 - .03) + Vector((0, 0, s))) @ n.to_track_quat('Z', 'Y').to_matrix().to_4x4())
        lib.activate(body)
        m = body.modifiers.new('b', 'BOOLEAN')
        m.operation, m.object, m.solver = 'DIFFERENCE', t, 'EXACT'
        bpy.ops.object.modifier_apply(modifier='b')
        bpy.data.objects.remove(t, do_unlink=True)
    face = new_mesh('letter', [v for v in vs], [(b, b + 1, b + 2, b + 3) for b, _ in faces])
    lay = face.data.uv_layers.new(name='UVMap')
    for p in face.data.polygons:
        f = faces[p.index][1]
        for li, (a, b) in zip(p.loop_indices, ((0, 0), (1, 0), (1, 1), (0, 1))):
            lay.data[li].uv = (f + a * .999, b)
    return [name(smooth(body, 30), 'wood'), name(face, 'letter')]


def lump(w, seed):
    o = box(w, w, w, (0, 0, 0), 0, 0)
    modify(o, 'SUBSURF', subdivision_type='SIMPLE', levels=4, render_levels=4)
    p = lib.coords(o)
    c = np.array([0, 0, w / 2])
    for i, v in enumerate(p):
        d = v - c
        e = np.sort(np.abs(d))[1] / (w / 2)
        q = Vector((v[0] * 17 + seed, v[1] * 17, v[2] * 17))
        p[i] = c + d * (1 - .055 * max(0, e - .72) / .28 + .020 * noise.noise(q) + .014 * noise.noise(q * 2.7))
    o.data.vertices.foreach_set('co', p.ravel())
    o.data.update()
    return lib.decimate(smooth(o, 60), 420)


def sugar():
    out = []
    for i in range(8):
        x, y, z = (i & 1) - .5, ((i >> 1) & 1) - .5, i >> 2
        o = lump(.415, i * 3)
        move(o, (x * .435, y * .435, z * .418), (0, 0, .10 * math.sin(i * 7.1)))
        out.append(o)
    return [name(lib.join(out, 'sugar'), 'sugar')]


def pencil():
    L = 2.94
    hexa = lathe([(.115, 0), (.115, L - .55)], 6)
    cone = lathe([(.112, L - .56), (.115, L - .53), (.030, L - .10)], 24)
    lead = lathe([(.030, L - .10), (.004, L), (0, L)], 12)
    band = fine_lathe([(.120, -.20), (.124, -.18), (.116, -.15), (.124, -.12), (.116, -.09), (.124, -.06), (.116, -.02), (.120, .01)], 24, .02)
    rub = lathe([(0, -.40), (.085, -.39), (.105, -.35), (.108, -.20), (0, -.20)], 24)
    out = []
    for o, n, a in ((hexa, 'paintA', 20), (cone, 'wood', 40), (lead, 'dark', 40), (band, 'steel', 40), (rub, 'rubber', 50)):
        move(o, (-L / 2 + .2, 0, .115), (0, math.pi / 2, 0))
        out.append(name(smooth(o, a), n))
    return out


def rule():
    o = box(2.98, .50, .035, (0, 0, 0), 0, .008)
    t = []
    for i in range(48):
        h = .20 if i % 8 == 0 else .13 if i % 4 == 0 else .08
        t.append(box(.008, h, .002, (-1.44 + i * .0612, .245 - h / 2, .0348), 0, 0))
    return [name(smooth(o, 30), 'steel'), name(lib.join(t, 'dark'), 'dark')]


def one_brick(seed):
    o = box(.965, .46, .34, (0, 0, 0), 0, .02)
    modify(o, 'SUBSURF', subdivision_type='SIMPLE', levels=4, render_levels=4)
    p, n = lib.coords(o), lib.normals(o)
    for i, v in enumerate(p):
        q = Vector((v[0] * 7 + seed, v[1] * 7, v[2] * 7))
        p[i] += n[i] * (.011 * noise.noise(q) + .008 * noise.noise(q * 3.3) - .03 * max(0, noise.noise(q * .7) - .22))
    o.data.vertices.foreach_set('co', p.ravel())
    o.data.update()
    return lib.decimate(smooth(o, 40), 420)


def brick():
    """Four bricks, two across two."""
    out = [move(one_brick(i * 9), at, (0, 0, turn)) for i, (at, turn) in enumerate((((0, -.245, 0), .02), ((0, .245, 0), -.015), ((-.243, 0, .345), math.pi / 2 + .03), ((.247, .01, .345), math.pi / 2 - .02)))]
    return [name(lib.join(out, 'clay'), 'clay')]


def stick():
    o = lathe([(0, 0), (.055, .01), (.075, .10), (.115, 1.6), (.12, 2.90), (.10, 2.94), (0, 2.95)], 20)
    return [name(smooth(move(o, (-1.47, 0, .12), (0, math.pi / 2, 0)), 50), 'wood')]


def badge():
    """An enamel pin: a gold rim round a well of colour. Stands on its edge, facing -Y."""
    rim = fine_lathe([(0, -.030), (.285, -.030), (.31, -.018), (.32, .0), (.31, .030), (.285, .036), (.265, .026), (.262, .008)], 72, .02)
    well = lathe([(0, .016), (.18, .015), (.264, .010)], 72)
    uv = well.data.uv_layers.new(name='UVMap')
    for p in well.data.polygons:
        for li in p.loop_indices:
            c = well.data.vertices[well.data.loops[li].vertex_index].co
            uv.data[li].uv = (c.x / .528 + .5, c.y / .528 + .5)
    out = []
    for o, n in ((rim, 'gold'), (well, 'enamel')):
        out.append(name(smooth(move(o, (0, 0, .34), (math.pi / 2, 0, 0)), 50), n))
    return out


if __name__ == '__main__':
    k = sys.argv[-1]
    lib.reset()
    objs = globals()[k]()
    keep = {o.name: [l for l in o.data.uv_layers] for o in objs}
    lib.bake_masks(objs, samples=28, distance=.35, ground=True, pieces=k in ('sugar', 'brick'))
    del keep
    lib.export(objs, k)
