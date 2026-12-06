// =====================================================================
// Spending.jsx — Income & Spending tab: entry form + ledger, budgets, accounts,
// month close and recurring entries.
// (Moved out of App.jsx unchanged; see App.jsx for how the screens fit.)
// =====================================================================
import React, { useState, useEffect } from 'react';
import { Plus, Trash2, ArrowUpCircle, ArrowDownCircle, ArrowRightLeft, ScanLine, Image as ImageIcon, X, Receipt, PiggyBank, Repeat, FileSpreadsheet, Pencil, Landmark, LockKeyhole, Unlock } from 'lucide-react';
import { actions } from '../lib/sync.js';
import { todayLocal, fmtDate, fmtMonth, entryUSD } from '../lib/data.js';
import { readReceipt, categoryFor } from '../lib/ocr.js';
import { RELAY_URL, readWithClaude, checkReceipt } from '../lib/receiptAI.js';
import { smallPhoto } from '../lib/photo.js';
import { findDuplicate } from '../lib/dupes.js';
import { compareScan } from '../lib/scanAccuracy.js';
import { t, roleName } from '../lib/i18n.js';
import RecordList from '../components/RecordList.jsx';
import { isHidden, MASK } from '../lib/privacy.js';
import { downloadMonthWorkbook } from '../lib/excel.js';
import { ACCOUNT_MOVE_CAT, accountBalance, needsAccount, monthEnd, matches } from '../lib/accounts.js';
import { computeNetWorth } from '../lib/networth.js';
import { DRIVER_EXPENSE_CATS, EXPENSE_CATS, INCOME_CATS, PAY_METHODS, TRANSFER_CAT, accountLabel, displayCurrencyOf, input, money2, recurringInfo } from '../ui/shared.jsx';

// What a receipt scan read: the photo beside each field found (✓) or not
// found (—), the items on the bill, and the raw text for checking. The
// form below is already filled in; nothing is saved until Save is tapped.
// A receipt photo, full screen. Loaded from the server only now.
function ReceiptViewer({ tx, onClose }) {
  const [state, setState] = useState({ busy: true, photo: null });
  useEffect(() => {
    let live = true;
    actions.getReceipt(tx.id)
      .then((photo) => live && setState({ busy: false, photo }))
      .catch(() => live && setState({ busy: false, photo: null }));
    return () => { live = false; };
  }, [tx.id]);
  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex flex-col items-center justify-center p-4" onClick={onClose}>
      <div className="w-full max-w-md flex items-center justify-between text-sm text-slate-200 mb-2">
        <span className="truncate">{tx.note} · {fmtDate(tx.date)}</span>
        <button type="button" onClick={onClose} className="p-1"><X className="w-5 h-5" /></button>
      </div>
      {state.busy ? <p className="text-slate-400 text-sm">{t('Loading…')}</p>
        : state.photo ? <img src={state.photo} alt="" className="max-h-[80vh] max-w-full rounded-lg bg-white" />
        : <p className="text-slate-400 text-sm">{t('Photo not available (no signal, or it was removed).')}</p>}
    </div>
  );
}

function ScanResult({ r, onClose, onKeep }) {
  const [big, setBig] = useState(false);
  const money = (n) => n == null ? '' : n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  const rows = [
    ['Shop', r.merchant !== 'Scanned receipt' ? r.merchant : null],
    ['Total', r.amount != null ? money(r.amount) + (r.currency ? ' ' + r.currency : '') : null],
    ['Date', r.date ? fmtDate(r.date) : null],
    ['Paid with', r.payLabel ? t(r.payLabel) : null],
    ['Category', r.category ? t(r.category) : null]
  ];
  return (
    <div className="bg-slate-950 border border-sky-500/30 rounded-xl p-3 space-y-2">
      <div className="flex items-start gap-3">
        <button type="button" onClick={() => setBig(!big)} className="shrink-0" title={t('Tap to enlarge')}>
          <img src={r.photo} alt="" className={(big ? 'w-48' : 'w-16') + ' rounded-lg border border-slate-700 object-cover'} />
        </button>
        <dl className="flex-1 min-w-0 text-xs space-y-0.5">
          {rows.map(([label, v]) => (
            <div key={label} className="flex gap-2">
              <dt className="text-slate-500 w-16 shrink-0">{t(label)}</dt>
              <dd className={'min-w-0 break-words ' + (v ? 'text-slate-100' : 'text-slate-500')}>
                {v ? '✓ ' + v
                  : label === 'Date' ? '— ' + t('not on the bill — today used')
                  : label === 'Paid with' && r.payKept ? '— ' + t('not on the bill — kept: {name}', { name: t(r.payKept) })
                  : '— ' + t('not found')}
              </dd>
            </div>
          ))}
        </dl>
        <button type="button" onClick={onClose} className="text-slate-500 p-0.5" title={t('Close')}><X className="w-4 h-4" /></button>
      </div>
      <p className="text-[11px] text-slate-500">{r.source === 'claude' ? t('Read by Claude, then checked by the app.') : t('Read on this phone.')}</p>
      {r.source === 'claude' && (r.checks?.length
        ? <ul className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5 space-y-0.5">{r.checks.map((c, i) => <li key={i}>⚠ {c}</li>)}</ul>
        : <p className="text-[11px] text-emerald-300">✓ {t('Checks passed: items add up to the total, date and currency look right.')}</p>)}
      {r.items?.length > 0 && (
        <div className="text-[11px]">
          <p className="text-slate-400 mb-0.5">{t('Items on the bill ({n})', { n: r.items.length })}</p>
          <ul className="space-y-0.5">
            {r.items.map((it, i) => (
              <li key={i} className="flex justify-between gap-2 text-slate-300"><span className="truncate">{it.name}</span><span>{money(it.amount)}</span></li>
            ))}
          </ul>
        </div>
      )}
      <details className="text-[11px] text-slate-500">
        <summary className="cursor-pointer">{t('What the reader saw')}</summary>
        <pre className="whitespace-pre-wrap mt-1 max-h-40 overflow-auto">{r.text}</pre>
      </details>
      {r.small && (
        <label className="flex items-center gap-2 text-[11px] text-slate-300">
          <input type="checkbox" checked={r.keep} onChange={(e) => onKeep(e.target.checked)} />
          {t('Keep this photo with the entry ({kb} KB)', { kb: Math.round(r.small.length * 0.75 / 1024) })}
        </label>
      )}
      <p className="text-[11px] text-amber-300">{t('Check the form below before saving.')}</p>
    </div>
  );
}

