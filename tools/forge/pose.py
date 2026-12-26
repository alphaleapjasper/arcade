"""Renders a forged character in a library pose. Usage: blender -b -P tools/forge/pose.py -- <name> <clip> <frame> <out.png> [yaw deg] [zoom] [height]"""
import math
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
import body
import lib

LOOK = {'bronze': ((.42, .24, .09), 1, .34), 'steel': ((.17, .18, .2), 1, .36), 'leather': ((.07, .042, .028), 0, .6), 'linen': ((.09, .085, .08), 0, .95), 'cloth': ((.20, .022, .014), 0, .9),
        'ash': ((.13, .13, .135), 0, .9), 'stone': ((.30, .29, .27), 0, .85), 'hair': ((.13, .012, .01), 0, .6), 'glow': ((.5, .8, 1), 0, .5), 'flame': ((1, .5, .12), 0, .5), 'void': ((0, 0, 0), 0, 1), 'blade': ((.6, .62, .65), 1, .2), 'rust': ((.13, .06, .03), .5, .8), 'wood': ((.13, .08, .05), 0, .8)}
name, clip, frame, out, *rest = sys.argv[sys.argv.index('--') + 1:]
yaw, zoom, height = [float(v) for v in (rest + ['25', '1', '.95'][len(rest):])]
lib.reset()
bpy.ops.import_scene.gltf(filepath=body.UAL2)
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
act = next(a for a in bpy.data.actions if a.name.startswith(clip))
bpy.ops.import_scene.gltf(filepath=os.path.join(lib.TMP, name + '.glb'))
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
arm.animation_data_create().action = act
if act.slots:
    arm.animation_data.action_slot = act.slots[0]
sc = bpy.context.scene
sc.frame_set(int(frame))
for m in bpy.data.materials:
    c = LOOK.get(m.name.split('.')[0])
    if not c:
        continue
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*c[0], 1)
    b.inputs['Metallic'].default_value, b.inputs['Roughness'].default_value = c[1], c[2]
    if m.name.split('.')[0] in ('glow', 'flame'):
        b.inputs['Emission Color'].default_value, b.inputs['Emission Strength'].default_value = (*c[0], 1), 6
hand = arm.pose.bones['hand_r']
for o in bpy.data.objects:       # the weapon goes to the right hand
    if o.type == 'MESH' and not o.vertex_groups:
        mid = arm.pose.bones['middle_01_r'].head.lerp(arm.pose.bones['thumb_02_r'].head, .45)
        o.matrix_world = arm.matrix_world @ hand.matrix.copy()
        o.location = arm.matrix_world @ mid
bpy.context.view_layer.update()
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.lens = 70
a = math.radians(yaw)
at = Vector((0, 0, height))
cam.location = at + Vector((math.sin(a), -math.cos(a), .12)) * 4.6 / zoom
cam.rotation_euler = (at - cam.location).to_track_quat('-Z', 'Y').to_euler()
for e, rot, col in ((4.5, (50, 0, -60), (1, .85, .65)), (2.2, (60, 0, 150), (.55, .7, 1))):
    s = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN'))
    s.data.energy, s.data.angle, s.data.color = e, .1, col
    s.rotation_euler = [math.radians(v) for v in rot]
    sc.collection.objects.link(s)
sc.world = bpy.data.worlds.new('w')
sc.world.use_nodes = True
sc.world.node_tree.nodes['Background'].inputs[0].default_value = (.22, .26, .33, 1)
sc.render.engine = 'CYCLES'
sc.cycles.samples, sc.cycles.use_denoising = 40, True
sc.render.resolution_x, sc.render.resolution_y = 560, 800
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
