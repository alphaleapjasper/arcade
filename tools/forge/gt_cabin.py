"""The race car's cockpit: tub, dash, display, switch panels, roll cage, seat, driver, gloves and steering wheel.
A centre-seat car. Same axes as gt.py. Objects come back as (object, material name)."""
import math
import bpy
import numpy as np
from mathutils import Matrix, Vector
import lib
from lib import modify, new_mesh, smooth

EYE = Vector((0, -.27, .955))
WHEEL_AT = Vector((0, -.815, .700))          # hub of the steering wheel
WHEEL_TILT = 22                              # degrees back from upright
DISPLAY = (Vector((0, -1.005, .826)), 14)
FACE = Matrix.Rotation(math.pi, 4, 'Z')        # panels are drawn facing the nose; this turns them to the driver


def uv_planar(o, axes, scale=1.0, name='UVMap'):
    """Simple box mapping in metres so weave and cloth keep one size everywhere."""
    me = o.data
    uv = me.uv_layers.get(name) or me.uv_layers.new(name=name)
    for p in me.polygons:
        n = p.normal
        k = max(range(3), key=lambda i: abs(n[i]))
        a, b = [(1, 2), (0, 2), (0, 1)][k]
        for li in p.loop_indices:
            c = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = (c[a] * scale, c[b] * scale)
    return o


def loft(rows, name='loft', closed=False, thick=0):
    R, C = len(rows), len(rows[0])
    fs = [(i * C + j, i * C + (j + 1) % C, (i + 1) * C + (j + 1) % C, (i + 1) * C + j) for i in range(R - 1) for j in range(C if closed else C - 1)]
    if closed:
        fs += [tuple(range(C))[::-1], tuple((R - 1) * C + j for j in range(C))]
    o = new_mesh(name, [p for r in rows for p in r], fs)
    if thick:
        modify(o, 'SOLIDIFY', thickness=thick, offset=0)
    lib.fix_normals(o)
    return smooth(o, 38)


def capsule(a, b, ra, rb, n=14):
    a, b = Vector(a), Vector(b)
    d = (b - a)
    q = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    L = d.length
    prof = [(0, -ra)] + [(ra * math.sin(t), -ra * math.cos(t)) for t in np.linspace(.3, math.pi / 2, 5)] + [(rb * math.cos(t), L + rb * math.sin(t)) for t in np.linspace(0, 1.27, 5)] + [(0, L + rb)]
    o = lib.lathe(prof, n)
    o.data.transform(Matrix.Translation(a) @ q)
    return o


def merge(parts, voxel, name, smoothing=6):
    """Fuse overlapping shapes into one soft skin."""
    o = lib.join(parts, name)
    modify(o, 'REMESH', mode='VOXEL', voxel_size=voxel, adaptivity=0)
    modify(o, 'SMOOTH', iterations=smoothing, factor=.5)
    return smooth(o, 180)


