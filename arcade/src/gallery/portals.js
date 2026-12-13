// Live mini-scenes shown inside the gallery's portals, each a real piece of its game playing
// itself: Pulse's highway on a real chart, a small Charge board run by the real rules, the racer
// on autopilot, a Fuse battle between four bots and a Glowguard defence run by the auto-player.
import * as THREE from 'three';
import { audio, MusicPlayer } from '../shared/audio.js';
import { Stage } from '../pulse/stage.js';
import { Board } from '../charge/board.js';
import { loadMeshes, zoneEnvironment } from '../charge/look.js';
import { PALETTES } from '../charge/levels.js';
import { setSilent } from '../charge/sound.js';
import { World } from '../racer/world.js';
import { LOOP as RACER_LOOP } from '../racer/sound.js';
import { quality } from '../shared/quality.js';
import { World as FuseWorld } from '../fuse/world.js';
import { Round, STEP as FUSE_STEP } from '../fuse/rules.js';
import { Bot } from '../fuse/ai.js';
import { LOOP as FUSE_LOOP } from '../fuse/sound.js';
import { World as GuardWorld } from '../guard/world.js';
import { setRoot as setGuardRoot } from '../guard/look.js';
import { Game as GuardGame, STEP as GUARD_STEP, MAPS as GUARD_MAPS } from '../guard/rules.js';
import { Planner } from '../guard/ai.js';
import { LOOP as GUARD_LOOP } from '../guard/sound.js';

const noFx = new Proxy({}, { get: () => () => {} });   // Charge's 2D overlay, unused here

/** Pulse: the highway with gems flowing to the beat of Starlight Run, hit perfectly every time. */
export async function pulseScene(renderer) {
  const SONG = 'starlight_run';
  const [chart, songs] = await Promise.all([
    fetch(`pulse/charts/${SONG}.json`).then((r) => r.json()),
    fetch('pulse/songs.json').then((r) => r.json()),
  ]);
  const meta = songs.find((s) => s.id === SONG) || songs[0];
  const stage = new Stage(renderer);
  stage.setTheme(meta.theme || chart.theme);
  stage.setSong(chart, 0);
  stage.mode = 'play';
  stage.camBlend = 1;
  const raw = chart.charts.hard;
  // A 16-bar window from about a third of the way in, looped.
  const bar = chart.period * 4;
  const A = chart.offset + Math.round((chart.duration * 0.34 - chart.offset) / bar) * bar;
  const B = A + bar * 16;
  const fresh = () => raw.filter(([t]) => t >= A - 0.1 && t < B).map(([t, lane, len]) => ({ t, lane, len, head: null, tail: false, holding: false }));
  let notes = fresh();
  let t = A, lastBeat = -1;
  const spec = new Float32Array(64);
  let music = null;           // {src, start, gain}

  const api = {
    scene: stage.scene, camera: stage.camera, stage,
    resize(w, h) { stage.resize(w, h); },
    update(dt) {
      if (music && audio.ctx) {
        const el = audio.ctx.currentTime - music.start - audio.latency();
        t = A + (((el + music.off - A) % (B - A)) + (B - A)) % (B - A);
      } else t += dt;
      if (t >= B || t < A - 0.5) { t = A; }
      if (t < api.lastT) notes = fresh();          // wrapped round
      api.lastT = t;
      const beat = Math.floor((t - chart.offset) / chart.period);
      if (beat !== lastBeat) { lastBeat = beat; stage.beat = 1; }
      for (const n of notes) {
        if (n.t > t) break;
        if (!n.head) {
          n.head = 'perfect';
          stage.burst(n.lane, 'perfect');
          stage.lanePress[n.lane] = 1;
          if (n.len > 0) n.holding = true;
        }
        if (n.holding && t >= n.t + n.len) { n.holding = false; n.tail = true; stage.lanePress[n.lane] = 0; stage.burst(n.lane, 'perfect'); }
      }
      for (let l = 0; l < 4; l++) if (!notes.some((n) => n.holding && n.lane === l)) stage.lanePress[l] = Math.max(0, stage.lanePress[l] - dt * 6);
      if (music) audio.spectrum(spec);
      else for (let i = 0; i < 64; i++) spec[i] = Math.max(0, stage.beat * (0.9 - i / 80) + 0.15 * Math.sin(t * 3 + i * 0.7));
      stage.update(dt, t, notes, spec);
    },
    playMusic(on) {
      if (!audio.ctx) return;
      if (on && !music) {
        audio.load('pulse/songs/' + SONG + '.mp3').then((buf) => {
          if (!api.wantMusic || music) return;
          const src = audio.ctx.createBufferSource();
          src.buffer = buf; src.loop = true; src.loopStart = A; src.loopEnd = B;
          const gain = audio.ctx.createGain();
          gain.gain.value = 0.0001;
          gain.gain.setTargetAtTime(0.8, audio.ctx.currentTime, 0.25);
          src.connect(gain).connect(audio.music);
          const off = Math.min(Math.max(t, A), B - 0.05);
          src.start(0, off);
          music = { src, gain, start: audio.ctx.currentTime, off };
        }).catch(() => {});
      } else if (!on && music) {
        const m = music, now = audio.ctx.currentTime;
        m.gain.gain.cancelScheduledValues(now);
        m.gain.gain.setTargetAtTime(0, now, 0.15);
        m.src.stop(now + 0.8);
        music = null;
      }
      api.wantMusic = on;
    },
  };
  return api;
}

