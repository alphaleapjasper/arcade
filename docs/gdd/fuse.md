# Fuse: Game Design Document

**Version:** 1.0 · **Updated:** 2027-01-02 · [Features](#feature-index) · [Decisions](#decisions) · [Change log](#change-log)

## Summary
A bomb-arena battle for four Fuselings, the toy robots Blip, Ember, Moss and Pip. You drop bombs to blast crates, find power-ups and trap rivals.

Blasts set off chain reactions, and after a minute the walls close in. The last bot standing wins the round; the first to 1, 3 or 5 round wins takes the match.

| | |
|---|---|
| Genre and camera | Arena battle, top-down 3/4 |
| Audience | All ages; party and casual |
| Platforms and input | Browser; touch stick and bomb button, arrows or WASD and Space, gamepad |
| Session | A round lasts 1 to 2 minutes; a match up to about 10 |
| Engine | three.js r187; rules in `src/fuse/rules.js` (no DOM, 60 Hz, seeded) |
| References | The classic grid bomb-battle genre; the cast and look are original |

## Pillars
1. **Characters you pick.** Each Fuseling has a face and a personality on the select screen, on the board and on the result card.
2. **Fair chaos.** Chains are big but readable: the danger map that the bots use is the same truth the player sees.
3. **Forgiving controls.** Corner assist and a turn buffer make the grid feel like the player meant it.

## Core loop
```
pick Fuseling and bots → round: bomb, collect, trap → last one standing → match result, XP → rematch
```

## Feature index

| Feature | Status | Scope | Summary | Docs |
|---|---|---|---|---|
| Rules | implemented | MVP | 15×13 grid, bombs, chains, kick, shield, sudden death | [README](../../README.md#fuse-rules-and-bots) |
| Bots | implemented | MVP | Danger-map AI, three levels | `src/fuse/ai.js` |
| Character select | implemented | polish | Portraits and personality lines | [art bible](../art/ART.md) |
| Result portraits | implemented | polish | Winner celebrates; your defeated face when you lose | `src/fuse/main.js` |
| Turn buffer | implemented | polish | A turn pressed up to 120 ms before a gap still happens, on every input | `src/fuse/main.js` |
| Online battle | implemented | MVP | Up to four, bots in empty seats, lockstep | `src/fuse/main.js` |
| Loading poster | implemented | polish | A spark burns along the cord to the bomb while the Fuselings watch; the blast opens onto the game (rebuilt version) | `src/loading/fuse.js` |

## Decisions

| ID | Date | Decision | Alternatives considered | Why | Affects |
|---|---|---|---|---|---|
| D-001 | 2026 | Lockstep online with deterministic rules and no engine maths | Server authority | Free server; identical results | rules, ai |
| D-002 | 2026-12 | The turn buffer lives in input code, not the rules | In the rules | Keeps lockstep and replays unchanged | input |
| D-003 | 2026-12 | Portraits are 2D art, made from one approved cast sheet | Rendered from the 3D bots | Expressions sell the characters; the sheet keeps them on-model | UI |

## Open questions
- **Idea:** the 3D bots could show the same expressions as the portraits (blink, squint before a blast, cheer).

## Change log
- 2027-01-02: photographic look. This version: real stone, timber and iron in place of the neon, each arena lit by a photographed room. Rebuilt version: wood grain, rust and stencils on the crates, light through the vinyl, and loose debris on every table.
- 2026-12-30: the rebuilt version no longer freezes while loading on an iPad, eases its graphics when a device is slow, and draws only the blocks on the board.
- 2026-12-30: loading poster; the rebuilt version is for computers and tablets, phones play this one.
- 2026-12-17: character select portraits, result portraits, turn buffer for keys and gamepad.
- 2026-12-17: setup screen redesign for phones: square portraits on cards in each bot's colour, even option grids, full-width Play online, one-line hint.
