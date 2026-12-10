// =====================================================================
// MaturityAgeing.jsx — Investments: how soon the money comes back.
// One line per time band (0–30 days, 31–90 days ...), counted from today:
// number of holdings, principal, interest still receivable, and the
// total of the two. Amounts follow the screen's "hidden until tapped"
// rule through formatMoney, the same as the pie chart above it.
// =====================================================================
import React from 'react';
import { CalendarClock } from 'lucide-react';
import { t } from '../lib/i18n.js';
import { maturityAgeing } from '../lib/investments.js';

// The three figures of a line: stacked on a phone, side by side on a wide screen.
function Figures({ usd, receivable, formatMoney, strong }) {
  return (
    <span className="flex flex-col sm:flex-row items-end sm:items-center sm:gap-3 tabular-nums text-right">
      <span className={(strong ? 'text-slate-200' : 'text-slate-400') + ' sm:w-24'}>{formatMoney(usd)}</span>
      <span className="text-emerald-300 sm:w-24">{formatMoney(receivable)}</span>
      <span className="text-slate-100 sm:w-24">{formatMoney(usd + receivable)}</span>
    </span>
  );
}

export function MaturityAgeing({ list, today, formatMoney }) {
  const { rows, count, total, receivable } = maturityAgeing(list, today);
  if (count === 0) return null;
  return (
    <figure className="mt-3 rounded-xl border border-slate-800 bg-slate-900 p-3" data-ageing>
      <figcaption className="text-xs font-semibold text-slate-200 flex items-center gap-1.5 mb-2">
        <CalendarClock className="w-4 h-4 text-emerald-400" /> {t('Maturity ageing')}
      </figcaption>
      <ul className="space-y-1 text-xs">
        <li className="hidden sm:flex items-center gap-2 px-2 pb-1 border-b border-slate-800 text-[11px] font-semibold text-slate-400">
          <span className="flex-1">{t('Days to maturity')}</span>
          <span className="w-10 text-right">{t('No.')}</span>
          <span className="flex gap-3 text-right">
            <span className="w-24">{t('Principal')}</span>
            <span className="w-24">{t('Interest receivable')}</span>
            <span className="w-24">{t('Total')}</span>
          </span>
        </li>
        {rows.map((r) => (
          <li key={r.key} data-band={r.key} className={'flex items-center gap-2 px-2 py-1 ' + (r.count === 0 ? 'opacity-50' : '')}>
            <span className={'flex-1 ' + (r.key === 'matured' ? 'text-amber-300 font-semibold' : 'text-slate-200')}>{t(r.label)}</span>
            <span className="w-10 text-right text-slate-300 tabular-nums">{r.count}</span>
            <Figures usd={r.usd} receivable={r.receivable} formatMoney={formatMoney} />
          </li>
        ))}
        <li className="flex items-center gap-2 px-2 pt-1 border-t border-slate-800 font-semibold">
          <span className="flex-1 text-slate-200">{t('Total')}</span>
          <span className="w-10 text-right text-slate-200 tabular-nums">{count}</span>
          <Figures usd={total} receivable={receivable} formatMoney={formatMoney} strong />
        </li>
        <li className="px-2 text-[11px] text-slate-500">{t('Counted from today · grey = principal · green = interest receivable (after tax, not yet received) · white = total of the two')}</li>
      </ul>
    </figure>
  );
}
