// Battlefield-Grade First-Person CNC Paintball Markers + Organic Anatomical Gloved Hands & Sleeves
// (public/paintball/mesh/markers.glb) AND Rigged Modern Human Tactical Paintball Operators
// (public/paintball/chars/operator.glb + public/realm/motion/moves.glb).
import * as THREE from 'three/webgpu';
import {
  abs, attribute, clamp, float, max, mix, mx_noise_float, normalLocal, normalMap, normalView,
  positionLocal, smoothstep, sqrt, texture, transformNormalToView, uv, vec3, vec4,
} from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Actor, loadMoves } from '../realm/actor.js';
import { material as scan } from '../realm/assets.js';
import { makeFx } from '../realm/wear.js';
import { TEAM_COLORS, WEAPONS } from './rules.js';

const _probe = { sky: new THREE.Color(), bounceTop: new THREE.Color(), bounceBot: new THREE.Color(), sunVis: 0.65 };
const GAIT = [
  [0, 'Idle_Loop'],
  [2.0, 'Walk_Loop', 1.35],
  [5.2, 'Jog_Fwd_Loop', 4.4],
  [7.4, 'Sprint_Loop', 6.8],
];

let operatorProtoPromise = null;
/** Load our rigged modern human tactical paintball soldier (chars/operator.glb) + shared animations. */
export function loadOperator() {
  if (!operatorProtoPromise) {
    operatorProtoPromise = Promise.all([
      new GLTFLoader().loadAsync('chars/operator.glb'),
      loadMoves(),
    ]).then(([g]) => g.scene);
  }
  return operatorProtoPromise;
}

// The metal finish stays attached during sway and recoils with the receiver.
function markerPbr(scanName, scale, baseRgb, metalness, roughness, { finish, edgeSilver = 0.35, bump = 0.22 } = {}) {
  const mat = new THREE.MeshStandardNodeMaterial();
  const s = scan(scanName);
  const m = attribute('color', 'vec3');
  const crease = float(1).sub(smoothstep(0.22, 0.86, m.r));
  const edge = smoothstep(0.56, 0.76, m.g);
  const an = abs(normalLocal);
  const p = positionLocal.mul(scale);
  const isX = an.x.greaterThan(an.y).and(an.x.greaterThan(an.z));
  const isY = an.y.greaterThan(an.z);
  const q = isX.select(p.zy, isY.select(p.xz, p.xy));
  const a = texture(s.a, q).rgb;
  const n = texture(s.n, q);
  const coat = finish ? texture(finish, q.mul(3.75/scale).add(.38)).rgb.toVar() : null;
  const wear = coat ? smoothstep(.015,.21,coat.g) : n.b;
  const chip = edge.mul(smoothstep(0.42, 0.78, mx_noise_float(positionLocal.mul(95.0)).mul(0.5).add(0.5))).mul(edgeSilver);

  const tint = vec3(...baseRgb);
  let col = coat ? tint.mul(0.22).add(coat.mul(tint.mul(7.5).add(1.05))) : a.add(.095).mul(tint);
  col = mix(col, col.mul(0.30), crease.mul(0.75));
  col = mix(col, vec3(0.38, 0.40, 0.43), chip);

  const xy = n.xy.mul(2).sub(1).mul(bump);
  const nLocal = isX.select(vec3(0, xy.y, xy.x), isY.select(vec3(xy.x, 0, xy.y), vec3(xy.x, xy.y, 0)));

  mat.colorNode = vec4(col, 1.0);
  mat.roughnessNode = clamp(float(roughness).add(wear.sub(0.16).mul(0.43)).mul(mix(float(1.0), float(0.55), chip)), 0.24, 0.96);
  mat.metalnessNode = mix(float(metalness), float(0.88), chip);
  mat.normalNode = transformNormalToView(normalLocal.add(nLocal).normalize()).normalize();
  mat.aoNode = m.r.mul(0.82).add(0.18);
  return mat;
}

