import * as THREE from 'three';
import { hourAt, HOURS, ROAD, roadSpeed, skyBody, stageLayout } from './stage-layout.mjs';
import * as make from './voxels.mjs';
import { VoxelHand } from './voxel-hand.mjs';

const FOV = 30, SPARKS = 180, DUST = 26, STARS = 150, COLUMNS = 132, FAR = -ROAD.length;
const lit = (more = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, ...more });
const glowing = (color, more = {}) => new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, ...more });
const drop = root => root.traverse(node => { node.geometry?.dispose(); for (const m of [node.material].flat()) { m?.map?.dispose(); m?.dispose?.(); } });
function pixels(width, height, paint) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; paint(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; return texture;
}
const halo = () => pixels(64, 64, c => { const g = c.createRadialGradient(32, 32, 2, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(.25, '#ffffff99'); g.addColorStop(1, '#fff0'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); });
// A woven strip, in grays: each lane gives it its color.
const weave = () => {
  const texture = pixels(16, 16, c => {
    for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) {
      const fold = Math.abs(x - 7.5) + .5, line = (fold + y) % 8, k = x === 0 || x === 15 ? 70 : (line < 1 ? 215 : line < 2 ? 165 : 122) + ((x + y) % 2) * 16; c.fillStyle = `rgb(${k},${k},${k})`; c.fillRect(x, y, 1, 1);
    }
  });
  texture.magFilter = THREE.NearestFilter; texture.wrapT = THREE.RepeatWrapping; return texture;
};

