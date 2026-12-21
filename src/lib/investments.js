// =====================================================================
// investments.js — what a fixed deposit pays at maturity.
//
// Banks here pay simple interest for the term and withhold tax on the
// interest (6% in Cambodia on resident term deposits). Each step is
// rounded to the cent, the way the bank's statement shows it:
//   interest = principal × rate × term (years)
//   tax      = interest × tax %
//   due      = principal + interest − tax
// Checked against the family's four bank statements (tests/investments.test.mjs).
// =====================================================================

// A US stock has a symbol and a number of shares; no interest and no maturity date.
export const isStock = (inv) => inv?.category === 'US Stock' || inv?.category === 'CSX Equity';
// The exchange a stock is traded on: the one chosen in the form; a 'CSX Equity' with none chosen is on the CSX.
export const EXCHANGES = ['CSX', 'Nasdaq', 'NYSE', 'Other exchange'];
export const exchangeOf = (inv) => !isStock(inv) ? '' : String(inv.exchange || '') || (inv.category === 'CSX Equity' ? 'CSX' : '');
// ---------- stock prices ----------
// A stock whose price is looked up automatically: one with a symbol on a US
// exchange. CSX and 'Other exchange' have no price feed: the price is typed.
export const autoPriced = (inv) => isStock(inv) && !!String(inv.symbol || '').trim() && exchangeOf(inv) !== 'CSX' && exchangeOf(inv) !== 'Other exchange';
// Where one stock stands (null if it is not a stock):
//   price   per share now: the automatic one (USD only), or else the one typed in the form
//   source  'auto' | 'typed' | ''      at  the automatic price's date
//   value   shares x price             gain  value - amount invested (null without shares or price)
export function stockStatus(inv, prices) {
  if (!isStock(inv)) return null;
  const q = autoPriced(inv) ? prices?.[String(inv.symbol).toUpperCase()] : null;
  const auto = q && q.currency === 'USD' && Number(q.price) > 0 ? Number(q.price) : 0;
  const typed = Number(inv.priceUSD) > 0 ? Number(inv.priceUSD) : 0;
  const price = auto || typed;
  const shares = Number(inv.shares) > 0 ? Number(inv.shares) : 0;
  const cost = Number(inv.principalUSD) || 0;
  const value = price && shares ? round2(price * shares) : null;
  const gain = value === null ? null : round2(value - cost);
  return { price, source: auto ? 'auto' : typed ? 'typed' : '', at: auto ? q.at || '' : '', shares, cost, value, gain,
    gainPct: gain !== null && cost > 0 ? Math.round((gain / cost) * 1000) / 10 : null };
}
// All stocks that have a market value: what was paid, what they are worth, the difference.
export function stockTotals(list, prices) {
  const out = { count: 0, cost: 0, value: 0, gain: 0, missing: 0 };
  for (const inv of list || []) {
    const st = stockStatus(inv, prices);
    if (!st) continue;
    if (st.value === null) { out.missing++; continue; }
    out.count++; out.cost = round2(out.cost + st.cost); out.value = round2(out.value + st.value); out.gain = round2(out.gain + st.gain);
  }
  return out;
}

// The list filter: which group a holding belongs to, and the groups that have something in them.
export const DEPOSITS = 'Deposits & bonds';
export const filterKey = (inv) => !isStock(inv) ? DEPOSITS : exchangeOf(inv) || 'Other exchange';
export function filterGroups(list) {
  const have = new Set((list || []).map(filterKey));
  return [DEPOSITS, ...EXCHANGES].filter((k) => have.has(k));
}

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

const parse = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? { y: +m[1], m: +m[2], d: +m[3], t: Date.UTC(+m[1], +m[2] - 1, +m[3]) } : null;
};

// The term in years. Same day of the month → whole months ÷ 12 (12 months = 1.0
// exactly, as the bank counts it); otherwise days ÷ 365.
export function termYears(start, maturity) {
  const a = parse(start), b = parse(maturity);
  if (!a || !b || b.t <= a.t) return 0;
  if (a.d === b.d) return ((b.y - a.y) * 12 + (b.m - a.m)) / 12;
  return (b.t - a.t) / 86400000 / 365;
}

