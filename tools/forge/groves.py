"""Photographs the scanned trees for the circuit's forest: each from twelve sides, path-traced under a mood's own sun and
sky, sunlight and skylight apart. pack_groves.py then packs the pictures into the sheets the game draws.
Run: blender -b --factory-startup -P tools/forge/groves.py -- <tree> <mood> [views]"""
import json
import math
import os
import sys
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, '.raw')
VIEWS = 12
# source model, mesh, enlargement, pixels per metre, leaf hue/saturation/value
TREES = {
    'fir_a': ('fir_tree_01', 'fir_tree_01_a_LOD0', 1.0, 36, None), 'fir_b': ('fir_tree_01', 'fir_tree_01_b_LOD0', 1.05, 36, None),
    'pine': ('pine_tree_01', 'pine_tree_01_b_LOD0', 1.12, 35, None), 'fir_c': ('fir_tree_01', 'fir_tree_01_c_LOD0', 1.1, 36, None),
    'broad': ('jacaranda_tree', 'jacaranda_tree_LOD0', .92, 31, (.415, 1.0, 1.25)), 'small': ('tree_small_02', 'tree_small_02_LOD0', 2.7, 34, (.455, 1.05, 1.15)),
    'scrub': ('searsia_lucida', None, 1.35, 44, (.47, .9, .9)),
}


def leafy(m, hsv):
    """Leaves let light through: part of it leaves the far side, warmer."""
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    link = lambda k: b.inputs[k].links[0].from_socket if b.inputs[k].links else None  # noqa: E731
    col = link('Base Color')
    if hsv and col:
        h = nt.nodes.new('ShaderNodeHueSaturation')
        h.inputs['Hue'].default_value, h.inputs['Saturation'].default_value, h.inputs['Value'].default_value = hsv
        nt.links.new(col, h.inputs['Color'])
        col = h.outputs[0]
        nt.links.new(col, b.inputs['Base Color'])
    tr = nt.nodes.new('ShaderNodeBsdfTranslucent')
    g = nt.nodes.new('ShaderNodeHueSaturation')
    g.inputs['Hue'].default_value, g.inputs['Saturation'].default_value, g.inputs['Value'].default_value = .485, 1.15, 1.7
    if col:
        nt.links.new(col, g.inputs['Color'])
    nt.links.new(g.outputs[0], tr.inputs['Color'])
    mix = nt.nodes.new('ShaderNodeMixShader')
    mix.inputs[0].default_value = .42
    a = link('Alpha')
    if a:
        nt.links.remove(b.inputs['Alpha'].links[0])
    b.inputs['Alpha'].default_value = 1
    nt.links.new(b.outputs[0], mix.inputs[1])
    nt.links.new(tr.outputs[0], mix.inputs[2])
    last = mix.outputs[0]
    if a:
        clear, cut = nt.nodes.new('ShaderNodeBsdfTransparent'), nt.nodes.new('ShaderNodeMixShader')
        nt.links.new(a, cut.inputs[0]); nt.links.new(clear.outputs[0], cut.inputs[1]); nt.links.new(last, cut.inputs[2])
        last = cut.outputs[0]
    nt.links.new(last, out.inputs['Surface'])


def load(name):
    src, mesh, grow, ppm, hsv = TREES[name]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(RAW, 'models', src, src + '.gltf'))
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    keep = next((o for o in meshes if o.name == mesh), None) or max(meshes, key=lambda o: len(o.data.polygons))
    for o in list(bpy.data.objects):
        if o is not keep:
            bpy.data.objects.remove(o, do_unlink=True)
    w = keep.matrix_world.copy()
    keep.data.transform(w)
    keep.matrix_world = Matrix()
    p = np.empty(len(keep.data.vertices) * 3, np.float32)
    keep.data.vertices.foreach_get('co', p)
    p = p.reshape(-1, 3)
    foot = p[p[:, 2] < p[:, 2].min() + .04 * np.ptp(p[:, 2])]
    c = foot[:, :2].mean(0)
    keep.data.transform(Matrix.Diagonal((grow, grow, grow, 1)) @ Matrix.Translation((-c[0], -c[1], -max(0, p[:, 2].min()))))
    p = (p - np.array([c[0], c[1], max(0, p[:, 2].min())])) * grow
    for s in keep.material_slots:
        if s.material and any(k in s.material.name for k in ('twig', 'leaves', 'searsia')) and s.material.use_nodes:
            leafy(s.material, hsv)
    rad = float(np.percentile(np.hypot(p[:, 0], p[:, 1]), 99.9)) + .15
    return keep, rad, float(p[:, 2].max()) + .15, ppm


