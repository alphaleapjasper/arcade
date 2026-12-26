"""Fits the realistic human body to the animation skeleton, and helpers to dress it.
The result stands in the skeleton's T-pose, facing -y, z up, with the mannequin's own skin weights."""
import glob
import math
import os
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree
import lib

UAL2 = os.path.join(lib.RAW, 'anim', 'ual2', 'Universal Animation Library 2 [Standard]', 'Unreal-Godot', 'UAL2_Standard.glb')
HUMAN = glob.glob(os.path.join(lib.RAW, 'human', 'bundle', '*', 'human_base_meshes_bundle.blend'))
SCALE = 1.083                       # the body is 1.69 m, the skeleton 1.83 m
# the body's own joints (metres, before scaling), measured from its mesh; right side is mirrored
JOINTS = {
    'pelvis': (0, .02, .86), 'spine_01': (0, .015, .975), 'spine_02': (0, .01, 1.085), 'spine_03': (0, .01, 1.21), 'neck_01': (0, .02, 1.40), 'Head': (0, .0, 1.475),
    'clavicle_l': (.02, -.03, 1.365), 'upperarm_l': (.168, .012, 1.352), 'lowerarm_l': (.277, .004, 1.125), 'hand_l': (.362, -.072, .89),
    'thigh_l': (.092, -.004, .865), 'calf_l': (.127, -.002, .487), 'foot_l': (.168, .05, .085), 'ball_l': (.19, -.09, .015),
}
CHILD = {'pelvis': 'spine_01', 'spine_01': 'spine_02', 'spine_02': 'spine_03', 'spine_03': 'neck_01', 'neck_01': 'Head', 'clavicle_l': 'upperarm_l', 'upperarm_l': 'lowerarm_l',
         'lowerarm_l': 'hand_l', 'thigh_l': 'calf_l', 'calf_l': 'foot_l', 'foot_l': 'ball_l'}


def mirror_name(n):
    return n[:-2] + ('_r' if n.endswith('_l') else '_l') if n[-2:] in ('_l', '_r') else n


def all_joints():
    j = {k: Vector(v) * SCALE for k, v in JOINTS.items()}
    j.update({mirror_name(k): Vector((-v.x, v.y, v.z)) for k, v in list(j.items()) if k.endswith('_l')})
    c = dict(CHILD)
    c.update({mirror_name(k): mirror_name(v) for k, v in CHILD.items() if k.endswith('_l')})
    return j, c


def load_rig():
    """The library's armature and mannequin, without its clips."""
    bpy.ops.import_scene.gltf(filepath=UAL2)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    for o in [o for o in bpy.data.objects if o.type == 'MESH' and not o.vertex_groups]:
        bpy.data.objects.remove(o)
    man = next(o for o in bpy.data.objects if o.type == 'MESH')
    arm.animation_data_clear()
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    for b in arm.pose.bones:
        b.matrix_basis = Matrix()
    lib.activate(man)
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for m in list(man.modifiers):
        man.modifiers.remove(m)
    return arm, man


def weights(o):
    """Vertex weights as an array [vertex, group]."""
    w = np.zeros((len(o.data.vertices), len(o.vertex_groups)), np.float32)
    for v in o.data.vertices:
        for g in v.groups:
            w[v.index, g.group] = g.weight
    return w


def set_weights(o, names, w, most=4):
    """Write an array of weights, keeping the strongest few per vertex."""
    o.vertex_groups.clear()
    cut = np.sort(w, axis=1)[:, -min(most, w.shape[1])][:, None]
    w = np.where(w >= np.maximum(cut, 1e-3), w, 0)
    w /= np.maximum(w.sum(1, keepdims=True), 1e-6)
    for k, n in enumerate(names):
        idx = np.nonzero(w[:, k])[0]
        if len(idx):
            g = o.vertex_groups.new(name=n)
            for i in idx:
                g.add([int(i)], float(w[i, k]), 'REPLACE')


def copy_weights(src, dst):
    """Skin weights from the nearest point of another mesh."""
    dst.vertex_groups.clear()
    for g in src.vertex_groups:
        dst.vertex_groups.new(name=g.name)
    lib.activate(dst)
    m = dst.modifiers.new('dt', 'DATA_TRANSFER')
    m.object, m.use_vert_data, m.data_types_verts, m.vert_mapping = src, True, {'VGROUP_WEIGHTS'}, 'POLYINTERP_NEAREST'
    m.layers_vgroup_select_src, m.layers_vgroup_select_dst = 'ALL', 'NAME'
    bpy.ops.object.modifier_apply(modifier=m.name)
    names = [g.name for g in dst.vertex_groups]
    set_weights(dst, names, weights(dst))
    return dst


