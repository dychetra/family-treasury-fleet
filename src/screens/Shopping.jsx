// =====================================================================
// Shopping.jsx — the family's "to buy" list.
//
// Add things at home ("rice 5 kg", "baby milk"), choose where they are
// bought (market, supermarket, pharmacy…), and tick them off at the
// shop. Everyone in the family shares one list and sees changes live.
// The reminder: the Home screen shows how many things are waiting, and
// the pop-up when the app opens lists them once a day.
// After shopping, "Log spending" opens the entry form with the bought
// items already written in the description.
// =====================================================================
import React, { useState } from 'react';
import { ShoppingCart, Plus, Trash2, Check } from 'lucide-react';
import { actions } from '../lib/sync.js';
import { t } from '../lib/i18n.js';
import { input } from '../ui/shared.jsx';

// Where things are bought. Kept in English in the database; shown in the chosen language.
export const SHOPS = ['Market', 'Supermarket', 'Pharmacy', 'Hardware', 'Other'];

export function ShoppingTab({ data, currentUser, canManage, onLogSpending }) {
  const [item, setItem] = useState('');
  const [qty, setQty] = useState('');
  const [shop, setShop] = useState(() => localStorage.getItem('family_1354_shop') || 'Market');
  const list = data.shopping || [];
  const open = list.filter((x) => !x.done).sort((a, b) => (a.at || 0) - (b.at || 0));
  const bought = list.filter((x) => x.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));

  const add = (e) => {
    e.preventDefault();
    const name = item.trim();
    if (!name) return;
    localStorage.setItem('family_1354_shop', shop);
    actions.saveRecord('shopping', {
      item: name.slice(0, 80), qty: qty.trim().slice(0, 30), shop, done: false,
      addedById: currentUser.id, addedBy: currentUser.name, at: Date.now()
    });
    setItem(''); setQty('');
  };
  const tick = (x) => actions.patchRecord('shopping', x.id, x.done
    ? { done: false, doneById: '', doneBy: '', doneAt: 0 }
    : { done: true, doneById: currentUser.id, doneBy: currentUser.name, doneAt: Date.now() });
  const canRemove = (x) => canManage || x.addedById === currentUser.id;
  // Bought items I may remove (mine, or everyone's for Admin / Co-Admin).
  const clearable = bought.filter(canRemove);
  const clear = () => window.confirm(t('Remove {n} bought items from the list?', { n: clearable.length })) && clearable.forEach((x) => actions.deleteRecord('shopping', x.id));
  // Today's bought items, for the spending entry.
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const boughtToday = bought.filter((x) => (x.doneAt || 0) >= today.getTime());

  // The open list, grouped by where to buy.
  const groups = SHOPS.map((s) => [s, open.filter((x) => (x.shop || 'Other') === s)]).filter(([, rows]) => rows.length);

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <form onSubmit={add} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
        <h2 className="font-semibold text-base flex items-center gap-2"><ShoppingCart className="w-4 h-4 text-orange-300" /> {t('Add something to buy')}</h2>
        <div className="flex gap-2">
          {/* min-w-0: let the boxes shrink to the phone's width */}
          <input className={input + ' min-w-0 flex-1'} placeholder={t('What to buy? (e.g. rice, baby milk)')} value={item} onChange={(e) => setItem(e.target.value)} />
          <input className={input + ' min-w-0 !w-24 shrink-0'} placeholder={t('How much')} value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SHOPS.map((s) => (
            <button key={s} type="button" onClick={() => setShop(s)}
              className={'text-xs px-2.5 py-1 rounded-full border ' + (shop === s ? 'bg-orange-400 text-slate-950 border-orange-300 font-semibold' : 'bg-slate-950 text-slate-300 border-slate-700')}>{t(s)}</button>
          ))}
        </div>
        <button className="w-full bg-orange-400 text-slate-950 font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-1.5"><Plus className="w-4 h-4" /> {t('Add to the list')}</button>
      </form>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <h2 className="font-semibold text-base">{t('To buy ({n})', { n: open.length })}</h2>
        {open.length === 0 && <p className="text-xs text-slate-500">{t('Nothing to buy. Add things when you think of them, at home.')}</p>}
        {groups.map(([s, rows]) => (
          <div key={s}>
            <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">{t(s)}</p>
            <ul className="space-y-1.5">
              {rows.map((x) => (
                <li key={x.id} className="flex items-center gap-3 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5">
                  <button type="button" onClick={() => tick(x)} className="h-6 w-6 rounded-full border-2 border-orange-300 shrink-0" title={t('Mark bought')} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm truncate">{x.item}{x.qty ? <span className="text-slate-400"> · {x.qty}</span> : null}</p>
                    <p className="text-[11px] text-slate-500">{t('added by {name}', { name: x.addedBy || '?' })}</p>
                  </div>
                  {canRemove(x) && <button type="button" onClick={() => actions.deleteRecord('shopping', x.id)} className="text-slate-500 hover:text-rose-400 p-1" title={t('Delete')}><Trash2 className="w-4 h-4" /></button>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {bought.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-sm text-slate-300">{t('Bought ({n})', { n: bought.length })}</h2>
            <div className="flex gap-2">
              {boughtToday.length > 0 && (
                <button type="button" onClick={() => onLogSpending(boughtToday.map((x) => x.item + (x.qty ? ' ' + x.qty : '')).join(', '))}
                  className="text-xs px-2.5 py-1.5 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/30">{t('Log spending for today’s items')}</button>
              )}
              {clearable.length > 0 && <button type="button" onClick={clear} className="text-xs px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700">{t('Clear bought')}</button>}
            </div>
          </div>
          <ul className="space-y-1">
            {bought.map((x) => (
              <li key={x.id} className="flex items-center gap-3 text-sm text-slate-500">
                <button type="button" onClick={() => tick(x)} className="h-6 w-6 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center shrink-0" title={t('Not bought yet')}>
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                </button>
                <span className="line-through truncate flex-1">{x.item}{x.qty ? ' · ' + x.qty : ''}</span>
                <span className="text-[11px] shrink-0">{x.doneBy}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
