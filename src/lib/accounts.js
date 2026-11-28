// =====================================================================
// accounts.js — where the money sits (cash at home, ABA, ACLEDA, Wing…).
//
// Each account has a currency and an OPENING balance on an opening date
// (copy it from the bank statement / count the cash that day). Its balance
// on any later date = opening + what came in − what went out, counting only
// entries dated on or after the opening date:
//   income  into the account            +
//   expense paid from the account       −
//   transfer FROM the account           −  (a float to a driver, or a move
//   transfer TO the account (move)      +   between two accounts)
// A driver's own spending comes out of their float, not out of an account.
// An entry in the other currency is converted at the rate saved with it.
// =====================================================================

export const ACCOUNT_MOVE_CAT = 'Account transfer';

// Amount of one entry in the account's currency.
export function inCurrency(x, currency) {
  const amt = Number(x.amount) || 0;
  if (x.currency === currency) return amt;
  const rate = Number(x.fxRate) || 0;
  if (!rate) return 0;
  return currency === 'USD' ? amt / rate : amt * rate; // KHR → USD, or USD → KHR
}

// Balance of an account at the end of a date (YYYY-MM-DD).
export function accountBalance(acc, transactions, asOf) {
  let bal = Number(acc.openingBalance) || 0;
  for (const x of transactions) {
    const d = x.date || '';
    if (d < acc.openingDate || d > asOf) continue;
    if (x.accountId === acc.id) {
      if (x.type === 'income') bal += inCurrency(x, acc.currency);
      else bal -= inCurrency(x, acc.currency); // expense or transfer out
    }
    if (x.type === 'transfer' && x.toAccountId === acc.id) bal += inCurrency(x, acc.currency);
  }
  return bal;
}

// Does this entry need an account? Income, a manager's spending, and every
// transfer do. A driver's spending (from their float) does not.
export function needsAccount(x, driverIds) {
  if (x.accountId) return false;
  if (x.type === 'expense') return !driverIds.has(x.memberId);
  return x.type === 'income' || x.type === 'transfer';
}

// Last day of a month, e.g. '2026-02' -> '2026-02-28'.
export function monthEnd(month) {
  const [y, m] = month.split('-').map(Number);
  return month + '-' + String(new Date(y, m, 0).getDate()).padStart(2, '0');
}

// Small differences below half a cent / half a riel count as matching.
export const matches = (diff, currency) => Math.abs(diff) < (currency === 'KHR' ? 0.5 : 0.005);
