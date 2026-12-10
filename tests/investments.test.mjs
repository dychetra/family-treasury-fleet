// Tests for fixed-deposit figures (src/lib/investments.js), checked against
// the family's four bank statements (29-Nov-2026 screenshots).
// Run: node --test tests/investments.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { termYears, maturityFigures, investmentTotals, principalByBank, NO_BANK, OTHER_BANKS, maturityAgeing } from '../src/lib/investments.js';

// The four term deposits, 5.5% p.a., 6% tax on interest, 12 months.
const TD = [
  { name: 'TD …778', principalUSD: 11500, ratePct: 5.5, taxPct: 6, start: '2026-01-14', maturity: '2027-01-14' },
  { name: 'TD …744', principalUSD: 10000, ratePct: 5.5, taxPct: 6, start: '2026-01-14', maturity: '2027-01-14' },
  { name: 'TD …483', principalUSD: 7572.24, ratePct: 5.5, taxPct: 6, start: '2026-03-28', maturity: '2027-03-28' },
  { name: 'TD …470', principalUSD: 6310.2, ratePct: 5.5, taxPct: 6, start: '2026-03-28', maturity: '2027-03-28' }
];

test('each deposit matches the bank statement to the cent', () => {
  const want = [
    { interest: 632.5, tax: 37.95, net: 12094.55 },
    { interest: 550, tax: 33, net: 10517 },
    { interest: 416.47, tax: 24.99, net: 7963.72 },
    { interest: 347.06, tax: 20.82, net: 6636.44 }
  ];
  TD.forEach((td, i) => {
    const f = maturityFigures(td);
    assert.equal(f.interest, want[i].interest, td.name + ' interest');
    assert.equal(f.tax, want[i].tax, td.name + ' tax');
    assert.equal(f.net, want[i].net, td.name + ' due');
  });
});

test('totals of the four', () => {
  assert.deepEqual(investmentTotals(TD), { principal: 35382.44, interest: 1946.03, tax: 116.76, due: 37211.71, counted: 4 });
});

test('term: 12 months is exactly one year; 6 months half; odd dates by days', () => {
  assert.equal(termYears('2026-01-14', '2027-01-14'), 1);
  assert.equal(termYears('2026-03-28', '2026-09-28'), 0.5);
  assert.equal(termYears('2026-01-01', '2026-01-31'), 30 / 365);
  assert.equal(termYears('2027-01-14', '2026-01-14'), 0); // maturity before start
  assert.equal(termYears('', '2026-01-14'), 0);
});

test('no tax set: tax is 0; missing figures: nothing worked out, principal still counted', () => {
  assert.deepEqual(maturityFigures({ principalUSD: 1000, ratePct: 5, start: '2026-01-01', maturity: '2027-01-01' }),
    { principal: 1000, years: 1, interest: 50, tax: 0, net: 1050 });
  assert.equal(maturityFigures({ principalUSD: 1000, ratePct: 5 }), null);
  assert.equal(maturityFigures({ principalUSD: 1000, start: '2026-01-01', maturity: '2027-01-01' }), null);
  assert.deepEqual(investmentTotals([{ principalUSD: 2500, category: 'CSX Equity' }, TD[1]]),
    { principal: 12500, interest: 550, tax: 33, due: 10517, counted: 1 });
});

import { remindDaysOf, daysToMaturity, remindNow, pushDue, interestIncome, readyToRecord, nextTerm } from '../src/lib/investments.js';

test('interest income after tax', () => {
  assert.equal(interestIncome(TD[0]), 594.55);   // 632.50 − 37.95
  assert.equal(interestIncome(TD[2]), 391.48);   // 416.47 − 24.99
  assert.equal(interestIncome({ principalUSD: 1 }), null);
});

test('reminders: from the chosen days before up to the day; phone on chosen day, 7, 1 and 0', () => {
  const td = { ...TD[0], remindDays: '14' };     // matures 2027-01-14
  assert.equal(remindDaysOf(td), 14);
  assert.equal(remindDaysOf(TD[0]), 30);           // not set → 30
  assert.equal(daysToMaturity(td, '2026-12-31'), 14);
  assert.equal(remindNow(td, '2026-12-30'), false); // 15 days out
  assert.equal(remindNow(td, '2026-12-31'), true);
  assert.equal(remindNow(td, '2027-01-14'), true);
  assert.equal(remindNow(td, '2027-01-15'), false); // matured
  const pushDays = ['2026-12-31', '2027-01-07', '2027-01-13', '2027-01-14'];
  for (let d = '2026-12-25'; d <= '2027-01-16'; d = new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10)) {
    assert.equal(pushDue(td, d), pushDays.includes(d), d);
  }
});

test('record interest once, at or after maturity', () => {
  assert.equal(readyToRecord(TD[0], '2027-01-13'), false);
  assert.equal(readyToRecord(TD[0], '2027-01-14'), true);
  assert.equal(readyToRecord({ ...TD[0], interestPostedFor: '2027-01-14' }, '2027-01-20'), false);
});

