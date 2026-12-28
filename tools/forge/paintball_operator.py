"""Forges a photorealistic rigged Modern Tactical Paintball Operator (public/paintball/chars/operator.glb)
fitted to the shared UAL2 skeleton so all animations in public/realm/motion/moves.glb play seamlessly!

Uses tools/forge/body.py (human_base_meshes_bundle.blend) + real folded cloth, cargo trousers, combat boots,
tactical gloves, MOLLE plate-carrier vest, rear paintball pod pack, FAST tactical helmet, full-face thermal
paintball goggles/mask, and a loose rifle mesh auto-attached to hand_r by src/realm/actor.js.

Usage: /usr/local/bin/blender -b -P tools/forge/paintball_operator.py
"""
import math
import os
import shutil
import sys
import bpy
import numpy as np
from mathutils import Matrix, Vector, Euler

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import body
import chars
import lib
from body import copy_weights, inflate, mirrored, region, rigid

ROOT = os.path.abspath(os.path.join(lib.HERE, '..', '..'))
CHAR_OUT = os.path.join(ROOT, 'public', 'paintball', 'chars')
os.makedirs(CHAR_OUT, exist_ok=True)


def cyl(r0, r1, h, segs=16, at=(0, 0, 0), rot=(0, 0, 0), cap=True):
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
    o.data.transform(Matrix.Translation(at) @ Euler(rot, 'XYZ').to_matrix().to_4x4())
    return o


def loft_mesh(rows, name='loft', closed=False, thick=0.0):
    R, C = len(rows), len(rows[0])
    fs = [
        (i * C + j, i * C + (j + 1) % C, (i + 1) * C + (j + 1) % C, (i + 1) * C + j)
        for i in range(R - 1) for j in range(C if closed else C - 1)
    ]
    if closed:
        fs += [tuple(range(C))[::-1], tuple((R - 1) * C + j for j in range(C))]
    o = lib.new_mesh(name, [p for r in rows for p in r], fs)
    if thick > 0:
        lib.modify(o, 'SOLIDIFY', thickness=thick, offset=0)
    lib.fix_normals(o)
    return o


def build_fast_helmet_and_mask():
    """Sculpted FAST High-Cut Ballistic Helmet + Full-Face Thermal Paintball Goggles & Vented Mask."""
    # The fitted mesh leans forward from its neck. Centre the visor over the actual eyes.
    hx, hy, hz = 0.0, -0.055, 1.690
    # 1. FAST High-cut helmet dome (above ears & brow, flared slightly at nape)
    n, rows = 32, []
    for i in range(13):
        a = math.radians(-10 + 100 * i / 12)
        sz = math.sin(a)
        ca = math.cos(a)
        ring = []
        for j in range(n):
            b = math.tau * j / n
            # High-cut ear arch cutout on sides (cos(b) near +-1) and dipped nape at rear (+Y, sin(b) > 0)
            ear_lift = 0.024 * (abs(math.cos(b)) ** 2.2) * max(0.0, 1.0 - sz * 1.6)
            nape_drop = -0.032 * max(0.0, math.sin(b)) * max(0.0, 1.0 - sz * 1.5)
            rx, ry = 0.117 * ca, 0.143 * ca
            ring.append(Vector((hx + rx * math.cos(b), hy + ry * math.sin(b), hz + sz * 0.128 + ear_lift + nape_drop)))
        rows.append(ring)
    helm = loft_mesh(rows, 'fast_helm', closed=False, thick=0.008)
    # Front NVG mount shroud + side ARC accessory rails + comms earcups
    nvg = lib.box(0.046, 0.016, 0.044, (0, hy - 0.136, hz + 0.024), bevel=0.003)
    rails = []
    for sx in (-1, 1):
        rail = lib.box(0.012, 0.115, 0.018, (sx * 0.110, hy - 0.015, hz + 0.022), bevel=0.002)
        ear = cyl(0.042, 0.036, 0.028, 16, (sx * 0.096, hy + 0.005, hz - 0.030), (0, sx * math.pi / 2, 0))
        rails.extend([rail, ear])
    helmet_mesh = rigid(lib.join([helm, nvg, *rails], 'helmet'), {'Head': 1.0})

    # 2. Wrap-around curved thermal paintball visor lens (facing -Y)
    v_rows = []
    for i in range(8):
        vz = hz - 0.061 + 0.082 * (i / 7)
        bulge = math.sin((i / 7) * math.pi) * 0.008
        ring = []
        for j in range(21):
            ang = math.radians(-78 + 156 * (j / 20))  # 0 = straight ahead (-Y)
            rx, ry = 0.115 + bulge, 0.147 + bulge
            ring.append(Vector((hx + rx * math.sin(ang), hy - ry * math.cos(ang) - 0.012, vz)))
        v_rows.append(ring)
    visor = rigid(loft_mesh(v_rows, 'visor', closed=False, thick=0.004), {'Head': 1.0})

    # 3. Angular vented lower paintball mask / jaw guard (Dye i5 / tactical respirator silhouette!)
    m_rows = []
    for i in range(8):
        t = i / 7
        mz = hz - 0.155 + 0.105 * t
        taper = 0.81 + 0.19 * t
        chin_jut = 0.022 * math.sin(t * math.pi)
        ring = []
        for j in range(19):
            ang = math.radians(-74 + 148 * (j / 18))
            ridge = 0.012 * max(0.0, 1.0 - abs(ang) * 1.4)
            rx = 0.111 * taper
            ry = (0.147 + chin_jut + ridge) * taper
            ring.append(Vector((hx + rx * math.sin(ang), hy - ry * math.cos(ang) - 0.010, mz)))
        m_rows.append(ring)
    jaw = loft_mesh(m_rows, 'jaw_mask', closed=False, thick=0.006)
    # Add mouth breathing filter pod at front of mask
    vent = cyl(0.028, 0.024, 0.022, 14, (0, hy - 0.162, hz - 0.092), (math.pi / 2 + 0.2, 0, 0))
    trim = []
    for s in (-1,1):
        for i in range(4):
            trim.append(lib.box(.005,.009,.037,(s*(.035+i*.011),hy-.163+i*.01,hz-.117),rot=-s*.42,bevel=.002))
    for i in [0,7]:
        row = v_rows[i]
        for u,v in zip(row,row[1:]):
            trim.append(lib.box((v-u).length+.002,.012,.010,tuple((u+v)/2-Vector((0,0,.005))),rot=math.atan2(v.y-u.y,v.x-u.x),bevel=.002))
    mask_mesh = rigid(lib.join([jaw, vent,*trim], 'mask'), {'Head': 1.0})

    return helmet_mesh, visor, mask_mesh


