// Per-person and family cash balances (src/lib/balances.js), with figures
// worked out by hand. Run: node --test tests/balances.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { personBalance, familyBalance, balancesByPerson } from '../src/lib/balances.js';
import { computeNetWorth } from '../src/lib/networth.js';

const fx = 4050;
const tx = (o) => ({ currency: 'USD', fxRate: fx, date: '2026-11-10', ...o });
const transactions = [
  tx({ id: 1, type: 'income', amount: 3000, memberId: 'A', enteredById: 'A' }),
  tx({ id: 2, type: 'expense', amount: 100, memberId: 'A', enteredById: 'A' }),
  tx({ id: 3, type: 'expense', amount: 405000, currency: 'KHR', memberId: 'W', enteredById: 'W' }), // = $100
  tx({ id: 4, type: 'transfer', amount: 150, memberId: 'D', enteredById: 'A' }),                     // A hands D a float
  tx({ id: 5, type: 'expense', amount: 60, memberId: 'D', enteredById: 'D' }),
  tx({ id: 6, type: 'transfer', floatReturn: true, amount: 40, memberId: 'D', enteredById: 'A' }),   // D hands 40 back to A
  tx({ id: 7, type: 'transfer', amount: 20, memberId: 'D', enteredById: 'D' }),                      // D typed it: no known sender
  tx({ id: 8, type: 'transfer', amount: 500, memberId: 'A', enteredById: 'A', toAccountId: 'acc1' }), // move between own accounts
  tx({ id: 9, type: 'income', amount: 999, memberId: 'A', enteredById: 'A', date: '2026-12-02' })    // next month: excluded
];
const data = {
  fxRate: fx, openingBalanceUSD: 200, openingByMember: { A: 1000, W: 500 }, transactions,
  users: [{ id: 'A', name: 'A', role: 'Admin' }, { id: 'W', name: 'W', role: 'Co-Admin' }, { id: 'D', name: 'D', role: 'Driver' }],
  accounts: [], investments: [], properties: [], vehicles: [], loans: []
};
const end = '2026-11-31';

test('each person has their own balance', () => {
  assert.equal(personBalance(transactions, 'A', 1000, end, '2026-11', fx).balance, 3790); // 1000+3000-100-150+40
  assert.equal(personBalance(transactions, 'W', 500, end, '2026-11', fx).balance, 400);   // 500-100
  assert.equal(personBalance(transactions, 'D', 0, end, '2026-11', fx).balance, 70);      // 150-60-40+20
});

test('money in and out for the month add up to the change', () => {
  const a = personBalance(transactions, 'A', 1000, end, '2026-11', fx);
  assert.equal(a.monthIn, 3040);  // income 3000 + float handed back 40
  assert.equal(a.monthOut, 250);  // spending 100 + float given 150
  assert.equal(1000 + a.monthIn - a.monthOut, a.balance);
});

test('family total, and the people list adds up to it', () => {
  assert.equal(familyBalance(transactions, 200, data.openingByMember, end, fx), 4440); // 200+1500+3000-100-100-60
  const r = balancesByPerson(data, end, '2026-11');
  assert.equal(r.family, 4440);
  assert.equal(r.unassigned, 180); // household opening 200 − driver's own unsent 20
  assert.equal(r.people.reduce((s, p) => s + p.balance, 0) + r.unassigned, r.family);
});

test('net worth counts the driver float once', () => {
  const nw = computeNetWorth(data, end);
  const line = (label) => nw.lines.find((x) => x.label === label).usd;
  assert.equal(line('Cash balance (from the ledger)'), 4370); // family cash less what the driver holds
  assert.equal(line('Floats held by drivers'), 70);           // 150 + 20 − 60 − 40
  assert.equal(nw.assets, 4440);                               // = family total, float counted once
});
