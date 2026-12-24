// The "Play online" sheet every game shares: quick match with strangers, invite a friend with a
// link or code, join with a code; then the friend-room lobby until the host starts. When the first
// round begins the sheet closes and hands the game its room connection.
//
//   openOnline({ game, title, look, colors?, onRoom(conn, roundMsg), onBots?, botsLabel?, joinCode? })
//   mountEmotes(conn, parent, nameOf)   quick emote button and bubbles for the match screen
import './online.css';
import * as ui from './ui.js';
import { available, quickMatch, createRoom, RoomConn, stats } from './net.js';
import { Profile } from './profile.js';
import { avatarSrc } from './rewards.js';
import { EMOTES, CODE_CHARS, CODE_LEN, isCode } from '../../server/src/games.js';

const BOTS_AFTER = 20;               // seconds of searching before we offer bots instead
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ERRORS = {
  gone: 'That room has closed.', started: 'That match has already started.', full: 'That room is full.',
  alone: 'Nobody else turned up, so the match was called off.', busy: 'Too many searches from this network. Try again in a moment.',
};

let current = null;

export function openOnline(opts) {
  current?.close();
  const wrap = document.createElement('section');
  wrap.className = 'screen g-screen g-scrim g-sheet-wrap online-sheet';
  wrap.innerHTML = `<div class="g-sheet g-panel" role="dialog" aria-label="Play online"><div class="on-body"></div></div>`;
  document.body.appendChild(wrap);
  const body = wrap.querySelector('.on-body');
  let search = null, conn = null, timer = null, handed = false;

  const ctl = {
    el: wrap,
    close() {
      clearInterval(timer);
      search?.cancel();
      if (conn && !handed) conn.leave();
      wrap.remove();
      if (current === ctl) current = null;
      opts.onClose?.();
    },
  };
  current = ctl;
  ui.sheet(wrap, () => ctl.close());

  const view = (html) => { clearInterval(timer); body.innerHTML = html; ui.hydrateIcons(body); };
  const message = (text, { retry = true } = {}) => {
    view(`<h2 class="g-title">Play online</h2><p class="on-msg">${esc(text)}</p>
      ${retry ? '<button class="g-btn primary" data-a="home" data-icon="back">Back</button>' : ''}
      <button class="g-btn ghost" data-a="close">Close</button>`);
  };

  function home() {
    if (!available()) { message('Online play is coming soon. For now, battle the bots!', { retry: false }); return; }
    if (!navigator.onLine) { message('Online play needs an internet connection.'); return; }
    view(`<h2 class="g-title">Play online</h2>
      <div class="on-me"><span class="on-av" style="--c:var(--accent)"><img src="${avatarSrc(Profile.avatar(), '../')}" alt="" width="40" height="40"><b>${Profile.level()}</b></span>
        <span class="on-name"><b id="on-name">${esc(Profile.name)}</b><small>Level ${Profile.level()} · ${Profile.data.online.wins} online wins</small></span>
        <button class="g-icon" data-a="reroll" aria-label="New name" title="New name" data-icon="restart"></button></div>
      <p class="on-live" id="on-live">&nbsp;</p>
      <button class="g-btn primary xl" data-a="quick" data-icon="bolt">Quick match</button>
      <button class="g-btn" data-a="invite" data-icon="share">Invite a friend</button>
      <form class="on-join" data-a="joinform"><input id="on-code" maxlength="${CODE_LEN}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Room code" aria-label="Room code"><button class="g-btn" type="submit">Join</button></form>
      <button class="g-btn ghost" data-a="close">Close</button>`);
    stats().then((s) => {
      const el = body.querySelector('#on-live');
      const g = s?.[opts.game];
      if (el && g) el.textContent = g.playing + g.waiting > 0 ? `${g.playing + g.waiting} playing ${opts.title} now` : `Be the first online in ${opts.title}`;
    });
  }

  function searching() {
    search = quickMatch(opts.game, { name: Profile.name, look: opts.look ?? 0 });
    const t0 = performance.now();
    view(`<h2 class="g-title">Finding players</h2>
      <div class="on-radar" aria-hidden="true"><i></i><i></i><i></i></div>
      <p class="on-msg"><b id="on-secs">0:00</b><br><span id="on-count">Looking for players…</span></p>
      <button class="g-btn primary hidden" data-a="bots" id="on-bots" data-icon="games">${opts.botsLabel || 'Play with bots instead'}</button>
      <button class="g-btn ghost" data-a="cancel">Cancel</button>`);
    timer = setInterval(() => {
      const s = Math.floor((performance.now() - t0) / 1000);
      const el = body.querySelector('#on-secs');
      if (el) el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      if (s >= BOTS_AFTER && opts.onBots) body.querySelector('#on-bots')?.classList.remove('hidden');
    }, 250);
    search.on('q', (m) => {
      const el = body.querySelector('#on-count');
      if (el) el.textContent = m.waiting > 1 ? `${m.waiting} players found, starting soon…` : (m.playing ? `${m.playing} playing now · waiting for a rival…` : 'Waiting for a rival…');
    });
    search.on('match', (m) => { search = null; ui.haptic('success'); join(m.code, { token: m.token }, true); });
    search.on('err', (m) => { search = null; message(ERRORS[m.e] || 'Could not reach the game server.'); });
    search.on('fail', () => { if (search) { search = null; message('Could not reach the game server. Try again in a moment.'); } });
  }

  function join(code, { token = '' } = {}, quick = false) {
    view(`<h2 class="g-title">${quick ? 'Match found!' : 'Joining…'}</h2><div class="on-radar found" aria-hidden="true"><i></i><i></i><i></i></div><p class="on-msg">Connecting…</p>`);
    conn = new RoomConn(code, { token, name: Profile.name, look: opts.look ?? 0 });
    conn.on('room', (m) => { if (m.phase === 'wait' && !m.quick) lobby(); });
    conn.on('players', () => { if (conn.info && !conn.info.quick && body.querySelector('#on-players')) lobby(); });
    conn.on('round', (m) => {
      if (handed) return;
      handed = true;
      const c = conn;
      ctl.close();
      opts.onRoom(c, m);
    });
    conn.on('err', (m) => { const c = conn; conn = null; c.close(); message(ERRORS[m.e] || 'Something went wrong.'); });
    conn.on('state', (s) => { if (s === 'closed' && conn && !handed) { conn = null; message('Lost the connection to the game server.'); } });
  }

  function lobby() {
    const info = conn.info, players = conn.players;
    const amHost = conn.host === conn.seat;
    const link = inviteLink(info.code);
    const seats = Array.from({ length: info.max }, (_, i) => players[i]);
    view(`<h2 class="g-title">Friend room</h2>
      <p class="on-msg">Send your friend this code or link</p>
      <div class="on-code" aria-label="Room code">${[...info.code].map((c) => `<b>${c}</b>`).join('')}</div>
      <button class="g-btn" data-a="share" data-icon="share">Share invite link</button>
      <div class="on-players" id="on-players">${seats.map((p, i) => p
        ? `<div class="on-p${p.seat === conn.seat ? ' on-you' : ''}"><span class="on-dot" style="--c:${opts.colors?.[p.look] || '#fff'}"></span>${esc(p.name)}${p.seat === conn.seat ? ' (you)' : ''}${i === conn.host ? ' <small>host</small>' : ''}</div>`
        : `<div class="on-p empty"><span class="on-dot"></span>${info.mode === 'lockstep' && opts.game === 'fuse' ? 'Bot (or a friend)' : 'Waiting…'}</div>`).join('')}</div>
      ${amHost ? `<button class="g-btn primary xl" data-a="start" data-icon="play" ${players.length < 2 ? 'disabled' : ''}>Start</button>`
        : '<p class="on-msg">Waiting for the host to start…</p>'}
      <button class="g-btn ghost" data-a="leave">Leave room</button>`);
    body.dataset.link = link;
  }

  body.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a || a === 'joinform') return;
    if (a === 'close') ctl.close();
    else if (a === 'home' || a === 'cancel') { search?.cancel(); search = null; home(); }
    else if (a === 'reroll') { body.querySelector('#on-name').textContent = Profile.reroll(); }
    else if (a === 'quick') searching();
    else if (a === 'bots') { const fn = opts.onBots; ctl.close(); fn(); }
    else if (a === 'invite') {
      view('<h2 class="g-title">Friend room</h2><p class="on-msg">Making a room…</p>');
      try { join(await createRoom(opts.game)); } catch { message('Could not reach the game server. Try again in a moment.'); }
    } else if (a === 'share') shareLink(body.dataset.link, opts.title);
    else if (a === 'start') conn.send({ t: 'start' });
    else if (a === 'leave') { conn?.leave(); conn = null; home(); }
  });
  body.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = body.querySelector('#on-code').value.toUpperCase().trim();
    if (!isCode(code)) { ui.toast(`Room codes are ${CODE_LEN} letters and numbers`); return; }
    join(code);
  });
  body.addEventListener('input', (e) => {
    if (e.target.id !== 'on-code') return;
    e.target.value = [...e.target.value.toUpperCase()].filter((c) => CODE_CHARS.includes(c)).join('').slice(0, CODE_LEN);
  });

  if (opts.joinCode && available()) join(opts.joinCode); else home();
  return ctl;
}

