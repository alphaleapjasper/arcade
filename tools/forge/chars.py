"""Builds the characters on the shared skeleton. Usage: blender -b -P tools/forge/chars.py -- <name>
Surfaces are named by material (bronze, steel, leather, linen, cloth, ash, stone, hair, glow, void, blade);
the game supplies the shaders. Vertex colour carries the same masks as the architecture."""
import math
import os
import random
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
import body
import lib
from body import Surface, copy_weights, inflate, mirrored, plate, plates, region, rigid, shell
from lib import arc_profile, box, fine_lathe, lathe, relief, torus

NAMES = ['warden', 'husk', 'sentinel', 'bellbearer']
TAU = math.pi * 2
rad = math.radians


def solid(o, t=.004):
    return lib.modify(o, 'SOLIDIFY', thickness=t, offset=1)


def stiff(o):
    """Give every loose piece one set of weights, so plates move but never bend."""
    names, w, lab = [g.name for g in o.vertex_groups], body.weights(o), lib.islands(o)
    ids, inv = np.unique(lab, return_inverse=True)
    mean = np.stack([np.bincount(inv, w[:, k]) for k in range(w.shape[1])], 1) / np.bincount(inv)[:, None]
    body.set_weights(o, names, mean[inv])
    return o


def band(surf, z0, z1, off, thick, name, n=64, a0=0.0, a1=TAU, wave=0.0, centre=(0, 0), flare=0.0, reach=.6):
    """A belt-like strip following the body between two heights."""
    rows = 5
    ring = [[surf.around(z0 + (z1 - z0) * j / rows, a0 + (a1 - a0) * i / n, centre, reach)[0] for j in range(rows + 1)] for i in range(n + 1)]
    closed = abs(a1 - a0 - TAU) < 1e-6
    verts, faces = [], []
    for s in (0, 1):
        for i in range(n + 1):
            a = a0 + (a1 - a0) * i / n
            d = Vector((math.sin(a), -math.cos(a), 0))
            # smooth the line round the body, so a belt bridges hollows
            r = [max((ring[(i + k) % n if closed else min(n, max(0, i + k))][j] - Vector((*centre, 0))).to_2d().length for k in (-2, -1, 0, 1, 2)) for j in range(rows + 1)]
            for j in range(rows + 1):
                z = z0 + (z1 - z0) * j / rows
                bulge = 1 - abs(j / rows * 2 - 1) ** 3
                w = wave * noise.noise(Vector((a * 3, z * 26, 1)))
                verts.append(Vector((*centre, z)) + d * (max(r) * .6 + r[j] * .4 + off + s * thick * (.5 + .5 * bulge) + w + flare * (1 - j / rows)))
    k, m = (n + 1) * (rows + 1), rows + 1
    for s in (0, 1):
        for i in range(n):
            for j in range(rows):
                a = s * k + i * m + j
                faces.append((a, a + m, a + m + 1, a + 1) if s else (a, a + 1, a + m + 1, a + m))
    for i in range(n):
        for j in (0, rows):
            a = i * m + j
            faces.append((a, a + m, a + m + k, a + k))
    o = lib.new_mesh(name, verts, faces)
    lib.fix_normals(o)
    return o


def medal(r, at, normal, petals=8, twist=5.0, h=.012):
    """A cast disc with curling flames."""
    rings, seg = (4, 12) if r < .02 else (13, 44) if r < .05 else (20, 72)      # detail to suit the size
    verts, faces = [(0, 0, h)], []
    for i in range(1, rings + 1):
        t = i / rings
        for j in range(seg):
            a = j / seg * TAU
            f = math.sin(a * petals + t * twist) * .5 + .5
            z = h * (.55 + .8 * f * math.sin(min(1, t * 1.15) * math.pi)) if t < .84 else h * 1.35
            if t > .97:
                z = 0
            if t < .24:
                z = h * (1.7 - 4 * t * t)
            verts.append((math.cos(a) * r * t, math.sin(a) * r * t, z))
    faces += [(0, 1 + j, 1 + (j + 1) % seg) for j in range(seg)]
    for i in range(rings - 1):
        for j in range(seg):
            a, b = 1 + i * seg + j, 1 + i * seg + (j + 1) % seg
            faces.append((a, a + seg, b + seg, b))
    o = lib.new_mesh('medal', verts, faces)
    lib.fix_normals(o)
    q = Vector((0, 0, 1)).rotation_difference(Vector(normal).normalized())
    o.data.transform(Matrix.Translation(at) @ q.to_matrix().to_4x4())
    return o


