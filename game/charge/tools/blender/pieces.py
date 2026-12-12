"""Models every 3D piece of Charge in Blender and exports them to one glTF file.

Run from game/charge (Blender 5.1 as a Python module: pip install bpy==5.1.2 shapely):
    python3 tools/blender/pieces.py models/pieces.glb

One cell of the board is 1 unit. Blender is Z-up; the glTF exporter turns that into
Godot's Y-up, so "+Z here" is "up off the board" in the game. Materials are set in
Godot (scripts/game/look3d.gd); this file only makes shapes, plus baked ambient
occlusion in the vertex colours of the stones, tiles and smog.
"""
import math
import random
import sys

import bpy  # must come before bmesh
import bmesh
from mathutils import Matrix, Vector
from shapely.geometry import Point, Polygon

OUT = sys.argv[-1] if sys.argv[-1].endswith(".glb") else "models/pieces.glb"
ORB_R = 0.4


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def mesh_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(bpy.data.objects.new(name, me))


def smooth(obj, angle=None):
    for p in obj.data.polygons:
        p.use_smooth = True
    if angle is not None:
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.shade_auto_smooth(angle=math.radians(angle))
        obj.select_set(False)


def apply_mods(obj):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    for m in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    obj.select_set(False)


def uv_sphere(name, r, seg=48, rings=32):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    o = mesh_obj(name, bm)
    smooth(o)
    return o


def ico(name, r, sub):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    o = mesh_obj(name, bm)
    smooth(o)
    return o


# ---------- 2D outlines for the five symbols (unit-ish size, y up) ----------
def round_poly(pts, r):
    p = Polygon(pts)
    p = p.buffer(-r, join_style=1).buffer(r, join_style=1, quad_segs=4)
    return list(p.simplify(0.004).exterior.coords)[:-1]


def outline(kind):
    pts = []
    if kind == 1:  # heart
        for i in range(64):
            t = i / 64 * math.tau
            x = 16 * math.sin(t) ** 3
            y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
            pts.append((x / 17, y / 17 + 0.08))
        return round_poly(pts, 0.04)
    if kind == 2:  # triangle
        for i in range(3):
            a = math.pi / 2 + i * math.tau / 3
            pts.append((math.cos(a) * 0.95, math.sin(a) * 0.95 - 0.12))
        return round_poly(pts, 0.16)
    if kind == 3:  # leaf: a pointed lens, leaning
        lens = Point(-0.55, 0).buffer(1.0, quad_segs=16).intersection(Point(0.55, 0).buffer(1.0, quad_segs=16))
        c, sn = math.cos(-0.55), math.sin(-0.55)
        return [(1.15 * (x * c - y * sn), 1.15 * (x * sn + y * c)) for x, y in list(lens.exterior.coords)[:-1]]
    if kind == 4:  # drop
        for i in range(72):
            t = i / 72 * math.tau
            x = math.sin(t) * abs(math.sin(t / 2)) ** 1.1 * 0.78
            y = math.cos(t) * 0.92 + 0.05
            pts.append((x, y))
        return round_poly(pts, 0.05)
    # star
    for i in range(10):
        a = math.pi / 2 + i * math.pi / 5
        r = 1.0 if i % 2 == 0 else 0.46
        pts.append((math.cos(a) * r, math.sin(a) * r - 0.04))
    return round_poly(pts, 0.07)


