// =====================================================================
// balances.js — cash balance per person, and for the whole family.
//
// Each person's balance (USD, each KHR entry at its own saved rate):
//   their opening balance (set by the Admin in Users & Roles)
//   + income in their name                  − spending in their name
//   + transfers handed TO them              − transfers they handed to others
//   + float cash handed back to them        − float cash they handed back
// "Handed by" = whoever typed the transfer (enteredById). A move between
// two of our own accounts changes nobody's balance.
//
// Family balance = household opening + every person's opening
//                  + all income − all spending
// (a transfer between two family members adds nothing to the family).
//
// The family figure and the sum of the people do not always match: the
// household opening belongs to nobody, and a transfer a driver typed
// themselves has no known sender. That difference is shown as
// "Not assigned to anyone" so the list always adds up to the family total.
// =====================================================================
import { entryUSD } from './data.js';
import { isFloatGiven, isFloatReturn } from './floats.js';

// How one entry changes one person's cash: +1 (in), -1 (out) or 0, and
// why. This single rule is used by the Home card AND the Excel statement,
// so the two can never disagree.
export function moveFor(x, personId) {
  const mine = x.memberId === personId;
  const byMe = x.enteredById === personId && !mine; // I handed it to someone else
  if (x.type === 'income' && mine) return { dir: 1, kind: 'income' };
  if (x.type === 'expense' && mine) return { dir: -1, kind: 'spending' };
  if (isFloatGiven(x)) return mine ? { dir: 1, kind: 'received' } : byMe ? { dir: -1, kind: 'handed' } : { dir: 0 };
  if (isFloatReturn(x)) return mine ? { dir: -1, kind: 'returned' } : byMe ? { dir: 1, kind: 'got back' } : { dir: 0 };
  return { dir: 0 };
}

// One person's money moves up to (and including) a date, plus the
// movements inside one month (for the "in" and "out" on the card).
export function personBalance(transactions, personId, opening, upTo, month, fx) {
  let balance = Number(opening) || 0, monthIn = 0, monthOut = 0;
  for (const x of transactions) {
    const d = x.date || '';
    if (d > upTo) continue;
    const { dir } = moveFor(x, personId);
    if (!dir) continue;
    const change = dir * entryUSD(x, fx);
    balance += change;
    if (d.slice(0, 7) === month) { if (change > 0) monthIn += change; else monthOut -= change; }
  }
  return { balance, monthIn, monthOut };
}

// The whole family up to a date (transfers excluded: money stays in the family).
export function familyBalance(transactions, householdOpening, openings, upTo, fx) {
  let b = (Number(householdOpening) || 0) + Object.values(openings || {}).reduce((s, v) => s + (Number(v) || 0), 0);
  for (const x of transactions) {
    if ((x.date || '') > upTo) continue;
    if (x.type === 'income') b += entryUSD(x, fx);
    else if (x.type === 'expense') b -= entryUSD(x, fx);
  }
  return b;
}

// Everyone's balance, biggest first, plus the "not assigned" difference.
export function balancesByPerson(data, upTo, month) {
  const openings = data.openingByMember || {};
  const people = data.users.map((u) => ({
    id: u.id, name: u.name, role: u.role,
    ...personBalance(data.transactions, u.id, openings[u.id], upTo, month, data.fxRate)
  })).sort((a, b) => b.balance - a.balance);
  const family = familyBalance(data.transactions, data.openingBalanceUSD, openings, upTo, data.fxRate);
  const unassigned = family - people.reduce((s, p) => s + p.balance, 0);
  return { people, family, unassigned };
}
