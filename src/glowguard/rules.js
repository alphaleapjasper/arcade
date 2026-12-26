// Glowguard, rebuilt: the rules of the fight, with no rendering and no DOM, so the game and the Node
// tests run the same simulation. Metres and seconds, a fixed 60 Hz step, seeded randomness only.
//
// The Warden (hero) defends the great lamp at the origin. The Hush sends waves up the road from the
// gate (+z) and through the broken walls. Between and during waves, embers raise guardians on plinths.
// step(input) advances one tick; what happened is in `events` for the view to play.

export const STEP = 1 / 60;
export const ARENA = 22.2;
export const LAMP_R = 3.1;
export const PLINTHS = [[-6.6, 8.6], [6.6, 8.6], [-12.4, 0.5], [12.4, 0.5], [-7.6, -9.2], [7.6, -9.2]];
const TAU = Math.PI * 2;
// what stands on the court besides the plinths: stone lanterns by the road, and the ring of columns
export const LANTERNS = [[-4.4, 17.5], [4.4, 17.5]];
export const COLUMNS = Array.from({ length: 16 }, (_, i) => { const a = (i + 0.5) / 16 * TAU; return [+(Math.sin(a) * 20.8).toFixed(3), +(Math.cos(a) * 20.8).toFixed(3)]; }).filter(([, z]) => z < 18 && z > -18.8);

export const HERO = {
  hp: 100, stamina: 100, flame: 100, radius: 0.42, walk: 2.0, run: 5.0, sprint: 6.9,
  regen: 34, regenWait: 0.55, sprintCost: 13, flasks: 3, heal: 45,
};

// t: length of the move; hit: when the blade lands; open: when the next move may start;
// go: metres stepped forward between `from` and `to`; arc in degrees; poise: how hard it staggers.
export const MOVES = {
  light1: { t: 0.78, hit: 0.24, open: 0.42, reach: 2.7, arc: 130, dmg: 20, poise: 14, cost: 9, go: 0.9, from: 0.05, to: 0.26, next: 'light2' },
  light2: { t: 0.86, hit: 0.27, open: 0.48, reach: 2.8, arc: 150, dmg: 23, poise: 16, cost: 9, go: 0.9, from: 0.05, to: 0.28, next: 'light3' },
  light3: { t: 1.22, hit: 0.52, open: 0.86, reach: 3.1, arc: 170, dmg: 42, poise: 40, cost: 15, go: 1.5, from: 0.18, to: 0.5, next: 'light1' },
  heavy: { t: 1.15, hit: 0.46, open: 0.82, reach: 3.0, arc: 110, dmg: 56, poise: 60, cost: 26, go: 4.6, from: 0.14, to: 0.48, next: 'light1' },
  riposte: { t: 0.95, hit: 0.3, open: 0.6, reach: 3.0, arc: 120, dmg: 95, poise: 100, cost: 0, go: 1.4, from: 0.04, to: 0.28, next: 'light1' },
  dodge: { t: 0.72, open: 0.56, cost: 20, go: 4.7, from: 0, to: 0.56, safe: [0.03, 0.44] },
  cast: { t: 0.85, hit: 0.34, open: 0.62, flame: 40, reach: 8.5, arc: 62, dmg: 48, poise: 70 },
  drink: { t: 1.25, hit: 0.72, open: 1.05 },
  raise: { t: 0.95, hit: 0.5, open: 0.8 },
  hurt: { t: 0.42, open: 0.36 },
  floored: { t: 1.7, open: 1.5, safe: [0, 1.6] },
};
export const PARRY = 0.19;           // a guard raised this recently turns the blow aside
const GUARD_ARC = 75;                // degrees either side