def prism_from(name, pts, z0, z1, scale=1.0):
    bm = bmesh.new()
    vs = [bm.verts.new((x * scale, y * scale, z0)) for x, y in pts]
    f = bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=[f])
    if f.normal.z > 0:
        f.normal_flip()
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    top = [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=top, vec=(0, 0, z1 - z0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return mesh_obj(name, bm)


def boolean(obj, cutter, op):
    m = obj.modifiers.new("b", "BOOLEAN")
    m.operation = op
    m.object = cutter
    m.solver = "EXACT"
    apply_mods(obj)


def delete(obj):
    bpy.data.objects.remove(obj, do_unlink=True)


# ---------- Bake ambient occlusion into vertex colours ----------
def bake_ao(objs, samples=64, floor=True):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = samples
    sc.cycles.device = "CPU"
    ground = None
    if floor:
        bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, 0))
        ground = bpy.context.active_object
    for o in objs:
        if not o.data.color_attributes.get("AO"):
            o.data.color_attributes.new("AO", "FLOAT_COLOR", "POINT")
        o.data.color_attributes.active_color = o.data.color_attributes["AO"]
        mat = bpy.data.materials.new(o.name + "_bake")
        o.data.materials.clear()
        o.data.materials.append(mat)
    for o in objs:
        for other in sc.objects:
            other.hide_render = other is not o and other is not ground
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    for o in sc.objects:
        o.hide_render = False
    for o in objs:
        o.data.materials.clear()
    if ground:
        delete(ground)


# ---------- The pieces ----------
def make_orb():
    # Centred on its own middle; the game lifts it to sit on the board.
    return uv_sphere("orb", ORB_R, 48, 28)


def make_glyphs():
    # Each symbol is a flat outline, finely triangulated, then wrapped exactly onto the orb's
    # surface (raised a little) and given thickness, so its edge stays crisp from every angle.
    out = []
    for k in range(1, 6):
        size = {1: 0.14, 2: 0.18, 3: 0.155, 4: 0.15, 5: 0.18}[k]
        pts = [(x * size, y * size) for x, y in outline(k)]
        bm = bmesh.new()
        f = bm.faces.new([bm.verts.new((x, y, 0)) for x, y in pts])
        bmesh.ops.triangulate(bm, faces=[f], quad_method="BEAUTY", ngon_method="BEAUTY")
        # One subdivision keeps the inside close enough to the curved surface; more only costs triangles.
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
        bmesh.ops.beautify_fill(bm, faces=bm.faces[:], edges=bm.edges[:])
        top = ORB_R + 0.016
        for v in bm.verts:
            x, y = v.co.x, v.co.y
            v.co.z = math.sqrt(max(0.0, top * top - x * x - y * y))
        g = mesh_obj("glyph%d" % k, bm)
        sol = g.modifiers.new("thick", "SOLIDIFY")
        sol.thickness = 0.03
        sol.offset = -1.0
        sol.use_even_offset = True
        apply_mods(g)
        smooth(g, 45)
        out.append(g)
    return out


def make_pip():
    o = uv_sphere("pip", 0.052, 12, 8)
    return o


def rounded_box(name, sx, sy, sz, bevel, segs=4):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    o = mesh_obj(name, bm)
    m = o.modifiers.new("bev", "BEVEL")
    m.width = bevel
    m.segments = segs
    m.limit_method = "NONE"
    apply_mods(o)
    smooth(o, 35)
    return o


def make_ice():
    a = rounded_box("ice", 0.9, 0.9, 0.86, 0.13, 5)
    a.location.z = 0.43
    b = rounded_box("ice2", 0.98, 0.98, 0.94, 0.15, 5)
    b.location.z = 0.47
    # Double ice gets frost crystals on top.
    rnd = random.Random(7)
    parts = [b]
    for i in range(7):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=5, radius1=0.07, radius2=0.0, depth=0.26 + rnd.random() * 0.18)
        c = mesh_obj("shard", bm)
        ang = rnd.random() * math.tau
        rad = 0.15 + rnd.random() * 0.25
        c.location = (math.cos(ang) * rad, math.sin(ang) * rad, 0.94 + 0.05)
        c.rotation_euler = (rnd.uniform(-0.6, 0.6), rnd.uniform(-0.6, 0.6), rnd.random() * 3)
        parts.append(c)
    join(parts)
    smooth(b, 30)
    return a, b


