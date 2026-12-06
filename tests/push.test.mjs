// Tests for the list of a person's phones that get notifications (src/lib/pushDevices.js).
// Run: node --test tests/push.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeDevice, removeDevice, deviceKind, MAX_DEVICES } from '../src/lib/pushDevices.js';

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

test('a phone is saved with its app version and kind, for the Admin list', () => {
  const list = mergeDevice([{ token: 'x', lang: 'km', at: 1 }], 'y', 'en', 2, '06-Dec-2026 12:44', 'iPhone');
  assert.deepEqual(list[0], { token: 'y', lang: 'en', at: 2, v: '06-Dec-2026 12:44', kind: 'iPhone' });
  assert.deepEqual(list[1], { token: 'x', lang: 'km', at: 1 }); // older entries are left as they were
});

test('device kind: iPhone, iPad (also when it calls itself a Mac), Android, computer', () => {
  assert.equal(deviceKind('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5), 'iPhone');
  assert.equal(deviceKind('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)', 5), 'iPad');
  assert.equal(deviceKind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), 'iPad');
  assert.equal(deviceKind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0), 'Computer');
  assert.equal(deviceKind('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 5), 'Android');
  assert.equal(deviceKind('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0), 'Computer');
});

test('turning a phone off removes only that phone', () => {
  assert.deepEqual(removeDevice([{ token: 'a' }, { token: 'b' }], 'a'), [{ token: 'b' }]);
  assert.deepEqual(removeDevice(undefined, 'a'), []);
});

import { newlyAskedOfMe } from '../src/lib/chime.js';

test('chime only for new items someone else asked of me', () => {
  const seen = new Set(['old']);
  const list = [
    { id: 'old', forMemberId: 'me', addedById: 'kam' },          // already there when the app opened
    { id: 'n1', forMemberId: 'me', addedById: 'kam' },           // new, asked of me → chime
    { id: 'n2', forMemberId: 'me', addedById: 'me' },            // my own "For: me" → quiet
    { id: 'n3', forMemberId: 'kam', addedById: 'me' },           // for someone else → quiet
    { id: 'n4', forMemberId: '', addedById: 'kam' },             // for anyone → quiet
    { id: 'n5', forMemberId: 'me', addedById: 'kam', done: true } // already bought → quiet
  ];
  assert.deepEqual(newlyAskedOfMe(seen, list, 'me').map((x) => x.id), ['n1']);
});
