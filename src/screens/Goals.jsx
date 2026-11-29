// =====================================================================
// Goals.jsx — savings goals (Admin and Co-Admin).
// Set a goal (what, how much in USD, by when), then add money to it as it
// is put aside. Each goal shows saved / target, what to put aside each
// month from now, and whether saving is on track. See lib/goals.js.
// Putting money aside here is a record only: it does not change the cash
// balance or the budgets.
// =====================================================================
import React, { useState } from 'react';
import { Target, Plus, Trash2 } from 'lucide-react';
import { actions } from '../lib/sync.js';
import { t } from '../lib/i18n.js';
import { todayLocal, fmtDate } from '../lib/data.js';
import { goalStatus } from '../lib/goals.js';
import { input } from '../ui/shared.jsx';

// The progress bar and the one-line status, also used on Home.
export function GoalBar({ g, formatMoney, today }) {
  const s = goalStatus(g, today);
  const tone = s.done ? 'bg-emerald-400' : s.late ? 'bg-rose-400' : s.onTrack ? 'bg-sky-400' : 'bg-amber-400';
  return (
    <div className="space-y-1">
      <div className="flex justify-between gap-2 text-sm">
        <span className="font-medium truncate">{g.name}</span>
        <span className="text-slate-300 shrink-0">{formatMoney(s.saved)} / {formatMoney(s.target)}</span>
      </div>
      <div className="h-2 rounded-full bg-slate-800 overflow-hidden"><div className={'h-full ' + tone} style={{ width: Math.round(s.pct * 100) + '%' }} /></div>
      <p className="text-[11px] text-slate-400">
        {s.done ? t('Reached — well done.')
          : s.late ? t('Target date passed; {amount} still to go.', { amount: formatMoney(s.left) })
          : t('{amount}/month until {date}', { amount: formatMoney(s.perMonth), date: fmtDate(g.targetDate) })
            + ' · ' + (s.onTrack ? t('on track') : t('behind plan'))}
      </p>
    </div>
  );
}

export function GoalsTab({ data, currentUser, formatMoney }) {
  const today = todayLocal();
  const goals = [...(data.goals || [])].sort((a, b) => (a.targetDate || '').localeCompare(b.targetDate || ''));
  const [draft, setDraft] = useState({ name: '', target: '', date: '' });
  const [adding, setAdding] = useState({}); // goalId -> amount typed

  const create = (e) => {
    e.preventDefault();
    const target = parseFloat(draft.target);
    if (!draft.name.trim() || !(target > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) return;
    actions.saveRecord('goals', { name: draft.name.trim().slice(0, 60), targetUSD: target, targetDate: draft.date, startDate: today,
      entries: [], createdById: currentUser.id, createdBy: currentUser.name });
    setDraft({ name: '', target: '', date: '' });
  };
  const putAside = (g) => {
    const amt = parseFloat(adding[g.id]);
    if (!amt) return;
    actions.addGoalEntry(g.id, { date: today, amountUSD: amt, by: currentUser.name, byId: currentUser.id, at: Date.now() });
    setAdding({ ...adding, [g.id]: '' });
  };
  const remove = (g) => window.confirm(t('Delete the goal "{name}" and its record of money put aside?', { name: g.name })) && actions.deleteRecord('goals', g.id);

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <form onSubmit={create} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
        <h2 className="font-semibold text-base flex items-center gap-2"><Target className="w-4 h-4 text-pink-300" /> {t('New savings goal')}</h2>
        <input className={input} placeholder={t('What for? (e.g. Holiday 2027, new car)')} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <div className="grid grid-cols-2 gap-2">
          <input className={input + ' min-w-0'} type="number" step="any" min="0" placeholder={t('Target (USD)')} value={draft.target} onChange={(e) => setDraft({ ...draft, target: e.target.value })} />
          <input className={input + ' min-w-0'} type="date" min={today} value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} title={t('By when')} />
        </div>
        <button className="w-full bg-pink-400 text-slate-950 font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-1.5"><Plus className="w-4 h-4" /> {t('Add goal')}</button>
        <p className="text-[11px] text-slate-500">{t('Money put aside for a goal is a record only: it does not change the cash balance or the budgets.')}</p>
      </form>

      {goals.length === 0 && <p className="text-xs text-slate-500 text-center">{t('No goals yet.')}</p>}
      {goals.map((g) => {
        const s = goalStatus(g, today);
        return (
          <div key={g.id} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <GoalBar g={g} formatMoney={formatMoney} today={today} />
            {!s.done && (
              <div className="flex gap-2">
                <input className={input + ' min-w-0 flex-1'} type="number" step="any" placeholder={t('Amount put aside (USD)')} value={adding[g.id] || ''}
                  onChange={(e) => setAdding({ ...adding, [g.id]: e.target.value })} />
                <button type="button" onClick={() => putAside(g)} className="px-3 rounded-xl text-sm bg-pink-400 text-slate-950 font-semibold shrink-0">{t('Add')}</button>
              </div>
            )}
            {(g.entries || []).length > 0 && (
              <details className="text-xs text-slate-400">
                <summary className="cursor-pointer">{t('Money put aside ({n})', { n: g.entries.length })}</summary>
                <ul className="mt-1 space-y-0.5">
                  {[...g.entries].sort((a, b) => (b.at || 0) - (a.at || 0)).map((e, i) => (
                    <li key={i} className="flex justify-between gap-2"><span>{fmtDate(e.date)} · {e.by}</span><span>{formatMoney(e.amountUSD)}</span></li>
                  ))}
                </ul>
              </details>
            )}
            <div className="flex justify-between items-center text-[11px] text-slate-500">
              <span>{t('Set by {name}', { name: g.createdBy || '?' })}</span>
              <button type="button" onClick={() => remove(g)} className="p-1 hover:text-rose-400" title={t('Delete')}><Trash2 className="w-4 h-4" /></button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
