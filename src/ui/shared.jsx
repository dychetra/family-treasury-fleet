// =====================================================================
// shared.jsx — Shared pieces used by several screens: category lists, small
// building blocks (cards, notices), header buttons, calendar helpers and
// the reminder pop-up.
// (Moved out of App.jsx unchanged; see App.jsx for how the screens fit.)
// =====================================================================
import React, { useState, useEffect } from 'react';
import { Languages, Smartphone, CalendarDays, Eye, EyeOff, Lock } from 'lucide-react';
import { signOut as fbSignOut } from 'firebase/auth';
import { auth } from '../lib/firebase.js';
import { todayLocal, thisMonth, fmtDate, daysUntil } from '../lib/data.js';
import { t, setLang, getLang } from '../lib/i18n.js';
import { holidayOn, isSila, lunarLabel, eventsBetween, addDays, birthdaysOn } from '../lib/calendar.js';
import { maturityFigures, remindNow, readyToRecord, paysMonthly, daysToMaturity } from '../lib/investments.js';
import { disablePush } from '../lib/push.js';
import { useHidden, isHidden, setHidden, MASK, useLockMinutes, setLockMinutes, LOCK_CHOICES } from '../lib/privacy.js';

// Categories offered in the entry form.
export const INCOME_CATS = ['Salary', 'Side Income / Bonus', 'Reimbursement', 'Rental Income', 'Interest / Dividends', 'Other Income'];

export const EXPENSE_CATS = ['Groceries & Dining', 'Fuel & EV Charging', 'Car Maintenance', 'Education & Courses', 'Bills & Utilities', 'Property & Home', 'Health', 'Insurance', 'Tax', 'Other'];

export const DRIVER_EXPENSE_CATS = ['Fuel & EV Charging', 'Car Maintenance', 'Parking & Tolls', 'Other'];

export const TRANSFER_CAT = 'Float / Advance';

// Common ways to pay in Cambodia, for "Paid with" (banks are shown by name).
export const PAY_METHODS = ['Cash', 'ABA', 'ACLEDA', 'Wing', 'Card'];

// Tab names (English keys; t() shows them in the chosen language).
export const TAB_LABELS = {
  spending: 'Income & Spending', shopping: 'To buy', calls: 'Call family', goals: 'Savings goals', guide: 'How to use', history: 'History & Search', calendar: 'Calendar & Day Plan', fleet: 'Fleet & Road Tax', insurance: 'Insurance', investments: 'Investments',
  networth: 'Net Worth', property: 'Property & Trips', vault: 'Documents', users: 'Users & Roles', settings: 'Settings & Backup'
};

export const input = 'w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm';

