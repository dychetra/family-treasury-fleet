// =====================================================================
// Settings.jsx — Settings & Backup tab (Admin).
// (Moved out of App.jsx unchanged; see App.jsx for how the screens fit.)
// =====================================================================
import React, { useState } from 'react';
import { Settings, Download, Upload } from 'lucide-react';
import { actions } from '../lib/sync.js';
import { todayLocal, fmtDate, importState, STORAGE_KEY } from '../lib/data.js';
import { t } from '../lib/i18n.js';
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
    for (const k of ['transactions', 'vehicles', 'insurances', 'investments', 'properties', 'trips', 'vaultItems', 'plans', 'birthdays', 'idDocs', 'recurring', 'accounts', 'loans']) out[k] = strip(data[k] || []);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
    a.download = 'family-treasury-backup-' + todayLocal() + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
    actions.updateSettings({ lastBackup: todayLocal() }); // stops this month's reminder on every phone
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
                <span>{u.name} <span className="text-slate-500">({t(u.role)})</span></span>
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
    </div>
  );
}
