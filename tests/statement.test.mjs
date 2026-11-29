// Monthly cash statement (src/lib/statement.js), on the same hand-worked
// family as tests/balances.test.mjs. Run: node --test tests/statement.test.mjs
// Set STATEMENT_OUT=<file.xlsx> to also save the workbook (to open in Excel).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildStatementBook } from '../src/lib/statement.js';

const fx = 4050;
const tx = (o) => ({ currency: 'USD', fxRate: fx, date: '2026-11-10', ...o });
const transactions = [
  tx({ id: 0, type: 'income', amount: 500, memberId: 'A', enteredById: 'A', date: '2026-10-05' }),   // October: before the month
  tx({ id: 1, type: 'income', amount: 3000, memberId: 'A', enteredById: 'A' }),
  tx({ id: 2, type: 'expense', amount: 100, memberId: 'A', enteredById: 'A' }),
  tx({ id: 3, type: 'expense', amount: 405000, currency: 'KHR', memberId: 'W', enteredById: 'W' }),  // = $100
  tx({ id: 4, type: 'transfer', amount: 150, memberId: 'D', enteredById: 'A', member: 'Drv', enteredBy: 'Adm' }),
  tx({ id: 5, type: 'expense', amount: 60, memberId: 'D', enteredById: 'D' }),
  tx({ id: 6, type: 'transfer', floatReturn: true, amount: 40, memberId: 'D', enteredById: 'A', member: 'Drv', enteredBy: 'Adm' }),
  tx({ id: 8, type: 'transfer', amount: 500, memberId: 'A', enteredById: 'A', toAccountId: 'acc1' }),   // own accounts: not a move
  tx({ id: 9, type: 'income', amount: 999, memberId: 'A', enteredById: 'A', date: '2026-12-02' })       // next month
];
const people = [{ id: 'A', name: 'Adm', role: 'Admin' }, { id: 'W', name: 'Wife', role: 'Co-Admin' }, { id: 'D', name: 'Drv', role: 'Driver' }];
const book = () => buildStatementBook(ExcelJS, { month: '2026-11', transactions, people, openings: { A: 1000, W: 500 }, fx });

// Value of the cell next to a label in column A.
const valueNext = (ws, label) => { let v; ws.eachRow((r) => { if (r.getCell(1).value === label) v = r.getCell(2).value; }); return v; };

test('one summary sheet plus one sheet per person', () => {
  const wb = book();
  assert.deepEqual(wb.worksheets.map((w) => w.name).slice(1), ['Adm', 'Wife', 'Drv']);
});

test('start of month and the app figure are right for each person', () => {
  const wb = book();
  const start = (n) => wb.getWorksheet(n).getRow(3).getCell(2).value;
  assert.equal(start('Adm'), 1500);  // 1000 opening + 500 October income
  assert.equal(start('Wife'), 500);
  assert.equal(start('Drv'), 0);
  // the app's end-of-month figure, written for the check row
  const appEnd = (n) => { const ws = wb.getWorksheet(n); let v; ws.eachRow((r) => { if (typeof r.getCell(2).value === 'number' && r.number > 6 && r.getCell(9).value == null && !r.getCell(1).value?.toString().match(/^\d/)) v = r.getCell(2).value; }); return v; };
  assert.equal(appEnd('Adm'), 4290);  // 1500 + 3000 − 100 − 150 + 40
  assert.equal(appEnd('Wife'), 400);
  assert.equal(appEnd('Drv'), 50);    // 150 − 60 − 40
});

test('each person lists only the entries that move their cash this month', () => {
  const wb = book();
  const listed = (n) => { const out = []; wb.getWorksheet(n).eachRow((r) => { if (r.number > 6 && r.getCell(9).value && r.getCell(9).value !== 'USD') out.push([r.getCell(6).value, r.getCell(9).value]); }); return out; };
  assert.equal(listed('Adm').length, 4);   // income, expense, float handed, float got back (not the account move, not Oct/Dec)
  assert.equal(listed('Wife').length, 1);
  assert.equal(listed('Drv').length, 3);   // float received, spending, float returned
});

test('save for Excel (optional)', async () => {
  if (!process.env.STATEMENT_OUT) return;
  await book().xlsx.writeFile(process.env.STATEMENT_OUT);
});
