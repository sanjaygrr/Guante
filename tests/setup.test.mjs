import test from 'node:test';
import assert from 'node:assert/strict';
import { generateChart, chartFromOnsets, DIFFICULTIES } from '../docs/js/core/chart.mjs';
import { fitThreshold, measureReach, Pinch } from '../docs/js/core/pinch.mjs';
import { Score } from '../docs/js/core/scoring.mjs';
import {
  LANE_KEYS, PRESETS, activeChannels, assignHands, fingerMask, laneForFinger, palmVisible, requiredHands, validateSetup,
} from '../docs/js/core/setup.mjs';

function legacyChart({ bpm = 120, phase = 0, duration = 72, start = 4, difficulty = 'pulse', seed = 17 }) {
  const beat = 60 / bpm;
  const step = difficulty === 'drift' ? 2 : difficulty === 'pulse' ? 1 : .5;
  const motif = [0, 1, 2, 1, 3, 2, 0, 3, 1, 0, 2, 3, 2, 1, 3, 0];
  let until = -1;
  const notes = [];
  for (let tick = Math.ceil((start - phase) / (beat * step)); ; tick++) {
    const time = phase + tick * beat * step;
    if (time >= duration - 1) break;
    if (time < until || time < 0) continue;
    const bar = Math.floor(tick * step / 4);
    if (difficulty === 'surge' && tick % 16 === 15) continue;
    const lane = motif[((tick + seed + Math.floor(bar / 4)) % motif.length + motif.length) % motif.length];
    const hold = tick > 0 && tick % (difficulty === 'drift' ? 7 : 13) === 0 ? beat * (difficulty === 'surge' ? 1 : 1.5) : 0;
    notes.push({ time, lane, duration: Math.min(hold, Math.max(0, duration - time - 1)) });
    until = time + (hold || 0) + Math.min(.12, beat * .15);
  }
  return notes;
}

