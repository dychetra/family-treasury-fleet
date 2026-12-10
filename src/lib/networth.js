// =====================================================================
// networth.js — what the family has, what it owes, and the difference,
// at the end of a chosen date. Everything in USD; a KHR amount uses the
// rate passed in (today's household rate) and the page says so.
//
// HAVE (assets)
//   - each account's balance on the date (accounts.js), or, when no
//     accounts are set up yet, the cash balance worked out from the ledger
//   - money handed to drivers as floats and not yet spent
//   - investments at principal (start date on or before the date)
//   - property and vehicles at the estimated value typed in (if any)
// OWE (liabilities)
//   - each loan at the balance last typed in (start date on or before the date)
// Values typed in by hand (investments, property, vehicles, loans) are
// what was recorded — not a market valuation — and the page says so.
// =====================================================================
import { accountBalance } from './accounts.js';
import { entryUSD } from './data.js';
import { isFloatGiven, isFloatReturn } from './floats.js';

const toUSD = (amount, currency, fx) => (currency === 'KHR' ? (Number(amount) || 0) / (fx || 1) : Number(amount) || 0);

export function computeNetWorth(data, asOf) {
  const fx = data.fxRate;
  const lines = [];
  const add = (group, kind, label, usd, note = '') => lines.push({ group, kind, label, usd, note });
  const upTo = (data.transactions || []).filter((x) => (x.date || '') <= asOf);
  const driverIds = new Set((data.users || []).filter((u) => u.role === 'Driver').map((u) => u.id));

  // ---- cash and bank ----
  const accounts = (data.accounts || []).filter((a) => (a.openingDate || '') <= asOf);
  if (accounts.length) {
    for (const a of accounts) {
      add('asset', 'Accounts', a.name, toUSD(accountBalance(a, data.transactions || [], asOf), a.currency, fx), a.currency === 'KHR' ? 'KHR' : '');
    }
  }
  // ---- floats still held by drivers ----
  const sumIf = (f) => upTo.filter((x) => driverIds.has(x.memberId) && f(x)).reduce((s, x) => s + entryUSD(x, fx), 0);
  const float = sumIf(isFloatGiven) - sumIf((x) => x.type === 'expense') - sumIf(isFloatReturn); // given − spent − handed back
  if (!accounts.length) {
    // No accounts yet: openings + income − spending from the ledger. That
    // figure already includes cash the drivers are holding (handing a float
    // over is not spending), so their float is taken out here and shown on
    // its own line below — otherwise it would be counted twice.
    const openings = Object.values(data.openingByMember || {}).reduce((s, v) => s + (Number(v) || 0), 0);
    const cash = (Number(data.openingBalanceUSD) || 0) + openings
      + upTo.filter((x) => x.type === 'income').reduce((s, x) => s + entryUSD(x, fx), 0)
      - upTo.filter((x) => x.type === 'expense').reduce((s, x) => s + entryUSD(x, fx), 0)
      - float;
    add('asset', 'Accounts', 'Cash balance (from the ledger)', cash, 'ledger');
  }
  if (Math.abs(float) >= 0.005) add('asset', 'Accounts', 'Floats held by drivers', float);

  // ---- investments, property, vehicles ----
  for (const i of data.investments || []) {
    if (i.start && i.start > asOf) continue;
    // the bank / issuer first, then the certificate number (the name box holds the certificate number)
    add('asset', 'Investments', [i.institution, i.name].filter(Boolean).join(' · ') || '—', Number(i.principalUSD) || 0, 'principal');
  }
  for (const p of data.properties || []) if (Number(p.valueUSD) > 0) add('asset', 'Property', p.name || '—', Number(p.valueUSD), 'estimate');
  for (const v of data.vehicles || []) if (Number(v.valueUSD) > 0) add('asset', 'Vehicles', v.plate || v.model || '—', Number(v.valueUSD), 'estimate');

  // ---- loans ----
  for (const l of data.loans || []) {
    if (l.startDate && l.startDate > asOf) continue;
    add('liability', 'Loans', l.lender || '—', toUSD(l.balance, l.currency, fx), l.balanceDate ? 'as of ' + l.balanceDate : '');
  }

  const assets = lines.filter((l) => l.group === 'asset').reduce((s, l) => s + l.usd, 0);
  const liabilities = lines.filter((l) => l.group === 'liability').reduce((s, l) => s + l.usd, 0);
  // Round to cents so a stored snapshot matches what was shown.
  const r2 = (v) => Math.round(v * 100) / 100;
  return { lines, assets: r2(assets), liabilities: r2(liabilities), net: r2(assets - liabilities), asOf, fx };
}
