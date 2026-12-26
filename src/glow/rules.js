// Glowguard, rebuilt: your maps, lanterns, Gloom and waves (../guard/rules.js), with a keeper in the garden.
// No rendering and no DOM; a fixed 60 Hz step and seeded randomness, so Node can test the whole fight.
//
// What is new on top of the original game:
//   - The keeper runs, fights, rolls and parries on the board. Gloom that meet the keeper stop and fight back.
//   - A fallen keeper wakes at the shrine after a few seconds; only the shrine's light can lose the game.
//   - The blaze burns Gloom and overcharges any lantern it touches.
//   - Lanterns work together: frozen Gloom shatter under mortar fire and carry lightning further.
import { ENEMIES, Game, H, MAPS, STEP, TOWERS, W } from '../guard/rules.js';
import { CELL, HX, HZ, cellX, cellY, mx, mz } from './plan.js';

export { ENEMIES, H, MAPS, STEP, TOWERS, W };
export const KEEPER = { hp: 100, stamina: 100, flame: 100, radius: 0.42, run: 6.4, sprint: 9.2, walk: 2.4, regen: 34, wait: 0.55, sprintCost: 11, wake: 7, mend: 4 };
// t: length; hit: when it lands; open: when the next may start; go: metres forward between from and to
export const MOVES = {
  light1: { t: 0.72, hit: 0.24, open: 0.40, reach: 2.8, arc: 140, dmg: 16, cost: 8, go: 1.1, from: 0.04, to: 0.26, next: 'light2' },
  light2: { t: 0.80, hit: 0.27, open: 0.45, reach: 2.9, arc: 160, dmg: 18, cost: 8, go: 1.1, from: 0.04, to: 0.28, next: 'light3' },
  light3: { t: 1.18, hit: 0.52, open: 0.82, reach: 3.3, arc: 190, dmg: 34, cost: 13, go: 1.7, from: 0.18, to: 0.5, next: 'light1', stun: 0.5 },
  heavy: { t: 1.12, hit: 0.46, open: 0.80, reach: 3.2, arc: 120, dmg: 46, cost: 24, go: 5.4, from: 0.14, to: 0.48, next: 'light1', stun: 0.9 },
  riposte: { t: 0.95, hit: 0.3, open: 0.6, reach: 3.2, arc: 130, dmg: 80, cost: 0, go: 1.5, from: 0.04, to: 0.28, next: 'light1', pierce: true },
  dodge: { t: 0.68, open: 0.52, cost: 18, go: 5.6, from: 0, to: 0.54, safe: [0.02, 0.44] },
  cast: { t: 0.82, hit: 0.32, open: 0.6, flame: 45, reach: 9.5, arc: 64, dmg: 36, high: true, pierce: true, stun: 0.6 },
  hurt: { t: 0.42, open: 0.34 },
  floored: { t: 1.6, open: 1.4, safe: [0, 1.5] },
};
export const PARRY = 0.2, OVERCHARGE = 7, PATIENCE = 1.6, PUSH = 5;      // seconds a creature will stand and fight, and then walk on regardless
const DEG = Math.PI / 180, TAU = Math.PI * 2;
// How each creature fights when it meets the keeper: reach in metres from its edge; windup before the blow lands.
export const TEMPER = {
  swarm: { r: 0.42, reach: 0.9, windup: 0.42, t: 0.8, dmg: 4, rest: 1.1 },
  runner: { r: 0.55, reach: 1.5, windup: 0.46, t: 0.95, dmg: 8, rest: 1.2 },
  crawler: { r: 0.75, reach: 1.3, windup: 0.58, t: 1.1, dmg: 9, rest: 1.2 },
  wisp: { r: 0.6, reach: 0, windup: 1, t: 1, dmg: 0, rest: 9 },
  warden: { r: 0.95, reach: 1.5, windup: 0.72, t: 1.35, dmg: 14, rest: 1.3 },
  brute: { r: 1.05, reach: 2.4, windup: 0.95, t: 1.75, dmg: 24, rest: 1.2, heavy: true },
  titan: { r: 1.5, reach: 4.2, windup: 1.2, t: 2.3, dmg: 34, rest: 1.6, heavy: true, stomp: 9 },
};
const turn = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

