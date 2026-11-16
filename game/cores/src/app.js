// Puzzle Trio: home, level map, play screen, results, saved progress and the frame loop.
'use strict';
(function () {
  const K = window.Kit, FX = K.FX, S = K.S, { LEVELS, CARDS } = window.Levels, MOVES = window.CORE_MOVES;
  const $ = (id) => document.getElementById(id);
  const canvas = $('stage'), ctx = canvas.getContext('2d');
  const CORES = ['charge', 'lasso', 'gust'];
  const INFO = {
    charge: { name: 'Charge', verb: 'Tap', line: 'Tap orbs to charge them. Full ones burst and set off their neighbours.' },
    lasso: { name: 'Lasso', verb: 'Draw', line: 'Draw a loop around marbles of one colour to pop them all.' },
    gust: { name: 'Gust', verb: 'Swipe', line: 'Swipe to slide every block. Three of a colour touching pop.' },
  };
  const TIPS = {
    charge: ['Tap an orb to add a charge. The dots show how full it is.', 'At 4 charges an orb bursts and charges its neighbours. Tap orbs with 3 dots.'],
    lasso: ['Draw a loop around marbles of one colour.', 'Catch 5 or more at once to win a special marble.'],
    gust: ['Swipe in any direction. Everything slides.', 'Line up three of a colour. Pop 4 or 5 for a special block.'],
  };
  const SPECIALS = {
    nova: 'Nova! Tap it to clear its row and column.',
    prism: 'Prism! Tap it to burst every orb of its colour.',
    bomb: 'Bomb! Tap it to pop every marble around it.',
    rainbow: 'Rainbow! Tap it to pop every marble of its colour.',
    rocket: 'Rocket! Pop it in a group to clear a whole line.',
    gbomb: 'Bomb! Pop it in a group to blow up the blocks around it.',
  };

  // ---- Saved progress (this browser only) ----
  const blank = () => ({ stars: { charge: Array(10).fill(0), lasso: Array(10).fill(0), gust: Array(10).fill(0) }, hammers: 1, streak: 0, chest: 0, time: { charge: 0, lasso: 0, gust: 0 }, seen: {} });
  let P = blank();
  try { const s = JSON.parse(localStorage.getItem('trio.v1')); if (s && s.stars) P = Object.assign(blank(), s); } catch (e) { /* private window */ }
  const save = () => { try { localStorage.setItem('trio.v1', JSON.stringify(P)); } catch (e) { /* play on without saving */ } };
  const totalStars = () => CORES.reduce((n, c) => n + P.stars[c].reduce((a, b) => a + b, 0), 0);
  const unlocked = (core) => { const s = P.stars[core]; let i = 0; while (i < 9 && s[i] > 0) i++; return i; };

  // ---- Small helpers ----
  let toastTimer = 0;
  function toast(text, ms) {
    const el = $('toast'); el.textContent = text; el.classList.remove('off');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('off'), ms || 2200);
  }
  function show(id) { for (const s of ['home', 'map', 'play']) $(s).hidden = s !== id; view = id; }
  function icon(core, key, size) {
    const c = document.createElement('canvas'), d = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.height = size * d;
    const x = c.getContext('2d'); x.scale(d, d);
    const m = size / 2, r = size * 0.36;
    if (key === 'stone') K.stone(x, m, m, r * 1.05, 2);
    else if (key === 'crate') K.crate(x, m, m, size * 0.78);
    else if (key === 'ice') { if (core === 'gust') K.block(x, m, m, size * 0.78, 4); else K.orb(x, m, m, r, 4); K.ice(x, m, m, size * 0.84, false); }
    else if (key === 'cage') { K.orb(x, m, m, r, 2); K.cage(x, m, m, r); }
    else if (core === 'gust') K.block(x, m, m, size * 0.8, +key);
    else K.orb(x, m, m, r, +key);
    return c;
  }
  function goalChips(core, goals, got, cls) {
    const box = document.createElement('div'); box.className = cls || 'goals';
    for (const k of Object.keys(goals)) {
      const left = Math.max(0, goals[k] - (got ? got[k] : 0)), el = document.createElement('div');
      el.className = 'goal' + (left === 0 ? ' done' : ''); el.dataset.k = k;
      el.appendChild(icon(core, k, cls ? 38 : 30));
      const n = document.createElement('span'); n.textContent = left === 0 ? '✓' : left; el.appendChild(n);
      box.appendChild(el);
    }
    return box;
  }
  function modal(html, wire) {
    $('card').innerHTML = html; $('modal').hidden = false;
    if (wire) wire($('card'));
    const b = $('card').querySelector('button'); if (b) b.focus({ preventScroll: true });
  }
  const closeModal = () => { $('modal').hidden = true; };

  // ---- Home ----
  let view = 'home';
  function home() {
    show('home'); closeModal();
    $('h-streak').textContent = `🔥 ${P.streak} win streak`;
    $('h-hammers').textContent = `🔨 ${P.hammers} hammer${P.hammers === 1 ? '' : 's'}`;
    $('h-stars').textContent = `★ ${totalStars()} stars`;
    const box = $('cards'); box.innerHTML = '';
    for (const core of CORES) {
      const b = document.createElement('button'), info = INFO[core], st = P.stars[core].reduce((a, c) => a + c, 0), min = Math.round(P.time[core] / 60);
      b.className = 'core';
      b.innerHTML = `<canvas width="184" height="184"></canvas><div><h2>${info.name} <span class="verb">${info.verb}</span></h2><p>${info.line}</p><div class="meta"><span class="star">★ ${st}/30</span><span>${min} min played</span></div></div>`;
      preview(b.querySelector('canvas').getContext('2d'), core);
      b.addEventListener('click', () => { S.start(); S.click(); map(core); });
      box.appendChild(b);
    }
  }
  function preview(x, core) {
    x.scale(2, 2);
    if (core === 'charge') {
      const p = [[1, 3, 4, 2], [2, 1, 3, 3], [4, 2, 1, 2]];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { const X = 16 + c * 30, Y = 16 + r * 30; K.orb(x, X, Y, 11, p[r][c]); K.pips(x, X, Y, 11, 1 + ((r + c * 2) % 3), 0); }
    } else if (core === 'lasso') {
      const pts = [[22, 70, 1], [44, 72, 1], [66, 70, 3], [33, 52, 1], [56, 52, 2], [76, 50, 4], [22, 34, 2], [44, 34, 4]];
      for (const [X, Y, c] of pts) K.orb(x, X, Y, 10.5, c);
      x.strokeStyle = '#ffc2cf'; x.lineWidth = 3; x.lineCap = 'round'; x.shadowColor = '#ff4d6d'; x.shadowBlur = 8;
      x.beginPath(); x.ellipse(33, 64, 23, 16, -0.2, 0.3, 6.1); x.stroke(); x.shadowBlur = 0;
    } else {
      const b = [[1, 1, 0], [2, 0, 3], [0, 3, 3]];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) if (b[r][c]) K.block(x, 16 + c * 30, 16 + r * 30, 26, b[r][c]);
      x.fillStyle = 'rgba(255,255,255,0.85)'; x.font = '700 20px Fredoka, sans-serif'; x.fillText('→', 66, 22);
    }
  }

  // ---- Map ----
  let core = 'charge';
  function map(c) {
    core = c || core; show('map'); closeModal();
    const info = INFO[core], st = P.stars[core];
    $('map-title').textContent = info.name;
    $('map-stars').textContent = `★ ${st.reduce((a, b) => a + b, 0)}/30`;
    $('chest-fill').style.width = (P.chest / 9 * 100) + '%';
    $('chest-n').textContent = `${P.chest}/9 ★`;
    const box = $('nodes'); box.innerHTML = '';
    const open = unlocked(core);
    for (let i = 0; i < 10; i++) {
      const b = document.createElement('button'), s = st[i];
      b.className = 'node' + (s > 0 ? ' done' : '') + (i === open && s === 0 ? ' current' : '') + (i > open ? ' locked' : '');
      b.style.transform = `translateX(${Math.round(Math.sin(i * 1.15) * 70)}px)`;
      b.innerHTML = `${i + 1}<span class="stars">${'<b>★</b>'.repeat(s)}${'★'.repeat(3 - s)}</span>` + (LEVELS[core][i].card && !P.seen[core + LEVELS[core][i].card] && i <= open ? '<span class="badge">NEW</span>' : '');
      b.setAttribute('aria-label', `Level ${i + 1}${i > open ? ', locked' : ''}, ${s} stars`);
      if (i <= open) b.addEventListener('click', () => { S.click(); intro(i); });
      else b.addEventListener('click', () => { S.thud(); toast('Finish the level before it first'); });
      box.appendChild(b);
    }
    requestAnimationFrame(() => {
      drawPath();
      const cur = box.children[open];
      if (cur) cur.scrollIntoView({ block: 'center' });
    });
  }
  function drawPath() {
    const svg = $('path-svg'), path = $('path'), nodes = [...$('nodes').children];
    const pr = path.getBoundingClientRect();
    svg.setAttribute('width', path.scrollWidth); svg.setAttribute('height', path.scrollHeight);
    const pts = nodes.map((n) => { const r = n.getBoundingClientRect(); return [r.left - pr.left + r.width / 2, r.top - pr.top + path.scrollTop + r.height / 2]; });
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    svg.innerHTML = `<path d="${d}" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="2 16"/>`;
  }

  // ---- Level intro ----
  let level = 0;
  function intro(i) {
    level = i;
    const def = LEVELS[core][i], moves = MOVES[core][i], card = def.card && CARDS[core][def.card];
    const fresh = card && !P.seen[core + def.card];
    modal(`<span class="kicker">${INFO[core].name}</span><h2>Level ${i + 1}</h2><div id="ig"></div><p>Collect these in <b style="color:var(--ink)">${moves} moves</b></p>` +
      (fresh ? `<div class="newcard"><div id="nc"></div><div><b>New: ${card[0]}</b><span>${card[1]}</span></div></div>` : '') +
      `<div class="row"><button class="ghost" id="i-back">Map</button><button class="cta" id="i-go">Play</button></div>`, (el) => {
      el.querySelector('#ig').replaceWith(goalChips(core, def.goals, null, 'goals big'));
      if (fresh) el.querySelector('#nc').replaceWith(icon(core, def.card, 64));
      el.querySelector('#i-back').addEventListener('click', () => { S.click(); closeModal(); });
      el.querySelector('#i-go').addEventListener('click', () => { S.start(); S.click(); if (fresh) { P.seen[core + def.card] = 1; save(); } play(); });
    });
  }

  // ---- Play ----
  let scr = null, ended = false, extra = false, lastGot = {}, tipShown = false;
  function play() {
    closeModal(); show('play');
    const def = Object.assign({}, LEVELS[core][level], { moves: MOVES[core][level] });
    const seed = (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0;
    scr = window.Screens[core](def, seed, { onMove: hud, onHammerUsed, onSpecial });
    ended = false; extra = false; lastGot = Object.assign({}, scr.g.got); tipShown = level < 2;
    $('level-tag').textContent = `${INFO[core].name} · Level ${level + 1}`;
    const tip = $('tip'); tip.textContent = level < 2 ? TIPS[core][level] : ''; tip.style.opacity = 1;
    FX.list.length = 0;
    layout(); hud(true);
  }
  function hud(fresh) {
    if (!scr) return;
    const g = scr.g, left = Math.max(0, g.moves - g.used);
    $('moves').textContent = left;
    $('moves-box').classList.toggle('low', left <= 5 && g.state === 'play');
    const box = $('goals');
    if (fresh === true) { box.replaceWith(goalChips(core, g.goals, g.got)); document.querySelector('.hud .goals').id = 'goals'; }
    else for (const el of box.children) {
      const k = el.dataset.k, n = Math.max(0, g.goals[k] - g.got[k]);
      el.querySelector('span').textContent = n === 0 ? '✓' : n;
      el.classList.toggle('done', n === 0);
      if (g.got[k] !== lastGot[k]) { el.classList.add('hit'); setTimeout(() => el.classList.remove('hit'), 160); }
    }
    lastGot = Object.assign({}, g.got);
    if (fresh !== true && g.used > 0 && tipShown) { $('tip').style.opacity = 0; tipShown = false; }
    $('hammer-n').textContent = P.hammers;
    $('hammer').disabled = P.hammers <= 0 && !scr.hammer;
    $('hammer').classList.toggle('on', !!scr.hammer);
  }
  function onHammerUsed() { P.hammers = Math.max(0, P.hammers - 1); save(); hud(); }
  function onSpecial(kind) {
    if (!P.seen['sp-' + kind]) { P.seen['sp-' + kind] = 1; save(); toast(SPECIALS[kind], 3200); }
  }
  $('hammer').addEventListener('click', () => {
    if (!scr || P.hammers <= 0) return;
    S.start(); S.click();
    scr.hammer = !scr.hammer;
    if (scr.hammer) toast(core === 'gust' ? 'Tap a block to smash it. No move used.' : 'Tap any piece to smash it. No move used.');
    hud();
  });
  $('quit').addEventListener('click', () => {
    S.click();
    if (!scr || scr.g.used === 0 || scr.g.state !== 'play') { scr = null; map(); return; }
    modal(`<h2>Leave level?</h2><p>You'll lose this attempt${P.streak ? ` and your ${P.streak}-win streak` : ''}.</p><div class="row"><button class="ghost" id="q-no">Keep playing</button><button class="cta" id="q-yes">Leave</button></div>`, (el) => {
      el.querySelector('#q-no').addEventListener('click', closeModal);
      el.querySelector('#q-yes').addEventListener('click', () => { P.streak = 0; save(); scr = null; map(); });
    });
  });

  function finish() {
    const g = scr.g;
    if (g.state === 'win') {
      const left = g.moves - g.used, frac = left / MOVES[core][level];
      const stars = frac >= 0.3 ? 3 : frac >= 0.12 ? 2 : 1, prev = P.stars[core][level], gain = Math.max(0, stars - prev);
      P.stars[core][level] = Math.max(prev, stars);
      P.streak++;
      let gift = '';
      if (P.streak % 3 === 0) { P.hammers++; gift = `${P.streak} wins in a row: +1 hammer`; }
      P.chest += gain;
      let chest = 0;
      while (P.chest >= 9) { P.chest -= 9; P.hammers += 2; chest++; }
      save();
      S.win(); FX.confetti(window.innerWidth, window.innerHeight, 140);
      const next = level < 9;
      modal(`<span class="kicker">Level ${level + 1} complete</span><h2>${stars === 3 ? 'Perfect!' : stars === 2 ? 'Great job!' : 'You did it!'}</h2>
        <div class="bigstars">${[1, 2, 3].map((k) => `<span class="${k <= stars ? 'on' : ''}">★</span>`).join('')}</div>
        <p>${left} move${left === 1 ? '' : 's'} to spare · best chain ${g.best}</p>
        ${gift ? `<p style="color:var(--gold)">${gift}</p>` : ''}
        <div class="row"><button class="ghost" id="w-map">Map</button><button class="cta" id="w-next">${next ? 'Next level' : 'All done'}</button></div>`, (el) => {
        el.querySelector('#w-map').addEventListener('click', () => { S.click(); scr = null; chest ? chestCard(chest, map) : map(); });
        el.querySelector('#w-next').addEventListener('click', () => {
          S.click(); scr = null;
          const go = () => (next ? (map(), intro(level + 1)) : home());
          chest ? chestCard(chest, go) : go();
        });
      });
      return;
    }
    const left = Object.keys(g.goals).reduce((n, k) => n + Math.max(0, g.goals[k] - g.got[k]), 0);
    if (!extra) {
      S.lose();
      modal(`<span class="kicker">Out of moves</span><h2>${left <= 5 ? 'So close!' : 'Almost!'}</h2><p>${left <= 5 ? `You only needed ${left} more.` : `${left} left to collect.`}</p><div id="lg"></div>
        <div class="row"><button class="ghost" id="n-quit">Give up</button><button class="cta" id="n-more">+3 moves · free</button></div>
        <p style="font-size:0.85rem">${P.streak ? `Giving up ends your ${P.streak}-win streak.` : 'One free top-up per level.'}</p>`, (el) => {
        el.querySelector('#lg').replaceWith(goalChips(core, g.goals, g.got, 'goals big'));
        el.querySelector('#n-more').addEventListener('click', () => { S.click(); extra = true; ended = false; scr.addMoves(3); closeModal(); hud(); });
        el.querySelector('#n-quit').addEventListener('click', () => { S.click(); lost(); });
      });
      return;
    }
    S.lose(); lost();
  }
  function lost() {
    const had = P.streak; P.streak = 0; save();
    modal(`<span class="kicker">Level ${level + 1}</span><h2>Level failed</h2><p>${had ? `Your ${had}-win streak is over. ` : ''}Every try deals a new board.</p>
      <div class="row"><button class="ghost" id="l-map">Map</button><button class="cta" id="l-again">Try again</button></div>`, (el) => {
      el.querySelector('#l-map').addEventListener('click', () => { S.click(); scr = null; map(); });
      el.querySelector('#l-again').addEventListener('click', () => { S.click(); play(); });
    });
  }
  function chestCard(n, then) {
    S.chest();
    modal(`<span class="kicker">9 stars collected</span><div class="gift">🎁</div><h2>Chest opened!</h2><p>+${2 * n} hammers. Smash any piece without using a move.</p><button class="cta" id="c-ok">Collect</button>`, (el) => {
      el.querySelector('#c-ok').addEventListener('click', () => { S.click(); then(); });
    });
  }

  // ---- Input ----
  const active = () => view === 'play' && scr && $('modal').hidden;
  canvas.addEventListener('pointerdown', (e) => { if (!active()) return; e.preventDefault(); S.start(); canvas.setPointerCapture(e.pointerId); scr.down(e.clientX, e.clientY); });
  canvas.addEventListener('pointermove', (e) => { if (active()) scr.move(e.clientX, e.clientY); });
  canvas.addEventListener('pointerup', (e) => { if (active()) scr.up(e.clientX, e.clientY); });
  canvas.addEventListener('pointercancel', (e) => { if (active()) scr.up(e.clientX, e.clientY); });
  window.addEventListener('keydown', (e) => {
    const d = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 }[e.key];
    if (d != null && active()) { e.preventDefault(); S.start(); scr.key(d); }
  });
  $('map-back').addEventListener('click', () => { S.click(); home(); });

  // ---- Frame ----
  let W = 0, H = 0, dpr = 1;
  function layout() {
    dpr = Math.min(2, window.devicePixelRatio || 1); W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    if (scr) { const b = $('board').getBoundingClientRect(); scr.layout({ x: b.left, y: b.top, w: b.width, h: b.height }); }
    if (view === 'map') drawPath();
  }
  const motes = Array.from({ length: 26 }, (_, i) => ({ x: (i * 0.618) % 1, y: (i * 0.371) % 1, r: 20 + (i * 37) % 70, s: 0.004 + (i % 5) * 0.002, hue: i % 3 }));
  function background(t) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#140c38'); g.addColorStop(0.6, '#3b1a6b'); g.addColorStop(1, '#6b2a6e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W / 2, H * 1.05, 10, W / 2, H * 1.05, H * 0.7);
    glow.addColorStop(0, 'rgba(255,138,92,0.35)'); glow.addColorStop(1, 'rgba(255,138,92,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    for (const m of motes) {
      const y = ((m.y - t * m.s) % 1 + 1) % 1;
      ctx.fillStyle = ['rgba(255,207,77,0.05)', 'rgba(163,104,255,0.07)', 'rgba(46,166,255,0.05)'][m.hue];
      ctx.beginPath(); ctx.arc(m.x * W, y * H, m.r, 0, 6.283); ctx.fill();
    }
  }
  let last = 0, clock = 0, saveT = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now; clock += dt;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    background(clock);
    FX.update(dt);
    const [sx, sy] = FX.offset();
    ctx.save(); ctx.translate(sx, sy);
    if (view === 'play' && scr) {
      scr.frame(ctx, dt);
      if (!document.hidden) { P.time[core] += dt; saveT += dt; if (saveT > 5) { saveT = 0; save(); } }
      if (!ended && scr.g.state !== 'play' && !scr.busy()) { ended = true; hud(); setTimeout(finish, 450); }
    }
    FX.draw(ctx);
    ctx.restore();
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', layout);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { layout(); if (view === 'home') home(); });
  layout(); home();
  requestAnimationFrame(frame);
  window.__trio = { get screen() { return scr; }, get view() { return view; }, start: (c, l) => { core = c; level = l; play(); }, P };
})();
