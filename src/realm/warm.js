// Getting every shader ready behind the loading screen.
//
// Safari builds shaders one at a time, most of a second each, and a page that talks to the GPU meanwhile stands still until
// the whole queue is through. A game needs about a hundred. Left to the first frame, that is a dead screen; left to the first
// frame of play, it is a game that sticks as you enter. So first the frames are drawn, a few objects at a time, only to
// collect the shaders they ask for; then those are built while the page leaves the GPU alone and the poster keeps moving;
// then a last frame or two make sure nothing was missed.
//
// Real frames, not three.js's compileAsync(): that one leaves the shadow maps out. This leans on three.js's insides
// (renderer._pipelines, renderer._getShadowNodes, and the skipping of objects whose shader isn't ready): run tests/ready.cjs
// when it is updated.

const turn = () => new Promise((r) => requestAnimationFrame(r));
const ROUNDS = 6;                 // checking settles in one or two; this only stops a scene that never does
const AT_ONCE = 6;                // builds handed over together, where the browser can use more than one core
const SMOOTH = [40, 110];         // ms a collecting frame should take: more objects next time under the first, fewer over the second

/** three.js reuses its descriptors, so one that has to wait is copied, down to the GPU's own objects. */
function copy(v) {
  if (Array.isArray(v)) return v.map(copy);
  if (!v || typeof v !== 'object' || v instanceof GPUShaderModule || v instanceof GPUPipelineLayout) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)]));
}

const cutOut = (m) => m.alphaTest > 0 || m.alphaHash || [m.alphaTestNode, m.maskNode, m.maskShadowNode, m.castShadowNode].some((n) => n?.isNode);
/**
 * Only things with holes need their surface worked out to cast a shadow. three.js does it for all of them, to read an alpha
 * that a solid thing doesn't use: a second copy of every material to build, and to run again each frame. The shadows are the same.
 */
export function plainShadows(renderer) {
  const own = renderer._getShadowNodes;
  renderer._getShadowNodes = function (material) { const nodes = own.call(this, material); if (nodes.colorNode && !cutOut(material)) nodes.colorNode = null; return nodes; };
}

/**
 * Show everything in these scenes, seen or not. Streaks and bolts are empty until something strikes: they get one blank triangle.
 * @returns {() => void} puts it back
 */
export function showAll(scenes) {
  const was = [];
  for (const s of scenes) s.traverse((o) => {
    const range = o.geometry?.drawRange, empty = range?.count === 0 && o.geometry.attributes.position?.count >= 3;
    was.push([o, o.frustumCulled, o.visible, empty && range]); o.frustumCulled = false; o.visible = true; if (empty) range.count = 3;
  });
  return () => { for (const [o, culled, seen, range] of was) { o.frustumCulled = culled; o.visible = seen; if (range && range.count === 3) range.count = 0; } };
}

/**
 * @param {import('three/webgpu').WebGPURenderer} renderer
 * @param {() => void} draw draws one frame, with everything the game can show in it
 * @param {{scenes?: import('three').Object3D[], views?: (() => void)[], step?: (k: number) => void}} [o]
 *   scenes: what to go through a few objects at a time; views: other places the game can go, each a change to make before one more frame; step: hears 0..1
 */
export async function warm(renderer, draw, { scenes = [], views = [], step = () => {} } = {}) {
  const pipelines = renderer._pipelines, own = pipelines.getForRender, device = renderer.backend.device, waiting = [], hidden = [];
  let jobs = [];
  /** Build what has been asked for. */
  const build = async (onEach = () => {}) => {
    const list = waiting.splice(0), all = jobs.map((j) => j.then(onEach)); jobs = [];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (list.length) { const { wanted, ok, no } = list.shift(); await GPUDevice.prototype.createRenderPipelineAsync.call(device, wanted).then(ok, no); } }));
    await Promise.all(all);
  };
  // The soft light of a sky is baked once, by the first frame that needs it: skipped, it would stay black for good.
  const once = (o) => o.material?.name.startsWith('PMREM_');
  pipelines.getForRender = function (object, promises = null) { return own.call(this, object, promises || (once(object) ? null : jobs)); };
  // Nothing asked for here is thrown away, though moving on to the next view leaves it unused: a build cut short on WebGL never
  // reports back, and a room whose shaders went would have them built again when you walk in.
  pipelines._releasePipeline = pipelines._releaseProgram = () => {};
  if (device) device.createRenderPipelineAsync = (wanted) => new Promise((ok, no) => { waiting.push({ wanted: copy(wanted), ok, no }); });
  for (const s of scenes) s.traverse((o) => { if (o.geometry && o.layers.mask) { hidden.push([o, o.layers.mask]); o.layers.mask = 0; } });
  const count = hidden.length;
  try {
    for (let few = 4; ;) {
      for (const [o, mask] of hidden.splice(0, Math.round(few))) o.layers.mask = mask;
      await turn();               // shadow maps are drawn once a turn, so each frame needs its own
      const t = performance.now(); draw(); const took = performance.now() - t;
      few = took < SMOOTH[0] ? few * 1.6 : took > SMOOTH[1] ? Math.max(1, few / 2) : few;
      if (count) step(0.25 * (1 - hidden.length / count));
      if (!hidden.length) break;
    }
    for (const go of views) { go(); await turn(); draw(); }
    const total = jobs.length; let ready = 0; await build(() => step(0.25 + 0.7 * ++ready / total));
    for (let i = 0; i < ROUNDS; i++) { await turn(); draw(); if (!jobs.length) break; await build(); }
  } finally {
    for (const p of pipelines.caches.values()) for (const kept of [p, p.vertexProgram, p.fragmentProgram]) if (kept) kept.usedTimes++;
    delete pipelines.getForRender; delete pipelines._releasePipeline; delete pipelines._releaseProgram; if (device) delete device.createRenderPipelineAsync;
    for (const [o, mask] of hidden) o.layers.mask = mask;
  }
  await device?.queue.onSubmittedWorkDone();
  step(1);
}
