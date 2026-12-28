// Tactical AI controller for Chromafront squadmates & opponents (and ?autoplay / gallery portal).
// Zero DOM, zero Math.random: uses deterministic RNG and the arena's waypoint/cover graph to
// push Conquest objectives, flank via the catwalk & loading platform, peek from cover, lead
// moving targets with gravity-compensated paintball ballistics, and lob paint grenades.
import { WEAPONS } from './rules.js';

function makeRng(seed) {
  let a = (seed >>> 0) || 7;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Build static adjacency list over arena.waypoints using line-of-sight & height checks. */
export function buildNavGraph(match) {
  const wps = match.arena.waypoints;
  const adj = wps.map(() => []);
  for (let i = 0; i < wps.length; i++) {
    for (let j = i + 1; j < wps.length; j++) {
      const a = wps[i], b = wps[j];
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      // Max link distance 15m, allow catwalk/platform ramp vertical transitions
      if (d > 15.5) continue;
      if (Math.abs(dy) > 4.2) continue;
      if (Math.abs(dy) > 0.6 && Math.abs(a.x - b.x) > 3.2) continue; // stay aligned with ramps
      const midY = Math.max(a.y, b.y) + 0.9;
      if (!match.hasLineOfSight(a.x, a.y + 0.9, a.z, b.x, b.y + 0.9, b.z)) continue;
      if (Math.abs(dy) < 0.5 && !match.hasLineOfSight(a.x, midY, a.z, b.x, midY, b.z)) continue;
      const cost = Math.hypot(dx, dy * 1.5, dz);
      adj[i].push({ to: j, cost });
      adj[j].push({ to: i, cost });
    }
  }
  return { wps, adj };
}

function nearestWaypoint(nav, x, y, z) {
  let best = 0, bestD = 1e9;
  for (let i = 0; i < nav.wps.length; i++) {
    const w = nav.wps[i];
    const d = (w.x - x) ** 2 + (w.z - z) ** 2 + ((w.y - y) * 2.5) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

function findPath(nav, start, goal) {
  if (start === goal) return [goal];
  const n = nav.wps.length;
  const dist = new Float32Array(n).fill(1e9);
  const prev = new Int16Array(n).fill(-1);
  const vis = new Uint8Array(n);
  dist[start] = 0;

  for (let step = 0; step < n; step++) {
    let u = -1, best = 1e9;
    for (let i = 0; i < n; i++) if (!vis[i] && dist[i] < best) { best = dist[i]; u = i; }
    if (u < 0 || u === goal) break;
    vis[u] = 1;
    for (const e of nav.adj[u]) {
      const nd = dist[u] + e.cost;
      if (nd < dist[e.to]) { dist[e.to] = nd; prev[e.to] = u; }
    }
  }
  if (prev[goal] < 0) return [goal];
  const path = [];
  for (let cur = goal; cur >= 0 && cur !== start; cur = prev[cur]) path.push(cur);
  path.reverse();
  return path;
}

export class SquadAI {
  constructor(match, seed = 99) {
    this.match = match;
    this.nav = buildNavGraph(match);
    this.rng = makeRng(seed);
    this.brains = match.soldiers.map((s) => ({
      id: s.id,
      path: [],
      goalWp: -1,
      replanT: this.rng() * 0.8,
      strafeDir: this.rng() < 0.5 ? -1 : 1,
      strafeT: 0.6 + this.rng() * 1.2,
      burstT: 0,
      burstOn: true,
      targetId: -1,
      targetSeenT: 0,
      stuckT: 0,
      lastX: s.x, lastZ: s.z,
    }));
  }

  /** Compute tactical input for soldier index `id` on this 60 Hz tick. */
  inputFor(id, dt) {
    const m = this.match;
    const s = m.soldiers[id];
    const b = this.brains[id];
    if (!s || !s.alive) return {};

    b.replanT -= dt;
    b.strafeT -= dt;
    b.burstT -= dt;

    // Stuck detection
    if (Math.hypot(s.x - b.lastX, s.z - b.lastZ) < 0.015) b.stuckT += dt;
    else b.stuckT = 0;
    b.lastX = s.x; b.lastZ = s.z;

    if (b.strafeT <= 0) {
      b.strafeDir = -b.strafeDir;
      b.strafeT = 0.7 + this.rng() * 1.4;
    }
    if (b.burstT <= 0) {
      b.burstOn = !b.burstOn;
      b.burstT = b.burstOn ? (0.45 + this.rng() * 0.75) : (0.16 + this.rng() * 0.25);
    }

    // 1. Scan for visible enemy soldiers
    const [ex, ey, ez] = m.eyePos(s);
    let bestEnemy = null, bestScore = 1e9;
    for (const o of m.soldiers) {
      if (!o.alive || o.team === s.team || o.spawnGrace > 0) continue;
      const dist = Math.hypot(o.x - s.x, o.y - s.y, o.z - s.z);
      if (dist > 48) continue;
      if (m.hasLineOfSight(ex, ey, ez, o.x, o.y + 1.25, o.z)) {
        const sc = dist + (o.id === b.targetId ? -6 : 0);
        if (sc < bestScore) { bestScore = sc; bestEnemy = o; }
      }
    }

    // 2. Pick strategic objective waypoint when path empty or replan timer expired
    if (b.replanT <= 0 || b.path.length === 0 || b.stuckT > 0.7) {
      b.replanT = 2.4 + this.rng() * 2.2;
      b.stuckT = 0;
      const curWp = nearestWaypoint(this.nav, s.x, s.y, s.z);
      let goalWp = curWp;

      if (m.mode === 'conquest') {
        // Prefer unowned or contested flags, weighted by proximity + role diversity
        const cands = m.flags.map((f, fi) => {
          const d = Math.hypot(f.x - s.x, f.z - s.z);
          let pri = f.owner !== s.team ? 38 : (f.contested ? 44 : 12);
          // Spread squad across lanes A, B, C based on soldier id
          if (fi === (s.id % 3)) pri += 14;
          return { fi, score: pri - d * 0.45 + this.rng() * 10 };
        });
        cands.sort((a, b2) => b2.score - a.score);
        const flagIdx = cands[0].fi;
        const goal = m.flags[flagIdx];
        const pushPoint = goal.owner !== s.team && this.rng() < .8;
        const flagWps = this.nav.wps.filter(w => w.flag === flagIdx &&
          (!pushPoint || Math.hypot(w.x-goal.x, w.z-goal.z) < goal.radius));
        if (flagWps.length) {
          goalWp = flagWps[Math.floor(this.rng() * flagWps.length)].id;
        }
      } else {
        // Elimination: hunt toward an enemy or midfield cover
        const enemies = m.soldiers.filter((o) => o.alive && o.team !== s.team);
        if (enemies.length && this.rng() < 0.7) {
          const e = enemies[Math.floor(this.rng() * enemies.length)];
          goalWp = nearestWaypoint(this.nav, e.x, e.y, e.z);
        } else {
          goalWp = Math.floor(this.rng() * this.nav.wps.length);
        }
      }
      b.goalWp = goalWp;
      b.path = findPath(this.nav, curWp, goalWp);
    }

    // Advance along waypoint path
    let moveX = 0, moveZ = 0;
    if (b.path.length > 0) {
      const wp = this.nav.wps[b.path[0]];
      const dx = wp.x - s.x, dz = wp.z - s.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.8) {
        b.path.shift();
      } else {
        moveX = dx / dist;
        moveZ = dz / dist;
      }
    }

    // 3. Aiming & Combat
    let desiredYaw = s.yaw;
    let desiredPitch = 0;
    let fire = false;
    let ads = false;
    let grenade = false;
    let crouch = false;
    let sprint = false;
    let jump = b.stuckT > 0.45;

    if (bestEnemy) {
      if (bestEnemy.id !== b.targetId) b.targetSeenT = 0;
      b.targetId = bestEnemy.id;
      b.targetSeenT += dt;
      const w = WEAPONS[s.weaponIdx];
      const dx = bestEnemy.x - ex;
      const dz = bestEnemy.z - ez;
      const horiz = Math.hypot(dx, dz);
      const flightT = horiz / w.speed;
      // Predictive lead + gravity arc compensation!
      const tx = bestEnemy.x + bestEnemy.vx * flightT * 0.72;
      const ty = bestEnemy.y + 1.18 + 0.5 * w.gravity * flightT * flightT;
      const tz = bestEnemy.z + bestEnemy.vz * flightT * 0.72;

      const aimDx = tx - ex, aimDy = ty - ey, aimDz = tz - ez;
      const aimHoriz = Math.hypot(aimDx, aimDz);
      const jitter = m.diff.aimErr * (s.isHuman ? 0.55 : 1.0);
      desiredYaw = Math.atan2(-aimDx, -aimDz) + Math.sin(m.time * 3.7 + s.id) * jitter;
      desiredPitch = Math.atan2(aimDy, Math.max(0.1, aimHoriz)) + Math.cos(m.time * 2.9 + s.id) * jitter * 0.6;

      ads = horiz > 12;
      crouch = s.hp < 50 || (horiz > 18 && b.burstOn);
      const yawErr = Math.abs(wrapAngle(desiredYaw - s.yaw));
      const ready = b.targetSeenT >= (s.isHuman ? 0.12 : m.diff.react);
      if (ready && yawErr < 0.24 && (b.burstOn || horiz < 10)) {
        fire = w.auto ? true : (m.tick % 14 === 0);
      }
      // Throw paint grenade when enemy is clustered or at mid range
      if (s.grenades > 0 && s.grenadeCd <= 0 && horiz > 8 && horiz < 22 && this.rng() < 0.004) {
        grenade = true;
      }
    } else {
      b.targetSeenT = 0;
      if (Math.hypot(moveX, moveZ) > 0.1) {
        desiredYaw = Math.atan2(-moveX, -moveZ);
        sprint = s.stamina > 0.25 && s.reloadTimer <= 0;
      }
    }

    // Smooth angular turn
    const turnRate = (bestEnemy ? 9.5 : 6.0) * dt;
    const dYaw = wrapAngle(desiredYaw - s.yaw);
    const yaw = s.yaw + Math.max(-turnRate, Math.min(turnRate, dYaw));
    const pitch = s.pitch + Math.max(-turnRate, Math.min(turnRate, desiredPitch - s.pitch));

    // Convert desired world move vector into local fwd/strafe
    const fX = -Math.sin(yaw), fZ = -Math.cos(yaw);
    const rX =  Math.cos(yaw), rZ = -Math.sin(yaw);
    let fwd = moveX * fX + moveZ * fZ;
    let strafe = moveX * rX + moveZ * rZ;

    // Combat strafing when engaging an enemy
    if (bestEnemy) {
      const dist = Math.hypot(bestEnemy.x - s.x, bestEnemy.z - s.z);
      strafe = b.strafeDir * 0.82;
      fwd = dist > 20 ? 0.5 : (dist < 7 ? -0.45 : 0.08);
    }

    return {
      fwd, strafe, yaw, pitch, fire, ads, sprint, crouch, jump, grenade,
      reload: !bestEnemy && s.ammo < WEAPONS[s.weaponIdx].mag * 0.35,
    };
  }
}