export class Garden extends Game {
  /** opts as Game, plus keeper: false for the original game alone, and solid: circles nobody can walk through [{x, z, r}] */
  constructor(opts = {}) {
    super(opts);
    this.keeper = opts.keeper === false ? null : this.wake(true);
    if (this.keeper) this.hpMul *= 1.6;              // a sword at the front, and lanterns that work together, are worth about this much
    this.solid = []; this.rings = []; this.parries = 0; this.shatters = 0;
    this.rockAt = this.map.rocks.map(([x, y]) => ({ x: mx(x), z: mz(y), r: 1.4 }));
  }

  /** The keeper, at the shrine. */
  wake(first = false) {
    const [cx, cy] = this.core, pts = this.map.paths[0], [px, py] = pts[pts.length - 2], dx = Math.sign(px - cx), dz = Math.sign(py - cy), was = this.keeper;
    return { x: mx(cx) + dx * 4.2, z: mz(cy) + dz * 4.2, yaw: Math.atan2(dx, dz), vx: 0, vz: 0, hp: KEEPER.hp, stamina: KEEPER.stamina, flame: first ? 60 : was.flame, move: null, t: 0, landed: false, rest: 0, guard: false, guardT: 9, queued: null, speed: 0, down: 0, falls: was ? was.falls : 0 };
  }

  say(type, data = {}) { this.events.push({ type, ...data }); }

  /** One tick. input: {mx, mz (world direction, 0..1 long), sprint, light, heavy, dodge, guard, cast, face} */
  tick(input = {}) {
    super.step();                                    // clears events, then the original game's whole step
    for (const w of this.towers) if (w.boost > 0) { w.boost -= STEP; w.cool -= STEP; }          // overcharged: cools twice as fast
    if (this.keeper && !this.over) { this.stepKeeper(input); this.stepRings(); }
    return this.events;
  }

  // ---------------------------------------------------------------- the Gloom, met on the road
  moveEnemies(dt) {
    const k = this.keeper;
    if (k) for (const e of this.enemies) {
      const T = TEMPER[e.type]; e.wx = mx(e.x); e.wz = mz(e.y); e.stun = Math.max(0, (e.stun || 0) - dt); e.rest = Math.max(0, (e.rest || 0) - dt); if (e.burn > 0) { e.burn -= dt; this.damage(e, 9 * dt, null, true); }
      const d = Math.hypot(k.x - e.wx, k.z - e.wz) - T.r - KEEPER.radius; e.near = d; e.held = false;
      if (e.blow) {
        e.blow.t += dt * (1 - e.slow * 0.6); if (e.stun > 0) { e.blow = null; continue; }
        if (e.blow.t < T.windup * 0.7) e.face = Math.atan2(k.x - e.wx, k.z - e.wz);
        if (!e.blow.landed && e.blow.t >= T.windup) { e.blow.landed = true; this.say('strike', { enemy: e }); if (d <= T.reach + 0.35 && Math.abs(turn(e.face, Math.atan2(k.x - e.wx, k.z - e.wz))) < 1.15) this.hurt(T.dmg, e, T.heavy); if (T.stomp) this.rings.push({ x: e.wx, z: e.wz, r: 1.5, max: T.stomp, dmg: 16, from: e, hit: false }); }
        if (e.blow.t >= T.t) { e.blow = null; e.rest = T.rest; } e.held = !(e.pushOn > 0) || e.blow?.t < T.windup;
      } else if (e.stun > 0) e.held = true;
      else if (T.dmg && k.hp > 0 && d < T.reach) {
        // it stands its ground while the keeper is in reach, but only for so long: the light is what it wants
        e.pushOn = Math.max(0, (e.pushOn || 0) - dt); e.patience = (e.patience ?? PATIENCE) - (e.pushOn > 0 ? 0 : dt); if (e.patience <= 0) { e.patience = PATIENCE; e.pushOn = PUSH; }
        e.face = Math.atan2(k.x - e.wx, k.z - e.wz); e.held = e.type !== 'titan' && !(e.pushOn > 0); if (e.rest <= 0) { e.blow = { t: 0, landed: false }; this.say('windup', { enemy: e }); }
      } else { e.face = null; e.pushOn = Math.max(0, (e.pushOn || 0) - dt); }
    }
    // the original walk, for everyone who is free to walk
    const all = this.enemies; this.enemies = all.filter((e) => !e.held); super.moveEnemies(dt); this.enemies = all;
    for (const e of all) { if (e.held) { if (e.slowT > 0) { e.slowT -= dt; if (e.slowT <= 0) e.slow = 0; } if (e.hitT > 0) e.hitT -= dt; } e.wx = mx(e.x); e.wz = mz(e.y); }
  }

