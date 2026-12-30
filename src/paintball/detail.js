// Small geometry is batched by finish. These are non-blocking details on the
// existing walls and roof, leaving the lanes and the lighting atlas intact.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI;
const point = (x,y,z) => new THREE.Vector3(x,y,z);

export function dressFoundry(scene, mats, tier) {
  let seed = 62;
  function rand() {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const metal = [], cable = [], glass = [];
  function beam(a,b,r,parts=metal) {
    const axis = b.clone().sub(a);
    const g = new THREE.CylinderGeometry(r,r,axis.length(),8);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(point(0,1,0),axis.normalize()));
    g.translate(...a.clone().lerp(b,0.5).toArray());
    parts.push(g);
  }
  function wire(a,b,sag,r=0.019) {
    const mid = a.clone().lerp(b,0.5);
    mid.y -= sag;
    const line = new THREE.QuadraticBezierCurve3(a,mid,b);
    cable.push(new THREE.TubeGeometry(line,26,r,5,false));
  }
  function batch(parts,mat,cast=true) {
    const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    scene.add(mesh);
    parts.forEach(g=>g.dispose());
  }
  // Arched fanlights with nested rolled-steel rims and fractured panes.
  for (const z of [-17.2,-8.2,0,8.2,17.2]) {
    for (const r of [1.46,2.96,3.13]) {
      const rim = new THREE.TorusGeometry(r,r===1.46 ? 0.038 : 0.077,7,42,PI);
      rim.rotateY(PI/2).translate(-36.05,5.75,z);
      metal.push(rim);
    }
    for (let j=1;j<10;j++) {
      const a = j*PI/10;
      const radial = r=>point(-36.055,5.75+Math.sin(a)*r,z+Math.cos(a)*r);
      beam(radial(j%2===0 ? 0.05 : 1.46),radial(3),0.028);
    }
    for (let j=-3;j<=3;j+=2) {
      beam(point(-36.5,2.22,z+j*0.73),point(-36.5,5.72,z+j*0.73),0.021);
    }
    for (const y of [2.95,4.6,5.75]) beam(point(-36.5,y,z-3),point(-36.5,y,z+3),0.026);
    for(let i=0;i<8;i++) for(let j=0;j<4;j++){
      if(rand()>0.47) continue;
      const g = new THREE.PlaneGeometry(0.73,0.85);
      if (rand()<0.55) {
        g.attributes.position.setX(2,-0.3+rand()*0.5);
        g.attributes.position.setY(3,-rand()*0.33);
      }
      glass.push(g.rotateY(PI/2).translate(-36.54,2.63+j*0.845,z+(i-3.5)*0.73));
    }
  }
  // Web trusses, crane runway and utility pipework.
  for (const x of [-28.65,-17.65,21,30]) {
    for (const y of [7.24,8.27]) {
      metal.push(new THREE.BoxGeometry(0.25,0.135,51.6).translate(x,y,0));
    }
    for(let i=0;i<40;i++){
      const z = -25.8+i*1.29;
      beam(point(x,i%2?7.24:8.27,z),point(x,i%2?8.27:7.24,z+1.29),0.058);
    }
    for (const z of [-23,-15,-5.5,5.5,15]) {
      const end = z===-23 ? -15 : z===15 ? 24 : z===-5.5 ? 5.5 : z+9.5;
      for(let i=0;i<3;i++) wire(point(x+0.23,7.23,z),point(x+0.23,7.23,end),0.6+rand()*3.5,0.013+rand()*0.016);
    }
  }
  for (const z of [-20, -9, 6, 17]) {
    for(let i=0;i<3;i++) wire(point(-12,8.65,z+i*0.31),point(12,7.93,z-2+i*0.31),2+rand()*5);
    for(let i=0;i<2;i++) wire(point(-29,8.25,z),point(-17.6,7.24,z-3.5),1.25+rand()*3.3);
  }
  for (const x of [-35.72,35.68,-11.65,11.68]) {
    const y = (x < 0 ? 9.1 : 8.1);
    for (const r of [0.085,0.135]) {
      const height = y+(r>0.1?0.37:0);
      beam(point(x,height,-25.75),point(x,height,25.75),r);
      for (let z=-24;z<=24;z+=4) {
        beam(point(x,height,z),point(x,height,z+0.13),r+0.044);
        metal.push(new THREE.BoxGeometry(0.74,0.092,0.12).translate(x,height-0.16,z));
      }
    }
  }
  for (const z of [-25.55,25.55]) {
    for (const y of [1.9,2.25,4.05,4.45,5.15]) beam(point(-35.9,y,z),point(35.9,y,z),y>5?0.18:0.11);
    for (let x=-34;x<36;x+=3.5) metal.push(new THREE.BoxGeometry(0.12,4.28,0.22).translate(x,3.52,z));
  }
  // Ladders & guard rails on the dock. Dark rubber bundles under the deck.
  for (const z of [-19,19]) {
    for (const x of [31.5,32.22]) beam(point(x,0,z<0?-25.36:25.36),point(x,8.8,z<0?-25.36:25.36),0.04);
    for (let y=0.3;y<8.8;y+=0.35) beam(point(31.5,y,Math.sign(z)*25.36),point(32.22,y,Math.sign(z)*25.36),0.025);
  }
  for (const z of [-12.7,-6.35,0,6.35]) {
    for (let i=0;i<3;i++) wire(point(-16.75,3.39,z),point(-16.75,3.39,z+6.35),rand()*1.1+0.25);
  }
  batch(metal,mats.prop_steel_detail);
  batch(cable,new THREE.MeshStandardMaterial({color:0x181818,roughness:0.8}));
  batch(glass,new THREE.MeshStandardMaterial({color:0xa4bfb9,transparent:true,opacity:0.27,roughness:0.21,metalness:0.34,side:THREE.DoubleSide,depthWrite:false}),false);

  // Thousands of chipped ceramic shards and loose masonry fragments accumulate
  // along the edges of the room, with a few kicked free into each lane.
  const seeds = [[-34,12],[-35,-7],[-33,-14],[-23,-13],[-21,-2],[-23,13],[-12.9,8],[-12.9,-7],
    [-7,-10],[-6,-5],[6,5],[6,11],[-4,-3],[4,3],[12,-8],[12,8],[20,12],[20,-12],[28,-10],[28,10]];
  for(const x of [-28.65,-17.65]) for(const z of [-15,-5.5,5.5,15]) seeds.push([x,z]);
  const broken = new THREE.DodecahedronGeometry(1);
  // Keep each section of the floor independently cullable in both views.
  // Preserve generation order so positions, colours and sizes stay identical.
  const finish = new THREE.MeshStandardMaterial({roughness:0.85,flatShading:true});
  const count = [660,2250,4600][tier];
  const cells = new Map();
  const o = new THREE.Object3D(), color = new THREE.Color();
  for (let i=0;i<count;i++) {
    const [x,z]=seeds[i%seeds.length], a=rand()*PI*2, d=0.5+Math.pow(rand(),2)*4.7;
    const r = (0.015+Math.pow(rand(),4)*0.26)/(0.65+d*0.62);
    o.position.set(x+d*Math.cos(a),r*0.09,z+d*Math.sin(a));
    o.scale.set(r,r*(0.10+rand()*0.37),r*(0.3+rand()*0.7));
    o.rotation.set(rand()*0.3,a,rand()*0.42);
    o.updateMatrix();
    const cell = Math.floor(o.position.x / 16) + 16 * Math.floor(o.position.z / 16);
    if (!cells.has(cell)) cells.set(cell, []);
    color.set([0x605750,0x312d2b,0x666766,0x424441,0x858274,0x555852,0x603e2a][i%7]);
    cells.get(cell).push({matrix:o.matrix.clone(), color:color.clone()});
  }
  for (const pieces of cells.values()) {
    const gravel = new THREE.InstancedMesh(broken, finish, pieces.length);
    pieces.forEach(({matrix, color}, i) => {
      gravel.setMatrixAt(i, matrix);
      gravel.setColorAt(i, color);
    });
    gravel.receiveShadow = true;
    gravel.castShadow = tier === 2;
    scene.add(gravel);
  }

  // Stencils are drawn into a shared atlas so the lettering follows real
  // surfaces and picks up light. Distress comes from a seeded abrasion mask.
  const c=document.createElement('canvas');
  c.width=2048;c.height=1024;
  const ctx=c.getContext('2d');
  const words=['A','B','C','06','TURBINE HALL','LOADING DOCK','FOUNDRY','KEEP CLEAR'];
  words.forEach((word,i)=>{
    const x=i%4*512,y=i<4?0:512;
    ctx.fillStyle=i<4?'#e8ddc4':'#e4b55c';
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font=i<4?'420px Anton':'120px Anton';
    ctx.fillText(word,x+256,y+260,480);
    if(i>=4){
      ctx.fillRect(x+20,y+155,472,8);
      ctx.fillRect(x+20,y+346,472,8);
    }
  });
  ctx.globalCompositeOperation='destination-out';
  for (let i=0;i<68000;i++){
    ctx.globalAlpha=0.25+rand()*0.75;
    ctx.fillRect(rand()*2048,rand()*1024,rand()*4,rand()**5*12+1);
  }
  const labels=[];
  function stencil(i,x,y,z,w,h,angle) {
    const g=new THREE.PlaneGeometry(w,h);
    const uv=g.attributes.uv;
    for(let j=0;j<uv.count;j++) uv.setXY(j,(i%4+uv.getX(j))/4,((i<4?1:0)+uv.getY(j))/2);
    labels.push(g.rotateY(angle).translate(x,y,z));
  }
  for (const side of [-1,1]){
    const x=side*11.98, angle=-side*PI/2;
    for (const z of [-7.68,7.68]) stencil(side===-1?0:2,x,3.25,z,4.3,4.3,angle);
    stencil(side===-1?4:5,x,side===-1?7.6:6.55,0,7,4.9,angle);
    stencil(1,0,3.45,side*25.77,4,3.7,side===1?PI:0);
    stencil(6,-23.66,6.7,side*25.77,10,6,side===1?PI:0);
    stencil(3,24,5.91,side*25.77,5,4.1,side===1?PI:0);
    stencil(7,0,1.3,side*20.98,5,3.8,side===1?PI:0);
  }
  stencil(0,-35.98,4.3,12.7,3.4,3.4,PI/2);
  stencil(0,-35.98,4.3,-12.7,3.4,3.4,PI/2);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=4;
  batch(labels,new THREE.MeshStandardMaterial({map,transparent:true,opacity:0.78,roughness:0.94,depthWrite:false}),false);
}
