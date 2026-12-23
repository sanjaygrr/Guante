import { median } from './tempo.mjs';

export function captureLatency(samples, sampleRate, startTime, clickTimes) {
  if (!samples?.length || !Number.isFinite(sampleRate) || !Number.isFinite(startTime)) return null;
  let peak = 0; for (const x of samples) peak = Math.max(peak, Math.abs(x));
  if (!peak) return null;
  const events = []; let open = false;
  for (let i=0;i<samples.length;i++) {
    if (Math.abs(samples[i]) > peak*.28 && !open) { events.push(startTime+i/sampleRate); open=true; }
    if (Math.abs(samples[i]) < peak*.08) open=false;
  }
  const delays = clickTimes.map(t => {
    const candidates = events.filter(e => e >= t && e-t < .5);
    return candidates.length ? candidates[0]-t : null;
  }).filter(x => x !== null);
  // Two clicks must agree, or it was some other sound.
  const middle = median(delays);
  return delays.filter(d => Math.abs(d - middle) < .02).length >= 2 ? middle : null;
}

// Places captured audio on the song clock. Each uninterrupted stretch is a
// segment: its audio is continuous, so only one offset is needed, and the median
// of many clock readings is steadier than any single one.
export class SongMap {
  constructor() { this.segments = []; this.open = false; }
  // Returns true when this block starts a new segment.
  add(songTime, seconds) {
    let s = this.segments.at(-1), fresh = !this.open;
    if (!fresh) {
      s.away = Math.abs(songTime - s.length - this.offset(s)) > .12 ? s.away + seconds : 0;
      fresh = s.away > .3;
    }
    if (fresh) { s = { readings: [], length: 0, away: 0 }; this.segments.push(s); this.open = true; }
    s.readings.push(songTime - s.length); s.length += seconds; s.middle = null;
    return fresh;
  }
  close() { this.open = false; }
  offset(s) { return s.middle ??= median(s.readings.slice(-400)); }
  time(index, seconds) { return this.offset(this.segments[index]) + seconds; }
  // Later listens win where the song was heard twice.
  onsets(list) {
    const out = [];
    for (let i = 0; i < this.segments.length; i++) {
      const from = this.time(i, 0), to = this.time(i, this.segments[i].length);
      const mine = list.filter(o => o.segment === i).map(({ time, lane, strength }) => ({ time: this.time(i, time), lane, strength })).filter(o => o.time >= 0);
      const kept = out.filter(o => o.time < from || o.time > to);
      out.splice(0, out.length, ...kept, ...mine);
    }
    return out.sort((a, b) => a.time - b.time);
  }
  get heard() { return this.segments.reduce((s, x) => s + x.length, 0); }
}

// Hits closer than `gap` are one hit: keep the stronger.
export function thinOnsets(onsets, gap = .14) {
  const out = [];
  for (const onset of onsets) {
    const last = out.at(-1);
    if (last && onset.time - last.time < gap) { if (onset.strength > last.strength) out[out.length - 1] = onset; } else out.push(onset);
  }
  return out;
}
