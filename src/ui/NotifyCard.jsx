// =====================================================================
// NotifyCard.jsx — ONE simple switch: "Notifications on this phone".
// The same card is shown on More, To buy and Call family, so it is easy to
// find. One line under the title says, in plain words, what is happening:
//   on        → this phone rings for calls and shows To buy requests
//   off       → tap the switch
//   blocked   → the phone itself is blocking them (how to allow)
//   iPhone    → add the app to the Home Screen first
// "Send a test" shows a notification straight away, so the person can see
// and hear how their phone treats it. Hidden until the web push key is set
// up, and on a device that cannot receive notifications at all.
// =====================================================================
import React, { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { t } from '../lib/i18n.js';
import { pushState, enablePush, disablePush, testPush, PUSH_EVENT } from '../lib/push.js';
import { testRing } from '../lib/chime.js';

export function NotifyCard({ currentUser }) {
  const [state, setState] = useState(() => pushState());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tested, setTested] = useState(false);
  const [rang, setRang] = useState(false);
  // the app may switch this phone on by itself when it opens (lib/push.js refreshPush): follow it
  useEffect(() => {
    const again = () => setState(pushState());
    window.addEventListener(PUSH_EVENT, again);
    return () => window.removeEventListener(PUSH_EVENT, again);
  }, []);
  if (state === 'not-set-up' || state === 'unsupported') return null;

  const on = state === 'on';
  const canSwitch = state === 'on' || state === 'ready';
  const flip = async () => {
    setBusy(true); setError(''); setTested(false);
    try { await (on ? disablePush : enablePush)(currentUser.id); } catch (e) {
      setError(e?.message === 'blocked' ? '' : t('Could not turn on notifications: {msg}', { msg: e?.message || String(e) }));
    }
    setBusy(false);
    setState(pushState());
  };
  const test = async () => {
    setError('');
    try { await testPush(); setTested(true); } catch (e) { setError(t('Could not show a test: {msg}', { msg: e?.message || String(e) })); }
  };

  const line = on ? t('On. This phone rings for calls and shows To buy requests.')
    : state === 'ready' ? t('Off. Tap the switch to turn on.')
    : state === 'blocked' ? t("Blocked by the phone. Open the phone's Settings → Notifications → this app → Allow, then come back here.")
    : t('iPhone: tap Share → Add to Home Screen, open the app from that icon, then turn on here.');

  return (
    <section className={'rounded-2xl border p-4 space-y-2 ' + (on ? 'bg-slate-900 border-emerald-500/30' : 'bg-yellow-400/10 border-yellow-400/30')}>
      <div className="flex items-center gap-3">
        {on ? <Bell className="w-5 h-5 text-emerald-300 shrink-0" /> : <BellOff className="w-5 h-5 text-yellow-300 shrink-0" />}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold">{t('Notifications on this phone')}</p>
          <p className={'text-xs ' + (on ? 'text-slate-400' : 'text-yellow-100')}>{busy ? t('Please wait…') : line}</p>
        </div>
        {/* the one switch */}
        <button type="button" role="switch" aria-checked={on} aria-label={t('Notifications on this phone')} disabled={busy || !canSwitch} onClick={flip}
          className={'relative shrink-0 w-14 h-8 rounded-full transition-colors disabled:opacity-40 ' + (on ? 'bg-emerald-500' : 'bg-slate-600')}>
          <span className={'absolute top-1 left-1 w-6 h-6 rounded-full bg-white transition-transform ' + (on ? 'translate-x-6' : '')} />
        </button>
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        {on && <button type="button" onClick={test} className="rounded-full border border-emerald-400/50 px-4 py-2 text-sm font-semibold text-emerald-200">{t('Send a test')}</button>}
        {/* the ring heard when a call comes in while the app is open */}
        <button type="button" onClick={() => { testRing(); setRang(true); }} className="rounded-full border border-emerald-400/50 px-4 py-2 text-sm font-semibold text-emerald-200">{t('Test the ring')}</button>
      </div>
      {rang && <p className="text-xs text-slate-300">{t("This is the ring for a call while the app is open. Heard nothing? Turn up the phone's media volume.")}</p>}
      {tested && <p className="text-xs text-slate-300">{t("Test sent. If nothing showed or sounded, check the phone's own settings: sound, lock screen and Do Not Disturb.")}</p>}
      {error && <p className="text-xs text-rose-300">{error}</p>}
    </section>
  );
}
