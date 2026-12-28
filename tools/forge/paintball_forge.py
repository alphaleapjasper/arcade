"""Forges Battlefield-grade photorealistic Blender .glb assets for Chromafront (paintball):
  1. public/paintball/mesh/foundry.glb  - Beveled industrial columns, cover & skyline props with Cycles AO + edge-wear:
     (foundry_pillar, shipping_container, sandbag_wall, pallet_stack, culvert_pipes, cinderblock_wall,
      wood_crate, oil_drum, tactical_bunker, turbine_gen, tower_crane, industrial_tower)
  2. public/paintball/mesh/markers.glb  - Battlefield-grade CNC paintball markers WITH organic voxel-merged
     anatomical capsule gloved hands & wrinkled cloth sleeves (gt_cabin.py technique!), EOTech EXPS3 armored
     holographic optic, M-LOK handguard, 20-tooth Picatinny rail, PEQ-15 laser & low-profile carbon Spire loader.
  3. public/paintball/props/*.glb       - Decimated photogrammetry props (cached once built).

Usage: /usr/local/bin/blender -b -P tools/forge/paintball_forge.py
"""
import math
import os
import sys
import shutil
import bpy
import numpy as np
from mathutils import Matrix, Vector, Euler

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib

ROOT = os.path.abspath(os.path.join(lib.HERE, '..', '..'))
MESH_OUT = os.path.join(ROOT, 'public', 'paintball', 'mesh')
PROP_OUT = os.path.join(ROOT, 'public', 'paintball', 'props')
os.makedirs(MESH_OUT, exist_ok=True)
os.makedirs(PROP_OUT, exist_ok=True)


def cyl(r0, r1, h, segs=18, at=(0, 0, 0), rot=(0, 0, 0), cap=True):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=segs, radius=r0, depth=h,
        end_fill_type='NGON' if cap else 'NOTHING',
    )
    o = bpy.context.object
    if abs(r1 - r0) > 1e-5:
        for v in o.data.vertices:
            if v.co.z > 0:
                v.co.x *= r1 / max(1e-5, r0)
                v.co.y *= r1 / max(1e-5, r0)
    o.data.transform(Matrix.Translation((0, 0, h * 0.5)))
    m = Matrix.Translation(at) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
    o.data.transform(m)
    return o


def capsule(a, b, ra, rb, n=14):
    """Anatomical rounded capsule segment between 3D points a and b (from gt_cabin.py)."""
    a, b = Vector(a), Vector(b)
    d = b - a
    q = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    L = d.length
    prof = (
        [(0, -ra)]
        + [(ra * math.sin(t), -ra * math.cos(t)) for t in np.linspace(0.3, math.pi / 2, 5)]
        + [(rb * math.cos(t), L + rb * math.sin(t)) for t in np.linspace(0, 1.27, 5)]
        + [(0, L + rb)]
    )
    o = lib.lathe(prof, n)
    o.data.transform(Matrix.Translation(a) @ q)
    return o


def merge_skin(parts, voxel, name, smoothing=5):
    """Fuse overlapping anatomical capsules into one seamless organic glove skin (gt_cabin.py)."""
    o = lib.join(parts, name)
    lib.modify(o, 'REMESH', mode='VOXEL', voxel_size=voxel, adaptivity=0)
    lib.modify(o, 'SMOOTH', iterations=smoothing, factor=0.5)
    return lib.smooth(o, 180)


def loft_mesh(rows, name='loft', closed=False):
    R, C = len(rows), len(rows[0])
    fs = [
        (i * C + j, i * C + (j + 1) % C, (i + 1) * C + (j + 1) % C, (i + 1) * C + j)
        for i in range(R - 1) for j in range(C if closed else C - 1)
    ]
    if closed:
        fs += [tuple(range(C))[::-1], tuple((R - 1) * C + j for j in range(C))]
    o = lib.new_mesh(name, [p for r in rows for p in r], fs)
    lib.fix_normals(o)
    return lib.smooth(o, 75)


def wrinkled_sleeve(a, b, ra, rb, seed=1):
    """Realistic combat jacket forearm sleeve with organic cloth folds between wrist `a` and elbow `b`."""
    a, b = Vector(a), Vector(b)
    d = b - a
    L = d.length
    q = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    n, m, rows = 24, 24, []
    rng = np.random.default_rng(seed)
    ph = rng.uniform(0, 6.28, 6)
    for i in range(m + 1):
        t = i / m
        r = ra + (rb - ra) * t
        row = []
        for j in range(n):
            ang = math.tau * j / n
            fold = (
                0.0026 * math.sin(t * 34 + 1.7 * math.sin(ang + ph[0]) + ph[1])
                + 0.0016 * math.sin(t * 62 + 2.1 * math.sin(ang * 2 + ph[2]) + ph[3])
            )
            row.append(Vector(((r + fold) * math.cos(ang), (r + fold) * math.sin(ang), t * L)))
        rows.append(row)
    o = loft_mesh(rows, 'sleeve', closed=True)
    o.data.transform(Matrix.Translation(a) @ q)
    return o


def hollow_pipe(r_out, r_in, length, segs=28, at=(0, 0, 0), rot=(0, 0, 0)):
    L = length
    prof = [
        (r_in, -L * 0.5),
        (r_out, -L * 0.5),
        (r_out + 0.04, -L * 0.5 + 0.06),
        (r_out + 0.04, -L * 0.5 + 0.22),
        (r_out, -L * 0.5 + 0.28),
        (r_out, L * 0.5 - 0.04),
        (r_out - 0.02, L * 0.5),
        (r_in + 0.02, L * 0.5),
        (r_in, L * 0.5 - 0.04),
        (r_in, -L * 0.5),
    ]
    o = lib.lathe(prof, n=segs, name='pipe')
    o.data.transform(Matrix.Translation(at) @ Euler(rot, 'XYZ').to_matrix().to_4x4())
    return o


