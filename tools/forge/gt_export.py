"""Turns gt.blend into the game's car files: baked shading, a paint map for the liveries, and lighter copies for traffic.
Run: blender -b tools/forge/.raw/car/gt.blend -P gt_export.py -- [paint|parts]   ('paint' bakes the maps livery.py needs)"""
import math
import os
import sys
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gt_cabin  # noqa: E402
import lib  # noqa: E402

CAR = os.path.join(lib.RAW, 'car')
CLEAR = {'body_glass', 'body_screen', 'body_cover'}
WHAT = sys.argv[-1] if sys.argv[-1] in ('paint', 'parts') else 'parts'
LOWER = .035
sc = bpy.context.scene
for o in list(bpy.data.objects):
    if o.get('preview'):
        bpy.data.objects.remove(o, do_unlink=True)
parts = {o.name: o for o in bpy.data.objects if o.type == 'MESH'}
for o in parts.values():
    o.hide_render = False


def gpu():
    sc.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'METAL'
    p.get_devices()
    for d in p.devices:
        d.use = d.type == 'METAL'
    sc.cycles.device = 'GPU'


def unwrap():
    o = parts['body_paint']
    for u in list(o.data.uv_layers):
        o.data.uv_layers.remove(u)
    o.data.uv_layers.new(name='UVMap')
    lib.activate(o)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=.0025, area_weight=.3, correct_aspect=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin=.0025)
    bpy.ops.object.mode_set(mode='OBJECT')
    for k, q in parts.items():
        if k.startswith(('body_', 'brake')) and k != 'body_paint':
            for u in list(q.data.uv_layers):
                q.data.uv_layers.remove(u)
            gt_cabin.uv_planar(q, None)


def bake_map(kind, size, name):
    o = parts['body_paint']
    m = o.data.materials[0]
    img = bpy.data.images.new(name, size, size, float_buffer=True, alpha=True)
    img.colorspace_settings.name = 'Non-Color'
    n = m.node_tree.nodes.new('ShaderNodeTexImage')
    n.image = img
    m.node_tree.nodes.active = n
    lib.activate(o)
    sc.cycles.samples = 1 if kind != 'AO' else 64
    kw = {'normal_space': 'OBJECT'} if kind == 'NORMAL' else {}
    bpy.ops.object.bake(type=kind, margin=12, margin_type='EXTEND', use_clear=True, **kw)
    a = np.empty(size * size * 4, np.float32)
    img.pixels.foreach_get(a)
    np.save(os.path.join(CAR, f'paint_{name}.npy'), a.reshape(size, size, 4)[::-1].astype(np.float16))


def shade():
    """How much sky each point can see, kept in the vertices. Glass is left out: it lets the light in."""
    sc.cycles.samples = 48
    sc.world = sc.world or bpy.data.worlds.new('w')
    sc.world.light_settings.distance = 5
    turn = Matrix.Translation(gt_cabin.WHEEL_AT - Vector((0, 0, LOWER))) @ gt_cabin.FACE @ Matrix.Rotation(math.radians(90 - gt_cabin.WHEEL_TILT), 4, 'X')
    for k in ('steer', 'glove_l', 'glove_r'):
        parts[k].matrix_world = turn
    loose = {'wheel_f', 'wheel_r', 'brake_f', 'brake_r', 'forearm', 'upperarm'}
    bpy.ops.mesh.primitive_plane_add(size=30)
    ground = bpy.context.object
    for k, o in parts.items():
        for c in list(o.data.color_attributes):
            o.data.color_attributes.remove(c)
        o.data.color_attributes.new('Color', 'BYTE_COLOR', 'POINT')
        o.data.color_attributes.active_color_index = 0
    for alone in (False, True):
        for k, o in parts.items():
            o.hide_render = k in CLEAR or (k in loose) != alone
        ground.hide_render = alone
        for k, o in parts.items():
            if (k in loose) != alone:
                continue
            for q in parts.values():
                if alone:
                    q.hide_render = q is not o
            o.hide_render = False
            lib.activate(o)
            bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
            o.hide_render = k in CLEAR
    bpy.data.objects.remove(ground, do_unlink=True)
    for o in parts.values():
        o.hide_render = False
        o.matrix_world = Matrix()


def lighter(name, share):
    """A decimated copy, one per material so borders between parts hold."""
    src = parts[name]
    o = src.copy()
    o.data = src.data.copy()
    bpy.context.collection.objects.link(o)
    if lib.tris(o) > 400:
        lib.modify(o, 'DECIMATE', ratio=share)
    return o


def save(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    path = os.path.join(lib.TMP, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_animations=False,
                              export_materials='EXPORT', export_image_format='NONE', export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_texcoords=True, export_normals=True)
    print(f'FORGE {name}:', sum(lib.tris(o) for o in objs), 'triangles')


if __name__ == '__main__':
    gpu()
    if WHAT == 'paint':
        unwrap()
        for kind, name in (('POSITION', 'pos'), ('NORMAL', 'nor'), ('AO', 'ao')):
            for k in CLEAR:
                parts[k].hide_render = True
            bake_map(kind, 2048, name)
        for k in CLEAR:
            parts[k].hide_render = False
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(CAR, 'gt_uv.blend'))
        print('FORGE paint maps')
    else:
        shade()
        save(list(parts.values()), 'gt')
        near, far = [], []
        body = [k for k in parts if k.startswith(('body_', 'brake_'))]
        for k in body + ['driver', 'wheel_f', 'wheel_r', 'cabin']:
            a = lighter(k, {'body_paint': .34, 'body_carbon': .22, 'body_black': .14, 'body_glass': .4, 'cabin': .16, 'driver': .10, 'wheel_f': .30, 'wheel_r': .30}.get(k, .4))
            a.name = k + '_near'
            near.append(a)
            if k in ('body_steel', 'body_pipe', 'body_tow', 'body_lens', 'brake_f', 'brake_r'):
                continue
            b = lighter(k, {'body_paint': .07, 'body_carbon': .045, 'body_black': .03, 'body_glass': .10, 'cabin': .02, 'driver': .02, 'wheel_f': .05, 'wheel_r': .05}.get(k, .12))
            b.name = k + '_far'
            far.append(b)
        save(near, 'gt_near')
        save(far, 'gt_far')
