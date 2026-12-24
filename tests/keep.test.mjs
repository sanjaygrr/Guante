import test from 'node:test';
import assert from 'node:assert/strict';
import { adopt } from '../docs/js/core/keep.mjs';

const box = entries => { const map = new Map(Object.entries(entries)); return { map, get length() { return map.size; }, key: i => [...map.keys()][i], getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) }; };
const people = JSON.stringify({ v: 1, people: [{ name: 'Ana' }] }), setup = JSON.stringify({ channels: Array(8).fill(true) });

test('progress saved under another name comes along', () => {
  const storage = box({ 'before:people': people, 'before:setup': setup, 'before:chart:abc': '1', 'other:language': '"en"', 'other:setup': '{"theme":"dark"}' });
  adopt(storage);
  assert.equal(storage.getItem('yema:people'), people); assert.equal(storage.getItem('yema:chart:abc'), '1'); assert.equal(storage.getItem('before:people'), null);
  assert.equal(storage.getItem('other:language'), '"en"', 'other pages keep their data'); assert.equal(storage.getItem('yema:language'), null);
});
test('newer progress is never replaced', () => {
  const storage = box({ 'before:people': people, 'yema:people': '{"v":1,"people":[]}' }); adopt(storage);
  assert.equal(storage.getItem('yema:people'), '{"v":1,"people":[]}');
});
test('a storage that fails leaves everything in place', () => {
  const storage = box({ 'before:people': people }); storage.setItem = () => { throw new Error('full'); }; adopt(storage);
  assert.equal(storage.getItem('before:people'), people); assert.doesNotThrow(() => adopt(undefined));
});
