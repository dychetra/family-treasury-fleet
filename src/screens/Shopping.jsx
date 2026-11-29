// =====================================================================
// Shopping.jsx — the family's "to buy" list.
//
// Add things at home ("rice 5 kg", "baby milk"), choose where they are
// bought (market, supermarket, pharmacy…), and tick them off at the
// shop. Everyone shares one list and sees changes live.
// Asking someone else: choose "For" a family member — the item then
// appears at the top of THEIR list, on their Home screen and in their
// reminder when the app opens. A photo can be added (the exact brand or
// size); it is kept small and loaded only when someone taps to see it.
// After shopping, "Log spending" opens the entry form with the bought
// items already written in the description.
// =====================================================================
import React, { useEffect, useState } from 'react';
import { ShoppingCart, Plus, Trash2, Check, Camera, X, Image as ImageIcon } from 'lucide-react';
import { actions } from '../lib/sync.js';
import { t } from '../lib/i18n.js';
import { smallPhoto } from '../lib/photo.js';
import { input } from '../ui/shared.jsx';

// Where things are bought. Kept in English in the database; shown in the chosen language.
export const SHOPS = ['Market', 'Supermarket', 'Pharmacy', 'Hardware', 'Other'];

// One item's photo, full screen (loaded from the server only now).
function PhotoViewer({ x, onClose }) {
  const [photo, setPhoto] = useState(undefined);
  useEffect(() => {
    let live = true;
    actions.getShoppingPhoto(x.id).then((p) => live && setPhoto(p)).catch(() => live && setPhoto(null));
    return () => { live = false; };
  }, [x.id]);
  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex flex-col items-center justify-center p-4" onClick={onClose}>
      <div className="w-full max-w-md flex items-center justify-between text-sm text-slate-200 mb-2">
        <span className="truncate">{x.item}{x.qty ? ' · ' + x.qty : ''}</span>
        <button type="button" onClick={onClose} className="p-1"><X className="w-5 h-5" /></button>
      </div>
      {photo === undefined ? <p className="text-slate-400 text-sm">{t('Loading…')}</p>
        : photo ? <img src={photo} alt="" className="max-h-[80vh] max-w-full rounded-lg bg-white" />
        : <p className="text-slate-400 text-sm">{t('Photo not available (no signal, or it was removed).')}</p>}
    </div>
  );
}