/** Charge: a small board playing its best move every beat or so, chains and all. */
export async function chargeScene(renderer) {
  setSilent(true);
  const [manifest] = await Promise.all([fetch('charge/manifest.json').then((r) => r.json()).catch(() => ({ music: {} })), loadMeshes('charge/models/pieces.glb')]);
  const pal = PALETTES[0];
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 120);
  const bg = await new THREE.TextureLoader().loadAsync('charge/backdrops/dusk.jpg');
  bg.colorSpace = THREE.SRGBColorSpace;
  scene.background = bg;
  scene.environment = zoneEnvironment(renderer, pal.tile, pal.band);
  scene.environmentIntensity = 0.6;
  let board = null, wait = 1.2, size = [1, 1];
  const newBoard = () => {
    if (board) board.dispose();
    board = new Board({ w: 5, h: 6, colors: 4, goals: { 1: 1e6 }, moves: 1e6, pw: [0.2, 0.35, 0.45] }, (Math.random() * 2 ** 32) >>> 0, pal, noFx, camera, { shadows: renderer.shadowMap.enabled });
    scene.add(board.root);
    api.resize(...size);
  };
  const music = new MusicPlayer(audio, 0.8);
  music.level = 0.55;
  const api = {
    scene, camera,
    resize(w, h) {
      size = [w, h];
      // the backdrop covers the portal (no stretching)
      const imgA = bg.image.width / bg.image.height, a = w / h;
      bg.repeat.set(a > imgA ? 1 : a / imgA, a > imgA ? imgA / a : 1);
      bg.offset.set((1 - bg.repeat.x) / 2, (1 - bg.repeat.y) / 2);
      if (board) board.fit({ x: w * 0.04, y: h * 0.12, w: w * 0.92, h: h * 0.8 }, w, h);
    },
    update(dt) {
      if (!board) newBoard();
      board.update(dt);
      wait -= dt;
      if (wait <= 0 && !board.busy()) {
        const i = board.bestMove();
        if (i >= 0) board.tap(i);
        wait = 0.55 + Math.random() * 0.35;
        if (board.g.used > 40) newBoard();
      }
    },
    playMusic(on) {
      if (!audio.ctx) return;
      if (on) { music.setEnabled(true); music.play('map', 'charge/music/map', ['ogg', 'mp3'], manifest.music.map); }
      else music.stop();
    },
  };
  return api;
}

