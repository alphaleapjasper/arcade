"""Glowguard's five lanterns as temple beacons: carved stone, a bronze lattice round the fire, tiled roofs that gain a tier
with every upgrade. Metres; each stands on the origin and fires along -Y (its `head` parts turn). Parts are named
<material><level>: stone and tile stay put; bronze, glass, crystal, ice and orb belong to the head.
Run: node tools/forge/build.mjs beacon"""
import math
import os
import random
import sys
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import garden  # noqa: E402
import lib  # noqa: E402
from lib import TAU, box, fine_lathe, lathe, modify, new_mesh, smooth, torus  # noqa: E402

NAMES = ['beacon_pulse', 'beacon_arc', 'beacon_frost', 'beacon_mortar', 'beacon_lance']
P = {}
HEX = [TAU * i / 6 for i in range(6)]


def add(m, o):
    P.setdefault(m, []).append(o)
    return o


def move(o, at=(0, 0, 0), rot=(0, 0, 0)):
    o.data.transform(Matrix.Translation(at) @ Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X'))
    return o


def prism(r0, r1, z0, z1, n=6, bevel=.02, phase=TAU / 12):
    o = lathe([(0, z0), (r0, z0), (r1, z1), (0, z1)], n, phase=phase)
    if bevel:
        modify(o, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE')
    return smooth(o, 32)


def worn(o, amp=.018, seed=0, cuts=3):
    """Old stone: faces no longer flat, edges knocked."""
    modify(o, 'SUBSURF', subdivision_type='SIMPLE', levels=cuts, render_levels=cuts)
    p, n = lib.coords(o), lib.normals(o)
    cv = np.clip(lib.convexity(o, 2) * 8, 0, 1)
    for i, v in enumerate(p):
        q = Vector((v[0] * 2.2 + seed, v[1] * 2.2, v[2] * 2.2))
        p[i] += n[i] * (noise.noise(q) * amp + noise.noise(q * 4.1) * amp * .5 - cv[i] * max(0, noise.noise(q * 1.7) + .15) * amp * 3.2)
    o.data.vertices.foreach_set('co', p.ravel())
    o.data.update()
    return smooth(o, 38)


def petals(r, z, n, size, up=.5, m='stone'):
    """A collar of carved lotus petals."""
    for row in (0, 1):
        for i in range(n):
            a = TAU * (i + row * .5) / n
            g = []
            for v in np.linspace(0, 1, 6):
                w = size * .62 * math.sin(math.pi * min(1, .22 + v * .78)) ** .8 * (1 - v ** 5)
                out = r + size * (.10 + .62 * v ** 1.4) - row * size * .16
                h = z + size * up * (v ** .8) + row * size * .10
                g.append([Vector((math.cos(a) * (out - abs(u) * size * .16) - math.sin(a) * u * w, math.sin(a) * (out - abs(u) * size * .16) + math.cos(a) * u * w, h + (1 - abs(u)) * size * .04)) for u in np.linspace(-1, 1, 5)])
            o = new_mesh('petal', [q for r_ in g for q in r_], [(i_ * 5 + j, i_ * 5 + j + 1, (i_ + 1) * 5 + j + 1, (i_ + 1) * 5 + j) for i_ in range(5) for j in range(4)])
            modify(o, 'SOLIDIFY', thickness=size * .12, offset=-1)
            add(m, smooth(o, 50))


def roof(z, r, h, lift=.16, tiles=9, sides=6):
    """A tiled roof with sprung eaves. z: height of the eave's middle; r: eave radius; h: rise."""
    U, V = tiles * 6, 14
    for s in range(sides):
        a0, a1 = TAU * (s - .5) / sides + TAU / 12, TAU * (s + .5) / sides + TAU / 12
        c0, c1 = Vector((math.cos(a0), math.sin(a0), 0)), Vector((math.cos(a1), math.sin(a1), 0))
        g = []
        for v in np.linspace(.10, 1, V + 1):
            row = []
            for i in range(U + 1):
                u = i / U
                e = abs(2 * u - 1)
                p = (c0 * (1 - u) + c1 * u) * r * v
                zz = z + h * (1 - v) ** 1.55 + lift * e ** 3 * v ** 4
                step = (v * V * .72) % 1
                rib = abs(math.sin(math.pi * u * tiles)) ** .55
                row.append(p + Vector((0, 0, zz + .030 * rib + .014 * (1 - step))))
            g.append(row)
        n = U + 1
        o = new_mesh('tiles', [q for r_ in g for q in r_], [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j) for i in range(V) for j in range(U)])
        modify(o, 'SOLIDIFY', thickness=.028, offset=-1)
        add('tile', smooth(o, 55))
        ridge = [c0 * r * v + Vector((0, 0, z + h * (1 - v) ** 1.55 + lift * v ** 4 + .055)) for v in np.linspace(.10, 1, 9)]
        ridge += [c0 * (r + .05) + Vector((0, 0, z + lift + .10)), c0 * (r + .06) + Vector((0, 0, z + lift + .18))]
        add('tile', smooth(garden.tube([tuple(q) for q in ridge], [.040] * 9 + [.036, .016], 8), 60))
        bell = lathe([(0, 0), (.012, 0), (.030, -.02), (.034, -.07), (.044, -.10), (.040, -.10), (0, -.03)], 12)       # wind bells
        move(bell, tuple(c0 * (r - .03) + Vector((0, 0, z + lift - .06))))
        add('bronze', smooth(bell, 40))
        rafters = [garden.tube([tuple((c0 * (1 - u) + c1 * u) * r * .30 + Vector((0, 0, z + h * .16))), tuple((c0 * (1 - u) + c1 * u) * r * .93 + Vector((0, 0, z - .055 + lift * abs(2 * u - 1) ** 3 * .75)))], [.020, .020], 5) for u in np.linspace(.08, .92, 6)]
        for q in rafters:
            add('wood', smooth(q, 40))


def base(level, wide=1.12):
    """Stepped stone, a lotus collar and a carved shaft. Returns the height of its top."""
    add('stone', worn(prism(wide * 1.12, wide * 1.06, -.30, .20, bevel=.03), .030, 3))
    add('stone', worn(prism(wide * .92, wide * .88, .20, .40, bevel=.025), .022, 5))
    petals(wide * .56, .40, 12, .30)
    top = 1.18 + level * .16
    add('stone', worn(prism(wide * .50, wide * .44, .40, top, bevel=.02), .014, 7))
    for a in HEX:                                                   # a carved panel on each face
        rr = wide * .465 * math.cos(TAU / 12)
        for w, h, d in ((.30, .46, .016), (.22, .37, .030)):
            add('stone', smooth(move(box(w, .04, h, (0, 0, 0), 0, .008), (math.cos(a) * (rr + d - .02), math.sin(a) * (rr + d - .02), .74 + level * .08 - h / 2 + .06), (0, 0, a + math.pi / 2)), 30))
    petals(wide * .40, top - .02, 10, .24, .42)
    add('stone', worn(prism(wide * .74, wide * .82, top + .14, top + .26, bevel=.02), .012, 9))
    return top + .26


def chamber(z, r, h, level, m='bronze', glass=True):
    """The fire room: six bronze posts, a lattice, glass, and the flame's crystal."""
    add(m, prism(r * 1.14, r * 1.10, z, z + .07, bevel=.012))
    add(m, prism(r * 1.10, r * 1.16, z + h - .08, z + h, bevel=.012))
    for i, a in enumerate(HEX):
        c0, c1 = a - TAU / 12, a + TAU / 12
        q0, q1 = Vector((math.cos(c0), math.sin(c0), 0)) * r, Vector((math.cos(c1), math.sin(c1), 0)) * r
        add(m, smooth(garden.tube([tuple(q0 + Vector((0, 0, z + .04))), tuple(q0 * 1.02 + Vector((0, 0, z + h * .5))), tuple(q0 + Vector((0, 0, z + h - .04)))], [.040, .030, .040], 10), 50))
        add(m, smooth(move(lathe([(0, .02), (.030, .01), (.034, -.01), (0, -.03)], 10), tuple(q0 * 1.02 + Vector((0, 0, z + h * .5)))), 50))
        for k in (1, 2, 3):
            u = k / 4
            p = q0 * (1 - u) + q1 * u
            add(m, box(.012, .012, h - .14, (p.x, p.y, z + .07), a, 0))
        for zz in (.24, .5, .76):
            mid, L = (q0 + q1) / 2, (q1 - q0).length
            add(m, move(box(L, .012, .014, (0, 0, 0), 0, 0), (mid.x, mid.y, z + h * zz), (0, 0, math.atan2((q1 - q0).y, (q1 - q0).x))))
    if glass:
        add('glass', smooth(lathe([(r * .93, z + .07), (r * .93, z + h - .08)], 6, phase=TAU / 12), 10))
    c = garden.crystal(h * .74, r * .40, 3 + level)
    add('crystal', move(c, (0, 0, z + .08)))
    for k in range(3 + level):
        a = TAU * k / (3 + level) + .4
        add('crystal', move(garden.crystal(h * (.34 + .1 * (k % 2)), r * .20, 11 + k), (math.cos(a) * r * .46, math.sin(a) * r * .46, z + .07), (.16 * math.sin(a), -.16 * math.cos(a), 0)))
    return z + h


def finial(z, k=1.0):
    add('bronze', smooth(fine_lathe([(0, z), (.12 * k, z), (.15 * k, z + .04 * k), (.07 * k, z + .09 * k), (.05 * k, z + .14 * k), (.11 * k, z + .22 * k), (.115 * k, z + .29 * k), (.05 * k, z + .39 * k), (.022 * k, z + .50 * k), (0, z + .62 * k)], 28, .03), 55))


def tiers(z, r, level, h=.52):
    """One roof, then smaller storeys above it for each upgrade."""
    for i in range(level + 1):
        k = 1 - i * .20
        roof(z - .02, r * k, h * k, .20 * k, max(5, 9 - i * 2))
        z += h * k * .62
        if i < level:
            z2 = z + .30
            add('bronze', prism(r * k * .40, r * k * .38, z - .12, z2 + .06, bevel=.01))
            add('glass', smooth(lathe([(r * k * .405, z - .02), (r * k * .405, z2 - .02)], 6, phase=TAU / 12), 10))
            z = z2
    return z


def beacon(kind, level):
    z = base(level, 1.22 if kind == 'mortar' else 1.02 if kind == 'lance' else 1.12)
    if kind == 'pulse':
        t = chamber(z, .50, .82, level)
        y, zz = -.50, z + .43                                       # the lens: a barrel of rings
        for d, r, w in ((.00, .27, .05), (.10, .24, .035), (.20, .26, .045), (.30, .22, .03)):
            add('bronze', smooth(move(torus(r, w, (0, 0, 0), 36, 10), (0, y - d, zz), (math.pi / 2, 0, 0)), 50))
        add('bronze', smooth(move(lathe([(.21, 0), (.235, .02), (.225, .32), (.205, .33), (.19, .02)], 36), (0, y + .02, zz), (math.pi / 2, 0, 0)), 40))
        add('orb', smooth(move(lathe([(0, .10), (.09, .08), (.16, .03), (.185, 0)], 28), (0, y - .24, zz), (math.pi / 2, 0, 0)), 60))
        if level:
            for s in (-1, 1):
                add('orb', smooth(move(lathe([(0, .05), (.05, .035), (.08, 0)], 18), (s * .40, y + .06, zz + .02), (math.pi / 2, 0, s * .5)), 60))
                add('bronze', smooth(move(torus(.095, .022, (0, 0, 0), 24, 8), (s * .40, y + .07, zz + .02), (math.pi / 2, 0, s * .5)), 50))
        finial(tiers(t, .98, level), 1.0)
    elif kind == 'arc':
        t = chamber(z, .46, .74, level)
        roof(t - .02, .92, .40, .18, 9)
        zt = t + .26
        for i in range(3 + level):                                  # a stack of drums
            r = .30 - i * .035
            add('bronze', smooth(fine_lathe([(0, zt), (r, zt), (r + .05, zt + .03), (r + .05, zt + .07), (r - .01, zt + .10), (r - .03, zt + .15), (0, zt + .15)], 40, .02), 45))
            zt += .15
        n = 5 + level
        for i in range(n):                                          # and a crown of horns, each with a star
            a = TAU * i / n
            c, s = math.cos(a), math.sin(a)
            horn = [(c * .20, s * .20, t + .40), (c * .52, s * .52, t + .46), (c * .66, s * .66, t + .82), (c * .52, s * .52, zt + .22 + level * .1), (c * .38, s * .38, zt + .40 + level * .12)]
            add('bronze', smooth(garden.tube(horn, [.045, .040, .032, .024, .016], 10), 60))
            add('orb', garden.orb(.075, (c * .37, s * .37, zt + .48 + level * .12)))
        add('orb', garden.orb(.19 + level * .02, (0, 0, zt + .24)))
        add('bronze', smooth(torus(.21 + level * .02, .022, (0, 0, zt + .24), 36, 8), 50))
    elif kind == 'frost':
        t = chamber(z, .48, .74, level)
        roof(t - .02, .94, .42, .18, 9)
        rng = random.Random(level + 4)
        add('ice', move(garden.crystal(1.15 + level * .34, .20 + level * .03, 5), (0, 0, t + .18)))
        for i in range(7 + level * 4):                              # ice has burst up through the tiles
            a, d = rng.uniform(0, TAU), rng.uniform(.10, .62)
            L = (.72 - d * .62) * (1 + level * .22)
            add('ice', move(garden.crystal(L, .055 + L * .07, i + 7), (math.cos(a) * d, math.sin(a) * d, t + .30 - d * .34), (-math.sin(a) * d * .9 * -1, math.cos(a) * d * .9 * -1 * -1, 0)))
    elif kind == 'mortar':
        t = chamber(z, .62, .46, level)
        add('bronze', prism(.80, .72, t, t + .10, bevel=.02))
        k = 1 + level * .12                                         # a cauldron on a cradle, tipped back
        pot = fine_lathe([(0, -.34 * k), (.26 * k, -.32 * k), (.42 * k, -.18 * k), (.47 * k, .04 * k), (.43 * k, .26 * k), (.36 * k, .40 * k), (.42 * k, .47 * k), (.44 * k, .55 * k), (.35 * k, .56 * k), (.31 * k, .44 * k), (.34 * k, .22 * k), (.30 * k, 0), (0, -.10 * k)], 64, .03)
        lib.relief(pot, .016, z0=-.12 * k, z1=.24 * k)
        for zz in (-.16, .28):
            add('bronze', smooth(move(torus((.445 if zz < 0 else .43) * k, .022, (0, 0, zz * k), 48, 8), (0, 0, t + .56 * k), (.62, 0, 0)), 50))
        add('bronze', smooth(move(pot, (0, 0, t + .56 * k), (.62, 0, 0)), 50))
        add('orb', smooth(move(lathe([(0, .16 * k), (.29 * k, .15 * k)], 28), (0, 0, t + .56 * k), (.62, 0, 0)), 60))
        for s in (-1, 1):
            add('bronze', smooth(garden.tube([(s * .62 * k, 0, t + .06), (s * .66 * k, 0, t + .36), (s * .56 * k, 0, t + .62 * k)], [.075, .065, .055], 10), 50))
            add('bronze', smooth(move(lathe([(0, .05), (.07, .045), (.085, 0), (.085, -.10)], 18), (s * .58 * k, 0, t + .60 * k), (0, s * math.pi / 2, 0)), 40))
        for i in range(level * 3):
            a = TAU * i / (level * 3) + .5
            add('bronze', smooth(garden.tube([(math.cos(a) * .72, math.sin(a) * .72, t + .04), (math.cos(a) * .92, math.sin(a) * .92, t + .20), (math.cos(a) * .84, math.sin(a) * .84, t + .46)], [.05, .04, .012], 8), 50))
    else:                                                          # lance: a slender tower between two mirrors
        t = chamber(z, .38, 1.16 + level * .16, level)
        zz = z + .62 + level * .08
        for r, w, d in ((.60, .030, 0), (.70 + level * .06, .020, .05)):
            add('bronze', smooth(move(torus(r, w, (0, 0, 0), 60, 8), (0, d, zz), (math.pi / 2, 0, 0)), 50))
        for i in range(12):
            a = TAU * i / 12
            add('bronze', smooth(garden.tube([(math.cos(a) * .59, 0, zz + math.sin(a) * .59), (math.cos(a) * .71, .05, zz + math.sin(a) * .71)], [.014, .010], 6), 50))
        add('orb', smooth(move(lathe([(0, .06), (.08, .045), (.13, 0)], 24), (0, -.36, zz), (math.pi / 2, 0, 0)), 60))
        add('bronze', smooth(move(torus(.15, .030, (0, 0, 0), 30, 8), (0, -.36, zz), (math.pi / 2, 0, 0)), 50))
        end = tiers(t, .74, level, .56)
        add('bronze', smooth(fine_lathe([(0, end - .04), (.10, end - .04), (.12, end + .02), (.05, end + .10), (.045, end + .46 + level * .2), (.075, end + .52 + level * .2), (.02, end + .62 + level * .2), (0, end + 1.15 + level * .25)], 20, .04), 55))


if __name__ == '__main__':
    kind = sys.argv[-1].replace('beacon_', '')
    lib.reset()
    out = []
    for level in range(3):
        P.clear()
        beacon(kind, level)
        for m, os_ in P.items():
            o = lib.join(os_, f'{m}{level}')
            if m == 'tile':
                lib.decimate(o, 9000)
            if m == 'stone':
                lib.decimate(o, 9000)
            if m == 'bronze':
                lib.decimate(o, 13000)
            for u in list(o.data.uv_layers):
                o.data.uv_layers.remove(u)
            o.data.materials.clear()
            out.append(o)
    solid = [o for o in out if o.name[:-1] in ('stone', 'tile', 'wood', 'bronze', 'ice')]
    lib.bake_masks(solid, samples=24, distance=.9, ground=False)
    lib.export(out, 'beacon_' + kind)
