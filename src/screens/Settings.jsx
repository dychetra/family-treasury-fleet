// =====================================================================
// Settings.jsx — Settings & Backup tab (Admin).
// (Moved out of App.jsx unchanged; see App.jsx for how the screens fit.)
// =====================================================================
import React, { useState, useEffect } from 'react';
import { Settings, Download, Upload, AlertTriangle, Eraser } from 'lucide-react';
import { actions } from '../lib/sync.js';
import { todayLocal, fmtDate, importState, STORAGE_KEY } from '../lib/data.js';
import { t, roleName } from '../lib/i18n.js';
import { Notice, input } from '../ui/shared.jsx';

// =====================================================================
// Settings & Backup (Admin only).
//  * household settings (shared by everyone)
//  * download a backup file (Firestore keeps the master copy; this is extra)
//  * one-time import of the old phone-only data into the shared household
// =====================================================================
export const OLD_KEYS = [STORAGE_KEY, 'family_1354_state_v4', 'family_1354_pin_lockout'];

export function SettingsTab({ data, formatMoney, currentUser }) {
  const [fx, setFx] = useState(String(data.fxRate));
  const [opening, setOpening] = useState(String(data.openingBalanceUSD));
  const [base, setBase] = useState(String(data.monthlyIncomeUSD));
  const [msg, setMsg] = useState('');
  const [incoming, setIncoming] = useState(null); // data waiting to be imported
  const [map, setMap] = useState({}); // old user id -> member id
  const [busy, setBusy] = useState(false);
  const [backedUp, setBackedUp] = useState(false); // a backup was downloaded on this visit
  const hasOldPhoneData = OLD_KEYS.slice(0, 2).some((k) => localStorage.getItem(k));

  const saveSettings = (e) => {
    e.preventDefault();
    const f = parseFloat(fx), o = parseFloat(opening), b = parseFloat(base);
    if (!(f > 0)) return setMsg(t('Exchange rate must be above zero.'));
    actions.updateSettings({ fxRate: f, openingBalanceUSD: isNaN(o) ? 0 : o, monthlyIncomeUSD: isNaN(b) ? 0 : b });
    setMsg(t('Saved for the whole family. New entries use the new rate; past entries keep their own rate.'));
  };

  const backup = () => {
    const strip = (rows) => rows.map(({ _pending, ...r }) => r);
    const out = { exportedAt: new Date().toISOString(), fxRate: data.fxRate, openingBalanceUSD: data.openingBalanceUSD, openingByMember: data.openingByMember || {},
      monthlyIncomeUSD: data.monthlyIncomeUSD, budgets: data.budgets, users: strip(data.users) };
    for (const k of ['transactions', 'vehicles', 'insurances', 'investments', 'properties', 'trips', 'vaultItems', 'plans', 'birthdays', 'idDocs', 'recurring', 'accounts', 'loans',
      'shopping', 'favorites', 'goals', 'scanChecks', 'problems']) out[k] = strip(data[k] || []);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
    a.download = 'family-treasury-backup-' + todayLocal() + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
    actions.updateSettings({ lastBackup: todayLocal() }); // stops this month's reminder on every phone
    setBackedUp(true);
    setMsg(t('Backup downloaded. Keep it private — it contains all your figures.'));
  };

  // Get ready to import: guess who is who by matching ids, then names.
  const prepare = async (raw) => {
    const s = await importState(raw);
    const guess = {};
    for (const u of s.users) {
      const m = data.users.find((x) => x.id === u.id) || data.users.find((x) => x.name.trim().toLowerCase() === (u.name || '').trim().toLowerCase());
      guess[u.id] = m?.id || '';
    }
    setMap(guess);
    setIncoming(s);
  };
  const fromPhone = async () => {
    // A phone may hold the newer phone-only format, the original one, or both:
    // use whichever actually has people in it (newer first).
    const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
    const raw = [read(STORAGE_KEY), read('family_1354_state_v4')].find((s) => s?.users?.length);
    if (!raw) return setMsg(t('No old data with people in it was found on this phone.'));
    try { await prepare(raw); } catch { setMsg(t('Could not read the old data on this phone.')); }
  };
  const fromFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { await prepare(JSON.parse(await file.text())); } catch { setMsg(t('That file is not a valid backup.')); }
  };
  const runImport = async () => {
    const memberMap = Object.fromEntries(Object.entries(map).map(([oldId, mid]) => [oldId, data.users.find((u) => u.id === mid) || null]));
    const n = ['transactions', 'vehicles', 'insurances', 'investments', 'properties', 'trips', 'vaultItems'].reduce((s, k) => s + incoming[k].length, 0);
    if (!window.confirm(t('Copy {n} records into the shared household? Importing the same data again overwrites, it does not duplicate.', { n }))) return;
    setBusy(true);
    try {
      actions.setImporter(currentUser); // the change records name who imported
      const r = await actions.importAll(incoming, memberMap);
      setMsg(t('Imported {n} records.', { n: r.written }) + (r.skipped.length ? t(' Skipped {n} entries with no amount or date: {list}', { n: r.skipped.length, list: r.skipped.join('; ') }) : ''));
      setIncoming(null);
    } catch (ex) {
      setMsg(t('Import stopped: {why} Nothing after that point was copied.', { why: ex.code === 'permission-denied' ? t('the server refused one of the records.') : ex.message }));
    } finally {
      setBusy(false);
    }
  };
  const clearOld = () => {
    if (window.confirm(t('Delete the OLD phone-only copy from this phone? Only do this after checking the import.'))) {
      OLD_KEYS.forEach((k) => localStorage.removeItem(k));
      setMsg(t('Old phone-only copy removed from this phone.'));
    }
  };

  return (
    <div className="grid lg:grid-cols-2 gap-5">
      <ProblemsCard list={data.problems || []} />
      <form onSubmit={saveSettings} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 h-fit">
        <h2 className="font-semibold text-base flex items-center gap-2"><Settings className="w-4 h-4 text-emerald-400" /> {t('Household settings')}</h2>
        <label className="block text-xs text-slate-400">{t('Exchange rate (KHR per 1 USD)')}
          <input className={input + ' mt-1'} type="number" step="any" value={fx} onChange={(e) => setFx(e.target.value)} /></label>
        <label className="block text-xs text-slate-400">{t('Opening cash balance (USD) — cash on hand before the first entry')}
          <input className={input + ' mt-1'} type="number" step="any" value={opening} onChange={(e) => setOpening(e.target.value)} /></label>
        <label className="block text-xs text-slate-400">{t('Expected monthly income (USD) — for comparison only')}
          <input className={input + ' mt-1'} type="number" step="any" value={base} onChange={(e) => setBase(e.target.value)} /></label>
        <button className="w-full bg-emerald-500 text-slate-950 font-semibold py-2.5 rounded-xl text-sm">{t('Save settings')}</button>
        <p className="text-[11px] text-slate-500">{t('Currently: 1 USD = {rate} ៛ · opening {amount}', { rate: data.fxRate.toLocaleString(), amount: formatMoney(data.openingBalanceUSD) })}</p>
      </form>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <h2 className="font-semibold text-base flex items-center gap-2"><Download className="w-4 h-4 text-emerald-400" /> {t('Backup & import')}</h2>
        <p className="text-xs text-slate-400">{t('The shared copy lives in Firebase. A backup file is an extra copy for your records.')}</p>
        <button onClick={backup} className="w-full flex items-center justify-center gap-2 bg-sky-500 text-slate-950 font-semibold py-2.5 rounded-xl text-sm">
          <Download className="w-4 h-4" /> {t('Download backup')}
        </button>
        <p className="text-[11px] text-slate-400">{data.lastBackup ? t('Last backup: {date}', { date: fmtDate(data.lastBackup) }) : t('No backup downloaded yet.')}</p>

        {!incoming && (
          <>
            {hasOldPhoneData && (
              <button onClick={fromPhone} className="w-full flex items-center justify-center gap-2 bg-amber-500 text-slate-950 font-semibold py-2.5 rounded-xl text-sm">
                <Upload className="w-4 h-4" /> {t('Import the old data saved on this phone')}
              </button>
            )}
            <label className="w-full flex items-center justify-center gap-2 bg-slate-800 border border-slate-700 font-semibold py-2.5 rounded-xl text-sm cursor-pointer">
              <Upload className="w-4 h-4" /> {t('Import a backup file')}
              <input type="file" accept="application/json,.json" onChange={fromFile} className="hidden" />
            </label>
            {hasOldPhoneData && <button onClick={clearOld} className="w-full text-xs text-rose-400 underline">{t('Remove old phone-only copy')}</button>}
          </>
        )}

        {incoming && (
          <div className="bg-slate-950 border border-amber-500/40 rounded-xl p-3 space-y-2">
            <p className="text-xs text-slate-300">
              {t('Found {e} entries, {v} vehicles, {p} policies, {i} investments, {d} documents.', { e: incoming.transactions.length,
                v: incoming.vehicles.length, p: incoming.insurances.length, i: incoming.investments.length, d: incoming.vaultItems.length })}
            </p>
            <p className="text-[11px] text-slate-400">{t('Match each old person to a household member (approve them first). Unmatched entries are still imported, visible to Admins only.')}</p>
            {incoming.users.map((u) => (
              <label key={u.id} className="flex items-center justify-between gap-2 text-xs">
                <span>{u.name} <span className="text-slate-500">({roleName(u.role)})</span></span>
                <select value={map[u.id] || ''} onChange={(e) => setMap({ ...map, [u.id]: e.target.value })} className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1">
                  <option value="">{t('— not matched —')}</option>
                  {data.users.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
            ))}
            <div className="flex gap-2 pt-1">
              <button disabled={busy} onClick={runImport} className="flex-1 bg-emerald-500 text-slate-950 font-semibold py-2 rounded-lg text-xs">{busy ? t('Importing…') : t('Import')}</button>
              <button onClick={() => setIncoming(null)} className="px-3 py-2 rounded-lg text-xs bg-slate-800">{t('Cancel')}</button>
            </div>
          </div>
        )}
        {msg && <Notice text={msg} onClose={() => setMsg('')} />}
      </div>
      <StartFreshCard data={data} currentUser={currentUser} backedUp={backedUp} onBackup={backup} />
    </div>
  );
}