  damage(e, dmg, tower, pierce = false) {
    if (!e.alive) return;
    let d = dmg;
    if (this.keeper && tower && tower.kind === 'mortar' && e.slow > 0.2) { d *= 1.6; this.shatters++; this.say('shatter', { enemy: e }); }      // ice breaks
    if (this.keeper && tower && tower.kind === 'arc' && e.slow > 0.2) d *= 1.35;                                                             // and wet things conduct
    if (e.stun > 0) d *= 1.25;
    super.damage(e, d, tower, pierce);
    if (!e.alive && this.keeper) this.keeper.flame = Math.min(KEEPER.flame, this.keeper.flame + (tower ? 1.5 : 5));
  }

  // ---------------------------------------------------------------- the keeper
  start(name) { const k = this.keeper, M = MOVES[name]; if (M.cost) { k.stamina = Math.max(0, k.stamina - M.cost); k.rest = KEEPER.wait; } if (M.flame) k.flame -= M.flame; Object.assign(k, { move: name, t: 0, landed: false, queued: null, guard: false }); this.say('move', { move: name }); }

  stepKeeper(input) {
    let k = this.keeper;
    if (k.down > 0) { k.down -= STEP; if (k.down <= 0) { this.keeper = this.wake(); this.say('wake'); } return; }
    const len = Math.min(1, Math.hypot(input.mx || 0, input.mz || 0)), n = Math.hypot(input.mx || 0, input.mz || 0) || 1, ix = (input.mx || 0) / n * len, iz = (input.mz || 0) / n * len, want = len > 0.1 ? Math.atan2(ix, iz) : null;
    for (const p of ['dodge', 'light', 'heavy', 'cast']) if (input[p]) k.queued = { p, at: this.time };
    if (k.queued && this.time - k.queued.at > 0.45) k.queued = null;
    const M = k.move && MOVES[k.move];
    if (M) {
      k.t += STEP;
      if (M.go && k.t >= M.from && k.t <= M.to) { const v = M.go / (M.to - M.from) * STEP; this.shift(Math.sin(k.yaw) * v, Math.cos(k.yaw) * v); }
      if (M.hit && !k.landed && k.t >= M.hit) { k.landed = true; this.land(k.move, M); }
      const out = k.queued?.p === 'dodge' && M.dmg && k.t > M.hit + 0.07;
      if (k.t >= M.open || out) this.act(input, want);
      if (k.move && k.t >= MOVES[k.move].t) k.move = null;
    } else this.act(input, want);
    k = this.keeper;
    if (!k.move) {
      const guard = !!input.guard && k.stamina > 0; if (guard && !k.guard) k.guardT = 0; k.guard = guard; k.guardT += STEP;
      const sprint = input.sprint && !guard && len > 0.5 && k.stamina > 2, top = guard ? KEEPER.walk : sprint ? KEEPER.sprint : KEEPER.run * Math.max(0.35, len), ease = 1 - Math.exp(-STEP * (len > 0.1 ? 11 : 15));
      k.vx += ((len > 0.1 ? ix / len * top : 0) - k.vx) * ease; k.vz += ((len > 0.1 ? iz / len * top : 0) - k.vz) * ease; this.shift(k.vx * STEP, k.vz * STEP);
      const face = guard && input.face != null ? input.face : want; if (face != null) k.yaw += turn(k.yaw, face) * (1 - Math.exp(-STEP * 13));
      if (sprint) { k.stamina = Math.max(0, k.stamina - KEEPER.sprintCost * STEP); k.rest = 0.3; }
    } else { k.vx *= 0.86; k.vz *= 0.86; k.guard = false; }
    k.speed = k.move ? 0 : Math.hypot(k.vx, k.vz); k.rest -= STEP;
    if (k.rest <= 0) k.stamina = Math.min(KEEPER.stamina, k.stamina + KEEPER.regen * (k.guard ? 0.35 : 1) * STEP);
    k.flame = Math.min(KEEPER.flame, k.flame + 1.4 * STEP);
    // the shrine's warmth mends
    if (Math.hypot(k.x - mx(this.core[0]), k.z - mz(this.core[1])) < 6.5) k.hp = Math.min(KEEPER.hp, k.hp + KEEPER.mend * 3 * STEP); else if (!this.enemies.some((e) => e.near < 6)) k.hp = Math.min(KEEPER.hp, k.hp + KEEPER.mend * STEP);
  }

