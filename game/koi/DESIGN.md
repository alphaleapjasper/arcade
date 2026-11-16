# Koi Ripple: game design

Working title. An original one-tap game for iPhone and iPad, for any age. Written 16 November 2026 from a working prototype and a simulated-player balance run, so every rule below is one that has been built and played by the test players, not only imagined.

Playable prototype: `dist/standalone.html` (any browser) or the published page. Rules engine: `src/sim.js`. Balance figures: `balance/REPORT.md`.

## The game in six rules

1. **Tap the water.** A food pellet lands and a ripple spreads from it.
2. **The ripple calls the first two fish it touches.** They swim to the food. Nobody else moves.
3. **Two fish of the same kind that meet fuse into the next kind.** There are eleven kinds, from Fry to the golden Ogon. Two Ogon become a dragon and leave the pond.
4. **A fusion makes its own small ripple.** A same-kind fish close by joins in, so a well-placed fusion sets off a chain, and each link in a chain scores more.
5. **Every tap lets one new fish in from the stream.** The next two are visible, waiting in the stream.
6. **The pond must not overfill.** Resting fish keep their distance from each other. When there is no room, a fish is pushed onto the pale shallows at the rim; if it stays there for 3 seconds of moving water, the game ends.

Nothing happens unless the player taps. There is no clock and no speed-up. Even the 3-second countdown only runs while the water is moving, so a player can stop and think at any moment.

## Why it is not a copy

In drop-and-merge games (Suika Game and its many versions) the player places the new piece. Here the player never places or touches a piece. They choose a spot, and the pond's own geometry decides which two fish answer. The skill is reading who is nearest to where, and keeping the pond arranged so the right two fish are neighbours.

Closest existing games found, and how they differ:

