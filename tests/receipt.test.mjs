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

// ---- the rest of the bill: date, payment, items, category ----
import { dateIn, paymentIn, itemsIn, categoryFor } from '../src/lib/ocr.js';
const today = new Date(2026, 10, 29); // 29-Nov-2026

test('reads the date printed on the bill', () => {
  assert.equal(dateIn(['Date: 28/11/2026 14:05'], today), '2026-11-28'); // day first (Cambodia)
  assert.equal(dateIn(['05-11-26'], today), '2026-11-05');                // short year
  assert.equal(dateIn(['2026-11-20 09:12'], today), '2026-11-20');
  assert.equal(dateIn(['11/27/2026'], today), '2026-11-27');               // US style only when it must be
  assert.equal(dateIn(['27 Nov 2026'], today), '2026-11-27');
  assert.equal(dateIn(['Nov 3, 2026'], today), '2026-11-03');
  assert.equal(dateIn(['2O/11/2O26'], today), '2026-11-20');               // letter O for zero
  assert.equal(dateIn(['Date 15/12/2026'], today), null);                  // in the future: misread
  assert.equal(dateIn(['Tel 012 345 678'], today), null);
});

test('reads how it was paid', () => {
  assert.equal(paymentIn('Paid by ABA KHQR'), 'ABA');
  assert.equal(paymentIn('ACLEDA Bank card'), 'ACLEDA');
  assert.equal(paymentIn('WING payment'), 'Wing');
  assert.equal(paymentIn('VISA ****1234'), 'Card');
  assert.equal(paymentIn('Cash 20.00 Change 6.25'), 'Cash');
  assert.equal(paymentIn('Total 5.00'), null);
});

test('lists the items, not the totals or tax', () => {
  const lines = ['TEST MART', 'Date 28/11/2026', 'Iced latte 2.80', 'Croissant x2 3.80', 'Rice 5kg 12,000 R', 'Subtotal 6.60', 'VAT 0.66', 'TOTAL 7.26', 'Cash 10.00'];
  const items = itemsIn(lines, 7);
  assert.deepEqual(items.map((i) => i.name), ['Iced latte', 'Croissant x2', 'Rice 5kg']);
  assert.deepEqual(items.map((i) => i.amount), [2.8, 3.8, 12000]);
});

test('guesses a category from words on the bill', () => {
  const cats = ['Groceries & Dining', 'Fuel & EV Charging', 'Health', 'Bills & Utilities', 'Other'];
  assert.equal(categoryFor('TEST PETROL STATION\nDiesel 20 L', cats), 'Fuel & EV Charging');
  assert.equal(categoryFor('TEST CAFE\nIced latte', cats), 'Groceries & Dining');
  assert.equal(categoryFor('TEST PHARMACY', cats), 'Health');
  assert.equal(categoryFor('EDC electricity bill', cats), 'Bills & Utilities');
  assert.equal(categoryFor('Parking fee', cats), null); // not in this person's list
  assert.equal(categoryFor('Something else', cats), null);
});

test('a whole bill: everything read at once', () => {
  const r = parseReceipt('TEST CAFE\nDate: 28/11/2026\nIced latte 2.80\nCroissant 1.90\nTOTAL USD 4.70\nPaid by ABA');
  assert.equal(r.merchant, 'TEST CAFE');
  assert.equal(r.amount, 4.7);
  assert.equal(r.currency, 'USD');
  assert.equal(r.paidWith, 'ABA');
  assert.equal(r.items.length, 2);
  assert.match(r.date || '', /^\d{4}-\d{2}-\d{2}$/);
});

test('items: shop name, reference numbers and unit prices are not items', () => {
  const lines = ['TEST CAFE 1354', 'Inv No 000123456', 'Iced latte 2.80', 'Croissant 1.90', 'Litres 40.00 x 1.05', 'Water 2500 R', 'Grand Total 4.70'];
  assert.deepEqual(itemsIn(lines, 6).map((i) => [i.name, i.amount]), [['Iced latte', 2.8], ['Croissant', 1.9], ['Water', 2500]]);
});

// ---- Khmer on receipts ----
import { latinDigits } from '../src/lib/ocr.js';

test('Khmer digits read as numbers', () => {
  assert.equal(latinDigits('១២,៥០០ ៛'), '12,500 ៛');
  assert.equal(latinDigits('២៨/១១/២០២៦'), '28/11/2026');
});

test('a Khmer bill: shop, total, date, items, cash, category', () => {
  const r = parseReceipt('ហាងកាហ្វេតេស្ត\nកាលបរិច្ឆេទ ២៨/១១/២០២៦\nកាហ្វេទឹកដោះគោ ៨,០០០ ៛\nនំប៉័ង ៤,៥០០ ៛\nសរុបរង ១២,៥០០\nសរុប ១២,៥០០ ៛\nសាច់ប្រាក់ ២០,០០០');
  assert.equal(r.merchant, 'ហាងកាហ្វេតេស្ត');
  assert.equal(r.amount, 12500);
  assert.equal(r.currency, 'KHR');
  assert.equal(r.paidWith, 'Cash');
  assert.deepEqual(r.items.map((i) => [i.name, i.amount]), [['កាហ្វេទឹកដោះគោ', 8000], ['នំប៉័ង', 4500]]);
  assert.match(r.date || '', /^2026-11-28$|^$/); // date only when within a year of today
  assert.equal(categoryFor(r.merchant + '\n' + 'x', ['Groceries & Dining', 'Health']), 'Groceries & Dining');
});

test('Khmer grand total wins over the sub-total; Khmer category words', () => {
  assert.equal(parseReceipt('ឱសថស្ថាន\nសរុបរង 10.00\nសរុបរួម 11.00\nសរុប 15.00').amount, 11);
  assert.equal(categoryFor('ឱសថស្ថានតេស្ត', ['Health', 'Groceries & Dining']), 'Health');
  assert.equal(categoryFor('ស្ថានីយប្រេងតេស្ត', ['Fuel & EV Charging', 'Groceries & Dining']), 'Fuel & EV Charging');
  assert.equal(categoryFor('វិក្កយបត្រអគ្គិសនី', ['Bills & Utilities', 'Groceries & Dining']), 'Bills & Utilities');
});

test('a real misread Khmer bill (from the reader): riel sign, sub-total, garbled shop line', () => {
  // what the reader actually returned for a made-up Khmer receipt
  const r = parseReceipt('unEAMIUIiE a\nកាលបរិច្ចេទ 28/11/2026\nកាហ្វោនឹកដោះគោ       8,000 ៖\nនំប៉ីង                4,500 ¢\nHEE               12,500\nសរុប                      12,500 ៖\nសាច់ប្រាក់            20,000');
  assert.equal(r.amount, 12500);
  assert.equal(r.currency, 'KHR');                 // ៖ after the amount = riel sign misread
  assert.equal(r.merchant, 'Scanned receipt');     // garbled line and the date line skipped: left for the person
  assert.deepEqual(r.items.map((i) => i.amount), [8000, 4500]); // sub-total "HEE 12,500" dropped
  assert.equal(r.paidWith, 'Cash');
});
