// =====================================================================
// History.jsx — History & Search tab: 12-month view, search, driver floats, change history.
// (Moved out of App.jsx unchanged; see App.jsx for how the screens fit.)
// =====================================================================
import React, { useState } from 'react';
import { Pencil, BarChart3, Search, History, HandCoins, ScanLine } from 'lucide-react';
import { FIELDS, summarise } from '../lib/scanAccuracy.js';
import { actions } from '../lib/sync.js';
import { todayLocal, fmtDate, fmtMonth, entryUSD } from '../lib/data.js';
import { t } from '../lib/i18n.js';
import { isHidden, MASK } from '../lib/privacy.js';
import { monthEnd } from '../lib/accounts.js';
import { FLOAT_RETURN_CAT, isFloatGiven, floatTotals, floatByMonth } from '../lib/floats.js';
import { accountLabel } from '../ui/shared.jsx';

// =====================================================================
// Driver float statement: for each driver, floats given, spent, cash
// handed back and the balance still held — month by month. A driver sees
// only their own. Admin / Co-Admin can record cash handed back
// ("Record return"); a top-up is an ordinary Transfer / Float entry.
// =====================================================================
export function FloatStatement({ data, currentUser, isDriver, month, formatMoney, isLocked }) {
  const drivers = isDriver ? [currentUser] : data.users.filter((u) => u.role === 'Driver');
  const [open, setOpen] = useState(null); // driver id whose return form is open
  const [ret, setRet] = useState({ amount: '', currency: 'USD', into: '' });
  if (drivers.length === 0) return null;
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 - i, 1);
    months.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
  }
  const end = monthEnd(month);
  const saveReturn = (drv) => {
    const amt = parseFloat(ret.amount);
    const date = todayLocal();
    if (!(amt > 0)) return;
    if (isLocked(date)) return window.alert(t('{month} is closed — reopen it first (Admin).', { month: fmtMonth(date.slice(0, 7)) }));
    const acc = (data.accounts || []).find((a) => a.id === ret.into);
    actions.saveTx({
      type: 'transfer', floatReturn: true, category: FLOAT_RETURN_CAT, date, amount: amt, currency: ret.currency, fxRate: data.fxRate,
      note: t('Float returned by {name}', { name: drv.name }), memberId: drv.id, member: drv.name,
      toAccountId: acc ? acc.id : '', accountId: '', paidWith: acc ? acc.name : 'Cash',
      enteredById: currentUser.id, enteredBy: currentUser.name, createdAt: Date.now()
    }, currentUser);
    setOpen(null);
    setRet({ amount: '', currency: 'USD', into: '' });
  };
  const field = 'bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs';

  return (
    <div className="mt-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
      <h2 className="font-semibold text-base flex items-center gap-2"><HandCoins className="w-4 h-4 text-amber-400" />
        {t(isDriver ? 'My float statement — to {date}' : "Kids' floats — to {date}", { date: fmtDate(end) })}</h2>
      {drivers.map((drv) => {
        const tot = floatTotals(data.transactions, drv.id, end, data.fxRate);
        const rows = floatByMonth(data.transactions, drv.id, months, data.fxRate);
        // this month's spending by category
        const cats = {};
        for (const x of data.transactions) {
          if (x.memberId === drv.id && x.type === 'expense' && (x.date || '').slice(0, 7) === month) cats[x.category] = (cats[x.category] || 0) + entryUSD(x, data.fxRate);
        }
        return (
          <div key={drv.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-sm">{drv.name}{drv.vehiclePlate ? ' · ' + drv.vehiclePlate : ''}</p>
              <p className="text-xs">{t('Holds')} <strong className={tot.held < 0 ? 'text-rose-300' : 'text-sky-300'}>{formatMoney(tot.held)}</strong></p>
            </div>
            <p className="text-[11px] text-slate-400">{t('Given {given} − spent {spent} − returned {returned}', { given: formatMoney(tot.given), spent: formatMoney(tot.spent), returned: formatMoney(tot.returned) })}
              {tot.held < 0 && <span className="text-rose-300"> {t('(spent more than given — the family owes the driver)')}</span>}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-slate-500 text-left"><th className="py-0.5 font-medium">{t('Month')}</th><th className="text-right font-medium">{t('Given')}</th>
                  <th className="text-right font-medium">{t('Spent')}</th><th className="text-right font-medium">{t('Returned')}</th><th className="text-right font-medium">{t('Held at month end')}</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.month} className="border-t border-slate-800">
                      <td className="py-0.5">{fmtMonth(r.month)}</td>
                      <td className="text-right text-emerald-300">{formatMoney(r.given)}</td>
                      <td className="text-right text-rose-300">{formatMoney(r.spent)}</td>
                      <td className="text-right text-slate-300">{formatMoney(r.returned)}</td>
                      <td className="text-right font-semibold">{formatMoney(r.held)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {Object.keys(cats).length > 0 && (
              <p className="text-[11px] text-slate-400">{t('Spent in {month}:', { month: fmtMonth(month) })} {Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([c, v]) => t(c) + ' ' + formatMoney(v)).join(' · ')}</p>
            )}
            {!isDriver && (open === drv.id ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <input type="number" step="any" min="0" placeholder={t('Amount handed back')} value={ret.amount} onChange={(e) => setRet({ ...ret, amount: e.target.value })} className={field + ' w-36'} />
                <select value={ret.currency} onChange={(e) => setRet({ ...ret, currency: e.target.value })} className={field}><option value="USD">USD</option><option value="KHR">KHR</option></select>
                {(data.accounts || []).length > 0 && (
                  <select value={ret.into} onChange={(e) => setRet({ ...ret, into: e.target.value })} className={field}>
                    <option value="">{t('Into: cash (no account)')}</option>
                    {data.accounts.map((a) => <option key={a.id} value={a.id}>{t('Into: {name}', { name: a.name })}</option>)}
                  </select>
                )}
                <button type="button" onClick={() => saveReturn(drv)} className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-semibold text-xs">{t('Save')}</button>
                <button type="button" onClick={() => setOpen(null)} className="px-2 py-1 rounded-lg bg-slate-800 text-xs">{t('Cancel')}</button>
              </div>
            ) : (
              <button type="button" onClick={() => setOpen(drv.id)} className="text-xs underline text-amber-300">{t('Record cash handed back')}</button>
            ))}
          </div>
        );
      })}
      {!isDriver && <p className="text-[11px] text-slate-500">{t('To top up a float, log a Transfer / Float to the driver as usual.')}</p>}
    </div>
  );
}

