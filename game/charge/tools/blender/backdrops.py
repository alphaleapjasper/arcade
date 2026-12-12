"""Renders the five zone backdrops of Charge in Blender (Cycles), plus a soft bloom pass.

Run from game/charge (Blender 5.1 as a Python module: pip install bpy==5.1.2 pillow numpy):
    python3 tools/blender/backdrops.py [zone ...]      # zones: dusk aurora deep_sea ember cosmos
Writes art/backdrops/<zone>.jpg (portrait, phone-shaped). About a minute each on 4 CPU cores.

Every scene is built from the same few parts: a painted sky plane far away, layered silhouettes
(hills, mountains, rocks, reefs) near the bottom, glowing things (sun, aurora, shafts, embers,
planets) near the top, and a few big out-of-focus orbs close to the camera. The middle of the
picture is kept quiet because the board sits there.
"""
import math
import os
import random
import sys

import bpy  # must come before bmesh
import bmesh
import numpy as np
from mathutils import Vector
from PIL import Image, ImageFilter

W, H = 900, 1950               # portrait, about the shape of a modern iPhone
HALF_V = math.radians(26)      # half the vertical field of view
ASPECT = W / H
OUT_DIR = "art/backdrops"
SAMPLES = int(os.environ.get("SAMPLES", "96"))

ORB_COLS = ["ff4d6d", "ffa51f", "36d26f", "2ea6ff", "a368ff"]


def hexc(h, a=1.0):
    h = h.lstrip("#")
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (*lin, a)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.cycles.denoiser = "OPENIMAGEDENOISE"
    sc.cycles.max_bounces = 6
    sc.cycles.transparent_max_bounces = 16
    sc.render.resolution_x = W
    sc.render.resolution_y = H
    sc.render.image_settings.file_format = "PNG"
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.0
    sc.world = world
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.rotation_euler = (math.radians(90), 0, 0)   # looks along +Y
    cam.data.sensor_fit = "VERTICAL"
    cam.data.sensor_height = 24
    cam.data.lens = 12 / math.tan(HALF_V)
    return sc, cam


def at(u, v, d):
    """A point on screen (u, v in -1..1, v up) at depth d in front of the camera."""
    return Vector((u * d * math.tan(HALF_V) * ASPECT, d, v * d * math.tan(HALF_V)))


def half_size(d):
    return d * math.tan(HALF_V) * ASPECT, d * math.tan(HALF_V)


def link(o):
    bpy.context.scene.collection.objects.link(o)
    return o


