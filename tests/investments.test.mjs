// Tests for fixed-deposit figures (src/lib/investments.js), checked against
// the family's four bank statements (29-Nov-2026 screenshots).
// Run: node --test tests/investments.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoPriced, stockStatus, stockTotals, isStock, US_STOCKS, STOCKS_ON, exchangeOf, filterKey, filterGroups, DEPOSITS, termYears, maturityFigures, investmentTotals, principalByBank, NO_BANK, OTHER_BANKS, maturityAgeing, interestStatus, instalments, afterPayment, dueAtMaturity } from '../src/lib/investments.js';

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
  assert.deepEqual(investmentTotals(TD), { principal: 35382.44, interest: 1946.03, tax: 116.76, due: 37211.71, counted: 4, received: 0, receivable: 1829.27 });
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
    { principal: 12500, interest: 550, tax: 33, due: 10517, counted: 1, received: 0, receivable: 517 });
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
  assert.deepEqual(nextTerm(TD[2]), { principalUSD: 7963.72, start: '2027-03-28', maturity: '2028-03-28', interestPostedFor: '', interestPaidTo: '' });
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
  assert.deepEqual(rows[7], { bank: OTHER_BANKS, usd: 600, receivable: 0, count: 3, share: 600 / 5500 });
  assert.deepEqual(principalByBank([]), { total: 0, receivable: 0, rows: [] });
});

test('pie chart: interest receivable per bank = interest less tax not yet received, and ties to the screen total', () => {
  const list = [
    { institution: 'A', principalUSD: 10000, ratePct: 6, taxPct: 6, start: '2026-01-01', maturity: '2027-01-01' },
    { institution: 'A', principalUSD: 5000, ratePct: 4, taxPct: 0, start: '2026-01-01', maturity: '2027-01-01' },
    { institution: 'B', principalUSD: 2000, ratePct: 5, taxPct: 14, start: '2026-01-01', maturity: '2027-01-01' },
    { institution: 'B', principalUSD: 1000 } // no rate or dates: principal counted, no income
  ];
  const { receivable, rows } = principalByBank(list);
  assert.deepEqual(rows.map((r) => [r.bank, r.usd, r.receivable]), [['A', 15000, 764], ['B', 3000, 86]]);
  const tot = investmentTotals(list);
  assert.equal(receivable, 850);
  assert.equal(receivable, tot.receivable);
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
  assert.deepEqual(a.rows.map((r) => [r.key, r.count, r.usd, r.receivable]), [
    ['matured', 1, 100, 0], ['d30', 2, 500, 0], ['d90', 1, 400, 0], ['d180', 1, 500, 0],
    ['d365', 1, 600, 33.84], ['over', 1, 700, 0], ['none', 1, 800, 0]
  ]);
  assert.deepEqual([a.count, a.total, a.receivable], [8, 3600, 33.84]);
  // empty time bands stay on the list as nil; "Matured" and "No maturity date" only when used
  const one = maturityAgeing([inv('2027-01-01', 1000)], '2026-12-10');
  assert.deepEqual(one.rows.map((r) => [r.key, r.count]), [['d30', 1], ['d90', 0], ['d180', 0], ['d365', 0], ['over', 0]]);
  assert.deepEqual(maturityAgeing([], '2026-12-10').count, 0);
});

// ---------- interest receivable, and interest paid monthly ----------
// A bond of $100,000 at 7% for one year, 6% tax: $7,000 − $420 = $6,580 for the term.
const BOND = { name: 'Bond', principalUSD: 100000, ratePct: 7, taxPct: 6, start: '2026-06-15', maturity: '2027-06-15', interestPaid: 'Monthly', atMaturity: 'Close' };

test('interest starts as receivable; paid at maturity it is received in one payment', () => {
  const td = { principalUSD: 10000, ratePct: 5.5, taxPct: 6, start: '2026-01-14', maturity: '2027-01-14', atMaturity: 'Close' };
  let st = interestStatus(td, '2026-12-10');
  assert.deepEqual([st.net, st.received, st.receivable, st.paid, st.count, st.dueNow], [517, 0, 517, 0, 1, false]);
  assert.deepEqual(st.next, { date: '2027-01-14', amount: 517, last: true });
  assert.equal(interestStatus(td, '2027-01-14').dueNow, true);                    // due on the maturity date
  assert.deepEqual(afterPayment(td, st.next), { interestPostedFor: '2027-01-14' });
  st = interestStatus({ ...td, interestPostedFor: '2027-01-14' }, '2027-01-20');   // recorded: nothing left receivable
  assert.deepEqual([st.received, st.receivable, st.next, st.dueNow], [517, 0, null, false]);
  assert.equal(dueAtMaturity(td), 10517);
  assert.equal(interestStatus({ principalUSD: 1000 }, '2026-12-10'), null);        // no rate or dates
});

