// =====================================================================
// NotifyStrip.jsx — the "phone notifications" line on the to-buy screen.
// Shows what this phone can do and the button to turn notifications on or
// off (lib/push.js). Hidden until the web push key is set up.
// =====================================================================
import React, { useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { t } from '../lib/i18n.js';
import { pushState, enablePush, disablePush } from '../lib/push.js';

export function NotifyStrip({ currentUser }) {
  const [state, setState] = useState(() => pushState());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (state === 'not-set-up' || state === 'unsupported') return null;

  // Run one action, then read the phone's state again.
  const run = (fn) => async () => {
    setBusy(true); setError('');
    try { await fn(currentUser.id); } catch (e) { setError(e?.message === 'blocked' ? '' : t('Could not turn on notifications: {msg}', { msg: e?.message || String(e) })); }
    setBusy(false);
    setState(pushState());
  };

  const box = 'rounded-2xl border px-4 py-3 text-sm flex items-center gap-3';
  if (state === 'on') {
    return (
      <div className={box + ' bg-slate-900 border-slate-800 text-slate-300'}>
        <Bell className="w-4 h-4 text-emerald-300 shrink-0" />
        <span className="flex-1 text-xs">{t('Notifications are on for this phone.')}</span>
        <button type="button" disabled={busy} onClick={run(disablePush)} className="text-xs underline text-slate-400">{t('Turn off')}</button>
      </div>
    );
  }
  if (state === 'homescreen') {
    return (
      <div className={box + ' bg-sky-500/10 border-sky-500/30 text-sky-200'}>
        <Bell className="w-4 h-4 shrink-0" />
        <span className="text-xs">{t('To get a notification when someone asks you to buy something: tap Share → Add to Home Screen, then open the app from the Home Screen.')}</span>
      </div>
    );
  }
  if (state === 'blocked') {
    return (
      <div className={box + ' bg-slate-900 border-slate-800 text-slate-400'}>
        <BellOff className="w-4 h-4 shrink-0" />
        <span className="text-xs">{t("Notifications are blocked for this app. Allow them in the phone's settings to be told when someone asks you to buy something.")}</span>
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <div className={box + ' bg-yellow-400/10 border-yellow-400/30 text-yellow-100'}>
        <Bell className="w-4 h-4 text-yellow-300 shrink-0" />
        <span className="flex-1 text-xs">{t('Get a phone notification when someone asks you to buy something.')}</span>
        <button type="button" disabled={busy} onClick={run(enablePush)}
          className="shrink-0 bg-yellow-400 text-slate-950 text-xs font-semibold rounded-lg px-3 py-1.5">{busy ? t('Please wait…') : t('Turn on')}</button>
      </div>
      {error && <p className="text-xs text-rose-300 px-1">{error}</p>}
    </div>
  );
}