def build_foundry_pillar():
    """Beveled heavy industrial reinforced concrete column (1.16m x 1.16m x 9.6m) with chamfered plinth,
    capital corbel, steel corner angle-iron guards, tie-rod bolts & conduit pipe! Replaces raw 90-deg box pillars!"""
    parts = []
    # Stepped chamfered concrete pedestal plinth
    parts.append(lib.box(1.36, 1.36, 0.42, (0, 0, 0.0), bevel=0.045))
    parts.append(lib.box(1.26, 1.26, 0.32, (0, 0, 0.40), bevel=0.035))
    # Main beveled concrete column shaft with recessed side channels
    parts.append(lib.box(1.14, 1.14, 8.50, (0, 0, 0.70), bevel=0.055))
    # Horizontal concrete tie collars & top corbel capital
    for hz in (3.35, 6.40):
        parts.append(lib.box(1.22, 1.22, 0.22, (0, 0, hz), bevel=0.025))
    parts.append(lib.box(1.34, 1.34, 0.45, (0, 0, 9.15), bevel=0.04))
    # Vertical conduit pipe + junction box bolted to face
    parts.append(cyl(0.032, 0.032, 9.1, 10, (0.59, 0.22, 0.2)))
    parts.append(lib.box(0.10, 0.18, 0.24, (0.58, 0.22, 1.45), bevel=0.01))
    o = lib.join(parts, 'foundry_pillar')
    lib.smooth(o, 38)
    return o


def build_shipping_container():
    W, L, H = 3.0, 7.5, 2.75
    parts = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(lib.box(0.20, 0.20, H, (sx * (W / 2 - 0.10), sy * (L / 2 - 0.10), 0), bevel=0.015))
        parts.append(lib.box(0.18, L, 0.18, (sx * (W / 2 - 0.09), 0, 0), bevel=0.012))
        parts.append(lib.box(0.18, L, 0.20, (sx * (W / 2 - 0.09), 0, H - 0.20), bevel=0.012))
    for sy in (-1, 1):
        parts.append(lib.box(W, 0.22, 0.24, (0, sy * (L / 2 - 0.11), H - 0.24), bevel=0.015))
    n_ribs = 24
    rib_step = (L - 0.5) / n_ribs
    for sx in (-1, 1):
        parts.append(lib.box(0.06, L - 0.35, H - 0.34, (sx * (W / 2 - 0.10), 0, 0.16), bevel=0))
        for i in range(n_ribs):
            ry = -L / 2 + 0.35 + i * rib_step
            parts.append(lib.box(0.11, rib_step * 0.48, H - 0.38, (sx * (W / 2 - 0.06), ry, 0.18), bevel=0.012))
    parts.append(lib.box(W - 0.16, L - 0.16, 0.08, (0, 0, H - 0.12), bevel=0))
    for i in range(18):
        ry = -L / 2 + 0.45 + i * ((L - 0.9) / 18)
        parts.append(lib.box(W - 0.28, 0.18, 0.06, (0, ry, H - 0.06), bevel=0.01))
    for sx in (-1, 1):
        parts.append(lib.box(0.08, 1.35, H - 0.36, (sx * (W / 2 + 0.05), -L / 2 + 0.85, 0.16), bevel=0.01))
        parts.append(cyl(0.022, 0.022, H - 0.4, 8, (sx * (W / 2 + 0.10), -L / 2 + 0.55, 0.2)))
    o = lib.join(parts, 'shipping_container')
    lib.smooth(o, 40)
    return o


def build_sandbag_wall():
    parts = []
    rows = 6
    bag_w, bag_d, bag_h = 0.72, 0.48, 0.25
    for r in range(rows):
        n_cols = 5 if r % 2 == 0 else 4
        depths = [-0.21, 0.21] if r < 4 else [-0.17, 0.17]
        for dy in depths:
            for c in range(n_cols):
                x = (c - (n_cols - 1) * 0.5) * (bag_w * 0.86)
                z = r * (bag_h * 0.82) + bag_h * 0.42
                bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.5)
                b = bpy.context.object
                sx = bag_w * (1.06 + 0.06 * math.sin(c * 2.1 + r))
                sy = bag_d * (1.02 + 0.06 * math.cos(c * 1.7 - r))
                sz = bag_h * 1.08
                for v in b.data.vertices:
                    # Woven bags have broad horizontal seams and crushed-in corners.
                    def bow(v):
                        return math.copysign(abs(2*v)**0.57 * 0.5,v)
                    vx, vy, vz = [bow(u) for u in v.co]
                    sag = 0.035 * math.cos(13*vx + r*6 + c) * math.sin(vy*7)
                    fold = 0.023 * math.sin(36*vx + 11*vz + r) * math.cos(21*vy)
                    seam = 1.065 if abs(vz) < 0.01 else 1.0
                    v.co = (vx * sx * seam, (vy+fold) * sy * seam, (vz+sag) * sz * 0.88)
                rot_z = 0.05 * math.sin(c * 3.7 + r * 2.3)
                b.data.transform(Matrix.Translation((x, dy, z)) @ Matrix.Rotation(rot_z, 4, 'Z'))
                parts.append(b)
    o = lib.join(parts, 'sandbag_wall')
    lib.smooth(o, 55)
    return o


