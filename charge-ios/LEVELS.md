# Charge: level tuning

Produced by `node charge-core/tools/charge-levels.js --games 200`. A simulated casual player (looks one move ahead, prefers moves that help the goals, pushes sparks down, avoids letting smog spread, and picks a worse move 30% of the time) plays each level 200 times with no real limit. The move limit is then set so the target share of those games would have won.

These are simulated players, not people. Treat the limits as a starting point for testing with people.

## Dusk (levels 1-20)

| Level | Board | Goals | Moves | Target win rate | Simulated | Median moves to win |
|---|---|---|---|---|---|---|
| 1 | full | 25 colour 1 | 12 | 95% | 97% | 7 |
| 2 | full | 30 colour 1, 30 colour 3 | 13 | 90% | 93% | 9 |
| 3 | full | 30 colour 2 | 14 | 85% | 91% | 10 |
| 4 (new) | full | 8 stones | 25 | 70% | 73% | 20 |
| 5 | full | 25 colour 4, 5 stones | 26 | 85% | 86% | 15 |
| 6 | full | 30 colour 1, 30 colour 2 | 14 | 75% | 78% | 12 |
| 7 | full | 25 colour 3, 10 stones | 22 | 60% | 63% | 20 |
| 8 (new) | full | 10 ice | 10 | 80% | 83% | 8 |
| 9 | full | 12 ice, 6 stones | 20 | 65% | 65% | 19 |
| 10 | full | 30 colour 5, 14 ice, 10 stones | 25 | 50% | 53% | 25 |
| 11 | full | 35 colour 1, 6 stones | 32 | 94% | 94% | 17 |
| 12 | full | 16 ice | 15 | 89% | 94% | 11 |
| 13 | full | 12 stones | 33 | 84% | 87% | 23 |
| 14 | full | 30 colour 3, 10 ice | 18 | 69% | 75% | 16 |
| 15 (new) | corners | 35 colour 2 | 15 | 84% | 86% | 11 |
| 16 | hourglass | 12 ice | 13 | 74% | 78% | 10 |
| 17 | pillar | 25 colour 1, 10 stones | 29 | 59% | 61% | 26 |
| 18 | windows | 14 ice, 6 stones | 35 | 79% | 81% | 25 |
| 19 | diamond | 40 colour 4, 40 colour 5 | 20 | 64% | 73% | 18 |
| 20 | ring | 12 stones, 12 ice | 38 | 49% | 50% | 39 |

## Aurora (levels 21-40)

| Level | Board | Goals | Moves | Target win rate | Simulated | Median moves to win |
|---|---|---|---|---|---|---|
| 21 (new) | full | 2 sparks | 16 | 92% | 95% | 8 |
| 22 | full | 25 colour 1, 3 sparks | 21 | 87% | 90% | 14 |
| 23 | corners | 3 sparks | 19 | 82% | 82% | 14 |
| 24 | full | 3 sparks, 8 stones | 28 | 67% | 69% | 23 |
| 25 | full | 4 sparks | 24 | 82% | 85% | 19 |
| 26 | hourglass | 30 colour 2, 3 sparks | 19 | 72% | 72% | 17 |
| 27 | full | 4 sparks, 10 stones | 33 | 57% | 60% | 31 |
| 28 | full | 5 sparks | 25 | 77% | 82% | 19 |
| 29 | windows | 4 sparks, 12 ice | 27 | 62% | 64% | 25 |
| 30 | ring | 5 sparks, 10 stones | 42 | 47% | 50% | 43 |
| 31 | full | 35 colour 3, 4 sparks | 27 | 90% | 93% | 19 |
| 32 | diamond | 5 sparks | 29 | 86% | 88% | 22 |
| 33 | full | 4 sparks, 16 ice | 28 | 81% | 82% | 21 |
| 34 | pillar | 4 sparks, 10 stones | 40 | 65% | 68% | 33 |
| 35 | corners | 6 sparks | 30 | 81% | 82% | 24 |
| 36 | full | 5 sparks, 12 ice, 8 stones | 38 | 71% | 71% | 33 |
| 37 | hourglass | 6 sparks, 10 ice | 31 | 55% | 62% | 30 |
| 38 | windows | 40 colour 4, 5 sparks | 34 | 76% | 77% | 29 |
| 39 | ring | 5 sparks, 8 stones | 43 | 61% | 63% | 39 |
| 40 | full | 7 sparks, 14 ice, 10 stones | 41 | 46% | 48% | 42 |

## Deep Sea (levels 41-60)

