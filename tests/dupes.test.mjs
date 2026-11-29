// Duplicate warning (src/lib/dupes.js). Run: node --test tests/dupes.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicate } from '../src/lib/dupes.js';

const list = [
  { id: 'a', type: 'expense', amount: 4.7, currency: 'USD', date: '2026-11-27', note: 'TEST CAFE 1354', member: 'Owner' },
  { id: 'b', type: 'expense', amount: 2.5, currency: 'USD', date: '2026-11-20', note: 'Coffee' },
  { id: 'c', type: 'expense', amount: 60600, currency: 'KHR', date: '2026-11-25', note: 'TEST PHARMACY' }
];
const e = (o) => ({ type: 'expense', currency: 'USD', ...o });

test('same receipt scanned twice', () => {
  assert.equal(findDuplicate(e({ amount: 4.7, date: '2026-11-27', note: 'TEST CAFE 1354' }), list)?.id, 'a');
});
test('typed by hand, then scanned two days later with a different name', () => {
  assert.equal(findDuplicate(e({ amount: 4.7, date: '2026-11-29', note: 'cafe latte' }), list)?.id, 'a');
});
test('same amount, same day, different words: still asked', () => {
  assert.equal(findDuplicate(e({ amount: 4.7, date: '2026-11-27', note: 'lunch' }), list)?.id, 'a');
});
test('not a duplicate', () => {
  assert.equal(findDuplicate(e({ amount: 4.7, date: '2026-11-29', note: 'lunch' }), list), null);        // other day, other words
  assert.equal(findDuplicate(e({ amount: 4.7, date: '2026-12-05', note: 'TEST CAFE' }), list), null);    // more than 3 days
  assert.equal(findDuplicate(e({ amount: 60600, date: '2026-11-25', note: 'TEST PHARMACY' }), list), null); // USD vs KHR
  assert.equal(findDuplicate(e({ type: 'transfer', amount: 4.7, date: '2026-11-27', note: 'TEST CAFE' }), list), null);
  assert.equal(findDuplicate({ ...list[0] }, list), null); // editing the entry itself
  assert.equal(findDuplicate(e({ amount: 2.5, date: '2026-11-21', note: 'Test receipt' }), list), null); // filler words only
});
