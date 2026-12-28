# Sources and credits

Everything in the Arcade is original to this repository, except what is listed here.

## Chromafront sound effects

Sound effects by [ElevenLabs](https://elevenlabs.io/sound-effects). The files in `public/paintball/sfx/` combine edited public library effects with original sound design. See the [audio credits and individual sources](docs/gdd/paintball-audio.md).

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

The countdown, alarm, kick and shield blips are synthesised in the browser with Web Audio. In the original Fuse (`fuse/index.html`), everything you see (the Fuselings, arenas, bombs, power-up icons, effects) is drawn by code; there are no image or model files. Fuse is an original game in the bomb-arena genre; its names, characters and look are its own.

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

The menu ticks are synthesised in the browser with Web Audio. The towers, creatures, gate, core, trees, effects and map thumbnails in Glowguard are modelled or drawn in code, and so are the textures, skies and props (see "Art made in code" below). Glowguard is an original game in the tower-defence genre; its names, creatures, maps and look are its own.

## Icons and previews

The app icons (`public/icons/`) are drawn from an SVG in `tools/make-icons.cjs`. The hall's stills and its link preview are taken from the page by `tools/capture-posters.cjs`; its cards and big-screen pictures are shots from the rebuilt games.

## Fonts and libraries

- Fredoka, © 2016 The Fredoka Project Authors, SIL Open Font License 1.1 (`charge-ios/fonts/OFL.txt`).
- [three.js](https://threejs.org) (MIT), [postprocessing](https://github.com/pmndrs/postprocessing) (zlib), [Vite](https://vite.dev) (MIT).
- Chart tools: librosa (ISC), NumPy (BSD), soundfile (BSD), matplotlib (PSF-based).

## Art made in code

Every game's 3D look is built in code at load time; no models or textures are downloaded:

- surfaces (grass, soil, sand, cobble, paving, stone, rock, bark, planks, painted and bare metal, asphalt, concrete, ice, leaves) are noise shaders baked on the GPU into colour, normal and roughness maps (`src/shared/proc/textures.js`);
- skies and the image-based lighting that metal and glass reflect come from a sky shader run through PMREM (`src/shared/proc/sky.js`);
- rocks, trees, grass and bevelled parts come from `src/shared/proc/shapes.js`; particles, trails, shockwaves, fireballs and scorch marks from `src/shared/proc/fx.js`.

## The rebuild (`public/realm/`)

Everything here is CC0 (public domain) or OFL, except the race car's starting shape, which is CC BY 4.0. The exact list is in `tools/forge/sources.json`; `tools/forge/` turns the originals into the files the games load.

| What | Source | Licence |
|---|---|---|
| Scanned materials, rocks, plants, trees, cliffs and the dusk sky | [Poly Haven](https://polyhaven.com) | CC0 |
| The human body under the characters | [Blender human base meshes](https://www.blender.org/download/demo-files/) v1.4.1 | CC0 |
| Character movement | Quaternius, [Universal Animation Library](https://opengameart.org/content/universal-animation-library) and [2](https://opengameart.org/content/universal-animation-library-2) | CC0 |
| The shell the race car was cut from | Car Concept by Eric Chadwick, © 2024 Darmstadt Graphics Group GmbH, from the [Khronos glTF Sample Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept). Rebuilt as a GT racer: rescaled, cut open, logos removed, with new aero, lights, wheels, cockpit, driver and paint (`tools/forge/gt.py`) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Skies, trees, tarmac, gravel and leaf litter at the circuit | [Poly Haven](https://polyhaven.com) | CC0 |
| Pulse's crowd: body meshes | [Blender Studio human base meshes](https://download.blender.org/demo/asset-bundles/human-base-meshes/) | CC0 |
| Pulse's crowd: skeleton | Quaternius Universal Animation Library, via [OpenGameArt](https://opengameart.org) | CC0 |
| Fuse's four rooms: their photographs and light, table tops, tiles, rug, tools, kitchen things, toys and garden things | [Poly Haven](https://polyhaven.com) | CC0 |
| The hall: concrete, oak, soil, tiles, corten, asphalt, rocks, ferns, roots and the old tree (`island_tree_02`) | [Poly Haven](https://polyhaven.com) | CC0 |
| The hall's visitors: body meshes and skeleton as in Pulse's crowd | see above | CC0 |
| Barlow typeface | [Google Fonts](https://github.com/google/fonts/tree/main/ofl/barlow) | SIL OFL 1.1 (`src/realm/Barlow-OFL.txt`) |
| Barlow Condensed and Saira Extra Condensed typefaces | [Google Fonts](https://github.com/google/fonts) | SIL OFL 1.1 (`src/realm/BarlowCondensed-OFL.txt`, `SairaExtraCondensed-OFL.txt`) |
| Lettering on the liveries and boards: Racing Sans One, Archivo Black, Audiowide, Krona One, Russo One | [Google Fonts](https://github.com/google/fonts) | SIL OFL 1.1, used in pictures only |
| Marcellus typeface | [Google Fonts](https://github.com/google/fonts/tree/main/ofl/marcellus) | SIL OFL 1.1 (`src/realm/Marcellus-OFL.txt`) |
| Chakra Petch typeface | [Google Fonts](https://github.com/google/fonts/tree/main/ofl/chakrapetch) | SIL OFL 1.1 (`src/realm/ChakraPetch-OFL.txt`) |
| Tilt Neon typeface | [Google Fonts](https://github.com/google/fonts/tree/main/ofl/tiltneon) | SIL OFL 1.1 (`src/realm/TiltNeon-OFL.txt`) |
| Lilita One typeface | [Google Fonts](https://github.com/google/fonts/tree/main/ofl/lilitaone) | SIL OFL 1.1 (`src/realm/LilitaOne-OFL.txt`) |

The temple, bronzes, armour, weapons and creatures are our own, modelled in code (`tools/forge/arch.py`, `chars.py`, `garden.py`, `gloom.py`, `elder.py`, `beacon.py`, `gt.py`, `gt_cabin.py`, `circuit.py`, `ringside.py`, `club.py`, `toys.py`). Every racing team and sponsor is invented. The sound is made in the browser (`src/glowguard/sound.js`, `src/circuit/engine.js`).