def scales(surf, rows, name, columns, w, h, off, skip=None, grow=0.0, lean=-.16, point=.5, centre=(0, 0)):
    """Rows of overlapping armour scales round the torso; `rows` lists heights from the top."""
    items = []
    for k, z in enumerate(rows):
        for i in range(columns):
            a = (i + (k % 2) * .5) / columns * TAU
            deg = math.degrees(a)
            if skip and skip(z, deg):
                continue
            hit, nrm = surf.around(z, a, centre)
            d = Vector((math.sin(a), -math.cos(a), 0))
            n = (Vector((nrm.x, nrm.y, nrm.z * .5)) * .35 + d * .65).normalized()
            items.append(plate(w, h, .0035, hit + n * (off + grow * k), n, curve=.22, lean=lean, point=point))
    return plates(items, name)


def tasset(name, angle, spread, rows, cols, z0, surf, w, h, flare=.30, thigh=.65):
    """A hanging skirt panel of scales; its foot follows the thigh."""
    items = []
    for k in range(rows):
        z = z0 - k * h * .74
        for i in range(cols):
            a = angle + (i / max(1, cols - 1) * 2 - 1) * spread
            base = (surf.around(max(z, .90), a)[0]).to_2d().length
            d = Vector((math.sin(a), -math.cos(a), 0))
            items.append(plate(w, h, .0035, Vector((0, 0, z)) + d * (base + .030 + (z0 - z) * flare), (d + Vector((0, 0, flare * .8))).normalized(), curve=.2, lean=-.1, point=.4))
    o = plates(items, name)
    side = 'thigh_l' if math.sin(angle) > 0 else 'thigh_r'
    drop = rows * h * .74
    return rigid(o, lambda p: {'pelvis': 1 - thigh * min(1, max(0, (z0 - p.z) / drop)), side: thigh * min(1, max(0, (z0 - p.z) / drop))})


def drape(name, x0, x1, z0, length, y, flare, bones, seed=0, nx=14, nz=26, tear=.16, folds=.012):
    """A hanging strip of torn cloth."""
    verts, faces, alive = [], [], []
    for j in range(nz + 1):
        for i in range(nx + 1):
            u, t = i / nx, j / nz
            L = length * (1 - tear * (noise.noise(Vector((u * 5, seed, 0))) + .5 * noise.noise(Vector((u * 14, seed, 3))) + .5))
            f = math.sin(u * 17 + seed + t * 1.5) * folds * (.35 + t) + noise.noise(Vector((u * 4, t * 5, seed))) * folds
            verts.append((x0 + (x1 - x0) * (u + (u - .5) * t * .22), y + (flare * t + f) * (1 if y > 0 else -1), z0 - L * t))
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            if j > nz * .5 and noise.noise(Vector((i * .9, j * .5, seed * 2.0))) > .52:
                continue            # moth holes
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    o = lib.new_mesh(name, verts, faces)
    return rigid(solid(o, .003), lambda p: bones(min(1, max(0, (z0 - p.z) / length))))


def flame(h, w, root, tilt):
    """A flat cast flame with an S-curve, standing at `root` and leaning by `tilt` in the front plane."""
    n, verts, faces = 12, [], []
    for i in range(n + 1):
        t = i / n
        mid = math.sin(t * math.pi * 1.5) * w * .42 * (1 if tilt > 0 else -1)
        half = w * .5 * (math.sin(min(1, t * 1.35 + .22) * math.pi * .5) * (1 - t ** 2.2) + .02)
        for x, y in ((-half, 0), (0, -.007 * (1 - t * .7)), (half, 0), (0, .004)):
            verts.append((mid + x, y, t * h))
    for i in range(n):
        for j in range(4):
            a, b = i * 4 + j, i * 4 + (j + 1) % 4
            faces.append((a, b, b + 4, a + 4))
    o = lib.new_mesh('flame', verts, faces)
    lib.fix_normals(o)
    o.data.transform(Matrix.Translation(root) @ Matrix.Rotation(tilt, 4, 'Y'))
    return o


