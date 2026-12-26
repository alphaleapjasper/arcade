"""Glowguard's own pieces, from its key art: five brass lantern towers on carved stone (three levels each),
the stone gate, the crystal shrine, cobbles, fence and bridge. One unit is one board cell.
Usage: blender -b -P tools/forge/garden.py -- <name>. Same masks as arch.py (r occlusion, g wear, b random)."""
import math
import os
import random
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Matrix, Vector, noise
import lib
from lib import TAU, arc_profile, box, lathe, torus

NAMES = ['tower_pulse', 'tower_arc', 'tower_frost', 'tower_mortar', 'tower_lance', 'gate', 'shrine', 'cobbles', 'fence', 'bridge']


def put(o, at=(0, 0, 0), yaw=0.0, tilt=0.0, roll=0.0):
    o.data.transform(Matrix.Translation(at) @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Rotation(tilt, 4, 'X') @ Matrix.Rotation(roll, 4, 'Y'))
    return o


def block(w, d, h, seed, rough=.05, round_=.22):
    """One hand-cut stone: a softened box with an uneven face."""
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    lib.activate(o)
    lib.modify(o, 'SUBSURF', subdivision_type='SIMPLE', levels=3, render_levels=3)
    p, s = lib.coords(o), Vector((seed * 3.7, seed * 1.3, seed * .7))
    m = min(w, d, h)
    for i, v in enumerate(p):
        q = Vector(v) * 2
        r = max(abs(q.x), abs(q.y), abs(q.z)) / max(q.length, 1e-6)
        k = 1 - round_ + round_ * r                                   # corners pulled in
        x = Vector((v[0] * w * k, v[1] * d * k, v[2] * h * k))
        n = noise.noise(x * (1.4 / m) + s) * rough * m + noise.noise(x * (4.5 / m) + s) * rough * .45 * m
        p[i] = x + q.normalized() * n
    o.data.vertices.foreach_set('co', p.ravel())
    o.data.update()
    return o


def course(r, z, h, n, seed, depth=.13, gap=.012):
    """A ring of blocks."""
    out, rnd, a = [], random.Random(seed), random.Random(seed).random()
    cuts = sorted((i + rnd.uniform(-.16, .16)) / n * TAU for i in range(n))
    for i in range(n):
        a0, a1 = cuts[i], cuts[(i + 1) % n] + (TAU if i == n - 1 else 0)
        mid, w = (a0 + a1) / 2 + a, (a1 - a0) * r - gap
        b = block(w * 1.02, depth * rnd.uniform(.92, 1.1), h - gap * .6, seed * 31 + i)
        rr = r - depth * .42 + rnd.uniform(-.006, .008)
        out.append(put(b, (math.cos(mid) * rr, math.sin(mid) * rr, z + h / 2), mid + math.pi / 2))
    return out


def plinth(level, r=.41, seed=1):
    """The carved stone base: more courses, and squarer work, with each level."""
    st, z = [], 0.0
    st += course(r + .035, -.03, .12, 11, seed, .16)
    z = .09
    for k in range(1 + level):
        st += course(r - .03 - k * .028, z, .115, 10 - k, seed + 5 + k)
        z += .115
    top = lathe([(0, z - .06), (r - .10 - level * .02, z - .06), (r - .075 - level * .02, z), (r - .08 - level * .02, z + .028), (r - .11 - level * .02, z + .036), (0, z + .036)], 10, phase=.2)
    lib.modify(top, 'BEVEL', width=.008, segments=2)
    st.append(top)
    rnd = random.Random(seed + 40)
    for i in range(6):       # stones fallen at the foot
        a, s = rnd.random() * TAU, rnd.uniform(.05, .10)
        st.append(put(block(s * 1.4, s, s * .8, seed + 60 + i, .12, .5), (math.cos(a) * (r + .07), math.sin(a) * (r + .07), s * .22), rnd.random() * TAU, rnd.uniform(-.3, .3)))
    return st, z + .036


