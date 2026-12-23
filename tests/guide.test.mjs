import test from 'node:test';
import assert from 'node:assert/strict';
import * as people from '../docs/js/core/people.mjs';
import { ReachCheck } from '../docs/js/core/check.mjs';
import { Pinch } from '../docs/js/core/pinch.mjs';
import { TEXTS } from '../docs/js/ui/texts.mjs';

const exercise = { input: 'hand', difficulty: 'calm', source: 'builtin', channels: [false, false, false, false, true, true, false, false] };
const session = (hit, total, more = {}) => ({ date: '2026-12-23T12:00:00.000Z', seconds: 60, exercise, hit, total, fingers: [{ channel: 4, hits: hit, total, error: 12.4 }], ...more });

test('people: sessions, stars, levels and the 500 limit', () => {
  let data = people.add(people.validate(null), '  Ana   P. '); const id = data.people[0].id;
  assert.equal(data.people[0].name, 'Ana P.');
  assert.throws(() => people.add(data, '   '));
  assert.deepEqual([[0, 10], [1, 10], [55, 100], [85, 100], [0, 0]].map(([h, t]) => people.starsFor(h, t)), [0, 1, 2, 3, 0]);
  for (let i = 0; i < 503; i++) data = people.addSession(data, id, session(9, 10));
  assert.equal(data.people[0].sessions.length, 500);
  assert.deepEqual(people.stats({ sessions: Array(4).fill({ stars: 3, seconds: 30 }) }), { sessions: 4, stars: 12, level: 2, toNext: 8, seconds: 120 });
  assert.equal(people.previousLike(data.people[0], exercise).hit, 9);
  assert.equal(people.previousLike(data.people[0], { ...exercise, difficulty: 'surge' }), null);
  assert.equal(people.remove(data, id).people.length, 0);
});

test('people: storage survives a round trip, damage and refusal', () => {
  const box = new Map(), storage = { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  let data = people.add(people.load(storage), 'Ana'); const id = data.people[0].id;
  data = people.setLast(people.setFits(people.addSession(data, id, session(3, 5)), id, { right: [{ on: .4, off: .6 }, null, { on: 2, off: 1 }] }), id, exercise);
  assert.ok(people.save(data, storage)); assert.deepEqual(people.load(storage), data);
  assert.deepEqual(data.people[0].fits.right, [{ on: .4, off: .6 }, null, null, null]);
  for (const bad of ['{nope', '{"v":1}', '[]']) { box.set('guante:people', bad); assert.equal(people.load(storage).people.length, 0); assert.equal(box.get('guante:people:backup'), bad); }
  box.set('guante:people', JSON.stringify({ v: 1, people: [null, { name: '' }, { name: 'B', sessions: [null, { date: 'x' }, session(9, 3)], last: { input: 'laser' } }] }));
  const [only] = people.load(storage).people; assert.equal(only.sessions.length, 1); assert.equal(only.sessions[0].hit, 3); assert.equal(only.last, null);
  // Ranges measured while left and right were crossed are dropped.
  box.set('guante:people', JSON.stringify({ v: 1, people: [{ name: 'C', fits: { right: [{ on: .4, off: .6 }] } }] }));
  assert.equal(people.load(storage).people[0].fits.right[0], null);
  assert.equal(people.save(data, { setItem() { throw new Error('full'); } }), false);
  assert.deepEqual(people.load({ getItem() { throw new Error('closed'); } }).people, []);
});

test('people: the spreadsheet opens in Spanish Excel and runs nothing', () => {
  assert.equal(people.csv([['a', '=1+1', 'dice "hola"'], ['-2', '@x', 3]]), '\uFEFF"a";"\'=1+1";"dice ""hola"""\r\n"\'-2";"\'@x";"3"');
});

// A hand at 25 frames a second: `move(t)` gives the ratios.
function run(check, move, seconds, from = 0) { for (let i = 0; i < seconds * 25 && check.step !== 'done'; i++) check.feed(move(i / 25), from + i / 25); return check; }

test('hand check: a small movement is enough, and the game then sees it', () => {
  const check = new ReachCheck([{ side: 'right', fingers: [0, 1] }]);
  const open = [1.1, 1.2, 1.3, 1.4];
  // Each finger only gets a quarter of the way to the thumb.
  const move = t => { const r = open.map((v, i) => v + Math.sin(t * 40 + i) * .012), f = check.finger; if (f !== null) r[f] -= .28 * Math.max(0, Math.sin(t * 3)); return r; };
  run(check, move, 30);
  assert.equal(check.step, 'done');
  const pinch = new Pinch(); pinch.limits = check.fits.right.map(f => f || { on: .28, off: .43 });
  let downs = 0; for (let i = 0; i < 25 * 20; i++) { const r = open.slice(); r[1] -= .28 * Math.max(0, Math.sin(i / 25 * Math.PI)); downs += pinch.update(r, [true, true, false, false]).filter(e => e.down && e.lane === 1).length; }
  assert.equal(downs, 10);
});

test('hand check: a still hand never passes, and offers help', () => {
  const check = run(new ReachCheck([{ side: 'left', fingers: [0, 1] }]), t => [1, 1, 1, 1].map((v, i) => v + Math.sin(t * 50 + i) * .02), 20);
  assert.equal(check.step, 'touch'); assert.equal(check.count, 0); assert.equal(check.stuck, true);
  assert.equal(check.useReach(), false);
  check.skipFinger(); assert.equal(check.finger, 1); check.skipFinger(); assert.equal(check.step, 'done');
});

test('hand check: known hands only have to show up, two hands go one by one', () => {
  assert.equal(run(new ReachCheck([{ side: 'right', fingers: [0], known: true }]), () => [1, 1, 1, 1], 1.2).step, 'done');
  const two = new ReachCheck([{ side: 'left', fingers: [0], known: true }, { side: 'right', fingers: [0] }]);
  run(two, () => [1, 1, 1, 1], 1.1); assert.equal(two.hand.side, 'right'); assert.equal(two.step, 'show');
  two.feed(null, 5); assert.equal(two.progress, 0);
});

test('guide texts: same keys in both languages, no clinical promises', () => {
  const keys = (value, path = '') => Object.entries(value).flatMap(([k, v]) => typeof v === 'object' ? keys(v, `${path}${k}.`) : [path + k]).sort();
  assert.deepEqual(keys(TEXTS.es), keys(TEXTS.en));
  assert.doesNotMatch(JSON.stringify(TEXTS), /terapia|rehabilit|diagn|therapy|paciente|patient/i);
});
