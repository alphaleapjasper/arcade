"""What stands round the Skyline Ring: garages, grandstand, start gantry, footbridge, marshal post, camera tower, video wall,
light mast. Each stands on the origin with +X along the road and +Y facing it. Shading is baked into the vertices.
Run through build.mjs: node tools/forge/build.mjs ringside"""
import math
import os
import sys
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402
from lib import box, smooth  # noqa: E402

NAMES = ['people', 'garage', 'stand', 'gantry', 'bridge', 'marshal', 'tower', 'screen', 'mast']
P = {}


def add(m, o):
    P.setdefault(m, []).append(o)
    return o


def b(m, w, d, h, at, rot=0, bevel=.015, tilt=(0, 0)):
    return add(m, box(w, d, h, at, rot, bevel, tilt))


def bar(m, a, c, r=.05, n=6):
    a, c = Vector(a), Vector(c)
    o = lib.lathe([(r, 0), (r, (c - a).length)], n)
    o.data.transform(Matrix.Translation(a) @ (c - a).to_track_quat('Z', 'Y').to_matrix().to_4x4())
    return add(m, smooth(o, 40))


def pane(m, w, h, at, face='y', u=(0, 1), v=(0, 1)):
    """An upright sheet with its picture mapped once across, facing +Y, -Y, +X or -X."""
    x, y, z = at
    if face in ('y', '-y'):
        s = -1 if face == 'y' else 1
        vs = [(x - s * w / 2, y, z), (x + s * w / 2, y, z), (x + s * w / 2, y, z + h), (x - s * w / 2, y, z + h)]
    else:
        s = 1 if face == 'x' else -1
        vs = [(x, y - s * w / 2, z), (x, y + s * w / 2, z), (x, y + s * w / 2, z + h), (x, y - s * w / 2, z + h)]
    o = lib.new_mesh('pane', vs, [(0, 1, 2, 3)])
    uv = o.data.uv_layers.new(name='UVMap')
    for li, k in enumerate(((u[0], v[0]), (u[1], v[0]), (u[1], v[1]), (u[0], v[1]))):
        uv.data[li].uv = k
    return add(m, o)


def truss(m, a, c, size=.6, r=.035, step=1.2):
    """A square lattice girder between two points."""
    a, c = Vector(a), Vector(c)
    d = (c - a)
    L = d.length
    d.normalize()
    up = Vector((0, 0, 1)) if abs(d.z) < .9 else Vector((0, 1, 0))
    s = d.cross(up).normalized() * size / 2
    t = s.cross(d).normalized() * size / 2
    K = [s + t, s - t, -s - t, -s + t]
    for k in K:
        bar(m, a + k, c + k, r)
    n = max(1, round(L / step))
    for i in range(n):
        p, q = a + d * L * i / n, a + d * L * (i + 1) / n
        for j in range(4):
            bar(m, p + K[j], q + K[(j + 1) % 4], r * .6, 5)


