// =====================================================================
// budgetAlerts.js — which budgets need attention this month.
//
// A category is flagged once its spending (all family members, USD, each
// KHR entry at its own saved rate) reaches 80 % of its monthly budget.
// Same figures as the Budget vs actual panel. Most-used first.
// "daysLeft" counts the days after today until the month ends (0 for a
// month that has already ended; the whole month for a future month).
// =====================================================================
import { entryUSD } from './data.js';

export const ALERT_AT = 0.8;

export function budgetAlerts(transactions, budgets, month, fx, today) {
  const actual = {};
  for (const x of transactions) {
    if (x.type === 'expense' && (x.date || '').slice(0, 7) === month) actual[x.category] = (actual[x.category] || 0) + entryUSD(x, fx);
  }
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  const thisMonth = today.slice(0, 7);
  const daysLeft = month < thisMonth ? 0 : month > thisMonth ? last : last - Number(today.slice(8, 10));
  return Object.entries(budgets || {})
    .map(([cat, b]) => ({ cat, budget: Number(b) || 0, actual: actual[cat] || 0 }))
    .filter((r) => r.budget > 0 && r.actual >= ALERT_AT * r.budget)
    .map((r) => ({ ...r, pct: r.actual / r.budget, over: r.actual - r.budget, daysLeft }))
    .sort((a, b) => b.pct - a.pct);
}
