"""Draws the five lanterns for Glowguard's build bar, lit by their own fire. Run: blender -b --factory-startup -P tools/forge/beacon_icons.py
then: python (venv) tools/forge/beacon_icons.py pack"""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT, TMP = os.path.join(HERE, '..', '..', 'public', 'realm', 'icons'), os.path.join(HERE, '.raw', 'build')
KINDS = {'pulse': (.20, .75, 1), 'arc': (.50, .28, 1), 'frost': (.45, .80, 1), 'mortar': (1, .36, .06), 'lance': (1, .62, .20)}
if 'pack' in sys.argv:
    from PIL import Image
    for k in KINDS:
        im = Image.open(f'{TMP}/icon_{k}.png').resize((192, 192), Image.LANCZOS)
        im.save(f'{OUT}/beacon-{k}.webp', quality=88)
        print(k, os.path.getsize(f'{OUT}/beacon-{k}.webp') // 1024, 'kB')
    raise SystemExit
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
for k, c in KINDS.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=f'{TMP}/beacon_{k}.glb')
    sc = bpy.context.scene
    look = {'stone': ((.16, .155, .14), 0, .85, 0), 'tile': ((.035, .040, .045), 0, .55, 0), 'wood': ((.09, .05, .03), 0, .7, 0), 'bronze': ((.42, .24, .10), 1, .36, 0), 'glass': (c, 0, .2, 2.2), 'crystal': (c, 0, .2, 9), 'orb': (c, 0, .2, 7), 'ice': ((.6, .8, .95), 0, .1, .5)}
    pts = []
    for o in list(bpy.data.objects):
        if o.type != 'MESH':
            continue
        if not o.name.endswith('1'):
            bpy.data.objects.remove(o)
            continue
        n = o.name[:-1]
        col, metal, rough, glow = look[n]
        m = bpy.data.materials.new(n)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value, b.inputs['Metallic'].default_value, b.inputs['Roughness'].default_value = (*col, 1), metal, rough
        if glow:
            b.inputs['Emission Color'].default_value, b.inputs['Emission Strength'].default_value = (*col, 1), glow
        if n == 'glass':
            b.inputs['Alpha'].default_value = .35
        o.data.materials.clear()
        o.data.materials.append(m)
        pts += [o.matrix_world @ Vector(q) for q in o.bound_box]
    lo, hi = min(p.z for p in pts), max(p.z for p in pts)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = 'ORTHO'
    top = hi + .05
    span = min(top - .55, 3.3)
    cam.data.ortho_scale = span * 1.02
    mid = Vector((0, 0, top - span / 2))
    d = Vector((-.42, -1, .30)).normalized()
    cam.location = mid + d * 20
    cam.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    for e, rot, tint in ((3.2, (50, 0, -48), (1, .84, .62)), (1.4, (62, 0, 150), (.55, .72, 1))):
        L = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN'))
        L.data.energy, L.data.angle, L.data.color, L.rotation_euler = e, .1, tint, [math.radians(v) for v in rot]
        sc.collection.objects.link(L)
    sc.world = bpy.data.worlds.new('w')
    sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs[0].default_value = (.05, .06, .07, 1)
    sc.render.engine, sc.cycles.samples, sc.cycles.use_denoising, sc.render.film_transparent = 'CYCLES', 48, True, True
    sc.render.resolution_x = sc.render.resolution_y = 384
    sc.render.filepath = f'{TMP}/icon_{k}.png'
    bpy.ops.render.render(write_still=True)