def garage():
    W, D = 36, 14
    F = D / 2                                     # the front, toward the pit lane
    b('grey', W, D, .25, (0, 0, -.1))
    b('white', W, .4, 11, (0, -F + .2, 0))
    for x in (-W / 2 + .15, W / 2 - .15):
        b('white', .3, D, 11, (x, 0, 0))
    b('dark', W - .6, D - 1.4, .2, (0, -.4, 4.3))
    for i in range(3):                            # three garages
        cx = -12 + i * 12
        for x in (cx - 5.6, cx + 5.6):
            b('white', .8, 1.0, 4.3, (x, F - .5, 0))
        b('white', 12, 1.0, .75, (cx, F - .5, 3.75))
        half = i == 1
        if half:                                  # one shut, its shutter ribbed
            for k in range(18):
                b('shutter', 10.4, .10, .19, (cx, F - .9, .02 + k * .207), 0, .02)
        else:
            for k in range(5):
                b('shutter', 10.4, .10, .19, (cx, F - .9, 2.75 + k * .207), 0, .02)
            pane('glowroom', 10.4, 3.7, (cx, -1.5, .05), 'y')
            b('dark', 10.6, 6.5, .06, (cx, 2.0, .15))
            for x in (-4.4, -3.5, 3.6, 4.5):
                b(('red', 'blue', 'dark', 'metal')[int(x) % 4], .8, .65, 1.05, (cx + x, -.4, .2), 0, .03)
            for x in (-3.0, 3.0):
                for k in range(4):
                    t = lib.torus(.24, .10, (cx + x, .6, .35 + k * .21), 20, 8)
                    add('rubber', smooth(t))
            b('lampcool', 7.5, .25, .06, (cx, 3.5, 3.95), 0, 0)
        b('lampwarm', .5, .16, .10, (cx, F + .05, 4.05), 0, .02)
    b('white', W, 3.2, .32, (0, F + .9, 4.45))    # the balcony
    b('dark', W, .12, .35, (0, F + 2.45, 4.45))
    for k in range(37):
        bar('metal', (-W / 2 + k, F + 2.35, 4.77), (-W / 2 + k, F + 2.35, 5.85), .022, 5)
    for z in (5.15, 5.5, 5.87):
        bar('metal', (-W / 2, F + 2.35, z), (W / 2, F + 2.35, z), .025, 6)
    # glazed lounge, set back
    for k in range(13):
        b('dark', .14, .22, 3.3, (-W / 2 + .2 + k * (W - .4) / 12, F - .9, 4.75), 0, .01)
    for z in (4.75, 6.4, 7.95):
        b('dark', W - .3, .20, .12, (0, F - .9, z), 0, .01)
    pane('window', W - .4, 3.2, (0, F - .98, 4.8), 'y', (0, 9), (0, 1))
    pane('glowlounge', W - .6, 3.0, (0, F - 5.0, 4.8), 'y')
    b('white', W + .1, D + 4.6, .5, (0, 1.6, 8.05), 0, .05)
    for i in range(3):
        pane('banner', 11.4, 1.35, (-12 + i * 12, F + 3.96, 8.55 - .0), 'y', (0, 1), (i / 3, (i + 1) / 3))
        b('dark', 11.6, .12, 1.5, (-12 + i * 12, F + 3.86, 8.50), 0, .02)
    b('grey', W - 6, 5, 1.5, (0, -2, 8.55))
    for x in (-13, -5, 4, 12):
        b('metal', 1.8, 1.4, 1.1, (x, 1.6, 8.55), 0, .05)
    for x in (-15, 0, 15):
        bar('metal', (x, -3, 10), (x, -3, 13.5), .03, 6)


def stand():
    W, rows = 40, 13
    for i in range(rows):                         # terrace steps
        b('concrete', W, .86, .42 + i * .43, (0, 5.4 - i * .82, 0), 0, .01)
    for i in range(rows):
        for sec in range(4):
            x0 = -W / 2 + 1.1 + sec * 9.75
            m = 'seat' if (i + sec) % 5 else 'seat2'
            for k in range(16):
                x = x0 + k * .54
                y, z = 5.25 - i * .82, .42 + i * .43
                add(m, box(.44, .40, .05, (x, y, z + .38), 0, 0))
                add(m, box(.44, .05, .36, (x, y - .20, z + .42), 0, 0, (math.radians(10), 0)))
    for x in (-W / 2 + .1, W / 2 - .1):
        b('concrete', .2, rows * .82 + .4, 1.0, (x, .5, 0))
    b('concrete', W, .25, 7.2, (0, -5.6, 0))
    b('concrete', W, .3, 1.15, (0, 6.0, 0), 0, .02)
    pane('banner', W - .4, .95, (0, 6.17, .12), 'y', (0, 3), (.34, .66))
    bar('metal', (-W / 2, 6.0, 1.55), (W / 2, 6.0, 1.55), .03)
    for k in range(6):                            # the roof on raking columns
        x = -W / 2 + 1 + k * (W - 2) / 5
        bar('metal', (x, -5.2, 0), (x, -5.2, 9.6), .16, 10)
        truss('metal', (x, -5.2, 9.2), (x, 7.0, 10.6), .7, .045, 1.4)
        bar('metal', (x, -5.2, 6.2), (x, -.5, 9.6), .07, 8)
    rows_ = [[Vector((x, y, 9.75 + (y + 6) * .115 + .10 * math.sin(x * 9))) for x in np.linspace(-W / 2, W / 2, 161)] for y in (-6.2, 7.6)]
    o = lib.new_mesh('roof', [p for r in rows_ for p in r], [(i, i + 1, 161 + i + 1, 161 + i) for i in range(160)])
    lib.modify(o, 'SOLIDIFY', thickness=.05, offset=0)
    add('roof', smooth(o, 60))
    b('dark', W + .1, .14, .9, (0, 7.65, 10.75), 0, .02)
    pane('banner', W - 1, .8, (0, 7.74, 10.8), 'y', (0, 3), (0, .33))
    for k in range(8):
        b('lampwarm', .7, .25, .12, (-W / 2 + 2.5 + k * 5, 3.5, 9.95), 0, .02)


