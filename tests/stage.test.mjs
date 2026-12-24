import test from 'node:test';
import assert from 'node:assert/strict';
import { HOURS, hourAt, roadSpeed, ROAD, skyBody, stageLayout } from '../docs/js/view/stage-layout.mjs';

const inside = ({ width, height, top = 0 }, plan) => {
  const { x, y, w, h } = plan.road;
  assert.ok(w > 100 && h > 100, 'the road keeps a useful size');
  assert.ok(x >= 0 && y >= 0 && x + w <= width + 1 && y + h <= height + 1, 'the road is on screen');
  if (!plan.wide) assert.ok(y >= top, 'the road starts under the numbers');
  for (const hand of plan.hands) {
    assert.ok(hand.y - hand.size * 2.2 >= top - 1, 'the fingers stay under the camera picture and the numbers');
    assert.ok(hand.x - hand.size * .9 >= -1 && hand.x + hand.size * .9 <= width + 1, 'the hand is not cut');
  }
};
test('the stage fits every screen, with one hand or two', () => {
  for (const [width, height, top] of [[390, 844, 162], [320, 568, 136], [844, 390, 190], [1280, 800, 300], [768, 1024, 250], [390, 644, 170], [1920, 1080, 390]])
    for (const hands of [1, 2]) for (const blocked of [false, true]) inside({ width, height, top }, stageLayout({ width, height, top, hands, blocked }));
});
test('a short screen gives up the hand before the road', () => {
  const plan = stageLayout({ width: 390, height: 420, top: 120, hands: 1 });
  assert.equal(plan.hands.length, 0); assert.ok(plan.road.h > 240);
});
test('two hands never overlap', () => {
  for (const size of [{ width: 390, height: 844, top: 160 }, { width: 1280, height: 800, top: 300, blocked: true }]) {
    const [left, right] = stageLayout({ ...size, hands: 2 }).hands; assert.ok(right.x - left.x > left.size * 1.8);
  }
});
test('the night goes from the first hour to the last, without jumps', () => {
  assert.deepEqual(hourAt(0, 60), { from: 0, to: 1, mix: 0 });
  const end = hourAt(60, 60); assert.equal(end.to, HOURS.length - 1); assert.equal(end.mix, 1);
  assert.deepEqual(hourAt(5, 0), { from: 0, to: 1, mix: 0 });
  let before = 0; for (let t = 0; t <= 60; t += .5) { const { from, mix } = hourAt(t, 60); assert.ok(from + mix >= before && from + mix - before < .1); before = from + mix; }
  assert.equal(skyBody(0).name, 'sun'); assert.equal(skyBody(.5).name, 'moon'); assert.equal(skyBody(1).name, 'sun');
  assert.ok(skyBody(.139).up < 0 && skyBody(.861).up < 0, 'the sun is hidden when the moon takes over');
});
test('notes are in sight as long as before', () => { for (const speed of [5.5, 8, 10, 13]) assert.ok(Math.abs(ROAD.length / roadSpeed(speed) - 30 / speed) < 1e-9); });
