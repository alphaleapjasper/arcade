// Hands on the wheel: keys, a gamepad, or a thumb. Keys are eased so a tap is a nudge and a hold is full lock.
import { ease, lock, wind } from './hands.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const KEYS = { left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], gas: ['ArrowUp', 'KeyW'], brake: ['ArrowDown', 'KeyS'], hand: ['Space'], up: ['KeyE', 'ShiftLeft'], down: ['KeyQ', 'ControlLeft'] };

export class Input {
  constructor(el) {
    this.touch = matchMedia('(pointer: coarse)').matches; this.held = new Set(); this.steer = 0; this.gas = 0; this.brake = 0; this.live = false; this.shift = 0; this.pad = { steer: 0, brake: 0, x: null, id: null }; this.acts = []; this.was = {};
    addEventListener('keydown', (e) => { if (!this.live || e.metaKey) return; if (Object.values(KEYS).flat().includes(e.code)) { e.preventDefault(); if (!e.repeat) { if (KEYS.up.includes(e.code)) this.shift = 1; if (KEYS.down.includes(e.code)) this.shift = -1; } this.held.add(e.code); } });
    addEventListener('keyup', (e) => this.held.delete(e.code)); addEventListener('blur', () => this.release());
    const move = (e) => { if (e.pointerId === this.pad.id) this.pad.steer = clamp(-(e.clientX - this.pad.x) / 74, -1, 1); };
    el.addEventListener('pointerdown', (e) => { if (!this.live || e.pointerType === 'mouse' || e.clientX > innerWidth * 0.55 || this.pad.id !== null) return; this.pad.id = e.pointerId; this.pad.x = e.clientX; }); addEventListener('pointermove', move); for (const n of ['pointerup', 'pointercancel']) addEventListener(n, (e) => { if (e.pointerId === this.pad.id) { this.pad.id = null; this.pad.steer = 0; } });
  }

  release() { this.held.clear(); this.pad.steer = 0; this.pad.brake = 0; this.pad.id = null; }
  down(k) { return KEYS[k].some((c) => this.held.has(c)); }

  /** Read everything into the car's controls. @returns {boolean} whether anybody is driving */
  read(car, dt) {
    const c = car.in, v = Math.abs(car.vx), g = [...(navigator.getGamepads?.() || [])].find((p) => p && p.connected && p.axes.length >= 2), key = (this.down('left') ? 1 : 0) - (this.down('right') ? 1 : 0);
    this.steer = wind(this.steer, key, v, dt);
    this.gas = ease(this.gas, this.down('gas') ? 1 : 0, this.down('gas') ? 5 : 9, dt); this.brake = ease(this.brake, this.down('brake') ? 1 : 0, this.down('brake') ? 5.5 : 11, dt);
    let steer = lock(this.steer), gas = this.gas, brake = this.brake, hand = this.down('hand') ? 1 : 0, shift = this.shift; this.shift = 0;
    if (this.touch) { this.soft = ease(this.soft || 0, this.pad.steer, 5, dt); steer = clamp(steer + this.soft * Math.abs(this.soft) ** 0.25, -1, 1); brake = Math.max(brake, this.pad.brake); if (!this.pad.brake) gas = Math.max(gas, 1); }
    if (g) { const x = g.axes[0], s = Math.max(0, Math.abs(x) - 0.06) / 0.94, b = (i) => g.buttons[i]?.value || 0, hit = (i) => { const on = !!g.buttons[i]?.pressed, r = on && !this.was[i]; this.was[i] = on; return r; }; if (s > 0) steer = -Math.sign(x) * s ** 1.45; gas = Math.max(gas, b(7)); brake = Math.max(brake, b(6)); hand = Math.max(hand, b(0)); if (hit(5)) shift = 1; if (hit(4)) shift = -1; if (hit(3)) this.acts.push('view'); if (hit(9)) this.acts.push('pause'); if (hit(8)) this.acts.push('reset'); }
    // held at a stop, the brake is reverse
    car.reverse = brake > 0.5 && gas < 0.1; c.steer = steer; c.hand = hand; if (shift > 0) c.up = true; if (shift < 0) c.down = true;
    c.throttle = gas; c.brake = brake; return gas > 0.05 || brake > 0.05 || Math.abs(steer) > 0.02;
  }
}
