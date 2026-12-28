// Instanced paint, projectile trails and airborne particles.
import * as THREE from 'three/webgpu';

const MAX_SPLATS = 780;
const MAX_PROJS = 128;
const MAX_PARTS = 560;
const MAX_GRENS = 16;
const NUM_SMOKE = 68;
const NUM_DUST = 96;

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _qSpin = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _sc = new THREE.Vector3();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _flow = new THREE.Vector3();
const _tangent = new THREE.Vector3();
const _bitangent = new THREE.Vector3();
const _col = new THREE.Color();

// One atlas supplies the opacity and tangent-space height gradients of four different impacts.
async function makeSplatMaps() {
  const image = new Image();
  image.src = 'art/impacts.webp';
  await image.decode();
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  ctx.drawImage(image, 0, 0, S, S);
  // Extract height field & derive crisp 3D wet meniscus normal map!
  const src = ctx.getImageData(0, 0, S, S).data;
  const nData = new Uint8Array(S * S * 4);
  const hAt = (x, y) => {
    const ix = Math.max(0, Math.min(S - 1, x)), iy = Math.max(0, Math.min(S - 1, y));
    // Raised rounded meniscus profile on thick paint droplets
    const raw = src[(iy * S + ix) * 4] / 255;
    return Math.sqrt(Math.max(0, raw));
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * 2.8;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * 2.8;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const o = (y * S + x) * 4;
      nData[o + 0] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      nData[o + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      nData[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      nData[o + 3] = 255;
    }
  }

  const alphaTex = new THREE.CanvasTexture(c);
  alphaTex.anisotropy = 8;
  const normTex = new THREE.DataTexture(nData, S, S, THREE.RGBAFormat);
  normTex.flipY = true;
  normTex.generateMipmaps = true;
  normTex.minFilter = THREE.LinearMipMapLinearFilter;
  normTex.needsUpdate = true;
  normTex.wrapS = normTex.wrapT = THREE.ClampToEdgeWrapping;
  const visor = ['#00bfea', '#ff540b'].map(color => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = S;
    const brush = canvas.getContext('2d');
    brush.fillStyle = color;
    brush.fillRect(0,0,S,S);
    const layer = brush.getImageData(0,0,S,S);
    // Shade the visor from the same height field as the wet world paint.
    // Bake the glints once so the HUD only has to composite each hit.
    const ink = layer.data;
    for (let i = 0; i < src.length; i += 4) {
      ink[i+3] = src[i];
      if (!src[i]) continue;
      const light = (.7 * nData[i+1] - .5 * nData[i] - 25.5) / 127.5;
      const shade = .77 + light * .34 + .16 * src[i] / 255;
      const glint = Math.max(0, light - .46) * 430;
      for (let k = 0; k < 3; k++) ink[i+k] = ink[i+k] * shade + glint;
    }
    brush.putImageData(layer,0,0);
    return canvas;
  });
  return { alphaTex, normTex, visor };
}

