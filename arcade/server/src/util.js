// Random room codes and seat tokens (crypto-strength, so seats can't be guessed), and the socket
// adapter both hosts use.
import { CODE_CHARS, CODE_LEN } from './games.js';

export const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
export const newCode = () => Array.from({ length: CODE_LEN }, () => CODE_CHARS[Math.floor(random() * CODE_CHARS.length)]).join('');
export const newToken = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

export const MAX_MSG = 1024;         // bytes; anything bigger is ignored

/** Wrap a WebSocket (browser-style or `ws`) as the socket the cores expect, and feed it to `core`. */
export function attach(ws, core, onOpen) {
  const sock = {
    meta: null,
    send(o) { try { if (ws.readyState === 1) ws.send(JSON.stringify(o)); } catch { /* gone */ } },
    close() { try { ws.close(1000, 'bye'); } catch { /* gone */ } },
  };
  let closed = false;
  const gone = () => { if (!closed) { closed = true; core.gone(sock); } };
  ws.addEventListener('message', (e) => {
    const data = typeof e.data === 'string' ? e.data : String(e.data);
    if (data.length > MAX_MSG) return;
    let m;
    try { m = JSON.parse(data); } catch { return; }
    core.message(sock, m);
  });
  ws.addEventListener('close', gone);
  ws.addEventListener('error', gone);
  onOpen(sock);
  return sock;
}

/** Sites allowed to connect: the list in ORIGINS plus any localhost port (local play and tests). */
export function originOk(origin, list = '') {
  if (!origin) return true;          // not a browser (curl, tests); browsers always send Origin
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return list.split(',').map((s) => s.trim()).filter(Boolean).includes(origin);
}

export function cors(origin, list) {
  return {
    'access-control-allow-origin': originOk(origin, list) && origin ? origin : 'null',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    vary: 'origin',
  };
}
