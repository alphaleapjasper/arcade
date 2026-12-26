"""Shared helpers for the forge's Blender scripts: clean start, mesh tools, weathering, baking and export.
Runs on Blender 4.5 and 5.3."""
import math
import os
import random
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

HERE = os.path.dirname(os.path.abspath(__file__))
TAU = math.pi * 2
RAW = os.path.join(HERE, '.raw')
OUT = os.path.join(HERE, '..', '..', 'public', 'realm')
TMP = os.path.join(RAW, 'build')
os.makedirs(TMP, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def activate(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def modify(o, kind, **props):
    """Add a modifier and apply it at once."""
    activate(o)
    m = o.modifiers.new(kind, kind)
    for k, v in props.items():
        setattr(m, k, v)
    bpy.ops.object.modifier_apply(modifier=m.name)
    return o


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def decimate(o, target):
    n = tris(o)
    if n > target:
        modify(o, 'DECIMATE', ratio=target / n)
    return o


def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    return o


def new_mesh(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.validate()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    return o


def box(w, d, h, at=(0, 0, 0), rot=0.0, bevel=0.02, tilt=(0, 0)):
    """A bevelled box standing on `at` (Blender axes: z up)."""
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    o.data.transform(Matrix.Diagonal((w, d, h, 1)))
    o.data.transform(Matrix.Translation((0, 0, h / 2)))
    if bevel:
        modify(o, 'BEVEL', width=min(bevel, w / 3, d / 3, h / 3), segments=2)
    o.data.transform(Matrix.Translation(at) @ Matrix.Rotation(rot, 4, 'Z') @ Matrix.Rotation(tilt[0], 4, 'X') @ Matrix.Rotation(tilt[1], 4, 'Y'))
    return o


def lathe(profile, n=32, at=(0, 0, 0), phase=0.0, name='lathe'):
    """Spin [(radius, z), ...] about z. Ends with radius 0 close the shape."""
    verts, faces, rings = [], [], []
    for r, z in profile:
        if r <= 1e-6:
            rings.append([len(verts)])
            verts.append((0, 0, z))
        else:
            rings.append(list(range(len(verts), len(verts) + n)))
            verts += [(math.cos(phase + 2 * math.pi * i / n) * r, math.sin(phase + 2 * math.pi * i / n) * r, z) for i in range(n)]
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            if len(a) == 1 and len(b) == 1:
                break
            if len(a) == 1:
                faces.append((a[0], b[j], b[i]))
            elif len(b) == 1:
                faces.append((a[i], a[j], b[0]))
            else:
                faces.append((a[i], a[j], b[j], b[i]))
    o = new_mesh(name, verts, faces)
    o.data.transform(Matrix.Translation(at))
    fix_normals(o)
    return o


def torus(R, r, at=(0, 0, 0), major=48, minor=10, rot=None):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=major, minor_segments=minor)
    o = bpy.context.object
    if rot is not None:
        o.data.transform(rot.to_4x4())
    o.data.transform(Matrix.Translation(at))
    return o


def arc_profile(points, n=6):
    """Round a coarse (r, z) profile with a Catmull-Rom curve; corners given twice stay sharp."""
    out = []
    P = [points[0]] + points + [points[-1]]
    for i in range(1, len(P) - 2):
        a, b, c, d = P[i - 1:i + 3]
        for k in range(n):
            t = k / n
            out.append(tuple(max(0, .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3)) if j == 0 else
                       .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3) for j in (0, 1)))
    return out + [points[-1]]


def relief(o, amp, freq=6.0, z0=0, z1=1, seed=0):
    """Cast ornament: angular spirals raised on a band between two heights."""
    p, n = coords(o), normals(o)
    for i, v in enumerate(p):
        if not z0 < v[2] < z1:
            continue
        a = math.atan2(v[1], v[0]) / TAU * 12
        u, w = (a % 1) * 2 - 1, (v[2] - z0) / (z1 - z0) * 2 - 1
        m = max(abs(u), abs(w))
        ring = math.sin(m * freq * 2.2 + (1 if u * w > 0 else 0) * 1.6)
        edge = min(1, (1 - abs(w)) * 6, (1 - abs(u)) * 6)
        p[i] += n[i] * amp * max(0, min(1, ring * 3)) * edge
    o.data.vertices.foreach_set('co', p.ravel())
    o.data.update()
    return o


def fine_lathe(profile, n=192, seg=.012):
    """A lathe dense enough to carry relief."""
    pts = [profile[0]]
    for a, b in zip(profile, profile[1:]):
        k = max(1, int(math.dist(a, b) / seg))
        pts += [(a[0] + (b[0] - a[0]) * i / k, a[1] + (b[1] - a[1]) * i / k) for i in range(1, k + 1)]
    return lathe(pts, n)


