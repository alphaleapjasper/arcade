"""Bakes the circuit's far light: how much sky each patch of ground sees, and whether the sun reaches it, trees and
stands included. The game reads both for everything past its live shadows.
Run: blender -b --factory-startup -P tools/forge/ringbake.py"""
import json
import math
import os
import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, '.raw', 'ring')
W, HH = 1042, 902                            # one texel is two metres
d = np.load(os.path.join(RAW, 'ring.npz'))
H, F = d['H'], d['FOREST']
G = dict(x0=-1040.0, y0=-900.0, cell=4.0)
track = json.load(open(os.path.join(HERE, '..', '..', 'public', 'realm', 'ring', 'track.json')))
moods = json.load(open(os.path.join(HERE, 'moods.json')))

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def mesh(name, v, f):
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(v)); me.vertices.foreach_set('co', np.asarray(v, np.float32).ravel())
    f = np.asarray(f, np.int32)
    k = f.shape[1]
    me.loops.add(f.size); me.loops.foreach_set('vertex_index', f.ravel())
    me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(len(f), dtype=np.int32) * k)
    me.update(calc_edges=True)
    o = bpy.data.objects.new(name, me)
    sc.collection.objects.link(o)
    return o


ny, nx = H.shape
X, Y = np.meshgrid(G['x0'] + np.arange(nx) * G['cell'], G['y0'] + np.arange(ny) * G['cell'])
i = np.arange(nx * ny).reshape(ny, nx)
land = mesh('land', np.stack([X, Y, H], -1).reshape(-1, 3), np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4))
uv = land.data.uv_layers.new(name='UVMap')
vi = np.empty(len(land.data.loops), np.int32)
land.data.loops.foreach_get('vertex_index', vi)
uv.data.foreach_set('uv', (np.stack([(X.ravel() - G['x0'] + 1) / 2 / W, (Y.ravel() - G['y0'] + 1) / 2 / HH], 1)[vi]).astype(np.float32).ravel())
land.data.polygons.foreach_set('use_smooth', np.ones(len(land.data.polygons), bool))
# each tree a small stack of cones or a ball, thinned a little because leaves let light by
TALL = [19, 14.9, 16.6, 15.8, 17.8, 12.2, 3.1]
RAD = [2.5, 2.3, 2.9, 2.8, 8.2, 4.0, 2.6]
n = 7
ang = np.arange(n) * math.tau / n
vs, fs, base = [], [], 0
for x, y, z, k, s, _, r, _ in F:
    k = int(k)
    t, rad = TALL[k] * s, RAD[k] * s
    prof = [(.12, .30), (1, .34), (.72, .62), (.05, 1)] if k < 4 else [(.35, .22), (1, .48), (.86, .80), (.10, 1)]
    if k == 6:
        prof = [(.8, 0), (1, .4), (.7, .8), (.1, 1)]
    for q, h in prof:
        vs.append(np.stack([x + np.cos(ang + r) * rad * q, y + np.sin(ang + r) * rad * q, np.full(n, z + t * h)], 1))
    a = base + np.arange(n)
    b = base + (np.arange(n) + 1) % n
    for m in range(len(prof) - 1):
        fs.append(np.stack([a + m * n, b + m * n, b + (m + 1) * n, a + (m + 1) * n], 1))
    base += n * len(prof)
trees = mesh('trees', np.concatenate(vs), np.concatenate(fs))
for name, w, dd, h in (('garage', 36, 14, 11.5), ('stand', 40, 13, 9)):
    for x, y, z, a, _ in track['spots'].get(name, []):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z + h / 2), rotation=(0, 0, a))
        bpy.context.object.scale = (w, dd, h)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

sc.render.engine = 'CYCLES'
p = bpy.context.preferences.addons['cycles'].preferences
p.compute_device_type = 'METAL'
p.get_devices()
for q in p.devices:
    q.use = q.type == 'METAL'
sc.cycles.device = 'GPU'
w = bpy.data.worlds.new('w')
sc.world = w
w.light_settings.distance = 70
m = bpy.data.materials.new('white')
m.use_nodes = True
m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (1, 1, 1, 1)
m.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0
img = bpy.data.images.new('bake', W, HH, float_buffer=True)
t = m.node_tree.nodes.new('ShaderNodeTexImage')
t.image = img
m.node_tree.nodes.active = t
land.data.materials.append(m)
bpy.ops.object.select_all(action='DESELECT')
land.select_set(True)
bpy.context.view_layer.objects.active = land
sc.render.bake.margin = 0


def grab():
    a = np.empty(W * HH * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(HH, W, 4)[..., 0].copy()


sc.cycles.samples = 48
bpy.ops.object.bake(type='AO')
out = dict(sky=grab())
L = bpy.data.lights.new('sun', 'SUN')
so = bpy.data.objects.new('sun', L)
sc.collection.objects.link(so)
sc.cycles.samples = 24
sc.cycles.max_bounces = 0
for name, M in moods.items():
    if not M['sunPower']:
        continue
    a, e = math.radians(M['sunAz']), math.radians(M['sunEl'])
    v = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
    so.rotation_euler = v.to_track_quat('Z', 'Y').to_euler()
    L.energy, L.angle = 1, math.radians(1.2)
    trees.hide_render = False
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT'})
    lit = grab()
    trees.hide_render = True
    # what it would be with nothing in the way
    ng = np.empty(len(land.data.vertices) * 3, np.float32)
    land.data.vertices.foreach_get('normal', ng)
    c = np.clip((ng.reshape(ny, nx, 3) @ np.array(v)), .02, 1) / math.pi
    yy, xx = np.meshgrid(np.arange(HH) / 2, np.arange(W) / 2, indexing='ij')
    full = c[np.clip(np.round(yy).astype(int), 0, ny - 1), np.clip(np.round(xx).astype(int), 0, nx - 1)]
    trees.hide_render = False
    print('BAKE', name, 'lit max', lit.max(), 'full', full.mean())
    out[name] = np.clip(lit / full, 0, 1)
np.savez_compressed(os.path.join(RAW, 'light.npz'), **out)
print('FORGE ring light', {k: round(float(v.mean()), 3) for k, v in out.items()})