// =====================================================================
// Change history (Admin and Co-Admin): who added, edited or deleted each
// entry, with the old and new values, and every month close / reopen.
// Starts from the day this feature was added; earlier changes were not kept.
// =====================================================================
export const CHANGE_FIELDS = { date: 'Date', type: 'Type', amount: 'Amount', currency: 'Currency', category: 'Category', note: 'Description', member: 'Person', accountId: 'Account', toAccountId: 'To account', paidWith: 'Paid with' };

export function ChangeHistory({ data }) {
  const [q, setQ] = useState('');
  const accName = (id) => (data.accounts || []).find((a) => a.id === id)?.name || id;
  const show = (k, v) => v === undefined || v === '' ? '—' : k === 'amount' ? (isHidden() ? MASK : Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 }))
    : k === 'date' ? fmtDate(v) : k === 'accountId' || k === 'toAccountId' ? accName(v) : k === 'category' || k === 'type' ? t(k === 'type' ? ({ income: 'Income', expense: 'Expense', transfer: 'Transfer' })[v] || v : v) : String(v);
  const rows = (data.changes || []).map((c) => {
    const b = c.before || {}, a = c.after || {};
    const what = a.note || b.note || (c.action === 'lock' || c.action === 'unlock' ? fmtMonth(c.docId) : '');
    const diffs = c.action === 'edit'
      ? Object.keys(CHANGE_FIELDS).filter((k) => String(b[k] ?? '') !== String(a[k] ?? '')).map((k) => t(CHANGE_FIELDS[k]) + ': ' + show(k, b[k]) + ' → ' + show(k, a[k]))
      : c.action === 'add' || c.action === 'delete'
        ? [[show('date', (a.date || b.date)), show('amount', a.amount ?? b.amount) + ' ' + (a.currency || b.currency || ''), t(a.category || b.category || '')].join(' · ')]
        : [];
    return { ...c, what, diffs };
  }).filter((c) => !q.trim() || (c.by + ' ' + c.what + ' ' + c.diffs.join(' ')).toLowerCase().includes(q.trim().toLowerCase()));
  const label = { add: 'Added', edit: 'Edited', delete: 'Deleted', lock: 'Closed month', unlock: 'Reopened month' };
  const tone = { add: 'text-emerald-300', edit: 'text-amber-300', delete: 'text-rose-300', lock: 'text-sky-300', unlock: 'text-sky-300' };
  return (
    <div className="mt-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-base flex items-center gap-2"><History className="w-4 h-4 text-sky-400" /> {t('Change history')}</h2>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Filter (name, description…)')}
          className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs w-56" />
      </div>
      <p className="text-[11px] text-slate-500">{t('Every add, edit and delete of an entry, and every month close / reopen — newest first (latest 300). Records cannot be edited or removed by anyone.')}</p>
      {rows.length === 0 && <p className="text-xs text-slate-500">{t('No changes recorded yet.')}</p>}
      <div className="space-y-1.5">
        {rows.map((c) => (
          <div key={c.id} className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs">
            <p><span className={'font-semibold ' + tone[c.action]}>{t(label[c.action] || c.action)}</span> · {c.what} <span className="text-slate-500">— {c.by}, {c.atMs ? fmtDate(new Date(c.atMs).toISOString().slice(0, 10)) + ' ' + new Date(c.atMs).toTimeString().slice(0, 5) : ''}</span></p>
            {c.diffs.map((d, i) => <p key={i} className="text-slate-400 pl-2">{d}</p>)}
          </div>
        ))}
      </div>
    </div>
  );
}

