// =====================================================================
// CallFamily.jsx — call anyone in the family, voice or video, from one
// list (lib/calls.js does the calling; ui/CallLayer.jsx shows the call).
// Everyone sees this screen, Kids included.
// =====================================================================
import React from 'react';
import { Phone, Video, Smartphone } from 'lucide-react';
import { telHref } from '../lib/phone.js';
import { t, roleName } from '../lib/i18n.js';
import { NotifyCard } from '../ui/NotifyCard.jsx';
import { startCall } from '../lib/calls.js';

export function CallFamily({ data, currentUser }) {
  const people = (data.users || []).filter((u) => u.id !== currentUser.id)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  return (
    <div className="max-w-md mx-auto space-y-3">
      <NotifyCard currentUser={currentUser} />
      <p className="text-xs text-slate-400">{t('Calls go phone to phone over the internet, inside the app. The other person needs the app open or notifications turned on to hear it ring.')}</p>
      <p className="text-xs text-slate-400">{t('A locked phone may not ring for an in-app call. The outlined phone button makes a normal phone call instead.')}</p>
      {people.length === 0 && <p className="text-sm text-slate-500">{t('No one else in the family yet.')}</p>}
      <ul className="bg-slate-900 border border-slate-800 rounded-3xl divide-y divide-slate-800 overflow-hidden">
        {people.map((u) => (
          <li key={u.id} className="flex items-center gap-3 px-4 py-3">
            <span className="h-10 w-10 rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center font-semibold text-emerald-200 shrink-0">
              {String(u.name || '?').trim().charAt(0).toUpperCase()}
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{u.name}</p>
              <p className="text-[11px] text-slate-500">{roleName(u.role)}</p>
            </div>
            {/* a normal phone call: rings even when their phone is locked (needs their number, saved under More) */}
            {telHref(u.phone) && (
              <a href={telHref(u.phone)} className="h-10 w-10 rounded-full border border-emerald-400/50 text-emerald-200 flex items-center justify-center"
                aria-label={t('Phone {name}', { name: u.name })} title={t('Phone {name}', { name: u.name })}>
                <Smartphone className="w-5 h-5" />
              </a>
            )}
            <button type="button" onClick={() => startCall(currentUser, { id: u.id, name: u.name }, false)}
              className="h-10 w-10 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center" aria-label={t('Call {name}', { name: u.name })} title={t('Call {name}', { name: u.name })}>
              <Phone className="w-5 h-5" />
            </button>
            <button type="button" onClick={() => startCall(currentUser, { id: u.id, name: u.name }, true)}
              className="h-10 w-10 rounded-full bg-sky-500 text-slate-950 flex items-center justify-center" aria-label={t('Video call {name}', { name: u.name })} title={t('Video call {name}', { name: u.name })}>
              <Video className="w-5 h-5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