def mesh_obj(name, bm, mat=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = link(bpy.data.objects.new(name, me))
    if mat:
        o.data.materials.append(mat)
    return o


# ---------- Materials ----------
def principled(col, rough=0.5, metal=0.0, coat=0.0, emit=None, strength=0.0):
    m = bpy.data.materials.new("m")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = hexc(col) if isinstance(col, str) else col
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    if emit:
        b.inputs["Emission Color"].default_value = hexc(emit)
        b.inputs["Emission Strength"].default_value = strength
    return m


def emission(col, strength, alpha=1.0):
    m = bpy.data.materials.new("e")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs[0].default_value = hexc(col)
    em.inputs[1].default_value = strength
    if alpha < 1.0:
        tr = nt.nodes.new("ShaderNodeBsdfTransparent")
        mix = nt.nodes.new("ShaderNodeMixShader")
        mix.inputs[0].default_value = alpha
        nt.links.new(tr.outputs[0], mix.inputs[1])
        nt.links.new(em.outputs[0], mix.inputs[2])
        nt.links.new(mix.outputs[0], out.inputs[0])
    else:
        nt.links.new(em.outputs[0], out.inputs[0])
    return m


def fade_emission(col, strength, axis="v", power=1.5, streak=0.0):
    """Emission that fades to transparent along a UV axis (for light shafts and aurora curtains)."""
    m = bpy.data.materials.new("fe")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["UV"], sep.inputs[0])
    # alpha = (1 - |2u - 1|)^p * along^power
    mu = nt.nodes.new("ShaderNodeMath"); mu.operation = "MULTIPLY_ADD"; mu.inputs[1].default_value = 2; mu.inputs[2].default_value = -1
    nt.links.new(sep.outputs[0], mu.inputs[0])
    ab = nt.nodes.new("ShaderNodeMath"); ab.operation = "ABSOLUTE"; nt.links.new(mu.outputs[0], ab.inputs[0])
    inv = nt.nodes.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1; nt.links.new(ab.outputs[0], inv.inputs[1])
    pw = nt.nodes.new("ShaderNodeMath"); pw.operation = "POWER"; pw.inputs[1].default_value = 1.6; nt.links.new(inv.outputs[0], pw.inputs[0])
    al = nt.nodes.new("ShaderNodeMath"); al.operation = "POWER"; al.inputs[1].default_value = power; nt.links.new(sep.outputs[1], al.inputs[0])
    if streak > 0:
        # Soften the bright edge itself: alpha *= 1 - v^14.
        e14 = nt.nodes.new("ShaderNodeMath"); e14.operation = "POWER"; e14.inputs[1].default_value = 5.0; nt.links.new(sep.outputs[1], e14.inputs[0])
        soft = nt.nodes.new("ShaderNodeMath"); soft.operation = "SUBTRACT"; soft.inputs[0].default_value = 1.0; nt.links.new(e14.outputs[0], soft.inputs[1])
        al2 = nt.nodes.new("ShaderNodeMath"); al2.operation = "MULTIPLY"; nt.links.new(al.outputs[0], al2.inputs[0]); nt.links.new(soft.outputs[0], al2.inputs[1])
        al = al2
    a = nt.nodes.new("ShaderNodeMath"); a.operation = "MULTIPLY"; nt.links.new(pw.outputs[0], a.inputs[0]); nt.links.new(al.outputs[0], a.inputs[1])
    if streak > 0:
        # Fine vertical streaks, like real aurora curtains.
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (streak, 0.4, 1.0)
        nt.links.new(tc.outputs["UV"], mp.inputs[0])
        nz = nt.nodes.new("ShaderNodeTexNoise")
        nz.inputs["Scale"].default_value = 1.0
        nz.inputs["Detail"].default_value = 3
        nt.links.new(mp.outputs[0], nz.inputs["Vector"])
        rr = nt.nodes.new("ShaderNodeMapRange")
        rr.inputs["From Min"].default_value = 0.42
        rr.inputs["From Max"].default_value = 0.68
        rr.inputs["To Max"].default_value = 0.75
        nt.links.new(nz.outputs["Fac"], rr.inputs["Value"])
        a2 = nt.nodes.new("ShaderNodeMath"); a2.operation = "MULTIPLY"
        nt.links.new(a.outputs[0], a2.inputs[0]); nt.links.new(rr.outputs["Result"], a2.inputs[1])
        a = a2
    em = nt.nodes.new("ShaderNodeEmission"); em.inputs[0].default_value = hexc(col); em.inputs[1].default_value = strength
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(a.outputs[0], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs[0])
    return m


def ring_material(col, r0, r1):
    """Planet rings: see-through bands of light."""
    m = bpy.data.materials.new("ring")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    ln = nt.nodes.new("ShaderNodeVectorMath"); ln.operation = "LENGTH"
    nt.links.new(tc.outputs["Object"], ln.inputs[0])
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = r0
    mr.inputs["From Max"].default_value = r1
    nt.links.new(ln.outputs["Value"], mr.inputs["Value"])
    k = nt.nodes.new("ShaderNodeMath"); k.operation = "MULTIPLY"; k.inputs[1].default_value = 37.0
    nt.links.new(mr.outputs["Result"], k.inputs[0])
    sn = nt.nodes.new("ShaderNodeMath"); sn.operation = "SINE"
    nt.links.new(k.outputs[0], sn.inputs[0])
    a = nt.nodes.new("ShaderNodeMath"); a.operation = "MULTIPLY_ADD"; a.inputs[1].default_value = 0.12; a.inputs[2].default_value = 0.16
    nt.links.new(sn.outputs[0], a.inputs[0])
    em = nt.nodes.new("ShaderNodeEmission"); em.inputs[0].default_value = hexc(col); em.inputs[1].default_value = 1.4
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(a.outputs[0], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs[0])
    return m


