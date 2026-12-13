# Sources and credits

Everything in `arcade/` is original to this repository, except what is listed here.

## Pulse music

Five instrumentals made for Pulse with ElevenLabs Music (ElevenLabs Creative flow `lVAswKpUWNyc8V01TWxi`), one take each, trimmed and saved as `public/pulse/songs/<id>.mp3`. Charts were then made from the audio by `tools/beatmap/make_charts.py`.

| Song | Genre | BPM | Generation id |
|---|---|---|---|
| Neon Drive (`neon_drive`) | Synthwave | 100 | `G6BoizTjUPjb0asrkGvM` |
| Starlight Run (`starlight_run`) | Electro-pop | 124 | `NTOwqX6Orz6wMrTiOYDA` |
| Overdrive (`overdrive`) | Electro house | 128 | `5MPkziL2MjMXhzAELWkI` |
| Bloom (`bloom`) | Future bass | 150 | `stpsudiweLvddJYXRLZ9` |
| Circuit Breaker (`circuit_breaker`) | Drum & bass | 174 | `xCWClTbZav1rFMvTPyze` |

Prompts, word for word:

- **Neon Drive**: Instrumental synthwave at a steady 100 BPM in 4/4: punchy gated-reverb snare on 2 and 4, four-on-the-floor kick, driving pulsing analog bass in eighth notes, bright retro lead synth hook, shimmering arpeggios and warm pads. Clear sections: 8-bar intro with drums, build, a big energetic chorus, a short breakdown, a second bigger chorus, clean ending. Constant tempo throughout, crisp modern production, no vocals.

- **Starlight Run**: Instrumental upbeat electro-pop at a steady 124 BPM in 4/4: tight punchy kick and crisp claps, bouncy plucked synth hook, sparkling bell melody, funky synth bass, bright sidechained chords. Clear sections: short intro, rising build with snare roll, euphoric catchy drop, breakdown with melody, final bigger drop, clean ending. Constant tempo throughout, polished modern production, no vocals.

- **Overdrive**: Instrumental energetic electro house at a steady 128 BPM in 4/4: hard four-on-the-floor kick, sharp claps, offbeat open hi-hats, gritty saw-wave lead riff, rolling bassline, big stabs. Clear sections: drum intro, tense build with risers and snare roll, powerful drop, short breakdown, second even bigger drop, clean ending. Constant tempo throughout, loud punchy club production, no vocals.

- **Bloom**: Instrumental future bass at a steady 150 BPM in 4/4: lush detuned supersaw chords with wobbling volume swells, crisp trap hi-hat rolls, punchy kick and huge snare, playful vocal-chop-style synth lead made from synths only, glittering chimes. Clear sections: dreamy intro, build with rising snare, colourful emotional drop, soft breakdown, final drop, clean ending. Constant tempo throughout, bright modern production, no vocals.

- **Circuit Breaker**: Instrumental high-energy liquid drum and bass at a steady 174 BPM: fast crisp breakbeat drums with sharp snare on 2 and 4, deep rolling reese bass, soaring synth lead melody, atmospheric pads and stabs. Clear sections: atmospheric intro with filtered drums, build, intense full drop, short breakdown, second drop, clean ending. Constant tempo throughout, crisp modern production, no vocals.

## Pulse sound effects

`public/pulse/sfx/` (click, whoosh, fever, miss, stamp, fanfare): ElevenLabs Sound Effects, flow `a3jWEMMf8VoLngka5D3J`. The note-hit tick is synthesised in the browser with Web Audio.

## Skyline Rush music and sound effects

Music: `public/racer/music/skyline.mp3`, ElevenLabs Music (flow `lVAswKpUWNyc8V01TWxi`, generation `0xC7jVG9vOZe9nIZPXFd`), one take. It measures 143.55 BPM; the game loops bars 8 to 64. Prompt, word for word:

