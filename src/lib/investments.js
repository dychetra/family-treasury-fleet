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