def scene(M):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    pr = bpy.context.preferences.addons['cycles'].preferences
    pr.compute_device_type = 'METAL'
    pr.get_devices()
    for d in pr.devices:
        d.use = d.type == 'METAL'
    sc.cycles.device = 'GPU'
    sc.cycles.samples = 72
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces, sc.cycles.transparent_max_bounces, sc.cycles.transmission_bounces = 5, 24, 4
    sc.render.use_persistent_data = True
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'OPEN_EXR'
    sc.render.image_settings.color_depth = '16'
    sc.render.image_settings.color_mode = 'RGBA'
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = next((n for n in nt.nodes if n.type == 'BACKGROUND'), None) or nt.nodes.new('ShaderNodeBackground')
    env, mp, tc = nt.nodes.new('ShaderNodeTexEnvironment'), nt.nodes.new('ShaderNodeMapping'), nt.nodes.new('ShaderNodeTexCoord')
    env.image = bpy.data.images.load(os.path.join(RAW, 'hdris', M['sky'], M['sky'] + '.hdr'))
    # the photograph's own sun would double ours
    px = np.empty(len(env.image.pixels), np.float32)
    env.image.pixels.foreach_get(px)
    env.image.pixels.foreach_set(np.minimum(px, 6.0))
    turn = M['sunAz'] - (180 - M['skySunAz'])
    mp.inputs['Rotation'].default_value = (0, 0, -math.radians(turn))
    nt.links.new(tc.outputs['Generated'], mp.inputs[0]); nt.links.new(mp.outputs[0], env.inputs[0]); nt.links.new(env.outputs[0], bg.inputs[0])
    L = bpy.data.lights.new('sun', 'SUN')
    L.color, L.angle = M['sun'], math.radians(.9)
    so = bpy.data.objects.new('sun', L)
    sc.collection.objects.link(so)
    a, e = math.radians(M['sunAz']), math.radians(M['sunEl'])
    d = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
    so.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    bpy.ops.mesh.primitive_plane_add(size=120)
    g = bpy.context.object
    g.visible_camera = False
    m = bpy.data.materials.new('turf')
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.05, .062, .022, 1)
    m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1
    g.data.materials.append(m)
    return sc, bg, L


def main(name, mood, views):
    M = json.load(open(os.path.join(HERE, 'moods.json')))[mood]
    tree, rad, tall, ppm = load(name)
    sc, bg, L = scene(M)
    cam = bpy.data.cameras.new('c')
    cam.type = 'ORTHO'
    cam.clip_end = 400
    co = bpy.data.objects.new('c', cam)
    sc.collection.objects.link(co)
    sc.camera = co
    W, H = int(math.ceil(rad * 2 * ppm / 4) * 4), int(math.ceil(tall * ppm / 4) * 4)
    sc.render.resolution_x, sc.render.resolution_y = W, H
    cam.ortho_scale = max(W, H) / ppm
    out = os.path.join(RAW, 'groves', mood)
    os.makedirs(out, exist_ok=True)
    sheets = {k: np.zeros((views, H, W, 4), np.float16) for k in ('sky', 'sun') if k == 'sky' or M['sunPower'] > 0}
    for v in range(views):
        a = math.tau * v / views                      # the side the camera stands on
        d = Vector((math.cos(a), math.sin(a), .035))
        at = Vector((0, 0, H / ppm / 2))
        co.location = at + d.normalized() * 150
        co.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
        for k in sheets:
            bg.inputs[1].default_value = M['skyPower'] if k == 'sky' else 0
            L.energy = M['sunPower'] if k == 'sun' else 0
            f = os.path.join(out, f'{name}_{k}_tmp.exr')
            sc.render.filepath = f
            bpy.ops.render.render(write_still=True)
            im = bpy.data.images.load(f)
            px = np.empty(W * H * 4, np.float32)
            im.pixels.foreach_get(px)
            bpy.data.images.remove(im)
            sheets[k][v] = px.reshape(H, W, 4)[::-1]
    for k, s in sheets.items():
        np.save(os.path.join(out, f'{name}_{k}.npy'), s)
        os.remove(os.path.join(out, f'{name}_{k}_tmp.exr'))
    json.dump(dict(w=W / ppm, h=H / ppm, ppm=ppm, W=W, H=H), open(os.path.join(out, f'{name}.json'), 'w'))
    print('FORGE grove', name, mood, W, H)


if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--') + 1:]
    main(a[0], a[1], int(a[2]) if len(a) > 2 else VIEWS)
