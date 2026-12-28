"""The Arcade's hall: a concrete gallery with an exhibit for each game, life size, in metres.
x is to the right, y away from the door, z up. Builds .raw/museum/hall.blend, which museum_shoot.py photographs.
Run: blender -b --factory-startup -P tools/forge/visitors.py ; blender -b --factory-startup -P tools/forge/museum.py"""
from __future__ import annotations

import math
import os
import random
import sys
from collections.abc import Callable, Sequence

import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402
from lib import TAU  # noqa: E402

RAW, REALM = lib.RAW, os.path.join(lib.RAW, '..', '..', '..', 'public', 'realm')
OUT = os.path.join(RAW, 'museum')
W, Y0, Y1, H = 15.0, -10.0, 60.0, 15.0                  # half the nave's width, its ends, the ceiling
BAY = 8.0                                               # one arch to the next
CAR, TREE, TOYS, STAGE = (6.1, 9.2), (-8.3, 16.0), (7.6, 26.5), (0, 46.0)
ARCHIVO = os.path.join(RAW, 'fonts', 'ArchivoBlack-Regular.ttf')
Colour = tuple[float, float, float]
Thing, Skin = bpy.types.Object, bpy.types.Material
Spot = Callable[[random.Random], tuple[float, float, float] | None]
BASE: dict = {}                                         # how each scanned model has to be turned to stand on the origin


# ------------------------------------------------------------------ materials
def nodes(name: str) -> tuple:
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m, m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes['Principled BSDF']


def plain(name: str, colour: Colour, rough: float = 0.5, metal: float = 0.0, coat: float = 0.0, glow: float = 0.0, coat_rough: float = 0.03, spec: float = 0.5) -> Skin:
    m, _, _, b = nodes(name)
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Roughness'].default_value, b.inputs['Metallic'].default_value = rough, metal
    b.inputs['Coat Weight'].default_value, b.inputs['Coat Roughness'].default_value = coat, coat_rough
    b.inputs['Specular IOR Level'].default_value = spec
    if glow:
        b.inputs['Emission Color'].default_value, b.inputs['Emission Strength'].default_value = (*colour, 1), glow
    return m


def light_up(name: str, colour: Colour, power: float) -> Skin:
    """A surface that only gives light."""
    m, n, l, b = nodes(name)
    n.remove(b)
    e = n.new('ShaderNodeEmission')
    e.inputs[0].default_value, e.inputs[1].default_value = (*colour, 1), power
    l.new(e.outputs[0], n['Material Output'].inputs[0])
    return m


def image(name: str, kind: str = 'diff') -> bpy.types.Image:
    d = os.path.join(RAW, 'textures', name)
    f = next(q for q in sorted(os.listdir(d)) if q.startswith(kind))
    i = bpy.data.images.load(os.path.join(d, f), check_existing=True)
    if kind != 'diff':
        i.colorspace_settings.name = 'Non-Color'
    return i


