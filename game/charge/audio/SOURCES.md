# Sound effects

All 18 made with ElevenLabs Sound Effects (`eleven_text_to_sound_v2`) on the **Starter** plan, which includes a commercial licence. The two earlier free-plan files were replaced. Two takes of each were generated; the one used was picked by length, clean start and loudness, not by ear, so listen and swap any you dislike.

ElevenLabs canvas with every take: flow `OM1zbpRk6hKp3wyfG8jz`. Cost: 36 takes at about 17 credits each, about 612 credits.

Processing: silence trimmed, cut to the length cap below with a short fade-out, loudness matched to -16 LUFS, mono, 44.1 kHz, Ogg Vorbis:

```
ffmpeg -i take.mp3 -af "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse" trimmed.wav
ffmpeg -i trimmed.wav -af "atrim=0:CAP,afade=t=in:d=0.004,afade=t=out:st=CAP-0.08:d=0.08,loudnorm=I=-16:TP=-1.5:LRA=11" -ac 1 -ar 44100 -c:a libvorbis -q:a 5 name.ogg
```

To swap a sound, download the other take (or a new one) from the canvas, run it through the same two commands, and replace the file here. Any missing file falls back to a short tone made in code (`scripts/autoload/sfx.gd`).

| File | Prompt | Take used | Other take | Length cap |
|---|---|---|---|---|
| `pop.ogg` | Soft glossy bubble pop, short bright transient, clean, close-mic | iEpNVvZKLDupZx032Vd2 | rkx9gpR9vCsgwaK8M7iu | 0.35 s |
| `charge.ogg` | Tiny soft electric blip, short rising tone, close-mic | WzGZjqJnJBaL3eUplmc4 | es8suEngqwz6mBsemWsi | 0.35 s |
| `nova.ogg` | Bright electric laser zap sweeping across, short sci-fi whoosh | 7TXMG0iPMYFYX4nA7shY | MW50rPq3s9uVRu4ra432 | 1.2 s |
| `prism.ogg` | Sparkling crystal chimes cascade, magical shimmer burst | 5DZMaHkyHiQxlCd1dJ2j | 27JaXx0BTVBT5iTTtxfp | 1.6 s |
| `stone_hit.ogg` | Small rock chipping, short dry crack, close-mic | nPDpRgW7CUr29Dvzapc7 | PgcaMbBV5P9rhyvejcEZ | 0.4 s |
| `stone_break.ogg` | Stone block crumbling into pebbles, crunchy short break | r86iwMaL3MygVlufzVMm | sAwjRWZCLmZCWCy8hSDS | 1.3 s |
| `ice_crack.ogg` | Ice cube cracking, sharp crisp crack | Cqax0TT86kyzxr0AMowb | j7JvO0Ma7VskuRUZooPH | 0.6 s |
| `ice_break.ogg` | Thin ice shattering, bright glassy tinkle | zKbaD3R4wyJKda0klzZ3 | csyAGwSOpVqAVNVol9GH | 0.9 s |
| `spark.ogg` | Bright magical collect chime, sparkly rising ding | xlLUoFBikkpNtX7rMxIW | 2H4RTfSFJL71theIk0aI | 1.0 s |
| `smog_clear.ogg` | Soft puff of air dispersing smoke, gentle whoosh | uCNViV4HGFLxY3IAeWBQ | E63gwE6mb8M6Vgmmm67X | 1.0 s |
| `smog_spread.ogg` | Short low bubbling goo squelch | sVcvnoOijS7ZvpQrtoYT | EIpl9V7B1lINp1E8EsVh | 0.7 s |
| `special.ogg` | Quick rising magical power-up swell with sparkles | MBgTHQM2D8xcEafGUonu | VKeu4X9YDHomV4Ku0inI | 1.0 s |
| `win.ogg` | Short cheerful victory jingle, bright marimba and bells, celebratory | LdXNV301ReoEZ7GJ48vb | kFCToD7iXvuuelVWYELK | 2.5 s |
| `lose.ogg` | Short gentle descending marimba notes, soft disappointment | wXoJGCO2i4r7W7N2HWR4 | szpa3wsDExSlgBIWZ7rT | 2.5 s |
| `click.ogg` | Soft rounded plastic button click, UI tap | aZ2x5MJeHOzjJKuQf3Cm | Q3R1gtGUHnIh1MuLyaU3 | 0.2 s |
| `star.ogg` | Single bright twinkle chime, crystal ding | tK8HOg4rDLaGNGutPD1T | tGncoSODVK8Em7tSmwQw | 0.8 s |
| `chest.ogg` | Wooden treasure chest creaking open with a magical sparkle | jKM8nPpNfRfYXzGz4ABV | I188odWVIsNZ96e8YWmQ | 1.5 s |
| `hammer.ogg` | Cartoon wooden mallet smack, punchy thump | Sp0Wyzd7uKTrKIBcr9al | CkHgJWHlgtQhbNbG3IWM | 0.8 s |

