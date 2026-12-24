# Arcade art bible

Each game has its own look. Only the shell (gallery, menus, Today sheet, profile pictures) is shared. Every image in the site is listed with its prompt and generation id in [`manifest.json`](manifest.json).

## How art is made

1. **Reference first.** Characters start as one lineup sheet (Fuse cast, Gloom lineup). Once it is approved, it is pinned in the ElevenLabs flow "Arcade art", and every later image of those characters is an edit of that reference, so they stay on-model.
2. **Sheets, not singles.** A family (faces, cards, icons, covers, profile pictures) is one image laid out as a grid with even gaps. One call keeps the lighting and style the same across the set.
3. **One take per asset.** Look at it at phone size next to the game. If it isn't right, write a new prompt; don't reroll the same one.
4. **Cut and compress.** Raw sheets go in `tools/art/.raw/`, which is gitignored. Then:
   - `python3 tools/art/normalize.py` (run from the repo root) cuts them into webp at their final sizes and writes a contact sheet;
   - `node tools/art/og.cjs` draws the share images from the key art, using the Arcade's font.
5. **Record it.** Add the prompt, generation id, references and output files to `manifest.json`.

## Rules for every prompt

- **Original work only.**
  - Describe our own characters and places.
  - Never name or imitate an existing game, brand, film or living artist.
  - No real car makes; no logos.
- **No text in images.** Add titles in HTML or CSS, so they stay sharp and can be translated.
- **Name the palette with hex values** taken from the game's `look.js` or `games.js`.
- **Leave room for the UI.**
  - Key art keeps the subject in the top 60% and a calm bottom third for the title and buttons.
  - Icons must read at 48–64 px.

## Sizes and where they go

| Asset | Size | Files | Loaded |
|---|---|---|---|
| Key art | 720×1280 | `public/<game>/art/key.webp` | game loading screen; saved offline with the game |
| Card art | 360×640 | `public/gallery/key/<game>.webp` | desktop gallery cards (in the app shell) |
| Share image | 1200×630 | `public/og/<game>.jpg` | link previews |
| Fuse portraits | 256² | `public/fuse/art/<bot>-{win,lose}.webp` | |
| Gloom cards | 192² | `public/guard/art/enemy-<type>.webp` | |
| Tower icons | 160² | `public/guard/art/tower-<type>.webp` | |
| Song covers | 256² | `public/pulse/art/<song>.webp` | |
| Profile pictures | 128², round alpha | `public/gallery/avatar/<id>.webp` | |

## Per game

### Pulse: synthwave album art
- **Palette:**
  - night #0a0420;
  - magenta #ff3df2;
  - cyan #29e7ff;
  - sunset gold #ffcf4d.
- **Shapes:** rings, lanes, a striped sun, equalizer bars.
- **Look:** a polished 3D render with crisp neon glow, light film grain and 80s album-cover energy.
- **Song covers:** one bold central symbol per song, readable at thumbnail size.
- **Avoid:** chrome lettering. Titles are HTML.

### Skyline Rush: airbrushed racing poster
- **Palette:**
  - violet night #1a0638;
  - magenta #ff3df2;
  - cyan #29e7ff;
  - sunset orange #ff8a3d.
- **Look:** a low chase camera, a hover car with no real brand, light trails, a big low sun.
- **Avoid:** recognisable car silhouettes; readable billboards.

### Charge: candy jewels on a painted sky
- **Jewels:** ruby hearts, sapphire drops, emerald leaves, amethyst stars and topaz triangles, matching the game's pieces.
- **Look:** glossy with strong rim light; a chain of light arcs carries the "charge".
- **Skies follow the five worlds:**
  - Dusk (#140c38 → #6b2a6e, with a #ff8a5c band);
  - Aurora;
  - Deep Sea;
  - Ember;
  - Cosmos.

### Fuse: Saturday-morning toy robots
- **Cast (Fuselings):**
  - Blip #29e7ff: eager;
  - Ember #ff7a2f: hot-headed, flame antenna;
  - Moss #4dff8a: calm, leaf antenna;
  - Pip #ff4fd8: mischievous, spring antenna, carries a bomb.
- **Shared design:**
  - a capsule body with a dark visor and two glowing oval eyes;
  - no mouth: emotion comes from eye shapes;
  - floating mitten hands and stubby feet;
  - about two heads tall.
- **Look:** a stylised 3D toy render with neon rim light in each bot's colour. The arena is indigo #140a30.

### Glowguard: storybook garden diorama
- **Towers:** lantern guardians of stone and brass, each lit by its own colour:
  - Pulse: cyan;
  - Arc: violet lightning;
  - Frost: pale ice;
  - Mortar: orange shell;
  - Lance: gold beam.
- **Enemies (the Gloom):** violet-black smoky critters with lilac-magenta eyes (#d77bff), cute-creepy and fine for all ages:
  - Mote (swarm);
  - Dart (runner);
  - Crawler;
  - Wisp (flies);
  - Warden;
  - Brute;
  - Titan (boss).
- **Silhouettes:** each one must be unique when small.
- **Look:** hand-painted, warm daylight from the upper left, moss greens (#2f4a2a to #6b8a3a).

### Shell: profile pictures
- **Form:** round badges, one bold subject on a plain coloured disc with a glossy rim.
- **Subjects:** taken from the games' own characters and items, so unlocking one points back to a game.