// =====================================================================
// History & Search: income vs spending for 12 months, and a search across
// every entry this person may see (a driver: only their own).
// =====================================================================
export function HistoryTab({ data, isDriver, visible, scopeSwitch = null, month, formatMoney, canEditTx, startEdit }) {
  const usd = (x) => entryUSD(x, data.fxRate);
  // Same counting as the cards: transfers are not income / spending for the
  // household; for a driver, a float received is money in.
  const isIn = (x) => x.type === 'income' || (isDriver && isFloatGiven(x));
  const isOut = (x) => x.type === 'expense';

  // ---- 12 months ending with the month shown ----
  const months = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 - i, 1);
    months.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
  }
  const byMonth = months.map((m) => {
    const list = visible.filter((x) => (x.date || '').slice(0, 7) === m);
    const inc = list.filter(isIn).reduce((s, x) => s + usd(x), 0);
    const out = list.filter(isOut).reduce((s, x) => s + usd(x), 0);
    return { m, inc, out, net: inc - out };
  });
  const max = Math.max(1, ...byMonth.map((r) => Math.max(r.inc, r.out)));
  const tot = byMonth.reduce((s, r) => ({ inc: s.inc + r.inc, out: s.out + r.out }), { inc: 0, out: 0 });

  // ---- search ----
  const [q, setQ] = useState({ text: '', type: '', category: '', person: '', from: '', to: '', min: '', max: '' });
  const set = (k) => (e) => setQ({ ...q, [k]: e.target.value });
  const cats = [...new Set(visible.map((x) => x.category).filter(Boolean))].sort();
  const people = [...new Set(visible.map((x) => x.member).filter(Boolean))].sort();
  const active = Object.values(q).some(Boolean);
  const found = !active ? [] : visible.filter((x) => {
    const text = q.text.trim().toLowerCase();
    if (text && !((x.note || '') + ' ' + (x.member || '') + ' ' + t(x.category || '')).toLowerCase().includes(text)) return false;
    if (q.type && x.type !== q.type) return false;
    if (q.category && x.category !== q.category) return false;
    if (q.person && x.member !== q.person) return false;
    if (q.from && (x.date || '') < q.from) return false;
    if (q.to && (x.date || '') > q.to) return false;
    const v = usd(x);
    if (q.min !== '' && v < parseFloat(q.min)) return false;
    if (q.max !== '' && v > parseFloat(q.max)) return false;
    return true;
  }).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  const foundIn = found.filter(isIn).reduce((s, x) => s + usd(x), 0);
  const foundOut = found.filter(isOut).reduce((s, x) => s + usd(x), 0);
  const field = 'bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs w-full';

  return (
    <div className="space-y-5">
      {/* Admin / Co-Admin: my own entries, or everyone's (opens on Mine) */}
      {scopeSwitch && <div className="flex justify-end">{scopeSwitch}</div>}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <h2 className="font-semibold text-base flex items-center gap-2"><BarChart3 className="w-4 h-4 text-emerald-400" />
          {t(isDriver ? 'Money in and spending — 12 months to {month}' : 'Income and spending — 12 months to {month}', { month: fmtMonth(month) })}</h2>
        <div className="flex items-center gap-4 text-[11px] text-slate-400">
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> {t(isDriver ? 'Money in' : 'Income')}</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" /> {t('Spending')}</span>
        </div>
        {/* simple bar chart: two bars per month, same scale */}
        <div className="flex items-end gap-1.5 h-40 border-b border-slate-700">
          {byMonth.map((r) => (
            <div key={r.m} className="flex-1 h-full flex items-end justify-center gap-0.5"
              title={fmtMonth(r.m) + ' — ' + t('Income') + ' ' + formatMoney(r.inc) + ' · ' + t('Spending') + ' ' + formatMoney(r.out)}>
              <div className="w-1/2 max-w-3 bg-emerald-500 rounded-t" style={{ height: (r.inc / max) * 100 + '%' }} />
              <div className="w-1/2 max-w-3 bg-rose-500 rounded-t" style={{ height: (r.out / max) * 100 + '%' }} />
            </div>
          ))}
        </div>
        <div className="flex gap-1.5 text-[10px] text-slate-500">
          {byMonth.map((r) => <div key={r.m} className="flex-1 text-center">{fmtMonth(r.m).split(' ')[0]}</div>)}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-slate-400 text-left">
              <th className="py-1 font-medium">{t('Month')}</th><th className="text-right font-medium">{t(isDriver ? 'Money in' : 'Income')}</th>
              <th className="text-right font-medium">{t('Spending')}</th><th className="text-right font-medium">{t('Net')}</th>
            </tr></thead>
            <tbody>
              {[...byMonth].reverse().map((r) => (
                <tr key={r.m} className="border-t border-slate-800">
                  <td className="py-1">{fmtMonth(r.m)}</td>
                  <td className="text-right text-emerald-300">{formatMoney(r.inc)}</td>
                  <td className="text-right text-rose-300">{formatMoney(r.out)}</td>
                  <td className={'text-right ' + (r.net < 0 ? 'text-amber-300' : 'text-slate-200')}>{formatMoney(r.net)}</td>
                </tr>
              ))}
              <tr className="border-t border-slate-600 font-semibold">
                <td className="py-1">{t('12 months')}</td>
                <td className="text-right text-emerald-300">{formatMoney(tot.inc)}</td>
                <td className="text-right text-rose-300">{formatMoney(tot.out)}</td>
                <td className="text-right">{formatMoney(tot.inc - tot.out)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <h2 className="font-semibold text-base flex items-center gap-2"><Search className="w-4 h-4 text-sky-400" /> {t('Search all entries')}</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <input className={field + ' col-span-2'} placeholder={t('Text (description, person, category)')} value={q.text} onChange={set('text')} />
          <select className={field} value={q.type} onChange={set('type')}>
            <option value="">{t('All types')}</option>
            <option value="income">{t('Income')}</option><option value="expense">{t('Expense')}</option><option value="transfer">{t('Transfer')}</option>
          </select>
          <select className={field} value={q.category} onChange={set('category')}>
            <option value="">{t('All categories')}</option>
            {cats.map((c) => <option key={c} value={c}>{t(c)}</option>)}
          </select>
          {!isDriver && (
            <select className={field} value={q.person} onChange={set('person')}>
              <option value="">{t('Everyone')}</option>
              {people.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          )}
          <label className="text-[10px] text-slate-500">{t('From')}<input type="date" className={field} value={q.from} onChange={set('from')} /></label>
          <label className="text-[10px] text-slate-500">{t('To')}<input type="date" className={field} value={q.to} onChange={set('to')} /></label>
          <input type="number" step="any" className={field} placeholder={t('Min USD')} value={q.min} onChange={set('min')} />
          <input type="number" step="any" className={field} placeholder={t('Max USD')} value={q.max} onChange={set('max')} />
        </div>
        {active && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <p className="text-slate-300">{t('{n} entries found', { n: found.length })} · <span className="text-emerald-300">{t('in')} {formatMoney(foundIn)}</span> · <span className="text-rose-300">{t('out')} {formatMoney(foundOut)}</span></p>
            <button type="button" onClick={() => setQ({ text: '', type: '', category: '', person: '', from: '', to: '', min: '', max: '' })} className="underline text-slate-400">{t('Clear')}</button>
          </div>
        )}
        <div className="space-y-1.5">
          {found.slice(0, 100).map((x) => (
            <div key={x.id} className="flex items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs">
              <div className="min-w-0">
                <p className="font-medium truncate">{x.note}</p>
                <p className="text-slate-400">{fmtDate(x.date)} · {t(x.category || '')} · {x.member}{accountLabel(x, data.accounts)}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className={x.type === 'income' ? 'text-emerald-300' : x.type === 'expense' ? 'text-rose-300' : 'text-sky-300'}>{formatMoney(usd(x))}</span>
                {canEditTx(x) && <button type="button" onClick={() => startEdit(x)} className="text-slate-500 hover:text-amber-400 p-1" title={t('Edit')}><Pencil className="w-3.5 h-3.5" /></button>}
              </div>
            </div>
          ))}
          {found.length > 100 && <p className="text-[11px] text-slate-500">{t('Showing the newest 100 — narrow the search to see the rest.')}</p>}
          {active && found.length === 0 && <p className="text-xs text-slate-500">{t('Nothing matches.')}</p>}
        </div>
      </div>
    </div>
  );
}

