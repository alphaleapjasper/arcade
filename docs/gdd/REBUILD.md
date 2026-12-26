# The rebuild: one dark mythic world

**Started:** 2026-12-25 · **Branch:** `feat/cinematic-realism` · **Status:** the hall opens the four rebuilt games: Skyline Rush (`racer/circuit.html`), Glowguard (`guard/garden.html`), Fuse (`fuse/arena.html`) and Pulse (`pulse/live.html`). Charge was rebuilt too, then taken out of the Arcade. Next: online play in the rebuilt games, then retiring the earlier versions

> **Direction changed on 2026-12-25.** After playing the first slice (a temple action game, `guard/next.html`), the owner asked for the *original* five games in cinematic realism: each keeps its own world, cast, towers and maps, with mechanics as deep as the slice's. The "one dark mythic world" plan below no longer applies. The engine and the forge do. The spec for each game is its key art, its cards and its design page.

> **And again that night.** The owner called the rebuilt five "a joke" next to Project Motor Racing and asked for photoreal, AAA-level games, with permission to drop the old designs. Skyline Rush is the first one rebuilt to that bar: compare new work against real screenshots of the game named, not against our own last version. Glowguard followed on 2026-12-26, after the owner said the racing game was exactly the level wanted. Fuse, Pulse and Charge followed the same day.

> **Four games, not five.** Later on 2026-12-26 the owner looked at the new Charge, said it doesn't look good and asked to remove it. Both the old web game and the rebuild are gone; the iPhone build (`charge-ios/`, `charge-core/`) stays.

## Glowguard (`src/glow/`)

Four groves in an old forest, measured against Black Myth: Wukong. The keeper (1.8 m) fights on a flagstone road between lanterns up to 5.5 m tall; one key lifts the camera to the building view, where the near trees step aside and the lanterns pool light on the ground.

| Piece | State |
|---|---|
| The groves (`grove.js`): Glow Valley at first light, Twin Rivers at night after rain, Spiral Core in golden autumn, Crossfire at a burning dusk. Giant trees (`tools/forge/elder.py`), the race circuit's path-traced forest all round (`public/realm/ring/*_trees*`), flagstones, ruins, moss, leaves, light shafts through a canopy only the sun can see | built |
| The five lanterns as temple beacons that gain a roof with each upgrade (`tools/forge/beacon.py`, `lanterns.js`), their build icons (`beacon_icons.py`) | built. The owner has seen and approved them in place of the brass ones |
| The seven Gloom, jointed (`tools/forge/gloom.py`, `herd.js`) | built earlier, unchanged |
| Rules: the original game plus the keeper, parry, overcharge, shatter (`rules.js`, `bot.js`, `tests/glow-rules.test.js`) | unchanged |
| The page (`main.js`, `scene.js`, `input.js`, `guard/garden.html`) | `tests/glow.cjs` passes on desktop, phone and WebGL 2 |

Speed at 1600x900 on an M4 Pro, tier 2: a typical frame took 17 ms while another program was using the graphics chip (a light control page ran three times slower than usual at the same moment); tier 0, 6 ms. Measure again on a quiet machine.

Known issues: careless keepers still win most maps; the Gloom would gain from denser fur and wet stone; no online co-op yet.

## Skyline Rush (`src/circuit/`)

A circuit-racing sim: twelve GT cars on the Skyline Ring, 3.285 km of road in wooded hills. The arcade runner on the highway is gone.

| Piece | State |
|---|---|
| The car (`tools/forge/gt.py`, `gt_cabin.py`, `gt_export.py`): GT shell, aero, slicks, a full cockpit with a driver whose arms follow the wheel; three detail levels | built |
| Twelve liveries laid on in car space (`tools/forge/livery.py`), invented sponsors on boards (`boards.py`) | built |
| The circuit (`tools/forge/circuit.py`): centre line, camber, kerbs, run-off, barriers, computed racing line, land, 20,000 trees; baked far light (`ringbake.py`), road wear (`roadmap.py`), buildings (`ringside.py`) | built |
| Forest (`tools/forge/groves.py`, `pack_groves.py`): scanned trees path-traced from twelve sides under each mood's own sun and sky | built for evening, day and rain |
| Physics (`car.js`, 400 steps a second): four tyres with slip, load, heat and relaxation, springs, downforce, slipstream, V8, gearbox, differential, ABS, traction and stability control, damage; surfaces in `track.js` | built and tested |
| Rivals on the same physics (`driver.js`), the race itself (`race.js`), keyboard hands (`hands.js`) | built and tested (`tests/circuit-rules.test.js`) |
| Renderer (`film.js`): cascaded shadows, haze from the sky's own colours, wet reflections, live reflections on the cars (`probe.js`), motion blur; smoke, dust, sparks, spray (`fx.js`); engine sound from its own firings (`engine.js`, `sound.js`) | built |
| Page (`racer/circuit.html`, `main.js`): title over a live race, car and race setup, five views, results | built; `tests/circuit.cjs` passes on desktop, phone, autopilot, rain, WebGL 2 and all three tiers |