def build_third_person_marker():
    """Compact tactical paintball carbine attached to hand_r (local space along bone)."""
    # In UAL2 rest pose, hand_r holds weapon pointing roughly along +Z / -Y depending on grip;
    # let's match chars.py weapon convention (shaft along Z, edge facing -Y)!
    steel_parts = []
    body_parts = []
    team_parts = []

    body_parts.append(lib.box(0.048, 0.068, 0.36, (0, -0.02, 0.12), bevel=0.006))
    body_parts.append(lib.box(0.042, 0.046, 0.22, (0, -0.02, 0.46), bevel=0.005))
    # EOTech optic hood
    body_parts.append(lib.box(0.040, 0.048, 0.068, (0, -0.068, 0.24), bevel=0.004))
    # Barrel + stock HPA tank
    steel_parts.append(cyl(0.013, 0.012, 0.42, 12, (0, -0.025, 0.44)))
    steel_parts.append(cyl(0.032, 0.030, 0.20, 12, (0, 0.01, -0.08)))
    # Offset low-profile electronic loader
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.042)
    hop = bpy.context.object
    for v in hop.data.vertices:
        v.co.x *= 0.82
        v.co.y *= 0.78
        v.co.z *= 1.55
    hop.data.transform(Matrix.Translation((0.052, -0.065, 0.28)))
    body_parts.append(hop)
    # Subtle team band on loader
    team_parts.append(cyl(0.018, 0.018, 0.014, 10, (0.052, -0.095, 0.28), (math.pi / 2, 0, 0)))

    return (
        [lib.join(body_parts, 'marker_body'), lib.join(steel_parts, 'marker_steel'), lib.join(team_parts, 'marker_accent')],
        ['leather', 'steel', 'glow'],
    )


