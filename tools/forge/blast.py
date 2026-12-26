"""A real explosion for Fuse: gas simulated in a tank, path traced, and packed as a 6 x 6 flipbook.
Sheet channels: R smoke as lit from the upper left, G heat (square root of the light it gives off), A how much it hides.
Run: blender -b --factory-startup -P tools/forge/blast.py -- sim|render [frame,frame]
then: tools/forge/.raw/venv/bin/python tools/forge/blast_pack.py"""
import math
import os
import sys
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, '.raw', 'blast')
os.makedirs(WORK, exist_ok=True)
BLEND = os.path.join(WORK, 'blast.blend')
FRAMES, SHOWN, RES, HOT = 64, 36, int(os.environ.get('RES', 150)), 52


def flow(o, start, stop, fuel, speed, heat):
    m = o.modifiers.new('f', 'FLUID')
    m.fluid_type = 'FLOW'
    f = m.flow_settings
    f.flow_type, f.flow_behavior, f.flow_source = 'BOTH', 'INFLOW', 'MESH'
    f.fuel_amount, f.density, f.temperature = fuel, 1.1, heat
    f.surface_distance, f.volume_density = 1.2, 1
    f.use_initial_velocity, f.velocity_normal, f.velocity_coord = True, speed, (0, 0, speed * .12)
    for fr, on in ((1, start == 1), (start, True), (stop, True), (stop + 1, False)):
        f.use_inflow = on
        f.keyframe_insert('use_inflow', frame=fr)


def sim():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    S = bpy.context.scene
    S.frame_start, S.frame_end = 1, FRAMES
    S.render.fps = 30
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 1.6))
    d = bpy.context.object
    d.name, d.scale = 'tank', (3.5, 3.5, 3.3)
    bpy.ops.object.transform_apply(location=False, scale=True)
    m = d.modifiers.new('f', 'FLUID')
    m.fluid_type = 'DOMAIN'
    s = m.domain_settings
    s.domain_type, s.resolution_max = 'GAS', RES
    s.cache_directory = os.path.join(WORK, 'cache')
    s.cache_type, s.cache_frame_start, s.cache_frame_end = 'ALL', 1, FRAMES
    s.use_adaptive_domain = False
    s.vorticity, s.alpha, s.beta = .45, .35, .9
    s.burning_rate, s.flame_smoke, s.flame_vorticity = .62, 1.0, .9
    s.flame_ignition, s.flame_max_temp = 1.4, 3.2
    s.use_dissolve_smoke, s.dissolve_speed, s.use_dissolve_smoke_log = True, 46, True
    s.time_scale, s.cfl_condition = 1.6, 3
    s.use_collision_border_bottom = True
    s.use_collision_border_front = s.use_collision_border_back = s.use_collision_border_left = s.use_collision_border_right = s.use_collision_border_top = False
    # a lumpy heart, so the ball breaks up as it opens
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=.34, location=(0, 0, .42))
    core = bpy.context.object
    t = bpy.data.textures.new('n', 'CLOUDS')
    t.noise_scale = .23
    k = core.modifiers.new('d', 'DISPLACE')
    k.texture, k.strength = t, .42
    flow(core, 1, 3, 3.4, 17, 2.4)
    for i, a in enumerate((.3, 1.7, 2.9, 4.1, 5.4)):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=.13 + .03 * (i % 3), location=(.42 * math.cos(a), .42 * math.sin(a), .26 + .12 * (i % 2)))
        flow(bpy.context.object, 1 + i % 3, 4 + i % 3, 3.0, 13, 2.0)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    bpy.context.view_layer.objects.active = d
    d.select_set(True)
    with bpy.context.temp_override(object=d, active_object=d, scene=S):
        bpy.ops.fluid.bake_all()
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    print('FORGE sim done')


def material(d):
    m = bpy.data.materials.new('gas')
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    n.clear()
    out = n.new('ShaderNodeOutputMaterial')
    vol = n.new('ShaderNodeVolumePrincipled')
    vol.inputs['Color'].default_value = (.30, .28, .27, 1)
    vol.inputs['Anisotropy'].default_value = .25
    vol.inputs['Density Attribute'].default_value = ''
    dens, fire = n.new('ShaderNodeAttribute'), n.new('ShaderNodeAttribute')
    dens.attribute_name, fire.attribute_name = 'density', 'flame'

    def math_(op, a, b):
        q = n.new('ShaderNodeMath')
        q.operation = op
        l.new(a, q.inputs[0])
        q.inputs[1].default_value = b
        return q.outputs[0]
    l.new(math_('MULTIPLY', dens.outputs['Fac'], 9), vol.inputs['Density'])
    vol.inputs['Emission Color'].default_value = (1, 1, 1, 1)
    hot = math_('MULTIPLY', math_('POWER', fire.outputs['Fac'], 1.6), HOT)
    l.new(hot, vol.inputs['Emission Strength'])
    l.new(vol.outputs[0], out.inputs['Volume'])
    d.data.materials.clear()
    d.data.materials.append(m)
    return hot.node


VIEW = dict(pitch=40, aim=(0, 0, 1.02), scale=2.75, size=(320, 320))


def render(which):
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    S = bpy.context.scene
    d = bpy.data.objects['tank']
    gain = material(d)
    for o in S.objects:
        if o.type == 'MESH' and o is not d:
            o.hide_render = True
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    S.collection.objects.link(cam)
    pitch = math.radians(VIEW['pitch'])
    aim = Vector(VIEW['aim'])
    cam.location = aim + Vector((0, -math.cos(pitch), math.sin(pitch))) * 14
    cam.rotation_euler = (aim - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.type, cam.data.ortho_scale = 'ORTHO', VIEW['scale']
    S.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy, sun.data.angle = 5.5, .3
    sun.rotation_euler = Vector((.70, -.30, -.64)).to_track_quat('-Z', 'Y').to_euler()
    S.collection.objects.link(sun)
    w = S.world = bpy.data.worlds.new('w')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (.8, .85, 1, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = .55
    S.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'METAL'
    p.get_devices()
    for v in p.devices:
        v.use = True
    c = S.cycles
    c.device, c.samples, c.use_denoising = 'GPU', 48, True
    c.volume_bounces, c.max_bounces = 3, 4
    S.render.film_transparent = True
    S.render.resolution_x, S.render.resolution_y = VIEW['size']
    S.render.use_persistent_data = True
    S.view_settings.view_transform = 'Raw'
    S.render.image_settings.file_format = 'OPEN_EXR'
    S.render.image_settings.color_mode = 'RGBA'
    S.render.image_settings.color_depth = '16'
    for f in which or range(1, SHOWN + 1):
        S.frame_set(f)
        for kind, day, burn in (('lit', 1, 0), ('fire', 0, 1)):      # the smoke by daylight, then the fire in the dark
            sun.data.energy, w.node_tree.nodes['Background'].inputs[1].default_value = 5.5 * day, .55 * day
            gain.inputs[1].default_value = HOT * burn
            S.render.filepath = os.path.join(WORK, f'{kind}{f:03d}.exr')
            bpy.ops.render.render(write_still=True)
    print('FORGE render done')


if __name__ == '__main__':
    job = sys.argv[sys.argv.index('--') + 1:]
    if job[0] == 'sim':
        sim()
    else:
        render([int(x) for x in job[1].split(',')] if len(job) > 1 else None)