def gantry():
    L, R = -12.7, 9.5                             # left of the road is +Y here
    for y in (12.7, -9.5):
        truss('metal', (0, y, 0), (0, y, 7.4), .8, .06, 1.3)
        b('concrete', 1.4, 1.4, .5, (0, y, -.1))
    truss('metal', (0, 13.1, 7.0), (0, -9.9, 7.0), .9, .06, 1.4)
    b('dark', .30, 21.6, 1.7, (-.62, 1.6, 6.15), 0, .03)
    pane('gantryface', 21.4, 1.6, (-.78, 1.6, 6.2), '-x')
    b('dark', .30, 21.6, 1.7, (.62, 1.6, 6.15), 0, .03)
    pane('gantryback', 21.4, 1.6, (.78, 1.6, 6.2), 'x')
    b('dark', .42, 6.4, 1.15, (-.75, 0, 4.95), 0, .04)   # the start lights
    for i in range(5):
        for j in range(2):
            y, z = 2.4 - i * 1.2, 5.28 + j * .5
            h = lib.lathe([(.20, 0), (.215, .16), (.205, .16), (.195, .02), (0, .02)], 24)
            h.data.transform(Matrix.Translation((-.97, y, z)) @ Matrix.Rotation(-math.pi / 2, 4, 'Y'))
            add('dark', smooth(h))
            c = lib.lathe([(0, .05), (.10, .042), (.19, .02)], 24)
            c.data.transform(Matrix.Translation((-.97, y, z)) @ Matrix.Rotation(-math.pi / 2, 4, 'Y'))
            uv = c.data.uv_layers.new(name='UVMap')
            uv.data.foreach_set('uv', np.tile(((i + .5) / 5, (j + .5) / 2), len(c.data.loops)).astype(np.float32))
            add('startlamp', smooth(c))


def bridge():
    Y = 17.5
    for y in (Y, -Y):
        for x in (-1.3, 1.3):
            b('concrete', .7, .9, 6.3, (x, y, -.4), 0, .04)
        b('concrete', 3.8, 1.2, .6, (0, y, 5.8), 0, .04)
    b('dark', 3.4, Y * 2 + 2.4, .45, (0, 0, 6.35), 0, .03)
    for x in (-1.75, 1.75):
        b('dark', .16, Y * 2 + 2.4, 2.0, (x, 0, 6.2), 0, .02)
        for k in range(15):
            y = -Y - 1 + k * (Y * 2 + 2) / 14
            bar('metal', (x, y, 8.1), (x, y, 9.3), .03, 6)
        bar('metal', (x, -Y - 1, 9.3), (x, Y + 1, 9.3), .035)
    for i in range(3):
        for x, f in ((-1.86, '-x'), (1.86, 'x')):
            pane('banner', 11.4, 1.8, (x, -12 + i * 12, 6.3), f, (0, 1), (i / 3, (i + 1) / 3))
    for k in range(4):
        b('lampwarm', .3, .6, .08, (0, -12 + k * 8, 6.28), 0, .01)


