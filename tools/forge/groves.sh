#!/bin/sh
# Renders every tree under every mood, one at a time: each scan needs several gigabytes. Finished ones are skipped.
cd "$(dirname "$0")/../.." || exit 1
for m in ${1:-evening rain day}; do for t in fir_a fir_b fir_c small broad pine scrub; do
  [ -f "tools/forge/.raw/groves/$m/$t.json" ] && continue
  nice -n 5 blender -b --factory-startup -P tools/forge/groves.py -- $t $m 2>&1 | grep -E "FORGE|Error|Traceback|line [0-9]"
done; done