def crystal(h, r, seed, n=6):
    """A pointed quartz."""
    rnd = random.Random(seed)
    o = lathe([(0, 0), (r * .55, .0), (r, h * .16), (r * .92, h * .72), (0, h)], n, phase=rnd.random())
    p = lib.coords(o)
    for i, v in enumerate(p):
        if v[2] > h * .5:
            p[i][0] += .12 * r
    o.data.vertices.foreach_set('co', p.ravel())
    return o


def lantern(z, r, h, sides=6, trim=1.0, roof=1.0, seed=1):
    """A glazed brass lantern standing at height z. Returns (brass parts, glass, crystal, top height)."""
    br = [lathe(arc_profile([(0, z), (r * 1.12, z), (r * 1.2, z + .012), (r * 1.16, z + .03), (r * 1.0, z + .042), (r * 1.06, z + .06), (r * .98, z + .072), (0, z + .072)], 3), 48)]
    z0, z1 = z + .07, z + .07 + h
    for i in range(sides):
        a = i / sides * TAU
        x, y = math.cos(a) * r, math.sin(a) * r
        post = lathe(arc_profile([(0, z0), (.017, z0), (.012, z0 + .02), (.010, z0 + h * .5), (.0125, z0 + h * .52), (.010, z0 + h * .55), (.012, z1 - .02), (.017, z1), (0, z1)], 2), 10)
        br.append(put(post, (x, y, 0)))
        # a pointed arch in each pane, and a rail across its foot
        b = (i + .5) / sides * TAU
        half, ap = r * math.sin(math.pi / sides), r * math.cos(math.pi / sides)
        for s in (-1, 1):
            pts = [(s * half * .86 * math.cos(t), h - .012 - .055 * (1 - math.sin(t))) for t in [k / 6 * math.pi / 2 for k in range(7)]]
            for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
                L = math.dist((x0, y0), (x1, y1))
                o = box(L + .004, .008, .008, (0, 0, 0), bevel=0)
                o.data.transform(Matrix.Translation(((x0 + x1) / 2, 0, (y0 + y1) / 2)) @ Matrix.Rotation(-math.atan2(y1 - y0, x1 - x0), 4, 'Y'))
                br.append(put(o, (math.cos(b) * ap, math.sin(b) * ap, z0), b + math.pi / 2))
        br.append(put(box(half * 1.9, .009, .012, bevel=.002), (math.cos(b) * ap, math.sin(b) * ap, z0 + h * .13), b + math.pi / 2))
    br.append(lathe(arc_profile([(0, z1 - .006), (r * 1.0, z1 - .006), (r * 1.17, z1 + .008), (r * 1.2, z1 + .022), (r * 1.08, z1 + .036), (0, z1 + .036)], 3), 48))
    top = z1 + .036
    dome = arc_profile([(r * 1.04, top), (r * 1.0, top + .03 * roof), (r * .74, top + .085 * roof), (r * .4, top + .118 * roof), (r * .22, top + .132 * roof), (r * .24, top + .15 * roof), (r * .12, top + .162 * roof), (0, top + .165 * roof)], 4)
    br.append(lathe([(0, top - .004)] + dome, 48))
    for i in range(sides):    # ribs down the dome
        a = i / sides * TAU
        for (r0, y0), (r1, y1) in zip(dome[:17], dome[1:18]):
            L = math.dist((r0, y0), (r1, y1))
            if L < 1e-4:
                continue
            o = box(.010, L + .003, .008, bevel=0)
            o.data.transform(Matrix.Translation((0, (r0 + r1) / 2, (y0 + y1) / 2)) @ Matrix.Rotation(math.atan2(y1 - y0, r1 - r0), 4, 'X'))
            br.append(put(o, (0, 0, 0), a))
    for i in range(int(18 * trim)):
        a = i / int(18 * trim) * TAU
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5, radius=.007, location=(math.cos(a) * r * 1.19, math.sin(a) * r * 1.19, z1 + .015))
        o = bpy.context.object
        lib.activate(o)
        bpy.ops.object.transform_apply()
        br.append(o)
    glass = lathe([(r * .93, z0), (r * .93, z1)], sides, phase=0)
    core = [put(crystal(h * .82, r * .36, seed), (0, 0, z0 + .01))] + [put(crystal(h * (.34 + .1 * k), r * .2, seed + k + 1), (math.cos(k * 2.1) * r * .42, math.sin(k * 2.1) * r * .42, z0), k, .18) for k in range(3)]
    return br, [glass], core, top + .165 * roof