class Net:
    """Short names for wiring shader nodes."""

    def __init__(self, name):
        self.m, self.n, self.l, self.b = nodes(name)

    def node(self, kind, **props):
        q = self.n.new('ShaderNode' + kind)
        for k, v in props.items():
            setattr(q, k, v)
        return q

    def put(self, q, slot, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.l.new(v, q.inputs[slot])
        elif v is not None:
            q.inputs[slot].default_value = v
        return q

    def maths(self, op, a, b=0.0, c=0.0, clamp=False):
        q = self.node('Math', operation=op, use_clamp=clamp)
        for i, v in enumerate((a, b, c)):
            self.put(q, i, v)
        return q.outputs[0]

    def vec(self, op, a, b=(0, 0, 0)):
        q = self.node('VectorMath', operation=op)
        self.put(q, 0, a)
        if op == 'SCALE':
            self.put(q, 3, b)
        else:
            self.put(q, 1, b)
        return q.outputs['Value' if op in ('LENGTH', 'DISTANCE', 'DOT_PRODUCT') else 'Vector']

    def where(self, world=True):
        return self.node('NewGeometry').outputs['Position'] if world else self.node('TexCoord').outputs['Object']

    def split(self, v):
        q = self.node('SeparateXYZ')
        self.put(q, 0, v)
        return q.outputs

    def noise(self, at, scale, detail=5.0, rough=.55):
        q = self.node('TexNoise')
        self.put(q, 'Vector', at)
        q.inputs['Scale'].default_value, q.inputs['Detail'].default_value, q.inputs['Roughness'].default_value = scale, detail, rough
        return q.outputs[0]

    def span(self, v, a, b, c=0.0, d=1.0):
        q = self.node('MapRange', interpolation_type='SMOOTHSTEP')
        self.put(q, 0, v)
        for i, k in enumerate((a, b, c, d)):
            self.put(q, i + 1, k)
        return q.outputs[0]

    def mix(self, k, a, b, blend='MIX'):
        q = self.node('Mix', data_type='RGBA', blend_type=blend)
        self.put(q, 0, k)
        self.put(q, 6, a if isinstance(a, bpy.types.NodeSocket) else (*a, 1))
        self.put(q, 7, b if isinstance(b, bpy.types.NodeSocket) else (*b, 1))
        return q.outputs[2]

    def scan(self, name, kind, at, size, box=.25):
        """A photographed surface laid on from three sides; `size` is the width of one picture in metres."""
        q = self.node('TexImage', projection='BOX', projection_blend=box)
        q.image = image(name, kind)
        self.put(q, 0, self.vec('SCALE', at, 1 / size))
        return q.outputs[0]

    def bump(self, height, distance, strength=1.0, normal=None):
        q = self.node('Bump')
        self.put(q, 'Height', height)
        q.inputs['Distance'].default_value, q.inputs['Strength'].default_value = distance, strength
        if normal:
            self.put(q, 'Normal', normal)
        return q.outputs[0]

    def set(self, **kw):
        for k, v in kw.items():
            self.put(self.b, k.replace('_', ' '), v if isinstance(v, bpy.types.NodeSocket) or not isinstance(v, tuple) else (*v, 1))
        return self.m


def concrete() -> Skin:
    """Walls cast in panels, photographed: seams, tie holes, then the rain marks and dirt of a few years."""
    k = Net('concrete')
    p = k.where()
    x, y, z = k.split(p)
    a = k.scan('concrete_wall_008', 'diff', p, 4.0, .12)
    a = k.mix(1, a, (.90, .85, .94), 'MULTIPLY')
    old = k.scan('concrete_wall_006', 'diff', k.vec('ADD', p, (1.3, .7, .2)), 5.3, .4)
    grey = k.node('HueSaturation')
    k.put(grey, 'Color', old)
    grey.inputs['Saturation'].default_value, grey.inputs['Value'].default_value = .35, 1.9
    c = k.mix(k.span(k.noise(p, .30, 6), .40, .72, 0, .62), a, grey.outputs[0])
    run = k.node('CombineXYZ')
    k.put(run, 0, k.maths('MULTIPLY', k.maths('ADD', x, y), 2.4))
    k.put(run, 1, k.maths('MULTIPLY', z, .11))
    wet = k.maths('MULTIPLY', k.span(k.noise(run.outputs[0], 1.5, 6), .50, .74), .38)
    damp = k.maths('MULTIPLY', k.span(k.maths('ADD', z, k.maths('MULTIPLY', k.noise(p, 1.2), 1.4)), 1.9, .45), .34)
    dark = k.maths('MULTIPLY', k.maths('SUBTRACT', 1, wet), k.maths('SUBTRACT', 1, damp))
    g = k.node('CombineColor')
    for i in range(3):
        k.put(g, i, dark)
    c = k.mix(1, c, g.outputs[0], 'MULTIPLY')
    h = k.maths('ADD', k.scan('concrete_wall_008', 'disp', p, 4.0, .12), k.maths('MULTIPLY', k.scan('concrete_wall_006', 'disp', k.vec('ADD', p, (1.3, .7, .2)), 5.3, .4), .25))
    return k.set(Base_Color=c, Roughness=k.maths('SUBTRACT', .78, k.maths('MULTIPLY', wet, .8)), Normal=k.bump(h, .035))


def floor_stone() -> Skin:
    """Dark ground concrete, polished: cloudy, a little worn, with brass let into the joints."""
    k = Net('floor')
    p = k.where()
    x, y, _ = k.split(p)
    a = k.scan('concrete_floor_02', 'diff', p, 3.4)
    c = k.mix(1, a, (.20, .185, .175), 'MULTIPLY')
    c = k.mix(k.span(k.noise(p, .55, 6), .35, .7), c, k.mix(1, c, (.52, .52, .55), 'MULTIPLY'))
    chip = k.node('TexVoronoi')                                      # pale stone in the mix, ground flat
    k.put(chip, 'Vector', p)
    chip.inputs['Scale'].default_value = 75
    bit = k.maths('MULTIPLY', k.maths('LESS_THAN', chip.outputs[0], .27), k.span(k.noise(p, 21), .5, .62))
    c = k.mix(k.maths('MULTIPLY', bit, .34), c, (.23, .21, .19))

    def off(v, step, shift=0.0):
        return k.maths('MULTIPLY', k.maths('SUBTRACT', .5, k.maths('ABSOLUTE', k.maths('SUBTRACT', k.maths('FRACT', k.maths('DIVIDE', k.maths('ADD', v, shift), step)), .5))), step)

    joint = k.maths('LESS_THAN', k.maths('MINIMUM', off(x, 5.0, 2.5), off(y, BAY, 0)), .009)
    c = k.mix(joint, c, (.62, .43, .20))
    smear = k.noise(k.vec('MULTIPLY', p, (1.0, .35, 1)), 1.6, 7, .62)
    r = k.maths('ADD', .055, k.maths('MULTIPLY', k.span(smear, .38, .74), .15))
    r = k.maths('ADD', r, k.maths('MULTIPLY', k.scan('concrete_floor_02', 'arm', p, 3.4), .05))
    return k.set(Base_Color=c, Roughness=r, Metallic=joint, Specular_IOR_Level=.55, Normal=k.bump(k.noise(p, 1.3, 2), .0016))


def scanned(name: str, tex: str, size: float, tint: Colour = (1, 1, 1), depth: float = 0.02, rough: tuple[float, float] = (0.5, 0.5), world: bool = True, moss: float = 0.0) -> Skin:
    k = Net(name)
    p = k.where(world)
    c = k.mix(1, k.scan(tex, 'diff', p, size), tint, 'MULTIPLY')
    r = k.split(k.scan(tex, 'arm', p, size))[1]
    r = k.maths('ADD', rough[0], k.maths('MULTIPLY', r, rough[1]))
    h = k.scan(tex, 'disp', p, size)
    if moss:
        up = k.split(k.node('NewGeometry').outputs['Normal'])[2]
        grow = k.span(k.maths('ADD', up, k.maths('MULTIPLY', k.maths('SUBTRACT', k.noise(p, 1.7, 7), .5), 1.5)), 1.0 - moss, 1.22 - moss)
        green = k.mix(k.noise(p, 9), (.045, .070, .010), (.115, .130, .020))
        c, r = k.mix(grow, c, green), k.maths('MAXIMUM', r, k.maths('MULTIPLY', grow, .95))
        h = k.maths('ADD', h, k.maths('MULTIPLY', grow, k.maths('ADD', .5, k.noise(p, 60, 3))))
    return k.set(Base_Color=c, Roughness=r, Normal=k.bump(h, depth))


# ------------------------------------------------------------------ putting things in place
def give(o: Thing, m: Skin) -> Thing:
    o.data.materials.clear()
    o.data.materials.append(m)
    return o


def tag(o: Thing | Sequence[Thing], kind: str, group: str | None = None) -> Thing | Sequence[Thing]:
    """`kind`: hall, or the exhibit it belongs to. `group`: the lighting it gives."""
    for q in o if isinstance(o, (list, tuple)) else [o]:
        q['kind'] = kind
        if group:
            q.lightgroup = group
    return o


def bring(path: str, at: Sequence[float] = (0, 0, 0), turn: float = 0.0, scale: float = 1.0, keep: Sequence[str] | None = None, tilt: tuple[float, float] = (0, 0)) -> dict[str, Thing]:
    """Imports a glb; returns its meshes by name with the move applied."""
    seen = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in seen]
    M = Matrix.Translation((*at[:2], at[2] if len(at) > 2 else 0)) @ Matrix.Rotation(turn, 4, 'Z') @ Euler((*tilt, 0)).to_matrix().to_4x4() @ Matrix.Scale(scale, 4)
    out = {}
    for o in new:
        if o.type == 'MESH' and (not keep or o.name.split('.')[0] in keep):
            w = o.matrix_world.copy()
            o.parent = None
            o.matrix_world = M @ w
            out[o.name.split('.')[0]] = o
    for o in new:
        if o.name not in [q.name for q in out.values()]:
            bpy.data.objects.remove(o)
    return out


def build(name: str) -> str:
    return os.path.join(RAW, 'build', name + '.glb')


def cut(o: Thing, tools: list[Thing], solver: str = 'EXACT') -> Thing:
    for t in tools:
        m = o.modifiers.new('cut', 'BOOLEAN')
        m.operation, m.solver, m.object = 'DIFFERENCE', solver, t
        lib.activate(o)
        bpy.ops.object.modifier_apply(modifier=m.name)
        bpy.data.objects.remove(t)
    return o


def block(lo: Sequence[float], hi: Sequence[float], bevel: float = 0.0) -> Thing:
    lo, hi = Vector(lo), Vector(hi)
    return lib.box(*(hi - lo), ((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z), 0, bevel)


def lamp(kind: str, group: str, at: Sequence[float], to: Sequence[float], power: float, colour: Colour = (1, 1, 1), size: float = 1.0, size_y: float | None = None, spot: float = 40, blend: float = 0.3, spread: float = 180, hidden: bool = True) -> Thing:
    d = bpy.data.lights.new(group, kind)
    d.energy, d.color = power, colour
    if kind == 'AREA':
        d.shape, d.size, d.spread = ('RECTANGLE' if size_y else 'DISK'), size, math.radians(spread)
        if size_y:
            d.size_y = size_y
    elif kind == 'SPOT':
        d.spot_size, d.spot_blend, d.shadow_soft_size = math.radians(spot), blend, size
    elif kind == 'SUN':
        d.angle = size
    else:
        d.shadow_soft_size = size
    o = bpy.data.objects.new(group, d)
    bpy.context.scene.collection.objects.link(o)
    o.location = at
    o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    o.visible_camera = not hidden
    o.lightgroup = group
    o['kind'] = 'light'
    return o


# ------------------------------------------------------------------ the building
def arches(s: float, mat: Skin) -> list[Thing]:
    """One side of the nave: a wall 1.7 m thick with an arch in every bay, and the aisle behind it."""
    wall = block((s * W if s > 0 else -W - 1.7, Y0, 0), (W + 1.7 if s > 0 else -W, Y1, H))
    tools = []
    for i in range(int((Y1 - Y0) / BAY)):
        y, r, up = Y0 + BAY * (i + .5) + 1, 2.75, 6.6
        prof = [(-r, -.5), (-r, up)] + [(-r * math.cos(a), up + r * math.sin(a)) for a in np.linspace(0, math.pi, 41)[1:-1]] + [(r, up), (r, -.5)]
        n = len(prof)
        vs = [(s * (W - 1), y + a, b) for a, b in prof] + [(s * (W + 3), y + a, b) for a, b in prof]
        fs = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(k, (k + 1) % n, (k + 1) % n + n, k + n) for k in range(n)]
        t = lib.new_mesh('arch', vs, fs)
        lib.fix_normals(t)
        tools.append(t)
    whole = lib.join(tools, 'arches')
    cut(wall, [whole])
    lib.modify(wall, 'BEVEL', width=.025, segments=2, limit_method='ANGLE', angle_limit=math.radians(50))
    far = block((s * (W + 7.2) - .3, Y0, 0), (s * (W + 7.2) + .3, Y1, H))
    lid = block((min(s * (W + 1.6), s * (W + 7)), Y0, 11.5), (max(s * (W + 1.6), s * (W + 7)), Y1, 12.2))
    return [give(o, mat) for o in (wall, far, lid)]