/** Skyline Rush: the real race world, driven by its autopilot, restarting every 2.4 km. */
export async function racerScene(renderer) {
  const world = new World(renderer, { tier: Math.min(quality.tier, 1), autopilot: true, preview: true, skin: 0 });
  world.start();
  const music = new MusicPlayer(audio, 0.8);
  music.level = 0.5;
  return {
    scene: world.scene, camera: world.camera,
    resize(w, h) { world.resize(w, h); },
    update(dt) {
      world.update(dt, {});
      if (world.s > 2400) { world.reset((Math.random() * 2 ** 31) | 0); world.start(); }
    },
    playMusic(on) {
      if (!audio.ctx) return;
      if (on) { music.setEnabled(true); music.play('skyline', 'racer/music/skyline.mp3', null, RACER_LOOP.end, RACER_LOOP.start); }
      else music.stop();
    },
  };
}

/** Fuse: a real bots-only battle on the real rules, a new arena each round. */
export async function fuseScene(renderer) {
  const world = new FuseWorld(renderer, { tier: Math.min(quality.tier, 1), preview: true });
  world.mode = 'show';
  let round, bots, acc = 0, rest = 0, arena = (Math.random() * 4) | 0;
  const next = () => {
    const seed = (Math.random() * 2 ** 31) | 0;
    arena = (arena + 1) % 4;
    round = new Round([0, 1, 2, 3].map((i) => ({ id: i, look: i })), { seed, arena, suddenAt: 40 });
    bots = round.players.map((p, i) => new Bot(round, i, 'normal', seed + i));
    world.load(round, -1);
    rest = 0;
  };
  next();
  const music = new MusicPlayer(audio, 0.8);
  music.level = 0.45;
  return {
    scene: world.scene, camera: world.camera,
    resize(w, h) { world.resize(w, h); },
    update(dt) {
      if (round.over) { rest += dt; if (rest > 2) next(); }
      acc += Math.min(dt, 0.1);
      let n = 0;
      while (acc >= FUSE_STEP && n < 8 && !round.over) { acc -= FUSE_STEP; world.events(round.step(bots.map((b) => b.input()))); n++; }
      if (n >= 8) acc = 0;
      world.update(dt);
    },
    playMusic(on) {
      if (!audio.ctx) return;
      if (on) { music.setEnabled(true); music.play('fuse', 'fuse/music/fuse.mp3', null, FUSE_LOOP.end, FUSE_LOOP.start); }
      else music.stop();
    },
  };
}

/** Glowguard: the auto-player defends a map on the real rules, sped up a little; a new map when it ends. */
export async function guardScene(renderer) {
  setGuardRoot('guard/');
  const world = new GuardWorld(renderer, { tier: Math.min(quality.tier, 1), preview: true });
  world.mode = 'show';
  let game, planner, acc = 0, rest = 0, map = (Math.random() * GUARD_MAPS.length) | 0;
  const next = () => {
    map = (map + 1) % GUARD_MAPS.length;
    game = new GuardGame({ map });
    planner = new Planner(game, { eager: true });
    world.load(game);
    rest = 0;
  };
  next();
  await world.whenReady();
  world.loadProps();
  const music = new MusicPlayer(audio, 0.8);
  music.level = 0.42;
  return {
    scene: world.scene, camera: world.camera,
    resize(w, h) { world.resize(w, h); },
    update(dt) {
      if (game.over) { rest += dt; if (rest > 2.5) next(); }
      acc += Math.min(dt, 0.1) * 1.6;
      let n = 0;
      while (acc >= GUARD_STEP && n < 12 && !game.over) {
        acc -= GUARD_STEP;
        game.step();
        planner.act();
        world.events(game.events.splice(0));
        n++;
      }
      if (n >= 12) acc = 0;
      world.update(dt);
    },
    playMusic(on) {
      if (!audio.ctx) return;
      if (on) { music.setEnabled(true); music.play('guard', 'guard/music/guard.mp3', null, GUARD_LOOP.end, GUARD_LOOP.start); }
      else music.stop();
    },
  };
}

export const SCENES = { pulse: pulseScene, charge: chargeScene, racer: racerScene, fuse: fuseScene, guard: guardScene };
