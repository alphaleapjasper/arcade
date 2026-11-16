// Koi: input, screen text, saved scores, and the frame loop.
'use strict';
(function () {
  const Koi = window.Koi, Sound = window.KoiSound, { Renderer, KINDS, drawFish } = window.KoiRender;
  const $ = (id) => document.getElementById(id);
  const canvas = $('pond'), R = Renderer(canvas);

  const store = {
    get(k, d) { try { const v = localStorage.getItem('koi.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('koi.' + k, JSON.stringify(v)); } catch (e) { /* private window: play on without saving */ } },
  };

  const today = () => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
  const todayLabel = () => new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  let g = null, mode = store.get('mode', 'daily'), found = store.get('found', 0);
  const ui = { found, hint: null, nudge: 0 };
  let shownScore = -1, warned = false, armed = null, armTimer = 0, toastTimer = 0, endTimer = 0, last = 0, acc = 0;

  const bestKey = () => (mode === 'daily' ? 'best.daily.' + today() : 'best.free');

  function newGame(saved) {
    clearTimeout(endTimer);
    if (saved) g = saved;
    else g = Koi.create(mode === 'daily' ? today() : (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0);
    R.looks.clear(); R.fx.length = 0;
    $('end').hidden = true;
    shownScore = -1;
    $('mode').textContent = mode === 'daily' ? 'Daily pond · ' + todayLabel() : 'Free pond';
    $('best').textContent = (mode === 'daily' ? 'Today ' : 'Best ') + store.get(bestKey(), 0);
    setHint();
  }

  function setHint() {
    const el = $('hint');
    let text = '';
    ui.hint = null;
    if (g.turn === 0) {
      text = 'Tap the water between two fish that look alike';
      const pair = g.fish.filter((f) => f.tier === 2);
      if (pair.length === 2) ui.hint = [(pair[0].x + pair[1].x) / 2, (pair[0].y + pair[1].y) / 2];
    } else if (g.turn <= 3) text = 'Each tap lets one more fish in from the stream';
    else if (g.turn <= 7) text = 'The ripple calls the two nearest fish';
    else if (g.turn <= 10) text = 'Keep the pond from filling up';
    if (text) el.textContent = text;
    el.classList.toggle('fade', !text || g.over);
  }

  function toast(text, ms) {
    const el = $('toast');
    el.textContent = text; el.classList.remove('fade');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('fade'), ms || 1800);
  }

  function events() {
    for (const e of g.events) {
      if (e.type === 'pellet') { Sound.plip(); R.ring(e.x, e.y, 0.5, 7, 0.7, R.colors.ripple, 1.5); R.ring(e.x, e.y, 0.5, 4, 0.45, R.colors.ripple, 1); }
      else if (e.type === 'eat') { Sound.gulp(); R.burst(e.x, e.y, R.colors.ripple, 5, 14); }
      else if (e.type === 'merge') {
        Sound.chime(e.tier, e.chain);
        R.ring(e.x, e.y, 2, Koi.radius(g.cfg, e.tier) + g.cfg.chainGap, 0.6, R.colors.ripple, 2.5);
        R.burst(e.x, e.y, KINDS[e.tier - 1].base, 10, 30);
        R.label(e.x, e.y, '+' + Koi.tri(e.tier) * e.chain + (e.chain > 1 ? '  ×' + e.chain : ''));
        if (e.tier > found) { found = ui.found = e.tier; store.set('found', found); toast('New kind: ' + KINDS[e.tier - 1].name, 2200); }
      } else if (e.type === 'dragon') {
        Sound.dragon(); R.dragon(e.x, e.y); R.burst(e.x, e.y, '#f6c544', 22, 60);
        R.label(e.x, e.y, '+' + g.cfg.dragonBonus * e.chain); toast('A dragon rises from the pond', 3200);
      } else if (e.type === 'over') { Sound.over(); endTimer = setTimeout(showEnd, 1100); }
    }
    g.events.length = 0;
  }

  function showEnd() {
    const best = Math.max(store.get(bestKey(), 0), g.score);
    store.set(bestKey(), best);
    $('end-score').textContent = g.score;
    $('end-best').textContent = best;
    $('end-taps').textContent = g.turn;
    $('end-chain').textContent = g.bestChain;
    $('end-title').textContent = g.score >= best && g.score > 0 ? 'Your best pond yet' : 'The pond is full';
    const k = KINDS[Math.max(1, g.maxTier) - 1];
    $('end-kind').textContent = (g.dragons ? 'You raised ' + g.dragons + (g.dragons > 1 ? ' dragons' : ' dragon') + ' and ' : 'You raised ') + (/^[AEIOU]/.test(k.name) ? 'an ' : 'a ') + k.name;
    const c = $('end-fish'), x = c.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height);
    x.translate(c.width / 2, c.height / 2); x.rotate(-0.12);
    drawFish(x, Math.max(1, g.maxTier), 230, 1.4, 0.05, 77);
    $('best').textContent = (mode === 'daily' ? 'Today ' : 'Best ') + best;
    $('end').hidden = false;
    $('end-again').focus({ preventScroll: true });
  }

  // Restart and mode change ask for a second press when a game is under way (the viewer has no confirm dialog).
  function guarded(name, message, action) {
    if (g.turn === 0 || g.over || armed === name) { armed = null; clearTimeout(armTimer); action(); return; }
    armed = name; toast(message, 2600);
    clearTimeout(armTimer); armTimer = setTimeout(() => { armed = null; }, 2600);
  }

  function layout() {
    const b = $('app').getBoundingClientRect();
    R.resize({ left: b.left, top: b.top, width: b.width, height: b.height }, 104, 52);
    const pondBottom = R.view.oy + Koi.DEFAULTS.hy * R.view.s;
    $('hint').style.bottom = Math.max(60, b.bottom - pondBottom + 14) + 'px';
  }

  canvas.addEventListener('pointerdown', (ev) => {
    if (!$('end').hidden || g.over) return;
    const p = R.toWorld(ev.clientX, ev.clientY);
    if (Koi.sd(g.cfg, p[0], p[1]) > 3) return;          // taps on the bank do nothing
    ev.preventDefault();
    Sound.start();
    Koi.tap(g, p[0], p[1]);
    ui.nudge = 10;
    events(); setHint();
  });

  $('again').addEventListener('click', () => guarded('again', 'Press again to start a new pond', () => newGame()));
  $('end-again').addEventListener('click', () => newGame());
  $('mode').addEventListener('click', () => guarded('mode', 'Press again to switch ponds', () => {
    mode = mode === 'daily' ? 'free' : 'daily'; store.set('mode', mode); newGame();
    toast(mode === 'daily' ? 'Daily pond: the same fish for everyone today' : 'Free pond: a new stream every game', 2600);
  }));
  $('sound').addEventListener('click', () => {
    Sound.set(!Sound.on); store.set('sound', Sound.on);
    $('waves').style.display = Sound.on ? '' : 'none';
    $('sound').setAttribute('aria-label', Sound.on ? 'Turn sound off' : 'Turn sound on');
  });

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now; acc += dt;
    let n = 0;
    while (acc >= Koi.DT && n++ < 4) { Koi.step(g); acc -= Koi.DT; if (g.events.length) events(); }
    if (acc > Koi.DT) acc = 0;
    ui.nudge *= 0.86;
    // Warn once a fish has been stuck for a moment, not for a passing brush with the rim.
    let worst = 0;
    for (const f of g.fish) if (f.beach > worst) worst = f.beach;
    if (worst > 0.7 && !warned && !g.over) { warned = true; Sound.warn(); toast('A fish is stuck in the shallows. Make room!', 2000); }
    if (worst === 0) warned = false;
    if (g.score !== shownScore) {
      const el = $('score');
      el.textContent = g.score;
      if (shownScore >= 0) { el.classList.add('bump'); setTimeout(() => el.classList.remove('bump'), 180); }
      shownScore = g.score;
    }
    R.draw(g, dt, ui);
    requestAnimationFrame(frame);
  }

  function start(data) {
    Sound.on = store.get('sound', true);
    $('waves').style.display = Sound.on ? '' : 'none';
    R.calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    R.readTheme(); layout();
    newGame(data && data.g && data.mode === mode ? data.g : null);
    if (g.over) showEnd();
    window.addEventListener('resize', layout);
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', R.readTheme);
    new MutationObserver(R.readTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
    requestAnimationFrame(frame);
  }

  // Keep the game in progress when the page is updated under an open viewer.
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ g: Object.assign({}, g, { events: [] }), mode }));
  if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
  window.__koi = { get game() { return g; }, render: R };
})();
