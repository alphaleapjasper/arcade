"""Photographs the hall built by museum.py.
look:  one quick picture with every light on, for judging.     -- look <view> <out.png> [width] [samples] [group,group]
plate: what the page needs, every light group on its own.       -- plate <view> <behind|front> [scale] [samples]
matte: where the big screen shows. haze: light in the air.     -- matte <view> ; -- haze <view>
Views: wide, race, guard, fuse, pulse, paintball, and each again as <view>_tall for phones."""
import math
import os
import sys
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402

OUT = os.path.join(lib.RAW, 'museum')
Point = tuple[float, float, float]
# where the camera stands, what it looks at, how wide it sees (degrees across for wide pictures, up for tall ones), what is sharp, f-number
VIEWS: dict[str, tuple[Point, Point, float, float, float]] = {
    'wide': ((.2, -7.6, 1.72), (.2, 30, 6.1), 70, 18, 5.6),
    'paintball': ((-.52, -.78, 1.48), (-3.25, 6.65, 1.76), 57, 6.55, 2.8),
    'paintball_tall': ((-.45, -1.88, 1.45), (-1.78, 6.65, .12), 60, 7.6, 2.8),
    'race': ((4.3, 1.1, 1.05), (4.85, 9.0, 1.0), 58, 6.2, 2.8),
    'guard': ((-4.6, 5.9, 1.35), (-8.1, 15.8, 3.5), 62, 9.2, 2.8),
    'fuse': ((1.0, 13.2, 1.5), (5.0, 25.9, 3.5), 60, 12.6, 2.8),
    'pulse': ((-2.9, 27.0, 1.95), (.9, 48, 4.7), 66, 16, 2.8),
    'wide_tall': ((.2, -8.6, 1.75), (.2, 30, 4.4), 62, 18, 5.6),
    'race_tall': ((4.6, -1.6, 1.35), (6.0, 9.2, .02), 52, 9.0, 2.8),
    'guard_tall': ((-4.9, 4.0, 1.4), (-7.0, 15.0, 1.9), 60, 10.0, 2.8),
    'fuse_tall': ((2.4, 11.6, 1.6), (7.0, 25.6, 2.0), 62, 13.6, 2.8),
    'pulse_tall': ((-.7, 24.0, 2.05), (.1, 48, 2.4), 62, 18, 2.8),
}
SIZE = {'wide': (2560, 1600), 'tall': (1200, 2400)}


def aim(view: str) -> bpy.types.Object:
    at, to, across, sharp, stop = VIEWS[view]
    s = bpy.context.scene
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    s.collection.objects.link(cam)
    s.camera = cam
    cam.location = at
    cam.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    tall = view.endswith('_tall')
    cam.data.sensor_fit = 'VERTICAL' if tall else 'HORIZONTAL'
    cam.data.angle = math.radians(across)
    cam.data.clip_end = 200
    cam.data.dof.use_dof, cam.data.dof.focus_distance, cam.data.dof.aperture_fstop = True, sharp, stop
    s.render.resolution_x, s.render.resolution_y = SIZE['tall' if tall else 'wide']
    return cam


def engine(samples: int) -> None:
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'METAL'
    p.get_devices()
    for d in p.devices:
        d.use = d.type == 'METAL'
    c = s.cycles
    c.device, c.samples, c.use_adaptive_sampling, c.adaptive_threshold = 'GPU', samples, True, .012
    c.use_denoising, c.denoiser = True, 'OPENIMAGEDENOISE'
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transmission_bounces, c.transparent_max_bounces = 10, 5, 5, 6, 24
    c.sample_clamp_indirect, c.caustics_reflective, c.caustics_refractive, c.blur_glossy = 6, False, False, .3
    c.use_light_tree = True
    s.render.use_persistent_data = True


def look(view: str, out: str, width: str = '960', samples: str = '48', groups: str = '') -> None:
    aim(view)
    engine(int(samples))
    s = bpy.context.scene
    s.render.resolution_percentage = round(100 * int(width) / s.render.resolution_x)
    if groups:
        keep = groups.split(',')
        for o in bpy.data.objects:
            if o.lightgroup and o.lightgroup not in keep:
                if o.type == 'LIGHT':
                    o.hide_render = True
                else:
                    for m in o.material_slots:
                        for n in m.material.node_tree.nodes:
                            if n.type == 'EMISSION':
                                n.inputs[1].default_value = 0
    s.view_settings.view_transform, s.view_settings.look = 'AgX', 'AgX - Medium High Contrast'
    s.render.filepath = out
    bpy.ops.render.render(write_still=True)


GROUPS = ('paint', 'hall', 'race', 'lamps', 'bar0', 'bar1', 'bar2', 'sun', 'fire', 'key', 'spark', 'led0', 'led1', 'led2', 'edge', 'beam')
# what stands in front in each view; everything else is the background
FRONT: dict[str, tuple[str, ...]] = {
    'paintball': ('paintball',), 'wide': ('paintball', 'race', 'rig', 'guard', 'fuse', 'folk'), 'race': ('race', 'rig'), 'guard': ('guard', 'folk'), 'fuse': ('fuse', 'folk'), 'pulse': ('runway', 'fans', 'folk'),
}