def strands(root, tip, n, width, seed, bones, lift=.16, spread=.05, seg=9):
    """A horsehair plume: many thin tapered ribbons on arching paths."""
    r, verts, faces = random.Random(seed), [], []
    root, tip = Vector(root), Vector(tip)
    for k in range(n):
        off = Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1)))
        end, L = tip + off * spread * 1.6, r.uniform(.72, 1.0)
        w, turn, base = width * r.uniform(.6, 1.2), r.random() * 3, len(verts)
        for i in range(seg + 1):
            t = i / seg * L
            p = root.lerp(end, t) + Vector((0, 0, lift * math.sin(min(1, t * 1.25) * math.pi) * (1 - t * .35))) + off * spread * .35 * t
            s = Vector((math.cos(turn), math.sin(turn) * .4, .2)) * w * (1 - (i / seg) ** 3 * .9)
            verts += [p - s, p + s]
        faces += [(base + i * 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2 + 2) for i in range(seg)]
    return rigid(lib.new_mesh('plume', verts, faces), bones)


def blade(length, width, curve, name, tip=.16, flare=.25, thick=.0045):
    """A single-edged sword blade along +z; the edge faces -y."""
    n, verts, faces = 40, [], []
    for i in range(n + 1):
        t = i / n
        z, w = t * length, width * (1 + flare * smooth(.45, .84, t)) * (1 - max(0, (t - (1 - tip)) / tip) ** 1.7 * .97)
        back = curve * t * t                                       # the spine sweeps back
        for y, x in ((0, thick), (-.32, thick * .86), (-.42, thick * .45), (-.78, thick * .62), (-1, 0), (-.78, -thick * .62), (-.42, -thick * .45), (-.32, -thick * .86), (0, -thick)):
            verts.append((x * (1 - t * .45), back + y * w, z))
    m = 9
    for i in range(n):
        for j in range(m):
            a, b = i * m + j, i * m + (j + 1) % m
            faces.append((a, b, b + m, a + m))
    faces += [tuple(range(m)), tuple(n * m + j for j in range(m))]
    o = lib.new_mesh(name, verts, faces)
    lib.fix_normals(o)
    return o


