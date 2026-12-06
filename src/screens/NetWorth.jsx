// =====================================================================
// NetWorth.jsx — Net Worth tab (Admin): have / owe / net, snapshots, loans.
// (Moved out of App.jsx unchanged; see App.jsx for how the screens fit.)
// =====================================================================
import React, { useState } from 'react';
import { Landmark, Scale, Eye, EyeOff } from 'lucide-react';
import { MASK } from '../lib/privacy.js';
import { actions } from '../lib/sync.js';
import { todayLocal, fmtDate, fmtMonth } from '../lib/data.js';
import { t } from '../lib/i18n.js';
import RecordList from '../components/RecordList.jsx';
import { monthEnd } from '../lib/accounts.js';
import { computeNetWorth } from '../lib/networth.js';
import { Card } from '../ui/shared.jsx';

// =====================================================================
// Net worth (Admin only): what the family has, what it owes, the
// difference — at the end of the month shown — plus month-end snapshots
// saved when each month was closed, and the loans register.
// =====================================================================
export const NW_LABELS = { Accounts: 'Cash & bank', Investments: 'Investments', Property: 'Property', Vehicles: 'Vehicles', Loans: 'Loans' };

export function NetWorthTab({ data, month, formatMoney: realMoney }) {
  // Privacy: every figure on this screen opens hidden (••••) each time; one tap shows them.
  const [shown, setShown] = useState(false);
  const formatMoney = shown ? realMoney : () => MASK;
  const today = todayLocal();
  const asOf = monthEnd(month) < today ? monthEnd(month) : today;
  const nw = computeNetWorth(data, asOf);
  const groups = ['Accounts', 'Investments', 'Property', 'Vehicles', 'Loans'].map((k) => ({ k, lines: nw.lines.filter((l) => l.kind === k) })).filter((g) => g.lines.length);
  const noteText = (n) => n === 'KHR' ? t("KHR at today's rate") : n === 'principal' ? t('at principal') : n === 'estimate' ? t('your estimate')
    : n === 'ledger' ? t('no accounts set up yet') : n.startsWith('as of ') ? t('balance as of {date}', { date: fmtDate(n.slice(6)) }) : n;
  // Month-end snapshots saved when months were closed, oldest first.
  const snaps = Object.entries(data.lockedMonths || {}).filter(([, v]) => v && v.netWorth).sort(([a], [b]) => a.localeCompare(b));

  return (
    <div className="space-y-5">
      <button type="button" onClick={() => setShown(!shown)} aria-pressed={shown}
        className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 py-2.5 text-sm font-semibold">
        {shown ? <EyeOff className="w-4 h-4 text-amber-400" /> : <Eye className="w-4 h-4 text-emerald-400" />}
        {shown ? t('Hide the amounts') : t('Amounts are hidden — tap to show')}
      </button>
      <section className="grid grid-cols-3 gap-3">
        <Card label={t('What we have')} value={formatMoney(nw.assets)} tone="text-emerald-400" sub={t('on {date}', { date: fmtDate(asOf) })} />
        <Card label={t('What we owe')} value={formatMoney(nw.liabilities)} tone="text-rose-400" sub={t('{n} loans', { n: (data.loans || []).length })} />
        <Card label={t('Net worth')} value={formatMoney(nw.net)} tone={nw.net >= 0 ? 'text-sky-400' : 'text-amber-400'} sub={t('have − owe')} />
      </section>
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <h2 className="font-semibold text-base flex items-center gap-2"><Scale className="w-4 h-4 text-emerald-400" /> {t('Net worth on {date}', { date: fmtDate(asOf) })}</h2>
        <table className="w-full text-xs">
          <tbody>
            {groups.map((g) => (
              <React.Fragment key={g.k}>
                <tr><td colSpan={3} className="pt-2 pb-1 font-semibold text-slate-300">{t(NW_LABELS[g.k])}</td></tr>
                {g.lines.map((l, i) => (
                  <tr key={g.k + i} className="border-t border-slate-800">
                    <td className="py-1 pl-3">{t(l.label)}</td>
                    <td className="text-slate-500">{l.note && noteText(l.note)}</td>
                    <td className={'text-right ' + (l.group === 'liability' ? 'text-rose-300' : 'text-slate-200')}>{l.group === 'liability' ? '(' + formatMoney(l.usd) + ')' : formatMoney(l.usd)}</td>
                  </tr>
                ))}
              </React.Fragment>
            ))}
            <tr className="border-t border-slate-600 font-semibold"><td className="py-1.5" colSpan={2}>{t('Net worth')}</td><td className="text-right">{formatMoney(nw.net)}</td></tr>
          </tbody>
        </table>
        <p className="text-[11px] text-slate-500">{t('Investments are at principal; property, vehicles and loans at the values you typed in — not market prices. Add an estimated value to each property and car to include them.')}</p>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
        <h2 className="font-semibold text-base">{t('Month-end snapshots')}</h2>
        {snaps.length === 0 ? <p className="text-xs text-slate-500">{t('A snapshot is saved each time a month is closed (Income & Spending → Month close).')}</p> : (
          <table className="w-full text-xs">
            <thead><tr className="text-slate-400 text-left"><th className="py-1 font-medium">{t('Month')}</th><th className="text-right font-medium">{t('What we have')}</th>
              <th className="text-right font-medium">{t('What we owe')}</th><th className="text-right font-medium">{t('Net worth')}</th><th className="text-right font-medium">{t('Change')}</th></tr></thead>
            <tbody>
              {snaps.map(([m, v], i) => {
                const prev = i > 0 ? snaps[i - 1][1].netWorth.net : null;
                const ch = prev === null ? null : v.netWorth.net - prev;
                return (
                  <tr key={m} className="border-t border-slate-800">
                    <td className="py-1">{fmtMonth(m)}</td>
                    <td className="text-right">{formatMoney(v.netWorth.assets)}</td>
                    <td className="text-right text-rose-300">{formatMoney(v.netWorth.liabilities)}</td>
                    <td className="text-right font-semibold">{formatMoney(v.netWorth.net)}</td>
                    <td className={'text-right ' + (ch === null ? 'text-slate-500' : ch < 0 ? 'text-amber-300' : 'text-emerald-300')}>{ch === null ? '—' : (ch >= 0 ? '+' : '') + formatMoney(ch)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <RecordList
        title="Loans" icon={Landmark} canEdit formatMoney={formatMoney}
        rows={[...(data.loans || [])].sort((a, b) => (a.lender || '').localeCompare(b.lender || ''))}
        onSave={(r) => actions.saveRecord('loans', { ...r, balance: Number(r.balance) || 0 })}
        onDelete={(r) => actions.deleteRecord('loans', r.id)}
        fields={[
          { key: 'lender', label: 'Lender', required: true },
          { key: 'purpose', label: 'Purpose' },
          { key: 'currency', label: 'Currency', type: 'select', options: [{ value: 'USD', label: 'USD ($)' }, { value: 'KHR', label: 'KHR (៛)' }] },
          { key: 'balance', label: 'Balance owed', type: 'number', required: true, money: true },
          { key: 'balanceDate', label: 'Balance as of', type: 'date' },
          { key: 'ratePct', label: 'Rate % p.a.', type: 'number' },
          { key: 'monthlyPayment', label: 'Monthly payment', type: 'number', money: true },
          { key: 'startDate', label: 'Start date', type: 'date' },
          { key: 'maturity', label: 'Maturity date', type: 'date' },
          { key: 'notes', label: 'Notes', wide: true }
        ]}
        emptyText={t('No loans recorded.')}
      />
    </div>
  );
}
