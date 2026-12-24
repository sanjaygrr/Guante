import test from 'node:test';
import assert from 'node:assert/strict';
import { Pinch, easeThreshold, fitThreshold } from '../docs/js/core/pinch.mjs';

// One finger that closes to `low` every `beat` seconds and opens back to `high`. 25 frames a second.
const play = ({ low, high, beats = 6, beat = .6 }) => Array.from({ length: Math.round(beats * beat * 25) }, (_, i) => {
  const phase = (i / 25 % beat) / beat;
  return [high - (high - low) * Math.sin(Math.PI * phase) ** 2, 1.1, 1.2, 1.3];
});
const downs = (pinch, rows) => rows.flatMap(row => pinch.update(row)).filter(event => event.down).length;
const fitted = () => { const pinch = new Pinch(); pinch.limits[0] = fitThreshold(1, .3); return pinch; };

test('touch: a finger that barely opens between notes counts every note', () => {
  assert.equal(downs(fitted(), [[1, 1.1, 1.2, 1.3], ...play({ low: .35, high: .64 })]), 6);
});

test('touch: a held note survives a trembling finger', () => {
  const pinch = fitted(), rows = Array.from({ length: 100 }, (_, i) => [.35 + Math.sin(i * 2.1) * .06, 1.1, 1.2, 1.3]);
  assert.deepEqual(rows.flatMap(row => pinch.update(row)), [{ lane: 0, down: true }]);
});

test('touch: a shallow try that was missed widens that finger only', () => {
  const pinch = fitted(), rows = play({ low: .62, high: 1 }), before = structuredClone(pinch.limits);
  assert.equal(downs(pinch, rows), 0);
  assert.equal(pinch.ease(0, rows.slice(0, 15)), true);
  assert.deepEqual(pinch.limits.slice(1), before.slice(1));
  assert.ok(pinch.limits[0].on < pinch.limits[0].off && pinch.limits[0].off < 1);
  assert.equal(downs(pinch, rows), 6);
});

test('touch: a still finger, another finger or a detected touch change nothing', () => {
  const limits = fitThreshold(1, .3), still = Array.from({ length: 15 }, (_, i) => [.7 + Math.sin(i) * .02, 1.1, 1.2, 1.3]);
  assert.equal(easeThreshold(still, 0, limits), null);
  assert.equal(easeThreshold(play({ low: .4, high: 1, beats: 1 }), 0, limits), null);
  const other = play({ low: .62, high: 1, beats: 1 }).map(([a, b, c, d]) => [1 - (1 - a) * .5, a, c, d]);
  assert.equal(easeThreshold(other, 0, limits), null);
  assert.equal(easeThreshold([], 0, limits), null);
});

test('touch: easing again and again stops at a limit', () => {
  const pinch = fitted(), start = pinch.limits[0].on;
  for (const low of [.6, .7, .8, .85]) for (let i = 0; i < 5; i++) pinch.ease(0, play({ low, high: 1.2, beats: 1 }));
  assert.ok(pinch.limits[0].on <= start * 1.35 + 1e-9);
});

test('touch: a missed note reaches the right finger of the right hand', async () => {
  const { HandInput } = await import('../docs/js/input/hand.mjs');
  const taps = [], channels = [false, false, false, true, true, true, false, false];
  const hand = new HandInput({ setup: { channels, reach: .28 }, onInput: (lane, down) => down && taps.push(lane) });
  hand.setFits({ left: [fitThreshold(1, .3)], right: [fitThreshold(1, .3), fitThreshold(1.1, .3)] });
  const rows = play({ low: .62, high: 1, beats: 1 }), song = from => rows.forEach((row, i) => hand.emit('left', row, from + i * 40));
  song(1000);
  assert.equal(hand.missed(1, 900, 1700), false);
  assert.equal(hand.missed(0, 5000, 6000), false);
  assert.equal(hand.missed(0, 900, 1700), true);
  song(3000);
  assert.deepEqual(taps, [0]);
});