/** Build photorealistic military tactical BDU / Kevlar / FAST helmet / reflective visor materials per team! */
function buildOperatorMats(team) {
  const mask = attribute('color', 'vec3');
  const crease = float(1).sub(smoothstep(0.22, 0.88, mask.r));
  const edge = smoothstep(0.56, 0.88, mask.g);

  const uvScan = (name, size, bump = 1.0) => {
    const t = scan(name), q = uv().mul(1 / size), a = texture(t.a, q), m = texture(t.n, q);
    const xy = m.xy.mul(2).sub(1).mul(bump);
    const n = vec3(xy, sqrt(max(float(1).sub(xy.dot(xy)), 0.05)));
    return { color: a.rgb, height: a.a, normal: normalMap(n.mul(0.5).add(0.5)), rough: m.b, ao: m.a };
  };

  // Team 0 (Cobalt NATO Ranger: dark olive-slate BDU) vs Team 1 (Ember OpFor: weathered coyote-earth BDU)
  const jacketTint = team === 0 ? [0.11, 0.14, 0.15] : [0.24, 0.19, 0.14];
  const pantsTint  = team === 0 ? [0.09, 0.10, 0.10] : [0.13, 0.11, 0.09];
  const gearTint   = team === 0 ? [0.075, 0.08, 0.085] : [0.11, 0.095, 0.08];
  const helmTint   = team === 0 ? [0.14, 0.16, 0.13] : [0.10, 0.10, 0.105];
  const bandCol    = team === 0 ? [0.06, 0.48, 0.78] : [0.80, 0.22, 0.09];
  const visorTint  = team === 0 ? [0.07, 0.45, 0.81] : [0.96, 0.32, 0.05];

  const makeFabric = (texName, size, tint, roughVal, camoAmt = 0.35) => {
    const f = uvScan(texName, size, 1.15);
    const camo = smoothstep(0.38, 0.62, mx_noise_float(uv().mul(11.0)).mul(0.65).add(mx_noise_float(uv().mul(27.0)).mul(0.35)));
    let c = f.color.add(.14).mul(1.9).mul(vec3(...tint)).mul(mix(float(0.76), float(1.22), camo.mul(camoAmt)));
    c = c.mul(mix(float(1.0), float(0.28), crease)).mul(mix(float(1.0), float(1.18), edge));
    const m = new THREE.MeshStandardNodeMaterial();
    m.colorNode = vec4(c, 1.0);
    m.roughnessNode = float(roughVal);
    m.metalnessNode = float(0.0);
    m.normalNode = f.normal;
    m.aoNode = mask.r.mul(0.85).add(0.15).mul(f.ao);
    return m;
  };

  const mats = new Map();
  // 'cloth' -> Ripstop combat jacket with subtle woodland/arid camo breakup & deep fold AO
  mats.set('cloth', makeFabric('rough_linen', 0.24, jacketTint, 0.92, 0.45));
  // 'linen' -> Cargo BDU trousers
  mats.set('linen', makeFabric('rough_linen', 0.26, pantsTint, 0.90, 0.30));
  // 'leather' -> Cordura plate carrier vest, combat boots, tactical gloves & lower face mask
  const gear = uvScan('brown_leather', 0.32, 1.05);
  const gearMat = new THREE.MeshStandardNodeMaterial();
  gearMat.colorNode = vec4(gear.color.add(.23).mul(1.85).mul(vec3(...gearTint)).mul(mix(float(1.0), float(0.30), crease)).mul(mix(float(1.0), float(1.35), edge)), 1.0);
  gearMat.roughnessNode = clamp(gear.rough.mul(0.45).add(0.44), 0.32, 0.94);
  gearMat.metalnessNode = float(0.08);
  gearMat.normalNode = gear.normal;
  gearMat.aoNode = mask.r.mul(0.85).add(0.15);
  mats.set('leather', gearMat);

  // 'steel' -> Matte ballistic FAST helmet & third-person rifle barrel
  const helm = uvScan('metal_plate', 0.38, 0.65);
  const helmMat = new THREE.MeshStandardNodeMaterial();
  helmMat.colorNode = vec4(helm.color.add(.12).mul(1.4).mul(vec3(...helmTint)).mul(mix(float(1.0), float(0.35), crease)).add(edge.mul(0.08)), 1.0);
  helmMat.roughnessNode = clamp(mix(float(0.56), float(0.28), edge), 0.24, 0.85);
  helmMat.metalnessNode = mix(float(0.35), float(0.78), edge);
  helmMat.normalNode = helm.normal;
  helmMat.aoNode = mask.r.mul(0.85).add(0.15);
  mats.set('steel', helmMat);

  // 'blade' -> Glossy dark-mirrored thermal paintball goggle lens!
  const visorMat = new THREE.MeshStandardNodeMaterial();
  visorMat.colorNode = vec4(vec3(...visorTint), 1.0);
  visorMat.emissiveNode = vec3(...visorTint).mul(.16);
  visorMat.roughnessNode = float(0.09);
  visorMat.metalnessNode = float(0.88);
  visorMat.aoNode = mask.r.mul(0.7).add(0.3);
  mats.set('blade', visorMat);

  // 'glow' -> Realistic woven satin tactical team IFF armband (lit physically with subtle legibility!)
  const band = uvScan('rough_linen', 0.18, 0.8);
  const bandMat = new THREE.MeshStandardNodeMaterial();
  const bCol = band.color.mul(vec3(...bandCol)).mul(1.35);
  bandMat.colorNode = vec4(bCol, 1.0);
  bandMat.roughnessNode = float(0.68);
  bandMat.metalnessNode = float(0.04);
  bandMat.emissiveNode = vec3(...bandCol).mul(0.52);
  bandMat.normalNode = band.normal;
  mats.set('glow', bandMat);

  return mats;
}

