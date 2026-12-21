// =====================================================================
// BankPie.jsx — Investments: where the money is held, as a pie chart.
// One slice per bank / issuer (principal), largest first, with a list
// beside it giving each bank's share and amount — so nothing depends on
// telling colours apart. Tap a line (or a slice) to highlight that bank.
// Amounts follow the screen's "hidden until tapped" rule: the caller
// passes formatMoney, which prints •••• while amounts are hidden; the
// slices and percentages are always shown.
// =====================================================================
import React, { useState } from 'react';
import { PieChart } from 'lucide-react';
import { t } from '../lib/i18n.js';
import { principalByBank, NO_BANK, OTHER_BANKS, US_STOCKS, STOCKS_ON } from '../lib/investments.js';

// Eight colours checked for colour-blind readers and for contrast on this
// dark card (blue, orange, aqua, yellow, magenta, green, violet, red).
// "Other banks" and "Bank not chosen" are grey: they are not a bank.
const COLOURS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const GREY = '#64748b';
const SURFACE = '#0f172a'; // the card behind the chart: the thin gap between slices

const R = 50, HOLE = 30, C = 60; // outer radius, hole radius, centre (the drawing is 120 × 120)
const point = (r, turn) => [C + r * Math.sin(turn * 2 * Math.PI), C - r * Math.cos(turn * 2 * Math.PI)];
// One slice, from `from` to `to` (both as parts of a full turn, 0 = top, clockwise).
function slicePath(from, to) {
  if (to - from >= 0.9999) { // one bank holds everything: a full ring
    return `M ${C} ${C - R} A ${R} ${R} 0 1 1 ${C - 0.01} ${C - R} Z M ${C} ${C - HOLE} A ${HOLE} ${HOLE} 0 1 0 ${C + 0.01} ${C - HOLE} Z`;
  }
  const big = to - from > 0.5 ? 1 : 0;
  const [x1, y1] = point(R, from), [x2, y2] = point(R, to), [x3, y3] = point(HOLE, to), [x4, y4] = point(HOLE, from);
  return `M ${x1} ${y1} A ${R} ${R} 0 ${big} 1 ${x2} ${y2} L ${x3} ${y3} A ${HOLE} ${HOLE} 0 ${big} 0 ${x4} ${y4} Z`;
}
const pct = (share) => (share * 100 >= 10 ? Math.round(share * 100) : Math.round(share * 1000) / 10) + '%';

export function BankPie({ list, today, formatMoney }) {
  const [picked, setPicked] = useState(null); // the bank highlighted by a tap
  const { total, receivable, rows } = principalByBank(list, 8, today);
  if (rows.length === 0) return null;
  // a colour belongs to a bank (alphabetical among the banks held), not to its size:
  // when amounts change and the order changes, each bank keeps its colour
  const named = rows.map((r) => r.bank).filter((b) => b !== NO_BANK && b !== OTHER_BANKS).sort((a, b) => a.localeCompare(b));
  const colourOf = (bank) => (bank === NO_BANK || bank === OTHER_BANKS ? GREY : COLOURS[named.indexOf(bank) % COLOURS.length]);
  const label = (r) => (r.bank === NO_BANK || r.bank === OTHER_BANKS ? t(r.bank) + (r.count ? ' (' + r.count + ')' : '') : r.bank === US_STOCKS ? t('US stocks') : r.bank.startsWith(STOCKS_ON) ? t('Stocks') + ' · ' + t(r.bank.slice(STOCKS_ON.length)) : r.bank);
  let turn = 0;
  const slices = rows.map((r) => { const from = turn; turn += r.share; return { ...r, from, to: turn }; });
  const pick = (bank) => setPicked(picked === bank ? null : bank);

  return (
    <figure className="mt-3 rounded-xl border border-slate-800 bg-slate-900 p-3">
      <figcaption className="text-xs font-semibold text-slate-200 flex items-center gap-1.5 mb-2">
        <PieChart className="w-4 h-4 text-emerald-400" /> {t('Principal by bank')}
      </figcaption>
      <div className="flex flex-wrap items-center gap-4">
        <svg viewBox="0 0 120 120" className="w-36 h-36 shrink-0" role="img" aria-label={t('Principal by bank')}>
          {slices.map((s) => (
            <path key={s.bank} d={slicePath(s.from, s.to)} fill={colourOf(s.bank)} fillRule="evenodd" stroke={SURFACE} strokeWidth="1.5"
              opacity={picked && picked !== s.bank ? 0.3 : 1} onClick={() => pick(s.bank)} style={{ cursor: 'pointer' }}>
              <title>{label(s) + ' — ' + pct(s.share) + ' · ' + formatMoney(s.usd) + ' · ' + t('Interest receivable {amount}', { amount: formatMoney(s.receivable) })}</title>
            </path>
          ))}
          <text x={C} y={C - 3} textAnchor="middle" className="fill-slate-400" style={{ fontSize: 8 }}>{t('Total')}</text>
          <text x={C} y={C + 9} textAnchor="middle" className="fill-slate-100" style={{ fontSize: 9, fontWeight: 700 }}>{formatMoney(total)}</text>
        </svg>
        <ul className="flex-1 min-w-[12rem] space-y-1">
          <li className="hidden sm:flex items-center gap-2 px-2 pb-1 border-b border-slate-800 text-[11px] font-semibold text-slate-400" data-pie-head>
            <span className="flex-1">{t('Bank / issuer')}</span>
            <span className="flex gap-3 text-right">
              <span className="w-24">{t('Principal')}</span>
              <span className="w-24">{t('Interest receivable')}</span>
              <span className="w-24">{t('Total')}</span>
            </span>
          </li>
          {slices.map((s) => (
            <li key={s.bank}>
              <button type="button" onClick={() => pick(s.bank)} aria-pressed={picked === s.bank}
                className={'w-full flex items-center gap-2 rounded-lg px-2 py-1 text-left text-xs ' + (picked === s.bank ? 'bg-slate-800' : '')}>
                <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: colourOf(s.bank) }} />
                <span className="flex-1 min-w-0 text-slate-200">{label(s)}</span>
                <span className="text-slate-100 font-semibold tabular-nums">{pct(s.share)}</span>
                {/* phone: interest under the principal; wide screen: side by side */}
                <span className="flex flex-col sm:flex-row items-end sm:items-center sm:gap-3 tabular-nums text-right">
                  <span className="text-slate-400 sm:w-24">{formatMoney(s.usd)}</span>
                  <span className="text-emerald-300 sm:w-24">{formatMoney(s.receivable)}</span>
                  <span className="text-slate-100 sm:w-24">{formatMoney(s.usd + s.receivable)}</span>
                </span>
              </button>
            </li>
          ))}
          <li className="flex items-center gap-2 px-2 pt-1 border-t border-slate-800 text-xs font-semibold">
            <span className="flex-1 text-slate-200">{t('Total')}</span>
            <span className="flex flex-col sm:flex-row items-end sm:items-center sm:gap-3 tabular-nums text-right">
              <span className="text-slate-200 sm:w-24">{formatMoney(total)}</span>
              <span className="text-emerald-300 sm:w-24">{formatMoney(receivable)}</span>
              <span className="text-slate-100 sm:w-24">{formatMoney(total + receivable)}</span>
            </span>
          </li>
          <li className="px-2 text-[11px] text-slate-500">{t('Grey = principal · green = interest receivable (after tax, not yet received) · white = total of the two')}</li>
        </ul>
      </div>
    </figure>
  );
}
