// Step 1 of the loading screens' artwork: photographs the games' own models straight on, each part in a flat colour, for
// posters.py to trace. Needs the dev server (three.js comes from it) and Playwright.
//   npm run dev &   node tools/art/posters.cjs [http://localhost:5173/]   then   python tools/art/posters.py
'use strict';
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const base = process.argv[2] || 'http://localhost:5173/', out = path.join(__dirname, '.raw', 'posters');
// red: the solid shape   green: what lights up (glass, crystal, rope)   yellow, magenta: head and tail lamps
const JOBS = {
  car: { glb: 'realm/gt/gt_near.glb', from: 'x', groups: { '#ff0000': 'paint|cover|wing|mirror|under|black|carbon|mesh|tow|steel|pipe', '#00ff00': 'glass|screen|cabin|driver', '#ffff00': 'lamp|lens|drl', '#ff00ff': 'tail' } },
  bomb: { glb: 'realm/toys/bomb.glb', from: 'z', groups: { '#ff0000': 'iron', '#00ff00': 'rope' } },
  ...Object.fromEntries(['pulse', 'arc', 'frost', 'mortar', 'lance'].map((k) => [`beacon_${k}`, { glb: `realm/beacon/beacon_${k}.glb`, from: 'z', only: '2$', groups: { '#ff0000': 'bronze|stone|tile|wood', '#00ff00': 'glass|crystal|orb|ice' } }])),
};

async function photograph(j) {
  const T = await import('/node_modules/three/build/three.module.js'), { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js'), { MeshoptDecoder } = await import('/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js');
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); T.ColorManagement.enabled = false;
  const model = await loader.loadAsync(`/${j.glb}`), scene = new T.Scene(), box = new T.Box3(), only = j.only && new RegExp(j.only); model.scene.updateMatrixWorld(true);
  model.scene.traverse((o) => {
    if (!o.isMesh || (only && !only.test(o.name) && !only.test(o.parent?.name || ''))) return;
    const hit = Object.entries(j.groups).find(([, re]) => new RegExp(re).test(`${o.name}|${o.parent?.name || ''}`)); if (!hit) return;
    const m = new T.Mesh(o.geometry, new T.MeshBasicMaterial({ color: new T.Color(hit[0]), side: T.DoubleSide })); m.applyMatrix4(o.matrixWorld); m.updateMatrixWorld(true); scene.add(m); box.expandByObject(m);
  });
  const mid = box.getCenter(new T.Vector3()), size = box.getSize(new T.Vector3()), w = (j.from === 'x' ? size.z : size.x) * 1.02, W = 1600, H = Math.round(W * size.y / w) + 8;
  const cam = new T.OrthographicCamera(-w / 2, w / 2, w / 2 * H / W, -w / 2 * H / W, 0.01, 200); cam.position.copy(mid); cam.position[j.from] += 50; cam.lookAt(mid);
  const r = new T.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, alpha: true }); r.outputColorSpace = T.LinearSRGBColorSpace; r.setSize(W, H, false); r.render(scene, cam);
  const png = r.domElement.toDataURL(); r.dispose(); return { png, metre: W / w, mid: mid.toArray() };
}

(async () => {
  fs.mkdirSync(out, { recursive: true }); const browser = await chromium.launch({ channel: 'chromium' }), page = await browser.newPage(), scale = {};
  await page.route('**/blank.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })); await page.goto(new URL('blank.html', base).href);
  for (const [name, job] of Object.entries(JOBS)) { const { png, ...rest } = await page.evaluate(photograph, job); fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(png.split(',')[1], 'base64')); scale[name] = rest; console.log(name); }
  fs.writeFileSync(path.join(out, 'scale.json'), JSON.stringify(scale)); await browser.close();
})();