def finial(z, r, spike=.0):
    out = [lathe(arc_profile([(0, z), (r * .55, z), (r * .35, z + r * .5), (r * .6, z + r * .8), (r, z + r * 1.6), (r * .72, z + r * 2.4), (0, z + r * 2.7)], 4), 24)]
    if spike:
        out.append(lathe([(0, z + r * 2.5), (r * .3, z + r * 2.5), (r * .12, z + r * 2.5 + spike * .6), (0, z + r * 2.5 + spike)], 12))
    return out


def tower(kind):
    out = []
    for lv in range(3):
        st, z = plinth(lv, .41 if kind != 'mortar' else .43, 3 + lv * 7 + len(kind))
        g = 1 + lv * .07
        ice, extra = [], []
        if kind == 'pulse':
            br, gl, co, top = lantern(z, .165 * g, .30 * g, trim=1 + lv * .5, seed=2)
            br += finial(top, .045 * g)
            lens = lathe(arc_profile([(0, 0), (.062, 0), (.07, .02), (.058, .05), (.064, .075), (.05, .08), (.046, .05), (0, .05)], 3), 28)      # the eye it fires from, facing -y
            br.append(put(lens, (0, -.15 * g, z + .07 + .17 * g), 0, math.pi / 2))
            for s in range(lv):
                br.append(torus(.21 * g + s * .035, .009, (0, 0, z + .10 + .25 * g + s * .05), 56, 8))
        elif kind == 'arc':
            br, gl, co, top = lantern(z, .155 * g, .23 * g, trim=1, roof=.55, seed=3)
            for k in range(3 + lv):
                br.append(torus((.125 - k * .017) * g, .014, (0, 0, top + .012 + k * .036), 48, 10))
            hi = top + .036 * (3 + lv)
            br.append(lathe([(0, top - .02), (.05, top - .02), (.034, hi), (0, hi)], 20))
            extra.append(orb(.052 * g, (0, 0, hi + .05 * g)))
            for i in range(3 + lv):
                a = i / (3 + lv) * TAU
                pts = [Vector((math.cos(a) * (.16 + .075 * math.sin(t * 2.6)) * g, math.sin(a) * (.16 + .075 * math.sin(t * 2.6)) * g, z + .30 * g + t * .30 * g)) for t in [k / 10 for k in range(11)]]
                br.append(tube(pts, [.011 - .004 * k / 10 for k in range(11)]))
                extra.append(orb(.024 * g, pts[-1]))
        elif kind == 'frost':
            br, gl, co, top = lantern(z, .165 * g, .26 * g, trim=1, roof=.6, seed=4)
            rnd = random.Random(4)
            ice.append(put(crystal(.27 * g + lv * .05, .062 * g, 9), (0, 0, top - .02)))
            for i in range(5 + lv * 2):
                a = i / (5 + lv * 2) * TAU
                ice.append(put(crystal(rnd.uniform(.10, .19) * g, .034 * g, 20 + i), (math.cos(a) * .055, math.sin(a) * .055, top - .02), a, 0, rnd.uniform(.35, .7)))
            for i in range(22):      # icicles from the rim
                a, L = rnd.random() * TAU, rnd.uniform(.03, .10)
                ice.append(lathe([(0, 0), (.009, 0), (.005, -L * .6), (0, -L)], 6, at=(math.cos(a) * .19 * g, math.sin(a) * .19 * g, z + .09 + .26 * g)))
        elif kind == 'mortar':
            br, gl, co, top = lantern(z, .215 * g, .17 * g, sides=8, trim=1.4, roof=.22, seed=5)
            t = lathe(arc_profile([(0, -.05), (.085, -.05), (.108, -.01), (.10, .05), (.088, .16), (.094, .20), (.112, .215), (.115, .25), (.084, .25), (.078, .10), (0, .06)], 4), 40)
            br.append(put(t, (0, .015, top + .045), 0, .72))
            for k, zz in enumerate((.05, .12, .17)[:1 + lv]):
                br.append(put(torus(.099, .008, (0, 0, zz), 40, 8), (0, .015, top + .045), 0, .72))
            for s in (-1, 1):
                br.append(put(lathe([(0, -.012), (.052, -.012), (.052, .012), (0, .012)], 20), (s * .105, 0, top + .05), 0, 0, math.pi / 2))
        else:
            br, gl, co, top = lantern(z, .125 * g, .42 * g, trim=1, roof=1.15, seed=6)
            br += finial(top, .034 * g, .14 + lv * .05)
            for k in range(1 + lv):
                br.append(torus(.142 * g + k * .02, .008, (0, 0, z + .07 + .42 * g * (.5 + k * .16)), 48, 8))
            lens = lathe(arc_profile([(0, 0), (.04, 0), (.05, .02), (.036, .05), (.03, .05), (.028, .03), (0, .03)], 3), 24)
            br.append(put(lens, (0, -.115 * g, z + .07 + .33 * g), 0, math.pi / 2))
        if lv == 2:      # a master's lantern: gilded leaves round the foot
            for i in range(12):
                a = i / 12 * TAU
                leaf = lathe([(0, 0), (.022, .02), (.018, .05), (0, .085)], 6)
                leaf.data.transform(Matrix.Diagonal((1, .3, 1, 1)))
                br.append(put(leaf, (math.cos(a) * .24, math.sin(a) * .24, z + .004), a + math.pi / 2, .45))
        for name, objs, ang in (('stone', st, 50), ('brass', br, 40), ('glass', gl, 10), ('crystal', co, 10), ('ice', ice, 10), ('orb', extra, 180)):
            if objs:
                o = lib.join(objs, f'{name}{lv}')
                if name == 'stone':
                    lib.decimate(o, 5600 + lv * 1300)
                out.append(lib.smooth(o, ang))
        print(f'PIVOT {kind}{lv} {z:.3f} {top:.3f}')
    return out