def ceiling(mat: Skin) -> tuple[list[Thing], list[tuple[float, float, float]]]:
    """Coffers a metre and a half deep, with a round opening over the tree and one over the toys."""
    slab = block((-W - 2, Y0, H), (W + 2, Y1, H + 2.6))
    holes, tools = [(TREE[0] - .4, TREE[1] + .8, 5.2), (TOYS[0], TOYS[1] - .5, 3.6)], []
    step = 3.75
    for i in range(-4, 4):
        for j in range(int((Y1 - Y0) / step)):
            x, y = (i + .5) * step, Y0 + (j + .5) * step
            if any((x - a) ** 2 + (y - b) ** 2 < (r + 2.35) ** 2 for a, b, r in holes):
                continue
            tools.append(lib.box(step - .75, step - .75, 3, (x, y, H - 1.5), 0, 0))
    t = lib.join(tools, 'coffers')
    cut(slab, [t])
    for a, b, r in holes:
        c = lib.lathe([(r, H - 1), (r, H + 4)], 96, at=(a, b, 0))
        cut(slab, [c])
    lib.modify(slab, 'BEVEL', width=.02, segments=1, limit_method='ANGLE', angle_limit=math.radians(50))
    return [give(slab, mat)], holes


def hall() -> list[tuple[float, float, float]]:
    cast, stone = concrete(), floor_stone()
    parts = arches(-1, cast) + arches(1, cast)
    top, holes = ceiling(cast)
    parts += top
    parts.append(give(block((-W - 9, Y1 - .4, 0), (W + 9, Y1, H)), cast))
    parts.append(give(block((-W - 9, Y0, 0), (W + 9, Y0 + .3, H)), cast))
    parts.append(give(block((-W - 9, Y0, -.4), (W + 9, Y1, 0)), stone))
    beam = give(block((-W, 32.0, 10.1), (W, 33.8, H), .03), cast)
    parts.append(beam)
    bronze = Net('bronze')
    p = bronze.where()
    age = bronze.span(bronze.noise(p, 3.5, 7), .42, .72)
    bronze.set(Base_Color=bronze.mix(age, (.74, .47, .21), (.40, .23, .10)), Metallic=1.0, Roughness=bronze.maths('ADD', .24, bronze.maths('MULTIPLY', age, .2)))
    face, middle = 32.0, 12.55
    parts.append(give(words('ARCADE', 3.7, (0, face - .30, middle), 0, .10, .014, 1.30), bronze.m))
    for o in parts:
        o.name = 'hall'
    tag(parts, 'hall')
    warm, cool = (1, .82, .62), (.74, .86, 1)
    halo = tag(give(words('ARCADE', 3.7, (0, face - .16, middle), 0, .012, 0, 1.30), light_up('halo', (1, .80, .56), 26)), 'hall', 'hall')
    halo.name = 'halo'
    lamp('SPOT', 'hall', (0, 20, 14.4), (0, face, middle), 5200, warm, .3, spot=62, blend=.7)
    # slots washing the aisle walls, small uplights on the piers, a pin light in every coffer, and a little sky everywhere
    for s in (-1, 1):
        for i in range(int((Y1 - Y0) / BAY)):
            y = Y0 + BAY * (i + .5) + 1
            lamp('AREA', 'hall', (s * (W + 6.3), y, 11.3), (s * (W + 6.9), y, 0), 520, warm, 6.4, .25, spread=120)
            lamp('SPOT', 'hall', (s * (W - .62), y + BAY / 2, .10), (s * (W - .02), y + BAY / 2, 8), 900, warm, .05, spot=58, blend=.9)
    pin = light_up('pin', (1, .88, .72), 60)
    step = 3.75
    for i in range(-4, 4):
        for j in range(int((Y1 - Y0) / step)):
            x, y = (i + .5) * step, Y0 + (j + .5) * step
            if any((x - a) ** 2 + (y - b) ** 2 < (r + 2.35) ** 2 for a, b, r in holes) or 31 < y < 35:
                continue
            tag(give(lib.lathe([(0, H + 1.485), (.10, H + 1.485)], 20, at=(x, y, 0)), pin), 'hall', 'hall')
            if y < STAGE[1] - 4:
                lamp('SPOT', 'hall', (x, y, H + 1.44), (x, y, 0), 420, (1, .88, .72), .10, spot=46, blend=.8)
    for y in (0, 13, 26):
        q = lamp('AREA', 'hall', (0, y, H - .3), (0, y, 0), 700, cool, 22, 10)
        q.visible_glossy = False
    return holes


# ------------------------------------------------------------------ Skyline Rush
FINISH = {
    'carbon': ((.020, .020, .021), .36, 0, .75), 'cabin_carbon': ((.02, .02, .021), .42, 0, .5), 'wing': ((.018, .018, .019), .32, 0, .75), 'black': ((.011, .011, .012), .55, 0, 0), 'under': ((.012, .012, .012), .8, 0, 0), 'mesh': ((.012, .012, .013), .5, .3, 0),
    'steel': ((.42, .42, .43), .32, .95, 0), 'pipe': ((.30, .23, .19), .34, .95, 0), 'tow': ((.48, .02, .018), .5, 0, 0), 'lens': ((.72, .75, .80), .12, .9, 0), 'tail': ((.30, .008, .008), .25, 0, 1), 'rain': ((.34, .01, .01), .3, 0, 0), 'rim': ((.15, .15, .155), .30, .9, 0),
    'tyre': ((.024, .0235, .023), .80, 0, 0), 'nut': ((.05, .16, .62), .3, .8, 0), 'disc': ((.10, .095, .09), .42, .5, 0), 'caliper': ((.42, .018, .012), .32, 0, .5), 'mirror': ((.86, .87, .88), .03, 1, 0), 'cabin_metal': ((.44, .44, .45), .36, .95, 0), 'cage': ((.40, .41, .42), .42, 0, 0),
    'suit': ((.034, .040, .060), .9, 0, 0), 'helmet': ((.62, .62, .62), .2, 0, 1), 'visor': ((.02, .02, .025), .06, .6, 0), 'belt': ((.30, .016, .014), .85, 0, 0), 'badge': ((.35, .35, .36), .25, .9, 0),
}


