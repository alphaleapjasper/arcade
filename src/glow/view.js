// Development viewer: ?map=0..3&cam=x,y,z,tx,ty,tz&fov=&tier=  with one of everything on the road
import * as THREE from 'three/webgpu';
import { Stage } from '../realm/stage.js';
import { loadSky, materialsReady } from '../realm/assets.js';
import { Garden } from './grove.js';
import { Herd } from './herd.js';
import { Lanterns } from './lanterns.js';
import { Game, MAPS } from '../guard/rules.js';
import { mx, mz } from './plan.js';

const q = new URLSearchParams(location.search), tier = +(q.get('tier') ?? 2), map = +(q.get('map') || 0), cam = (q.get('cam') || '0,40,34,0,0,1').split(',').map(Number), t0 = performance.now();
const stage = await new Stage(document.getElementById('c'), { tier, fov: +(q.get('fov') || 30) }).init(), garden = new Garden(MAPS[map], { tier });
const [sky, herd, lamps] = await Promise.all([loadSky(garden.look.sky), new Herd(stage.scene, tier).load(), new Lanterns(stage.scene, tier).load(), garden.build()]);
stage.scene.add(garden.group); stage.setMood(garden.look.mood, sky);
Object.assign(stage.sun.shadow.camera, { left: -36, right: 36, top: 30, bottom: -30 }); stage.sun.shadow.camera.updateProjectionMatrix();
garden.sun(stage.sunDir); stage.build(); await materialsReady();
const game = new Game({ map, gold: 99999 }), free = (n) => { const l = []; for (let y = 0; y < 10; y++) for (let x = 0; x < 16; x++) { if (!game.canBuild(x, y)) continue; const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => game.grid[(y + b) * 16 + x + a] === 1); if (near) l.push([x, y]); } return l.filter((_, i) => i % Math.floor(l.length / n) === 0).slice(0, n); };
free(9).forEach(([x, y], i) => { const w = game.build(['pulse', 'arc', 'frost', 'mortar', 'lance'][i % 5], x, y); for (let k = 0; k < i % 3; k++) game.upgrade(w); });
garden.shear(game.towers.map((w) => [w.x, w.y]));
const kinds = ['titan', 'brute', 'warden', 'crawler', 'crawler', 'runner', 'runner', 'swarm', 'swarm', 'swarm', 'swarm', 'wisp', 'wisp'], R = game.routes[0], along = kinds.map((_, i) => 3 + i * 1.75);
const spot = (d) => { let s = R.segs.at(-1); for (const g of R.segs) if (d < g.start + g.len) { s = g; break; } const u = d - s.start; return [mx(s.x0 + s.dx * u), mz(s.y0 + s.dy * u), Math.atan2(s.dx, s.dy)]; };
const fit = () => stage.setSize(innerWidth, innerHeight); addEventListener('resize', fit); fit();
stage.camera.position.set(cam[0], cam[1], cam[2]); stage.camera.lookAt(cam[3], cam[4], cam[5]); stage.focus.value = stage.camera.position.distanceTo(new THREE.Vector3(cam[3], cam[4], cam[5])); stage.blur.value = +(q.get('blur') || 0.6); stage.followSun(new THREE.Vector3(+(q.get('sx') || 0), 0, +(q.get('sz') || 0)));
const loaded = performance.now() - t0, times = []; let last = 0, t = 0;
stage.renderer.setAnimationLoop((now) => {
  if (last) times.push(now - last); const dt = Math.min(0.05, last ? (now - last) / 1000 : 0); last = now; t += dt;
  const list = kinds.map((kind, i) => { const [x, z, yaw] = spot((along[i] + t * 0.3) % R.length); return { kind, x: x + (i % 3 - 1) * 0.5, y: 0, z: z + (i % 2 - 0.5) * 0.7, yaw, walked: t * 1.4, pace: 1, blow: 0, hit: 0, cold: 0, gone: 0, seed: (i * 0.377) % 1 }; });
  herd.draw(list, t); lamps.sync(game.towers, (w) => [mx(w.x), mz(w.y)], dt, t); lamps.shine(stage.camera.position); garden.update(t, list.slice(0, 8).map((c) => [c.x, c.z, 1.2])); stage.render();
});
window.view = { stage, THREE, garden, info: () => ({ loaded: Math.round(loaded), frames: times.length, ms: +(times.slice(-60).reduce((a, b) => a + b, 0) / Math.min(60, times.length)).toFixed(1) }) };
