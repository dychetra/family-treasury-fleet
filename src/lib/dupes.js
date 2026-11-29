// =====================================================================
// dupes.js — "have we logged this already?"
//
// Before a new income or expense is saved, look for an entry that is
// probably the same money: same type, same currency, same amount, dated
// within 3 days, AND either the same day or a similar description
// (a shared word of 3+ letters, e.g. "TEST CAFE 1354" and "cafe").
// This catches a receipt scanned twice, or typed by hand and then
// scanned. It only warns — the person decides.
// =====================================================================

const DAY = 86400000;
const daysApart = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY;
// The words of a description: lower case, letters only, 3+ letters, no filler.
const FILLER = new Set(['the', 'and', 'for', 'test', 'receipt', 'scanned', 'shop', 'store']);
const words = (s) => new Set(String(s || '').toLowerCase().match(/[a-zក-៿]{3,}/g)?.filter((w) => !FILLER.has(w)) || []);
const similar = (a, b) => {
  const wa = words(a), wb = words(b);
  for (const w of wa) if (wb.has(w)) return true;
  return false;
};

// entry: what is about to be saved. list: entries this person can see.
// Returns the closest likely duplicate, or null.
export function findDuplicate(entry, list) {
  if (!['income', 'expense'].includes(entry.type) || !entry.date) return null;
  const amt = Number(entry.amount);
  const hits = list.filter((x) =>
    x.id !== entry.id
    && x.type === entry.type
    && (x.currency || 'USD') === (entry.currency || 'USD')
    && Math.abs(Number(x.amount) - amt) < 0.005
    && x.date && daysApart(x.date, entry.date) <= 3
    && (x.date === entry.date || similar(x.note, entry.note)));
  return hits.sort((a, b) => daysApart(a.date, entry.date) - daysApart(b.date, entry.date))[0] || null;
}