/** Soft organic multi-lobe volumetric cloud billow sprite for Battlefield 6 combat smoke plumes! */
function makeSmokeTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);

  let s = 314159;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

  // Layer 22 soft overlapping radial cloud puffs inside a safe circular falloff (zero square borders!)
  for (let i = 0; i < 22; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = Math.pow(rnd(), 0.85) * S * 0.23;
    const px = S * 0.5 + Math.cos(ang) * dist;
    const py = S * 0.5 + Math.sin(ang) * dist;
    const rad = S * (0.14 + rnd() * 0.16);
    // Slight top-lit internal shading so billows have 3D cloud volume
    const lift = Math.max(0.55, Math.min(1.0, 0.78 - ((py - S * 0.5) / S) * 0.55));
    const v = Math.round(lift * 255);
    const g = ctx.createRadialGradient(px, py, rad * 0.05, px, py, rad);
    g.addColorStop(0.0, `rgba(${v},${v},${v},0.16)`);
    g.addColorStop(0.52, `rgba(${v},${v},${v},0.07)`);
    g.addColorStop(1.0, `rgba(${v},${v},${v},0.0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class PaintFX {
  constructor(scene, overlay) {
    this.scene = scene;
    this.t = 0;

    // Physically grounded wet acrylic paint pigments (rich under AgX, never neon!)
    this.teamCol = [new THREE.Color('#00bfea'), new THREE.Color('#ff540b')];
    this.shellCol = [new THREE.Color('#28b8f5'), new THREE.Color('#f25528')];

    // 1. 3D Normal-Mapped Glossy Wet Acrylic Paint Splatters
    const splatMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      normalScale: new THREE.Vector2(1.4, 1.4),
      transparent: true,
      opacity: 0.94,
      alphaTest: 0.04,
      roughness: 0.08,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      depthWrite: false,
    });
    this.splatTextures = makeSplatMaps().then(({alphaTex, normTex, visor}) => {
      splatMat.alphaMap = alphaTex;
      splatMat.normalMap = normTex;
      this.visor = visor;
    });
    this.splats = Array.from({length:4}, (_, tile) => {
      const geo = new THREE.PlaneGeometry(1,1);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, (uv.getX(i) + tile%2)*.5, (uv.getY(i) + (tile>>1))*.5);
      }
      const batch = new THREE.InstancedMesh(geo, splatMat, MAX_SPLATS/4);
      batch.frustumCulled = false;
      batch.renderOrder = 2;
      batch.setColorAt(0, this.teamCol[0]);
      batch.count = 0;
      scene.add(batch);
      return batch;
    });
    this.splatCursor = this.splatCount = this.permanentCount = 0;
    this.spreading = new Map();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);


    // .68 inch gelatin shells. The short, tapered blur is lit by the
    // same environment as the shell and never adds light to the scene.
    const ballGeo = new THREE.SphereGeometry(.00864, 12, 8);
    const ballMat = new THREE.MeshPhysicalMaterial({ roughness: .22, clearcoat: .8, clearcoatRoughness: .09 });
    const blurGeo = new THREE.SphereGeometry(1, 8, 6);
    const blurMat = new THREE.MeshStandardMaterial({
      roughness: .44, transparent: true, opacity: .23, depthWrite: false,
    });
    this.projBalls = new THREE.InstancedMesh(ballGeo, ballMat, MAX_PROJS);
    this.projStreaks = new THREE.InstancedMesh(blurGeo, blurMat, MAX_PROJS);
    for (const mesh of [this.projBalls, this.projStreaks]) {
      mesh.frustumCulled = false;
      mesh.setColorAt(0, this.shellCol[0]);
      mesh.count = 0;
      scene.add(mesh);
    }
    this.launches = new Map();

    // 3. Paint Grenade Canisters
    const grenGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.14, 12);
    const grenMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.36, metalness: 0.65 });
    this.grenMeshes = new THREE.InstancedMesh(grenGeo, grenMat, MAX_GRENS);
    this.grenMeshes.frustumCulled = false;
    for (let i = 0; i < MAX_GRENS; i++) {
      this.grenMeshes.setMatrixAt(i, zero);
      this.grenMeshes.setColorAt(i, this.teamCol[0]);
    }
    scene.add(this.grenMeshes);

    // Droplets and embers share a bounded particle pool.
    const partGeo = new THREE.SphereGeometry(.01, 7, 5);
    const partMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: .17, metalness: .02,
    });
    this.partMesh = new THREE.InstancedMesh(partGeo, partMat, MAX_PARTS);
    this.partMesh.frustumCulled = false;
    this.parts = Array.from({ length: MAX_PARTS }, () => ({
      active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      life: 0, maxLife: 1, size: 1, grav: 13,
    }));
    this.partCursor = 0;
    for (let i = 0; i < MAX_PARTS; i++) {
      this.partMesh.setMatrixAt(i, zero);
      this.partMesh.setColorAt(i, this.teamCol[0]);
    }
    scene.add(this.partMesh);

    // 5. Battlefield 6 Volumetric Smoke Plumes & Smoldering Barrel Fires!
    this.initBattlefieldAtmosphere(overlay);
  }

  initBattlefieldAtmosphere(overlay) {
    const smokeTex = makeSmokeTexture();
    // A small pool of expanding, short-lived condensation wisps.
    const jetGeo = new THREE.PlaneGeometry(1, 1);
    this.jetCursor = 0;
    this.jets = Array.from({length: 12}, () => {
      const mesh = new THREE.Mesh(jetGeo, new THREE.MeshBasicMaterial({
        map: smokeTex, transparent: true, depthWrite: false, color: 0xdce6e9,
      }));
      mesh.visible = false;
      mesh.renderOrder = 5;
      overlay.add(mesh);
      return {mesh, origin: new THREE.Vector3(), direction: new THREE.Vector3()};
    });
    const smokeGeo = new THREE.PlaneGeometry(1, 1);
    const smokeMat = new THREE.MeshBasicMaterial({
      map: smokeTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.30,
      depthWrite: false,
    });
    this.smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, NUM_SMOKE);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.renderOrder = 4;
    this.scene.add(this.smokeMesh);

    // 4 Distant/Perimeter Battlefield Smoke Columns (cohesive towering plumes behind the action, never blocking near lens!)
    const emitters = [
      { x: -16.5, y: 2.2, z:  28.5, r: 3.2, rise: 1.55, driftX: 0.55, driftZ: 0.25, maxH: 22.0, dark: true },
      { x:  14.5, y: 2.0, z: -29.5, r: 3.0, rise: 1.50, driftX: 0.50, driftZ: 0.20, maxH: 20.0, dark: true },
      { x: -42.5, y: 1.5, z:  -4.0, r: 3.6, rise: 1.35, driftX: 0.45, driftZ: 0.35, maxH: 21.0, dark: false },
      { x:  -7.0, y: 3.0, z: -40.0, r: 4.8, rise: 1.75, driftX: 0.75, driftZ: 0.25, maxH: 30.0, dark: true },
    ];
    this.smokePuffs = Array.from({ length: NUM_SMOKE }, (_, i) => {
      const em = emitters[i % emitters.length];
      return {
        em,
        phase: (i / NUM_SMOKE),
        spin: (i % 2 === 0 ? 1 : -1) * (0.08 + (i % 5) * 0.03),
        offX: ((i * 37) % 9 - 4) * 0.08,
        offZ: ((i * 53) % 9 - 4) * 0.08,
      };
    });

    // Warm flickering ember point lights + rising sparks on smoldering courtyard drums (NO flat orange balls!)
    this.fireLights = [];
    for (const [fx, fy, fz] of [[-7.9, 0.98, -4.3], [7.9, 0.98, 4.3]]) {
      const light = new THREE.PointLight('#ff6e1a', 4.6, 10.5, 1.8);
      light.position.set(fx, fy + 0.30, fz);
      this.scene.add(light);
      this.fireLights.push({ light, x: fx, y: fy, z: fz });
    }

    // Sunlit Floating Golden Dust Motes inside Turbine Hall godrays!
    const dustGeo = new THREE.CircleGeometry(0.005, 6);
    const dustMat = new THREE.MeshBasicMaterial({
      color: '#ffd998', transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, NUM_DUST);
    this.dustMesh.frustumCulled = false;
    this.dustSeeds = Array.from({ length: NUM_DUST }, (_, i) => ({
      x: -34.5 + ((i * 73) % 100) * 0.16,
      y: 0.6 + ((i * 41) % 100) * 0.068,
      z: -20.0 + ((i * 97) % 100) * 0.40,
      ph: i * 1.37,
    }));
    this.scene.add(this.dustMesh);
  }

  addSplat(x, y, z, nx, ny, nz, team, size = 0.34, spray = true, hit = null, solid = null) {
    const idx = this.splatCursor;
    this.splatCursor = idx+1 === MAX_SPLATS ? this.permanentCount : idx+1;
    this.splatCount = Math.min(MAX_SPLATS, this.splatCount + 1);

    const marker = hit?.projectileId != null;
    const realSize = Math.min(1.45, Math.max(.2, size * (marker ? .78 : .84)));
    const off = .002 + (idx % 16) * .00012;
    _v.set(nx, ny, nz).normalize();
    _q.setFromUnitVectors(_zAxis, _v);
    let spin = Math.abs(ny) > .7 ? Math.random() * Math.PI * 2 : (Math.random() - .5) * .55;
    let stretch = 1;
    if (marker) {
      // Resolve the incoming velocity into the plane of the receiver.
      _flow.set(hit.dx, hit.dy, hit.dz).projectOnPlane(_v);
      const grazing = _flow.lengthSq();
      if (grazing > .18) {
        _tangent.copy(_flow).applyQuaternion(_qSpin.copy(_q).invert());
        spin = Math.atan2(_tangent.y, _tangent.x) + (Math.random() - .5) * .24;
        stretch += grazing * .85;
      }
    }
    _qSpin.setFromAxisAngle(_v, spin);
    _q.premultiply(_qSpin);
    _sc.set(realSize * stretch * (.9 + Math.random() * .25), realSize / Math.sqrt(stretch), 1);
    _v2.set(x, y, z);
    if (marker && solid && Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz)) > .999) {
      // Bound the dense core on narrow edges. Only fine overspray can extend past the face.
      _tangent.set(1,0,0).applyQuaternion(_q);
      _bitangent.set(0,1,0).applyQuaternion(_q);
      for (let i = 0; i < 3; i++) {
        if (Math.abs(_v.getComponent(i)) > .99) continue;
        const radius = .28 * (Math.abs(_tangent.getComponent(i)) * _sc.x + Math.abs(_bitangent.getComponent(i)) * _sc.y);
        const c = _v2.getComponent(i), lo = solid.min[i], hi = solid.max[i];
        if (c < lo || c > hi || radius < .001) continue;
        const scale = Math.min(1, (hi - lo) / (2 * radius), .55 + Math.min(c - lo, hi - c) / radius);
        _sc.x *= scale;
        _sc.y *= scale;
        _v2.setComponent(i, THREE.MathUtils.clamp(c, lo + radius * scale, hi - radius * scale));
      }
    }
    _v2.addScaledVector(_v, off);
    const batch = this.splats[idx % 4], slot = idx >> 2;
    batch.count = Math.max(batch.count, slot + 1);
    if (spray) {
      this.spreading.set(idx, {batch, slot, position: _v2.clone(), rotation: _q.clone(), size: _sc.clone(), age: 0});
      _sc.x *= .46;
      _sc.y *= .55;
    }
    batch.setMatrixAt(slot, _m4.compose(_v2, _q, _sc));

    _col.copy(this.teamCol[team] || this.teamCol[0]);
    _col.offsetHSL((Math.random() - 0.5) * 0.02, 0.02, (Math.random() - 0.5) * 0.05);
    if (!spray) _col.multiplyScalar(.45+Math.random()*.32);
    batch.setColorAt(slot, _col);
    batch.instanceMatrix.needsUpdate = true;
    batch.instanceColor.needsUpdate = true;

    if (spray) this.burst(x + nx * .012, y + ny * .012, z + nz * .012, nx, ny, nz, team,
      marker ? 18 : 12, marker ? 3.8 : 5.6, marker ? _flow : null);
  }

  burst(x, y, z, nx, ny, nz, team, count = 8, speed = 5.0, flow = null) {
    const baseCol = this.teamCol[team] || this.teamCol[0];
    if (flow) {
      _v.set(nx, ny, nz).normalize();
      _q.setFromUnitVectors(_zAxis, _v);
    }
    for (let i = 0; i < count; i++) {
      const idx = this.partCursor;
      this.partCursor = (this.partCursor + 1) % MAX_PARTS;
      const p = this.parts[idx];
      p.active = true;
      p.x = x; p.y = y; p.z = z;
      const angle = (i + Math.random()) * 2 * Math.PI / count;
      const spd = speed * (.34 + Math.random() * .87);
      if (flow) {
        // A shallow crown around the contact, swept forward by the tangential velocity.
        _v2.set(Math.cos(angle), Math.sin(angle), .09 + Math.random() ** 2 * .72)
          .applyQuaternion(_q).addScaledVector(flow, .88).multiplyScalar(spd);
      } else {
        _v2.set(Math.cos(angle) + nx, Math.random() * 1.5 - .65 + ny, Math.sin(angle) + nz).multiplyScalar(spd);
      }
      p.vx = _v2.x; p.vy = _v2.y; p.vz = _v2.z;
      p.maxLife = flow ? .12 + Math.random() * .2 : .24 + Math.random() * .26;
      p.life = p.maxLife;
      p.size = (.25 + Math.random() * .62) * (flow ? 1 : 1.4);
      p.grav = 9.81;
      this.partMesh.setColorAt(idx, baseCol);
    }
    if (this.partMesh.instanceColor) this.partMesh.instanceColor.needsUpdate = true;
  }

  spawnEmber(x, y, z) {
    const idx = this.partCursor;
    this.partCursor = (this.partCursor + 1) % MAX_PARTS;
    const p = this.parts[idx];
    p.active = true;
    p.x = x + (Math.random() - 0.5) * 0.36;
    p.y = y + Math.random() * 0.15;
    p.z = z + (Math.random() - 0.5) * 0.36;
    p.vx = 0.4 + (Math.random() - 0.3) * 1.1;
    p.vy = 1.8 + Math.random() * 2.4;
    p.vz = (Math.random() - 0.5) * 0.9;
    p.maxLife = 0.8 + Math.random() * 0.9;
    p.life = p.maxLife;
    p.size = 0.45 + Math.random() * 0.45;
    p.grav = -0.6;
    _col.setRGB(3.2, 1.35 + Math.random() * 0.8, 0.25); // triggers subtle HDR ember bloom!
    this.partMesh.setColorAt(idx, _col);
    if (this.partMesh.instanceColor) this.partMesh.instanceColor.needsUpdate = true;
  }

  launch(shot, muzzle, visible) {
    // Keep the swept collision ray inside the player. Only the visible
    // projectile converges from the barrel onto that ray over the first metres.
    const offset = new THREE.Vector3(muzzle.x-shot.x, muzzle.y-shot.y, muzzle.z-shot.z);
    this.launches.set(shot.projectileId, {offset, shot, until: this.t + .12});
    if (!visible) return;
    const jet = this.jets[this.jetCursor++ % this.jets.length];
    jet.origin.copy(muzzle);
    jet.direction.set(shot.dx, shot.dy, shot.dz).addScaledVector(offset, -.3).normalize();
    jet.spin = Math.random() * Math.PI * 2;
    jet.age = 0;
    jet.mesh.visible = true;
  }

  clear() {
    for (const batch of this.splats) batch.count = 0;
    this.splatCursor = this.splatCount = this.permanentCount = 0;
    for (const p of this.parts) p.active = false;
    this.launches.clear();
    this.spreading.clear();
    for (const jet of this.jets) jet.mesh.visible = false;
  }

  update(dt, match, camera, alpha = 1) {
    this.t += dt;
    const zero = this.zeroMatrix ??= new THREE.Matrix4().makeScale(0,0,0);

    for (const [idx, mark] of this.spreading) {
      const {batch, slot, position, rotation, size} = mark;
      const t = Math.min(1, mark.age / .077);
      _sc.set(size.x * (1 - .54 * (1 - t) ** 3), size.y * (1 - .45 * (1 - t) ** 4), 1);
      batch.setMatrixAt(slot, _m4.compose(position, rotation, _sc));
      batch.instanceMatrix.needsUpdate = true;
      mark.age += dt;
      if (t === 1) this.spreading.delete(idx);
    }

    for (const jet of this.jets) {
      const {mesh, age} = jet;
      if (!mesh.visible) continue;
      if (age >= .115) { mesh.visible = false; continue; }
      const f = age / .115;
      mesh.position.copy(jet.origin).addScaledVector(jet.direction, .04 + .38 * (1 - Math.exp(-f * 3)));
      mesh.position.y += .065 * f * f;
      mesh.quaternion.copy(camera.quaternion);
      mesh.rotateZ(jet.spin + f * .6);
      const diameter = .105 + .34 * f;
      mesh.scale.set(diameter * 1.32, diameter, 1);
      mesh.material.opacity = .32 * (1 - f) ** 2;
      jet.age += dt;
    }

    for (const [id, launch] of this.launches) {
      if (this.t > launch.until) this.launches.delete(id);
    }
    const np = Math.min(MAX_PROJS, match.projectiles.length);
    this.projBalls.count = this.projStreaks.count = np;
    for (let i = 0; i < np; i++) {
      const p = match.projectiles[i];
      const col = this.shellCol[p.team];
      _v2.set(p.px, p.py, p.pz).lerp(p, alpha);
      _v.set(p.vx, p.vy, p.vz);
      const speed = _v.length();
      _v.normalize();
      let length = speed * .0024;
      const launch = this.launches.get(p.id);
      if (launch) {
        const {shot, offset} = launch;
        const distance = _v2.distanceTo(shot);
        const weight = Math.max(0, 1 - distance / 5);
        _v2.addScaledVector(offset, weight * weight);
        _v.addScaledVector(offset, -.4 * weight).normalize();
        length = Math.min(length, distance);
      }
      _m4.makeTranslation(_v2.x, _v2.y, _v2.z);
      this.projBalls.setMatrixAt(i, _m4);
      this.projBalls.setColorAt(i, col);
      _q.setFromUnitVectors(_zAxis, _v);
      _v2.addScaledVector(_v, -length * .5);
      _sc.set(.0078, .0078, Math.max(.001, length * .5));
      this.projStreaks.setMatrixAt(i, _m4.compose(_v2, _q, _sc));
      this.projStreaks.setColorAt(i, col);
    }
    if (np) {
      for (const mesh of [this.projBalls, this.projStreaks]) {
        mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
      }
    }

    // 2. Grenades
    const grens = match.grenades;
    const ng = Math.min(MAX_GRENS, grens.length);
    for (let i = 0; i < ng; i++) {
      const g = grens[i];
      _q.setFromAxisAngle(_zAxis, (1.65 - g.fuse) * 7);
      _v2.set(g.x, g.y, g.z);
      _sc.set(1, 1, 1);
      _m4.compose(_v2, _q, _sc);
      this.grenMeshes.setMatrixAt(i, _m4);
      this.grenMeshes.setColorAt(i, this.teamCol[g.team] || this.teamCol[0]);
    }
    for (let i = ng; i < MAX_GRENS; i++) this.grenMeshes.setMatrixAt(i, zero);
    this.grenMeshes.instanceMatrix.needsUpdate = true;
    if (ng > 0 && this.grenMeshes.instanceColor) this.grenMeshes.instanceColor.needsUpdate = true;

    // 3. Smoldering barrel fire flicker & rising ember sparks
    for (let i = 0; i < this.fireLights.length; i++) {
      const f = this.fireLights[i];
      const flk = 0.82 + 0.22 * Math.sin(this.t * 17 + i * 3.1) + 0.14 * Math.cos(this.t * 29 + i);
      f.light.intensity = 4.6 * flk;
      if (Math.random() < dt * 10) this.spawnEmber(f.x, f.y, f.z);
    }

    // 4. Droplet & ember particles

    const drag = Math.exp(-5.6 * dt);
    for (let i = 0; i < MAX_PARTS; i++) {
      const p = this.parts[i];
      if (!p.active) { this.partMesh.setMatrixAt(i, zero); continue; }
      p.life -= dt;
      if (p.life <= 0 || p.y < 0.01) {
        p.active = false;
        this.partMesh.setMatrixAt(i, zero);
        continue;
      }

      const liquid = p.grav > 0;
      if (liquid) { p.vx *= drag; p.vy *= drag; p.vz *= drag; }
      p.vy -= p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const s = p.size * Math.sqrt(p.life / p.maxLife);
      _v2.set(p.x, p.y, p.z);
      _v.set(p.vx, p.vy, p.vz);
      const stretch = liquid ? 1 + Math.min(4, _v.length() * .87) : 1;
      _sc.set(s, s, s * stretch);
      _q.setFromUnitVectors(_zAxis, _v.normalize());
      _m4.compose(_v2, _q, _sc);
      this.partMesh.setMatrixAt(i, _m4);
    }
    this.partMesh.instanceMatrix.needsUpdate = true;

    // 5. Billboarded Volumetric Battlefield Smoke Plumes & Sunlit Dust Motes!
    if (camera) {
      const camQuat = camera.quaternion;
      for (let i = 0; i < NUM_SMOKE; i++) {
        const sp = this.smokePuffs[i];
        const em = sp.em;
        const life = (this.t * (em.rise / em.maxH) + sp.phase) % 1.0;
        const h = life * em.maxH;
        const spread = em.r * (0.45 + life * 2.65);
        const wx = em.x + sp.offX * spread + em.driftX * h * 0.42 + Math.sin(this.t * 0.45 + i) * 0.35;
        const wy = em.y + h;
        const wz = em.z + sp.offZ * spread + em.driftZ * h * 0.42 + Math.cos(this.t * 0.38 + i) * 0.35;

        _q.copy(camQuat);
        _qSpin.setFromAxisAngle(_zAxis, this.t * sp.spin + i);
        _q.multiply(_qSpin);
        // Fade out gently near ground birth and high dissipation
        const alphaScale = Math.sin(life * Math.PI);
        const sz = spread * (0.85 + 0.55 * alphaScale);
        _v2.set(wx, wy, wz);
        _sc.set(sz, sz, 1);
        _m4.compose(_v2, _q, _sc);
        this.smokeMesh.setMatrixAt(i, _m4);

        // Dark charcoal smoke near fire base -> warm golden-backlit haze as it rises into sunlight!
        if (em.dark) {
          const sunLift = Math.min(1, life * 1.25);
          const fireGlow = Math.max(0, 1 - life * 4.5) * 0.25;
          _col.setRGB(
            0.14 + sunLift * 0.44 + fireGlow * 0.65,
            0.13 + sunLift * 0.36 + fireGlow * 0.26,
            0.13 + sunLift * 0.26
          ).multiplyScalar(0.45 + 0.55 * alphaScale);
        } else {
          _col.setRGB(0.68, 0.54, 0.36).multiplyScalar(0.40 + 0.55 * alphaScale);
        }
        this.smokeMesh.setColorAt(i, _col);
      }
      this.smokeMesh.instanceMatrix.needsUpdate = true;
      if (this.smokeMesh.instanceColor) this.smokeMesh.instanceColor.needsUpdate = true;

      for (let i = 0; i < NUM_DUST; i++) {
        const d = this.dustSeeds[i];
        _v2.set(
          d.x + Math.sin(this.t * 0.32 + d.ph) * 0.45,
          d.y + Math.sin(this.t * 0.24 + d.ph * 1.7) * 0.32,
          d.z + Math.cos(this.t * 0.28 + d.ph * 0.9) * 0.45
        );
        const pulse = 0.55 + 0.45 * Math.sin(this.t * 1.4 + d.ph);
        _sc.setScalar(pulse);
        _m4.compose(_v2, camQuat, _sc);
        this.dustMesh.setMatrixAt(i, _m4);
      }
      this.dustMesh.instanceMatrix.needsUpdate = true;
    }
  }
}