> Instrumental driving darksynth / outrun at a steady 140 BPM in 4/4: relentless punchy kick, huge gated snare on 2 and 4, fast sixteenth-note pulsing analog bass, aggressive detuned saw lead hook, soaring arpeggios, night-highway racing energy. Clear sections: short drum intro, rising build, big high-speed main theme, short breakdown with arpeggios, bigger final theme, ending that can loop. Constant tempo throughout, loud polished modern production, no vocals.

Effects: `public/racer/sfx/`, ElevenLabs Sound Effects (flow `a3jWEMMf8VoLngka5D3J`), one take each:

| File | Generation id | Prompt |
|---|---|---|
| `boost.mp3` | `OnAHOS2TSoZkyczBiJHQ` | Futuristic hover car turbo boost: punchy electric whoosh with a rising synth zap and jet roar, short, video game |
| `crash.mp3` | `9z9x8QzwXSdcufCRmyw7` | Sci-fi hover car crash into a neon barrier: heavy metallic impact with electric shatter and glass crackle, short, video game |
| `pickup.mp3` | `UbhwUhFNkmqqk5ywpCtT` | Bright short energy cell pickup chime, sparkling synth blip going up, video game collectible, very short |
| `whoosh.mp3` | `IMpqp72inIiaPsyahuxy` | Fast close pass whoosh of a car zooming past at high speed, airy doppler swoosh, short, video game near miss |
| `gameover.mp3` | `4t6DjVw6kFhhtvKCKu29` | Video game over sting: descending synthwave power-down with a soft final low hit, short, retro arcade |

The countdown beeps and the engine hum are synthesised in the browser with Web Audio. Everything you see in Skyline Rush (car, road, city, effects) is drawn by code; there are no image or model files.

## Fuse music and sound effects

Music: `public/fuse/music/fuse.mp3`, ElevenLabs Music (flow `lVAswKpUWNyc8V01TWxi`, generation `FuZDAr2jdLfXldVDQcD4`), one take. It measures 128 BPM with the first beat at 0.735 s; the game loops bars 5 to 60 (8.235 s to 113.235 s). Prompt, word for word:

> Instrumental bouncy electro-funk arcade battle music at a steady 128 BPM in 4/4: punchy kick and snappy claps, slap-style synth bass groove, playful staccato synth lead hook, bright chiptune-flavoured arpeggios, funky brass-like synth stabs, cheeky and mischievous energy for a party bomb battle game. Clear sections: short drum intro, groove, catchy main theme, short breakdown with arpeggios, bigger final theme, ending that can loop. Constant tempo throughout, crisp polished modern production, no vocals.

Effects: `public/fuse/sfx/`, ElevenLabs Sound Effects (flow `a3jWEMMf8VoLngka5D3J`, model `eleven_text_to_sound_v2`), one take each, trimmed and faded with ffmpeg:

| File | Generation id | Prompt |
|---|---|---|
| `boom.mp3` | `qcjrRsO8MBg5LPlCNEtf` | Cartoon video game bomb explosion: punchy deep boom with a bright crackling burst and short debris tail, satisfying and chunky, not too long |
| `place.mp3` | `7AdppYvbo4r3JTw8lN3e` | Placing a round toy bomb on a floor in a video game: soft rubbery thunk with a tiny fuse ignition hiss, very short |
| `pickup.mp3` | `jmewRSOoih6iJVu64lFZ` | Video game power-up collected: bright bouncy rising synth arpeggio with a sparkle, cheerful, very short |
| `ko.mp3` | `aGSaf9dVkgMBriDCDFXm` | Cute robot character knocked out in a video game: electric zap, comedic descending boing and a small pop, short |
| `win.mp3` | `EoeXlvImm6O9VBBGmhbH` | Video game round victory jingle: short triumphant funky synth brass fanfare with a sparkle at the end, about three seconds |
| `crate.mp3` | `6Y32xvHAAQWUMQcJtIIA` | Wooden crate smashed apart in a video game: quick crunchy splintering crack with a light rattle, very short |

The countdown, alarm, kick and shield blips are synthesised in the browser with Web Audio. Everything you see in Fuse (the Fuselings, arenas, bombs, power-up icons, effects) is drawn by code; there are no image or model files. Fuse is an original game in the bomb-arena genre; its names, characters and look are its own.

