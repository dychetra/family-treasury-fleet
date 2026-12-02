// =====================================================================
// Shopping.jsx — the family's "to buy" list.
//
// Add things at home ("rice 5 kg", "cooking oil"), choose where they are
// bought (market, supermarket, pharmacy…), and tick them off at the
// shop. Everyone shares one list and sees changes live.
// Asking someone else: choose "For" a family member — the item then
// appears at the top of THEIR list, on their Home screen and in their
// reminder when the app opens, and as a phone notification if they turned
// those on (lib/push.js). A photo can be added (the exact brand or
// size); it is kept small and loaded only when someone taps to see it.
// After shopping, "Log spending" opens the entry form with the bought
// items already written in the description.
// =====================================================================
import React, { useEffect, useState } from 'react';
import { ShoppingCart, Plus, Trash2, Check, Camera, X, Image as ImageIcon, Star, RotateCcw, ThumbsUp, Phone, Video } from 'lucide-react';
import { startCall } from '../lib/calls.js';
import { actions, logProblem } from '../lib/sync.js';
import { t } from '../lib/i18n.js';
import { smallPhoto } from '../lib/photo.js';
import { rankFavorites, suggest } from '../lib/favorites.js';
import { NotifyStrip } from '../ui/NotifyStrip.jsx';
import { notifyAssigned } from '../lib/push.js';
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
  const [sentNote, setSentNote] = useState(''); // what happened to the last notification
  const others = data.users.filter((u) => u.id !== currentUser.id);
  const list = data.shopping || [];
  const open = list.filter((x) => !x.done).sort((a, b) => (a.at || 0) - (b.at || 0));
  const bought = list.filter((x) => x.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const forMe = open.filter((x) => x.forMemberId === currentUser.id);
  // Buy again: the family's usual items (lib/favorites.js), and matches while typing.
  const usual = rankFavorites(data.favorites, open);
  const matches = suggest(data.favorites, item);
  // One tap puts a usual item back on the list, with its usual amount and shop.
  const quickAdd = (f) => actions.addShopping({
    item: f.item, qty: f.qty || '', shop: f.shop || 'Other', done: false, forMemberId: '', forName: '',
    addedById: currentUser.id, addedBy: currentUser.name, at: Date.now()
  });
  const pick = (f) => { setItem(f.item); setQty(f.qty || ''); if (f.shop) setShop(f.shop); };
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
    // For: me (a reminder for myself) or another family member
    const forWho = forId === currentUser.id ? currentUser : others.find((u) => u.id === forId);
    const forOther = forWho && forWho.id !== currentUser.id;
    actions.addShopping({
      item: name.slice(0, 80), qty: qty.trim().slice(0, 30), shop, done: false,
      forMemberId: forWho ? forWho.id : '', forName: forWho ? forWho.name : '',
      addedById: currentUser.id, addedBy: currentUser.name, at: Date.now()
    }, photo).then(async (id) => {
      // a phone notification to that person (not to myself) — and say what happened
      if (!forOther) return;
      if (!id) return setSentNote(t('Not saved, so no notification was sent.'));
      const r = await notifyAssigned(id);
      if (r.status === 'sent') setSentNote('🔔 ' + t('Notification sent to {name}.', { name: forWho.name }));
      else if (r.status === 'no-phones') setSentNote(t('{name} has not turned on notifications on any phone yet.', { name: forWho.name }));
      else if (r.status === 'failed') { setSentNote(t('Could not send the notification: {msg}', { msg: r.error })); logProblem('to-buy notification: ' + r.error); }
    });
    if (forOther) setSentNote(t('Saving, then notifying {name}…', { name: forWho.name }));
    setItem(''); setQty(''); setPhoto(null);
  };
  // Bought (or not yet). An item someone asked of me: tell them it is bought.
  const tick = (x) => actions.tickShopping(x, currentUser).then((ok) => {
    if (ok && !x.done && x.forMemberId && x.addedById !== currentUser.id) notifyAssigned(x.id, 'shopping-done');
  });
  // Thanks / thumbs up for whoever bought it; they get a notification.
  const thank = (x, emoji) => actions.thankShopping(x, emoji).then((ok) => { if (ok) notifyAssigned(x.id, 'shopping-thanks'); });
  // "OK, I'll buy it": the person who asked is told.
  const accept = (x) => actions.acceptShopping(x, currentUser).then((ok) => {
    if (ok && x.addedById !== currentUser.id) notifyAssigned(x.id, 'shopping-accepted');
  });
  const canRemove = (x) => canManage || x.addedById === currentUser.id;
  // Bought items I may remove (mine, or everyone's for Admin / Co-Admin).
  const clearable = bought.filter(canRemove);
  const clear = () => window.confirm(t('Remove {n} bought items from the list?', { n: clearable.length })) && clearable.forEach((x) => actions.deleteShopping(x));
  // Today's bought items, for the spending entry.
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const boughtToday = bought.filter((x) => (x.doneAt || 0) >= today.getTime() && x.doneById === currentUser.id);

  // The rest of the list, grouped by where to buy.
  const groups = SHOPS.map((s) => [s, rest.filter((x) => (x.shop || 'Other') === s)]).filter(([, rows]) => rows.length);

  // The other person on an item (who asked me, or who I asked): call them in the app.
  const callFor = (x) => {
    const otherId = x.forMemberId === currentUser.id ? x.addedById : x.addedById === currentUser.id ? x.forMemberId : '';
    const other = otherId && otherId !== currentUser.id ? data.users.find((u) => u.id === otherId) : null;
    return other ? { id: other.id, name: other.name } : null;
  };
  const Row = ({ x }) => (
    <li className={'flex items-center gap-3 bg-slate-950 border rounded-xl px-3 py-2.5 ' + (x.forMemberId === currentUser.id ? 'border-yellow-400/50' : 'border-slate-800')}>
      <button type="button" onClick={() => tick(x)} className="h-6 w-6 rounded-full border-2 border-yellow-300 shrink-0" title={t('Mark bought')} />
      <div className="min-w-0 flex-1">
        <p className="text-sm truncate">{x.item}{x.qty ? <span className="text-slate-400"> · {x.qty}</span> : null}</p>
        <p className="text-[11px] text-slate-500 truncate">
          {x.forMemberId
            ? (x.forMemberId === currentUser.id ? (x.addedById === currentUser.id ? t('for me') : t('{name} asked you', { name: x.addedBy || '?' })) : t('for {name}', { name: x.forName || '?' }) + ' · ' + t('added by {name}', { name: x.addedBy || '?' }))
            : t('added by {name}', { name: x.addedBy || '?' })}
          {x.forMemberId === currentUser.id ? ' · ' + t(x.shop || 'Other') : ''}
          {/* where it stands: waiting → accepted (bought items move to the Bought list) */}
          {x.forMemberId && x.forMemberId !== currentUser.id
            ? ' · ' + (x.acceptedById ? '👍 ' + t('{name} accepted', { name: x.acceptedBy || x.forName || '?' }) : t('waiting for {name}', { name: x.forName || '?' }))
            : x.forMemberId === currentUser.id && x.acceptedById && x.addedById !== currentUser.id ? ' · 👍 ' + t('accepted') : ''}
        </p>
      </div>
      {x.forMemberId === currentUser.id && x.addedById !== currentUser.id && !x.acceptedById && (
        <button type="button" onClick={() => accept(x)} className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950" title={t("OK, I'll buy it")}>
          <ThumbsUp className="w-3.5 h-3.5" /> {t('Accept')}
        </button>
      )}
      {callFor(x) && (
        <>
          <button type="button" onClick={() => startCall(currentUser, callFor(x), false)} className="text-emerald-300 p-1" title={t('Call {name}', { name: callFor(x).name })} aria-label={t('Call {name}', { name: callFor(x).name })}><Phone className="w-4 h-4" /></button>
          <button type="button" onClick={() => startCall(currentUser, callFor(x), true)} className="text-sky-300 p-1" title={t('Video call {name}', { name: callFor(x).name })} aria-label={t('Video call {name}', { name: callFor(x).name })}><Video className="w-4 h-4" /></button>
        </>
      )}
      {x.hasPhoto && <button type="button" onClick={() => setViewing(x)} className="text-sky-400 p-1" title={t('See photo')}><ImageIcon className="w-4 h-4" /></button>}
      {canRemove(x) && <button type="button" onClick={() => actions.deleteShopping(x)} className="text-slate-500 hover:text-rose-400 p-1" title={t('Delete')}><Trash2 className="w-4 h-4" /></button>}
    </li>
  );

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      {viewing && <PhotoViewer x={viewing} onClose={() => setViewing(null)} />}
      <NotifyStrip currentUser={currentUser} />
      {usual.length > 0 && (
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <h2 className="font-semibold text-sm flex items-center gap-2 mb-2"><RotateCcw className="w-4 h-4 text-yellow-300" /> {t('Buy again')}</h2>
          {/* a row you can swipe; ★ = pinned favourite (always first) */}
          <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 snap-x">
            {usual.map((f) => (
              <div key={f.id} className="snap-start shrink-0 w-32 bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-1">
                  <p className="text-sm font-medium leading-tight break-words">{f.item}</p>
                  <button type="button" onClick={() => actions.pinFavorite(f, !f.pinned)} className="shrink-0 -mt-0.5" title={f.pinned ? t('Unpin') : t('Pin as favourite')}>
                    <Star className={'w-4 h-4 ' + (f.pinned ? 'text-yellow-300 fill-yellow-300' : 'text-slate-600')} />
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 leading-tight">{[f.qty, t(f.shop || 'Other')].filter(Boolean).join(' · ')}</p>
                <p className="text-[10px] text-slate-600">{t('bought {n}×', { n: f.count || 0 })}</p>
                {f.onList
                  ? <span className="mt-auto text-[11px] text-emerald-300 text-center py-1">✓ {t('On the list')}</span>
                  : <button type="button" onClick={() => quickAdd(f)} className="mt-auto bg-yellow-400 text-slate-950 text-xs font-semibold rounded-lg py-1.5 flex items-center justify-center gap-1"><Plus className="w-3.5 h-3.5" /> {t('Add')}</button>}
              </div>
            ))}
          </div>
        </section>
      )}
      <form onSubmit={add} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
        <h2 className="font-semibold text-base flex items-center gap-2"><ShoppingCart className="w-4 h-4 text-yellow-300" /> {t('Add something to buy')}</h2>
        <div className="flex gap-2">
          {/* min-w-0: let the boxes shrink to the phone's width */}
          <input className={input + ' min-w-0 flex-1'} placeholder={t('What to buy? (e.g. rice, cooking oil)')} value={item} onChange={(e) => setItem(e.target.value)} autoComplete="off" />
          <input className={input + ' min-w-0 !w-24 shrink-0'} placeholder={t('How much')} value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        {matches.length > 0 && (
          <ul className="bg-slate-950 border border-slate-800 rounded-xl divide-y divide-slate-800 overflow-hidden" aria-label={t('Suggestions')}>
            {matches.map((f) => (
              <li key={f.id}>
                <button type="button" onClick={() => pick(f)} className="w-full text-left px-3 py-2 text-sm flex justify-between gap-2">
                  <span className="truncate">{f.pinned ? '★ ' : ''}{f.item}</span>
                  <span className="text-[11px] text-slate-500 shrink-0">{[f.qty, t(f.shop || 'Other')].filter(Boolean).join(' · ')}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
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
            <option value={currentUser.id}>{t('For: me')}</option>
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
        {sentNote && <p className="text-xs text-sky-300" role="status">{sentNote}</p>}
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
                <span className="text-[11px] shrink-0">{x.doneBy ? t('bought by {name}', { name: x.doneBy }) : ''}</span>
                {/* I asked, someone else bought it: say thanks (sent to them) */}
                {x.addedById === currentUser.id && x.doneById && x.doneById !== currentUser.id && !x.thanks && (
                  <span className="flex gap-1 shrink-0">
                    {['🙏', '👍'].map((e) => (
                      <button key={e} type="button" onClick={() => thank(x, e)} title={e === '🙏' ? t('Thanks') : t('Thumbs up')}
                        className="text-xs px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-200">{e}{e === '🙏' ? ' ' + t('Thanks') : ''}</button>
                    ))}
                  </span>
                )}
                {x.thanks && <span className="text-sm shrink-0" title={x.addedById === currentUser.id ? t('Sent') : t('{name} says thanks', { name: x.addedBy || '?' })}>{x.thanks}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
