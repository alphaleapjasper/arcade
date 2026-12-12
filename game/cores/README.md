# Puzzle Trio: three level-puzzle prototypes

Three original puzzle cores, ten levels each, built to find which one people can't put down before anything is built in a game engine. They replace the koi pond idea in `game/koi/`, which play-testing showed was too slow and too passive.

Open `dist/standalone.html` in any browser (or the published page) and play all three. The home screen shows minutes played in each, which is the simplest measure of which one pulls.

## The three games

| Game | Your move | What happens | Special pieces |
|---|---|---|---|
| **Charge** | Tap an orb to add a charge (the dots show 1-3) | At 4 it bursts and charges its four neighbours, which can burst in turn. Orbs fall and new ones drop in | Chain of 6+ leaves a Nova (clears its row and column); 10+ a Prism (bursts every orb of its colour) |
| **Lasso** | Draw a loop around marbles in a tray | One colour inside: they all pop and the pile tumbles. Mixed colours: the move is wasted (the line turns red before you let go) | Catch 5+ for a Bomb (pops everything around it); 7+ for a Rainbow (pops every marble of its colour) |
| **Gust** | Swipe | Every block slides until stopped. Three or more of a colour touching pop; the rest slide on and can chain. New blocks appear each move | Pop 4 for a Rocket (clears a line); 5+ for a Bomb (clears the blocks around it) |

Obstacles arrive at level 4 (stones / crates) and level 8 (ice / cages), each with a "New!" card.

## What keeps people playing

Built from the Octalysis "core drives" that Candy Crush is known for using, applied to original mechanics:

- **Progress:** a level map, 1-3 stars per level, a goal and a move count every level.
- **Big moments:** chain reactions, special pieces, call-outs ("Great!", "Amazing!"), particles, screen shake and notes that climb with each link.
- **Luck:** random refills set off chains you didn't plan; every retry deals a new board.
- **Tension:** limited moves; the move counter pulses red at 5.
- **Near misses:** "So close! You only needed 3 more" with one free +3 moves per level.
- **Things to keep:** a win streak (a hammer every 3 wins) and a chest every 9 stars (2 hammers). The hammer smashes any piece without using a move.

Left out on purpose for the prototype: lives with wait timers, paying to continue, adverts and friends lists.

## Difficulty

Each level's move limit was set by a simulated casual player so that levels 1-10 are cleared about 95, 90, 85, 70, 85, 75, 60, 80, 65 and 50% of the time: easy, a spike when an obstacle arrives, then relief. Figures per level are in `LEVELS.md`. They come from simulated players, not people, and are a starting point.

## Files

| Path | What it is |
|---|---|
| `src/charge-core.js`, `lasso-core.js`, `gust-core.js` | Rules only, no drawing; run in the browser and in Node |
| `src/levels.js`, `src/moves.json` | The 30 levels, target win rates, obstacle cards; tuned move limits |
| `src/kit.js` | Drawing of pieces and obstacles, particles, call-outs, shake, sound |
| `src/screens.js` | Each game's input and animation |
| `src/app.js`, `src/page.html` | Home, level map, HUD, results, chest, saved progress |
| `tools/bots.js`, `tools/tune.js` | Simulated players and the move-limit tuner |
| `test/cores.test.js`, `test/play.js` | Rule tests; phone-sized browser run with screenshots |

```
node --test game/cores/test/*.test.js   # 17 rule tests
node game/cores/tools/tune.js           # re-tune move limits, rewrites LEVELS.md (about 1 minute)
node game/cores/build.js                # builds dist/
node game/cores/test/play.js            # plays level 1 of each game in phone-sized browsers
```

## Next

Charge was picked and is being built for iPhone in Godot 4: see `game/charge/`. Its rules here (`src/charge-core.js`) are the master copy: `tools/charge-levels.js` designs and tunes its 100 levels, and `tools/charge-vectors.js` writes the test vectors that keep the Godot port identical.
