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

export function detectOnsets(samples, sampleRate, progress = () => {}) {
  const size = 1024, hop = 256;
  const frames = [];
  let prev = new Float64Array(size / 2);
  for (let offset = 0; offset + size <= samples.length; offset += hop) {
    const spec = spectrum(samples, offset, size);
    const bands = [0, 0, 0, 0];
    const counts = [0, 0, 0, 0];
    for (let bin = 1; bin < spec.length; bin++) {
      const hz = bin * sampleRate / size;
      const band = hz < 180 ? 0 : hz < 650 ? 1 : hz < 2200 ? 2 : 3;
      bands[band] += Math.max(0, spec[bin] - prev[bin]);
      counts[band]++;
    }
    // Average in each band prevents the wide treble band winning by bin count.
    for (let b = 0; b < 4; b++) bands[b] /= counts[b] || 1;
    frames.push({ time: (offset + size / 2) / sampleRate, bands, flux: bands.reduce((s, x) => s + x, 0) });
    prev = spec;
    if (frames.length % 256 === 0) progress(offset / samples.length);
  }
  const onsets = [];
  let last = -Infinity;
  for (let i = 2; i < frames.length - 2; i++) {
    const f = frames[i];
    const neighborhood = frames.slice(Math.max(0, i - 24), Math.min(frames.length, i + 25)).map(f => f.flux);
    const baseline = median(neighborhood);
    const mad = median(neighborhood.map(x => Math.abs(x - baseline)));
    const threshold = baseline + Math.max(.018, mad * 2.5);
    if (f.flux > threshold && f.flux >= frames[i - 1].flux && f.flux > frames[i + 1].flux && f.time - last >= .085) {
      onsets.push({ time: f.time, lane: f.bands.indexOf(Math.max(...f.bands)), strength: f.flux });
      last = f.time;
    }
  }
  progress(1);
  return onsets;
}
