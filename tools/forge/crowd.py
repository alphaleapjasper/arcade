"""The audience for Pulse, seen from behind: twelve people dressed, given hair and moved through one beat in eight steps.
Everything is grey and the three lights are pure red, green and blue, so one render holds three lightings:
red the glare of the stage ahead, green a beam from above and behind, blue the glow of the runway at their right.
Run: blender -b --factory-startup -P tools/forge/crowd.py -- [first] [last] [step,step]   then crowd_pack.py"""
import json
import math
import os
import random
import sys
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402
import body as B  # noqa: E402

WORK = os.path.join(lib.RAW, 'crowd')
os.makedirs(WORK, exist_ok=True)
STEPS, CELL, SPAN, PITCH, MID = 8, (320, 400), 1.72, 13, 1.66      # SPAN: metres from the foot of a cell to its head
S = math.sin

# (female, hair, top, pose, turn towards the runway in degrees, skin, hair grey, cloth grey)
PEOPLE = [
    (0, 'short', 'tee', 'pump', 8, .30, .03, .05), (1, 'long', 'tank', 'sway', 26, .42, .10, .55), (1, 'tail', 'tee', 'clap', 4, .36, .05, .30), (0, 'cap', 'tee', 'film', 18, .22, .04, .12),
    (1, 'wave', 'tee', 'vee', 38, .20, .025, .75), (0, 'afro', 'tee', 'reach', 14, .12, .02, .40), (0, 'short', 'hoodie', 'bob', 30, .38, .16, .03), (1, 'bun', 'tank', 'pump', 12, .45, .22, .06),
    (0, 'long', 'tee', 'horns', 2, .40, .07, .02), (1, 'long', 'tee', 'film', 6, .28, .03, .60), (0, 'beanie', 'hoodie', 'clap', 34, .33, .05, .18), (1, 'wave', 'hoodie', 'bob', 10, .40, .30, .35),
]