def dash(tube):
    out = []
    xs = np.linspace(-.80, .80, 33)
    prof = [(-1.72, .855), (-1.45, .862), (-1.22, .862), (-1.08, .852), (-1.030, .838), (-1.012, .815), (-1.020, .775), (-1.045, .720), (-1.075, .655), (-1.10, .580)]
    rows = []
    for x in xs:
        k = min(1, max(0, (abs(x) - .16) / .20))
        k = k * k * (3 - 2 * k)
        hump = .030 * (1 - k)                      # a cowl over the display
        rows.append([Vector((x * (1 - .10 * max(0, (-y - 1.25) / .5)), y + .05 * k - .04 * (abs(x) / .8) ** 2, z + (hump if y > -1.3 and i < 6 else hump * max(0, 1 + (y + 1.3) / .4)) * (1 if i < 7 else .4) - .035 * k)) for i, (y, z) in enumerate(prof)])
    out.append((loft(rows, 'dash', thick=.004), 'cabin_carbon'))
    # display in its hood
    c, tilt = DISPLAY
    turn = Matrix.Translation(c) @ FACE @ Matrix.Rotation(math.radians(90 - tilt), 4, 'X')
    s = new_mesh('display', [(-.098, -.052, 0), (.098, -.052, 0), (.098, .052, 0), (-.098, .052, 0)], [(0, 1, 2, 3)])
    uv = s.data.uv_layers.new(name='UVMap')
    for li, w in zip(range(4), ((0, 0), (1, 0), (1, 1), (0, 1))):
        uv.data[li].uv = w
    s.data.transform(turn)
    out.append((s, 'display'))
    for w, h, at in ((.226, .014, (0, .062, .004)), (.226, .012, (0, -.060, .004)), (.013, .134, (-.1065, .001, .004)), (.013, .134, (.1065, .001, .004))):
        b = lib.box(w, h, .020, (at[0], at[1], at[2] - .014), 0, .003)
        b.data.transform(turn)
        out.append((b, 'cabin_black'))
    b = lib.box(.224, .128, .030, (0, 0, -.034), 0, .004)
    b.data.transform(turn)
    out.append((b, 'cabin_black'))
    # shift lights above it: u holds each lamp's place in the row
    vs, fs, us = [], [], []
    for i in range(12):
        x0, k = -.0935 + i * .017, len(vs)
        ring = [(x0 + .0056 * math.cos(a), .0625 + .0040 * math.sin(a), .0125) for a in np.linspace(0, math.tau, 13)[:-1]]
        vs += ring
        fs.append(tuple(range(k, k + 12)))
        us += [(i + .5) / 12] * 12
    s = new_mesh('leds', vs, fs)
    uv = s.data.uv_layers.new(name='UVMap')
    for li, u in enumerate(us):
        uv.data[li].uv = (u, .5)
    s.data.transform(turn)
    out.append((s, 'leds'))
    # switch panels either side
    rng = np.random.default_rng(4)
    for side in (-1, 1):
        P = Matrix.Translation((side * .335, -.985, .725)) @ Matrix.Rotation(side * math.radians(20), 4, 'Z') @ FACE @ Matrix.Rotation(math.radians(68), 4, 'X')
        b = lib.box(.235, .150, .010, (0, 0, -.010), 0, .004)
        b.data.transform(P)
        out.append((b, 'cabin_panel'))
        for r in range(3):
            for i in range(5):
                x, y = -.088 + i * .044, .046 - r * .046
                kind = (r + i + (side > 0)) % 4
                if kind == 0:                               # round lit button in a guard ring
                    q = lib.lathe([(0, .008), (.0085, .008), (.0095, .006), (.0095, 0)], 20)
                    g = lib.lathe([(.0110, 0), (.0110, .0065), (.0130, .0065), (.0135, 0)], 24)
                    out.append((g, 'cabin_metal'))
                    m = ['key_red', 'key_green', 'key_amber', 'key_blue'][int(rng.integers(4))]
                elif kind == 1:                             # rotary knob
                    q = lib.lathe([(0, .017), (.0085, .017), (.0095, .015), (.0100, .004), (.0125, .003), (.0125, 0)], 16)
                    m = 'cabin_black'
                    t = lib.box(.0016, .010, .001, (0, .004, .0168), 0, 0)
                    t.data.transform(P @ Matrix.Translation((x, y, 0)) @ Matrix.Rotation(rng.uniform(-1.2, 1.2), 4, 'Z'))
                    out.append((t, 'cabin_white'))
                else:                                       # toggle switch
                    q = capsule((0, 0, .002), (0, .006 * (1 if rng.random() > .4 else -1), .017), .0019, .0027, 10)
                    m = 'cabin_metal'
                    g = lib.lathe([(.0030, .004), (.0062, .004), (.0066, 0)], 6)
                    out.append((g, 'cabin_metal'))
                for z in [q] + ([g] if kind != 1 else []):
                    z.data.transform(P @ Matrix.Translation((x, y, 0)))
                out.append((smooth(q, 40), m))
                w = lib.box(.022, .0045, .0004, (x, y - .0185, 0), 0, 0)
                w.data.transform(P)
                out.append((w, 'cabin_label'))
    # vents, a loom of cable and the extinguisher pull
    for side in (-1, 1):
        g = lib.torus(.034, .005, (0, 0, 0), 32, 10)
        P = Matrix.Translation((side * .585, -1.020, .765)) @ Matrix.Rotation(side * math.radians(26), 4, 'Z') @ FACE @ Matrix.Rotation(math.radians(74), 4, 'X')
        g.data.transform(P)
        out.append((smooth(g), 'cabin_metal'))
        for i in range(5):
            f = lib.box(.062, .0022, .014, (0, -.024 + i * .012, -.012), 0, 0, (math.radians(35), 0))
            f.data.transform(P)
            out.append((f, 'cabin_black'))
        pts = [(side * (.47 + .02 * math.sin(k * 2.1)), -1.06 + .02 * math.sin(k * 1.3), .70 - k * .07) for k in range(7)]
        for j in range(3):
            out.append((tube([(x + j * .012, y + .004 * math.sin(j * 9 + z * 30), z) for x, y, z in pts], .0045, 7), 'cabin_black'))
    g = lib.torus(.018, .0035, (0, 0, 0), 24, 8)
    g.data.transform(Matrix.Translation((.185, -.985, .70)) @ Matrix.Rotation(math.radians(80), 4, 'X'))
    out.append((smooth(g), 'key_red'))
    # rear-view monitor under the roof
    M = Matrix.Translation((0, -.60, 1.128)) @ FACE @ Matrix.Rotation(math.radians(100), 4, 'X') @ Matrix.Scale(.80, 4)
    s = new_mesh('rearview', [(-.105, -.032, .008), (.105, -.032, .008), (.105, .032, .008), (-.105, .032, .008)], [(0, 1, 2, 3)])
    uv = s.data.uv_layers.new(name='UVMap')
    for li, w in zip(range(4), ((1, 0), (0, 0), (0, 1), (1, 1))):
        uv.data[li].uv = w                          # mirrored, as a mirror is
    s.data.transform(M)
    out.append((s, 'rearview'))
    b = lib.box(.224, .078, .022, (0, 0, -.0145), 0, .006)
    b.data.transform(M)
    out.append((b, 'cabin_black'))
    out.append((tube([(0, -.61, 1.13), (0, -.58, 1.16), (0, -.54, 1.175)], .007, 8), 'cabin_black'))
    return out


