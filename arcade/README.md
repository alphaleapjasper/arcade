# Arcade

A free gallery of 3D browser games, made to be served as static files from GitHub Pages. No backend, no sign-up: everything runs on the player's device, and progress is saved in the browser (localStorage).

| Game | What it is |
|---|---|
| **Pulse** (`pulse/`) | Rhythm game. Notes slide down four neon lanes; tap (or press D F J K) as they reach the line. Five original songs, three difficulties each, holds, chords, Fever, life gauge, timing calibration. |
| **Charge** (`charge/`) | The chain-reaction puzzle from `game/charge/`, rebuilt in Three.js: same rules file, same 100 levels, five zones, boosters, daily gift. |

The gallery (`index.html`) is a 3D hall with a live mini-scene of each game in a portal.

Built with [three.js](https://threejs.org), [postprocessing](https://github.com/pmndrs/postprocessing) (bloom, tone mapping, chromatic aberration, SMAA) and Vite. Sound is our own Web Audio code; Pulse judges every tap against the audio clock.

## Run it

```sh
cd arcade
npm install
npm run dev        # http://localhost:5173/
npm run build      # writes dist/
npm run preview    # serves dist/ on http://localhost:4173/
```

`npm run dev` and `npm run build` first run `tools/prepare-assets.mjs`, which copies Charge's art, models, sounds and fonts from `game/charge/` into `public/` (and makes `.mp3` copies of the `.ogg` audio for browsers that can't decode Ogg; this needs ffmpeg).

Useful URL flags: `pulse/?autoplay` plays itself; add `&simclock=4` to run on a silent simulated clock at 4x speed.

## Tests

With the dev server (or `npm run preview`) running, from `arcade/`:

```sh
node --test tests/*.test.js                   # Pulse judging rules
node tests/pulse.cjs   http://localhost:5173/  # every chart on autoplay must score 1,000,000; plus a real-audio run
node tests/charge.cjs  http://localhost:5173/  # plays levels, checks win/lose/so-close cards and saved stars
node tests/gallery.cjs http://localhost:5173/  # portals render, each Play link opens its game, no console errors
```

They use Playwright with Chromium, at phone and desktop sizes, and write screenshots to `tests/shots/`. `SONGS=neon_drive,bloom` limits the Pulse run; `SIZES='[["phone",390,844]]'` limits the Charge run.

## Pulse charts

Charts are made offline from the audio and committed, so the site never needs Python.

```sh
pip install librosa numpy soundfile matplotlib
cd arcade/tools/beatmap
python3 make_charts.py            # all songs, or give song ids
python3 validate.py --plots --preview
```

- `songs.json` lists each song: title, BPM, colours, ElevenLabs generation id and prompt.
- `make_charts.py` fits a constant beat grid, finds the drum and melody hits, and places notes on the grid only where the music has a hit: quarter notes on Easy, eighths on Normal, sixteenths on Hard. Higher pitch moves right. Holds go on sustained parts and chords on the strongest downbeats. Density is capped per difficulty, and a chart never needs more than two fingers.
- Each chart stores an *anchor* (the first strong hit). The game finds the same hit in the decoded audio and shifts the chart to match, which cancels the different start padding browsers add when decoding mp3.
- `validate.py` fails on any note off the grid, overlapping notes or a three-finger moment. `--plots` draws the charts over the waveform and `--preview` writes the song with a tick on every note into `out/`, so you can hear the sync.

To add a song: put the mp3 in `public/pulse/songs/`, add an entry to `songs.json`, then run both scripts.

## Add a game

Add a folder with its own `index.html` and `src/<game>/`, list the page in `vite.config.js`, then add an entry to `src/gallery/games.js` and a mini-scene to `src/gallery/portals.js`.

## Hosting on GitHub Pages (one time)

1. Make the repository public (free Pages needs a public repo): Settings → General → Danger Zone → Change visibility.
2. Settings → Pages → Build and deployment → Source: **GitHub Actions**.
3. Merge this work into the default branch. `.github/workflows/pages.yml` builds `arcade/` and deploys it on every push there that touches the arcade or Charge's assets. Pushes to other branches only check that it builds.

The site is then at **https://alphaleapjasper.github.io/idea/**.

Sources and credits for the music, sound effects and fonts are in [SOURCES.md](SOURCES.md).
