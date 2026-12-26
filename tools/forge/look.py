"""Renders a forged set in rough colours by part name, for a quick check. Usage: blender -b -P tools/forge/look.py -- <in.glb> <out.png> [only] [rig.json]"""
import json
import math
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
import lib

LOOK = {'gem': ((.85, .02, .06), .1, .08), 'rock': ((.20, .18, .22), 0, .8), 'ice': ((.65, .82, .95), 0, .12), 'glass': ((.45, .42, .65), 0, .10), 'pip': ((1, .8, .4), 0, .3),'vinyl': ((.02, .45, .80), 0, .18), 'visor': ((.004, .004, .006), 0, .06), 'metal': ((.4, .4, .42), 1, .3), 'iron': ((.05, .05, .055), .6, .5), 'rope': ((.35, .22, .10), 0, .8), 'wood': ((.30, .16, .07), 0, .65), 'stone': ((.10, .09, .13), 0, .6), 'soil': ((.04, .03, .02), 0, .9), 'vine': ((.08, .14, .04), 0, .6),'cab': ((.03, .03, .035), .1, .5), 'rubber': ((.012, .012, .013), 0, .6), 'cone': ((.06, .06, .075), .2, .45), 'neonb': ((.05, .8, 1), 0, .3), 'led': ((.9, .3, .8), 0, .3), 'grille': ((.02, .02, .02), .5, .4), 'frond': ((.05, .14, .04), 0, .6), 'trunk': ((.22, .17, .12), 0, .8), 'burnt': ((.03, .025, .03), .3, .5), 'hot': ((1, .2, .1), 0, .3), 'rock': ((.12, .11, .11), 0, .85),'ring': ((1, .1, .7), 0, .3), 'lights': ((1, .5, .3), 0, .3),'paint': ((.42, .02, .30), .35, .22), 'trim': ((.02, .02, .025), .2, .45), 'tyre': ((.015, .015, .016), 0, .8), 'rim': ((.35, .35, .38), 1, .25), 'disc': ((.4, .4, .4), 1, .4), 'head': ((.9, .95, 1), 0, .3), 'tail': ((1, .02, .12), 0, .3), 'neon': ((.05, .8, 1), 0, .3), 'sign': ((.8, .2, .9), 0, .4), 'frame': ((.10, .10, .13), .8, .4), 'concrete': ((.30, .29, .30), 0, .8), 'rail': ((.3, .3, .33), 1, .3), 'lamp': ((1, .9, .7), 0, .3), 'rib': ((.25, .25, .25), 0, .8), 'pier': ((.25, .25, .25), 0, .8),'stone': ((.30, .29, .26), 0, .9), 'brass': ((.62, .38, .13), 1, .28), 'glass': ((.4, .8, .9), 0, .1), 'crystal': ((.5, .9, 1), 0, .1), 'ice': ((.7, .9, 1), 0, .1), 'orb': ((.8, .5, 1), 0, .2), 'leaf': ((.10, .20, .04), 0, .7), 'stem': ((.12, .08, .04), 0, .8),
        'flesh': ((.045, .035, .055), 0, .75), 'fur': ((.05, .035, .065), 0, .8), 'wood': ((.10, .07, .05), 0, .85), 'glow': ((.85, .35, 1), 0, .5), 'wing': ((.30, .12, .42), 0, .5), 'cobble': ((.42, .38, .32), 0, .8), 'bay': ((.25, .18, .11), 0, .8), 'post': ((.25, .18, .11), 0, .8)}
src, out, *rest = sys.argv[sys.argv.index('--') + 1:]
only, rig, side = (rest + ['', '', '0.62,-1,0.38'])[:2] + [(rest + ['', '', ''])[2] or '0.62,-1,0.38']
lib.reset()
bpy.ops.import_scene.gltf(filepath=src)
pivots = json.load(open(rig)) if rig else {}
pts = []
for o in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
    if only and not any(o.name.endswith(k) for k in only.split(',')):
        bpy.data.objects.remove(o)
        continue
    if o.name.rsplit('_', 1)[0] in pivots:
        x, y, z = pivots[o.name.rsplit('_', 1)[0]]
        o.location = (x, -z, y)
    key = next((k for k in LOOK if k in o.name.split('_')[-1]), 'stone')
    c, me, ro = LOOK[key]
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value, b.inputs['Metallic'].default_value, b.inputs['Roughness'].default_value = (*c, 1), me, ro
    if key in ('glow', 'crystal', 'orb', 'head', 'tail', 'neon', 'sign', 'lamp', 'ring', 'lights', 'neonb', 'led', 'hot'):
        b.inputs['Emission Color'].default_value, b.inputs['Emission Strength'].default_value = (*c, 1), 3
    if key in ('glass', 'wing'):
        b.inputs['Alpha'].default_value = .35 if key == 'glass' else .8
    o.data.materials.clear()
    o.data.materials.append(m)
bpy.context.view_layer.update()
pts = [o.matrix_world @ Vector(c) for o in bpy.context.scene.objects if o.type == 'MESH' for c in o.bound_box]
lo, hi = (Vector(f(p[i] for p in pts) for i in range(3)) for f in (min, max))
mid, size = (lo + hi) / 2, (hi - lo).length
sc = bpy.context.scene
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.angle = math.radians(30)
cam.location = mid + Vector([float(v) for v in side.split(',')]).normalized() * size * 1.75
cam.rotation_euler = (mid - cam.location).to_track_quat('-Z', 'Y').to_euler()
for e, rot, col in ((5, (52, 0, -55), (1, .86, .66)), (1.6, (60, 0, 140), (.6, .75, 1))):
    s = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN'))
    s.data.energy, s.data.angle, s.data.color, s.rotation_euler = e, .08, col, [math.radians(v) for v in rot]
    sc.collection.objects.link(s)
sc.world = bpy.data.worlds.new('w')
sc.world.use_nodes = True
sc.world.node_tree.nodes['Background'].inputs[0].default_value = (.30, .36, .28, 1)
sc.render.engine = 'CYCLES'
sc.cycles.samples, sc.cycles.use_denoising = 40, True
sc.render.resolution_x = sc.render.resolution_y = 560
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