def tub(tube):
    out = []
    floor = loft([[Vector((x, y, .13)) for x in np.linspace(-.80, .80, 5)] for y in (-1.75, -1.1, -.4, .4, .9)], 'floor', thick=.004)
    out.append((floor, 'cabin_black'))
    for s in (-1, 1):
        rows = []
        for y in np.linspace(-1.72, .62, 19):
            k = max(0, min(1, (y + 1.72) / .9))
            rows.append([Vector((s * x, y, z)) for x, z in ((.56, .13), (.60, .30), (.66, .40), (.80, .43), (.835, .55), (.845, .72), (.80 + .04 * k, .845))])
        out.append((loft(rows, 'door', thick=.003), 'cabin_carbon'))
        # padded side intrusion block, door pull, window net bars
        b = lib.box(.055, .70, .20, (s * .80, -.42, .46), 0, .02)
        out.append((smooth(b, 40), 'cabin_foam'))
        out.append((tube([(s * .815, -.86, .71), (s * .775, -.83, .715), (s * .775, -.70, .715), (s * .815, -.67, .71)], .008, 10), 'key_red'))
    wall = loft([[Vector((x, .56 + .02 * math.cos(x * 3), z)) for x in np.linspace(-.80, .80, 9)] for z in (.13, .5, .85, 1.02)], 'bulkhead', thick=.004)
    out.append((wall, 'cabin_carbon'))
    head = loft([[Vector((x, y, 1.168 - .05 * (abs(x) / .62) ** 3 - .02 * (y < -.05))) for x in np.linspace(-.62, .62, 11)] for y in (-.10, .15, .45)], 'headlining', thick=.003)
    out.append((head, 'cabin_black'))
    for x, w in ((-.13, .07), (.0, .09), (.13, .055)):          # pedals
        b = lib.box(w, .008, .11, (x, -1.50, .22), 0, .003, (math.radians(-24), 0))
        out.append((b, 'cabin_metal'))
        out.append((tube([(x, -1.53, .32), (x, -1.60, .46)], .010, 8), 'cabin_black'))
    return out