# ------------------------------------------------------------------ materials
def grey(name, v, rough=.6, spec=.4, sheen=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (v, v, v, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Specular IOR Level'].default_value = spec
    b.inputs['Sheen Weight'].default_value = sheen
    b.inputs['Coat Weight'].default_value = coat
    if sheen:                                                   # cloth: soft creases that run where it hangs
        t = m.node_tree
        g, c, n, u = (t.nodes.new(k) for k in ('ShaderNodeNewGeometry', 'ShaderNodeMapping', 'ShaderNodeTexNoise', 'ShaderNodeBump'))
        c.inputs['Scale'].default_value = (9, 9, 3.2)
        n.inputs['Scale'].default_value, n.inputs['Detail'].default_value, n.inputs['Distortion'].default_value = 1.6, 3, 1.4
        u.inputs['Strength'].default_value, u.inputs['Distance'].default_value = .75, .045
        t.links.new(t.nodes.new('ShaderNodeTexCoord').outputs['Object'], c.inputs[0])
        t.nodes.remove(g)
        t.links.new(c.outputs[0], n.inputs['Vector'])
        t.links.new(n.outputs[0], u.inputs['Height'])
        t.links.new(u.outputs[0], b.inputs['Normal'])
    return m


def hair_grey(v):
    m = bpy.data.materials.new('hair')
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    h, o = t.nodes.new('ShaderNodeBsdfHairPrincipled'), t.nodes.new('ShaderNodeOutputMaterial')
    h.parametrization = 'COLOR'
    h.inputs['Color'].default_value = (v, v, v, 1)
    h.inputs['Roughness'].default_value, h.inputs['Radial Roughness'].default_value = .28, .38
    t.links.new(h.outputs[0], o.inputs['Surface'])
    return m


def wear(o, m):
    o.data.materials.clear()
    o.data.materials.append(m)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


# ------------------------------------------------------------------ hair
def grow(style, base, seed):
    """Strands as an array [strand, point, 3], in the rest pose, and their thickness."""
    r = np.random.default_rng(seed)
    p, n = lib.coords(base), lib.normals(base)
    line = 1.585 + .115 * np.clip((.045 - p[:, 1]) / .12, 0, 1)
    ok = (p[:, 2] > line) & ~((np.abs(p[:, 0]) > .066) & (p[:, 2] < 1.665) & (p[:, 1] < .03))
    if style in ('cap', 'beanie'):                               # only what shows below the hat
        ok &= p[:, 2] < (1.70 if style == 'cap' else 1.675) - .10 * p[:, 1] * (style != 'cap')
    f = [q for q in base.data.polygons if all(ok[v] for v in q.vertices)]
    area = np.array([q.area for q in f])
    P = dict(short=(1500, 16, .034, .16, .004, 6), long=(460, 44, .43, .55, .007, 16), wave=(420, 44, .34, .46, .024, 16), tail=(420, 40, .15, .0, .004, 10), bun=(420, 40, .13, .0, .004, 10), afro=(700, 34, .085, .0, .055, 12), cap=(600, 20, .035, .40, .004, 6), beanie=(400, 34, .16, .60, .012, 10))[style]
    guides, kids, length, fall, curl, pts = P
    pick = r.choice(len(f), guides * kids, p=area / area.sum())
    w = r.dirichlet((1, 1, 1, 1), guides * kids)
    root = np.zeros((guides * kids, 3))
    nor = np.zeros_like(root)
    for i, k in enumerate(pick):
        v = list(f[k].vertices)[:4]
        a = w[i][:len(v)] / w[i][:len(v)].sum()
        root[i], nor[i] = a @ p[v], a @ n[v]
    # each strand leans to the nearest guide, so the hair falls in locks
    gi = r.choice(len(root), guides, replace=False)
    near = np.concatenate([((root[i:i + 2000, None] - root[gi][None]) ** 2).sum(-1).argmin(1) for i in range(0, len(root), 2000)])
    head, rad = np.array([0, .005, 1.655]), np.array([.083, .104, .118])
    knot = np.array([0, .125, 1.70]) if style == 'tail' else np.array([0, .10, 1.755])
    out = np.zeros((len(root), pts, 3))
    out[:, 0] = root
    d = nor * (1.0 if style == 'afro' else .55 if style == 'short' else .22) + np.array([0, .30, .05 if style == 'short' else -.25])
    if style in ('tail', 'bun'):
        d = knot - root
    L = length * (r.uniform(.72, 1.08, guides)[near] * r.uniform(.85, 1.05, len(root)))
    ph = r.uniform(0, 6.28, (guides, 3))[near] + r.normal(0, .5, (len(root), 3))
    for k in range(1, pts):
        d = d / np.linalg.norm(d, axis=1, keepdims=True)
        t = k / (pts - 1)
        if style in ('tail', 'bun'):
            d = d * .5 + (knot - out[:, k - 1]) / np.maximum(np.linalg.norm(knot - out[:, k - 1], axis=1, keepdims=True), 1e-3)
            q = out[:, k - 1] + d * (np.linalg.norm(knot - root, axis=1) / (pts - 2))[:, None] * .52
        else:
            d = d + np.array([0, .02, -1]) * fall
            q = out[:, k - 1] + d / np.linalg.norm(d, axis=1, keepdims=True) * (L / (pts - 1))[:, None]
            q += curl * np.sin(ph + t * (26 if style == 'afro' else 13)) * (.35 + t) * (.35 if style in ('short', 'long', 'cap', 'beanie') else .5)
        e = (q - head) / (rad + .004 + (.026 if style in ('long', 'wave') else .012) * t)
        m = np.linalg.norm(e, axis=1)
        q = np.where((m < 1)[:, None], head + e / np.maximum(m, 1e-3)[:, None] * (rad + .004 + (.026 if style in ('long', 'wave') else .012) * t), q)
        low = q[:, 2] < 1.545                                   # over the shoulders and down the back
        q[:, 1] = np.where(low & (np.abs(q[:, 0]) < .17) & (q[:, 1] > -.03), np.maximum(q[:, 1], .078 + .035 * np.clip((1.545 - q[:, 2]) / .12, 0, 1) + r.uniform(0, .012, len(q))), q[:, 1])
        out[:, k] = q
    if fall:                                                    # draw the locks together towards their ends
        g = out[gi][near]
        t = np.linspace(0, 1, pts)[None, :, None] ** 1.5
        out += (g - out + (root - root[gi][near])[:, None] * .35) * t * .62
    thick = np.full((len(root), pts), .00042 if style != 'afro' else .00050) * np.linspace(1, .35, pts)
    sets = [(out, thick)]
    if style in ('tail', 'bun'):
        m = 5200
        a, h = r.uniform(0, 6.28, m), np.sqrt(r.uniform(0, 1, m))
        q = np.zeros((m, 16, 3))
        for k in range(16):
            t = k / 15
            if style == 'tail':
                c = knot + np.array([0, .035 + .055 * S(t * 2.2), -.34 * t ** 1.25 + .02 * S(t * 3)])
                R = .010 + .026 * S(min(1, t * 1.5) * 2.6)
                q[:, k] = c + np.c_[np.cos(a) * h * R, np.sin(a) * h * R, np.zeros(m)] + r.normal(0, .002 + .008 * t, (m, 3))
            else:
                b = a + t * 5.5
                q[:, k] = knot + np.array([0, .012, .018]) + np.c_[np.cos(b) * (.020 + .022 * h), np.sin(b) * (.020 + .022 * h), (h - .5) * .05 + .012 * np.sin(b * 2)] + r.normal(0, .0025, (m, 3))
        sets.append((q, np.full((m, 16), .0004)))
    return sets


def strands(sets, mat):
    c = bpy.data.hair_curves.new('hair')
    c.add_curves([a.shape[1] for a, _ in sets for _ in range(a.shape[0])])
    c.points.foreach_set('position', np.concatenate([a.reshape(-1, 3) for a, _ in sets]).astype(np.float32).ravel())
    c.points.foreach_set('radius', np.concatenate([t.ravel() for _, t in sets]).astype(np.float32))
    c.materials.append(mat)
    o = bpy.data.objects.new('hair', c)
    bpy.context.collection.objects.link(o)
    return o


# ------------------------------------------------------------------ clothes
def dressed(base, top, female, v, seed):
    m = grey('cloth', v, .85, .25, .35)
    neck = lambda c: math.hypot(c.x * .8, c.y - .02) < (.085 if top != 'tank' else .115) and c.z > 1.46  # noqa: E731
    reach = dict(tee=.40, tank=.0, hoodie=.745)[top]

    def keep(c, n):
        if c.z < .90 or neck(c):
            return False
        if top == 'tank':
            return abs(c.x) < (.17 if c.z < 1.36 else .125) and (c.z < 1.42 or abs(c.x) > .055)
        return abs(c.x) < reach
    o = B.region(base, 'top', keep)
    lib.modify(o, 'SUBSURF', levels=1, render_levels=1)
    B.inflate(o, .012 if top == 'tank' else .024 if top == 'hoodie' else .019, folds=.004 if top == 'tank' else .016, scale=11, seed=seed)
    p = lib.coords(o)                                           # loose at the hem and under the arms
    hang = np.clip((1.20 - p[:, 2]) / .3, 0, 1) * (np.abs(p[:, 0]) < .3)
    p[:, 0] *= 1 + .10 * hang
    p[:, 1] = p[:, 1] * (1 + .16 * hang)
    sl = (np.abs(p[:, 0]) > .24) & (top != 'tank')
    p[sl, 2] = 1.44 + (p[sl, 2] - 1.44) * 1.22 - .006
    o.data.vertices.foreach_set('co', p.astype(np.float32).ravel())
    lib.modify(o, 'SOLIDIFY', thickness=.004)
    out = [wear(o, m)]
    legs = B.region(base, 'legs', lambda c, n: c.z < 1.0)
    B.inflate(legs, .010, folds=.008, scale=9, seed=seed + 3)
    out.append(wear(legs, grey('denim', .06, .9, .2, .3)))
    if top == 'hoodie':
        bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=1, location=(0, 0, 0))
        h = bpy.context.object
        q = lib.coords(h)
        q = np.array([[a * .135, .105 + b * .060 + .03 * max(0, -c), 1.475 + c * .085 - .03 * b] for a, b, c in q])
        q += np.array([[noise.noise(Vector(x) * 14) * .012] * 3 for x in q])
        h.data.vertices.foreach_set('co', q.astype(np.float32).ravel())
        B.rigid(h, {'spine_03': 1})
        out.append(wear(h, m))
    return out


def hat(base, style, v):
    k = .016 if style == 'cap' else .017
    o = B.region(base, 'hat', lambda c, n: c.z > (1.695 if style == 'cap' else 1.665) + .10 * -c.y * (style != 'cap') and not (abs(c.x) > .078 and c.z < 1.68))
    lib.modify(o, 'SUBSURF', levels=2, render_levels=2)
    B.inflate(o, k, folds=.004 if style != 'cap' else .001, scale=16)
    if style == 'cap':
        n = 24
        vs = [(x * .078, -.085 - .075 * t * math.sqrt(max(0, 1 - x * x * .8)), 1.715 - .012 * t - .018 * x * x) for t in (0, .5, 1) for x in np.linspace(-1, 1, n)]
        b = lib.new_mesh('peak', vs, [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i) for j in range(2) for i in range(n - 1)])
        B.rigid(b, {'Head': 1})
        lib.modify(b, 'SOLIDIFY', thickness=.004)
        o = lib.join([o, b], 'hat')
    lib.modify(o, 'SOLIDIFY', thickness=.004)
    return wear(o, grey('hat', v, .8, .3, .3))


