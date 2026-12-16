// Glowguard: the rules of a tower-defence game, with no rendering and no DOM, so the game, the
// gallery preview and the Node tests all run the same simulation. Fixed time step.
//
// A map is a W x H grid of cells. Enemies walk a path of waypoints (cell centres) from a gate to
// the core; towers stand on free cells. Positions are in cell units, cell centres on integers.

export const W = 16, H = 10;
export const STEP = 1 / 60;
export const BUILD_TIME = 14;        // seconds between waves (call the next one early for gold)

// ------------------------------------------------------------------ enemies
// hp at wave 1; speed in cells/s; armor is taken off every hit (down to a quarter of it).
export const ENEMIES = {
  crawler: { name: 'Crawler', hp: 34, speed: 1.55, armor: 0, bounty: 4, lives: 1, size: 0.3 },
  runner: { name: 'Dart', hp: 20, speed: 2.7, armor: 0, bounty: 3, lives: 1, size: 0.24 },
  swarm: { name: 'Mote', hp: 11, speed: 2.1, armor: 0, bounty: 1, lives: 1, size: 0.17 },
  brute: { name: 'Brute', hp: 150, speed: 0.95, armor: 3, bounty: 11, lives: 2, size: 0.4 },
  warden: { name: 'Warden', hp: 80, speed: 1.35, armor: 7, bounty: 8, lives: 1, size: 0.33 },
  wisp: { name: 'Wisp', hp: 42, speed: 1.85, armor: 0, bounty: 6, lives: 1, size: 0.27, flying: true },
  titan: { name: 'Titan', hp: 1300, speed: 0.62, armor: 6, bounty: 110, lives: 5, size: 0.62 },
};

// ------------------------------------------------------------------ towers
// Each tower has three levels; `cost` is what that level costs (build, then each upgrade).
export const TOWERS = {
  pulse: {
    name: 'Pulse', blurb: 'Fast bolts at one target. Hits flyers.', air: true, ground: true,
    levels: [
      { cost: 60, dmg: 10, rate: 2.2, range: 2.6 },
      { cost: 70, dmg: 17, rate: 2.6, range: 2.8 },
      { cost: 120, dmg: 28, rate: 3.1, range: 3.0 },
    ],
  },
  arc: {
    name: 'Arc', blurb: 'Lightning that jumps between enemies.', air: true, ground: true,
    levels: [
      { cost: 110, dmg: 15, rate: 1.0, range: 2.3, chain: 3 },
      { cost: 120, dmg: 23, rate: 1.1, range: 2.4, chain: 4 },
      { cost: 180, dmg: 36, rate: 1.2, range: 2.6, chain: 6 },
    ],
  },
  frost: {
    name: 'Frost', blurb: 'Chills everything near it, slowing it down.', air: true, ground: true,
    levels: [
      { cost: 80, dmg: 3, rate: 1.4, range: 2.0, slow: 0.35 },
      { cost: 80, dmg: 5, rate: 1.5, range: 2.3, slow: 0.45 },
      { cost: 130, dmg: 9, rate: 1.6, range: 2.6, slow: 0.55 },
    ],
  },
  mortar: {
    name: 'Mortar', blurb: 'Slow shells that blast a whole group. Ground only.', air: false, ground: true,
    levels: [
      { cost: 130, dmg: 30, rate: 0.6, range: 3.6, splash: 1.0 },
      { cost: 140, dmg: 52, rate: 0.62, range: 3.8, splash: 1.2 },
      { cost: 220, dmg: 88, rate: 0.7, range: 4.0, splash: 1.4 },
    ],
  },
  lance: {
    name: 'Lance', blurb: 'A long-range beam that cuts through armour.', air: true, ground: true, pierce: true,
    levels: [
      { cost: 160, dmg: 72, rate: 0.5, range: 5.0 },
      { cost: 170, dmg: 125, rate: 0.55, range: 5.4 },
      { cost: 260, dmg: 215, rate: 0.6, range: 5.8 },
    ],
  },
};
export const TOWER_IDS = Object.keys(TOWERS);
export const TARGETING = ['first', 'last', 'strong', 'close'];
export const SELL_BACK = 0.7;
const BOLT_SPEED = 13, SHELL_TIME = 0.85;