def smooth(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


class Kit:
    """Collects dressed parts by material, then joins them into one skinned mesh."""

    def __init__(self, female=False):
        lib.reset()
        self.arm, self.man = body.load_rig()
        self.body = body.fitted_body(self.arm, self.man, female)
        self.surf = Surface(self.body)
        self.parts = []

    def add(self, mat, *objs, angle=40):
        for o in objs:
            m = bpy.data.materials.get(mat) or bpy.data.materials.new(mat)
            o.data.materials.clear()
            o.data.materials.append(m)
            lib.smooth(o, angle)
            body.box_uv(o)
            self.parts.append(o)
        return objs[0]

    def both(self, mat, o, **kw):
        return self.add(mat, o, mirrored(o), **kw)

    def hug(self, o, still=False):
        copy_weights(self.body, o)
        return stiff(o) if still else o

    def finish(self, name, extra=(), scale=None):
        for o in (self.man, self.body):
            if o not in self.parts:
                bpy.data.objects.remove(o)
        o = lib.join(self.parts, name)
        loose = []
        for e, mats in extra:
            for part, mat in zip(e, mats):
                part.data.materials.clear()
                part.data.materials.append(bpy.data.materials.get(mat) or bpy.data.materials.new(mat))
                lib.smooth(part, 35)
                body.box_uv(part)
            loose.append(lib.join(list(e), e[0].name))
        lib.bake_masks([o], samples=20, distance=.22, ground=False, pieces=True)
        if loose:
            lib.bake_masks(loose, samples=16, distance=.2, ground=False)
        o.parent = self.arm
        m = o.modifiers.new('Armature', 'ARMATURE')
        m.object = self.arm
        lib.export([o] + loose, name, rig=self.arm)


HEAD = (0, -.02)


def armour(K, metal='steel', trim='bronze', under='linen', strap='leather', heavy=0.0):
    """The Warden's harness, also worn (in stone) by the Sentinels."""
    S = K.surf
    K.add(under, inflate(region(K.body, 'suit', lambda c, n: c.z < 1.50 and abs(c.x) < .73 and c.z > .10), .008, folds=.014, scale=11))
    K.add(strap, solid(inflate(region(K.body, 'jerkin', lambda c, n: .96 < c.z < 1.435 and abs(c.x) < .20), .016 + heavy), .005))
    # lamellar cuirass
    side = lambda z, d: z > 1.27 and (58 < d < 122 or 238 < d < 302)
    K.add(metal, stiff(copy_weights(K.body, scales(S, [1.43 - i * .047 for i in range(10)], 'cuirass', 34, .052, .068, .026 + heavy, skip=side))))
    K.add(trim, K.hug(band(S, 1.445, 1.468, .024 + heavy, .008, 'collarTrim', a0=rad(-46), a1=rad(46), n=30)), K.hug(band(S, 1.445, 1.468, .024 + heavy, .008, 'collarTrimB', a0=rad(134), a1=rad(226), n=30)))
    f, _ = S.around(1.33, 0)
    b, _ = S.around(1.33, math.pi)
    K.add(trim, rigid(medal(.088, f + Vector((0, -.040 - heavy, 0)), (0, -1, .12)), {'spine_03': 1}), rigid(medal(.095, b + Vector((0, .040 + heavy, 0)), (0, 1, .05), petals=6), {'spine_03': 1}))
    # belt, sash and buckle
    K.add('cloth', K.hug(band(S, 1.005, 1.085, .022 + heavy, .016, 'sash', wave=.010)))
    K.add(strap, K.hug(band(S, .955, 1.012, .030 + heavy, .012, 'belt')))
    g, _ = S.around(.985, 0)
    K.add(trim, rigid(medal(.058, g + Vector((0, -.046 - heavy, 0)), (0, -1, 0), petals=5, twist=7, h=.014), {'pelvis': 1}))
    for i in range(14):
        a = i / 14 * TAU + .22
        p, _ = S.around(.984, a)
        d = Vector((math.sin(a), -math.cos(a), 0))
        K.add(trim, rigid(medal(.013, p + d * (.044 + heavy), d, petals=1, twist=0, h=.005), {'pelvis': 1}))
    # skirts
    for ang, spread, cols in ((rad(40), .40, 5), (rad(92), .42, 5), (rad(146), .42, 5)):
        t = tasset('tasset', ang, spread, 6, cols, .945, S, .050, .068)
        K.both(metal, t)
    front = lambda t: {'pelvis': 1 - .55 * t, 'thigh_l': .275 * t, 'thigh_r': .275 * t}
    K.add('cloth', drape('apron', -.085, .085, .97, .56, -.168 - heavy, .06, front, seed=3), drape('tail', -.15, .15, .97, .74, .150 + heavy, .12, front, seed=8, nx=20))
    # shoulders
    ax = ('x', .062, 1.438)
    for i, (x0, x1, r, tr) in enumerate([(.150, .232, .118, .5), (.200, .280, .108, .85), (.250, .330, .099, 1), (.300, .384, .092, 1)]):
        s = shell([(x0, r * .93), (x0 + .02, r), ((x0 + x1) / 2, r * .985), (x1 - .012, r * .95), (x1, r * .985)], rad(-112), rad(112), ax, f'pauldron{i}', n=30, thick=.006 + heavy * .3)
        K.both(metal, rigid(s, {'clavicle_l': 1 - tr, 'upperarm_l': tr}))
        e = shell([(x1 - .010, r * .985), (x1 - .004, r * 1.012), (x1 + .004, r * .985)], rad(-112), rad(112), ax, f'edge{i}', n=30, thick=.004)
        K.both(trim, rigid(e, {'clavicle_l': 1 - tr, 'upperarm_l': tr}))
    K.both(trim, rigid(medal(.044, Vector((.226, .062, 1.438 + .124)), (.35, 0, 1), petals=6), {'clavicle_l': .4, 'upperarm_l': .6}))
    # forearms and hands
    fore = region(K.body, 'bracer', lambda c, n: .505 < c.x < .725)
    K.both(strap, solid(inflate(fore, .011 + heavy * .5), .004))
    for a in range(5):
        an = rad(-72 + a * 36)
        c = Vector((.61, .066 - math.sin(an) * .066, 1.441 + math.cos(an) * .066))
        d = Vector((0, -math.sin(an), math.cos(an)))
        K.both(metal, rigid(plates([plate(.024, .19, .005, c + d * heavy * .5, d, up=Vector((1, 0, 0)), curve=.3, point=.6)], 'splint'), {'lowerarm_l': 1}))
    for x, r in ((.535, .067), (.69, .056)):
        K.both(trim, rigid(torus(r + heavy * .5, .005, (x, .066, 1.441), 40, 8, Matrix.Rotation(math.pi / 2, 3, 'Y')), {'lowerarm_l': 1}))
    K.add(strap, inflate(region(K.man, 'gloves', lambda c, n: abs(c.x) > .715), .003))
    K.both(metal, rigid(plates([plate(.082, .085, .005, Vector((.80, .062, 1.470)), Vector((0, 0, 1)), up=Vector((1, 0, 0)), curve=.35, point=.3)], 'handplate'), {'hand_l': 1}))
    # legs
    boots = region(K.body, 'boots', lambda c, n: c.z < .30)
    p = lib.coords(boots)
    lib.modify(boots, 'SMOOTH', iterations=30, factor=.6)                    # no toes: a sewn leather foot
    q = lib.coords(boots)
    k = np.clip((.13 - p[:, 2:3]) / .06, 0, 1)
    q = p * (1 - k) + (q * np.array((1, 1, 1)) + np.array((0, -.012, .004))) * k
    boots.data.vertices.foreach_set('co', q.astype(np.float32).ravel())
    boots.data.update()
    K.add(strap, solid(inflate(boots, .016 + heavy * .4), .004))
    greave = region(K.body, 'greave', lambda c, n: .13 < c.z < .50 and c.x > 0 and n.y < .35)
    K.both(metal, solid(inflate(greave, .019 + heavy * .5), .005))
    k, _ = S.around(.53, 0, (.089, 0), .3)
    knee = lathe([(0, .036), (.026, .032), (.048, .018), (.058, 0), (.05, -.004), (0, -.002)], 24)
    knee.data.transform(Matrix.Translation(k + Vector((0, -.012 - heavy * .5, 0))) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    K.both(trim, rigid(knee, {'thigh_l': .4, 'calf_l': .6}))
    for z, y in ((.17, .034), (.45, .008)):
        K.both(trim, rigid(band(S, z, z + .016, .024 + heavy * .5, .005, 'gtrim', n=30, a0=rad(-95), a1=rad(95), centre=(.089, y), reach=.12), {'calf_l': 1}))


def helm(K, metal='steel', trim='bronze', mask='bronze', plume=True):
    S = K.surf
    head = {'Head': 1}
    cap = region(K.body, 'dome', lambda c, n: c.z > 1.695)
    lib.modify(cap, 'SMOOTH', iterations=4, factor=.6)
    K.add(metal, rigid(solid(inflate(cap, .021), .005), head))
    K.add(trim, rigid(band(S, 1.690, 1.716, .022, .008, 'brim', centre=HEAD, n=60), head))
    for i in range(8):           # ribs over the crown
        a = i / 8 * TAU + TAU / 16
        d = Vector((math.sin(a), -math.cos(a) * 1.24, 0))
        pts = [Vector((0, -.018, 1.700)) + d * (.104 * math.cos(t)) + Vector((0, 0, .128 * math.sin(t))) for t in [k / 10 * math.pi / 2 for k in range(11)]]
        verts, faces = [], []
        s = d.normalized().cross(Vector((0, 0, 1)))
        for p in pts:
            o = (p - Vector((0, -.018, 1.70))).normalized()
            verts += [p - s * .004, p + o * .005, p + s * .004]
        for k in range(10):
            faces += [(k * 3, k * 3 + 1, k * 3 + 4, k * 3 + 3), (k * 3 + 1, k * 3 + 2, k * 3 + 5, k * 3 + 4)]
        r = lib.new_mesh('rib', verts, faces)
        K.add(trim, rigid(solid(r, .003), head))
    K.add(trim, rigid(lathe([(0, 1.81), (.030, 1.812), (.018, 1.832), (.024, 1.848), (.014, 1.87), (.020, 1.888), (0, 1.892)], 20, at=(0, -.018, 0)), head))
    guard = lambda z, d: d < 62 or d > 298
    K.add(metal, rigid(scales(S, [1.672, 1.632, 1.592], 'neckguard', 26, .040, .060, .030, skip=guard, grow=.013, lean=-.42, centre=HEAD), lambda p: {'Head': .8, 'neck_01': .2}))
    # the mask: the wearer's own face, cast in bronze and worn smooth
    face = region(K.body, 'mask', lambda c, n: 1.572 < c.z < 1.708 and n.y < -.22 and c.y < -.055)
    lib.modify(face, 'SMOOTH', iterations=2, factor=.4)
    K.add(mask, rigid(solid(inflate(face, .010), .004), head), angle=60)
    K.add('void', rigid(inflate(region(K.body, 'behind', lambda c, n: c.z > 1.54 and c.y < .05), -.002), head))
    for s in (-1, 1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=.0085, location=(s * .0355, -.128, 1.686))
        e = bpy.context.object
        lib.activate(e)
        bpy.ops.object.transform_apply()
        K.add('glow', rigid(e, head))
        for k, (h, t) in enumerate([(.150, .50), (.115, .85), (.080, 1.2)]):      # flame fins at the temples
            K.add(trim, rigid(flame(h, .034, Vector((s * .100, -.045 + k * .024, 1.722 - k * .010)), s * t), head))
    b, _ = S.around(1.715, 0, HEAD)
    K.add(trim, rigid(medal(.024, b + Vector((0, -.030, .006)), (0, -1, .25), petals=5, h=.008), head))
    if plume:
        low = lambda p: {'Head': max(.35, min(1, (p.z - 1.35) / .4)), 'spine_03': 1 - max(.35, min(1, (p.z - 1.35) / .4))}
        K.add('hair', strands((0, -.018, 1.885), (0, .30, 1.42), 130, .0036, 4, low, lift=.17, spread=.034), angle=180)


def scarf(K, r=.100, seed=2):
    """A wound cloth at the neck, hiding where the helmet meets the harness."""
    out = []
    for k in range(3):
        o = torus(r + k * .010, .033 - k * .002, (0, .012, 1.520 - k * .026), 60, 12)
        p = lib.coords(o)
        for i, v in enumerate(p):
            q = Vector((v[0] * 16, v[1] * 16, v[2] * 40 + k * 4 + seed))
            p[i] = v + np.array((v[0], v[1], 0)) * noise.noise(q) * .13 + np.array((0, v[1] * -.06, noise.noise(q * .6) * .012 + v[1] * .12))
        o.data.vertices.foreach_set('co', p.ravel())
        out.append(rigid(o, {'spine_03': .6, 'neck_01': .4}))
    K.add('cloth', *out, angle=180)


def sword():
    grip = [lathe(arc_profile([(0, -.11), (.013, -.11), (.0155, -.03), (.0145, .05), (.016, .105), (0, .105)], 4), 16)]
    for i in range(9):
        grip.append(torus(.0158, .0022, (0, 0, -.09 + i * .022), 16, 6))
    guard = lathe(arc_profile([(0, .104), (.03, .104), (.052, .112), (.055, .120), (.03, .128), (0, .128)], 4), 32)
    guard.data.transform(Matrix.Diagonal((.62, 1.15, 1, 1)))
    pommel = lathe(arc_profile([(0, -.158), (.02, -.15), (.026, -.13), (.016, -.112), (0, -.108)], 4), 20)
    ring = torus(.018, .0035, (0, 0, -.172), 20, 8, Matrix.Rotation(math.pi / 2, 3, 'Y'))
    bl = blade(.86, .040, .085, 'sword')
    bl.data.transform(Matrix.Translation((0, .018, .124)))
    collar = box(.014, .046, .035, (0, 0, .122), bevel=.004)
    return [bl, guard, pommel, ring, collar] + grip, ['blade', 'bronze', 'bronze', 'bronze', 'bronze'] + ['leather'] * len(grip)


def warden():
    K = Kit()
    armour(K)
    scarf(K)
    helm(K)
    # the live flame, in a small bronze lantern at the hip
    hip = Vector((.262, .02, .80))
    w = {'pelvis': .55, 'thigh_l': .45}
    cage = [lathe([(0, 0), (.034, 0), (.036, .010), (.030, .014), (0, .014)], 12, at=hip), lathe([(0, .098), (.030, .098), (.040, .104), (.016, .126), (.008, .138), (0, .14)], 12, at=hip), torus(.012, .003, hip + Vector((0, 0, .150)), 16, 6, Matrix.Rotation(math.pi / 2, 3, 'X'))]
    cage += [box(.004, .004, .088, hip + Vector((math.cos(i / 6 * TAU) * .030, math.sin(i / 6 * TAU) * .030, .012)), bevel=0) for i in range(6)]
    for c in cage:
        K.add('bronze', rigid(c, w))
    K.add('flame', rigid(lathe(arc_profile([(0, .018), (.013, .026), (.015, .045), (.008, .070), (0, .088)], 4), 12, at=hip), w))
    K.add('leather', rigid(box(.012, .004, .06, hip + Vector((0, 0, .155)), bevel=0), w))
    K.finish('warden', [sword()])


def wither(o, d, cracks, seed, scale=9.0):
    """Shrink flesh to the bone and split it."""
    p, n = lib.coords(o), lib.normals(o)
    for i, v in enumerate(p):
        q = Vector(v) * scale + Vector((seed, seed * 2, 0))
        c = max(0, .10 - abs(noise.noise(q * .8))) * 10
        p[i] = v + n[i] * (d + noise.noise(q * .5) * .007 - c * cracks)
    o.data.vertices.foreach_set('co', p.ravel())
    o.data.update()
    return o


def ash_body(K, d=-.008, cracks=.007, seed=3):
    o = region(K.body, 'flesh', lambda c, n: True)
    lib.modify(o, 'SUBSURF', levels=1, render_levels=1)
    lib.decimate(o, 17000)
    wither(o, d, cracks, seed)
    K.add('ash', o, angle=70)
    for s in (-1, 1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=.0125, location=(s * .0355, -.106, 1.686))
        e = bpy.context.object
        lib.activate(e)
        bpy.ops.object.transform_apply()
        K.add('glow', rigid(e, {'Head': 1}))


def rags(K, seed=1):
    front = lambda t: {'pelvis': 1 - .6 * t, 'thigh_l': .3 * t, 'thigh_r': .3 * t}
    S = K.surf
    K.add('linen', K.hug(band(S, .93, 1.03, .012, .010, 'wrap', wave=.022)), K.hug(band(S, 1.12, 1.17, .008, .008, 'wrapb', wave=.020)),
          drape('ragF', -.15, .15, 1.0, .52, -.145, .05, front, seed=seed, tear=.75, nx=22), drape('ragB', -.17, .17, 1.0, .66, .125, .07, front, seed=seed + 4, tear=.65, nx=22))
    side = lambda s: (lambda t: {'pelvis': 1 - .7 * t, s: .7 * t})
    for s, b in ((1, 'thigh_l'), (-1, 'thigh_r')):
        o = drape('ragS', -.11, .11, 1.0, .46, -.02, .05, side(b), seed=seed + 7 + s, tear=.75)
        o.data.transform(Matrix.Translation((s * .165, 0, 0)) @ Matrix.Rotation(s * math.pi / 2, 4, 'Z'))
        K.add('linen', o)
    arm = region(K.body, 'bind', lambda c, n: .54 < c.x < .70 and noise.noise(Vector((c.x * 34, c.y * 9, c.z * 9))) > -.18)
    K.add('linen', solid(inflate(arm, .004, folds=.006, scale=30), .003))
    leg = region(K.body, 'bindL', lambda c, n: c.x < 0 and .12 < c.z < .42 and noise.noise(Vector((c.x * 9, c.y * 9, c.z * 30))) > -.12)
    K.add('linen', solid(inflate(leg, .004, folds=.006, scale=30), .003))


def cleaver():
    b = blade(.52, .072, .02, 'cleaver', tip=.10, flare=.5, thick=.005)
    p = lib.coords(b)
    for i, v in enumerate(p):        # chewed edge
        if v[1] < -.05:
            p[i][1] += max(0, noise.noise(Vector((0, 3, v[2] * 26)))) * .030
    b.data.vertices.foreach_set('co', p.ravel())
    b.data.transform(Matrix.Translation((0, .03, .10)))
    g = lathe([(0, -.12), (.015, -.12), (.013, 0), (.016, .11), (0, .11)], 12)
    return [b, g], ['rust', 'linen']


def husk():
    K = Kit()
    ash_body(K)
    rags(K)
    # a neck ring and a broken chain: these were pilgrims once
    K.add('rust', rigid(torus(.074, .010, (0, .012, 1.522), 32, 8), {'neck_01': 1}))
    for i in range(6):
        K.add('rust', rigid(torus(.014, .0038, (.012, -.066 - .012 * i ** .5, 1.505 - i * .024), 14, 6, Matrix.Rotation(math.pi / 2, 3, 'X' if i % 2 else 'Y')), {'spine_03': 1}))
    K.finish('husk', [cleaver()])


def glaive():
    shaft = lathe([(0, -1.05), (.012, -1.04), (.018, -.95), (.017, .85), (0, .85)], 14)
    b = blade(.66, .085, .14, 'glaive', tip=.2, flare=.55, thick=.008)
    b.data.transform(Matrix.Translation((0, .035, .90)))
    sock = lathe(arc_profile([(0, .76), (.024, .76), (.034, .82), (.026, .88), (.042, .92), (0, .94)], 4), 20)
    butt = lathe(arc_profile([(0, -1.18), (.018, -1.12), (.026, -1.06), (.018, -1.0), (0, -1.0)], 4), 16)
    return [b, shaft, sock, butt], ['blade', 'wood', 'bronze', 'bronze']


def sentinel():
    K = Kit()
    armour(K, metal='stone', trim='stone', under='stone', strap='stone', heavy=.016)
    for o in K.parts:
        for i, m in enumerate(o.data.materials):
            if m.name == 'cloth':
                o.data.materials[i] = bpy.data.materials['stone']
    scarf(K)
    K.parts[-1].data.materials[0] = K.parts[-2].data.materials[0] = K.parts[-3].data.materials[0] = bpy.data.materials['stone']
    helm(K, metal='stone', trim='stone', mask='stone', plume=False)
    K.finish('sentinel', [glaive()])


def bellbearer():
    """The one who carried the great bell until it grew over their head."""
    K = Kit()
    ash_body(K, d=.012, cracks=.012, seed=9)
    rags(K, 5)
    prof = arc_profile([(0, 2.14), (.10, 2.14), (.20, 2.09), (.255, 1.97), (.28, 1.72), (.305, 1.52), (.355, 1.38), (.355, 1.38), (.368, 1.345), (.33, 1.345), (.285, 1.46), (.25, 1.9), (0, 2.05)], 5)
    b = fine_lathe(prof, 200, .013)
    relief(b, .013, z0=1.66, z1=1.93)
    p = lib.coords(b)
    for i, v in enumerate(p):        # a crack from the rim, where the light gets out
        a = math.atan2(v[1], v[0]) + math.pi / 2 - .35 - noise.noise(Vector((0, 0, v[2] * 9))) * .28
        if abs(a) < .035 * max(0, (1.86 - v[2]) / .5) and v[2] < 1.86:
            p[i] = v * np.array((.93, .93, 1))
    b.data.vertices.foreach_set('co', p.ravel())
    b.data.transform(Matrix.Translation((0, .015, 0)))
    on = {'Head': .25, 'spine_03': .75}
    K.add('bronze', rigid(b, on), *[rigid(torus(r, .008, (0, .015, z), 80, 8), on) for r, z in ((.312, 1.55), (.296, 1.62), (.268, 1.96))],
          rigid(torus(.055, .017, (0, .015, 2.19), 24, 10, Matrix.Rotation(math.pi / 2, 3, 'X')), on))
    K.add('glow', rigid(lathe([(0, 1.62), (.12, 1.56), (.16, 1.50), (0, 1.47)], 20, at=(0, 0, 0)), on))
    # iron straps and chains that hold it
    K.add('rust', K.hug(band(K.surf, 1.12, 1.17, .014, .012, 'strap')), K.hug(band(K.surf, 1.24, 1.275, .014, .012, 'strap2')))
    r = random.Random(3)
    for a in (rad(35), rad(-35), rad(150), rad(-150)):
        top = Vector((math.sin(a) * .35, -math.cos(a) * .35 + .015, 1.37))
        hit, _ = K.surf.around(1.16, a)
        for i in range(8):
            t = (i + .5) / 8
            q = top.lerp(hit + Vector((math.sin(a), -math.cos(a), 0)) * .03, t)
            K.add('rust', rigid(torus(.020, .0055, q, 14, 6, Matrix.Rotation(math.pi / 2, 3, 'X' if i % 2 else 'Y')), {'spine_03': 1 - t * .6, 'spine_02': t * .6}))
    for s in (1, -1):
        o = region(K.body, 'cuff', lambda c, n, s=s: .60 < c.x * s < .70)
        K.add('rust', solid(inflate(o, .022), .010))
    log = lathe([(0, -.55), (.055, -.55), (.075, -.40), (.085, .5), (.100, 1.02), (.08, 1.05), (0, 1.05)], 28)
    p = lib.coords(log)
    for i, v in enumerate(p):
        p[i] = v * np.array((1 + noise.noise(Vector(v) * 9) * .12, 1 + noise.noise(Vector(v) * 9) * .12, 1))
    log.data.vertices.foreach_set('co', p.ravel())
    log.name = 'striker'
    hoops = [torus(r_, .014, (0, 0, z), 32, 8) for r_, z in ((.096, .55), (.106, .78), (.110, .98), (.072, -.38))]
    K.finish('bellbearer', [([log] + hoops, ['wood'] + ['bronze'] * 4)])


if __name__ == '__main__':
    globals()[sys.argv[sys.argv.index('--') + 1]]()
