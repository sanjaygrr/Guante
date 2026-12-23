import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const ACCENT = 0xff4d1f, IVORY = 0xeeeae0;
const CONNECTIONS = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
const REST_HAND = [[.48,.9],[.35,.77],[.24,.67],[.17,.56],[.1,.49],[.38,.57],[.34,.37],[.32,.21],[.31,.09],[.51,.54],[.51,.30],[.51,.13],[.52,.02],[.64,.57],[.68,.34],[.70,.20],[.72,.1],[.76,.64],[.82,.48],[.86,.36],[.89,.27]].map(([x,y])=>({x,y,z:0}));
// Terrain: each row is one instant of sound, pushed away from the player.
const ROWS = 88, COLS = 161, SPAN = 27, STEP = .52, SHORE = 4.1;

export class SignalScene {
  constructor(canvas, raster) {
    this.canvas = canvas; this.raster = raster; this.rctx = raster.getContext('2d');
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', e => { this.reduced = e.matches; });
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x060706);
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x060706); this.scene.fog = new THREE.FogExp2(0x060706, .03);
    this.camera = new THREE.PerspectiveCamera(49, 1, .1, 100);
    this.kick = 0; this.heat = 0;
    this.spikes = []; this.history = []; this.laneCount = 4; this.flashes = [0,0,0,0]; this.idle = true;
    this.handPlan = { count: 1, sides: ['right'], masks: { right: [true, true, true, true], left: [false, false, false, false] } };
    this.matrix = new THREE.Object3D(); this.color = new THREE.Color();
    this.composer = new EffectComposer(this.renderer); this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .62, .55, .32); this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass());
    this.buildTerrain(); this.buildHighway(); this.buildNotes(); this.buildHand();
    this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(canvas.parentElement); this.resize();
  }
  layout() {
    const n = this.laneCount;
    const pitch = n <= 4 ? 1.55 : 1;
    const noteW = n <= 4 ? 1.2 : .82;
    const receptorW = n <= 4 ? 1.25 : .88;
    const span = (n - 1) / 2 * pitch;
    const edge = n === 4 ? 3.6 : span + noteW / 2 + .28;
    return {
      pitch, noteW, receptorW, edge,
      cross: n === 4 ? 3.5 : edge - .1,
      floorW: n === 4 ? 7.1 : edge * 2 + .15,
      shore: n === 4 ? 4.1 : edge + .5,
    };
  }
  disposeTree(root) {
    root.traverse(obj => {
      obj.geometry?.dispose();
      const material = obj.material;
      if (Array.isArray(material)) material.forEach(item => item.dispose());
      else material?.dispose();
    });
  }
  setLanes(n) {
    n = Math.max(1, Math.min(8, n | 0));
    if (n === this.laneCount && this.highway) return;
    this.laneCount = n;
    this.flashes = Array(n).fill(0);
    if (this.highway) { this.scene.remove(this.highway); this.disposeTree(this.highway); }
    this.buildHighway(); this.buildNotes();
  }
  // The guided game: one color per finger, no drawn hand (the camera shows the real one),
  // and no glow pass, which phones pay for in frames.
  setGuided(colors) {
    this.colors = colors?.map(color => new THREE.Color(color)) || null;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, colors ? 1.25 : 1.5)); this.resize();
  }
  setHandPlan(plan) { this.handPlan = plan; }
  frameCamera() {
    const n = this.laneCount || 4;
    if (this.colors) {
      // Every lane inside the picture, whatever the shape of the screen. 5.17 is measured.
      const { pitch, receptorW } = this.layout(), needed = (n - 1) / 2 * pitch + receptorW / 2 + .15;
      const extra = Math.max(0, needed / (5.17 * this.width / this.height) - 1);
      return { y: 6.6 + extra * 3.2, z: 11.4 + extra * 11 };
    }
    if (n <= 4) return { y: 6.6, z: 11.4 };
    // 3.12 is the half-width the original camera shows on a 390 px stage.
    const needed = (n - 1) / 2 + .41 + .2;
    const extra = Math.max(0, needed / 3.12 - 1);
    return { y: 6.6 + extra * 2.4, z: 11.4 + extra * 8.1 };
  }
  buildHighway() {
    const fit = this.layout();
    this.shore = fit.shore; this.noteW = fit.noteW;
    this.laneX = lane => (lane - (this.laneCount - 1) / 2) * fit.pitch;
    this.highway = new THREE.Group(); this.scene.add(this.highway);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(fit.floorW, 49), new THREE.MeshBasicMaterial({color:0x050605}));
    floor.rotation.x = -Math.PI/2; floor.position.set(0,-.13,-19.5); this.highway.add(floor);
    const cross = [];
    for(let z = 3; z >= -44; z -= 2) cross.push(-fit.cross,-.07,z,fit.cross,-.07,z);
    const crossGeo = new THREE.BufferGeometry(); crossGeo.setAttribute('position',new THREE.Float32BufferAttribute(cross,3));
    this.highway.add(new THREE.LineSegments(crossGeo,new THREE.LineBasicMaterial({color:0x23261f})));
    this.wires = []; this.receptors = [];
    for(let lane=0;lane<this.laneCount;lane++) {
      for(let strand=-2;strand<=2;strand++) {
        const positions = new Float32Array(140*3);
        for(let i=0;i<140;i++){positions[i*3]=this.laneX(lane)+strand*.13;positions[i*3+2]=3.6-i*.35;}
        const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
        geometry.setAttribute('color',new THREE.BufferAttribute(new Float32Array(140*3).fill(1),3));
        const line = new THREE.Line(geometry,new THREE.LineBasicMaterial({color:strand===0?0xb9bfae:0x4a4f43,vertexColors:true}));
        this.highway.add(line); this.wires.push({geometry,positions,lane,strand});
      }
      const receptor = this.receptors[lane] = new THREE.Mesh(new THREE.BoxGeometry(fit.receptorW,.04,.13),new THREE.MeshBasicMaterial({color:IVORY}));
      receptor.position.set(this.laneX(lane),.04,3.3); this.highway.add(receptor);
      const mark = new THREE.Mesh(new THREE.BoxGeometry(.035,.025,.8),new THREE.MeshBasicMaterial({color:0x6b7457}));
      mark.position.set(this.laneX(lane),.025,3.3);this.highway.add(mark);
    }
    const edge=[];for(const x of [-fit.edge,fit.edge])edge.push(x,0,4,x,0,-45);
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(edge,3));
    this.highway.add(new THREE.LineSegments(geo,new THREE.LineBasicMaterial({color:0x5d6156})));
  }
  buildTerrain() {
    this.rows = Array.from({length:ROWS},()=>({h:new Float32Array(COLS),heat:0}));
    this.scroll = 0; this.phase = 0; this.last = performance.now(); this.burst = 0; this.dent = 0;
    const count = ROWS*COLS;
    this.tPos = new Float32Array(count*3); this.tCol = new Float32Array(count*3);
    const position = new THREE.BufferAttribute(this.tPos,3), color = new THREE.BufferAttribute(this.tCol,3);
    position.setUsage(THREE.DynamicDrawUsage); color.setUsage(THREE.DynamicDrawUsage);
    const faces=[], lines=[];
    for(let r=0;r<ROWS;r++)for(let c=0;c<COLS-1;c++){
      const i=r*COLS+c; lines.push(i,i+1);
      if(r<ROWS-1)faces.push(i,i+1,i+COLS,i+1,i+COLS+1,i+COLS);
    }
    // A black skin hides the lines behind each ridge.
    const skin=new THREE.BufferGeometry();skin.setAttribute('position',position);skin.setIndex(faces);
    const ridge=new THREE.BufferGeometry();ridge.setAttribute('position',position);ridge.setAttribute('color',color);ridge.setIndex(lines);
    const mesh=new THREE.Mesh(skin,new THREE.MeshBasicMaterial({color:0x060706,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:2,polygonOffsetUnits:2}));
    const wire=new THREE.LineSegments(ridge,new THREE.LineBasicMaterial({vertexColors:true}));
    mesh.frustumCulled=wire.frustumCulled=false;this.terrain=new THREE.Group();this.terrain.add(mesh,wire);this.scene.add(this.terrain);
    this.tGeo=[position,color];
  }
  writeRow(row,levels,now) {
    const t=now*.001;
    for(let c=0;c<COLS;c++){
      const x=(c/(COLS-1)*2-1)*SPAN,d=Math.abs(x)-(this.shore||SHORE);
      if(d<=0){row.h[c]=0;continue;}
      const u=d/(SPAN-SHORE),shape=Math.min(1,d/1.6)*(1-u*.55);
      let v;
      if(levels){const f=u*u*.62*levels.length|0;v=(levels[f]/255)**2.1*(1+u*.9);}
      else v=.1+.16*Math.max(0,Math.sin(x*.9+t*1.3)*Math.sin(x*.37-t*.8))+(this.burst||0)*.55*Math.exp(-u*3.2);
      // Deterministic jitter gives every ridge the texture of a recording.
      const n=Math.sin(c*12.9898+this.phase*78.233)*43758.5453;
      row.h[c]=shape*(v*4.1*(.62+.76*(n-Math.floor(n)))-(this.dent||0)*.5);
    }
    row.heat=this.heat*(.35+.65*(this.burst||0));
  }
  drawTerrain(now,levels) {
    const dt=Math.min(.1,(now-this.last)/1000);this.last=now;
    this.scroll+=dt*(this.reduced?5:12)/STEP;
    while(this.scroll>=1){this.scroll-=1;this.phase++;const row=this.rows.pop();this.writeRow(row,levels,now);this.rows.unshift(row);}
    for(let r=0;r<ROWS;r++){
      const row=this.rows[r],z=5.4-(r+this.scroll)*STEP,fade=Math.min(1,(r+this.scroll)/9)*(1-r/ROWS)**.8;
      for(let c=0;c<COLS;c++){
        const i=(r*COLS+c)*3,h=row.h[c],up=Math.min(1,Math.max(0,h)/2.6);
        this.tPos[i]=(c/(COLS-1)*2-1)*SPAN;this.tPos[i+1]=h-.2;this.tPos[i+2]=z;
        const w=fade*(.09+.62*up),hot=Math.min(1,row.heat*(.35+up));
        this.tCol[i]=w*(1+hot*.9);this.tCol[i+1]=w*(.97-hot*.72);this.tCol[i+2]=w*(.9-hot*.82);
      }
    }
    for(const a of this.tGeo)a.needsUpdate=true;
    this.burst*=Math.exp(-dt*9);this.dent*=Math.exp(-dt*7);this.kick*=Math.exp(-dt*8);this.heat*=Math.exp(-dt*.22);
  }
  buildNotes() {
    this.notes = new THREE.InstancedMesh(new THREE.BoxGeometry(this.noteW || 1.2,.16,.36),new THREE.MeshBasicMaterial({color:IVORY}),256);
    this.tails = new THREE.InstancedMesh(new THREE.BoxGeometry(.3,.04,1),new THREE.MeshBasicMaterial({color:0xa33416}),256);
    this.notes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);this.tails.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.notes.frustumCulled=false;this.tails.frustumCulled=false;
    this.highway.add(this.notes,this.tails);this.notes.count=0;this.tails.count=0;
  }
  buildHand() {
    this.handScene = new THREE.Scene();this.handCamera = new THREE.OrthographicCamera(-1,1,1,-1,.1,10);this.handCamera.position.z=5;
    this.handGeometry = new THREE.BufferGeometry();this.handGeometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(CONNECTIONS.length*6),3));
    this.handLines = new THREE.LineSegments(this.handGeometry,new THREE.LineBasicMaterial({color:0xa4b48b,transparent:true,opacity:.58}));
    this.jointGeometry = new THREE.BufferGeometry();this.jointGeometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(21*3),3));
    this.joints = new THREE.Points(this.jointGeometry,new THREE.PointsMaterial({color:IVORY,size:3,sizeAttenuation:false,transparent:true,opacity:.7}));
    this.tipsGeometry = new THREE.BufferGeometry();this.tipsGeometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(4*3),3));
    this.tips = new THREE.Points(this.tipsGeometry,new THREE.PointsMaterial({color:ACCENT,size:5,sizeAttenuation:false}));
    this.handScene.add(this.handLines,this.joints,this.tips);
    this.extra = this.makeRig(); this.extra.lines.visible = this.extra.joints.visible = this.extra.tips.visible = false;
    this.liveHands = null; this.points = null; this.handMode = false;
  }
  makeRig() {
    const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CONNECTIONS.length * 6), 3));
    const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0xa4b48b, transparent: true, opacity: .58 }));
    const jointGeometry = new THREE.BufferGeometry(); jointGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(21 * 3), 3));
    const joints = new THREE.Points(jointGeometry, new THREE.PointsMaterial({ color: IVORY, size: 3, sizeAttenuation: false, transparent: true, opacity: .7 }));
    const tipsGeometry = new THREE.BufferGeometry(); tipsGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(4 * 3), 3));
    const tips = new THREE.Points(tipsGeometry, new THREE.PointsMaterial({ color: ACCENT, size: 5, sizeAttenuation: false }));
    this.handScene.add(lines, joints, tips);
    return { geometry, lines, jointGeometry, joints, tipsGeometry, tips };
  }
  resize() {
    const {width,height}=this.canvas.getBoundingClientRect();if(!width||!height)return;
    this.width=width;this.height=height;this.renderer.setSize(width,height,false);this.composer.setPixelRatio(this.renderer.getPixelRatio());this.composer.setSize(width,height);this.bloom.resolution.set(width/2,height/2);this.camera.aspect=width/height;this.camera.updateProjectionMatrix();
    this.handCamera.left=-width/height;this.handCamera.right=width/height;this.handCamera.updateProjectionMatrix();
    const box=this.raster.getBoundingClientRect();this.raster.width=Math.max(1,Math.round(box.width*devicePixelRatio));this.raster.height=Math.max(1,Math.round(box.height*devicePixelRatio));
  }
  hand(points, active=true) {
    this.points = points?.length ? points : null;
    this.liveHands = null;
    this.handMode = active;
  }
  showHands(hands, active=true) {
    this.liveHands = hands || [];
    this.points = hands?.length === 1 ? hands[0].points : null;
    this.handMode = active;
  }
  pulse(lane,kind='perfect',time=0) {
    if (lane < 0 || lane >= this.laneCount) return;
    this.flashes[lane]=performance.now();
    if(kind==='miss'){this.heat*=.2;this.dent=1;}else{this.heat=Math.min(1,this.heat+.16);this.kick=1;this.burst=1;this.burstLane=lane;}
    if(!this.reduced)this.spikes.push({lane,at:performance.now(),miss:kind==='miss'});
    if(this.spikes.length>20)this.spikes.shift();
  }
  record(event) {
    this.history.push(event);if(this.history.length>2000)this.history.shift();
  }
  reset(duration=72){this.duration=duration;this.history=[];this.spikes=[];this.heat=0;this.rows?.forEach(row=>{row.h.fill(0);row.heat=0;});}
  poseRig(rig, source, now, shift, mask, fromCamera) {
    const positions = rig.jointGeometry.attributes.position.array;
    const amplitude = this.reduced ? 0 : Math.sin(now * .0006) * .025;
    const aspect = this.width / this.height;
    for (let i = 0; i < 21; i++) {
      const raw = source[i] || REST_HAND[i];
      const x = fromCamera ? 1 - raw.x : raw.x;
      const targetX = (x - .5) * .82 + shift * aspect;
      const targetY = (.5 - raw.y) * .98 + .36 + amplitude;
      positions[i * 3] += (targetX - positions[i * 3]) * .35;
      positions[i * 3 + 1] += (targetY - positions[i * 3 + 1]) * .35;
      positions[i * 3 + 2] = 0;
    }
    const lines = rig.geometry.attributes.position.array;
    CONNECTIONS.forEach(([a, b], i) => { lines.set(positions.subarray(a * 3, a * 3 + 3), i * 6); lines.set(positions.subarray(b * 3, b * 3 + 3), i * 6 + 3); });
    const tips = rig.tipsGeometry.attributes.position.array;
    const ids = [8, 12, 16, 20].filter((_, finger) => mask?.[finger]);
    ids.forEach((id, i) => tips.set(positions.subarray(id * 3, id * 3 + 3), i * 3));
    rig.tipsGeometry.setDrawRange(0, ids.length);
    rig.geometry.attributes.position.needsUpdate = rig.jointGeometry.attributes.position.needsUpdate = rig.tipsGeometry.attributes.position.needsUpdate = true;
    rig.lines.visible = rig.joints.visible = rig.tips.visible = true;
  }
  drawHand(now) {
    const plan = this.handPlan;
    const two = plan?.count === 2;
    const visible = this.idle || this.handMode;
    if (!visible) {
      this.handLines.visible = this.joints.visible = this.tips.visible = false;
      if (this.extra) this.extra.lines.visible = this.extra.joints.visible = this.extra.tips.visible = false;
      return;
    }
    if (!two) {
      if (this.extra) this.extra.lines.visible = this.extra.joints.visible = this.extra.tips.visible = false;
      const side = plan?.sides?.[0] || 'right';
      const p = this.points || REST_HAND;
      const positions = this.jointGeometry.attributes.position.array;
      const aspect = this.width / this.height;
      const amplitude = this.reduced ? 0 : Math.sin(now * .0006) * .025;
      for (let i = 0; i < 21; i++) {
        const x = this.points ? 1 - p[i].x : p[i].x;
        const targetX = (x - .5) * .82 + aspect * .48;
        const targetY = (.5 - p[i].y) * .98 + .36 + amplitude;
        positions[i * 3] += (targetX - positions[i * 3]) * .35; positions[i * 3 + 1] += (targetY - positions[i * 3 + 1]) * .35; positions[i * 3 + 2] = 0;
      }
      const lines = this.handGeometry.attributes.position.array;
      CONNECTIONS.forEach(([a, b], i) => { lines.set(positions.subarray(a * 3, a * 3 + 3), i * 6); lines.set(positions.subarray(b * 3, b * 3 + 3), i * 6 + 3); });
      const mask = plan?.masks?.[side] || [true, true, true, true];
      const tips = this.tipsGeometry.attributes.position.array;
      const ids = [8, 12, 16, 20].filter((_, finger) => mask[finger]);
      ids.forEach((id, i) => tips.set(positions.subarray(id * 3, id * 3 + 3), i * 3));
      this.tipsGeometry.setDrawRange(0, ids.length);
      this.handGeometry.attributes.position.needsUpdate = this.jointGeometry.attributes.position.needsUpdate = this.tipsGeometry.attributes.position.needsUpdate = true;
      this.handLines.visible = this.joints.visible = this.tips.visible = true;
      // Lost tracking is a dim, static reference; it never generates inputs.
      this.handLines.material.opacity = this.handMode && !this.points ? .15 : .58;
      return;
    }
    this.handLines.visible = this.joints.visible = this.tips.visible = false;
    const live = this.liveHands || [];
    const lost = this.handMode && !live.length;
    ['left', 'right'].forEach(side => {
      const found = live.find(hand => hand.side === side);
      const rig = side === 'left' ? this.extra : { geometry: this.handGeometry, lines: this.handLines, jointGeometry: this.jointGeometry, joints: this.joints, tipsGeometry: this.tipsGeometry, tips: this.tips };
      if (this.handMode && !this.idle && !found && live.length) { rig.lines.visible = rig.joints.visible = rig.tips.visible = false; return; }
      const source = found?.points || REST_HAND.map(point => side === 'left' ? { x: 1 - point.x, y: point.y, z: 0 } : point);
      this.poseRig(rig, source, now, side === 'left' ? -.46 : .46, plan.masks[side], Boolean(found));
      rig.lines.material.opacity = lost ? .15 : .58;
    });
  }
  drawRaster(time) {
    const c=this.rctx,w=this.raster.width,h=this.raster.height;c.clearRect(0,0,w,h);
    c.strokeStyle='#2c2f29';c.lineWidth=1;
    const rows=this.laneCount||4;
    for(let lane=0;lane<rows;lane++){const y=(lane+.5)*h/rows;c.beginPath();c.moveTo(0,y);c.lineTo(w,y);c.stroke();}
    for(const e of this.history){if(e.lane<0||e.lane>=rows)continue;const x=e.time/(this.duration||72)*w,y=(e.lane+.5)*h/rows;
      c.strokeStyle=e.kind==='miss'?'#c1c6b2':'#ff4d1f';c.beginPath();
      if(e.kind==='miss'){c.moveTo(x-2,y-2);c.lineTo(x+2,y+2);c.moveTo(x+2,y-2);c.lineTo(x-2,y+2);}else{c.moveTo(x,y-3);c.lineTo(x,y+3);}c.stroke();
    }
    if(!this.idle){c.fillStyle='#eeeae0';c.fillRect(time/(this.duration||72)*w,0,1,h);}
  }
  render({time=0,notes=[],speed=10,idle=false,levels=null}={}) {
    const now=performance.now();this.idle=idle;
    this.drawTerrain(now,levels);
    const sway=this.reduced?0:Math.sin(now*.00023)*.55,kick=this.reduced?0:this.kick;
    const cam=this.frameCamera();
    this.camera.position.set(sway,cam.y-kick*.12,cam.z-kick*.28);this.camera.lookAt(sway*.3,-1.15,-10);
    this.receptors.forEach((m,lane)=>{const f=Math.max(0,1-(now-this.flashes[lane])/220);m.material.color.set(0x9c988c).lerp(this.colors?.[lane]||this.color.set(ACCENT),this.colors?.length ? .8+.2*f:f);m.scale.set(1+f*.12,1+f*7,1+f*.8);});
    this.highway.position.x=idle?(this.laneCount===4?1.2:0):0;
    this.spikes=this.spikes.filter(s=>now-s.at<1900);
    for(const wire of this.wires){const tint=wire.geometry.attributes.color.array;
      for(let i=0;i<140;i++){
        const z=wire.positions[i*3+2];let y=0,glow=0;
        if(idle&&!this.reduced)y=Math.sin(z*.45+now*.0008+wire.lane)*.055;
        for(const s of this.spikes){if(s.lane!==wire.lane)continue;const age=(now-s.at)/1000;const center=3.3-age*25;const distance=z-center;
          if(!s.miss)glow+=Math.exp(-distance*distance/3.2)*(1-age/2);
          y+=(s.miss?-.42:1.25)*Math.exp(-distance*distance/1.3)*Math.cos(distance*2.1)*(1-age/2)*(1-Math.abs(wire.strand)*.14);
        }
        wire.positions[i*3+1]=y;const g=Math.min(1,glow);tint[i*3]=.75+g*1.6;tint[i*3+1]=.75-g*.4;tint[i*3+2]=.75-g*.68;
      }wire.geometry.attributes.position.needsUpdate=wire.geometry.attributes.color.needsUpdate=true;
    }
    let n=0,t=0;
    const pattern=[0,2,1,3,2,0,3];
    const visibleNotes=idle?Array.from({length:14},(_,i)=>({lane:this.laneCount===4?pattern[i%7]:i%this.laneCount,time:1+i*.36,duration:i%5===0?.45:0,status:'pending'})):notes;
    for(const note of visibleNotes){
      if(!['pending','holding'].includes(note.status)||note.lane<0||note.lane>=this.laneCount)continue;
      const delta=note.time-time,z=3.3-delta*speed;
      if(z < -43 || z>6 || n>=256)continue;
      this.matrix.position.set(this.laneX(note.lane),.13,Math.min(3.3,z));this.matrix.scale.set(1,1,1);this.matrix.updateMatrix();
      this.notes.setMatrixAt(n,this.matrix.matrix);this.notes.setColorAt(n++,this.colors?.[note.lane]||this.color.set(note.duration?ACCENT:IVORY));
      if(note.duration&&t<256){const end=3.3-(note.time+note.duration-time)*speed;const start=Math.min(3.3,z);const length=Math.max(.01,start-end);
        this.matrix.position.set(this.laneX(note.lane),.09,start-length/2);this.matrix.scale.set(1,1,length);this.matrix.updateMatrix();this.tails.setMatrixAt(t++,this.matrix.matrix);
      }
    }
    this.notes.count=n;this.tails.count=t;this.notes.instanceMatrix.needsUpdate=true;this.tails.instanceMatrix.needsUpdate=true;if(this.notes.instanceColor)this.notes.instanceColor.needsUpdate=true;
    this.renderer.autoClear=true;
    if(this.colors){this.renderer.render(this.scene,this.camera);return;}
    this.composer.render();
    this.drawHand(now);this.renderer.autoClear=false;this.renderer.clearDepth();this.renderer.render(this.handScene,this.handCamera);
    if(now-(this.rasterAt||0)>80){this.drawRaster(time);this.rasterAt=now;}
  }
}
