// Fuse: the rules of a round, with no rendering and no DOM, so the game, the gallery preview and
// the Node tests all run the same simulation. Fixed time step; seeded randomness.
//
// The board is W x H cells including the outer wall. Cell centres sit on integer coordinates;
// players move continuously but are kept on the grid lines (with corner assist), like a maze game.

export const W = 15, H = 13;
export const EMPTY = 0, WALL = 1, CRATE = 2;
export const STEP = 1 / 60;
export const FUSE = 2.4;            // seconds from placing to exploding
export const FLAME = 0.55;          // how long a blast burns
export const KICK_SPEED = 9;        // cells per second
export const SUDDEN_AT = 60;        // seconds into a round when the walls start closing in
export const SUDDEN_EVERY = 0.22;   // seconds between falling blocks
export const ITEMS = ['bomb', 'fire', 'speed', 'kick', 'shield'];
const ITEM_WEIGHTS = { bomb: 30, fire: 30, speed: 18, kick: 10, shield: 8 };
const ITEM_CHANCE = 0.38;
const MAX = { bombs: 8, range: 8, speed: 4 };

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Arena layouts: the 13 x 11 inside of the board. '#' wall, '.' may hold a crate, ' ' always open
// (the corners where players start, so nobody is boxed in).
export const ARENAS = [
  {
    id: 'plaza', name: 'Neon Plaza', density: 0.62, rows: [
      '  .........  ',
      ' #.#.#.#.#.# ',
      '.............',
      '.#.#.#.#.#.#.',
      '.............',
      '.#.#.#.#.#.#.',
      '.............',
      '.#.#.#.#.#.#.',
      '.............',
      ' #.#.#.#.#.# ',
      '  .........  ',
    ],
  },
  {
    id: 'gardens', name: 'Glow Gardens', density: 0.6, rows: [
      '  .........  ',
      ' ##.#...#.## ',
      '.............',
      '.#..##.##..#.',
      '...#.....#...',
      '.#.#..#..#.#.',
      '...#.....#...',
      '.#..##.##..#.',
      '.............',
      ' ##.#...#.## ',
      '  .........  ',
    ],
  },
  {
    id: 'foundry', name: 'Spark Foundry', density: 0.58, rows: [
      '  .........  ',
      ' #.##.#.##.# ',
      '..#.......#..',
      '.##.#.#.#.##.',
      '......#......',
      '.#.##...##.#.',
      '......#......',
      '.##.#.#.#.##.',
      '..#.......#..',
      ' #.##.#.##.# ',
      '  .........  ',
    ],
  },
  {
    id: 'orbit', name: 'Orbit Deck', density: 0.6, rows: [
      '  .........  ',
      ' #.#.#.#.#.# ',
      '...##...##...',
      '.#.#.....#.#.',
      '..#..#.#..#..',
      '.#..#...#..#.',
      '..#..#.#..#..',
      '.#.#.....#.#.',
      '...##...##...',
      ' #.#.#.#.#.# ',
      '  .........  ',
    ],
  },
];

export const SPAWNS = [[1, 1], [W - 2, H - 2], [W - 2, 1], [1, H - 2]];
export const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// Order in which sudden-death blocks fall: a spiral from the outer ring inwards.
function spiral() {
  const out = [];
  let x0 = 1, y0 = 1, x1 = W - 2, y1 = H - 2;
  while (x0 <= x1 && y0 <= y1) {
    for (let x = x0; x <= x1; x++) out.push([x, y0]);
    for (let y = y0 + 1; y <= y1; y++) out.push([x1, y]);
    if (y1 > y0) for (let x = x1 - 1; x >= x0; x--) out.push([x, y1]);
    if (x1 > x0) for (let y = y1 - 1; y > y0; y--) out.push([x0, y]);
    x0++; y0++; x1--; y1--;
  }
  return out;
}
export const SPIRAL = spiral();

export class Round {
  /**
   * players: [{id, name, ...}] (2-4). opts: {seed, arena (index), suddenAt}
   * Each step takes inputs[i] = {dx, dy, bomb} for every player.
   */
  constructor(players, opts = {}) {
    this.seed = opts.seed ?? 1;
    this.rand = rng(this.seed);
    this.arena = ARENAS[(opts.arena ?? 0) % ARENAS.length];
    this.suddenAt = opts.suddenAt ?? SUDDEN_AT;
    this.grid = new Uint8Array(W * H);
    this.items = new Array(W * H).fill(null);        // power-ups lying on the floor
    this.itemSafe = new Float32Array(W * H);          // an item can't be burnt by the blast that revealed it
    this.flames = new Float32Array(W * H);            // time left burning per cell
    this.flameOwner = new Int8Array(W * H).fill(-1);
    this.bombs = [];
    this.time = 0;
    this.events = [];
    this.over = false;
    this.winner = null;                                // player index, or -1 for a draw
    this.endT = 0;
    this.suddenN = 0;
    this.suddenT = 0;
    this.build();
    this.players = players.map((p, i) => ({
      ...p, index: i, x: SPAWNS[i][0], y: SPAWNS[i][1], alive: true, bombs: 1, range: 2, speed: 0,
      kick: false, shield: 0, invuln: 0, face: [0, 1], moving: false, kills: 0, deathT: 0, killedBy: -1,
      prevBomb: false,
    }));
  }

