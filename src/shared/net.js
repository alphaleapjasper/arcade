// Talking to the online game server: the quick-match queue, friend rooms and the room socket
// (reconnects by itself and keeps the seat for 15 s, measures ping and the server clock).
import { SERVER } from './net-config.js';

const qs = new URLSearchParams(location.search);
if (qs.get('net')) { try { sessionStorage.setItem('arcade.net', qs.get('net')); } catch { /* private mode */ } }

/** The server's ws(s):// address, or '' when there is none. */
export function serverUrl() {
  let u = qs.get('net');
  if (!u) { try { u = sessionStorage.getItem('arcade.net'); } catch { /* private mode */ } }
  if (u === 'off') return '';         // ?net=off: behave as if there were no server
  return (u || SERVER || '').replace(/\/$/, '');
}
export const available = () => !!serverUrl();
const httpUrl = () => serverUrl().replace(/^ws/, 'http');

class Emitter {
  constructor() { this.handlers = {}; }
  on(t, fn) { (this.handlers[t] ??= []).push(fn); return () => this.off(t, fn); }
  off(t, fn) { const h = this.handlers[t]; if (h) { const i = h.indexOf(fn); if (i >= 0) h.splice(i, 1); } }
  emit(t, m) { for (const fn of [...(this.handlers[t] || [])]) fn(m); for (const fn of [...(this.handlers['*'] || [])]) fn(m); }
}

/** Live counts per game: {fuse: {waiting, playing}, ...}, or null. */
export async function stats() {
  if (!available()) return null;
  try {
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 4000);
    return await (await fetch(httpUrl() + '/stats', { signal: ctl.signal })).json();
  } catch { return null; }
}

/** Make a friend room. Returns its code, or throws. */
export async function createRoom(game) {
  const res = await fetch(`${httpUrl()}/new/${game}`, { method: 'POST' });
  if (!res.ok) throw new Error('busy');
  return (await res.json()).code;
}

/** Join the quick-match queue. Emits 'q' {waiting, playing}, 'match' {code, seat, token}, 'fail'. */
export function quickMatch(game, { name, look }) {
  const ev = new Emitter();
  let done = false;
  const ws = new WebSocket(`${serverUrl()}/q/${game}?name=${encodeURIComponent(name)}&look=${look | 0}`);
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'match') done = true;
    ev.emit(m.t, m);
  };
  ws.onclose = () => { if (!done) ev.emit('fail', { t: 'fail' }); done = true; };
  ev.cancel = () => { done = true; try { ws.close(); } catch { /* closed */ } };
  return ev;
}

/**
 * A room connection. Emits every server message by its type ('room', 'players', 'round', 'tk',
 * 'p', 'res', 'over', 'emo', 'desync', 'err'), plus 'state' ('connecting', 'open', 'lost', 'closed').
 */
export class RoomConn extends Emitter {
  constructor(code, { token = '', name = '', look = 0 } = {}) {
    super();
    this.code = code;
    this.token = token || sessionGet(code) || '';
    this.name = name;
    this.look = look;
    this.seat = -1;
    this.info = null;
    this.players = [];             // latest list from the server
    this.host = -1;
    this.rtt = 0;
    this.offset = 0;                 // server clock minus ours
    this.closed = false;
    this.lostAt = 0;
    this.open();
    this.pinger = setInterval(() => this.send({ t: 'ping', c: performance.now() }), 2000);
  }

  open() {
    this.emit('state', 'connecting');
    const q = `token=${encodeURIComponent(this.token)}&name=${encodeURIComponent(this.name)}&look=${this.look | 0}`;
    const ws = this.ws = new WebSocket(`${serverUrl()}/r/${this.code}?${q}`);
    ws.onopen = () => { this.lostAt = 0; this.emit('state', 'open'); this.send({ t: 'ping', c: performance.now() }); };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 'room') { this.seat = m.seat; this.token = m.token; sessionSet(this.code, m.token); this.info = m; }
      if (m.t === 'room' || m.t === 'players' || m.t === 'round') { this.players = m.players; if (m.host != null) this.host = m.host; }
      if (m.t === 'pong') {
        const now = performance.now(), rtt = now - m.c;
        this.rtt = this.rtt ? this.rtt * 0.7 + rtt * 0.3 : rtt;
        this.offset = m.s - (Date.now() - rtt / 2);
      }
      if (m.t === 'err') this.fatal = m.e;
      this.emit(m.t, m);
    };
    ws.onclose = () => {
      if (this.closed) return;
      if (this.fatal) { this.close(); return; }
      // dropped: keep trying for the 15 s the server holds the seat
      this.lostAt ||= performance.now();
      this.emit('state', 'lost');
      if (performance.now() - this.lostAt > 15000) { this.close(); return; }
      setTimeout(() => { if (!this.closed) this.open(); }, 800);
    };
  }

  serverNow() { return Date.now() + this.offset; }
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  leave() { this.send({ t: 'leave' }); this.close(); }
  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.pinger);
    try { this.ws.close(); } catch { /* closed */ }
    this.emit('state', 'closed');
  }
}

function sessionGet(code) { try { return sessionStorage.getItem('arcade.room.' + code); } catch { return null; } }
function sessionSet(code, t) { try { sessionStorage.setItem('arcade.room.' + code, t); } catch { /* private mode */ } }