// The guided game: a night concert in the desert, made of cubes. The mountains move with the
// sound, the animals dance, and a hand with painted fingertips copies the one in front of the camera.
export class Stage {
  constructor(renderer, canvas) {
    this.renderer = renderer; this.canvas = canvas; this.top = 0;
    this.back = new THREE.Scene(); this.front = new THREE.Scene(); this.road = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 10, 9000); this.roadCamera = new THREE.PerspectiveCamera(36, 1, .1, 100);
    for (const scene of [this.back, this.front, this.road]) {
      scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8698, 1.9));
      const sun = new THREE.DirectionalLight(0xffffff, 1.9); sun.position.set(-.5, 1, 1.1); scene.add(sun);
    }
    this.m = new THREE.Object3D(); this.c = new THREE.Color(); this.white = new THREE.Color(1, 1, 1); this.hue = Object.fromEntries(['top', 'low', 'far', 'near', 'edge', 'ground'].map(key => [key, new THREE.Color(HOURS[0][key])])); this.shown = 0; this.p = new THREE.Vector3();
    this.last = performance.now(); this.beatGlow = 0; this.slow = 0; this.sparks = []; this.lanes = [];
    this.halo = halo(); this.buildBack();
    document.fonts?.load('700 60px "Space Grotesk"', 'ÍNDICE').then(() => this.paintLabels(), () => {});
  }

  // ---- What does not depend on the exercise ----
  buildBack() {
    const flat = (more = {}) => new THREE.MeshBasicMaterial({ ...more }), box = new THREE.BoxGeometry(1, 1, 1);
    this.sky = Array.from({ length: 14 }, (_, i) => { const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flat({ depthWrite: false })); mesh.position.z = -900; mesh.at = i / 13; this.back.add(mesh); return mesh; });
    this.stars = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), flat({ transparent: true, depthWrite: false }), STARS); this.back.add(this.stars);
    // A third of the stars make a band across the sky.
    this.starAt = Array.from({ length: STARS }, (_, i) => { const x = Math.random(), band = i % 3 === 0; return [x, band ? .55 - x * .42 + (Math.random() - .5) * .16 : Math.random() * .75, band ? 1 : 1 + (i % 7 === 1)]; });
    this.orbs = { sun: new THREE.Mesh(make.orb(false), flat({ vertexColors: true })), moon: new THREE.Mesh(make.orb(true), flat({ vertexColors: true })) }; this.back.add(this.orbs.sun, this.orbs.moon);
    this.ridge = ['far', 'near'].map(name => { const body = new THREE.InstancedMesh(box, flat(), COLUMNS), cap = new THREE.InstancedMesh(box, flat(), COLUMNS); this.back.add(body, cap); return { name, body, cap }; });
    this.tops = new Float32Array(COLUMNS);
    this.ground = Array.from({ length: 7 }, (_, i) => { const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flat()); mesh.at = i / 6; this.back.add(mesh); return mesh; });
    this.sides = [-1, 1].map(at => {
      const plant = new THREE.Mesh(make.cactus(), lit()), stand = new THREE.Mesh(make.mast(), lit()), plate = new THREE.Mesh(make.dish(), lit());
      plate.position.set(0, 18, 3); stand.add(plate); this.back.add(plant, stand); return { at, plant, stand, plate };
    });
    this.herd = [make.guanaco(), make.flamingo(), make.fox()].map(shape => { const mesh = new THREE.InstancedMesh(shape, lit(), 40); this.back.add(mesh); return mesh; });
    const dust = new THREE.BufferGeometry(); dust.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(DUST * 3), 3));
    this.dust = new THREE.Points(dust, new THREE.PointsMaterial({ color: 0xffd9a0, size: 4, sizeAttenuation: false, transparent: true, opacity: .6 }));
    this.dustAt = Array.from({ length: DUST }, () => [Math.random(), Math.random(), .4 + Math.random()]); this.back.add(this.dust);
    this.back.traverse(node => { node.frustumCulled = false; });
  }

  // ---- The exercise: one lane per finger ----
  setup({ lanes, hands, keys = false }) {
    const wanted = JSON.stringify([lanes, hands, keys]); if (wanted === this.current) return; this.current = wanted;
    this.lanes = lanes; this.laneFlash = lanes.map(() => 0); this.pressed = lanes.map(() => false); this.sparks = [];
    if (this.board) { this.road.remove(this.board); drop(this.board); }
    this.hands?.forEach(hand => { this.front.remove(hand.group, hand.glow); drop(hand.group); });
    const group = this.board = new THREE.Group(), { pitch, near } = ROAD, n = lanes.length, width = n * pitch, middle = (near + FAR) / 2, long = near - FAR;
    this.x = lane => (lane - (n - 1) / 2) * pitch; this.edge = width / 2 + .26; this.road.add(group);
    this.lights = [];
    lanes.forEach((lane, i) => {
      const map = weave(); map.repeat.set(1, long / pitch);
      const wood = new THREE.Mesh(new THREE.PlaneGeometry(pitch, long), new THREE.MeshBasicMaterial({ map, color: this.c.set('#1a1c40').lerp(new THREE.Color(lane.color), .42).multiplyScalar(.75).clone() }));
      wood.rotation.x = -Math.PI / 2; wood.position.set(this.x(i), 0, middle);
      const glow = new THREE.PlaneGeometry(pitch, long); glow.setAttribute('color', new THREE.Float32BufferAttribute([1,1,1,.12, 1,1,1,.12, 1,1,1,1, 1,1,1,1], 4));
      const light = this.lights[i] = new THREE.Mesh(glow, glowing(lane.color, { vertexColors: true, opacity: 0 })); light.rotation.x = -Math.PI / 2; light.position.set(this.x(i), .012, middle);
      group.add(wood, light);
    });
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(width + .5, .5, long), lit({ vertexColors: false, color: 0x20204a })); skirt.position.set(0, -.27, middle); group.add(skirt);
    const edge = make.band(long); for (const s of [-1, 1]) { const mesh = new THREE.Mesh(edge, lit()); mesh.position.set(s * (width / 2 + .19), .06, FAR); group.add(mesh); }
    this.bars = Array.from({ length: 5 }, () => new THREE.Mesh(new THREE.BoxGeometry(width, .05, .1), new THREE.MeshBasicMaterial({ color: 0xfff1d6 })));
    const dots = make.dottedLine(width); this.dots = Array.from({ length: 14 }, () => new THREE.Mesh(dots, new THREE.MeshBasicMaterial({ color: 0xb9ab9c })));
    group.add(...this.bars, ...this.dots);
    this.tokens = [0, 1, 2, 3].map(f => { const body = new THREE.InstancedMesh(make.noteBody(f), lit({ color: lanes.find(lane => lane.id === f)?.color || '#ffffff' }), 128), trim = new THREE.InstancedMesh(make.noteTrim(f), lit(), 128); group.add(body, trim); return { body, trim, count: 0 }; });
    this.rings = lanes.map((lane, i) => {
      const foot = new THREE.Mesh(make.goalBase(lane.id), lit()), top = new THREE.Mesh(make.goalRing(lane.id), lit({ color: lane.color })), glow = new THREE.Sprite(glowing(lane.color, { map: this.halo, opacity: 0, depthTest: false }));
      foot.position.set(this.x(i), .1, 0); top.position.copy(foot.position); glow.position.set(this.x(i), .45, .1); glow.scale.set(3.2, 3.2, 1); glow.renderOrder = 5; group.add(foot, top, glow); return { top, glow };
    });
    this.labels = lanes.map((lane, i) => {
      const map = pixels(256, 72, () => {}), label = new THREE.Mesh(new THREE.PlaneGeometry(pitch, pitch * 72 / 256), new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false }));
      label.position.set(this.x(i), .1, near - .3); label.renderOrder = 6; group.add(label);
      const key = keys && new THREE.Mesh(new THREE.PlaneGeometry(.7, .7), new THREE.MeshBasicMaterial({ map: pixels(64, 64, () => {}), transparent: true })); if (key) { key.position.set(this.x(i), .2, 0); key.rotation.x = -.9; group.add(key); }
      return { lane, label, key };
    });
    this.paintLabels();
    this.spark = new THREE.InstancedMesh(new THREE.BoxGeometry(.13, .13, .13), new THREE.MeshBasicMaterial(), SPARKS); group.add(this.spark);
    group.traverse(node => { node.frustumCulled = false; });
    this.hands = hands.map(side => {
      const colors = [0, 1, 2, 3].map(f => lanes.find(lane => lane.side === side && lane.id === f)?.color || null), hand = new VoxelHand(side, colors);
      hand.colors = colors; hand.glow = new THREE.Sprite(glowing(0xffffff, { map: this.halo, opacity: 0, depthTest: false })); hand.glow.renderOrder = 5;
      hand.group.traverse(node => { node.frustumCulled = false; }); hand.glow.frustumCulled = false; this.front.add(hand.group, hand.glow); return hand;
    });
    this.resize();
  }
  paintLabels() {
    const write = (mesh, text, size, color) => {
      const canvas = mesh.material.map.image, c = canvas.getContext('2d'), w = canvas.width, h = canvas.height; c.clearRect(0, 0, w, h);
      do c.font = `700 ${size}px "Space Grotesk", sans-serif`; while (c.measureText(text).width > w - 14 && --size > 12);
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = size * .28; c.strokeStyle = '#0b0c14'; c.strokeText(text, w / 2, h / 2); c.fillStyle = color; c.fillText(text, w / 2, h / 2); mesh.material.map.needsUpdate = true;
    };
    for (const { lane, label, key } of this.labels || []) { write(label, lane.name, 62, '#ffffff'); if (key) write(key, lane.key, 50, '#ffffff'); }
  }

  // ---- Size ----
  setTop(top) { if (Math.abs(top - this.top) > 1) { this.top = top; this.resize(); } }
  resize() {
    const { width, height } = this.canvas.getBoundingClientRect(); if (!width || !height || !this.board) return;
    this.width = width; this.height = height;
    const plan = this.plan = stageLayout({ width, height, top: this.top, hands: this.hands.length, blocked: this.blocked });
    this.camera.aspect = width / height; this.camera.position.z = height / 2 / Math.tan(FOV * Math.PI / 360); this.camera.updateProjectionMatrix();
    const x = px => px - width / 2, y = px => height / 2 - px, depth = z => (this.camera.position.z - z) / this.camera.position.z, bottom = height / 2 - plan.road.y - plan.road.h;
    const land = this.land = plan.wide ? -height * .16 : height / 2 - plan.road.y - plan.road.h * .62, back = depth(-900), skyTop = height / 2, each = (skyTop - land) / 14;
    this.sky.forEach((band, i) => { band.scale.set(width * back * 1.02, (each + 1) * back, 1); band.position.y = (skyTop - each * (i + .5)) * back; });
    const dot = this.dotSize = Math.max(2, Math.round(Math.min(width, height) * .005));
    this.starAt.forEach(([sx, sy, big], i) => { const k = depth(-890); this.m.position.set(x(width * sx) * k, (skyTop - (skyTop - land) * sy) * k, -890); this.m.rotation.set(0, 0, 0); this.m.scale.setScalar(dot * big * k); this.m.updateMatrix(); this.stars.setMatrixAt(i, this.m.matrix); }); this.stars.instanceMatrix.needsUpdate = true;
    for (const orb of Object.values(this.orbs)) orb.scale.setScalar(Math.min(width, height) * .0125 * depth(-870));
    // Bands of sand, thinner towards the horizon.
    const sand = land + height / 2, low = depth(-600); this.columns = Math.max(48, Math.min(COLUMNS, Math.round(width / 9)));
    this.ground.forEach((band, i) => { const from = land - sand * (i / 7) ** 1.6, end = land - sand * ((i + 1) / 7) ** 1.6; band.scale.set(width * low * 1.02, (from - end + 2) * low, 1); band.position.set(0, (from + end) / 2 * low, -600); });
    const cube = plan.wide ? height * .0085 : Math.min(width * .0105, height * .0055), far = depth(-160);
    for (const { at, plant, stand } of this.sides) {
      const [px, dx] = plan.wide ? [plan.road.w * .43, plan.road.w * .5 + cube * 15] : [width * .5 - cube * 5, width * .5 - cube * 8];
      const one = at < 0, inner = plan.wide ? dx : px;
      const free = !plan.wide || !plan.hands.some(place => (place.x > width / 2) === at > 0); plant.visible = free && (plan.wide || one); stand.visible = free && (plan.wide || !one);
      plant.scale.setScalar(cube); plant.position.set(at * (plan.wide ? inner + cube * 13 : inner) * far, (land - cube * 16) * far, -160); plant.rotation.y = -at * .3;
      stand.scale.setScalar(cube); stand.position.set(at * (plan.wide ? inner - cube * 8 : dx) * far, (land - cube * 14) * far, -190);
    }
    // Rows of animals, the nearest one at the bottom edge. No two neighbors are the same.
    const fan = this.fan = Math.max(plan.band * (plan.wide ? .021 : .0125), width * (plan.wide ? 0 : .0062)), gap = fan * 17; this.crowd = [];
    for (let row = 0; row < 3; row++) for (let i = 0, n = Math.min(26, Math.ceil(width / gap) + 1); i < n; i++) this.crowd.push({ kind: (i + row * 2) % 3, x: (i - (n - 1) / 2 + (row % 2) * .5) * Math.max(gap, width / (n - 1)), y: -height / 2 + fan * (plan.wide ? 22 - row * 12 : 27 - row * 15), z: -90 + row * 45, seed: i * 1.7 + row * 2.3, size: .84 + ((i * 7 + row * 5) % 11) * .03 });
    plan.hands.forEach((place, i) => { this.hands[i].place = place; }); this.hands.forEach((hand, i) => { hand.group.visible = hand.glow.visible = Boolean(plan.hands[i]); });
    this.hands.forEach(hand => { const place = hand.place; if (!place) return; hand.group.scale.setScalar(place.size); hand.home = [x(place.x), y(place.y)]; });
    this.fitRoad();
  }
  // Turns the camera until the road has the shape of its space, then fits it there exactly.
  fitRoad() {
    const { road } = this.plan, camera = this.roadCamera, ends = [[-1, ROAD.near], [1, ROAD.near], [-1, FAR], [1, FAR]], half = this.edge + .25; let best = null;
    camera.aspect = 1; camera.updateProjectionMatrix();
    for (let tilt = 24; tilt <= 58; tilt += 2) {
      const a = tilt * Math.PI / 180, far = 17 + half; camera.position.set(0, Math.sin(a) * far, -6 + Math.cos(a) * far); camera.lookAt(0, 0, -6); camera.updateMatrixWorld();
      const seen = ends.map(([s, z]) => new THREE.Vector3(s * half, 0, z).project(camera)), xs = seen.map(p => p.x), ys = seen.map(p => p.y);
      const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), scale = Math.min(road.w * (this.plan.wide ? 1 : .97) / w, road.h * .98 / h), area = w * h * scale * scale;
      if (!best || area > best.area) best = { area, scale, y: Math.min(...ys), h, position: camera.position.clone() };
    }
    // One lone lane would otherwise fill the screen.
    const scale = Math.min(best.scale, (this.plan.wide ? 1000 : 560) / 2), used = best.h * scale;
    camera.position.copy(best.position); camera.lookAt(0, 0, -6); camera.updateMatrixWorld();
    const low = road.y + road.h - Math.max(0, road.h - used) / 2, sx = scale * 2 / this.width, sy = scale * 2 / this.height;
    const fit = new THREE.Matrix4().makeScale(sx, sy, 1); fit.setPosition((road.x + road.w / 2) * 2 / this.width - 1, 1 - low * 2 / this.height - best.y * sy, 0);
    camera.projectionMatrix.premultiply(fit); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    this.labels.forEach(({ label }) => label.quaternion.copy(camera.quaternion));
  }

  // ---- What happens in the game ----
  showHands(found) {
    this.hands?.forEach((hand, i) => { const seen = found.find(item => item.side === hand.side) || (this.hands.length === 1 && found[0]); if (seen) hand.follow(seen.points, seen.aspect || 4 / 3); else hand.relax(); });
  }
  press(lane, down) {
    const info = this.lanes[lane]; if (!info) return; this.pressed[lane] = down;
    const hand = this.hands.find(item => item.side === info.side); if (hand) hand.wanted = { ...hand.wanted, [info.id]: down };
  }
  pulse(lane, kind) {
    const info = this.lanes[lane]; if (!info || kind === 'miss' || kind === 'press') return;
    this.laneFlash[lane] = 1; const hand = this.hands.find(item => item.side === info.side); if (hand) { hand.flash[info.id] = 1; hand.last = info.id; }
    for (let i = 0, n = this.reduced ? 0 : kind === 'perfect' ? 26 : 14; i < n; i++) {
      const a = Math.random() * Math.PI * 2, out = .6 + Math.random() * 2.4; if (this.sparks.length >= SPARKS) this.sparks.shift();
      this.sparks.push({ x: this.x(lane) + Math.cos(a) * .4, y: .3, z: Math.sin(a) * .3, vx: Math.cos(a) * out, vy: 3 + Math.random() * 4.5, vz: Math.sin(a) * out, spin: Math.random() * 9, life: .55 + Math.random() * .4, age: 0, color: Math.random() < .35 ? '#ffffff' : info.color });
    }
  }
  reset(duration) { this.duration = duration; this.sparks = []; this.laneFlash?.fill(0); }

  // ---- Every frame ----
  render({ time = 0, notes = [], speed = 10, idle = false, levels = null, beat = null }) {
    if (!this.board || !this.width) return;
    const now = performance.now(), dt = Math.min(.1, (now - this.last) / 1000), t = now / 1000, calm = this.reduced; this.last = now;
    const roadV = roadSpeed(speed), progress = idle || !(this.duration > 0) ? 0 : Math.min(1, time / this.duration);
    // Jumps in the song become short fades.
    this.shown += (progress - this.shown) * (1 - Math.exp(-dt * 2)); const { from, to, mix } = hourAt(this.shown, 1), tone = this.hue;
    for (const key in tone) tone[key].set(HOURS[from][key]).lerp(this.c.set(HOURS[to][key]), mix);
    const phase = beat && !idle ? (time - beat.phase) * beat.bpm / 60 : t * .9, loud = levels ? levels.slice(1, 9).reduce((sum, n) => sum + n, 0) / 2040 : 0;
    const thump = calm ? 0 : Math.max(Math.exp(-5 * (phase - Math.floor(phase))) * (idle ? .3 : 1), beat ? 0 : loud);

    // Background
    this.sky.forEach(band => band.material.color.copy(tone.top).lerp(tone.low, band.at ** 1.7));
    this.stars.material.opacity = (HOURS[from].stars + (HOURS[to].stars - HOURS[from].stars) * mix) * (calm ? 1 : .88 + .12 * Math.sin(t * 1.3));
    const body = skyBody(this.shown), k = 1 + 870 / this.camera.position.z, sky = this.height / 2 - this.land;
    for (const name in this.orbs) { const orb = this.orbs[name]; orb.visible = name === body.name; if (orb.visible) orb.position.set((body.across - .5) * this.width * k, (this.land + sky * (.12 + body.up * .5)) * k, -870); }
    this.drawRidges(t, thump, levels, calm);
    this.ground.forEach(band => band.material.color.copy(tone.ground).lerp(tone.near, band.at * .6).multiplyScalar(1.15 - band.at * .7));
    this.sides.forEach(({ at, plate, plant }) => { plate.rotation.set(-.35 + (calm ? 0 : thump * .12), -at * .5 + (calm ? 0 : Math.sin(t * .35) * .5), 0); plant.rotation.z = calm ? 0 : Math.sin(phase * Math.PI) * .035; });
    const heads = [0, 0, 0];
    this.crowd.forEach(({ kind, x, y, z, seed, size }) => {
      const hop = calm ? 0 : Math.abs(Math.sin(phase * Math.PI + (Math.floor(seed) % 2) * Math.PI / 2)) * this.fan * 2.6, turn = Math.sin(seed * 9) > 0 ? .35 : Math.PI - .35;
      this.m.position.set(x, y + hop, z); this.m.rotation.set(0, turn, calm ? 0 : Math.sin(phase * Math.PI + seed) * .06); this.m.scale.setScalar(this.fan * size); this.m.updateMatrix(); if (heads[kind] < 40) this.herd[kind].setMatrixAt(heads[kind]++, this.m.matrix);
    });
    this.herd.forEach((mesh, i) => { mesh.count = heads[i]; mesh.instanceMatrix.needsUpdate = true; mesh.material.color.copy(tone.low).lerp(this.white, .72); });
    const dust = this.dust.geometry.attributes.position; this.dustAt.forEach((f, i) => { if (!calm) f[1] = (f[1] + dt * .03 * f[2]) % 1; dust.setXYZ(i, (f[0] - .5 + Math.sin(t * .5 + i) * .02) * this.width, (f[1] - .5) * this.height, -60); }); dust.needsUpdate = true;

    // Road
    const zOf = at => -(at - time) * roadV; let bar = 0, dot = 0;
    if (beat && !idle) for (let b = Math.ceil((time - beat.phase - ROAD.near / roadV) * beat.bpm / 60); b >= 0; b++) {
      const z = zOf(beat.phase + b * 60 / beat.bpm); if (z < FAR) break; const line = b % 4 ? this.dots[dot++] : this.bars[bar++]; if (!line) break; line.visible = true; line.position.set(0, .03, z);
    }
    for (; bar < this.bars.length; bar++) this.bars[bar].visible = false; for (; dot < this.dots.length; dot++) this.dots[dot].visible = false;
    for (const token of this.tokens) token.count = 0;
    if (!idle) for (const note of notes) {
      if (!['pending', 'holding'].includes(note.status) || !this.lanes[note.lane]) continue;
      const z = zOf(note.time); if (z < FAR || z > ROAD.near) continue;
      const token = this.tokens[this.lanes[note.lane].id]; if (token.count >= 128) continue;
      const grow = Math.min(1, (z - FAR) / 1.2); this.m.position.set(this.x(note.lane), .2, z); this.m.rotation.set(0, 0, 0); this.m.scale.setScalar(Math.max(.01, grow)); this.m.updateMatrix();
      token.body.setMatrixAt(token.count, this.m.matrix); token.trim.setMatrixAt(token.count++, this.m.matrix);
    }
    for (const { body, trim, count } of this.tokens) { body.count = trim.count = count; body.instanceMatrix.needsUpdate = trim.instanceMatrix.needsUpdate = true; }
    this.rings.forEach(({ top, glow }, i) => {
      const flash = this.laneFlash[i] *= Math.exp(-dt * 5), down = this.pressed[i];
      top.position.y = down ? .02 : .1 + flash * .12; top.material.color.set(this.lanes[i].color); top.material.emissive.set(this.lanes[i].color).lerp(this.white, flash * .5).multiplyScalar(flash * .8 + (down ? .3 : 0));
      glow.material.opacity = flash * .85; this.lights[i].material.opacity = Math.max(flash * .5, down ? .22 : 0);
    });
    this.sparks = this.sparks.filter(s => (s.age += dt) < s.life);
    this.sparks.forEach((s, i) => {
      s.vy -= 15 * dt; s.x += s.vx * dt; s.y = Math.max(.08, s.y + s.vy * dt); s.z += s.vz * dt;
      this.m.position.set(s.x, s.y, s.z); this.m.rotation.set(s.spin * s.age, s.spin, 0); this.m.scale.setScalar(1.15 * (1 - s.age / s.life * .8)); this.m.updateMatrix(); this.spark.setMatrixAt(i, this.m.matrix); this.spark.setColorAt(i, this.c.set(s.color));
    });
    this.spark.count = this.sparks.length; this.spark.instanceMatrix.needsUpdate = true; if (this.spark.instanceColor) this.spark.instanceColor.needsUpdate = true;

    // Hands
    for (const hand of this.hands) {
      if (!hand.home || !hand.group.visible) continue;
      for (let f = 0; f < 4; f++) {
        hand.folded[f] += ((hand.wanted?.[f] ? 1 : 0) - hand.folded[f]) * (1 - Math.exp(-dt * 22)); hand.flash[f] *= Math.exp(-dt * 4.5);
        if (hand.colors[f]) hand.materials[f + 1].emissive.set(hand.colors[f]).multiplyScalar(hand.flash[f] * .75);
      }
      hand.update(dt);
      const size = hand.place.size; hand.x = (hand.x ?? 0) + (hand.sway - (hand.x ?? 0)) * (1 - Math.exp(-dt * 8));
      hand.group.position.set(hand.home[0] + hand.x * size, hand.home[1] + (calm ? 0 : Math.sin(t * 1.4) * size * .02), 0);
      const f = hand.last ?? 0, tip = hand.tip(f); hand.glow.material.opacity = hand.flash[f] * .9; if (hand.colors[f]) hand.glow.material.color.set(hand.colors[f]);
      hand.glow.position.set(hand.group.position.x + tip.x * size, hand.group.position.y + tip.y * size, tip.z * size + 20); hand.glow.scale.setScalar(size * 1.5);
    }

    const r = this.renderer; r.autoClear = true; r.render(this.back, this.camera); r.autoClear = false;
    r.clearDepth(); r.render(this.road, this.roadCamera); r.clearDepth(); r.render(this.front, this.camera); r.autoClear = true;
  }  // Two ranges of columns. The near one is the sound: low notes by the road, high ones outside.
  drawRidges(t, thump, levels, calm) {
    const count = this.columns, wide = this.width / count, step = Math.max(4, wide * .8), tall = this.height / 2 - this.land;
    this.ridge.forEach(({ name, body, cap }, r) => {
      const z = r ? -700 : -800, k = 1 - z / this.camera.position.z;
      for (let i = 0; i < count; i++) {
        const u = (i + .5) / count, out = Math.abs(u - .5) * 2, shape = Math.abs(Math.sin(u * 9.3 + r * 2.1)) * .5 + Math.abs(Math.sin(u * 21.7 + r)) * .22 + Math.abs(Math.sin(u * 47 + r * 5)) * .1;
        let high = r ? .1 + shape * .22 : .24 + shape * .5;
        if (r) { const bin = levels ? levels[Math.floor(2 + out * out * levels.length * .55)] / 255 : calm ? .3 : .28 + .3 * thump * Math.abs(Math.sin(i * 1.9 + Math.floor(t * 2))); this.tops[i] += (bin - this.tops[i]) * .3; high += this.tops[i] * (calm ? .12 : .34); }
        const px = Math.max(1, Math.round(high * tall * .62 / step)) * step;
        this.m.rotation.set(0, 0, 0); this.m.position.set((u - .5) * this.width * k, (this.land + px / 2 - 20) * k, z); this.m.scale.set(wide * k * 1.03, (px + 40) * k, 2); this.m.updateMatrix(); body.setMatrixAt(i, this.m.matrix);
        // Snow on the high peaks behind; a lit edge on the ones in front.
        const lid = r ? step * .5 : px > tall * .3 ? step * (1 + (i % 3 === 1)) : .01;
        this.m.position.y = (this.land + px - lid / 2) * k; this.m.position.z = z + 3; this.m.scale.y = lid * k; this.m.updateMatrix(); cap.setMatrixAt(i, this.m.matrix);
      }
      body.count = cap.count = count; body.material.color.copy(this.hue[name]); cap.material.color.copy(r ? this.hue.edge : this.c.copy(this.hue.low).lerp(this.white, .72)); body.instanceMatrix.needsUpdate = cap.instanceMatrix.needsUpdate = true;
    });
  }
}