// windup: warning before the blow; strike: when it lands within the move; rest: pause after it.
export const FOES = {
  husk: { hp: 58, speed: 1.75, radius: 0.42, poise: 20, embers: 9, notice: 6.5, attacks: [{ id: 'slash', range: 1.9, windup: 0.62, t: 1.35, reach: 2.3, arc: 100, dmg: 11, rest: [0.7, 1.4] }] },
  runner: { hp: 36, speed: 4.5, radius: 0.4, poise: 10, embers: 8, notice: 9, attacks: [{ id: 'leap', range: 3.4, windup: 0.5, t: 1.15, reach: 2.2, arc: 90, dmg: 13, go: 2.6, rest: [0.9, 1.6] }] },
  thrower: { hp: 44, speed: 1.6, radius: 0.42, poise: 14, embers: 12, notice: 15, keep: 9, attacks: [{ id: 'throw', range: 14, windup: 0.72, t: 1.3, dmg: 14, lob: 1.05, splash: 1.7, rest: [1.8, 2.8] }] },
  sentinel: {
    hp: 210, speed: 1.55, radius: 0.6, poise: 70, embers: 30, notice: 11, armour: 0.35,
    attacks: [
      { id: 'cleave', range: 3.0, windup: 0.85, t: 1.7, reach: 3.5, arc: 150, dmg: 24, rest: [0.9, 1.5] },
      { id: 'thrust', range: 5.2, windup: 0.75, t: 1.5, reach: 3.4, arc: 50, dmg: 20, go: 3.0, rest: [0.8, 1.3] },
    ],
  },
  bellbearer: {
    hp: 1500, speed: 1.9, radius: 1.15, poise: 260, embers: 200, notice: 60, armour: 0.15, boss: true,
    attacks: [
      { id: 'slam', range: 5.0, windup: 1.05, t: 2.2, reach: 6.0, arc: 80, dmg: 34, heavy: true, quake: 3.4, rest: [0.7, 1.2] },
      { id: 'sweep', range: 4.6, windup: 0.8, t: 1.75, reach: 5.4, arc: 220, dmg: 26, rest: [0.6, 1.1] },
      { id: 'charge', range: 14, min: 6, windup: 0.95, t: 2.1, reach: 3.2, arc: 120, dmg: 30, heavy: true, go: 10, rest: [1.0, 1.6] },
      { id: 'toll', range: 16, windup: 1.35, t: 2.6, dmg: 22, ring: 15, rest: [1.2, 1.8] },
    ],
  },
};

export const GUARDIANS = {
  bell: { name: 'Bell', role: 'Steady blows at one foe', cost: 60, range: 11.5, every: [1.0, 0.85, 0.7], dmg: [13, 20, 30], up: [70, 110] },
  drum: { name: 'Drum', role: 'Lightning that jumps between foes', cost: 90, range: 9.5, every: [2.1, 1.9, 1.7], dmg: [20, 30, 44], chain: [3, 4, 5], up: [90, 140] },
  urn: { name: 'Urn', role: 'Bitter cold that slows all near it', cost: 70, range: 7.5, every: [0.5, 0.5, 0.5], dmg: [2, 3.5, 6], slow: [0.4, 0.5, 0.6], up: [70, 110] },
  censer: { name: 'Censer', role: 'Fire that bursts among a crowd', cost: 110, range: 17, every: [3.2, 2.9, 2.5], dmg: [40, 62, 95], splash: 2.7, lob: 1.1, up: [100, 160] },
  mirror: { name: 'Mirror', role: 'A beam of sun that cuts through armour', cost: 130, range: 21, every: [3.0, 2.7, 2.3], dmg: [62, 98, 150], pierce: true, up: [120, 180] },
};
export const GUARDIAN_IDS = Object.keys(GUARDIANS);