def rim_material(col, rim):
    """A dark planet with a glowing atmosphere round its edge."""
    m = bpy.data.materials.new("rim")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = hexc(col)
    b.inputs["Roughness"].default_value = 0.7
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.2
    pw = nt.nodes.new("ShaderNodeMath"); pw.operation = "POWER"; pw.inputs[1].default_value = 9.0
    nt.links.new(lw.outputs["Facing"], pw.inputs[0])
    k = nt.nodes.new("ShaderNodeMath"); k.operation = "MULTIPLY"; k.inputs[1].default_value = 5.0
    nt.links.new(pw.outputs[0], k.inputs[0])
    b.inputs["Emission Color"].default_value = hexc(rim)
    nt.links.new(k.outputs[0], b.inputs["Emission Strength"])
    return m


def glass(col, rough=0.02):
    m = bpy.data.materials.new("g")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = hexc(col)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Transmission Weight"].default_value = 1.0
    b.inputs["IOR"].default_value = 1.33
    return m


def sky_material(stops, nebula=None, stars=0.0, star_scale=260.0, unit=1.0):
    """The far sky: a vertical gradient (stops: [(pos 0 bottom..1 top, hex)]), optional nebula
    clouds [(hex, strength)], and a star field."""
    m = bpy.data.materials.new("sky")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["UV"], sep.inputs[0])
    # Noise and stars use real distances (so nothing is stretched), one unit = the frame's height.
    uni = nt.nodes.new("ShaderNodeMapping")
    uni.inputs["Scale"].default_value = (unit, unit, unit)
    nt.links.new(tc.outputs["Object"], uni.inputs[0])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.interpolation = "EASE"
    cr.elements[0].position = stops[0][0]
    cr.elements[0].color = hexc(stops[0][1])
    cr.elements[1].position = stops[-1][0]
    cr.elements[1].color = hexc(stops[-1][1])
    for pos, col in stops[1:-1]:
        e = cr.elements.new(pos)
        e.color = hexc(col)
    nt.links.new(sep.outputs[1], ramp.inputs[0])
    color = ramp.outputs[0]
    if nebula:
        for i, (col, strength) in enumerate(nebula):
            nz = nt.nodes.new("ShaderNodeTexNoise")
            nz.noise_dimensions = "4D"
            nz.inputs["Scale"].default_value = 2.2 + i * 1.3
            nz.inputs["Detail"].default_value = 8
            nz.inputs["Roughness"].default_value = 0.62
            nz.inputs["W"].default_value = i * 7.3
            nr = nt.nodes.new("ShaderNodeValToRGB")
            nr.color_ramp.elements[0].position = 0.5
            nr.color_ramp.elements[0].color = (0, 0, 0, 1)
            nr.color_ramp.elements[1].position = 0.78
            nr.color_ramp.elements[1].color = hexc(col)
            nt.links.new(uni.outputs[0], nz.inputs["Vector"])
            nt.links.new(nz.outputs["Fac"], nr.inputs[0])
            mx = nt.nodes.new("ShaderNodeMix")
            mx.data_type = "RGBA"
            mx.blend_type = "ADD"
            mx.inputs["Factor"].default_value = strength
            nt.links.new(color, mx.inputs["A"])
            nt.links.new(nr.outputs[0], mx.inputs["B"])
            color = mx.outputs["Result"]
    if stars > 0:
        vor = nt.nodes.new("ShaderNodeTexVoronoi")
        vor.feature = "F1"
        vor.inputs["Scale"].default_value = star_scale
        vor.inputs["Randomness"].default_value = 1.0
        nt.links.new(uni.outputs[0], vor.inputs["Vector"])
        # A star where the nearest cell point is very close and that cell's colour is "lucky".
        d = nt.nodes.new("ShaderNodeMath"); d.operation = "LESS_THAN"; d.inputs[1].default_value = 0.06
        nt.links.new(vor.outputs["Distance"], d.inputs[0])
        sepc = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(vor.outputs["Color"], sepc.inputs[0])
        lucky = nt.nodes.new("ShaderNodeMath"); lucky.operation = "GREATER_THAN"; lucky.inputs[1].default_value = 0.7
        nt.links.new(sepc.outputs[0], lucky.inputs[0])
        bright = nt.nodes.new("ShaderNodeMath"); bright.operation = "MULTIPLY"
        nt.links.new(d.outputs[0], bright.inputs[0]); nt.links.new(lucky.outputs[0], bright.inputs[1])
        # Fewer stars near the bottom.
        fade = nt.nodes.new("ShaderNodeMath"); fade.operation = "POWER"; fade.inputs[1].default_value = 1.5
        nt.links.new(sep.outputs[1], fade.inputs[0])
        sb = nt.nodes.new("ShaderNodeMath"); sb.operation = "MULTIPLY"
        nt.links.new(bright.outputs[0], sb.inputs[0]); nt.links.new(fade.outputs[0], sb.inputs[1])
        k = nt.nodes.new("ShaderNodeMath"); k.operation = "MULTIPLY"; k.inputs[1].default_value = stars
        nt.links.new(sb.outputs[0], k.inputs[0])
        mx = nt.nodes.new("ShaderNodeMix")
        mx.data_type = "RGBA"
        mx.blend_type = "ADD"
        mx.inputs["B"].default_value = (3.0, 2.85, 2.7, 1)
        nt.links.new(k.outputs[0], mx.inputs["Factor"])
        nt.links.new(color, mx.inputs["A"])
        color = mx.outputs["Result"]
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(color, em.inputs[0])
    nt.links.new(em.outputs[0], out.inputs[0])
    return m