def join(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    return objs[0]


def make_stone(name, seed, rough=1.0):
    o = ico(name, 0.4, 5)
    tex = bpy.data.textures.new(name + "_n", "VORONOI")
    tex.noise_scale = 0.32
    tex.distance_metric = "DISTANCE"
    d = o.modifiers.new("disp", "DISPLACE")
    d.texture = tex
    d.strength = 0.07 * rough
    d.texture_coords = "LOCAL"
    o.modifiers.new("dec", "DECIMATE").ratio = 0.5
    tex2 = bpy.data.textures.new(name + "_c", "CLOUDS")
    tex2.noise_scale = 0.16
    d2 = o.modifiers.new("disp2", "DISPLACE")
    d2.texture = tex2
    d2.strength = 0.05
    d2.texture_coords = "LOCAL"
    o.location = (seed * 3.1, seed * 1.7, 0)  # different noise per stone
    apply_mods(o)
    o.location = (0, 0, 0)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    # Flatten the bottom, squash a little, sit it on the board.
    for v in bm.verts:
        v.co.z *= 0.78
        v.co.x *= 1.04
        if v.co.z < -0.18:
            v.co.z = -0.18 + (v.co.z + 0.18) * 0.15
    zmin = min(v.co.z for v in bm.verts)
    for v in bm.verts:
        v.co.z -= zmin
    bm.to_mesh(o.data)
    bm.free()
    smooth(o, 50)
    return o


def make_spark():
    # An eight-faceted golden star gem, pointing four ways like the old 2D spark.
    bm = bmesh.new()
    ring = []
    for i in range(8):
        a = i * math.pi / 4
        r = 0.4 if i % 2 == 0 else 0.15
        ring.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, 0)))
    top = bm.verts.new((0, 0, 0.16))
    bot = bm.verts.new((0, 0, -0.16))
    for i in range(8):
        a, b = ring[i], ring[(i + 1) % 8]
        bm.faces.new((a, b, top))
        bm.faces.new((b, a, bot))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    o = mesh_obj("spark", bm)
    # Stand it up facing the camera's side; the game spins it about its upright axis.
    o.rotation_euler = (math.radians(90), 0, 0)
    o.location.z = 0.42
    return o


def make_smog():
    mb = bpy.data.metaballs.new("smog_mb")
    mb.resolution = 0.035
    mb.render_resolution = 0.035
    rnd = random.Random(3)
    blobs = [(0, 0, 0.3, 0.36), (0.2, 0.08, 0.32, 0.26), (-0.22, 0.05, 0.3, 0.25), (0.05, -0.2, 0.28, 0.25), (0.02, 0.12, 0.5, 0.24), (-0.12, -0.12, 0.45, 0.2), (0.16, -0.06, 0.48, 0.2)]
    for x, y, z, r in blobs:
        e = mb.elements.new()
        e.co = (x, y, z)
        e.radius = r
    ob = link(bpy.data.objects.new("smog_meta", mb))
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    o = link(bpy.data.objects.new("smog", me))
    delete(ob)
    smooth(o)
    zmin = min(v.co.z for v in o.data.vertices)
    for v in o.data.vertices:
        v.co.z -= zmin
    return o


def make_prism():
    # A brilliant-cut gem: crown, table and pavilion, with hard facets.
    bm = bmesh.new()
    n = 10
    girdle = [bm.verts.new((math.cos(i * math.tau / n) * 0.36, math.sin(i * math.tau / n) * 0.36, 0.0)) for i in range(n)]
    table = [bm.verts.new((math.cos((i + 0.5) * math.tau / n) * 0.2, math.sin((i + 0.5) * math.tau / n) * 0.2, 0.17)) for i in range(n)]
    tip = bm.verts.new((0, 0, -0.32))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((girdle[i], girdle[j], table[i]))
        bm.faces.new((table[i], girdle[j], table[j]))
        bm.faces.new((girdle[j], girdle[i], tip))
    bm.faces.new(table)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    o = mesh_obj("prism", bm)
    o.location.z = 0.42
    return o