  act(input, want) {
    const k = this.keeper, q = k.queued; if (!q) return;
    let name = q.p; if (name === 'light') name = MOVES[k.move]?.next && k.t < MOVES[k.move].t ? MOVES[k.move].next : 'light1';
    const M = MOVES[name]; if ((M.cost && k.stamina <= 1) || (M.flame && k.flame < M.flame)) { this.say('refuse', { why: M.flame ? 'flame' : 'stamina' }); k.queued = null; return; }
    if (name === 'dodge') { if (want != null) k.yaw = want; this.start(name); return; }
    const aim = this.aim(input, want, name === 'cast' ? M.reach : name === 'heavy' ? 8 : 4.6, name === 'cast'); if (aim != null) k.yaw = aim;
    const open = this.enemies.find((e) => e.alive && e.stun > 0.4 && e.parried && e.near < 3.6); if (open && (name === 'light1' || name === 'heavy')) { k.yaw = Math.atan2(open.wx - k.x, open.wz - k.z); name = 'riposte'; }
    this.start(name);
  }

  aim(input, want, range, high) {
    const k = this.keeper; if (input.face != null) return input.face; const ahead = want ?? k.yaw; let best = null, score = 1e9;
    for (const e of this.enemies) { if (!e.alive || (e.flying && !high)) continue; const d = Math.hypot(e.wx - k.x, e.wz - k.z) - TEMPER[e.type].r, a = Math.abs(turn(ahead, Math.atan2(e.wx - k.x, e.wz - k.z))); if (d < range && a < 1.3 && d + a * 2.4 < score) { score = d + a * 2.4; best = e; } }
    return best ? Math.atan2(best.wx - k.x, best.wz - k.z) : want;
  }

  land(name, M) {
    const k = this.keeper, inCone = (x, z, r) => { const d = Math.hypot(x - k.x, z - k.z); return d <= M.reach + r && (d < 0.9 || Math.abs(turn(k.yaw, Math.atan2(x - k.x, z - k.z))) <= M.arc * DEG / 2); }, edge = 1 + (this.wave - 1) * 0.085; let hit = 0;
    for (const e of [...this.enemies]) {
      if (!e.alive || (e.flying && !M.high) || !inCone(e.wx, e.wz, TEMPER[e.type].r)) continue;
      hit++; e.off *= 0.9; if (M.stun && e.type !== 'titan') { e.stun = Math.max(e.stun || 0, M.stun); e.blow = null; } if (name === 'cast') e.burn = 2.5; if (name === 'riposte') e.parried = false;
      this.say('cut', { enemy: e, how: name }); this.damage(e, M.dmg * edge, null, !!M.pierce);
    }
    if (name === 'cast') { const lit = this.towers.filter((w) => inCone(mx(w.x), mz(w.y), 1.2)); lit.forEach((w) => { w.boost = OVERCHARGE; }); this.say('blaze', { x: k.x, z: k.z, yaw: k.yaw, lit }); } else if (hit) k.flame = Math.min(KEEPER.flame, k.flame + 3 + hit * 2);
    this.say('swing', { move: name, hit });
  }