test('monthly interest: twelve equal payments, the last takes the cents and falls on maturity', () => {
  const all = instalments(BOND);
  assert.equal(all.length, 12);
  assert.deepEqual(all[0], { date: '2026-07-15', amount: 548.33, last: false });
  assert.deepEqual(all[11], { date: '2027-06-15', amount: 548.37, last: true });
  assert.equal(Math.round(all.reduce((s, i) => s + i.amount, 0) * 100) / 100, 6580); // adds up to the term's interest exactly
  assert.deepEqual(instalments({ ...BOND, interestPaid: 'At the end of the term' }), []);
  assert.equal(dueAtMaturity(BOND), 100548.37);                                     // principal + the last month's interest
});

test('monthly interest: received up to a date; the rest stays receivable; the next one is due on its day', () => {
  let st = interestStatus(BOND, '2026-07-14');
  assert.deepEqual([st.received, st.receivable, st.paid, st.count, st.dueNow], [0, 6580, 0, 12, false]);
  assert.equal(interestStatus(BOND, '2026-07-15').dueNow, true);
  // six payments already received (typed in the form, or recorded month by month)
  const six = { ...BOND, interestPaidTo: '2026-12-15' };
  st = interestStatus(six, '2026-12-20');
  assert.deepEqual([st.received, st.receivable, st.paid, st.dueNow], [3289.98, 3290.02, 6, false]);
  assert.deepEqual(st.next, { date: '2027-01-15', amount: 548.33, last: false });
  assert.deepEqual(afterPayment(six, st.next), { interestPaidTo: '2027-01-15' });  // recording moves the date on one month
  // the bank credits each month by itself: without recording anything, the receivable falls as the dates come
  st = interestStatus(BOND, '2026-12-20');
  assert.deepEqual([st.received, st.receivable, st.paid], [3289.98, 3290.02, 6]);
  assert.deepEqual(st.post, { date: '2026-12-15', amount: 548.33, last: false });  // the latest one not in the ledger yet
  assert.equal(st.dueNow, true);
  assert.equal(interestStatus({ ...BOND, interestPaidTo: '2026-12-15' }, '2026-12-20').dueNow, false); // once recorded: nothing to record
  // the last payment closes the term
  const eleven = { ...BOND, interestPaidTo: '2027-05-15' };
  st = interestStatus(eleven, '2027-06-14');
  assert.deepEqual([st.receivable, st.next.amount, st.next.last, st.dueNow], [548.37, 548.37, true, false]);
  st = interestStatus(eleven, '2027-06-15');
  assert.deepEqual([st.receivable, st.next, st.post.amount, st.post.last, st.dueNow], [0, null, 548.37, true, true]);
  assert.deepEqual(afterPayment(eleven, st.post), { interestPaidTo: '2027-06-15', interestPostedFor: '2027-06-15' });
  // auto-renew after monthly interest: the same principal again (the interest was paid out), nothing recorded yet
  assert.deepEqual(afterPayment({ ...eleven, atMaturity: 'Auto-renew' }, st.post),
    { interestPaidTo: '', interestPostedFor: '', principalUSD: 100000, start: '2027-06-15', maturity: '2028-06-15' });
  // totals and the pie follow: received and receivable add up to the term's interest
  const tot = investmentTotals([six], '2026-12-20');
  assert.deepEqual([tot.received, tot.receivable, tot.due], [3289.98, 3290.02, 100548.37]);
  assert.equal(principalByBank([six], 8, '2026-12-20').receivable, 3290.02);
  assert.equal(principalByBank([BOND], 8, '2027-03-20').receivable, 1645.03); // three more months have come: 9 received, 3 to come
  assert.equal(maturityAgeing([six], '2026-12-20').receivable, 3290.02);
});

test('Chief Bank and the Botum Sakor bond pay monthly unless the form says otherwise', () => {
  const base = { principalUSD: 100000, ratePct: 7, taxPct: 6, start: '2026-06-15', maturity: '2027-06-15' };
  const bond = { ...base, institution: 'Botum Sakor Energy Co., Ltd. (bond)' };
  const chief = { ...base, institution: 'Chief (Cambodia) Commercial Bank Plc.' };
  const wing = { ...base, institution: 'Wing Bank (Cambodia) Plc.' };
  assert.equal(interestStatus(bond, '2026-12-20').receivable, 3290.02);   // six months received, six to come
  assert.equal(interestStatus(chief, '2026-12-20').receivable, 3290.02);
  assert.equal(interestStatus(wing, '2026-12-20').receivable, 6580);      // paid at the end of the term
  assert.equal(interestStatus({ ...chief, interestPaid: 'At the end of the term' }, '2026-12-20').receivable, 6580); // the form wins
  assert.equal(interestStatus({ ...wing, interestPaid: 'Monthly' }, '2026-12-20').receivable, 3290.02);
});