def paint() -> Skin:
    k = Net('paint')
    t = k.node('TexImage')
    t.image = bpy.data.images.load(os.path.join(REALM, 'gt', 'car00.webp'))
    uv = k.node('UVMap')
    flip = k.node('Mapping')
    k.put(flip, 0, uv.outputs[0])
    k.put(t, 0, flip.outputs[0])
    flake = k.node('TexVoronoi')
    k.put(flake, 'Vector', k.where(False))
    flake.inputs['Scale'].default_value = 900
    return k.set(Base_Color=t.outputs[0], Metallic=.10, Roughness=.38, Coat_Weight=1.0, Coat_Roughness=.018)


def glass(name: str, tint: np.ndarray, clear: float) -> Skin:
    k = Net(name)
    k.n.remove(k.b)
    a, g, m, f = k.node('BsdfTransparent'), k.node('BsdfGlossy'), k.node('MixShader'), k.node('Fresnel')
    a.inputs[0].default_value, g.inputs['Roughness'].default_value = (*(tint * np.array([clear] * 3)), 1), .015
    f.inputs[0].default_value = 1.52
    k.put(m, 0, f.outputs[0])
    k.l.new(a.outputs[0], m.inputs[1])
    k.l.new(g.outputs[0], m.inputs[2])
    k.l.new(m.outputs[0], k.n['Material Output'].inputs[0])
    return k.m


def race() -> None:
    x, y = CAR
    top, R, yaw = .22, 3.55, math.radians(-38)                         # the nose looks to the left of the door
    skins = {n: plain('gt_' + n, c, r, me, co) for n, (c, r, me, co) in FINISH.items()}
    skins.update(paint=paint(), glass=glass('gt_glass', np.ones(3), .22), screen=glass('gt_screen', np.array([.9, 1, .98]), .82), cover=glass('gt_cover', np.ones(3), .93))
    skins['lamp'], skins['drl'] = light_up('gt_lamp', (1, .97, .92), 26), light_up('gt_drl', (.92, .96, 1), 42)
    dark = plain('gt_dark', (.014, .014, .015), .62)
    g = bring(build('gt'))
    M = Matrix.Translation((x, y, top + .002)) @ Matrix.Rotation(yaw, 4, 'Z')
    LOWER, FRONT, REAR, AHEAD = .035, 1.560, -1.400, .095
    out = []

    def dress(o):
        for i, s in enumerate(o.material_slots):
            s.material = skins.get(s.material.name.split('.')[0], dark)
        for q in o.data.polygons:
            q.use_smooth = True
        o['kind'] = 'race'
        if any(s.material in (skins['lamp'], skins['drl']) for s in o.material_slots):
            o.lightgroup = 'lamps'
        out.append(o)

    for n, o in g.items():
        if n.startswith('body_') or n in ('cabin', 'driver'):
            o.matrix_world = M @ Matrix.Translation((0, -AHEAD, -LOWER)) @ o.matrix_world      # the game's front is this file's -y
            dress(o)
    for axle, at, w in (('f', -FRONT, .840), ('r', -REAR, .845)):
        for s in (-1, 1):
            for part in ('wheel_', 'brake_'):
                src = g[part + axle]
                o = src.copy()
                bpy.context.scene.collection.objects.link(o)
                turn = Matrix.Rotation(math.radians(-14) if axle == 'f' else 0, 4, 'Z')
                o.matrix_world = M @ Matrix.Translation((s * w, at, .35 if axle == 'f' else .36)) @ turn @ (Matrix.Rotation(math.pi, 4, 'Z') if s < 0 else Matrix()) @ src.matrix_world
                dress(o)
    for n, o in g.items():
        if o not in out:
            bpy.data.objects.remove(o)
    # a broad soft light by the door, low and to the left, so the nose is never black
    lamp('AREA', 'race', (x - 6.5, y - 8.5, 3.4), (x, y, .7), 620, (1, .97, .93), 4.5, 2.2)
    # the turntable: a piece of the track, cut out and lit from under its rim
    road = scanned('asphalt', 'asphalt_track', 2.6, (.55, .55, .58), .012, (.18, .62))
    disc = give(lib.lathe([(0, top), (R - .05, top), (R, top - .02), (R, .07), (R - .16, .05), (R - .16, 0)], 160, at=(x, y, 0)), road)
    lip = give(lib.lathe([(R + .002, top - .055), (R + .012, top - .05), (R + .012, .10), (R + .002, .095)], 160, at=(x, y, 0)), plain('steel_lip', (.30, .30, .31), .28, 1))
    glow = give(lib.lathe([(R - .10, .012), (R - .10, .052)], 160, at=(x, y, 0)), light_up('underglow', (1, .93, .84), 7))
    glow.lightgroup = 'race'
    stripes = []
    for i in range(9):                                                  # a stretch of kerb along the back of the disc
        a0, a1 = math.radians(28 + i * 11.5), math.radians(28 + (i + 1) * 11.5)
        ang = np.linspace(a0, a1, 8)
        prof = [(R - .72, top + .002), (R - .62, top + .030), (R - .14, top + .055), (R - .08, top + .002)]
        vs = [(x + r * math.cos(a), y + r * math.sin(a), z) for a in ang for r, z in prof]
        fs = [(j * 4 + q, j * 4 + q + 1, j * 4 + q + 5, j * 4 + q + 4) for j in range(7) for q in range(3)]
        o = lib.new_mesh('kerb', vs, fs)
        lib.fix_normals(o)
        stripes.append(give(o, bpy.data.materials.get('kerb%d' % (i % 2)) or plain('kerb%d' % (i % 2), [(.52, .50, .47), (.42, .018, .014)][i % 2], .48)))
    tag([disc, lip, glow, *stripes], 'race')
    # three long lights on a frame over the car, each on its own switch
    steel, frame = plain('rig', (.016, .016, .017), .45, .6), []
    f = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(yaw, 4, 'Z')
    for i, off in enumerate((-1.55, 0, 1.55)):
        at = f @ Vector((off, .1, 4.75))
        case = lib.box(.34, 6.4, .16, (0, 0, 0), 0, .02)
        case.matrix_world = Matrix.Translation(at) @ Matrix.Rotation(yaw, 4, 'Z')
        frame.append(give(case, steel))
        tube = lib.box(.24, 6.2, .02, (0, 0, -.012), 0, 0)
        tube.matrix_world = case.matrix_world.copy()
        give(tube, light_up(f'bar{i}', (1, .965, .92), 62))
        tube.lightgroup = f'bar{i}'
        tag(tube, 'rig')
    for k in (-2.7, 2.7):
        rail = lib.box(3.9, .10, .10, (0, k, .16), 0, .01)
        rail.matrix_world = Matrix.Translation(f @ Vector((0, .1, 4.75))) @ Matrix.Rotation(yaw, 4, 'Z')
        frame.append(give(rail, steel))
        for e in (-1.7, 1.7):
            a = f @ Vector((e, k + .1, 4.9))
            frame.append(give(lib.lathe([(.008, 0), (.008, H - 4.9)], 8, at=tuple(a)), steel))
    tag(frame, 'rig')


# ------------------------------------------------------------------ Glowguard
def ground(x: float, y: float) -> tuple[float, float]:
    """Height of the forest floor round the tree, 0 at the island's edge."""
    dx, dy = x - TREE[0], y - TREE[1]
    r, a = math.hypot(dx, dy), math.atan2(dy, dx)
    edge = 5.6 + .45 * math.sin(3 * a + 1) + .3 * math.sin(5 * a + 2.2)
    k = max(0.0, 1 - r / edge)
    return .13 + (.10 + .85 * k ** .8 + .16 * noise.noise(Vector((x * .7, y * .7, 3)))) * min(1, k * 7) + .030 * noise.noise(Vector((x * 3, y * 3, 0))) * min(1, k * 20), k


