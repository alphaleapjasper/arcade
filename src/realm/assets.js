// Loads the forge's files (public/realm/): packed material textures, models and the sky.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { loading } from '../shared/loading.js';

// game pages live one folder below the site root; the hall sets <html data-root="./">
const ROOT = new URL(`${document.documentElement.dataset.root || '../'}realm/`, document.baseURI);
const url = (path) => new URL(path, ROOT).href;

/** Progress over every file asked for so far: listeners get 0..1. */
export const progress = {
  wanted: 0,
  done: 0,
  listeners: new Set(),
  track(promise) {
    this.wanted++;
    const tick = () => { this.done++; loading.files(this.done, this.wanted); this.listeners.forEach((f) => f(this.done / this.wanted)); };
    promise.then(tick, tick);
    return promise;
  },
};

// ------------------------------------------------------------------ textures
/**
 * Let go of a picture once the GPU has it. The browser keeps the decoded copy otherwise, as big as the texture itself:
 * hundreds of megabytes a game, which an iPad doesn't have. For pictures drawn by one renderer and never changed.
 */
export function uploadOnce(tex) {
  tex.onUpdate = () => { const image = tex.image; if (!(image instanceof ImageBitmap)) return; tex.image = { width: image.width, height: image.height }; image.close(); };
  return tex;
}
/** The same for every picture inside a model. One that two textures share is left alone: the second still has to upload it. */
export function uploadModelOnce(root) {
  const bySource = new Map();
  root.traverse((o) => { for (const m of [o.material].flat()) for (const t of Object.values(m || {})) if (t?.isTexture) bySource.set(t.source, (bySource.get(t.source) || new Set()).add(t)); });
  for (const set of bySource.values()) if (set.size === 1) uploadOnce([...set][0]);
}
const bitmaps = new THREE.ImageBitmapLoader();
// the packed files keep data in alpha, so it must not be multiplied into the colour
bitmaps.setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'flipY' });
const texCache = new Map();

function loadTexture(path, srgb, anisotropy) {
  const tex = new THREE.Texture();
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.flipY = false;
  uploadOnce(tex);
  const ready = progress.track(bitmaps.loadAsync(url(path))).then((img) => { tex.image = img; tex.needsUpdate = true; return tex; });
  return { tex, ready };
}

/**
 * A scanned material: `a` (rgb colour, a height) and `n` (rg normal, b roughness, a occlusion).
 * @param {string} name file name in public/realm/tex
 * @returns {{a: THREE.Texture, n: THREE.Texture, ready: Promise<unknown>}}
 */
export function material(name, anisotropy = 8) {
  if (!texCache.has(name)) {
    const a = loadTexture(`tex/${name}_a.webp`, true, anisotropy), n = loadTexture(`tex/${name}_n.webp`, false, anisotropy);
    const ready = Promise.all([a.ready, n.ready]);
    ready.catch(() => {});   // materialsReady() passes a failure on; a page that has already shown one needn't log the rest
    texCache.set(name, { a: a.tex, n: n.tex, ready });
  }
  return texCache.get(name);
}
export const materialsReady = () => Promise.all([...texCache.values()].map((m) => m.ready));

// ------------------------------------------------------------------ models
const gltf = new GLTFLoader();
gltf.setMeshoptDecoder(MeshoptDecoder);
const modelCache = new Map();

/** The raw glTF (for skinned characters). */
export function loadGltf(path) {
  if (!modelCache.has(path)) modelCache.set(path, progress.track(gltf.loadAsync(url(path))).then((g) => { uploadModelOnce(g.scene); return g; }));
  return modelCache.get(path);
}

/** Undo the compression's quantized transform, so the geometry is plain metres and can be instanced. */
function plain(mesh) {
  const src = mesh.geometry, out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) {
    const n = name === 'color' ? 3 : attr.itemSize;
    const arr = new Float32Array(attr.count * n);
    for (let i = 0; i < attr.count; i++) for (let k = 0; k < n; k++) arr[i * n + k] = attr.getComponent(i, k);
    out.setAttribute(name, new THREE.BufferAttribute(arr, n));
  }
  if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
  out.setIndex(src.index);
  mesh.updateWorldMatrix(true, false);
  out.applyMatrix4(mesh.matrixWorld);
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

/**
 * Static parts by name: {name: [{geometry, material}]} (several when a part has several materials).
 * @param {string} path file under public/realm, e.g. 'arch/column.glb'
 */
export async function parts(path) {
  const g = await loadGltf(path);
  const out = {};
  g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => {
    if (!o.isMesh) return;
    const owner = o.parent && o.parent !== g.scene && o.parent.name && !o.parent.isScene ? o.parent.name : o.name;
    (out[owner] ||= []).push({ geometry: plain(o), material: o.material });
  });
  return out;
}

/** A plain picture with nothing done to its numbers (photographed rooms and skies, coded as value ** 1/2.2). */
export const picture = (path) => { const p = loadTexture(path, false, 4); return p.ready; };

export const loadSky = (name, folder = 'sky') => progress.track(new HDRLoader().loadAsync(url(`${folder}/${name}.hdr`))).then((t) => {
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
});
