# Arcade

A free gallery of 3D browser games, made to be served as static files from GitHub Pages. No sign-up: everything runs on the player's device, and progress is saved in the browser (localStorage). Online play (quick match with anyone, or a friend by link or code) goes through a small free game server, `server/` (see `server/README.md`):
- **Fuse:** a live battle for up to 4, with bots in empty seats.
- **Skyline Rush:** a race to 3,000 m for up to 4, where you see your rivals as see-through cars.
- **Pulse:** a two-player duel on the same song.
- **Charge:** a two-player duel on the same board.
- **Glowguard:** two-player co-op on one map. Each player has their own gold and towers (tinted cyan or pink); lives, waves and speed are shared, and a player who leaves hands their towers to the one who stays.

**Level, XP and daily challenges.** Every finished run earns arcade XP toward one level shared by all five games (`src/shared/profile.js`), shown as a bar on each result screen (`src/shared/xpbar.js`). Online matches earn more: 60 for a win, 25 otherwise. Each day brings three challenges for three different games, the same for every player (`src/shared/daily.js`): each pays +50 XP, and finishing all three grows a day streak worth +50 XP per day, up to 250. The phone lobby's **Today** button and the desktop page show them.

**Rewards.** Levels unlock profile pictures (`src/shared/rewards.js`: 12 pictures from level 1 to 25). The results strip says when one unlocks; you pick one in Today, and it shows there and on your online card. It is saved as `avatar` in the profile.

**First-time tips.** Each game explains itself in two to four short steps the first time you play (`src/shared/coach.js`), and the title screens point once at Play online. Settings, **Show tips again**, brings a game's tips back.

| Game | What it is |
|---|---|
| **Pulse** (`pulse/`) | Rhythm game. Notes slide down four neon lanes; tap (or press D F J K) as they reach the line. Five original songs, three difficulties each, holds, chords, Fever, life gauge, timing calibration. |
| **Charge** (`charge/`) | The chain-reaction puzzle from `charge-ios/`, rebuilt in Three.js: same rules file, same 100 levels, five zones, boosters, daily gift. |
| **Skyline Rush** (`racer/`) | Neon hover-car racer down an endless elevated highway: barriers, traffic pods, ramps over gaps, energy cells and boost, near-miss combos, five city zones, missions that unlock six car skins. Steer by drag, arrows/A D or phone tilt. |
| **Fuse** (`fuse/`) | Bomb-arena battle against three bots. Drop bombs to blast crates and trap rivals; power-ups add bombs, blast range, speed, kick and a shield; blasts set off chain reactions; after a minute the walls close in. Four arenas, three bot levels, matches of 1, 3 or 5 round wins. Move with a touch stick, arrows/WASD or a gamepad; bomb with the button, Space or A. |
| **Glowguard** (`guard/`) | Tower defence. Creatures march along a cobbled road across a floating island to your core; build five kinds of tower on the grass beside it (Pulse, Arc, Frost, Mortar, Lance), each with three levels, choose what each one targets, and sell to rebuild. Call a wave early for gold, play at 1×, 2× or 3×. Four maps of 15 to 25 waves with Titan bosses; up to three stars per map, and each win unlocks the next map. Pick a tower, then click a free tile (on a phone, tap it twice); keys 1–5, Space for the next wave, U to upgrade. |

The gallery (`index.html`) is a 3D hall with a live mini-scene of each game in a portal. It paints a still poster and the game cards at once and loads the 3D hall after.

Every page can be installed (web manifest, service worker) and played offline: each game card has **Save for offline**, and every result screen has **Share**, which makes a score card image from the game view (the system share sheet on phones; otherwise the image is downloaded and the link copied).

Built with [three.js](https://threejs.org), [postprocessing](https://github.com/pmndrs/postprocessing) (bloom, tone mapping, chromatic aberration, SMAA) and Vite. Sound is our own Web Audio code; Pulse judges every tap against the audio clock.

## Layout

| Path | What it holds |
|---|---|
| `index.html`, `pulse/`, `charge/`, `racer/`, `fuse/`, `guard/` | The gallery page and one page per game |
| `src/`, `public/` | Game code and assets |
| `server/` | The online-play server (Cloudflare Worker) |
| `charge-ios/` | Charge for iPhone, built in Godot; also the source of the web game's art, sounds and levels |
| `charge-core/` | Charge's rules and level tools, shared by the web and iPhone builds |
| `tests/`, `tools/`, `docs/` | Tests, build and asset scripts, design docs |

Play it at https://alphaleapjasper.github.io/arcade/.

## Run it

```sh
npm install
npm run dev        # http://localhost:5173/
npm run build      # writes dist/
npm run preview    # serves dist/ on http://localhost:4173/
```

`npm run dev` and `npm run build` first run `tools/prepare-assets.mjs`, which copies Charge's art, models, sounds and fonts from `charge-ios/` into `public/` (and makes `.mp3` copies of the `.ogg` audio for browsers that can't decode Ogg; this needs ffmpeg).

