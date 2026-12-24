// The Cloudflare Worker: routes requests to one Lobby Durable Object per game (quick match) and one
// Room Durable Object per room code. Free plan: SQLite-backed Durable Objects (see wrangler.toml).
//   GET  /stats            players waiting and playing, per game
//   GET  /q/<game>         WebSocket: join the quick-match queue
//   POST /new/<game>       make a friend room, returns {code}
//   GET  /r/<code>         WebSocket: join a room (?token= to take back your seat, ?name=, ?look=)
import { DurableObject } from 'cloudflare:workers';
import { Lobby } from './lobby.js';
import { Room } from './room.js';
import { GAMES, isCode } from './games.js';
import { random, newCode, newToken, attach, originOk, cors } from './util.js';

const json = (o, headers = {}, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...headers } });
const timers = { every: (fn, ms) => setInterval(fn, ms), stop: (h) => clearInterval(h) };

function upgrade(onOpen, core) {
  const pair = new WebSocketPair();
  const [client, server] = Object.values(pair);
  server.accept();
  attach(server, core, onOpen);
  return new Response(null, { status: 101, webSocket: client });
}

export class LobbyDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = null;
  }
  lobby(game) {
    this.core ??= new Lobby(game, {
      now: Date.now, random, newCode, newToken, ...timers,
      setupRoom: async (code, cfg) => {
        const stub = this.env.ROOM.get(this.env.ROOM.idFromName(code));
        const res = await stub.fetch(`https://room/setup?code=${code}`, { method: 'POST', body: JSON.stringify(cfg) });
        return (await res.json()).ok;
      },
    });
    return this.core;
  }
  async fetch(req) {
    const url = new URL(req.url);
    const game = url.searchParams.get('game');
    const lobby = this.lobby(game);
    if (url.pathname === '/stats') return json(lobby.stats());
    if (url.pathname === '/live') { const b = await req.json(); lobby.live(b.code, b.n | 0); return json({ ok: true }); }
    if (url.pathname === '/ended') { const b = await req.json(); lobby.ended(b.code); return json({ ok: true }); }
    const q = { name: url.searchParams.get('name'), look: url.searchParams.get('look'), ip: req.headers.get('cf-connecting-ip') || '' };
    return upgrade((sock) => lobby.join(sock, q), { message: (s, m) => lobby.message(s, m), gone: (s) => lobby.leave(s) });
  }
}

export class RoomDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = null;
  }
  room(code) {
    this.core ??= new Room(code, {
      now: Date.now, random, newToken, ...timers,
      notify: (game, what, body) => {
        const stub = this.env.LOBBY.get(this.env.LOBBY.idFromName(game));
        this.ctx.waitUntil(stub.fetch(`https://lobby/${what}?game=${game}`, { method: 'POST', body: JSON.stringify(body) }).catch(() => {}));
      },
    });
    return this.core;
  }
  async fetch(req) {
    const url = new URL(req.url);
    const room = this.room(url.searchParams.get('code'));
    if (url.pathname === '/setup') return json({ ok: room.setup(await req.json()) });
    const q = { token: url.searchParams.get('token'), name: url.searchParams.get('name'), look: url.searchParams.get('look') };
    return upgrade((sock) => room.connect(sock, q), { message: (s, m) => room.message(s, m), gone: (s) => room.disconnect(s) });
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get('origin');
    const headers = cors(origin, env.ORIGINS);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (!originOk(origin, env.ORIGINS)) return new Response('forbidden', { status: 403 });
    const [, kind, arg] = url.pathname.split('/');
    const ws = req.headers.get('upgrade') === 'websocket';
    const lobbyStub = (game) => env.LOBBY.get(env.LOBBY.idFromName(game));
    const roomStub = (code) => env.ROOM.get(env.ROOM.idFromName(code));

    if (kind === 'stats') {
      const out = {};
      await Promise.all(Object.keys(GAMES).map(async (g) => { out[g] = await (await lobbyStub(g).fetch(`https://lobby/stats?game=${g}`)).json(); }));
      return json(out, { ...headers, 'cache-control': 'max-age=5' });
    }
    if (kind === 'q' && GAMES[arg] && ws) {
      const u = new URL(req.url); u.pathname = '/q'; u.searchParams.set('game', arg);
      return lobbyStub(arg).fetch(new Request(u, req));
    }
    if (kind === 'new' && GAMES[arg] && req.method === 'POST') {
      for (let i = 0; i < 6; i++) {
        const code = newCode();
        const res = await roomStub(code).fetch(`https://room/setup?code=${code}`, { method: 'POST', body: JSON.stringify({ game: arg, quick: false, seed: (random() * 2 ** 31) | 0 }) });
        if ((await res.json()).ok) return json({ code }, headers);
      }
      return json({ error: 'busy' }, headers, 503);
    }
    if (kind === 'r' && isCode(arg) && ws) {
      const u = new URL(req.url); u.pathname = '/r'; u.searchParams.set('code', arg);
      return roomStub(arg).fetch(new Request(u, req));
    }
    return new Response('Arcade game server', { headers: { ...headers, 'content-type': 'text/plain' } });
  },
};
