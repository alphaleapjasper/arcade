// Headless deterministic 60 Hz FPS paintball simulation for Chromafront.
// Zero DOM, zero Math.random, zero wall-clock time. Shared by the playable game, the Arcade
// gallery portal preview, and Node unit tests (tests/paintball-rules.test.js).
import { buildArena, surfaceAt } from './arena.js';

export const STEP = 1 / 60;
export const TEAM_COLORS = ['#19d3ff', '#ff4d2e']; // 0: Cobalt, 1: Ember
export const TEAM_NAMES = ['Cobalt', 'Ember'];

export const WEAPONS = [
  {
    id: 'carbine', name: 'Apex Carbine', short: 'CARBINE',
    rpm: 680, speed: 78, gravity: 11.2, drag: 0.012,
    damage: 34, headMult: 2.15, mag: 120, reload: 1.5,
    spreadHip: 0.022, spreadAds: 0.005, zoomFov: 52, recoil: 0.018,
    pellets: 1, auto: true,
  },
  {
    id: 'sniper', name: 'Valkyrie Marksman', short: 'MARKSMAN',
    rpm: 92, speed: 124, gravity: 5.8, drag: 0.004,
    damage: 68, headMult: 2.0, mag: 18, reload: 1.9,
    spreadHip: 0.038, spreadAds: 0.0012, zoomFov: 30, recoil: 0.054,
    pellets: 1, auto: false,
  },
  {
    id: 'smg', name: 'Breacher SMG', short: 'BREACHER',
    rpm: 960, speed: 68, gravity: 13.0, drag: 0.015,
    damage: 25, headMult: 1.85, mag: 90, reload: 1.25,
    spreadHip: 0.034, spreadAds: 0.013, zoomFov: 58, recoil: 0.013,
    pellets: 1, auto: true,
  },
];

export const MODES = [
  { id: 'conquest', name: 'Conquest', desc: 'Capture flags A, B, C · 120 tickets' },
  { id: 'tdm',      name: 'Elimination', desc: '6v6 tactical skirmish · First to 30' },
  { id: 'roam', name: 'Free roam', desc: 'Explore the foundry and practice shooting without bots or a timer.' },
];

export const DIFFS = [
  { id: 'recruit', name: 'Recruit', aimErr: 0.075, react: 0.42, burst: 0.55 },
  { id: 'veteran', name: 'Veteran', aimErr: 0.042, react: 0.24, burst: 0.78 },
  { id: 'ace',     name: 'Ace',     aimErr: 0.022, react: 0.14, burst: 0.94 },
];

const PLAYER_R = 0.42;
const STAND_H = 1.82;
const CROUCH_H = 1.24;
const STAND_EYE = 1.62;
const CROUCH_EYE = 1.04;
const GRAVITY = 19.5;
const JUMP_V = 6.6;