def marshal():
    b('concrete', 3.2, 2.4, .25, (0, 0, -.05))
    for x in (-1.4, 1.4):
        for y in (-1, 1):
            b('metal', .08, .08, 2.6, (x, y, .2), 0, 0)
    b('orange', 3.0, 2.2, 1.0, (0, 0, .2), 0, .02)
    b('dark', 2.8, 2.0, .9, (0, 0, .32), 0, 0)
    b('roof', 3.4, 2.7, .10, (0, .1, 2.75), 0, .02, (math.radians(-5), 0))
    b('dark', .75, .14, .75, (1.2, 1.35, 2.0), 0, .03)
    pane('flagpanel', .62, .62, (1.2, 1.43, 2.06), 'y')
    b('red', .16, .16, .5, (-1.1, 1.25, .2), 0, .05)


def tower():
    truss('metal', (0, 0, 0), (0, 0, 5.6), 1.6, .045, 1.4)
    b('metal', 2.4, 2.4, .10, (0, 0, 5.6), 0, .01)
    for x in (-1.15, 1.15):
        for y in (-1.15, 1.15):
            bar('metal', (x, y, 5.6), (x, y, 6.75), .025)
    for z in (6.2, 6.75):
        for a, c in (((-1.15, -1.15), (1.15, -1.15)), ((1.15, -1.15), (1.15, 1.15)), ((1.15, 1.15), (-1.15, 1.15)), ((-1.15, 1.15), (-1.15, -1.15))):
            bar('metal', (*a, z), (*c, z), .025)
    b('dark', .35, .9, .4, (0, .5, 6.9), 0, .04)
    bar('dark', (0, .4, 5.7), (0, .4, 6.9), .05)
    b('suitdark', .45, .3, .95, (0, -.35, 5.7), 0, .12)
    h = lib.torus(.09, .08, (0, -.32, 6.85), 16, 10)
    add('skin', smooth(h))


def screen():
    for x in (-3.6, 3.6):
        truss('metal', (x, 0, 0), (x, 0, 3.4), .6, .05, 1.1)
        b('concrete', 1.6, 2.6, .7, (x, 0, -.1), 0, .04)
    b('dark', 9.4, .7, 5.4, (0, 0, 3.1), 0, .05)
    pane('bigscreen', 9.0, 5.06, (0, .37, 3.27), 'y')


def mast():
    o = lib.lathe([(.26, 0), (.12, 22), (0, 22)], 14)
    add('metal', smooth(o, 50))
    b('concrete', 1.4, 1.4, .5, (0, 0, -.1))
    b('metal', 3.6, .16, .16, (0, 0, 21.2), 0, .02)
    b('metal', 3.6, .16, .16, (0, 0, 20.3), 0, .02)
    for i in range(5):
        for z in (20.35, 21.25):
            b('dark', .52, .24, .46, (-1.5 + i * .75, .25, z), 0, .03, (math.radians(-24), 0))
            q = pane('floodlight', .44, .38, (-1.5 + i * .75, .40, z + .02), 'y')
            q.data.transform(Matrix.Translation((0, 0, 0)))