def develop(name: str) -> None:
    """Cleans every light group on its own and writes them, with the depth, to one EXR."""
    s = bpy.context.scene
    v = s.view_layers[0]
    v.use_pass_z = True
    v.cycles.denoising_store_passes = True
    for g in GROUPS:
        v.lightgroups.add(name=g)
    t = bpy.data.node_groups.new('develop', 'CompositorNodeTree')
    s.compositing_node_group = t
    r = t.nodes.new('CompositorNodeRLayers')
    out = t.nodes.new('CompositorNodeOutputFile')
    out.format.media_type = 'MULTI_LAYER_IMAGE'
    out.format.file_format = 'OPEN_EXR_MULTILAYER'
    out.format.color_depth, out.format.exr_codec = '16', 'ZIP'
    out.directory, out.file_name = OUT, name

    def keep(label: str, kind: str, socket: bpy.types.NodeSocket) -> None:
        out.file_output_items.new(kind, label)
        t.links.new(socket, out.inputs[label])

    keep('depth', 'FLOAT', r.outputs['Depth'])
    keep('alpha', 'FLOAT', r.outputs['Alpha'])
    for g in GROUPS:
        d = t.nodes.new('CompositorNodeDenoise')
        t.links.new(r.outputs[f'Combined_{g}'], d.inputs['Image'])
        t.links.new(r.outputs['Denoising Normal'], d.inputs['Normal'])
        t.links.new(r.outputs['Denoising Albedo'], d.inputs['Albedo'])
        keep(g, 'RGBA', d.outputs[0])


def clear(view: str) -> None:
    """The car is photographed alone: the toys stand right behind it, and two visitors half in the picture."""
    if view.startswith('race'):
        for o in bpy.data.objects:
            if o.get('kind') == 'fuse' or o.name.startswith(('q0', 'q1')):
                o.hide_render = True


def plate(view: str, layer: str, scale: str = '100', samples: str = '320') -> None:
    aim(view)
    engine(int(samples))
    clear(view)
    s = bpy.context.scene
    s.cycles.use_denoising = False
    s.render.film_transparent = True
    s.render.resolution_percentage = int(scale)
    front = FRONT[view.replace('_tall', '')]
    for o in bpy.data.objects:
        if o.type in ('MESH', 'CURVES'):
            o.visible_camera = (o.get('kind') in front) == (layer == 'front')
    develop(f'{view}_{layer}')
    bpy.ops.render.render()


def matte(view: str, scale: str = '100') -> None:
    """Where the big screen shows in the background, with soft edges: white on black, nothing else lit."""
    aim(view)
    engine(64)
    clear(view)
    s = bpy.context.scene
    s.cycles.use_denoising = False
    s.cycles.max_bounces = 0
    s.render.resolution_percentage = int(scale)
    front = FRONT[view.replace('_tall', '')]
    for o in bpy.data.objects:
        if o.type == 'LIGHT':
            o.hide_render = True
        elif o.type in ('MESH', 'CURVES'):
            o.visible_camera = o.get('kind') not in front
    for m in bpy.data.materials:
        for n in m.node_tree.nodes if m.node_tree else []:
            if n.type == 'EMISSION':
                n.inputs[1].default_value = 1 if m.name.startswith('led') else 0
            elif n.type == 'BSDF_PRINCIPLED':
                e = n.inputs['Emission Strength']
                for k in list(e.links):
                    m.node_tree.links.remove(k)
                e.default_value = 0
    s.view_settings.view_transform = 'Raw'
    s.render.image_settings.file_format, s.render.image_settings.color_mode = 'PNG', 'BW'
    s.render.filepath = os.path.join(OUT, f'{view}_matte.png')
    bpy.ops.render.render(write_still=True)


def haze(view: str, scale: str = '25', samples: str = '700') -> None:
    """Only the light hanging in the air: every surface black, thin smoke in the room."""
    aim(view)
    engine(int(samples))
    clear(view)
    s = bpy.context.scene
    s.cycles.use_denoising = False
    s.cycles.volume_bounces = 0
    s.camera.data.dof.use_dof = False
    s.render.film_transparent = True
    s.render.resolution_percentage = int(scale)
    for m in bpy.data.materials:
        for n in m.node_tree.nodes if m.node_tree else []:
            if n.type == 'BSDF_PRINCIPLED':
                for k in ('Base Color', 'Specular IOR Level', 'Metallic', 'Coat Weight', 'Sheen Weight', 'Subsurface Weight'):
                    q = n.inputs[k]
                    for e in list(q.links):
                        m.node_tree.links.remove(e)
                    q.default_value = (0, 0, 0, 1) if k == 'Base Color' else 0
    for o in bpy.data.objects:
        if o.type == 'MESH' and any(m.material and (m.material.name.split('.')[0] in ('pane', 'halo', 'pin', 'spark', 'lens') or m.material.name.startswith(('bar', 'led', 'visor', 'edge', 'line', 'ringglow', 'underglow', 'gt_drl', 'gt_lamp'))) for m in o.material_slots):
            o.visible_camera = False
    air = lib.box(48, 72, 17.4, (0, 25, .01), 0, 0)
    m = bpy.data.materials.new('air')
    m.use_nodes = True
    t = m.node_tree
    t.nodes.remove(t.nodes['Principled BSDF'])
    f = t.nodes.new('ShaderNodeVolumeScatter')
    f.inputs['Density'].default_value, f.inputs['Anisotropy'].default_value = .010, .45
    t.links.new(f.outputs[0], t.nodes['Material Output'].inputs['Volume'])
    air.data.materials.append(m)
    develop(f'{view}_haze')
    bpy.ops.render.render()


def main() -> None:
    a = sys.argv[sys.argv.index('--') + 1:]
    bpy.ops.wm.open_mainfile(filepath=os.path.join(OUT, 'hall.blend'))
    {'look': look, 'plate': plate, 'matte': matte, 'haze': haze}[a[0]](*a[1:])


if __name__ == '__main__':
    main()
