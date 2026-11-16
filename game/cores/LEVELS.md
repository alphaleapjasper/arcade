# Level tuning

Produced by `node game/cores/tools/tune.js --games 200`. A simulated casual player (looks one move ahead, prefers moves that help the goals, picks a worse move 30% of the time) plays each level 200 times with no real limit. The move limit is then set so the target share of those games would have won.

These are simulated players, not people. The limits are a starting point for testing with people, not final numbers.

## Charge

| Level | Goals | Move limit | Target win rate | Simulated win rate | Median moves to win | Games never won |
|---|---|---|---|---|---|---|
| 1 | 25 colour 1 | 11 | 95% | 95% | 6 | 0% |
| 2 | 30 colour 1, 30 colour 3 | 13 | 90% | 92% | 9 | 0% |
| 3 | 30 colour 2 | 14 | 85% | 86% | 10 | 0% |
| 4 | 8 stone | 24 | 70% | 71% | 19 | 0% |
| 5 | 25 colour 4, 5 stone | 23 | 85% | 86% | 15 | 0% |
| 6 | 30 colour 1, 30 colour 2 | 14 | 75% | 83% | 12 | 0% |
| 7 | 25 colour 3, 10 stone | 23 | 60% | 63% | 21 | 0% |
| 8 | 10 ice | 11 | 80% | 86% | 8 | 0% |
| 9 | 12 ice, 6 stone | 21 | 65% | 69% | 18 | 0% |
| 10 | 30 colour 5, 14 ice, 10 stone | 24 | 50% | 51% | 24 | 0% |

## Lasso

| Level | Goals | Move limit | Target win rate | Simulated win rate | Median moves to win | Games never won |
|---|---|---|---|---|---|---|
| 1 | 15 colour 1 | 17 | 95% | 95% | 10 | 0% |
| 2 | 20 colour 2, 20 colour 4 | 22 | 90% | 90% | 17 | 0% |
| 3 | 22 colour 3 | 30 | 85% | 85% | 24 | 0% |
| 4 | 6 stone | 24 | 70% | 70% | 18 | 1% |
| 5 | 25 colour 1, 5 stone | 30 | 85% | 85% | 21 | 2% |
| 6 | 18 colour 2, 18 colour 5 | 26 | 75% | 78% | 23 | 0% |
| 7 | 15 colour 3, 8 stone | 35 | 60% | 60% | 32 | 5% |
| 8 | 8 cage | 38 | 80% | 80% | 20 | 5% |
| 9 | 7 cage, 3 stone | 48 | 65% | 65% | 35 | 10% |
| 10 | 12 colour 4, 9 cage, 5 stone | 47 | 50% | 51% | 47 | 13% |

## Gust

| Level | Goals | Move limit | Target win rate | Simulated win rate | Median moves to win | Games never won |
|---|---|---|---|---|---|---|
| 1 | 9 colour 1 | 23 | 95% | 96% | 14 | 0% |
| 2 | 10 colour 2, 10 colour 3 | 27 | 90% | 90% | 20 | 0% |
| 3 | 14 colour 4 | 35 | 85% | 87% | 26 | 0% |
| 4 | 8 crate | 32 | 70% | 72% | 24 | 1% |
| 5 | 10 colour 1, 6 crate | 39 | 85% | 85% | 24 | 1% |
| 6 | 12 colour 2, 12 colour 4 | 32 | 75% | 76% | 27 | 1% |
| 7 | 15 colour 3, 8 crate | 41 | 60% | 63% | 38 | 2% |
| 8 | 6 ice | 30 | 80% | 81% | 19 | 1% |
| 9 | 7 ice, 5 crate | 28 | 65% | 66% | 24 | 1% |
| 10 | 12 colour 4, 7 ice, 6 crate | 37 | 50% | 53% | 37 | 6% |