def cage(tube):
    out, r = [], .0195
    for s in (-1, 1):
        out.append(tube([(s * .780, -1.10, .16), (s * .800, -1.18, .60), (s * .800, -1.16, .845), (s * .765, -.92, .945), (s * .700, -.58, 1.055), (s * .628, -.20, 1.128), (s * .600, .10, 1.140), (s * .600, .40, 1.130)], r, 14))
        out.append(tube([(s * .80, -1.13, .28), (s * .775, -.55, .42), (s * .74, .40, .62)], r, 14))
        out.append(tube([(s * .80, -1.13, .60), (s * .775, -.55, .45), (s * .74, .40, .30)], r, 14))
        out.append(tube([(s * .58, .42, 1.12), (s * .52, .90, .92), (s * .46, 1.30, .74)], r, 12))
    out.append(tube([(-.75, .42, .14), (-.76, .42, .60), (-.70, .42, .92), (-.60, .42, 1.125), (-.30, .42, 1.142), (.30, .42, 1.142), (.60, .42, 1.125), (.70, .42, .92), (.76, .42, .60), (.75, .42, .14)], r, 14))
    out.append(tube([(-.60, .43, 1.11), (.70, .43, .40)], r * .9, 12))
    out.append(tube([(.60, .44, 1.11), (-.70, .44, .40)], r * .9, 12))
    out.append(tube([(-.625, -.19, 1.128), (0, -.21, 1.150), (.625, -.19, 1.128)], r * .9, 12))
    out.append(tube([(-.60, -.17, 1.13), (0, .41, 1.142), (.60, -.17, 1.13)], r * .85, 12))
    pads = [tube([(s * .690, -.56, 1.050), (s * .628, -.20, 1.115), (s * .600, .10, 1.128)], .034, 12) for s in (-1, 1)]
    return [(o, 'cage') for o in out] + [(o, 'cabin_foam') for o in pads]


def seat():
    out, rows = [], []
    # a one-piece carbon shell: base, lumbar, shoulders and head wings
    spine = [(-.42, .245, .19, .05), (-.25, .205, .20, .07), (-.02, .190, .21, .10), (.13, .235, .21, .12), (.21, .36, .215, .13), (.245, .52, .235, .13), (.27, .68, .255, .10), (.295, .82, .215, .07), (.315, .93, .165, .12), (.325, 1.04, .155, .12)]
    for y, z, w, wing in spine:
        row = []
        for t in np.linspace(-1, 1, 17):
            u = abs(t)
            e = max(0, (u - .62) / .38)
            row.append(Vector((math.copysign(w * min(1, u / .72) ** .9, t), y - wing * e ** 1.4 * (1 if z > .3 else .0), z + (wing * e ** 1.4 if z <= .3 else 0))))
        rows.append(row)
    s = loft(rows, 'seat', thick=.010)
    modify(s, 'SUBSURF', levels=1)
    out.append((smooth(s, 60), 'cabin_carbon'))
    pad = [[p + Vector((-p.x * .16, -.022 if p.z > .3 else 0, .022 if p.z <= .3 else 0)) for p in r[2:-2]] for r in rows]
    q = loft(pad, 'pad', thick=.022)
    modify(q, 'SUBSURF', levels=1)
    out.append((smooth(q, 60), 'cabin_cloth'))
    return out