# ---------- Shapes ----------
def sky(stops, depth=90, **kw):
    hw, hh = half_size(depth)
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, depth, 0), rotation=(math.radians(90), 0, 0))
    p = bpy.context.active_object
    p.scale = (hw * 2.3, hh * 2.3, 1)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    p.data.materials.append(sky_material(stops, unit=1.0 / (hh * 2.3), **kw))
    return p


def ridge(depth, v_top, amp, col, seed, rough=0.6, freq=3.0, jag=0.0, thick=1.5, mat=None, emit=None, strength=0.0):
    """A silhouette band (hills, mountains, rocks) filling the bottom of the frame up to v_top."""
    rnd = random.Random(seed)
    hw, hh = half_size(depth)
    n = 160
    ph = [rnd.random() * 10 for _ in range(4)]
    bm = bmesh.new()
    top, bot = [], []
    for i in range(n + 1):
        u = -1.3 + 2.6 * i / n
        x = u * hw
        h = 0.0
        h += math.sin(u * freq + ph[0]) * 0.55
        h += math.sin(u * freq * 2.3 + ph[1]) * 0.28
        h += math.sin(u * freq * 5.1 + ph[2]) * 0.12
        if jag:
            t = (u * freq * 1.7 + ph[3]) % 2.0
            h += (1.0 - abs(t - 1.0) * 2.0) * jag
        z = (v_top + h * amp) * hh
        top.append(bm.verts.new((x, depth, z)))
        bot.append(bm.verts.new((x, depth, -hh * 1.5)))
    for i in range(n):
        bm.faces.new((bot[i], bot[i + 1], top[i + 1], top[i]))
    # Give it some depth so lights catch the top edge.
    ext = bmesh.ops.extrude_face_region(bm, geom=bm.faces[:])
    vs = [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=vs, vec=(0, thick, 0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if emit is None:
        emit, strength = col, 0.5
    o = mesh_obj("ridge", bm, mat or principled(col, rough, emit=emit, strength=strength))
    bev = o.modifiers.new("b", "BEVEL")
    bev.width = 0.25
    bev.segments = 3
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def ball(pos, r, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=pos, segments=48, ring_count=24)
    o = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    o.data.materials.append(mat)
    return o


def glow(pos, r, col, strength=1.4, size=3.5):
    """A soft round glow: one disc facing the camera whose light fades smoothly from the middle."""
    bpy.ops.mesh.primitive_circle_add(vertices=96, radius=r * size, fill_type="TRIFAN", location=pos, rotation=(math.radians(90), 0, 0))
    o = bpy.context.active_object
    m = bpy.data.materials.new("glow")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    ln = nt.nodes.new("ShaderNodeVectorMath"); ln.operation = "LENGTH"
    nt.links.new(tc.outputs["Object"], ln.inputs[0])
    d = nt.nodes.new("ShaderNodeMath"); d.operation = "DIVIDE"; d.inputs[1].default_value = r * size
    nt.links.new(ln.outputs["Value"], d.inputs[0])
    inv = nt.nodes.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1.0; inv.use_clamp = True
    nt.links.new(d.outputs[0], inv.inputs[1])
    pw = nt.nodes.new("ShaderNodeMath"); pw.operation = "POWER"; pw.inputs[1].default_value = 3.0
    nt.links.new(inv.outputs[0], pw.inputs[0])
    em = nt.nodes.new("ShaderNodeEmission"); em.inputs[0].default_value = hexc(col); em.inputs[1].default_value = strength
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(pw.outputs[0], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs[0])
    o.data.materials.append(m)
    return o


def sun(rot, col, energy, angle=8):
    l = bpy.data.lights.new("sun", "SUN")
    l.color = hexc(col)[:3]
    l.energy = energy
    l.angle = math.radians(angle)
    o = link(bpy.data.objects.new("sun", l))
    o.rotation_euler = [math.radians(a) for a in rot]
    return o


def area(pos, col, energy, size=10):
    l = bpy.data.lights.new("a", "AREA")
    l.color = hexc(col)[:3]
    l.energy = energy
    l.size = size
    o = link(bpy.data.objects.new("a", l))
    o.location = pos
    return o


def bokeh_orbs(cam, rnd, spots, focus=40.0, fstop=0.035):
    """Big glossy orbs in the game's colours, close to the camera and out of focus."""
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = focus
    cam.data.dof.aperture_fstop = fstop
    for (u, v, d, r) in spots:
        col = ORB_COLS[rnd.randrange(5)]
        ball(at(u, v, d), r * 0.55, principled(col, 0.15, coat=1.0, emit=col, strength=0.5))


def strip(name, pts_top, pts_bot, mat):
    bm = bmesh.new()
    t = [bm.verts.new(p) for p in pts_top]
    b = [bm.verts.new(p) for p in pts_bot]
    uv = bm.loops.layers.uv.new()
    n = len(t)
    for i in range(n - 1):
        f = bm.faces.new((b[i], b[i + 1], t[i + 1], t[i]))
        for loop in f.loops:
            v = loop.vert
            idx = (t.index(v) if v in t else b.index(v))
            loop[uv].uv = (idx / (n - 1), 1.0 if v in t else 0.0)
    return mesh_obj(name, bm, mat)


# ---------- The five zones ----------
def dusk(sc, cam):
    rnd = random.Random(1)
    sky([(0.0, "ff9a6b"), (0.16, "c2457a"), (0.34, "6b2a6e"), (0.62, "3b1a6b"), (1.0, "140c38")], stars=1.0)
    ball(at(0.18, -0.47, 85), 6.0, emission("ffc58a", 4.0))          # the setting sun
    glow(at(0.18, -0.47, 87), 6.0, "ff8a5c")
    ridge(70, -0.5, 0.06, "4a1f6e", 2, freq=2.0)
    ridge(52, -0.6, 0.07, "3a175c", 3, freq=2.6)
    ridge(36, -0.72, 0.06, "2a0f48", 4, freq=3.3)
    ridge(22, -0.86, 0.05, "1c0a33", 5, freq=4.0)
    sun((60, 0, -20), "ffb38a", 2.5)
    area(at(0, 1.2, 10), "a37cff", 400, 20)
    bokeh_orbs(cam, rnd, [(-0.95, 0.82, 9, 1.1), (0.92, 0.6, 11, 0.8), (-0.85, -0.82, 8, 0.9), (0.9, -0.9, 10, 1.3), (0.55, 0.95, 13, 0.6)])


def aurora(sc, cam):
    rnd = random.Random(2)
    sky([(0.0, "17555a"), (0.3, "0c3346"), (0.7, "071d33"), (1.0, "051428")], stars=1.4,
        nebula=[("1d6b6a", 0.25)])
    # Aurora curtains: wavy ribbons that glow at the bottom edge and fade upward.
    for k, (col, v0, d, amp) in enumerate([("54f2b4", 0.42, 75, 0.07), ("3fd6ff", 0.56, 82, 0.06), ("b98cff", 0.68, 88, 0.05)]):
        hw, hh = half_size(d)
        top, bot = [], []
        ph = rnd.random() * 6
        for i in range(120):
            u = -1.4 + 2.8 * i / 119
            z = (v0 + math.sin(u * 2.6 + ph) * amp + math.sin(u * 6.3 + ph * 2) * amp * 0.35) * hh
            y = d + math.sin(u * 3.1 + ph) * 6
            bot.append((u * hw, y, z))
            top.append((u * hw, y + 2, z + hh * 0.42))
        strip("aurora", bot, top, fade_emission(col, 1.8 if k == 0 else 1.3, power=2.2, streak=60.0))
    ridge(60, -0.45, 0.16, "c9e3ef", 11, rough=0.35, freq=2.2, jag=0.5)
    ridge(42, -0.6, 0.12, "8fb6c9", 12, rough=0.4, freq=3.0, jag=0.6)
    ridge(28, -0.74, 0.08, "37607a", 13, rough=0.5, freq=3.7, jag=0.4)
    # Pines along the nearest ridge.
    pine = principled("0a2530", 0.7)
    for i in range(26):
        u = -1.1 + 2.2 * i / 25 + rnd.uniform(-0.03, 0.03)
        d = 18
        base = at(u, -0.84 + rnd.uniform(-0.02, 0.03), d)
        hgt = rnd.uniform(1.4, 2.6)
        bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=hgt * 0.32, depth=hgt, location=base + Vector((0, 0, hgt / 2)))
        bpy.context.active_object.data.materials.append(pine)
    ridge(17, -0.9, 0.03, "0c2a36", 14, freq=5.0)
    sun((60, 0, 25), "cfeaff", 2.2)
    area(at(0, 0.9, 30), "54f2b4", 1500, 40)
    bokeh_orbs(cam, rnd, [(-0.9, 0.75, 10, 0.8), (0.95, 0.88, 9, 1.0), (-0.92, -0.9, 9, 1.1), (0.85, -0.8, 12, 0.7)])


def deep_sea(sc, cam):
    rnd = random.Random(3)
    sky([(0.0, "020a18"), (0.35, "052a4a"), (0.75, "0a5a7a"), (1.0, "2a9ac0")], nebula=[("0a4a66", 0.3)])
    # Light shafts from the surface.
    for i in range(7):
        u = rnd.uniform(-0.9, 0.9)
        d = rnd.uniform(45, 70)
        hw, hh = half_size(d)
        x = u * hw
        w0, w1 = rnd.uniform(1.0, 2.5), rnd.uniform(4, 8)
        lean = rnd.uniform(-0.3, 0.3) * hh
        top = [(x - w0 + lean, d, hh * 1.1), (x + w0 + lean, d, hh * 1.1)]
        bot = [(x - w1, d, -hh * 0.4), (x + w1, d, -hh * 0.4)]
        strip("shaft", top, bot, fade_emission("8fe3ff", rnd.uniform(0.6, 1.1), power=1.8))
    ridge(55, -0.62, 0.05, "0b3550", 21, freq=1.6)
    ridge(35, -0.74, 0.05, "08263d", 22, freq=2.2)
    # Kelp: tall waving strands rising from the bottom on both sides.
    kelp = principled("0f5a4a", 0.5, emit="1b8a6a", strength=0.25)
    for side in (-1, 1):
        for j in range(5):
            d = rnd.uniform(16, 30)
            u0 = side * rnd.uniform(0.6, 1.0)
            hw, hh = half_size(d)
            pts_l, pts_r = [], []
            hgt = rnd.uniform(0.55, 0.95)
            for i in range(40):
                t = i / 39
                z = (-1.05 + hgt * t * 1.2) * hh
                x = u0 * hw + math.sin(t * 5 + j) * 0.8 * t
                w = 0.35 * (1 - t) + 0.08
                pts_l.append((x - w, d, z))
                pts_r.append((x + w, d, z))
            strip("kelp", pts_r, pts_l, kelp)
    # Coral: clusters of glossy knobs along the sea floor.
    for i in range(16):
        u = rnd.uniform(-1.1, 1.1)
        d = rnd.uniform(14, 24)
        col = rnd.choice(["ff6f91", "ffb36b", "c98bff", "5fe0c0"])
        m = principled(col, 0.3, coat=0.5, emit=col, strength=0.4)
        for k in range(rnd.randint(3, 6)):
            ball(at(u, -0.92, d) + Vector((rnd.uniform(-0.8, 0.8), 0, rnd.uniform(0, 1.4))), rnd.uniform(0.25, 0.6), m)
    ridge(14, -0.95, 0.02, "05182a", 23, freq=4.0)
    # Bubbles.
    bub = glass("dff6ff", 0.0)
    for i in range(40):
        u, v = rnd.uniform(-1, 1), rnd.uniform(-0.9, 1)
        if abs(u) < 0.6 and -0.45 < v < 0.55:
            continue
        ball(at(u, v, rnd.uniform(10, 30)), rnd.uniform(0.08, 0.3), bub)
    sun((20, 0, 10), "9fe8ff", 3.0, angle=20)
    area(at(0, 1.3, 25), "6fd8ff", 3000, 40)
    bokeh_orbs(cam, rnd, [(-0.9, 0.85, 9, 0.9), (0.93, 0.66, 11, 0.7), (0.85, -0.88, 9, 1.0)])


def ember(sc, cam):
    rnd = random.Random(4)
    sky([(0.0, "ff7a2e"), (0.14, "a8331c"), (0.36, "5a1620"), (0.7, "2a0a14"), (1.0, "17060d")], stars=0.5,
        nebula=[("7a2e1a", 0.35)])
    glow(at(-0.25, -0.5, 88), 8.0, "ff6a2a")          # glow of a far volcano
    lava = bpy.data.materials.new("lava")
    lava.use_nodes = True
    nt = lava.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = hexc("1a0b0c")
    b.inputs["Roughness"].default_value = 0.75
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = 0.9
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = hexc("ffb03b")
    ramp.color_ramp.elements[1].position = 0.05
    ramp.color_ramp.elements[1].color = (0, 0, 0, 1)
    nt.links.new(vor.outputs["Distance"], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 6.0
    ridge(66, -0.48, 0.2, "2a1012", 31, freq=1.5, jag=0.9)
    ridge(46, -0.62, 0.1, "22100f", 32, freq=2.4, jag=0.5, mat=lava)
    ridge(30, -0.76, 0.07, "160909", 33, freq=3.4, jag=0.4, mat=lava)
    ridge(18, -0.9, 0.04, "0d0505", 34, freq=4.5, mat=lava)
    # Embers drifting up.
    for i in range(70):
        u, v = rnd.uniform(-1, 1), rnd.uniform(-0.8, 1)
        if abs(u) < 0.55 and -0.4 < v < 0.5:
            continue
        col = rnd.choice(["ffb03b", "ff7a2e", "ffd36b"])
        ball(at(u, v, rnd.uniform(12, 50)), rnd.uniform(0.05, 0.16), emission(col, rnd.uniform(8, 20)))
    sun((60, 0, 20), "ff9a5a", 2.0)
    area(at(0, -1.1, 20), "ff6a2a", 4000, 40)
    bokeh_orbs(cam, rnd, [(-0.92, 0.8, 9, 1.0), (0.9, 0.9, 10, 0.8), (0.9, -0.82, 9, 1.1)])


def cosmos(sc, cam):
    rnd = random.Random(5)
    sky([(0.0, "361557"), (0.4, "170d38"), (1.0, "04030c")], stars=2.2, star_scale=320,
        nebula=[("d07bff", 0.22), ("4f6bff", 0.16), ("ff5fa8", 0.1)])
    # A ringed planet high on the right.
    pc = at(0.62, 0.72, 60)
    pm = bpy.data.materials.new("planet")
    pm.use_nodes = True
    nt = pm.node_tree
    b = nt.nodes["Principled BSDF"]
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "Z"
    wave.inputs["Scale"].default_value = 1.4
    wave.inputs["Distortion"].default_value = 6.0
    wave.inputs["Detail"].default_value = 4
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = hexc("ffb38a")
    ramp.color_ramp.elements[1].color = hexc("b86bff")
    nt.links.new(wave.outputs["Fac"], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.6
    p = ball(pc, 4.6, pm)
    p.rotation_euler = (0.4, 0.3, 0.2)
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, segments=128, radius=8.6, cap_ends=False)
    outer = list(bm.verts)
    bmesh.ops.create_circle(bm, segments=128, radius=5.8, cap_ends=False)
    inner = [v for v in bm.verts if v not in outer]
    for i in range(128):
        bm.faces.new((outer[i], outer[(i + 1) % 128], inner[(i + 1) % 128], inner[i]))
    ring = mesh_obj("ring", bm, ring_material("ffd6b0", 5.8, 8.6))
    ring.location = pc
    ring.rotation_euler = (math.radians(72), math.radians(-18), 0)
    ball(at(-0.7, 0.86, 70), 2.2, principled("8fa0c8", 0.8))              # a small moon
    # A huge planet's curve along the bottom, with a glowing atmosphere rim.
    big = at(0.0, -1.0, 70) + Vector((0, 0, -95))
    ball(big, 110, rim_material("1e1340", "b07bff"))
    sun((25, 0, -60), "fff0e0", 3.5)
    bokeh_orbs(cam, rnd, [(-0.92, 0.65, 9, 0.9), (0.9, -0.75, 10, 1.1), (-0.88, -0.9, 11, 0.7)])


ZONES = {"dusk": dusk, "aurora": aurora, "deep_sea": deep_sea, "ember": ember, "cosmos": cosmos}


def bloom(path):
    """A soft glow around the brightest parts, like a camera lens."""
    im = np.asarray(Image.open(path).convert("RGB")).astype(np.float32) / 255.0
    lum = im.max(axis=2, keepdims=True)
    bright = np.clip((lum - 0.6) / 0.4, 0, 1) * im
    b = Image.fromarray((bright * 255).astype(np.uint8))
    glow = np.zeros_like(im)
    for r, w in ((8, 0.5), (24, 0.45), (60, 0.35)):
        glow += np.asarray(b.filter(ImageFilter.GaussianBlur(r))).astype(np.float32) / 255.0 * w
    out = 1.0 - (1.0 - im) * (1.0 - np.clip(glow, 0, 1))      # screen blend
    return Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8))


def main():
    names = [a for a in sys.argv[1:] if a in ZONES] or list(ZONES)
    os.makedirs(OUT_DIR, exist_ok=True)
    for name in names:
        sc, cam = reset()
        ZONES[name](sc, cam)
        raw = os.path.join(OUT_DIR, "_raw_%s.png" % name)
        sc.render.filepath = raw
        bpy.ops.render.render(write_still=True)
        bloom(raw).save(os.path.join(OUT_DIR, name + ".jpg"), quality=88, optimize=True, progressive=True)
        os.remove(raw)
        print("wrote", name)


main()