def forge_operator():
    K = chars.Kit(female=False)
    S = K.surf

    # 0. Dark Tactical Nomex Balaclava Head & Neck Hood (decimated + re-weighted for lean fast skinning!)
    balaclava = region(K.body, 'balaclava', lambda c, n: c.z > 1.38 and abs(c.x)<.14)
    inflate(balaclava, 0.003)
    lib.decimate(balaclava, 900)
    copy_weights(K.body, balaclava)
    K.add('leather', balaclava)

    # 1. Tactical Combat Jacket / Hoodie ('cloth') with athletic fit & authentic cloth folds!
    jacket = region(K.body, 'jacket', lambda c, n: 0.89 < c.z < 1.53 and abs(c.x) < 0.71)
    inflate(jacket, 0.011, folds=0.010, scale=11.5, seed=7)
    chars.solid(jacket, 0.003)
    lib.decimate(jacket, 4200)
    copy_weights(K.body, jacket)
    collar = chars.band(S, 1.41, 1.48, 0.015, 0.013, 'collar', wave=0.006)
    K.add('cloth', jacket, K.hug(collar))

    # 2. Tactical BDU Cargo Trousers ('linen') with natural knee/thigh folds + cargo pockets!
    pants = region(K.body, 'pants', lambda c, n: 0.14 < c.z < 0.98)
    inflate(pants, 0.013, folds=0.010, scale=9.5, seed=19)
    chars.solid(pants, 0.003)
    lib.decimate(pants, 3400)
    copy_weights(K.body, pants)
    K.add('linen', pants)
    # Thigh cargo pockets
    pkt_l = lib.box(0.042, 0.13, 0.16, (0.182, -0.01, 0.62), bevel=0.008)
    copy_weights(K.body, pkt_l)
    K.both('linen', pkt_l)

    # 3. Combat Boots, Molded Knee Pads, Tactical Gloves & MOLLE Plate-Carrier Vest ('leather')
    boots = region(K.body, 'boots', lambda c, n: c.z < 0.21)
    inflate(boots, 0.016, folds=0.004, scale=14.0, seed=3)
    chars.solid(boots, 0.005)
    lib.decimate(boots, 1200)
    copy_weights(K.body, boots)

    gloves = region(K.body, 'gloves', lambda c, n: abs(c.x) > 0.69)
    inflate(gloves, 0.007, folds=0.002, scale=18.0, seed=5)
    lib.decimate(gloves, 1200)
    copy_weights(K.body, gloves)

    knees = region(K.body, 'knees', lambda c, n: 0.43 < c.z < 0.55 and c.y < -0.015)
    inflate(knees, 0.022)
    chars.solid(knees, 0.006)

    # Heavy Ballistic Plate-Carrier Vest + Belt + Front Mag/Pod Pouches + Rear Paintball Pod Pack!
    vest = region(K.body, 'vest', lambda c, n: 1.04 < c.z < 1.41 and abs(c.x) < 0.185)
    inflate(vest, 0.028, folds=0.004, scale=12.0, seed=11)
    chars.solid(vest, 0.008)
    belt = K.hug(chars.band(S, 0.92, 0.99, 0.022, 0.014, 'belt'))

    pouches = []
    for px in (-0.085, 0.0, 0.085):
        pouches.append(rigid(lib.box(0.072, 0.048, 0.135, (px, -0.175, 1.10), bevel=0.008), {'spine_02': 1.0}))
    # 4 vertical tournament paintball pods strapped across lower back harness + HPA tank
    for px in (-0.105, -0.035, 0.035, 0.105):
        pouches.append(rigid(cyl(0.030, 0.030, 0.21, 12, (px, 0.165, 0.96)), {'spine_01': 1.0}))

    for x, side in [(.089,'l'),(-.089,'r')]:
        # Outsole, rubber toe cap and welt.
        for width,depth,height,at in [(.123,.276,.032,(x,-.051,0)),(.121,.137,.076,(x,-.117,.012)),(.125,.274,.009,(x,-.052,.031))]:
            pouches.append(rigid(lib.box(width,depth,height,at,bevel=.02),{'foot_'+side:1.0}))
        for z in [1.20,1.24,1.28,1.32]:
            pouches.append(rigid(lib.box(.135,.016,.021,(x,-.181,z),bevel=.004),{'spine_02':1.0}))
    K.add('leather', boots, gloves, knees, vest, belt, *pouches)
    for px in [-.082,.082]:
        K.add('glow',rigid(lib.box(.071,.014,.016,(px,-.192,1.327),bevel=.002),{'spine_02':1.0}))

    # 4. FAST Tactical Helmet ('steel'), Full-Face Thermal Visor ('blade') & Lower Mask ('leather')
    helmet_mesh, visor_mesh, mask_mesh = build_fast_helmet_and_mask()
    K.add('steel', helmet_mesh)
    K.add('blade', visor_mesh)
    K.add('leather', mask_mesh)

    # 5. Realistic Tactical Team Armband / Shoulder IFF Patch ('glow' — sleek low-profile armband!)
    armband_l = region(K.body, 'armband', lambda c, n: 0.31 < c.x < 0.38 and c.z > 1.29)
    inflate(armband_l, 0.020)
    chars.solid(armband_l, 0.003)
    K.both('glow', armband_l)

    # Finish, bake Cycles AO + edge-wear, rig to armature & copy to public/paintball/chars/operator.glb!
    K.finish('operator', [build_third_person_marker()])
    src_glb = os.path.join(lib.TMP, 'operator.glb')
    dst_glb = os.path.join(CHAR_OUT, 'operator.glb')
    shutil.copy2(src_glb, dst_glb)
    print('Wrote rigged modern tactical operator:', dst_glb)


if __name__ == '__main__':
    forge_operator()
