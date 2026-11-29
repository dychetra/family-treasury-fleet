// Receipt-reading accuracy (src/lib/scanAccuracy.js). Run: node --test tests/scanAccuracy.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareScan, summarise } from '../src/lib/scanAccuracy.js';

const read = { amount: 4.7, currency: 'USD', date: '2026-11-28', merchant: 'TEST CAFE', category: 'Groceries & Dining', payLabel: 'ABA' };
const saved = { amount: 4.7, currency: 'USD', date: '2026-11-28', note: 'TEST CAFE', category: 'Groceries & Dining', paidWith: 'ABA' };

test('everything kept: all ok', () => {
  assert.deepEqual(Object.values(compareScan(read, saved)), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
});
test('corrections and missing fields are told apart', () => {
  const r = compareScan({ ...read, date: null, merchant: 'Scanned receipt', payLabel: null }, { ...saved, amount: 6.7, note: 'Cafe near school' });
  assert.deepEqual(r, { amount: 'changed', currency: 'ok', date: 'missing', shop: 'missing', category: 'ok', paidWith: 'missing' });
  assert.equal(compareScan(read, { ...saved, note: 'test cafe ' }).shop, 'ok');   // case / spaces do not count as a change
  assert.equal(compareScan(read, { ...saved, currency: 'KHR' }).currency, 'changed');
});
test('monthly summary per reader', () => {
  const line = (source, month, fields, warned = 0) => ({ source, month, warned, fields: { amount: 'ok', currency: 'ok', date: 'ok', shop: 'ok', category: 'ok', paidWith: 'ok', ...fields } });
  const list = [
    line('claude', '2026-11', {}), line('claude', '2026-11', { amount: 'changed' }, 1), line('claude', '2026-11', { date: 'missing' }),
    line('claude', '2026-11', {}), line('phone', '2026-11', { amount: 'missing', shop: 'changed' }), line('claude', '2026-09', { amount: 'changed' })
  ];
  const s = summarise(list, ['2026-11', '2026-10']);
  assert.equal(s.claude.scans, 4);                     // September left out
  assert.equal(s.claude.fields.amount.ok, 3);
  assert.equal(s.claude.fields.amount.changed, 1);
  assert.equal(s.claude.fields.amount.rate, 0.75);    // total right first time in 3 of 4
  assert.equal(s.claude.fields.date.missing, 1);
  assert.equal(s.claude.warned, 1);
  assert.equal(s.phone.scans, 1);
  assert.equal(s.phone.fields.amount.rate, 0);
});
