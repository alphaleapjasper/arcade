// Live reflections for the cars: the surroundings drawn into a small cube, a face or two each frame.
import * as THREE from 'three/webgpu';
import { Fn, cubeTexture, float } from 'three/tsl';

export class Probe {
  constructor(film, size = 128) {
    this.film = film;
    this.rt = new THREE.CubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.rt.texture.name = 'output';                                  // so glass knows which buffer is the picture
    this.cam = new THREE.CubeCamera(0.6, 6000, this.rt); this.cam.layers.set(2); film.scene.add(this.cam);
    for (const c of this.cam.children) c.layers.set(2);
    film.sun.layers.enable(2);
    this.face = 0; this.levels = Math.log2(size);
    const tex = this.rt.texture, levels = this.levels;
    /** Environment for a material: sharp for polished paint, blurred by roughness, the last level for soft light. */
    this.env = Fn((_, builder) => { const x = builder.context, dir = x.getUV(null, builder), r = x.getTextureLevel ? x.getTextureLevel(null, builder) : float(1); return cubeTexture(tex, dir, float(r).sqrt().mul(levels - 1.2).sub(0.35).max(0)); })();
  }

  /** Redraw some faces from a point. all: every face, for a start or a cut. */
  update(at, faces = 2, all = false) {
    const { renderer, scene, csm, dome } = this.film, tex = this.rt.texture;
    this.cam.position.copy(at); this.cam.updateMatrixWorld(true); dome.position.copy(at); dome.updateMatrixWorld();
    // last frame's shadows will do for a reflection
    if (csm) for (const l of csm.lights) { l.shadow.autoUpdate = false; l.shadow.needsUpdate = false; }
    if (this.cam.coordinateSystem !== renderer.coordinateSystem) { this.cam.coordinateSystem = renderer.coordinateSystem; this.cam.updateCoordinateSystem(); }
    const was = renderer.getRenderTarget(), n = all ? 6 : faces;
    for (let k = 0; k < n; k++) { tex.generateMipmaps = !this.made || this.face === 5; this.made = true; renderer.setRenderTarget(this.rt, this.face); renderer.render(scene, this.cam.children[this.face]); this.face = (this.face + 1) % 6; }
    tex.generateMipmaps = true; renderer.setRenderTarget(was);
    if (csm) for (const l of csm.lights) l.shadow.autoUpdate = true;
  }
}