// One holding's figures at maturity, or null if principal, rate or dates are missing.
export function maturityFigures(inv) {
  const principal = Number(inv?.principalUSD) || 0;
  const rate = Number(inv?.ratePct) || 0;
  const years = termYears(inv?.start, inv?.maturity);
  if (!(principal > 0) || !(rate > 0) || !(years > 0)) return null;
  const interest = round2(principal * (rate / 100) * years);
  const tax = round2(interest * ((Number(inv?.taxPct) || 0) / 100));
  return { principal, years, interest, tax, net: round2(principal + interest - tax) };
}

// Totals for the list: principal of all holdings, and interest / tax / amount
// due over the ones that have the figures.
export function investmentTotals(list, today) {
  const out = { principal: 0, interest: 0, tax: 0, due: 0, counted: 0, received: 0, receivable: 0 };
  for (const inv of list || []) {
    out.principal = round2(out.principal + (Number(inv.principalUSD) || 0));
    const f = maturityFigures(inv);
    if (!f) continue;
    const st = interestStatus(inv, today);
    out.interest = round2(out.interest + f.interest);
    out.tax = round2(out.tax + f.tax);
    out.due = round2(out.due + dueAtMaturity(inv));
    out.received = round2(out.received + st.received);
    out.receivable = round2(out.receivable + st.receivable);
    out.counted++;
  }
  return out;
}

// ---------- reminders and maturity ----------

// How many days before maturity to start reminding (chosen per holding; 30 if not set).
export const remindDaysOf = (inv) => Number(inv?.remindDays) > 0 ? Number(inv.remindDays) : 30;

// Whole days from today to the maturity date (negative = already matured), or null.
export function daysToMaturity(inv, today) {
  const a = parse(today), b = parse(inv?.maturity);
  return a && b ? Math.round((b.t - a.t) / 86400000) : null;
}

// Show it in the reminder pop-up: from the chosen number of days before, up to the day.
export function remindNow(inv, today) {
  const n = daysToMaturity(inv, today);
  return n !== null && n >= 0 && n <= remindDaysOf(inv);
}

// Send a phone notification today? On the chosen day, a week before, the day
// before and on the day itself — not every day.
export function pushDue(inv, today) {
  const n = daysToMaturity(inv, today);
  return n !== null && n >= 0 && new Set([remindDaysOf(inv), 7, 1, 0]).has(n);
}

// Interest income after tax for the term (null if the figures are missing).
export function interestIncome(inv) {
  const f = maturityFigures(inv);
  return f ? round2(f.interest - f.tax) : null;
}

// Has the interest of the current term been recorded in the ledger?
export const interestRecorded = (inv) => !!inv?.maturity && inv.interestPostedFor === inv.maturity;

// Interest is due and not recorded yet → show "Record interest received".
// At maturity for most holdings; every month for one that pays monthly.
export const readyToRecord = (inv, today) => !!interestStatus(inv, today)?.dueNow;

// ---------- interest receivable, and interest paid every month ----------
// Interest starts as RECEIVABLE: money the bank owes but has not paid yet.
// It becomes income only when it is recorded as received (a ledger entry).
//   - "At the end of the term" (most deposits): one payment, on the maturity date.
//   - "Monthly" (for example a bond, or a monthly-interest deposit): the
//     term's interest after tax is split into equal payments, one a month
//     on the start date's day, the last one on the maturity date (it
//     takes the cents left over). The principal comes back on its own.
// A monthly payment is credited by the bank on its date without anyone
// doing anything, so it counts as RECEIVED as soon as its date has come:
// the receivable goes down by itself, month by month.
// Recording a payment is a separate, optional step that puts it in the
// ledger as income. "Interest recorded in the ledger up to" (interestPaidTo)
// is the date of the last payment recorded; "Record interest received"
// offers the latest payment that has come and is not in the ledger yet.
// Which holdings pay monthly: the choice in the form ("Monthly" / "At the end
// of the term"); when nothing is chosen, the issuers the family knows pay
// monthly — Chief Bank and the Botum Sakor bond — are taken as monthly.
export const MONTHLY_ISSUERS = /^(Chief \(Cambodia\)|Botum Sakor)/;
export const paysMonthly = (inv) => inv?.interestPaid === 'Monthly'
  || (!inv?.interestPaid && MONTHLY_ISSUERS.test(String(inv?.institution || '')));

