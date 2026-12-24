// Online play for the "feed" games (Skyline Rush, Pulse, Charge): everyone plays their own copy
// from the same seed, starting at the same moment; progress is relayed so you see your rivals live,
// and when everyone is done the results are ranked on a shared versus card.
//
//   const m = feedMatch(conn, firstRoundMsg, {
//     game, colors,                       // colours per look (rival dots)
//     start({ seed, r, inMs }),           // begin a round: GO is inMs from now
//     value(d) -> 'text',                 // a rival's live value from their progress message
//     rank(a, b),                         // sort two results (a.res / b.res; null for none), best first
//     label(res) -> 'text',               // a result on the versus card
//     onRival?(seat, d),                  // each progress message (ghost cars...)
//     onLeave(),                          // back to the game's own menus
//     hud: element                        // where the rivals bar goes
//   });
//   m.progress(d)   your live progress (sent at most 8 times a second)
//   m.finish(res)   your result for this round
import * as ui from './ui.js';
import { mountEmotes } from './online.js';
import { xpStrip } from './xpbar.js';
import { Profile } from './profile.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PLACE = ['1st', '2nd', '3rd', '4th'];

export function feedMatch(conn, first, opts) {
  const me = conn.seat;
  const live = new Map();            // seat -> latest progress
  const done = new Map();            // seat -> result
  let outcome = null;
  let r = 0, mine = null, lastSent = 0, pending = null, counted = false, closed = false;
  const off = [];
  const players = () => conn.players || [];
  const nameOf = (s) => (s === me ? 'You' : players()[s]?.name || 'Player');
  const colorOf = (s) => opts.colors?.[players()[s]?.look] || '#fff';

  // ---------------------------------------------------------------- HUD: rivals bar + waiting pill
  const bar = document.createElement('div');
  bar.className = 'fd-rivals';
  (opts.hud || document.body).appendChild(bar);
  const wait = document.createElement('div');
  wait.className = 'fd-wait hidden';
  document.body.appendChild(wait);
  const emotes = mountEmotes(conn, opts.hud || document.body, (s) => nameOf(s));

  function renderBar() {
    bar.innerHTML = players().map((p) => {
      const s = p.seat, res = done.get(s), d = s === me ? mine : live.get(s);
      const val = p.left && !res ? 'left' : res ? '✓ ' + opts.label(res) : d ? opts.value(d) : '…';
      return `<div class="fd-r${s === me ? ' fd-me' : ''}${p.left ? ' fd-gone' : ''}"><span class="on-dot" style="--c:${colorOf(s)}"></span><span class="fd-n">${esc(nameOf(s))}</span><b>${esc(val)}</b></div>`;
    }).join('');
  }
  let barT = 0;
  const tick = setInterval(() => { if (++barT % 2 === 0 || pending) flush(); renderBar(); }, 250);

  function flush() {
    if (!pending) return;
    conn.send({ t: 'p', r, d: pending });
    pending = null;
    lastSent = performance.now();
  }

  // ---------------------------------------------------------------- versus card
  let card = null;
  function closeCard() { card?.remove(); card = null; }
  function versus(res) {
    closeCard();
    wait.classList.add('hidden');
    const rows = players().map((p) => ({ seat: p.seat, res: res[p.seat] ?? done.get(p.seat) ?? null, left: p.left }));
    rows.sort((a, b) => (a.res && !b.res ? -1 : !a.res && b.res ? 1 : !a.res ? a.seat - b.seat : opts.rank(a.res, b.res) || a.seat - b.seat));
    // Equal results share a place; a shared first place is a draw.
    const places = [];
    rows.forEach((x, i) => { places[i] = i > 0 && x.res && rows[i - 1].res && opts.rank(rows[i - 1].res, x.res) === 0 ? places[i - 1] : i; });
    const at = rows.findIndex((x) => x.seat === me);
    const place = places[at];
    const draw = place === 0 && places.filter((p) => p === 0).length > 1;
    const won = place === 0 && !draw && rows.length > 1 && !!rows[0].res;
    outcome = won ? 'win' : draw ? 'draw' : 'lose';
    if (!counted) { counted = Profile.addOnline(opts.game, won); }
    card = document.createElement('section');
    card.className = 'screen g-screen g-scrim fd-over';
    card.innerHTML = `<div class="g-card g-panel">
      <h2 class="result ${won || draw ? 'win' : 'lose'}">${won ? 'YOU WIN!' : draw ? 'DRAW!' : `${PLACE[place] || ''} PLACE`}</h2>
      <div class="fd-rank">${rows.map((x, i) => `<div class="fd-row${x.seat === me ? ' fd-me' : ''} g-pop"><i>${PLACE[places[i]]}</i><span class="on-dot" style="--c:${colorOf(x.seat)}"></span><span class="fd-n">${esc(nameOf(x.seat))}</span><b>${x.res ? esc(opts.label(x.res)) : x.left ? 'left' : 'no result'}</b></div>`).join('')}</div>
      <button class="g-btn primary xl" data-a="again" data-icon="restart">Rematch</button>
      <button class="g-btn ghost" data-a="leave" data-icon="home">Leave</button>
    </div>`;
    document.body.appendChild(card);
    ui.hydrateIcons(card);
    xpStrip(card.querySelector('.g-card'), counted, card.querySelector('[data-a="again"]'));
    ui.popIn(card.querySelectorAll('.fd-row'));
    if (won) ui.haptic('success');
    card.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'leave') leave();
      if (a === 'again') {
        conn.send({ t: 'again' });
        const b = e.target.closest('[data-a]');
        b.disabled = true;
        b.lastChild.textContent = 'Waiting for the others…';
      }
    });
  }

  // ---------------------------------------------------------------- server messages
  function onRound(m) {
    r = m.r;
    live.clear(); done.clear(); mine = null; pending = null; counted = false;
    closeCard();
    wait.classList.add('hidden');
    renderBar();
    opts.start({ seed: m.seed, r: m.r, inMs: Math.max(0, m.in - (conn.rtt || 0) / 2) });
  }
  off.push(conn.on('round', onRound));
  off.push(conn.on('p', (m) => { live.set(m.s, m.d); opts.onRival?.(m.s, m.d); }));
  off.push(conn.on('res', (m) => { done.set(m.s, m.d); renderBar(); updateWait(); }));
  off.push(conn.on('players', () => { renderBar(); updateWait(); }));
  off.push(conn.on('over', (m) => versus(m.res || [])));
  off.push(conn.on('state', (s) => {
    if (s === 'closed' && !closed) {
      ui.toast('Lost the connection to the match');
      if (mine && done.has(me)) versus([]);
    }
  }));

  function updateWait() {
    if (!done.has(me) || card) return;
    const left = players().filter((p) => p.seat !== me && !p.left && !done.has(p.seat)).map((p) => p.name);
    wait.textContent = left.length ? `Waiting for ${left.join(', ')}…` : 'Finishing…';
    wait.classList.remove('hidden');
  }

  function leave() {
    if (closed) return;
    closed = true;
    clearInterval(tick);
    off.forEach((f) => f());
    emotes.destroy();
    bar.remove(); wait.remove(); closeCard();
    conn.leave();
    opts.onLeave?.();
  }

  onRound(first);
  return {
    seat: me, nameOf, colorOf, live,
    get round() { return r; },
    get over() { return !!card; },
    progress(d) {
      mine = d;
      pending = d;
      if (performance.now() - lastSent > 125) flush();
    },
    finish(res) {
      if (done.has(me)) return;
      flush();
      done.set(me, res);
      conn.send({ t: 'res', r, d: res });
      renderBar();
      updateWait();
    },
    leave,
    state: () => ({ seat: me, r, live: Object.fromEntries(live), done: Object.fromEntries(done), over: !!card, outcome: card ? outcome : null, rank: card ? [...card.querySelectorAll('.fd-row .fd-n')].map((e) => e.textContent) : null }),
  };
}
