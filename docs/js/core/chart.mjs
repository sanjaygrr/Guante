export const DIFFICULTIES = {
  calm: { perfect: .12, good: .28, speed: 5.5, spacing: .9 },
  drift: { perfect: .065, good: .145, speed: 8, spacing: .40 },
  pulse: { perfect: .050, good: .115, speed: 10, spacing: .23 },
  surge: { perfect: .038, good: .090, speed: 13, spacing: .14 },
};

export function generateChart({ bpm = 120, phase = 0, duration = 72, start = 4, difficulty = 'pulse', seed = 17, lanes = 4 } = {}) {
  if (!DIFFICULTIES[difficulty] || !Number.isFinite(bpm) || bpm < 40 || bpm > 240) throw new Error('Invalid tempo or difficulty');
  if (!Number.isInteger(lanes) || lanes < 1 || lanes > 8) throw new Error('Invalid lane count');
  const beat = 60 / bpm;
  const step = difficulty === 'calm' ? 4 : difficulty === 'drift' ? 2 : difficulty === 'pulse' ? 1 : .5;
  const motif = [0, 1, 2, 1, 3, 2, 0, 3, 1, 0, 2, 3, 2, 1, 3, 0];
  // Four-lane drift, pulse and surge keep the original motif, note for note.
  const legacy = lanes === 4 && difficulty !== 'calm';
  let until = -1;
  const notes = [];
  let lastLane = -1;
  let run = 0;
  for (let tick = Math.ceil((start - phase) / (beat * step)); ; tick++) {
    const time = phase + tick * beat * step;
    if (time >= duration - 1) break;
    if (time < until || time < 0) continue;
    const bar = Math.floor(tick * step / 4);
    if (difficulty === 'surge' && tick % 16 === 15) continue;
    let lane = legacy
      ? motif[((tick + seed + Math.floor(bar / 4)) % motif.length + motif.length) % motif.length]
      : ((tick + seed) % lanes + lanes) % lanes;
    if (!legacy && lanes > 1 && lane === lastLane && run >= 2) lane = (lane + 1) % lanes;
    if (lane === lastLane) run++;
    else { lastLane = lane; run = 1; }
    let hold = tick > 0 && tick % (difficulty === 'drift' ? 7 : 13) === 0 ? beat * (difficulty === 'surge' ? 1 : 1.5) : 0;
    if (difficulty === 'calm') hold = 0;
    notes.push({ time, lane, duration: Math.min(hold, Math.max(0, duration - time - 1)) });
    // All generated patterns are monophonic, including holds, so one pinch plays them.
    until = time + (hold || 0) + Math.min(.12, beat * .15);
  }
  return notes;
}

export function chartFromOnsets(onsets, difficulty = 'pulse', end = Infinity, lanes = 4, { strongest = false } = {}) {
  if (!DIFFICULTIES[difficulty]) throw new Error('Invalid difficulty');
  if (!Number.isInteger(lanes) || lanes < 1 || lanes > 8) throw new Error('Invalid lane count');
  const spacing = DIFFICULTIES[difficulty].spacing;
  const usable = onsets.filter(o => o.time >= 1.5 && o.time < end - .25);
  const notes = [], kept = [];
  // In time order the first hit wins; by strength the accents of the song win.
  for (const onset of strongest ? [...usable].sort((a, b) => b.strength - a.strength || a.time - b.time) : usable) {
    const at = kept.findLastIndex(o => o.time <= onset.time);
    if (at >= 0 && onset.time - kept[at].time < spacing || kept[at + 1]?.time - onset.time < spacing) continue;
    kept.splice(at + 1, 0, onset);
  }
  // Four lanes keep the original band. Any other count is spread across the lanes in use.
  // By strength, a finger that just played passes the note to the one that has rested longest.
  const rested = [0, 1, 2, 3];
  for (const onset of kept) {
    let lane = lanes === 4 ? onset.lane : notes.length % lanes;
    if (strongest && lanes === 4) {
      if (rested.indexOf(lane) > 1) lane = rested[0];
      rested.push(...rested.splice(rested.indexOf(lane), 1));
    }
    notes.push({ time: onset.time, lane, duration: 0 });
  }
  return notes;
}
