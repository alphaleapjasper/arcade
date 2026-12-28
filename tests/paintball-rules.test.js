// Unit tests for Chromafront headless 60 Hz FPS simulation & AI (no browser).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildArena } from '../src/paintball/arena.js';
import { Match, STEP, WEAPONS } from '../src/paintball/rules.js';
import { SquadAI } from '../src/paintball/ai.js';

test('arena: deterministic lightmap atlas packing with zero out-of-bounds charts', () => {
  const a1 = buildArena();
  const a2 = buildArena();
  assert.equal(a1.quads.length, a2.quads.length);
  assert.ok(a1.quads.length > 200);
  assert.ok(a1.texelsPerMeter >= 5.0);
  for (let i = 0; i < a1.quads.length; i++) {
    const q = a1.quads[i];
    assert.deepEqual(q.rect, a2.quads[i].rect);
    assert.ok(q.rect.x >= 0 && q.rect.y >= 0 && q.rect.x + q.rect.w <= 1024 && q.rect.y + q.rect.h <= 1024);
  }
});

test('ballistics & hitboxes: paintball drops under gravity, hits walls and headshots', () => {
  const m = new Match({ seed: 11, mode: 'tdm', teamSize: 2 });
  const p0 = m.soldiers[0];
  const e0 = m.soldiers[2]; // enemy
  // Place player and enemy facing each other in clear courtyard lane
  p0.x = 0; p0.y = 0; p0.z = -8; p0.yaw = Math.PI; p0.pitch = 0;
  e0.x = 0; e0.y = 0; e0.z =  0; e0.hp = 100;
  // Switch to Valkyrie Marksman (index 1) and aim at head
  m.selectWeapon(p0, 1);
  p0.fireCd = 0;
  let hitEv = null;
  for (let t = 0; t < 30; t++) {
    const evs = m.step([{ yaw: Math.PI, pitch: 0.015, fire: t === 0, ads: true }, {}, {}, {}]);
    for (const ev of evs) if (ev.type === 'hit' && ev.victim === e0.id) hitEv = ev;
  }
  assert.ok(hitEv, 'expected marksman shot to hit enemy');
  assert.ok(hitEv.damage >= 68);
});

test('movement: footsteps stop when blocked by a wall and ramp climbs to catwalk', () => {
  const m = new Match({ seed: 5, mode: 'conquest', teamSize: 1 });
  const p = m.soldiers[0];
  // Push straight into North perimeter wall (z = -25.8)
  p.x = 0; p.y = 0; p.z = -25.2; p.yaw = 0; // yaw 0 faces -Z
  let steps = 0;
  for (let t = 0; t < 90; t++) {
    const evs = m.step([{ fwd: 1, yaw: 0, pitch: 0 }, {}]);
    for (const ev of evs) if (ev.type === 'step' && ev.id === 0) steps++;
  }
  assert.equal(steps, 0, 'pushing into a wall should not trigger footsteps');

  // Walk up north catwalk ramp (x=-15, z: -21.5 -> -13.0 rises 0 -> 3.7m)
  p.x = -15.0; p.y = 0; p.z = -21.0; p.yaw = Math.PI; // faces +Z
  for (let t = 0; t < 180; t++) {
    m.step([{ fwd: 1, sprint: true, yaw: Math.PI, pitch: 0 }, {}]);
  }
  assert.ok(p.y > 3.2, `expected soldier to climb onto catwalk (y=${p.y})`);
});

test('conquest: capturing flag awards capture & bleeds opponent tickets', () => {
  const m = new Match({ seed: 7, mode: 'conquest', teamSize: 1 });
  const p0 = m.soldiers[0];
  const e0 = m.soldiers[1];
  // Stand player 0 inside Flag B (0, 0) and park enemy far away
  p0.x = 0; p0.y = 0; p0.z = 0;
  e0.x = 24; e0.y = 0; e0.z = 22;
  let capped = false;
  for (let t = 0; t < 480; t++) {
    const evs = m.step([{}, {}]);
    for (const ev of evs) if (ev.type === 'flag_cap' && ev.flag === 'B') capped = true;
  }
  assert.ok(capped, 'Flag B should be captured by Cobalt');
  assert.equal(m.flags[1].owner, 0);
  assert.ok(m.tickets[1] < 120, 'Ember tickets should bleed when Cobalt holds Flag B');
});