// The monthly payments of the term: [{ date, amount, last }]. Empty unless it pays monthly.
export function instalments(inv) {
  const net = interestIncome(inv);
  if (!paysMonthly(inv) || !(net > 0)) return [];
  const dates = [];
  for (let k = 1; k <= 600; k++) {
    const d = addMonthsIso(inv.start, k);
    if (d >= inv.maturity) break;
    dates.push(d);
  }
  dates.push(inv.maturity);
  const each = round2(net / dates.length);
  return dates.map((date, i) => {
    const last = i === dates.length - 1;
    return { date, amount: last ? round2(net - each * (dates.length - 1)) : each, last };
  });
}

// Where one holding's interest stands (null if the figures are missing):
//   net         interest for the whole term, after tax
//   received    recorded as received so far      receivable  still to come
//   paid/count  payments received / payments in the term
//   next        the next payment to come { date, amount, last }, or null when all received
//   post        the payment to record in the ledger now, or null (needs `today`)
//   dueNow      there is one to record
export function interestStatus(inv, today) {
  const net = interestIncome(inv);
  if (net === null) return null;
  const monthly = paysMonthly(inv);
  const all = monthly ? instalments(inv) : [{ date: inv.maturity, amount: net, last: true }];
  // recorded in the ledger up to this date
  const posted = interestRecorded(inv) ? inv.maturity : (monthly ? String(inv.interestPaidTo || '') : '');
  // received up to this date: monthly interest arrives by itself on its date
  const upTo = monthly && today && today > posted ? today : posted;
  const paid = all.filter((i) => i.date <= upTo).length;
  const received = round2(all.slice(0, paid).reduce((s, i) => s + i.amount, 0));
  const come = today ? all.filter((i) => i.date <= today && i.date > posted) : [];
  const post = come.length ? come[come.length - 1] : null;
  return { net, monthly, received, receivable: round2(net - received), paid, count: all.length,
    next: all[paid] || null, post, dueNow: !!post && post.amount > 0 };
}

// What to change on the holding once a payment is recorded: the "received up
// to" date moves on; the last payment closes the term (and an auto-renewing
// holding moves on to its next term).
export function afterPayment(inv, pay) {
  const patch = paysMonthly(inv) ? { interestPaidTo: pay.date } : {};
  if (!pay.last) return patch;
  return { ...patch, interestPostedFor: inv.maturity, ...(inv.atMaturity === 'Auto-renew' ? nextTerm(inv) || {} : {}) };
}

// What comes back on the maturity date: principal + interest − tax; for a
// holding that pays monthly, the principal and the last month's interest.
export function dueAtMaturity(inv) {
  const f = maturityFigures(inv);
  if (!f) return null;
  if (!paysMonthly(inv)) return f.net;
  const all = instalments(inv);
  return round2(f.principal + (all.length ? all[all.length - 1].amount : 0));
}

