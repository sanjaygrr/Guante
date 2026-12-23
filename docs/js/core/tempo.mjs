export const median = values => {
  const a = [...values].sort((a, b) => a - b);
  const n = a.length;
  return n ? (a[(n - 1) >> 1] + a[n >> 1]) / 2 : 0;
};

// Times are seconds on the song clock, never wall-clock timestamps.
export function estimateTempo(taps) {
  if (taps.length < 8 || taps.some(t => !Number.isFinite(t))) return null;
  const ts = taps.slice(-64);
  const gaps = ts.slice(1).map((t, i) => t - ts[i]);
  if (gaps.some(d => d <= 0)) return null;
  const rough = median(gaps);
  if (gaps.filter(d => Math.abs(d - rough) < rough * .3).length < 5) return null;
  // Number the beats, so a missed tap leaves a hole instead of bending the tempo.
  const beats = [0];
  for (const gap of gaps) beats.push(beats.at(-1) + Math.max(1, Math.round(gap / rough)));
  // Least squares over every tap. A median gap can be several BPM off, which
  // pulls the notes away from the song within seconds.
  const n = ts.length, mb = beats.reduce((s, x) => s + x, 0) / n, mt = ts.reduce((s, x) => s + x, 0) / n;
  const spread = beats.reduce((s, x) => s + (x - mb) ** 2, 0);
  let period = beats.reduce((s, x, i) => s + (x - mb) * (ts[i] - mt), 0) / spread;
  const rms = Math.sqrt(beats.reduce((s, x, i) => s + (ts[i] - mt - (x - mb) * period) ** 2, 0) / (n - 2));
  // Most recordings sit on a whole BPM: use it when the taps cannot rule it out.
  const error = rms / Math.sqrt(spread), whole = 60 / Math.round(60 / period);
  if (Math.abs(whole - period) <= 2 * error + 1e-4) period = whole;
  const bpm = 60 / period;
  if (bpm < 40 || bpm > 240) return null;
  const phase = median(ts.map((t, i) => t - beats[i] * period));
  const jitter = median(ts.map((t, i) => Math.abs(t - phase - beats[i] * period)));
  if (jitter > period * .18) return null;
  return { bpm, period, phase, jitter, confidence: Math.max(0, 1 - jitter / (period * .18)) };
}

export function latencyOffset(taps, cues) {
  const errors = taps.map(t => {
    const cue = cues.reduce((best, c) => Math.abs(c - t) < Math.abs(best - t) ? c : best, cues[0]);
    return t - cue;
  }).filter(e => Number.isFinite(e) && Math.abs(e) < .35);
  return errors.length >= 4 ? Math.round(median(errors) * 1000) : null;
}