def orb(r, at):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=14, radius=r, location=at)
    o = bpy.context.object
    lib.activate(o)
    bpy.ops.object.transform_apply()
    return o


def tube(pts, radii, sides=8):
    """A tapering tube through points."""
    verts, faces = [], []
    up = Vector((0, 0, 1))
    for i, p in enumerate(pts):
        d = (Vector(pts[min(i + 1, len(pts) - 1)]) - Vector(pts[max(i - 1, 0)])).normalized()
        x = d.cross(up if abs(d.z) < .95 else Vector((1, 0, 0))).normalized()
        y = d.cross(x)
        verts += [Vector(p) + (x * math.cos(k / sides * TAU) + y * math.sin(k / sides * TAU)) * radii[i] for k in range(sides)]
    for i in range(len(pts) - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    faces += [tuple(range(sides))[::-1], tuple(range(len(verts) - sides, len(verts)))]
    o = lib.new_mesh('tube', verts, faces)
    lib.fix_normals(o)
    return o


def arch(r, y, w, seed, n=11, lift=0.0):
    """Wedge stones over an opening."""
    out = []
    for i in range(n):
        a = math.pi * (i + .5) / n
        b = block(w, w * 1.05, math.pi * r / n * .95, seed + i, .06, .16)
        b.data.transform(Matrix.Translation((math.cos(a) * r, y, lift + math.sin(a) * r)) @ Matrix.Rotation(-a, 4, 'Y'))
        out.append(b)
    return out


def ivy(paths, seed, leaves=240, size=.034):
    """Climbing stems with small leaves, along given paths. Returns (stems, leaves)."""
    rnd, stems, V, F = random.Random(seed), [], [], []
    for pts in paths:
        P = [Vector(p) + Vector((rnd.uniform(-.02, .02), rnd.uniform(-.02, .02), rnd.uniform(-.02, .02))) for p in pts]
        stems.append(tube(P, [.008 * (1 - .6 * i / len(P)) for i in range(len(P))], 6))
        for _ in range(leaves // len(paths)):
            t = rnd.random() * (len(P) - 1)
            i = min(int(t), len(P) - 2)
            c = P[i].lerp(P[i + 1], t - i) + Vector((rnd.gauss(0, .032), rnd.gauss(0, .032), rnd.gauss(0, .032)))
            d, s = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(-.3, .7))).normalized(), size * rnd.uniform(.6, 1.3)
            x = d.cross(Vector((rnd.random(), rnd.random(), 1))).normalized()
            n = d.cross(x) * .22
            k = len(V)
            V += [c, c + (d * .35 + x * .55) * s + n * s, c + (d * .75 + x * .34) * s, c + d * 1.15 * s - n * s, c + (d * .75 - x * .34) * s, c + (d * .35 - x * .55) * s + n * s]
            F += [(k, k + 1, k + 2, k + 3), (k, k + 3, k + 4, k + 5)]
    return stems, [lib.new_mesh('leaves', V, F)]