def make_nova_ring():
    bpy.ops.mesh.primitive_torus_add(major_radius=0.5, minor_radius=0.022, major_segments=72, minor_segments=10)
    t = bpy.context.active_object
    t.name = "nova_ring"
    parts = [t]
    for i in range(4):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.05, radius2=0.0, depth=0.22)
        c = mesh_obj("spike", bm)
        a = i * math.pi / 2
        c.location = (math.cos(a) * 0.6, math.sin(a) * 0.6, 0)
        c.rotation_euler = (0, math.radians(90), a)
        parts.append(c)
    join(parts)
    smooth(t, 30)
    return t


def make_tile():
    t = rounded_box("tile", 0.94, 0.94, 0.12, 0.05, 4)
    t.location.z = -0.06
    return t


def make_slab():
    # The body of the board under each cell: square sides so neighbours join seamlessly.
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(1.0, 1.0, 0.5), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(0, 0, -0.37), verts=bm.verts)
    return mesh_obj("slab", bm)


# ---------- The board's frame: modular pieces the game lays around any board shape ----------
def frame_profile():
    # (u, z): u is the distance outward from the board edge, z the height (tiles' top is 0).
    pts = [(0.0, -0.58), (0.0, 0.02)]
    for i in range(13):
        a = math.pi * i / 12
        pts.append((0.15 - math.cos(a) * 0.15, 0.04 + math.sin(a) * 0.075))
    pts += [(0.31, -0.02), (0.33, -0.1), (0.33, -0.5), (0.3, -0.58)]
    return pts


def sweep(name, rings, closed_profile=True):
    """rings: list of lists of 3D points (same count). Joins neighbouring rings with quads."""
    bm = bmesh.new()
    vr = [[bm.verts.new(p) for p in r] for r in rings]
    n = len(rings[0])
    for a, b in zip(vr, vr[1:]):
        for i in range(n if closed_profile else n - 1):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    o = mesh_obj(name, bm)
    smooth(o, 40)
    return o


def make_frame():
    prof = frame_profile()
    # Straight rail, one cell long, running along X; outward is +Y here (the far side in the game).
    edge = sweep("frame_edge", [[(x, u, z) for u, z in prof] for x in (-0.5, 0.5)])
    # Outside corner: the rail bends 90 degrees round the corner point, from outward +X to outward +Y.
    rings = []
    for i in range(13):
        a = math.radians(90) * i / 12
        rings.append([(math.cos(a) * u, math.sin(a) * u, z) for u, z in prof])
    corner = sweep("frame_corner", rings)
    return [edge, corner]


def make_halo():
    # A flat disc the game draws additively for glows (UVs centred, so a radial fade works).
    bpy.ops.mesh.primitive_plane_add(size=1.0)
    p = bpy.context.active_object
    p.name = "halo"
    return p


def main():
    reset()
    objs = [make_orb(), *make_glyphs(), make_pip()]
    objs += list(make_ice())
    frame = make_frame()
    stones = [make_stone("stone_a", 1), make_stone("stone_b", 2), make_stone("stone_c", 3, 1.3)]
    smog = make_smog()
    tile = make_tile()
    for o in stones + [smog, tile]:
        o.location.x = 0
    bake_ao(stones + [smog])
    bake_ao([tile], floor=False)
    bake_ao(frame, floor=False)
    objs += stones + frame + [smog, tile, make_spark(), make_prism(), make_nova_ring(), make_slab(), make_halo()]
    # Spread them out so nothing overlaps in the file (the game reads each mesh by name).
    for i, o in enumerate(bpy.context.scene.objects):
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        o.select_set(False)
    for i, o in enumerate(sorted(bpy.context.scene.objects, key=lambda o: o.name)):
        o.location.x += (i % 6) * 2.0
        o.location.y += (i // 6) * 2.0
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_apply=True, export_materials="NONE",
                              export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_yup=True)
    print("wrote", OUT, sorted(o.name for o in bpy.context.scene.objects))


main()
