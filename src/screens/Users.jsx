// =====================================================================
// Users.jsx — Users & Roles tab (Admin).
// (Moved out of App.jsx unchanged; see App.jsx for how the screens fit.)
// =====================================================================
import React, { useState, useEffect } from 'react';
import { Trash2, KeyRound, UserPlus } from 'lucide-react';
import { actions } from '../lib/sync.js';
import { validPhone } from '../lib/phone.js';
import { ROLE_TABS, tabsFor } from '../lib/data.js';
import { t, roleName } from '../lib/i18n.js';
import { TAB_LABELS, input } from '../ui/shared.jsx';
import { listPhones, APP_VERSION } from '../lib/push.js';
import { fmtDate } from '../lib/data.js';

// One line per person: which of their phones have notifications on, and the
// app version each one runs. Amber = an older version than this phone's
// (that phone should be opened once so it updates), or no phone at all.
function PhoneStatus({ phones }) {
  if (!phones) return null; // still loading, or could not be read
  if (phones.length === 0) return <p className="text-xs text-amber-300 mt-1">📵 {t('No phone with notifications on — calls and requests will not alert this person.')}</p>;
  return (
    <div className="mt-1 space-y-0.5">
      {phones.map((p, i) => {
        const day = p.at ? fmtDate(new Date(p.at).toLocaleDateString('en-CA')) : '';
        const old = !p.v || (APP_VERSION && p.v !== APP_VERSION);
        return (
          <p key={i} className={'text-xs ' + (old ? 'text-amber-300' : 'text-emerald-300')}>
            🔔 {t(p.kind || 'Phone')} · {p.v ? t('version {v}', { v: p.v }) : t('older version (not recorded)')}
            {old && p.v ? ' · ' + t('not the newest') : ''}{day ? ' · ' + t('saved {date}', { date: day }) : ''}
          </p>
        );
      })}
    </div>
  );
}

// Each person's own opening cash (USD): what they held before their first
// entry. Starts their personal balance on the Home card. Saved when the
// box is left; empty = 0.
function OpeningCash({ u, value }) {
  const [v, setV] = useState(value ? String(value) : '');
  useEffect(() => setV(value ? String(value) : ''), [value]);
  const save = () => {
    const n = v.trim() === '' ? 0 : Number(v);
    if (isNaN(n)) return setV(value ? String(value) : '');
    if (n !== (Number(value) || 0)) actions.updateSettings({ ['openingByMember.' + u.id]: n });
  };
  return (
    <label className="mt-1.5 flex items-center gap-2 text-xs text-slate-400">
      {t('Opening cash (USD)')}
      <input type="number" step="any" value={v} onChange={(e) => setV(e.target.value)} onBlur={save}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} placeholder="0"
        className="w-28 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-100" />
    </label>
  );
}

