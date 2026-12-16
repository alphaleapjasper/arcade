// The game server in plain Node, for local play and the browser tests: the same Lobby and Room
// code as the Cloudflare Worker, hosted with `ws`. Run: node server/src/dev.mjs [port] (default 8787).
// Import startServer() to run one inside a test.
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { Lobby } from './lobby.js';
import { Room } from './room.js';
import { GAMES, isCode } from './games.js';
import { random, newCode, newToken, attach, originOk, cors } from './util.js';

export function startServer(port = 8787, { origins = '', now = Date.now } = {}) {
  const timers = { every: (fn, ms) => setInterval(fn, ms), stop: (h) => clearInterval(h) };
  const lobbies = new Map(), rooms = new Map();
  const lobby = (game) => {
    if (!lobbies.has(game)) {
      lobbies.set(game, new Lobby(game, {
        now, random, newCode, newToken, ...timers,
        setupRoom: async (code, cfg) => room(code).setup(cfg),
      }));
    }
    return lobbies.get(game);
  };
  const room = (code) => {
    let r = rooms.get(code);
    if (!r || r.phase === 'closed') {
      r = new Room(code, { now, random, newToken, ...timers, notify: (game, what, body) => (what === 'live' ? lobby(game).live(body.code, body.n) : lobby(game).ended(body.code)) });
      rooms.set(code, r);
    }
    return r;
  };

  const send = (res, status, body, headers) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const headers = cors(req.headers.origin, origins);
    if (req.method === 'OPTIONS') { res.writeHead(204, headers); res.end(); return; }
    const [, kind, arg] = url.pathname.split('/');
    if (kind === 'stats') {
      const out = {};
      for (const g of Object.keys(GAMES)) out[g] = lobby(g).stats();
      send(res, 200, out, headers);
    } else if (kind === 'new' && GAMES[arg] && req.method === 'POST') {
      for (let i = 0; i < 6; i++) {
        const code = newCode();
        if (room(code).setup({ game: arg, quick: false, seed: (random() * 2 ** 31) | 0 })) { send(res, 200, { code }, headers); return; }
      }
      send(res, 503, { error: 'busy' }, headers);
    } else { res.writeHead(200, { ...headers, 'content-type': 'text/plain' }); res.end('Arcade game server (local)'); }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    const [, kind, arg] = url.pathname.split('/');
    const p = (k) => url.searchParams.get(k);
    const ok = originOk(req.headers.origin, origins) && ((kind === 'q' && GAMES[arg]) || (kind === 'r' && isCode(arg)));
    if (!ok) { socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (kind === 'q') {
        const l = lobby(arg);
        attach(ws, { message: (s, m) => l.message(s, m), gone: (s) => l.leave(s) }, (s) => l.join(s, { name: p('name'), look: p('look'), ip: req.socket.remoteAddress }));
      } else {
        const r = room(arg);
        attach(ws, { message: (s, m) => r.message(s, m), gone: (s) => r.disconnect(s) }, (s) => r.connect(s, { token: p('token'), name: p('name'), look: p('look') }));
      }
    });
  });

  return new Promise((resolve) => server.listen(port, () => resolve({
    port: server.address().port, lobbies, rooms,
    close: () => new Promise((r) => { for (const c of wss.clients) c.terminate(); for (const x of rooms.values()) x.close(); for (const l of lobbies.values()) if (l.timer) clearInterval(l.timer); server.close(() => r()); }),
  })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const s = await startServer(+(process.argv[2] || 8787));
  console.log(`Arcade game server on ws://localhost:${s.port}`);
}
