# Koi balance report

Produced by `node game/koi/balance/run.js --games 500 --expert-games 200`. Seeds 1000 upward, so every run of this command gives the same numbers.

These are simulated players, not people. They show whether the rules reward skill and how long games last. They cannot show whether the game is fun.

## Targets

| Measure | Target | Result | Met? |
|---|---|---|---|
| Toddler (random taps): median game length | 25 taps or more | 93 taps | Yes |
| Toddler: first fusion within 2 taps | 95% of games or more | 99.8% | Yes |
| Casual adult (greedy): median game length | about 120 taps (90-160) | 145 taps | Yes |
| Expert vs toddler: median score | 8 times or more | 5.4 times | **No** |
| Luck: spread of the casual adult's score across seeds | 25-40% | 43% | **No** |
| Close losses (casual adult): a fusion was on offer in the last 3 taps | 60% of losses or more | 68% | Yes |

## Results by player

| Player | Games | Taps (10th / median / 90th) | Median score | Score spread | Median top kind | Games with a dragon | First fusion by tap 2 | Close losses | Median best chain | Hit the tap cap |
|---|---|---|---|---|---|---|---|---|---|---|
| random | 500 | 65 / 93 / 131 | 1200 | 38% | 7 | 0.0% | 100% | 100% | 4 | 0 |
| greedy | 500 | 92 / 145 / 220 | 2369 | 43% | 9 | 0.0% | 100% | 68% | 4 | 0 |
| lookahead | 200 | 258 / 333 / 452 | 6536 | 27% | 10 | 0.0% | 100% | 69% | 5 | 0 |

"Close losses" counts lost games where, before at least one of the last three taps, two fish of the same kind were within one ripple of each other with nothing between them. "Hit the tap cap" counts games stopped at 1500 taps without a loss.

## Highest kind reached (share of games)

| Player | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| random | 0% | 0% | 0% | 0% | 1% | 37% | 56% | 7% | 0% | 0% | 0% |
| greedy | 0% | 0% | 0% | 0% | 0% | 0% | 5% | 34% | 48% | 12% | 0% |
| lookahead | 0% | 0% | 0% | 0% | 0% | 0% | 0% | 0% | 12% | 73% | 16% |

## The players

- **random**: taps a random spot on the water. Stands in for a very young child.
- **greedy**: finds the best-looking matching pair in reach and drops the food between them; if none is in reach, calls one fish toward its partner. No planning. Stands in for a casual adult.
- **lookahead**: tries up to about 30 candidate taps on a copy of the pond, lets each play out, and picks the one that leaves the best pond. Stands in for an expert.

## Tuning values used

```json
{
 "hx": 46,
 "hy": 78,
 "rc": 34,
 "shallow": 5,
 "tiers": 11,
 "r1": 4.7,
 "growth": 1.17,
 "v1": 46,
 "vDrop": 0.055,
 "accel": 170,
 "drag": 10,
 "space": 1.5,
 "spaceK": 80,
 "wallK": 50,
 "stillSpeed": 2,
 "enterSpeed": 140,
 "lureCount": 2,
 "lureR": 400,
 "rippleSpeed": 95,
 "minLure": 0.35,
 "pelletLife": 3.5,
 "beachFrac": 0.5,
 "beachLimit": 3,
 "spawnWeights": [40, 30, 16, 9, 5],
 "unlockAt": [0, 0, 4, 6, 8],
 "helpCrowd": 0.18,
 "helpChance": 0.3,
 "helpMaxTier": 4,
 "script": [1, 1, 2, 1, 1, 2],
 "opening": [[1, 0, -56],
  [2, -14, 6],
  [2, 14, 6],
  [1, -8, 40],
  [1, 9, 44]],
 "mergeDelay": 0.12,
 "chainGap": 10,
 "chainTime": 2,
 "dragonBonus": 200
}
```