def driver(tube):
    """Body and helmet, seen from outside and in the mirrors; arms and gloves are parts of their own for the wheel."""
    out = []
    torso = [capsule((0, .06, .36), (0, .115, .62), .135, .150, 20), capsule((-.115, .105, .72), (.115, .105, .72), .085, .085, 16), capsule((0, .09, .45), (0, .10, .70), .15, .125, 20), capsule((0, .10, .72), (0, .06, .84), .060, .055, 14)]
    for s in (-1, 1):
        torso += [capsule((s * .095, .02, .315), (s * .125, -.50, .47), .085, .062, 16), capsule((s * .125, -.50, .47), (s * .10, -1.10, .27), .060, .044, 14), capsule((s * .10, -1.10, .27), (s * .10, -1.32, .26), .045, .038, 12)]
    out.append((merge(torso, .011, 'suit', 5), 'suit'))
    # helmet
    n, rows = 40, []
    for i in range(23):
        a = -math.pi / 2 + math.pi * i / 22
        z = math.sin(a)
        ring = []
        for j in range(n):
            b = math.tau * j / n
            c = math.cos(a)
            fwd = max(0, -math.sin(b)) * c                            # toward the nose
            chin = .030 * fwd * max(0, 1 - abs(z + .35) * 1.5)
            x, y = .124 * c * math.cos(b), .152 * c * math.sin(b)
            ring.append(Vector((x, -.02 + .045 + y - chin, .945 + z * (.142 if z > 0 else .128))))
        rows.append(ring)
    h = loft(rows, 'helmet', closed=True)
    out.append((smooth(h, 70), 'helmet'))
    v = []
    for i in range(9):
        a = math.radians(-14 + 38 * i / 8)
        ring = []
        for j in range(25):
            b = math.radians(-90 - 72 + 144 * j / 24)
            c = math.cos(a)
            fwd = max(0, -math.sin(b)) * c
            chin = .030 * fwd * max(0, 1 - abs(math.sin(a) + .35) * 1.5)
            ring.append(Vector((.1275 * c * math.cos(b), .025 + .1555 * c * math.sin(b) - chin - .001, .945 + math.sin(a) * .142)))
        v.append(ring)
    out.append((loft(v, 'visor', thick=.002), 'visor'))
    for s in (-1, 1):                                                 # belts
        rows = [[Vector((s * (.075 + w), y, z)) for w in (-.0375, 0, .0375)] for y, z in ((.21, .80), (.13, .815), (.035, .77), (-.045, .66), (-.075, .54), (-.075, .44))]
        out.append((loft(rows, 'belt', thick=.003), 'belt'))
    b = lib.lathe([(0, .014), (.030, .014), (.036, .008), (.036, 0)], 24)
    b.data.transform(Matrix.Translation((0, -.085, .43)) @ Matrix.Rotation(math.radians(78), 4, 'X'))
    out.append((smooth(b, 40), 'cabin_metal'))
    return out