// Signing out also takes this phone off the person's notification list, so
// the next person to sign in here does not get their alerts (at most 3 s wait).
export const signOut = async () => {
  const uid = auth.currentUser?.uid;
  if (uid) await Promise.race([disablePush(uid).catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
  return fbSignOut(auth);
};

// " · ABA" / " · ABA → Cash" after an entry, when accounts are in use.
export function accountLabel(x, accounts = []) {
  const name = (id) => accounts.find((a) => a.id === id)?.name || '?';
  if (!x.accountId && !x.toAccountId) return x.paidWith ? <span className="text-violet-300"> · {t(x.paidWith)}</span>
    : accounts.length ? <span className="text-slate-600"> · {t('no account')}</span> : '';
  return <span className="text-violet-300"> · {x.accountId ? name(x.accountId) : ''}{x.toAccountId ? ' → ' + name(x.toAccountId) : ''}</span>;
}

// Small trick: which currency is the display set to? (formatMoney(0) starts with "$" for USD)
export const displayCurrencyOf = (formatMoney) => (formatMoney(0).startsWith('$') ? 'USD' : 'KHR');

// =====================================================================
// Accounts: where the money sits, with a monthly balance check against the
// real bank statement / cash count (like a bank reconciliation).
// Admin and Co-Admin only.
// =====================================================================
export const money2 = (v, cur) => (isHidden() ? MASK : cur === 'KHR'
  ? Math.round(v).toLocaleString() + ' ៛'
  : (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

// =====================================================================
// Monthly recurring entries (electricity, water, internet, phone, loans).
// Set up once; each month they show as "due" from their day of the month
// and are added to the ledger only when someone taps Post — never on their
// own, so the amount can be checked first. Admin and Co-Admin only.
// =====================================================================
export function recurringInfo(data) {
  const month = thisMonth();
  const todayDay = Number(todayLocal().slice(8));
  const lastDay = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  // Day 31 in a 30-day month (or February) falls on the month's last day.
  const dayOf = (r) => Math.min(Math.max(Math.round(Number(r.day)) || 1, 1), lastDay);
  const dateOf = (r) => month + '-' + String(dayOf(r)).padStart(2, '0');
  // Already posted this month? (the posted entry carries the recurring id)
  const posted = (r) => data.transactions.some((x) => x.recurringId === r.id && (x.date || '').slice(0, 7) === month);
  const closed = !!(data.lockedMonths || {})[month];
  const due = closed ? [] : (data.recurring || []).filter((r) => r.active !== 'no' && !posted(r) && dayOf(r) <= todayDay);
  return { month, todayDay, dayOf, dateOf, posted, due, closed };
}

// =====================================================================
// Holidays & Sila days. Public holidays come from the year's sub-decree
// (lib/calendar.js); Sila days are calculated from the Khmer lunar calendar.
// Helps the family plan: offerings and temple visits on Sila days; banks and
// offices closed on holidays (get cash and run errands before).
// =====================================================================
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const holidayName = (h) => (getLang() === 'km' ? h.km : h.en);

// Small chip under the name in the header when today is special.
export function TodayBadge({ onOpen, birthdays = [] }) {
  const today = todayLocal();
  const h = holidayOn(today);
  const bd = birthdaysOn(birthdays, today);
  if (!h && !isSila(today) && !bd.length) return null;
  return (
    <button onClick={onOpen} className="mt-1 flex flex-wrap gap-1 text-[11px]">
      {h && <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30">{t('Today')}: {holidayName(h)}</span>}
      {isSila(today) && <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">{t('Today')}: {t('Sila day')}</span>}
      {bd.map((b) => <span key={b.id} className="px-2 py-0.5 rounded-full bg-pink-500/15 text-pink-300 border border-pink-500/30">🎂 {b.name}</span>)}
    </button>
  );
}

// ---------- day plans: helpers ----------
// All plans on one date, earliest time first (plans without a time last).
export const plansOn = (plans, iso) =>
  plans.filter((p) => p.date === iso).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));

// The plans that concern this person: for everyone, for them, or made by them.
export const myPlans = (plans, iso, me) =>
  plansOn(plans, iso).filter((p) => !p.forMemberId || p.forMemberId === me.id || p.createdById === me.id);

// Special days + days with plans between two dates, in date order.
export function daysBetween(fromIso, toIso, plans, birthdays = [], investments = []) {
  const byIso = new Map(eventsBetween(fromIso, toIso).map((e) => [e.iso, e]));
  const addDay = (iso) => { if (!byIso.has(iso)) byIso.set(iso, { iso, holiday: null, sila: false, lunar: lunarLabel(iso) }); };
  for (const p of plans) if (p.date >= fromIso && p.date <= toIso) addDay(p.date);
  for (let iso = fromIso; iso <= toIso; iso = addDays(iso, 1)) if (birthdaysOn(birthdays, iso).length) addDay(iso);
  for (const iv of investments) if (iv.maturity >= fromIso && iv.maturity <= toIso) addDay(iv.maturity); // deposits maturing
  return [...byIso.values()].sort((a, b) => a.iso.localeCompare(b.iso));
}

// One birthday line, e.g. "🎂 Kamror — turns 51".
export const BirthdayLines = ({ list, iso }) =>
  birthdaysOn(list, iso).map((b) => (
    <p key={b.id} className="text-xs text-pink-300">🎂 {t('{name} — turns {age}', { name: b.name, age: b.age })}</p>
  ));

// =====================================================================
// Reminder pop-up when the app is opened: today's and TOMORROW's Sila day,
// public holiday and unfinished plans (so there is a day to prepare).
// Shown once each time the app is opened (per day); the header badge stays.
// =====================================================================
export function OpenAlert({ data, currentUser, onGo }) {
  const today = todayLocal();
  const tomorrow = addDays(today, 1);
  const key = 'family_1354_alert_' + today;
  const [show, setShow] = useState(() => !sessionStorage.getItem(key));
  if (!show) return null;

  const items = [];
  // Within 30 days, or overdue by up to 60 days (then it stops nagging).
  const soon = (iso, back = 60) => { const n = daysUntil(iso); return n !== null && n <= 30 && n >= -back ? n : null; };

  // Vehicles: road tax not yet marked paid, and the technical inspection.
  // A driver only has their own car loaded, so they only see their own.
  for (const v of data.vehicles || []) {
    const tax = v.taxPaid ? null : soon(v.taxDue);
    if (tax !== null) items.push({ tone: 'text-amber-300', go: 'fleet', text: '🚗 ' + t(tax < 0 ? 'Road tax for {plate} was due on {date} — not marked paid.' : 'Road tax for {plate} is due on {date}.',
      { plate: v.plate, date: fmtDate(v.taxDue) }) });
    const insp = soon(v.inspectionDue);
    if (insp !== null) items.push({ tone: 'text-amber-300', go: 'fleet', text: '🚗 ' + t(insp < 0 ? 'Inspection for {plate} was due on {date}.' : 'Inspection for {plate} is due on {date}.',
      { plate: v.plate, date: fmtDate(v.inspectionDue) }) });
  }
  // Insurance (only the Admin and Co-Admin have these loaded). Skip lapsed / cancelled policies.
  for (const p of data.insurances || []) {
    if (p.status === 'Lapsed' || p.status === 'Cancelled') continue;
    const n = soon(p.renewal, 30);
    if (n !== null) items.push({ tone: 'text-amber-300', go: 'insurance', text: '🛡️ ' + t(n < 0 ? 'Insurance for {name} ended on {date} — renew now.' : 'Insurance for {name} renews on {date}.',
      { name: p.asset, date: fmtDate(p.renewal) }) });
  }
  // Deposits maturing soon (Admin and Co-Admin have them loaded): from the
  // reminder days chosen for each, what comes back or that it renews; and
  // matured ones whose interest is not recorded yet.
  for (const iv of data.investments || []) {
    if (readyToRecord(iv, today)) { items.push({ tone: 'text-emerald-300', go: 'investments', text: '💰 ' + (paysMonthly(iv) && daysToMaturity(iv, today) > 0 ? t('{name}: monthly interest is due — record it as received.', { name: iv.name }) : t('{name} has matured — record its interest income.', { name: iv.name })) }); continue; }
    if (!remindNow(iv, today)) continue;
    const f = maturityFigures(iv);
    const amount = isHidden() ? MASK : '$' + Number(f ? f.net : iv.principalUSD || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    items.push({ tone: 'text-emerald-300', go: 'investments', text: '💰 ' + t(iv.atMaturity === 'Auto-renew' ? '{name} renews on {date} ({amount} with interest).' : '{name} matures on {date}: {amount} comes back.',
      { name: iv.name, date: fmtDate(iv.maturity), amount }) });
  }
  // The "to buy" list: a reminder of what is waiting.
  const toBuy = (data.shopping || []).filter((x) => !x.done);
  const askedMe = toBuy.filter((x) => x.forMemberId === currentUser.id && x.addedById !== currentUser.id);
  if (askedMe.length) items.push({ tone: 'text-yellow-300', go: 'shopping', text: '🛒 ' + t('Asked of you to buy: {list}', { list: askedMe.slice(0, 5).map((x) => x.item + ' (' + x.addedBy + ')').join(', ') }) });
  if (toBuy.length) items.push({ tone: 'text-yellow-300', go: 'shopping', text: '🛒 ' + t('To buy ({n}): {list}', { n: toBuy.length, list: toBuy.slice(0, 5).map((x) => x.item).join(', ') + (toBuy.length > 5 ? '…' : '') }) });
  // Problems on family phones (Admin only) since the Admin last looked.
  if (currentUser.role === 'Admin') {
    const seen = Number(localStorage.getItem('family_1354_problems_seen')) || 0;
    const fresh = (data.problems || []).filter((p) => (p.at || 0) > seen).length;
    if (fresh) items.push({ tone: 'text-rose-300', go: 'settings', text: '⚠ ' + t('{n} new problems on family phones (Settings & Backup).', { n: fresh }) });
  }
  // Monthly backup (Admin only) until this month's backup has been downloaded.
  if (currentUser.role === 'Admin' && !(data.lastBackup || '').startsWith(today.slice(0, 7))) {
    items.push({ tone: 'text-sky-300', go: 'settings', text: '💾 ' + t("Download this month's backup (Settings & Backup).") });
  }
  // Recurring entries due and not yet posted (Admin / Co-Admin have them loaded).
  if (currentUser.role !== 'Driver' && (data.recurring || []).length) {
    const n = recurringInfo(data).due.length;
    if (n) items.push({ tone: 'text-amber-300', go: 'spending', text: '🔁 ' + t('{n} recurring entries to post this month.', { n }) });
  }
  for (const d of data.idDocs || []) {
    const days = daysUntil(d.expiryDate);
    if (days === null || days > 30 || days < -30) continue;
    items.push({ tone: 'text-rose-300', go: 'vault', text: '🪪 ' + t(days < 0 ? '{type} of {name} expired on {date}.' : '{type} of {name} expires on {date} — renew now.',
      { type: t(d.docType), name: d.personName, date: fmtDate(d.expiryDate) }) });
  }
  for (const iso of [today, tomorrow]) {
    const isToday = iso === today;
    const h = holidayOn(iso);
    if (h) {
      items.push({ tone: 'text-rose-300', text: t(isToday ? 'Today: {name}' : 'Tomorrow: {name} — offices and most banks closed.', { name: holidayName(h) }) });
    }
    if (isSila(iso)) {
      items.push({ tone: 'text-amber-300', text: t(isToday ? 'Today is a Sila day ({lunar})' : 'Tomorrow is a Sila day ({lunar}) — prepare offerings tonight.', { lunar: lunarLabel(iso) }) });
    }
    for (const b of birthdaysOn(data.birthdays, iso)) {
      items.push({ tone: 'text-pink-300', text: '🎂 ' + t(isToday ? "Today is {name}'s birthday (turns {age})" : "Tomorrow is {name}'s birthday (turns {age})", { name: b.name, age: b.age }) });
    }
    for (const p of myPlans(data.plans, iso, currentUser).filter((x) => !x.done)) {
      items.push({ tone: 'text-sky-300', text: t(isToday ? 'Today: {name}' : 'Tomorrow: {name}', { name: (p.time ? p.time + ' ' : '') + p.title }) });
    }
  }
  if (items.length === 0) return null;

  const close = () => { sessionStorage.setItem(key, '1'); setShow(false); };
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={close}>
      <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-semibold text-base flex items-center gap-2"><CalendarDays className="w-5 h-5 text-amber-400" /> {t('Reminders')}</h2>
        <ul className="space-y-1.5">
          {items.map((it, i) => (
            <li key={i} className={'text-sm ' + it.tone}>
              {it.go ? <button type="button" onClick={() => { close(); onGo(it.go); }} className="text-left underline decoration-dotted underline-offset-4">• {it.text}</button> : <>• {it.text}</>}
            </li>
          ))}
        </ul>
        <div className="flex gap-2 pt-1">
          <button onClick={() => { close(); onGo('calendar'); }} className="flex-1 bg-emerald-500 text-slate-950 font-semibold py-2 rounded-lg text-sm">{t('Open calendar')}</button>
          <button onClick={close} className="px-4 py-2 rounded-lg text-sm bg-slate-800">{t('OK')}</button>
        </div>
      </div>
    </div>
  );
}

// ---------- privacy on this phone: hide amounts / auto sign-out ----------
export function PrivacyButtons() {
  const hidden = useHidden();
  const lockMin = useLockMinutes();
  // Each tap moves to the next choice: off → 5 → 15 → 30 → off.
  const next = LOCK_CHOICES[(LOCK_CHOICES.indexOf(lockMin) + 1) % LOCK_CHOICES.length];
  const cls = 'flex items-center gap-1 text-xs bg-slate-800 border border-slate-700 px-2.5 py-1.5 rounded-lg';
  return (
    <>
      <button type="button" onClick={() => setHidden(!hidden)} className={cls} title={t('Hide or show money figures on this phone')}>
        {hidden ? <EyeOff className="w-3.5 h-3.5 text-amber-400" /> : <Eye className="w-3.5 h-3.5 text-emerald-400" />}
        {hidden ? t('Show amounts') : t('Hide amounts')}
      </button>
      <button type="button" onClick={() => setLockMinutes(next)} className={cls}
        title={t('Sign out automatically when this phone is left unused. Tap to change.')}>
        <Lock className={'w-3.5 h-3.5 ' + (lockMin ? 'text-emerald-400' : 'text-slate-500')} />
        {lockMin ? t('Auto sign-out: {n} min', { n: lockMin }) : t('Auto sign-out: off')}
      </button>
    </>
  );
}

// ---------- language switch: shows the OTHER language to switch to ----------
export function LangSwitch() {
  const lang = getLang();
  return (
    <button type="button" onClick={() => setLang(lang === 'km' ? 'en' : 'km')} title={t('Language')}
      className="flex items-center gap-1 text-xs bg-slate-800 border border-slate-700 px-2.5 py-1.5 rounded-lg">
      <Languages className="w-3.5 h-3.5 text-emerald-400" /> {lang === 'km' ? 'EN' : 'ខ្មែរ'}
    </button>
  );
}

// ---------- "Install app" button ----------
// Android Chrome announces the app can be installed ('beforeinstallprompt');
// we keep that and show a button. iPhones have no such event, so there the
// button shows the Share → Add to Home Screen hint instead.
export let installPrompt = null;

export const installListeners = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    installListeners.forEach((fn) => fn(true));
  });
}

export function InstallButton() {
  const [available, setAvailable] = useState(!!installPrompt);
  const [hint, setHint] = useState(false);
  useEffect(() => { installListeners.add(setAvailable); return () => installListeners.delete(setAvailable); }, []);
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (installed || (!available && !isIOS)) return null;
  const click = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt = null;
      setAvailable(false);
    } else setHint((h) => !h);
  };
  return (
    <div className="relative">
      <button type="button" onClick={click} className="flex items-center gap-1 text-xs bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 px-2.5 py-1.5 rounded-lg">
        <Smartphone className="w-3.5 h-3.5" /> {t('Install app')}
      </button>
      {hint && (
        <div className="absolute right-0 mt-1 w-56 z-40 text-[11px] bg-slate-800 border border-slate-700 rounded-lg p-2 text-slate-200">
          {t('To install: tap Share, then "Add to Home Screen".')}
        </div>
      )}
    </div>
  );
}

// ---------- small shared pieces ----------
export function Centered({ children }) {
  return <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">{children}</div>;
}

export function Logo() {
  return (
    <div className="text-center space-y-1">
      <div className="h-12 w-12 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 font-bold text-lg">1354</div>
      <h1 className="text-xl font-bold">{t('Family Treasury & Fleet')}</h1>
      <div className="flex justify-center pt-1"><LangSwitch /></div>
    </div>
  );
}

export function Card({ label, value, sub, tone = 'text-white' }) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
      <p className="text-xs text-slate-400">{label}</p>
      <p className={'text-xl font-bold mt-1 ' + tone}>{value}</p>
      <p className="text-xs text-slate-400 mt-1">{sub}</p>
    </div>
  );
}

export function Panel({ children }) {
  return <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4">{children}</div>;
}

export function Notice({ text, onClose }) {
  return (
    <div className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 flex justify-between gap-2">
      <span>{text}</span>
      {onClose && <button onClick={onClose} className="text-amber-300">✕</button>}
    </div>
  );
}
