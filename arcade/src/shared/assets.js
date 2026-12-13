// Model and texture loading shared by the games: glTF with meshopt compression, cached by URL,
// and PBR texture sets (diffuse, normal, ambient-occlusion/roughness/metal) cached by name.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const models = new Map();
const texLoader = new THREE.TextureLoader();
const textures = new Map();

/** Resolves to the loaded glTF scene (shared; clone what you place). */
export function loadModel(url) {
  if (!models.has(url)) {
    const p = gltf.loadAsync(url).then((g) => g.scene);
    p.catch(() => models.delete(url));
    models.set(url, p);
  }
  return models.get(url);
}

/** A texture that fills in when it arrives (usable at once). */
export function texture(url, { srgb = false, repeat = 1, aniso = 4 } = {}) {
  const key = `${url}|${repeat}`;
  if (textures.has(key)) return textures.get(key);
  const t = texLoader.load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = aniso;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  textures.set(key, t);
  return t;
}

/** Resolves once the given textures (default: every one made by texture() so far) have loaded. */
export function texturesReady(list = [...textures.values()]) {
  return Promise.all(list.map((t) => (t.image ? null : new Promise((res) => {
    const check = () => (t.image ? res() : setTimeout(check, 30));
    check();
  }))));
}

/**
 * A PBR material from a texture set at `${base}_{diff,nor,arm}.webp`. opts are passed to
 * MeshStandardMaterial (color tints the diffuse). repeat sets the tiling.
 */
export function pbr(base, { repeat = 1, normalScale = 1, ...opts } = {}) {
  const arm = texture(`${base}_arm.webp`, { repeat });
  return new THREE.MeshStandardMaterial({
    map: texture(`${base}_diff.webp`, { srgb: true, repeat }),
    normalMap: texture(`${base}_nor.webp`, { repeat }),
    normalScale: new THREE.Vector2(normalScale, normalScale),
    aoMap: arm, roughnessMap: arm, metalnessMap: arm,
    roughness: 1, metalness: opts.metalness ?? 1,
    ...opts,
  });
}

/**
 * Bake one model (a node of a loaded scene) into one geometry per material, in the node's own
 * space: [{geometry, material}]. Used to instance props.
 */
export function bakeParts(node) {
  node.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
  const byMat = new Map();
  node.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(g);
  });
  return [...byMat].map(([material, geos]) => ({ geometry: geos.length > 1 ? mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g))) : geos[0], material }));
}

/**
 * Bake a group's direct mesh children into one mesh per material (fewer draw calls). Meshes that
 * move on their own (userData.tilt) and child groups are left as they are.
 */
export function mergeByMaterial(parent) {
  const byMat = new Map();
  for (const o of [...parent.children]) {
    if (!o.isMesh || o.userData.tilt != null) continue;
    o.updateMatrix();
    const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrix);
    for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') geo.deleteAttribute(k);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(geo);
    parent.remove(o);
  }
  for (const [mat, geos] of byMat) {
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    geos.forEach((g) => g.dispose());
    m.castShadow = !mat.isMeshBasicMaterial;
    m.receiveShadow = true;
    parent.add(m);
  }
}
