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

## Charge

Art (`art/backdrops`, `art/icons`), the 3D models (`models/pieces.glb`), sounds and music, levels and rules come from this repository's Godot game in `game/charge/` and `game/cores/`; `tools/prepare-assets.mjs` copies them in at build time. See `game/charge/README.md` for where those came from.

## Fonts and libraries

- Fredoka, © 2016 The Fredoka Project Authors, SIL Open Font License 1.1 (`game/charge/fonts/OFL.txt`).
- [three.js](https://threejs.org) (MIT), [postprocessing](https://github.com/pmndrs/postprocessing) (zlib), [Vite](https://vite.dev) (MIT).
- Chart tools: librosa (ISC), NumPy (BSD), soundfile (BSD), matplotlib (PSF-based).