# ------------------------------------------------------------------ movement
def aim(arm, bone, to, twist=0.0):
    """Point a bone (its own length) along a direction in the person's space."""
    b = arm.pose.bones[bone]
    bpy.context.view_layer.update()
    m = b.matrix.copy()
    q = (m.to_3x3() @ Vector((0, 1, 0))).rotation_difference(Vector(to).normalized())
    r = (Matrix.Rotation(twist, 4, Vector(to).normalized()) @ q.to_matrix().to_4x4()) @ m.to_3x3().to_4x4()
    b.matrix = Matrix.Translation(m.translation) @ r


def tilt(arm, bone, x=0.0, y=0.0, z=0.0):
    b = arm.pose.bones[bone]
    b.rotation_mode = 'XYZ'
    b.rotation_euler = (x, y, z)


def fingers(arm, side, curl, only=()):
    for f in ('index', 'middle', 'ring', 'pinky'):
        k = curl if f not in only else 0
        for j in ('01', '02', '03'):
            b = arm.pose.bones.get(f'{f}_{j}_{side}')
            if b:
                b.rotation_mode = 'XYZ'
                b.rotation_euler = (k * (1.15 if j != '03' else .8), 0, 0)
    t = arm.pose.bones.get(f'thumb_02_{side}')
    if t:
        t.rotation_mode = 'XYZ'
        t.rotation_euler = (curl * .5, 0, 0)


