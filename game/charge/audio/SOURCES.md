# Sound effects

Made with ElevenLabs Sound Effects (`eleven_text_to_sound_v2`) on a **free** ElevenLabs plan. The free plan is not licensed for commercial use as far as we know: regenerate every file on a paid plan before the game is sold or shows ads.

Each file is trimmed of silence, loudness-matched to -16 LUFS, mono, 44.1 kHz, Ogg Vorbis:

```
ffmpeg -i in.mp3 -af "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,loudnorm=I=-16:TP=-1.5:LRA=11" -ac 1 -ar 44100 -c:a libvorbis -q:a 5 out.ogg
```

Any sound without a file here plays a short tone made in code (`scripts/autoload/sfx.gd`), so the game is never silent. Drop a new `<name>.ogg` into this folder and it is used the next time the game starts.

ElevenLabs canvas with all generations: flow `2LRrNcLXyIE41gNQqcUv`.

| File | Prompt | Status |
|---|---|---|
| `prism.ogg` | Sparkling crystal chimes cascade, magical shimmer burst | Made (generation 3xB3txYLyXRwrrpf2Cfe) |
| `stone_break.ogg` | Stone block crumbling into pebbles, crunchy short break | Made (generation V5rw5TuIH2gClW6xObLy) |
| `pop.ogg` | Soft glossy bubble pop, short bright transient, clean, close-mic | To do: free tier was busy |
| `charge.ogg` | Tiny soft electric blip, short rising tone, close-mic | To do |
| `nova.ogg` | Bright electric laser zap sweeping across, short sci-fi whoosh | To do |
| `stone_hit.ogg` | Small rock chipping, short dry crack, close-mic | To do |
| `ice_crack.ogg` | Ice cube cracking, sharp crisp crack | To do |
| `ice_break.ogg` | Thin ice shattering, bright glassy tinkle | To do |
| `spark.ogg` | Bright magical collect chime, sparkly rising ding | To do |
| `smog_clear.ogg` | Soft puff of air dispersing smoke, gentle whoosh | To do |
| `smog_spread.ogg` | Short low bubbling goo squelch | To do |
| `special.ogg` | Quick rising magical power-up swell with sparkles | To do |
| `win.ogg` | Short cheerful victory jingle, bright marimba and bells, celebratory | To do |
| `lose.ogg` | Short gentle descending marimba notes, soft disappointment | To do |
| `click.ogg` | Soft rounded plastic button click, UI tap | To do |
| `star.ogg` | Single bright twinkle chime, crystal ding | To do |
| `chest.ogg` | Wooden treasure chest creaking open with a magical sparkle | To do |
| `hammer.ogg` | Cartoon wooden mallet smack, punchy thump | To do |

Cost: about 50 credits per take with automatic length, so all 18 sounds with two takes each is about 1,800 credits.
