# Chromafront

Run `npm run dev` from the arcade root and open `/paintball/`. Deploy starts the last selected mode and marker. Loadout & mode lets you choose a different match.

## Arcade hall

Chromafront has separate landscape and portrait views. The [Blender exhibit](../../tools/forge/museum_paintball.py) builds the visor, paint strike, paintballs and stand and imports the carbine from `public/paintball/mesh/markers.glb`. The hall and game share the same Anton font. The stand plays the Turbine Hall ambience loop.

With the forge sources and visitors in place, rebuild the hall and export both perspectives of the stand and entrance from the repository root.

```sh
blender -b --factory-startup -P tools/forge/museum.py
sh tools/forge/museum.sh paintball paintball_tall wide wide_tall
tools/forge/.raw/venv/bin/python tools/forge/museum_pack.py paintball paintball_tall wide wide_tall
```

## Foundry Yard

The three connected lanes pass through Turbine Hall, the central yard and the loading dock. The catwalk and raised dock give players a second line of sight over the ramps. The two shipping containers are open at both ends.

| Mode | Objective |
| --- | --- |
| Conquest | Hold a majority of A, B and C to drain the other side’s 120 tickets. Tags also cost a ticket. The team with more tickets after four minutes wins. |
| Elimination | First team to 30 tags, or most tags after three and a half minutes. |
| Free roam | Explore solo, try each marker and inspect lighting without a clock or bots. |

Team matches are local, with one player and eleven bots. Simulation runs at a fixed 60 Hz. Rendering speed depends on the device. Each marker tracks its own hopper between swaps.

| Input | Action |
| --- | --- |
| WASD, mouse | Move and turn |
| Left and right mouse buttons | Fire and aim |
| 1, 2, 3 | Carbine, marksman and SMG |
| Shift, C, Space | Sprint, crouch or slide, jump |
| R, Q | Reload and throw a paint grenade |
| F, G, H | Toggle flashlight, bounced lighting and HUD |
| Hold Tab, Esc | Scoreboard and pause |

Chromafront runs on computers and tablets. At phone size it still takes about 630 MB of graphics memory and a 44 MB download, so a phone is told so on the loading screen and offered the link to send ([device check](../../src/shared/device.js)).

On a tablet, move with the left stick, drag on the right to aim and tap the action buttons. Push the stick fully forward to sprint.

## Loading

The page opens on a poster ([`src/loading/paintball.js`](../../src/loading/paintball.js)): Ember's paint pushes across Cobalt's half and takes flags A, B and C as the arena downloads and its pipelines compile. The menu follows when the arena is ready.

## Sound

Under Settings → Audio, adjust Markers & impacts, Movement & gear and Ambience. Release a slider to hear a sample. The levels and mute switch persist across visits.

In free roam, walk through the puddle in Turbine Hall, climb the steel ramp and fire the same marker outside in the yard to hear the different surfaces and room reflections. Headphones make it easier to locate nearby players, incoming paintballs and the turbine. See the [audio credits](paintball-audio.md) for the source clips and mix details.

## Lighting and assets

The lighting workflow draws on [Building Afterlight with Astra](https://developers.openai.com/blog/building-afterlight-with-astra). The static architecture uses separate sky and indirect lightmaps. A probe volume supplies local lighting for the first-person marker and exposure estimates. The direct sun and shadows are rendered live. On higher tiers a reflected camera renders wet floors. Layer 2 excludes the floors and first-person model from that pass. WebGPU adds temporal anti-aliasing and screen-space indirect lighting at those tiers. Low quality skips these passes.

The picture is printed through an ACES film curve with contact shadows and rim light (`src/realm/lens.js`, shared with the other rebuilt games). Blocks have rounded edges, and cracks, rust, oil and torn posters are flat decals on existing faces (`stains()` in `src/paintball/detail.js`), so cover and collisions are unchanged.

For a repeatable view, open `/paintball/?mode=roam&cam=hall&tier=2`. Click to capture the mouse, then press H to hide the HUD. Other camera presets include `yard`, `dock`, `catwalk` and `puddle`. Add `&exp=fixed` for comparisons with G. The first launch on a new graphics driver may take longer while rendering pipelines compile.

See [art sources and generation prompts](paintball-art.md). To rebuild the meshes use `blender -b -P tools/forge/paintball_forge.py` and `blender -b -P tools/forge/paintball_operator.py` with the existing forge inputs.

Rebake after changing static occluders, the lightmap layout or sun direction in `src/paintball/arena.js`. Run these commands from the repository root with a C++17 compiler and ImageMagick available.

```sh
node tools/gi-baker/export-scene.mjs
build_dir=tools/gi-baker/.build
clang++ -O3 -std=c++17 -pthread tools/gi-baker/bake.cpp -o "$build_dir/bake"
(cd "$build_dir" && ./bake scene.json . 256)
for map in lm_sky lm_bounce
do
  magick -size 1024x1024 -depth 8 "rgba:$build_dir/$map.rgba" "PNG32:public/paintball/gi/$map.png"
done
cp "$build_dir/probes.bin" public/paintball/gi/
```

Run `node --test tests/paintball-*.test.js` for the deterministic simulation checks. The browser accepts `?autoplay&mode=tdm&seed=15&timescale=8` for an accelerated AI match. Autoplay and camera presets skip profile rewards.
