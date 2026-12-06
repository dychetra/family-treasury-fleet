// =====================================================================
// MissedCalls.jsx — the red card on Home: "Missed call from …".
// A locked iPhone cannot ring like a real phone call, so a call can be
// missed. This card makes that plain the next time the app opens, with
// one tap to call back in the app, or by a normal phone call if that
// person saved a number. "Clear" hides the card on this phone.
// =====================================================================
import React from 'react';
import { PhoneMissed, Phone, PhoneOutgoing } from 'lucide-react';
import { t } from '../lib/i18n.js';
import { useMissedCalls, startCall } from '../lib/calls.js';
import { telHref } from '../lib/phone.js';

const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function MissedCalls({ currentUser, users }) {
  const { missed, clear } = useMissedCalls(currentUser);
  if (missed.length === 0) return null;
  // one line per caller: their newest missed call and how many
  const byCaller = [];
  for (const c of missed) {
    const row = byCaller.find((r) => r.id === c.fromId);
    if (row) row.n += 1; else byCaller.push({ id: c.fromId, name: c.fromName || '?', at: c.createdAt, video: !!c.video, n: 1 });
  }
  return (
    <section className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 space-y-3" role="alert">
      <div className="flex items-center gap-2">
        <PhoneMissed className="w-5 h-5 text-rose-300 shrink-0" />
        <h2 className="flex-1 text-sm font-semibold text-rose-100">{t('Missed calls ({n})', { n: missed.length })}</h2>
        <button type="button" onClick={clear} className="text-xs underline text-slate-300">{t('Clear')}</button>
      </div>
      {byCaller.map((r) => {
        const tel = telHref((users || []).find((u) => u.id === r.id)?.phone);
        return (
          <div key={r.id} className="flex items-center gap-2">
            <p className="flex-1 min-w-0 text-sm truncate">
              {r.name}{r.n > 1 ? ' ×' + r.n : ''} <span className="text-xs text-slate-400">· {clock(r.at)}</span>
            </p>
            <button type="button" onClick={() => startCall(currentUser, { id: r.id, name: r.name }, r.video)}
              className="rounded-full bg-emerald-500 text-slate-950 px-3 py-1.5 text-xs font-semibold flex items-center gap-1">
              <PhoneOutgoing className="w-3.5 h-3.5" /> {t('Call back')}
            </button>
            {tel && (
              <a href={tel} className="rounded-full border border-emerald-400/50 text-emerald-200 px-3 py-1.5 text-xs font-semibold flex items-center gap-1"
                aria-label={t('Phone {name}', { name: r.name })}>
                <Phone className="w-3.5 h-3.5" /> {t('By phone')}
              </a>
            )}
          </div>
        );
      })}
    </section>
  );
}
