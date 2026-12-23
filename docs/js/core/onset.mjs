import { median } from './tempo.mjs';

// In-place radix-2 FFT. Positive spectral differences, not amplitude peaks.
export function spectrum(samples, offset, size = 1024) {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let i = 0; i < size; i++) re[i] = (samples[offset + i] || 0) * (.5 - .5 * Math.cos(2 * Math.PI * i / (size - 1)));
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let len = 2; len <= size; len <<= 1) {
    const angle = -2 * Math.PI / len;
    const wr = Math.cos(angle), wi = Math.sin(angle);
    for (let i = 0; i < size; i += len) {
      let xr = 1, xi = 0;
      for (let j = 0; j < len / 2; j++) {
        const a = i + j, b = a + len / 2;
        const tr = re[b] * xr - im[b] * xi, ti = re[b] * xi + im[b] * xr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        [xr, xi] = [xr * wr - xi * wi, xr * wi + xi * wr];
      }
    }
  }
  return Float64Array.from(re.subarray(0, size / 2), (x, i) => Math.log1p(Math.hypot(x, im[i])));
}

export class OnsetStream {
  constructor(sampleRate) { this.sampleRate = sampleRate; this.size = 1024; this.hop = 256; this.rest = new Float32Array(); this.offset = 0; this.prev = new Float64Array(512); this.frames = []; this.last = -Infinity; }
  frame(samples, offset) {
    const spec = spectrum(samples, offset, this.size);
    const bands = [0, 0, 0, 0];
    const counts = [0, 0, 0, 0];
    for (let bin = 1; bin < spec.length; bin++) {
      const hz = bin * this.sampleRate / this.size;
      const band = hz < 180 ? 0 : hz < 650 ? 1 : hz < 2200 ? 2 : 3;
      bands[band] += Math.max(0, spec[bin] - this.prev[bin]);
      counts[band]++;
    }
    // Average in each band prevents the wide treble band winning by bin count.
    for (let b = 0; b < 4; b++) bands[b] /= counts[b] || 1;
    this.frames.push({ time: (this.offset + offset + this.size / 2) / this.sampleRate, bands, flux: bands.reduce((s, x) => s + x, 0) });
    this.prev = spec;
  }
  take(final = false) {
    const out = [];
    // Keep 24 frames on either side: this is the exact neighbourhood used below,
    // while making the live analyser's memory independent of song length.
    while (this.frames.length >= (final ? 27 : 49)) {
      const i = 24, f = this.frames[i];
      const neighborhood = this.frames.slice(0, Math.min(this.frames.length, 49)).map(x => x.flux);
    const baseline = median(neighborhood);
    const mad = median(neighborhood.map(x => Math.abs(x - baseline)));
    const threshold = baseline + Math.max(.018, mad * 2.5);
      if (f.flux > threshold && f.flux >= this.frames[i - 1].flux && f.flux > this.frames[i + 1].flux && f.time - this.last >= .085) {
        out.push({ time: f.time, lane: f.bands.indexOf(Math.max(...f.bands)), strength: f.flux }); this.last = f.time;
      }
      this.frames.shift();
    }
    return out;
  }
  push(samples) {
    const joined = new Float32Array(this.rest.length + samples.length); joined.set(this.rest); joined.set(samples, this.rest.length);
    const out = [];
    let at = 0;
    while (at + this.size <= joined.length) { this.frame(joined, at); at += this.hop; out.push(...this.take()); }
    this.offset += at; this.rest = joined.slice(at);
    return out;
  }
  finish() { return this.take(true); }
}

export function detectOnsets(samples, sampleRate, progress = () => {}) {
  const stream = new OnsetStream(sampleRate), chunk = 16384, onsets = [];
  for (let at = 0; at < samples.length; at += chunk) { onsets.push(...stream.push(samples.subarray(at, at + chunk))); progress(Math.min(1, at / samples.length)); }
  onsets.push(...stream.finish()); progress(1); return onsets;
}
