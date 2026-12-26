"""The Gloom, sculpted from their cards: root and smoke-dark fur under mossy stone, with violet eyes.
Each creature is a set of jointed parts; <name>.json lists where each part turns.
Usage: blender -b -P tools/forge/gloom.py -- <name>. Metres; facing -y (which exports as +z)."""
import json
import math
import os
import random
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree
import lib
from lib import TAU

NAMES = ['mote', 'dart', 'crawler', 'wisp', 'shellback', 'brute', 'titan']
RIG, MADE = {}, []


def ball(at, r, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=1)
    o = bpy.context.object
    r = (r, r, r) if isinstance(r, (int, float)) else r
    o.data.transform(Matrix.Translation(at) @ Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X') @ Matrix.Diagonal((*r, 1)))
    return o


def limb(pts, radii):
    """A chain of overlapping balls: a leg, a neck, a tail."""
    out, P = [], [Vector(p) for p in pts]
    for (a, ra), (b, rb) in zip(zip(P, radii), zip(P[1:], radii[1:])):
        n = max(2, int((b - a).length / (min(ra, rb) * .55)))
        out += [ball(a.lerp(b, k / n), ra + (rb - ra) * k / n) for k in range(n + 1)]
    return out


def flesh(objs, name, voxel, budget, knots=.02, sinew=.02, scale=3.0, seed=0, blend=5):
    """Fuse balls into one body, then twist its surface into root and sinew."""
    o = lib.join(objs, name)
    lib.modify(o, 'REMESH', mode='VOXEL', voxel_size=voxel, adaptivity=0)
    lib.modify(o, 'SMOOTH', iterations=blend, factor=.7)
    p, n, off = lib.coords(o), lib.normals(o), Vector((seed * 5.1, seed * 2.3, seed))
    for i, v in enumerate(p):
        q = Vector(v) * scale + off
        ridge = 1 - abs(noise.noise(Vector((q.x * 1.7, q.y * .75, q.z * 1.7)))) * 2                    # strands that run with the body
        p[i] = v + n[i] * (noise.noise(q * .8) * knots + max(0, ridge - .35) * sinew + noise.noise(q * 6) * sinew * .25)
    o.data.vertices.foreach_set('co', p.ravel())
    o.data.update()
    lib.decimate(o, budget)
    return lib.smooth(o, 180)


def rock(w, d, h, seed, detail=3):
    """A split boulder: a ball cut by random planes, with a rough skin."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=detail + 1, radius=1)
    o, r = bpy.context.object, random.Random(seed)
    cuts = [(Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1))).normalized(), r.uniform(.55, .86)) for _ in range(13)]
    p, off = lib.coords(o), Vector((seed * 1.7, seed * .9, 0))
    for i, v in enumerate(p):
        q = Vector(v)
        for n, k in cuts:
            e = q.dot(n)
            if e > k:
                q -= n * (e - k) * .94
        q += q.normalized() * (noise.noise(q * 2.6 + off) * .07 + noise.noise(q * 8 + off) * .035)
        p[i] = (q.x * w, q.y * d, q.z * h)
    o.data.vertices.foreach_set('co', p.ravel())
    o.data.update()
    return lib.smooth(o, 32)


def place(o, at, up=(0, 0, 1), yaw=0.0):
    """Sit a thing on a surface point, its z along `up`."""
    q = Vector((0, 0, 1)).rotation_difference(Vector(up).normalized()).to_matrix().to_4x4()
    o.data.transform(Matrix.Translation(at) @ q @ Matrix.Rotation(yaw, 4, 'Z'))
    return o


def armour(body, n, size, seed, where, name, overlap=.62, flat=.42, sink=.25, budget=170):
    """Slabs of stone laid over a body like scales, where `where(point, normal)` allows."""
    tree, r = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get()), random.Random(seed)
    p, nr = lib.coords(body), lib.normals(body)
    spots, out, tries = [], [], 0
    while len(out) < n and tries < n * 90:
        tries += 1
        i = r.randrange(len(p))
        c, m = Vector(p[i]), Vector(nr[i])
        s = size * r.uniform(.7, 1.3)
        if not where(c, m) or any((c - q).length < (s + t) * overlap for q, t in spots):
            continue
        spots.append((c, s))
        k = rock(s, s * r.uniform(.72, 1.05), s * flat * r.uniform(.8, 1.3), seed * 97 + tries, 2)
        lib.decimate(k, budget)
        out.append(place(k, c - m * s * flat * sink, m + Vector((r.gauss(0, .16), r.gauss(0, .16), r.gauss(0, .16))), r.random() * TAU))
    del tree
    return lib.smooth(lib.join(out, name), 34)


def fur(body, n, length, width, seed, name, where=lambda c, m: True, flow=(0, .8, -.25), lift=.55, segs=3):
    """Tapered strands, combed along `flow`: smoke given a body."""
    me, r = body.data, np.random.default_rng(seed)
    me.calc_loop_triangles()
    tri = np.array([t.vertices for t in me.loop_triangles])
    p, nr = lib.coords(body), lib.normals(body)
    area = np.linalg.norm(np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]]), axis=1)
    V, F = [], []
    for t in r.choice(len(tri), n * 3, p=area / area.sum()):
        if len(F) >= n * (segs * 2 - 1):
            break
        a, b = sorted(r.random(2))
        w = np.array([a, b - a, 1 - b])
        c, m = Vector(w @ p[tri[t]]), Vector(w @ nr[tri[t]]).normalized()
        if not where(c, m):
            continue
        L = length * r.uniform(.55, 1.25)
        comb = (Vector(flow) - m * Vector(flow).dot(m))
        d = (m * lift + comb + Vector(r.normal(0, .22, 3))).normalized()
        x = d.cross(m + Vector(r.normal(0, .3, 3))).normalized() * width * r.uniform(.6, 1.3)
        k = len(V)
        for s in range(segs):
            q = s / segs
            at = c - m * .01 + d * L * q + (comb * .55 + Vector((0, 0, -.22))) * L * q * q
            V += [at - x * (1 - q * .75), at + x * (1 - q * .75)]
        V.append(c + d * L + (comb * .55 + Vector((0, 0, -.22))) * L)
        F += [f for s in range(segs - 1) for f in ((k + s * 2, k + s * 2 + 1, k + s * 2 + 3), (k + s * 2, k + s * 2 + 3, k + s * 2 + 2))] + [(k + segs * 2 - 2, k + segs * 2 - 1, k + segs * 2)]
    return lib.new_mesh(name, V, F)


def twig(at, d, length, r0, seed, forks=2, segs=7):
    """A bare branch with forks."""
    r, V, F = random.Random(seed), [], []

    def grow(p, d, L, w, depth):
        pts, q, e = [Vector(p)], Vector(p), Vector(d).normalized()
        for _ in range(segs):
            e = (e + Vector((r.gauss(0, .2), r.gauss(0, .2), r.gauss(.05, .16)))).normalized()
            q = q + e * L / segs
            pts.append(q.copy())
        k, n = len(V), 6
        for i, c in enumerate(pts):
            t = (pts[min(i + 1, segs)] - pts[max(i - 1, 0)]).normalized()
            x = t.cross(Vector((.3, .2, 1))).normalized()
            y, w2 = t.cross(x), w * (1 - i / segs * .82) * (1 + .18 * noise.noise(c * 19))
            V.extend(c + (x * math.cos(j / n * TAU) + y * math.sin(j / n * TAU)) * w2 for j in range(n))
        F.extend((k + i * n + j, k + i * n + (j + 1) % n, k + (i + 1) * n + (j + 1) % n, k + (i + 1) * n + j) for i in range(segs) for j in range(n))
        if depth:
            for _ in range(2):
                i = r.randrange(2, segs)
                grow(pts[i], (pts[i] - pts[i - 1]).normalized() + Vector((r.gauss(0, .7), r.gauss(0, .7), r.uniform(0, .7))), L * r.uniform(.4, .65), w * .55, depth - 1)
    grow(at, d, length, r0, forks)
    o = lib.new_mesh('twig', V, F)
    lib.fix_normals(o)
    return lib.smooth(o, 180)


def eye(at, r, squash=1.0):
    return ball(at, (r, r * .7, r * squash))


def part(name, pivot, groups):
    """File one moving part: {'flesh': [...], 'stone': [...], 'fur': [...], 'wood': [...], 'glow': [...]}; its joint is `pivot`."""
    RIG[name] = [round(pivot[0], 4), round(pivot[2], 4), round(-pivot[1], 4)]      # y up, as the game sees it
    for kind, objs in groups.items():
        objs = [o for o in objs if o]
        if not objs:
            continue
        o = lib.join(objs, f'{name}_{kind}')
        o.data.transform(Matrix.Translation(-Vector(pivot)))
        MADE.append(o)


def mote():
    b = flesh([ball((0, 0, .20), .16)], 'b', .012, 900, .012, .01, 8)
    f = fur(b, 1500, .125, .0075, 1, 'f', flow=(0, .25, .12), lift=1.0)
    part('body', (0, 0, .20), {'flesh': [b], 'fur': [f], 'glow': [eye((s * .058, -.165, .225), .030, 1.15) for s in (-1, 1)]})
    for s in (-1, 1):
        part('footL' if s > 0 else 'footR', (s * .07, 0, .08), {'flesh': [flesh([ball((s * .07, -.03, .035), (.045, .07, .03))], 'x', .012, 160, .004, .004, 9)]})


def dart():
    b = flesh(limb([(0, .30, .56), (0, .02, .60), (0, -.26, .62)], [.105, .115, .135]) + [ball((0, -.16, .50), (.095, .14, .10))], 'b', .016, 2600, .012, .016, 5, 2)
    part('body', (0, 0, .58), {'flesh': [b], 'fur': [fur(b, 1500, .20, .0085, 2, 'f', lift=.4, flow=(0, 1, -.1))]})
    h = flesh(limb([(0, -.30, .70), (0, -.42, .80), (0, -.62, .74), (0, -.74, .70)], [.10, .105, .062, .032]) + [ball((s * .062, -.40, .90), (.03, .026, .085), (.25, s * .25, 0)) for s in (-1, 1)], 'h', .012, 1700, .006, .010, 7, 3, 3)
    part('head', (0, -.30, .68), {'flesh': [h], 'fur': [fur(h, 560, .13, .007, 3, 'f', lambda c, m: c.y > -.48, lift=.4)], 'glow': [eye((s * .066, -.545, .795), .021, .8) for s in (-1, 1)]})
    for n, x, y in (('FL', .085, -.20), ('FR', -.085, -.20), ('BL', .085, .27), ('BR', -.085, .27)):
        back = y > 0
        up = flesh(limb([(x, y, .55), (x * 1.1, y + (.05 if back else -.02), .34)], [.075 if back else .062, .038]), 'u', .012, 460, .005, .008, 8, 4)
        lo = flesh(limb([(x * 1.1, y + (.05 if back else -.02), .34), (x * 1.1, y + (.10 if back else .02), .18), (x * 1.1, y + .02, .035), (x * 1.1, y - .05, .025)], [.036, .024, .026, .028]), 'l', .010, 460, .003, .006, 9, 5, 3)
        part(f'thigh{n}', (x, y, .55), {'flesh': [up]})
        part(f'shin{n}', (x * 1.1, y + (.05 if back else -.02), .34), {'flesh': [lo]})
    pts = [(0, .34, .58), (0, .52, .66), (0, .74, .82), (0, .92, 1.02), (0, .96, 1.24)]
    for i in range(4):
        t = flesh(limb([pts[i], pts[i + 1]], [.06 - i * .012, .05 - i * .012]), 't', .012, 260, .004, .008, 8, 6, 3)
        part(f'tail{i}', pts[i], {'flesh': [t], 'fur': [fur(t, 380, .26, .009, 10 + i, 'f', lift=.35, flow=(0, .75, .45))]})


def crawler():
    b = flesh([ball((0, .06, .40), (.40, .52, .20)), ball((0, -.36, .36), (.24, .20, .15))], 'b', .022, 2200, .014, .016, 4, 5)
    dome = flesh([ball((0, .10, .42), (.47, .60, .36))], 'd', .03, 2600, .01, .004, 3, 5)
    slabs = armour(dome, 26, .21, 4, lambda c, m: c.z > .44, 's', .56, .40, .30, 260)
    rim = armour(dome, 24, .10, 5, lambda c, m: .36 < c.z < .50, 'r', .60, .55, .3, 120)
    bpy.data.objects.remove(dome)
    part('body', (0, .05, .40), {'flesh': [b], 'stone': [slabs, rim], 'fur': [fur(b, 420, .11, .008, 5, 'f', lambda c, m: m.z < .3)]})
    h = flesh([ball((0, -.62, .34), (.17, .16, .125)), ball((0, -.74, .30), (.10, .08, .07))] + [q for s in (-1, 1) for q in limb([(s * .07, -.76, .28), (s * .14, -.90, .24), (s * .05, -.98, .23)], [.030, .022, .008])], 'h', .014, 1500, .006, .008, 7, 6, 3)
    horns = [twig((s * .08, -.62, .44), (s * .42, -.35, .8), .46, .026, 7 + s, 0, 9) for s in (-1, 1)]
    part('head', (0, -.50, .36), {'flesh': [h], 'wood': horns, 'glow': [eye((s * .098, -.735, .385), .036, .9) for s in (-1, 1)]})
    for i, y in enumerate((-.26, .06, .38)):
        for s in (-1, 1):
            n, out = f'{i}{"L" if s > 0 else "R"}', (-.18, 0, .2)[i]
            k = (s * .60, y + out * .6, .50)
            up = flesh(limb([(s * .32, y, .34), k], [.055, .040]), 'u', .012, 320, .004, .008, 8, 8, 3)
            lo = flesh(limb([k, (s * .74, y + out, .22), (s * .80, y + out * 1.15, .0)], [.040, .028, .010]), 'l', .011, 340, .004, .008, 8, 9, 3)
            part(f'thigh{n}', (s * .32, y, .34), {'flesh': [up]})
            part(f'shin{n}', k, {'flesh': [lo]})


def wisp():
    b = flesh(limb([(0, -.10, 0), (0, .06, -.02), (0, .24, -.10), (0, .38, -.20)], [.125, .115, .085, .03]), 'b', .014, 1500, .006, .008, 7, 7)
    h = flesh([ball((0, -.24, .05), (.095, .09, .085))], 'h', .012, 600, .004, .005, 9, 7)
    ant = [twig((s * .035, -.29, .11), (s * .35, -.55, .9), .34, .007, 3 + s, 0, 10) for s in (-1, 1)]
    part('body', (0, 0, 0), {'flesh': [b, h], 'fur': [fur(b, 1300, .15, .008, 6, 'f', lift=.75, flow=(0, .7, -.2)), fur(h, 420, .09, .007, 7, 'g', lift=.8)], 'wood': ant, 'glow': [eye((s * .058, -.305, .068), .031) for s in (-1, 1)]})
    for s in (-1, 1):
        for n, L, W, back in (('fore', .78, .40, -.08), ('hind', .50, .34, .10)):
            V, F, nx, ny = [], [], 14, 8
            for i in range(nx + 1):
                t = i / nx
                w = W * math.sin(min(1, t * 1.18 + .09) * math.pi * .92) ** .72 * (1 if n == 'fore' else .95)
                for j in range(ny + 1):
                    u = j / ny * 2 - 1
                    scallop = 1 + (.06 * math.sin(t * 26) if u > .8 else 0)
                    V.append((s * (.05 + t * L), back + (u * .5 + .12) * w * scallop + t * t * (-.18 if n == 'fore' else .22), .06 + .05 * math.sin(t * 2.4) + noise.noise(Vector((t * 5, u * 3, L))) * .016))
            F = [(i * (ny + 1) + j, i * (ny + 1) + j + 1, (i + 1) * (ny + 1) + j + 1, (i + 1) * (ny + 1) + j) for i in range(nx) for j in range(ny)]
            o = lib.new_mesh('w', V, F)
            uv = o.data.uv_layers.new(name='UVMap').data
            for f in o.data.polygons:
                for li in f.loop_indices:
                    k = o.data.loops[li].vertex_index
                    uv[li].uv = (k // (ny + 1) / nx, k % (ny + 1) / ny)
            part(f'{n}{"L" if s > 0 else "R"}', (s * .06, back, .06), {'wing': [o]})


def shellback():
    b = flesh([ball((0, .08, .52), (.42, .62, .26)), ball((0, -.46, .48), (.24, .22, .18))], 'b', .026, 2200, .016, .02, 3.5, 11)
    dome = flesh([ball((0, .12, .58), (.54, .72, .44)), ball((0, .10, .92), (.26, .36, .22))], 'd', .035, 2600, .02, .004, 3, 11)
    slabs = armour(dome, 24, .30, 12, lambda c, m: c.z > .56, 's', .52, .46, .26, 320)
    rim = armour(dome, 26, .13, 13, lambda c, m: .40 < c.z < .60, 'r', .58, .6, .3, 130)
    bpy.data.objects.remove(dome)
    wood = [twig((x, y, 1.02), (x * 1.6, .25, 1), L, .030, 20 + i, 2) for i, (x, y, L) in enumerate(((.08, .10, .62), (-.16, .26, .50), (.20, -.16, .40), (-.05, .42, .36)))]
    part('body', (0, .08, .52), {'flesh': [b], 'stone': [slabs, rim], 'wood': wood, 'fur': [fur(b, 420, .13, .010, 12, 'f', lambda c, m: m.z < .2)]})
    h = flesh([ball((0, -.78, .42), (.165, .20, .135)), ball((0, -.96, .37), (.10, .10, .075))], 'h', .016, 1200, .008, .010, 6, 12, 4)
    hs = armour(h, 9, .10, 14, lambda c, m: m.z > .25 and c.y > -.94, 'hs', .55, .5, .2, 120)
    part('head', (0, -.60, .46), {'flesh': [h], 'stone': [hs], 'glow': [eye((s * .112, -.905, .455), .032, .8) for s in (-1, 1)]})
    for n, x, y in (('FL', .34, -.34), ('FR', -.34, -.34), ('BL', .36, .46), ('BR', -.36, .46)):
        l = flesh(limb([(x, y, .46), (x * 1.16, y, .24), (x * 1.18, y - .03, .09)], [.155, .125, .135]), 'l', .022, 700, .012, .014, 5, 13, 4)
        st = armour(l, 9, .105, 15 + len(n) + int(x * 10), lambda c, m, x=x: m.x * x > .02 or m.y < -.5, 'ls', .55, .55, .2, 110)
        part(f'leg{n}', (x, y, .48), {'flesh': [l], 'stone': [st]})


def brute():
    b = flesh([ball((0, .06, 1.12), (.40, .34, .44)), ball((0, -.10, 1.40), (.50, .32, .32)), ball((0, .16, .80), (.30, .26, .26))], 'b', .035, 3600, .03, .035, 2.6, 21)
    back = armour(b, 24, .22, 22, lambda c, m: (m.y > .1 or m.z > .5) and c.z > .9, 'bs', .54, .46, .25, 240)
    wood = [twig((x, .22, 1.62), (x, .5, 1), L, .026, 30 + i, 2) for i, (x, L) in enumerate(((.14, .42), (-.2, .5), (.0, .34)))]
    part('body', (0, .10, .86), {'flesh': [b], 'stone': [back], 'wood': wood, 'fur': [fur(b, 2100, .24, .013, 21, 'f', lambda c, m: m.y < .35, lift=.35, flow=(0, .1, -1))]})
    h = flesh([ball((0, -.44, 1.52), (.19, .19, .21)), ball((0, -.56, 1.42), (.14, .12, .11)), ball((0, -.56, 1.60), (.17, .07, .05))], 'h', .017, 1700, .010, .012, 6, 22, 3)
    part('head', (0, -.28, 1.48), {'flesh': [h], 'fur': [fur(h, 760, .16, .010, 23, 'f', lambda c, m: c.y > -.52 or c.z < 1.36, lift=.4, flow=(0, .4, -.9))], 'glow': [eye((s * .070, -.612, 1.545), .030, .7) for s in (-1, 1)], 'stone': [armour(h, 6, .10, 24, lambda c, m: m.z > .6, 'hs', .55, .5, .2, 110)]})
    for s, n in ((1, 'L'), (-1, 'R')):
        up = flesh(limb([(s * .46, -.12, 1.40), (s * .62, -.22, 1.02)], [.20, .15]), 'u', .024, 800, .014, .02, 4, 24, 4)
        part(f'upper{n}', (s * .46, -.12, 1.40), {'flesh': [up], 'stone': [armour(up, 7, .16, 25 + s, lambda c, m, s=s: m.x * s > .1 or m.z > .6, 'us', .52, .5, .2, 160)], 'fur': [fur(up, 420, .20, .012, 25, 'f', lift=.35, flow=(0, .1, -1))]})
        lo = flesh(limb([(s * .62, -.22, 1.02), (s * .66, -.34, .62), (s * .64, -.42, .22)], [.15, .19, .20]), 'l', .026, 900, .014, .02, 4, 26, 4)
        big = armour(lo, 15, .235, 27 + s, lambda c, m: True, 'ls', .46, .56, .15, 230)
        part(f'fore{n}', (s * .62, -.22, 1.02), {'flesh': [lo], 'stone': [big]})
        leg = flesh(limb([(s * .22, .26, .78), (s * .30, .20, .42), (s * .30, .16, .10), (s * .30, .02, .07)], [.19, .15, .12, .11]), 'g', .024, 900, .012, .018, 4, 28, 4)
        part(f'leg{n}', (s * .22, .26, .78), {'flesh': [leg], 'stone': [armour(leg, 7, .12, 29 + s, lambda c, m: m.y < -.2, 'gs', .52, .5, .2, 130)], 'fur': [fur(leg, 420, .17, .011, 28, 'f', lift=.35, flow=(0, .1, -1))]})


def titan():
    b = flesh([ball((0, 0, 3.05), (.78, .48, .58)), ball((0, .04, 2.40), (.46, .36, .50)), ball((0, .04, 1.95), (.54, .40, .30))] + [ball((s * .62, 0, 3.30), (.40, .36, .32)) for s in (-1, 1)], 'b', .06, 5200, .05, .075, 1.5, 31)
    heart = lambda c: Vector((c.x, (c.z - 2.92) * 1.0)).length > .30
    plates_ = armour(b, 46, .33, 32, lambda c, m: heart(c) or c.y > -.15, 'bs', .50, .40, .22, 260)
    roots = [twig((r_.uniform(-.5, .5), -.42, z), (r_.gauss(0, .7), -.12, r_.choice((-1, 1))), r_.uniform(.7, 1.3), .040, 40 + i, 1, 9) for i, (z, r_) in enumerate((z, random.Random(i + 5)) for i, z in enumerate((3.3, 3.2, 3.0, 2.7, 2.5, 2.3, 2.1, 3.35, 2.8)))]
    crown = [twig((s * .56 + x, .12, 3.52), (s * .55 + x, .1, 1), L, .055, 60 + i, 2, 9) for i, (s, x, L) in enumerate(((1, 0, 1.0), (-1, 0, 1.1), (1, .22, .7), (-1, -.24, .75)))]
    core = rock(.17, .11, .22, 5, 2)
    part('body', (0, .04, 1.95), {'flesh': [b], 'stone': [plates_], 'wood': roots + crown, 'glow': [place(core, (0, -.46, 2.92))], 'fur': [fur(b, 1200, .36, .020, 31, 'f', lift=.25, flow=(0, .1, -1))]})
    h = flesh([ball((0, -.24, 3.82), (.20, .22, .27)), ball((0, -.40, 3.70), (.13, .12, .16))], 'h', .022, 1500, .014, .016, 5, 33, 3)
    ant = [twig((s * .12, -.18, 4.02), (s * .8, .05, .9), .95, .044, 70 + s, 2, 9) for s in (-1, 1)]
    part('head', (0, -.12, 3.58), {'flesh': [h], 'wood': ant, 'stone': [armour(h, 12, .12, 34, lambda c, m: m.z > -.1 and abs(c.x) > .03 or m.y > 0, 'hs', .52, .5, .2, 130)], 'glow': [eye((s * .080, -.448, 3.865), .036, .62) for s in (-1, 1)]})
    for s, n in ((1, 'L'), (-1, 'R')):
        up = flesh(limb([(s * .92, 0, 3.24), (s * 1.12, -.04, 2.50)], [.27, .20]), 'u', .04, 1100, .025, .04, 2.6, 35, 4)
        part(f'upper{n}', (s * .92, 0, 3.24), {'flesh': [up], 'stone': [armour(up, 11, .27, 36 + s, lambda c, m, s=s: m.x * s > -.35, 'us', .50, .46, .2, 220)]})
        lo = flesh(limb([(s * 1.12, -.04, 2.50), (s * 1.20, -.16, 1.80), (s * 1.18, -.24, 1.34)], [.20, .25, .23]), 'l', .04, 1100, .025, .04, 2.6, 37, 4)
        fingers = [q for k in (-1, 0, 1) for q in limb([(s * (1.18 + k * .11), -.30, 1.24), (s * (1.18 + k * .13), -.42, .98), (s * (1.16 + k * .11), -.34, .80)], [.085, .070, .035])]
        hand = flesh(fingers, 'n', .028, 900, .012, .02, 4, 38, 3)
        part(f'fore{n}', (s * 1.12, -.04, 2.50), {'flesh': [lo, hand], 'stone': [armour(lo, 15, .27, 39 + s, lambda c, m: True, 'ls', .47, .5, .15, 220)]})
        th = flesh(limb([(s * .34, .04, 1.86), (s * .42, -.04, 1.04)], [.30, .23]), 't', .04, 1000, .025, .04, 2.6, 41, 4)
        part(f'thigh{n}', (s * .34, .04, 1.86), {'flesh': [th], 'stone': [armour(th, 11, .25, 42 + s, lambda c, m: m.y < .4, 'ts', .5, .46, .2, 200)]})
        sh = flesh(limb([(s * .42, -.04, 1.04), (s * .44, .04, .46), (s * .44, .0, .16), (s * .44, -.24, .12)], [.23, .22, .22, .18]), 's', .04, 1100, .02, .035, 2.6, 43, 4)
        part(f'shin{n}', (s * .42, -.04, 1.04), {'flesh': [sh], 'stone': [armour(sh, 14, .24, 44 + s, lambda c, m: True, 'ss', .48, .5, .15, 200)]})


name = sys.argv[sys.argv.index('--') + 1]
lib.reset()
globals()[name]()
hard = [o for o in MADE if not o.name.endswith(('_fur', '_glow', '_wing'))]
soft = [o for o in MADE if o not in hard]
lib.bake_masks(hard, samples=16, distance=.35, ground=False, pieces=True)
for o in soft:                       # strands: dark at the root, paler at the tip; no bake
    c = o.data.color_attributes.new('Color', 'BYTE_COLOR', 'POINT')
    o.data.color_attributes.active_color_index = 0
    n = len(o.data.vertices)
    t = np.tile(np.array([0, 0, 1, 1, 2, 2, 3]) / 3, n // 7 + 1)[:n] if o.name.endswith('_fur') else np.ones(n)
    v = np.stack([t, np.full(n, .5), np.repeat(np.random.default_rng(1).random(n // 7 + 1), 7)[:n], np.ones(n)], 1).astype(np.float32)
    c.data.foreach_set('color', v.ravel())
lib.export(MADE, name)
out = os.path.join(lib.OUT, 'gloom')
os.makedirs(out, exist_ok=True)
with open(os.path.join(out, name + '.json'), 'w') as f:
    json.dump(RIG, f)
