// Foundry Yard. One local mono effects bank, three stereo soundscapes and
// a mono turbine loop. All sources share the Arcade context and mute bus.
import { audio } from '../shared/audio.js';
import clips from './clips.json' with { type: 'json' };
import { direction, environment, localize, roomImpulse } from './acoustics.js';

const beds = ['yard', 'hall', 'dock', 'rotor'];
const markers = ['apex', 'valkyrie', 'breacher'];
const random = (lo, hi) => lo + Math.random()*(hi-lo);
const clamp = x => Math.max(0, Math.min(1, x));
const target = (param, value, t, fade = .035) => param.setTargetAtTime(value, t, fade);
const gain = (ctx, output, level = 1) => {
  const node = ctx.createGain();
  node.gain.value = level;
  node.connect(output);
  return node;
};

export class FieldAudio {
  constructor() {
    this.mix = { action: .85, movement: .85, ambience: .8 };
    this.buffers = {};
    this.loops = {};
    this.voices = new Set();
    this.variants = {};
    this.playing = false;
    this.muted = false;
  }

  preload() {
    return Promise.all(['field', ...beds].map(async name => {
      if (this.buffers[name]) return;
      try {
        this.buffers[name] = await audio.load('sfx/' + name + '.mp3');
        if (this.active && name !== 'field') this.loop(name);
      } catch (error) {
        console.warn('Could not load paintball audio', name, error);
      }
    }));
  }

  get active() { return this.ctx && this.playing && !this.muted; }

  setMix(values) {
    for (const key of Object.keys(this.mix)) {
      if (!Number.isFinite(values?.[key])) continue;
      this.mix[key] = clamp(values[key]);
      if (this.ctx) target(this.bus[key].gain, this.mix[key], this.ctx.currentTime);
    }
  }

  unlock() {
    const ctx = audio.unlock();
    if (this.ctx) return;
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 8;
    limiter.ratio.value = 7;
    limiter.attack.value = .003;
    limiter.release.value = .16;
    limiter.connect(audio.sfx);
    this.menu = gain(ctx, limiter);
    this.output = gain(ctx, limiter, 1.25);
    this.focus = ctx.createBiquadFilter();
    this.focus.type = 'lowpass';
    this.focus.frequency.value = 21000;
    this.focus.Q.value = -.5;
    this.focus.connect(this.output);
    this.duck = gain(ctx, this.focus);
    this.bus = {
      action: gain(ctx, this.focus, this.mix.action),
      movement: gain(ctx, this.duck, this.mix.movement),
      ambience: gain(ctx, this.duck, this.mix.ambience),
    };
    const room = (seconds, taps) => {
      const reverb = ctx.createConvolver();
      reverb.normalize = false;
      reverb.buffer = roomImpulse(ctx, seconds, taps);
      reverb.connect(this.focus);
      const send = gain(ctx, reverb, 0);
      this.bus.action.connect(send);
      this.bus.movement.connect(send);
      return send.gain;
    };
    this.short = room(.47, [[.018,.023,.44],[.061,.048,.37],[.113,.124,-.29]]);
    this.long = room(1.82, [[.031,.043,.5],[.072,.059,-.43],[.129,.108,.29],[.192,.186,.22]]);
  }

  mute(value) {
    this.muted = value;
    audio.setMuted('sfx', value);
    if (value) this.clear();
    else if (this.playing) this.start();
  }

  start() {
    this.playing = true;
    if (!this.active) return;
    this.cancel('menu');
    const t = this.ctx.currentTime;
    target(this.output.gain, 1.25, t, .03);
    target(this.focus.frequency, 21000, t);
    this.duck.gain.cancelScheduledValues(t);
    target(this.duck.gain, 1, t);
    this.nextDetail = t + random(1, 3);
    this.nextBreath = this.nextPulse = this.nextPass = this.nextBounce = 0;
    this.left = this.ads = false;
    this.nextMix = 0;
    for (const name of beds) this.loop(name);
  }

  stop() {
    this.playing = false;
    this.clear();
  }