// ------------------------------------------------------------------ maps
// rows: '.' free, '#' rock (blocked). Paths: waypoints [x, y] from gate to core, straight runs only.
export const MAPS = [
  {
    id: 'valley', name: 'Glow Valley', waves: 15, gold: 240, hp: 1.0,
    paths: [[[0, 2], [3, 2], [3, 7], [7, 7], [7, 2], [11, 2], [11, 7], [15, 7]]],
    rocks: [[1, 5], [5, 0], [9, 4], [13, 3], [14, 9], [0, 9], [9, 9], [15, 0]],
  },
  {
    id: 'rivers', name: 'Twin Rivers', waves: 20, gold: 260, hp: 1.05,
    paths: [[[0, 1], [5, 1], [5, 5], [2, 5], [2, 8], [9, 8], [9, 3], [13, 3], [13, 8], [15, 8]]],
    rocks: [[0, 4], [7, 0], [11, 6], [15, 2], [4, 9], [11, 0], [7, 5]],
  },
  {
    id: 'spiral', name: 'Spiral Core', waves: 20, gold: 280, hp: 1.12,
    paths: [[[0, 1], [14, 1], [14, 8], [1, 8], [1, 3], [12, 3], [12, 6], [4, 6]]],
    rocks: [[15, 5], [0, 6], [7, 9], [7, 0], [3, 5], [10, 5]],
  },
  {
    id: 'crossfire', name: 'Crossfire', waves: 25, gold: 340, hp: 0.88,
    paths: [
      [[0, 1], [4, 1], [4, 5], [15, 5]],
      [[0, 9], [8, 9], [8, 5], [15, 5]],
    ],
    rocks: [[1, 4], [12, 1], [12, 8], [15, 0], [15, 9], [6, 3], [10, 7]],
  },
];

/** Cells along a waypoint list, in order (including both ends). */
export function pathCells(points) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i], [x1, y1] = points[i + 1];
    const n = Math.abs(x1 - x0) + Math.abs(y1 - y0);
    const dx = Math.sign(x1 - x0), dy = Math.sign(y1 - y0);
    for (let k = i === 0 ? 0 : 1; k <= n; k++) out.push([x0 + dx * k, y0 + dy * k]);
  }
  return out;
}

// ------------------------------------------------------------------ waves
// Each wave is a list of groups: {type, n, gap (s between spawns), at (s after wave start), path}.
export function makeWaves(map) {
  const out = [];
  const paths = map.paths.length;
  for (let w = 1; w <= map.waves; w++) {
    const g = [];
    const add = (type, n, gap, at = 0, path = -1) => g.push({ type, n, gap, at, path });
    const boss = w % 10 === 0 || w === map.waves;
    const k = 1 + (w - 1) * 0.12;
    if (w === 1) add('crawler', 8, 1.1);
    else if (w === 2) add('crawler', 11, 0.95);
    else if (w === 3) { add('crawler', 7, 1); add('runner', 6, 0.7, 4); }
    else if (w === 4) add('swarm', 18, 0.35);
    else if (w === 5) { add('crawler', 8, 0.9); add('brute', 2, 3, 3); }
    else if (w === 6) { add('wisp', 7, 1); add('crawler', 8, 0.8, 2); }
    else if (w === 7) { add('runner', 14, 0.5); add('warden', 3, 2, 3); }
    else if (w === 8) { add('swarm', 26, 0.28); add('brute', 3, 2.5, 2); }
    else if (w === 9) { add('warden', 6, 1.4); add('wisp', 8, 0.8, 2); }
    else if (boss) {
      // A pair of Titans only on the last wave: Crossfire's wave 20 sent a pair five waves before
      // its own pair at the end, and no strategy, the auto-player included, survived both.
      add('titan', w >= 20 && w === map.waves ? 2 : 1, 6, 2);
      add('crawler', Math.round(8 * k), 0.7);
      add('runner', Math.round(6 * k), 0.6, 6);
      if (w >= 20) add('warden', Math.round(4 * k), 1.5, 4);
    } else {
      // later waves rotate through mixes and grow
      const mix = w % 5;
      const n = (base) => Math.round(base * (0.8 + w * 0.06));
      if (mix === 1) { add('crawler', n(10), 0.6); add('brute', n(2), 2.2, 3); add('wisp', n(4), 0.9, 5); }
      else if (mix === 2) { add('runner', n(14), 0.38); add('warden', n(3), 1.5, 2); }
      else if (mix === 3) { add('swarm', n(26), 0.22); add('brute', n(3), 2, 2); }
      else if (mix === 4) { add('wisp', n(10), 0.6); add('warden', n(4), 1.3, 2); add('crawler', n(8), 0.6, 4); }
      else { add('brute', n(5), 1.6); add('runner', n(10), 0.45, 2); add('swarm', n(14), 0.25, 5); }
    }
    // spread groups over the gates on maps with two
    if (paths > 1) g.forEach((grp, i) => { grp.path = i % paths; });
    out.push({ groups: g, boss });
  }
  return out;
}