def leafy(o: Thing) -> Thing:
    """Scanned leaves let light through."""
    for s in o.material_slots:
        t = s.material.node_tree
        b = next((q for q in t.nodes if q.type == 'BSDF_PRINCIPLED'), None)
        if b and 'Transmission Weight' in b.inputs:
            b.inputs['Subsurface Weight'].default_value = .0
            b.inputs['Roughness'].default_value = .55
    return o


def scatter(sources: list[Thing], n: int, spot: Spot, scale: tuple[float, float], kind: str, seed: int, lean: float = 0.15, sink: float = 0.0) -> list[Thing]:
    r, made = random.Random(seed), []
    while len(made) < n:
        p = spot(r)
        if p is None:
            continue
        src = r.choice(sources)
        o = bpy.data.objects.new(src.name, src.data)
        bpy.context.scene.collection.objects.link(o)
        q = r.uniform(*scale)
        o.matrix_world = Matrix.Translation((p[0], p[1], p[2] - sink * q)) @ Euler((r.uniform(-lean, lean), r.uniform(-lean, lean), r.uniform(0, TAU))).to_matrix().to_4x4() @ Matrix.Scale(q, 4) @ BASE[src.name]
        o['kind'] = kind
        made.append(o)
    return made


def stock(name: str, keep: Sequence[str] | None = None) -> list[Thing]:
    """A scanned model to copy from: kept out of the picture, standing on the origin."""
    out = []
    for o in bring(build(name), keep=keep).values():
        c = [o.matrix_world @ Vector(b) for b in o.bound_box]
        mid = Vector(((min(q.x for q in c) + max(q.x for q in c)) / 2, (min(q.y for q in c) + max(q.y for q in c)) / 2, min(q.z for q in c)))
        BASE[o.name] = Matrix.Translation(-mid) @ o.matrix_world
        o.location.z = -500
        o.hide_render = True
        out.append(o)
    return out


def forest() -> None:
    x, y = TREE
    n, R = 170, 6.6
    vs = [(x + R * (2 * i / n - 1), y + R * (2 * j / n - 1), 0) for j in range(n + 1) for i in range(n + 1)]
    hs = [ground(a, b) for a, b, _ in vs]
    vs = [(a, b, h[0] if h[1] > 0 else .06) for (a, b, _), h in zip(vs, hs)]
    fs = [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)
          if min(hs[j * (n + 1) + i][1], hs[j * (n + 1) + i + 1][1], hs[(j + 1) * (n + 1) + i][1], hs[(j + 1) * (n + 1) + i + 1][1]) > 0]
    soil = lib.smooth(lib.new_mesh('soil', vs, fs), 80)
    tag(give(soil, scanned('soil', 'brown_mud_leaves_01', 1.9, (.80, .72, .62), .05, (.25, .6), moss=.62)), 'guard')
    # a band of weathered steel holds the earth in
    def bank(a):
        return 5.6 + .45 * math.sin(3 * a + 1) + .3 * math.sin(5 * a + 2.2)
    m = 240
    band = [(x + (bank(TAU * i / m) + d) * math.cos(TAU * i / m), y + (bank(TAU * i / m) + d) * math.sin(TAU * i / m), z) for i in range(m) for d, z in ((-.10, 0), (.012, 0), (.012, .20), (0, .205), (-.012, .20), (-.012, .02))]
    edge = lib.new_mesh('band', band, [(i * 6 + j, ((i + 1) % m) * 6 + j, ((i + 1) % m) * 6 + j + 1, i * 6 + j + 1) for i in range(m) for j in range(1, 5)])
    lib.fix_normals(edge)
    tag(give(lib.smooth(edge, 40), scanned('corten', 'rusty_metal_02', 1.4, (.62, .46, .38), .002, (.35, .5))), 'guard')
    # an old tree under the opening, as scanned, three and a half times its size
    seen = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(RAW, 'models', 'island_tree_02', 'island_tree_02.gltf'))
    for o in [q for q in bpy.data.objects if q not in seen and q.type == 'MESH']:
        w = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = Matrix.Translation((x - .9, y + 1.9, .55)) @ Matrix.Rotation(2.5, 4, 'Z') @ Matrix.Scale(3.1, 4) @ w
        tag(leafy(o), 'guard')
    stone = scanned('stone', 'rock_boulder_dry', 1.5, (.50, .49, .46), .02, (.35, .5), world=False, moss=.48)
    # the lantern: the game's own, with a fire in it
    at, face = (x + 1.75, y - 2.0), math.radians(28)
    base = ground(*at)[0] - .28
    L = bring(build('beacon_pulse'), (*at, base), face, 1.0, keep=[a + '2' for a in ('stone', 'bronze', 'tile', 'wood', 'glass', 'crystal', 'orb')])
    old = Net('old_bronze')
    p = old.where(False)
    v = old.node('VertexColor')
    ao = old.split(v.outputs[0])[0]
    green = old.span(old.maths('ADD', old.noise(p, 5, 7), old.maths('MULTIPLY', old.maths('SUBTRACT', .6, ao), .7)), .42, .66)
    old.set(Base_Color=old.mix(green, (.33, .20, .09), (.10, .19, .15)), Metallic=old.maths('SUBTRACT', 1, old.maths('MULTIPLY', green, .8)), Roughness=old.maths('ADD', .32, old.maths('MULTIPLY', green, .45)), Normal=old.bump(old.noise(p, 40, 4), .003))
    tile = scanned('roof_tile', 'grey_roof_tiles_02', 1.4, (.42, .42, .44), .012, (.35, .5), world=False, moss=.44)
    wood = scanned('old_wood', 'weathered_brown_planks', 1.6, (.50, .36, .26), .006, (.45, .4), world=False)
    # paper panes: brightest low down and in the middle of each storey, where the flame is
    g = Net('pane')
    px, py, pz = g.split(g.where())
    storey = g.maths('FRACT', g.maths('DIVIDE', g.maths('SUBTRACT', pz, base + 1.52), .655))
    near = g.maths('MULTIPLY', g.span(storey, 1.0, .15, .25, 1.0), g.maths('ADD', .65, g.maths('MULTIPLY', g.noise(g.where(), 9, 4), .7)))
    far = g.maths('SQRT', g.maths('ADD', g.maths('POWER', g.maths('SUBTRACT', px, at[0]), 2), g.maths('POWER', g.maths('SUBTRACT', py, at[1]), 2)))
    g.set(Base_Color=(.05, .03, .015), Roughness=.6, Emission_Color=g.mix(near, (1, .15, .012), (1, .40, .085)), Emission_Strength=g.maths('MULTIPLY', g.maths('MULTIPLY', near, near), 4.2))
    g.n.remove(far.node)
    for n_, o in L.items():
        lit = n_.startswith(('glass', 'crystal', 'orb'))
        give(o if lit else lib.smooth(o, 40), stone if n_.startswith('stone') else old.m if n_.startswith('bronze') else tile if n_.startswith('tile') else wood if n_.startswith('wood') else g.m)
        if lit:
            o.lightgroup, o['pane'] = 'fire', 1
        tag(o, 'guard')
    for h, e in ((2.0, 520), (2.65, 300), (3.3, 180)):
        lamp('POINT', 'fire', (*at, base + h), (0, 0, 0), e, (1, .46, .13), .30)
    lamp('POINT', 'fire', (at[0] + .60, at[1] - 1.25, base + 1.2), (0, 0, 0), 110, (1, .46, .13), .2)
    # rocks round the edge, roots, ferns, leaves blown on to the floor
    rocks = stock('rock_moss_set_01') + stock('rock_moss_set_02')
    done = set()
    for o in rocks:
        for s in o.material_slots:
            if s.material.name not in done:
                done.add(s.material.name)
                mossy(s.material)

    def rim(r):
        a = r.uniform(0, TAU)
        q = 4.75 + .45 * math.sin(3 * a + 1) + .3 * math.sin(5 * a + 2.2) + r.uniform(-.45, .30)
        px, py = x + q * math.cos(a), y + q * math.sin(a)
        return px, py, max(0, ground(px, py)[0]) - .12

    scatter(rocks, 46, rim, (.24, .56), 'guard', 3, .2)

    def inside(lo, hi, clear=1.35):
        def f(r):
            a, q = r.uniform(0, TAU), math.sqrt(r.uniform(lo ** 2, hi ** 2))
            px, py = x + q * math.cos(a), y + q * math.sin(a)
            if math.hypot(px - at[0], py - at[1]) < clear or math.hypot(px - x + .9, py - y - 1.9) < 1.5:
                return None
            return px, py, ground(px, py)[0]
        return f

    scatter(rocks, 18, inside(1.5, 4.6, 1.9), (.18, .42), 'guard', 5, .3, .06)
    scatter([leafy(o) for o in stock('fern_02')], 270, inside(1.0, 5.3), (.9, 1.85), 'guard', 11, .22, .02)
    scatter([leafy(o) for o in stock('shrub_04')], 40, inside(1.6, 5.2), (1.2, 2.4), 'guard', 13)
    scatter([leafy(o) for o in stock('weed_plant_02')], 60, inside(1.6, 5.3), (.7, 1.5), 'guard', 19)
    scatter([leafy(o) for o in stock('grass_medium_02')], 620, inside(1.0, 5.5), (.6, 1.4), 'guard', 17)
    scatter(stock('pine_roots'), 16, inside(1.6, 4.8), (1.2, 2.2), 'guard', 23, .1, .03)
    leaf = Net('leaf')
    tint = leaf.node('ObjectInfo').outputs['Random']
    leaf.set(Base_Color=leaf.mix(tint, (.26, .085, .014), (.36, .20, .035)), Roughness=.6)
    blades = []
    for i in range(4):
        b = [(0, -.5), (.24, -.22), (.30, .05), (.16, .36), (0, .56), (-.16, .36), (-.30, .05), (-.24, -.22)]
        o = lib.new_mesh('leaf%d' % i, [(p[0], p[1], .10 * abs(p[0]) * (i - 1) + .16 * p[1] ** 2 * (i - 1.5)) for p in b] + [(0, 0, -.02)], [(k, (k + 1) % 8, 8) for k in range(8)])
        o.name = 'leaf%d' % i
        give(o, leaf.m)
        BASE[o.name], o.hide_render, o.location.z = Matrix(), True, -500
        blades.append(o)

    def blown(r):
        a, q = r.uniform(0, TAU), 5.0 + abs(r.gauss(0, 1.9))
        px, py = x + q * math.cos(a), y + q * math.sin(a)
        return (px, py, ground(px, py)[0] + .01 if ground(px, py)[1] > 0 else .006) if abs(px) < W - .3 else None

    scatter(blades, 560, blown, (.055, .10), 'guard', 29, .35)
    scatter(blades, 460, inside(1.0, 5.3), (.06, .11), 'guard', 31, .5)
    # daylight down the opening: the sun's shaft lands on the lantern
    aim = Vector((at[0] - .2, at[1] + .3, 1.6))
    src = aim + Vector((2.6, 3.9, 23))
    lamp('SPOT', 'sun', src, aim, 260000, (1, .84, .60), .22, spot=16, blend=.35)
    lamp('AREA', 'sun', (x - .4, y + .8, H + 3.4), (x - .4, y + .8, 0), 5200, (.72, .85, 1), 9.6)
    fill = lamp('AREA', 'sun', (x + 6.5, y - 11, 6.5), (x, y, 2), 420, (.75, .85, 1), 4)
    fill.visible_glossy = False