test('US stocks: one slice of their own, no interest, no maturity date', () => {
  const apple = { category: 'US Stock', symbol: 'AAPL', shares: 10, principalUSD: 2000, institution: '', maturity: '' };
  const list = [apple, { ...apple, symbol: 'MSFT', principalUSD: 1000 }, { category: 'Fixed Deposit', institution: 'ACLEDA Bank Plc.', principalUSD: 4000 }];
  assert.equal(isStock(apple), true);
  assert.equal(isStock(list[2]), false);
  assert.deepEqual(principalByBank(list).rows.map((r) => [r.bank, r.usd]), [['ACLEDA Bank Plc.', 4000], [US_STOCKS, 3000]]);
  assert.equal(interestStatus(apple, '2026-12-20'), null);
  const tot = investmentTotals(list, '2026-12-20');
  assert.deepEqual([tot.principal, tot.receivable], [7000, 0]);
  assert.equal(maturityAgeing(list, '2026-12-20').rows.find((r) => r.key === 'none').usd, 7000);
});

test('Stocks: the exchange decides the filter group and the pie slice', () => {
  const dep = { category: 'Fixed Deposit', institution: 'ACLEDA Bank Plc.', principalUSD: 4000 };
  const aapl = { category: 'US Stock', symbol: 'AAPL', exchange: 'Nasdaq', principalUSD: 2000 };
  const pas = { category: 'CSX Equity', symbol: 'PAS', principalUSD: 500 };        // no exchange chosen: CSX
  const old = { category: 'US Stock', symbol: 'KO', principalUSD: 300 };           // saved before the exchange box
  assert.deepEqual([dep, aapl, pas, old].map(exchangeOf), ['', 'Nasdaq', 'CSX', '']);
  assert.deepEqual([dep, aapl, pas, old].map(filterKey), [DEPOSITS, 'Nasdaq', 'CSX', 'Other exchange']);
  assert.deepEqual(filterGroups([old, aapl, pas, dep]), [DEPOSITS, 'CSX', 'Nasdaq', 'Other exchange']);
  assert.deepEqual(filterGroups([dep]), [DEPOSITS]);
  assert.deepEqual(principalByBank([dep, aapl, pas, old]).rows.map((r) => [r.bank, r.usd]),
    [['ACLEDA Bank Plc.', 4000], [STOCKS_ON + 'Nasdaq', 2000], [STOCKS_ON + 'CSX', 500], [US_STOCKS, 300]]);
});

test('Stock prices: automatic for US exchanges, typed for CSX; value and gain or loss', () => {
  const prices = { AAPL: { price: 250, currency: 'USD', at: '2026-12-18' }, PAS: { price: 9, currency: 'USD' } };
  const aapl = { category: 'US Stock', symbol: 'aapl', exchange: 'Nasdaq', shares: 10, principalUSD: 2000, priceUSD: 1 };
  const pas = { category: 'CSX Equity', symbol: 'PAS', shares: 100, principalUSD: 400, priceUSD: 3.5 };
  const ko = { category: 'US Stock', symbol: 'KO', exchange: 'NYSE', shares: 5, principalUSD: 300 };
  assert.deepEqual([aapl, pas, ko, { category: 'Bond' }].map(autoPriced), [true, false, true, false]);
  const a = stockStatus(aapl, prices);
  assert.deepEqual([a.price, a.source, a.at, a.value, a.gain, a.gainPct], [250, 'auto', '2026-12-18', 2500, 500, 25]); // automatic wins over typed
  const p = stockStatus(pas, prices);
  assert.deepEqual([p.price, p.source, p.value, p.gain, p.gainPct], [3.5, 'typed', 350, -50, -12.5]);     // CSX: typed only
  const k = stockStatus(ko, prices);
  assert.deepEqual([k.price, k.source, k.value, k.gain], [0, '', null, null]);                            // no price yet
  assert.equal(stockStatus({ ...aapl, shares: '' }, prices).value, null);                                 // no shares: no value
  assert.equal(stockStatus({ ...aapl, priceUSD: '' }, { AAPL: { price: 250, currency: 'EUR' } }).price, 0); // not in dollars: not used
  assert.equal(stockStatus({ category: 'Fixed Deposit' }, prices), null);
  assert.deepEqual(stockTotals([aapl, pas, ko, { category: 'Bond', principalUSD: 9 }], prices), { count: 2, cost: 2400, value: 2850, gain: 450, missing: 1 });
});