/** First-person tactical paintball marker + organic gloved hands loaded from markers.glb (3 classes). */
export class MarkerViewmodel {
  constructor(camera) {
    this.root = new THREE.Group();
    camera.add(this.root);

    // Calibrated subtle 3D probe fill lights (never blows out the dark gunmetal!)
    this.probeTop = new THREE.PointLight(0xe3eeff, 2.1, 1.45, 1.2);
    this.probeTop.position.set(0.20, 0.42, 0.18);
    this.probeBot = new THREE.PointLight(0xe5a468, 0.55, 1.2, 1.2);
    this.probeBot.position.set(-0.22, -0.34, 0.12);
    this.root.add(this.probeTop, this.probeBot);

    this.gunGroup = new THREE.Group();
    this.root.add(this.gunGroup);

    // Subtle volumetric tactical flashlight dust cone (F key, calibrated per Afterlight guide!)
    const coneGeo = new THREE.ConeGeometry(0.95, 7.5, 20, 1, true);
    coneGeo.translate(0, -3.75, 0);
    coneGeo.rotateX(Math.PI / 2);
    this.flashConeMat = new THREE.MeshBasicMaterial({
      color: '#fff1d6', transparent: true, opacity: 0.038,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
    });
    this.flashCone = new THREE.Mesh(coneGeo, this.flashConeMat);
    this.flashCone.position.set(0.03, 0.02, -0.45);
    this.flashCone.visible = false;
    this.gunGroup.add(this.flashCone);

    this.models = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
    this.models.forEach((m, i) => { m.visible = i === 0; this.gunGroup.add(m); });
    this.currentIdx = 0;

    this.resetMotion();
  }

  resetMotion() {
    this.kickSpeed = this.kick = this.twistSpeed = this.twist = 0;
    this.swayX = this.swayY = this.breathPhase = 0;
    this.run = this.slide = this.lowered = 0;
    this.prevYaw = this.prevPitch = null;
  }