/** Each wave: [type, count, seconds between, start, from]; from: 0 gate, 1 west breach, 2 east breach, -1 any. */
export const WAVES = [
  { name: 'The first to wake', groups: [['husk', 5, 1.9, 0, 0]] },
  { name: 'More on the road', groups: [['husk', 6, 1.5, 0, 0], ['runner', 2, 2.5, 6, 1]] },
  { name: 'Running feet', groups: [['runner', 7, 1.2, 0, -1], ['husk', 4, 2, 3, 0]] },
  { name: 'Ash from afar', groups: [['husk', 7, 1.3, 0, 0], ['thrower', 3, 3, 4, 2]] },
  { name: 'Stone walks', groups: [['sentinel', 1, 1, 0, 0], ['husk', 7, 1.6, 2, -1]] },
  { name: 'From every side', groups: [['runner', 8, 0.9, 0, -1], ['thrower', 4, 2.4, 3, -1], ['husk', 6, 1.4, 5, 0]] },
  { name: 'The gate guard', groups: [['sentinel', 3, 3.5, 0, 0], ['husk', 8, 1.2, 2, -1], ['thrower', 2, 4, 6, 1]] },
  { name: 'The Bell-Bearer', boss: true, groups: [['bellbearer', 1, 1, 0, 0]] },
];
export const CALM = 16;              // seconds between waves
const LAMP_HP = 360;
const GATES = [[0, 27], [-25, -2], [25, -4]];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const turnTo = (from, to) => { let d = (to - from) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const deg = Math.PI / 180;

export class Game {
  constructor({ seed = 1, waves = WAVES } = {}) {
    this.s = (seed * 2654435761) >>> 0 || 1;
    this.waves = waves;
    this.time = 0; this.phase = 'calm'; this.wave = 0; this.calm = 9; this.clock = 0;
    this.embers = 130; this.kills = 0; this.parries = 0; this.hitsTaken = 0;
    this.lamp = { hp: LAMP_HP, max: LAMP_HP };
    this.hero = { x: 0, z: 6.5, yaw: 0, vx: 0, vz: 0, hp: HERO.hp, stamina: HERO.stamina, flame: 50, flasks: HERO.flasks, move: null, t: 0, landed: false, wait: 0, guard: false, guardT: 0, queued: null, speed: 0, plinth: -1, kind: null };
    this.foes = []; this.guardians = PLINTHS.map(() => null); this.shots = []; this.rings = [];
    this.queue = []; this.events = []; this.nextId = 1; this.over = null;
  }

  rnd() { let s = this.s; s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; this.s = s; return s / 4294967296; }
  say(type, data = {}) { this.events.push({ type, ...data }); }

  // ---------------------------------------------------------------- one tick
  /**
   * @param {{mx?: number, mz?: number, sprint?: boolean, light?: boolean, heavy?: boolean, dodge?: boolean,
   *   guard?: boolean, cast?: boolean, drink?: boolean, raise?: string|null, call?: boolean, face?: number|null}} input
   *   mx, mz: wanted direction in the world (length 0..1); face: yaw to aim at (lock-on) or null
   */
  step(input = {}) {
    if (this.over) return;
    this.time += STEP;
    this.stepWave(input);
    this.stepHero(input);
    for (const f of this.foes) this.stepFoe(f);
    this.spread();
    this.stepShots();
    this.stepRings();
    this.stepGuardians();
    this.foes = this.foes.filter((f) => !(f.state === 'dead' && f.t > 3.2));
    if (this.hero.hp <= 0) this.end(false, 'fallen');
    else if (this.lamp.hp <= 0) this.end(false, 'dark');
  }

  end(won, why) { if (this.over) return; this.over = { won, why, wave: this.wave, time: this.time, kills: this.kills, parries: this.parries }; this.phase = won ? 'won' : 'lost'; this.say(won ? 'won' : 'lost', { why }); }

  stepWave(input) {
    if (this.phase === 'calm') {
      this.calm -= STEP;
      if (input.call && this.calm > 1) { this.embers += Math.round(this.calm * 1.5); this.calm = 0; }
      if (this.calm <= 0) {
        const w = this.waves[this.wave];
        this.wave++; this.phase = 'wave'; this.clock = 0;
        this.queue = w.groups.flatMap(([type, n, gap, at, from]) => Array.from({ length: n }, (_, i) => ({ type, at: at + i * gap, from })));
        this.say('wave', { n: this.wave, name: w.name, boss: !!w.boss });
      }
      return;
    }
    if (this.phase !== 'wave') return;
    this.clock += STEP;
    const due = this.queue.filter((q) => q.at <= this.clock);
    if (due.length) { this.queue = this.queue.filter((q) => q.at > this.clock); due.forEach((q) => this.spawn(q.type, q.from)); }
    if (!this.queue.length && !this.foes.some((f) => f.state !== 'dead')) {
      if (this.wave >= this.waves.length) { this.end(true, 'held'); return; }
      this.phase = 'calm'; this.calm = CALM;
      this.embers += 25 + this.wave * 6;
      this.lamp.hp = Math.min(this.lamp.max, this.lamp.hp + 40);
      this.hero.hp = Math.min(HERO.hp, this.hero.hp + 25);             // the lamp's warmth
      this.hero.flasks = Math.min(HERO.flasks, this.hero.flasks + 1);
      this.say('clear', { n: this.wave });
    }
  }

  spawn(type, from = 0) {
    const F = FOES[type], g = GATES[from < 0 ? Math.floor(this.rnd() * 3) : from], grow = 1 + (this.wave - 1) * 0.06;
    const f = { id: this.nextId++, type, x: g[0] + (this.rnd() - 0.5) * 4, z: g[1] + (this.rnd() - 0.5) * 3, yaw: Math.atan2(-g[0], -g[1]), hp: F.hp * (F.boss ? 1 : grow), max: F.hp * (F.boss ? 1 : grow), poise: F.poise, state: 'spawn', t: 0, attack: null, landed: false, rest: 0, slow: 0, burn: 0, bias: this.rnd() * 2 - 1, half: false };
    this.foes.push(f);
    this.say('spawn', { foe: f });
    return f;
  }

  // ---------------------------------------------------------------- the Warden
  start(name, extra = {}) {
    const h = this.hero, M = MOVES[name];
    if (M.cost) { h.stamina = Math.max(0, h.stamina - M.cost); h.wait = HERO.regenWait; }
    if (M.flame) h.flame -= M.flame;
    Object.assign(h, { move: name, t: 0, landed: false, queued: null, guard: false }, extra);
    this.say('move', { move: name });
  }

  can(name) { const h = this.hero, M = MOVES[name]; return (!M.cost || h.stamina > 1) && (!M.flame || h.flame >= M.flame); }

  stepHero(input) {
    const h = this.hero, len = Math.hypot(input.mx || 0, input.mz || 0), mx = len > 1 ? input.mx / len : input.mx || 0, mz = len > 1 ? input.mz / len : input.mz || 0;
    const wantYaw = len > 0.1 ? Math.atan2(mx, mz) : null;
    // presses are remembered while a move plays, so a combo doesn't need perfect timing
    for (const k of ['dodge', 'light', 'heavy', 'cast', 'drink']) if (input[k]) h.queued = { k, at: this.time };
    if (input.raise) h.queued = { k: 'raise', at: this.time, kind: input.raise };
    if (h.queued && this.time - h.queued.at > 0.45) h.queued = null;
    h.plinth = this.nearPlinth();

    const M = h.move && MOVES[h.move];
    if (M) {
      h.t += STEP;
      if (M.go && h.t >= M.from && h.t <= M.to) { const v = M.go / (M.to - M.from) * STEP; this.shift(h, Math.sin(h.yaw) * v, Math.cos(h.yaw) * v); }
      if (M.hit && !h.landed && h.t >= M.hit) { h.landed = true; this.land(h.move, M); }
      if (h.t < M.t * 0.3 && h.move !== 'dodge' && wantYaw != null && M.dmg) h.yaw += turnTo(h.yaw, wantYaw) * 0.12;
      const early = h.queued?.k === 'dodge' && M.dmg && h.t > (M.hit || 0) + 0.08;       // a blow that has landed can be rolled out of
      if (h.t >= M.open || early) this.act(input, wantYaw);
      if (h.move && h.t >= MOVES[h.move].t) h.move = null;
    } else this.act(input, wantYaw);

    if (!h.move) {
      const guard = !!input.guard && h.stamina > 0;
      if (guard && !h.guard) h.guardT = 0;
      h.guard = guard; h.guardT += STEP;
      const sprint = input.sprint && !guard && len > 0.5 && h.stamina > 2;
      const top = guard ? HERO.walk * 0.8 : sprint ? HERO.sprint : HERO.run * Math.max(0.35, Math.min(1, len));
      const tx = len > 0.1 ? mx * top : 0, tz = len > 0.1 ? mz * top : 0, k = 1 - Math.exp(-STEP * (len > 0.1 ? 11 : 15));
      h.vx += (tx - h.vx) * k; h.vz += (tz - h.vz) * k;
      this.shift(h, h.vx * STEP, h.vz * STEP);
      const face = guard && input.face != null ? input.face : input.face != null && !sprint && len > 0.1 && len < 0.3 ? input.face : wantYaw;
      if (face != null) h.yaw += turnTo(h.yaw, face) * (1 - Math.exp(-STEP * 13));
      if (sprint) { h.stamina = Math.max(0, h.stamina - HERO.sprintCost * STEP); h.wait = 0.3; }
    } else { h.vx *= 0.86; h.vz *= 0.86; h.guard = false; }
    h.speed = h.move ? 0 : Math.hypot(h.vx, h.vz);
    h.wait -= STEP;
    if (h.wait <= 0) h.stamina = Math.min(HERO.stamina, h.stamina + HERO.regen * (h.guard ? 0.35 : 1) * STEP);
    h.flame = Math.min(HERO.flame, h.flame + 1.2 * STEP);
  }

  /** Start whatever was pressed, if it can start now. */
  act(input, wantYaw) {
    const h = this.hero, q = h.queued;
    if (!q) return;
    if (q.k === 'dodge') { if (this.can('dodge')) { if (wantYaw != null) h.yaw = wantYaw; this.start('dodge'); } else h.queued = null; return; }
    if (q.k === 'drink') { if (h.flasks > 0 && h.hp < HERO.hp) { h.flasks--; this.start('drink'); } else h.queued = null; return; }
    if (q.k === 'raise') { if (h.plinth >= 0 && this.price(h.plinth, q.kind) <= this.embers) this.start('raise', { site: h.plinth, kind: q.kind }); else { this.say('refuse', { why: h.plinth < 0 ? 'place' : 'embers' }); h.queued = null; } return; }
    let name = q.k;
    if (name === 'light') name = MOVES[h.move]?.next && h.t < MOVES[h.move].t ? MOVES[h.move].next : 'light1';
    if (!this.can(name)) { this.say('refuse', { why: name === 'cast' ? 'flame' : 'stamina' }); h.queued = null; return; }
    const aim = name === 'cast' ? this.sweepAim(input, wantYaw) : this.aim(input, wantYaw, name === 'heavy' ? 7.5 : 4.2);
    if (aim != null) h.yaw = aim;
    const open = this.foes.find((f) => f.state === 'reeling' && Math.hypot(f.x - h.x, f.z - h.z) < 3.4 + FOES[f.type].radius);
    if (open && (name === 'light1' || name === 'heavy')) { h.yaw = Math.atan2(open.x - h.x, open.z - h.z); name = 'riposte'; }
    this.start(name);
  }

  /** Where a blow should go: the locked foe, else the nearest one roughly ahead, else the stick. */
  aim(input, wantYaw, range) {
    const h = this.hero;
    if (input.face != null) return input.face;
    const ahead = wantYaw ?? h.yaw;
    let best = null, score = 1e9;
    for (const f of this.foes) {
      if (f.state === 'dead') continue;
      const d = Math.hypot(f.x - h.x, f.z - h.z) - FOES[f.type].radius, a = Math.abs(turnTo(ahead, Math.atan2(f.x - h.x, f.z - h.z)));
      if (d > range || a > 1.25) continue;
      const s = d + a * 2.2;
      if (s < score) { score = s; best = f; }
    }
    return best ? Math.atan2(best.x - h.x, best.z - h.z) : wantYaw;
  }

  /** The blaze is a cone: turn it to catch as many foes as it can, near where the Warden looks. */
  sweepAim(input, wantYaw) {
    const h = this.hero, M = MOVES.cast, ahead = input.face ?? wantYaw ?? h.yaw, half = M.arc * deg / 2;
    const at = this.foes.filter((f) => f.state !== 'dead' && Math.hypot(f.x - h.x, f.z - h.z) < M.reach).map((f) => turnTo(ahead, Math.atan2(f.x - h.x, f.z - h.z))).filter((a) => Math.abs(a) < 1.25);
    let best = 0, most = at.filter((a) => Math.abs(a) <= half).length;
    for (const a of at) for (const b of at) { const mid = (a + b) / 2, n = at.filter((c) => Math.abs(c - mid) <= half).length; if (n > most || (n === most && n && Math.abs(mid) < Math.abs(best))) { most = n; best = mid; } }
    return ahead + best;
  }

  land(name, M) {
    const h = this.hero;
    if (name === 'drink') { h.hp = Math.min(HERO.hp, h.hp + HERO.heal); this.say('heal'); return; }
    if (name === 'raise') { this.raise(h.site, h.kind); return; }
    if (name === 'cast') this.say('blaze', { x: h.x, z: h.z, yaw: h.yaw });
    let hit = 0;
    for (const f of this.foes) if (this.reaches(h, f, M.reach + FOES[f.type].radius, M.arc)) { this.wound(f, M.dmg, M.poise, name === 'cast' ? 'fire' : 'blade'); if (name === 'cast') f.burn = 3; hit++; }
    if (hit && name !== 'cast') h.flame = Math.min(HERO.flame, h.flame + 4 + hit * 2);
    this.say('swing', { move: name, hit });
  }

  reaches(a, b, reach, arc) { const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); return b.state !== 'dead' && d <= reach && (d < 0.7 || Math.abs(turnTo(a.yaw, Math.atan2(dx, dz))) <= arc * deg / 2); }

  /** Something strikes the Warden. Returns what came of it. */
  strike(dmg, from, { heavy = false, range = false } = {}) {
    const h = this.hero, M = h.move && MOVES[h.move];
    if (h.hp <= 0) return 'none';
    if (M?.safe && h.t >= M.safe[0] && h.t <= M.safe[1]) { if (h.move === 'dodge' && !h.graced) { h.flame = Math.min(HERO.flame, h.flame + 6); this.say('evade'); } return 'evaded'; }
    const facing = Math.abs(turnTo(h.yaw, Math.atan2(from.x - h.x, from.z - h.z))) < GUARD_ARC * deg;
    if (h.guard && facing) {
      if (h.guardT <= PARRY) {
        this.parries++; h.flame = Math.min(HERO.flame, h.flame + 18); h.stamina = Math.min(HERO.stamina, h.stamina + 15);
        this.say('parry', { x: from.x, z: from.z });
        if (from.type && !range) this.stagger(from, FOES[from.type].boss ? 90 : 999);
        return 'parried';
      }
      h.stamina -= dmg * (heavy ? 1.9 : 1.15); h.wait = 0.8;
      this.say('block', { x: from.x, z: from.z });
      if (h.stamina > 0) return 'blocked';
      h.stamina = 0; h.guard = false; dmg *= 0.5;                 // guard broken: some gets through
    }
    h.hp = Math.max(0, h.hp - dmg); this.hitsTaken++; h.guard = false;
    this.say('hurt', { dmg, heavy, x: from.x, z: from.z });
    const wasCasting = h.move === 'raise' || h.move === 'drink';
    if (heavy || dmg >= 28) { this.start('floored', { yaw: Math.atan2(from.x - h.x, from.z - h.z) }); this.shift(h, -Math.sin(h.yaw) * 1.1, -Math.cos(h.yaw) * 1.1); }
    else if (!M?.dmg || wasCasting) this.start('hurt');
    return 'hurt';
  }

  // ---------------------------------------------------------------- the Hush
  wound(f, dmg, poise, how = 'blade') {
    if (f.state === 'dead') return;
    const F = FOES[f.type], pierce = how === 'beam' || how === 'fire', open = f.state === 'reeling';
    const real = dmg * (F.armour && !pierce && !open ? 1 - F.armour : 1) * (open ? 1.35 : 1);
    f.hp -= real;
    if (how === 'blade') f.angry = true;
    this.say('wound', { foe: f, dmg: real, how });
    if (f.hp <= 0) { f.state = 'dead'; f.t = 0; f.attack = null; this.kills++; this.embers += F.embers; this.say('kill', { foe: f, how }); return; }
    if (F.boss && !f.half && f.hp < f.max / 2) { f.half = true; f.state = 'rage'; f.t = 0; f.attack = null; f.poise = F.poise; this.say('rage', { foe: f }); for (let i = 0; i < 4; i++) this.spawn(i % 2 ? 'runner' : 'husk', 1 + (i % 2)); return; }
    this.stagger(f, poise);
  }

  stagger(f, poise) {
    const F = FOES[f.type];
    if (f.state === 'dead' || f.state === 'rage') return;
    f.poise -= poise;
    if (f.poise > 0) return;
    f.poise = F.poise; f.attack = null; f.t = 0;
    f.state = poise > 100 || F.boss || F.poise > 50 ? 'reeling' : 'flinch';
    this.say(f.state, { foe: f });
  }

  stepFoe(f) {
    const F = FOES[f.type], h = this.hero;
    f.t += STEP;
    if (f.burn > 0) { f.burn -= STEP; const d = 7 * STEP; f.hp -= d; if (f.hp <= 0 && f.state !== 'dead') { f.hp = 1; this.wound(f, 5, 0, 'fire'); } }
    f.slow = Math.max(0, f.slow - STEP * 0.8);
    const pace = 1 - Math.min(0.65, f.slow);
    if (f.state === 'dead') return;
    if (f.state === 'spawn') { if (f.t > 0.9) { f.state = 'walk'; f.t = 0; } return; }
    if (f.state === 'flinch') { if (f.t > 0.55) { f.state = 'walk'; f.t = 0; f.rest = 0.2; } return; }
    if (f.state === 'reeling') { if (f.t > (F.boss ? 3.2 : 2.4)) { f.state = 'walk'; f.t = 0; } return; }
    if (f.state === 'rage') { if (f.t > 2.4) { f.state = 'walk'; f.t = 0; f.rest = 0.3; } return; }
    if (f.state === 'attack') { this.stepAttack(f, F, pace); return; }

    // walking: go for the Warden when close or struck, otherwise for the lamp
    f.poise = Math.min(F.poise, f.poise + F.poise * 0.12 * STEP);
    f.rest -= STEP * pace;
    const dh = Math.hypot(h.x - f.x, h.z - f.z), hunt = F.boss || dh < F.notice || (f.angry && dh < F.notice * 1.7);
    f.hunt = hunt;
    const tx = hunt ? h.x : 0, tz = hunt ? h.z : 0, dx = tx - f.x, dz = tz - f.z, d = Math.hypot(dx, dz), edge = hunt ? HERO.radius : LAMP_R, gap = d - edge;
    const want = Math.atan2(dx, dz);
    f.yaw += turnTo(f.yaw, want) * (1 - Math.exp(-STEP * (F.boss ? 3.4 : 6)));
    if (f.rest <= 0 && Math.abs(turnTo(f.yaw, want)) < 0.5) {
      const picks = F.attacks.filter((a) => gap - F.radius <= a.range && gap >= (a.min || 0));
      if (picks.length) { f.attack = picks[Math.floor(this.rnd() * picks.length)]; f.state = 'attack'; f.t = 0; f.landed = false; f.aim = hunt ? 'hero' : 'lamp'; this.say('windup', { foe: f, id: f.attack.id }); return; }
    }
    const near = Math.min(...F.attacks.map((a) => a.range)), stop = F.keep && hunt ? F.keep : near * 0.75;
    let v = gap - F.radius > stop ? 1 : F.keep && hunt && gap < F.keep * 0.6 ? -0.7 : 0;
    if (!v && f.rest > 0 && hunt) { const side = f.bias > 0 ? 1 : -1; this.shift(f, Math.cos(f.yaw) * side * F.speed * 0.35 * STEP, -Math.sin(f.yaw) * side * F.speed * 0.35 * STEP, F.radius); }
    v *= F.speed * pace * (F.boss && f.half ? 1.3 : 1);
    const lean = f.bias * 0.35 * clamp((gap - 4) / 8, 0, 1);       // they spread out on the way in
    this.shift(f, Math.sin(f.yaw + lean) * v * STEP, Math.cos(f.yaw + lean) * v * STEP, F.radius);
    f.moving = Math.abs(v);
  }

  stepAttack(f, F, pace) {
    const a = f.attack, h = this.hero, quick = F.boss && f.half ? 1.22 : 1;
    f.t += STEP * (Math.max(0.55, pace) * quick - 1);
    const at = f.aim === 'hero' ? h : { x: 0, z: 0 }, want = Math.atan2(at.x - f.x, at.z - f.z);
    if (f.t < a.windup * 0.75) f.yaw += turnTo(f.yaw, want) * (1 - Math.exp(-STEP * 5));
    if (a.go && f.t > a.windup * 0.8 && !f.landed) { const v = a.go / (a.windup * 0.2 + 0.12) * STEP; if (Math.hypot(at.x - f.x, at.z - f.z) > F.radius + 1.1) this.shift(f, Math.sin(f.yaw) * v, Math.cos(f.yaw) * v, F.radius); }
    if (!f.landed && f.t >= a.windup + (a.go ? 0.12 : 0)) {
      f.landed = true;
      this.say('strike', { foe: f, id: a.id });
      if (a.lob) { const lead = f.aim === 'hero' ? 0.45 : 0; this.shots.push({ kind: 'ash', x: f.x, z: f.z, x0: f.x, z0: f.z, x1: at.x + h.vx * lead, z1: at.z + h.vz * lead, t: 0, life: a.lob, dmg: a.dmg, splash: a.splash, foe: f }); }
      else if (a.ring) this.rings.push({ x: f.x, z: f.z, r: 1, max: a.ring, dmg: a.dmg, foe: f, hit: false });
      else {
        const reach = a.reach + HERO.radius;
        if (this.reaches(f, h, reach, a.arc) || (a.quake && Math.hypot(h.x - f.x - Math.sin(f.yaw) * 4, h.z - f.z - Math.cos(f.yaw) * 4) < a.quake)) this.strike(a.dmg, f, { heavy: a.heavy });
        const lampGap = Math.hypot(f.x, f.z) - LAMP_R;
        if (f.aim === 'lamp' && lampGap < a.reach + 0.4) { this.lamp.hp -= a.dmg; this.say('lamp', { dmg: a.dmg }); }
      }
    }
    if (f.t >= a.t) { f.state = 'walk'; f.t = 0; f.attack = null; f.rest = a.rest[0] + this.rnd() * (a.rest[1] - a.rest[0]); }
  }

  /** Bodies keep out of each other. */
  spread() {
    const h = this.hero, L = this.foes;
    for (let i = 0; i < L.length; i++) {
      const a = L[i]; if (a.state === 'dead') continue; const ra = FOES[a.type].radius;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j]; if (b.state === 'dead') continue;
        const rb = FOES[b.type].radius, dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 0.01, over = ra + rb + 0.12 - d;
        if (over > 0) { const w = rb * rb / (ra * ra + rb * rb), k = over / d * 0.5; a.x -= dx * k * w * 2; a.z -= dz * k * w * 2; b.x += dx * k * (1 - w) * 2; b.z += dz * k * (1 - w) * 2; }
      }
      if (h.move !== 'dodge') { const dx = h.x - a.x, dz = h.z - a.z, d = Math.hypot(dx, dz) || 0.01, over = ra + HERO.radius - d; if (over > 0) { const heavy = ra > 0.55 ? 1 : 0.6; h.x += dx / d * over * heavy; h.z += dz / d * over * heavy; a.x -= dx / d * over * (1 - heavy); a.z -= dz / d * over * (1 - heavy); } }
    }
  }

  /** Move a body, sliding along the lamp, the plinths and the edge of the court. */
  shift(o, dx, dz, r = HERO.radius) {
    o.x += dx; o.z += dz;
    const out = (cx, cz, rad) => { const ax = o.x - cx, az = o.z - cz, d = Math.hypot(ax, az), min = rad + r; if (d < min) { const k = d > 1e-4 ? min / d : 1; o.x = cx + (d > 1e-4 ? ax * k : min); o.z = cz + az * k; } };
    out(0, 0, LAMP_R);
    for (const [x, z] of PLINTHS) out(x, z, 1.15);
    if (r < 1) { for (const [x, z] of LANTERNS) out(x, z, 0.38); for (const [x, z] of COLUMNS) out(x, z, 0.5); }      // the boss shoulders past these
    const d = Math.hypot(o.x, o.z), foe = o !== this.hero, lim = ARENA - r;
    // foes may still be on the road or in a breach; the Warden stays on the court
    if (d > lim && (!foe || (o.state !== 'spawn' && d < lim + 0.6))) { o.x *= lim / d; o.z *= lim / d; }
  }

  // ---------------------------------------------------------------- shots, rings, guardians
  stepShots() {
    for (const s of this.shots) {
      s.t += STEP / s.life;
      s.x = s.x0 + (s.x1 - s.x0) * s.t; s.z = s.z0 + (s.z1 - s.z0) * s.t;
      if (s.t < 1) continue;
      s.done = true;
      this.say('burst', { x: s.x1, z: s.z1, r: s.splash, kind: s.kind });
      if (s.kind === 'ash') {
        if (Math.hypot(this.hero.x - s.x1, this.hero.z - s.z1) < s.splash) this.strike(s.dmg, { x: s.x1, z: s.z1 }, { range: true });
        if (Math.hypot(s.x1, s.z1) < LAMP_R + s.splash) { this.lamp.hp -= s.dmg; this.say('lamp', { dmg: s.dmg }); }
      } else for (const f of this.foes) if (Math.hypot(f.x - s.x1, f.z - s.z1) < s.splash + FOES[f.type].radius) { f.burn = Math.max(f.burn, 1.5); this.wound(f, s.dmg, 26, 'fire'); }
    }
    this.shots = this.shots.filter((s) => !s.done);
  }

  stepRings() {
    for (const r of this.rings) {
      const was = r.r; r.r += 9.5 * STEP;
      const d = Math.hypot(this.hero.x - r.x, this.hero.z - r.z);
      if (!r.hit && d >= was - 0.35 && d <= r.r + 0.35) { r.hit = true; this.strike(r.dmg, r.foe, { heavy: true, range: true }); }
    }
    this.rings = this.rings.filter((r) => r.r < r.max);
  }

  nearPlinth() { const h = this.hero; return PLINTHS.findIndex(([x, z]) => Math.hypot(h.x - x, h.z - z) < 2.5); }
  /** Embers to raise a guardian on a site, or to strengthen the one that stands there. */
  price(site, kind) { const g = this.guardians[site]; if (!g) return GUARDIANS[kind]?.cost ?? Infinity; return g.level < 2 ? GUARDIANS[g.kind].up[g.level] : Infinity; }

  raise(site, kind) {
    const cost = this.price(site, kind);
    if (cost > this.embers) { this.say('refuse', { why: 'embers' }); return false; }
    this.embers -= cost;
    const g = this.guardians[site];
    if (g) g.level++; else this.guardians[site] = { kind, level: 0, site, x: PLINTHS[site][0], z: PLINTHS[site][1], wait: 0.6, yaw: 0 };
    this.say('raised', { guardian: this.guardians[site], upgrade: !!g });
    return true;
  }

  stepGuardians() {
    for (const g of this.guardians) {
      if (!g) continue;
      const G = GUARDIANS[g.kind], L = g.level;
      g.wait -= STEP;
      const inRange = this.foes.filter((f) => f.state !== 'dead' && f.state !== 'spawn' && Math.hypot(f.x - g.x, f.z - g.z) < G.range);
      if (!inRange.length) continue;
      // nearest to the lamp first: that is what guardians are for
      const first = inRange.reduce((a, b) => (Math.hypot(a.x, a.z) <= Math.hypot(b.x, b.z) ? a : b));
      g.yaw += turnTo(g.yaw, Math.atan2(first.x - g.x, first.z - g.z)) * (1 - Math.exp(-STEP * 4));
      if (g.kind === 'urn') for (const f of inRange) f.slow = Math.max(f.slow, G.slow[L]);
      if (g.wait > 0) continue;
      g.wait = G.every[L];
      if (g.kind === 'urn') { inRange.forEach((f) => this.wound(f, G.dmg[L], 0, 'cold')); this.say('chill', { guardian: g }); continue; }
      if (g.kind === 'censer') { this.shots.push({ kind: 'fire', x: g.x, z: g.z, x0: g.x, z0: g.z, x1: first.x, z1: first.z, t: 0, life: G.lob, dmg: G.dmg[L], splash: G.splash }); this.say('fire', { guardian: g }); continue; }
      const hits = [first];
      if (g.kind === 'drum') while (hits.length < G.chain[L]) { const last = hits[hits.length - 1], n = this.foes.filter((f) => f.state !== 'dead' && !hits.includes(f) && Math.hypot(f.x - last.x, f.z - last.z) < 5.5)[0]; if (!n) break; hits.push(n); }
      this.say('fire', { guardian: g, at: hits.map((f) => ({ x: f.x, z: f.z, type: f.type })) });
      hits.forEach((f, i) => this.wound(f, G.dmg[L] * 0.85 ** i, g.kind === 'mirror' ? 30 : g.kind === 'drum' ? 12 : 6, g.kind === 'mirror' ? 'beam' : g.kind === 'drum' ? 'shock' : 'sound'));
    }
  }
}