export function inviteLink(code) {
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set('room', code);
  const net = new URLSearchParams(location.search).get('net');
  if (net) u.searchParams.set('net', net);
  return u.href;
}

async function shareLink(url, title) {
  const text = `Join me in ${title}! Free in your browser:`;
  try { if (navigator.share) { await navigator.share({ title, text, url }); return; } } catch (err) { if (err?.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); ui.toast('Invite link copied'); } catch { ui.toast(url, 5000); }
}

/** Quick emotes during a match: a button that opens the five emotes, and bubbles for everyone's. */
export function mountEmotes(conn, parent, nameOf) {
  const box = document.createElement('div');
  box.className = 'on-emotes';
  box.innerHTML = `<button class="g-icon on-emo-btn" aria-label="Emotes">😀</button><div class="on-emo-menu hidden">${EMOTES.map((e, i) => `<button class="g-tap" data-e="${i}">${e}</button>`).join('')}</div><div class="on-bubbles"></div>`;
  parent.appendChild(box);
  const menu = box.querySelector('.on-emo-menu');
  box.querySelector('.on-emo-btn').addEventListener('click', () => menu.classList.toggle('hidden'));
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-e]');
    if (!b) return;
    conn.send({ t: 'emo', e: +b.dataset.e });
    menu.classList.add('hidden');
  });
  const off = conn.on('emo', (m) => {
    const el = document.createElement('div');
    el.className = 'on-bubble';
    el.innerHTML = `<b>${esc(nameOf(m.s))}</b> ${EMOTES[m.e] || ''}`;
    box.querySelector('.on-bubbles').appendChild(el);
    setTimeout(() => el.remove(), 2600);
  });
  return { destroy() { off(); box.remove(); } };
}
