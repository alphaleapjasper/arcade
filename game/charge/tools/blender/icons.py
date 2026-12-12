"""Renders Charge's icons in Blender (Cycles): the goal pictures (each piece, seen like on the board)
and the shiny UI icons (stars, boosters, chest, gift). Transparent PNGs in art/icons/.

Run from game/charge after tools/blender/pieces.py (it reuses models/pieces.glb):
    python3 tools/blender/icons.py [name ...]
"""
import math
import os
import sys

import bpy  # must come before bmesh
import bmesh
from mathutils import Vector

OUT = "art/icons"
SIZE = 192
PITCH = 56.0
SAMPLES = int(os.environ.get("SAMPLES", "64"))

PIECES = {1: ("ffc2cf", "ff4d6d", "a3122f"), 2: ("ffe0a8", "ffa51f", "b55a00"), 3: ("c4f7d4", "36d26f", "11803c"),
          4: ("bfe4ff", "2ea6ff", "0a5ea8"), 5: ("e2d0ff", "a368ff", "5b23b5")}


def hexc(h, a=1.0):
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return (*[c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb], a)


def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.render.resolution_x = SIZE
    sc.render.resolution_y = SIZE
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.view_settings.view_transform = "Standard"
    w = bpy.data.worlds.new("w")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = hexc("8f80c8")
    w.node_tree.nodes["Background"].inputs[1].default_value = 0.8
    sc.world = w
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = "ORTHO"
    for rot, col, e in (((40, 0, -30), "fff1e0", 3.2), ((-35, 0, 160), "ffd6ef", 2.0)):
        l = bpy.data.objects.new("l", bpy.data.lights.new("l", "SUN"))
        l.data.color = hexc(col)[:3]
        l.data.energy = e
        l.data.angle = math.radians(12)
        l.rotation_euler = [math.radians(a) for a in rot]
        sc.collection.objects.link(l)
    return sc, cam


def aim(cam, target, scale, pitch=PITCH):
    """Look at target from the game's camera angle (or straight on with pitch 0)."""
    p = math.radians(pitch)
    d = Vector((0, -math.cos(p), math.sin(p)))
    cam.location = Vector(target) + d * 20
    cam.rotation_euler = (math.radians(90) - p, 0, 0)
    cam.data.ortho_scale = scale


def mat(col, rough=0.3, metal=0.0, coat=0.0, emit=None, strength=0.0, alpha=1.0, transmission=0.0):
    m = bpy.data.materials.new("m")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = hexc(col)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Alpha"].default_value = alpha
    b.inputs["Transmission Weight"].default_value = transmission
    if emit:
        b.inputs["Emission Color"].default_value = hexc(emit)
        b.inputs["Emission Strength"].default_value = strength
    return m


