"""People for the Arcade's hall: three quiet visitors (q0..q2) and eight fans in front of Pulse's stage (d0..d7), posed and dressed
by crowd.py, then frozen into plain meshes in .raw/museum/visitors.blend. They face -y.
Run: blender -b --factory-startup -P tools/forge/visitors.py"""
import os
import sys
import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import body as B  # noqa: E402
import crowd as C  # noqa: E402
import lib  # noqa: E402

OUT = os.path.join(lib.RAW, 'museum')
Colour = tuple[float, float, float]
# name, person in crowd.py, pose, how far through the beat, colour of the top, of the trousers
WHO: list[tuple[str, int, str, float, Colour, Colour]] = [
    ('q0', 6, 'stand', .30, (.030, .032, .036), (.020, .024, .036)), ('q1', 11, 'stand', .55, (.24, .19, .14), (.030, .030, .033)), ('q2', 3, 'film', .40, (.055, .070, .060), (.045, .040, .034)),
    ('d0', 0, 'pump', .0, (.03, .03, .035), (.02, .02, .03)), ('d1', 4, 'vee', .25, (.30, .29, .27), (.03, .03, .04)), ('d2', 8, 'horns', .1, (.02, .02, .02), (.02, .02, .025)),
    ('d3', 5, 'reach', .0, (.16, .05, .04), (.03, .035, .05)), ('d4', 1, 'sway', .2, (.05, .06, .09), (.02, .02, .02)), ('d5', 10, 'clap', .3, (.09, .10, .06), (.03, .03, .035)),
    ('d6', 9, 'film', .0, (.20, .20, .22), (.02, .025, .05)), ('d7', 7, 'pump', .3, (.02, .02, .025), (.05, .05, .055)),
]


def tint(o: bpy.types.Object, top: Colour, legs: Colour, skin: float) -> None:
    """Colours the greys: skin by how pale the person is, cloth by what it is."""
    for s in o.material_slots:
        b = s.material.node_tree.nodes.get('Principled BSDF') if s.material and s.material.use_nodes else None
        if not b:
            continue
        n = s.material.name.split('.')[0]
        if n == 'skin':
            c: Colour = (skin * 1.18, skin * .80, skin * .62)
        elif 'hair' in n or 'cap' in n or 'hat' in n or 'phone' in n:
            v = b.inputs['Base Color'].default_value[0]
            c = (v * 1.1, v * .9, v * .75)
        elif any(k in o.name for k in ('trouser', 'jean', 'leg', 'pant', 'short')):
            c = legs
        elif any(k in o.name for k in ('shoe', 'boot', 'sole')):
            c = (.05, .05, .05)
        else:
            c = top
        b.inputs['Base Color'].default_value = (*c, 1)
        for n_ in s.material.node_tree.nodes:                    # soft folds, not fur: these are seen from close by
            if n_.type == 'BUMP':
                n_.inputs['Strength'].default_value = .22


def person(name: str, i: int, kind: str, t: float, top_c: Colour, legs_c: Colour) -> None:
    female, hair, top, _, _, skin, hv, cv = C.PEOPLE[i]
    lib.reset()
    arm, man = B.load_rig()
    base = B.fitted_body(arm, man, bool(female))
    bpy.data.objects.remove(man)
    things = C.dressed(base, top, female, cv, i * 5)
    if hair in ('cap', 'beanie'):
        things.append(C.hat(base, hair, .5 if hair == 'cap' else .10))
    locks = C.strands(C.grow(hair, base, 40 + i), C.hair_grey(hv))
    C.wear(base, C.grey('skin', skin, .48, .45))
    for o in [base, *things]:
        m = o.modifiers.new('rig', 'ARMATURE')
        m.object = arm
        if o is base or o.name.startswith('top'):
            k = o.modifiers.new('ease', 'CORRECTIVE_SMOOTH')
            k.iterations, k.use_only_smooth = (6 if o is base else 14), True
        s = o.modifiers.new('sub', 'SUBSURF')
        s.levels = s.render_levels = 1
        o.parent = arm
    rest = arm.data.bones['Head'].matrix_local.inverted()
    C.pose(arm, kind, t, i)
    locks.matrix_world = arm.matrix_world @ arm.pose.bones['Head'].matrix @ rest
    bpy.context.view_layer.update()
    print('PARTS', name, [o.name for o in [base, *things]], locks.type, flush=True)
    deps, frozen = bpy.context.evaluated_depsgraph_get(), []
    for n, o in enumerate([base, *things, locks]):
        e = o.evaluated_get(deps)
        me = bpy.data.meshes.new_from_object(e, depsgraph=deps) if o.type != 'CURVES' else None
        q = bpy.data.objects.new(f'{name}_{o.name}', me if me else o.data.copy())
        q.matrix_world = e.matrix_world.copy()
        if me:
            me.materials.clear()
            for s in o.material_slots:
                me.materials.append(s.material)
        frozen.append(q)
        tint(q, top_c, legs_c, skin)
    os.makedirs(OUT, exist_ok=True)
    bpy.data.libraries.write(os.path.join(OUT, f'who_{name}.blend'), set(frozen), fake_user=True)


def main() -> None:
    for w in WHO:
        person(*w)
    lib.reset()
    kept: list[bpy.types.Object] = []
    for w in WHO:
        path = os.path.join(OUT, f'who_{w[0]}.blend')
        with bpy.data.libraries.load(path) as (src, dst):
            dst.objects = list(src.objects)
        kept += [o for o in dst.objects if o]
        os.remove(path)
    bpy.data.libraries.write(os.path.join(OUT, 'visitors.blend'), set(kept), fake_user=True)
    print('FORGE visitors', len(kept), 'pieces')


if __name__ == '__main__':
    main()
