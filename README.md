# Arcade

A free gallery of 3D browser games, made to be served as static files from GitHub Pages. No sign-up: everything runs on the player's device, and progress is saved in the browser (localStorage). Online play (quick match with anyone, or a friend by link or code) goes through a small free game server, `server/` (see `server/README.md`):
- **Fuse:** a live battle for up to 4, with bots in empty seats.
- **Skyline Rush:** a race to 3,000 m for up to 4, where you see your rivals as see-through cars.
- **Pulse:** a two-player duel on the same song.
- **Glowguard:** two-player co-op on one map. Each player has their own gold and towers (tinted cyan or pink); lives, waves and speed are shared, and a player who leaves hands their towers to the one who stays.

**Level, XP and daily challenges.** Every finished run earns arcade XP toward one level shared by all four games (`src/shared/profile.js`), shown as a bar on each result screen (`src/shared/xpbar.js`). Online matches earn more: 60 for a win, 25 otherwise. Each day brings three challenges for three different games, the same for every player (`src/shared/daily.js`): each pays +50 XP, and finishing all three grows a day streak worth +50 XP per day, up to 250. The phone lobby's **Today** button and the desktop page show them.

**Rewards.** Levels unlock profile pictures (`src/shared/rewards.js`: 12 pictures from level 1 to 25). The results strip says when one unlocks; you pick one in Today, and it shows there and on your online card. It is saved as `avatar` in the profile.

**First-time tips.** Each game explains itself in two to four short steps the first time you play (`src/shared/coach.js`), and the title screens point once at Play online. Settings, **Show tips again**, brings a game's tips back.

The hall opens the rebuilt games. Their earlier versions are still in each folder's own page, because online play only exists there so far (the hall links to them as **Play online**).

| Game | What it is | Earlier version |
|---|---|---|
| **Skyline Rush** (`racer/circuit.html`) | A circuit-racing sim: twelve GT cars on one 3.3 km circuit, tyre and suspension physics at 400 steps a second, evening, day and rain. | `racer/`: an endless hover-car runner |
| **Glowguard** (`guard/garden.html`) | Build five kinds of stone lantern along a forest road and fight among them yourself. Four groves, up to three stars each. | `guard/`: tower defence from above |
| **Fuse** (`fuse/arena.html`) | Vinyl toys and bombs on four real tabletops, against three bots. Throw bombs, set off chains, use your toy's own move. | `fuse/`: the same battle from above, in stone and timber |
| **Pulse** (`pulse/live.html`) | A rhythm game on a stadium stage: five original songs, three levels each, with the Drop. | `pulse/`: the same charts on a stage deck |

The hall (`index.html`) is a concrete gallery with an exhibit for each game, built and path traced in Blender (`tools/forge/museum.py`) and relit live in the browser. A still paints at once and the live hall (about 1 MB for the first view) fades in over it. Click an exhibit or a card to walk up to it, then Play.

**Loading screens.** Each game opens on its own poster (`src/loading/`), where the title is the progress bar: the car drives the lap's real hills, a light walks the forest road, a spark burns to the bomb, five songs light five letters, paint takes three flags. The poster and its few kilobytes of code arrive first and the game downloads behind it.

**Phones, tablets and computers.** Pulse runs everywhere. The other rebuilt games want a laptop, a desktop or a tablet: at phone size they take 500 to 860 MB of graphics memory and 22 to 44 MB to download, against Pulse's 170 MB and 3 MB. A phone opens the earlier version of Skyline Rush, Glowguard and Fuse instead (2 to 3 MB each) and gets a link to send for Chromafront, which has none. `src/shared/device.js` decides; `heavy` in `src/gallery/games.js` marks the games.

Every page can be installed (web manifest, service worker) and played offline: each game card has **Save for offline**, and every result screen has **Share**, which makes a score card image from the game view (the system share sheet on phones; otherwise the image is downloaded and the link copied).

