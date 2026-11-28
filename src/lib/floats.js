// =====================================================================
// floats.js — money handed to a driver to spend (fuel, parking, repairs).
//
//   given     floats the family handed to the driver   (type 'transfer' to them)
//   spent     what the driver logged as spending        (their 'expense' entries)
//   returned  cash the driver handed back               (a 'transfer' marked floatReturn)
//   held      given − spent − returned = what the driver should still have
//
// A move between two of our own accounts (toAccountId, no floatReturn) is
// not a float. Everything in USD, each KHR entry at its own saved rate.
// =====================================================================
import { entryUSD } from './data.js';

export const FLOAT_RETURN_CAT = 'Float returned';

// Kinds of entry, from a float point of view.
export const isFloatGiven = (x) => x.type === 'transfer' && !x.floatReturn && !x.toAccountId;
export const isFloatReturn = (x) => x.type === 'transfer' && !!x.floatReturn;

// Totals for one driver up to (and including) a date.
export function floatTotals(transactions, driverId, upTo, fx) {
  let given = 0, spent = 0, returned = 0;
  for (const x of transactions) {
    if (x.memberId !== driverId || (x.date || '') > upTo) continue;
    const v = entryUSD(x, fx);
    if (isFloatGiven(x)) given += v;
    else if (isFloatReturn(x)) returned += v;
    else if (x.type === 'expense') spent += v;
  }
  return { given, spent, returned, held: given - spent - returned };
}

// One row per month (oldest first): what happened that month and the
// balance held at its end.
export function floatByMonth(transactions, driverId, months, fx) {
  return months.map((m) => {
    const inMonth = transactions.filter((x) => x.memberId === driverId && (x.date || '').slice(0, 7) === m);
    const sum = (f) => inMonth.filter(f).reduce((s, x) => s + entryUSD(x, fx), 0);
    const end = m + '-31'; // "up to the end of the month" (a string compare, so 31 is safe)
    return {
      month: m,
      given: sum(isFloatGiven),
      spent: sum((x) => x.type === 'expense'),
      returned: sum(isFloatReturn),
      held: floatTotals(transactions, driverId, end, fx).held
    };
  });
}
