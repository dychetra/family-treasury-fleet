// Savings goals (src/lib/goals.js), worked by hand. Run: node --test tests/goals.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalStatus } from '../src/lib/goals.js';

const goal = (o) => ({ name: 'School fees', targetUSD: 3000, startDate: '2026-09-01', targetDate: '2027-08-31', entries: [], ...o });

test('half way through the time, a quarter saved: behind, with the monthly amount to catch up', () => {
  // 1-Sep-2026 to 31-Aug-2027; today 1-Mar-2027 = 181 of 364 days gone (~49.7 %)
  const s = goalStatus(goal({ entries: [{ amountUSD: 500 }, { amountUSD: 250 }] }), '2027-03-01');
  assert.equal(s.saved, 750);
  assert.equal(s.left, 2250);
  assert.equal(s.monthsLeft, 6);                 // Mar, Apr, May, Jun, Jul, Aug
  assert.equal(s.perMonth, 375);                 // 2,250 / 6
  assert.ok(Math.abs(s.expected - 3000 * 181 / 364) < 0.01);
  assert.equal(s.onTrack, false);
  assert.equal(s.pct, 0.25);
});
test('on track, done, and late', () => {
  assert.equal(goalStatus(goal({ entries: [{ amountUSD: 1600 }] }), '2027-03-01').onTrack, true);
  const done = goalStatus(goal({ entries: [{ amountUSD: 3200 }] }), '2027-03-01');
  assert.equal(done.done, true); assert.equal(done.left, 0); assert.equal(done.perMonth, 0); assert.equal(done.pct, 1);
  const late = goalStatus(goal({ entries: [{ amountUSD: 100 }] }), '2027-09-15');
  assert.equal(late.late, true); assert.equal(late.monthsLeft, 0); assert.equal(late.perMonth, 2900);
});
test('due later this month counts as one month', () => {
  assert.equal(goalStatus(goal({ targetDate: '2026-11-30' }), '2026-11-29').monthsLeft, 1);
  assert.equal(goalStatus(goal({ targetDate: '2026-12-10' }), '2026-11-29').monthsLeft, 1); // only December left
});
