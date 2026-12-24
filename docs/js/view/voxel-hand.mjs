import * as THREE from 'three';
import { bone, palm, sleeve } from './voxels.mjs';

// A right hand as its owner sees it in the mirror: thumb on the left, wrist at zero.
const REST = [[0,0],[-.3,.2],[-.56,.46],[-.78,.7],[-.95,.9],[-.32,.95],[-.42,1.4],[-.48,1.68],[-.53,1.93],[-.05,1],[-.05,1.53],[-.05,1.85],[-.04,2.1],[.2,.94],[.27,1.41],[.31,1.7],[.35,1.95],[.43,.82],[.57,1.15],[.65,1.36],[.72,1.55]];
const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const v = () => new THREE.Vector3();

export class VoxelHand {
  constructor(side, colors) {
    this.side = side; this.group = new THREE.Group(); this.flash = [0, 0, 0, 0]; this.folded = [0, 0, 0, 0];
    this.rest = REST.map(([x, y]) => new THREE.Vector3(side === 'left' ? -x : x, y, 0));
    this.points = this.rest.map(p => p.clone()); this.target = this.rest.map(p => p.clone()); this.sway = 0;
    this.bones = []; this.materials = [];
    const material = () => new THREE.MeshLambertMaterial({ vertexColors: true });
    FINGERS.forEach((joints, f) => {
      const paint = (f && colors[f - 1]) || '#39407e', own = this.materials[f] = material(), size = f === 4 ? .054 : f ? .061 : .068;
      for (let i = 0; i < 3; i++) {
        const [a, b] = [joints[i], joints[i + 1]], length = this.rest[a].distanceTo(this.rest[b]);
        const mesh = new THREE.Mesh(bone(length, 5, { tip: i === 2, cloth: i < 2 ? paint : null, size }), own);
        mesh.matrixAutoUpdate = false; this.group.add(mesh); this.bones.push({ mesh, a, b, f });
      }
    });
    this.palm = new THREE.Mesh(palm(), material()); this.palm.matrixAutoUpdate = false;
    this.sleeve = new THREE.Mesh(sleeve(), material());
    this.group.add(this.palm, this.sleeve);
    this.temp = { side: v(), up: v(), out: v(), x: v(), y: v(), z: v() };
  }
  // The shape of the real hand, always at the same size and place whatever its distance to the camera.
  follow(points, aspect) {
    const at = p => [(.5 - p.x) * aspect, .5 - p.y, -(p.z || 0) * aspect], wrist = at(points[0]), knuckle = at(points[9]);
    const scale = 1 / (Math.hypot(...knuckle.map((n, i) => n - wrist[i])) || 1);
    points.forEach((p, i) => { const q = at(p); this.target[i].set((q[0] - wrist[0]) * scale, (q[1] - wrist[1]) * scale, (q[2] - wrist[2]) * scale); });
    this.sway = Math.max(-.3, Math.min(.3, wrist[0] * .5)); this.live = true;
  }
  relax() { this.live = false; this.sway = 0; }
  // Without a camera the drawn finger goes to the thumb when its lane is touched.
  pose() {
    this.rest.forEach((p, i) => this.target[i].copy(p));
    const most = Math.max(...this.folded), sign = this.side === 'left' ? -1 : 1;
    if (most > 0) { this.target[2].lerp(this.temp.x.set(-.6 * sign, .44, .22), most); this.target[3].lerp(this.temp.x.set(-.5 * sign, .72, .5), most); this.target[4].lerp(this.temp.x.set(-.26 * sign, .9, .66), most); }
    this.folded.forEach((k, f) => {
      if (!k) return; const [base, a, b, tip] = FINGERS[f + 1], from = this.rest[base];
      this.target[a].lerp(this.temp.x.set(from.x, from.y + .3, .42), k); this.target[b].lerp(this.temp.x.set(from.x * .75 - .04 * sign, from.y + .14, .68), k);
      this.target[tip].lerp(this.temp.x.set(-.14 * sign, .96, .74), k);
    });
  }
  tip(finger) { return this.points[FINGERS[finger + 1][3]]; }
  update(dt) {
    if (!this.live) this.pose();
    const ease = 1 - Math.exp(-dt * 24), { side, up, out, x, y, z } = this.temp, p = this.points;
    p.forEach((point, i) => point.lerp(this.target[i], ease));
    up.copy(p[5]).add(p[9]).add(p[13]).add(p[17]).multiplyScalar(.25).sub(p[0]).normalize();
    side.copy(p[17]).sub(p[5]); const spread = Math.max(.55, Math.min(1.15, side.length() / .77)); side.addScaledVector(up, -side.dot(up)).normalize(); out.crossVectors(side, up);
    this.palm.matrix.makeBasis(x.copy(side).multiplyScalar(spread), up, out).setPosition(p[0]); this.palm.matrixWorldNeedsUpdate = true;
    for (const { mesh, a, b, f } of this.bones) {
      y.copy(p[b]).sub(p[a]); const length = Math.max(.05, y.length()); y.divideScalar(length);
      z.crossVectors(f ? side : up, y); if (z.lengthSq() < .01) z.copy(out); z.normalize(); x.crossVectors(y, z);
      mesh.matrix.makeBasis(x, y.multiplyScalar(length), z).setPosition(p[a]); mesh.matrixWorldNeedsUpdate = true;
    }
    this.sleeve.position.copy(p[0]); this.sleeve.rotation.z = Math.max(-.7, Math.min(.7, -Math.atan2(up.x, Math.max(.2, up.y)) * .6));
  }
}
