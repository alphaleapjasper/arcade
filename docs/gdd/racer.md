# Skyline Rush: Game Design Document

**Version:** 1.0 · **Updated:** 2027-01-02 · [Features](#feature-index) · [Decisions](#decisions) · [Change log](#change-log)

## Summary
An endless hover-car racer down an elevated highway through a city at dusk that keeps getting faster.

You weave past barriers and traffic pods, hit ramps to clear gaps, grab energy cells and boost through anything. Near misses build a multiplier.

A run ends at the first crash you can't boost through.

| | |
|---|---|
| Genre and camera | Endless racer, chase camera |
| Audience | All ages, casual to mid-core |
| Platforms and input | Browser; drag, arrows or A D, phone tilt; tap or Space to boost |
| Session | One to three minutes a run |
| Engine | three.js r187; course rules in `src/racer/course.js` |
| References | Arcade endless runners; the look is a photographed city at dusk (until January 2027: an 80s airbrushed racing poster) |

## Pillars
1. **Speed you can read.** Hazards come in readable patterns with clear warnings, so a crash is the player's mistake.
2. **Risk pays.** Near misses and boosting through hazards score more than playing safe.
3. **Always a goal.** Missions unlock car skins, so a bad run still moves something forward.

## Core loop
```
drive → dodge and near-miss → cells → boost → faster zone → crash → missions and skins → again
```

## Feature index

| Feature | Status | Scope | Summary | Docs |
|---|---|---|---|---|
| Course generator | implemented | MVP | Seeded segments: barriers, pods, ramps, gaps, cells, boost pads | `src/racer/course.js` |
| Combo | implemented | MVP | Near misses build ×multiplier | `src/racer/main.js` |
| Boost | implemented | MVP | Meter from cells; smash through anything while it lasts; a tap is held 0.15 s | `src/racer/main.js` |
| Zones | implemented | MVP | Five city zones as distance grows | `src/racer/world.js` |
| Missions and skins | implemented | MVP | Missions unlock six car skins | `src/racer/save.js` |
| Online race | implemented | MVP | Up to four race to 3,000 m; rivals are see-through cars | `src/shared/feed.js` |
| Loading poster | implemented | polish | The car drives the lap's real height profile to the line; the title stands on the hills (rebuilt version) | `src/loading/racer.js` |

## Decisions

| ID | Date | Decision | Alternatives considered | Why | Affects |
|---|---|---|---|---|---|
| D-001 | 2026 | Ramps launch the car; there is no jump button | A jump button | One less input on a phone; ramps add rhythm | controls |
| D-002 | 2026 | Online races run each player's own copy from the shared seed | A server-run race | No server simulation; the free plan holds | online |

## Change log
- 2027-01-02: photographic look. This version: dusk skies, painted lanes, weathered concrete and glass, light from a real evening. Rebuilt version: panel gaps, fasteners, flake and stone chips on the cars, contact shadows, lens blur off the track.
- 2026-12-30: the rebuilt version no longer freezes while loading on an iPad; an iPad without WebGPU gets the light graphics.
- 2026-12-30: loading poster; the rebuilt version is for computers and tablets, phones play this one.
- 2026-12-17: key art on the loading screen and share image.