// =====================================================================
// Problems on family phones (Admin): errors any phone showed — who, role,
// which screen, when and the message — newest first. Opening this card
// marks them as seen (the reminder pop-up stops mentioning them).
// =====================================================================
function ProblemsCard({ list }) {
  useEffect(() => { localStorage.setItem('family_1354_problems_seen', String(Date.now())); }, [list.length]);
  const when = (ms) => { const d = new Date(ms); return fmtDate(d.toISOString().slice(0, 10)) + ' ' + d.toTimeString().slice(0, 5); };
  return (
    <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-base flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-rose-300" /> {t('Problems on family phones ({n})', { n: list.length })}</h2>
        {list.length > 0 && (
          <button type="button" onClick={() => window.confirm(t('Clear these {n} problems from the list?', { n: list.length })) && actions.clearProblems(list)}
            className="text-xs px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700">{t('Clear')}</button>
        )}
      </div>
      <p className="text-[11px] text-slate-500">{t('Errors any family phone showed, so you hear about them. Only the error message is kept — never amounts or descriptions.')}</p>
      {list.length === 0 && <p className="text-xs text-emerald-300">✓ {t('No problems reported.')}</p>}
      <ul className="space-y-1.5">
        {list.map((p) => (
          <li key={p.id} className="text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
            <p className="text-slate-400">{when(p.at || 0)} · {p.by} ({t(p.role || '')}) · {p.screen ? t('screen: {s}', { s: p.screen }) : ''} {p.kind === 'crash' ? '· ' + t('app error') : ''}</p>
            <p className="text-rose-200 break-words">{p.message}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

// =====================================================================
// Start fresh (Admin): remove test or old data, list by list. Kept always:
// people and roles, settings, closed months and the change history (which
// nobody can erase — it records who removed what). Steps: tick the lists,
// download a backup (required), type DELETE, then remove.
// =====================================================================
const FRESH_LISTS = [
  ['transactions', 'Entries (income, spending, transfers) and their receipt photos'],
  ['shopping', 'To buy list (and its photos)'],
  ['favorites', 'Buy again (usual items)'],
  ['scanChecks', 'Receipt reading accuracy record'],
  ['problems', 'Problems on family phones'],
  ['plans', 'Day plans'],
  ['goals', 'Savings goals'],
  ['recurring', 'Recurring payments'],
  ['accounts', 'Bank and cash accounts'],
  ['birthdays', 'Birthdays'],
  ['idDocs', 'ID cards and passports'],
  ['vaultItems', 'Document vault'],
  ['vehicles', 'Vehicles'],
  ['insurances', 'Insurance'],
  ['properties', 'Property'],
  ['trips', 'Trips'],
  ['investments', 'Investments'],
  ['loans', 'Loans']
];

function StartFreshCard({ data, currentUser, backedUp, onBackup }) {
  const present = FRESH_LISTS.filter(([k]) => (data[k] || []).length > 0);
  const [ticked, setTicked] = useState(() => Object.fromEntries(present.map(([k]) => [k, true])));
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [withClosed, setWithClosed] = useState(false);
  const chosen = present.filter(([k]) => ticked[k]);
  // entries in closed months: kept unless the Admin ticks the extra box (the months are reopened)
  const closedMonths = data.lockedMonths || {};
  const inClosed = (data.transactions || []).filter((r) => closedMonths[String(r.date || '').slice(0, 7)]);
  const closedCount = new Set(inClosed.map((r) => String(r.date).slice(0, 7))).size;
  const total = chosen.reduce((n, [k]) => n + (data[k] || []).length, 0);
  const ready = backedUp && typed.trim().toUpperCase() === 'DELETE' && total > 0 && !busy;

  const run = async () => {
    if (!ready) return;
    setBusy(true);
    const lists = Object.fromEntries(chosen.map(([k]) => [k, data[k] || []]));
    const out = await actions.clearLists(lists, currentUser, data.lockedMonths || {}, { includeClosed: withClosed && !!ticked.transactions });
    setResult(out); setTyped(''); setBusy(false);
  };

  return (
    <div className="lg:col-span-2 bg-slate-900 border border-rose-500/30 rounded-2xl p-4 space-y-3">
      <h2 className="font-semibold text-base flex items-center gap-2"><Eraser className="w-4 h-4 text-rose-300" /> {t('Start fresh — remove test data')}</h2>
      <p className="text-xs text-slate-400">{t('Removes everything in the lists you tick, for the whole family. People, roles, settings and closed months stay. The change history stays too and records what was removed. This cannot be undone — only a backup file can bring it back.')}</p>
      {present.length === 0 ? <p className="text-xs text-emerald-300">✓ {t('Nothing to remove.')}</p> : (
        <>
          <div className="grid sm:grid-cols-2 gap-1.5">
            {present.map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-xs bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5">
                <input type="checkbox" checked={!!ticked[k]} onChange={(e) => setTicked({ ...ticked, [k]: e.target.checked })} />
                <span className="flex-1">{t(label)}</span>
                <span className="text-slate-500">{(data[k] || []).length}</span>
              </label>
            ))}
          </div>
          {inClosed.length > 0 && ticked.transactions && (
            <label className="flex items-start gap-2 text-xs bg-amber-500/10 border border-amber-500/40 rounded-lg px-2.5 py-2">
              <input type="checkbox" className="mt-0.5" checked={withClosed} onChange={(e) => setWithClosed(e.target.checked)} />
              <span>{t('Also remove the {n} entries in closed months ({m} months). Those months are reopened first (recorded in the change history) and stay open.', { n: inClosed.length, m: closedCount })}</span>
            </label>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onBackup} className={'text-xs px-3 py-2 rounded-lg font-semibold ' + (backedUp ? 'bg-slate-800 text-emerald-300' : 'bg-sky-500 text-slate-950')}>
              {backedUp ? '✓ ' + t('Backup downloaded') : t('1. Download backup first')}
            </button>
            <input className={input + ' !w-40'} placeholder={t('2. Type DELETE')} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            <button type="button" disabled={!ready} onClick={run}
              className={'text-xs px-3 py-2 rounded-lg font-semibold ' + (ready ? 'bg-rose-500 text-white' : 'bg-slate-800 text-slate-500')}>
              {busy ? t('Removing…') : t('3. Remove {n} records', { n: total })}
            </button>
          </div>
        </>
      )}
      {result && (
        <p className="text-xs text-slate-300">
          {t('Removed {n} records.', { n: result.removed })}
          {result.reopened ? ' ' + t('{n} closed months were reopened.', { n: result.reopened }) : ''}
          {result.keptLocked ? ' ' + t('{n} entries in closed months were kept — reopen those months first to remove them.', { n: result.keptLocked }) : ''}
          {result.failed ? ' ' + t('{n} could not be removed (see the message above).', { n: result.failed }) : ''}
        </p>
      )}
    </div>
  );
}