def rigid(o, bones):
    """Tie a part to bones: {'Head': 1} or a function of position returning such a table."""
    pts = [Vector(p) for p in lib.coords(o)]
    rows = [bones(p) if callable(bones) else bones for p in pts]
    names = sorted({n for r in rows for n in r})
    set_weights(o, names, np.array([[r.get(n, 0) for n in names] for r in rows], np.float32))
    return o


def fitted_body(arm, man, female=False):
    """The realistic body moved into the skeleton's rest pose. Returns the mesh (hands and all)."""
    want = 'GEO-body_female_realistic' if female else 'GEO-body_male_realistic'
    with bpy.data.libraries.load(HUMAN[0]) as (src, dst):
        dst.objects = [n for n in src.objects if n == want]
    o = dst.objects[0]
    bpy.context.collection.objects.link(o)
    o.modifiers.clear()
    o.location = (0, 0, 0)
    for m in list(o.data.color_attributes):
        o.data.color_attributes.remove(m)
    o.data.transform(Matrix.Scale(SCALE, 4))
    o.data.materials.clear()
    o.name = o.data.name = 'body'
    # a stand-in armature on the body's joints gives first weights by bone heat
    J, C = all_joints()
    tmp = bpy.data.objects.new('tmp', bpy.data.armatures.new('tmp'))
    bpy.context.collection.objects.link(tmp)
    lib.activate(tmp)
    bpy.ops.object.mode_set(mode='EDIT')
    for n, h in J.items():
        b = tmp.data.edit_bones.new(n)
        b.head = h
        b.tail = J[C[n]] if n in C else h + (Vector((0, 0, .18)) if n == 'Head' else Vector((0, -.07, 0)) if 'ball' in n else (h - J['lowerarm' + n[-2:]]).normalized() * .16)
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    tmp.select_set(True)
    bpy.context.view_layer.objects.active = tmp
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    o.parent = None
    o.modifiers.clear()
    names = [g.name for g in o.vertex_groups]
    w = weights(o)
    w /= np.maximum(w.sum(1, keepdims=True), 1e-6)
    # each bone carries its flesh from the body's joint to the skeleton's, turned and stretched to suit
    rest = {b.name: arm.matrix_world @ b.head_local for b in arm.data.bones}
    p = np.c_[lib.coords(o), np.ones(len(o.data.vertices))]
    out = np.zeros((len(p), 3))
    for k, n in enumerate(names):
        a, a2 = J[n], rest[n]
        if n in C or n.startswith('hand'):
            da = (J[C[n]] - a) if n in C else (a - J['lowerarm' + n[-2:]])
            db = (rest[C[n]] - a2) if n in C else (a2 - rest['lowerarm' + n[-2:]])
            q = da.rotation_difference(db).to_matrix().to_4x4()
            s = db.length / da.length if n in C and 'clavicle' not in n and 'foot' not in n else 1
            d = da.normalized()
            stretch = Matrix.Identity(4)
            for i in range(3):
                for j in range(3):
                    stretch[i][j] += (s - 1) * d[i] * d[j]
            M = Matrix.Translation(a2) @ q @ stretch @ Matrix.Translation(-a)
        else:
            M = Matrix.Translation(a2) @ Matrix.Translation(-a)
        out += (p @ np.array(M).T)[:, :3] * w[:, k:k + 1]
    o.data.vertices.foreach_set('co', out.astype(np.float32).ravel())
    o.data.update()
    bpy.data.objects.remove(tmp)
    return copy_weights(man, o)


# ------------------------------------------------------------------ dressing
def region(src, name, keep):
    """A copy of the faces whose centres pass a test: keep(centre, normal)."""
    o = src.copy()
    o.data = src.data.copy()
    bpy.context.collection.objects.link(o)
    o.name = o.data.name = name
    bm = bmesh.new()
    bm.from_mesh(o.data)
    dead = [f for f in bm.faces if not keep(f.calc_center_median(), f.normal)]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bm.to_mesh(o.data)
    bm.free()
    return o


def inflate(o, d, folds=0.0, scale=9.0, seed=0):
    """Push a surface out along its normals; `folds` adds cloth-like creases."""
    p, n = lib.coords(o), lib.normals(o)
    off = Vector((seed * 3.1, seed * 1.7, 0))
    k = np.array([d + (noise.noise(Vector((v[0] * scale, v[1] * scale, v[2] * scale * .55)) + off) * folds if folds else 0) for v in p], np.float32)
    o.data.vertices.foreach_set('co', (p + n * k[:, None]).ravel())
    o.data.update()
    return o


class Surface:
    """Finds points on a body, to lay plates on it."""

    def __init__(self, o):
        self.tree = BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())

    def around(self, z, angle, centre=(0, 0), reach=.6):
        """The torso's skin at a height and bearing (0 is the front, -y)."""
        d = Vector((math.sin(angle), -math.cos(angle), 0))
        start = Vector((centre[0], centre[1], z)) + d * reach
        hit, nrm, *_ = self.tree.ray_cast(start, -d, reach)
        return (hit, nrm) if hit else (Vector((centre[0], centre[1], z)) + d * min(.12, reach * .4), d)