## Glowguard music and sound effects

Music: `public/guard/music/guard.mp3`, ElevenLabs Music (flow `lVAswKpUWNyc8V01TWxi`, generation `GQ12ckJtD97DebpGBeJc`, model `eleven_music_v1`), one take, cut to 120 s. It measures 96 BPM with a beat at 10.105 s; the game loops 40 bars from there (10.105 s to 110.06 s), before the ending. Prompt, word for word:

> Instrumental heroic sci-fi strategy battle music at a steady 120 BPM in 4/4, about two minutes: driving electronic drums with tight snare, pulsing synth bass ostinato, bold cinematic synth brass melody, shimmering arpeggios and glassy pads, a sense of defending a glowing fortress against waves of invaders, determined and uplifting rather than dark. Clear sections: short intro with arpeggio, steady groove, main heroic theme, short tense breakdown, bigger final theme, ending that can loop. Constant tempo throughout, polished modern game soundtrack production, no vocals.

Effects: `public/guard/sfx/`, ElevenLabs Sound Effects (flow `a3jWEMMf8VoLngka5D3J`, model `eleven_text_to_sound_v2`), one take each, trimmed and faded with ffmpeg:

| File | Generation id | Prompt |
|---|---|---|
| `bolt.mp3` | `c3PwHaW37h05vrqVECxr` | Sci-fi defense turret firing a single quick energy bolt: crisp punchy laser pew with a short electric snap, video game, very short |
| `arc.mp3` | `84Gxu4Iwp6CIuOEcBYyd` | Tesla coil chain lightning zap in a video game: sharp crackling electric arc burst jumping between targets, short |
| `blast.mp3` | `EIkyrg8dcalWOfKfrnJZ` | Sci-fi mortar shell impact explosion in a tower defense game: deep punchy thump with a bright energy burst and short crackle tail, short |
| `beam.mp3` | `Jr831M8isS4ASFiNxHL3` | Powerful sniper laser beam shot in a sci-fi game: charged high-pitched energy whine releasing into a searing beam crack, short |
| `build.mp3` | `twUvuCZCczzZU90GeQpk` | Building a sci-fi defense tower in a video game: quick mechanical assembly clunk and whirr with a bright power-up chime at the end, short |
| `pop.mp3` | `0s0BKWN6jxdlhCZNaSjP` | Small glitchy digital creature destroyed in a video game: quick bitcrushed pop and fizzle with a tiny sparkle, very short |
| `leak.mp3` | `OI0ZFnRNTaHdKSSyPE9P` | Base core taking damage in a tower defense game: heavy warning alarm thud with a glassy crack and electric buzz, short |
| `wave.mp3` | `rNR9WNgCGhgjXaEIUHXH` | Incoming enemy wave warning in a sci-fi strategy game: deep rising synth horn blast with a pulsing alarm, about two seconds |
| `win.mp3` | `6VixBe1De52qIEPllaXz` | Video game level victory fanfare: short triumphant orchestral synth brass flourish with sparkling chimes, about three seconds |
| `lose.mp3` | `9TxLXEX3MmEc6QvZZqpd` | Video game defeat sting: slow descending dark synth power-down with a low final boom, about three seconds |

The menu ticks are synthesised in the browser with Web Audio. The towers, creatures, gate, core, trees, effects and map thumbnails in Glowguard are modelled or drawn in code; the textures, sky lighting and props are CC0 Poly Haven assets (see "Glowguard art" below). Glowguard is an original game in the tower-defence genre; its names, creatures, maps and look are its own.

## Charge

Art (`art/backdrops`, `art/icons`), the 3D models (`models/pieces.glb`), sounds and music, levels and rules come from this repository's Godot game in `game/charge/` and `game/cores/`; `tools/prepare-assets.mjs` copies them in at build time. See `game/charge/README.md` for where those came from.

## Icons and previews

