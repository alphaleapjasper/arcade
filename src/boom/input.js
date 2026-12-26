// Four ways to say the same three things: a direction, the bomb, your move. Keys, a thumb pad, or a gamepad.
const KEYS = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] }, BOMB = ['Space', 'Enter'], MOVE = ['ShiftLeft', 'ShiftRight', 'KeyE', 'KeyK'];
const BUFFER = 120, DEAD = 16;            // ms a turn pressed early still counts; px a thumb may rest

export class Input {
  constructor(pad) {
    Object.assign(this, { live: false, touch: matchMedia('(pointer: coarse)').matches, held: [], tapped: null, bomb: 0, power: 0, stick: null, thumb: null });
    addEventListener('keydown', (e) => { if (!this.live) return; const d = KEYS[e.code]; if (d || BOMB.includes(e.code) || MOVE.includes(e.code)) e.preventDefault(); if (e.repeat) return; if (d) { this.held = [{ code: e.code, d }, ...this.held.filter((h) => h.code !== e.code)]; this.tapped = { d, at: performance.now() }; } if (BOMB.includes(e.code)) this.bomb = 2; if (MOVE.includes(e.code)) this.power = 2; });
    addEventListener('keyup', (e) => { this.held = this.held.filter((h) => h.code !== e.code); }); addEventListener('blur', () => this.release());
    pad.addEventListener('pointerdown', (e) => { if (!this.live || this.thumb) return; e.preventDefault(); pad.setPointerCapture(e.pointerId); this.thumb = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
    pad.addEventListener('pointermove', (e) => { const t = this.thumb; if (!t || t.id !== e.pointerId) return; const x = e.clientX - t.x, y = e.clientY - t.y, far = Math.hypot(x, y); if (far < DEAD) { this.stick = null; return; } this.stick = Math.abs(x) > Math.abs(y) ? [Math.sign(x), 0] : [0, Math.sign(y)]; if (far > 54) { t.x = e.clientX - x / far * 54; t.y = e.clientY - y / far * 54; } });
    const up = (e) => { if (this.thumb?.id === e.pointerId) { this.thumb = null; this.stick = null; } }; pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
  }
  release() { this.held = []; this.tapped = null; this.bomb = this.power = 0; this.thumb = null; this.stick = null; }

  gamepad() { const g = navigator.getGamepads?.()[0]; if (!g) return null; const x = g.axes[0] || 0, y = g.axes[1] || 0, b = (i) => g.buttons[i]?.pressed, d = b(14) ? [-1, 0] : b(15) ? [1, 0] : b(12) ? [0, -1] : b(13) ? [0, 1] : Math.hypot(x, y) > 0.45 ? (Math.abs(x) > Math.abs(y) ? [Math.sign(x), 0] : [0, Math.sign(y)]) : null, bomb = b(0) || b(7), power = b(2) || b(1) || b(5); if (bomb && !this.was?.bomb) this.bomb = 2; if (power && !this.was?.power) this.power = 2; this.was = { bomb, power }; return d; }

  /** One tick's wish. Of the directions held, the newest that leads somewhere wins, so you can hold the next turn early. */
  read(bout, me) {
    const g = this.gamepad(), p = bout.players[me], [cx, cy] = bout.cellOf(p), open = ([dx, dy]) => !bout.blocked(cx + dx, cy + dy, p), want = this.stick ? [this.stick] : g ? [g] : this.held.map((h) => h.d), soon = this.tapped && performance.now() - this.tapped.at < BUFFER ? this.tapped.d : null; if (soon && !want.some((d) => d === soon)) want.unshift(soon);
    const d = want.find(open) || want[0] || [0, 0], out = { dx: d[0], dy: d[1], bomb: this.bomb > 0, power: this.power > 0 }; this.bomb = Math.max(0, this.bomb - 1); this.power = Math.max(0, this.power - 1); return out;
  }
}
