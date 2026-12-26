"""A stage flame, 7 m tall: a half-second gas jet simulated and path traced for Pulse's projectors.
Run: blender -b --factory-startup -P tools/forge/flame.py -- sim|render [frame,frame]   then flame_pack.py"""
import math
import os
import sys
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import blast as X  # noqa: E402

WORK = os.path.join(X.HERE, '.raw', 'flame')
os.makedirs(WORK, exist_ok=True)
BLEND, SHOWN, HIGH, WIDE = os.path.join(WORK, 'flame.blend'), 36, 8.4, 3.36


def sim():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    S = bpy.context.scene
    S.frame_start, S.frame_end, S.render.fps = 1, SHOWN, 30
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, HIGH / 2 - .1))
    d = bpy.context.object
    d.name, d.scale = 'tank', (WIDE, WIDE, HIGH)
    bpy.ops.object.transform_apply(location=False, scale=True)
    m = d.modifiers.new('f', 'FLUID')
    m.fluid_type = 'DOMAIN'
    s = m.domain_settings
    s.domain_type, s.resolution_max = 'GAS', int(os.environ.get('RES', 230))
    s.cache_directory, s.cache_type, s.cache_frame_start, s.cache_frame_end = os.path.join(WORK, 'cache'), 'ALL', 1, SHOWN
    s.use_adaptive_domain = False
    s.vorticity, s.alpha, s.beta = .55, .3, 1.6
    s.burning_rate, s.flame_smoke, s.flame_vorticity, s.flame_ignition, s.flame_max_temp = 1.05, .25, 1.0, 1.4, 3.2
    s.use_dissolve_smoke, s.dissolve_speed, s.use_dissolve_smoke_log = True, 14, True
    s.time_scale, s.cfl_condition = 1.5, 3
    for k in ('top', 'front', 'back', 'left', 'right'):
        setattr(s, 'use_collision_border_' + k, False)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.17, location=(0, 0, .22))
    n = bpy.context.object
    X.flow(n, 1, 15, 3.2, 1.5, 2.6)
    f = n.modifiers['f'].flow_settings
    f.velocity_coord = (0, 0, 19)
    for fr, z in ((1, 21), (8, 18), (15, 11)):
        f.velocity_coord = (.25 * math.sin(fr), .25 * math.cos(fr * 1.7), z)
        f.keyframe_insert('velocity_coord', frame=fr)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    with bpy.context.temp_override(object=d, active_object=d, scene=S):
        bpy.context.view_layer.objects.active = d
        bpy.ops.fluid.bake_all()
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    print('FORGE sim done')


def render(which):
    X.BLEND, X.WORK, X.SHOWN = BLEND, WORK, SHOWN
    X.VIEW = dict(pitch=6, aim=(0, 0, HIGH / 2 - .1), scale=HIGH, size=(160, 400))
    X.render(which)


if __name__ == '__main__':
    job = sys.argv[sys.argv.index('--') + 1:]
    if job[0] == 'sim':
        sim()
    else:
        render([int(x) for x in job[1].split(',')] if len(job) > 1 else None)
