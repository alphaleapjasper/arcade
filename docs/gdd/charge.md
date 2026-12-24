# Charge: Game Design Document

**Version:** 1.0 · **Updated:** 2026-12-17 · [Features](#feature-index) · [Decisions](#decisions) · [Change log](#change-log)

## Summary
A chain-reaction puzzle. You tap an orb to charge it; at four it bursts and charges its neighbours, which can burst in turn.

Each level has goals and a limited number of taps, so the fun is finding the one tap that sets off the whole board.

The game shares one rules file and 100 levels with the Godot iPhone build in `charge-ios/`.

| | |
|---|---|
| Genre and camera | Puzzle, fixed 3/4 view of a glass board |
| Audience | All ages, casual |
| Platforms and input | Browser, phone first; tap or click |
| Session | One level is about a minute; 100 levels in five zones |
| Engine | three.js r187; rules in `charge-core/src/charge-core.js` |
| References | Classic chain-reaction puzzles; the jewel look is our own |

## Pillars
1. **One tap, big payoff.** The best moves are short to make and long to watch: the chain is the reward.
2. **Same game everywhere.** The web build runs the Godot build's rules and levels unchanged, and the saves keep that build's shape.
3. **Never stuck for long.** An idle hint shows a good move after a few seconds, and boosters rescue a bad board.

## Core loop
```
read goals → tap → chain plays out → goals tick → stars → next level
```
- **Seconds:** tap, then the chain animation.
- **Minutes:** a level with its goals and taps.
- **Between sessions:** stars, zones, a daily gift, arcade XP, online duels on the same board.

## Feature index

| Feature | Status | Scope | Summary | Docs |
|---|---|---|---|---|
| Rules and levels | implemented | MVP | Shared core, 100 levels, Novas, Prisms, stones, ice, smog | `charge-core/src/charge-core.js` |
| Zones | implemented | MVP | Dusk, Aurora, Deep Sea, Ember, Cosmos, painted live by one shader | `src/charge/backdrop.js` |
| Idle hint | implemented | MVP | Highlights the best move after 6 s idle | `src/charge/board.js` |
| Boosters and daily gift | implemented | MVP | Economy shared with the Godot build | `src/charge/economy.js` |
| Online duel | implemented | MVP | Same board for two; clearing beats not clearing, then fewer moves, then fewer goals left | `src/charge/main.js` |

## Decisions

| ID | Date | Decision | Alternatives considered | Why | Affects |
|---|---|---|---|---|---|
| D-001 | 2026 | Rules and assets come from `charge-ios/` and `charge-core/`, copied at build time | A separate web port of the rules | One source of truth for both builds | all |
| D-002 | 2026 | Gems are cut from outlines in code | Downloaded models | Small download, crisp at any size | look |

## Change log
- 2026-12-17: key art on the loading screen.