def fix_normals(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()


def coords(o):
    a = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get('co', a)
    return a.reshape(-1, 3)


def normals(o):
    a = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get('normal', a)
    return a.reshape(-1, 3)


def convexity(o, rounds=2):
    """Per vertex: above 0 on edges and corners that stick out, below 0 in creases."""
    p, nr = coords(o), normals(o)
    e = np.empty(len(o.data.edges) * 2, np.int32)
    o.data.edges.foreach_get('vertices', e)
    a, b = e.reshape(-1, 2).T
    d = p[a] - p[b]
    d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
    acc, cnt = np.zeros(len(p)), np.zeros(len(p))
    np.add.at(acc, a, (d * nr[a]).sum(1)); np.add.at(acc, b, (-d * nr[b]).sum(1))
    np.add.at(cnt, a, 1); np.add.at(cnt, b, 1)
    v = acc / np.maximum(cnt, 1)
    for _ in range(rounds):
        s = v.copy()
        np.add.at(s, a, v[b]); np.add.at(s, b, v[a])
        v = s / (cnt + 1)
    return v


def weather(o, voxel=0.03, rough=0.012, chip=0.05, scale=1.6, seed=0):
    """Turn clean modelling into old stone: remesh evenly, roughen, and knock chips off the edges."""
    modify(o, 'REMESH', mode='VOXEL', voxel_size=voxel, adaptivity=0)
    modify(o, 'SMOOTH', iterations=2, factor=0.5)
    p, nr, cv = coords(o), normals(o), convexity(o, 3)
    cv = np.clip(cv / (np.percentile(np.abs(cv), 98) + 1e-6), -1, 1)
    off = Vector((seed * 7.13, seed * 3.7, seed * 1.9))
    out = np.empty(len(p), np.float32)
    for i, v in enumerate(p):
        q = Vector(v) * scale + off
        big = noise.noise(q)
        fine = noise.noise(q * 5.1) * 0.5 + noise.noise(q * 11.7) * 0.25
        bite = max(0.0, noise.noise(q * 1.9 + Vector((9, 2, 5))) + 0.12)
        out[i] = big * rough + fine * rough * 0.8 - max(0.0, cv[i]) * bite * chip
    o.data.vertices.foreach_set('co', (p + nr * out[:, None]).ravel())
    o.data.update()
    return o


def smooth(o, angle=42):
    activate(o)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
    return o


def bake_masks(objs, samples=24, distance=1.2, ground=True, pieces=False):
    """Vertex colour: r = ambient occlusion (Cycles), g = edge wear (0.5 is flat), b = random per object."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = samples
    sc.world = sc.world or bpy.data.worlds.new('w')
    sc.world.light_settings.distance = distance
    floor = None
    for o in objs:
        for c in list(o.data.color_attributes):
            o.data.color_attributes.remove(c)
        o.data.color_attributes.new('Color', 'BYTE_COLOR', 'POINT')
        o.data.color_attributes.active_color_index = 0
        for other in bpy.context.scene.objects:
            other.hide_render = other is not o
        if ground:
            lo = coords(o)[:, 2].min()
            floor = box(30, 30, 0.1, (0, 0, lo - 0.1), bevel=0)
        activate(o)
        bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
        if floor:
            bpy.data.objects.remove(floor)
            floor = None
        n = len(o.data.vertices)
        col = np.empty(n * 4, np.float32)
        at = o.data.color_attributes['Color'].data
        at.foreach_get('color', col)
        col = col.reshape(-1, 4)
        cv = convexity(o, 1)
        col[:, 1] = np.clip(0.5 + cv / (np.percentile(np.abs(cv), 97) + 1e-6) * 0.5, 0, 1)
        col[:, 2] = np.random.default_rng(7).random(n)[islands(o)] if pieces else random.Random(o.name).random()
        col[:, 3] = 1
        at.foreach_set('color', col.ravel())
    for o in bpy.context.scene.objects:
        o.hide_render = False


def islands(o):
    """Connected-piece id per vertex."""
    n = len(o.data.vertices)
    e = np.empty(len(o.data.edges) * 2, np.int64)
    o.data.edges.foreach_get('vertices', e)
    a, b = e.reshape(-1, 2).T
    lab = np.arange(n)
    while True:
        m = np.minimum(lab[a], lab[b])
        new = lab.copy()
        np.minimum.at(new, a, m); np.minimum.at(new, b, m)
        new = new[new]
        if (new == lab).all():
            return lab
        lab = new


def thin_cards(o, keep, grow, seed=1):
    """Keep a share of the leaf cards and enlarge each about its own centre, so the canopy stays full."""
    lab = islands(o)
    ids, inv = np.unique(lab, return_inverse=True)
    rng = np.random.default_rng(seed)
    alive = rng.random(len(ids)) < keep
    p = coords(o)
    cnt = np.bincount(inv)
    cen = np.stack([np.bincount(inv, p[:, k]) / cnt for k in range(3)], 1)
    q = cen[inv] + (p - cen[inv]) * grow
    o.data.vertices.foreach_set('co', q.astype(np.float32).ravel())
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    dead = [bm.verts[i] for i in np.nonzero(~alive[inv])[0]]
    bmesh.ops.delete(bm, geom=dead, context='VERTS')
    bm.to_mesh(o.data)
    bm.free()
    return o


def export(objs, name, images=False, rig=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs + ([rig] if rig else []):
        o.select_set(True)
    path = os.path.join(TMP, name + '.glb')
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=not rig, export_yup=True,
        export_animations=False, export_materials='EXPORT' if images or rig else 'NONE',
        export_image_format='AUTO' if images else 'NONE', export_image_quality=90, export_tangents=False,
        export_vertex_color='ACTIVE' if not images else 'NONE', export_skins=bool(rig), export_influence_nb=4, export_def_bones=False, export_all_vertex_colors=False,
        export_texcoords=images or bool(rig) or any(o.data.uv_layers for o in objs), export_normals=True)
    print(f'FORGE {name}: ' + ' '.join(f'{o.name}={tris(o)}' for o in objs))
    return path
