// =====================================================================
// Home.jsx — the first screen, laid out like a mobile banking app:
//   * a big balance card (eye to hide, USD/KHR, month chip, in / out)
//   * quick actions under it (expense, income, scan receipt, transfer)
//   * a grid of "services" — one coloured tile per tab
//   * the latest entries, with "See all"
// Plus the bottom menu bar and the "More" screen (language, privacy,
// install, sign out), which used to crowd the top of the page.
// The look follows the common banking-app pattern; no bank's name, logo
// or colours are copied.
// =====================================================================
import React, { useState } from 'react';
import { actions } from '../lib/sync.js';
import { validPhone } from '../lib/phone.js';
import { Eye, EyeOff, ArrowDownCircle, ArrowUpCircle, ArrowRightLeft, ScanLine, Home as HomeIcon, Wallet, CalendarDays, Plus, Menu, ChevronRight, LogOut, Lock, Languages, AlertTriangle, BookOpen } from 'lucide-react';
import { t, setLang, getLang, roleName } from '../lib/i18n.js';
import { NotifyCard } from '../ui/NotifyCard.jsx';
import { updateNow } from '../lib/update.js';
import { fmtDate, fmtMonth, entryUSD } from '../lib/data.js';
import { useHidden, setHidden, MASK, useLockMinutes, setLockMinutes, LOCK_CHOICES } from '../lib/privacy.js';
import { InstallButton, signOut } from '../ui/shared.jsx';
import { FingerprintSetting } from '../ui/Lock.jsx';
import { useFingerprint } from '../lib/fingerprint.js';

// One colour per service tile (each item its own colour, as asked).
const TILE_COLOURS = {
  spending: 'bg-emerald-500/15 text-emerald-300', history: 'bg-sky-500/15 text-sky-300', calendar: 'bg-violet-500/15 text-violet-300', shopping: 'bg-yellow-500/15 text-yellow-300', calls: 'bg-teal-500/15 text-teal-300', goals: 'bg-pink-500/15 text-pink-300',
  fleet: 'bg-amber-500/15 text-amber-300', insurance: 'bg-rose-500/15 text-rose-300', investments: 'bg-lime-500/15 text-lime-300',
  networth: 'bg-cyan-500/15 text-cyan-300', property: 'bg-orange-500/15 text-orange-300', vault: 'bg-fuchsia-500/15 text-fuchsia-300',
  users: 'bg-indigo-500/15 text-indigo-300', settings: 'bg-slate-500/20 text-slate-300'
};

