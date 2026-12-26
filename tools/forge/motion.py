"""Gathers the clips the realm uses from both animation libraries onto one skeleton.
Usage: blender -b -P tools/forge/motion.py -- moves
Both packs share joints but not bone axes, so clips from the first are carried over as turns away from rest."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import body
import lib

NAMES = ['moves']
UAL1 = os.path.join(lib.RAW, 'anim', 'ual1', 'Animation Library[Standard]', 'Unreal Engine', 'AL_Standard.fbx')
FROM1 = ['Idle_Loop', 'Walk_Loop', 'Walk_Formal_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Roll', 'Sword_Attack', 'Sword_Idle', 'Hit_Chest', 'Hit_Head', 'Death01', 'Spell_Simple_Shoot',
         'Spell_Simple_Enter', 'Interact', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Crouch_Idle_Loop', 'Punch_Cross', 'Push_Loop', 'Fixing_Kneeling']
FROM2 = ['Idle_Lantern_Loop', 'Sword_Regular_A', 'Sword_Regular_A_Rec', 'Sword_Regular_B', 'Sword_Regular_B_Rec', 'Sword_Regular_C', 'Sword_Regular_Combo', 'Sword_Block', 'Sword_Dash_RM',
         'Shield_OneShot', 'Hit_Knockback', 'LayToIdle', 'Melee_Hook', 'Melee_Hook_Rec', 'OverhandThrow', 'TreeChopping_Loop', 'Zombie_Idle_Loop', 'Zombie_Walk_Fwd_Loop', 'Zombie_Scratch', 'Consume', 'Chest_Open']
MOVES = ('root', 'pelvis')      # bones that travel as well as turn


def clean(name):
    return name.split('|')[-1]


def main():
    lib.reset()
    bpy.context.scene.render.fps = 30              # the importers turn seconds into frames at this rate
    bpy.ops.import_scene.gltf(filepath=body.UAL2)
    dst = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    for a in list(bpy.data.actions):
        if clean(a.name) in FROM2:
            a.name = clean(a.name)
            a.use_fake_user = True
        else:
            bpy.data.actions.remove(a)
    have = set(bpy.data.actions)
    if hasattr(bpy.ops.wm, 'fbx_import') and bpy.app.version >= (5, 0, 0):
        bpy.ops.wm.fbx_import(filepath=UAL1)
    else:
        bpy.ops.import_scene.fbx(filepath=UAL1)
    src = next(o for o in bpy.data.objects if o.type == 'ARMATURE' and o is not dst)
    order = [b.name for b in dst.data.bones]
    known = {n for n in order if n in src.data.bones}                 # the first pack has no fingertip bones
    rs = {n: src.matrix_world @ src.data.bones[n].matrix_local for n in known}
    rd = {n: dst.data.bones[n].matrix_local.copy() for n in order}
    parent = {n: (dst.data.bones[n].parent.name if dst.data.bones[n].parent else None) for n in order}
    for old in [a for a in bpy.data.actions if a not in have]:
        name = clean(old.name)
        if name not in FROM1:
            continue
        src.animation_data.action = old
        if old.slots:
            src.animation_data.action_slot = old.slots[0]
        f0, f1 = (int(v) for v in old.frame_range)
        rot = {n: [] for n in order}
        loc = {n: [] for n in MOVES}
        for f in range(f0, f1 + 1):
            bpy.context.scene.frame_set(f)
            pose = {}
            for n in order:
                if n in known:
                    pose[n] = (src.matrix_world @ src.pose.bones[n].matrix) @ rs[n].inverted() @ rd[n]
                else:
                    pose[n] = pose[parent[n]] @ rd[parent[n]].inverted() @ rd[n]
                local = (rd[parent[n]].inverted() @ rd[n]).inverted() @ pose[parent[n]].inverted() @ pose[n] if parent[n] else rd[n].inverted() @ pose[n]
                q = local.to_quaternion()
                if rot[n] and rot[n][-1].dot(q) < 0:
                    q.negate()
                rot[n].append(q)
                if n in loc:
                    loc[n].append(local.to_translation())
        new = bpy.data.actions.new(name + '_')
        slot = new.slots.new('OBJECT', dst.name)
        curves = new.layers.new('moves').strips.new(type='KEYFRAME').channelbag(slot, ensure=True).fcurves
        frames = np.arange(1, f1 - f0 + 2, dtype=np.float32)
        for path, table, k in (('rotation_quaternion', rot, 4), ('location', loc, 3)):
            for n, vals in table.items():
                for i in range(k):
                    c = curves.new(f'pose.bones["{n}"].{path}', index=i)
                    c.keyframe_points.add(len(frames))
                    c.keyframe_points.foreach_set('co', np.stack([frames, [v[i] for v in vals]], 1).astype(np.float32).ravel())
                    c.update()
        new.use_fake_user = True
        have.add(new)
    for a in list(bpy.data.actions):
        if a not in have:
            bpy.data.actions.remove(a)
    for a in bpy.data.actions:
        a.name = a.name.rstrip('_')
    for o in list(bpy.data.objects):
        if o is not dst:
            bpy.data.objects.remove(o)
    lib.activate(dst)
    path = os.path.join(lib.TMP, 'moves.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True,
                              export_optimize_animation_size=True, export_anim_single_armature=True, export_reset_pose_bones=True, export_def_bones=False, export_materials='NONE')
    print('FORGE moves:', len(bpy.data.actions), 'clips')


main()
