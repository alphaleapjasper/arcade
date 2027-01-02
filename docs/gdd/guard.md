# Glowguard: Game Design Document

**Version:** 1.0 · **Updated:** 2027-01-02 · [Features](#feature-index) · [Decisions](#decisions) · [Change log](#change-log)

## Summary
A storybook tower defence. Lantern-guardian towers protect a glowing core in a garden from the Gloom, cute-creepy shadow critters that march along a cobbled road.

You build and upgrade five tower types and choose their targets. You can call waves early for gold.

A map is won by surviving every wave and lost when the core's lives run out.

| | |
|---|---|
| Genre and camera | Tower defence, fixed lanes, high 3/4 diorama |
| Audience | All ages; casual to mid-core |
| Platforms and input | Browser; tap twice to build on a phone, click or keys 1–5 on desktop |
| Session | 10 to 25 minutes a map; four maps |
| Engine | three.js r187; rules in `src/guard/rules.js` (no DOM, 60 Hz) |
| References | The lane tower-defence genre; the storybook garden look is our own |

## Pillars
1. **Know your enemy.** You always see what the next wave brings, and each new creature is introduced once, with how to beat it.
2. **Every tower has a job.**
   - Pulse: single targets and flyers.
   - Arc: groups.
   - Frost: slowing.
   - Mortar: ground splash.
   - Lance: armour.
   - Five silhouettes, five roles.
3. **Greed is a choice.** Calling a wave early pays gold but leaves less time to build.

## Core loop
```
build → call wave (early for gold) → watch, upgrade, retarget → income → harder wave → boss → stars → next map
```

## Feature index

| Feature | Status | Scope | Summary | Docs |
|---|---|---|---|---|
| Rules and waves | implemented | MVP | Paths, armour, slow, splash, chains, pierce; waves 1–9 hand-set, then mixes with Titans | [README](../../README.md#glowguard-rules-and-waves) |
| Next-wave preview | implemented | polish | Enemy cards with counts under the wave counter; NEW and boss marks | `src/guard/main.js` |
| Enemy intro card | implemented | polish | The first time a type appears: name, trait and counter (saved as `guard.seen`) | `src/guard/main.js` |
| Stars and maps | implemented | MVP | Up to three stars; a win unlocks the next map | `src/guard/save.js` |
| Co-op | implemented | MVP | Two players, own gold and towers, shared lives; lockstep | `src/shared/lockstep.js` |
| Loading poster | implemented | polish | A light walks the road, lights five lanterns and the title (rebuilt version) | `src/loading/guard.js` |

## Decisions

| ID | Date | Decision | Alternatives considered | Why | Affects |
|---|---|---|---|---|---|
| D-001 | 2026 | Co-op gives each player 60% income and enemies ×1.2 health; solo unchanged | A shared purse | Each player owns their choices | rules |
| D-002 | 2026-12 | The tower bar keeps icons rendered from the 3D towers | Painted icons | They match what is on the board | UI |
| D-003 | 2026-12 | Intro cards never pause the game | A modal card | Co-op runs in lockstep and can't pause for one player | UI |

## Change log
- 2027-01-02: photographic look. This version: natural greens, weathered towers, a wooded valley under the board. Rebuilt version: contact shadows, grit and twigs along the road, and leaves the sun shines through.
- 2026-12-30: the rebuilt version no longer freezes while loading on an iPad, or at the first sword stroke, and eases its graphics when a device is slow.
- 2026-12-30: loading poster; the rebuilt version is for computers and tablets, phones play this one.
- 2026-12-17: next-wave preview and first-time enemy cards.