  async load(url = 'mesh/markers.glb') {
    const [gltf, finish] = await Promise.all([
      new GLTFLoader().loadAsync(url),
      new THREE.TextureLoader().loadAsync('art/finish.webp'),
    ]);
    finish.colorSpace = THREE.SRGBColorSpace;
    finish.wrapS = finish.wrapT = THREE.RepeatWrapping;
    finish.anisotropy = 8;
    const mats = {
      // Smooth satin-anodized deep charcoal-black CNC receiver & EOTech EXPS3 hood (Battlefield 6 Gunsmith finish!)
      body:    markerPbr('asphalt_02', 6.0, [0.069, 0.076, 0.082], 0.58, 0.36, { finish, edgeSilver: 0.45, bump: 0.15 }),
      // Brushed dark parkerized gun-steel Picatinny rail, bolt carrier & fluted barrel
      steel:   markerPbr('asphalt_02', 8.0, [0.16, 0.168, 0.178], 0.85, 0.28, { finish, edgeSilver: 0.52, bump: 0.11 }),
      // Two-tone tactical FDE / dark coyote-polymer PEQ-15, foregrip, pistol grip & Spire loader
      grip:    markerPbr('brown_leather', 12.0, [0.105, 0.092, 0.076], 0.05, 0.72, { finish, edgeSilver: 0.10, bump: 0.32 }),
      // Tactical Nomex & micro-suede shooting gloves
      hand:    markerPbr('brown_leather', 14.0, [0.46, 0.40, 0.34], 0.02, 0.84, { edgeSilver: 0.06, bump: 0.68 }),
      // Ripstop olive-slate combat jacket sleeves with natural cloth weave & deep fold AO
      sleeve:  markerPbr('rough_linen', 12.0, [0.24, 0.25, 0.21], 0.0, 0.92, { edgeSilver: 0.03, bump: 0.88 }),
      // Understated anodized Cobalt team selector accent
      accent:  markerPbr('asphalt_02', 6.0, [0.07, 0.34, 0.50], 0.62, 0.32, { finish, edgeSilver: 0.25, bump: 0.11 }),
      // Crisp holographic EOTech EXPS3 red reticle ring + center dot
      reticle: new THREE.MeshBasicMaterial({ color: new THREE.Color(7.5,0.15,0.04) }),
      balls:   new THREE.MeshStandardMaterial({ color: '#0d96d6', emissive: 0x16a5ff, emissiveIntensity: 1.4, roughness: 0.14, metalness: 0.04 }),
    };

    const mapPrefix = { carbine: 0, marksman: 1, smg: 2 };

    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const parts = o.name.split('_');
      const idx = mapPrefix[parts[0]];
      const role = parts[1];
      if (idx == null || !mats[role]) return;
      const mesh = new THREE.Mesh(o.geometry, mats[role]);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      this.models[idx].add(mesh);
    });

    // The dial and engraving are in physical space so they follow perspective in ADS.
    const label = document.createElement('canvas');
    label.width = 512; label.height = 128;
    const ctx = label.getContext('2d');
    ctx.fillStyle = '#d6d0b8';
    ctx.font = 'bold 84px monospace';
    ctx.fillText('CFD  1×', 95, 85);
    ctx.fillRect(94, 98, 321, 5);
    const stamp = new THREE.CanvasTexture(label);
    stamp.colorSpace = THREE.SRGBColorSpace;
    stamp.anisotropy = 4;
    const engraving = new THREE.MeshStandardMaterial({map:stamp,transparent:true,opacity:.7,roughness:.7,depthWrite:false});
    const glass = new THREE.MeshStandardMaterial({
      color:0x354f52, metalness:.72, roughness:.19, transparent:true, opacity:.16, depthWrite:false,
    });
    for (const i of [0,2]) {
      const w = i ? .034 : .044, h = i ? .026 : .036, y = i ? .066 : .073;
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(w,h),glass);
      pane.position.set(0,y,-.015);
      const id = new THREE.Mesh(new THREE.PlaneGeometry(.029,.00725),engraving);
      id.position.set(0,y-h*.5-.008,i ? .0172 : .0292);
      this.models[i].add(id,pane);
    }
  }

  muzzlePosition(out) {
    // End of the ported tip in markers.glb, including the 52 mm sleeve.
    return this.gunGroup.localToWorld(out.set(0, .008, -[.582, .802, .452][this.currentIdx]));
  }

  fire(weaponIdx) {
    const impulse = WEAPONS[weaponIdx].recoil * 90;
    this.kickSpeed += impulse;
    this.twistSpeed += (Math.random() - .45) * impulse * .72;
  }

  update(dt, soldier, probes, giBounce, flashlightOn = false, wallDistance = 2) {
    if (!soldier) return;
    // Changing the light count compiles new variants of every lit material.
    // Keep both lights attached while the camera follows a tagged player.
    this.probeTop.intensity = soldier.alive ? 2.1 : 0;
    this.probeBot.intensity = soldier.alive ? .55 : 0;
    if (!soldier.alive) {
      this.gunGroup.visible = false;
      this.resetMotion();
      return;
    }

    if (this.currentIdx !== soldier.weaponIdx) {
      this.models[this.currentIdx].visible = false;
      this.currentIdx = soldier.weaponIdx;
      this.models[this.currentIdx].visible = true;
    }

    const inSniperScope = this.currentIdx === 1 && soldier.adsBlend > 0.62;
    this.gunGroup.visible = !inSniperScope;
    this.flashCone.visible = !!flashlightOn && !inSniperScope;

    // Closed form of a critically damped spring. Peak travel follows
    // the shot by ~25 ms and the stock settles over the next few frames.
    const omega = this.currentIdx === 1 ? 31 : 42;
    const decay = Math.exp(-omega * dt);
    const recoil = (this.kickSpeed + omega * this.kick) * dt;
    this.kick = (this.kick + recoil) * decay;
    this.kickSpeed = (this.kickSpeed - omega * recoil) * decay;
    const twist = (this.twistSpeed + omega * this.twist) * dt;
    this.twist = (this.twist + twist) * decay;
    this.twistSpeed = (this.twistSpeed - omega * twist) * decay;

    const dYaw = soldier.yaw - (this.prevYaw ?? soldier.yaw);
    const dPitch = soldier.pitch - (this.prevPitch ?? soldier.pitch);
    this.prevYaw = soldier.yaw;
    this.prevPitch = soldier.pitch;
    const settle = Math.exp(-13 * dt);
    this.swayX = THREE.MathUtils.clamp(this.swayX * settle + dYaw * .048, -.028, .028);
    this.swayY = THREE.MathUtils.clamp(this.swayY * settle - dPitch * .043, -.024, .024);
    this.breathPhase += dt * (1.65 + soldier.breath * 1.4);

    const speed = Math.hypot(soldier.vx, soldier.vz);
    const moveK = soldier.grounded ? Math.min(1, speed / 5.5) : 0;
    const bobX = Math.cos(soldier.walkPhase) * 0.0075 * moveK * (1 - soldier.adsBlend * 0.98);
    const bobY = Math.abs(Math.sin(soldier.walkPhase)) * -0.0095 * moveK * (1 - soldier.adsBlend * 0.98);

    // Framed tightly like Battlefield 6 (gloved left C-clamp hand & EOTech EXPS3 hood prominent!)
    const hipX = .171, hipY = -.165, hipZ = -.318;
    const adsY = this.currentIdx === 0 ? -0.073 : -0.066;
    const adsZ = this.currentIdx === 0 ? -.255 : -.235;
    const kAds = soldier.adsBlend;
    const free = 1 - kAds;
    const lift = Math.sin(this.breathPhase) * .0022;
    const travel = this.kick * (1 - .58 * kAds);

    let relY = 0, relRotX = 0, relRotZ = 0;
    if (soldier.reloadTimer > 0) {
      const p = Math.sin((soldier.reloadTimer / WEAPONS[this.currentIdx].reload) * Math.PI);
      relY = -0.11 * p; relRotX = -0.28 * p; relRotZ = 0.38 * p;
    }
    const ease = 1 - Math.exp(-14*dt);
    this.run = THREE.MathUtils.lerp(this.run ?? 0, soldier.sprinting && !soldier.ads ? 1 : 0, ease);
    this.slide = THREE.MathUtils.lerp(this.slide ?? 0, soldier.slideTimer > 0 ? 1 : 0, ease);
    const sprintK = this.run, slideK = this.slide;
    const reach = [.86,1.08,.74][this.currentIdx];
    const wall = THREE.MathUtils.smoothstep(reach-wallDistance,0,reach-.37);
    this.lowered = THREE.MathUtils.lerp(this.lowered ?? 0, wall*(1-kAds), ease);

    this.gunGroup.position.set(
      THREE.MathUtils.lerp(hipX, 0.0, kAds) + bobX + (this.swayX + .0015 * Math.cos(this.breathPhase * .5)) * free,
      THREE.MathUtils.lerp(hipY, adsY, kAds) + bobY + (this.swayY + lift) * free + relY - sprintK * 0.030,
      THREE.MathUtils.lerp(hipZ, adsZ, kAds) + travel * 1.15 + this.lowered * .088
    );
    this.gunGroup.rotation.set(
      travel * (1.35 - .95 * kAds) + (.073 + lift - this.swayY * .42) * free + relRotX - sprintK * 0.14 - this.lowered * .86,
      free * (.168 + this.twist - this.swayX * .48) + sprintK * .32,
      relRotZ + slideK * .38 + free * (.076 + this.twist * 1.8 - this.swayX * 1.25)
    );

    if (probes) {
      probes.sample(soldier.x, soldier.y + 1.45, soldier.z, _probe);
      this.probeTop.color.setRGB(
        0.22 + _probe.sky.r * 0.65 + _probe.bounceTop.r * giBounce * 0.55,
        0.22 + _probe.sky.g * 0.65 + _probe.bounceTop.g * giBounce * 0.55,
        0.25 + _probe.sky.b * 0.65 + _probe.bounceTop.b * giBounce * 0.55
      );
      this.probeBot.color.setRGB(
        0.14 + _probe.bounceBot.r * (giBounce ? 0.7 : 0.2),
        0.12 + _probe.bounceBot.g * (giBounce ? 0.7 : 0.2),
        0.10 + _probe.bounceBot.b * (giBounce ? 0.7 : 0.2)
      );
    }
  }
}

