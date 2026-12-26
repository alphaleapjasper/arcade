"""Slims a scanned prop to a game budget. Usage: blender -b -P tools/forge/props.py -- <id>"""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Matrix
import lib

# tris: budget per object; tex: largest texture side; cards: {material part: (share kept, growth)}
RECIPES = {
    'rock_moss_set_01': dict(tris=4200, tex=1024), 'rock_moss_set_02': dict(tris=3200, tex=1024),
    'namaqualand_cliff_02': dict(tris=24000, tex=1024),
    'coastal_cliff_04': dict(tris=14000, tex=1024),
    'fern_02': dict(tris=900, tex=1024), 'shrub_04': dict(tris=5000, tex=512), 'weed_plant_02': dict(tris=700, tex=512),
    'dead_tree_trunk_02': dict(tris=9000, tex=1024), 'tree_stump_01': dict(tris=6000, tex=1024),
    'pine_roots': dict(tris=7000, tex=1024), 'dry_branches_medium_01': dict(tris=900, tex=512),
    'grass_medium_02': dict(tris=420, tex=512),
    'dandelion_01': dict(tris=2400, tex=1024), 'flower_empodium': dict(tris=500, tex=512), 'flower_gazania': dict(tris=2200, tex=1024),
    'flower_heliophila': dict(tris=2600, tex=512), 'leipoldtia_schultzei': dict(tris=7000, tex=1024), 'periwinkle_plant': dict(tris=1600, tex=512), 'shrub_sorrel_01': dict(tris=500, tex=512),
    'planter_pot_clay': dict(tris=2200, tex=1024), 'planter_box_01': dict(tris=2600, tex=2048), 'watering_can_metal_01': dict(tris=5200, tex=1024), 'wooden_bucket_01': dict(tris=3200, tex=2048),
    'rusted_spade_01': dict(tris=2200, tex=512), 'namaqualand_stones_01': dict(tris=900, tex=512), 'potted_plant_01': dict(tris=9000, tex=512), 'celandine_01': dict(tris=700, tex=512),
    # things that stand round Fuse's table
    'bench_vice_01': dict(whole=True, tris=4000, tex=1024), 'cross_pein_hammer': dict(tris=2200, tex=1024), 'metal_toolbox': dict(whole=True, tris=7000, tex=1024), 'desk_lamp_arm_01': dict(tris=9000, tex=1024), 'adjustable_wrench': dict(whole=True, tris=2600, tex=1024), 'screwdrivers_02': dict(tris=1200, tex=1024),
    'measuring_tape_01': dict(tris=2600, tex=1024), 'small_oil_can_01': dict(tris=4000, tex=1024), 'spray_paint_bottles': dict(tris=1600, tex=1024), 'pliers': dict(whole=True, tris=2600, tex=1024), 'rubber_duck_toy': dict(tris=4300, tex=1024), 'chess_set': dict(tris=1500, tex=1024),
    'boombox': dict(tris=8000, tex=1024), 'book_encyclopedia_set_01': dict(whole=True, tris=2500, tex=1024), 'football': dict(tris=4300, tex=1024), 'baseball_01': dict(tris=2600, tex=1024), 'throw_pillows_01': dict(tris=3000, tex=1024), 'gamepad': dict(tris=6000, tex=1024), 'tea_set_01': dict(whole=True, tris=4000, tex=1024),
    'pot_enamel_01': dict(whole=True, tris=6000, tex=1024), 'brass_pan_01': dict(tris=4000, tex=1024), 'food_apple_01': dict(tris=3000, tex=1024), 'lemon': dict(tris=2500, tex=1024), 'croissant': dict(tris=2000, tex=1024), 'wooden_cutting_board': dict(tris=2500, tex=1024), 'jug_01': dict(tris=4000, tex=1024),
    'wine_bottles_01': dict(tris=2500, tex=1024), 'garden_gnome': dict(tris=9000, tex=1024), 'potted_plant_04': dict(whole=True, tris=5000, tex=1024), 'garden_gloves_01': dict(tris=4000, tex=1024), 'wicker_basket_01': dict(tris=7000, tex=1024),
    'island_tree_02': dict(tris=52000, tex=1024, cards={'leaves': (0.10, 2.7)}, solid=26000),
    'fir_sapling_medium': dict(tris=36000, tex=1024, cards={'twigs': (0.07, 3.1)}, solid=9000),
    'fir_far': dict(src='fir_sapling_medium', tris=9000, tex=512, cards={'twigs': (0.018, 5.6)}, solid=1600),
}


def main(pid):
    r = RECIPES[pid]
    src = r.get('src', pid)
    lib.reset()
    bpy.ops.import_scene.gltf(filepath=os.path.join(lib.RAW, 'models', src, f'{src}.gltf'))
    objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    out = []
    for o in objs:
        lib.activate(o)
        bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        if r.get('cards'):
            o = split_plant(o, r)
        else:
            lib.decimate(o, r['tris'])
        out.append(o)
    # each thing stands on the origin; one made of several parts keeps them together
    for group in ([out] if r.get('whole') else [[o] for o in out]):
        P = [lib.coords(o) for o in group]
        lo, hi = [min(q.min(0)[k] for q in P) for k in range(3)], [max(q.max(0)[k] for q in P) for k in range(3)]
        for o in group:
            o.data.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
    for im in bpy.data.images:
        if im.size[0] > r['tex']:
            im.scale(r['tex'], int(im.size[1] * r['tex'] / im.size[0]))
    lib.export(out, pid, images=True)


def split_plant(o, r):
    """Leaves are thinned as cards; wood is decimated. The two are joined again."""
    name = o.name
    lib.activate(o)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.separate(type='MATERIAL')
    bpy.ops.object.mode_set(mode='OBJECT')
    parts = [p for p in bpy.context.selected_objects if p.type == 'MESH']
    wood = []
    for p in parts:
        mat = p.data.materials[0].name if p.data.materials else ''
        card = next((v for k, v in r['cards'].items() if k in mat), None)
        if card:
            lib.thin_cards(p, *card)
        else:
            wood.append(p)
    total = sum(lib.tris(p) for p in wood)
    for p in wood:
        lib.decimate(p, r['solid'] * lib.tris(p) / total)
    return lib.join(parts, name)


main(sys.argv[sys.argv.index('--') + 1])