def pose(arm, kind, t, seed):
    """t: 0..1 through the beat; the kick lands at 0."""
    for b in arm.pose.bones:
        b.matrix_basis = Matrix()
    hit = max(0, math.cos(t * math.tau)) ** 1.5
    r = random.Random(seed)
    drop = .035 * (.5 + .5 * math.cos(t * math.tau))
    arm.pose.bones['root'].location = (0, 0, 0)
    arm.location = (.012 * S(t * math.tau), 0, -drop)
    lean = r.uniform(-.05, .05)
    tilt(arm, 'spine_02', .04 + .05 * hit, 0, lean + .03 * S(t * math.tau))
    tilt(arm, 'spine_03', .02 + .03 * hit, .04 * S(t * math.tau + 1), 0)
    tilt(arm, 'neck_01', -.06 + .10 * hit, 0, -lean)
    tilt(arm, 'Head', -.04 + (.20 if kind == 'bob' else .10) * hit, r.uniform(-.12, .12), 0)
    down = lambda s: ((s * .40, .06, -1), (s * .12, -.72, -.62))  # noqa: E731
    L = R = None                                                # (upper arm, forearm, finger curl, straight fingers, twist)
    w = S(t * math.tau)
    if kind == 'pump':
        up = .5 + .5 * math.cos(t * math.tau)
        L, R = (*down(1), .5), ((-.42, -.38, .55 + .55 * up), (-.02, -.42 + .30 * up, .75 + .4 * up), 1.35)
    elif kind == 'sway':
        L, R = ((.34 + .20 * w, -.12, 1), (.05 + .34 * w, -.10, 1), .15), ((-.34 + .20 * w, -.12, 1), (-.05 + .34 * w, -.10, 1), .15)
    elif kind == 'clap':
        k = .10 + .30 * (.5 - .5 * math.cos(t * math.tau))
        L, R = ((.52, -.30, .85), (-.42 + k, -.25, .95), .08), ((-.52, -.30, .85), (.42 - k, -.25, .95), .08)
    elif kind == 'vee':
        L, R = ((.80 + .06 * w, -.10, .85), (.42 + .10 * w, -.12, 1), .1), ((-.80 + .06 * w, -.10, .85), (-.42 + .10 * w, -.12, 1), .1)
    elif kind == 'reach':
        L, R = (*down(1), .4), ((-.30, -.62, .85), (-.10 + .10 * w, -.55 + .10 * hit, 1), .10)
    elif kind == 'horns':
        L, R = ((.48, -.20, 1), (.16 + .06 * w, -.16, 1), 1.35, ('index', 'pinky')), (*down(-1), .5)
    elif kind == 'film':
        L, R = (*down(1), .4), ((-.34, -.70, .52), (-.02, -.50, 1), .75)
    else:
        L, R = (*down(1), .5), (*down(-1), .5)
    for s, side, a in ((1, 'l', L), (-1, 'r', R)):
        high = a[0][2] > .2
        aim(arm, f'clavicle_{side}', (s, .30, .62 if high else -.10))
        aim(arm, f'upperarm_{side}', a[0], s * (-.9 if high else .3))
        aim(arm, f'lowerarm_{side}', a[1], s * (-.5 if high else .2))
        aim(arm, f'hand_{side}', Vector(a[1]).normalized() + Vector((0, .10, .15)), 0)
        fingers(arm, side, a[2], a[3] if len(a) > 3 else ())
    bpy.context.view_layer.update()


