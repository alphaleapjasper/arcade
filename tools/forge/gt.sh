#!/bin/sh
# Rebuilds the race car from the donor: model, paint maps, liveries, baked and compressed parts.
cd "$(dirname "$0")/../.." || exit 1
R=tools/forge/.raw; say() { grep -E "FORGE|Error|Traceback|line [0-9]"; }
[ "$1" = parts ] || { blender -b --factory-startup -P tools/forge/gt.py 2>&1 | say; blender -b $R/car/gt.blend -P tools/forge/gt_export.py -- paint 2>&1 | say; $R/venv/bin/python tools/forge/livery.py; }
blender -b $R/car/gt_uv.blend -P tools/forge/gt_export.py -- parts 2>&1 | say
for n in gt gt_near gt_far; do npx -y @gltf-transform/cli meshopt $R/build/$n.glb public/realm/gt/$n.glb > /dev/null 2>&1 & done; wait; ls -la public/realm/gt | awk '{s+=$5} END {print s/1e6 " MB of car"}'