// =====================================================================
// Receipt-reading accuracy (Admin / Co-Admin): for the last 3 months, how
// often the reader (Claude, or the reader on the phone) was right first
// time, field by field. "Right first time" = the person saved exactly what
// was read; a field the reader could not find counts as not right.
// See lib/scanAccuracy.js. Built from one short line per scanned entry.
// =====================================================================
const FIELD_LABELS = { amount: 'Total', currency: 'Currency', date: 'Date', shop: 'Shop', category: 'Category', paidWith: 'Paid with' };
export function ScanAccuracy({ data, month }) {
  const months = [0, 1, 2].map((i) => {
    const d = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 - i, 1);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  });
  const by = summarise(data.scanChecks || [], months);
  const readers = [['claude', 'Claude'], ['phone', 'Reader on the phone']].filter(([k]) => by[k]);
  const pct = (x) => Math.round(x * 100) + '%';
  return (
    <div className="mt-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
      <h2 className="font-semibold text-base flex items-center gap-2"><ScanLine className="w-4 h-4 text-sky-400" /> {t('Receipt reading accuracy')}</h2>
      <p className="text-[11px] text-slate-400">{t('{from} to {to}. "Right first time" = saved exactly as read; "not found" = the reader found nothing and it was typed.', { from: fmtMonth(months[2]), to: fmtMonth(months[0]) })}</p>
      {readers.length === 0 && <p className="text-xs text-slate-500">{t('No scanned receipts saved in these months yet.')}</p>}
      {readers.map(([k, name]) => {
        const s = by[k];
        return (
          <div key={k} className="space-y-1.5">
            <p className="text-sm font-medium">{t(name)} · {s.scans === 1 ? t('1 scan') : t('{n} scans', { n: s.scans })}{s.warned ? ' · ' + t('{n} with a warning', { n: s.warned }) : ''}</p>
            <table className="w-full text-xs">
              <thead><tr className="text-slate-500"><th className="text-left font-normal">{t('Field')}</th><th className="text-right font-normal">{t('Right first time')}</th><th className="text-right font-normal">{t('Corrected')}</th><th className="text-right font-normal">{t('Not found')}</th></tr></thead>
              <tbody>
                {FIELDS.map((f) => (
                  <tr key={f} className="border-t border-slate-800">
                    <td className="py-1">{t(FIELD_LABELS[f])}</td>
                    <td className={'text-right font-semibold ' + (s.fields[f].rate >= 0.9 ? 'text-emerald-300' : s.fields[f].rate >= 0.7 ? 'text-amber-300' : 'text-rose-300')}>
                      {pct(s.fields[f].rate)} <span className="text-slate-500 font-normal">({s.fields[f].ok}/{s.scans})</span>
                    </td>
                    <td className="text-right text-slate-300">{s.fields[f].changed}</td>
                    <td className="text-right text-slate-400">{s.fields[f].missing}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
