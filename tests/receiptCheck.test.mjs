// Checks on what Claude returns (src/lib/receiptAI.js). Run: node --test tests/receiptAI.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toReceipt, checkReceipt } from '../src/lib/receiptCheck.js';

const today = '2026-11-29';
const g = (o) => ({ isReceipt: true, shop: 'TEST CAFE', date: '2026-11-28', currency: 'USD', total: 4.7, paidWith: 'ABA', category: 'Groceries & Dining',
  items: [{ name: 'Iced latte', amount: 2.8 }, { name: 'Croissant', amount: 1.9 }], ...o });

test('a clean bill: mapped to the form, no warnings', () => {
  const r = toReceipt(g());
  assert.equal(r.merchant, 'TEST CAFE'); assert.equal(r.amount, 4.7); assert.equal(r.currency, 'USD');
  assert.equal(r.date, '2026-11-28'); assert.equal(r.paidWith, 'ABA'); assert.equal(r.items.length, 2); assert.equal(r.source, 'claude');
  assert.deepEqual(checkReceipt(r, today), []);
});
test('tax and discount are taken into account', () => {
  assert.deepEqual(checkReceipt(toReceipt(g({ total: 5.17, tax: 0.47 })), today), []);                    // 4.70 + 10% VAT
  assert.deepEqual(checkReceipt(toReceipt(g({ total: 4.2, discount: 0.5 })), today), []);
  assert.deepEqual(checkReceipt(toReceipt(g({ total: 5.17, subtotal: 4.7, tax: 0.47 })), today), []);
});
test('items do not add up to the total: flagged with the difference', () => {
  const w = checkReceipt(toReceipt(g({ total: 47 })), today);
  assert.equal(w.length, 1);
  assert.match(w[0], /4\.70.*47\.00.*42\.30/);
});
test('riel: rounding to 100 riel is fine; a big gap is flagged', () => {
  const kh = (total, items) => toReceipt(g({ currency: 'KHR', total, items }));
  assert.deepEqual(checkReceipt(kh(12500, [{ name: 'a', amount: 8000 }, { name: 'b', amount: 4500 }]), today), []);
  assert.deepEqual(checkReceipt(kh(12550, [{ name: 'a', amount: 8000 }, { name: 'b', amount: 4500 }]), today), []);
  assert.equal(checkReceipt(kh(15000, [{ name: 'a', amount: 8000 }, { name: 'b', amount: 4500 }]), today).length, 1);
});
test('dates and currency that do not fit', () => {
  assert.equal(checkReceipt(toReceipt(g({ date: '2026-12-15' })), today).length, 1);       // future
  assert.equal(checkReceipt(toReceipt(g({ date: '2025-06-01' })), today).length, 1);       // > 1 year
  assert.equal(checkReceipt(toReceipt(g({ currency: 'USD', total: 25000, items: [] })), today).length, 1); // $25,000: riel?
  assert.equal(checkReceipt(toReceipt(g({ currency: 'KHR', total: 4.7 })), today).length, 1);               // riel with cents
  assert.equal(checkReceipt(toReceipt(g({ currency: null })), today).length, 1);
});
test('not a receipt, no total, or a note from the reader: said plainly', () => {
  assert.equal(checkReceipt(toReceipt(g({ isReceipt: false, total: null, items: [] })), today).length, 2);
  const r = toReceipt(g({ unclear: 'last digit of total smudged' }));
  assert.match(checkReceipt(r, today).join(' '), /smudged/);
  assert.equal(toReceipt(g({ paidWith: 'Other' })).paidWith, null);
});
