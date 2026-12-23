const wrap = (x, period) => ((x + period / 2) % period + period) % period - period / 2;

// Beats from onsets. Repetition (autocorrelation) chooses the period, a comb
// chooses the phase, and a straight line through the matched hits refines both.
export function estimateBeat(onsets, { minBpm = 70, maxBpm = 180 } = {}) {
  const hits = (onsets || []).filter(o => Number.isFinite(o.time)).map(o => ({
    time: o.time,
    // Low drums usually sit on the beat; hi-hats usually fill between beats.
    weight: Math.sqrt(Math.max(0, o.strength ?? 1)) * (o.lane === 0 ? 1.5 : 1),
  })).sort((a, b) => a.time - b.time);
  if (hits.length < 12 || hits.at(-1).time - hits[0].time < 6) return null;

  const step = .005, lags = new Float64Array(Math.round(4.2 / step));
  for (let i = 0; i < hits.length; i++) for (let j = i + 1; j < hits.length; j++) {
    const lag = Math.round((hits[j].time - hits[i].time) / step);
    if (lag >= lags.length) break;
    lags[lag] += hits[i].weight * hits[j].weight;
  }
  const kernel = Array.from({ length: 17 }, (_, i) => Math.exp(-(((i - 8) * step / .015) ** 2)));
  const smooth = lags.map((_, i) => kernel.reduce((s, k, j) => s + k * (lags[i + j - 8] || 0), 0));
  const level = smooth.reduce((s, x) => s + x, 0) / smooth.length;
  if (!(level > 0)) return null;
  const at = lag => smooth[Math.round(lag / step)] || 0;
  const scores = [];
  for (let bpm = minBpm; bpm <= maxBpm; bpm += .25) {
    const period = 60 / bpm;
    const score = Math.sqrt(at(period) * (at(2 * period) + at(3 * period) * .5 + at(4 * period)) / 2.5) / level * Math.exp(-.5 * (Math.log2(bpm / 120) / .9) ** 2);
    scores.push({ period, score });
  }
  // Related tempos (2:3, 1:2) can repeat almost as well. Fit the leading peaks
  // and keep the one whose beats the hits really land on.
  const peaks = scores.filter((s, i) => s.score > (scores[i - 1]?.score ?? 0) && s.score >= (scores[i + 1]?.score ?? 0)).sort((a, b) => b.score - a.score).slice(0, 5);
  let best = null;
  for (const peak of peaks) {
    const beat = fit(hits, peak.period, minBpm, maxBpm);
    const score = beat ? peak.score * (.1 + beat.confidence) : 0;
    if (beat && (!best || score > best.score)) best = { beat, score };
  }
  return best?.beat ?? null;
}

function fit(hits, period, minBpm, maxBpm) {
  let phase = 0, comb = -Infinity;
  const middle = hits[hits.length >> 1].time;
  const near = hits.filter(h => Math.abs(h.time - middle) < 8 * period);
  for (let shift = 0; shift < period; shift += .004) {
    const score = near.reduce((s, h) => s + h.weight * Math.exp(-((wrap(h.time - middle - shift, period) / .025) ** 2)), 0);
    if (score > comb) { comb = score; phase = middle + shift; }
  }
  // Grow the span while refitting, so a small tempo error never skips a beat.
  const span = Math.max(hits.at(-1).time - middle, middle - hits[0].time);
  let error = Infinity;
  for (let reach = 8 * period; ; reach *= 1.5) {
    let w = 0, sn = 0, st = 0; const matched = [];
    for (const h of hits) {
      if (Math.abs(h.time - middle) > reach) continue;
      const n = Math.round((h.time - phase) / period), off = h.time - phase - n * period;
      if (Math.abs(off) > Math.min(.05, period * .12)) continue;
      matched.push([n, h.time, h.weight]); w += h.weight; sn += n * h.weight; st += h.time * h.weight;
    }
    if (matched.length < 6) return null;
    const mn = sn / w, mt = st / w;
    const nn = matched.reduce((s, [n, , k]) => s + k * (n - mn) ** 2, 0);
    if (!nn) return null;
    period = matched.reduce((s, [n, t, k]) => s + k * (n - mn) * (t - mt), 0) / nn;
    phase = mt - mn * period;
    const rms = Math.sqrt(matched.reduce((s, [n, t, k]) => s + k * (t - phase - n * period) ** 2, 0) / w);
    error = rms / Math.sqrt(nn / w * matched.length);
    if (reach >= span) break;
  }
  const bpm = 60 / period;
  if (!(bpm > minBpm * .95 && bpm < maxBpm * 1.05)) return null;
  const whole = 60 / Math.round(bpm);
  if (Math.abs(whole - period) <= 2 * error + 1e-5) { phase += Math.round((middle - phase) / period) * (period - whole); period = whole; }
  phase -= Math.floor(phase / period) * period;

  // Weight that lands on the beat or halfway, against what chance would give.
  const total = hits.reduce((s, h) => s + h.weight, 0), tolerance = .03;
  const onGrid = hits.reduce((s, h) => s + (Math.abs(wrap(h.time - phase, period / 2)) < tolerance ? h.weight : 0), 0) / total;
  const chance = Math.min(.9, 4 * tolerance / period);
  const margin = 1.5 * Math.sqrt(chance * (1 - chance) / hits.length);
  const confidence = Math.max(0, Math.min(1, (onGrid - chance - margin) / (1 - chance)));
  return { bpm: 60 / period, period, phase, confidence };
}