def steering(tube):
    """The wheel in its own space: face toward +Z, up is +Y, hub at the origin."""
    out = []
    grip = lambda s: [(s * .062, .094, .000), (s * .105, .104, .000), (s * .139, .082, .002), (s * .150, .038, .004), (s * .149, -.012, .004), (s * .139, -.058, .002), (s * .112, -.092, .000), (s * .070, -.098, .000)]  # noqa: E731
    for s in (-1, 1):
        rad = [.0125, .0145, .0165, .0175, .0165, .0165, .0150, .0125]
        g = tube(grip(s), rad, 16, 'grip')
        modify(g, 'SUBSURF', levels=1)
        out.append((smooth(g, 80), 'grip'))
    # carbon body between the grips
    outline = [(-.118, .070), (-.074, .088), (-.040, .066), (.040, .066), (.074, .088), (.118, .070), (.125, .030), (.106, .012), (.106, -.030), (.120, -.060), (.092, -.088), (.050, -.082), (.030, -.070), (-.030, -.070), (-.050, -.082), (-.092, -.088), (-.120, -.060), (-.106, -.030), (-.106, .012), (-.125, .030)]
    n = len(outline)
    b = new_mesh('body', [(x, y, -.012) for x, y in outline] + [(x, y, .010) for x, y in outline], [tuple(range(n)), tuple(range(n, 2 * n))[::-1]] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)])
    lib.fix_normals(b)
    modify(b, 'BEVEL', width=.004, segments=3, limit_method='ANGLE')
    out.append((smooth(b, 30), 'cabin_carbon'))
    keys = [(-.084, .058, 'key_red'), (-.056, .058, 'key_green'), (.056, .058, 'key_blue'), (.084, .058, 'key_amber'), (-.092, .030, 'key_amber'), (.092, .030, 'key_red'), (-.084, -.058, 'key_blue'), (.084, -.058, 'key_green'), (-.056, -.066, 'key_white'), (.056, -.066, 'key_white')]
    for x, y, m in keys:
        q = lib.lathe([(0, .0065), (.0062, .0065), (.0072, .005), (.0072, 0)], 20)
        g = lib.lathe([(.0084, 0), (.0084, .0055), (.0102, .0055), (.0108, 0)], 24)
        for o, k in ((q, m), (g, 'cabin_metal')):
            o.data.transform(Matrix.Translation((x, y, .010)))
            out.append((smooth(o, 40), k))
    for x, y in ((-.064, .010), (.064, .010), (-.064, -.030), (.064, -.030), (0, -.050)):
        q = lib.lathe([(0, .016), (.0088, .016), (.0100, .014), (.0112, .003), (.0145, .002), (.0145, 0)], 14)
        q.data.transform(Matrix.Translation((x, y, .010)))
        out.append((smooth(q, 30), 'cabin_black'))
        t = lib.box(.0017, .011, .0008, (x, y + .004, .0258), 0, 0)
        out.append((t, 'cabin_white'))
    c = lib.lathe([(0, .013), (.026, .013), (.030, .010), (.032, 0)], 32)
    c.data.transform(Matrix.Translation((0, .012, .010)))
    out.append((smooth(c, 30), 'badge'))
    for s in (-1, 1):                                                 # shift paddles behind
        p = new_mesh('paddle', [(s * .055, .050, -.030), (s * .128, .062, -.034), (s * .134, .010, -.034), (s * .060, .004, -.030)], [(0, 1, 2, 3)])
        modify(p, 'SOLIDIFY', thickness=.003, offset=0)
        modify(p, 'BEVEL', width=.001, segments=2)
        lib.fix_normals(p)
        out.append((smooth(p, 30), 'cabin_carbon'))
    col = lib.lathe([(.030, -.012), (.036, -.030), (.030, -.060), (.026, -.220)], 28)
    out.append((smooth(col, 40), 'cabin_black'))
    return out