# ------------------------------------------------------------------ Fuse
def linear(h: str) -> Colour:
    return tuple(((int(h[i:i + 2], 16) / 255 + .055) / 1.055) ** 2.4 if int(h[i:i + 2], 16) > 10 else int(h[i:i + 2], 16) / 3294.6 for i in (1, 3, 5))


def vinyl(name: str, colour: Colour) -> Skin:
    k = Net('vinyl_' + name)
    p = k.where(False)
    ao = k.split(k.node('VertexColor').outputs[0])[0]
    c = k.mix(k.span(ao, .30, .62), tuple(v * v * .5 for v in colour), colour)
    peel = k.bump(k.noise(p, 60, 2), .0006)
    return k.set(Base_Color=c, Roughness=.33, Coat_Weight=1.0, Coat_Roughness=.05, Subsurface_Weight=.12, Subsurface_Scale=.05, Coat_Normal=peel)


def visor(name: str, colour: Colour, mood: str) -> Skin:
    """Black glass with a pair of lit eyes behind it, the ones the game draws. Its map runs -1 to 1 across the face."""
    k = Net('visor_' + name)
    q = k.split(k.node('UVMap').outputs[0])
    px, py = q[0], q[1]
    s = k.maths('SUBTRACT', k.maths('MULTIPLY', k.maths('GREATER_THAN', px, 0), 2), 1)
    qx, qy = k.maths('SUBTRACT', k.maths('MULTIPLY', px, s), .42), k.maths('SUBTRACT', py, .02)

    def oval(a, b, dy=0.0):
        d = k.maths('SQRT', k.maths('ADD', k.maths('POWER', k.maths('DIVIDE', qx, a), 2), k.maths('POWER', k.maths('DIVIDE', k.maths('SUBTRACT', qy, dy), b), 2)))
        return k.span(d, 1.10, .90)

    lit = oval(.165, .42)
    if mood == 'angry':
        lit = k.maths('MULTIPLY', oval(.23, .40), k.span(k.maths('SUBTRACT', k.maths('SUBTRACT', qy, k.maths('MULTIPLY', qx, 1.05)), .10), .05, -.05))
    k.set(Base_Color=(.003, .003, .004), Roughness=.05, Coat_Weight=1.0, Coat_Roughness=.01, Emission_Color=k.mix(.30, colour, (1, 1, 1)), Emission_Strength=k.maths('MULTIPLY', lit, 7.0))
    return k.m


def between(a: Sequence[float], b: Sequence[float], r: float) -> Thing:
    a, b = Vector(a), Vector(b)
    o = lib.lathe([(r, 0), (r, (b - a).length)], 24)
    o.data.transform(Matrix.Translation(a) @ (b - a).to_track_quat('Z', 'Y').to_matrix().to_4x4())
    return lib.smooth(o, 60)


