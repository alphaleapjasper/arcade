// Koi: deterministic rule engine. No rendering, no timers, no Math.random.
// Runs unchanged in the browser (window.Koi) and in Node (require).
// World units: pond centre is (0,0), x right, y down. The stream enters at the top.
'use strict';
(function (root) {
  const DT = 1 / 60;

  const DEFAULTS = {
    // Pond: a rounded box. "shallow" is the pale rim a fish must not be stuck on.
    hx: 46, hy: 78, rc: 34, shallow: 5,
    // Fish
    tiers: 11, r1: 4.7, growth: 1.17,
    v1: 46, vDrop: 0.055, accel: 170, drag: 10,
    // Resting fish keep personal space (space x body radius); the shallows push back more gently.
    space: 1.5, spaceK: 80, wallK: 50,
    // Below this speed a fish counts as still; when all are still the turn is over.
    stillSpeed: 2,
    // How fast a new fish comes out of the stream; with the drag above it glides about 14 units in.
    enterSpeed: 140,
    // Lure: the ripple spreads until it has touched lureCount fish; those fish come.
    lureCount: 2, lureR: 400, rippleSpeed: 95, minLure: 0.35, pelletLife: 3.5,
    // Loss: seconds of moving water a fish may spend squeezed onto the shallows
    beachFrac: 0.5, beachLimit: 3.0,
    // Spawn: weight per tier, and the highest tier the player must have made to unlock it
    spawnWeights: [40, 30, 16, 9, 5],
    unlockAt: [0, 0, 4, 6, 8],
    // Bounded help when the pond is crowded
    helpCrowd: 0.18, helpChance: 0.3, helpMaxTier: 4,
    // Opening: first fish in the stream, and the fish already in the pond
    script: [1, 1, 2, 1, 1, 2],
    opening: [[1, 0, -56], [2, -14, 6], [2, 14, 6], [1, -8, 40], [1, 9, 44]],
    mergeDelay: 0.12,
    // A fusion makes its own small ripple: a same-kind fish within chainGap of the new fish joins it.
    chainGap: 10, chainTime: 2.0,
    dragonBonus: 200,
  };

  function mulberry(s) {
    // s is an object holding the 32-bit state, so it clones with the game.
    s.rng = (s.rng + 0x6D2B79F5) | 0;
    let t = s.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function radius(cfg, tier) { return cfg.r1 * Math.pow(cfg.growth, tier - 1); }
  function speed(cfg, tier) { return cfg.v1 * (1 - cfg.vDrop * (tier - 1)); }
  function tri(k) { return (k * (k + 1)) / 2; }

  // Signed distance to the bank: negative inside the pond.
  function sd(cfg, x, y) {
    const qx = Math.abs(x) - (cfg.hx - cfg.rc), qy = Math.abs(y) - (cfg.hy - cfg.rc);
    const ax = qx > 0 ? qx : 0, ay = qy > 0 ? qy : 0;
    return Math.sqrt(ax * ax + ay * ay) + Math.min(Math.max(qx, qy), 0) - cfg.rc;
  }
  // Outward normal of the bank at (x,y), written into out[0], out[1].
  function normal(cfg, x, y, out) {
    const qx = Math.abs(x) - (cfg.hx - cfg.rc), qy = Math.abs(y) - (cfg.hy - cfg.rc);
    const sx = x < 0 ? -1 : 1, sy = y < 0 ? -1 : 1;
    if (qx > 0 && qy > 0) {
      const l = Math.sqrt(qx * qx + qy * qy) || 1;
      out[0] = (sx * qx) / l; out[1] = (sy * qy) / l;
    } else if (qx > qy) { out[0] = sx; out[1] = 0; } else { out[0] = 0; out[1] = sy; }
  }

  function deepArea(cfg) {
    const s = cfg.shallow, rc = cfg.rc - s;
    return 4 * (cfg.hx - s) * (cfg.hy - s) - (4 - Math.PI) * rc * rc;
  }

  function crowd(g) {
    let a = 0;
    for (const f of g.fish) a += Math.PI * f.r * f.r;
    return a / g.deep;
  }

  function addFish(g, tier, x, y, vx, vy) {
    const f = {
      id: ++g.nextId, tier, r: radius(g.cfg, tier), x, y, vx: vx || 0, vy: vy || 0,
      target: 0, mate: 0, mateT: 0, beach: 0, entering: 0, born: 0,
    };
    g.fish.push(f);
    if (tier > g.maxTier) g.maxTier = tier;
    return f;
  }

  function drawSpawn(g) {
    const cfg = g.cfg;
    if (g.drawn < cfg.script.length) return cfg.script[g.drawn++];
    g.drawn++;
    const open = [];
    for (let t = 1; t <= cfg.spawnWeights.length; t++) if (g.maxTier >= cfg.unlockAt[t - 1]) open.push(t);
    // Bounded help: when crowded, sometimes send a partner for a small fish that has none.
    const roll = mulberry(g), pick = mulberry(g), help = mulberry(g);
    if (crowd(g) > cfg.helpCrowd && help < cfg.helpChance) {
      const count = {};
      for (const f of g.fish) count[f.tier] = (count[f.tier] || 0) + 1;
      for (const t of g.queue) count[t] = (count[t] || 0) + 1;
      const lonely = open.filter((t) => t <= cfg.helpMaxTier && count[t] === 1);
      if (lonely.length) return lonely[Math.floor(pick * lonely.length)];
    }
    let total = 0;
    for (const t of open) total += cfg.spawnWeights[t - 1];
    let x = roll * total;
    for (const t of open) { x -= cfg.spawnWeights[t - 1]; if (x < 0) return t; }
    return open[open.length - 1];
  }

  function create(seed, overrides) {
    const cfg = Object.assign({}, DEFAULTS, overrides || {});
    const g = {
      cfg, seed: seed >>> 0, rng: (seed >>> 0) ^ 0x9E3779B9, time: 0,
      fish: [], pellets: [], queue: [], events: [],
      nextId: 0, drawn: 0, turn: 0, score: 0, chain: 0, bestChain: 0,
      maxTier: 0, merges: 0, dragons: 0, firstMergeTurn: -1,
      settled: true, over: false, deep: deepArea(cfg),
    };
    for (const [tier, x, y] of cfg.opening) addFish(g, tier, x, y);
    g.queue.push(drawSpawn(g), drawSpawn(g));
    return g;
  }

  function clone(g) {
    const c = Object.assign({}, g);
    c.fish = g.fish.map((f) => Object.assign({}, f));
    c.pellets = g.pellets.map((p) => Object.assign({}, p));
    c.queue = g.queue.slice();
    c.events = [];
    return c;
  }

  // Move a point into deep water if it was tapped on the bank.
  const _n = [0, 0];
  function clampToPond(cfg, x, y, margin) {
    for (let i = 0; i < 4; i++) {
      const d = sd(cfg, x, y) + margin;
      if (d <= 0) break;
      normal(cfg, x, y, _n);
      x -= _n[0] * (d + 0.01); y -= _n[1] * (d + 0.01);
    }
    return [x, y];
  }

  // One turn: a pellet lands and one new fish enters from the stream.
  function tap(g, x, y) {
    if (g.over) return false;
    const cfg = g.cfg;
    const p = clampToPond(cfg, x, y, cfg.shallow);
    g.turn++;
    g.chain = 0;
    g.pellets.push({ id: ++g.nextId, x: p[0], y: p[1], age: 0, called: 0, reach: 0 });
    g.events.push({ type: 'pellet', x: p[0], y: p[1] });

    const tier = g.queue.shift();
    g.queue.push(drawSpawn(g));
    const r = radius(cfg, tier);
    const sx = (mulberry(g) - 0.5) * 8, a = (mulberry(g) - 0.5) * 0.5;
    const f = addFish(g, tier, sx, -cfg.hy + r + 0.5, Math.sin(a) * cfg.enterSpeed, Math.cos(a) * cfg.enterSpeed);
    f.entering = 1.2;
    g.events.push({ type: 'spawn', id: f.id, tier });
    g.settled = false;
    return true;
  }

  function step(g) {
    if (g.over || g.settled) return;
    const cfg = g.cfg, fish = g.fish, pellets = g.pellets;
    g.time += DT;

    for (let i = pellets.length - 1; i >= 0; i--) {
      const p = pellets[i];
      p.age += DT;
      if (p.age > cfg.pelletLife) { pellets.splice(i, 1); g.events.push({ type: 'sink', x: p.x, y: p.y }); }
    }

    // The ripple of each pellet spreads and calls the first fish it touches.
    for (const p of pellets) {
      if (cfg.lureCount && p.called >= cfg.lureCount) continue;
      p.reach = Math.min(cfg.lureR, p.age * cfg.rippleSpeed);
      for (;;) {
        let next = null, best = Infinity;
        for (const f of fish) {
          if (f.target) continue;
          const dx = p.x - f.x, dy = p.y - f.y, d = Math.sqrt(dx * dx + dy * dy) - f.r;
          if (d <= p.reach && d < best) { best = d; next = f; }
        }
        if (!next) break;
        next.target = p.id;
        p.called++;
        g.events.push({ type: 'notice', id: next.id });
        if (cfg.lureCount && p.called >= cfg.lureCount) { p.reach = Math.max(0, best); break; }
      }
    }

    // Personal space: resting fish drift apart, so fish only touch when they are called together.
    for (let i = 0; i < fish.length; i++) {
      const a = fish[i];
      if (a.target || a.mate) continue;
      for (let j = i + 1; j < fish.length; j++) {
        const b = fish[j];
        if (b.target || b.mate) continue;
        const dx = b.x - a.x, dy = b.y - a.y, rr = (a.r + b.r) * cfg.space;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 0.001, nx = dx / d, ny = dy / d;
        const push = cfg.spaceK * (rr - d) * DT;
        const ma = a.r * a.r, mb = b.r * b.r, sum = ma + mb;
        a.vx -= nx * push * (mb / sum); a.vy -= ny * push * (mb / sum);
        b.vx += nx * push * (ma / sum); b.vy += ny * push * (ma / sum);
      }
    }
    for (const f of fish) {
      const pen = sd(cfg, f.x, f.y) + f.r + cfg.shallow;
      if (pen <= 0) continue;
      normal(cfg, f.x, f.y, _n);
      f.vx -= _n[0] * cfg.wallK * pen * DT; f.vy -= _n[1] * cfg.wallK * pen * DT;
    }

    // Steering
    for (const f of fish) {
      if (f.born > 0) f.born -= DT;
      if (f.entering > 0) f.entering -= DT;
      let tp = null;
      if (f.target) { for (const p of pellets) if (p.id === f.target) { tp = p; break; } if (!tp) f.target = 0; }
      if (f.mate) {
        f.mateT -= DT;
        let m = null;
        if (f.mateT > 0) for (const o of fish) if (o.id === f.mate) { m = o; break; }
        if (m) tp = m; else f.mate = 0;
      }
      if (tp) {
        const dx = tp.x - f.x, dy = tp.y - f.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
        const v = speed(cfg, f.tier);
        let ax = (dx / d) * v - f.vx, ay = (dy / d) * v - f.vy;
        const al = Math.sqrt(ax * ax + ay * ay), max = cfg.accel * DT;
        if (al > max) { ax *= max / al; ay *= max / al; }
        f.vx += ax; f.vy += ay;
      } else {
        const k = Math.exp(-cfg.drag * DT);
        f.vx *= k; f.vy *= k;
      }
      f.x += f.vx * DT; f.y += f.vy * DT;
    }

    // The first fish to reach a pellet eats it; the others give up and glide.
    for (let i = pellets.length - 1; i >= 0; i--) {
      const p = pellets[i];
      if (p.age < cfg.minLure) continue;
      let eater = null, best = Infinity;
      for (const f of fish) {
        const dx = p.x - f.x, dy = p.y - f.y, d = Math.sqrt(dx * dx + dy * dy) - f.r;
        if (d <= 0.6 && d < best) { best = d; eater = f; }
      }
      if (eater) {
        pellets.splice(i, 1);
        for (const f of fish) if (f.target === p.id) f.target = 0;
        g.events.push({ type: 'eat', id: eater.id, x: p.x, y: p.y });
      }
    }

    // Bodies push each other apart (heavier fish move less), then the bank pushes back.
    for (let it = 0; it < 3; it++) {
      for (let i = 0; i < fish.length; i++) {
        const a = fish[i];
        for (let j = i + 1; j < fish.length; j++) {
          const b = fish[j];
          const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r;
          const d2 = dx * dx + dy * dy;
          if (d2 >= rr * rr) continue;
          const d = Math.sqrt(d2) || 0.001, nx = dx / d, ny = dy / d, over = rr - d;
          const ma = a.r * a.r, mb = b.r * b.r, sum = ma + mb;
          a.x -= nx * over * (mb / sum); a.y -= ny * over * (mb / sum);
          b.x += nx * over * (ma / sum); b.y += ny * over * (ma / sum);
          if (it === 0) {
            const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
            if (vn < 0) {
              const j2 = (-vn * ma * mb) / sum;
              a.vx -= (j2 / ma) * nx; a.vy -= (j2 / ma) * ny;
              b.vx += (j2 / mb) * nx; b.vy += (j2 / mb) * ny;
            }
          }
        }
      }
      for (const f of fish) {
        const d = sd(cfg, f.x, f.y) + f.r;
        if (d <= 0) continue;                       // the bank does not give
        normal(cfg, f.x, f.y, _n);
        f.x -= _n[0] * d; f.y -= _n[1] * d;
        const vn = f.vx * _n[0] + f.vy * _n[1];
        if (vn > 0) { f.vx -= vn * _n[0]; f.vy -= vn * _n[1]; }
      }
    }

    // Same kinds that touch fuse into the next kind.
    for (let i = 0; i < fish.length; i++) {
      const a = fish[i];
      if (a.born > 0) continue;
      for (let j = i + 1; j < fish.length; j++) {
        const b = fish[j];
        if (b.tier !== a.tier || b.born > 0) continue;
        const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r + 0.25;
        if (dx * dx + dy * dy > rr * rr) continue;
        fish.splice(j, 1); fish.splice(i, 1);
        g.chain++; g.merges++;
        if (g.chain > g.bestChain) g.bestChain = g.chain;
        if (g.firstMergeTurn < 0) g.firstMergeTurn = g.turn;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        if (a.tier >= cfg.tiers) {
          g.dragons++;
          g.score += cfg.dragonBonus * g.chain;
          g.events.push({ type: 'dragon', x: mx, y: my, chain: g.chain });
        } else {
          const n = addFish(g, a.tier + 1, mx, my, (a.vx + b.vx) / 2, (a.vy + b.vy) / 2);
          n.target = a.target || b.target;
          n.born = cfg.mergeDelay;
          n.beach = Math.min(a.beach, b.beach);
          let mate = null, gap = cfg.chainGap;
          for (const o of fish) {
            if (o === n || o.tier !== n.tier) continue;
            const d = Math.sqrt((o.x - mx) * (o.x - mx) + (o.y - my) * (o.y - my)) - o.r - n.r;
            if (d <= gap) { gap = d; mate = o; }
          }
          if (mate) {
            n.mate = mate.id; mate.mate = n.id; n.mateT = mate.mateT = cfg.chainTime;
            g.events.push({ type: 'chaincall', id: n.id, mate: mate.id });
          }
          g.score += tri(n.tier) * g.chain;
          g.events.push({ type: 'merge', id: n.id, from: [a.id, b.id], x: mx, y: my, tier: n.tier, chain: g.chain });
        }
        i--;
        break;
      }
    }

    // Loss: a fish squeezed onto the shallows for too long, counted only while the water moves.
    let moving = pellets.length > 0;
    for (const f of fish) {
      if (f.entering > 0 || f.born > 0 || f.mate) { moving = true; }
      if (f.vx * f.vx + f.vy * f.vy > cfg.stillSpeed * cfg.stillSpeed) moving = true;
      if (f.entering > 0) continue;
      const pen = sd(cfg, f.x, f.y) + f.r + cfg.shallow;
      if (pen > cfg.beachFrac * cfg.shallow) {
        if (f.beach === 0) g.events.push({ type: 'beach', id: f.id });
        f.beach += DT;
        if (f.beach >= cfg.beachLimit) {
          g.over = true;
          g.events.push({ type: 'over', id: f.id });
          return;
        }
      } else if (f.beach > 0) {
        f.beach = Math.max(0, f.beach - 2 * DT);
      }
    }
    if (!moving) { g.settled = true; g.events.push({ type: 'settle' }); }
  }

  // Run the water until it is still (or the game ends). Returns steps taken.
  function settle(g, maxSeconds) {
    const max = Math.round((maxSeconds || 8) / DT);
    let n = 0;
    while (!g.settled && !g.over && n < max) { step(g); n++; }
    return n;
  }

  const Koi = { DT, DEFAULTS, create, clone, tap, step, settle, crowd, radius, speed, sd, normal, clampToPond, tri };
  if (typeof module !== 'undefined' && module.exports) module.exports = Koi;
  else root.Koi = Koi;
})(typeof window !== 'undefined' ? window : globalThis);
