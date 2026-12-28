import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { FieldAudio } from '../src/paintball/sound.js';
import { Match } from '../src/paintball/rules.js';
import { surfaceAt } from '../src/paintball/arena.js';
import { direction, environment, localize } from '../src/paintball/acoustics.js';
import clips from '../src/paintball/clips.json' with { type: 'json' };

test('audio assets and effect offsets cover all terrain and marker variations', () => {
  for (const asset of ['field', 'yard', 'dock', 'hall', 'rotor']) {
    assert.ok(statSync(new URL('../public/paintball/sfx/' + asset + '.mp3', import.meta.url)).size > 1000);
  }
  let end = 0;
  for (const [name, [start,length]] of Object.entries(clips)) {
    assert.ok(start > end && length > 0, name);
    end = start + length;
  }
  const sound = new FieldAudio();
  const surfaces = ['tile','concrete','metal','puddle','asphalt','kevlar'];
  for (const kind of [...surfaces,'apex','breacher','valkyrie','splat','whiz']) {
    const count = surfaces.includes(kind) ? 5 : kind === 'whiz' ? 3 : 4;
    for (let i = 0; i < count; i++) assert.ok(clips[kind + i]);
    let last;
    for (let i = 0; i < 20; i++) {
      sound.variant(kind, count, 1);
      const name = sound.variant(kind, count, 0);
      assert.ok(clips[name]);
      assert.notEqual(name,last);
      last = name;
    }
  }
});

test('turning around swaps sides, cover dulls sound and distant events get culled', () => {
  assert.equal(direction(1,0,0).pan, 1);
  assert.equal(direction(1,0,Math.PI).pan, -1);
  assert.equal(direction(0,-1,Math.PI/2).pan, 1);
  const m = new Match({ mode:'roam' });
  const p = m.soldiers[0];
  Object.assign(p,{ x:0,y:0,z:0,yaw:0 });
  const source = { x:5,y:1.5,z:0 };
  m.hasLineOfSight = () => true;
  const open = localize(m, source, 40);
  const distant = localize(m, { ...source, x:30 }, 40);
  m.hasLineOfSight = () => false;
  const blocked = localize(m, source, 40);
  assert.ok(open.level > blocked.level && open.cutoff > blocked.cutoff);
  assert.ok(distant.level < open.level && distant.delay > open.delay);
  assert.equal(localize(m, source, 3),null);
});

test('crossfades are continuous and both containers have an acoustic interior', () => {
  for (let x=-36; x<36; x+=.125) {
    const a = environment(x,0), b = environment(x+.125,0);
    assert.ok(Math.abs(a.yard+a.dock+a.hall-1)<1e-6);
    assert.ok(Math.abs(a.yard-b.yard)<.025);
  }
  assert.equal(environment(-24,0).hall,1);
  assert.equal(environment(22,0).dock,1);
  assert.equal(environment(0,0).yard,1);
  assert.equal(environment(6,9).container,1);
  assert.equal(environment(-6,-9).container,1);
  assert.equal(environment(-6,9).container,0);
});

test('a jump over a puddle has one wet landing, low steel ramps ring and crouching changes steps', () => {
  const m = new Match({mode:'roam'});
  Object.assign(m.soldiers[0], {x:-1.4, y:0, z:-6.8});
  const events = Array.from({length:90},(_,i)=>m.step([{jump:i===0}])).flat();
  const landings = events.filter(e=>e.type==='land');
  assert.equal(landings.length,1);
  assert.equal(landings[0].surface,'puddle');
  assert.ok(landings[0].speed > 3);
  assert.equal(surfaceAt(m.arena,-15,.65,-20),'metal');
  assert.equal(surfaceAt(m.arena,-15,0,0),'tile');
  const walk = Array.from({length:60},()=>m.step([{crouch:true,fwd:1,yaw:0}])).flat();
  assert.ok(walk.some(e=>e.type==='step' && e.crouch && !e.sprint));
});

test('a projectile emits a single near miss only on an unobstructed pass, never on a tag', () => {
  function pass(x,z=-6,team=1) {
    const m = new Match({mode:'tdm',teamSize:1});
    Object.assign(m.soldiers[0],{x:0,y:0,z});
    m.projectiles.push({x,y:1.64,z:z-3,team,owner:team,life:2,vx:0,vy:0,vz:110,drag:0,gravity:0,damage:35,headMult:2});
    return Array.from({length:5},()=>m.step([{}])).flat();
  }
  const misses = evs => evs.filter(e=>e.type==='flyby');
  assert.equal(misses(pass(.72)).length,1);
  assert.equal(misses(pass(3)).length,0);
  assert.equal(misses(pass(.72,-6,0)).length,0);
  const tag = pass(0);
  assert.ok(tag.some(e=>e.type==='hit'));
  assert.equal(misses(tag).length,0);
  const impact = pass(.72,-14);
  assert.ok(impact.some(e=>e.type==='splat' && e.material && e.owner===1));
  assert.equal(misses(impact).length,0);
});