  clear() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    target(this.output.gain, 0, t, .009);
    for (const { source } of Object.values(this.loops)) source.stop(t + .05);
    this.loops = {};
    for (const voice of this.voices) this.release(voice);
  }

  loop(name) {
    if (this.loops[name] || !this.buffers[name]) return;
    const source = this.ctx.createBufferSource();
    const level = gain(this.ctx, this.bus.ambience, 0);
    const pan = name === 'rotor' ? this.ctx.createStereoPanner() : null;
    source.buffer = this.buffers[name];
    source.loop = true;
    if (pan) source.connect(pan).connect(level);
    else source.connect(level);
    source.start(0, Math.random()*source.buffer.duration);
    this.loops[name] = { source, level, pan };
  }

  release(voice) {
    const t = this.ctx.currentTime;
    target(voice.level.gain, 0, t, .004);
    voice.source.stop(t + .02);
    this.voices.delete(voice);
  }

  cancel(group) {
    for (const v of this.voices) if (v.group === group) this.release(v);
  }

  variant(key, count = 4, actor = 0) {
    const id = key + ':' + actor;
    const prev = this.variants[id];
    let i = Math.floor(Math.random() * (prev === undefined ? count : count - 1));
    if (i >= prev) i++;
    this.variants[id] = i;
    return key + i;
  }

  play(name, volume, { bus = 'action', position, rate = random(.96,1.04), pan = 0, endPan,
    delay = 0, group, priority = position ? 1 : 2 } = {}) {
    if (this.muted || !this.buffers.field || this.ctx?.state !== 'running') return;
    const ctx = this.ctx;
    volume *= position?.level ?? 1;
    if (volume < .006 || this.mix[bus] === 0) return;
    const score = priority + volume;
    // Off-screen volleys must never displace first-person feedback.
    if (this.voices.size >= 40) {
      let lowest;
      for (const v of this.voices) if (!lowest || v.score < lowest.score) lowest = v;
      if (lowest.score >= score) return;
      this.release(lowest);
    }
    const [offset, length] = clips[name];
    const t = ctx.currentTime + delay + (position?.delay || 0);
    const source = ctx.createBufferSource();
    source.buffer = this.buffers.field;
    source.playbackRate.value = rate;
    let tail = source;
    if (position && position.cutoff < 16000) {
      const filter = ctx.createBiquadFilter();
      filter.frequency.value = position.cutoff;
      filter.Q.value = -.7;
      tail = source.connect(filter);
    }
    const level = group === 'menu' ? gain(ctx, this.menu, volume*this.mix[bus]) : gain(ctx, this.bus[bus], volume);
    const stereo = ctx.createStereoPanner();
    stereo.pan.setValueAtTime(position?.pan ?? pan, t);
    if (endPan != null) stereo.pan.linearRampToValueAtTime(endPan, t + length/rate);
    tail.connect(stereo).connect(level);
    const voice = { source, level, score, group };
    this.voices.add(voice);
    source.onended = () => { this.voices.delete(voice); source.disconnect(); level.disconnect(); };
    source.start(t, offset, length);
  }

  preview(bus) {
    this.unlock();
    this.cancel('menu');
    const name = { action: 'latch', movement: 'metal2', ambience: 'drip' }[bus];
    this.play(name, bus === 'ambience' ? .14 : .32, { bus, group: 'menu' });
  }

  result(won) {
    this.play('comms', .38, { group: 'menu', rate: won ? 1.05 : .75 });
    this.play(won ? 'confirm' : 'blackout', .5, { group: 'menu', delay: .18 });
  }

  duckFor(seconds) {
    const t = this.ctx.currentTime;
    const param = this.duck.gain;
    param.cancelScheduledValues(t);
    target(param, .44, t, .016);
    target(param, 1, t + seconds, .22);
  }

  footfall(match, e) {
    const local = e.id === 0;
    const position = local ? null : localize(match, e, e.crouch ? 8 : 19);
    if (!local && !position) return;
    const landing = e.type === 'land';
    const weight = landing ? Math.min(1.6, e.speed*.16) : e.sprint ? 1.18 : e.crouch ? .42 : .88;
    const rate = random(.92, 1.05) * (landing ? .84 : e.sprint ? 1.09 : 1);
    if (local) this.left = !this.left;
    const opts = { bus: 'movement', position, rate, pan: this.left ? -.16 : .16 };
    this.play(this.variant(e.surface, 5, e.id), weight*(local ? .33 : .29), opts);
    if (landing) this.play('land', weight*.34, opts);
    if (local) {
      this.play(this.variant('kevlar', 5), weight*.078, { ...opts, pan: -opts.pan, delay: .064 });
    }
  }

  handleEvents(events, match) {
    if (!this.active || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const player = match.soldiers[0];
    for (const e of events) {
      const local = e.id === 0;
      switch (e.type) {
        case 'step':
        case 'land':
          this.footfall(match, e);
          break;
        case 'jump':
        case 'slide':
        case 'grenade_throw': {
          const position = local ? null : localize(match, e, 19);
          if (!local && !position) break;
          const opts = { position, bus: 'movement' };
          if (e.type === 'slide') {
            this.play('slide', .31, opts);
            this.play(this.variant(e.surface,5), .27, { ...opts, rate: .74 });
          } else if (e.type === 'jump') {
            this.play(this.variant('kevlar',5), .2, { ...opts, rate: .72 });
            this.play('aim', .14, opts);
          } else this.play('throw', .36, opts);
          break;
        }
        case 'fire': {
          const position = local ? null : localize(match, e, 64);
          if (!local && !position) break;
          const weight = [1, 1.22, .84][e.weaponIdx];
          this.play(this.variant(markers[e.weaponIdx], 4, e.id), weight*(local ? .64 : .4),
            { position, pan: .09, rate: random(.966,1.038), priority: local ? 3 : 1 });
          if (local && player.ammo <= 4) this.play('unclip', .17, { rate: 1.48, delay: .028, pan: .21, group: 'weapon' });
          if (local && e.weaponIdx === 1) this.play('bolt', .24, { delay: .145, pan: .24, group: 'weapon' });
          break;
        }
        case 'weapon':
          if (local) {
            this.cancel('weapon');
            this.play('swap', .39, { group: 'weapon', rate: [1,.86,1.14][e.weaponIdx], pan: .23 });
          }
          break;
        case 'reload': {
          const position = local ? null : localize(match, e, 15);
          if (!local && !position) break;
          if (local) this.cancel('weapon');
          const group = local ? 'weapon' : 'pod' + e.id;
          this.play('unclip', .39, { group, position, pan: .24 });
          this.play('pour', .193, { group, position, pan: -.24, endPan: .16, delay: e.duration*.18,
            rate: clips.pour[1] / (e.duration*.73) });
          break;
        }
        case 'reloaded':
          if (local) this.play('latch', .42, { pan: .16 });
          break;
        case 'flyby': {
          if (now < this.nextPass) break;
          this.nextPass = now + .109;
          const dx = e.x-player.x, dz = e.z-player.z;
          const side = d => direction(dx + d*e.dx, dz + d*e.dz, player.yaw).pan;
          this.play(this.variant('whiz',3), .47 - e.distance*.15, { pan: side(-.85), endPan: side(1.65), priority: 3 });
          break;
        }
        case 'splat': {
          // A grenade already has a single composite burst, no sound per spray decal.
          if (e.owner == null) break;
          const position = localize(match, e, e.owner === 0 ? 34 : 21);
          if (!position) break;
          this.play(this.variant('splat'), .34, { position, rate: random(.88,1.2) });
          if (/metal|container/.test(e.material)) this.play('tin', .23, { position });
          else if (e.material === 'puddle') this.play(this.variant('puddle', 5, 'impact'), .26, { position, rate: 1.33 });
          else if (e.material === 'wood') this.play('wood', .29, { position });
          break;
        }
        case 'grenade_bounce': {
          if (now < this.nextBounce) break;
          const position = localize(match, e, 30);
          if (!position) break;
          this.nextBounce = now + .07;
          this.play('bounce', .15 + .22*clamp(e.speed/10), { position, rate: random(.9,1.21) });
          break;
        }
        case 'grenade_boom': {
          const position = localize(match, e, 82);
          if (!position) break;
          this.play('burst', 1.06, { position, priority: 3 });
          if (position.distance < 9) this.duckFor(.22);
          break;
        }
        case 'flag_cap':
          this.play('comms', .31, { rate: e.team === 0 ? 1.15 : .73 });
          this.play(e.team === 0 ? 'confirm' : 'bounce', .32, { delay: .17 });
          break;
        case 'hit': {
          if (e.shooter === 0) {
            this.play('tag', .39, { rate: e.headshot ? 1.33 : .93, priority: 3 });
            if (e.killed) this.play('confirm', .52, { delay: .034, rate: e.headshot ? 1.3 : .98, priority: 3 });
          }
          if (e.victim === 0) {
            const attacker = match.soldiers[e.shooter];
            const side = attacker ? direction(attacker.x-player.x, attacker.z-player.z, player.yaw).pan : 0;
            this.play('visor', .64, { pan: side*.48, rate: e.headshot ? 1.1 : .83, priority: 3 });
            this.duckFor(.09);
            if (e.killed) {
              this.cancel('weapon');
              this.cancel('breath');
              this.play('blackout', .65, { priority: 3 });
            }
          } else {
            const position = localize(match, e, 25);
            if (position) this.play(this.variant('splat'), .39, { position });
            if (e.killed) this.cancel('pod' + e.victim);
          }
          break;
        }
        case 'spawn':
          if (local) this.play('bolt', .32, { pan: .16, group: 'weapon' });
          break;
      }
    }
  }

  update(match) {
    if (!this.active || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const p = match.soldiers[0];
    if (p.ads !== this.ads) {
      this.ads = p.ads;
      if (p.alive && !p.reloadTimer) this.play('aim', .18, { rate: p.ads ? 1.16 : .83, pan: .15, group: 'weapon' });
    }
    if (t < this.nextMix) return;
    this.nextMix = t + .045;
    const { hall, yard, dock, container } = environment(p.x, p.z);
    const rotorX = -23.9 - p.x;
    const level = {
      yard: (.046 + .125*Math.sqrt(yard)) * (1 - .33*container),
      hall: .158*Math.sqrt(hall),
      dock: .163*Math.sqrt(dock),
      rotor: .185*hall / (1 + (Math.hypot(rotorX, p.z)/6)**2),
    };
    for (const [name, loop] of Object.entries(this.loops)) {
      target(loop.level.gain, level[name], t, .24);
      if (loop.pan) target(loop.pan.pan, direction(rotorX, -p.z, p.yaw).pan*.79, t, .075);
    }
    target(this.short, .16 + .31*container + .13*dock, t, .095);
    target(this.long, .06 + .36*hall + .22*dock, t, .18);
    target(this.focus.frequency, p.alive ? 20500 - 2800*p.adsBlend : 800, t, p.alive ? .09 : .16);
    if (p.alive && p.breath > .34 && t >= this.nextBreath) {
      const bus = 'movement', group = 'breath';
      this.play('gasp', .068*p.breath, { bus, group, rate: random(.96,1.11) });
      this.play('exhale', .079*p.breath, { bus, group, delay: .74, rate: random(.9,1.04) });
      this.nextBreath = t + 2.55 - p.breath*.78;
    }
    if (p.alive && p.hp < 36 && t >= this.nextPulse) {
      this.play('heart', .28 - p.hp*.004, { bus: 'movement' });
      this.nextPulse = t + .45 + p.hp*.006;
    }
    if (t >= this.nextDetail) {
      this.nextDetail = t + random(3.4, 8.3);
      const exterior = ['crow','gull','gust'];
      const name = hall > .45 ? (Math.random() < .7 ? 'drip' : 'creak')
        : dock > .45 ? (Math.random() < .6 ? 'creak' : 'gull')
        : exterior[Math.floor(Math.random()*exterior.length)];
      this.play(name, { drip:.078, creak:.029, gust:.051, gull:.038, crow:.033 }[name],
        { bus: 'ambience', pan: random(-.8,.8), rate: random(.77,1.1), priority: 0 });
    }
  }
}

export const sfx = new FieldAudio();