def gate():
    """Where the Gloom comes in: two stone piers and a ring of wedge stones under ivy."""
    st = []
    for s in (-1, 1):
        for k in range(5):
            st.append(put(block(.27 - k * .008, .32 - k * .008, .148, 10 + k + s * 7, .05), (s * .50, 0, .07 + k * .152), .04 * s * (-1) ** k))
        st.append(put(block(.36, .40, .09, 40 + s, .05), (s * .50, 0, .84)))
    st += arch(.50, 0, .23, 60, 11, .87)
    st.append(put(block(.22, .30, .26, 90, .05), (0, 0, 1.42)))
    p1 = [(-.64, -.12, 0), (-.62, -.17, .4), (-.60, -.14, .8), (-.52, -.14, 1.1), (-.3, -.13, 1.4), (0, -.13, 1.56), (.25, -.12, 1.46)]
    p2 = [(.62, .16, 0), (.63, .17, .5), (.62, .10, .9), (.5, -.1, 1.2), (.38, -.13, 1.36)]
    stems, leaves = ivy([p1, p2], 5, 420)
    return [lib.smooth(lib.decimate(lib.join(st, 'stone'), 7000), 50), lib.join(stems, 'stem'), lib.join(leaves, 'leaf')]


def shrine():
    """The core's shrine: a ringed dais, an ivy arch behind it and two waystones."""
    st = course(.66, -.03, .10, 17, 3, .2) + course(.52, .06, .09, 14, 4, .2)
    d = lathe([(0, .08), (.40, .08), (.42, .10), (.42, .15), (.40, .162), (.30, .162), (.29, .15), (0, .15)], 40)
    st.append(d)
    for s in (-1, 1):
        for k in range(4):
            st.append(put(block(.15, .17, .20, 30 + k + s * 9, .05), (s * .47, .30, .10 + k * .20), .05 * s * (-1) ** k))
        st.append(put(block(.17, .15, .46, 70 + s, .06, .3), (s * .70, -.22, .20), s * .3))
    st += arch(.47, .30, .15, 80, 11, .86)
    p1 = [(-.55, .22, 0), (-.56, .2, .4), (-.55, .2, .85), (-.42, .2, 1.15), (-.15, .2, 1.36), (.15, .2, 1.36), (.42, .2, 1.15), (.54, .2, .85), (.56, .2, .4)]
    p2 = [(.56, .38, 0), (.55, .4, .6), (.5, .4, .95), (.3, .4, 1.25), (0, .4, 1.38), (-.3, .38, 1.25)]
    stems, leaves = ivy([p1, p2], 8, 620)
    br = [torus(.40, .016, (0, 0, .165), 72, 10), torus(.30, .010, (0, 0, .17), 64, 8)]
    for s in (-1, 1):
        b, g, c, _ = lantern(.44, .045, .09, 4, .5, .5, 3)
        br += [put(o, (s * .70, -.22, 0)) for o in b]
    big = [put(crystal(.52, .125, 11, 7), (0, 0, -.26))] + [put(crystal(.24, .06, 12 + k), (math.cos(k * 2.09) * .12, math.sin(k * 2.09) * .12, -.24), k * 2.09, 0, .32) for k in range(3)]
    return [lib.smooth(lib.decimate(lib.join(st, 'stone'), 12000), 50), lib.join(stems, 'stem'), lib.join(leaves, 'leaf'), lib.smooth(lib.join(br, 'brass')), lib.smooth(lib.join(big, 'crystal'), 10)]


