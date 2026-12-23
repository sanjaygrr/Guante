import { Pinch, pinchDistances, measureReach } from '../core/pinch.mjs';
import { assignHands, fingerMask, laneForFinger, logicalSide, requiredHands } from '../core/setup.mjs';
import { median } from '../core/tempo.mjs';

// Lazy import: this entire module is requested only after choosing Hand.
const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

function labelOf(result, index) {
  const handed = result.handednesses?.[index] || result.handedness?.[index];
  const category = Array.isArray(handed) ? handed[0] : handed;
  return category?.categoryName || category?.displayName || '';
}

export class HandInput {
  constructor({ onInput, onFrame, onStatus, setup }) {
    this.onInput = onInput; this.onFrame = onFrame; this.onStatus = onStatus;
    this.channels = setup.channels.slice();
    this.reach = setup.reach;
    this.measured = null;
    this.numHands = requiredHands(this.channels);
    this.pinches = { left: new Pinch(setup.reach, setup.reach + .15), right: new Pinch(setup.reach, setup.reach + .15) };
    this.samples = []; this.latencies = []; this.active = false; this.lastSeen = 0;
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
      const options = { baseOptions: { modelAssetPath: MODEL, delegate: 'GPU' }, runningMode: 'VIDEO', numHands: this.numHands, minHandDetectionConfidence: .55, minTrackingConfidence: .55 };
      try { this.landmarker = await HandLandmarker.createFromOptions(vision, options); }
      catch { options.baseOptions.delegate = 'CPU'; this.landmarker = await HandLandmarker.createFromOptions(vision, options); }
      this.video = document.createElement('video');
      this.video.muted = true; this.video.playsInline = true; this.video.srcObject = this.stream;
      await this.video.play();
      this.active = true; this.lastSeen = performance.now(); this.schedule();
    } catch (e) { this.stop(); throw new Error('HAND_LOAD'); }
  }
  async configure(setup, { reachChanged = false } = {}) {
    this.channels = setup.channels.slice();
    this.reach = setup.reach;
    if (reachChanged) this.measured = null;
    this.applyThresholds();
    for (const side of ['left', 'right']) this.pinches[side].active = -1;
    const count = requiredHands(this.channels);
    if (count === this.numHands) return;
    this.numHands = count;
    await this.landmarker?.setOptions({ numHands: count });
  }
  applyThresholds() {
    for (const side of ['left', 'right']) {
      this.pinches[side].limits = [0, 1, 2, 3].map(finger => this.measured?.[side][finger] || { on: this.reach, off: this.reach + .15 });
    }
  }
  schedule() {
    if (!this.active) return;
    if (this.video.requestVideoFrameCallback) this.frameId = this.video.requestVideoFrameCallback((now, meta) => this.frame(now, meta));
    else this.frameId = requestAnimationFrame(now => this.frame(now, {}));
  }
  scale(points) {
    const aspect = this.video.videoWidth / this.video.videoHeight || 1;
    return pinchDistances(points.map(p => ({ x: p.x * aspect, y: p.y, z: (p.z || 0) * aspect })));
  }
  emit(side, ratios, stamp) {
    const logical = this.numHands < 2 ? logicalSide(this.channels, side) : side;
    const mask = fingerMask(this.channels, logical);
    for (const event of this.pinches[logical].update(ratios, mask)) {
      const lane = laneForFinger(this.channels, logical, event.lane);
      if (lane >= 0) this.onInput(lane, event.down, stamp);
    }
  }
  release(side) {
    for (const event of this.pinches[side].update(null)) {
      const lane = laneForFinger(this.channels, side, event.lane);
      if (lane >= 0) this.onInput(lane, event.down, performance.now());
    }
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
    const landmarks = result.landmarks || [];
    const detected = [];
    for (let i = 0; i < landmarks.length; i++) {
      const points = landmarks[i];
      if (!points || points.length !== 21) continue;
      detected.push({ points, label: labelOf(result, i), x: points[0].x });
    }
    const sides = assignHands(detected);
    detected.forEach((hand, i) => { hand.side = sides[i]; });
    const shown = [];
    if (this.numHands < 2) {
      const hand = detected[0] || null;
      const logical = logicalSide(this.channels, hand?.side || 'right');
      const ratios = hand ? this.scale(hand.points) : null;
      if (ratios && this.calibrating) this.samples.push({ t: (after - this.calStart) / 1000, stamp: after, side: logical, ratios });
      this.emit(hand?.side || logical, ratios, after);
      if (hand) shown.push({ points: hand.points, side: logical });
    } else {
      const bySide = { left: null, right: null };
      for (const hand of detected) if (!bySide[hand.side]) bySide[hand.side] = hand;
      for (const side of ['left', 'right']) {
        const hand = bySide[side];
        const ratios = hand ? this.scale(hand.points) : null;
        if (ratios && this.calibrating) this.samples.push({ t: (after - this.calStart) / 1000, stamp: after, side, ratios });
        this.emit(side, ratios, after);
        if (hand) shown.push({ points: hand.points, side });
      }
    }
    if (shown.length) {
      this.lastSeen = after;
      if (this.lost) this.onStatus('HAND_FOUND');
      this.lost = false;
    } else if (after - this.lastSeen > 900 && !this.lost) { this.lost = true; this.onStatus('HAND_LOST'); }
    this.onFrame(shown);
    this.schedule();
  }
  calibrate() { this.samples = []; this.calibrating = true; this.calStart = performance.now(); }
  cancelCalibration() { this.calibrating = false; this.samples = []; }
  finishCalibration() {
    this.calibrating = false;
    const taps = [], measured = {};
    for (const side of ['left', 'right']) {
      const rows = this.samples.filter(sample => sample.side === side), mask = fingerMask(this.channels, side);
      measured[side] = measureReach(rows, mask);
    }
    if ([...measured.left, ...measured.right].some(Boolean)) this.measured = measured;
    this.applyThresholds();
    // Count the taps again with the new limits: a pinch that never fully closes still counts.
    for (const side of ['left', 'right']) {
      const replay = new Pinch(), mask = fingerMask(this.channels, side);
      replay.limits = this.pinches[side].limits;
      for (const { stamp, ratios } of this.samples.filter(sample => sample.side === side)) {
        if (replay.update(ratios, mask).some(event => event.down)) taps.push(stamp / 1000);
      }
    }
    this.samples = [];
    return { pipeline: Math.round(median(this.latencies)), measured: this.measuredCapture, taps };
  }
  stop() {
    this.active = false;
    this.stream?.getTracks().forEach(track => track.stop());
    if (this.video?.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.frameId);
    else cancelAnimationFrame(this.frameId);
    this.landmarker?.close(); this.landmarker = null;
    if (this.video) this.video.srcObject = null;
    this.release('left'); this.release('right');
    this.onFrame([]);
  }
}