/** Hit points multiplier for a wave. */
export const hpScale = (w, map) => map.hp * (1 + 0.15 * (w - 1) + 0.0075 * (w - 1) ** 2);

// Online co-op (2 players): each has their own gold, starting with SHARE of the map's gold and
// getting SHARE of every bounty and wave income; enemies are tougher to make up for the extra gold.
export const COOP = { share: 0.6, hp: 1.2 };
const sq = (dx, dy) => dx * dx + dy * dy;
// Same answer on every device: sqrt is exactly rounded in every engine (Math.hypot is not).
const dist = (dx, dy) => Math.sqrt(dx * dx + dy * dy);

// ------------------------------------------------------------------ the game
export class Game {
  /** opts: {map (index), lives, gold, players (1, or 2 for online co-op)} */
  constructor(opts = {}) {
    this.mapIndex = opts.map ?? 0;
    this.map = MAPS[this.mapIndex];
    this.waves = makeWaves(this.map);
    this.lives = opts.lives ?? 20;
    this.maxLives = this.lives;
    this.players = opts.players === 2 ? 2 : 1;
    const gold = opts.gold ?? this.map.gold;
    this.purse = this.players === 1 ? [gold] : [0, 1].map(() => Math.round(gold * COOP.share));
    this.heir = this.purse.map((_, p) => p);   // who receives each player's share (changes when one leaves)
    this.hpMul = this.players === 1 ? 1 : COOP.hp;
    this.wave = 0;                 // waves started
    this.timer = Infinity;         // seconds until the next wave (Infinity: waiting for the player)
    this.time = 0;
    this.enemies = [];
    this.towers = [];
    this.shots = [];               // bolts and shells in flight
    this.spawning = [];            // groups still releasing enemies
    this.events = [];
    this.over = false;
    this.won = false;
    this.seq = 0;
    this.stats = { kills: 0, leaked: 0, built: 0, earned: 0, spent: 0, early: 0 };
    // grid: 0 free, 1 path, 2 rock, 3 tower
    this.grid = new Uint8Array(W * H);
    this.routes = this.map.paths.map((pts) => route(pts));
    for (const pts of this.map.paths) for (const [x, y] of pathCells(pts)) this.grid[y * W + x] = 1;
    for (const [x, y] of this.map.rocks) if (this.grid[y * W + x] === 0) this.grid[y * W + x] = 2;
    this.gates = this.map.paths.map((p) => p[0]);
    this.core = this.map.paths[0][this.map.paths[0].length - 1];
  }

  // Solo games (and older code) use .gold: player 0's purse.
  get gold() { return this.purse[0]; }
  set gold(v) { this.purse[0] = v; }
  goldOf(p = 0) { return this.purse[p] ?? 0; }
  /** Income and bounties: all to the one player solo, SHARE to each in co-op. */
  earn(n) {
    if (this.players === 1) { this.purse[0] += n; return n; }
    const each = Math.round(n * COOP.share);
    for (let p = 0; p < this.players; p++) this.purse[this.heir[p]] += each;
    return each * this.players;
  }
  owns(p, t) { return this.players === 1 || t.owner === p; }

  canBuild(x, y) { return x >= 0 && y >= 0 && x < W && y < H && this.grid[y * W + x] === 0; }
  towerAt(x, y) { return this.towers.find((t) => t.x === x && t.y === y) || null; }
  cost(kind, level = 0) { return TOWERS[kind].levels[level].cost; }
  stat(t) { return TOWERS[t.kind].levels[t.level]; }
  spent(t) { let s = 0; for (let i = 0; i <= t.level; i++) s += TOWERS[t.kind].levels[i].cost; return s; }
  sellValue(t) { return Math.floor(this.spent(t) * SELL_BACK); }

