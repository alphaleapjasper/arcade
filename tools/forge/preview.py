"""Renders one forged model for a quick look. Usage: blender -b -P tools/forge/preview.py -- <in.glb> <out.png> [masks]"""
import math
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
import lib

src, out, *flags = sys.argv[sys.argv.index('--') + 1:]
lib.reset()
bpy.ops.import_scene.gltf(filepath=src)
objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if not objs[0].data.materials:
    mat = bpy.data.materials.new('clay')
    mat.use_nodes = True
    nt = mat.node_tree
    vc = nt.nodes.new('ShaderNodeVertexColor')
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(vc.outputs['Color'], sep.inputs[0])
    nt.links.new((vc.outputs['Color'] if flags else sep.outputs[0]), nt.nodes['Principled BSDF'].inputs['Base Color'])
    for o in objs:
        o.data.materials.append(mat)
x = 0.0
for o in objs:      # side by side
    if len(objs) > 2 and 'keep' not in flags:
        w = o.dimensions.x
        o.location.x = x + w / 2
        x += w * 1.12 + .1
bpy.context.view_layer.update()
pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
lo, hi = (Vector(f(p[i] for p in pts) for i in range(3)) for f in (min, max))
mid, size = (lo + hi) / 2, (hi - lo).length
sc = bpy.context.scene
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.angle = math.radians(32)
cam.location = mid + Vector((.55, -1, .5)).normalized() * size * 1.65
cam.rotation_euler = (mid - cam.location).to_track_quat('-Z', 'Y').to_euler()
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy, sun.data.angle = 4, .05
sun.rotation_euler = (math.radians(52), 0, math.radians(-50))
sc.collection.objects.link(sun)
sc.world = bpy.data.worlds.new('w')
sc.world.use_nodes = True
sc.world.node_tree.nodes['Background'].inputs[0].default_value = (.55, .65, .8, 1)
sc.world.node_tree.nodes['Background'].inputs[1].default_value = .5
sc.render.engine = 'CYCLES'
sc.cycles.samples = 24
sc.cycles.use_denoising = True
sc.render.resolution_x = sc.render.resolution_y = 512
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