Built with [three.js](https://threejs.org), [postprocessing](https://github.com/pmndrs/postprocessing) (bloom, tone mapping, chromatic aberration, SMAA) and Vite. Sound is our own Web Audio code; Pulse judges every tap against the audio clock.

## Layout

| Path | What it holds |
|---|---|
| `index.html`, `pulse/`, `racer/`, `fuse/`, `guard/` | The hall, and a folder of pages per game |
| `src/`, `public/` | Game code and assets |
| `server/` | The online-play server (Cloudflare Worker) |
| `charge-ios/` | Charge for iPhone, built in Godot (no longer in the web Arcade); also holds the Arcade's Fredoka font |
| `charge-core/` | Charge's rules and level tools, for the iPhone build |
| `tests/`, `tools/`, `docs/` | Tests, build and asset scripts, design docs |

Play it at https://alphaleapjasper.github.io/arcade/.

## Run it

```sh
npm install
npm run dev        # http://localhost:5173/
npm run build      # writes dist/
npm run preview    # serves dist/ on http://localhost:4173/
```

`npm run dev` and `npm run build` first run `tools/prepare-assets.mjs`, which copies the Fredoka font from `charge-ios/fonts/` into `public/fonts/`.

Useful URL flags:

- any page: `?fps` shows frame time, CPU time per frame, draw calls and the quality tier; `?tier=0|1|2` forces a quality tier (it otherwise starts from the device and steps down if frames drop under 50 fps).
- a rebuilt game: `?poster=0.6` holds its loading screen at 60% and leaves the game out; `?device=phone|tablet|computer` pretends to be one.
- `pulse/?autoplay` plays itself; add `&simclock=4` to run on a silent simulated clock at 4x speed.
- `racer/?autopilot&seed=7` drives itself on a fixed course; `&timescale=4` runs it faster.
- `fuse/?autoplay` starts a match where your Fuseling is a bot too; `&seed=3` fixes the rounds, `&target=1` sets the round wins per match, `&timescale=8` runs it faster.
- any game: `?net=ws://localhost:8787` uses a local game server (`node server/src/dev.mjs`), `?net=off` none; `fuse/?room=CODE` joins a friend room.
- `guard/?autoplay` starts a game the auto-player builds and runs; `&map=0..3` picks the map, `&timescale=20` runs it faster.

The service worker only runs on the built site (`npm run build`, then `npm run preview`), never in `npm run dev`. `vite.config.js` writes `dist/sw.js` from `src/pwa/sw.js` with the list of built files.

## On phones

Every game has a version built for touch on iPhone and Android, upright or sideways, that keeps clear of notches and the home bar. For Skyline Rush, Glowguard and Fuse that is the earlier version, and the notes below are about it; Chromafront needs a tablet or a computer. Daily challenges on a phone leave out Chromafront and the Skyline Rush podium, which the phone versions can't finish, and the hall shows your records from the version your device plays.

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
node tests/hall.cjs    http://localhost:5173/  # the hall: pointing, walking, keys, wheel, swipe, every Play, sheets, Continue, no WebGL 2
node tests/racer.cjs   http://localhost:5173/  # autopilot reaches 3 km with no hit; title, garage, pause, crash, best, share
node tests/fuse.cjs    http://localhost:5173/  # a bots-only match to the results; keys, touch stick, bomb, pause, saved setup
node tests/online.cjs  http://localhost:5173/  # starts a local game server: Fuse quick match in two browsers (moves show,
                                              # no desync), a leaver becomes a bot, invite link + host start; Skyline Rush race
                                              # (same course, rival car, versus card, rematch), Pulse duel, Glowguard
                                              # co-op (same map, towers show on both, same result and hash, hand-over on leave);
                                              # NET=wss://... for live, ONLY=racer,pulse... to narrow, PHONE=1 for a phone screen
node tests/tips.cjs    http://localhost:5173/  # first-time tips: shown once, step by step, Show tips again, none with autoplay
node tests/guard.cjs   http://localhost:5173/  # an auto-played map to the results and saved stars; build, upgrade, sell, waves, pause
node tests/perf.cjs    http://localhost:5173/  # Pixel 7 size, CPU slowed 4x: frame and CPU times, draw calls, tier
node tests/mobile.cjs  http://localhost:5173/  # phone audit: iPhone SE, iPhone 15 (portrait, sideways, notch), budget Android
```

Against the built site (`npm run build && npm run preview`):

```sh
node tests/ready.cjs http://localhost:4173/    # each rebuilt game as an iPad: tablet quality, no shader left for play, starts with and without WebGPU
node tests/loading.cjs http://localhost:4173/  # loading screens: up before the game, only forward, fit every screen, a lost connection, phones
node tests/offline.cjs http://localhost:4173/  # worker installs, "Save for offline" (src/pwa/needs.js), then races with the network cut
node tests/load.cjs    http://localhost:4173/  # first visit on Fast 3G and CPU x4: first paint, ready time, bytes
```

They use Playwright with Chromium, at phone and desktop sizes, and write screenshots to `tests/shots/`. `SONGS=neon_drive,bloom` limits the Pulse run; `SEEDS=7,21` sets the racer courses; `PAGES=racer,gallery` limits the perf and load runs. The container runs WebGL in software, so perf numbers are for comparing changes (draw calls, CPU ms), not real frame rates.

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

Add a folder with its own `index.html` and `src/<game>/`, list the page in `vite.config.js`, then add an entry to `src/gallery/games.js`, a card and a screen picture in `public/gallery/`, and an exhibit to the hall (`tools/forge/museum.py`, a camera in `museum_shoot.py`, then `museum.sh` and `museum_pack.py`). List the files it loads in `src/pwa/needs.js` so "Save for offline" finds them, give the page the same head tags as the others (the inline `@view-transition` style, manifest, icons, link preview) and import `src/shared/pwa.js`.

Then do the art and the docs:
- give it a loading screen: a scene in `src/loading/<game>.js` that its page loads instead of the game, its colours in `src/loading/poster.css`, its lettering and shapes from `tools/art/posters.py`;
- measure it at phone size and mark it `heavy` if a phone can't carry it;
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

The 2D art is the key art on the earlier versions' loading screens, the gallery cards, link previews, Fuse portraits, Glowguard enemy cards and tower icons, Pulse song covers and profile pictures. It is AI-generated, and [docs/art/ART.md](docs/art/ART.md) is the art bible: style per game, prompt rules and sizes. [docs/art/manifest.json](docs/art/manifest.json) lists every image with its prompt and generation id.

- `tools/art/normalize.py` cuts the raw sheets in `tools/art/.raw/` (gitignored) into webp.
- `tools/art/og.cjs` draws the 1200×630 share images.

The key art for each game lives in `public/<game>/art/`, so it is saved offline with its game. The hall's cards and big-screen pictures (`public/gallery/cards/`, `screen/`) are shots from the rebuilt games.

## Art made in code

The 3D worlds are not downloaded: every game builds its look at load time from the kit in `src/shared/proc/`.

- `textures.js` bakes tileable noise recipes (grass, cobble, stone, bark, planks, metal, asphalt, ice and more) on the GPU into colour, normal and roughness maps sized by quality tier.
- `sky.js` draws a sky dome and turns it into image-based lighting with PMREM.
- `shapes.js` makes bevelled parts, lathes, rocks, trees and instanced grass with wind.
- `photo.js` lights a scene from a photograph (`public/realm/light/`, 128 kB each, made by `tools/forge/lights.mjs`) and weathers any standard material in its shader: worn edges, grime, dust, relief, panel gaps, light that soaks through.
- `fx.js` provides particles, ribbon trails, shockwaves, fireballs, scorch decals and pooled flash lights.

The hall is photographs, not a 3D scene. `tools/forge/museum.sh` renders each view in Cycles as two layers (the exhibit, and what is behind it) with every lamp on its own; `museum_pack.py` packs them as light, not as finished pictures. `src/gallery/photo.js` (plain WebGL 2, no library) mixes the lamps live, moves the camera by how near each point is, and adds the big screen, beams, smoke, dust and sparks in the same space; `src/gallery/hall.js` decides what is lit and where you stand; `src/gallery/lobby.js` is the interface, and works without either.

The rebuilt games share their camera in `src/realm/lens.js`: ACES film curve, contact shadows, rim light, light through soft things, lens blur and film grain. `src/shared/post.js` does the same for the earlier versions.

Sharpness comes from `src/shared/post.js` and `quality.js`: MSAA ×4/×2 plus SMAA, pixel density up to 2, and dynamic resolution that lowers render scale before it ever drops a quality tier.
