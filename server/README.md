# Arcade online server

The game server for online play: quick match with strangers, friend rooms by code or link, and the
match itself. It is a Cloudflare Worker with two kinds of Durable Object, on Cloudflare's **free
plan** (no card; when a daily limit is reached, new connections fail and the games offer bots instead,
it never bills). Live at `wss://arcade-online.jasperlai80.workers.dev`; the site reads that address
from `src/shared/net-config.js`.

| File | What it does |
|---|---|
| `src/games.js` | Per-game settings (players, wait, lockstep or feed, bots, looks, round wins), emotes, room codes |
| `src/names.js` | Generated names ("Neon Fox"): players reroll, never type, so strangers can't write to each other |
| `src/lobby.js` | Quick-match queue for one game; counts who is waiting and playing |
| `src/room.js` | One match: seats, the lockstep tick clock or the progress feed, rounds, reconnects, bots, limits |
| `src/worker.js` | Cloudflare entry: routes to `LobbyDO` (one per game) and `RoomDO` (one per code) |
| `src/dev.mjs` | The same lobby and room code in plain Node (`ws`), for local play and tests |

`lobby.js` and `room.js` know nothing about Cloudflare: they get a clock, timers and sockets from the
host, so the Node tests (`tests/online-server.test.js`, fake clock) and the browser test
(`tests/online.cjs`, local server) run exactly the code that is deployed.

## How a match works

- **Quick match**: `GET /q/<game>` (WebSocket). Fuse and Skyline Rush hold a match open 6 s for up to 4
  players once 2 are in; duels pair at once. Each player gets `{t:'match', code, seat, token}` and
  connects to the room. Alone for 20 s, the game offers bots (and keeps nothing waiting on the server).
- **Friend room**: `POST /new/<game>` returns a 5-character code (no vowels, no 0/O or 1/I). The link is
  `<game>/?room=CODE`. Anyone joins until the host presses Start (2+ people; Fuse fills the rest with bots).
- **Room**: `GET /r/<code>?token=&name=&look=` (WebSocket). The token (kept in sessionStorage) takes
  your seat back after a drop; the seat is kept 15 s, then a bot plays it (Fuse) or you forfeit (duels).
- **Lockstep** (Fuse, Glowguard co-op): a 60 Hz tick clock. Inputs are stamped with the next tick nobody
  has simulated and sent out about 30 times a second as `{t:'tk', r, n, i:[[tick, seat, input]...]}`.
  Every client runs the same seeded rules with the same inputs; bots are the same seeded `Bot` on every
  client. The room never waits for a slow player; a tab that falls behind replays what it missed (a
  rejoin gets the round's whole input log). Clients send a state hash every second; a mismatch is
  reported as `desync` (the test checks there are none).
- **Feed** (Skyline Rush, Pulse; also Charge, which has left the web Arcade): same seed and start time for everyone; `{t:'p'}` progress is
  relayed to the others, `{t:'res'}` results end the match.

Messages: client → room `ping, in, h, end, p, res, emo, start, again, leave`; room → client
`room, players, round, tk, p, res, over, emo, desync, err, pong`.

**Limits**: 1 KB per message, 30 messages a second (bursts of 40; a flood closes the socket), 3 queue
entries per IP, emotes only from a fixed list, 1 a second. Origins: `ORIGINS` in `wrangler.toml` plus localhost.

## Run and deploy

```sh
node server/src/dev.mjs            # local server on ws://localhost:8787 (from the repo root)
# then open any game with ?net=ws://localhost:8787   (?net=off acts as if there were no server)
node server/test/smoke.mjs ws://localhost:8787     # two fake players quick-match Fuse

cd server && npm install
npx wrangler dev                   # the real Worker runtime locally, no account needed
CLOUDFLARE_API_TOKEN=... npx wrangler deploy        # token from the "Edit Cloudflare Workers" template
```

`/stats` gives the live counts per game (`{fuse: {waiting, playing}, ...}`).
