import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateBeat } from '../docs/js/core/beat.mjs';
import { SongMap, thinOnsets } from '../docs/js/core/capture.mjs';
import { chartFromOnsets } from '../docs/js/core/chart.mjs';

const random = seed => () => ((seed = seed * 16807 % 2147483647) / 2147483647);
function drums(bpm, seconds, seed = 7) {
  const r = random(seed), beat = 60 / bpm, out = [];
  for (let i = 0; i * beat / 2 < seconds; i++) {
    if (r() < .08) continue;
    const on = i % 2 === 0;
    out.push({ time: .7 + i * beat / 2 + (r() - .5) * .016, lane: on ? (i % 4 ? 1 : 0) : 3, strength: on ? 1 : .35 });
    if (r() < .15) out.push({ time: .7 + (i + r()) * beat / 2, lane: 2, strength: .3 });
  }
  return out.sort((a, b) => a.time - b.time);
}

test('beat: finds tempo and phase in drums with off-beats, gaps and noise', () => {
  for (const bpm of [84, 97.3, 120, 128, 174]) for (const seconds of [12, 40, 180]) {
    const beat = estimateBeat(drums(bpm, seconds));
    const ratio = [1, .5, 2].find(k => Math.abs(beat.bpm / bpm - k) < .01);
    assert.ok(ratio, `${bpm} in ${seconds}s gave ${beat.bpm}`);
    assert.ok(beat.confidence >= .2, `${bpm} confidence ${beat.confidence}`);
    for (let t = .7; t < seconds; t += 60 / bpm / Math.min(1, ratio)) {
      const n = Math.round((t - beat.phase) / beat.period);
      assert.ok(Math.abs(t - beat.phase - n * beat.period) < .04, `${bpm} drifts at ${t}`);
    }
  }
});

test('beat: random hits are not a rhythm', () => {
  let passed = 0;
  for (let seed = 1; seed <= 60; seed++) { const r = random(seed * 991); if (estimateBeat(Array.from({ length: 120 }, () => ({ time: r() * 40, lane: Math.floor(r() * 4), strength: r() })).sort((a, b) => a.time - b.time))?.confidence >= .2) passed++; }
  assert.ok(passed <= 3, `${passed} of 60`);
});

test('song map: clock noise averages out, and a jump opens a new segment', () => {
  const map = new SongMap(), r = random(3), block = .05;
  for (let i = 0; i < 200; i++) map.add(5 + i * block + (r() - .5) * .04, block);
  assert.equal(map.segments.length, 1);
  assert.ok(Math.abs(map.time(0, 2) - 7) < .006);
  map.close(); map.add(60, block); assert.equal(map.segments.length, 2);
  for (let i = 1; i < 40; i++) map.add(60 + i * block + (i > 10 ? 9 : 0), block);
  assert.equal(map.segments.length, 3);
  assert.deepEqual(map.onsets([{ segment: 0, time: 1, lane: 2, strength: 4 }]).map(o => [Math.round(o.time), o.lane]), [[6, 2]]);
});

test('auto charts keep the accents and respect spacing', () => {
  const onsets = [{ time: 2, lane: 1, strength: 1 }, { time: 2.2, lane: 0, strength: 9 }, { time: 4, lane: 3, strength: 2 }];
  assert.deepEqual(chartFromOnsets(onsets, 'calm', 60, 4, { strongest: true }).map(n => n.time)[0], 2.2);
  assert.deepEqual(chartFromOnsets(onsets, 'calm', 60, 4).map(n => n.time)[0], 2);
  const same = Array.from({ length: 40 }, (_, i) => ({ time: 2 + i, lane: 2, strength: 1 }));
  const lanes = chartFromOnsets(same, 'calm', 60, 4, { strongest: true }).map(n => n.lane);
  assert.ok(lanes.every((l, i) => l !== lanes[i - 1]));
  assert.ok([0, 1, 2, 3].every(l => lanes.filter(x => x === l).length >= 6));
  assert.deepEqual(thinOnsets([{ time: 1, strength: 1 }, { time: 1.1, strength: 3 }, { time: 1.3, strength: 1 }]).map(o => o.time), [1.1, 1.3]);
});