The app icons (`public/icons/`) are drawn from an SVG in `tools/make-icons.cjs`. The gallery posters and link-preview images are screenshots of the games, taken by `tools/capture-posters.cjs`.

## Fonts and libraries

- Fredoka, © 2016 The Fredoka Project Authors, SIL Open Font License 1.1 (`game/charge/fonts/OFL.txt`).
- [three.js](https://threejs.org) (MIT), [postprocessing](https://github.com/pmndrs/postprocessing) (zlib), [Vite](https://vite.dev) (MIT).
- Chart tools: librosa (ISC), NumPy (BSD), soundfile (BSD), matplotlib (PSF-based).

## Glowguard art (CC0, Poly Haven)

The island, road, cliffs, stone, metal and wood surfaces, the sky lighting for each map, and the rocks, plants and camp props come from [Poly Haven](https://polyhaven.com), all **CC0 1.0** (public domain, no attribution required; credited here anyway). The towers, enemies, gate, core and trees are modelled in code (`src/guard/look.js`) and dressed in these textures.

- `tools/assets/assets.json` lists what is used; `tools/assets/fetch.mjs` downloads it (urls and md5s are recorded in `tools/assets/assets.lock.json`), and `tools/assets/optimize.mjs` writes the game files: textures as WebP in `public/guard/tex/`, skies as 512×256 HDR in `public/guard/env/`, props simplified, with 256 px WebP textures and meshopt compression, in `public/guard/models/props.glb`.
- Diffuse textures are made a little more saturated (and the stone brighter) for the stylised look.

| Kind | Used as | Poly Haven asset |
|---|---|---|
| texture | `grass` | [leafy_grass](https://polyhaven.com/a/leafy_grass) |
| texture | `sand` | [coast_sand_01](https://polyhaven.com/a/coast_sand_01) |
| texture | `soil` | [red_laterite_soil_stones](https://polyhaven.com/a/red_laterite_soil_stones) |
| texture | `cobble` | [cobblestone_floor_04](https://polyhaven.com/a/cobblestone_floor_04) |
| texture | `pave` | [cobblestone_floor_03](https://polyhaven.com/a/cobblestone_floor_03) |
| texture | `cliff` | [cliff_side](https://polyhaven.com/a/cliff_side) |
| texture | `stone` | [rock_wall_08](https://polyhaven.com/a/rock_wall_08) |
| texture | `metal` | [blue_metal_plate](https://polyhaven.com/a/blue_metal_plate) |
| texture | `wood` | [brown_planks_05](https://polyhaven.com/a/brown_planks_05) |
| hdri | `valley` | [qwantani_late_afternoon_puresky](https://polyhaven.com/a/qwantani_late_afternoon_puresky) |
| hdri | `rivers` | [kloppenheim_06_puresky](https://polyhaven.com/a/kloppenheim_06_puresky) |
| hdri | `spiral` | [quarry_01_puresky](https://polyhaven.com/a/quarry_01_puresky) |
| hdri | `crossfire` | [qwantani_dusk_2_puresky](https://polyhaven.com/a/qwantani_dusk_2_puresky) |
| model | `rock_a` | [rock_07](https://polyhaven.com/a/rock_07) |
| model | `rock_b` | [rock_09](https://polyhaven.com/a/rock_09) |
| model | `shrub` | [shrub_04](https://polyhaven.com/a/shrub_04) |
| model | `bush` | [shrub_03](https://polyhaven.com/a/shrub_03) |
| model | `fern` | [fern_02](https://polyhaven.com/a/fern_02) |
| model | `stump` | [tree_stump_01](https://polyhaven.com/a/tree_stump_01) |
| model | `crate` | [wooden_crate_01](https://polyhaven.com/a/wooden_crate_01) |
| model | `barrels` | [wooden_barrels_01](https://polyhaven.com/a/wooden_barrels_01) |
| model | `lantern` | [wooden_lantern_01](https://polyhaven.com/a/wooden_lantern_01) |
| model | `succulent` | [crystalline_iceplant](https://polyhaven.com/a/crystalline_iceplant) |