def toy(name: str, colour: str, glow: str, top: str, at: Sequence[float], turn: float, size: float, mood: str, hands: Sequence[Sequence[float]]) -> Matrix:
    """A Fuseling put together the way the game does it. `hands`: where each hand is, in the toy's own metres."""
    colour, glow = linear(colour), linear(glow)
    skin, face, black, metal = vinyl(name, colour), visor(name, glow, mood), plain('rubber_' + name, (.014, .013, .015), .5), plain('chrome_' + name, (.72, .72, .74), .16, 1)
    kit = {'vinyl': skin, 'visor': face, 'rubber': black, 'metal': metal, 'leaf': skin}
    M = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Scale(size, 4)
    made = []

    def part(file, local):
        for n, o in bring(build(file)).items():
            give(lib.smooth(o, 50), kit.get(n, black))
            o.matrix_world = M @ local @ o.matrix_world
            made.append(o)

    part('body', Matrix())
    part(top, Matrix.Translation((0, 0, .795)))
    for s, (hx, hy, hz, rx, ry) in zip((-1, 1), hands):
        side = Matrix.Scale(-1, 4, (1, 0, 0)) if s < 0 else Matrix()
        part('hand', Matrix.Translation((hx, hy, hz)) @ Euler((rx, ry, 0)).to_matrix().to_4x4() @ side)
        part('foot', Matrix.Translation((s * .150, -.02, .137)) @ Matrix.Rotation(s * .16, 4, 'Z'))
        arm = give(between((s * .335, 0, .385), (hx, hy, hz), .036), black)
        arm.matrix_world = M
        made.append(arm)
    for o in made:
        lib.modify(o, 'SUBSURF', levels=1, render_levels=1) if len(o.data.polygons) < 9000 else None
        tag(o, 'fuse', 'key' if o.material_slots[0].material is face else None)
    return M


def toys() -> None:
    x, y = TOYS
    oak = scanned('oak', 'wood_table_worn', 2.4, (.92, .74, .55), .004, (.12, .45))
    R, top = 5.2, .42
    tag(give(lib.lathe([(0, top), (R - .06, top), (R - .015, top - .02), (R, top - .07), (R, .10), (R - .22, .07), (R - .22, 0)], 160, at=(x, y, 0)), oak), 'fuse')
    ring = give(lib.lathe([(R - .15, .015), (R - .15, .07)], 160, at=(x, y, 0)), light_up('underglow2', (1, .85, .66), 6))
    tag(ring, 'fuse', 'key')
    toy('blip', '#29e7ff', '#bff9ff', 'ball', (x - .5, y - .2, top), math.radians(-14), 6.2, 'happy', ((-.47, -.05, .30, 0, .35), (.50, -.05, .84, math.pi, .35)))
    toy('ember', '#ff7a2f', '#ffd2a8', 'burner', (x + 3.0, y + 1.7, top), math.radians(-34), 4.7, 'angry', ((-.45, -.10, .32, 0, .35), (.45, -.05, .30, 0, -.35)))
    bomb = bring(build('bomb'), (x - 3.35, y - 1.7, top), .5, 2.7, tilt=(.10, -.12))
    iron = Net('iron')
    p = iron.where(False)
    iron.set(Base_Color=iron.mix(iron.span(iron.noise(p, 5, 6), .45, .75), (.026, .025, .028), (.07, .03, .016)), Metallic=.72, Roughness=iron.maths('ADD', .34, iron.maths('MULTIPLY', iron.noise(p, 40, 4), .2)), Normal=iron.bump(iron.noise(p, 70, 5), .004))
    for n, o in bomb.items():
        tag(lib.smooth(give(o, iron.m if n == 'iron' else plain('rope', (.34, .20, .09), .9)), 45), 'fuse')
    rope = bomb['rope']
    tip = max((rope.matrix_world @ v.co for v in rope.data.vertices), key=lambda v: v.z)
    ball = give(lib.lathe([(0, -.05), (.035, -.03), (.05, 0), (.035, .03), (0, .05)], 16, at=tuple(tip)), light_up('spark', (1, .62, .25), 420))
    tag(ball, 'fuse', 'spark')
    ball['pane'] = 2
    lamp('POINT', 'spark', tip + Vector((0, -.1, .25)), (0, 0, 0), 210, (1, .55, .20), .08)
    pine = scanned('pine', 'plywood', 2.2, (1.0, .82, .60), .002, (.2, .4), world=False)
    cream = plain('cream', (.72, .66, .54), .4, 0, .3)
    inks = [plain('ink%d' % i, c, .35, 0, .4) for i, c in enumerate(((.55, .03, .025), (.02, .16, .50), (.70, .36, .02)))]
    for i, (dx, dy, z, s, a) in enumerate(((3.55, -1.55, top, 1.75, .35), (3.75, -1.40, top + 1.51, 1.45, -.28), (1.75, -3.35, top, 1.25, .9))):
        for n, o in bring(build('abc'), (x + dx, y + dy, z), a, s).items():
            tag(give(o, pine if n == 'wood' else inks[i]), 'fuse')
        for j in range(4):                                              # a letter on each side
            t = a + j * math.pi / 2
            at = (x + dx + math.sin(t) * .402 * s, y + dy - math.cos(t) * .402 * s, z + .43 * s)
            tag(give(words('ARCADEFUSEGO'[(i * 4 + j) % 12], .70 * s, at, t, .012 * s, .004 * s, 1, ARCHIVO), cream), 'fuse')
    steel = plain('zinc', (.62, .63, .66), .24, 1)
    for dx, dy, dz, s, a, lean in ((-1.35, -3.45, 0, 1.15, .3, 0), (-.30, -4.0, .47, 1.05, .5, 1.36), (.95, -4.15, 0, .80, 1.1, 0)):
        for o in bring(build('nut'), (x + dx, y + dy, top + dz), a, s, tilt=(lean, 0)).values():
            tag(lib.smooth(give(o, steel), 30), 'fuse')
    # a soft key from the opening above, a hard warm one from the left, a cool edge from behind
    lamp('AREA', 'key', (x, y - .5, H + 2.4), (x, y - .5, 0), 1900, (1, .95, .88), 6.6)
    lamp('SPOT', 'key', (x - 9.5, y - 11, 12.5), (x, y, 3), 9500, (1, .80, .56), .5, spot=36, blend=.6)
    lamp('SPOT', 'key', (x + 5.5, y + 8, 12), (x, y, 3.4), 7000, (.60, .78, 1), .4, spot=40, blend=.6)