Build order: `circuit.py`, `roadmap.py`, `ringbake.py`, `skies.py`, `groves.sh`, `pack_groves.py`, then `gt.sh`, `boards.py` and `node tools/forge/build.mjs ringside`. The Python steps use `tools/forge/.raw/venv` (numpy, scipy, pillow, opencv-python-headless). Run `groves.sh` alone: each scan needs several gigabytes.

Speed at 1600x900 on an M4 Pro, full grid, tier 2: a typical frame takes 9 to 11 ms. Another program was using the graphics chip during every measurement, so the slow end isn't known yet. The evening circuit is about 25 MB to download.

New save key: `arcade.racer.gt`. The old game's save is left alone. Not yet: the online race, a ghost in the time trial, pit stops, damage you can see. The daily challenge "collect cells" can't be done here.

## Pulse (`src/beat/`)

A stadium show, measured against Guitar Hero Live. You play four pads at the end of a runway that runs through the crowd to the main stage, and everything answers the music: screens, beams, flames, and thousands of people who move on the beat.

| Piece | State |
|---|---|
| The crowd (`tools/forge/crowd.py`, `crowd_pack.py`): twelve people dressed, with strand hair, path traced through one beat in eight steps. Three lightings in one picture (stage glare, beams, runway), so the show colours them live (`people` in `surfaces.js`). About 9,000 at the top tier | built |
| The arena (`arena.js`, `tools/forge/arena.py`): truss, moving lights with beams, line arrays, subs, barriers, monitors, DJ booth, flame projectors, stands, phone torches | built |
| Screens: one picture for each song drawn by shader, plus the live spectrum at the sides (`screen` in `surfaces.js`); the runway is an LED floor | built |
| Stage flames simulated in Blender (`tools/forge/flame.py`), played by `src/realm/blast.js`; confetti, sparks | built |
| Rules (`rules.js`, `tests/beat-rules.test.js`): the old judge, untouched, so scores and bests carry over; around it the Drop, volume and dead rings | unchanged; autoplay still scores 1,000,000 on all 15 charts |
| Page, calibration (`pulse/live.html`, `main.js`) | `tests/beat.cjs` passes on desktop, phone, with real audio and WebGL 2 |

White flashes on the beat come at most about twice a second, and the calm camera setting cuts them to almost nothing.

Speed at 1600x900 on an M4 Pro with nothing else running: 10.5 ms at tier 2, 6.3 ms at tier 1, 2.2 ms at tier 0. About 3 MB to download, plus the song. Save key: `arcade.pulse.show` (best total with Drops). Not yet: the online duel.

## Fuse (`src/boom/`)

Four vinyl toys fighting on real tables, measured against It Takes Two and Astro Bot. One square is six centimetres, so a hammer is five squares long and a vice stands like a house.

| Piece | State |
|---|---|
| Four rooms (`rooms.js`), each a photographed place with its own surface, walls, light and scanned objects: the Workbench (steel nuts, chalk lines, tools), the Patio (stacked bricks, flagstones, a gnome), the Kitchen (sugar cubes on checkered tiles, fruit, pans), the Playroom (alphabet blocks and pencils on a wool rug, chess pieces) | built |
| Room pictures and light (`tools/forge/rooms.py`), pieces (`playset.py`), 28 scanned objects (`props.py`); sun through a lampshade, leaves or a window (cookies in `rooms.js`) | built |
| The blast (`tools/forge/blast.py`, `blast_pack.py`, `src/realm/blast.js`): fire and smoke simulated and path traced in Blender, played back as a flipbook with its own heat, light and cover | built |
| Fuselings, bomb, crate, hedge (`tools/forge/toys.py`); items are now enamel pins; interface portraits photographed in the game (`tools/forge/portraits.cjs`) | built |
| Rules (`rules.js`, `ai.js`, `tests/boom-rules.test.js`): the original round, step for step, plus throwing a bomb and one charged move each (Blink, Flare, Thicket, Spring) | unchanged |
| Page and controls (`fuse/arena.html`, `main.js`, `boom.css`) | `tests/boom.cjs` passes on desktop, phone, autoplay and WebGL 2 |

Speed at 1600x900 on an M4 Pro with nothing else running: a typical frame takes 11.9 ms at tier 2, 7.6 ms at tier 1, 3.6 ms at tier 0. About 23 MB to download. Saves carry over. Not yet: online battles (the new rules use no engine maths, so lockstep can take them).

## The hall (`src/gallery/`)

The owner said the old hall "doesn't look impressive and ultrarealistic" and that its cards had not changed. It is now a place: a concrete gallery 30 m wide and 15 m high, lined with arches, with an exhibit for each game at life size or larger.

