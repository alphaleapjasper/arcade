// Image-based lighting: loads an equirectangular HDR sky, prefilters it with PMREM and gives back
// the environment map for scene.environment plus the raw sky for a background. One load per URL.
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

const loader = new HDRLoader();
const cache = new Map();   // url -> Promise<{ sky, env }>

/** Resolves to { sky: equirect DataTexture, env: PMREM texture }. */
export function loadEnvironment(renderer, url) {
  if (cache.has(url)) return cache.get(url);
  const p = loader.loadAsync(url).then((sky) => {
    sky.mapping = THREE.EquirectangularReflectionMapping;
    sky.colorSpace = THREE.LinearSRGBColorSpace;
    const pm = new THREE.PMREMGenerator(renderer);
    const env = pm.fromEquirectangular(sky).texture;
    pm.dispose();
    return { sky, env };
  });
  cache.set(url, p);
  p.catch(() => cache.delete(url));
  return p;
}
