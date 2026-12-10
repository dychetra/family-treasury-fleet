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
export function investmentTotals(list) {
  const out = { principal: 0, interest: 0, tax: 0, due: 0, counted: 0 };
  for (const inv of list || []) {
    out.principal = round2(out.principal + (Number(inv.principalUSD) || 0));
    const f = maturityFigures(inv);
    if (!f) continue;
    out.interest = round2(out.interest + f.interest);
    out.tax = round2(out.tax + f.tax);
    out.due = round2(out.due + f.net);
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

// Matured and the interest not recorded yet → show "Record interest income".
export const readyToRecord = (inv, today) => {
  const n = daysToMaturity(inv, today);
  return n !== null && n <= 0 && interestIncome(inv) > 0 && !interestRecorded(inv);
};

// Add whole months to a date (the day kept, or the month's last day).
function addMonthsIso(iso, months) {
  const a = parse(iso);
  const y = a.y + Math.floor((a.m - 1 + months) / 12), m = ((a.m - 1 + months) % 12 + 12) % 12 + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(a.d, last)).padStart(2, '0')}`;
}

// An auto-renewing deposit's next term: principal = what was due (principal +
// interest − tax), starting on the old maturity date, for the same length.
export function nextTerm(inv) {
  const f = maturityFigures(inv);
  const a = parse(inv?.start), b = parse(inv?.maturity);
  if (!f || !a || !b) return null;
  const maturity = a.d === b.d
    ? addMonthsIso(inv.maturity, (b.y - a.y) * 12 + (b.m - a.m))
    : new Date(b.t + (b.t - a.t)).toISOString().slice(0, 10);
  return { principalUSD: f.net, start: inv.maturity, maturity, interestPostedFor: '' };
}

// ---------- principal by bank / issuer (the pie chart) ----------
// Adds up the principal held at each bank, largest first, with each one's
// share of the total. At most `max` slices: the smallest ones beyond that
// are added together as "Other banks", so the chart stays readable.
// An investment with no bank chosen is counted under "Bank not chosen".
export const NO_BANK = 'Bank not chosen';
export const OTHER_BANKS = 'Other banks';
export function principalByBank(list, max = 8) {
  const sums = new Map();
  for (const inv of list || []) {
    const p = Number(inv?.principalUSD) || 0;
    if (!(p > 0)) continue;
    const bank = String(inv.institution || '').trim() || NO_BANK;
    const f = maturityFigures(inv); // null when rate or dates are missing: no income counted
    const was = sums.get(bank) || { usd: 0, income: 0 };
    sums.set(bank, { usd: round2(was.usd + p), income: round2(was.income + (f ? f.interest - f.tax : 0)) });
  }
  let rows = [...sums].map(([bank, v]) => ({ bank, usd: v.usd, income: v.income })).sort((a, b) => b.usd - a.usd || a.bank.localeCompare(b.bank));
  if (rows.length > max) {
    const rest = rows.slice(max - 1);
    rows = [...rows.slice(0, max - 1), { bank: OTHER_BANKS, usd: round2(rest.reduce((s, r) => s + r.usd, 0)), income: round2(rest.reduce((s, r) => s + r.income, 0)), count: rest.length }];
  }
  const total = round2(rows.reduce((s, r) => s + r.usd, 0));
  const income = round2(rows.reduce((s, r) => s + r.income, 0));
  return { total, income, rows: rows.map((r) => ({ ...r, share: total ? r.usd / total : 0 })) };
}

// ---------- maturity ageing ----------

// Holdings grouped by how many days are left to maturity, counted from today:
// how much comes back soon and how much is tied up for longer. Each line
// gives the number of holdings, their principal and their net interest
// income to maturity. "Matured" (date already passed) and "No maturity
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
  const rows = AGEING_BANDS.map((b) => ({ key: b.key, label: b.label, count: 0, usd: 0, income: 0 }));
  for (const inv of list || []) {
    const p = Number(inv?.principalUSD) || 0;
    if (!(p > 0)) continue;
    const d = daysToMaturity(inv, today);
    const at = d === null ? rows.length - 1 : AGEING_BANDS.findIndex((b) => b.upTo !== null && d <= b.upTo);
    const f = maturityFigures(inv);
    const r = rows[at];
    r.count++;
    r.usd = round2(r.usd + p);
    r.income = round2(r.income + (f ? f.interest - f.tax : 0));
  }
  const shown = rows.filter((r) => r.count > 0 || (r.key !== 'matured' && r.key !== 'none'));
  const sum = (k) => round2(rows.reduce((t, r) => t + r[k], 0));
  return { rows: shown, count: rows.reduce((t, r) => t + r.count, 0), total: sum('usd'), income: sum('income') };
}