| Piece | State |
|---|---|
| The building, bronze sign, coffers, openings, polished floor (`tools/forge/museum.py`) | built |
| Exhibits: the GT car on a turntable under three long lights; an old tree and the game's own lantern in a planted island under a sunbeam; the toys, bomb, blocks and nuts on an oak disc; Pulse's stage with 120 fans (`visitors.py`) | built |
| Photographs: five views for wide screens and five for phones, each in two layers with fifteen lamps apart (`museum_shoot.py`, `museum.sh`, about 35 minutes on an M4 Pro), packed to about 8 MB in all (`museum_pack.py`) | built |
| Live: lamps, depth, big screen, beams, smoke, dust, sparks, film response (`photo.js`); walking, pointing, swiping, music (`hall.js`) | built |
| Interface for every screen (`lobby.js`, `gallery.css`): names in each game's lettering, cards from the games, Progress, Today, Settings, About, offline | `tests/hall.cjs` passes on desktop, phone and without WebGL 2 |

The racing close-up leaves out the toys that stand behind the car in the wide view, so the car is alone.

## Still to do

- Online play in all four (co-op, race, duel, battle).
- Retire the earlier versions once the rebuilt games have online play.

---

# The earlier plan and the temple slice

The five games are being rebuilt from zero: new gameplay, new art, one shared world. The neon and toy look goes away. This page is the plan; each game's own page takes over once it is playable.

## The world

A mountain with five shrines, each lit by a great lamp. A cold ash-fog called **the Hush** put the lamps out. Where it settles, statues and the dead get up and walk. You are **the Warden**: a bronze-masked lamp keeper with a long blade and one live flame.

- **Feels like:** weathered stone, verdigris bronze, wet moss, mist, low sun through smoke. Quiet, then violent.
- **Light tells the story:** warm light is yours, cold light is theirs. Nothing else glows.
- **Original only:** no names, characters, creatures or designs from an existing game, film or book.

## The games

| Game | Was | Becomes |
|---|---|---|
| **Glowguard** | Tower defence from above | Third-person action defence. You fight beside the guardians you raise on stone plinths around the great lamp. Waves, then a boss, the Bell-Bearer. |
| **Fuse** | Bomb arena with toy robots | Fire-pot duels between masked acolytes in a flooded courtyard. Pots are thrown, pillars fall, fire spreads on oil. |
| **Skyline Rush** | Neon hover-car runner | A bronze wind-sled down a plank road hung on the cliffs, with drifting, rivals to ram and a storm serpent behind you. |
| **Pulse** | Four-lane rhythm game | A war-drum rite before a sleeping colossus. Phrases alternate between striking and answering, and it wakes as you play. |
| **Charge** | Candy-gem chain puzzle | Jade seals on a bronze altar. Heat travels through real stone; boss seals fight back. |
| **The hall** | Neon portals | The mountain path, with one gate per shrine. |

## Engine: `src/realm/`

- **Renderer:** three.js WebGPU with TSL shaders, and WebGL 2 as the fallback.
- **Picture:** screen-space global illumination, contact shadows, god rays, temporal anti-aliasing, depth of field, bloom, AgX tone mapping, a light grade and grain.
- **Tiers:** 2 is a desktop graphics chip, 1 a laptop or strong phone, 0 everything else. The scene is the same; effects, shadow size and foliage density change.
- **Rules stay separate:** each game's rules run at a fixed 60 Hz with no DOM, no wall clock and seeded randomness, so Node can test them.

## Forge: `tools/forge/`

Source assets are CC0 and listed in `tools/forge/sources.json`. `fetch.mjs` downloads them to a gitignored folder, and the Blender and Python scripts turn them into the small files in `public/realm/`.

## Order of work

1. Engine, materials and the Lamp Terrace.
2. The Warden: model, animation, combat.
3. Enemies, guardians, waves, the boss.
4. Menus, sound, touch, saves, tests. The new Glowguard replaces the old page here.
5. The other four games and the hall, one at a time.

## Glowguard, as built

- **The fight:** a three-blow light chain, a charging heavy blow, a roll you can't be hit through, a guard whose first 0.19 s parries, a riposte on anything reeling, a cone of flame, and three flasks.
- **Guardians:** Bell, Drum, Urn, Censer, Mirror, on six plinths, three ranks each, paid for in embers.
- **The Hush:** husks, runners, ash throwers, stone sentinels, and the Bell-Bearer, who calls for help at half health.
- **Length:** eight waves, about four and a half minutes.
- **Balance** (`src/glowguard/bot.js`, 20 seeds): a player who answers 95% of blows wins 16, one who answers 60% wins 14, one who never dodges wins 1.
- **Saves:** new fields beside the old stars in `arcade.guard`; nothing old is changed.

Not carried over yet: online co-op, more than one map, daily-challenge wording, and the hall's live portal.

## Work on it

```sh
node tools/forge/fetch.mjs                 # source assets, about 400 MB, once
node tools/forge/build.mjs arch            # or props, chars, motion; add a name to build one (Blender 4.5 or 5.3)
python3 tools/forge/textures.py            # needs Pillow and NumPy
node --test tests/glowguard-rules.test.js  # rules and balance
node tests/glowguard.cjs                   # real mouse, keys and touch (WEBGL=1 tests the fallback)
```

Flags on `guard/next.html`: `?tier=0|1|2`, `?seed=N`, `?wave=1..8`, `?autoplay` with `&skill=0..1` and `&timescale=N`.