test('auto-renew: next term starts at maturity with principal + interest − tax', () => {
  assert.deepEqual(nextTerm(TD[2]), { principalUSD: 7963.72, start: '2027-03-28', maturity: '2028-03-28', interestPostedFor: '' });
  assert.equal(nextTerm({ principalUSD: 100, ratePct: 5, start: '2026-08-31', maturity: '2027-02-28' }).maturity, '2027-08-28'); // day kept from maturity
});

test('pie chart: principal added up per bank, largest first, shares add to 1', () => {
  const { total, rows } = principalByBank([
    { institution: 'ACLEDA Bank Plc.', principalUSD: 3000 },
    { institution: 'Wing Bank (Cambodia) Plc.', principalUSD: 5000 },
    { institution: 'ACLEDA Bank Plc.', principalUSD: '1000' },
    { institution: '', principalUSD: 1000 },          // no bank chosen
    { institution: 'Hattha Bank Plc.', principalUSD: 0 } // nothing held: left out
  ]);
  assert.equal(total, 10000);
  assert.deepEqual(rows.map((r) => [r.bank, r.usd]), [['Wing Bank (Cambodia) Plc.', 5000], ['ACLEDA Bank Plc.', 4000], [NO_BANK, 1000]]);
  assert.deepEqual(rows.map((r) => r.share), [0.5, 0.4, 0.1]);
});

test('pie chart: more than 8 banks, the smallest are added together as "Other banks"', () => {
  const list = Array.from({ length: 10 }, (_, i) => ({ institution: 'Bank ' + i, principalUSD: (10 - i) * 100 }));
  const { total, rows } = principalByBank(list);
  assert.equal(rows.length, 8);
  assert.equal(total, 5500);
  assert.deepEqual(rows[7], { bank: OTHER_BANKS, usd: 600, income: 0, count: 3, share: 600 / 5500 });
  assert.deepEqual(principalByBank([]), { total: 0, income: 0, rows: [] });
});

test('pie chart: net interest income per bank = interest less tax, and ties to the screen total', () => {
  const list = [
    { institution: 'A', principalUSD: 10000, ratePct: 6, taxPct: 6, start: '2026-01-01', maturity: '2027-01-01' },
    { institution: 'A', principalUSD: 5000, ratePct: 4, taxPct: 0, start: '2026-01-01', maturity: '2027-01-01' },
    { institution: 'B', principalUSD: 2000, ratePct: 5, taxPct: 14, start: '2026-01-01', maturity: '2027-01-01' },
    { institution: 'B', principalUSD: 1000 } // no rate or dates: principal counted, no income
  ];
  const { income, rows } = principalByBank(list);
  assert.deepEqual(rows.map((r) => [r.bank, r.usd, r.income]), [['A', 15000, 764], ['B', 3000, 86]]);
  const tot = investmentTotals(list);
  assert.equal(income, 850);
  assert.equal(income, Math.round((tot.interest - tot.tax) * 100) / 100);
});

test('maturity ageing: each holding falls in one band by days left, and the bands add up', () => {
  const inv = (maturity, usd, extra) => ({ principalUSD: usd, maturity, ...extra });
  const list = [
    inv('2026-12-09', 100),                     // yesterday: matured
    inv('2026-12-10', 200),                     // today: 0 days
    inv('2027-01-09', 300),                     // 30 days
    inv('2027-01-10', 400),                     // 31 days
    inv('2027-06-08', 500),                     // 180 days
    inv('2027-12-10', 600, { ratePct: 6, taxPct: 6, start: '2026-12-10' }), // 365 days, one year of interest
    inv('2027-12-11', 700),                     // 366 days
    inv('', 800),                               // no date
    inv('2027-01-01', 0)                        // nothing held: left out
  ];
  const a = maturityAgeing(list, '2026-12-10');
  assert.deepEqual(a.rows.map((r) => [r.key, r.count, r.usd, r.income]), [
    ['matured', 1, 100, 0], ['d30', 2, 500, 0], ['d90', 1, 400, 0], ['d180', 1, 500, 0],
    ['d365', 1, 600, 33.84], ['over', 1, 700, 0], ['none', 1, 800, 0]
  ]);
  assert.deepEqual([a.count, a.total, a.income], [8, 3600, 33.84]);
  // empty time bands stay on the list as nil; "Matured" and "No maturity date" only when used
  const one = maturityAgeing([inv('2027-01-01', 1000)], '2026-12-10');
  assert.deepEqual(one.rows.map((r) => [r.key, r.count]), [['d30', 1], ['d90', 0], ['d180', 0], ['d365', 0], ['over', 0]]);
  assert.deepEqual(maturityAgeing([], '2026-12-10').count, 0);
});