| Level | Board | Goals | Moves | Target win rate | Simulated | Median moves to win |
|---|---|---|---|---|---|---|
| 41 (new) | full | 6 stones | 39 | 89% | 90% | 24 |
| 42 | full | 30 colour 2, 6 stones | 32 | 84% | 86% | 21 |
| 43 | corners | 8 stones | 32 | 79% | 80% | 24 |
| 44 | full | 12 stones | 32 | 64% | 66% | 29 |
| 45 (new) | full | 10 ice | 14 | 79% | 83% | 11 |
| 46 | full | 10 ice, 4 stones | 26 | 69% | 70% | 21 |
| 47 | hourglass | 12 ice | 15 | 54% | 57% | 15 |
| 48 | full | 16 ice, 3 sparks | 23 | 74% | 75% | 19 |
| 49 | windows | 8 stones, 8 ice | 43 | 59% | 60% | 41 |
| 50 | full | 10 stones, 10 ice, 4 sparks | 44 | 44% | 44% | 46 |
| 51 | diamond | 30 colour 1, 10 stones | 39 | 88% | 89% | 26 |
| 52 | full | 14 ice | 19 | 83% | 84% | 14 |
| 53 | pillar | 6 stones, 3 sparks | 48 | 78% | 79% | 35 |
| 54 | ring | 10 ice, 5 stones | 40 | 63% | 63% | 37 |
| 55 | corners | 14 ice, 4 sparks | 30 | 78% | 80% | 23 |
| 56 | full | 35 colour 3, 12 stones | 39 | 68% | 70% | 34 |
| 57 | hourglass | 14 ice, 8 stones | 41 | 53% | 54% | 40 |
| 58 | windows | 5 sparks, 10 ice | 36 | 73% | 73% | 32 |
| 59 | diamond | 10 stones, 12 ice | 36 | 58% | 60% | 34 |
| 60 | ring | 6 stones, 8 ice, 4 sparks | 44 | 43% | 43% | 47 |

## Ember (levels 61-80)

| Level | Board | Goals | Moves | Target win rate | Simulated | Median moves to win |
|---|---|---|---|---|---|---|
| 61 (new) | full | 6 smog | 8 | 86% | 92% | 6 |
| 62 | full | 30 colour 1, 6 smog | 13 | 81% | 84% | 10 |
| 63 | corners | 7 smog | 8 | 76% | 86% | 6 |
| 64 | full | 4 smog, 8 stones | 23 | 61% | 62% | 21 |
| 65 | full | 7 smog, 10 ice | 13 | 76% | 77% | 11 |
| 66 | full | 4 smog, 3 sparks | 19 | 66% | 71% | 16 |
| 67 | hourglass | 5 smog, 6 stones | 29 | 51% | 52% | 29 |
| 68 | full | 30 colour 2, 9 smog | 13 | 71% | 76% | 11 |
| 69 | windows | 5 smog, 10 ice | 18 | 56% | 57% | 17 |
| 70 | full | 6 smog, 4 sparks, 8 stones | 29 | 41% | 45% | 31 |
| 71 | diamond | 35 colour 2, 7 smog | 21 | 85% | 86% | 17 |
| 72 | full | 8 smog, 12 ice | 16 | 80% | 83% | 12 |
| 73 | pillar | 6 smog, 4 sparks | 31 | 75% | 77% | 23 |
| 74 | full | 6 smog, 8 stones | 37 | 60% | 60% | 33 |
| 75 | corners | 30 colour 3, 10 smog | 15 | 75% | 76% | 12 |
| 76 | full | 8 smog, 12 ice | 17 | 65% | 67% | 16 |
| 77 | ring | 7 smog, 5 sparks | 30 | 50% | 51% | 30 |
| 78 | hourglass | 8 smog, 6 stones | 37 | 70% | 71% | 30 |
| 79 | windows | 9 smog, 12 ice | 21 | 55% | 56% | 21 |
| 80 | full | 8 smog, 5 sparks, 8 stones | 42 | 40% | 41% | 47 |

## Cosmos (levels 81-100)

| Level | Board | Goals | Moves | Target win rate | Simulated | Median moves to win |
|---|---|---|---|---|---|---|
| 81 | full | 30 colour 1, 8 stones, 8 ice | 44 | 83% | 83% | 30 |
| 82 | full | 6 sparks, 4 smog | 35 | 78% | 81% | 28 |
| 83 | diamond | 14 ice, 8 stones | 31 | 73% | 75% | 26 |
| 84 | ring | 6 smog, 4 sparks | 24 | 58% | 59% | 22 |
| 85 | full | 12 stones, 12 ice | 48 | 73% | 74% | 41 |
| 86 | hourglass | 6 sparks, 10 ice | 35 | 63% | 63% | 33 |
| 87 | full | 6 smog, 8 stones, 8 ice | 37 | 48% | 51% | 37 |
| 88 | windows | 40 colour 1, 40 colour 2, 40 colour 3 | 22 | 68% | 76% | 20 |
| 89 | corners | 7 sparks, 8 stones | 43 | 53% | 56% | 42 |
| 90 | full | 8 smog, 14 ice | 16 | 40% | 46% | 17 |
| 91 | pillar | 20 colour 4, 8 stones | 47 | 82% | 82% | 34 |
| 92 | full | 7 sparks, 5 smog, 8 ice | 46 | 77% | 79% | 38 |
| 93 | diamond | 16 ice | 19 | 72% | 74% | 17 |
| 94 | ring | 6 stones, 6 smog | 43 | 56% | 57% | 41 |
| 95 | full | 40 colour 5, 8 sparks | 39 | 72% | 75% | 34 |
| 96 | hourglass | 10 ice, 6 stones, 4 sparks | 40 | 62% | 62% | 38 |
| 97 | full | 8 smog, 10 stones | 36 | 47% | 48% | 37 |
| 98 | windows | 5 sparks, 10 ice, 6 smog | 40 | 67% | 67% | 35 |
| 99 | diamond | 14 stones, 14 ice | 41 | 52% | 53% | 41 |
| 100 | ring | 6 smog, 4 sparks, 6 stones, 8 ice | 53 | 40% | 41% | 58 |

