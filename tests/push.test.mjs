// Tests for the list of a person's phones that get notifications (src/lib/pushDevices.js).
// Run: node --test tests/push.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeDevice, removeDevice, MAX_DEVICES } from '../src/lib/pushDevices.js';

test('a new phone goes first; the same phone is not listed twice', () => {
  let list = mergeDevice([], 'a', 'km', 1);
  list = mergeDevice(list, 'b', 'en', 2);
  list = mergeDevice(list, 'a', 'en', 3);
  assert.deepEqual(list.map((d) => d.token), ['a', 'b']);
  assert.equal(list[0].lang, 'en');
  assert.equal(list[0].at, 3);
});

test('at most 5 phones, the oldest dropped', () => {
  let list = [];
  for (let i = 1; i <= 7; i++) list = mergeDevice(list, 't' + i, 'km', i);
  assert.equal(list.length, MAX_DEVICES);
  assert.deepEqual(list.map((d) => d.token), ['t7', 't6', 't5', 't4', 't3']);
});

test('language is km or en only; bad entries are dropped', () => {
  const list = mergeDevice([null, { lang: 'km' }, { token: 'x', lang: 'km', at: 1 }], 'y', 'fr', 2);
  assert.deepEqual(list, [{ token: 'y', lang: 'km', at: 2 }, { token: 'x', lang: 'km', at: 1 }]);
});

test('turning a phone off removes only that phone', () => {
  assert.deepEqual(removeDevice([{ token: 'a' }, { token: 'b' }], 'a'), [{ token: 'b' }]);
  assert.deepEqual(removeDevice(undefined, 'a'), []);
});