export function ShoppingTab({ data, currentUser, canManage, onLogSpending }) {
  const [item, setItem] = useState('');
  const [qty, setQty] = useState('');
  const [shop, setShop] = useState(() => localStorage.getItem('family_1354_shop') || 'Market');
  const [forId, setForId] = useState(''); // '' = anyone
  const [photo, setPhoto] = useState(null); // small photo (data text) waiting to be added
  const [viewing, setViewing] = useState(null);
  const others = data.users.filter((u) => u.id !== currentUser.id);
  const list = data.shopping || [];
  const open = list.filter((x) => !x.done).sort((a, b) => (a.at || 0) - (b.at || 0));
  const bought = list.filter((x) => x.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const forMe = open.filter((x) => x.forMemberId === currentUser.id);
  const rest = open.filter((x) => x.forMemberId !== currentUser.id);

  const takePhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) setPhoto(await smallPhoto(file).catch(() => null));
  };
  const add = (e) => {
    e.preventDefault();
    const name = item.trim();
    if (!name) return;
    localStorage.setItem('family_1354_shop', shop);
    const forWho = others.find((u) => u.id === forId);
    actions.addShopping({
      item: name.slice(0, 80), qty: qty.trim().slice(0, 30), shop, done: false,
      forMemberId: forWho ? forWho.id : '', forName: forWho ? forWho.name : '',
      addedById: currentUser.id, addedBy: currentUser.name, at: Date.now()
    }, photo);
    setItem(''); setQty(''); setPhoto(null);
  };
  const tick = (x) => actions.patchRecord('shopping', x.id, x.done
    ? { done: false, doneById: '', doneBy: '', doneAt: 0 }
    : { done: true, doneById: currentUser.id, doneBy: currentUser.name, doneAt: Date.now() });
  const canRemove = (x) => canManage || x.addedById === currentUser.id;
  // Bought items I may remove (mine, or everyone's for Admin / Co-Admin).
  const clearable = bought.filter(canRemove);
  const clear = () => window.confirm(t('Remove {n} bought items from the list?', { n: clearable.length })) && clearable.forEach((x) => actions.deleteShopping(x));
  // Today's bought items, for the spending entry.
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const boughtToday = bought.filter((x) => (x.doneAt || 0) >= today.getTime() && x.doneById === currentUser.id);

  // The rest of the list, grouped by where to buy.
  const groups = SHOPS.map((s) => [s, rest.filter((x) => (x.shop || 'Other') === s)]).filter(([, rows]) => rows.length);

  const Row = ({ x }) => (
    <li className={'flex items-center gap-3 bg-slate-950 border rounded-xl px-3 py-2.5 ' + (x.forMemberId === currentUser.id ? 'border-yellow-400/50' : 'border-slate-800')}>
      <button type="button" onClick={() => tick(x)} className="h-6 w-6 rounded-full border-2 border-yellow-300 shrink-0" title={t('Mark bought')} />
      <div className="min-w-0 flex-1">
        <p className="text-sm truncate">{x.item}{x.qty ? <span className="text-slate-400"> · {x.qty}</span> : null}</p>
        <p className="text-[11px] text-slate-500 truncate">
          {x.forMemberId
            ? (x.forMemberId === currentUser.id ? t('{name} asked you', { name: x.addedBy || '?' }) : t('for {name}', { name: x.forName || '?' }) + ' · ' + t('added by {name}', { name: x.addedBy || '?' }))
            : t('added by {name}', { name: x.addedBy || '?' })}
          {x.forMemberId === currentUser.id ? ' · ' + t(x.shop || 'Other') : ''}
        </p>
      </div>
      {x.hasPhoto && <button type="button" onClick={() => setViewing(x)} className="text-sky-400 p-1" title={t('See photo')}><ImageIcon className="w-4 h-4" /></button>}
      {canRemove(x) && <button type="button" onClick={() => actions.deleteShopping(x)} className="text-slate-500 hover:text-rose-400 p-1" title={t('Delete')}><Trash2 className="w-4 h-4" /></button>}
    </li>
  );

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      {viewing && <PhotoViewer x={viewing} onClose={() => setViewing(null)} />}
      <form onSubmit={add} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
        <h2 className="font-semibold text-base flex items-center gap-2"><ShoppingCart className="w-4 h-4 text-yellow-300" /> {t('Add something to buy')}</h2>
        <div className="flex gap-2">
          {/* min-w-0: let the boxes shrink to the phone's width */}
          <input className={input + ' min-w-0 flex-1'} placeholder={t('What to buy? (e.g. rice, baby milk)')} value={item} onChange={(e) => setItem(e.target.value)} />
          <input className={input + ' min-w-0 !w-24 shrink-0'} placeholder={t('How much')} value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SHOPS.map((s) => (
            <button key={s} type="button" onClick={() => setShop(s)}
              className={'text-xs px-2.5 py-1 rounded-full border ' + (shop === s ? 'bg-yellow-400 text-slate-950 border-yellow-300 font-semibold' : 'bg-slate-950 text-slate-300 border-slate-700')}>{t(s)}</button>
          ))}
        </div>
        <div className="flex gap-2 items-center">
          {/* who should buy it: anyone, or one family member (it shows on their screen) */}
          <select className={input + ' min-w-0 flex-1'} value={forId} onChange={(e) => setForId(e.target.value)} title={t('Who should buy it?')}>
            <option value="">{t('For: anyone')}</option>
            {others.map((u) => <option key={u.id} value={u.id}>{t('For: {name}', { name: u.name })}</option>)}
          </select>
          <label className="cursor-pointer shrink-0 inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-xl bg-sky-500/15 text-sky-300 border border-sky-500/30">
            <Camera className="w-4 h-4" /> {t('Photo')}
            <input type="file" accept="image/*" capture="environment" onChange={takePhoto} className="hidden" />
          </label>
        </div>
        {photo && (
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <img src={photo} alt="" className="h-14 w-14 object-cover rounded-lg border border-slate-700" />
            <span className="flex-1">{t('Photo added ({kb} KB)', { kb: Math.round(photo.length * 0.75 / 1024) })}</span>
            <button type="button" onClick={() => setPhoto(null)} className="p-1 text-slate-500" title={t('Remove')}><X className="w-4 h-4" /></button>
          </div>
        )}
        <button className="w-full bg-yellow-400 text-slate-950 font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-1.5"><Plus className="w-4 h-4" /> {t('Add to the list')}</button>
      </form>

      {forMe.length > 0 && (
        <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-2xl p-4 space-y-2">
          <h2 className="font-semibold text-base text-yellow-200">{t('For you to buy ({n})', { n: forMe.length })}</h2>
          <ul className="space-y-1.5">{forMe.map((x) => <Row key={x.id} x={x} />)}</ul>
        </div>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <h2 className="font-semibold text-base">{t('To buy ({n})', { n: rest.length })}</h2>
        {rest.length === 0 && <p className="text-xs text-slate-500">{t('Nothing to buy. Add things when you think of them, at home.')}</p>}
        {groups.map(([s, rows]) => (
          <div key={s}>
            <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">{t(s)}</p>
            <ul className="space-y-1.5">{rows.map((x) => <Row key={x.id} x={x} />)}</ul>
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
