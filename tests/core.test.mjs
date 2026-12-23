import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart, chartFromOnsets, DIFFICULTIES } from '../docs/js/core/chart.mjs';
import { MediaClock } from '../docs/js/core/clock.mjs';
import { videoId, encodeChart, decodeChart, validateChart, packNotes, unpackNotes } from '../docs/js/core/codec.mjs';
import { detectOnsets } from '../docs/js/core/onset.mjs';
import { Pinch, pinchDistances } from '../docs/js/core/pinch.mjs';
import { Score } from '../docs/js/core/scoring.mjs';
import { estimateTempo, latencyOffset } from '../docs/js/core/tempo.mjs';
import { captureLatency } from '../docs/js/core/capture.mjs';
import { OnsetStream } from '../docs/js/core/onset.mjs';

const ID = 'aqz-KE-bpKQ';
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test('tempo: recovers bpm and phase from human-like taps', () => {
  const jitter = [12, -9, 15, -14, 6, -11, 8, -4];
  const g = estimateTempo(jitter.map((j, i) => 10.2 + i * 60 / 128 + j / 1000));
  near(g.bpm, 128, 1);
  const beat = 60 / 128, off = ((g.phase - 10.2) % beat + beat) % beat;
  near(Math.min(off, beat - off), 0, .02);
});
test('tempo: half a minute of tapping keeps a three-minute song in sync', () => {
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5;
  for (const bpm of [92, 128, 137.4]) {
    const g = estimateTempo(Array.from({ length: 64 }, (_, i) => 5 + i * 60 / bpm + rnd() * .06));
    near(180 * Math.abs(g.bpm - bpm) / bpm, 0, .08);
  }
});
test('tempo: survives one missed beat, rejects too few or erratic taps', () => {
  near(estimateTempo([0, .5, 1, 1.5, 2.5, 3, 3.5, 4, 4.5]).bpm, 120, .5);
  assert.equal(estimateTempo([0, .5, 1]), null);
  assert.equal(estimateTempo([0, .3, 1.4, 1.6, 2.9, 3, 4.4, 4.6]), null);
});
test('latency: median offset, needs four taps', () => {
  assert.equal(latencyOffset([1.04, 2.05, 3.06, 4.05, 9], [1, 2, 3, 4]), 50);
  assert.equal(latencyOffset([1, 2], [1, 2]), null);
});
test('chart: on the grid, in order, one finger at a time', () => {
  for (const difficulty of Object.keys(DIFFICULTIES)) {
    const notes = generateChart({ bpm: 97, phase: .31, duration: 90, start: 4, difficulty });
    assert.ok(notes.length > 20);
    let end = -1;
    for (const n of notes) {
      assert.ok(n.time >= 4 && n.time + n.duration <= 90 && n.time >= end);
      const half = 30 / 97, off = (((n.time - .31) % half) + half) % half;
      near(Math.min(off, half - off), 0, 1e-6);
      end = n.time + n.duration;
    }
    assert.equal(new Set(notes.map(n => n.lane)).size, 4);
  }
});
test('chart: harder means more notes', () => {
  const count = d => generateChart({ difficulty: d }).length;
  assert.ok(count('drift') < count('pulse') && count('pulse') < count('surge'));
});
test('onsets: finds synthetic hits and assigns the right frequency band', () => {
  const sr = 22050, x = new Float32Array(sr * 8), freqs = [90, 400, 1300, 5000];
  const times = Array.from({ length: 12 }, (_, i) => 1 + i * .5);
  times.forEach((t, k) => { for (let i = 0; i < sr * .3; i++) x[Math.floor(t * sr) + i] += .6 * Math.exp(-i / sr * 30) * Math.sin(2 * Math.PI * freqs[k % 4] * i / sr); });
  const found = detectOnsets(x, sr);
  times.forEach(t => assert.ok(found.some(o => Math.abs(o.time - t) < .03), `missed ${t}`));
  assert.ok(found.length <= times.length + 2);
  assert.ok(chartFromOnsets(found, 'pulse', 8).length >= 9);
});
test('onsets: silence stays silent', () => assert.equal(detectOnsets(new Float32Array(22050 * 3), 22050).length, 0));
test('onsets: streaming chunks agree with one-shot analysis', () => {
  const sr=22050, samples=new Float32Array(sr*4);
  for(let t=1;t<3.5;t+=.5) samples[Math.round(t*sr)]=1;
  const expected=detectOnsets(samples,sr), stream=new OnsetStream(sr), got=[];
  for(let at=0;at<samples.length;) { const n=137+(at%997); got.push(...stream.push(samples.subarray(at,at+n))); at+=n; }
  got.push(...stream.finish()); assert.deepEqual(got,expected);
});
test('capture latency: finds the median of captured click arrivals', () => {
  const sr=1000, x=new Float32Array(2000), clicks=[10.2,10.5,10.8];
  [260,565,870].forEach(i=>x[i]=.8); near(captureLatency(x,sr,10,clicks),.065,.003);
  assert.equal(captureLatency(x.subarray(0,10),sr,10,clicks),null);
});
test('score: windows, combo, multiplier', () => {
  const s = new Score(Array.from({ length: 12 }, (_, i) => ({ time: i + 1, lane: 0, duration: 0 })));
  assert.equal(s.hit(0, 1.03).kind, 'perfect');
  assert.equal(s.hit(0, 2.1).kind, 'good');
  assert.equal(s.hit(1, 3), null);
  assert.equal(s.update(3.2)[0].kind, 'miss');
  assert.equal(s.combo, 0);
  for (let i = 4; i <= 12; i++) s.hit(0, i);
  assert.equal(s.multiplier, 1);
  const r = s.summary();
  assert.equal(r.total, 12); near(r.accuracy, 1100 / 12, 1e-9);
});
test('score: a hold needs to be held', () => {
  const chart = [{ time: 1, lane: 2, duration: 1 }];
  const early = new Score(chart); early.hit(2, 1); assert.equal(early.release(2, 1.4).kind, 'miss');
  const full = new Score(chart); full.hit(2, 1); assert.equal(full.update(2.01)[0].kind, 'perfect');
});
test('pinch: hysteresis, nearest finger, no retrigger', () => {
  const p = new Pinch(.28, .43);
  assert.deepEqual(p.update([.2, .25, .9, .9]), [{ lane: 0, down: true }]);
  assert.deepEqual(p.update([.35, .2, .9, .9]), []);
  assert.deepEqual(p.update([.5, .2, .9, .9]), [{ lane: 0, down: false }, { lane: 1, down: true }]);
  assert.deepEqual(p.update(null), [{ lane: 1, down: false }]);
});
test('pinch: distance does not depend on how far the hand is', () => {
  const hand = Array.from({ length: 21 }, (_, i) => ({ x: Math.sin(i * 2.1) * .2 + .5, y: Math.cos(i * 1.3) * .2 + .5, z: 0 }));
  const a = pinchDistances(hand), b = pinchDistances(hand.map(p => ({ x: p.x * .4, y: p.y * .4, z: 0 })));
  a.forEach((v, i) => near(v, b[i], 1e-9));
  assert.equal(pinchDistances(null), null);
});
test('codec: links, round trip, hostile input', () => {
  for (const u of [ID, `https://youtu.be/${ID}?t=3`, `https://www.youtube.com/watch?v=${ID}&list=x`, `https://youtube.com/shorts/${ID}`]) assert.equal(videoId(u), ID);
  for (const u of ['https://evil.com/watch?v=' + ID, 'javascript:alert(1)', 'hello']) assert.equal(videoId(u), null);
  const notes = [{ time: 1.234, lane: 3, duration: .5 }, { time: 2, lane: 0, duration: 0 }];
  const chart = { v: 1, id: ID, mode: 'record', duration: 60, notes: packNotes(notes) };
  assert.deepEqual(unpackNotes(decodeChart(encodeChart(chart)).notes), notes);
  assert.throws(() => decodeChart('#chart=%%%'));
  assert.throws(() => validateChart({ ...chart, notes: [[1000, 9, 0]] }));
  assert.throws(() => validateChart({ ...chart, id: '<script>' }));
  assert.doesNotThrow(() => validateChart({ ...chart, auto:true, heard:30 }));
  assert.throws(() => validateChart({ ...chart, auto:'yes' }));
});
test('clock: interpolates, smooths drift, reports seeks, never runs away', () => {
  const c = new MediaClock(); c.sample(10, 0, true);
  near(c.read(100), 10.1, 1e-9);
  assert.equal(c.sample(10.16, 150, true).seek, false);
  near(c.read(150), 10.1525, 1e-6);
  assert.equal(c.sample(40, 300, true).seek, true);
  near(c.read(99999), 40.5, 1e-9);
});