// ---------- the big balance card ----------
export function BalanceCard({ figures, isDriver, month, setMonth, displayCurrency, setDisplayCurrency, formatMoney, onQuick, types, view, setView, canSwitch }) {
  const hidden = useHidden();
  const family = canSwitch && view === 'family';
  const quick = [
    { id: 'expense', label: 'Expense', icon: ArrowDownCircle },
    ...(types.includes('income') ? [{ id: 'income', label: 'Income', icon: ArrowUpCircle }] : []),
    { id: 'scan', label: 'Scan receipt', icon: ScanLine },
    { id: 'transfer', label: isDriver ? 'Float received' : 'Transfer', icon: ArrowRightLeft }
  ];
  return (
    <section className="rounded-3xl p-5 bg-gradient-to-br from-emerald-600 via-teal-700 to-sky-800 shadow-lg shadow-emerald-900/30 text-white">
      {/* top row: month chip and currency switch */}
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs bg-white/15 rounded-full px-3 py-1 flex items-center gap-1.5">
          <CalendarDays className="w-3.5 h-3.5" />
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)}
            className="bg-transparent text-white text-xs outline-none [color-scheme:dark] w-[7.5rem]" title={t('Month shown')} />
        </label>
        <div className="flex bg-white/15 rounded-full p-0.5 text-xs">
          {['USD', 'KHR'].map((c) => (
            <button key={c} type="button" onClick={() => setDisplayCurrency(c)}
              className={'px-3 py-1 rounded-full font-semibold ' + (displayCurrency === c ? 'bg-white text-teal-800' : 'text-white/80')}>{c}</button>
          ))}
        </div>
      </div>

      {/* Admin / Co-Admin: switch between their own money and the whole family */}
      {canSwitch && (
        <div className="flex bg-white/15 rounded-full p-0.5 text-xs mt-3 w-fit">
          {[['me', 'My balance'], ['family', 'Family']].map(([id, label]) => (
            <button key={id} type="button" onClick={() => setView(id)}
              className={'px-3 py-1 rounded-full font-semibold ' + (view === id ? 'bg-white text-teal-800' : 'text-white/80')}>{t(label)}</button>
          ))}
        </div>
      )}

      {/* the balance, with the eye to hide figures on this phone */}
      <p className="text-xs text-white/75 mt-3">{isDriver ? t('Float left (to month end)') : family ? t('Family cash balance (to month end)') : t('My cash balance (to month end)')}</p>
      <div className="flex items-center gap-3 mt-1">
        <p className="text-3xl font-bold tracking-tight">{formatMoney(figures.balance)}</p>
        <button type="button" onClick={() => setHidden(!hidden)} className="p-1.5 rounded-full bg-white/15" title={t('Hide or show money figures on this phone')}>
          {hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
      {family && figures.floatHeld ? <p className="text-[11px] text-white/70 mt-1">{t('Kids hold {amount}', { amount: formatMoney(figures.floatHeld) })}</p> : null}

      {/* this month: in and out */}
      <div className="grid grid-cols-2 gap-2 mt-4">
        <div className="bg-white/10 rounded-2xl px-3 py-2">
          <p className="text-[11px] text-white/70">{t(family ? 'Income — {month}' : 'Money in — {month}', { month: fmtMonth(month) })}</p>
          <p className="font-semibold">{formatMoney(figures.monthIn)}</p>
        </div>
        <div className="bg-white/10 rounded-2xl px-3 py-2">
          <p className="text-[11px] text-white/70">{t(family ? 'Spending — {month}' : 'Money out — {month}', { month: fmtMonth(month) })}</p>
          <p className="font-semibold">{formatMoney(figures.monthOut)}</p>
        </div>
      </div>

      {/* quick actions */}
      <div className={'grid gap-2 mt-4 ' + (quick.length === 4 ? 'grid-cols-4' : 'grid-cols-3')}>
        {quick.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" onClick={() => onQuick(id)} className="flex flex-col items-center gap-1.5">
            <span className="h-11 w-11 rounded-2xl bg-white text-teal-800 flex items-center justify-center shadow"><Icon className="w-5 h-5" /></span>
            <span className="text-[11px] text-white/90 text-center leading-tight">{t(label)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

// ---------- budgets that need attention (Admin / Co-Admin) ----------
// One line per category at 80 % of its budget or more; tap to open the
// budget panel. Nothing shows when every budget is comfortable.
export function BudgetAlertStrip({ alerts, formatMoney, onOpen }) {
  if (!alerts.length) return null;
  return (
    <button type="button" onClick={onOpen} className="w-full text-left bg-amber-500/10 border border-amber-500/30 rounded-3xl p-4 space-y-1.5">
      <p className="text-sm font-semibold text-amber-200 flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-400" /> {t('Budgets to watch')}</p>
      {alerts.map((a) => (
        <p key={a.cat} className={'text-xs ' + (a.over > 0 ? 'text-rose-300' : 'text-amber-100')}>
          {a.over > 0
            ? t('{cat}: over by {amount}', { cat: t(a.cat), amount: formatMoney(a.over) })
            : t('{cat}: {pct}% of budget', { cat: t(a.cat), pct: Math.floor(a.pct * 100) })}
          <span className="text-slate-400">{' · '}{a.daysLeft > 1 ? t('{n} days left', { n: a.daysLeft }) : a.daysLeft === 1 ? t('1 day left') : t('month ended')}</span>
        </p>
      ))}
    </button>
  );
}

// ---------- Family view: who holds the cash ----------
// Each person's own balance. "Not assigned to anyone" is the household
// opening plus transfers with no known sender, so the list adds up to the
// family total shown on the card.
export function PeopleBalances({ people, family, unassigned, formatMoney }) {
  return (
    <section className="bg-slate-900 border border-slate-800 rounded-3xl p-4">
      <h2 className="text-sm font-semibold mb-2">{t('Cash by person')}</h2>
      <ul className="divide-y divide-slate-800 text-sm">
        {people.map((p) => (
          <li key={p.id} className="flex items-center gap-3 py-2">
            <Avatar name={p.name} />
            <span className="flex-1 min-w-0"><span className="block truncate">{p.name}</span><span className="text-[11px] text-slate-400">{roleName(p.role)}</span></span>
            <span className={'font-semibold ' + (p.balance < 0 ? 'text-amber-300' : 'text-slate-100')}>{formatMoney(p.balance)}</span>
          </li>
        ))}
        {Math.abs(unassigned) >= 0.005 && (
          <li className="flex items-center gap-3 py-2 text-slate-400">
            <span className="flex-1">{t('Not assigned to anyone')}<span className="block text-[11px] text-slate-500">{t('Household opening balance and transfers with no sender')}</span></span>
            <span className="font-semibold">{formatMoney(unassigned)}</span>
          </li>
        )}
        <li className="flex items-center gap-3 pt-2 font-semibold">
          <span className="flex-1">{t('Family total')}</span><span>{formatMoney(family)}</span>
        </li>
      </ul>
    </section>
  );
}

// ---------- reminder: what is waiting on the "to buy" list ----------
export function ToBuyStrip({ list, onOpen, meId }) {
  const all = (list || []).filter((x) => !x.done);
  if (!all.length) return null;
  const mine = all.filter((x) => x.forMemberId === meId);
  const open = [...mine, ...all.filter((x) => x.forMemberId !== meId)];
  return (
    <button type="button" onClick={onOpen} className="w-full text-left bg-yellow-500/10 border border-yellow-500/30 rounded-3xl px-4 py-3">
      <p className="text-sm font-semibold text-yellow-200">🛒 {t('To buy ({n})', { n: open.length })}{mine.length ? ' · ' + t('{n} for you', { n: mine.length }) : ''}</p>
      <p className="text-xs text-yellow-100/80 truncate">{open.slice(0, 6).map((x) => x.item).join(' · ')}</p>
    </button>
  );
}

// ---------- savings goals on Home (Admin / Co-Admin), the 3 nearest ----------
export function GoalsStrip({ goals, formatMoney, today, onOpen, GoalBar }) {
  const list = [...(goals || [])].sort((a, b) => (a.targetDate || '').localeCompare(b.targetDate || '')).slice(0, 3);
  if (!list.length) return null;
  return (
    <button type="button" onClick={onOpen} className="w-full text-left bg-slate-900 border border-slate-800 rounded-3xl p-4 space-y-3">
      <p className="text-sm font-semibold">{t('Savings goals')}</p>
      {list.map((g) => <GoalBar key={g.id} g={g} formatMoney={formatMoney} today={today} />)}
    </button>
  );
}

// ---------- services grid: one coloured tile per tab ----------
export function ServiceGrid({ nav, go }) {
  return (
    <section className="bg-slate-900 border border-slate-800 rounded-3xl p-4">
      <h2 className="text-sm font-semibold mb-3">{t('Services')}</h2>
      <div className="grid grid-cols-4 gap-y-4 gap-x-2">
        {nav.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" onClick={() => go(id)} className="flex flex-col items-center gap-1.5">
            <span className={'h-12 w-12 rounded-2xl flex items-center justify-center ' + (TILE_COLOURS[id] || 'bg-slate-800 text-slate-300')}><Icon className="w-5 h-5" /></span>
            <span className="text-[11px] text-slate-300 text-center leading-tight">{t(label)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

// ---------- latest entries (newest first) ----------
export function RecentList({ rows, data, isDriver, formatMoney, go, family = false }) {
  const hidden = useHidden();
  return (
    <section className="bg-slate-900 border border-slate-800 rounded-3xl p-4">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-sm font-semibold">{t(family ? 'Recent entries — family' : 'Recent entries')}</h2>
        <button type="button" onClick={() => go('spending')} className="text-xs text-emerald-300 flex items-center">{t('See all')} <ChevronRight className="w-3.5 h-3.5" /></button>
      </div>
      {rows.length === 0 && <p className="text-xs text-slate-500 py-2">{t('No entries yet.')}</p>}
      <ul className="divide-y divide-slate-800">
        {rows.map((tx) => {
          const Icon = tx.type === 'income' ? ArrowUpCircle : tx.type === 'transfer' ? ArrowRightLeft : ArrowDownCircle;
          const tone = tx.type === 'income' ? 'bg-emerald-500/15 text-emerald-300' : tx.type === 'transfer' ? 'bg-sky-500/15 text-sky-300' : 'bg-rose-500/15 text-rose-300';
          const sign = tx.type === 'expense' || (isDriver && tx.floatReturn) ? '−' : tx.type === 'income' || isDriver ? '+' : tx.floatReturn ? '←' : '→';
          const amt = hidden ? MASK : tx.currency === 'KHR' ? Number(tx.amount).toLocaleString() + ' ៛'
            : '$' + Number(tx.amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          return (
            <li key={tx.id} className="flex items-center gap-3 py-2.5">
              <span className={'h-9 w-9 rounded-full flex items-center justify-center shrink-0 ' + tone}><Icon className="w-4 h-4" /></span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate">{tx.note || t(tx.category)}</p>
                <p className="text-[11px] text-slate-400 truncate">{fmtDate(tx.date)} · {t(tx.category)}{isDriver ? '' : ' · ' + tx.member}</p>
              </div>
              <div className="text-right shrink-0">
                <p className={'text-sm font-semibold ' + (tx.type === 'expense' ? 'text-rose-300' : tx.type === 'income' ? 'text-emerald-300' : 'text-sky-300')}>{sign}{amt}</p>
                {tx.currency === 'KHR' && !hidden && <p className="text-[10px] text-slate-500">≈ {formatMoney(entryUSD(tx, data.fxRate))}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------- bottom menu bar ----------
// Home · Ledger · (+) · Calendar · More. The round + in the middle opens a new expense.
export function BottomBar({ tab, go, onAdd }) {
  const item = (id, label, Icon) => (
    <button key={id} type="button" onClick={() => go(id)}
      className={'flex-1 flex flex-col items-center gap-0.5 py-2 text-[10px] ' + (tab === id ? 'text-emerald-300' : 'text-slate-400')}>
      <Icon className="w-5 h-5" /> {t(label)}
    </button>
  );
  return (
    <nav className="fixed bottom-0 inset-x-0 z-40 bg-slate-900/95 backdrop-blur border-t border-slate-800" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="max-w-md mx-auto flex items-end px-2">
        {item('home', 'Home', HomeIcon)}
        {item('spending', 'Ledger', Wallet)}
        <div className="flex-1 flex justify-center">
          <button type="button" onClick={onAdd} title={t('Log entry')}
            className="-mt-6 h-14 w-14 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center shadow-lg shadow-emerald-900/50 border-4 border-slate-950">
            <Plus className="w-6 h-6" />
          </button>
        </div>
        {item('calendar', 'Calendar', CalendarDays)}
        {item('more', 'More', Menu)}
      </div>
    </nav>
  );
}

// ---------- More: every service plus this phone's settings ----------
// My phone number, so family can call me from the to-buy list (lib/phone.js).
function MyPhone({ currentUser }) {
  const [phone, setPhone] = useState(currentUser.phone || '');
  const [saved, setSaved] = useState('');
  const ok = validPhone(phone.trim());
  const save = () => { if (!ok) return; actions.patchRecord('members', currentUser.id, { phone: phone.trim() }); setSaved(t('Saved.')); };
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 space-y-2">
      <label className="text-xs text-slate-400 block">{t('My phone number (for the Call button)')}
        <div className="flex gap-2 mt-1">
          <input className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm" inputMode="tel" placeholder="012 345 678"
            value={phone} onChange={(e) => { setPhone(e.target.value); setSaved(''); }} />
          <button type="button" onClick={save} disabled={!ok || phone.trim() === (currentUser.phone || '')}
            className="shrink-0 px-3 py-2 rounded-xl text-sm font-semibold bg-emerald-500 text-slate-950 disabled:opacity-40">{t('Save')}</button>
        </div>
      </label>
      {!ok && <p className="text-[11px] text-rose-300">{t('Digits and spaces only, e.g. 012 345 678 or +855 12 345 678.')}</p>}
      {saved && <p className="text-[11px] text-emerald-300">{saved}</p>}
    </div>
  );
}

export function MoreScreen({ nav, go, currentUser }) {
  const hidden = useHidden();
  const lockMin = useLockMinutes();
  const fp = useFingerprint();
  const nextLock = LOCK_CHOICES[(LOCK_CHOICES.indexOf(lockMin) + 1) % LOCK_CHOICES.length];
  const lang = getLang();
  const row = 'w-full flex items-center gap-3 px-4 py-3 text-sm text-left';
  return (
    <div className="max-w-md mx-auto space-y-4">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 flex items-center gap-3">
        <Avatar name={currentUser.name} big />
        <div>
          <p className="font-semibold">{currentUser.name}</p>
          <p className="text-xs text-slate-400">{roleName(currentUser.role)}{currentUser.vehiclePlate ? ' · ' + currentUser.vehiclePlate : ''}</p>
        </div>
      </div>
      <NotifyCard currentUser={currentUser} />
      <MyPhone currentUser={currentUser} />

      <div className="bg-slate-900 border border-slate-800 rounded-3xl divide-y divide-slate-800 overflow-hidden">
        {nav.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" onClick={() => go(id)} className={row}>
            <span className={'h-8 w-8 rounded-xl flex items-center justify-center ' + (TILE_COLOURS[id] || '')}><Icon className="w-4 h-4" /></span>
            <span className="flex-1">{t(label)}</span><ChevronRight className="w-4 h-4 text-slate-500" />
          </button>
        ))}
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-3xl divide-y divide-slate-800 overflow-hidden">
        <button type="button" onClick={() => setLang(lang === 'km' ? 'en' : 'km')} className={row}>
          <Languages className="w-4 h-4 text-emerald-400" /><span className="flex-1">{t('Language')}</span>
          <span className="text-xs text-slate-400">{lang === 'km' ? 'ខ្មែរ' : 'English'}</span>
        </button>
        <button type="button" onClick={() => setHidden(!hidden)} className={row}>
          {hidden ? <EyeOff className="w-4 h-4 text-amber-400" /> : <Eye className="w-4 h-4 text-emerald-400" />}
          <span className="flex-1">{hidden ? t('Show amounts') : t('Hide amounts')}</span>
        </button>
        <button type="button" onClick={() => setLockMinutes(nextLock)} className={row}>
          <Lock className={'w-4 h-4 ' + (lockMin ? 'text-emerald-400' : 'text-slate-500')} />
          <span className="flex-1">{fp.enabled
            ? (lockMin ? t('Auto lock: {n} min', { n: lockMin }) : t('Auto lock: off'))
            : (lockMin ? t('Auto sign-out: {n} min', { n: lockMin }) : t('Auto sign-out: off'))}</span>
          <span className="text-[11px] text-slate-500">{t('Tap to change')}</span>
        </button>
        <button type="button" onClick={() => go('guide')} className={row}>
          <BookOpen className="w-4 h-4 text-emerald-400" /><span className="flex-1">{t('How to use')}</span><ChevronRight className="w-4 h-4 text-slate-500" />
        </button>
        <FingerprintSetting user={currentUser} lockMin={lockMin} rowClass={row} />
        <div className="px-4 py-3"><InstallButton /></div>
        <button type="button" onClick={signOut} className={row + ' text-rose-300'}>
          <LogOut className="w-4 h-4" /><span className="flex-1">{t('Sign out')}</span>
        </button>
      </div>
      {/* which version this phone is running; a tap fetches the newest one */}
      <button type="button" onClick={updateNow} className="w-full text-center text-[11px] text-slate-500 underline pb-2">
        {t('Version {v} · tap to load the newest', { v: import.meta.env.VITE_BUILD_STAMP || 'dev' })}
      </button>
    </div>
  );
}

// A round badge with the first letter of the name.
export function Avatar({ name = '', big }) {
  return (
    <span className={'rounded-full bg-gradient-to-br from-emerald-400 to-sky-500 text-slate-950 font-bold flex items-center justify-center shrink-0 ' + (big ? 'h-12 w-12 text-lg' : 'h-9 w-9 text-sm')}>
      {(name.trim()[0] || '?').toUpperCase()}
    </span>
  );
}