def cobbles():
    """Twelve worn river stones, tops at z = 0."""
    out = []
    for i in range(12):
        r = random.Random(i)
        w, d, h = r.uniform(.19, .28), r.uniform(.17, .23), .12
        o = block(w, d, h, 100 + i, .10, .30)
        lib.modify(o, 'SMOOTH', iterations=9, factor=.6)
        o.data.transform(Matrix.Translation((0, 0, -h / 2 + .012)))
        o.name = o.data.name = f'cobble{i}'
        lib.decimate(o, 150)
        out.append(lib.smooth(o, 80))
    return out


def fence():
    """A weathered garden fence, one bay of 1.5 units, and its post."""
    r, bay = random.Random(2), []
    for z in (.20, .50):
        b = box(1.56, .035, .07, (0, .02, z), bevel=.006, tilt=(r.uniform(-.04, .04), r.uniform(-.015, .015)))
        bay.append(b)
    for i in range(7):
        h = .68 + r.uniform(-.06, .06)
        b = box(.095, .026, h, bevel=.004)
        p = lib.coords(b)
        for k, v in enumerate(p):       # pointed tops, worn uneven
            if v[2] > h - .01:
                p[k][2] -= abs(v[0]) * 1.1 + r.uniform(0, .008)
        b.data.vertices.foreach_set('co', p.ravel())
        bay.append(put(b, (-.65 + i * .217, -.018, .02), 0, r.uniform(-.03, .03), r.uniform(-.04, .04)))
    post = box(.085, .085, .84, bevel=.012)
    return [lib.smooth(lib.join(bay, 'bay')), lib.smooth(lib.join([post, put(box(.12, .12, .03, bevel=.008), (0, 0, .84))], 'post'))]


def bridge():
    """A small arched plank bridge, 2.4 long along x."""
    r, w = random.Random(3), []
    rise = lambda x: .24 * math.cos(x / 1.2 * math.pi / 2)
    for i in range(17):
        x = -1.15 + i * .144
        w.append(put(box(.128, .78 + r.uniform(-.03, .03), .035, bevel=.006), (x, r.uniform(-.01, .01), rise(x)), r.uniform(-.02, .02), 0, .24 * math.pi / 2.4 * math.sin(x / 1.2 * math.pi / 2)))
    for s in (-1, 1):
        w.append(tube([(x, s * .36, rise(x) + .40) for x in [-1.1 + k * .22 for k in range(11)]], [.024] * 11))
        w.append(tube([(x, s * .33, rise(x) - .03) for x in [-1.2 + k * .24 for k in range(11)]], [.04] * 11))
        for x in (-1.05, -.52, 0, .52, 1.05):
            w.append(box(.045, .045, .46, (x, s * .36, rise(x)), bevel=.006))
    return [lib.smooth(lib.join(w, 'wood'))]


if __name__ == '__main__':
    name = sys.argv[sys.argv.index('--') + 1]
    lib.reset()
    made = tower(name[6:]) if name.startswith('tower_') else globals()[name]()
    lib.bake_masks(made, samples=20, distance=.28, ground=False, pieces=True)
    lib.export(made, name)