// Add whole months to a date (the day kept, or the month's last day).
function addMonthsIso(iso, months) {
  const a = parse(iso);
  const y = a.y + Math.floor((a.m - 1 + months) / 12), m = ((a.m - 1 + months) % 12 + 12) % 12 + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(a.d, last)).padStart(2, '0')}`;
}

// An auto-renewing deposit's next term: principal = what was due (principal +
// interest − tax; just the principal when interest was paid out monthly),
// starting on the old maturity date, for the same length.
export function nextTerm(inv) {
  const f = maturityFigures(inv);
  const a = parse(inv?.start), b = parse(inv?.maturity);
  if (!f || !a || !b) return null;
  const maturity = a.d === b.d
    ? addMonthsIso(inv.maturity, (b.y - a.y) * 12 + (b.m - a.m))
    : new Date(b.t + (b.t - a.t)).toISOString().slice(0, 10);
  return { principalUSD: paysMonthly(inv) ? f.principal : f.net, start: inv.maturity, maturity, interestPostedFor: '', interestPaidTo: '' };
}

// ---------- principal by bank / issuer (the pie chart) ----------
// Adds up the principal held at each bank, largest first, with each one's
// share of the total. At most `max` slices: the smallest ones beyond that
// are added together as "Other banks", so the chart stays readable.
// An investment with no bank chosen is counted under "Bank not chosen".
export const NO_BANK = 'Bank not chosen';
export const OTHER_BANKS = 'Other banks';
export const US_STOCKS = 'US stocks'; // US stocks with no exchange chosen
export const STOCKS_ON = 'Stocks · '; // + the exchange: one slice per exchange
export function principalByBank(list, max = 8, today = '') {
  const sums = new Map();
  for (const inv of list || []) {
    const p = Number(inv?.principalUSD) || 0;
    if (!(p > 0)) continue;
    const bank = isStock(inv) ? (exchangeOf(inv) ? STOCKS_ON + exchangeOf(inv) : US_STOCKS) : String(inv.institution || '').trim() || NO_BANK;
    const st = interestStatus(inv, today); // null when rate or dates are missing: no interest counted
    const was = sums.get(bank) || { usd: 0, receivable: 0 };
    sums.set(bank, { usd: round2(was.usd + p), receivable: round2(was.receivable + (st ? st.receivable : 0)) });
  }
  let rows = [...sums].map(([bank, v]) => ({ bank, usd: v.usd, receivable: v.receivable })).sort((a, b) => b.usd - a.usd || a.bank.localeCompare(b.bank));
  if (rows.length > max) {
    const rest = rows.slice(max - 1);
    rows = [...rows.slice(0, max - 1), { bank: OTHER_BANKS, usd: round2(rest.reduce((s, r) => s + r.usd, 0)), receivable: round2(rest.reduce((s, r) => s + r.receivable, 0)), count: rest.length }];
  }
  const total = round2(rows.reduce((s, r) => s + r.usd, 0));
  const receivable = round2(rows.reduce((s, r) => s + r.receivable, 0));
  return { total, receivable, rows: rows.map((r) => ({ ...r, share: total ? r.usd / total : 0 })) };
}

// ---------- maturity ageing ----------

// Holdings grouped by how many days are left to maturity, counted from today:
// how much comes back soon and how much is tied up for longer. Each line
// gives the number of holdings, their principal and the interest still
// receivable. "Matured" (date already passed) and "No maturity
// date" appear only when something falls in them; the five time bands
// always appear, so an empty band shows as nil instead of going missing.
export const AGEING_BANDS = [
  { key: 'matured', label: 'Matured', upTo: -1 },
  { key: 'd30', label: '0–30 days', upTo: 30 },
  { key: 'd90', label: '31–90 days', upTo: 90 },
  { key: 'd180', label: '91–180 days', upTo: 180 },
  { key: 'd365', label: '181–365 days', upTo: 365 },
  { key: 'over', label: 'Over 1 year', upTo: Infinity },
  { key: 'none', label: 'No maturity date', upTo: null }
];
export function maturityAgeing(list, today) {
  const rows = AGEING_BANDS.map((b) => ({ key: b.key, label: b.label, count: 0, usd: 0, receivable: 0 }));
  for (const inv of list || []) {
    const p = Number(inv?.principalUSD) || 0;
    if (!(p > 0)) continue;
    const d = daysToMaturity(inv, today);
    const at = d === null ? rows.length - 1 : AGEING_BANDS.findIndex((b) => b.upTo !== null && d <= b.upTo);
    const st = interestStatus(inv, today);
    const r = rows[at];
    r.count++;
    r.usd = round2(r.usd + p);
    r.receivable = round2(r.receivable + (st ? st.receivable : 0));
  }
  const shown = rows.filter((r) => r.count > 0 || (r.key !== 'matured' && r.key !== 'none'));
  const sum = (k) => round2(rows.reduce((t, r) => t + r[k], 0));
  return { rows: shown, count: rows.reduce((t, r) => t + r.count, 0), total: sum('usd'), receivable: sum('receivable') };
}
