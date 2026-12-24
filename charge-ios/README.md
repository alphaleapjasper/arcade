# Charge

A chain-reaction puzzle game for iPhone, built in **Godot 4.7.2**. Tap an orb to add a charge; at 4 it bursts and charges its four neighbours, which can burst in turn. Clear each level's goals before the moves run out.

- 100 levels in five zones (Dusk, Aurora, Deep Sea, Ember, Cosmos), each zone adding something new: stones, frozen orbs, shaped boards, sparks to bring down, thick stones, double ice, spreading smog.
- Special orbs from big chains: Nova (6+) clears its row and column, Prism (10+) bursts every orb of its colour.
- Level map with stars, a chest every 9 stars, a win streak (a hammer for every 3rd win in a row that earns a new star), a daily gift, a free extra move when you miss by 3 or fewer, three boosters (Hammer, Surge, Prism), and a hint if you pause.
- A real 3D board: glossy orbs with raised symbols, rocky stones, see-through ice, spinning sparks and gems, a framed tray that follows every board shape, soft shadows and flying shards when orbs burst. All models, the five zone backdrops and the icons are made in Blender by scripts in `tools/blender/`. Haptics on taps, bursts and chains.
- Bright, bouncy background music: a map theme and one track per zone, looping seamlessly, with its own on/off switch.

## Run it on your Mac

1. Download **Godot 4.7.2** (standard version, not .NET) from godotengine.org and open it.
2. Click **Import**, choose `charge-ios/project.godot`, then **Import & Edit**.
3. Press **F5** (or the ▶ button, top right) to play on your Mac. The window is phone-shaped; click to tap.

## Put it on your iPhone

You need Xcode (free, from the Mac App Store) and an Apple ID. A free Apple ID can install to your own phone for 7 days at a time; the paid Apple Developer Program ($99 a year) is needed for TestFlight and the App Store.

1. In Godot: **Editor → Manage Export Templates → Download and Install** (about 1 GB, once).
2. **Project → Export…**, pick the **iOS** preset.
   - **App Store Team ID**: your team ID (Xcode → Settings → Accounts → your Apple ID → the team, or developer.apple.com → Membership).
   - **Bundle Identifier**: change `com.yourname.charge` to something unique to you.
3. Click **Export Project**, choose a folder. With "Export Project Only" ticked, Godot writes an Xcode project.
4. Open the `.xcodeproj` in Xcode, plug in your iPhone, select it at the top, and press **Run**. The first time, approve the developer on the phone: Settings → General → VPN & Device Management.

The iOS export, haptics and the feel on a real phone have **not** been tested yet: this project was built and tested on Linux, where iOS builds are impossible. Expect to fix small things on the first iPhone run.

## How it is put together

| Path | What it is |
|---|---|
| `scripts/core/board.gd` | The rules, no drawing. A line-by-line port of `charge-core/src/charge-core.js` |
| `scripts/game/board_view.gd`, `fx.gd` | The board on screen: input, chain animation, falling pieces, flat effects, hints |
| `scripts/game/board3d.gd`, `piece3d.gd`, `look3d.gd` | The 3D board: camera that frames any board shape, lights, tiles and frame, each piece's model and materials |
| `tools/blender/` | Blender scripts that make `models/pieces.glb` (every piece, tile and frame part), `art/backdrops/` (the five zone pictures) and `art/icons/` (goal pictures, boosters, stars, chest, gift, map buttons) |
| `scripts/screens/` | Level map and game screen |
| `scripts/main.gd` | Moving between screens; win, so close, lose, chest, daily gift, settings |
| `scripts/autoload/` | Save data (`user://save.json`), levels, sound, haptics |
| `shaders/` | Materials for the orbs, stones, smog, gems, ice and glows |
| `data/levels.json` | The 100 levels, made by `charge-core/tools/charge-levels.js` |
| `LEVELS.md` | Each level's goals, move limit and simulated win rate |
| `audio/` | 18 ElevenLabs sound effects and 6 looping music tracks (`music/`), and where each came from (`SOURCES.md`) |
| `tests/` | Rule tests and the JavaScript cross-check vectors; a browser play-through |

### The rules live in two places, kept identical

`charge-core/src/charge-core.js` is the master copy, because it is fast enough to tune 100 levels with simulated players. `board.gd` is a port. `charge-core/tools/charge-vectors.js` plays 21 seeded games (455 actions, every rule and booster) in JavaScript and records the exact board after each action; `tests/run_tests.gd` replays them in Godot and fails on any difference. Change a rule in both files, then regenerate the vectors and re-run the tests.

## The 3D art (Blender)

Everything visual is made by scripts, so it can be changed and remade. Blender 5.1 runs as a Python module (`pip install bpy==5.1.2 shapely pillow numpy`, Python 3.13); from `charge-ios`:

```
python3 tools/blender/pieces.py models/pieces.glb   # all piece, tile and frame models (a few seconds)
python3 tools/blender/backdrops.py                  # the five zone backdrops, Cycles (several minutes)
python3 tools/blender/icons.py                      # goal pictures and UI icons, Cycles (about a minute)
```

You can also open any of these in the Blender app (Scripting tab, open the file, Run Script) to see and tweak the scenes. After remaking the models, open the project in Godot once so it re-imports them.

The game uses the Compatibility renderer, so the same build runs on older iPhones and in a web browser. The board is drawn in its own 3D view at the phone's full resolution, with 4x anti-aliasing.

## Checks

From `charge-ios` (Godot on your PATH as `godot`):

```
godot --headless --path . --script res://tests/run_tests.gd     # rules + cross-check vectors + levels
godot --headless --path . --export-release "Web" build/web/index.html
node tests/web_play.js                                           # plays the web build in phone-sized Chromium
xvfb-run -a godot --path . -- --shot level=45 out=/tmp/a.png    # a screenshot of any level (taps=best,best to play)
```

From `charge-core`:

```
node --test test/*.test.js                 # JavaScript rule tests
node tools/charge-levels.js --games 200    # re-tune all 100 levels (a few minutes)
node tools/charge-vectors.js               # regenerate the cross-check vectors
```

## How original is it?

A web search of the App Store (November 2026) found relatives but no game with this exact design:

- [Chain Reaction Pro](https://apps.apple.com/app/id993527516), [Chain Reaction King](https://itunes.apple.com/app/id1530265281) and [Critical Mass: Chain Reaction](https://appgoblin.info/apps/com.sector7.chain_reaction) share the core rule (cells fill up and burst into their neighbours) but are 2-8 player or vs-computer strategy matches, without colours, falling orbs, goals or levels.
- [Ball Blast - Chain Reaction](https://apps.apple.com/us/app/-/id6759859679) and [Nova Chain](https://apps.apple.com/us/app/nova-chain/id6760411807) are tap-to-explode chain games without charging or move-limited goal levels.

Game rules can't be owned, so this is not a legal problem, but the core idea is not new; the level puzzle built around it is. Also check the name before release: "Charge" is a common app name, and "Nova" (the special orb) is close to Nova Chain.

## Before release

- Listen to the 18 sound effects and 6 music tracks (ElevenLabs Starter plan, commercial licence) and swap any you dislike; see `audio/SOURCES.md`.
- Decide on money: lives and timers, in-app purchases, ads, or paid up front. None are in the game yet; all affect the age rating.
- Test with people. The level limits come from simulated players.
- App icon: `icon.svg` is a placeholder; export a 1024×1024 PNG for the App Store.
- Fonts: Fredoka, SIL Open Font License (`fonts/OFL.txt`).