  hurt(dmg, from, heavy = false, far = false) {
    const k = this.keeper, M = k.move && MOVES[k.move]; if (k.hp <= 0 || k.down > 0) return 'none';
    if (M?.safe && k.t >= M.safe[0] && k.t <= M.safe[1]) { if (k.move === 'dodge') { k.flame = Math.min(KEEPER.flame, k.flame + 5); this.say('evade'); } return 'evaded'; }
    const fx = from.wx ?? from.x, fz = from.wz ?? from.z, facing = Math.abs(turn(k.yaw, Math.atan2(fx - k.x, fz - k.z))) < 75 * DEG;
    if (k.guard && facing) {
      if (k.guardT <= PARRY) { this.parries++; k.flame = Math.min(KEEPER.flame, k.flame + 20); k.stamina = Math.min(KEEPER.stamina, k.stamina + 15); if (!far) { from.stun = from.type === 'titan' ? 1.6 : 2.4; from.parried = true; from.blow = null; } this.say('parry', { x: fx, z: fz }); return 'parried'; }
      k.stamina -= dmg * (heavy ? 1.7 : 1.1); k.rest = 0.8; this.say('block', { x: fx, z: fz }); if (k.stamina > 0) return 'blocked'; k.stamina = 0; dmg *= 0.5;
    }
    k.hp = Math.max(0, k.hp - dmg); this.say('hurt', { dmg, heavy, x: fx, z: fz });
    if (k.hp <= 0) { k.down = KEEPER.wake; k.falls++; k.move = null; k.guard = false; k.speed = 0; this.say('fall'); return 'fell'; }
    if (heavy) { this.start('floored'); this.shift(-Math.sin(Math.atan2(fx - k.x, fz - k.z)) * 1.3, -Math.cos(Math.atan2(fx - k.x, fz - k.z)) * 1.3); } else if (!M?.dmg) this.start('hurt');
    return 'hurt';
  }

  stepRings() {
    const k = this.keeper; for (const r of this.rings) { const was = r.r; r.r += 10 * STEP; const d = Math.hypot(k.x - r.x, k.z - r.z); if (!r.hit && d >= was - 0.35 && d <= r.r + 0.35) { r.hit = true; this.hurt(r.dmg, r.from, false, true); } } this.rings = this.rings.filter((r) => r.r < r.max);
  }

  /** Move the keeper, sliding round towers, boulders, creatures and the garden's edge. */
  shift(dx, dz) {
    const k = this.keeper, r = KEEPER.radius; k.x += dx; k.z += dz;
    const out = (x, z, rad) => { const a = k.x - x, b = k.z - z, d = Math.hypot(a, b), m = rad + r; if (d < m) { const s = d > 1e-4 ? m / d : 0; k.x = s ? x + a * s : x + m; k.z = z + b * s; } };
    for (const w of this.towers) out(mx(w.x), mz(w.y), 1.32); for (const o of this.rockAt) out(o.x, o.z, o.r); for (const o of this.solid) out(o.x, o.z, o.r);
    if (k.move !== 'dodge') for (const e of this.enemies) if (e.alive && !e.flying && TEMPER[e.type].r > 0.7) out(e.wx, e.wz, TEMPER[e.type].r * 0.8);
    k.x = Math.max(-HX - 1.5, Math.min(HX + 1.5, k.x)); k.z = Math.max(-HZ - 1.5, Math.min(HZ + 1.5, k.z));
  }

  /** The cell in front of the keeper, for building without leaving the ground. */
  facing() { const k = this.keeper; if (!k) return null; const x = cellX(k.x + Math.sin(k.yaw) * CELL * 0.8), y = cellY(k.z + Math.cos(k.yaw) * CELL * 0.8); return x >= 0 && y >= 0 && x < W && y < H ? [x, y] : null; }
  build(kind, x, y, p = 0) { const w = super.build(kind, x, y, p); if (w) { w.boost = 0; if (this.keeper) this.shift(0, 0); } return w; }
}