test('determinism & full AI battle: identical seeds produce identical state and active combat', () => {
  const run = (seed) => {
    const m = new Match({ seed, mode: 'conquest', teamSize: 4 });
    const ai = new SquadAI(m, seed + 1);
    let totalSplats = 0, totalHits = 0;
    for (let t = 0; t < 1200; t++) { // 20 simulated seconds
      const inputs = m.soldiers.map((_, i) => ai.inputFor(i, STEP));
      const evs = m.step(inputs);
      for (const e of evs) {
        if (e.type === 'splat') totalSplats++;
        if (e.type === 'hit') totalHits++;
      }
    }
    return {
      tickets: m.tickets,
      kills: m.kills,
      totalSplats,
      totalHits,
      pos0: [m.soldiers[0].x, m.soldiers[0].y, m.soldiers[0].z],
    };
  };
  const a = run(123);
  const b = run(123);
  assert.deepEqual(a, b, 'simulation must be deterministic for the same seed');
  assert.ok(a.totalSplats > 20, `expected active paintball fire (splats=${a.totalSplats})`);
  assert.ok(a.totalHits > 0, `expected bots to land paintball hits (hits=${a.totalHits})`);
});

test('free roam stays solo, untimed and playable past the combat time limits', () => {
  const m = new Match({mode: 'roam'});
  assert.equal(m.soldiers.length, 1);
  m.time = 260;
  m.soldiers[0].fireCd = 0;
  m.step([{fire:true}]);
  assert.equal(m.over, false);
  assert.equal(m.soldiers[0].ammo, WEAPONS[0].mag-1);
  assert.deepEqual(m.tickets, [120,120]);
});

test('switching markers preserves the rounds remaining in each hopper', () => {
  const m = new Match({mode:'roam'});
  const p = m.soldiers[0];
  p.fireCd = 0;
  m.step([{fire:true}]);
  m.step([{weapon:2}]);
  assert.equal(p.ammo, WEAPONS[2].mag);
  m.step([{weapon:0}]);
  assert.equal(p.ammo, WEAPONS[0].mag-1);
  m.step([{reload:true}]);
  for (let i=0; i<=WEAPONS[0].reload/STEP; i++) m.step([{}]);
  assert.equal(p.ammo, WEAPONS[0].mag);
});

test('shots and grenades cannot start beyond cover when pressed against a wall', () => {
  const m = new Match({mode:'roam'});
  const p = m.soldiers[0];
  Object.assign(p, {x:-13.22, y:0, z:-7, yaw:-Math.PI/2, pitch:0, fireCd:0});
  const events = m.step([{fire:true,grenade:true}]);
  assert.ok(events.some(e => e.type === 'splat' && e.nx === -1));
  assert.equal(m.projectiles.length,0);
  assert.ok(m.grenades[0].vx < 0);
});

test('vertical shots hit the catwalk ramps at their actual height and surface normal', () => {
  const m = new Match({mode:'roam'});
  for (const side of [-1,1]) {
    const hit = m.raycastWorld(-15,5,side*17.25,0,-1,0,6);
    assert.equal(hit.solid.kind,'ramp');
    assert.ok(Math.abs(hit.t-3.15)<1e-6);
    assert.ok(hit.ny>0 && hit.nz*side>0);
    assert.ok(Math.abs(Math.hypot(hit.nx,hit.ny,hit.nz)-1)<1e-6);
  }
});

test('the opening view is clear of enemies and every navigation waypoint has a route', () => {
  for (let seed=1; seed<=8; seed++) {
    const m = new Match({seed});
    const p = m.soldiers[0];
    for (const enemy of m.soldiers.filter(s=>s.team===1)) {
      assert.equal(m.hasLineOfSight(...m.eyePos(p), ...m.eyePos(enemy)),false);
    }
    assert.ok(new SquadAI(m).nav.adj.every(edges=>edges.length>0));
  }
});

test('marker fire identifies its own projectile and the incoming direction at contact', () => {
  for (let weapon = 0; weapon < WEAPONS.length; weapon++) {
    const m = new Match({ mode:'roam', seed:11, weapon });
    const p = m.soldiers[0];
    Object.assign(p, { x:-24.7, y:0, z:-5.5, yaw:Math.PI/2, pitch:0, fireCd:0 });
    const fired = m.step([{ fire:true }]).find(ev => ev.type === 'fire');
    assert.equal(fired.weaponIdx, weapon);
    assert.equal(fired.projectileId, m.projectiles[0].id);
    let hit;
    for (let i=0; i<6 && !hit; i++) hit = m.step([{}]).find(ev => ev.type === 'splat');
    assert.equal(hit.solidId, 'hall_col_w_1');
    assert.equal(hit.projectileId, fired.projectileId);
    assert.ok(Math.abs(Math.hypot(hit.dx,hit.dy,hit.dz) - 1) < 1e-6);
    assert.ok(hit.dx * hit.nx + hit.dy * hit.ny + hit.dz * hit.nz < -.99);
    assert.ok(hit.dy < fired.dy);
  }
});
