# Pulse: Game Design Document

**Version:** 1.0 · **Updated:** 2027-01-02 · [Features](#feature-index) · [Decisions](#decisions) · [Change log](#change-log)

## Summary
A four-lane rhythm game on a concert stage. Notes ride down lanes toward a hit line, and you tap (or press D F J K) as each arrives.

The fun is landing a hard chart cleanly. Timing is judged against the audio clock, so a good run feels earned, never lucky.

A run is one song; it ends when the song ends or the life gauge runs out.

| | |
|---|---|
| Genre and camera | Rhythm game, low chase camera over a 3D highway |
| Audience | All ages; casual on Easy, core players on Hard |
| Platforms and input | Browser, phone and desktop; touch lanes or D F J K |
| Session | One song, 1.5 to 2.5 minutes |
| Engine | three.js r187, Web Audio |
| References | Lane rhythm games in general; the look is a real stage and its lights, in the songs' synthwave colours |

## Pillars
1. **The music is the clock.**
   - Every judgement uses the audio context time, never the frame time.
   - Charts sit on a fitted beat grid, so a missed note is always the player's miss.
2. **Every note is in the song.**
   - Notes are only placed where the music has a hit.
   - A chart never needs three fingers.
3. **One more song.**
   - A run is short, the grade and best score show at once, and Retry is the biggest button.

## Core loop
```
pick song and difficulty → play → grade, best, XP → retry or a harder chart
```
- **Seconds:** tap, hold, chords, combo, Fever.
- **Minutes:** a song; the life gauge.
- **Between sessions:** bests per chart, arcade XP, daily challenges, online duels.

## Feature index

| Feature | Status | Scope | Summary | Docs |
|---|---|---|---|---|
| Charts | implemented | MVP | Generated offline from the audio by `tools/beatmap/`; Easy, Normal and Hard | [README](../../README.md#pulse-charts) |
| Judgement | implemented | MVP | Perfect, Great, Good, Miss on the audio clock; early and late counts | `src/pulse/judge.js` |
| Life gauge and Fever | implemented | MVP | Misses drain; streaks fill Fever for bonus score | `src/pulse/main.js` |
| Calibration | implemented | MVP | Per-device offset | `src/pulse/main.js` |
| Song covers | implemented | polish | A cover on a spinning record in the song select and results | [art bible](../art/ART.md) |
| Online duel | implemented | MVP | Two players, same song and seed, rivals bar and versus card | `src/shared/feed.js` |
| Loading poster | implemented | polish | The five songs light the five letters, bar by bar, over the crowd (rebuilt version) | `src/loading/pulse.js` |

## Decisions

| ID | Date | Decision | Alternatives considered | Why | Affects |
|---|---|---|---|---|---|
| D-001 | 2026 | Each chart stores an anchor hit, matched in the decoded audio | A fixed offset per browser | Browsers pad mp3 starts differently | charts, judge |
| D-002 | 2026 | Autoplay must score 1,000,000 on every chart | Spot checks | It proves every note is reachable | tests |
| D-003 | 2026-12 | Covers are static art, not 3D | 3D emblem only | They read at thumbnail size and give each song an identity | song select |

## Open questions
- **Risk:** five songs is a small library. Adding one takes an mp3 plus two scripts (README).

## Change log
- 2027-01-02: photographic look. This version: a worn stage deck on a concrete hall floor. Rebuilt version: cables, tape, set lists and bottles along the runway, and pads that glow through like silicone.
- 2026-12-30: the rebuilt version no longer freezes while loading on an iPad, and eases its graphics when a device is slow.
- 2026-12-30: loading poster. The rebuilt version stays on phones.
- 2026-12-17: song covers on the select and results.
