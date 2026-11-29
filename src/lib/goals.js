// =====================================================================
// goals.js — savings goals ("School fees Aug 2027: $3,000").
//
// A goal is a target in USD by a date. Money put aside is added to the
// goal as an entry (date, amount, who). It is a record of what has been
// set aside — it is not income or spending, so it does not change the
// cash balance or the budgets.
//
// For each goal:
//   saved      everything put aside so far
//   left       target − saved (never below 0)
//   monthsLeft whole months from this month to the target month (0 if past)
//   perMonth   what to put aside each month from now to reach it
//   expected   what should be saved by now if saving evenly from the
//              start date to the target date
//   onTrack    saved ≥ expected
// =====================================================================

const monthIndex = (iso) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;

export function goalStatus(g, today) {
  const target = Number(g.targetUSD) || 0;
  const saved = (g.entries || []).reduce((s, e) => s + (Number(e.amountUSD) || 0), 0);
  const left = Math.max(0, target - saved);
  const due = g.targetDate || today;
  // Months still available to save in, counting this month (a goal due later this month = 1).
  const monthsLeft = due < today ? 0 : Math.max(1, monthIndex(due) - monthIndex(today) + (due.slice(8) >= today.slice(8) ? 1 : 0));
  const perMonth = left > 0 ? (monthsLeft ? left / monthsLeft : left) : 0;
  const start = g.startDate || today;
  const span = Date.parse(due) - Date.parse(start);
  const gone = Math.min(1, Math.max(0, span > 0 ? (Date.parse(today) - Date.parse(start)) / span : 1));
  const expected = target * gone;
  return {
    target, saved, left, monthsLeft, perMonth, expected,
    pct: target > 0 ? Math.min(1, saved / target) : 0,
    done: target > 0 && saved >= target,
    late: due < today && saved < target,
    onTrack: saved + 0.005 >= expected
  };
}
