#!/bin/sh
# Photographs the whole hall, one picture at a time (about an hour on an M4 Pro). Usage, from the repo root: sh tools/forge/museum.sh [view ...]
# Then: tools/forge/.raw/venv/bin/python tools/forge/museum_pack.py
shot() { t=$(date +%s); blender -b --factory-startup -P tools/forge/museum_shoot.py -- "$@" 2>&1 | grep -E "rror:|line [0-9]+,"; echo "$* : $(( $(date +%s) - t )) s"; }
for v in ${@:-wide race guard fuse pulse paintball wide_tall race_tall guard_tall fuse_tall pulse_tall paintball_tall}; do
  shot plate $v behind 100 ${SAMPLES:-256}
  shot plate $v front 100 ${SAMPLES:-256}
  shot matte $v
  shot haze $v
done
