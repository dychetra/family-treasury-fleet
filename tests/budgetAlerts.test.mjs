// Budget alerts (src/lib/budgetAlerts.js). Run: node --test tests/budgetAlerts.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { budgetAlerts } from '../src/lib/budgetAlerts.js';

const fx = 4000;
const e = (cat, amount, currency = 'USD', date = '2026-11-10') => ({ type: 'expense', category: cat, amount, currency, fxRate: fx, date });
const tx = [
  e('Groceries & Dining', 300), e('Groceries & Dining', 268000, 'KHR'), // 300 + 67 = 367
  e('Fuel & EV Charging', 245),                                          // over 200 by 45
  e('Health', 50),                                                       // 50 of 400: fine
  e('Groceries & Dining', 999, 'USD', '2026-10-30'),                     // October: not counted
  { type: 'transfer', category: 'Float / Advance', amount: 500, currency: 'USD', fxRate: fx, date: '2026-11-11' }
];
const budgets = { 'Groceries & Dining': 400, 'Fuel & EV Charging': 200, Health: 400, Tax: 0 };

test('flags 80 % and over, worst first, with days left', () => {
  const a = budgetAlerts(tx, budgets, '2026-11', fx, '2026-11-24');
  assert.deepEqual(a.map((r) => r.cat), ['Fuel & EV Charging', 'Groceries & Dining']);
  assert.equal(a[0].over, 45);
  assert.ok(Math.abs(a[1].pct - 367 / 400) < 1e-9); // 91.75 %
  assert.equal(a[1].daysLeft, 6);                    // 25..30 Nov
});
test('past month: 0 days left; nothing flagged when under 80 %', () => {
  assert.equal(budgetAlerts(tx, budgets, '2026-11', fx, '2026-12-03')[0].daysLeft, 0);
  assert.deepEqual(budgetAlerts(tx, { Health: 400 }, '2026-11', fx, '2026-11-24'), []);
  assert.deepEqual(budgetAlerts(tx, {}, '2026-11', fx, '2026-11-24'), []);
});
