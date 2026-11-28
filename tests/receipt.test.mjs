// =====================================================================
// receipt.test.mjs — checks how a receipt's total is found in the text
// the reader returns, including common reading slips. No photos, no
// internet: plain text in, amount out.  Run: node --test tests/receipt.test.mjs
// =====================================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReceipt, adaptiveThreshold, targetScale } from '../src/lib/ocr.js';

const cases = [
  // [what the reader returned, expected amount, expected currency (null = not shown)]
  ['TEST MART\nSubtotal 12.50\nVAT 1.25\nTOTAL USD 13.75\nCash 20.00\nChange 6.25', 13.75, 'USD'],
  ['AMOUNT DUE\n\n42.00\nusb', 42, 'USD'], // amount on the next line; "USD" misread as "usb"
  ['TOTAL KHR\n60,600', 60600, 'KHR'],
  ['T0TAL 12,50 $', 12.5, 'USD'], // T0TAL with a zero; decimal comma
  ['Subtotal 10.00\nVAT 1.00\nTotal 11.00', 11, null],
  ['Sub-total 4.70\nGrand Total 4.7O', 4.7, null], // letter O for zero
  ['Tel 012345678\nInvoice 2026\nTotal 1O,5OO R', 10500, 'KHR'], // phone and year ignored
  ['សរុប 25,000 ៛', 25000, 'KHR'], // Khmer "total"
  ['Grand Total 9.00\nTotal paid 10.00\nChange 1.00', 9, null] // "Grand total" wins
];

test('finds the total in typical receipt text', () => {
  for (const [text, amount, currency] of cases) {
    const r = parseReceipt(text);
    assert.equal(r.amount, amount, 'amount for ' + JSON.stringify(text));
    if (currency) assert.equal(r.currency, currency, 'currency for ' + JSON.stringify(text));
    assert.equal(r.sure, true);
  }
});

test('never guesses when there is no total line', () => {
  for (const text of ['Sub-total 4.70', 'Iced latte 2.80\nCroissant 1.90', '']) {
    const r = parseReceipt(text);
    assert.equal(r.amount, null);
    assert.equal(r.sure, false);
  }
});

test('photo cleaning: dark spot becomes ink, paper stays white; photo sizes', () => {
  const g = new Uint8ClampedArray([200, 200, 200, 200, 120, 200, 200, 200, 200]);
  assert.deepEqual(Array.from(adaptiveThreshold(g, 3, 3, 0.15)), [255, 255, 255, 255, 0, 255, 255, 255, 255]);
  assert.ok(Math.abs(targetScale(3000) * 3000 - 1400) < 1); // big phone photo shrunk
  assert.equal(targetScale(600), 2); // small photo enlarged
  assert.equal(targetScale(1200), 1);
});
