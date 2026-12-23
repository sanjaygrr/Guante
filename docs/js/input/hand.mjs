import { Pinch, pinchDistances } from '../core/pinch.mjs';
import { median } from '../core/tempo.mjs';

// Lazy import: this entire module is requested only after choosing Hand.
const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export class HandInput {
  constructor({ onInput, onFrame, onStatus }) {
    this.onInput = onInput; this.onFrame = onFrame; this.onStatus = onStatus;
    this.pinch = new Pinch(); this.samples = []; this.latencies = []; this.active = false; this.lastSeen = 0;
  }
  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('CAMERA_UNAVAILABLE');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } } });
    } catch (e) {
      throw new Error(e.name === 'NotAllowedError' ? 'CAMERA_DENIED' : e.name === 'NotFoundError' ? 'CAMERA_MISSING' : 'CAMERA_BUSY');
    }
    try {
      const { HandLandmarker, FilesetResolver } = await import(`${CDN}/vision_bundle.mjs`);
      const vision = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
      const options = { baseOptions: { modelAssetPath: MODEL, delegate: 'GPU' }, runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: .55, minTrackingConfidence: .55 };
      try { this.landmarker = await HandLandmarker.createFromOptions(vision, options); }
      catch { options.baseOptions.delegate = 'CPU'; this.landmarker = await HandLandmarker.createFromOptions(vision, options); }
      this.video = document.createElement('video');
      this.video.muted = true; this.video.playsInline = true; this.video.srcObject = this.stream;
      await this.video.play();
      this.active = true; this.lastSeen = performance.now(); this.schedule();
    } catch (e) { this.stop(); throw new Error('HAND_LOAD'); }
  }
  schedule() {
    if (!this.active) return;
    if (this.video.requestVideoFrameCallback) this.frameId = this.video.requestVideoFrameCallback((now, meta) => this.frame(now, meta));
    else this.frameId = requestAnimationFrame(now => this.frame(now, {}));
  }
  frame(now, metadata) {
    if (!this.active) return;
    if (this.video.readyState < 2 || now - (this.lastInference || 0) < 38 || this.video.currentTime === this.lastVideoTime) { this.schedule(); return; }
    this.lastVideoTime = this.video.currentTime; this.lastInference = now;
    const before = performance.now();
    let result;
    try { result = this.landmarker.detectForVideo(this.video, before); }
    catch { this.onStatus('HAND_LOAD'); this.stop(); return; }
    const after = performance.now();
    // captureTime is optional. Without it, camera age is explicitly an estimate.
    const age = Number.isFinite(metadata.captureTime) ? after - metadata.captureTime : after - before + 1000 / 60;
    this.latencies.push(age); if (this.latencies.length > 120) this.latencies.shift();
    this.measuredCapture = Number.isFinite(metadata.captureTime);
    const points = result.landmarks?.[0] || null;
    // Landmarks are normalised per axis; undo the frame's aspect ratio before measuring.
    const aspect = this.video.videoWidth / this.video.videoHeight || 1;
    const ratios = pinchDistances(points?.map(p => ({ x: p.x * aspect, y: p.y, z: p.z * aspect })));
    if (ratios && this.calibrating) this.samples.push(Math.min(...ratios));
    if (points) {
      this.lastSeen = after;
      if (this.lost) this.onStatus('HAND_FOUND');
      this.lost = false;
    } else if (after - this.lastSeen > 900 && !this.lost) { this.lost = true; this.onStatus('HAND_LOST'); }
    for (const event of this.pinch.update(ratios)) this.onInput(event.lane, event.down, after);
    this.onFrame(points);
    this.schedule();
  }
  calibrate() { this.samples = []; this.calibrating = true; }
  finishCalibration() {
    this.calibrating = false;
    const closed = this.samples.filter(x => x < .35);
    if (closed.length >= 5) {
      this.pinch.on = Math.max(.18, Math.min(.32, median(closed) + .10));
      this.pinch.off = this.pinch.on + .15;
    }
    return { pipeline: Math.round(median(this.latencies)), measured: this.measuredCapture };
  }
  stop() {
    this.active = false;
    this.stream?.getTracks().forEach(track => track.stop());
    if (this.video?.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.frameId);
    else cancelAnimationFrame(this.frameId);
    this.landmarker?.close(); this.landmarker = null;
    if (this.video) this.video.srcObject = null;
    for (const e of this.pinch.update(null)) this.onInput(e.lane, e.down, performance.now());
    this.onFrame(null);
  }
}
