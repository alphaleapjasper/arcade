// Service worker for the Arcade (a template: the build prepends `const BUILD = {...}`, see
// vite.config.js). Plain JS, no libraries.
//
// - The shell (pages, hashed JS/CSS, fonts, icons, posters) is precached per build version.
// - Game files (songs, models, backdrops, effects) are cached the first time they are used, keyed
//   by their content hash, so a changed file is fetched again and an unchanged one never is.
// - "Save for offline" asks the worker to fetch a whole game's files ahead of time.
// - A new version waits until the page says so ('skip'), so a game is never swapped mid-play.
/* global BUILD */
const SHELL = `arcade-shell-${BUILD.version}`;
const ASSETS = 'arcade-assets';
const scope = new URL(self.registration.scope);
const rel = (url) => decodeURI(new URL(url, scope).pathname.slice(scope.pathname.length));
const abs = (r) => new URL(r, scope).href;
const keyFor = (r) => abs(`${r}?v=${BUILD.files[r][0]}`);

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(BUILD.shell.map(abs))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('arcade-shell-') && name !== SHELL) await caches.delete(name);
    }
    // drop cached game files whose content changed in this build (or that were removed)
    const c = await caches.open(ASSETS);
    for (const req of await c.keys()) {
      const u = new URL(req.url), r = rel(u.origin + u.pathname), f = BUILD.files[r];
      if (!f || u.searchParams.get('v') !== f[0]) await c.delete(req);
    }
    await self.clients.claim();
  })());
});

// "pulse/" and "pulse/index.html" are the same page
const pageKey = (r) => (r === '' || r.endsWith('/') ? `${r}index.html` : r);

async function fromShell(r) {
  const c = await caches.open(SHELL);
  return c.match(abs(r), { ignoreSearch: true });
}

async function asset(r, req) {
  const c = await caches.open(ASSETS);
  const key = keyFor(r);
  const hit = await c.match(key);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.status === 200) await c.put(key, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith(scope.href)) return;
  if (req.headers.has('range')) return;
  const r = rel(req.url);
  if (req.mode === 'navigate') {
    e.respondWith((async () => (await fromShell(pageKey(r))) || fetch(req).catch(async () => (await fromShell('index.html')) || Response.error()))());
    return;
  }
  if (BUILD.files[r]) { e.respondWith(asset(r, req)); return; }
  if (BUILD.shell.includes(r)) { e.respondWith((async () => (await fromShell(r)) || fetch(req))()); return; }
  // anything else: the network, falling back to whatever is cached
  e.respondWith(fetch(req).catch(async () => (await caches.match(req, { ignoreSearch: true })) || Response.error()));
});

// The files of one game (src/pwa/needs.js), choosing .ogg or .mp3 where both exist (the page says which it plays).
function gameFiles(game, ogg) {
  const all = BUILD.games[game] || Object.keys(BUILD.files).filter((r) => r.startsWith(`${game}/`));
  const set = new Set(all);
  return all.filter((r) => {
    const m = r.match(/^(.*)\.(ogg|mp3)$/);
    if (!m) return true;
    const twin = `${m[1]}.${m[2] === 'ogg' ? 'mp3' : 'ogg'}`;
    if (!set.has(twin)) return true;
    return (m[2] === 'ogg') === !!ogg;
  });
}

async function status(game, ogg) {
  const files = gameFiles(game, ogg);
  const c = await caches.open(ASSETS);
  let have = 0, bytes = 0, haveBytes = 0;
  for (const r of files) {
    const size = BUILD.files[r][1];
    bytes += size;
    if (await c.match(keyFor(r))) { have++; haveBytes += size; }
  }
  return { game, files: files.length, have, bytes, haveBytes, ready: have === files.length };
}

async function download(game, ogg, port) {
  const files = gameFiles(game, ogg);
  const c = await caches.open(ASSETS);
  let done = 0, failed = 0;
  const queue = files.slice();
  const worker = async () => {
    while (queue.length) {
      const r = queue.shift();
      try {
        if (!(await c.match(keyFor(r)))) {
          const res = await fetch(abs(r), { cache: 'no-cache' });
          if (!res.ok) throw new Error(res.status);
          await c.put(keyFor(r), res);
        }
      } catch { failed++; }
      done++;
      port.postMessage({ type: 'progress', done, total: files.length });
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  port.postMessage({ type: 'done', failed, ...(await status(game, ogg)) });
}

self.addEventListener('message', (e) => {
  const m = e.data || {};
  const port = e.ports[0];
  if (m.type === 'skip') self.skipWaiting();
  else if (m.type === 'status' && port) e.waitUntil(status(m.game, m.ogg).then((s) => port.postMessage(s)));
  else if (m.type === 'download' && port) e.waitUntil(download(m.game, m.ogg, port));
});
