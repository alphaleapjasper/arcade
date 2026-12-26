// Keyboard and mouse, gamepad and touch, all turned into the same few intentions.
const KEYS = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', ShiftLeft: 'sprint', ShiftRight: 'sprint' };
const PRESS = { Space: 'dodge', KeyJ: 'light', KeyK: 'heavy', KeyF: 'cast', KeyR: 'drink', KeyG: 'call', KeyQ: 'lock', Tab: 'lock' };
const PAD = { 0: 'dodge', 2: 'light', 3: 'heavy', 1: 'drink', 5: 'cast', 11: 'lock', 8: 'call' };       // A X Y B RB R3 View

export class Input {
  constructor(canvas) {
    Object.assign(this, { canvas, held: new Set(), pressed: new Set(), lookX: 0, lookY: 0, stick: null, pad: false, sense: 1, live: false, touch: matchMedia('(pointer: coarse)').matches });
    addEventListener('keydown', (e) => { if (!this.live || e.repeat) return; if (KEYS[e.code]) this.held.add(KEYS[e.code]); if (PRESS[e.code]) this.pressed.add(PRESS[e.code]); if (/^Digit[1-5]$/.test(e.code)) this.pressed.add('raise' + e.code[5]); if (e.code === 'KeyE') this.pressed.add('use'); if (e.code === 'KeyL') this.held.add('guard'); if (['Space', 'Tab'].includes(e.code) || e.code.startsWith('Arrow')) e.preventDefault(); });
    addEventListener('keyup', (e) => { if (KEYS[e.code]) this.held.delete(KEYS[e.code]); if (e.code === 'KeyL') this.held.delete('guard'); });
    addEventListener('blur', () => this.held.clear());
    canvas.addEventListener('mousedown', (e) => { if (!this.live || this.touch) return; if (!document.pointerLockElement) this.grab(); if (e.button === 0) this.pressed.add(e.shiftKey ? 'heavy' : 'light'); if (e.button === 1) { this.pressed.add('lock'); e.preventDefault(); } if (e.button === 2) this.held.add('guard'); });
    addEventListener('mouseup', (e) => { if (e.button === 2) this.held.delete('guard'); });
    addEventListener('contextmenu', (e) => { if (this.live) e.preventDefault(); });
    addEventListener('mousemove', (e) => { if (this.live && document.pointerLockElement === canvas) { this.lookX += e.movementX * 0.0023 * this.sense; this.lookY += e.movementY * 0.0019 * this.sense; } });
    addEventListener('wheel', (e) => { if (this.live && Math.abs(e.deltaY) > 20) this.pressed.add('next'); }, { passive: true });
    this.touches();
  }

  grab() { try { const p = this.canvas.requestPointerLock?.(); p?.catch?.(() => {}); } catch { /* the page may refuse; the keys still work */ } }
  release() { this.held.clear(); this.pressed.clear(); this.stick = null; if (document.pointerLockElement) document.exitPointerLock(); }

  touches() {
    let move = null, look = null;
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => { if (!this.live || e.pointerType === 'mouse') return; c.setPointerCapture(e.pointerId); if (e.clientX < innerWidth * 0.45 && !move) move = { id: e.pointerId, x: e.clientX, y: e.clientY }; else if (!look) look = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
    c.addEventListener('pointermove', (e) => { if (move?.id === e.pointerId) { const dx = (e.clientX - move.x) / 56, dy = (e.clientY - move.y) / 56, l = Math.hypot(dx, dy); this.stick = l > 0.12 ? [dx / Math.max(1, l), dy / Math.max(1, l), l > 1.55] : null; } else if (look?.id === e.pointerId) { this.lookX += (e.clientX - look.x) * 0.006 * this.sense; this.lookY += (e.clientY - look.y) * 0.0045 * this.sense; look.x = e.clientX; look.y = e.clientY; } });
    const end = (e) => { if (move?.id === e.pointerId) { move = null; this.stick = null; } if (look?.id === e.pointerId) look = null; };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  }

  /** Read everything once a frame. Presses are handed over and forgotten. */
  read(dt) {
    let x = (this.held.has('right') ? 1 : 0) - (this.held.has('left') ? 1 : 0), y = (this.held.has('down') ? 1 : 0) - (this.held.has('up') ? 1 : 0), sprint = this.held.has('sprint'), guard = this.held.has('guard');
    if (this.stick) { [x, y, sprint] = this.stick; }
    const p = [...(navigator.getGamepads?.() || [])].find((g) => g?.connected);
    if (p) {
      const dz = (v) => (Math.abs(v) < 0.16 ? 0 : v), [ax, ay, bx, by] = [0, 1, 2, 3].map((i) => dz(p.axes[i] || 0));
      if (ax || ay) { x = ax; y = ay; } this.lookX += bx * Math.abs(bx) * dt * 3.4 * this.sense; this.lookY += by * Math.abs(by) * dt * 2.4 * this.sense;
      p.buttons.forEach((b, i) => { const was = this.padWas?.[i]; if (b.pressed && !was) { this.pad = true; if (PAD[i]) this.pressed.add(PAD[i]); if (i === 9) this.pressed.add('pause'); if (i === 12) this.pressed.add('use'); if (i === 14) this.pressed.add('prev'); if (i === 15) this.pressed.add('next'); } });
      guard ||= !!p.buttons[4]?.pressed; sprint ||= !!p.buttons[10]?.pressed || (p.buttons[7]?.value || 0) > 0.4; this.padWas = p.buttons.map((b) => b.pressed);
    }
    const out = { x, y, sprint, guard, lookX: this.lookX, lookY: this.lookY, pressed: this.pressed };
    this.lookX = this.lookY = 0; this.pressed = new Set();
    return out;
  }
}
