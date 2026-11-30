// Tests for fixed-deposit figures (src/lib/investments.js), checked against
// the family's four bank statements (29-Nov-2026 screenshots).
// Run: node --test tests/investments.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { termYears, maturityFigures, investmentTotals } from '../src/lib/investments.js';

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