Useful URL flags:

- any page: `?fps` shows frame time, CPU time per frame, draw calls and the quality tier; `?tier=0|1|2` forces a quality tier (it otherwise starts from the device and steps down if frames drop under 50 fps).
- `pulse/?autoplay` plays itself; add `&simclock=4` to run on a silent simulated clock at 4x speed.
- `racer/?autopilot&seed=7` drives itself on a fixed course; `&timescale=4` runs it faster.
- `fuse/?autoplay` starts a match where your Fuseling is a bot too; `&seed=3` fixes the rounds, `&target=1` sets the round wins per match, `&timescale=8` runs it faster.
- any game: `?net=ws://localhost:8787` uses a local game server (`node server/src/dev.mjs`), `?net=off` none; `fuse/?room=CODE` joins a friend room.
- `guard/?autoplay` starts a game the auto-player builds and runs; `&map=0..3` picks the map, `&timescale=20` runs it faster.

The service worker only runs on the built site (`npm run build`, then `npm run preview`), never in `npm run dev`. `vite.config.js` writes `dist/sw.js` from `src/pwa/sw.js` with the list of built files.

## On phones

Every game is built for touch on iPhone and Android, upright or sideways, and keeps clear of notches and the home bar.

- **Home screen as a game lobby:** on a touch screen the Arcade opens like a game's home screen.
  - Swipe the 3D portals left and right; the game in the middle plays its music.
  - Tap Play to fly in. A Continue card takes you back to the last game you played.
  - A tab bar opens Progress (your records in every game, and Save for offline) and Settings as sheets. The phone's Back gesture closes them.
- **Feels like an app:** buttons press in with a click and a light buzz, settings open as bottom sheets, and Back steps up through a game's screens. Pages fade into each other instead of flashing white. Results play out: scores count up, then confetti on a win. Fuse is the first game on this look, and the others follow.
- **Keep screen on:** the screen doesn't dim while you play; menus and pause let it sleep again.
- **Full screen:** on Android, starting a game hides the browser bars. On iPhone, add the Arcade to the home screen for the same effect.
- **Vibration** (Android): short buzzes for hits, misses and blasts, including on-beat taps in Pulse.
- **Skyline Rush:** Steering (Gentle, Normal, Quick), a Boost button on the left or right, and tilt steering that resets to how you hold the phone at the start of each run.
- **Fuse:**
  - **Close-up view:** the camera follows your Fuseling, about 9 squares across, with a map of the whole arena under the board. Settings, View, switches back to Whole board.
  - **Controls:** a fixed D-pad; hold a direction and you take the turn at the next gap. Settings, Controls, switches to the floating stick.
  - **Blast preview:** squares a lit bomb will burn glow red, brighter as the fuse runs down. This is on for everyone, desktop included.
  - **Left-handed:** the Bomb button can sit on the left, which moves the D-pad to the right.
- **Glowguard:** pinch to zoom in on the board and drag with one finger to look around.
- **Pulse:** a reminder to calibrate timing for wireless headphones.

Each one can be turned off in the game's Settings. On phones, each game makes a first guess at its quality level from the graphics chip and memory, caps screen sharpness, runs menus at 30 frames a second, and draws only the gallery portals you are near, to save battery and heat.

Options for `tests/mobile.cjs`: `PAGES=pulse,guard` limits the pages, `PROFILES=iphone15-land` limits the phones, and `STRICT=1` fails on any finding. Results go to `report.md` beside the screenshots.

## Tests

With the dev server (or `npm run preview`) running, from the repo root:

```sh
node --test tests/*.test.js                   # online server (lobby, rooms, ticks, reconnects, limits), Pulse judging, racer course, Fuse rules and bots, Glowguard rules,
                                              # saves (bests never go down) and end-of-run event orderings (fast-check),
                                              # and cheap wins (tests/exploits.test.js: mashing, idling, one-key play don't win)
node tests/pulse.cjs   http://localhost:5173/  # every chart on autoplay must score 1,000,000; plus a real-audio run
node tests/charge.cjs  http://localhost:5173/  # plays levels, checks win/lose/so-close cards, saved stars and XP
node tests/gallery.cjs http://localhost:5173/  # portals render, each Play link opens its game; phone lobby swipe, sheets, Continue
node tests/racer.cjs   http://localhost:5173/  # autopilot reaches 3 km with no hit; title, garage, pause, crash, best, share
node tests/fuse.cjs    http://localhost:5173/  # a bots-only match to the results; keys, touch stick, bomb, pause, saved setup
node tests/online.cjs  http://localhost:5173/  # starts a local game server: Fuse quick match in two browsers (moves show,
                                              # no desync), a leaver becomes a bot, invite link + host start; Skyline Rush race
                                              # (same course, rival car, versus card, rematch), Pulse and Charge duels, Glowguard
                                              # co-op (same map, towers show on both, same result and hash, hand-over on leave);
                                              # NET=wss://... for live, ONLY=racer,pulse... to narrow, PHONE=1 for a phone screen
node tests/tips.cjs    http://localhost:5173/  # first-time tips: shown once, step by step, Show tips again, none with autoplay
node tests/guard.cjs   http://localhost:5173/  # an auto-played map to the results and saved stars; build, upgrade, sell, waves, pause
node tests/perf.cjs    http://localhost:5173/  # Pixel 7 size, CPU slowed 4x: frame and CPU times, draw calls, tier
node tests/mobile.cjs  http://localhost:5173/  # phone audit: iPhone SE, iPhone 15 (portrait, sideways, notch), budget Android
```