# Background music

Six instrumental tracks made with ElevenLabs Music (`eleven_music_v2_5`) on the Starter plan, one take each (900 credits a take, 5,400 in all). ElevenLabs canvas: flow `E40tjlQWt5KJw8n4pSaV`.

Every track was also run through ElevenLabs speech-to-text to check for singing: all six came back with no words. That check cost about 4,950 credits, far above the 46-credit estimate ElevenLabs gave.

Each track (2-3 minutes as generated) was cut to a seamless loop with `tools/make_loop.py`: it finds the beat, picks a run of whole bars from the steady middle of the track, and blends the audio just past the loop end into its start. Then it was set to -18 LUFS (a little under the sound effects) with a soft limiter, stereo, 44.1 kHz, Ogg Vorbis quality 3.

| File | Plays on | Prompt | Generation | Loop |
|---|---|---|---|---|
| `music/map.ogg` | Level map | Instrumental casual-game pop, cheerful and relaxed: bright marimba melody, plucked synth, light shaker and soft kick, warm round bass, 108 BPM, major key, steady inviting energy from start to end, crisp modern production, no vocals, no intro, no outro, no breakdown. | chV0Lwpjc1rIVP0YxhNF | 53.3 s, 24 bars at 108 BPM |
| `music/dusk.ogg` | Levels 1-20 | Instrumental upbeat casual-game pop, warm and bouncy: playful marimba hook, soft electric bass, hand claps and light drums, 112 BPM, ... | nzIBsj0xewTJY5UrTsTX | 68.6 s, 32 bars at 112 BPM |
| `music/aurora.ogg` | Levels 21-40 | ... airy and sparkling: glockenspiel bells, bright synth plucks and marimba over a light bouncy beat with soft bass, 114 BPM, ... | a3IApb0RxnR3J3rNXUeG | 58.9 s, 28 bars at 115 BPM |
| `music/deep_sea.ogg` | Levels 41-60 | ... bubbly and slightly dreamy: rounded mallets and marimba, soft synth pads, round synth bass and light bouncy drums, 112 BPM, ... | og9rFhMAF5VBidUQ7OgQ | 68.6 s, 32 bars at 112 BPM |
| `music/ember.ogg` | Levels 61-80 | ... warm and punchy: marimba hook with short brass stabs, snappy drums, claps and funky bass, 118 BPM, ... | 2RJdC7PJW1aKcxfx6iJt | 65.1 s, 32 bars at 118 BPM |
| `music/cosmos.ogg` | Levels 81-100 | ... shimmering and spacious: sparkling synth arpeggios, bright plucks and marimba, wide airy pads, light bouncy drums and warm bass, 120 BPM, ... | f8F8vmuLzeg3UdEls9Er | 64.0 s, 32 bars at 120 BPM |

All prompts end "major key, steady ... energy throughout, crisp modern production, no vocals, no intro, no outro, no breakdown."

In the game (`scripts/autoload/music.gd`): the map track plays on the map, each zone's track during its levels, crossfading over 1.2 s; music dips under the win, lose and chest jingles; Settings has its own Music on/off. A missing file just means silence.

To replace a track: download the new one, run `python3 tools/make_loop.py new.mp3 loop.wav` (needs `pip install librosa soundfile`), level it with the ffmpeg line above, and save it over the old `.ogg`.
