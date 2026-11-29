// =====================================================================
// scanAccuracy.js — how often the receipt reader is right first time.
//
// When a scanned receipt is saved, compare what the reader filled in with
// what the person actually saved, field by field:
//   ok       the reader's value was kept
//   changed  the person corrected it before saving
//   missing  the reader found nothing (the person typed it)
// Only these outcomes are stored — no amounts, no shop names — so the
// record says how well the reader works, not what the family bought.
// Fields: total, currency, date, shop, category, paid with.
// =====================================================================

export const FIELDS = ['amount', 'currency', 'date', 'shop', 'category', 'paidWith'];

// read: what the reader returned (the scan card's data);
// saved: what was saved ({ amount, currency, date, note, category, paidWith }).
export function compareScan(read, saved) {
  const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
  const out = {};
  out.amount = read.amount == null ? 'missing'
    : Math.abs(Number(read.amount) - Number(saved.amount)) < 0.005 ? 'ok' : 'changed';
  out.currency = !read.currency ? 'missing' : read.currency === saved.currency ? 'ok' : 'changed';
  out.date = !read.date ? 'missing' : read.date === saved.date ? 'ok' : 'changed';
  out.shop = !read.merchant || read.merchant === 'Scanned receipt' ? 'missing' : same(read.merchant, saved.note) ? 'ok' : 'changed';
  out.category = !read.category ? 'missing' : read.category === saved.category ? 'ok' : 'changed';
  out.paidWith = !read.payLabel ? 'missing' : same(read.payLabel, saved.paidWith) ? 'ok' : 'changed';
  return out;
}

// Totals per reader ('gemini' / 'phone') for the months given ('YYYY-MM'):
// scans, then per field how many were ok / changed / missing, and the
// share right first time = ok ÷ all scans (a missing field counts as not right).
export function summarise(list, months) {
  const want = new Set(months);
  const by = {};
  for (const x of list) {
    if (!want.has(x.month)) continue;
    const s = (by[x.source] ||= { scans: 0, warned: 0, fields: Object.fromEntries(FIELDS.map((f) => [f, { ok: 0, changed: 0, missing: 0 }])) });
    s.scans++;
    if (x.warned) s.warned++;
    for (const f of FIELDS) if (s.fields[f][x.fields?.[f]] !== undefined) s.fields[f][x.fields[f]]++;
  }
  for (const s of Object.values(by)) for (const f of FIELDS) s.fields[f].rate = s.scans ? s.fields[f].ok / s.scans : 0;
  return by;
}