def glove(s):
    """A gloved hand closed round the rim at three (or nine) o'clock, in the steering wheel's space."""
    # the grip runs up and down at x = s*.150; the palm lies outside it, fingers wrap behind and round, thumb in front
    X, Zc = .150, .004
    P = lambda a, r, y: (s * (X + r * math.cos(a)), y, Zc + r * math.sin(a))  # noqa: E731
    parts = []
    for i, (y, k) in enumerate(((.052, .94), (.030, 1.0), (.008, .98), (-.013, .86))):
        r = .0275
        A = [math.radians(d) for d in (18, -38, -96, -152, -205)]     # knuckle, round the back, tip onto the front
        rr = [.0118 * k, .0112 * k, .0102 * k, .0096 * k, .0088 * k]
        pts = [P(a, r + .002 * (j == 1), y + .0015 * j) for j, a in enumerate(A)]
        for j in range(4):
            parts.append(capsule(pts[j], pts[j + 1], rr[j], rr[j + 1], 12))
    parts += [capsule((s * (X + .032), .050, Zc + .012), (s * (X + .034), -.014, Zc + .012), .0150, .0150, 14),
              capsule((s * (X + .036), .042, Zc + .026), (s * (X + .038), -.018, Zc + .028), .0165, .0170, 14),
              capsule((s * (X + .030), .030, Zc + .036), (s * (X + .036), -.026, Zc + .046), .0150, .0190, 14)]
    th = [(s * (X + .026), .004, Zc + .040), (s * (X + .004), .030, Zc + .036), (s * (X - .014), .053, Zc + .024), (s * (X - .020), .066, Zc + .014)]
    parts += [capsule(th[0], th[1], .0150, .0125, 12), capsule(th[1], th[2], .0122, .0108, 12), capsule(th[2], th[3], .0106, .0092, 12)]
    wrist = (s * (X + .062), -.052, Zc + .082)
    parts += [capsule((s * (X + .036), -.012, Zc + .034), wrist, .0235, .0270, 16)]
    g = merge(parts, .0032, 'glove', 4)
    lib.decimate(g, 9000)
    # the cuff flares over the sleeve
    a, b = Vector((s * (X + .046), -.028, Zc + .052)), Vector(wrist)
    d = (b - a).normalized()
    cuff = lib.lathe([(.0262, .010), (.0300, .020), (.0325, .050), (.0385, .092), (.0405, .096), (.0375, .097), (.0340, .070)], 28)
    cuff.data.transform(Matrix.Translation(a) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4())
    band = lib.lathe([(.0318, .030), (.0345, .031), (.0352, .050), (.0326, .051)], 28)
    band.data.transform(Matrix.Translation(a) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4())
    return [(g, 'glove'), (smooth(cuff, 60), 'glove'), (smooth(band, 60), 'glove_trim')], b


def sleeve(ra, rb, L, name):
    """An arm of the race suit along +Z from the origin, with soft folds."""
    n, m, rows = 28, 34, []
    rng = np.random.default_rng(len(name))
    ph = rng.uniform(0, 6, 8)
    for i in range(m + 1):
        t = i / m
        r = ra + (rb - ra) * t
        row = []
        for j in range(n):
            a = math.tau * j / n
            fold = .0022 * math.sin(t * 38 + 1.8 * math.sin(a + ph[0]) + ph[1]) * (.4 + .6 * math.sin(a * 1 + ph[2]) ** 2) + .0014 * math.sin(t * 71 + 2.2 * math.sin(a * 2 + ph[3]) + ph[4])
            row.append(Vector(((r + fold) * math.cos(a), (r + fold) * math.sin(a), t * L)))
        rows.append(row)
    o = loft(rows, name, closed=True)
    return smooth(o, 80)


def build(tube):
    """@returns {group: [(object, material)]} for the fixed cabin, driver, steering wheel, gloves and sleeves"""
    g = {'cabin': dash(tube) + tub(tube) + cage(tube) + seat(), 'driver': driver(tube), 'steer': steering(tube)}
    for s, k in ((1, 'l'), (-1, 'r')):
        parts, wrist = glove(-s)                    # facing the driver, the wheel's -x is the driver's left
        g['glove_' + k] = parts
        print('WRIST', k, [round(v, 4) for v in wrist])
    g['forearm'] = [(sleeve(.036, .050, .27, 'forearm'), 'suit')]
    g['upperarm'] = [(sleeve(.052, .064, .30, 'upperarm'), 'suit')]
    for k, parts in g.items():
        for o, m in parts:
            if m not in ('display', 'leds', 'rearview'):
                uv_planar(o, None)
    return g
