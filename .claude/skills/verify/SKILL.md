---
name: verify
description: Boot the Arcade, play the games touched by a change in headless Chromium, run the matching tests and print evidence (test results, game state, screenshots). Use before committing or calling any change to the Arcade or Charge's files (charge-ios/, charge-core/) done.
---

# Verify an Arcade change

Work from the repo root. Print the evidence in your reply or report: the test summary lines, the state JSON and the screenshot paths. A check that judges your change must not be edited by the same change.

## 1. Set up (once per machine)

```sh
[ -d node_modules ] || npm ci
command -v ffmpeg >/dev/null || echo "ffmpeg missing: npm run dev/build need it for Charge's audio"
node -e "require('playwright').chromium.launch().then(b => b.close())" || npx playwright install chromium
```

Some cloud machines block browser downloads (`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`). Don't route around that. Run steps 2 and 3 (the server must answer 200 on every page: `for p in "" pulse/ charge/ racer/ fuse/ guard/; do curl -s -o /dev/null -w "$p %{http_code}\n" http://localhost:5173/$p; done`), and say plainly that the browser checks in steps 4 to 6 did not run.

## 2. Rules tests (seconds, no browser)

```sh
node --test tests/*.test.js 2>&1 | tail -8
```

Expect `# fail 0`.

## 3. Start the dev server in the background

```sh
(npm run dev -- --port 5173 --strictPort > /tmp/arcade-dev.log 2>&1 &)
for i in $(seq 60); do curl -sf -o /dev/null http://localhost:5173/ && break; sleep 2; done
```

Stop it when done: `pkill -f "vite.*5173"`.

## 4. Look at the game you changed

`look.cjs` opens one page, waits, prints the game's `state()` JSON, console errors and frame numbers, and saves a screenshot. It exits 1 on a page error.

```sh
L=.claude/skills/verify/look.cjs
node $L "racer/?autopilot&seed=7&timescale=4" 15            # Skyline Rush driving itself
node $L "fuse/?autoplay&seed=3&target=1&timescale=8" 20      # Fuse, bots only, one round win
node $L "guard/?autoplay&map=2&timescale=20" 20              # Glowguard auto-player on map 3
node $L "pulse/?song=neon_drive&diff=hard&simclock=4" 20     # Pulse on a silent clock
node $L "charge/" 10                                         # Charge map screen
node $L "?page" 10                                           # gallery hall (desktop layout)
node $L "" 10                                                # gallery (phone lobby at the default 390x844)
```

`W=1280 H=800` before the command gives a desktop viewport. Pulse song ids are in `public/pulse/songs.json`. To reach a later state, read the game's `window.<game>` object in its `src/<game>/main.js` (for example `chargeStart(40)` starts Charge level 40, `window.fuse.hold = true` freezes Fuse) and drive it from a short Playwright script the same way.

Open the screenshot with the Read tool and check it looks right, not just that the script passed.

## 5. Run the browser tests for what you touched

| You changed | Run |
|---|---|
| `src/pulse/`, `public/pulse/` | `node tests/pulse.cjs http://localhost:5173/` (`SONGS=neon_drive` for a quick pass) |
| `src/charge/`, `charge-ios/`, `charge-core/` | `node tests/charge.cjs http://localhost:5173/`; for `charge-core/` also `node --test charge-core/test/*.test.js` |
| `src/racer/` | `node tests/racer.cjs http://localhost:5173/` (`SEEDS=7`) |
| `src/fuse/` | `node tests/fuse.cjs http://localhost:5173/` |
| `src/guard/` | `node tests/guard.cjs http://localhost:5173/` |
| `src/gallery/`, `src/shared/`, any `index.html` | `node tests/gallery.cjs http://localhost:5173/` plus the test of each game the shared code touches |
| touch, layout, phone behaviour | `node tests/mobile.cjs http://localhost:5173/` (`PAGES=fuse PROFILES=iphone15-land` to narrow) |
| rendering cost | `node tests/perf.cjs http://localhost:5173/` before and after; compare draw calls and CPU ms |

Some of these play whole matches and take minutes; run them with a long timeout, not in parallel with each other.

## 6. Built site (only for `vite.config.js`, `src/pwa/`, `src/shared/pwa.js`, manifest, loading)

```sh
npm run build && (npm run preview > /tmp/arcade-preview.log 2>&1 &)
node tests/offline.cjs http://localhost:4173/
node tests/load.cjs http://localhost:4173/
```

## 7. Report

Give: which checks ran and passed or failed (with the failing lines), the state JSON that shows the change working, and the screenshot paths. Say what you did not check.
