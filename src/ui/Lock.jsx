// =====================================================================
// Lock.jsx — the lock screen (fingerprint / Face ID), and its switch on
// the More screen. See lib/fingerprint.js for how it works.
// =====================================================================
import React, { useEffect, useState } from 'react';
import { Fingerprint, LogOut } from 'lucide-react';
import { t } from '../lib/i18n.js';
import { enableFingerprint, disableFingerprint, unlockWithFingerprint, clearLock, fingerprintAvailable, useFingerprint } from '../lib/fingerprint.js';
import { signOut } from './shared.jsx';

export function LockScreen({ name }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const unlock = async () => {
    setBusy(true); setMsg('');
    try {
      if (!(await unlockWithFingerprint())) setMsg(t('Not recognised — try again, or use your password.'));
    } catch {
      setMsg(t('Not unlocked — try again, or use your password.'));
    } finally { setBusy(false); }
  };
  const usePassword = () => { clearLock(); signOut(); };
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center gap-6 p-6 text-center">
      <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 font-bold">1354</div>
      <div>
        <p className="text-lg font-semibold">{t('Locked')}</p>
        <p className="text-sm text-slate-400">{t('Hello, {name}', { name })}</p>
      </div>
      <button type="button" onClick={unlock} disabled={busy}
        className="flex items-center gap-2 bg-emerald-500 text-slate-950 font-semibold px-6 py-3 rounded-2xl">
        <Fingerprint className="w-6 h-6" /> {busy ? t('Checking…') : t('Unlock with fingerprint / Face ID')}
      </button>
      {msg && <p className="text-xs text-amber-300 max-w-xs">{msg}</p>}
      <button type="button" onClick={usePassword} className="flex items-center gap-1.5 text-xs text-slate-400 underline">
        <LogOut className="w-3.5 h-3.5" /> {t('Use password instead (signs out)')}
      </button>
    </div>
  );
}

// The switch on the More screen.
export function FingerprintSetting({ user, lockMin, rowClass }) {
  const fp = useFingerprint();
  const [ok, setOk] = useState(null); // does this phone have a sensor?
  const [msg, setMsg] = useState('');
  useEffect(() => { fingerprintAvailable().then(setOk); }, []);
  if (ok === false && !fp.enabled) {
    return <div className={rowClass + ' text-slate-500'}><Fingerprint className="w-4 h-4" /><span className="flex-1">{t('Fingerprint / Face ID: not available on this phone')}</span></div>;
  }
  const toggle = async () => {
    setMsg('');
    if (fp.enabled) { disableFingerprint(); return; }
    try {
      await enableFingerprint(user);
      if (!lockMin) setMsg(t('Now choose an auto-lock time below, so the app locks when not in use.'));
    } catch { setMsg(t('Not set up — the phone did not confirm your fingerprint / face.')); }
  };
  return (
    <div>
      <button type="button" onClick={toggle} className={rowClass}>
        <Fingerprint className={'w-4 h-4 ' + (fp.enabled ? 'text-emerald-400' : 'text-slate-500')} />
        <span className="flex-1">{t('Fingerprint / Face ID unlock')}</span>
        <span className="text-xs text-slate-400">{fp.enabled ? t('On') : t('Off')}</span>
      </button>
      {fp.enabled && <p className="px-4 pb-2 text-[11px] text-slate-500">{t('A screen lock on this phone: it covers the app when idle. On a phone others use, switch it off so the app signs out instead.')}</p>}
      {msg && <p className="px-4 pb-2 text-[11px] text-amber-300">{msg}</p>}
    </div>
  );
}