Against the built site (`npm run build && npm run preview`):

```sh
node tests/offline.cjs http://localhost:4173/  # worker installs, "Save for offline", then plays with the network cut
node tests/load.cjs    http://localhost:4173/  # first visit on Fast 3G and CPU x4: first paint, ready time, bytes
```

They use Playwright with Chromium, at phone and desktop sizes, and write screenshots to `tests/shots/`. `SONGS=neon_drive,bloom` limits the Pulse run; `SIZES='[["phone",390,844]]'` limits the Charge run; `SEEDS=7,21` sets the racer courses; `PAGES=racer,gallery` limits the perf and load runs. The container runs WebGL in software, so perf numbers are for comparing changes (draw calls, CPU ms), not real frame rates.

Tools: `node tools/capture-posters.cjs` re-captures the gallery posters and the link-preview images (`public/og/`) from the dev server; `node tools/make-icons.cjs` redraws the app icons.

Exploit sweeps: `tools/exploits/*-sweep.mjs` play each game headless with simple strategies that never look at the game (mash every lane, hold one key, call every wave, tap without reading goals) across many seeds and print how often they win. Run one with `node tools/exploits/pulse-sweep.mjs` (also `fuse-`, `guard-`, `charge-`; `racer-sim.mjs` drives Skyline Rush without a renderer). `pulse-human.mjs` models a real player, to check a rule change leaves people alone.

## Pulse charts

Charts are made offline from the audio and committed, so the site never needs Python.

```sh
pip install librosa numpy soundfile matplotlib
cd tools/beatmap
python3 make_charts.py            # all songs, or give song ids
python3 validate.py --plots --preview
```

- `songs.json` lists each song: title, BPM, colours, ElevenLabs generation id and prompt.
- `make_charts.py` fits a constant beat grid, finds the drum and melody hits, and places notes on the grid only where the music has a hit: quarter notes on Easy, eighths on Normal, sixteenths on Hard. Higher pitch moves right. Holds go on sustained parts and chords on the strongest downbeats. Density is capped per difficulty, and a chart never needs more than two fingers.
- Each chart stores an *anchor* (the first strong hit). The game finds the same hit in the decoded audio and shifts the chart to match, which cancels the different start padding browsers add when decoding mp3.
- `validate.py` fails on any note off the grid, overlapping notes or a three-finger moment. `--plots` draws the charts over the waveform and `--preview` writes the song with a tick on every note into `out/`, so you can hear the sync.

To add a song: put the mp3 in `public/pulse/songs/`, add an entry to `songs.json`, then run both scripts.

## Fuse rules and bots

`src/fuse/rules.js` is the whole game with no DOM: a 15 x 13 board stepped at 60 Hz with seeded randomness, so the game, the gallery portal and the Node tests run the same simulation. Fuselings move smoothly but stay on the grid lines, with corner assist. A bomb you are standing on stays passable until you step off it. A blast stops at walls and crates (a crate may hide a power-up), and sets off any bomb it reaches. From 60 s, blocks fall in a spiral from the outside in; bombs placed then burn faster and reach at least 4 cells. A round ends when one Fuseling is left (a wipe-out within 0.9 s is a draw).

`src/fuse/ai.js` bots read a danger map: when each cell will burn (chain reactions included) or be crushed. They run from danger by a time-aware search, drop a bomb only when they can still reach a safe cell, and otherwise go for power-ups, crates and rivals. Easy, Normal and Hard differ in reaction time, safety margin and aggression. `tests/fuse-rules.test.js` checks the arenas, blasts, chains, kicks, shields, sudden death, and that for each level 12 seeded bot-only rounds end in time without early self-knockouts.

## Glowguard rules and waves

