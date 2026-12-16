// Where the online game server lives (see server/README.md): the free Cloudflare Worker.
// Tests and local play override it with ?net=ws://localhost:8787 on any game page (?net=off: none).
export const SERVER = 'wss://arcade-online.jasperlai80.workers.dev';