  // ---------------------------------------------------------------- player actions
  build(kind, x, y, p = 0) {
    if (this.over || !TOWERS[kind] || !this.canBuild(x, y) || !(p >= 0 && p < this.players)) return null;
    const c = this.cost(kind);
    if (this.purse[p] < c) return null;
    this.purse[p] -= c;
    this.stats.spent += c;
    const t = { id: ++this.seq, kind, x, y, level: 0, owner: p, cool: 0.2, aim: 0, target: TOWERS[kind].pierce ? 'strong' : 'first', kills: 0, dealt: 0 };
    this.towers.push(t);
    this.grid[y * W + x] = 3;
    this.stats.built++;
    this.events.push({ type: 'build', tower: t });
    return t;
  }

  upgrade(t, p = 0) {
    if (this.over || !t || t.level >= 2 || !this.owns(p, t)) return false;
    const c = this.cost(t.kind, t.level + 1);
    if (this.purse[p] < c) return false;
    this.purse[p] -= c;
    this.stats.spent += c;
    t.level++;
    this.events.push({ type: 'upgrade', tower: t });
    return true;
  }

  sell(t, p = 0) {
    if (this.over || !t || !this.towers.includes(t) || !this.owns(p, t)) return 0;
    const v = this.sellValue(t);
    this.purse[p] += v;
    this.towers.splice(this.towers.indexOf(t), 1);
    this.grid[t.y * W + t.x] = 0;
    this.events.push({ type: 'sell', tower: t, value: v });
    return v;
  }

  setTarget(t, mode) { if (t && TARGETING.includes(mode)) t.target = mode; }

  /** Co-op: a player who left hands their gold and towers to the one who stays. */
  adopt(from, to) {
    if (this.players === 1 || from === to || !(from >= 0 && from < this.players) || !(to >= 0 && to < this.players)) return;
    this.purse[to] += this.purse[from];
    this.purse[from] = 0;
    for (let p = 0; p < this.players; p++) if (this.heir[p] === from) this.heir[p] = to;   // later income too
    for (const t of this.towers) if (t.owner === from) t.owner = to;
    this.events.push({ type: 'adopt', from, to });
  }

  towerById(id) { return this.towers.find((t) => t.id === id) || null; }

  /** A number that changes with everything that matters to the outcome (online: both screens compare it). */
  hash() {
    let h = 2166136261;
    const mix = (v) => { h = Math.imul(h ^ (v | 0), 16777619); };
    mix(this.lives); mix(this.wave); mix(this.seq); mix(Math.round(this.time * 60));
    for (const g of this.purse) mix(g);
    for (const t of this.towers) { mix(t.id); mix(t.x); mix(t.y); mix(t.level); mix(t.owner || 0); mix(TARGETING.indexOf(t.target)); }
    for (const e of this.enemies) { mix(e.id); mix(Math.round(e.hp * 100)); mix(Math.round(e.d * 1000)); }
    return h >>> 0;
  }

  /** Send the next wave now. Gold for every second it comes early. */
  callWave(p = 0) {
    if (this.over || this.wave >= this.waves.length) return 0;
    let bonus = 0;
    if (this.wave > 0 && Number.isFinite(this.timer)) {
      bonus = Math.floor(this.timer * 1.5);
      this.purse[p] += bonus;
      this.stats.earned += bonus;
      this.stats.early += bonus;
    }
    this.startWave();
    return bonus;
  }

  startWave() {
    const def = this.waves[this.wave];
    if (this.wave > 0) {
      // income for holding the line: a little more every wave
      const pay = 20 + this.wave * 3;
      const got = this.earn(pay);
      this.stats.earned += got;
      this.events.push({ type: 'income', gold: this.players === 1 ? pay : got / this.players });
    }
    this.wave++;
    for (const g of def.groups) this.spawning.push({ ...g, left: g.n, t: g.at, w: this.wave, k: 0 });
    this.timer = this.wave < this.waves.length ? BUILD_TIME + Math.min(10, def.groups.reduce((m, g) => Math.max(m, g.at + g.n * g.gap), 0)) : Infinity;
    this.events.push({ type: 'wave', wave: this.wave, boss: def.boss });
  }

  // ---------------------------------------------------------------- step
  step() {
    this.events.length = 0;
    if (this.over) return this.events;
    const dt = STEP;
    this.time += dt;
    if (this.wave > 0 && this.wave < this.waves.length) {
      this.timer -= dt;
      if (this.timer <= 0) this.startWave();
    }
    this.spawn(dt);
    this.moveEnemies(dt);
    this.fireTowers(dt);
    this.moveShots(dt);
    this.cleanup();
    this.checkEnd();
    return this.events;
  }