def rainbow(rough=0.05, strength=0.8):
    m = bpy.data.materials.new("rb")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    dp = nt.nodes.new("ShaderNodeVectorMath"); dp.operation = "DOT_PRODUCT"
    dp.inputs[1].default_value = (0.7, 0.4, 0.6)
    nt.links.new(geo.outputs["Normal"], dp.inputs[0])
    hue = nt.nodes.new("ShaderNodeMath"); hue.operation = "FRACT"
    mul = nt.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = 1.3
    nt.links.new(dp.outputs["Value"], mul.inputs[0]); nt.links.new(mul.outputs[0], hue.inputs[0])
    hsv = nt.nodes.new("ShaderNodeCombineColor"); hsv.mode = "HSV"
    hsv.inputs[1].default_value = 0.75; hsv.inputs[2].default_value = 1.0
    nt.links.new(hue.outputs[0], hsv.inputs[0])
    nt.links.new(hsv.outputs[0], b.inputs["Base Color"])
    nt.links.new(hsv.outputs[0], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = strength
    b.inputs["Roughness"].default_value = rough
    return m


def clear():
    for o in list(bpy.context.scene.objects):
        if o.type in ("MESH", "EMPTY"):
            bpy.data.objects.remove(o, do_unlink=True)


def load_meshes():
    bpy.ops.import_scene.gltf(filepath="models/pieces.glb")
    meshes = {}
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH":
            meshes[o.name] = o.data
            bpy.data.objects.remove(o, do_unlink=True)
    return meshes


def place(meshes, name, m, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
    o = bpy.data.objects.new(name, meshes[name].copy())
    o.data.materials.clear()
    o.data.materials.append(m)
    o.location = loc
    o.rotation_euler = rot
    o.scale = (scale, scale, scale)
    bpy.context.scene.collection.objects.link(o)
    for p in o.data.polygons:
        p.use_smooth = name not in ("prism", "spark")
    return o


def ao_mat(col, rough):
    """A material that darkens by the ambient occlusion baked into the mesh's colours."""
    m = mat(col, rough)
    nt = m.node_tree
    vc = nt.nodes.new("ShaderNodeVertexColor")
    mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"
    mx.inputs["Factor"].default_value = 1.0
    mx.inputs["A"].default_value = hexc(col)
    nt.links.new(vc.outputs["Color"], mx.inputs["B"])
    nt.links.new(mx.outputs["Result"], nt.nodes["Principled BSDF"].inputs["Base Color"])
    return m


def orb(meshes, col, ice=0):
    hi, base, lo = PIECES[col]
    place(meshes, "orb", mat(base, 0.15, coat=1.0, emit=base, strength=0.25), (0, 0, 0.4))
    tilt = math.radians(90 - PITCH) * 0.9
    place(meshes, "glyph%d" % col, mat("fff6ea", 0.25, emit="fff2dc", strength=0.3), (0, 0, 0.4), (tilt - 0.12, 0, 0))
    if ice:
        place(meshes, "ice2" if ice > 1 else "ice", mat("c8ecff", 0.05, transmission=1.0, alpha=0.9, emit="9fdcff", strength=0.15))


# ---------- UI shapes ----------
def star_shape(r=0.5, inner=0.48, depth=0.16):
    bm = bmesh.new()
    ring = []
    for i in range(10):
        a = math.pi / 2 + i * math.pi / 5
        rr = r if i % 2 == 0 else r * inner
        ring.append(bm.verts.new((math.cos(a) * rr, 0, math.sin(a) * rr)))
    front = bm.verts.new((0, -depth, 0))
    back = bm.verts.new((0, depth * 0.6, 0))
    for i in range(10):
        a, b = ring[i], ring[(i + 1) % 10]
        bm.faces.new((a, b, front))
        bm.faces.new((b, a, back))
    me = bpy.data.meshes.new("star")
    bm.to_mesh(me)
    o = bpy.data.objects.new("star", me)
    bpy.context.scene.collection.objects.link(o)
    return o


def box(size, loc, m, bevel=0.04, segs=3):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    b = o.modifiers.new("b", "BEVEL")
    b.width = bevel
    b.segments = segs
    bpy.ops.object.shade_smooth()
    o.data.materials.append(m)
    return o


def cyl(r, depth, loc, rot, m, verts=32):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, location=loc, rotation=rot, vertices=verts)
    o = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    b = o.modifiers.new("b", "BEVEL")
    b.width = min(r, depth) * 0.25
    b.segments = 3
    o.data.materials.append(m)
    return o


def bolt():
    pts = [(0.1, 0.55), (-0.32, 0.05), (-0.04, 0.05), (-0.14, -0.55), (0.32, -0.1), (0.04, -0.1)]
    bm = bmesh.new()
    f = bm.faces.new([bm.verts.new((x, 0, z)) for x, z in pts])
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, verts=[e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)], vec=(0, 0.14, 0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new("bolt")
    bm.to_mesh(me)
    o = bpy.data.objects.new("bolt", me)
    bpy.context.scene.collection.objects.link(o)
    b = o.modifiers.new("b", "BEVEL")
    b.width = 0.03
    b.segments = 3
    o.location.y = -0.07
    return o


def tilt_group(deg, yaw=0.0):
    """Lean everything in the scene about the middle, in the picture's plane (and turn it by yaw)."""
    e = bpy.data.objects.new("pivot", None)
    bpy.context.scene.collection.objects.link(e)
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            o.parent = e
    e.rotation_euler = (0, math.radians(deg), math.radians(yaw))


def ui_icon(name):
    if name == "star":
        s = star_shape()
        s.data.materials.append(mat("ffcf4d", 0.22, metal=0.85, emit="ffb52e", strength=0.25))
        return 1.15
    if name == "hammer":
        wood = mat("c98a4b", 0.55, coat=0.3)
        gold = mat("ffcf4d", 0.2, metal=0.9)
        cyl(0.07, 0.95, (0, 0, -0.12), (0, 0, 0), wood)
        box((0.62, 0.28, 0.3), (0, 0, 0.38), gold, 0.06)
        cyl(0.17, 0.06, (0.33, 0, 0.38), (0, math.radians(90), 0), gold)
        cyl(0.17, 0.06, (-0.33, 0, 0.38), (0, math.radians(90), 0), gold)
        tilt_group(-35)
        return 1.25
    if name == "surge":
        b = bolt()
        b.data.materials.append(mat("7fe7ff", 0.15, emit="4fd8ff", strength=1.6, coat=1.0))
        return 1.25
    if name == "prism":
        o = place(MESHES, "prism", rainbow(), (0, 0, -0.42), scale=1.5)
        o.rotation_euler = (math.radians(0), 0, math.radians(18))
        return 1.25
    if name == "chest":
        wood = mat("b8743a", 0.55, coat=0.4)
        gold = mat("ffcf4d", 0.2, metal=0.9)
        box((1.0, 0.62, 0.48), (0, 0, -0.18), wood, 0.05)
        bpy.ops.mesh.primitive_cylinder_add(radius=0.31, depth=1.0, location=(0, 0, 0.06), rotation=(0, math.radians(90), 0), vertices=48)
        lid = bpy.context.active_object
        bpy.ops.object.shade_smooth()
        lid.scale = (1, 1.0, 0.7)
        lid.data.materials.append(wood)
        for x in (-0.38, 0.38):
            box((0.09, 0.66, 0.52), (x, 0, -0.17), gold, 0.03)
            bpy.ops.mesh.primitive_torus_add(major_radius=0.31, minor_radius=0.045, location=(x, 0, 0.06), rotation=(0, math.radians(90), 0))
            t = bpy.context.active_object
            t.scale = (1, 1, 0.7)
            bpy.ops.object.shade_smooth()
            t.data.materials.append(gold)
        box((0.18, 0.08, 0.2), (0, -0.33, 0.0), gold, 0.03)
        tilt_group(0, 28)
        return 1.35
    if name == "gift":
        red = mat("ff4d6d", 0.3, coat=0.8)
        gold = mat("ffcf4d", 0.25, metal=0.7)
        box((0.8, 0.8, 0.6), (0, 0, -0.2), red, 0.04)
        box((0.88, 0.88, 0.18), (0, 0, 0.16), red, 0.04)
        box((0.16, 0.9, 0.82), (0, 0, -0.08), gold, 0.02)
        box((0.9, 0.16, 0.82), (0, 0, -0.08), gold, 0.02)
        for sgn in (-1, 1):
            bpy.ops.mesh.primitive_torus_add(major_radius=0.14, minor_radius=0.045, location=(sgn * 0.13, 0, 0.36), rotation=(math.radians(90), sgn * 0.5, 0))
            t = bpy.context.active_object
            bpy.ops.object.shade_smooth()
            t.data.materials.append(gold)
        tilt_group(0, 30)
        return 1.4
    if name.startswith("node_"):
        # Level buttons on the map: a chunky glossy puck, gold when won, purple when open, dark when locked.
        face, rim = {"node_done": ("ffc53d", "b55a00"), "node_open": ("7a55e6", "2c1678"), "node_locked": ("3a2f63", "1c1538")}[name]
        cyl(0.5, 0.3, (0, 0, -0.08), (math.radians(90), 0, 0), mat(rim, 0.35, coat=0.6), 64)
        top = cyl(0.46, 0.22, (0, -0.06, -0.02), (math.radians(90), 0, 0), mat(face, 0.2, coat=1.0, metal=0.3 if name == "node_done" else 0.0), 64)
        top.modifiers["b"].width = 0.09
        top.modifiers["b"].segments = 6
        return 1.08
    raise KeyError(name)


def goal_icon(key):
    stone = {"stone": 0.0, "stone3": 1.0}
    if key in stone:
        thick = stone[key]
        m = ao_mat("a9a3bd" if not thick else "4a4363", 0.7)
        if thick:
            nt = m.node_tree
            b = nt.nodes["Principled BSDF"]
            vor = nt.nodes.new("ShaderNodeTexVoronoi"); vor.feature = "DISTANCE_TO_EDGE"; vor.inputs["Scale"].default_value = 4.0
            rr = nt.nodes.new("ShaderNodeValToRGB")
            rr.color_ramp.elements[0].color = hexc("ffb83b"); rr.color_ramp.elements[1].position = 0.03; rr.color_ramp.elements[1].color = (0, 0, 0, 1)
            nt.links.new(vor.outputs["Distance"], rr.inputs[0]); nt.links.new(rr.outputs[0], b.inputs["Emission Color"])
            b.inputs["Emission Strength"].default_value = 3.0
        place(MESHES, "stone_a", m, scale=1.08 if thick else 1.0)
        return
    if key == "spark":
        o = place(MESHES, "spark", mat("ffb52e", 0.12, metal=0.7, emit="ff9a1a", strength=0.6), scale=1.2)
        o.location.z -= 0.05
        o.rotation_euler = (0, 0, math.radians(8))
        return
    if key == "smog":
        m = ao_mat("8a62b0", 0.9)
        m.node_tree.nodes["Principled BSDF"].inputs["Emission Color"].default_value = hexc("6a3c90")
        m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 0.3
        place(MESHES, "smog", m, scale=1.15)
        return
    if key in ("ice", "ice2"):
        orb(MESHES, 4, 1 if key == "ice" else 2)
        return
    orb(MESHES, 2 if key == "holes" else int(key))


ALL_UI = ["star", "hammer", "surge", "prism", "chest", "gift", "node_done", "node_open", "node_locked"]
ALL_GOALS = ["1", "2", "3", "4", "5", "stone", "stone3", "ice", "ice2", "spark", "smog", "holes"]


def main():
    global MESHES
    want = sys.argv[1:]
    os.makedirs(OUT, exist_ok=True)
    sc, cam = setup()
    MESHES = load_meshes()
    for name in ALL_UI:
        if want and name not in want:
            continue
        clear()
        scale = ui_icon(name)
        aim(cam, (0, 0, 0), scale, pitch=10)
        sc.render.filepath = os.path.join(OUT, name + ".png")
        bpy.ops.render.render(write_still=True)
    for key in ALL_GOALS:
        if want and key not in want:
            continue
        clear()
        goal_icon(key)
        if key == "spark":
            aim(cam, (0, 0, 0.42), 1.12, pitch=12)
        else:
            aim(cam, (0, 0, 0.47 if key.startswith("ice") else 0.42), 1.4 if key.startswith("ice") else 1.12)
        sc.render.filepath = os.path.join(OUT, "piece_%s.png" % key)
        bpy.ops.render.render(write_still=True)
    print("icons done")


MESHES = {}
main()
