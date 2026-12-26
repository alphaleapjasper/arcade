// The live screens in the cockpit: the dash display, the shift lights and the rear-view monitor.
import * as THREE from 'three/webgpu';
import { float, floor, mix, select, sin, smoothstep, texture, time, uniform, uv, vec2, vec3 } from 'three/tsl';

export class Cockpit {
  constructor(film) {
    this.film = film; this.rpm = uniform(0); this.pit = uniform(0);
    const c = this.canvas = document.createElement('canvas'); c.width = 640; c.height = 340; this.x = c.getContext('2d');
    this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4; this.tex.flipY = true;
    const pane = (node, rough = 0.12) => { const m = new THREE.MeshStandardNodeMaterial(); m.colorNode = vec3(0.004); m.roughnessNode = float(rough); m.metalnessNode = float(0); m.emissiveNode = node; return m; };
    const flip = vec2(uv().x, uv().y.oneMinus());                         // the forge writes v downward
    this.display = pane(texture(this.tex, flip).rgb.mul(1.5));
    const k = floor(uv().x.mul(12)), lit = this.rpm.sub(0.62).div(0.36).mul(12).sub(k).clamp(0, 1), flash = select(this.rpm.greaterThan(0.985), sin(time.mul(70)).greaterThan(0).select(1, 0.05), 1);
    const hue = select(k.lessThan(4), vec3(0.05, 1, 0.12), select(k.lessThan(8), vec3(1, 0.42, 0.03), vec3(0.10, 0.20, 1)));
    this.leds = pane(hue.mul(lit).mul(flash).mul(7).add(0.01), 0.3);
    this.rt = new THREE.RenderTarget(384, 118, { type: THREE.HalfFloatType }); this.rt.texture.name = 'output';
    this.eye = new THREE.PerspectiveCamera(22, 384 / 118, 0.5, 1500); this.eye.layers.set(0);
    this.rearview = pane(mix(texture(this.rt.texture, vec2(uv().x, uv().y.oneMinus())).rgb, vec3(0), smoothstep(0.5, 0.485, uv().y.sub(0.5).abs()).oneMinus()).mul(0.9));
    this.t = 0; this.n = 0;
  }

  /** Look out of the back of the car for the monitor. */
  mirror(view, faces) {
    if (faces === false) return;
    const e = this.eye, b = view.body, { renderer, scene, csm, dome } = this.film;
    e.position.set(0, 1.02, -2.25); b.updateWorldMatrix(true, false); e.position.applyMatrix4(b.matrixWorld);
    const f = new THREE.Vector3(0, -0.035, -1).transformDirection(b.matrixWorld); e.up.set(0, 1, 0); e.lookAt(f.add(e.position)); e.updateMatrixWorld(); dome.position.copy(e.position); dome.updateMatrixWorld();
    if (csm) for (const l of csm.lights) { l.shadow.autoUpdate = false; l.shadow.needsUpdate = false; }
    const was = renderer.getRenderTarget(); renderer.setRenderTarget(this.rt); renderer.render(scene, e); renderer.setRenderTarget(was);
    if (csm) for (const l of csm.lights) l.shadow.autoUpdate = true;
  }

  /** @param {{gear: string, kmh: number, rpm: number, lap: string, last: string, best: string, delta: number, place: string, temps: number[], tc: boolean, abs: boolean, fuel: number}} d */
  update(d, dt) {
    this.rpm.value = d.rpm; this.t += dt; if (this.t < 0.066) return; this.t = 0;
    const x = this.x, W = 640, H = 340, text = (s, px, py, size, col = '#e8eef2', al = 'left', w = 700) => { x.font = `${w} ${size}px "Chakra Petch", Arial, sans-serif`; x.fillStyle = col; x.textAlign = al; x.fillText(s, px, py); };
    x.fillStyle = '#05080b'; x.fillRect(0, 0, W, H); x.textBaseline = 'alphabetic';
    // rev bar across the top
    for (let i = 0; i < 40; i++) { const on = d.rpm > 0.2 + i * 0.02; x.fillStyle = on ? (i > 33 ? '#ff3b30' : i > 26 ? '#ffb020' : '#35d0ff') : '#14202a'; x.fillRect(16 + i * 15.3, 14, 12, 26); }
    x.strokeStyle = '#22323e'; x.lineWidth = 2; x.strokeRect(236, 56, 168, 196); text(d.gear, 320, 226, 200, '#ffffff', 'center');
    text('KM/H', 20, 82, 20, '#7f98a8'); text(String(d.kmh), 20, 138, 62);
    text('LAP', 20, 176, 20, '#7f98a8'); text(d.lap, 20, 214, 40);
    text('POS', 130, 176, 20, '#7f98a8'); text(d.place, 130, 214, 40);
    text('LAST', 424, 82, 20, '#7f98a8'); text(d.last, 424, 118, 36); text('BEST', 424, 150, 20, '#7f98a8'); text(d.best, 424, 186, 36, '#d08bff');
    const dl = d.delta; text('DELTA', 424, 216, 20, '#7f98a8'); text(dl == null ? '-.--' : `${dl > 0 ? '+' : ''}${dl.toFixed(2)}`, 424, 250, 38, dl == null ? '#e8eef2' : dl > 0 ? '#ff5b4d' : '#4be07a');
    // tyres by temperature
    d.temps.forEach((t, i) => { const px = 20 + i * 54, c = t < 65 ? '#3b8cff' : t < 105 ? '#3ddc6a' : t < 125 ? '#ffb020' : '#ff3b30'; x.fillStyle = c; x.fillRect(px, 268, 46, 50); text(String(Math.round(t)), px + 23, 301, 22, '#05080b', 'center'); });
    const lamp = (s, px, on, col) => { x.fillStyle = on ? col : '#101a21'; x.fillRect(px, 268, 84, 50); text(s, px + 42, 302, 24, on ? '#05080b' : '#4c606d', 'center'); };
    lamp('TC', 246, d.tc, '#ffb020'); lamp('ABS', 340, d.abs, '#35d0ff'); text('BIAS 57.5', 624, 302, 24, '#7f98a8', 'right');
    this.tex.needsUpdate = true;
  }
}