// =====================================================================
// Income & Spending tab: log an entry, then see the chosen month's list.
// Three entry types: Income, Expense, and Transfer (a float given to a
// family member, which moves money but is not income or spending).
// =====================================================================
export function SpendingTab({ data, currentUser, isDriver, canManage, month, formatMoney, visible, listed = visible, scopeSwitch = null, everyone = false, inMonth, editTx, setEditTx, canEditTx, isLocked, quick }) {
  const types = isDriver ? ['expense', 'transfer'] : ['income', 'expense', 'transfer'];
  const [type, setType] = useState('expense');
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [date, setDate] = useState(todayLocal());
  const cats = type === 'income' ? INCOME_CATS : isDriver ? DRIVER_EXPENSE_CATS : EXPENSE_CATS;
  const [category, setCategory] = useState(cats[0]);
  const others = data.users.filter((u) => u.id !== currentUser.id);
  // Transfer target: 'm:<id>' = a float to a family member, 'a:<id>' = a move into one of our accounts.
  const [target, setTarget] = useState(others[0] ? 'm:' + others[0].id : '');
  // Which account the money came from / went into (Admin and Co-Admin only).
  const accounts = isDriver ? [] : data.accounts || [];
  // "Paid with": one of our accounts ('a:<id>'), a common way to pay
  // ('p:Cash', 'p:ABA'…) or another bank typed in ('other'). The last
  // choice is remembered on this phone.
  const [payWith, setPayWith] = useState(() => localStorage.getItem('family_1354_pay_with') || '');
  const [payOther, setPayOther] = useState(() => localStorage.getItem('family_1354_pay_other') || '');
  const accountNames = new Set(accounts.map((a) => a.name.trim().toLowerCase()));
  const methods = PAY_METHODS.filter((m) => !accountNames.has(m.toLowerCase()));
  const accountId = payWith.startsWith('a:') && accounts.some((a) => 'a:' + a.id === payWith) ? payWith.slice(2) : '';
  const paidWithName = () => accountId ? accounts.find((a) => a.id === accountId).name
    : payWith.startsWith('p:') ? payWith.slice(2) : payWith === 'other' ? payOther.trim() : '';
  const formRef = React.useRef(null);
  // The target actually used: what was picked, or else the first choice in the list
  // (accounts arrive a moment after the screen opens, so the first pick may be empty).
  const targetChoices = [...others.map((u) => 'm:' + u.id), ...accounts.map((a) => 'a:' + a.id)];
  const tgt = targetChoices.includes(target) ? target : targetChoices[0] || '';

  // Editing: copy the entry into the form, and scroll the form into view.
  useEffect(() => {
    if (!editTx) return;
    setType(editTx.type);
    setNote(editTx.note || '');
    setAmount(String(editTx.amount ?? ''));
    setCurrency(editTx.currency || 'USD');
    setDate(editTx.date || todayLocal());
    setCategory(editTx.category || '');
    setPayWith(editTx.accountId ? 'a:' + editTx.accountId : !editTx.paidWith ? '' : PAY_METHODS.includes(editTx.paidWith) ? 'p:' + editTx.paidWith : 'other');
    setPayOther(editTx.accountId || PAY_METHODS.includes(editTx.paidWith) ? '' : editTx.paidWith || '');
    if (editTx.type === 'transfer') setTarget(editTx.toAccountId ? 'a:' + editTx.toAccountId : 'm:' + editTx.memberId);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [editTx]);
  const resetForm = () => { setNote(''); setAmount(''); setOcr({ busy: false, msg: '' }); setEditTx(null); clearScan(); };
  const [ocr, setOcr] = useState({ busy: false, msg: '' });

  const switchType = (ty) => {
    setType(ty);
    setCategory(ty === 'income' ? INCOME_CATS[0] : ty === 'expense' ? (isDriver ? DRIVER_EXPENSE_CATS : EXPENSE_CATS)[0] : TRANSFER_CAT);
  };

  // A quick action from Home: pick the entry type (or open the camera for
  // a receipt) and bring the form into view.
  // Two ways in: fileRef opens the phone's camera straight away
  // (capture="environment" = back camera); galleryRef picks a photo
  // already taken. On a computer both open the file picker.
  const fileRef = React.useRef(null);
  const galleryRef = React.useRef(null);
  // What the last scan read, shown beside the photo so it can be checked.
  const [scanned, setScanned] = useState(null);
  const [viewing, setViewing] = useState(null); // entry whose receipt photo is open
  const clearScan = () => setScanned((s) => { if (s?.photo) URL.revokeObjectURL(s.photo); return null; });
  useEffect(() => {
    if (!quick) return;
    if (quick.kind === 'scan') { switchType('expense'); fileRef.current?.click(); }
    else if (types.includes(quick.kind)) switchType(quick.kind);
    if (quick.note) setNote(quick.note.slice(0, 120));
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quick?.n]);
  // Read a receipt photo and fill in everything it finds: shop, total,
  // currency, date, how it was paid, and a first guess at the category.
  // Only fills the amount when a "Total" line is found (never a guess).
  const scan = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    clearScan();
    try {
      // 1st choice: Claude through the family relay (reads Khmer + English well).
      // If that is not set up, there is no signal, or it fails: read on the phone.
      let r = null, fellBack = false;
      if (RELAY_URL) {
        setOcr({ busy: true, msg: t('Reading receipt with Claude…') });
        try { r = await readWithClaude(file); } catch { fellBack = true; }
      }
      if (!r) {
        setOcr({ busy: true, msg: (fellBack ? t('Claude not available — reading on the phone instead.') + ' ' : '') + t('Reading receipt… (first scan downloads the reader, needs internet)') });
        // readReceipt cleans the photo first (straightens, resizes, removes shadow / fading).
        r = await readReceipt(file);
      }
      const checks = r.source === 'claude' ? checkReceipt(r, todayLocal()) : [];
      if (type !== 'expense') switchType('expense'); // a bill is spending
      if (r.merchant !== 'Scanned receipt' || !note.trim()) setNote(r.merchant);
      if (r.amount != null) setAmount(String(r.amount));
      if (r.currency) setCurrency(r.currency);
      // the bill's own date; with none printed, today (never a date left over from an earlier scan)
      setDate(r.date && !isLocked(r.date) ? r.date : todayLocal());
      // category: from words on the bill, only if it is one of this person's categories
      const expenseCats = isDriver ? DRIVER_EXPENSE_CATS : EXPENSE_CATS;
      // (Claude's own guess first, if it is one of this person's categories)
      const cat = (r.category && expenseCats.includes(r.category) ? r.category : null) || categoryFor(r.merchant + '\n' + (r.text || ''), expenseCats);
      if (cat) setCategory(cat);
      // paid with: one of our accounts with that bank's name, else the plain method
      let pay = null;
      if (r.paidWith) {
        const acc = accounts.find((a) => a.name.toLowerCase().includes(r.paidWith.toLowerCase()));
        pay = acc ? 'a:' + acc.id : methods.includes(r.paidWith) ? 'p:' + r.paidWith : null;
        if (pay) setPayWith(pay);
      }
      // a small copy to keep with the entry (null if it cannot be made)
      const small = await smallPhoto(file).catch(() => null);
      setScanned({ photo: URL.createObjectURL(file), small, keep: !!small, ...r, category: cat, checks,
        payLabel: pay ? (pay.startsWith('a:') ? accounts.find((a) => 'a:' + a.id === pay).name : r.paidWith) : null,
        payKept: pay ? '' : paidWithName() }); // not on the bill: say which choice the form kept
      // A weak read (no total, or the reader itself unsure) gets photo tips.
      const tip = r.source !== 'claude' && (r.amount == null || r.confidence < 60) ? ' ' + t('For a clearer read: lay the receipt flat, in good light, no shadow, and fill the screen with it.') : '';
      setOcr({
        busy: false,
        msg: (r.amount != null
          ? (r.currency ? t('Found total {amount} {currency}. Check before saving.', { amount: r.amount, currency: r.currency })
            : t('Found total {amount} — currency not shown, please check. Check before saving.', { amount: r.amount }))
          : t('No "Total" line found — please type the amount.')) + tip
      });
    } catch {
      setOcr({ busy: false, msg: t('Could not read the photo — please type it in.') });
    }
  };

  const save = (e) => {
    e.preventDefault();
    const num = parseFloat(amount);
    // Show why it was not saved, and scroll up so the message is seen on a phone.
    const stop = (msg) => { setOcr({ busy: false, msg }); formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    // Say what is missing instead of doing nothing (a silent "cannot save").
    const missing = !note.trim() ? t('Please write a description (what it was for).') : !(num > 0) ? t('Please enter an amount above zero.') : !date ? t('Please choose a date.') : '';
    if (missing) return stop(missing);
    // a closed month cannot gain or change entries (the server refuses too)
    if (isLocked(date) || (editTx && isLocked(editTx.date))) return setOcr({ busy: false, msg: t('{month} is closed — reopen it first (Admin).', { month: fmtMonth(date.slice(0, 7)) }) });
    // A transfer is either a float to a family member, or a move between our accounts.
    const toAccountId = type === 'transfer' && !isDriver && tgt.startsWith('a:') ? tgt.slice(2) : '';
    // Transfers belong to the person RECEIVING the float; an account move stays with whoever typed it.
    const member = type === 'transfer' && !isDriver && !toAccountId ? data.users.find((u) => 'm:' + u.id === tgt) : currentUser;
    if (!member) return stop(t('Please choose who receives it.'));
    if (toAccountId && toAccountId === accountId) return stop(t('Choose two different accounts.')); // moving money into the same account makes no sense
    const fields = {
      type, date, note: note.trim(), amount: num, currency,
      category: type === 'transfer' ? (toAccountId ? ACCOUNT_MOVE_CAT : TRANSFER_CAT) : category,
      accountId: isDriver ? (editTx?.accountId || '') : accountId, toAccountId, paidWith: paidWithName()
    };
    // Already logged? (new entries only; the person decides)
    if (!editTx) {
      const dup = findDuplicate({ ...fields }, visible);
      if (dup && !window.confirm(t('This looks like an entry already logged: "{note}", {amount}, on {date} by {name}. Save anyway?', {
        note: dup.note, amount: (dup.currency === 'KHR' ? Number(dup.amount).toLocaleString() + ' ៛' : '$' + Number(dup.amount).toFixed(2)),
        date: fmtDate(dup.date), name: dup.enteredBy || dup.member || '?' }))) return;
    }
    const photo = scanned?.keep && scanned.small ? scanned.small : null;
    // How the reader did: what it filled in vs what is being saved (new entries only).
    const scanLine = scanned && !editTx ? {
      source: scanned.source === 'claude' ? 'claude' : 'phone', month: todayLocal().slice(0, 7), warned: (scanned.checks || []).length,
      fields: compareScan(scanned, { amount: num, currency, date, note: note.trim(), category, paidWith: paidWithName() })
    } : null;
    if (payWith) localStorage.setItem('family_1354_pay_with', payWith);
    if (payWith === 'other' && payOther.trim()) localStorage.setItem('family_1354_pay_other', payOther.trim());
    if (editTx) {
      // Correcting: keep who it belongs to and who first typed it (a driver
      // cannot change these); keep the entry's own exchange rate unless the
      // currency itself was changed.
      const keepOwner = isDriver || editTx.type !== 'transfer' || (!toAccountId && !editTx.toAccountId && member.id === editTx.memberId);
      actions.saveTx({
        ...editTx, ...fields,
        memberId: keepOwner ? editTx.memberId : member.id, member: keepOwner ? editTx.member : member.name,
        fxRate: currency === editTx.currency ? editTx.fxRate : data.fxRate,
        editedById: currentUser.id, editedBy: currentUser.name, editedAt: Date.now()
      }, currentUser, editTx, photo);
    } else {
      // memberId = whose entry it is; enteredById = who typed it (the server checks both).
      actions.saveTx({
        ...fields, fxRate: data.fxRate, memberId: member.id, member: member.name,
        enteredById: currentUser.id, enteredBy: currentUser.name, createdAt: Date.now()
      }, currentUser, null, photo, scanLine);
    }
    resetForm();
  };

  const remove = (tx) => {
    if (window.confirm(t('Delete "{note}" ({date})? This cannot be undone.', { note: tx.note, date: fmtDate(tx.date) }))) {
      actions.deleteTx(tx, currentUser);
    }
  };

  // Chosen month only, newest first.
  // (listed = what this person chose to see: their own entries, or everyone's)
  const rows = listed.filter(inMonth).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  const label = { income: t('+ Income'), expense: t('− Expense'), transfer: isDriver ? t('Float received') : t('Transfer / Float') };
  const colour = { income: 'bg-emerald-500 text-slate-950', expense: 'bg-rose-500 text-white', transfer: 'bg-sky-500 text-slate-950' };

  return (
    <div className="grid lg:grid-cols-3 gap-5">
      {viewing && <ReceiptViewer tx={viewing} onClose={() => setViewing(null)} />}
      <form ref={formRef} onSubmit={save} className={'bg-slate-900 border rounded-2xl p-4 space-y-3 h-fit ' + (editTx ? 'border-amber-400/60' : 'border-slate-800')}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-base flex items-center gap-2">
            {editTx ? <><Pencil className="w-4 h-4 text-amber-400" /> {t('Edit entry')}</> : <><Plus className="w-4 h-4 text-emerald-400" /> {t('Log entry')}</>}
          </h2>
          <div className="flex items-center gap-1.5">
            {/* camera straight away */}
            <label className="cursor-pointer inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30">
              <ScanLine className="w-3.5 h-3.5" /> {ocr.busy ? t('Reading…') : t('Scan receipt')}
              <input ref={fileRef} type="file" accept="image/*" capture="environment" onChange={scan} disabled={ocr.busy} className="hidden" />
            </label>
            {/* a photo already taken */}
            <label className="cursor-pointer inline-flex items-center p-1.5 rounded-lg bg-slate-800 text-slate-300 border border-slate-700" title={t('Choose a photo already taken')}>
              <ImageIcon className="w-3.5 h-3.5" />
              <input ref={galleryRef} type="file" accept="image/*" onChange={scan} disabled={ocr.busy} className="hidden" />
            </label>
          </div>
        </div>
        {ocr.msg && <p className="text-[11px] text-sky-300 bg-sky-500/10 border border-sky-500/20 rounded-lg px-2.5 py-1.5">{ocr.msg}</p>}
        {scanned && <ScanResult r={scanned} onClose={clearScan} onKeep={(keep) => setScanned((x) => ({ ...x, keep }))} />}

        <div className={'grid gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 ' + (types.length === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
          {types.map((ty) => (
            <button key={ty} type="button" onClick={() => switchType(ty)} disabled={!!editTx && isDriver}
              className={'py-2 rounded-lg text-xs font-semibold ' + (type === ty ? colour[ty] : 'text-slate-400')}>
              {label[ty]}
            </button>
          ))}
        </div>
        {type === 'transfer' && (
          <p className="text-[11px] text-slate-400">
            {isDriver ? t('Money the family gave you to spend (fuel, trips).') : t('Money handed to a family member. Not income or spending — their expenses are counted when they log them.')}
          </p>
        )}
        {type === 'transfer' && !isDriver && (
          <select className={input} value={tgt} onChange={(e) => setTarget(e.target.value)}>
            {others.length === 0 && accounts.length === 0 && <option value="">{t('Add another user first')}</option>}
            {others.map((u) => <option key={u.id} value={'m:' + u.id}>{t('To {name} ({role})', { name: u.name, role: roleName(u.role) })}</option>)}
            {accounts.map((a) => <option key={a.id} value={'a:' + a.id}>{t('Into account: {name}', { name: a.name })}</option>)}
          </select>
        )}
        <input className={input} placeholder={type === 'income' ? t('Source (e.g. November salary)') : t('Description (e.g. EV charge)')} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <input className={input} type="number" step="any" min="0" placeholder={t('Amount')} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <select className={input} value={currency} onChange={(e) => setCurrency(e.target.value)}>
            <option value="USD">USD ($)</option>
            <option value="KHR">KHR (៛)</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input className={input} type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
          {type !== 'transfer' ? (
            <select className={input} value={category} onChange={(e) => setCategory(e.target.value)}>
              {cats.map((c) => <option key={c} value={c}>{t(c)}</option>)}
            </select>
          ) : (
            <div className={input + ' text-slate-400'}>{t(TRANSFER_CAT)}</div>
          )}
        </div>
        <select className={input} value={payWith} onChange={(e) => setPayWith(e.target.value)} title={t('Paid with')}>
          <option value="">{t(type === 'income' ? 'Received in: not set' : 'Paid with: not set')}</option>
          {accounts.map((a) => <option key={a.id} value={'a:' + a.id}>{t(type === 'income' ? 'Into: {name}' : 'From: {name}', { name: a.name + ' (' + a.currency + ')' })}</option>)}
          {methods.map((m) => <option key={m} value={'p:' + m}>{t(type === 'income' ? 'Into: {name}' : 'Paid with: {name}', { name: t(m) })}</option>)}
          <option value="other">{t('Other bank…')}</option>
        </select>
        {payWith === 'other' && <input className={input} placeholder={t('Bank name')} value={payOther} onChange={(e) => setPayOther(e.target.value)} />}
        {isLocked(date) && <p className="text-[11px] text-amber-300">{t('{month} is closed — reopen it first (Admin).', { month: fmtMonth((date || '').slice(0, 7)) })}</p>}
        <div className="flex gap-2">
          <button className={'flex-1 font-semibold py-2.5 rounded-xl text-sm ' + colour[type]}>{editTx ? t('Save changes') : t('Save')}</button>
          {editTx && <button type="button" onClick={resetForm} className="px-4 py-2.5 rounded-xl text-sm bg-slate-800">{t('Cancel')}</button>}
        </div>
        {editTx && isDriver && <p className="text-[11px] text-slate-400">{t('You can correct your own entries for 24 hours after typing them.')}</p>}
        <p className="text-[11px] text-slate-500">{t("KHR is converted at today's rate (1 USD = {rate} ៛) and that rate is kept with the entry.", { rate: data.fxRate.toLocaleString() })}</p>
      </form>

      <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h2 className="font-semibold text-base">{t(isDriver || !everyone ? 'My entries — {month}' : 'Household ledger — {month}', { month: fmtMonth(month) })}</h2>
          {scopeSwitch}
          {/* the statement covers what is listed: my own entries, or (Admin / Co-Admin on "Everyone") the family's */}
          <StatementButton data={data} month={month} people={canManage && everyone ? data.users : [currentUser]} transactions={listed} />
        </div>
        {isLocked(month + '-01') && (
          <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2 flex items-center gap-2">
            <LockKeyhole className="w-4 h-4 text-amber-400 shrink-0" /> {t('{month} is closed: its entries cannot be added, changed or deleted.', { month: fmtMonth(month) })}
          </p>
        )}
        {rows.length === 0 && <p className="text-xs text-slate-500">{t('No entries in {month}.', { month: fmtMonth(month) })}</p>}
        {rows.map((tx) => {
          const Icon = tx.type === 'income' ? ArrowUpCircle : tx.type === 'transfer' ? ArrowRightLeft : ArrowDownCircle;
          const tone = tx.type === 'income' ? 'text-emerald-400' : tx.type === 'transfer' ? 'text-sky-400' : 'text-rose-400';
          const sign = tx.type === 'expense' || (isDriver && tx.floatReturn) ? '−' : tx.type === 'income' ? '+' : isDriver ? '+' : tx.floatReturn ? '←' : '→';
          return (
            <div key={tx.id} className="flex items-center justify-between gap-3 bg-slate-950 border border-slate-800 rounded-xl p-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className={'w-4 h-4 shrink-0 ' + tone} />
                <div className="min-w-0">
                  <p className="font-medium text-sm truncate">{tx.note}</p>
                  <p className="text-xs text-slate-400">
                    {fmtDate(tx.date)} · {t(tx.category)} · <span className="text-emerald-400">{tx.floatReturn ? t('returned by {name}', { name: tx.member }) : tx.type === 'transfer' && !tx.toAccountId ? t('to {name}', { name: tx.member }) : tx.member}</span>
                    {tx.enteredBy && tx.enteredBy !== tx.member ? t(' · by {name}', { name: tx.enteredBy }) : ''}
                    {accountLabel(tx, data.accounts)}
                    {tx.editedBy ? t(' · edited by {name}', { name: tx.editedBy }) : ''}
                    {tx._pending && <span className="text-amber-300"> · {t('not uploaded yet')}</span>}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="text-right">
                  <p className={'font-semibold text-sm ' + tone}>
                    {sign}{isHidden() ? MASK : tx.currency === 'KHR' ? tx.amount.toLocaleString() + ' ៛' : '$' + tx.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                  {tx.currency !== displayCurrencyOf(formatMoney) && <p className="text-xs text-slate-400">≈ {formatMoney(entryUSD(tx, data.fxRate))}</p>}
                </div>
                {tx.hasReceipt && (
                  <button onClick={() => setViewing(tx)} className="text-sky-400 hover:text-sky-300 p-1" title={t('See receipt photo')}><Receipt className="w-4 h-4" /></button>
                )}
                {canEditTx(tx) && (
                  <button onClick={() => setEditTx(tx)} className="text-slate-500 hover:text-amber-400 p-1" title={t('Edit')}><Pencil className="w-4 h-4" /></button>
                )}
                {(canManage || tx.enteredById === currentUser.id) && !isLocked(tx.date) && (
                  <button onClick={() => remove(tx)} className="text-slate-500 hover:text-rose-400 p-1" title={t('Delete')}><Trash2 className="w-4 h-4" /></button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// =====================================================================
// Month close (Admin locks; Admin and Co-Admin see the status).
// Locking a month stops anyone adding, changing or deleting its entries —
// the database refuses it, not just this screen — and saves a net-worth
// snapshot for that month end. Unlocking is recorded in the change history.
// =====================================================================
export function MonthClosePanel({ data, month, currentUser, isAdmin }) {
  const lock = (data.lockedMonths || {})[month];
  const end = monthEnd(month);
  const today = todayLocal();
  // Account checks for this month (from the Accounts panel).
  const accounts = (data.accounts || []).filter((a) => (a.openingDate || '') <= end);
  const checks = accounts.map((a) => {
    const c = (a.checks || {})[month];
    if (!c) return { a, state: 'none' };
    return { a, state: matches(c.balance - accountBalance(a, data.transactions, c.date), a.currency) ? 'ok' : 'diff' };
  });
  const ok = checks.filter((c) => c.state === 'ok').length;
  const doLock = () => {
    const warn = accounts.length && ok < accounts.length ? '\n\n' + t('{n} of {total} accounts are not checked or do not match.', { n: accounts.length - ok, total: accounts.length }) : '';
    if (!window.confirm(t('Close {month}? Nobody (you included) can then add, change or delete its entries until you reopen it.', { month: fmtMonth(month) }) + warn)) return;
    const nw = computeNetWorth(data, end);
    actions.lockMonth(month, currentUser, { assets: nw.assets, liabilities: nw.liabilities, net: nw.net, asOf: end, fx: nw.fx });
  };
  const doUnlock = () => window.confirm(t('Reopen {month}? Its entries can then be changed again; this is recorded in the change history.', { month: fmtMonth(month) })) && actions.unlockMonth(month, currentUser);

  return (
    <div className="mt-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-base flex items-center gap-2">
          {lock ? <LockKeyhole className="w-4 h-4 text-amber-400" /> : <Unlock className="w-4 h-4 text-slate-400" />} {t('Month close — {month}', { month: fmtMonth(month) })}
        </h2>
        {isAdmin && (lock
          ? <button type="button" onClick={doUnlock} className="text-xs px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700">{t('Reopen month')}</button>
          : <button type="button" onClick={doLock} disabled={month > today.slice(0, 7)}
              className="text-xs px-2.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-semibold disabled:opacity-40">{t('Close month')}</button>)}
      </div>
      {lock
        ? <p className="text-xs text-amber-200">{t('Closed by {name} on {date}. Entries dated in {month} cannot be added, changed or deleted.', { name: lock.by, date: fmtDate(new Date(lock.at).toISOString().slice(0, 10)), month: fmtMonth(month) })}</p>
        : <p className="text-xs text-slate-400">{t('Open. When the month is complete and the accounts match the statements, the Admin closes it.')}</p>}
      {accounts.length > 0 && (
        <ul className="text-xs space-y-0.5">
          {checks.map(({ a, state }) => (
            <li key={a.id} className={state === 'ok' ? 'text-emerald-300' : state === 'diff' ? 'text-rose-300' : 'text-slate-500'}>
              {state === 'ok' ? '✓' : state === 'diff' ? '✗' : '○'} {a.name}: {t(state === 'ok' ? 'matches the statement' : state === 'diff' ? 'does not match' : 'not checked yet')}
            </li>
          ))}
        </ul>
      )}
      {!isAdmin && <p className="text-[11px] text-slate-500">{t('Only the Admin can close or reopen a month.')}</p>}
    </div>
  );
}

export function AccountsPanel({ data, month, currentUser, isLocked }) {
  const accounts = data.accounts || [];
  const today = todayLocal();
  // Balance date: the end of the month shown (or today, for the current month).
  const asOf = monthEnd(month) < today ? monthEnd(month) : today;
  const [checking, setChecking] = useState({}); // accountId -> typed statement balance
  const driverIds = new Set(data.users.filter((u) => u.role === 'Driver').map((u) => u.id));
  // Entries that should say which account they used, from the first opening date on.
  const firstOpen = accounts.reduce((m, a) => (a.openingDate && a.openingDate < m ? a.openingDate : m), '9999');
  const unassigned = data.transactions.filter((x) => (x.date || '') >= firstOpen && needsAccount(x, driverIds) && !isLocked(x.date));
  const [assignTo, setAssignTo] = useState('');

  const saveCheck = (a) => {
    const v = parseFloat(checking[a.id]);
    if (isNaN(v)) return;
    actions.patchRecord('accounts', a.id, { ['checks.' + month]: { balance: v, date: asOf, by: currentUser.name } });
    setChecking({ ...checking, [a.id]: undefined });
  };
  const assignAll = () => {
    const a = accounts.find((x) => x.id === assignTo);
    if (!a || !window.confirm(t('Set the account of {n} entries to {name}?', { n: unassigned.length, name: a.name }))) return;
    unassigned.forEach((x) => actions.patchTx(x, { accountId: a.id, paidWith: a.name }, currentUser));
  };
  const totalUSD = accounts.reduce((s, a) => {
    const b = accountBalance(a, data.transactions, asOf);
    return s + (a.currency === 'KHR' ? b / data.fxRate : b);
  }, 0);

  return (
    <div className="mt-5">
      <RecordList
        title="Accounts" icon={Landmark} canEdit formatMoney={(v) => v}
        rows={[...accounts].sort((a, b) => (a.name || '').localeCompare(b.name || ''))}
        onSave={(r) => actions.saveRecord('accounts', { ...r, openingBalance: Number(r.openingBalance) || 0 })}
        onDelete={(r) => actions.deleteRecord('accounts', r.id)}
        summary={
          <div className="space-y-1.5 text-xs">
            {accounts.length > 0 && (
              <p className="text-slate-300">{t('Total in accounts on {date}: {amount}', { date: fmtDate(asOf), amount: money2(totalUSD, 'USD') })}
                <span className="text-slate-500"> {t('(KHR accounts at today\'s rate)')}</span></p>
            )}
            {accounts.length > 0 && unassigned.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-amber-300">
                <span>{t('{n} entries since {date} have no account.', { n: unassigned.length, date: fmtDate(firstOpen) })}</span>
                <select value={assignTo} onChange={(e) => setAssignTo(e.target.value)} className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-200">
                  <option value="">{t('Choose account…')}</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <button type="button" disabled={!assignTo} onClick={assignAll} className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-semibold disabled:opacity-40">{t('Set for all')}</button>
                <span className="text-slate-500">{t('or edit them one by one in the ledger.')}</span>
              </div>
            )}
            {accounts.length === 0 && <p className="text-slate-400">{t('Add each place money is kept (cash at home, each bank, Wing…) with its balance on a start date. Then choose the account when logging entries.')}</p>}
          </div>
        }
        fields={[
          { key: 'name', label: 'Account name', required: true },
          { key: 'kind', label: 'Kind', type: 'select', options: ['Bank', 'Cash', 'E-wallet'] },
          { key: 'currency', label: 'Currency', type: 'select', options: [{ value: 'USD', label: 'USD ($)' }, { value: 'KHR', label: 'KHR (៛)' }] },
          { key: 'openingBalance', label: 'Opening balance', type: 'number', required: true, money: true },
          { key: 'openingDate', label: 'Opening date', type: 'date', required: true }
        ]}
        extra={(a) => {
          const bal = accountBalance(a, data.transactions, asOf);
          const chk = (a.checks || {})[month];
          const appAtCheck = chk ? accountBalance(a, data.transactions, chk.date) : 0;
          const diff = chk ? chk.balance - appAtCheck : 0;
          return (
            <div className="pt-2 border-t border-slate-800 space-y-1.5 text-xs">
              <p className="flex justify-between"><span className="text-slate-400">{t('Balance on {date}', { date: fmtDate(asOf) })}</span>
                <strong className={bal < 0 ? 'text-rose-300' : 'text-sky-300'}>{money2(bal, a.currency)}</strong></p>
              {asOf < a.openingDate ? <p className="text-slate-500">{t('Opens on {date}.', { date: fmtDate(a.openingDate) })}</p>
                : chk && checking[a.id] === undefined ? (
                <div className={'rounded-lg px-2 py-1.5 border ' + (matches(diff, a.currency) ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-rose-500/10 border-rose-500/30')}>
                  <p>{t('Checked {date}: statement {stmt}, app {app}', { date: fmtDate(chk.date), stmt: money2(chk.balance, a.currency), app: money2(appAtCheck, a.currency) })}</p>
                  <p className={matches(diff, a.currency) ? 'text-emerald-300' : 'text-rose-300 font-semibold'}>
                    {matches(diff, a.currency) ? '✓ ' + t('Matches') : t('Difference {amount} — look for a missing or wrong entry.', { amount: money2(diff, a.currency) })}
                    <button type="button" onClick={() => setChecking({ ...checking, [a.id]: String(chk.balance) })} className="ml-2 underline text-slate-400">{t('Edit')}</button>
                  </p>
                </div>
              ) : (
                <div className="flex gap-1.5">
                  <input type="number" step="any" placeholder={t('Statement / count on {date}', { date: fmtDate(asOf) })}
                    value={checking[a.id] ?? ''} onChange={(e) => setChecking({ ...checking, [a.id]: e.target.value })}
                    className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1" />
                  <button type="button" onClick={() => saveCheck(a)} className="px-2.5 py-1 rounded-lg bg-sky-500 text-slate-950 font-semibold">{t('Check')}</button>
                </div>
              )}
            </div>
          );
        }}
        emptyText={t('No accounts yet.')}
      />
    </div>
  );
}

export function RecurringPanel({ data, currentUser }) {
  const { month, todayDay, dayOf, dateOf, posted, due, closed } = recurringInfo(data);
  const post = (r) => {
    const member = data.users.find((u) => u.id === r.memberId) || currentUser;
    actions.saveTx({
      type: r.type === 'income' ? 'income' : 'expense', date: dateOf(r), category: r.category, note: r.note,
      amount: Number(r.amount), currency: r.currency === 'KHR' ? 'KHR' : 'USD', fxRate: data.fxRate,
      memberId: member.id, member: member.name, enteredById: currentUser.id, enteredBy: currentUser.name,
      createdAt: Date.now(), recurringId: r.id
    }, currentUser);
  };
  const postAll = () => window.confirm(t('Post {n} entries for {month}?', { n: due.length, month: fmtMonth(month) })) && due.forEach(post);
  const amountText = (r) => isHidden() ? MASK : r.currency === 'KHR' ? Number(r.amount).toLocaleString() + ' ៛'
    : '$' + Number(r.amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rows = [...(data.recurring || [])].sort((a, b) => (Number(a.day) || 0) - (Number(b.day) || 0));
  return (
    <div className="mt-5">
      <RecordList
        title="Monthly recurring entries" icon={Repeat} canEdit formatMoney={(v) => v}
        rows={rows}
        // the day is kept between 1 and 31 (the server checks this too)
        onSave={(r) => actions.saveRecord('recurring', { ...r, day: Math.min(31, Math.max(1, Math.round(Number(r.day) || 1))) })}
        onDelete={(r) => actions.deleteRecord('recurring', r.id)}
        summary={
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <p className={due.length ? 'text-amber-300' : 'text-slate-400'}>
              {due.length ? t('{n} due to post for {month}.', { n: due.length, month: fmtMonth(month) }) : t('Nothing due to post for {month}.', { month: fmtMonth(month) })}{' '}
              <span className="text-slate-500">{t('Nothing is added to the ledger until you tap Post.')}</span>
            </p>
            {due.length > 1 && <button onClick={postAll} className="px-2.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-semibold">{t('Post all due')}</button>}
          </div>
        }
        fields={[
          { key: 'note', label: 'Description', required: true },
          { key: 'amount', label: 'Amount', type: 'number', required: true, money: true },
          { key: 'currency', label: 'Currency', type: 'select', options: [{ value: 'USD', label: 'USD ($)' }, { value: 'KHR', label: 'KHR (៛)' }] },
          { key: 'type', label: 'Type', type: 'select', options: [{ value: 'expense', label: t('Expense') }, { value: 'income', label: t('Income') }] },
          { key: 'category', label: 'Category', type: 'select', options: [...new Set([...EXPENSE_CATS, ...INCOME_CATS])] },
          { key: 'day', label: 'Day of month', type: 'number', required: true },
          { key: 'memberId', label: 'Person', type: 'select', options: data.users.map((u) => ({ value: u.id, label: u.name })) },
          { key: 'active', label: 'Active', type: 'select', options: [{ value: 'yes', label: t('Yes') }, { value: 'no', label: t('No — paused') }] }
        ]}
        extra={(r) => {
          if (r.active === 'no') return <p className="text-[11px] text-slate-500">{t('Paused')}</p>;
          if (posted(r)) return <p className="text-[11px] text-emerald-300">✓ {t('Posted for {month}', { month: fmtMonth(month) })}</p>;
          if (closed) return <p className="text-[11px] text-slate-500">{t('Month closed')}</p>;
          return dayOf(r) <= todayDay
            ? <button onClick={() => post(r)} className="text-xs px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-semibold">{t('Post {amount} for {date}', { amount: amountText(r), date: fmtDate(dateOf(r)) })}</button>
            : <p className="text-[11px] text-slate-400">{t('Due on {date}', { date: fmtDate(dateOf(r)) })}</p>;
        }}
        emptyText={t('No recurring entries yet. Add electricity, water, internet, phone or loan payments once, then post them each month with one tap.')}
      />
    </div>
  );
}

// ---------- monthly Excel summary (Admin / Co-Admin) ----------
// Monthly cash statement per person (Excel). See lib/statement.js.
function StatementButton({ data, month, people, transactions }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true);
    setErr('');
    try {
      const { downloadStatements } = await import('../lib/statement.js');
      await downloadStatements({ month, transactions, fx: data.fxRate, openings: data.openingByMember || {},
        people: people.map((u) => ({ id: u.id, name: u.name, role: u.role })) });
    } catch (e) {
      setErr(t('Could not make the Excel file ({msg}).', { msg: e.message }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="flex items-center gap-2">
      <button type="button" onClick={go} disabled={busy} className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
        <FileSpreadsheet className="w-3.5 h-3.5" /> {busy ? t('Preparing…') : people.length > 1 ? t('Statements (Excel)') : t('My statement (Excel)')}
      </button>
      {err && <span className="text-[11px] text-rose-300">{err}</span>}
    </span>
  );
}

export function ExcelButton({ data, month }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true);
    setErr('');
    try {
      await downloadMonthWorkbook({
        month, transactions: data.transactions, users: data.users, budgets: data.budgets || {},
        openingBalanceUSD: (Number(data.openingBalanceUSD) || 0) + Object.values(data.openingByMember || {}).reduce((s, v) => s + (Number(v) || 0), 0), expenseCats: [...new Set([...EXPENSE_CATS, ...DRIVER_EXPENSE_CATS])],
        accounts: data.accounts || []
      });
    } catch (e) {
      setErr(t('Could not make the Excel file ({msg}).', { msg: e.message }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button onClick={go} disabled={busy} className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30">
        <FileSpreadsheet className="w-3.5 h-3.5" /> {busy ? t('Preparing…') : t('Excel summary')}
      </button>
      {err && <span className="text-[11px] text-rose-300">{err}</span>}
    </>
  );
}

export function BudgetPanel({ data, isAdmin, month, formatMoney, visible, inMonth }) {
  const budgets = data.budgets || {};
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({});

  // Add up this month's spending per category, in USD.
  const actual = {};
  for (const tx of visible) {
    if (tx.type === 'expense' && inMonth(tx)) actual[tx.category] = (actual[tx.category] || 0) + entryUSD(tx, data.fxRate);
  }
  const allCats = [...new Set([...EXPENSE_CATS, ...DRIVER_EXPENSE_CATS, ...Object.keys(actual)])];
  const rows = allCats
    .map((c) => ({ c, budget: Number(budgets[c]) || 0, actual: actual[c] || 0 }))
    .filter((r) => r.budget > 0 || r.actual > 0)
    .sort((a, b) => b.actual - a.actual);
  const budgeted = rows.filter((r) => r.budget > 0);
  const totalBudget = budgeted.reduce((s, r) => s + r.budget, 0);
  const totalBudgetedActual = budgeted.reduce((s, r) => s + r.actual, 0);
  const unbudgeted = rows.filter((r) => r.budget === 0).reduce((s, r) => s + r.actual, 0);
  const over = budgeted.filter((r) => r.actual > r.budget);

  const startEdit = () => {
    setDraft(Object.fromEntries(allCats.map((c) => [c, budgets[c] ? String(budgets[c]) : ''])));
    setEditing(true);
  };
  const save = (e) => {
    e.preventDefault();
    // Keep only positive numbers; a blank box means "no budget".
    const clean = {};
    for (const [c, v] of Object.entries(draft)) { const n = parseFloat(v); if (n > 0) clean[c] = n; }
    actions.updateSettings({ budgets: clean });
    setEditing(false);
  };
  // Bar colour: green under 80 %, amber 80–100 %, red over budget.
  const tone = (r) => (r.actual > r.budget ? 'bg-rose-500' : r.actual >= 0.8 * r.budget ? 'bg-amber-400' : 'bg-emerald-500');

  return (
    <div id="budget-panel" className="mt-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 scroll-mt-20">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-base flex items-center gap-2">
          <PiggyBank className="w-4 h-4 text-emerald-400" /> {t('Budget vs actual — {month}', { month: fmtMonth(month) })}
        </h2>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!editing && <ExcelButton data={data} month={month} />}
          {isAdmin && !editing && (
            <button onClick={startEdit} className="text-xs px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold">
              {Object.keys(budgets).length ? t('Edit budgets') : t('Set budgets')}
            </button>
          )}
        </div>
      </div>

      {editing ? (
        <form onSubmit={save} className="space-y-2">
          <p className="text-[11px] text-slate-400">{t('Monthly budget per category (USD). Leave blank for no budget.')}</p>
          <div className="grid sm:grid-cols-2 gap-2">
            {allCats.map((c) => (
              <label key={c} className="flex items-center justify-between gap-2 text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5">
                <span>{t(c)}</span>
                <input type="number" step="any" min="0" value={draft[c] ?? ''} onChange={(e) => setDraft({ ...draft, [c]: e.target.value })}
                  className="w-28 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-right" />
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <button className="flex-1 bg-emerald-500 text-slate-950 font-semibold py-2 rounded-lg text-sm">{t('Save budgets')}</button>
            <button type="button" onClick={() => setEditing(false)} className="px-3 py-2 rounded-lg text-sm bg-slate-800">{t('Cancel')}</button>
          </div>
        </form>
      ) : rows.length === 0 ? (
        <p className="text-xs text-slate-500">{isAdmin ? t('No budgets set yet.') : t('Only the Admin can change budgets.')}</p>
      ) : (
        <>
          {budgeted.length > 0 && (
            <p className={'text-xs ' + (over.length ? 'text-rose-300' : 'text-emerald-300')}>
              {over.length ? t('{n} of {total} categories over budget', { n: over.length, total: budgeted.length }) : t('All categories within budget')}
            </p>
          )}
          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.c} className="text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-200">{t(r.c)}</span>
                  <span className="text-slate-300">
                    {formatMoney(r.actual)}
                    {r.budget > 0 && <span className="text-slate-500"> / {formatMoney(r.budget)}</span>}
                    {r.budget > 0 && (
                      <span className={'ml-2 ' + (r.actual > r.budget ? 'text-rose-400' : 'text-slate-400')}>
                        {r.actual > r.budget ? t('Over by {amount}', { amount: formatMoney(r.actual - r.budget) }) : t('Left') + ' ' + formatMoney(r.budget - r.actual)}
                      </span>
                    )}
                  </span>
                </div>
                {r.budget > 0 && (
                  <div className="h-1.5 bg-slate-800 rounded-full mt-1 overflow-hidden">
                    <div className={'h-full ' + tone(r)} style={{ width: Math.min(100, (r.actual / r.budget) * 100) + '%' }} />
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-slate-800 text-xs flex flex-wrap justify-between gap-2 text-slate-300">
            {budgeted.length > 0 && <span>{t('Total budgeted')}: {formatMoney(totalBudgetedActual)} / {formatMoney(totalBudget)}</span>}
            {unbudgeted > 0 && <span className="text-slate-400">{t('Spending with no budget: {amount}', { amount: formatMoney(unbudgeted) })}</span>}
          </div>
        </>
      )}
    </div>
  );
}