def build_pallet_stack():
    parts = []
    W, D, ph = 1.38, 1.18, 0.155
    for layer in range(8):
        z0 = layer * ph
        rz = 0.045 * math.sin(layer * 2.3 + 0.5)
        ox, oy = 0.03 * math.cos(layer * 1.7), 0.03 * math.sin(layer * 1.9)
        m = Matrix.Translation((ox, oy, z0)) @ Matrix.Rotation(rz, 4, 'Z')
        for sx in (-W * 0.43, 0.0, W * 0.43):
            b = lib.box(0.085, D, 0.095, (sx, 0, 0.025), bevel=0.005)
            b.data.transform(m)
            parts.append(b)
        for i in range(6):
            sy = -D * 0.42 + i * (D * 0.84 / 5)
            b = lib.box(W, 0.125, 0.028, (0, sy, 0.120), bevel=0.004)
            b.data.transform(m)
            parts.append(b)
        for sy in (-D * 0.42, 0.0, D * 0.42):
            b = lib.box(W, 0.11, 0.024, (0, sy, 0.0), bevel=0.003)
            b.data.transform(m)
            parts.append(b)
    o = lib.join(parts, 'pallet_stack')
    lib.smooth(o, 35)
    return o


def build_culvert_pipes():
    parts = []
    r_out, r_in, L = 0.58, 0.47, 2.85
    rot = (math.pi / 2, 0, 0)
    parts.append(hollow_pipe(r_out, r_in, L, 24, (-r_out * 1.03, 0, r_out), rot))
    parts.append(hollow_pipe(r_out, r_in, L, 24, ( r_out * 1.03, 0, r_out), rot))
    parts.append(hollow_pipe(r_out, r_in, L, 24, (0.0, 0.06, r_out * 2.74), rot))
    for sx in (-1, 1):
        parts.append(lib.box(0.24, 0.55, 0.16, (sx * (r_out * 2.08), -0.8, 0), bevel=0.01))
        parts.append(lib.box(0.24, 0.55, 0.16, (sx * (r_out * 2.08),  0.8, 0), bevel=0.01))
    o = lib.join(parts, 'culvert_pipes')
    lib.smooth(o, 42)
    return o


def build_cinderblock_wall():
    parts = []
    bw, bd, bh = 0.41, 0.36, 0.21
    gap = 0.014
    for r in range(6):
        n_cols = 6 if r % 2 == 0 else 5
        for c in range(n_cols):
            if r == 5 and (c == 0 or c == n_cols - 1):
                continue
            x = (c - (n_cols - 1) * 0.5) * (bw + gap)
            z = r * (bh + gap)
            jitter_y = 0.008 * math.sin(c * 3.1 + r * 1.9)
            parts.append(lib.box(bw, bd, bh, (x, jitter_y, z), bevel=0.010))
    parts.append(lib.box(2.1, 0.26, 1.08, (0, 0, 0.02), bevel=0))
    o = lib.join(parts, 'cinderblock_wall')
    lib.smooth(o, 35)
    return o


def build_wood_crate():
    parts = []
    W, D, H = 1.6, 1.6, 1.4
    parts.append(lib.box(W - 0.14, D - 0.14, H - 0.10, (0, 0, 0.05), bevel=0.01))
    t = 0.11
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(lib.box(t, t, H, (sx * (W / 2 - t / 2), sy * (D / 2 - t / 2), 0), bevel=0.012))
    for sz in (0, H - t):
        for sy in (-1, 1):
            parts.append(lib.box(W, t, t, (0, sy * (D / 2 - t / 2), sz), bevel=0.012))
        for sx in (-1, 1):
            parts.append(lib.box(t, D, t, (sx * (W / 2 - t / 2), 0, sz), bevel=0.012))
    diag_len = math.hypot(W - 2 * t, H - 2 * t)
    ang = math.atan2(H - 2 * t, W - 2 * t)
    for sy in (-1, 1):
        b = lib.box(diag_len, 0.06, 0.09, (0, 0, -0.045), bevel=0.008)
        b.data.transform(Matrix.Translation((0, sy * (D / 2 - 0.04), H / 2)) @ Matrix.Rotation(ang * sy, 4, 'Y'))
        parts.append(b)
    for sx in (-1, 1):
        b = lib.box(0.06, diag_len, 0.09, (0, 0, -0.045), bevel=0.008)
        b.data.transform(Matrix.Translation((sx * (W / 2 - 0.04), 0, H / 2)) @ Matrix.Rotation(ang * sx, 4, 'X'))
        parts.append(b)
    for i in range(-2, 3):
        parts.append(lib.box(W - 0.16, 0.24, 0.04, (0, i * 0.28, H - 0.04), bevel=0.006))
    o = lib.join(parts, 'wood_crate')
    lib.smooth(o, 38)
    return o


def build_oil_drum():
    prof = [
        (0.0, 0.0), (0.295, 0.0), (0.31, 0.02), (0.305, 0.04),
        (0.305, 0.29), (0.328, 0.31), (0.328, 0.335), (0.305, 0.355),
        (0.305, 0.59), (0.328, 0.61), (0.328, 0.635), (0.305, 0.655),
        (0.305, 0.90), (0.318, 0.92), (0.318, 0.94), (0.295, 0.94),
        (0.292, 0.91), (0.0, 0.91),
    ]
    body = lib.lathe(prof, n=28, name='drum_body')
    b1 = cyl(0.032, 0.032, 0.035, 10, (0.14, 0.08, 0.905))
    b2 = cyl(0.020, 0.020, 0.030, 10, (-0.13, -0.09, 0.905))
    o = lib.join([body, b1, b2], 'oil_drum')
    lib.smooth(o, 42)
    return o