def people():
    """Six simple figures for the stands and the pit lane. Vertex colour: r shade, g which part (0 skin, .25 hair, .5 top, .75 legs, 1 shoes)."""
    import gt_cabin
    cap = gt_cabin.capsule

    def person(name, legs, arms, lean=0.0, hat=False, hip=.92):
        H = Vector((0, 0, hip))
        ch = H + Vector((0, lean * .5, .48))
        head = ch + Vector((0, lean * .3 + .02, .26))
        bits = [(.5, cap(H + Vector((0, 0, .02)), ch, .135, .165, 9)), (.5, cap(ch + Vector((-.15, 0, 0)), ch + Vector((.15, 0, 0)), .075, .075, 7)), (0, cap(ch, head, .05, .05, 6)), (0, cap(head, head + Vector((0, .015, .06)), .088, .098, 9)),
                (.25 if not hat else .5, cap(head + Vector((0, -.02, .055)), head + Vector((0, -.01, .085)), .099, .100, 9))]
        if hat:
            bits.append((.5, box(.17, .16, .02, head + Vector((0, .13, .07)), 0, 0)))
        for s, (knee, foot) in zip((-1, 1), legs):
            a = H + Vector((s * .09, 0, 0))
            bits += [(.75, cap(a, knee, .085, .06, 7)), (.75, cap(knee, foot, .058, .045, 7)), (1, box(.09, .25, .08, foot + Vector((0, .06, -.07)), 0, .01))]
        for s, (elbow, hand) in zip((-1, 1), arms):
            a = ch + Vector((s * .20, 0, .01))
            bits += [(.5, cap(a, elbow, .055, .045, 6)), (0, cap(elbow, hand, .04, .033, 6)), (0, cap(hand, hand + Vector((0, .03, .02)), .042, .038, 5))]
        for part, o in bits:
            c = o.data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
            z = lib.coords(o)[:, 2]
            v = np.ones((len(z), 4), np.float32)
            v[:, 0] = np.clip(.45 + z / 2.2, .4, 1)
            v[:, 1] = part
            c.data.foreach_set('color', v.ravel())
        o = lib.join([o for _, o in bits], name)
        lib.modify(o, 'DECIMATE', ratio=.55)
        smooth(o, 60)
        o.data.materials.clear()
        o.data.materials.append(bpy.data.materials.new(name))
        return o
    V = Vector
    sit = [(V((-.11, .42, .90)), V((-.12, .44, .48))), (V((.11, .42, .90)), V((.12, .44, .48)))]
    up = [(V((-.10, .03, .50)), V((-.11, 0, .08))), (V((.10, .02, .50)), V((.12, .02, .08)))]
    return [person('sit0', sit, [(V((-.27, .12, 1.13)), V((-.10, .30, 1.00))), (V((.27, .12, 1.13)), V((.10, .30, 1.00)))], .04), person('sit1', sit, [(V((-.28, .10, 1.13)), V((-.16, .30, 1.22))), (V((.26, .08, 1.10)), V((.13, .30, .98)))], .10, True),
            person('cheer', up, [(V((-.33, .08, 1.62)), V((-.27, .10, 1.92))), (V((.34, .05, 1.60)), V((.30, .12, 1.88)))]), person('stand0', up, [(V((-.27, .02, 1.13)), V((-.24, .10, .90))), (V((.27, .02, 1.13)), V((.24, .12, .90)))]),
            person('film', up, [(V((-.24, .22, 1.30)), V((-.07, .34, 1.52))), (V((.24, .22, 1.30)), V((.07, .34, 1.52)))], .02, True), person('crew', up, [(V((-.31, .05, 1.14)), V((-.12, .16, 1.10))), (V((.31, .05, 1.14)), V((.12, .16, 1.10)))], 0, True)]


RECIPES = dict(people=people, garage=garage, stand=stand, gantry=gantry, bridge=bridge, marshal=marshal, tower=tower, screen=screen, mast=mast)

if __name__ == '__main__':
    name = sys.argv[-1]
    lib.reset()
    objs = RECIPES[name]() if name == 'people' else []
    if name != 'people':
        RECIPES[name]()
    for m, os_ in P.items():
        o = lib.join(os_, m)
        for i, p in enumerate(o.data.polygons):
            p.material_index = 0
        o.data.materials.clear()
        o.data.materials.append(bpy.data.materials.new(m))
        objs.append(o)
    # shade the whole thing together: panes let light by
    baked = [] if name == 'people' else objs
    clear = ('window', 'glow', 'banner')
    for o in objs:
        o.hide_render = o.name.startswith(clear)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 32
    sc.world = bpy.data.worlds.new('w')
    sc.world.light_settings.distance = 9
    bpy.ops.mesh.primitive_plane_add(size=120)
    g = bpy.context.object
    for o in baked:
        o.data.color_attributes.new('Color', 'BYTE_COLOR', 'POINT')
        o.data.color_attributes.active_color_index = 0
        lib.activate(o)
        was = o.hide_render
        o.hide_render = False
        bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
        o.hide_render = was
    bpy.data.objects.remove(g, do_unlink=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.hide_render = False
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(lib.TMP, name + '.glb'), export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_animations=False,
                              export_materials='EXPORT', export_image_format='NONE', export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_texcoords=True, export_normals=True)
    print(f'FORGE {name}:', sum(lib.tris(o) for o in objs), 'triangles', len(objs), 'materials')