# ------------------------------------------------------------------ Pulse
def stage() -> None:
    x, y = STAGE
    dark = plain('stage', (.013, .013, .015), .30, 0, .4, coat_rough=.16)
    alloy, case, grille = plain('alloy', (.42, .43, .45), .34, 1), plain('case', (.012, .012, .013), .5), plain('grille', (.02, .02, .021), .42, .7)
    kit = {'alloy': alloy, 'case': case, 'head': case, 'grille': grille, 'glass': plain('ringglass', (.02, .02, .025), .08, 0, 1), 'rim': alloy}
    wide, deep, high = 9.0, 9.0, 1.35
    tag([give(block((x - wide, y, 0), (x + wide, y + deep, high), .02), dark)], 'pulse')
    tag([give(block((x - 1.9, y - 12.5, 0), (x + 1.9, y + .1, high), .02), dark)], 'runway')
    # the wall of light at the back, in front of a black frame
    for i in range(3):                                                    # in three parts, so its light can change colour across the hall
        a, b = x - 8.6 + i * 17.2 / 3, x - 8.6 + (i + 1) * 17.2 / 3
        screen = lib.new_mesh('led%d' % i, [(a, y + deep - 1, 1.9), (b, y + deep - 1, 1.9), (b, y + deep - 1, 9.4), (a, y + deep - 1, 9.4)], [(0, 1, 2, 3)])
        tag(give(screen, light_up('led%d' % i, (1, 1, 1), 2.6)), 'pulse', 'led%d' % i)
        screen['pane'] = 3
    tag(give(block((x - 8.9, y + deep - .9, 1.35), (x + 8.9, y + deep - .5, 9.7)), case), 'pulse')
    # lines of light along the runway and the stage
    for a, b in (((x - 1.94, y - 12.5), (x - 1.90, y)), ((x + 1.90, y - 12.5), (x + 1.94, y)), ((x - 1.9, y - 12.54), (x + 1.9, y - 12.5)), ((x - wide, y - .04), (x - 1.94, y)), ((x + 1.94, y - .04), (x + wide, y))):
        o = tag(give(block((*a, high - .10), (*b, high - .05)), light_up('edge', (1, 1, 1), 9)), 'pulse', 'edge')
        o['pane'] = 4
    for i in range(23):                                                   # the runway's floor is a screen too: a line every half metre
        o = tag(give(block((x - 1.86, y - 10.3 + i * .45, high), (x + 1.86, y - 10.3 + i * .45 + .022, high + .002)), light_up('line', (1, 1, 1), 3.2)), 'runway', 'edge')
    for i in range(4):                                                    # the rings you play
        for n, o in bring(build('ring'), (x + (i - 1.5) * .90, y - 11.3, high), 0, .70).items():
            if n == 'glow':
                tag(give(o, light_up('ringglow', (1, 1, 1), 16)), 'runway', 'edge')
                o['pane'] = 4
            else:
                tag(give(o, kit.get(n, dark)), 'runway')

    def put(name, at, turn=0.0, scale=1.0, tilt=(0, 0)):
        for n, o in bring(build(name), at, turn, scale, tilt=tilt).items():
            if n in ('lens', 'lamp'):
                tag(give(o, light_up('lens', (1, 1, 1), 60)), 'pulse', 'beam')
                o['pane'] = 5
            else:
                tag(lib.smooth(give(o, kit.get(n, case)), 35), 'pulse')

    for yy in (y + 1.2, y + 6.5):
        for i in range(-3, 4):
            put('truss', (x + i * 3.02, yy, 10.6))
    for s in (-1, 1):
        for i in range(4):
            put('truss', (x + s * 10.3, y + 1.2, 1.5 + i * 3.02), 0, 1, (0, math.pi / 2))
        put('line', (x + s * 11.4, y + .6, 9.6), math.radians(s * 10))
        for i in range(3):
            put('sub', (x + s * (3.4 + i * 1.25), y - .9, 0))
        put('blinder', (x + s * 8.1, y + 1.0, high))
    for i in range(9):
        put('mover', (x + (i - 4) * 2.2, y + 1.2, 10.32), 0, 1.15, (math.pi, 0))
    for i in range(6):
        put('mover', (x + (i - 2.5) * 2.9, y + 6.6, high), 0, 1.15)
    for i in range(-5, 6):
        if abs(i) > 1:
            put('rail', (x + i * 1.22, y - 1.9, 0))
    put('booth', (x, y + 5.0, high), 0, .8)
    # the light the beams throw forward, and the glare over the front of the stage
    for i in range(6):
        lamp('SPOT', 'beam', (x + (i - 2.5) * 3.0, y + 1.0, 10.2), (x + (i - 2.5) * 1.6, y - 13, 0), 5200, (1, 1, 1), .16, spot=22, blend=.8)
    lamp('SPOT', 'beam', (x, y - 9, 13), (x, y + 4, 1.4), 3000, (1, 1, 1), .4, spot=60, blend=.8)


# ------------------------------------------------------------------ visitors
def visitors() -> None:
    """People seen from behind: a few at the exhibits, and a crowd at the stage."""
    path = os.path.join(OUT, 'visitors.blend')
    if not os.path.exists(path):
        return
    with bpy.data.libraries.load(path) as (src, dst):
        dst.objects = list(src.objects)
    folk = sorted((o for o in dst.objects if o), key=lambda o: o.name)
    names = [n for n in dict.fromkeys(o.name.split('_')[0] for o in folk)]
    sets = {n: [o for o in folk if o.name.split('_')[0] == n] for n in names}

    def stand(n, px, py, turn, z=0.0, scale=1.0, kind='folk'):
        for o in sets[n]:
            q = bpy.data.objects.new(o.name, o.data)
            bpy.context.scene.collection.objects.link(q)
            q.matrix_world = Matrix.Translation((px, py, z)) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Scale(scale, 4) @ o.matrix_world
            q['kind'] = kind
    quiet, loud = [n for n in names if n.startswith('q')], [n for n in names if n.startswith('d')]
    back = math.pi                                                         # they are modelled facing the door
    stand(quiet[0], -1.75, 13.4, back + .85)
    stand(quiet[1 % len(quiet)], -1.05, 13.8, back + .65)
    stand(quiet[2 % len(quiet)], 2.1, 22.2, back - .85)
    r = random.Random(4)
    spots = []
    while len(spots) < 120:
        s = r.choice((-1, 1))
        px, py = s * r.uniform(2.55, 10.5), r.uniform(STAGE[1] - 11.5, STAGE[1] - 2.6)
        if any((px - a) ** 2 + (py - b) ** 2 < .36 for a, b in spots):
            continue
        spots.append((px, py))
        stand(r.choice(loud), px, py, back + math.atan2(px, STAGE[1] + 6 - py) * .8 + r.uniform(-.2, .2), 0, r.uniform(.95, 1.05), 'fans')


def words(body: str, size: float, at: Sequence[float], turn: float = 0.0, depth: float = 0.09, bevel: float = 0.012, space: float = 1.0, font: str = 'Marcellus.ttf', tilt: float = math.pi / 2) -> Thing:
    c = bpy.data.curves.new(body, 'FONT')
    c.body, c.size, c.align_x, c.align_y, c.space_character, c.extrude, c.bevel_depth, c.bevel_resolution = body, size, 'CENTER', 'CENTER', space, depth, bevel, 2
    c.font = bpy.data.fonts.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "src", "realm", font), check_existing=True)
    o = bpy.data.objects.new(body, c)
    bpy.context.scene.collection.objects.link(o)
    o.location, o.rotation_euler = at, (tilt, 0, turn)
    lib.activate(o)
    bpy.ops.object.convert(target='MESH')
    return bpy.context.object

def mossy(m: Skin) -> None:
    """Grows moss on the upper sides of a scanned rock."""
    k = Net.__new__(Net)
    k.m, k.n, k.l = m, m.node_tree.nodes, m.node_tree.links
    k.b = next(q for q in k.n if q.type == 'BSDF_PRINCIPLED')
    p = k.where()
    up = k.split(k.node('NewGeometry').outputs['Normal'])[2]
    grow = k.span(k.maths('ADD', up, k.maths('MULTIPLY', k.maths('SUBTRACT', k.noise(p, 2.3, 7), .5), 1.7)), .42, .72)
    was = k.b.inputs['Base Color'].links[0].from_socket
    stone = k.mix(1, was, (.62, .62, .60), 'MULTIPLY')
    k.put(k.b, 'Base Color', k.mix(grow, stone, k.mix(k.noise(p, 9), (.040, .062, .009), (.120, .140, .020))))


def main() -> None:
    lib.reset()
    s = bpy.context.scene
    s.world = bpy.data.worlds.new('night')
    s.world.use_nodes = True
    s.world.node_tree.nodes['Background'].inputs[1].default_value = 0
    only = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    from museum_paintball import paintball
    for f in (hall, race, forest, toys, stage, visitors, paintball):
        if not only or f.__name__ in only:
            f()
            print('BUILT', f.__name__, len(bpy.data.objects), flush=True)
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'hall.blend'), compress=False)
    print('FORGE hall', len(bpy.data.objects), 'objects')


if __name__ == '__main__':
    main()
