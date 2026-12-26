// The keeper's controls: keys and mouse, gamepad or touch, as the same few intentions. In the garden view the
// page handles the pointer itself; this only listens for keys.
const HOLD = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyL: 'guard' };
const PRESS = { Space: 'dodge', KeyJ: 'light', KeyK: 'heavy', KeyF: 'cast', KeyQ: 'lock', Tab: 'view', KeyE: 'view', KeyN: 'wave', KeyU: 'up1', KeyX: 'sell', KeyT: 'speed' };
const PAD = { 0: 'dodge', 2: 'light', 3: 'heavy', 1: 'cast', 11: 'lock', 8: 'view', 12: 'up1', 13: 'wave', 9: 'pause' };

export class Input {
  constructor(canvas) {
    Object.assign(this, { canvas, held: new Set(), pressed: new Set(), lookX: 0, lookY: 0, stick: null, sense: 1, live: false, above: false, touch: matchMedia('(pointer: coarse)').matches });
    addEventListener('keydown', (e) => { if (!this.live || e.repeat || e.target.closest?.('input')) return; if (HOLD[e.code]) this.held.add(HOLD[e.code]); if (PRESS[e.code]) this.pressed.add(PRESS[e.code]); if (/^Digit[1-5]$/.test(e.code)) this.pressed.add('kind' + e.code[5]); if (['Space', 'Tab'].includes(e.code) || e.code.startsWith('Arrow')) e.preventDefault(); });
    addEventListener('keyup', (e) => { if (HOLD[e.code]) this.held.delete(HOLD[e.code]); }); addEventListener('blur', () => this.held.clear());
    canvas.addEventListener('mousedown', (e) => { if (!this.live || this.above || this.touch) return; if (!document.pointerLockElement) this.grab(); if (e.button === 0) this.pressed.add(e.shiftKey ? 'heavy' : 'light'); if (e.button === 1) { this.pressed.add('lock'); e.preventDefault(); } if (e.button === 2) this.held.add('guard'); });
    addEventListener('mouseup', (e) => { if (e.button === 2) this.held.delete('guard'); }); addEventListener('contextmenu', (e) => { if (this.live) e.preventDefault(); });
    addEventListener('mousemove', (e) => { if (this.live && document.pointerLockElement === canvas) { this.lookX += e.movementX * 0.0023 * this.sense; this.lookY += e.movementY * 0.0019 * this.sense; } });
    addEventListener('wheel', (e) => { if (this.live && !this.above && Math.abs(e.deltaY) > 20) this.pressed.add('next'); }, { passive: true });
    let move = null, look = null;
    canvas.addEventListener('pointerdown', (e) => { if (!this.live || this.above || e.pointerType === 'mouse') return; canvas.setPointerCapture(e.pointerId); const p = { id: e.pointerId, x: e.clientX, y: e.clientY }; if (e.clientX < innerWidth * 0.45 && !move) move = p; else if (!look) look = p; });
    canvas.addEventListener('pointermove', (e) => { if (move?.id === e.pointerId) { const x = (e.clientX - move.x) / 56, y = (e.clientY - move.y) / 56, l = Math.hypot(x, y); this.stick = l > 0.12 ? [x / Math.max(1, l), y / Math.max(1, l), l > 1.55] : null; } else if (look?.id === e.pointerId) { this.lookX += (e.clientX - look.x) * 0.006 * this.sense; this.lookY += (e.clientY - look.y) * 0.0045 * this.sense; look.x = e.clientX; look.y = e.clientY; } });
    const end = (e) => { if (move?.id === e.pointerId) { move = null; this.stick = null; } if (look?.id === e.pointerId) look = null; }; canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  }

  grab() { try { const p = this.canvas.requestPointerLock?.(); p?.catch?.(() => {}); } catch { /* a page may refuse; keys still work */ } }
  release() { this.held.clear(); this.pressed.clear(); this.stick = null; if (document.pointerLockElement) document.exitPointerLock(); }

  read(dt) {
    let x = (this.held.has('right') ? 1 : 0) - (this.held.has('left') ? 1 : 0), y = (this.held.has('down') ? 1 : 0) - (this.held.has('up') ? 1 : 0), sprint = this.held.has('sprint'), guard = this.held.has('guard');
    if (this.stick) [x, y, sprint] = this.stick;
    const p = [...(navigator.getGamepads?.() || [])].find((g) => g?.connected);
    if (p) { const dz = (v) => (Math.abs(v) < 0.16 ? 0 : v), [a, b, c, d] = [0, 1, 2, 3].map((i) => dz(p.axes[i] || 0)); if (a || b) { x = a; y = b; } this.lookX += c * Math.abs(c) * dt * 3.4 * this.sense; this.lookY += d * Math.abs(d) * dt * 2.4 * this.sense; p.buttons.forEach((q, i) => { if (q.pressed && !this.was?.[i] && PAD[i]) this.pressed.add(PAD[i]); }); guard ||= !!p.buttons[4]?.pressed; sprint ||= (p.buttons[7]?.value || 0) > 0.4; this.was = p.buttons.map((q) => q.pressed); }
    const out = { x, y, sprint, guard, lookX: this.lookX, lookY: this.lookY, pressed: this.pressed }; this.lookX = this.lookY = 0; this.pressed = new Set(); return out;
  }
}
