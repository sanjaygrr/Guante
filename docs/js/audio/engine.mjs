let context;
export function audioContext() {
  context ||= new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  return context;
}

export function click(at, strong = false) {
  const ctx = audioContext();
  const osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.frequency.value = strong ? 1100 : 760;
  gain.gain.setValueAtTime(.16, at);
  gain.gain.exponentialRampToValueAtTime(.0001, at + .045);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at); osc.stop(at + .05);
  return osc;
}

// A short, soft note for a hit: one pitch per finger, all from the same scale.
export function tone(lane) {
  const ctx = audioContext(), osc = ctx.createOscillator(), gain = ctx.createGain(), at = ctx.currentTime;
  osc.type = 'triangle'; osc.frequency.value = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51][lane] || 523.25;
  gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(.13, at + .008); gain.gain.exponentialRampToValueAtTime(.0001, at + .22);
  osc.connect(gain).connect(ctx.destination); osc.start(at); osc.stop(at + .24);
}

export class AudioTransport {
  constructor(buffer) {
    this.buffer = buffer; this.duration = buffer.duration; this.position = 0; this.playing = false;
    this.ctx = audioContext(); this.kind = 'audio';
    this.gain = this.ctx.createGain(); this.gain.gain.value = .75; this.gain.connect(this.ctx.destination);
    this.analyser = this.ctx.createAnalyser(); this.analyser.fftSize = 1024; this.analyser.smoothingTimeConstant = .55;
    this.bins = new Uint8Array(this.analyser.frequencyBinCount); this.gain.connect(this.analyser);
  }
  get time() {
    return Math.min(this.duration, this.playing ? this.position + this.ctx.currentTime - this.started : this.position);
  }
  levels() { this.analyser.getByteFrequencyData(this.bins); return this.bins; }
  async play() {
    await this.ctx.resume();
    if (this.playing) return;
    this.node = this.ctx.createBufferSource(); this.node.buffer = this.buffer;
    this.node.connect(this.gain); this.started = this.ctx.currentTime;
    this.node.start(0, Math.min(this.position, this.duration)); this.playing = true;
  }
  pause() {
    this.position = this.time; this.playing = false;
    try { this.node?.stop(); } catch { /* An ended source is already stopped. */ }
    this.node?.disconnect(); this.node = null;
  }
  seek(time) {
    const active = this.playing; this.pause(); this.position = Math.max(0, Math.min(time, this.duration));
    if (active) return this.play();
  }
  volume(value) { this.gain.gain.setTargetAtTime(value, this.ctx.currentTime, .025); }
  destroy() { this.pause(); this.gain.disconnect(); }
}

export async function localAudio(file, onProgress) {
  if (file.size > 100 * 1024 * 1024) throw new Error('FILE_SIZE');
  const ctx = audioContext();
  let buffer;
  try { buffer = await ctx.decodeAudioData(await file.arrayBuffer()); }
  catch { throw new Error('AUDIO_FORMAT'); }
  if (buffer.duration > 720) throw new Error('SONG_LENGTH');
  // Downsample to 22.05 kHz with the browser's resampler before transferring.
  const offline = new OfflineAudioContext(1, Math.ceil(buffer.duration * 22050), 22050);
  const src = offline.createBufferSource(); src.buffer = buffer; src.connect(offline.destination); src.start();
  const mono = await offline.startRendering();
  const samples = mono.getChannelData(0).slice();
  const onsets = await new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./analysis-worker.mjs', import.meta.url), { type: 'module' });
    const timeout = setTimeout(() => { worker.terminate(); reject(new Error('ANALYSIS_TIMEOUT')); }, 120000);
    const stop = () => { clearTimeout(timeout); worker.terminate(); };
    worker.onmessage = ({ data }) => {
      if (data.progress !== undefined) onProgress(data.progress);
      if (data.onsets) { stop(); resolve(data.onsets); }
      if (data.error) { stop(); reject(new Error(data.error)); }
    };
    worker.onerror = () => { stop(); reject(new Error('ANALYSIS_FAILED')); };
    worker.postMessage({ samples, sampleRate: 22050 }, [samples.buffer]);
  });
  return { buffer, onsets };
}