# ------------------------------------------------------------------ the picture
def studio():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'METAL'
    p.get_devices()
    for v in p.devices:
        v.use = True
    c = sc.cycles
    c.device, c.samples, c.use_denoising, c.max_bounces = 'GPU', 72, True, 6
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = CELL
    sc.render.use_persistent_data = True
    sc.view_settings.view_transform = 'Raw'
    sc.render.image_settings.file_format, sc.render.image_settings.color_depth, sc.render.image_settings.color_mode = 'OPEN_EXR', '16', 'RGBA'
    w = sc.world = bpy.data.worlds.new('w')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[1].default_value = 0
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    a = math.radians(PITCH)
    aim_at = Vector((0, 0, MID))
    cam.location = aim_at + Vector((0, math.cos(a), math.sin(a))) * 9
    cam.rotation_euler = (aim_at - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.type, cam.data.ortho_scale = 'ORTHO', SPAN          # the longer side
    sc.camera = cam

    def area(name, at, size, power, colour, to=(0, 0, 1.55)):
        l = bpy.data.lights.new(name, 'AREA')
        l.energy, l.color, l.shape, l.size = power, colour, 'DISK', size
        o = bpy.data.objects.new(name, l)
        o.location = at
        o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
        sc.collection.objects.link(o)
    area('stage', (.6, -7.5, 4.2), 5.0, 1500, (1, 0, 0))
    area('beam', (2.6, 3.4, 6.2), .8, 420, (0, 1, 0))
    area('runway', (-2.6, -.4, .5), 1.6, 90, (0, 0, 1))
    return cam


def person(i, steps):
    female, hair, top, kind, turn, skin, hv, cv = PEOPLE[i]
    lib.reset()
    arm, man = B.load_rig()
    base = B.fitted_body(arm, man, bool(female))
    bpy.data.objects.remove(man)
    things = dressed(base, top, female, cv, i * 5)
    if hair in ('cap', 'beanie'):
        things.append(hat(base, hair, .5 if hair == 'cap' else .10))
    locks = strands(grow(hair, base, 40 + i), hair_grey(hv))
    wear(base, grey('skin', skin, .48, .45))
    for o in [base, *things]:
        m = o.modifiers.new('rig', 'ARMATURE')
        m.object = arm
        if o is base or o.name.startswith('top'):
            k = o.modifiers.new('ease', 'CORRECTIVE_SMOOTH')
            k.iterations, k.use_only_smooth = (6 if o is base else 14), True
        s = o.modifiers.new('sub', 'SUBSURF')
        s.levels = s.render_levels = 1
        o.parent = arm
    phone = None
    if kind == 'film':
        phone = lib.box(.076, .009, .156, (0, 0, -.078), 0, .008)
        wear(phone, grey('phone', .02, .2, .5))
    cam = studio()
    arm.rotation_mode = 'XYZ'
    arm.rotation_euler = (0, 0, math.radians(-turn))             # faces -y; turned towards -x, the runway
    rest = arm.data.bones['Head'].matrix_local.inverted()
    inv = cam.matrix_world.inverted()
    marks = {}
    for k in steps:
        pose(arm, kind, k / STEPS, i)
        locks.matrix_world = arm.matrix_world @ arm.pose.bones['Head'].matrix @ rest
        if phone:
            h = arm.matrix_world @ arm.pose.bones['middle_01_r'].head
            phone.matrix_world = Matrix.Translation(h + Vector((.012, -.014, .030))) @ Matrix.Rotation(math.radians(-turn * .6), 4, 'Z') @ Matrix.Rotation(-.12, 4, 'X') @ Matrix.Rotation(math.pi / 2, 4, 'Y')
        bpy.context.view_layer.update()
        if phone:
            inv = cam.matrix_world.inverted()
            q = [inv @ (phone.matrix_world @ Vector(v)) for v in ((-.034, .005, -.074), (.034, .005, -.074), (.034, .005, .074), (-.034, .005, .074))]
            wide = SPAN * CELL[0] / CELL[1]
            marks[k] = [[round(v.x / wide + .5, 4), round(v.y / SPAN + .5, 4)] for v in q]
        bpy.context.scene.render.filepath = os.path.join(WORK, f'p{i:02d}_{k}.exr')
        bpy.ops.render.render(write_still=True)
    if marks:
        json.dump(marks, open(os.path.join(WORK, f'p{i:02d}.json'), 'w'))
    print('FORGE person', i, hair, top, kind, flush=True)


if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--') + 1:]
    lo, hi = (int(a[0]), int(a[1])) if len(a) > 1 else (0, len(PEOPLE) - 1)
    for n in range(lo, hi + 1):
        person(n, [int(x) for x in a[2].split(',')] if len(a) > 2 else range(STEPS))