/**
 * Rigged Modern Human Tactical Paintball Soldier (chars/operator.glb + moves.glb locomotion!).
 */
export class SoldierActor {
  static teamMats = [null, null];

  constructor(proto, team, isAlly) {
    this.team = team;
    if (!SoldierActor.teamMats[team]) {
      SoldierActor.teamMats[team] = buildOperatorMats(team);
    }
    this.actor = new Actor(proto, {
      scale: 0.98,
      mats: SoldierActor.teamMats[team],
      fx: makeFx(TEAM_COLORS[team]),
    });
    this.group = this.actor.root;
    // The bind pose alone misses extended arms, slides and the falling
    // animation. A fixed envelope covers all three without reskinning the
    // vertices on the CPU. Three tests it separately for each camera.
    this.actor.model.traverse(mesh => {
      if (!mesh.isSkinnedMesh) return;
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .85, 0), 2.6);
      mesh.frustumCulled = true;
    });

    // Aim independently of the running clip. Keep the stock at the shoulder.
    if (this.actor.weapon) this.group.add(this.actor.weapon);
    this.arms = ['r','l'].map(side => {
      const bones = this.actor.bones;
      return [bones['upperarm_'+side], bones['lowerarm_'+side], bones['hand_'+side]];
    });

    if (isAlly) {
      const chev = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.055, 0),
        new THREE.MeshBasicMaterial({ color: '#38bdf8' })
      );
      chev.position.y = 2.02;
      this.group.add(chev);
      this.chev = chev;
    }

    this.wasAlive = true;
    this.wasCrouch = false;
    this.actor.locomotion(GAIT, 0, 0);
  }

  sync(dt, s, alpha = 1) {
    if (!s.alive) {
      if (this.wasAlive) {
        this.wasAlive = false;
        this.actor.play('Death01', { loop: false, fade: 0.12 });
      }
      this.actor.update(dt);
      this.group.visible = s.respawnTimer > 1.0;
      if (this.chev) this.chev.visible = false;
      if (this.actor.weapon) this.actor.weapon.visible = false;
      return;
    }
    if (!this.wasAlive) {
      this.wasAlive = true;
      this.wasCrouch = false;
      this.actor.gait = null;
      this.actor.locomotion(GAIT, 0, 0);
    }
    this.group.visible = true;
    this.group.position.set(s.prevX, s.prevY, s.prevZ).lerp(s, alpha);
    // operator.glb faces +Z in Three.js, rules.js yaw=0 faces -Z -> rotate by yaw + PI
    this.group.rotation.y = s.yaw + Math.PI;
    const spd = Math.hypot(s.vx, s.vz);
    if (s.crouched) {
      if (!this.wasCrouch) {
        this.wasCrouch = true;
        this.actor.play('Crouch_Idle_Loop', { loop: true, fade: 0.15 });
      }
    } else {
      if (this.wasCrouch) {
        this.wasCrouch = false;
        this.actor.gait = null;
      }
      this.actor.locomotion(GAIT, spd);
    }
    this.actor.update(dt);
    if (this.chev) {
      this.chev.visible = true;
      this.chev.position.y = s.crouched ? 1.48 : 2.02;
    }
    if (this.actor.weapon) this.shoulderMarker(s);
  }

  shoulderMarker(s) {
    const gun = this.actor.weapon;
    gun.visible = true;
    const shoulder = this.arms[0][0].getWorldPosition(origin);
    this.group.worldToLocal(shoulder);
    const pitch = s.pitch + s.recoilPitch - (s.sprinting ? .52 : s.reloadTimer > 0 ? .86 : 0);
    gun.rotation.set(Math.PI/2-pitch,Math.PI,0);
    gun.position.set(-.095, shoulder.y+.025, shoulder.z+.065-s.muzzleFlash*.022);
    // Two-bone reach, with elbows flared out and down in the frame of the torso.
    for (let i=0; i<2; i++) {
      const [upper, lower, hand] = this.arms[i];
      const length = i ? .392 : .168;
      wrist.set(i ? .03 : -.02,-.067+Math.sin(pitch)*length,Math.cos(pitch)*length);
      wrist.add(gun.position);
      this.group.localToWorld(wrist);
      upper.getWorldPosition(origin);
      lower.getWorldPosition(elbow);
      hand.getWorldPosition(tmp);
      const a = origin.distanceTo(elbow), b = elbow.distanceTo(tmp);
      const reach = Math.min(a+b-.0001, Math.max(.001,origin.distanceTo(wrist)));
      const along = (a*a-b*b+reach*reach)/(2*reach);
      axis.subVectors(wrist,origin).normalize();
      pole.set(i ? .43 : -.72,-1,-.22).applyQuaternion(this.group.quaternion);
      pole.addScaledVector(axis,-pole.dot(axis)).normalize();
      elbow.copy(origin).addScaledVector(axis,along).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-along*along)));
      aimBone(upper,lower,elbow);
      aimBone(lower,hand,wrist);
    }
  }
}

const origin = new THREE.Vector3(), elbow = new THREE.Vector3(), wrist = new THREE.Vector3();
const axis = new THREE.Vector3(), pole = new THREE.Vector3(), tmp = new THREE.Vector3();
const turn = new THREE.Quaternion(), delta = new THREE.Quaternion(), rest = new THREE.Vector3();

function aimBone(parent, child, goal) {
  parent.getWorldPosition(tmp);
  parent.parent.getWorldQuaternion(turn).invert();
  axis.subVectors(goal,tmp).applyQuaternion(turn).normalize();
  rest.copy(child.position).applyQuaternion(parent.quaternion).normalize();
  parent.quaternion.premultiply(delta.setFromUnitVectors(rest,axis));
}