def plate(w, h, t, at, normal, up=Vector((0, 0, 1)), curve=0.0, lean=0.0, point=0.0):
    """One bevelled armour scale lying on a surface; `curve` bends it, `point` tapers its foot."""
    nx, nz = 5, 3
    verts, faces = [], []
    for s in (0, 1):
        for j in range(nz + 1):
            for i in range(nx + 1):
                u, v = i / nx * 2 - 1, j / nz * 2 - 1
                edge = max(abs(u), abs(v)) > .99
                ww = w * (1 - point * max(0, -v) ** 2 * abs(u) * .0 - (point * .5 * max(0, -v) ** 2))
                verts.append((u * ww / 2, v * h / 2 - (point * h * .16 * (1 - abs(u)) if v < -.99 else 0), (t if s else 0) * (.45 if edge else 1) - curve * u * u * w * .25))
    k = (nx + 1) * (nz + 1)
    for s in (0, 1):
        for j in range(nz):
            for i in range(nx):
                a = s * k + j * (nx + 1) + i
                f = (a, a + 1, a + nx + 2, a + nx + 1)
                faces.append(f if s else f[::-1])
    rim = [i for i in range(nx + 1)] + [j * (nx + 1) + nx for j in range(1, nz + 1)] + [nz * (nx + 1) + i for i in range(nx - 1, -1, -1)] + [j * (nx + 1) for j in range(nz - 1, 0, -1)]
    for a, b in zip(rim, rim[1:] + rim[:1]):
        faces.append((a, b, b + k, a + k))
    n = normal.normalized()
    x = up.cross(n).normalized()
    y = n.cross(x)
    M = Matrix((x, y, n)).transposed().to_4x4()
    return verts, faces, Matrix.Translation(at) @ M @ Matrix.Rotation(lean, 4, 'X')


def plates(items, name):
    """Many plates as one mesh."""
    V, F = [], []
    for verts, faces, M in items:
        k = len(V)
        V += [M @ Vector(v) for v in verts]
        F += [tuple(i + k for i in f) for f in faces]
    o = lib.new_mesh(name, V, F)
    lib.fix_normals(o)
    return o


def shell(profile, a0, a1, axis, name, n=26, thick=.006, ripple=0.0):
    """Part of a tube around an axis: profile [(along, radius)], from angle a0 to a1 (0 is up for an arm, front for a leg)."""
    verts, faces = [], []
    m = len(profile)
    for s in (0, 1):
        for i in range(n + 1):
            a = a0 + (a1 - a0) * i / n
            for along, r in profile:
                R = r + (thick if s else 0) + ripple * math.sin(i * math.pi / 2)
                if axis[0] == 'x':
                    verts.append((along, axis[1] - math.sin(a) * R, axis[2] + math.cos(a) * R))
                else:
                    verts.append((axis[1] + math.sin(a) * R, axis[2] - math.cos(a) * R, along))
    k = (n + 1) * m
    for s in (0, 1):
        for i in range(n):
            for j in range(m - 1):
                a = s * k + i * m + j
                f = (a, a + 1, a + m + 1, a + m)
                faces.append(f if s else f[::-1])
    rim = [i * m for i in range(n + 1)] + [n * m + j for j in range(1, m)] + [i * m + m - 1 for i in range(n - 1, -1, -1)] + [j for j in range(m - 2, 0, -1)]
    for a, b in zip(rim, rim[1:] + rim[:1]):
        faces.append((a, b, b + k, a + k))
    o = lib.new_mesh(name, verts, faces)
    lib.fix_normals(o)
    return o


def mirrored(o):
    """The other side's copy, weights included."""
    c = o.copy()
    c.data = o.data.copy()
    bpy.context.collection.objects.link(c)
    c.data.transform(Matrix.Diagonal((-1, 1, 1, 1)))
    c.data.flip_normals()
    for g in c.vertex_groups:
        g.name = 'TMP' + mirror_name(g.name)
    for g in c.vertex_groups:
        g.name = g.name[3:]
    return c


def box_uv(o, size=1.0):
    """UVs in metres from the side each face looks to; texture density is then set in the shader."""
    me = o.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    uv = me.uv_layers.new(name='UVMap').data
    r = (hash(o.name) % 97) / 97
    for f in me.polygons:
        n = [abs(c) for c in f.normal]
        k = n.index(max(n))
        for li in f.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            uv[li].uv = ((v.y, v.z), (v.x, v.z), (v.x, v.y))[k][0] / size + r, ((v.y, v.z), (v.x, v.z), (v.x, v.y))[k][1] / size + r * 2
    return o