// =====================================================================
// Users & Roles (Admin only). People join by signing in on their own
// phone; their request appears here for you to approve with a role.
// =====================================================================
export function UsersTab({ data, currentUser }) {
  const plates = data.vehicles.map((v) => v.plate).filter(Boolean);
  const [choice, setChoice] = useState({}); // per request: { role, plate }
  const pick = (id, patch) => setChoice((c) => ({ ...c, [id]: { role: 'Driver', plate: '', ...c[id], ...patch } }));
  const isOwner = (u) => u.id === data.ownerUid;
  // everyone's phones with notifications on (read once when this screen opens)
  const [phones, setPhones] = useState(null);
  useEffect(() => { let on = true; listPhones().then((p) => on && setPhones(p)).catch(() => {}); return () => { on = false; }; }, []);

  const changeRole = (u, role) => {
    if (isOwner(u) && role !== 'Admin') return alert(t('The household owner always stays Admin.'));
    actions.patchRecord('members', u.id, { role });
  };
  const remove = (u) => {
    if (u.id === currentUser.id || isOwner(u)) return alert(t('The owner and yourself cannot be removed.'));
    if (window.confirm(t('Remove {name} from the household? They lose access at once. Their past entries stay.', { name: u.name }))) {
      actions.deleteRecord('members', u.id);
    }
  };

  return (
    <div className="grid lg:grid-cols-3 gap-5">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 h-fit">
        <h2 className="font-semibold text-base flex items-center gap-2"><UserPlus className="w-4 h-4 text-emerald-400" /> {t('Waiting to join')}</h2>
        <p className="text-[11px] text-slate-400">{t('To add someone: send them the app link. They sign in (Google or email) and tap "Ask to join". Check the email is really theirs before approving.')}</p>
        {data.joinRequests.length === 0 && <p className="text-xs text-slate-500">{t('No requests.')}</p>}
        {data.joinRequests.map((r) => {
          const c = { role: 'Driver', plate: '', ...choice[r.id] };
          return (
            <div key={r.id} className="bg-slate-950 border border-amber-500/30 rounded-xl p-3 space-y-2">
              <p className="text-sm font-semibold">{r.name}</p>
              <p className="text-xs text-slate-400 break-all">{r.email || t('no email')} {r.emailVerified ? t('· verified') : t('· email NOT verified')}</p>
              <div className="grid grid-cols-2 gap-2">
                <select className={input} value={c.role} onChange={(e) => pick(r.id, { role: e.target.value })}>
                  {Object.keys(ROLE_TABS).map((x) => <option key={x} value={x}>{roleName(x)}</option>)}
                </select>
                <select className={input} value={c.plate} onChange={(e) => pick(r.id, { plate: e.target.value })}>
                  <option value="">{t('No vehicle')}</option>
                  {plates.map((p) => <option key={p}>{p}</option>)}
                </select>
              </div>
              <div className="flex gap-2">
                <button onClick={() => actions.approve(r, c.role, c.plate)} className="flex-1 bg-emerald-500 text-slate-950 font-semibold py-2 rounded-lg text-xs">{t('Approve as {role}', { role: t(c.role) })}</button>
                <button onClick={() => window.confirm(t('Reject {name}?', { name: r.name })) && actions.deleteRecord('joinRequests', r.id)} className="px-3 py-2 rounded-lg text-xs bg-slate-800">{t('Reject')}</button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
        <h2 className="font-semibold text-base flex items-center gap-2 mb-2"><KeyRound className="w-4 h-4 text-emerald-400" /> {t('People & permissions')}</h2>
        {APP_VERSION && <p className="text-[11px] text-slate-400">{t('Newest version: {v}. A phone shown in amber should be opened once, so it updates.', { v: APP_VERSION })}</p>}
        {data.users.map((u) => (
          <div key={u.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold text-sm">
                {u.name} {u.id === currentUser.id && <span className="text-[11px] text-emerald-400">{t('(you)')}</span>}
                {isOwner(u) && <span className="text-[11px] text-sky-400"> {t('owner')}</span>}
              </p>
              <p className="text-xs text-slate-400 mt-0.5 break-all">{u.email}</p>
              <p className="text-xs text-slate-500">{t('Can open: {tabs}', { tabs: tabsFor(u).map((id) => t(TAB_LABELS[id])).join(', ') })}</p>
              <PhoneStatus phones={phones && (phones[u.id] || [])} />
              <OpeningCash u={u} value={(data.openingByMember || {})[u.id]} />
            </div>
            <div className="flex items-center gap-2">
              <select value={u.role} onChange={(e) => changeRole(u, e.target.value)} className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs">
                {Object.keys(ROLE_TABS).map((r) => <option key={r} value={r}>{roleName(r)}</option>)}
              </select>
              <select value={u.vehiclePlate || ''} onChange={(e) => actions.patchRecord('members', u.id, { vehiclePlate: e.target.value })} className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs">
                <option value="">{t('No vehicle')}</option>
                {[...new Set([...plates, u.vehiclePlate].filter(Boolean))].map((p) => <option key={p}>{p}</option>)}
              </select>
              <input defaultValue={u.phone || ''} inputMode="tel" placeholder={t('Phone')} title={t('Phone (for the Call button)')}
                onBlur={(e) => { const v = e.target.value.trim(); if (v !== (u.phone || '') && validPhone(v)) actions.patchRecord('members', u.id, { phone: v }); }}
                className="w-28 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs" />
              <button onClick={() => remove(u)} className="p-1.5 text-slate-500 hover:text-rose-400" title={t('Remove')}><Trash2 className="w-4 h-4" /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