test('lanes: keys for 1..8 and the default right hand', () => {
  assert.deepEqual(LANE_KEYS[1], ['KeyF']);
  assert.equal(LANE_KEYS.flat().includes('Space'), false);
  assert.deepEqual(LANE_KEYS[2], ['KeyF', 'KeyJ']);
  assert.deepEqual(LANE_KEYS[3], ['KeyF', 'KeyJ', 'KeyK']);
  assert.deepEqual(LANE_KEYS[4], ['KeyD', 'KeyF', 'KeyJ', 'KeyK']);
  assert.deepEqual(LANE_KEYS[5], ['KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL']);
  assert.deepEqual(LANE_KEYS[6], ['KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL']);
  assert.deepEqual(LANE_KEYS[7], ['KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon']);
  assert.deepEqual(LANE_KEYS[8], ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon']);
  assert.deepEqual(activeChannels(PRESETS.oneHand), [4, 5, 6, 7]);
  assert.equal(requiredHands(PRESETS.oneFinger), 1);
  assert.equal(requiredHands(PRESETS.twoHands), 2);
});

test('charts: four-lane drift, pulse and surge stay identical', () => {
  for (const difficulty of ['drift', 'pulse', 'surge']) {
    const opts = { bpm: 97, phase: .31, duration: 90, start: 4, difficulty, seed: 17 };
    assert.deepEqual(generateChart(opts), legacyChart(opts));
    assert.deepEqual(generateChart({ difficulty }), legacyChart({ difficulty }));
  }
});

test('charts: every lane count is covered, calm is slow and has no holds', () => {
  assert.ok(generateChart({ difficulty: 'calm' }).length < generateChart({ difficulty: 'drift' }).length);
  for (let lanes = 1; lanes <= 8; lanes++) {
    for (const difficulty of Object.keys(DIFFICULTIES)) {
      const notes = generateChart({ bpm: 120, duration: 96, difficulty, lanes });
      assert.ok(notes.length >= 4 * lanes, `${difficulty} ${lanes} produced ${notes.length}`);
      assert.equal(new Set(notes.map(note => note.lane)).size, lanes);
      let run = 1;
      for (let i = 1; i < notes.length; i++) {
        run = notes[i].lane === notes[i - 1].lane ? run + 1 : 1;
        if (lanes > 1) assert.ok(run <= 2);
        assert.ok(notes[i].time >= notes[i - 1].time + notes[i - 1].duration);
      }
      if (difficulty === 'calm') assert.ok(notes.every(note => note.duration === 0));
    }
  }
  const onsets = Array.from({ length: 40 }, (_, i) => ({ time: 2 + i, lane: i % 4 }));
  assert.deepEqual(chartFromOnsets(onsets, 'pulse', 100).map(note => note.lane), onsets.map(onset => onset.lane));
  const spread = chartFromOnsets(onsets, 'pulse', 100, 8);
  assert.equal(new Set(spread.map(note => note.lane)).size, 8);
  assert.ok(chartFromOnsets(onsets, 'pulse', 100, 1).every(note => note.lane === 0));
});

test('score: hitAny grabs the nearest note and that finger releases it', () => {
  const chart = [{ time: 1, lane: 0, duration: 0 }, { time: 1.1, lane: 2, duration: 1 }];
  const score = new Score(chart, 'pulse', 0, 3);
  assert.equal(score.hitAny(1.08, 1).lane, 2);
  assert.equal(score.release(2, 2.2), null);
  assert.equal(score.release(1, 2.2).kind, 'perfect');
  const miss = new Score([{ time: 5, lane: 0, duration: 0 }]);
  assert.equal(miss.hitAny(5.4, 0), null);
  const tied = new Score([{ time: 2, lane: 1, duration: 0 }, { time: 2, lane: 0, duration: 0 }]);
  assert.equal(tied.hitAny(2, 3).lane, 0);
});

test('pinch: an inactive finger cannot trigger or block', () => {
  const pinch = new Pinch(.28, .43);
  assert.deepEqual(pinch.update([.05, .2, .9, .9], [false, true, true, true]), [{ lane: 1, down: true }]);
  assert.deepEqual(pinch.update([.05, .2, .9, .9], [false, true, true, true]), []);
  assert.deepEqual(pinch.update([.05, .2, .9, .9], [false, false, true, true]), [{ lane: 1, down: false }]);
  const blocked = new Pinch(.28, .43);
  assert.deepEqual(blocked.update([.1, .5, .5, .5], [false, true, true, true]), []);
});

test('pinch: fitThreshold puts both limits inside the movement', () => {
  const { on, off } = fitThreshold(.8, .2);
  assert.ok(Math.abs(on - .41) < 1e-9 && Math.abs(off - .56) < 1e-9);
  for (const [open, closed] of [[.93, .8], [1.4, .1], [.65, .5], [1, .86]]) {
    const fit = fitThreshold(open, closed);
    assert.ok(closed < fit.on && fit.on < fit.off && fit.off < open, `${open} ${closed}`);
  }
  assert.equal(fitThreshold(.4, .28 + 1e-9), null);
  assert.equal(fitThreshold(NaN, .2), null);
});
test('pinch: a finger that never touches the thumb can still play, and lets go', () => {
  // Index moves only between 1.00 and .78; the middle finger follows a little.
  const rows = Array.from({ length: 250 }, (_, i) => {
    const t = i / 25, down = t >= 2 && t % 1 < .3, noise = Math.sin(i * 7.3) * .01;
    return { t, ratios: [(down ? .78 : 1) + noise, (down ? 1.02 : 1.1) + noise, 1.3, 1.5] };
  });
  const fits = measureReach(rows);
  assert.ok(fits[0]);
  assert.deepEqual(fits.slice(1), [null, null, null]);
  const pinch = new Pinch();
  pinch.limits = fits.map(fit => fit || { on: .28, off: .43 });
  const events = rows.flatMap(row => pinch.update(row.ratios));
  assert.equal(events.filter(e => e.down && e.lane === 0).length, 8);
  assert.equal(events.filter(e => !e.down).length, 8);
});
test('pinch: an idle hand is not fitted', () => {
  assert.deepEqual(measureReach(Array.from({ length: 200 }, (_, i) => ({ t: i / 25, ratios: [1, 1.1, 1.2, 1.3] }))), [null, null, null, null]);
});

test('hands: mirrored labels, and the same label twice splits on wrist x', () => {
  assert.deepEqual(assignHands([{ label: 'Right', x: .2 }]), ['right']);
  assert.deepEqual(assignHands([{ label: 'Left', x: .2 }]), ['left']);
  assert.deepEqual(assignHands([{ label: 'Right', x: .1 }, { label: 'Left', x: .9 }]), ['right', 'left']);
  assert.deepEqual(assignHands([{ label: 'Left', x: .2 }, { label: 'Left', x: .8 }]), ['right', 'left']);
  assert.deepEqual(assignHands([{ label: 'Right', x: .7 }, { label: 'Right', x: .3 }]), ['left', 'right']);
  // Wrist, index and pinky knuckles measured on a photo of a right palm, then flipped.
  const palm = flip => { const p = Array(21).fill({ x: 0, y: 0 }), at = (x, y) => ({ x: flip ? 1 - x : x, y }); p[0] = at(.52, .80); p[5] = at(.56, .46); p[17] = at(.33, .55); return p; };
  assert.equal(palmVisible(palm(false), 'right'), true); assert.equal(palmVisible(palm(true), 'left'), true);
  assert.equal(palmVisible(palm(true), 'right'), false);
  const right = [false, false, false, false, true, true, false, false];
  assert.deepEqual(fingerMask(right, 'right'), [true, true, false, false]);
  assert.equal(laneForFinger(right, 'right', 1), 1);
  assert.equal(laneForFinger(right, 'right', 2), -1);
  const both = [true, false, false, false, true, false, false, false];
  assert.equal(laneForFinger(both, 'left', 3), 0);
  assert.equal(laneForFinger(both, 'right', 0), 1);
});

test('setup: corrupt storage falls back, and one channel stays on', () => {
  const blank = validateSetup(null);
  assert.deepEqual(blank.channels, PRESETS.oneHand);
  assert.equal(blank.anyFinger, false);
  assert.equal(blank.longNotes, true);
  assert.equal(blank.reach, .28);
  assert.deepEqual(validateSetup('nope').channels, PRESETS.oneHand);
  assert.deepEqual(validateSetup({ channels: [false, false, false, false, false, false, false, false] }).channels, PRESETS.oneHand);
  const custom = validateSetup({ channels: [true, false, false, false, false, false, false, false], anyFinger: true, longNotes: false, reach: 2 });
  assert.deepEqual(custom.channels, [true, false, false, false, false, false, false, false]);
  assert.equal(custom.anyFinger, true);
  assert.equal(custom.longNotes, false);
  assert.equal(custom.reach, .90);
  assert.equal(validateSetup({ reach: 0 }).reach, .18);
  assert.equal(validateSetup({ reach: .5, channels: [1, 0, 0, 0, 0, 0, 0, 0] }).channels[4], true);
});