  build() {
    const rows = this.arena.rows;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
        if (edge) { this.grid[y * W + x] = WALL; continue; }
        const c = rows[y - 1][x - 1];
        this.grid[y * W + x] = c === '#' ? WALL : c === '.' && this.rand() < this.arena.density ? CRATE : EMPTY;
      }
    }
  }

  // ---------------------------------------------------------------- queries
  at(x, y) { return this.grid[y * W + x]; }
  bombAt(x, y) { return this.bombs.find((b) => b.cx === x && b.cy === y) || null; }
  cellOf(p) { return [Math.round(p.x), Math.round(p.y)]; }
  alive() { return this.players.filter((p) => p.alive); }
  speedOf(p) { return 3.1 + p.speed * 0.55; }

  /** Is cell (x, y) closed to player p? */
  blocked(x, y, p) {
    const g = this.grid[y * W + x];
    if (g !== EMPTY) return true;
    const b = this.bombAt(x, y);
    return !!(b && !(p && b.pass.has(p.index)));
  }

  /** The cells a bomb at (x, y) with this range would burn, stopping at walls and crates. */
  blastCells(x, y, range) {
    const out = [[x, y]];
    for (const [dx, dy] of DIRS) {
      for (let k = 1; k <= range; k++) {
        const cx = x + dx * k, cy = y + dy * k;
        const g = this.grid[cy * W + cx];
        if (g === WALL) break;
        out.push([cx, cy]);
        if (g === CRATE) break;
        if (this.items[cy * W + cx] && this.itemSafe[cy * W + cx] <= 0) break;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- step
  step(inputs) {
    this.events.length = 0;
    if (this.over) return this.events;
    const dt = STEP;
    this.time += dt;
    for (let i = 0; i < W * H; i++) {
      if (this.flames[i] > 0) { this.flames[i] -= dt; if (this.flames[i] <= 0) { this.flames[i] = 0; this.flameOwner[i] = -1; } }
      if (this.itemSafe[i] > 0) this.itemSafe[i] -= dt;
    }
    for (const p of this.players) {
      if (!p.alive) continue;
      if (p.invuln > 0) p.invuln -= dt;
      const inp = inputs[p.index] || {};
      this.move(p, inp.dx | 0, inp.dy | 0, dt);
      if (inp.bomb && !p.prevBomb) this.place(p);
      p.prevBomb = !!inp.bomb;
      this.pickup(p);
    }
    this.moveBombs(dt);
    // fuses
    for (const b of this.bombs) b.t -= dt;
    let due = this.bombs.filter((b) => b.t <= 0);
    while (due.length) {
      for (const b of due) this.explode(b);
      due = this.bombs.filter((b) => b.t <= 0);
    }
    this.sudden(dt);
    this.burnPlayers();
    this.checkEnd(dt);
    return this.events;
  }

  move(p, dx, dy, dt) {
    if (dx && dy) dy = 0;                         // one axis at a time
    p.moving = !!(dx || dy);
    if (!p.moving) return;
    p.face = [dx, dy];
    let step = this.speedOf(p) * dt;
    const [cx, cy] = this.cellOf(p);
    // Moving along x: first line up with a row (or slip round a corner into the next one).
    const along = dx !== 0;
    const pos = along ? 'x' : 'y', perp = along ? 'y' : 'x';
    const d = along ? dx : dy;
    const cp = along ? cy : cx, ca = along ? cx : cy;
    const off = p[perp] - cp;
    const open = (a, q) => (along ? !this.blocked(a, q, p) : !this.blocked(q, a, p));
    if (Math.abs(off) > 0.001) {
      let target = null;
      if (open(ca + d, cp)) target = cp;
      else if (Math.abs(off) > 0.18) {
        const side = cp + Math.sign(off);
        if (open(ca + d, side) && open(ca, side)) target = side;
      }
      if (target === null) { this.kick(p, ca + d, cp, d, along); return; }
      const need = target - p[perp];
      const mv = Math.min(Math.abs(need), step);
      p[perp] += Math.sign(need) * mv;
      step -= mv;
      if (step <= 0) return;
      if (target !== cp) return;                  // still slipping round the corner
    }
    let next = p[pos] + d * step;
    if (!open(ca + d, cp)) {
      this.kick(p, ca + d, cp, d, along);
      next = d > 0 ? Math.min(next, Math.max(p[pos], ca)) : Math.max(next, Math.min(p[pos], ca));
    }
    p[pos] = next;
    // leaving the cell of a bomb you stood on: it becomes solid for you
    for (const b of this.bombs) {
      if (b.pass.has(p.index) && (Math.abs(p.x - b.x) >= 0.98 || Math.abs(p.y - b.y) >= 0.98)) b.pass.delete(p.index);
    }
  }

  kick(p, a, q, d, along) {
    if (!p.kick) return;
    const x = along ? a : q, y = along ? q : a;
    const b = this.bombAt(x, y);
    if (!b || b.vx || b.vy || b.pass.has(p.index)) return;
    // only when the player is right against it
    const dist = along ? Math.abs(b.x - p.x) : Math.abs(b.y - p.y);
    if (dist > 1.05) return;
    const nx = x + (along ? d : 0), ny = y + (along ? 0 : d);
    if (!this.freeForBomb(nx, ny, b)) return;
    b.vx = along ? d : 0; b.vy = along ? 0 : d;
    this.events.push({ type: 'kick', bomb: b, by: p.index });
  }

  freeForBomb(x, y, self) {
    if (this.grid[y * W + x] !== EMPTY) return false;
    if (this.bombs.some((o) => o !== self && o.cx === x && o.cy === y)) return false;
    if (this.players.some((p) => p.alive && Math.abs(p.x - x) < 0.8 && Math.abs(p.y - y) < 0.8)) return false;
    return true;
  }

  moveBombs(dt) {
    for (const b of this.bombs) {
      if (!b.vx && !b.vy) continue;
      const step = KICK_SPEED * dt;
      const nx = b.cx + b.vx, ny = b.cy + b.vy;
      const along = b.vx ? 'x' : 'y', d = b.vx || b.vy, c = b.vx ? b.cx : b.cy;
      let next = b[along] + d * step;
      if (!this.freeForBomb(nx, ny, b)) {
        next = d > 0 ? Math.min(next, c) : Math.max(next, c);
        if (next === c) { b.vx = 0; b.vy = 0; this.events.push({ type: 'stop', bomb: b }); }
      }
      b[along] = next;
      b.cx = Math.round(b.x); b.cy = Math.round(b.y);
      b.pass.clear();
    }
  }

  place(p) {
    const [x, y] = this.cellOf(p);
    if (this.bombs.filter((b) => b.owner === p.index).length >= p.bombs) return null;
    if (this.bombAt(x, y) || this.grid[y * W + x] !== EMPTY) return null;
    const pass = new Set();
    for (const q of this.players) if (q.alive && Math.abs(q.x - x) < 0.98 && Math.abs(q.y - y) < 0.98) pass.add(q.index);
    // once the walls are closing in, fuses are shorter and blasts reach further
    const late = this.time >= this.suddenAt;
    const b = { id: ++this.bombSeq || (this.bombSeq = 1), x, y, cx: x, cy: y, owner: p.index, range: late ? Math.max(p.range, 4) : p.range, t: late ? FUSE * 0.75 : FUSE, pass, vx: 0, vy: 0 };
    this.bombs.push(b);
    this.events.push({ type: 'place', bomb: b });
    return b;
  }

  explode(b) {
    const i = this.bombs.indexOf(b);
    if (i < 0) return;
    this.bombs.splice(i, 1);
    const cells = this.blastCells(b.cx, b.cy, b.range);
    const crates = [];
    for (const [x, y] of cells) {
      const k = y * W + x;
      if (this.grid[k] === CRATE) { this.grid[k] = EMPTY; crates.push([x, y]); continue; }
      this.flames[k] = FLAME;
      this.flameOwner[k] = b.owner;
      if (this.items[k] && this.itemSafe[k] <= 0) { this.events.push({ type: 'burnItem', x, y, item: this.items[k] }); this.items[k] = null; }
      const o = this.bombAt(x, y);
      if (o) o.t = Math.min(o.t, 0);                // chain reaction
    }
    for (const [x, y] of crates) {
      const k = y * W + x;
      this.flames[k] = FLAME * 0.6;                    // the crate burns briefly, then shows what was inside
      this.flameOwner[k] = b.owner;
      let item = null;
      if (this.rand() < ITEM_CHANCE) item = pick(this.rand, ITEM_WEIGHTS);
      if (item) { this.items[k] = item; this.itemSafe[k] = FLAME + 0.05; }
      this.events.push({ type: 'crate', x, y, item });
    }
    this.events.push({ type: 'explode', bomb: b, cells });
  }

  pickup(p) {
    const [x, y] = this.cellOf(p);
    const k = y * W + x;
    const it = this.items[k];
    if (!it || this.flames[k] > 0) return;
    this.items[k] = null;
    if (it === 'bomb') p.bombs = Math.min(MAX.bombs, p.bombs + 1);
    else if (it === 'fire') p.range = Math.min(MAX.range, p.range + 1);
    else if (it === 'speed') p.speed = Math.min(MAX.speed, p.speed + 1);
    else if (it === 'kick') p.kick = true;
    else if (it === 'shield') p.shield = Math.min(1, p.shield + 1);
    this.events.push({ type: 'pickup', player: p.index, item: it, x, y });
  }

  sudden(dt) {
    if (this.time < this.suddenAt || this.suddenN >= SPIRAL.length) return;
    if (this.suddenN === 0 && this.suddenT === 0) this.events.push({ type: 'sudden' });
    this.suddenT -= dt;
    while (this.suddenT <= 0 && this.suddenN < SPIRAL.length) {
      const [x, y] = SPIRAL[this.suddenN++];
      this.suddenT += SUDDEN_EVERY;
      const k = y * W + x;
      if (this.grid[k] === WALL) continue;
      this.grid[k] = WALL;
      this.items[k] = null;
      this.bombs = this.bombs.filter((b) => !(b.cx === x && b.cy === y));
      this.events.push({ type: 'drop', x, y });
      for (const p of this.players) {
        if (p.alive && Math.round(p.x) === x && Math.round(p.y) === y) this.kill(p, -1, 'crushed');
      }
    }
  }

  /** The next sudden-death cell and how long until it falls (for the AI and the warning marks). */
  suddenPlan(n = 8) {
    if (this.time < this.suddenAt - 3) return [];
    const out = [];
    let t = Math.max(0, this.suddenAt - this.time) + Math.max(0, this.suddenT);
    for (let i = this.suddenN; i < SPIRAL.length && out.length < n; i++) {
      out.push([SPIRAL[i][0], SPIRAL[i][1], t]);
      t += SUDDEN_EVERY;
    }
    return out;
  }

  burnPlayers() {
    for (const p of this.players) {
      if (!p.alive) continue;
      const [x, y] = this.cellOf(p);
      const k = y * W + x;
      if (this.flames[k] > 0 && p.invuln <= 0) {
        if (p.shield > 0) { p.shield--; p.invuln = 1.6; this.events.push({ type: 'shield', player: p.index }); continue; }
        this.kill(p, this.flameOwner[k], 'blast');
      }
    }
  }

  kill(p, by, how) {
    p.alive = false;
    p.deathT = this.time;
    p.killedBy = by;
    if (by >= 0 && by !== p.index) this.players[by].kills++;
    this.events.push({ type: 'death', player: p.index, by, how });
  }

  /** When the closing walls take the last players, the one they took last wins; if they went
   *  together, the one with more KOs this round wins; otherwise it is still a draw. Without this,
   *  about a third of bot rounds ended with the last two crushed in the final cell and nobody
   *  winning. A blast that takes everyone at once stays a draw. */
  lastCrushed() {
    const last = this.players.filter((p) => !p.alive && this.time - p.deathT <= this.endT + 1e-9);
    if (!last.length || last.some((p) => p.killedBy !== -1)) return -1;
    const t = Math.max(...last.map((p) => p.deathT));
    let top = last.filter((p) => p.deathT === t);
    const k = Math.max(...top.map((p) => p.kills));
    top = top.filter((p) => p.kills === k);
    return top.length === 1 ? top[0].index : -1;
  }

  checkEnd(dt) {
    const left = this.alive();
    if (left.length > 1) return;
    // a short grace so a simultaneous wipe-out counts as a draw
    this.endT += dt;
    if (this.endT < 0.9 && left.length === 1) return;
    if (this.endT < 0.9 && left.length === 0) return;
    this.over = true;
    this.winner = left.length === 1 ? left[0].index : this.lastCrushed();
    this.events.push({ type: 'end', winner: this.winner });
  }
}

function pick(rand, weights) {
  let total = 0;
  for (const k in weights) total += weights[k];
  let r = rand() * total;
  for (const k in weights) { r -= weights[k]; if (r < 0) return k; }
  return 'bomb';
}
