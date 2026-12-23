import { FINGER_COLOR } from '../core/setup.mjs';
import { el } from './dom.mjs';

const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
const TIPS = [[8, 'index'], [12, 'middle'], [16, 'ring'], [20, 'pinky']];

// One video for the whole visit. It never leaves the page: phones stop a video that is
// moved or hidden, so changing its size is only a class.
export class CameraView {
  constructor() {
    this.video = el('video', { muted: true, playsInline: true, autoplay: true });
    this.video.setAttribute('playsinline', ''); this.video.setAttribute('muted', '');
    this.canvas = el('canvas');
    this.root = el('div', { className: 'camera-view', 'aria-hidden': 'true' }, this.video, this.canvas);
    document.body.append(this.root); this.show('off');
    this.video.addEventListener('loadedmetadata', () => this.fit());
    addEventListener('resize', () => this.fit());
  }
  attach(stream) { this.video.srcObject = stream; this.wake(); }
  wake() { if (this.video.srcObject) this.video.play().catch(() => {}); }
  show(mode) { this.mode = mode; this.root.dataset.mode = mode; this.fit(); }
  // The picture ends where the instructions start, so they never cover the hand.
  above(band) {
    this.watch?.disconnect();
    this.watch = new ResizeObserver(() => { this.root.style.setProperty('--band', `${band.isConnected ? band.offsetHeight : 0}px`); this.fit(); });
    this.watch.observe(band);
  }
  fit() {
    if (this.video.videoWidth) this.root.style.setProperty('--shape', `${this.video.videoWidth} / ${this.video.videoHeight}`);
    const { width, height } = this.root.getBoundingClientRect(), dots = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(width * dots)); this.canvas.height = Math.max(1, Math.round(height * dots));
  }
  draw(hands, target = null) {
    if (this.root.dataset.seen !== String(hands.length > 0)) this.root.dataset.seen = String(hands.length > 0);
    if (this.mode === 'off') return;
    const c = this.canvas.getContext('2d'), { width: w, height: h } = this.canvas, vw = this.video.videoWidth || 4, vh = this.video.videoHeight || 3;
    c.clearRect(0, 0, w, h);
    // Same crop as object-fit: cover, mirrored like the picture.
    const scale = Math.max(w / vw, h / vh), at = p => [w / 2 - (p.x - .5) * vw * scale, h / 2 + (p.y - .5) * vh * scale];
    const unit = Math.max(2, Math.min(w, h) / 110);
    for (const { points, side } of hands) {
      c.strokeStyle = '#fffffff0'; c.lineWidth = unit; c.lineCap = 'round'; c.beginPath();
      for (const [a, b] of BONES) { c.moveTo(...at(points[a])); c.lineTo(...at(points[b])); } c.stroke();
      const dot = (p, color, size) => { c.beginPath(); c.arc(...at(p), size, 0, Math.PI * 2); c.fillStyle = color; c.fill(); c.strokeStyle = '#10110f'; c.lineWidth = unit * .7; c.stroke(); };
      dot(points[4], '#fff', unit * 2.6);
      for (const [id, finger] of TIPS) {
        const aimed = target && target.finger === finger && (!target.side || target.side === side);
        dot(points[id], FINGER_COLOR[finger], unit * (aimed ? 4.4 : target ? 1.7 : 2.6));
      }
    }
  }
  stop() { this.video.srcObject = null; this.show('off'); }
}