| Game | What it is | Difference |
|---|---|---|
| [Merge Rot Fish Drop](https://apps.apple.com/lc/app/merge-rot-fish-drop/id6686405519) and other Suika-style fish games | Drop a fish into a cup; same kinds merge | You place the piece; gravity packs it |
| [Fishmerge](https://frvr.com/play/fishmerge/) | Tap food to spawn fish, drag matching pairs together | Direct drag-and-drop merging |
| [Zen Koi Classic](https://apps.apple.com/app/id896575207) | Steer one koi that eats prey, grows, becomes a dragon | You are one fish; no merging puzzle |
| [Little Koi](https://apps.apple.com/app/id6831537348) | Eat smaller fish, dodge bigger ones | Arcade eat-and-grow |
| [Pocket Pond 2](https://apps.apple.com/app/id498375421), [锦鲤 好运连连](https://apps.apple.com/us/app/id1606900654) | Pond toys: fish come to your touch | No goal, no fusing |
| [Fish Kingdom Idle Merge](https://apps.apple.com/us/app/id6720739889) | Idle game, merge fish on a grid | Grid merge, idle economy |

Searches were run in English, Japanese and Chinese for the mechanic (lure, bait, feed, call, ripple plus merge) and for the name. No game was found where fish are called to food and fuse, and no game called "Koi Ripple" (Koitopia sells an item called "Koi Ripples Cache"). This is a web search, not a full store audit: it cannot prove that no such game exists. Do a trademark and store-name check before committing to the name.

## What the simulated players changed

Three versions of the lure were built and tested before the rules above. This is the main design finding.

| Version | Rule | What the test players showed |
|---|---|---|
| 1 | Every fish inside the ripple swims to the food | Random tapping reached the top kind in 75% of games. Stirring the pond was as good as thinking, so the game played itself |
| 2 | The ripple calls only the two nearest fish | Better, but a crowded pond still fused by itself whenever fish were jostled together. Random tapping lasted about 390 taps against 550 for a careful player |
| 3 | Version 2, plus resting fish keep personal space, plus a fusion calls a nearby partner | Fish now touch only when the player calls them together. Random tapping tops out around kind 7, a casual player around 9, a planning player reaches 10 or 11 |

Version 3 also made the pond better to look at: a game ends with about 17 fish on screen, each with room around it, instead of a packed jar.

## The eleven kinds

Names are real goldfish and koi varieties. Each kind differs in size, shape and pattern, never by colour alone.

| # | Kind | Look | Body radius | Swim speed | Score when made |
|---|---|---|---|---|---|
| 1 | Fry | small, plain grey-green | 4.7 | 46 | 1 |
| 2 | Medaka | pale yellow | 5.5 | 43 | 3 |
| 3 | Wakin | solid orange | 6.4 | 41 | 6 |
| 4 | Comet | white with red patches, long tail | 7.5 | 38 | 10 |
| 5 | Shubunkin | blue with orange patches and black speckles | 8.8 | 36 | 15 |
| 6 | Kohaku | white with three red patches | 10.3 | 33 | 21 |
| 7 | Sanke | white, red patches, small black marks | 12.1 | 31 | 28 |
| 8 | Showa | black with red and white | 14.1 | 28 | 36 |
| 9 | Asagi | blue net pattern, red sides | 16.5 | 26 | 45 |
| 10 | Tancho | white with one red crown | 19.3 | 23 | 55 |
| 11 | Ogon | solid gold | 22.6 | 21 | 66 |
| | Dragon | two Ogon fuse and leave up the stream | | | 200 |

Units: the pond is 92 wide and 156 tall. Radius grows 17% per kind. Speed falls 5.5% of the Fry's speed per kind, so big fish are slow to answer a call. Scores are multiplied by the position in the chain (second fusion in one tap counts double, third triple).

## System design

| Part | Rule | Why |
|---|---|---|
| Turn | One tap = one pellet + one new fish | The player sets the pace; the pond fills only through their own taps |
| Call | The two fish whose bodies are nearest the pellet | Readable at a glance, and the same every time |
| Eating | First fish to arrive eats; the other glides on and stops | Fish that are far apart or blocked may not meet: distance and obstacles matter |
| Bodies | Heavier fish are harder to push | Big fish become walls; where you leave them matters |
| Personal space | Resting fish settle 1.5 body-widths apart | No accidental fusions; a full pond is visibly full |
| Chain | A new fish calls one same-kind fish within 10 units of its body | Chains can be planned: fuse next to a waiting partner |
| Stream | New fish enter at the top and glide a short way in | The stream mouth clogs if it is never cleared: a second, local way to lose |
| What enters | Fry and Medaka at first; Wakin after the player has made kind 4, Comet after 6, Shubunkin after 8 | The game opens gently and widens as the player proves they can cope |
| Help | When the pond is getting full, 3 in 10 new fish are a partner for a small fish that has none | Softens bad luck. It comes from the game's seed, so two players of the same daily pond get the same help |
| Loss | A fish pushed more than halfway into the shallows for 3 seconds of moving water | A warning ring counts down on the fish and the rim glows, so the end is never a surprise |
| Opening | Five fish already in the pond; first six arrivals fixed | A fusion on the first or second tap, whatever the player does |

All tuning values live in `DEFAULTS` at the top of `src/sim.js`.

## Is it fair, and does skill matter?

Checked with three simulated players over seeded games (`balance/run.js`). They show how long games last and whether better play scores more. They cannot show whether the game is fun: that needs people.

Note: the figures below and in `balance/REPORT.md` are from the run made before the water was tuned to settle faster (drag 5, spacing force 30, entry speed 70). A 200-game check with the current values gave a random tapper 92 taps and a casual player 149 taps. The full run with the current values is in progress and will replace these.

| Simulated player | Stands in for | Games | Taps per game (median) | Median score | Usual top kind | Reached Ogon |
|---|---|---|---|---|---|---|
| Random taps | a very young child | 500 | 105 | 1,184 | Kohaku (6) | 0% |
| Nearest matching pair, no planning | a casual adult | 500 | 145 | 2,234 | Asagi (9) | 0% |
| Tries about 30 taps ahead by one move | an expert | 200 | 345 | 6,492 | Tancho (10) | 39% |

Against the six targets set before building:

| Target | Result | Met? |
|---|---|---|
| A random tapper lasts 25 taps or more | 105 taps | Yes |
| A random tapper gets a fusion within 2 taps in 95% of games | 98.8% | Yes |
| A casual player's game is about 120 taps (90-160) | 145 taps | Yes |
| An expert scores 8 times a random tapper | 5.5 times | No |
| Luck moves a casual player's score by 25-40% from game to game | 42% | No |
| In 60% of a casual player's losses, a fusion was still on offer in the last 3 taps | 73% | Yes |

Two targets were missed. The skill gap is real and ordered (each step up in play roughly doubles or triples the score) but smaller than the 8 times I aimed for. Luck is slightly above the band, and the help rule made no measurable difference to it in testing. Neither was fixed by changing the scoring to flatter the figures. No simulated player ever raised a dragon.

At about two seconds a tap, a casual game is roughly five minutes and an expert game over ten. That is longer than the 2-6 minutes first planned; a smaller pond would shorten it.

## The first minute

No tutorial screens and almost no words. A ring pulses between the two matching Medaka; one line says "Tap the water between two fish that look alike". The first tap fuses them. Three more one-line hints appear over the first ten taps (a new fish enters each tap; the ripple calls the two nearest; keep the pond from filling), then nothing.

## Why people come back

| Pull | How |
|---|---|
| The next kind | A row of eleven fish along the bottom: found kinds in colour, the next one a shadow with a question mark |
| One more go | A casual game is about five minutes, restart is one press, and most losses come with a fusion still in sight |
| Daily pond | The same stream of fish for everyone that day. In the full game: one scored try, a picture of your final pond to share |
| Mastery | Chains, keeping the stream mouth clear, sorting the pond by size |
| The dragon | Needs two Ogon. None of the simulated players managed it, which is the point: it is the long-term goal |

Left out on purpose: lives, energy timers, loot boxes, adverts, streaks that punish a missed day, and notifications switched on by default. The game is meant for children as well as adults, and these are the tricks that make a game compulsive without making it good.

## Look, sound and touch

- **Look.** A pond seen from above. Flat, clean shapes with soft shadows under each fish, light moving on the water, lily pads at the rim. Day palette in light mode, night palette in dark mode. Fish swim with a moving spine, so they feel alive even at rest.
- **Type.** Shippori Mincho for the score and titles, Zen Maru Gothic for everything small.
- **Sound.** Quiet water. Each fusion rings a note from a five-note scale; bigger kinds and longer chains climb higher, so a chain plays a rising phrase. All sound is generated in code: no audio files.
- **Touch (native build only).** A light tick when the pellet lands, a soft bump on a fusion that strengthens along a chain, a long roll for the dragon. iPhone Safari has no vibration, so the web prototype has none.

## Access and safety

- One thumb, no reading needed after the first minute, no time pressure.
- Kinds differ by size, shape and pattern, so the game does not depend on telling red from green.
- Honours the system "reduce motion" setting (water light stops moving, fish sway less).
- No accounts, no data collected, nothing sent anywhere. Scores stay on the device.
- Suitable for an age 4+ rating as designed. Adding adverts or analytics would change that and bring children's privacy rules (COPPA, GDPR) into play.

## Money (open decision)

| Option | For | Against |
|---|---|---|
| Free, no adverts, one-time purchase (about $3-5) for extra ponds, seasons and night scenes | Largest audience; fits a children's rating | Most players never pay |
| Paid up front (about $3) | Simple, honest, no store-in-game | Far fewer downloads |
| Pitch to Apple Arcade | Fits Arcade's no-ads, all-ages line-up | Depends on Apple saying yes |

Recommendation: the first. Decide before the native build, because it shapes what is locked.

## Known weaknesses

- **Fast tapping clogs the stream.** New fish take a second or two to spread out. Tapping several times a second can end a game with half the pond empty. It is the player's own doing and the warning shows, but a new player may find it unfair. Worth watching in the first tests with people.
- **Luck is a little high for a casual player, and the skill gap is smaller than planned.** See the figures above.
- **Games run long.** About five minutes for a casual player against a first plan of 2-6.
- **The hint text covers the bottom rim of the pond** for the first ten taps on a phone.
- **Simulated players only.** No person has played this yet apart from scripted taps in a test browser.
- **The prototype's Daily pond can be replayed.** The one-scored-try rule and the share picture are for the native build.

## From here to the App Store

1. **Play it.** Ten people of different ages, five minutes each, no instructions. Watch for: do they understand "two nearest" without being told, do they restart unprompted, where do they get stuck.
2. **Tune** from what they do, re-running `balance/run.js` after each change.
3. **Native build.** Swift with SpriteKit, Core Haptics and Game Center, porting `src/sim.js` rule for rule and checking it against the same tests (same seed and taps must give the same game). This needs a Mac with Xcode and an Apple Developer account ($99 a year).
4. **Name and store check**, privacy label, age rating, then TestFlight.

## Running it

```
node --test game/koi/test/*.test.js      # rule tests
node game/koi/build.js                   # builds dist/index.html and dist/standalone.html
node game/koi/test/play.js               # plays it in phone-sized browsers, saves screenshots
node game/koi/balance/run.js --games 500 --expert-games 200   # balance report (about 15 minutes)
```