function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ray vs AABB intersection. Returns { t, nx, ny, nz } or null. */
export function rayBox(ox, oy, oz, dx, dy, dz, bmin, bmax, maxT) {
  let tmin = 0, tmax = maxT;
  let nx = 0, ny = 0, nz = 0;

  // X slab
  if (Math.abs(dx) < 1e-8) {
    if (ox < bmin[0] || ox > bmax[0]) return null;
  } else {
    const inv = 1 / dx;
    let t1 = (bmin[0] - ox) * inv, t2 = (bmax[0] - ox) * inv;
    let s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; nx = s; ny = 0; nz = 0; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  // Y slab
  if (Math.abs(dy) < 1e-8) {
    if (oy < bmin[1] || oy > bmax[1]) return null;
  } else {
    const inv = 1 / dy;
    let t1 = (bmin[1] - oy) * inv, t2 = (bmax[1] - oy) * inv;
    let s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; nx = 0; ny = s; nz = 0; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  // Z slab
  if (Math.abs(dz) < 1e-8) {
    if (oz < bmin[2] || oz > bmax[2]) return null;
  } else {
    const inv = 1 / dz;
    let t1 = (bmin[2] - oz) * inv, t2 = (bmax[2] - oz) * inv;
    let s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; nx = 0; ny = 0; nz = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (tmin < 0 || tmin > maxT) return null;
  return { t: tmin, nx, ny, nz };
}

/** Sample ramp surface height at (x, z), or null if outside ramp footprint. */
export function rampHeightAt(r, x, z) {
  if (x < r.min[0] || x > r.max[0] || z < r.min[2] || z > r.max[2]) return null;
  let u;
  if (r.axis === 'z') u = (z - r.min[2]) / Math.max(1e-5, r.max[2] - r.min[2]);
  else u = (x - r.min[0]) / Math.max(1e-5, r.max[0] - r.min[0]);
  if (r.dir < 0) u = 1 - u;
  return r.lowY + (r.highY - r.lowY) * Math.max(0, Math.min(1, u));
}

export class Match {
  constructor(opts = {}) {
    this.seed = (opts.seed ?? 42) | 0;
    this.rng = makeRng(this.seed);
    this.mode = opts.mode || 'conquest';
    this.diff = DIFFS.find((d) => d.id === opts.diff) || DIFFS[1];
    this.teamSize = opts.teamSize ?? 6;
    this.arena = opts.arena || buildArena();
    this.solids = this.arena.solids.filter((s) => s.collide);
    this.boxes = this.solids.filter((s) => s.kind === 'box');
    this.ramps = this.solids.filter((s) => s.kind === 'ramp');

    this.tick = 0;
    this.time = 0;
    this.timeLimit = this.mode === 'conquest' ? 240 : 210;
    this.tickets = [120, 120];
    this.kills = [0, 0];
    this.targetKills = opts.targetKills ?? 30;
    this.over = false;
    this.winner = -1; // 0 = Cobalt, 1 = Ember, -1 = draw/playing

    // Conquest flags: owner (-1 neutral, 0 Cobalt, 1 Ember), progress (-1..+1, -1=Team0, +1=Team1)
    this.flags = this.arena.flags.map((f, idx) => ({
      ...f,
      idx,
      owner: -1,
      progress: 0, // -1 = full Cobalt (team 0), +1 = full Ember (team 1)
      contested: false,
      cappingTeam: -1,
    }));

    this.bleedAcc = 0;
    this.projectiles = [];
    this.grenades = [];
    this.events = [];
    this.killFeed = [];
    this.nextProjId = 1;

    // Create 6v6 soldiers: index 0 is human player (Cobalt Team 0)
    const callsigns0 = ['YOU', 'VEX', 'KAI', 'NOVA', 'ROOK', 'LYNX'];
    const callsigns1 = ['ASH', 'PYRO', 'FANG', 'SABLE', 'BOLT', 'GRIT'];
    this.soldiers = [];
    for (let t = 0; t < 2; t++) {
      for (let i = 0; i < this.teamSize; i++) {
        const id = t * this.teamSize + i;
        const isHuman = id === 0;
        if (!isHuman && this.mode === 'roam') continue;
        const wIdx = isHuman ? (opts.weapon ?? 0) : (i % 3 === 2 ? 1 : (i % 3 === 1 ? 2 : 0));
        const s = {
          id,
          team: t,
          isHuman,
          name: t === 0 ? (callsigns0[i] || `C${i}`) : (callsigns1[i] || `E${i}`),
          alive: true,
          respawnTimer: 0,
          hp: 100,
          maxHp: 100,
          x: 0, y: 0, z: 0,
          vx: 0, vy: 0, vz: 0,
          yaw: 0, pitch: 0,
          grounded: true,
          crouched: false,
          sprinting: false,
          ads: false,
          adsBlend: 0,
          slideTimer: 0,
          slideCooldown: 0,
          slideDirX: 0, slideDirZ: 0,
          stamina: 1,
          breath: 0,
          stepDist: 0,
          weaponIdx: wIdx,
          ammo: WEAPONS[wIdx].mag,
          fireCd: 0,
          reloadTimer: 0,
          grenades: 2,
          grenadeCd: 0,
          recoilPitch: 0,
          recoilYaw: 0,
          hitFlash: 0,
          paintHits: 0,
          kills: 0,
          deaths: 0,
          captures: 0,
          score: 0,
          headshots: 0,
          shotsFired: 0,
          shotsHit: 0,
          lastAttacker: -1,
          lastSurface: 'asphalt',
          regenDelay: 0,
          fireWasDown: false,
          grenadeWasDown: false,
          muzzleFlash: 0,
          walkPhase: 0,
        };
        this.soldiers.push(s);
        this.spawnSoldier(s, i);
      }
    }
  }

  emit(ev) { this.events.push(ev); }

  /** Pick a safe spawn position (preferring owned capture flags when forward-spawning in Conquest). */
  spawnSoldier(s, slotHint = -1) {
    const baseSpawns = this.arena.spawns[s.team];
    let chosen = baseSpawns[slotHint >= 0 ? (slotHint % baseSpawns.length) : Math.floor(this.rng() * baseSpawns.length)];

    // In Conquest, after opening spawn, allow spawning near a safely owned flag
    if (this.mode === 'conquest' && slotHint < 0) {
      const owned = this.flags.filter((f) => f.owner === s.team && !f.contested);
      if (owned.length > 0 && this.rng() < 0.6) {
        const f = owned[Math.floor(this.rng() * owned.length)];
        const ang = this.rng() * Math.PI * 2;
        const dist = 3.2;
        const sx = Math.max(-34, Math.min(34, f.x + Math.cos(ang) * dist));
        const sz = Math.max(-23, Math.min(23, f.z + Math.sin(ang) * dist));
        if (!this.pointBlocked(sx, 0.9, sz, 0.5)) {
          chosen = { x: sx, y: 0, z: sz, yaw: s.team === 0 ? Math.PI : 0 };
        }
      }
    }

    s.alive = true;
    s.hp = s.maxHp;
    s.x = chosen.x + (this.rng() - 0.5) * 0.6;
    s.y = chosen.y;
    s.z = chosen.z + (this.rng() - 0.5) * 0.6;
    s.prevX = s.x; s.prevY = s.y; s.prevZ = s.z;
    s.vx = 0; s.vy = 0; s.vz = 0;
    s.yaw = chosen.yaw;
    s.pitch = 0;
    s.grounded = true;
    s.crouched = false;
    s.slideTimer = 0;
    s.stamina = 1;
    s.breath = 0;
    s.stepDist = 0;
    s.lastSurface = surfaceAt(this.arena, s.x, s.y, s.z);
    s.hoppers = WEAPONS.map(w => w.mag);
    s.ammo = s.hoppers[s.weaponIdx];
    s.spawnGrace = slotHint >= 0 ? 2.5 : 1.6;
    s.ads = false;
    s.adsBlend = 0;
    s.fireWasDown = false;
    s.sprinting = false;
    s.reloadTimer = 0;
    s.fireCd = 0.25;
    s.grenades = 2;
    s.recoilPitch = 0;
    s.recoilYaw = 0;
    s.hitFlash = 0;
    s.paintHits = 0;
    s.regenDelay = 0;
    s.lastAttacker = -1;
    this.emit({ type: 'spawn', id: s.id, team: s.team, x: s.x, y: s.y, z: s.z });
  }

  /** Switch weapon loadout cleanly. */
  selectWeapon(s, idx) {
    if (idx < 0 || idx >= WEAPONS.length || idx === s.weaponIdx) return;
    s.hoppers[s.weaponIdx] = s.ammo;
    s.weaponIdx = idx;
    s.ammo = s.hoppers[idx];
    s.reloadTimer = 0;
    s.fireCd = 0.22;
    this.emit({ type: 'weapon', id: s.id, weaponIdx: idx });
  }

  pointBlocked(x, y, z, r = 0.2) {
    for (const b of this.boxes) {
      if (x + r > b.min[0] && x - r < b.max[0] &&
          y + r > b.min[1] && y - r < b.max[1] &&
          z + r > b.min[2] && z - r < b.max[2]) return true;
    }
    return false;
  }

  /** Raycast against all bullet-blocking world geometry (boxes + ramps). */
  raycastWorld(ox, oy, oz, dx, dy, dz, maxT, anyHit = false) {
    let best = null;
    for (const b of this.boxes) {
      if (!b.bulletBlock) continue;
      const hit = rayBox(ox, oy, oz, dx, dy, dz, b.min, b.max, best ? best.t : maxT);
      if (hit) {
        // A sight line only needs one blocker. Ballistics need the nearest face.
        if (anyHit) return hit;
        best = { ...hit, solid: b };
      }
    }
    // Clip each segment against the actual slope, including segments starting
    // inside the ramp bounds but above the surface.
    for (const r of this.ramps) {
      const limit = best ? best.t : maxT;
      const hit = rayBox(ox, oy, oz, dx, dy, dz, r.min, r.max, limit);
      if (!hit || !r.bulletBlock) continue;
      const ax = r.axis === 'x' ? 0 : 2;
      const slope = r.dir * (r.highY-r.lowY)/(r.max[ax]-r.min[ax]);
      const sx = ax === 0 ? slope : 0, sz = ax === 2 ? slope : 0;
      const h0 = r.dir > 0 ? r.lowY : r.highY;
      const above = oy-h0-sx*(ox-r.min[0])-sz*(oz-r.min[2]);
      const approach = dx*sx+dz*sz-dy;
      if (above - hit.t * approach < -1e-6) {
        if (hit.nx || hit.ny || hit.nz) best = { ...hit, solid:r };
        continue;
      }
      if (approach <= 1e-7) continue;
      const t = above / approach;
      if (t < 0 || t > limit || rampHeightAt(r,ox+dx*t,oz+dz*t) == null) continue;
      const inv = 1 / Math.hypot(1, slope);
      best = { t, nx:-sx*inv, ny:inv, nz:-sz*inv, solid:r };
    }
    return best;
  }

  /** Line of sight check between two world points. */
  hasLineOfSight(x0, y0, z0, x1, y1, z1) {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1e-4) return true;
    const hit = this.raycastWorld(x0, y0, z0, dx / dist, dy / dist, dz / dist, dist - 0.05, true);
    return !hit;
  }

  /** Eye world position of a soldier. */
  eyePos(s) {
    const eh = (s.crouched || s.slideTimer > 0) ? CROUCH_EYE : STAND_EYE;
    return [s.x, s.y + eh, s.z];
  }

  /** Forward unit vector from yaw & pitch (yaw=0 looks along -Z, +yaw turns left). */
  lookDir(yaw, pitch) {
    const cp = Math.cos(pitch);
    return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
  }

  /** Step one deterministic 60 Hz tick. inputs[id] = { fwd, strafe, yaw, pitch, fire, ads, sprint, crouch, jump, reload, grenade, weapon }. */
  step(inputs) {
    if (this.over) return this.events.splice(0);
    const dt = STEP;
    this.tick++;
    this.time += dt;

    // 1. Update soldiers
    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      const inp = inputs[i] || {};
      if (!s.alive) {
        s.respawnTimer -= dt;
        if (s.respawnTimer <= 0) this.spawnSoldier(s);
        continue;
      }
      this.stepSoldier(s, inp, dt);
    }

    // 2. Step projectiles (true paintball ballistics!)
    this.stepProjectiles(dt);

    // 3. Step bouncing paint grenades
    this.stepGrenades(dt);

    // 4. Conquest capture zones & ticket bleed
    if (this.mode === 'conquest') this.stepFlags(dt);

    // 5. Check match end conditions
    if (this.mode === 'conquest') {
      if (this.tickets[0] <= 0 || this.tickets[1] <= 0) {
        this.over = true;
        this.winner = this.tickets[0] > this.tickets[1] ? 0 : (this.tickets[1] > this.tickets[0] ? 1 : -1);
      } else if (this.time >= this.timeLimit) {
        this.over = true;
        this.winner = this.tickets[0] > this.tickets[1] ? 0 : (this.tickets[1] > this.tickets[0] ? 1 : -1);
      }
    } else if (this.mode === 'tdm') {
      if (this.kills[0] >= this.targetKills || this.kills[1] >= this.targetKills || this.time >= this.timeLimit) {
        this.over = true;
        this.winner = this.kills[0] > this.kills[1] ? 0 : (this.kills[1] > this.kills[0] ? 1 : -1);
      }
    }
    if (this.over) {
      this.emit({ type: 'gameover', winner: this.winner, tickets: [...this.tickets], kills: [...this.kills] });
    }

    return this.events.splice(0);
  }

  stepSoldier(s, inp, dt) {
    if (typeof inp.yaw === 'number') s.yaw = inp.yaw;
    if (typeof inp.pitch === 'number') s.pitch = Math.max(-1.42, Math.min(1.42, inp.pitch));
    if (typeof inp.weapon === 'number' && inp.weapon >= 0) this.selectWeapon(s, inp.weapon);

    // Timers & passive recovery
    s.spawnGrace = Math.max(0, s.spawnGrace - dt);
    s.fireCd = Math.max(0, s.fireCd - dt);
    s.grenadeCd = Math.max(0, s.grenadeCd - dt);
    s.slideCooldown = Math.max(0, s.slideCooldown - dt);
    s.hitFlash = Math.max(0, s.hitFlash - dt * 2.8);
    s.muzzleFlash = Math.max(0, s.muzzleFlash - dt * 16);
    s.recoilPitch *= Math.exp(-12 * dt);
    s.recoilYaw *= Math.exp(-12 * dt);

    // Health regeneration out of combat (after 4.5s)
    if (s.regenDelay > 0) s.regenDelay -= dt;
    else if (s.hp < s.maxHp) s.hp = Math.min(s.maxHp, s.hp + 16 * dt);

    // Reloading
    const w = WEAPONS[s.weaponIdx];
    if (s.reloadTimer > 0) {
      s.reloadTimer -= dt;
      if (s.reloadTimer <= 0) {
        s.reloadTimer = 0;
        s.ammo = w.mag;
        this.emit({ type: 'reloaded', id: s.id });
      }
    } else if ((inp.reload && s.ammo < w.mag) || (s.ammo <= 0 && inp.fire)) {
      s.reloadTimer = w.reload;
      this.emit({ type: 'reload', id: s.id, x: s.x, y: s.y + 1, z: s.z, duration: w.reload });
    }

    // ADS state
    s.ads = !!inp.ads && s.reloadTimer <= 0 && s.slideTimer <= 0;
    s.adsBlend += ((s.ads ? 1 : 0) - s.adsBlend) * Math.min(1, dt * 14);

    // Desired movement vector
    const fwdIn = Math.max(-1, Math.min(1, inp.fwd || 0));
    const strIn = Math.max(-1, Math.min(1, inp.strafe || 0));
    const fX = -Math.sin(s.yaw), fZ = -Math.cos(s.yaw);
    const rX =  Math.cos(s.yaw), rZ = -Math.sin(s.yaw);
    let mx = fX * fwdIn + rX * strIn;
    let mz = fZ * fwdIn + rZ * strIn;
    const mLen = Math.hypot(mx, mz);
    if (mLen > 1) { mx /= mLen; mz /= mLen; }

    // Tactical crouch-slide trigger!
    const wantSprint = !!inp.sprint && fwdIn > 0.25 && !s.ads && !inp.fire && s.stamina > 0.08;
    if (inp.crouch && s.grounded && s.slideTimer <= 0 && s.slideCooldown <= 0 && Math.hypot(s.vx, s.vz) > 5.4) {
      const spd = Math.hypot(s.vx, s.vz);
      s.slideTimer = 0.58;
      s.slideCooldown = 1.15;
      s.slideDirX = s.vx / spd;
      s.slideDirZ = s.vz / spd;
      s.crouched = true;
      this.emit({ type: 'slide', id: s.id, x: s.x, y: s.y, z: s.z, surface: s.lastSurface });
    }

    if (s.slideTimer > 0) {
      s.slideTimer -= dt;
      const slideSpd = 4.2 + 5.6 * Math.max(0, s.slideTimer / 0.58);
      s.vx = s.slideDirX * slideSpd;
      s.vz = s.slideDirZ * slideSpd;
      s.crouched = true;
      s.sprinting = false;
    } else {
      s.crouched = !!inp.crouch;
      s.sprinting = wantSprint && !s.crouched;
      if (s.sprinting) {
        s.stamina = Math.max(0, s.stamina - dt * 0.22);
        s.breath = Math.min(1, s.breath + dt * 0.45);
      } else {
        s.stamina = Math.min(1, s.stamina + dt * 0.28);
        s.breath = Math.max(0, s.breath - dt * 0.25);
      }
      const maxSpeed = s.crouched ? 2.75 : s.ads ? 3.2 : s.sprinting ? 7.5 : 5.0;
      const accel = s.grounded ? 42 : 14;
      const targetVx = mx * maxSpeed;
      const targetVz = mz * maxSpeed;
      const k = Math.min(1, accel * dt);
      s.vx += (targetVx - s.vx) * k;
      s.vz += (targetVz - s.vz) * k;
    }

    // Jump
    if (inp.jump && s.grounded) {
      s.vy = JUMP_V;
      s.grounded = false;
      s.slideTimer = 0;
      this.emit({ type: 'jump', id: s.id, x: s.x, y: s.y, z: s.z });
    }
    s.vy -= GRAVITY * dt;

    // Integrate & resolve collisions
    s.prevX = s.x; s.prevY = s.y; s.prevZ = s.z;
    const landedSpeed = s.grounded ? 0 : -s.vy;
    const h = s.crouched ? CROUCH_H : STAND_H;
    this.moveSoldier(s, h, dt);

    // Distance-measured footsteps (Afterlight principle: stops when pushing into a wall!)
    const moved = Math.hypot(s.x - s.prevX, s.z - s.prevZ);
    s.lastSurface = surfaceAt(this.arena, s.x, s.y, s.z);
    if (s.grounded && landedSpeed > 3) {
      s.stepDist = 0;
      this.emit({ type: 'land', id: s.id, x: s.x, y: s.y, z: s.z, surface: s.lastSurface, speed: landedSpeed });
    }
    if (s.grounded && moved > 0.002 && s.slideTimer <= 0) {
      s.stepDist += moved;
      s.walkPhase += moved * 2.5;
      const stride = s.sprinting ? 2.15 : s.crouched ? 1.55 : 1.85;
      if (s.stepDist >= stride) {
        s.stepDist -= stride;
        this.emit({ type: 'step', id: s.id, x: s.x, y: s.y, z: s.z, surface: s.lastSurface, sprint: s.sprinting, crouch: s.crouched });
      }
    }

    // Firing paintball marker
    const fireDown = !!inp.fire;
    const canTrigger = w.auto ? fireDown : (fireDown && !s.fireWasDown);
    s.fireWasDown = fireDown;
    if (canTrigger && s.fireCd <= 0 && s.reloadTimer <= 0 && s.ammo > 0) {
      this.fireWeapon(s, w);
    }

    // Throwing Paint Grenade
    const grenDown = !!inp.grenade;
    if (grenDown && !s.grenadeWasDown && s.grenades > 0 && s.grenadeCd <= 0) {
      this.throwGrenade(s);
    }
    s.grenadeWasDown = grenDown;
  }

  moveSoldier(s, h, dt) {
    // Horizontal movement separated by X then Z with auto step-up (0.42m for ramps/curbs)
    const stepUp = 0.42;

    const resolveAxis = (axis) => {
      if (axis === 0) s.x += s.vx * dt;
      else s.z += s.vz * dt;
      // Keep inside arena bounds
      if (s.x < -35.5) { s.x = -35.5; s.vx = 0; }
      if (s.x >  35.5) { s.x =  35.5; s.vx = 0; }
      if (s.z < -25.2) { s.z = -25.2; s.vz = 0; }
      if (s.z >  25.2) { s.z =  25.2; s.vz = 0; }

      for (const b of this.boxes) {
        if (s.y + h <= b.min[1] + 0.02 || s.y >= b.max[1] - 0.02) continue;
        if (s.x + PLAYER_R > b.min[0] && s.x - PLAYER_R < b.max[0] &&
            s.z + PLAYER_R > b.min[2] && s.z - PLAYER_R < b.max[2]) {
          // Step-up check for low curbs / catwalk deck transition
          if (b.max[1] - s.y <= stepUp && s.vy <= 0.5) {
            s.y = b.max[1];
            continue;
          }
          if (axis === 0) {
            if (s.vx > 0) s.x = b.min[0] - PLAYER_R;
            else if (s.vx < 0) s.x = b.max[0] + PLAYER_R;
            else s.x = (Math.abs(s.x - b.min[0]) < Math.abs(s.x - b.max[0])) ? (b.min[0] - PLAYER_R) : (b.max[0] + PLAYER_R);
            s.vx = 0;
          } else {
            if (s.vz > 0) s.z = b.min[2] - PLAYER_R;
            else if (s.vz < 0) s.z = b.max[2] + PLAYER_R;
            else s.z = (Math.abs(s.z - b.min[2]) < Math.abs(s.z - b.max[2])) ? (b.min[2] - PLAYER_R) : (b.max[2] + PLAYER_R);
            s.vz = 0;
          }
        }
      }
    };

    resolveAxis(0);
    resolveAxis(1);

    // Vertical movement + ground/ramp landing
    s.y += s.vy * dt;
    s.grounded = false;

    // Ground slab at y=0
    let floorY = 0;
    // Check boxes supporting feet or hitting head
    for (const b of this.boxes) {
      if (s.x + PLAYER_R <= b.min[0] + 0.01 || s.x - PLAYER_R >= b.max[0] - 0.01) continue;
      if (s.z + PLAYER_R <= b.min[2] + 0.01 || s.z - PLAYER_R >= b.max[2] - 0.01) continue;
      // Landing on top of a box
      if (s.vy <= 0 && s.y >= b.max[1] - 0.55 && s.y <= b.max[1] + 0.08) {
        if (b.max[1] > floorY) floorY = b.max[1];
      }
      // Hitting ceiling
      if (s.vy > 0 && s.y + h > b.min[1] && s.y < b.min[1]) {
        s.y = b.min[1] - h;
        s.vy = 0;
      }
    }
    // Check sloped ramps!
    for (const r of this.ramps) {
      const rh = rampHeightAt(r, s.x, s.z);
      if (rh != null && s.y >= rh - 0.65 && s.y <= rh + 0.55 && s.vy <= 1.2) {
        if (rh > floorY) floorY = rh;
      }
    }

    if (s.y <= floorY) {
      s.y = floorY;
      s.vy = 0;
      s.grounded = true;
    }

    // Soft separation between soldiers so bots never stack on top of each other
    for (let j = 0; j < this.soldiers.length; j++) {
      const o = this.soldiers[j];
      if (o === s || !o.alive || Math.abs(o.y - s.y) > 1.5) continue;
      const dx = s.x - o.x, dz = s.z - o.z;
      const d = Math.hypot(dx, dz);
      const minD = PLAYER_R * 1.85;
      if (d > 1e-4 && d < minD) {
        const push = (minD - d) * 0.4;
        s.x += (dx / d) * push;
        s.z += (dz / d) * push;
      }
    }
  }

  fireWeapon(s, w) {
    s.ammo--;
    s.shotsFired++;
    s.spawnGrace = 0;
    s.fireCd = 60 / w.rpm;
    s.muzzleFlash = 1;

    const [ex, ey, ez] = this.eyePos(s);
    const spread = (s.ads ? w.spreadAds : w.spreadHip) * (s.grounded ? 1 : 1.75) * (s.sprinting ? 1.5 : 1);
    const sx = (this.rng() - 0.5) * 2 * spread;
    const sy = (this.rng() - 0.5) * 2 * spread;
    const [dx, dy, dz] = this.lookDir(s.yaw + sx + s.recoilYaw, Math.max(-1.45, Math.min(1.45, s.pitch + sy + s.recoilPitch)));

    // Start the swept segment inside the player's collision radius so the
    // first step also tests cover directly in front of the muzzle.
    const ox = ex + dx * .12;
    const oy = ey + dy * .12 - (s.ads ? .024 : .065);
    const oz = ez + dz * .12;

    const projectileId = this.nextProjId++;
    this.projectiles.push({
      id: projectileId,
      owner: s.id,
      team: s.team,
      weaponIdx: s.weaponIdx,
      x: ox, y: oy, z: oz,
      px: ox, py: oy, pz: oz,
      vx: dx * w.speed,
      vy: dy * w.speed,
      vz: dz * w.speed,
      gravity: w.gravity,
      drag: w.drag,
      damage: w.damage,
      headMult: w.headMult,
      life: 2.2,
    });

    // Apply crisp recoil kick
    s.recoilPitch = Math.min(0.14, s.recoilPitch + w.recoil * (s.ads ? 0.65 : 1.0));
    s.recoilYaw += (this.rng() - 0.5) * w.recoil * 0.55;

    this.emit({ type: 'fire', id: s.id, projectileId, team: s.team, weaponIdx: s.weaponIdx, x: ox, y: oy, z: oz, dx, dy, dz });
  }

  throwGrenade(s) {
    s.grenades--;
    s.spawnGrace = 0;
    s.grenadeCd = 0.85;
    const [ex, ey, ez] = this.eyePos(s);
    const [dx, dy, dz] = this.lookDir(s.yaw, Math.min(1.2, s.pitch + 0.18));
    const speed = 17.5;
    this.grenades.push({
      id: this.nextProjId++,
      owner: s.id,
      team: s.team,
      x: ex + dx * .18, y: ey + dy * .18, z: ez + dz * .18,
      vx: dx * speed + s.vx * 0.3,
      vy: dy * speed + 2.4,
      vz: dz * speed + s.vz * 0.3,
      fuse: 1.65,
    });
    this.emit({ type: 'grenade_throw', id: s.id, team: s.team, x: ex, y: ey, z: ez });
  }

  stepProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) { this.projectiles.splice(i, 1); continue; }

      p.px = p.x; p.py = p.y; p.pz = p.z;
      const damp = Math.max(0, 1 - p.drag * dt * 10);
      p.vx *= damp; p.vz *= damp;
      p.vy = p.vy * damp - p.gravity * dt;

      const stepX = p.vx * dt, stepY = p.vy * dt, stepZ = p.vz * dt;
      const segLen = Math.hypot(stepX, stepY, stepZ);
      if (segLen < 1e-6) continue;
      const dirX = stepX / segLen, dirY = stepY / segLen, dirZ = stepZ / segLen;

      // 1) World geometry hit
      const wHit = this.raycastWorld(p.px, p.py, p.pz, dirX, dirY, dirZ, segLen);
      let maxT = wHit ? wHit.t : segLen;

      // 2) Enemy soldier hit (closest along segment before world hit)
      let hitSoldier = null, hitHead = false, bestST = maxT;
      for (const s of this.soldiers) {
        if (!s.alive || s.team === p.team) continue;
        const h = (s.crouched || s.slideTimer > 0) ? CROUCH_H : STAND_H;
        const headY = s.y + h - 0.18;
        // Quick bounding cylinder check in XZ
        const cx = s.x - p.px, cz = s.z - p.pz;
        const tProj = Math.max(0, Math.min(bestST, cx * dirX + cz * dirZ));
        const qx = p.px + dirX * tProj, qy = p.py + dirY * tProj, qz = p.pz + dirZ * tProj;
        const dHead = Math.hypot(qx - s.x, qy - headY, qz - s.z);
        if (dHead <= 0.27 && tProj < bestST) {
          bestST = tProj; hitSoldier = s; hitHead = true; continue;
        }
        const dXZ = Math.hypot(qx - s.x, qz - s.z);
        if (dXZ <= 0.44 && qy >= s.y && qy <= s.y + h && tProj < bestST) {
          bestST = tProj; hitSoldier = s; hitHead = false;
        }
      }

      // The closest point must actually pass the listener before a wall or a tag ends the flight.
      const ear = this.soldiers[0];
      if (!p.passed && ear.alive && ear.team !== p.team && hitSoldier !== ear) {
        const ey = ear.y + (ear.crouched || ear.slideTimer > 0 ? CROUCH_EYE : STAND_EYE);
        const t = (ear.x - p.px)*dirX + (ey - p.py)*dirY + (ear.z - p.pz)*dirZ;
        if (t >= 0 && t < bestST) {
          p.passed = true;
          const x = p.px + dirX*t, y = p.py + dirY*t, z = p.pz + dirZ*t;
          const distance = Math.hypot(x - ear.x, y - ey, z - ear.z);
          if (distance < 2.35 && this.hasLineOfSight(ear.x, ey, ear.z, x, y, z)) {
            this.emit({ type: 'flyby', x, y, z, dx: dirX, dz: dirZ, distance });
          }
        }
      }

      if (hitSoldier) {
        const hx = p.px + dirX * bestST, hy = p.py + dirY * bestST, hz = p.pz + dirZ * bestST;
        const dmg = Math.round(p.damage * (hitHead ? p.headMult : 1));
        this.applyDamage(p.owner, hitSoldier, dmg, hitHead, hx, hy, hz, p.team, 'marker');
        this.projectiles.splice(i, 1);
      } else if (wHit) {
        const hx = p.px + dirX * wHit.t, hy = p.py + dirY * wHit.t, hz = p.pz + dirZ * wHit.t;
        this.emit({
          type: 'splat', projectileId: p.id,
          dx: dirX, dy: dirY, dz: dirZ,
          solidId: wHit.solid.id,
          x: hx, y: hy, z: hz,
          nx: wHit.nx, ny: wHit.ny, nz: wHit.nz,
          material: wHit.solid.id.startsWith('floor_') ? surfaceAt(this.arena, hx, hy, hz) : wHit.solid.mat,
          owner: p.owner,
          team: p.team,
          size: 0.34 + this.rng() * 0.24,
        });
        this.projectiles.splice(i, 1);
      } else {
        p.x = p.px + stepX;
        p.y = p.py + stepY;
        p.z = p.pz + stepZ;
        if (p.y < -0.5) this.projectiles.splice(i, 1);
      }
    }
  }

  stepGrenades(dt) {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;
      g.vy -= GRAVITY * 0.85 * dt;
      const sx = g.vx * dt, sy = g.vy * dt, sz = g.vz * dt;
      const dist = Math.hypot(sx, sy, sz);
      if (dist > 1e-5) {
        const hit = this.raycastWorld(g.x, g.y, g.z, sx / dist, sy / dist, sz / dist, dist + 0.12);
        if (hit) {
          const vn = g.vx * hit.nx + g.vy * hit.ny + g.vz * hit.nz;
          g.vx = (g.vx - 1.55 * vn * hit.nx) * 0.72;
          g.vy = (g.vy - 1.55 * vn * hit.ny) * 0.72;
          g.vz = (g.vz - 1.55 * vn * hit.nz) * 0.72;
          g.x += hit.nx * 0.12; g.y += hit.ny * 0.12; g.z += hit.nz * 0.12;
          if (Math.abs(vn) > 1.2) this.emit({ type: 'grenade_bounce', x: g.x, y: g.y, z: g.z, speed: Math.abs(vn) });
        } else {
          g.x += sx; g.y += sy; g.z += sz;
        }
      }
      if (g.y < 0.12) {
        g.y = 0.12;
        if (Math.abs(g.vy) > 1.2) this.emit({ type: 'grenade_bounce', x: g.x, y: g.y, z: g.z, speed: Math.abs(g.vy) });
        g.vy = -g.vy * 0.42;
        g.vx *= 0.76; g.vz *= 0.76;
      }

      if (g.fuse <= 0) {
        // Detonate Paint Grenade!
        this.emit({ type: 'grenade_boom', x: g.x, y: g.y, z: g.z, team: g.team, owner: g.owner });
        // Spray surrounding world surfaces with dramatic paint splatters
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2 + this.rng() * 0.4;
          const elev = -0.35 + this.rng() * 0.9;
          const dx = Math.cos(a) * Math.cos(elev), dy = Math.sin(elev), dz = Math.sin(a) * Math.cos(elev);
          const hit = this.raycastWorld(g.x, g.y + 0.25, g.z, dx, dy, dz, 5.2);
          if (hit) {
            this.emit({
              type: 'splat', solidId: hit.solid.id,
              x: g.x + dx * hit.t, y: g.y + 0.25 + dy * hit.t, z: g.z + dz * hit.t,
              nx: hit.nx, ny: hit.ny, nz: hit.nz,
              team: g.team, size: 0.55 + this.rng() * 0.45,
            });
          }
        }
        const floor = this.raycastWorld(g.x, g.y, g.z, 0,-1,0,5.2);
        if (floor) this.emit({ type:'splat', x:g.x, y:g.y-floor.t, z:g.z,
          nx:floor.nx, ny:floor.ny, nz:floor.nz, team:g.team, size:1.35 });

        // Splash damage to enemy soldiers in 5.8m radius with LoS
        for (const s of this.soldiers) {
          if (!s.alive || s.team === g.team) continue;
          const d = Math.hypot(s.x - g.x, s.y + 0.9 - g.y, s.z - g.z);
          if (d < 5.8 && this.hasLineOfSight(g.x, g.y + 0.3, g.z, s.x, s.y + 1.0, s.z)) {
            const dmg = Math.round(115 * (1 - d / 6.2));
            this.applyDamage(g.owner, s, dmg, false, s.x, s.y + 1.0, s.z, g.team, 'grenade');
          }
        }
        this.grenades.splice(i, 1);
      }
    }
  }

  applyDamage(attackerId, victim, dmg, headshot, hx, hy, hz, team, via) {
    const attacker = this.soldiers[attackerId];
    if (attacker && via === 'marker') attacker.shotsHit++;
    victim.hp = Math.max(0, victim.hp - dmg);
    victim.hitFlash = 1;
    victim.paintHits++;
    victim.regenDelay = 4.5;
    victim.lastAttacker = attackerId;

    const killed = victim.hp <= 0;
    this.emit({
      type: 'hit',
      shooter: attackerId,
      victim: victim.id,
      headshot,
      damage: dmg,
      killed,
      x: hx, y: hy, z: hz,
      team,
      via,
    });

    if (killed) {
      victim.alive = false;
      victim.deaths++;
      victim.respawnTimer = 3.2;
      this.kills[team]++;
      if (this.mode === 'conquest') this.tickets[victim.team] = Math.max(0, this.tickets[victim.team] - 1);
      if (attacker) {
        attacker.kills++;
        if (headshot) attacker.headshots++;
        attacker.score += headshot ? 150 : 100;
      }
      const entry = {
        time: this.time,
        killer: attacker ? attacker.name : 'Paint',
        killerTeam: team,
        victim: victim.name,
        victimTeam: victim.team,
        headshot,
        via,
      };
      this.killFeed.unshift(entry);
      if (this.killFeed.length > 5) this.killFeed.pop();
      this.emit({ type: 'kill', ...entry, killerId: attackerId, victimId: victim.id });
    }
  }

  stepFlags(dt) {
    let owned0 = 0, owned1 = 0;
    for (const f of this.flags) {
      let c0 = 0, c1 = 0;
      for (const s of this.soldiers) {
        if (!s.alive) continue;
        const d = Math.hypot(s.x - f.x, s.z - f.z);
        if (d <= f.radius && Math.abs(s.y - f.y) < 3.0) {
          if (s.team === 0) c0++;
          else c1++;
        }
      }
      f.contested = c0 > 0 && c1 > 0;
      f.cappingTeam = -1;
      if (!f.contested && (c0 > 0 || c1 > 0)) {
        const diff = c1 - c0; // negative -> Team 0 Cobalt, positive -> Team 1 Ember
        const rate = Math.sign(diff) * (0.14 + Math.min(3, Math.abs(diff)) * 0.055);
        const prevOwner = f.owner;
        f.cappingTeam = diff < 0 ? 0 : 1;
        f.progress = Math.max(-1, Math.min(1, f.progress + rate * dt));
        if (f.progress <= -0.999) f.owner = 0;
        else if (f.progress >= 0.999) f.owner = 1;
        else if (Math.abs(f.progress) < 0.05) f.owner = -1;
        if (f.owner !== prevOwner && f.owner >= 0) {
          // Award capture score & grenade refill to soldiers inside!
          for (const s of this.soldiers) {
            if (s.alive && s.team === f.owner && Math.hypot(s.x - f.x, s.z - f.z) <= f.radius + 1) {
              s.captures++;
              s.score += 200;
              s.grenades = Math.min(2, s.grenades + 1);
            }
          }
          this.emit({ type: 'flag_cap', flag: f.id, name: f.name, team: f.owner, x: f.x, z: f.z });
        }
      }
      if (f.owner === 0) owned0++;
      if (f.owner === 1) owned1++;
    }

    // Battlefield-style Conquest ticket bleed when one squad holds majority flags!
    this.bleedAcc += dt;
    if (this.bleedAcc >= 2.2) {
      this.bleedAcc -= 2.2;
      if (owned0 > owned1) this.tickets[1] = Math.max(0, this.tickets[1] - (owned0 - owned1));
      else if (owned1 > owned0) this.tickets[0] = Math.max(0, this.tickets[0] - (owned1 - owned0));
    }
  }
}