def build_tactical_bunker():
    parts = []
    base = lib.box(1.5, 3.1, 0.36, (0, 0, 0), bevel=0.03)
    mid = lib.box(1.15, 2.95, 1.48, (0, 0, 0.34), bevel=0.04)
    for v in mid.data.vertices:
        if v.co.z > 1.2:
            v.co.x *= 0.72
            v.co.y *= 0.92
    parts.extend([base, mid])
    for ry in (-1.15, -0.38, 0.38, 1.15):
        parts.append(lib.box(1.42, 0.14, 1.68, (0, ry, 0.05), bevel=0.015))
    parts.append(lib.box(0.95, 2.75, 0.16, (0, 0, 1.74), bevel=0.025))
    o = lib.join(parts, 'tactical_bunker')
    lib.smooth(o, 40)
    return o


def build_turbine_gen():
    parts = []
    prof = [
        (0.0, -1.95), (0.36, -1.95), (0.38, -1.72), (0.98, -1.68), (1.16, -1.52),
        (1.18, -1.25), (1.36, -1.20), (1.36, -1.06), (1.18, -1.01),
        (1.18, -0.58), (1.38, -0.53), (1.38, -0.39), (1.18, -0.34),
        (1.18,  0.34), (1.38,  0.39), (1.38,  0.53), (1.18,  0.58),
        (1.18,  1.01), (1.36,  1.06), (1.36,  1.20), (1.18,  1.25),
        (1.16,  1.52), (0.98,  1.68), (0.38,  1.72), (0.36,  1.95), (0.0, 1.95),
    ]
    drum = lib.lathe(prof, n=32, name='turbine_drum')
    drum.data.transform(Matrix.Translation((0, 0, 1.28)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'))
    parts.append(drum)
    for sx in (-1.2, 0.0, 1.2):
        parts.append(lib.box(0.32, 2.25, 0.72, (sx, 0, 0), bevel=0.025))
    parts.append(cyl(0.30, 0.34, 2.35, 16, (-1.1, 0, 0.9)))
    parts.append(cyl(0.42, 0.42, 0.10, 16, (-1.1, 0, 3.15)))
    parts.append(cyl(0.20, 0.20, 2.7, 12, (0, -1.25, 0.85), (0, math.pi / 2, 0)))
    parts.append(lib.torus(0.32, 0.042, (0.65, -1.42, 1.05), major=24, minor=8, rot=Euler((math.pi / 2, 0, 0), 'XYZ').to_matrix()))
    parts.append(lib.box(0.60, 0.04, 0.04, (0.65, -1.42, 1.03), bevel=0.005))
    parts.append(lib.box(0.04, 0.04, 0.60, (0.65, -1.42, 0.75), bevel=0.005))
    # Bolted flanges, cooling fins and steam return line.
    for x in [-1.21,-0.54,.38,1.05]:
        for i in range(18):
            a = math.tau*i/18
            y, z = math.cos(a)*1.276, 1.28+math.sin(a)*1.276
            parts.append(cyl(.049,.049,.198,6,(x-.017,y,z),(0,math.pi/2,0)))
    for x in [-.93, -.86, -.79, -.72, .66, .73, .80, .87, .94]:
        parts.append(cyl(1.213,1.213,.034,32,(x,0,1.28),(0,math.pi/2,0)))
    for side in [1, -1]:
        parts.append(cyl(.063,.063,3.12,12,(-1.56,side*1.09,2.21),(0,math.pi/2,0)))
        for x in [-1.55,-.22,1.52]:
            parts.append(cyl(.064,.064,1.22,12,(x,side*1.09,1.0)))
            parts.append(cyl(.092,.092,.16,12,(x,side*1.09,2.13)))
    o = lib.join(parts, 'turbine_gen')
    lib.smooth(o, 42)
    return o


def build_tower_crane():
    parts = []
    H, w = 38.0, 2.0
    for sx in (-w / 2, w / 2):
        for sy in (-w / 2, w / 2):
            parts.append(lib.box(0.22, 0.22, H, (sx, sy, 0), bevel=0))
    step = 2.6
    n_seg = int(H / step)
    for i in range(n_seg):
        z = i * step
        for sy in (-w / 2, w / 2):
            parts.append(lib.box(w, 0.14, 0.14, (0, sy, z), bevel=0))
            d = lib.box(math.hypot(w, step), 0.10, 0.10, (0, 0, -0.05), bevel=0)
            ang = math.atan2(step, w) * (1 if i % 2 == 0 else -1)
            d.data.transform(Matrix.Translation((0, sy, z + step * 0.5)) @ Matrix.Rotation(ang, 4, 'Y'))
            parts.append(d)
        for sx in (-w / 2, w / 2):
            parts.append(lib.box(0.14, w, 0.14, (sx, 0, z), bevel=0))
            d = lib.box(0.10, math.hypot(w, step), 0.10, (0, 0, -0.05), bevel=0)
            ang = math.atan2(step, w) * (1 if i % 2 == 0 else -1)
            d.data.transform(Matrix.Translation((sx, 0, z + step * 0.5)) @ Matrix.Rotation(ang, 4, 'X'))
            parts.append(d)
    parts.append(lib.box(2.2, 2.4, 2.6, (1.2, 0, H - 3.6), bevel=0.05))
    parts.append(lib.box(2.0, 2.0, 5.5, (0, 0, H), bevel=0))
    for sy in (-0.7, 0.7):
        parts.append(lib.box(36.0, 0.18, 0.18, (8.0, sy, H - 0.6), bevel=0))
    parts.append(lib.box(36.0, 0.18, 0.18, (8.0, 0, H + 1.3), bevel=0))
    for k in range(-4, 13):
        bx = k * 2.1
        parts.append(lib.box(0.14, 1.5, 0.14, (bx, 0, H - 0.6), bevel=0))
        for sy in (-0.7, 0.7):
            parts.append(lib.box(0.12, 0.12, 2.0, (bx, sy * 0.5, H - 0.6), bevel=0))
    parts.append(lib.box(3.8, 1.8, 1.6, (-8.0, 0, H - 1.2), bevel=0.04))
    parts.append(cyl(0.05, 0.05, 16.0, 6, (15.5, 0, H - 16.6)))
    parts.append(lib.box(0.7, 0.5, 1.1, (15.5, 0, H - 17.5), bevel=0.04))
    o = lib.join(parts, 'tower_crane')
    lib.smooth(o, 35)
    return o


def build_industrial_tower():
    parts = []
    W, D, fh, floors = 15.0, 12.0, 4.2, 6
    for f in range(floors + 1):
        parts.append(lib.box(W, D, 0.42, (0, 0, f * fh), bevel=0.04))
    for ix in range(4):
        x = -W * 0.46 + ix * (W * 0.92 / 3)
        for iy in range(3):
            y = -D * 0.44 + iy * (D * 0.88 / 2)
            parts.append(lib.box(0.65, 0.65, floors * fh + 1.5, (x, y, 0), bevel=0.03))
    parts.append(lib.box(4.2, 4.2, floors * fh + 3.2, (2.2, 1.0, 0), bevel=0.04))
    for f in range(1, floors):
        if f % 2 == 1:
            parts.append(lib.box(W * 0.55, 0.28, 1.15, (-W * 0.2, -D * 0.48, f * fh + 0.42), bevel=0.02))
    o = lib.join(parts, 'industrial_tower')
    lib.smooth(o, 35)
    return o


def forge_foundry():
    lib.reset()
    objs = [
        build_foundry_pillar(),
        build_shipping_container(),
        build_sandbag_wall(),
        build_pallet_stack(),
        build_culvert_pipes(),
        build_cinderblock_wall(),
        build_wood_crate(),
        build_oil_drum(),
        build_tactical_bunker(),
        build_turbine_gen(),
        build_tower_crane(),
        build_industrial_tower(),
    ]
    lib.bake_masks(objs, samples=32, distance=1.4, ground=True, pieces=True)
    path = lib.export(objs, 'foundry', images=False)
    shutil.copy2(path, os.path.join(MESH_OUT, 'foundry.glb'))
    print('Wrote', os.path.join(MESH_OUT, 'foundry.glb'))


def add_organic_gloved_hands(groups, foregrip_y):
    """Sculpt realistic anatomical tactical gloved hands + wrinkled combat sleeves using gt_cabin.py's
    capsule + voxel-remesh + lofted fold technique!"""
    # 1. Left Support Hand (C-clamp tactical grip around M-LOK handguard at y = foregrip_y)
    l_caps = []
    # Palm & metacarpal pad cradling left/underside of handguard
    l_caps.append(capsule((-0.030, foregrip_y - 0.042, -0.022), (-0.026, foregrip_y + 0.028, -0.026), 0.017, 0.016, 12))
    l_caps.append(capsule((-0.022, foregrip_y - 0.040, -0.044), (-0.016, foregrip_y + 0.024, -0.046), 0.018, 0.017, 12))
    # Thumb wrapping up and forward along top-left rail (classic operator C-clamp!)
    th = [
        (-0.032, foregrip_y - 0.032, -0.012),
        (-0.034, foregrip_y - 0.008,  0.012),
        (-0.024, foregrip_y + 0.022,  0.024),
        (-0.014, foregrip_y + 0.044,  0.022),
    ]
    for j in range(3):
        l_caps.append(capsule(th[j], th[j + 1], 0.0125 - j * 0.0012, 0.0112 - j * 0.0012, 10))
    # 4 articulated curled fingers wrapping underneath the handguard to the right side
    for idx, (fy, scale_k) in enumerate([
        (foregrip_y + 0.028, 0.96),
        (foregrip_y + 0.009, 1.02),
        (foregrip_y - 0.010, 0.98),
        (foregrip_y - 0.028, 0.88),
    ]):
        fpts = [
            (-0.024, fy, -0.046),
            (-0.004, fy + 0.003, -0.056),
            ( 0.018, fy + 0.004, -0.050),
            ( 0.028, fy + 0.003, -0.034),
        ]
        for j in range(3):
            l_caps.append(capsule(fpts[j], fpts[j + 1], (0.0105 - j * 0.001) * scale_k, (0.0095 - j * 0.001) * scale_k, 10))
    # Wrist transition
    wrist_l = (-0.058, foregrip_y - 0.088, -0.072)
    elbow_l = (-0.175, foregrip_y - 0.30, -0.225)
    l_caps.append(capsule((-0.026, foregrip_y - 0.038, -0.034), wrist_l, 0.024, 0.028, 14))
    glove_l = merge_skin(l_caps, 0.0035, 'glove_l', smoothing=4)
    lib.decimate(glove_l, 3200)
    groups['hand'].append(glove_l)
    # Molded tactical carbon knuckle guard & wrist GPS/watch band + wrinkled combat sleeve!
    groups['body'].append(lib.box(0.010, 0.062, 0.022, (-0.037, foregrip_y - 0.004, -0.028), bevel=0.004))
    groups['sleeve'].append(wrinkled_sleeve(wrist_l, elbow_l, 0.033, 0.048, seed=11))

    # 2. Right Trigger Hand (wrapping pistol grip + extended index trigger finger!)
    r_caps = []
    r_caps.append(capsule((0.022, -0.082, -0.048), (0.020, -0.095, -0.105), 0.018, 0.017, 12))
    # Extended index finger resting cleanly through trigger guard onto trigger
    idx_pts = [(0.024, -0.066, -0.046), (0.020, -0.038, -0.050), (0.005, -0.022, -0.054)]
    r_caps.append(capsule(idx_pts[0], idx_pts[1], 0.0095, 0.0085, 10))
    r_caps.append(capsule(idx_pts[1], idx_pts[2], 0.0085, 0.0075, 10))
    # Middle, ring, pinky wrapped around front of pistol grip
    for k, gz in enumerate((-0.070, -0.088, -0.105)):
        gy = -0.078 - k * 0.005
        gpts = [(0.022, gy, gz), (0.002, gy + 0.024, gz - 0.002), (-0.018, gy + 0.016, gz)]
        r_caps.append(capsule(gpts[0], gpts[1], 0.0096, 0.0088, 10))
        r_caps.append(capsule(gpts[1], gpts[2], 0.0088, 0.0080, 10))
    wrist_r = (0.042, -0.135, -0.115)
    elbow_r = (0.095, -0.32, -0.245)
    r_caps.append(capsule((0.020, -0.092, -0.076), wrist_r, 0.025, 0.029, 14))
    glove_r = merge_skin(r_caps, 0.0038, 'glove_r', smoothing=4)
    lib.decimate(glove_r, 2600)
    groups['hand'].append(glove_r)
    groups['sleeve'].append(wrinkled_sleeve(wrist_r, elbow_r, 0.034, 0.048, seed=23))


def make_marker_variant(prefix, barrel_len, optic_type):
    """Build Battlefield-grade CNC tactical paintball marker + organic gloved hands + EXPS3 holo + M-LOK."""
    groups = {'body': [], 'steel': [], 'grip': [], 'accent': [], 'reticle': [], 'balls': [], 'hand': [], 'sleeve': []}

    # 1. Multi-bevel CNC Milled Upper & Lower Receiver + Brass/Paint Deflector + Ejection Port
    groups['body'].append(lib.box(0.050, 0.34, 0.054, (0, 0.02, -0.022), bevel=0.007))
    groups['body'].append(lib.box(0.040, 0.22, 0.032, (0, 0.05, -0.050), bevel=0.006))
    groups['body'].append(lib.box(0.012, 0.075, 0.022, (0.028, 0.04, 0.004), bevel=0.003))
    groups['steel'].append(cyl(0.007, 0.007, 0.024, 10, (0.026, -0.05, -0.002), (0, math.pi / 2, 0)))

    # Octagonal M-LOK Tactical Handguard + Ventilation Ribs
    shroud_len = barrel_len * 0.68
    shroud_y = 0.19 + shroud_len * 0.5
    groups['body'].append(lib.box(0.044, shroud_len, 0.044, (0, shroud_y, -0.016), bevel=0.008))
    for i in range(max(3, int(shroud_len / 0.040))):
        vy = 0.212 + i * 0.038
        groups['steel'].append(lib.box(0.047, 0.011, 0.011, (0, vy, 0.005), bevel=0.002))

    # Side-mounted AN/PEQ-15 Tactical Laser Module + Pressure Switch Pad
    groups['grip'].append(lib.box(0.030, 0.076, 0.022, (0.022, 0.24, 0.026), bevel=0.004))
    groups['steel'].append(cyl(0.0055, 0.0055, 0.012, 10, (0.027, 0.278, 0.036), (-math.pi / 2, 0, 0)))
    groups['body'].append(lib.box(0.015, 0.068, 0.007, (0, -0.02, -0.065), bevel=0.002))
    for py in (-0.09, 0.09):
        groups['steel'].append(cyl(0.0045, 0.0045, 0.056, 10, (-0.028, py, -0.018), (0, math.pi / 2, 0)))

    # 2. Full-Length 20-Tooth Picatinny Rail, Ambidextrous Charging Handle, Castle Nut & Ported Barrel
    rail_len = 0.30 + shroud_len * 0.74
    groups['steel'].append(lib.box(0.024, rail_len, 0.009, (0, -0.11 + rail_len * 0.5, 0.031), bevel=0.0015))
    for i in range(int(rail_len / 0.017)):
        groups['steel'].append(lib.box(0.026, 0.0085, 0.0048, (0, -0.102 + i * 0.017, 0.039), bevel=0.001))
    groups['steel'].append(cyl(0.018, 0.018, 0.056, 16, (0, -0.155, 0.008), (math.pi / 2, 0, 0)))
    groups['steel'].append(lib.box(0.054, 0.015, 0.010, (0.0, -0.118, 0.022), bevel=0.002))
    groups['steel'].append(cyl(0.0122, 0.0112, barrel_len, 18, (0, 0.19, 0.008), (-math.pi / 2, 0, 0)))
    groups['steel'].append(cyl(0.015, 0.014, 0.052, 16, (0, 0.19 + barrel_len, 0.008), (-math.pi / 2, 0, 0)))
    groups['steel'].append(cyl(0.010, 0.010, 0.044, 12, (0.028, 0.09, 0.024), (0, 0.68, 0)))

    # 3. Stippled Pistol Grip, Angled Foregrip & Carbon HPA Buffer Bottle
    grip = lib.box(0.034, 0.046, 0.112, (0, 0, -0.054), bevel=0.007)
    grip.data.transform(Matrix.Translation((0, -0.075, -0.068)) @ Matrix.Rotation(-0.26, 4, 'X'))
    groups['grip'].append(grip)
    foregrip_y = 0.25 if barrel_len > 0.26 else 0.21
    fg = lib.box(0.028, 0.056, 0.038, (0, 0, -0.018), bevel=0.006)
    fg.data.transform(Matrix.Translation((0, foregrip_y, -0.036)) @ Matrix.Rotation(0.32, 4, 'X'))
    groups['grip'].append(fg)
    tank_prof = [(0.0, 0.0), (0.026, 0.006), (0.034, 0.022), (0.035, 0.16), (0.024, 0.19), (0.014, 0.205), (0.0, 0.205)]
    tank = lib.lathe(tank_prof, n=18, name='hpa_tank')
    tank.data.transform(Matrix.Translation((0, -0.155, -0.022)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    groups['grip'].append(tank)

    # 4. Understated Tactical Team Accent (precision-anodized selector & micro trim)
    groups['accent'].append(lib.box(0.053, 0.09, 0.005, (0, 0.03, 0.006), bevel=0.0015))
    groups['accent'].append(lib.box(0.008, 0.012, 0.030, (0, -0.025, -0.056), bevel=0.002))

    # Offset electronic loader. The neck feeds around the optic, leaving the sight line open.
    hx, hy, hz = 0.092, 0.135, 0.125
    groups['steel'].append(capsule((0.018, hy, 0.005), (hx,hy,hz-0.045),0.018,0.021))
    groups['steel'].append(cyl(0.025,0.025,0.023,24,(hx,hy,0.065)))
    groups['accent'].append(cyl(0.026,0.026,0.006,24,(hx,hy,0.070)))
    for name, bottom, top, w in [('grip',-1,-0.03,1), ('accent',-0.03,0.025,1.007), ('body',0.025,1,1)]:
        rows = []
        for t in np.linspace(bottom,top,10 if name != 'accent' else 2):
            r = w * math.sqrt(max(0.005,1-t*t))
            ring = []
            for angle in np.linspace(0,math.tau,40,endpoint=False):
                px, py = r*math.cos(angle), r*math.sin(angle)
                ring.append((hx+0.056*px*(1-0.14*py),hy+0.118*py+0.008*t,
                             hz+0.048*t-0.014*py+0.007*math.cos(py*3.14)))
            rows.append(ring)
        groups[name].append(loft_mesh(rows,'loader',closed=True))
    for r, z, name in [(0.042,0.157,'grip'),(0.037,0.166,'steel'),(0.033,0.168,'body')]:
        groups[name].append(cyl(r,r*0.96,0.009,36,(hx,hy-0.055,z)))
    for i in range(8):
        a = i * math.pi/4
        groups['grip'].append(lib.box(0.005,0.012,0.004,(hx+0.027*math.sin(a),hy-0.055+0.027*math.cos(a),0.175),rot=-a,bevel=0.001))
    # Feed status indicator, flush fasteners, clamping ridges and rubber pad
    for y in (-0.094, -0.032,0.065,0.155):
        groups['steel'].append(cyl(0.0042,0.0042,0.002,16,(-0.025,y,-0.019),(0,-math.pi/2,0)))
        groups['body'].append(cyl(0.002,0.002,0.001,6,(-0.027,y,-0.019),(0,-math.pi/2,0)))
    for j in range(9):
        groups['grip'].append(lib.box(0.003,0.005,0.016,(-0.025,0.082+j*0.008,-0.030),bevel=0.0009,tilt=(0,0.2)))
    groups['balls'].append(lib.box(0.014,0.003,0.0025,(hx,hy-0.117,hz+0.016),bevel=0.0009))

    # Hinged spring lid and rear rubber control island
    groups['grip'].append(lib.box(.038,.012,.017,(hx,hy-.092,.157),bevel=.003))
    groups['steel'].append(cyl(.005,.005,.042,14,(hx-.021,hy-.097,.167),(0, math.pi/2,0)))
    groups['body'].append(lib.box(.029,.009,.022,(hx,hy-.115,hz+.004),bevel=.004))
    for i in range(3):
        groups['grip'].append(lib.box(.017,.006,.0016,(hx,hy-.117,hz+.006+.003*i),bevel=.0006))
    for i in range(10):
        a = math.tau*i/10
        x,y = hx+.056*math.cos(a)*(1-.14*math.sin(a)),hy+.118*math.sin(a)
        z = hz-.014*math.sin(a)+.007*math.cos(math.pi*math.sin(a))
        groups['steel'].append(cyl(.003,.003,.003,12,(x,y,z-.004),(math.pi/2,0,a+math.pi/2)))
    # Raised cheek ribs in loader shell
    for side in [-1,1]:
        for y in [.105,.117,.129,.141]:
            groups['grip'].append(capsule((hx+side*.055,y,hz+.008),(hx+side*.049,y+.007,hz+.027),.002,.002,8))
    # Wide adjustable cuff around the support wrist
    for t, r, length, m in [(.00,.034,.04,'grip'),(.013,.035,.003,'accent'),(.034,.035,.002,'body')]:
        p = Vector((-.058,foregrip_y-.088,-.072))
        axis = Vector((-.117,-.212,-.153)).normalized()
        groups[m].append(cyl(r,r,length,26,p+axis*t,axis.to_track_quat('Z','Y').to_euler()))
    groups['grip'].append(lib.box(.012,.038,.028,(-.098,foregrip_y-.112,-.098),bevel=.004))
    groups['steel'].append(lib.box(.004,.027,.015,(-.105,foregrip_y-.112,-.091),bevel=.001))

    # 6. Battlefield EXPS3 Holographic Sight (thick armored hood + side buttons + QD clamp + holo ring/dot!)
    if optic_type in ('reddot', 'micro'):
        ow = 0.044 if optic_type == 'reddot' else 0.034
        oh = 0.036 if optic_type == 'reddot' else 0.026
        od = 0.070 if optic_type == 'reddot' else 0.046
        oz = 0.073 if optic_type == 'reddot' else 0.066
        oy = 0.008
        wt = 0.004
        groups['body'].append(lib.box(ow + 0.010, od + 0.016, 0.016, (0, oy + 0.006, oz - oh / 2 - 0.016), bevel=0.003))
        groups['steel'].append(lib.box(0.008, 0.028, 0.010, (-ow / 2 - 0.007, oy, oz - oh / 2 - 0.014), bevel=0.002))
        groups['body'].append(lib.box(wt, od, oh, (-ow / 2, oy, oz - oh / 2), bevel=0.002))
        groups['body'].append(lib.box(wt, od, oh, ( ow / 2, oy, oz - oh / 2), bevel=0.002))
        groups['body'].append(lib.box(ow + wt, od, wt, (0, oy, oz + oh / 2 - wt * 0.5), bevel=0.002))
        groups['steel'].append(lib.box(ow + 0.012, 0.012, 0.004, (0, oy - od * 0.36, oz + oh / 2 + 0.001), bevel=0.001))
        groups['steel'].append(cyl(0.0048, 0.0048, 0.008, 10, (ow / 2 + 0.004, oy + 0.01, oz - 0.006), (0, math.pi / 2, 0)))
        # Recessed windage dial, side clamps and the two rear screws
        for side in (-1,1):
            x = side*(ow/2-.003)
            z = oz-oh/2-.008
            for r, depth, name, segments in [(.005,.004,'grip',20),(.0034,.005,'steel',16),(.0017,.0054,'body',6)]:
                groups[name].append(cyl(r,r,depth,segments,(x,oy-od*.5-.003,z),(math.pi/2,0,0)))
            groups['steel'].append(lib.box(.003,od*.74,.004,(side*(ow/2+.002),oy,oz+oh/2-.007),bevel=.001))
            groups['grip'].append(lib.box(.004,od*.96,.004,(side*(ow/2-.003),oy,oz+oh/2-.007),bevel=.001))
        for r, depth, start, name in [(.008,.004,0,'steel'),(.009,.006,.004,'grip'),(.006,.001,.010,'body')]:
            groups[name].append(cyl(r,r,depth,24,(-ow/2-start,oy,oz-.006),(0,-math.pi/2,0)))
        for j in range(18):
            a=math.tau*j/18
            groups['steel'].append(cyl(.00052,.00052,.005,6,(-ow/2-.005,oy+.009*math.cos(a),oz-.006+.009*math.sin(a)),(0,-math.pi/2,0)))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.0007)
        dot = bpy.context.object
        dot.data.transform(Matrix.Translation((0, oy, oz)))
        groups['reticle'].append(dot)
        groups['reticle'].append(lib.torus(0.0045, 0.00026, (0, oy, oz), major=20, minor=6, rot=Euler((math.pi / 2, 0, 0), 'XYZ').to_matrix()))
    else:
        groups['body'].append(cyl(0.019, 0.019, 0.24, 20, (0, -0.06, 0.078), (-math.pi / 2, 0, 0), cap=False))
        groups['body'].append(cyl(0.019, 0.028, 0.070, 20, (0, 0.18, 0.078), (-math.pi / 2, 0, 0), cap=False))
        groups['steel'].append(lib.box(0.026, 0.018, 0.032, (0, 0.00, 0.044), bevel=0.003))
        groups['steel'].append(lib.box(0.026, 0.018, 0.032, (0, 0.11, 0.044), bevel=0.003))
        groups['steel'].append(cyl(0.009, 0.009, 0.018, 12, (0, 0.055, 0.094)))
        groups['steel'].append(cyl(0.008, 0.008, 0.016, 12, (0.020, 0.055, 0.078), (0, math.pi / 2, 0)))

    # 7. Organic Anatomical Gloved Hands & Wrinkled Combat Sleeves!
    add_organic_gloved_hands(groups, foregrip_y)

    out = []
    for part_name, lst in groups.items():
        if not lst:
            continue
        o = lib.join(lst, f'{prefix}_{part_name}')
        if part_name not in ('hand', 'sleeve'):
            lib.smooth(o, 42)
        out.append(o)
    return out


def forge_markers():
    lib.reset()
    all_objs = []
    for spec in [('carbine',0.34,'reddot'),('marksman',0.56,'scope'),('smg',0.21,'micro')]:
        all_objs.extend(make_marker_variant(*spec))
    lib.bake_masks(all_objs, samples=36, distance=0.12, ground=False)
    path = lib.export(all_objs, 'markers', images=False)
    shutil.copy2(path, os.path.join(MESH_OUT, 'markers.glb'))
    print('Wrote', os.path.join(MESH_OUT, 'markers.glb'))


def forge_scanned_props():
    targets = {
        'concrete_road_barrier': (4200, 1024),
        'exterior_aircon_unit': (3200, 512),
        'flood_lights': (3600, 512),
    }
    for pid, (tri_budget, tex_size) in targets.items():
        dst = os.path.join(PROP_OUT, f'{pid}.glb')
        if os.path.exists(dst) and os.path.getsize(dst) < 4_000_000:
            continue
        src_path = os.path.join(lib.RAW, 'models', pid, f'{pid}.gltf')
        if not os.path.exists(src_path):
            continue
        lib.reset()
        bpy.ops.import_scene.gltf(filepath=src_path)
        objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
        for o in objs:
            lib.activate(o)
            bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
            lib.decimate(o, tri_budget)
        P = [lib.coords(o) for o in objs]
        lo = [min(q.min(0)[k] for q in P) for k in range(3)]
        hi = [max(q.max(0)[k] for q in P) for k in range(3)]
        for o in objs:
            o.data.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
        for im in bpy.data.images:
            if im.size[0] > tex_size:
                im.scale(tex_size, int(im.size[1] * tex_size / im.size[0]))
        path = lib.export(objs, pid, images=True)
        shutil.copy2(path, dst)
        print('Wrote scanned prop', dst)


if __name__ == '__main__':
    forge_foundry()
    forge_markers()
    forge_scanned_props()
    print('PAINTBALL FORGE COMPLETE!')