  spawn(dt) {
    for (const s of this.spawning) {
      s.t -= dt;
      while (s.left > 0 && s.t <= 0) {
        const def = ENEMIES[s.type];
        const path = s.path >= 0 ? s.path : (this.seq % this.routes.length);
        const hp = Math.round(def.hp * hpScale(s.w, this.map) * this.hpMul);
        const e = {
          id: ++this.seq, type: s.type, hp, maxHp: hp, d: 0, path, x: 0, y: 0, slow: 0, slowT: 0, alive: true,
          speed: def.speed * (0.96 + ((this.seq * 7919) % 9) / 100), flying: !!def.flying, armor: def.armor,
          bounty: Math.round(def.bounty * (1 + (s.w - 1) * 0.02)), lives: def.lives, hitT: 0,
          off: ((this.seq * 2654435761) % 1000) / 1000 - 0.5,   // a small sideways offset, so crowds spread
        };
        place(e, this.routes[path]);
        this.enemies.push(e);
        this.events.push({ type: 'spawn', enemy: e });
        s.left--;
        s.k++;
        s.t += s.gap;
      }
    }
    this.spawning = this.spawning.filter((s) => s.left > 0);
  }

  moveEnemies(dt) {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.slowT > 0) { e.slowT -= dt; if (e.slowT <= 0) e.slow = 0; }
      if (e.hitT > 0) e.hitT -= dt;
      const r = this.routes[e.path];
      e.d += e.speed * (1 - e.slow) * dt;
      if (e.d >= r.length) {
        e.alive = false;
        this.lives = Math.max(0, this.lives - e.lives);
        this.stats.leaked++;
        this.events.push({ type: 'leak', enemy: e, lives: e.lives });
        continue;
      }
      place(e, r);
    }
  }

  /** Where enemy e will be in t seconds (for leading mortar shells). */
  predict(e, t) {
    const r = this.routes[e.path];
    const ghost = { d: Math.min(r.length - 0.01, e.d + e.speed * (1 - e.slow) * t), off: e.off };
    place(ghost, r);
    return [ghost.x, ghost.y];
  }

  inRange(t, e, range) { return sq(e.x - t.x, e.y - t.y) <= range * range; }

  pick(t, s) {
    const def = TOWERS[t.kind];
    let best = null, score = -Infinity;
    for (const e of this.enemies) {
      if (!e.alive || (e.flying ? !def.air : !def.ground) || !this.inRange(t, e, s.range)) continue;
      const left = this.routes[e.path].length - e.d;
      const v = t.target === 'first' ? -left : t.target === 'last' ? left : t.target === 'strong' ? e.hp * 1000 - left : -sq(e.x - t.x, e.y - t.y);
      if (v > score) { score = v; best = e; }
    }
    return best;
  }

  fireTowers(dt) {
    for (const t of this.towers) {
      const s = this.stat(t);
      t.cool -= dt;
      if (t.kind === 'frost') {
        if (t.cool > 0) continue;
        const hit = this.enemies.filter((e) => e.alive && this.inRange(t, e, s.range));
        if (!hit.length) continue;
        t.cool = 1 / s.rate;
        for (const e of hit) {
          e.slow = Math.max(e.slow, s.slow);
          e.slowT = 1.3;
          this.damage(e, s.dmg, t);
        }
        this.events.push({ type: 'frost', tower: t, range: s.range });
        continue;
      }
      const target = this.pick(t, s);
      if (target) t.aim = Math.atan2(target.y - t.y, target.x - t.x);
      if (t.cool > 0 || !target) continue;
      t.cool = 1 / s.rate;
      if (t.kind === 'pulse') {
        this.shots.push({ kind: 'bolt', x: t.x, y: t.y, target, dmg: s.dmg, tower: t, id: ++this.seq });
        this.events.push({ type: 'fire', tower: t });
      } else if (t.kind === 'mortar') {
        const [tx, ty] = this.predict(target, SHELL_TIME);
        this.shots.push({ kind: 'shell', x0: t.x, y0: t.y, x: t.x, y: t.y, tx, ty, t: 0, dmg: s.dmg, splash: s.splash, tower: t, id: ++this.seq });
        this.events.push({ type: 'fire', tower: t });
      } else if (t.kind === 'lance') {
        this.damage(target, s.dmg, t, true);
        this.events.push({ type: 'beam', tower: t, x: target.x, y: target.y });
      } else if (t.kind === 'arc') {
        const chain = [target];
        let cur = target, dmg = s.dmg;
        this.damage(cur, dmg, t);
        for (let i = 1; i < s.chain; i++) {
          let next = null, nd = 1.6 * 1.6;
          for (const e of this.enemies) {
            if (!e.alive || chain.includes(e)) continue;
            const d = sq(e.x - cur.x, e.y - cur.y);
            if (d < nd) { nd = d; next = e; }
          }
          if (!next) break;
          chain.push(next);
          dmg *= 0.85;
          this.damage(next, dmg, t);
          cur = next;
        }
        this.events.push({ type: 'arc', tower: t, points: chain.map((e) => [e.x, e.y]) });
      }
    }
  }

  moveShots(dt) {
    for (const b of this.shots) {
      if (b.kind === 'bolt') {
        const e = b.target;
        const dx = e.x - b.x, dy = e.y - b.y, d = dist(dx, dy);
        const step = BOLT_SPEED * dt;
        if (d <= step || !e.alive) {
          if (e.alive) this.damage(e, b.dmg, b.tower);
          b.done = true;
          this.events.push({ type: 'hit', x: e.x, y: e.y, shot: b });
        } else { b.x += (dx / d) * step; b.y += (dy / d) * step; }
      } else {
        b.t += dt / SHELL_TIME;
        const k = Math.min(1, b.t);
        b.x = b.x0 + (b.tx - b.x0) * k;
        b.y = b.y0 + (b.ty - b.y0) * k;
        b.h = Math.sin(k * Math.PI) * 2.2;
        if (b.t >= 1) {
          b.done = true;
          for (const e of this.enemies) {
            if (!e.alive || e.flying) continue;
            const d = dist(e.x - b.tx, e.y - b.ty);
            if (d <= b.splash) this.damage(e, b.dmg * (d < b.splash * 0.5 ? 1 : 0.6), b.tower);
          }
          this.events.push({ type: 'blast', x: b.tx, y: b.ty, r: b.splash, shot: b });
        }
      }
    }
    this.shots = this.shots.filter((b) => !b.done);
  }

  damage(e, dmg, tower, pierce = false) {
    if (!e.alive) return;
    const real = pierce ? dmg : Math.max(dmg * 0.25, dmg - e.armor);
    e.hp -= real;
    e.hitT = 0.12;
    if (tower) tower.dealt += Math.min(real, e.hp + real);
    if (e.hp <= 0) {
      e.alive = false;
      this.stats.earned += this.earn(e.bounty);
      this.stats.kills++;
      if (tower) tower.kills++;
      this.events.push({ type: 'kill', enemy: e });
    }
  }

  cleanup() { if (this.enemies.some((e) => !e.alive)) this.enemies = this.enemies.filter((e) => e.alive); }

  checkEnd() {
    if (this.lives <= 0) {
      this.over = true; this.won = false;
      this.events.push({ type: 'lose' });
    } else if (this.wave >= this.waves.length && !this.spawning.length && !this.enemies.length) {
      this.over = true; this.won = true;
      this.events.push({ type: 'win', stars: this.stars() });
    }
  }

  stars() { return this.lives >= this.maxLives * 0.9 ? 3 : this.lives >= this.maxLives * 0.5 ? 2 : 1; }
}

// ------------------------------------------------------------------ paths
function route(points) {
  const segs = [];
  let length = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i], [x1, y1] = points[i + 1];
    const len = dist(x1 - x0, y1 - y0);
    segs.push({ x0, y0, dx: (x1 - x0) / len, dy: (y1 - y0) / len, len, start: length });
    length += len;
  }
  return { segs, length };
}

/** Set e.x, e.y from its distance along the route (with its sideways offset). */
function place(e, r) {
  let s = r.segs[r.segs.length - 1];
  for (const g of r.segs) if (e.d < g.start + g.len) { s = g; break; }
  const u = e.d - s.start;
  const o = (e.off || 0) * 0.32;
  e.x = s.x0 + s.dx * u - s.dy * o;
  e.y = s.y0 + s.dy * u + s.dx * o;
  e.dir = Math.atan2(s.dy, s.dx);
}