`src/guard/rules.js` is the whole game with no DOM: a 16 x 10 grid stepped at 60 Hz, so the game, the gallery portal and the Node tests run the same simulation. Enemies walk waypoint paths from a gate to the core and cost lives when they reach it; towers stand on any cell that is not path or rock. Armour is taken off every hit, down to a quarter of the damage; Lance beams ignore it. Frost slows everything in range, Mortar shells fly to where their target will be and splash (ground only), Arc lightning jumps between nearby enemies. Selling gives back 70% of what a tower cost. Waves 1 to 9 are set by hand; after that they mix enemy types, every tenth wave and the last bring Titans, and health grows each wave. Gold comes from kills, a payment before each wave (20 + 3 per wave), and calling a wave early (1.5 gold for each second left on the timer). Stars: 3 for 90% of lives left, 2 for half, 1 for a win.

`src/guard/ai.js` is the auto-player behind `?autoplay`, the menus and the gallery portal: it builds each tower where it covers the most path and upgrades the tower that adds the most coverage per gold. `tests/guard-rules.test.js` checks the maps, tower levels, gold, armour, slows and air rules, and that doing nothing loses every map while the auto-player wins the first three (Crossfire is meant to be hard).

## Add a game

Add a folder with its own `index.html` and `src/<game>/`, list the page in `vite.config.js`, then add an entry to `src/gallery/games.js` and a mini-scene to `src/gallery/portals.js`. Put the game's files under `public/<game>/` so "Save for offline" finds them, give the page the same head tags as the others (the inline `@view-transition` style, manifest, icons, link preview) and import `src/shared/pwa.js`.

Then do the art and the docs:
- make its key art (see [docs/art/ART.md](docs/art/ART.md)), cut it with `tools/art/normalize.py` and draw its link preview with `tools/art/og.cjs`;
- write a one-page design doc in [docs/gdd/](docs/gdd/README.md);
- re-capture the hall posters with `node tools/capture-posters.cjs`, which writes only the gallery's own images; `ONLY=og-live` would replace the key-art previews with gameplay shots.

## Hosting on GitHub Pages (one time)

1. Make the repository public (free Pages needs a public repo): Settings → General → Danger Zone → Change visibility.
2. Settings → Pages → Build and deployment → Source: **GitHub Actions**.
3. Merge this work into the default branch. `.github/workflows/pages.yml` builds the site and deploys it on every push there that changes more than docs. Pushes to other branches only check that it builds.

The site is then at **https://alphaleapjasper.github.io/arcade/**.

Sources and credits for the music, sound effects and fonts are in [SOURCES.md](SOURCES.md).

## Design docs

[docs/gdd/](docs/gdd/README.md) has a one-page design document per game: its pillars, core loop, a feature map and the decisions behind it.

## Illustrated art

The 2D art is the key art on each game's loading screen, the gallery cards, link previews, Fuse portraits, Glowguard enemy cards and tower icons, Pulse song covers and profile pictures. It is AI-generated, and [docs/art/ART.md](docs/art/ART.md) is the art bible: style per game, prompt rules and sizes. [docs/art/manifest.json](docs/art/manifest.json) lists every image with its prompt and generation id.

- `tools/art/normalize.py` cuts the raw sheets in `tools/art/.raw/` (gitignored) into webp.
- `tools/art/og.cjs` draws the 1200×630 share images.

The key art for each game lives in `public/<game>/art/`, so it is saved offline with its game. The card art lives in `public/gallery/key/`, part of the app shell.

## Art made in code

The 3D worlds are not downloaded: every game builds its look at load time from the kit in `src/shared/proc/`.

- `textures.js` bakes tileable noise recipes (grass, cobble, stone, bark, planks, metal, asphalt, ice and more) on the GPU into colour, normal and roughness maps sized by quality tier.
- `sky.js` draws a sky dome and turns it into image-based lighting with PMREM.
- `shapes.js` makes bevelled parts, lathes, rocks, trees and instanced grass with wind.
- `fx.js` provides particles, ribbon trails, shockwaves, fireballs, scorch decals and pooled flash lights.

Charge adds its own: `src/charge/meshes.js` cuts each colour's gem (heart, triangle, leaf, drop, star) from an outline, with table, crown and pavilion facets, and builds the stones, ice, smog, tiles and rail; `src/charge/backdrop.js` paints the five zone scenes live in one shader; the goal pictures are rendered from the gems at load.

The gallery hall (`src/gallery/room.js`) builds a night sky with a distant skyline, a fluted colonnade, lit plinths and four turning sculptures. Its stone floor traces each reflected view ray into the portals, so it mirrors every game's live picture without rendering the hall twice.

Sharpness comes from `src/shared/post.js` and `quality.js`: MSAA ×4/×2 plus SMAA, pixel density up to 2, and dynamic resolution that lowers render scale before it ever drops a quality tier.
