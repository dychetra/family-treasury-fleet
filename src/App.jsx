// =====================================================================
// App.jsx — the screens: sign-in, joining the household, and the tabs.
// Live data and saving: lib/sync.js (Firestore). Who may do what is
// enforced on the server by firestore.rules — the app only mirrors it.
// Dates, money and old-data upgrade: lib/data.js. Receipt reading: lib/ocr.js.
// =====================================================================
import React, { useState, useEffect, useMemo } from 'react';
import {
  Wallet, Car, Shield, TrendingUp, Home, Plane, Camera, Plus, CheckCircle2, AlertTriangle,
  Trash2, FileText, LogOut, Users, KeyRound, UserPlus, ArrowUpCircle, ArrowDownCircle,
  ArrowRightLeft, ScanLine, Settings, Download, Upload, Building2, CloudOff, Mail, Languages, Smartphone, PiggyBank, CalendarDays, Cake, IdCard, Eye, EyeOff, Lock, Repeat, FileSpreadsheet, Pencil, BarChart3, Search, Landmark, Scale, History, LockKeyhole, Unlock, ListChecks, HandCoins
} from 'lucide-react';
import {
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signOut as fbSignOut
} from 'firebase/auth';
import { auth } from './lib/firebase.js';
import { useAuthUser, useMembership, useHousehold, actions, onSyncError } from './lib/sync.js';
import {
  ROLE_TABS, tabsFor, todayLocal, thisMonth, fmtDate, fmtMonth, daysUntil, entryUSD, importState,
  STORAGE_KEY
} from './lib/data.js';
import { readText, readReceipt, parseDocument } from './lib/ocr.js';
import { t, useLang, setLang, getLang } from './lib/i18n.js';
import { HOLIDAYS, holidayOn, holidaysPublished, isSila, lunarFull, lunarLabel, eventsBetween, addDays, birthdaysOn, nextBirthday } from './lib/calendar.js';
import RecordList from './components/RecordList.jsx';
import { useHidden, isHidden, setHidden, MASK, useLockMinutes, setLockMinutes, LOCK_CHOICES, useIdleSignOut } from './lib/privacy.js';
import { downloadMonthWorkbook } from './lib/excel.js';
import { ACCOUNT_MOVE_CAT, accountBalance, needsAccount, monthEnd, matches } from './lib/accounts.js';
import { computeNetWorth } from './lib/networth.js';
import { FLOAT_RETURN_CAT, isFloatGiven, isFloatReturn, floatTotals, floatByMonth } from './lib/floats.js';

// Categories offered in the entry form.
const INCOME_CATS = ['Salary', 'Side Income / Bonus', 'Reimbursement', 'Rental Income', 'Interest / Dividends', 'Other Income'];
const EXPENSE_CATS = ['Groceries & Dining', 'Fuel & EV Charging', 'Car Maintenance', 'Kids & Schooling', 'Bills & Utilities', 'Property & Home', 'Health', 'Insurance', 'Tax', 'Other'];
const DRIVER_EXPENSE_CATS = ['Fuel & EV Charging', 'Car Maintenance', 'Parking & Tolls', 'Other'];
const TRANSFER_CAT = 'Float / Advance';
// Common ways to pay in Cambodia, for "Paid with" (banks are shown by name).
const PAY_METHODS = ['Cash', 'ABA', 'ACLEDA', 'Wing', 'Card'];
// Tab names (English keys; t() shows them in the chosen language).
const TAB_LABELS = {
  spending: 'Income & Spending', history: 'History & Search', calendar: 'Calendar & Day Plan', fleet: 'Fleet & Road Tax', insurance: 'Insurance', investments: 'Investments',
  networth: 'Net Worth', property: 'Property & Trips', vault: 'Documents', users: 'Users & Roles', settings: 'Settings & Backup'
};

const input = 'w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm';
const signOut = () => fbSignOut(auth);

export default function App() {
  // Step 1: who is signed in? Step 2: are they in the household?
  const { ready, user } = useAuthUser();
  const membership = useMembership(user);
  useLang(); // re-draw everything when the language changes

  if (!ready) return <Centered><p className="text-slate-400 text-sm">{t('Loading…')}</p></Centered>;
  if (!user) return <AuthScreen />;
  if (membership.status === 'loading') return <Centered><p className="text-slate-400 text-sm">{t('Checking your access…')}</p></Centered>;
  if (membership.status === 'error') return <Centered><Panel><Notice text={membership.message} /><SignOutLink /></Panel></Centered>;
  if (membership.status === 'can-create') return <CreateHousehold user={user} />;
  if (membership.status === 'outsider') return <JoinScreen user={user} request={membership.request} recheck={membership.recheck} />;
  return <SignedIn member={membership.member} />;
}

// Loads the household's live data for this member, then shows the app.
function SignedIn({ member }) {
  const { data, loaded, offline } = useHousehold(member);
  const [notice, setNotice] = useState('');
  useEffect(() => onSyncError(setNotice), []);

  const [tab, setTab] = useState('spending');
  const [displayCurrency, setDisplayCurrency] = useState('USD');
  const [month, setMonth] = useState(thisMonth());
  // Privacy on this phone: hide amounts, and sign out after X idle minutes.
  const hidden = useHidden();
  const lockMin = useLockMinutes();
  const signedInAt = Date.parse(auth.currentUser?.metadata?.lastSignInTime || '') || 0;
  useIdleSignOut(lockMin, signedInAt, signOut);

  const isDriver = member.role === 'Driver';
  const isAdmin = member.role === 'Admin';
  const canManage = !isDriver; // Admin or Co-Admin

  // If the current tab isn't allowed for this role, fall back to the first allowed one.
  useEffect(() => {
    if (!tabsFor(member).includes(tab)) setTab(tabsFor(member)[0]);
  }, [member, tab]);

  const formatMoney = (usd) => {
    // Hidden: keep the currency sign so the screen still makes sense.
    if (hidden) return displayCurrency === 'KHR' ? MASK + ' ៛' : '$' + MASK;
    const v = Number(usd) || 0;
    if (displayCurrency === 'KHR') return Math.round(v * data.fxRate).toLocaleString() + ' ៛';
    const s = '$' + Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return v < 0 ? '-' + s : s;
  };

  if (!loaded) return <Centered><p className="text-slate-400 text-sm">{t('Loading household…')}</p></Centered>;
  return (
    <Main
      {...{ data, currentUser: member, isDriver, isAdmin, canManage, tab, setTab, displayCurrency,
        setDisplayCurrency, month, setMonth, formatMoney, notice, setNotice, offline }}
    />
  );
}

// =====================================================================
// Sign in with Google (easiest on Android) or with email + password.
// =====================================================================
function AuthScreen() {
  const [mode, setMode] = useState('signin'); // 'signin' | 'create'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  // Firebase error codes -> plain English. Anything not listed falls back to a
  // general message (with the code, so the Admin can look it up).
  const friendly = (e) =>
    ({
      'auth/invalid-credential': t('Wrong email or password.'),
      'auth/wrong-password': t('Wrong email or password.'),
      'auth/user-not-found': t('No account with that email — tap "New here? Create an account".'),
      'auth/email-already-in-use': t('That email already has an account — sign in instead.'),
      'auth/weak-password': t('Password must be at least 6 characters.'),
      'auth/invalid-email': t('That email address is not valid.'),
      'auth/missing-password': t('Type your password.'),
      'auth/too-many-requests': t('Too many attempts. Wait a few minutes and try again.'),
      'auth/network-request-failed': t('No internet connection. Check your signal and try again.'),
      'auth/user-disabled': t('This account has been switched off. Ask the family Admin.'),
      'auth/operation-not-allowed': t('This sign-in method is not switched on yet. Try "Continue with Google", or ask the Admin to turn it on.'),
      'auth/configuration-not-found': t('Sign-in is not set up yet. The Admin needs to turn it on in Firebase.'),
      'auth/unauthorized-domain': t('This web address is not yet allowed to sign in. The Admin needs to add it in Firebase.'),
      'auth/popup-closed-by-user': t('The Google window was closed before signing in. Try again.'),
      'auth/cancelled-popup-request': t('Sign-in was interrupted. Try again.'),
      'auth/account-exists-with-different-credential': t('This email already signs in another way — try the other button.')
    })[e.code] || t('Sign-in did not work{code}. Please try again.', { code: e.code ? ' (' + e.code.replace('auth/', '') + ')' : '' });

  const google = async () => {
    setMsg('');
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (e) {
      // Some phones (installed home-screen apps) block pop-ups: use a full-page redirect instead.
      if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(auth, new GoogleAuthProvider());
      } else if (e.code !== 'auth/popup-closed-by-user') setMsg(friendly(e));
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      if (mode === 'create') {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await sendEmailVerification(cred.user).catch(() => {});
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (ex) {
      setMsg(friendly(ex));
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!email.trim()) return setMsg(t('Type your email first, then tap "Forgot password".'));
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setMsg(t('Password reset email sent to {email}.', { email: email.trim() }));
    } catch (ex) {
      setMsg(friendly(ex));
    }
  };

  return (
    <Centered>
      <Panel>
        <Logo />
        <button onClick={google} className="w-full bg-white text-slate-900 font-semibold py-3 rounded-xl text-sm">
          {t('Continue with Google')}
        </button>
        <div className="flex items-center gap-2 text-[11px] text-slate-500"><span className="flex-1 border-t border-slate-800" />{t('or')}<span className="flex-1 border-t border-slate-800" /></div>
        <form onSubmit={submit} className="space-y-3">
          <input className={input} type="email" autoComplete="email" placeholder={t('Email')} value={email} onChange={(e) => setEmail(e.target.value)} />
          <input className={input} type="password" autoComplete={mode === 'create' ? 'new-password' : 'current-password'} placeholder={t('Password')} value={password} onChange={(e) => setPassword(e.target.value)} />
          <button disabled={busy} className="w-full bg-emerald-500 text-slate-950 font-semibold py-3 rounded-xl text-sm">
            {mode === 'create' ? t('Create account') : t('Sign in with email')}
          </button>
        </form>
        {msg && <Notice text={msg} />}
        <div className="flex justify-between text-[11px]">
          <button onClick={() => setMode(mode === 'create' ? 'signin' : 'create')} className="text-emerald-400 underline">
            {mode === 'create' ? t('I already have an account') : t('New here? Create an account')}
          </button>
          {mode === 'signin' && <button onClick={reset} className="text-slate-400 underline">{t('Forgot password')}</button>}
        </div>
        <p className="text-[11px] text-center text-slate-500">{t('After signing in for the first time, the family Admin must approve you.')}</p>
      </Panel>
    </Centered>
  );
}

// =====================================================================
// First run, owner only: create the household and become its Admin.
// (The server only allows the owner's verified email to do this.)
// =====================================================================
function CreateHousehold({ user }) {
  const [name, setName] = useState(user.displayName || '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setErr(t('Enter your name.'));
    setBusy(true);
    try {
      // Refresh the sign-in token so a just-confirmed email counts.
      await user.reload();
      await user.getIdToken(true);
      await actions.createHousehold(user, name.trim());
    } catch (ex) {
      setErr(
        ex.code !== 'permission-denied' ? ex.message
          : !auth.currentUser?.emailVerified ? t('Confirm your email first (we sent a link to {email}), then tap Create again.', { email: user.email })
          : t('Only the owner account can create the household.')
      );
      setBusy(false);
    }
  };
  return (
    <Centered>
      <Panel>
        <Logo />
        <p className="text-sm text-center text-slate-300">{t('Welcome. Set up the family household — you will be its Admin.')}</p>
        <form onSubmit={go} className="space-y-3">
          <input className={input} placeholder={t('Your name as the family sees it')} value={name} onChange={(e) => setName(e.target.value)} />
          <button disabled={busy} className="w-full bg-emerald-500 text-slate-950 font-semibold py-3 rounded-xl text-sm">{t('Create household')}</button>
        </form>
        {err && <Notice text={err} />}
        <SignOutLink email={user.email} />
      </Panel>
    </Centered>
  );
}

// =====================================================================
// Everyone else: ask to join, then wait for the Admin to approve.
// =====================================================================
function JoinScreen({ user, request, recheck }) {
  const [name, setName] = useState(user.displayName || '');
  const [err, setErr] = useState('');
  const send = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setErr(t('Enter your name.'));
    try {
      await actions.requestJoin(user, name.trim());
    } catch (ex) {
      setErr(ex.message);
    }
  };
  return (
    <Centered>
      <Panel>
        <Logo />
        {request ? (
          <>
            <p className="text-sm text-center text-slate-300">
              {t('Request sent as {name}. Ask the family Admin to approve you in Users & Roles. This page opens the app by itself once you are approved.', { name: request.name })}
            </p>
            <button onClick={() => actions.cancelJoin(user)} className="w-full text-xs text-slate-400 underline">{t('Cancel request')}</button>
          </>
        ) : (
          <form onSubmit={send} className="space-y-3">
            <p className="text-sm text-center text-slate-300">{t('You are signed in but not yet part of the household.')}</p>
            <input className={input} placeholder={t('Your name as the family knows you')} value={name} onChange={(e) => setName(e.target.value)} />
            <button className="w-full bg-emerald-500 text-slate-950 font-semibold py-3 rounded-xl text-sm">{t('Ask to join')}</button>
          </form>
        )}
        {err && <Notice text={err} />}
        {!user.emailVerified && user.email && (
          <div className="space-y-1">
            <p className="text-[11px] text-amber-300 flex items-center gap-1"><Mail className="w-3.5 h-3.5" /> {t('Please confirm your email — we sent a link to {email}.', { email: user.email })}</p>
            <button onClick={recheck} className="text-[11px] text-emerald-400 underline">{t('I have confirmed my email')}</button>
          </div>
        )}
        <SignOutLink email={user.email} />
      </Panel>
    </Centered>
  );
}

function SignOutLink({ email }) {
  return (
    <p className="text-[11px] text-center text-slate-500">
      {email ? t('Signed in as {email}', { email }) + ' · ' : ''}
      <button onClick={signOut} className="underline">{t('Sign out')}</button>
    </p>
  );
}

// =====================================================================
// The main app once signed in.
// =====================================================================
function Main(props) {
  const { data, currentUser, isDriver, isAdmin, canManage, tab, setTab, displayCurrency,
    setDisplayCurrency, month, setMonth, formatMoney, notice, setNotice, offline } = props;

  // ---------- which entries this person can see ----------
  // Drivers see only their own entries (matched by user id, not by name).
  const visible = useMemo(
    () => (isDriver ? data.transactions.filter((t) => t.memberId === currentUser.id) : data.transactions),
    [data.transactions, isDriver, currentUser.id]
  );
  // The entry being corrected (opened from the ledger or from search).
  const [editTx, setEditTx] = useState(null);
  // Managers may edit any entry; anyone may edit what they typed in their
  // own name within 24 hours (the server checks the same thing).
  // A closed month cannot be changed by anyone until the Admin reopens it.
  const isLocked = (iso) => !!(data.lockedMonths || {})[(iso || '').slice(0, 7)];
  const canEditTx = (x) => !isLocked(x.date) && (canManage
    || (x.enteredById === currentUser.id && x.memberId === currentUser.id && typeof x.createdAt === 'number' && Date.now() - x.createdAt < 86400000));
  const startEdit = (x) => { setMonth((x.date || '').slice(0, 7) || month); setEditTx(x); setTab('spending'); };

  const usd = (t) => entryUSD(t, data.fxRate);
  const inMonth = (t) => (t.date || '').slice(0, 7) === month;
  const upToMonthEnd = (t) => (t.date || '').slice(0, 7) <= month;
  const sum = (list) => list.reduce((s, t) => s + usd(t), 0);

  // ---------- the month's numbers ----------
  // Household view: transfers (floats to a driver) are money moving inside
  // the family, so they are NOT income and NOT spending. What the driver
  // spends from the float is counted once, as an expense.
  // Driver view: floats received are the driver's money in.
  const figures = useMemo(() => {
    const m = visible.filter(inMonth);
    const toDate = visible.filter(upToMonthEnd);
    const isIn = (t) => t.type === 'income' || (isDriver && isFloatGiven(t));
    const isOut = (t) => t.type === 'expense';
    const monthIn = sum(m.filter(isIn));
    const monthOut = sum(m.filter(isOut));
    const opening = isDriver ? 0 : data.openingBalanceUSD;
    // a driver's float left also goes down by cash they handed back
    const balance = opening + sum(toDate.filter(isIn)) - sum(toDate.filter(isOut)) - (isDriver ? sum(toDate.filter(isFloatReturn)) : 0);

    // Household only: how much float drivers still hold (given − spent by them).
    let floatHeld = 0;
    if (!isDriver) {
      const driverIds = new Set(data.users.filter((u) => u.role === 'Driver').map((u) => u.id));
      floatHeld =
        sum(toDate.filter((t) => isFloatGiven(t) && driverIds.has(t.memberId))) -
        sum(toDate.filter((t) => t.type === 'expense' && driverIds.has(t.memberId))) -
        sum(toDate.filter((t) => isFloatReturn(t) && driverIds.has(t.memberId)));
    }
    return { monthIn, monthOut, net: monthIn - monthOut, balance, floatHeld, count: m.filter(isOut).length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, month, isDriver, data.openingBalanceUSD, data.fxRate, data.users]);

  // ---------- road tax reminder (from each vehicle's own due date) ----------
  const myVehicles = isDriver ? data.vehicles.filter((v) => v.plate === currentUser.vehiclePlate) : data.vehicles;
  const taxDueSoon = myVehicles.filter((v) => !v.taxPaid && daysUntil(v.taxDue) !== null && daysUntil(v.taxDue) <= 30);

  const totalPortfolio = data.investments.reduce((s, i) => s + (Number(i.principalUSD) || 0), 0);
  const annualInsurance = data.insurances.reduce((s, p) => s + (Number(p.premiumUSD) || 0), 0);
  const myCar = data.vehicles.find((v) => v.plate === currentUser.vehiclePlate);

  const nav = [
    { id: 'spending', label: 'Income & Spending', icon: Wallet },
    { id: 'history', label: 'History & Search', icon: BarChart3 },
    { id: 'calendar', label: 'Calendar & Day Plan', icon: CalendarDays },
    { id: 'fleet', label: 'Fleet & Road Tax', icon: Car },
    { id: 'insurance', label: 'Insurance', icon: Shield },
    { id: 'investments', label: 'Investments', icon: TrendingUp },
    { id: 'networth', label: 'Net Worth', icon: Scale },
    { id: 'property', label: 'Property & Trips', icon: Home },
    { id: 'vault', label: 'Documents', icon: Camera },
    { id: 'users', label: 'Users & Roles', icon: Users },
    { id: 'settings', label: 'Settings & Backup', icon: Settings }
  ].filter((n) => tabsFor(currentUser).includes(n.id));

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-16">
      <OpenAlert data={data} currentUser={currentUser} onGo={setTab} />
      {/* ---------- header ---------- */}
      <header className="sticky top-0 z-30 bg-slate-900/90 backdrop-blur border-b border-slate-800">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 font-bold">1354</div>
            <div>
              <h1 className="font-bold text-base sm:text-lg">{t('Family Treasury & Fleet')}</h1>
              <p className="text-xs text-slate-400">{currentUser.name} · {t(currentUser.role)}{currentUser.vehiclePlate ? ' · ' + currentUser.vehiclePlate : ''}</p>
              <TodayBadge onOpen={() => setTab('calendar')} birthdays={data.birthdays} />
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs" title={t('Month shown')} />
            <div className="flex items-center bg-slate-800 rounded-lg p-1 border border-slate-700 text-xs">
              {['USD', 'KHR'].map((c) => (
                <button key={c} onClick={() => setDisplayCurrency(c)}
                  className={'px-2.5 py-1 rounded-md font-medium ' + (displayCurrency === c ? 'bg-emerald-500 text-slate-950' : 'text-slate-300')}>
                  {c}
                </button>
              ))}
            </div>
            <PrivacyButtons />
            <InstallButton />
            <LangSwitch />
            <button onClick={signOut} className="flex items-center gap-1.5 text-xs bg-slate-800 border border-slate-700 px-3 py-1.5 rounded-lg">
              <LogOut className="w-3.5 h-3.5 text-rose-400" /> {t('Sign out')}
            </button>
          </div>
        </div>
        {taxDueSoon.length > 0 && (
          <div className="bg-amber-500/15 border-t border-amber-500/30 px-4 py-2 text-xs text-amber-200">
            <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                {t('Road tax not yet marked paid:')}{' '}
                {taxDueSoon.map((v) => {
                  const d = daysUntil(v.taxDue);
                  return <strong key={v.id} className="mr-2">{d < 0
                    ? t('{plate} (due {date}, {days} days overdue)', { plate: v.plate, date: fmtDate(v.taxDue), days: -d })
                    : t('{plate} (due {date})', { plate: v.plate, date: fmtDate(v.taxDue) })}</strong>;
                })}
              </span>
              <button onClick={() => setTab('fleet')} className="underline font-semibold text-amber-300">{t('Open Fleet')}</button>
            </div>
          </div>
        )}
      </header>

      {offline && (
        <div className="bg-slate-800 border-b border-slate-700 px-4 py-1.5 text-xs text-slate-300 flex items-center justify-center gap-2">
          <CloudOff className="w-3.5 h-3.5" /> {t('Offline — you can keep working; changes upload when the signal returns.')}
        </div>
      )}
      {notice && (
        <div className="max-w-6xl mx-auto px-4 pt-4">
          <Notice text={notice} onClose={() => setNotice('')} />
        </div>
      )}

      {/* ---------- summary cards for the chosen month ---------- */}
      <section className="max-w-6xl mx-auto px-4 pt-5 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card label={t(isDriver ? 'Money in — {month}' : 'Income — {month}', { month: fmtMonth(month) })} value={formatMoney(figures.monthIn)} tone="text-emerald-400"
          sub={isDriver ? t('Floats received + other income') : data.monthlyIncomeUSD ? t('Expected {amount}/mo', { amount: formatMoney(data.monthlyIncomeUSD) }) : t('Set expected income in Settings')} />
        <Card label={t('Spending — {month}', { month: fmtMonth(month) })} value={formatMoney(figures.monthOut)} tone="text-rose-400" sub={t('{n} expense entries', { n: figures.count })} />
        <Card label={isDriver ? t('Float left (to month end)') : t('Cash balance (to month end)')} value={formatMoney(figures.balance)}
          tone={figures.balance >= 0 ? 'text-sky-400' : 'text-amber-400'}
          sub={isDriver ? t('Received minus spent and returned') : t('Opening + income − spending') + (figures.floatHeld ? t(' · drivers hold {amount}', { amount: formatMoney(figures.floatHeld) }) : '')} />
        {isAdmin ? (
          <Card label={t('Investments')} value={formatMoney(totalPortfolio)} sub={t('{n} holdings', { n: data.investments.length })} />
        ) : isDriver ? (
          <Card label={t('Assigned vehicle')} value={currentUser.vehiclePlate || '—'} sub={myCar ? myCar.model : t('Not in Fleet list')} />
        ) : (
          <Card label={t('Annual insurance')} value={formatMoney(annualInsurance)} sub={t('{amount}/mo to set aside', { amount: formatMoney(annualInsurance / 12) })} />
        )}
      </section>

      {isAdmin && <SetupChecklist data={data} setTab={setTab} />}

      {/* ---------- tabs ---------- */}
      <nav className="max-w-6xl mx-auto px-4 mt-5 flex gap-2 overflow-x-auto pb-2">
        {nav.map(({ id, label, icon: Icon }) => (
          <button key={id} onClick={() => setTab(id)}
            className={'flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium whitespace-nowrap border ' + (tab === id ? 'bg-emerald-500 text-slate-950 border-emerald-400' : 'bg-slate-900 text-slate-300 border-slate-800')}>
            <Icon className="w-4 h-4" /> {t(label)}
          </button>
        ))}
      </nav>

      <main className="max-w-6xl mx-auto px-4 mt-4">
        {tab === 'spending' && <SpendingTab {...props} visible={visible} inMonth={inMonth} editTx={editTx} setEditTx={setEditTx} canEditTx={canEditTx} isLocked={isLocked} />}
        {tab === 'spending' && canManage && <BudgetPanel {...props} visible={visible} inMonth={inMonth} />}
        {tab === 'spending' && canManage && <AccountsPanel data={data} month={month} currentUser={currentUser} isLocked={isLocked} />}
        {tab === 'spending' && canManage && <MonthClosePanel data={data} month={month} currentUser={currentUser} isAdmin={isAdmin} />}
        {tab === 'spending' && canManage && <RecurringPanel data={data} currentUser={currentUser} />}
        {tab === 'history' && <HistoryTab data={data} isDriver={isDriver} visible={visible} month={month} formatMoney={formatMoney} canEditTx={canEditTx} startEdit={startEdit} />}
        {tab === 'history' && <FloatStatement data={data} currentUser={currentUser} isDriver={isDriver} month={month} formatMoney={formatMoney} isLocked={isLocked} />}
        {tab === 'history' && canManage && <ChangeHistory data={data} />}
        {tab === 'networth' && isAdmin && <NetWorthTab data={data} month={month} formatMoney={formatMoney} />}

        {tab === 'fleet' && (
          <RecordList
            title="Fleet & Road Tax" icon={Car} formatMoney={formatMoney} canEdit={canManage}
            rows={myVehicles}
            onSave={(r) => actions.saveRecord('vehicles', r)} onDelete={(r) => actions.deleteRecord('vehicles', r.id)}
            fields={[
              { key: 'plate', label: 'Plate', required: true },
              { key: 'model', label: 'Model' },
              { key: 'driver', label: 'Main driver' },
              { key: 'fuelType', label: 'Fuel', type: 'select', options: ['Diesel', 'Gasoline', 'Electric (EV)', 'Hybrid'] },
              { key: 'currentKm', label: 'Odometer km', type: 'number' },
              { key: 'nextServiceKm', label: 'Next service km', type: 'number' },
              { key: 'monthlyBudgetUSD', label: 'Running budget /mo', type: 'usd' },
              { key: 'taxYear', label: 'Road tax year' },
              { key: 'taxDue', label: 'Road tax due', type: 'date' },
              { key: 'taxReceiptNo', label: 'Tax receipt no.' },
              { key: 'valueUSD', label: 'Estimated value', type: 'usd', private: true },
              { key: 'inspectionDue', label: 'Inspection due', type: 'date' },
              { key: 'notes', label: 'Notes', wide: true }
            ]}
            extra={(v) => <VehicleStatus v={v} canManage={canManage} />}
            emptyText={isDriver ? t('Your vehicle has not been added yet — ask the Admin.') : t('No vehicles yet. Tap Add.')}
          />
        )}

        {tab === 'insurance' && (
          <RecordList
            title="Insurance Policies" icon={Shield} formatMoney={formatMoney} canEdit={canManage}
            rows={data.insurances} onSave={(r) => actions.saveRecord('insurances', r)} onDelete={(r) => actions.deleteRecord('insurances', r.id)}
            summary={<p className="text-xs text-slate-400">{t('Total {amount}/yr · {monthly}/mo to set aside · {n} renewing within 60 days', {
              amount: formatMoney(annualInsurance), monthly: formatMoney(annualInsurance / 12),
              n: data.insurances.filter((p) => { const d = daysUntil(p.renewal); return d !== null && d <= 60; }).length })}</p>}
            fields={[
              { key: 'asset', label: 'What is insured', required: true },
              { key: 'type', label: 'Type', type: 'select', options: ['Motor Comprehensive', 'Motor Third-Party', 'Health & Life', 'Property Fire & Home', 'Travel', 'Other'] },
              { key: 'provider', label: 'Insurer' },
              { key: 'policyNo', label: 'Policy no.' },
              { key: 'premiumUSD', label: 'Premium /yr', type: 'usd' },
              { key: 'renewal', label: 'Renewal date', type: 'date' },
              { key: 'status', label: 'Status', type: 'select', options: ['Active', 'Lapsed', 'Cancelled'] }
            ]}
          />
        )}

        {tab === 'investments' && isAdmin && (
          <RecordList
            title="Investments & Reserves" icon={TrendingUp} formatMoney={formatMoney} canEdit
            rows={[...data.investments].sort((a, b) => String(a.maturity || '9999').localeCompare(String(b.maturity || '9999')))}
            onSave={(r) => actions.saveRecord('investments', r)} onDelete={(r) => actions.deleteRecord('investments', r.id)}
            summary={<InvestmentSummary list={data.investments} formatMoney={formatMoney} />}
            fields={[
              { key: 'name', label: 'Name', required: true },
              { key: 'category', label: 'Type', type: 'select', options: ['Fixed Deposit', 'Bond', 'Savings', 'CSX Equity', 'Other'] },
              { key: 'institution', label: 'Bank / issuer' },
              { key: 'principalUSD', label: 'Principal (USD)', type: 'usd' },
              { key: 'ratePct', label: 'Rate % p.a.', type: 'number' },
              { key: 'start', label: 'Start date', type: 'date' },
              { key: 'maturity', label: 'Maturity date', type: 'date' },
              { key: 'notes', label: 'Notes', wide: true }
            ]}
          />
        )}

        {tab === 'property' && (
          <div className="grid lg:grid-cols-2 gap-5">
            <RecordList
              title="Property" icon={Building2} formatMoney={formatMoney} canEdit={canManage}
              rows={data.properties} onSave={(r) => actions.saveRecord('properties', r)} onDelete={(r) => actions.deleteRecord('properties', r.id)}
              fields={[
                { key: 'name', label: 'Property', required: true },
                { key: 'type', label: 'Type', type: 'select', options: ['House & Land', 'Apartment / Condo', 'Land', 'Shophouse', 'Other'] },
                { key: 'valueUSD', label: 'Estimated value', type: 'usd' },
                { key: 'monthlyUpkeepUSD', label: 'Upkeep /mo', type: 'usd' },
                { key: 'annualTaxUSD', label: 'Property tax /yr', type: 'usd' },
                { key: 'taxStatus', label: 'Tax status' },
                { key: 'notes', label: 'Notes', wide: true }
              ]}
            />
            <RecordList
              title="Trip Plan" icon={Plane} formatMoney={formatMoney} canEdit={canManage}
              rows={data.trips} onSave={(r) => actions.saveRecord('trips', r)} onDelete={(r) => actions.deleteRecord('trips', r.id)}
              fields={[
                { key: 'destination', label: 'Destination', required: true },
                { key: 'dates', label: 'When' },
                { key: 'scope', label: 'Scope', type: 'select', options: ['Local', 'Overseas'] },
                { key: 'budgetUSD', label: 'Budget', type: 'usd' },
                { key: 'status', label: 'Status', type: 'select', options: ['Idea', 'Saving', 'Planned', 'Booked', 'Done'] }
              ]}
            />
          </div>
        )}

        {tab === 'calendar' && <CalendarTab month={month} data={data} currentUser={currentUser} canManage={canManage} />}
        {tab === 'vault' && <VaultTab {...props} />}
        {tab === 'users' && isAdmin && <UsersTab {...props} />}
        {tab === 'settings' && isAdmin && <SettingsTab {...props} />}
      </main>
    </div>
  );
}

// =====================================================================
// Income & Spending tab: log an entry, then see the chosen month's list.
// Three entry types: Income, Expense, and Transfer (a float given to a
// family member, which moves money but is not income or spending).
// =====================================================================
function SpendingTab({ data, currentUser, isDriver, canManage, month, formatMoney, visible, inMonth, editTx, setEditTx, canEditTx, isLocked }) {
  const types = isDriver ? ['expense', 'transfer'] : ['income', 'expense', 'transfer'];
  const [type, setType] = useState('expense');
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [date, setDate] = useState(todayLocal());
  const cats = type === 'income' ? INCOME_CATS : isDriver ? DRIVER_EXPENSE_CATS : EXPENSE_CATS;
  const [category, setCategory] = useState(cats[0]);
  const others = data.users.filter((u) => u.id !== currentUser.id);
  // Transfer target: 'm:<id>' = a float to a family member, 'a:<id>' = a move into one of our accounts.
  const [target, setTarget] = useState(others[0] ? 'm:' + others[0].id : '');
  // Which account the money came from / went into (Admin and Co-Admin only).
  const accounts = isDriver ? [] : data.accounts || [];
  // "Paid with": one of our accounts ('a:<id>'), a common way to pay
  // ('p:Cash', 'p:ABA'…) or another bank typed in ('other'). The last
  // choice is remembered on this phone.
  const [payWith, setPayWith] = useState(() => localStorage.getItem('family_1354_pay_with') || '');
  const [payOther, setPayOther] = useState(() => localStorage.getItem('family_1354_pay_other') || '');
  const accountNames = new Set(accounts.map((a) => a.name.trim().toLowerCase()));
  const methods = PAY_METHODS.filter((m) => !accountNames.has(m.toLowerCase()));
  const accountId = payWith.startsWith('a:') && accounts.some((a) => 'a:' + a.id === payWith) ? payWith.slice(2) : '';
  const paidWithName = () => accountId ? accounts.find((a) => a.id === accountId).name
    : payWith.startsWith('p:') ? payWith.slice(2) : payWith === 'other' ? payOther.trim() : '';
  const formRef = React.useRef(null);
  // The target actually used: what was picked, or else the first choice in the list
  // (accounts arrive a moment after the screen opens, so the first pick may be empty).
  const targetChoices = [...others.map((u) => 'm:' + u.id), ...accounts.map((a) => 'a:' + a.id)];
  const tgt = targetChoices.includes(target) ? target : targetChoices[0] || '';

  // Editing: copy the entry into the form, and scroll the form into view.
  useEffect(() => {
    if (!editTx) return;
    setType(editTx.type);
    setNote(editTx.note || '');
    setAmount(String(editTx.amount ?? ''));
    setCurrency(editTx.currency || 'USD');
    setDate(editTx.date || todayLocal());
    setCategory(editTx.category || '');
    setPayWith(editTx.accountId ? 'a:' + editTx.accountId : !editTx.paidWith ? '' : PAY_METHODS.includes(editTx.paidWith) ? 'p:' + editTx.paidWith : 'other');
    setPayOther(editTx.accountId || PAY_METHODS.includes(editTx.paidWith) ? '' : editTx.paidWith || '');
    if (editTx.type === 'transfer') setTarget(editTx.toAccountId ? 'a:' + editTx.toAccountId : 'm:' + editTx.memberId);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [editTx]);
  const resetForm = () => { setNote(''); setAmount(''); setOcr({ busy: false, msg: '' }); setEditTx(null); };
  const [ocr, setOcr] = useState({ busy: false, msg: '' });

  const switchType = (ty) => {
    setType(ty);
    setCategory(ty === 'income' ? INCOME_CATS[0] : ty === 'expense' ? (isDriver ? DRIVER_EXPENSE_CATS : EXPENSE_CATS)[0] : TRANSFER_CAT);
  };

  // Read a receipt photo. Only fills the amount when a "Total" line is found.
  const scan = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setOcr({ busy: true, msg: t('Reading receipt… (first scan downloads the reader, needs internet)') });
    try {
      // readReceipt cleans the photo first (straightens, resizes, removes shadow / fading).
      const r = await readReceipt(file);
      if (r.merchant !== 'Scanned receipt' || !note.trim()) setNote(r.merchant);
      if (r.amount != null) setAmount(String(r.amount));
      if (r.currency) setCurrency(r.currency);
      // A weak read (no total, or the reader itself unsure) gets photo tips.
      const tip = r.amount == null || r.confidence < 60 ? ' ' + t('For a clearer read: lay the receipt flat, in good light, no shadow, and fill the screen with it.') : '';
      setOcr({
        busy: false,
        msg: (r.amount != null
          ? (r.currency ? t('Found total {amount} {currency}. Check before saving.', { amount: r.amount, currency: r.currency })
            : t('Found total {amount} — currency not shown, please check. Check before saving.', { amount: r.amount }))
          : t('No "Total" line found — please type the amount.')) + tip
      });
    } catch {
      setOcr({ busy: false, msg: t('Could not read the photo — please type it in.') });
    }
  };

  const save = (e) => {
    e.preventDefault();
    const num = parseFloat(amount);
    if (!note.trim() || !(num > 0) || !date) return;
    // a closed month cannot gain or change entries (the server refuses too)
    if (isLocked(date) || (editTx && isLocked(editTx.date))) return setOcr({ busy: false, msg: t('{month} is closed — reopen it first (Admin).', { month: fmtMonth(date.slice(0, 7)) }) });
    // A transfer is either a float to a family member, or a move between our accounts.
    const toAccountId = type === 'transfer' && !isDriver && tgt.startsWith('a:') ? tgt.slice(2) : '';
    // Transfers belong to the person RECEIVING the float; an account move stays with whoever typed it.
    const member = type === 'transfer' && !isDriver && !toAccountId ? data.users.find((u) => 'm:' + u.id === tgt) : currentUser;
    if (!member) return;
    if (toAccountId && toAccountId === accountId) return; // moving money into the same account makes no sense
    const fields = {
      type, date, note: note.trim(), amount: num, currency,
      category: type === 'transfer' ? (toAccountId ? ACCOUNT_MOVE_CAT : TRANSFER_CAT) : category,
      accountId: isDriver ? (editTx?.accountId || '') : accountId, toAccountId, paidWith: paidWithName()
    };
    if (payWith) localStorage.setItem('family_1354_pay_with', payWith);
    if (payWith === 'other' && payOther.trim()) localStorage.setItem('family_1354_pay_other', payOther.trim());
    if (editTx) {
      // Correcting: keep who it belongs to and who first typed it (a driver
      // cannot change these); keep the entry's own exchange rate unless the
      // currency itself was changed.
      const keepOwner = isDriver || editTx.type !== 'transfer' || (!toAccountId && !editTx.toAccountId && member.id === editTx.memberId);
      actions.saveTx({
        ...editTx, ...fields,
        memberId: keepOwner ? editTx.memberId : member.id, member: keepOwner ? editTx.member : member.name,
        fxRate: currency === editTx.currency ? editTx.fxRate : data.fxRate,
        editedById: currentUser.id, editedBy: currentUser.name, editedAt: Date.now()
      }, currentUser, editTx);
    } else {
      // memberId = whose entry it is; enteredById = who typed it (the server checks both).
      actions.saveTx({
        ...fields, fxRate: data.fxRate, memberId: member.id, member: member.name,
        enteredById: currentUser.id, enteredBy: currentUser.name, createdAt: Date.now()
      }, currentUser);
    }
    resetForm();
  };

  const remove = (tx) => {
    if (window.confirm(t('Delete "{note}" ({date})? This cannot be undone.', { note: tx.note, date: fmtDate(tx.date) }))) {
      actions.deleteTx(tx, currentUser);
    }
  };

  // Chosen month only, newest first.
  const rows = visible.filter(inMonth).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  const label = { income: t('+ Income'), expense: t('− Expense'), transfer: isDriver ? t('Float received') : t('Transfer / Float') };
  const colour = { income: 'bg-emerald-500 text-slate-950', expense: 'bg-rose-500 text-white', transfer: 'bg-sky-500 text-slate-950' };

  return (
    <div className="grid lg:grid-cols-3 gap-5">
      <form ref={formRef} onSubmit={save} className={'bg-slate-900 border rounded-2xl p-4 space-y-3 h-fit ' + (editTx ? 'border-amber-400/60' : 'border-slate-800')}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-base flex items-center gap-2">
            {editTx ? <><Pencil className="w-4 h-4 text-amber-400" /> {t('Edit entry')}</> : <><Plus className="w-4 h-4 text-emerald-400" /> {t('Log entry')}</>}
          </h2>
          <label className="cursor-pointer inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30">
            <ScanLine className="w-3.5 h-3.5" /> {ocr.busy ? t('Reading…') : t('Scan receipt')}
            <input type="file" accept="image/*" onChange={scan} disabled={ocr.busy} className="hidden" />
          </label>
        </div>
        {ocr.msg && <p className="text-[11px] text-sky-300 bg-sky-500/10 border border-sky-500/20 rounded-lg px-2.5 py-1.5">{ocr.msg}</p>}

        <div className={'grid gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 ' + (types.length === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
          {types.map((ty) => (
            <button key={ty} type="button" onClick={() => switchType(ty)} disabled={!!editTx && isDriver}
              className={'py-2 rounded-lg text-xs font-semibold ' + (type === ty ? colour[ty] : 'text-slate-400')}>
              {label[ty]}
            </button>
          ))}
        </div>
        {type === 'transfer' && (
          <p className="text-[11px] text-slate-400">
            {isDriver ? t('Money the family gave you to spend (fuel, trips).') : t('Money handed to a family member. Not income or spending — their expenses are counted when they log them.')}
          </p>
        )}
        {type === 'transfer' && !isDriver && (
          <select className={input} value={tgt} onChange={(e) => setTarget(e.target.value)}>
            {others.length === 0 && accounts.length === 0 && <option value="">{t('Add another user first')}</option>}
            {others.map((u) => <option key={u.id} value={'m:' + u.id}>{t('To {name} ({role})', { name: u.name, role: t(u.role) })}</option>)}
            {accounts.map((a) => <option key={a.id} value={'a:' + a.id}>{t('Into account: {name}', { name: a.name })}</option>)}
          </select>
        )}
        <input className={input} placeholder={type === 'income' ? t('Source (e.g. November salary)') : t('Description (e.g. EV charge)')} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <input className={input} type="number" step="any" min="0" placeholder={t('Amount')} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <select className={input} value={currency} onChange={(e) => setCurrency(e.target.value)}>
            <option value="USD">USD ($)</option>
            <option value="KHR">KHR (៛)</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input className={input} type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
          {type !== 'transfer' ? (
            <select className={input} value={category} onChange={(e) => setCategory(e.target.value)}>
              {cats.map((c) => <option key={c} value={c}>{t(c)}</option>)}
            </select>
          ) : (
            <div className={input + ' text-slate-400'}>{t(TRANSFER_CAT)}</div>
          )}
        </div>
        <select className={input} value={payWith} onChange={(e) => setPayWith(e.target.value)} title={t('Paid with')}>
          <option value="">{t(type === 'income' ? 'Received in: not set' : 'Paid with: not set')}</option>
          {accounts.map((a) => <option key={a.id} value={'a:' + a.id}>{t(type === 'income' ? 'Into: {name}' : 'From: {name}', { name: a.name + ' (' + a.currency + ')' })}</option>)}
          {methods.map((m) => <option key={m} value={'p:' + m}>{t(type === 'income' ? 'Into: {name}' : 'Paid with: {name}', { name: t(m) })}</option>)}
          <option value="other">{t('Other bank…')}</option>
        </select>
        {payWith === 'other' && <input className={input} placeholder={t('Bank name')} value={payOther} onChange={(e) => setPayOther(e.target.value)} />}
        {isLocked(date) && <p className="text-[11px] text-amber-300">{t('{month} is closed — reopen it first (Admin).', { month: fmtMonth((date || '').slice(0, 7)) })}</p>}
        <div className="flex gap-2">
          <button className={'flex-1 font-semibold py-2.5 rounded-xl text-sm ' + colour[type]}>{editTx ? t('Save changes') : t('Save')}</button>
          {editTx && <button type="button" onClick={resetForm} className="px-4 py-2.5 rounded-xl text-sm bg-slate-800">{t('Cancel')}</button>}
        </div>
        {editTx && isDriver && <p className="text-[11px] text-slate-400">{t('You can correct your own entries for 24 hours after typing them.')}</p>}
        <p className="text-[11px] text-slate-500">{t("KHR is converted at today's rate (1 USD = {rate} ៛) and that rate is kept with the entry.", { rate: data.fxRate.toLocaleString() })}</p>
      </form>

      <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
        <h2 className="font-semibold text-base mb-2">{t(isDriver ? 'My entries — {month}' : 'Household ledger — {month}', { month: fmtMonth(month) })}</h2>
        {isLocked(month + '-01') && (
          <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2 flex items-center gap-2">
            <LockKeyhole className="w-4 h-4 text-amber-400 shrink-0" /> {t('{month} is closed: its entries cannot be added, changed or deleted.', { month: fmtMonth(month) })}
          </p>
        )}
        {rows.length === 0 && <p className="text-xs text-slate-500">{t('No entries in {month}.', { month: fmtMonth(month) })}</p>}
        {rows.map((tx) => {
          const Icon = tx.type === 'income' ? ArrowUpCircle : tx.type === 'transfer' ? ArrowRightLeft : ArrowDownCircle;
          const tone = tx.type === 'income' ? 'text-emerald-400' : tx.type === 'transfer' ? 'text-sky-400' : 'text-rose-400';
          const sign = tx.type === 'expense' || (isDriver && tx.floatReturn) ? '−' : tx.type === 'income' ? '+' : isDriver ? '+' : tx.floatReturn ? '←' : '→';
          return (
            <div key={tx.id} className="flex items-center justify-between gap-3 bg-slate-950 border border-slate-800 rounded-xl p-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className={'w-4 h-4 shrink-0 ' + tone} />
                <div className="min-w-0">
                  <p className="font-medium text-sm truncate">{tx.note}</p>
                  <p className="text-xs text-slate-400">
                    {fmtDate(tx.date)} · {t(tx.category)} · <span className="text-emerald-400">{tx.floatReturn ? t('returned by {name}', { name: tx.member }) : tx.type === 'transfer' && !tx.toAccountId ? t('to {name}', { name: tx.member }) : tx.member}</span>
                    {tx.enteredBy && tx.enteredBy !== tx.member ? t(' · by {name}', { name: tx.enteredBy }) : ''}
                    {accountLabel(tx, data.accounts)}
                    {tx.editedBy ? t(' · edited by {name}', { name: tx.editedBy }) : ''}
                    {tx._pending && <span className="text-amber-300"> · {t('not uploaded yet')}</span>}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="text-right">
                  <p className={'font-semibold text-sm ' + tone}>
                    {sign}{isHidden() ? MASK : tx.currency === 'KHR' ? tx.amount.toLocaleString() + ' ៛' : '$' + tx.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                  {tx.currency !== displayCurrencyOf(formatMoney) && <p className="text-xs text-slate-400">≈ {formatMoney(entryUSD(tx, data.fxRate))}</p>}
                </div>
                {canEditTx(tx) && (
                  <button onClick={() => setEditTx(tx)} className="text-slate-500 hover:text-amber-400 p-1" title={t('Edit')}><Pencil className="w-4 h-4" /></button>
                )}
                {(canManage || tx.enteredById === currentUser.id) && !isLocked(tx.date) && (
                  <button onClick={() => remove(tx)} className="text-slate-500 hover:text-rose-400 p-1" title={t('Delete')}><Trash2 className="w-4 h-4" /></button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
// " · ABA" / " · ABA → Cash" after an entry, when accounts are in use.
function accountLabel(x, accounts = []) {
  const name = (id) => accounts.find((a) => a.id === id)?.name || '?';
  if (!x.accountId && !x.toAccountId) return x.paidWith ? <span className="text-violet-300"> · {t(x.paidWith)}</span>
    : accounts.length ? <span className="text-slate-600"> · {t('no account')}</span> : '';
  return <span className="text-violet-300"> · {x.accountId ? name(x.accountId) : ''}{x.toAccountId ? ' → ' + name(x.toAccountId) : ''}</span>;
}

// Small trick: which currency is the display set to? (formatMoney(0) starts with "$" for USD)
const displayCurrencyOf = (formatMoney) => (formatMoney(0).startsWith('$') ? 'USD' : 'KHR');

// Road-tax status under each vehicle card. Marking paid asks for the real
// receipt number (it can be left blank) — the app no longer invents one.
function VehicleStatus({ v, canManage }) {
  const toggle = () => {
    if (!v.taxPaid) {
      const receipt = window.prompt(t('Road tax receipt number for {plate} (leave blank if you do not have it):', { plate: v.plate }), v.taxReceiptNo || '');
      if (receipt === null) return; // cancelled
      actions.patchRecord('vehicles', v.id, { taxPaid: true, taxReceiptNo: receipt.trim() });
    } else if (window.confirm(t('Mark road tax for {plate} as NOT paid?', { plate: v.plate }))) {
      actions.patchRecord('vehicles', v.id, { taxPaid: false });
    }
  };
  const kmLeft = v.nextServiceKm && v.currentKm ? v.nextServiceKm - v.currentKm : null;
  return (
    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
      <button
        onClick={canManage ? toggle : undefined}
        disabled={!canManage}
        className={'text-xs px-2.5 py-1 rounded-full font-medium flex items-center gap-1 border ' +
          (v.taxPaid ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30')}
      >
        {v.taxPaid ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
        {v.taxPaid ? t('Road tax {year} paid', { year: v.taxYear || '' }) + (v.taxReceiptNo ? '' : t(' (no receipt no.)')) : canManage ? t('Mark road tax paid') : t('Road tax not paid')}
      </button>
      {kmLeft !== null && (
        <span className={'text-xs ' + (kmLeft <= 500 ? 'text-amber-300' : 'text-slate-400')}>
          {kmLeft > 0 ? t('{km} km to service', { km: kmLeft.toLocaleString() }) : t('Service overdue by {km} km', { km: (-kmLeft).toLocaleString() })}
        </span>
      )}
    </div>
  );
}

// Portfolio totals: principal, principal-weighted rate, simple yearly interest.
function InvestmentSummary({ list, formatMoney }) {
  const total = list.reduce((s, i) => s + (Number(i.principalUSD) || 0), 0);
  const withRate = list.filter((i) => Number(i.ratePct) > 0);
  const base = withRate.reduce((s, i) => s + Number(i.principalUSD || 0), 0);
  const avg = base ? withRate.reduce((s, i) => s + Number(i.principalUSD || 0) * Number(i.ratePct), 0) / base : 0;
  const maturing = list.filter((i) => { const d = daysUntil(i.maturity); return d !== null && d >= 0 && d <= 90; });
  return (
    <p className="text-xs text-slate-400">
      {t('Total {amount} · weighted rate {rate}% · about {interest}/yr simple interest · {n} maturing within 90 days', {
        amount: formatMoney(total), rate: avg.toFixed(2), interest: formatMoney((base * avg) / 100), n: maturing.length })}
    </p>
  );
}

// =====================================================================
// National IDs and passports (sensitive). Admin / Co-Admin see everyone's;
// a member sees only documents linked to their own account; the server
// enforces this (firestore.rules.template). Numbers stay hidden (••••1234)
// until someone taps the eye. No photos are stored.
// =====================================================================
function IdDocsCard({ data, canManage }) {
  const docs = [...(data.idDocs || [])].sort((a, b) =>
    (a.personName || '').localeCompare(b.personName || '') || (a.docType || '').localeCompare(b.docType || ''));
  const people = [{ value: '', label: t('Not linked to an account') }, ...data.users.map((u) => ({ value: u.id, label: u.name }))];
  // Valid / renew soon (within 6 months) / expired, from the expiry date.
  const status = (d) => {
    const days = daysUntil(d.expiryDate);
    if (days === null) return null;
    if (days < 0) return { tone: 'bg-rose-500/15 text-rose-300 border-rose-500/30', text: t('Expired on {date}', { date: fmtDate(d.expiryDate) }) };
    if (days <= 180) return { tone: 'bg-amber-500/15 text-amber-300 border-amber-500/30', text: t('Renew soon — expires in {n} days', { n: days }) };
    return { tone: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', text: t('Valid until {date}', { date: fmtDate(d.expiryDate) }) };
  };
  const renewSoon = docs.filter((d) => { const n = daysUntil(d.expiryDate); return n !== null && n <= 180; }).length;
  return (
    <RecordList
      title="IDs & Passports" icon={IdCard} canEdit={canManage} formatMoney={(v) => v}
      rows={docs}
      onSave={(r) => actions.saveRecord('idDocs', { memberId: '', ...r })}
      onDelete={(r) => actions.deleteRecord('idDocs', r.id)}
      summary={
        <p className="text-[11px] text-slate-400">
          {canManage ? t('Private: only the Admin and Co-Admin see everyone\'s documents; each person sees only their own. Numbers stay hidden until tapped.')
            : t('Only your own documents are shown here.')}
          {renewSoon > 0 && <span className="text-amber-300"> {t('{n} to renew within 6 months.', { n: renewSoon })}</span>}
        </p>
      }
      fields={[
        { key: 'personName', label: 'Person', required: true },
        { key: 'docType', label: 'Document', type: 'select', options: ['National ID', 'Passport'] },
        { key: 'number', label: 'Document number', type: 'secret', required: true },
        { key: 'memberId', label: 'Linked account', type: 'select', options: people },
        { key: 'issueDate', label: 'Issue date', type: 'date' },
        { key: 'expiryDate', label: 'Expiry date', type: 'date' },
        { key: 'issuedBy', label: 'Issued by / place' },
        { key: 'notes', label: 'Notes', wide: true }
      ]}
      extra={(d) => {
        const st = status(d);
        return st && <p className={'inline-block text-[11px] px-2 py-0.5 rounded-full border ' + st.tone}>{st.text}</p>;
      }}
      emptyText={canManage ? t('No documents recorded yet.') : t('No documents linked to your account.')}
    />
  );
}

// =====================================================================
// Documents tab. The photo is only READ for text — it is not stored, so
// keep the original. Items start "Not checked" until a manager confirms them.
// =====================================================================
function VaultTab({ data, currentUser, canManage }) {
  const [title, setTitle] = useState('');
  const [cat, setCat] = useState('Road Tax');
  const [ref, setRef] = useState('');
  const [ocr, setOcr] = useState({ busy: false, msg: '' });

  const scan = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setOcr({ busy: true, msg: t('Reading document…') });
    try {
      const d = parseDocument(await readText(file));
      setTitle(d.title);
      if (d.plate) setCat('Road Tax');
      setRef(d.ref);
      setOcr({ busy: false, msg: (d.plate ? t('Plate {plate}. ', { plate: d.plate }) : '') + (d.ref ? t('Ref {ref}. ', { ref: d.ref }) : t('No reference found. ')) + t('Check before saving.') });
    } catch {
      setOcr({ busy: false, msg: t('Could not read the photo — please type it in.') });
    }
  };

  const save = (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    actions.saveRecord('vaultItems', { title: title.trim(), category: cat, date: todayLocal(), ref: ref.trim(),
      uploadedBy: currentUser.name, uploadedById: currentUser.id, verified: false, verifiedBy: '' });
    setTitle(''); setRef(''); setOcr({ busy: false, msg: '' });
  };

  const toggleChecked = (it) =>
    actions.patchRecord('vaultItems', it.id, { verified: !it.verified, verifiedBy: !it.verified ? currentUser.name + ' ' + fmtDate(todayLocal()) : '' });
  const remove = (it) => window.confirm(t('Delete "{name}"?', { name: it.title })) && actions.deleteRecord('vaultItems', it.id);

  return (
    <div className="space-y-5">
    <IdDocsCard data={data} canManage={canManage} />
    <div className="grid lg:grid-cols-3 gap-5">
      <form onSubmit={save} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 h-fit">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-base flex items-center gap-2"><Camera className="w-4 h-4 text-emerald-400" /> {t('Add document')}</h2>
          <label className="cursor-pointer inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30">
            <ScanLine className="w-3.5 h-3.5" /> {ocr.busy ? t('Reading…') : t('Scan photo')}
            <input type="file" accept="image/*" onChange={scan} disabled={ocr.busy} className="hidden" />
          </label>
        </div>
        {ocr.msg && <p className="text-[11px] text-sky-300 bg-sky-500/10 border border-sky-500/20 rounded-lg px-2.5 py-1.5">{ocr.msg}</p>}
        <input className={input} placeholder={t('Title (e.g. Road tax sticker 2AB-1234)')} value={title} onChange={(e) => setTitle(e.target.value)} />
        <select className={input} value={cat} onChange={(e) => setCat(e.target.value)}>
          {['Road Tax', 'Insurance', 'Property Deed / Tax', 'Vehicle Registration', 'Other'].map((c) => <option key={c} value={c}>{t(c)}</option>)}
        </select>
        <input className={input} placeholder={t('Receipt / policy reference (optional)')} value={ref} onChange={(e) => setRef(e.target.value)} />
        <button className="w-full bg-emerald-500 text-slate-950 font-semibold py-2.5 rounded-xl text-sm">{t('Save')}</button>
        <p className="text-[11px] text-slate-500">{t('The photo is read for text only and is not saved — keep the original document.')}</p>
      </form>
      <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
        <h2 className="font-semibold text-base mb-2">{t('Receipts, stickers & policies')}</h2>
        {data.vaultItems.length === 0 && <p className="text-xs text-slate-500">{t('Nothing recorded yet.')}</p>}
        {data.vaultItems.map((it) => (
          <div key={it.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <FileText className="w-5 h-5 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <p className="font-medium text-sm truncate">{it.title}</p>
                <p className="text-xs text-slate-400">{t(it.category)} · {t('Ref: {ref}', { ref: it.ref || t('not recorded') })} · {it.uploadedBy} · {fmtDate(it.date)}</p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button onClick={canManage ? () => toggleChecked(it) : undefined} disabled={!canManage}
                title={it.verified ? t('Checked by {name}', { name: it.verifiedBy }) : canManage ? t('Tap after checking the original') : ''}
                className={'text-xs px-2.5 py-1 rounded-full ' + (it.verified ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400')}>
                {it.verified ? t('Checked') : t('Not checked')}
              </button>
              {(canManage || it.uploadedById === currentUser.id) && (
                <button onClick={() => remove(it)} className="p-1 text-slate-500 hover:text-rose-400"><Trash2 className="w-4 h-4" /></button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
    </div>
  );
}

// =====================================================================
// Users & Roles (Admin only). People join by signing in on their own
// phone; their request appears here for you to approve with a role.
// =====================================================================
function UsersTab({ data, currentUser }) {
  const plates = data.vehicles.map((v) => v.plate).filter(Boolean);
  const [choice, setChoice] = useState({}); // per request: { role, plate }
  const pick = (id, patch) => setChoice((c) => ({ ...c, [id]: { role: 'Driver', plate: '', ...c[id], ...patch } }));
  const isOwner = (u) => u.id === data.ownerUid;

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
                  {Object.keys(ROLE_TABS).map((x) => <option key={x} value={x}>{t(x)}</option>)}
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
        {data.users.map((u) => (
          <div key={u.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold text-sm">
                {u.name} {u.id === currentUser.id && <span className="text-[11px] text-emerald-400">{t('(you)')}</span>}
                {isOwner(u) && <span className="text-[11px] text-sky-400"> {t('owner')}</span>}
              </p>
              <p className="text-xs text-slate-400 mt-0.5 break-all">{u.email}</p>
              <p className="text-xs text-slate-500">{t('Can open: {tabs}', { tabs: tabsFor(u).map((id) => t(TAB_LABELS[id])).join(', ') })}</p>
            </div>
            <div className="flex items-center gap-2">
              <select value={u.role} onChange={(e) => changeRole(u, e.target.value)} className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs">
                {Object.keys(ROLE_TABS).map((r) => <option key={r} value={r}>{t(r)}</option>)}
              </select>
              <select value={u.vehiclePlate || ''} onChange={(e) => actions.patchRecord('members', u.id, { vehiclePlate: e.target.value })} className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs">
                <option value="">{t('No vehicle')}</option>
                {[...new Set([...plates, u.vehiclePlate].filter(Boolean))].map((p) => <option key={p}>{p}</option>)}
              </select>
              <button onClick={() => remove(u)} className="p-1.5 text-slate-500 hover:text-rose-400" title={t('Remove')}><Trash2 className="w-4 h-4" /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// =====================================================================
// Settings & Backup (Admin only).
//  * household settings (shared by everyone)
//  * download a backup file (Firestore keeps the master copy; this is extra)
//  * one-time import of the old phone-only data into the shared household
// =====================================================================
const OLD_KEYS = [STORAGE_KEY, 'family_1354_state_v4', 'family_1354_pin_lockout'];

function SettingsTab({ data, formatMoney }) {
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
    const out = { exportedAt: new Date().toISOString(), fxRate: data.fxRate, openingBalanceUSD: data.openingBalanceUSD,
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

// =====================================================================
// Budget vs actual (Admin and Co-Admin). Budgets are monthly amounts in
// USD per expense category, saved with the household settings; only the
// Admin can change them. "Actual" = this month's expenses, every member.
// =====================================================================
// =====================================================================
// Getting started (Admin): what still needs typing in, each with a button
// to its tab. An item can be marked "not needed" (e.g. no loans). The card
// disappears when everything is done or marked not needed.
// =====================================================================
function SetupChecklist({ data, setTab }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem('family_1354_setup_hidden') === '1');
  const skipped = data.setupSkipped || {};
  const cars = data.vehicles || [], homes = data.properties || [];
  const items = [
    { key: 'family', label: 'Family members have joined', done: data.users.length > 1, tab: 'users' },
    { key: 'accounts', label: 'Accounts with opening balances (Income & Spending → Accounts)', done: (data.accounts || []).length > 0, tab: 'spending' },
    { key: 'recurring', label: 'Recurring payments (school fees, electricity, internet…)', done: (data.recurring || []).length > 0, tab: 'spending' },
    { key: 'budgets', label: 'Monthly budgets per category', done: Object.keys(data.budgets || {}).length > 0, tab: 'spending' },
    { key: 'cars', label: 'Cars: inspection date and estimated value', done: cars.length > 0 && cars.every((v) => v.inspectionDue && Number(v.valueUSD) > 0), tab: 'fleet' },
    { key: 'insurance', label: 'Insurance policies', done: (data.insurances || []).length > 0, tab: 'insurance' },
    { key: 'property', label: 'Property with an estimated value', done: homes.length > 0 && homes.every((p) => Number(p.valueUSD) > 0), tab: 'property' },
    { key: 'loans', label: 'Loans', done: (data.loans || []).length > 0, tab: 'networth' },
    { key: 'birthdays', label: 'Family birthdays', done: (data.birthdays || []).length > 0, tab: 'calendar' },
    { key: 'ids', label: 'National IDs and passports', done: (data.idDocs || []).length > 0, tab: 'vault' }
  ].map((i) => ({ ...i, ok: i.done || !!skipped[i.key] }));
  const left = items.filter((i) => !i.ok).length;
  if (left === 0) return null;
  const toggle = () => { localStorage.setItem('family_1354_setup_hidden', hidden ? '0' : '1'); setHidden(!hidden); };
  return (
    <section className="max-w-6xl mx-auto px-4 pt-4">
      <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-sm flex items-center gap-2"><ListChecks className="w-4 h-4 text-emerald-400" />
            {t('Getting started: {done} of {total} done', { done: items.length - left, total: items.length })}</h2>
          <button type="button" onClick={toggle} className="text-xs underline text-slate-400">{hidden ? t('Show') : t('Hide')}</button>
        </div>
        {!hidden && (
          <ul className="grid sm:grid-cols-2 gap-x-4 gap-y-1 text-xs">
            {items.map((i) => (
              <li key={i.key} className="flex items-center justify-between gap-2 py-0.5">
                <span className={i.ok ? 'text-emerald-300' : 'text-slate-200'}>{i.done ? '✓' : i.ok ? '–' : '○'} {t(i.label)}</span>
                {!i.ok && (
                  <span className="flex gap-2 shrink-0">
                    <button type="button" onClick={() => setTab(i.tab)} className="text-emerald-300 underline">{t('Open')}</button>
                    <button type="button" onClick={() => actions.updateSettings({ ['setupSkipped.' + i.key]: true })} className="text-slate-500 underline">{t('Not needed')}</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

// =====================================================================
// Driver float statement: for each driver, floats given, spent, cash
// handed back and the balance still held — month by month. A driver sees
// only their own. Admin / Co-Admin can record cash handed back
// ("Record return"); a top-up is an ordinary Transfer / Float entry.
// =====================================================================
function FloatStatement({ data, currentUser, isDriver, month, formatMoney, isLocked }) {
  const drivers = isDriver ? [currentUser] : data.users.filter((u) => u.role === 'Driver');
  const [open, setOpen] = useState(null); // driver id whose return form is open
  const [ret, setRet] = useState({ amount: '', currency: 'USD', into: '' });
  if (drivers.length === 0) return null;
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 - i, 1);
    months.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
  }
  const end = monthEnd(month);
  const saveReturn = (drv) => {
    const amt = parseFloat(ret.amount);
    const date = todayLocal();
    if (!(amt > 0)) return;
    if (isLocked(date)) return window.alert(t('{month} is closed — reopen it first (Admin).', { month: fmtMonth(date.slice(0, 7)) }));
    const acc = (data.accounts || []).find((a) => a.id === ret.into);
    actions.saveTx({
      type: 'transfer', floatReturn: true, category: FLOAT_RETURN_CAT, date, amount: amt, currency: ret.currency, fxRate: data.fxRate,
      note: t('Float returned by {name}', { name: drv.name }), memberId: drv.id, member: drv.name,
      toAccountId: acc ? acc.id : '', accountId: '', paidWith: acc ? acc.name : 'Cash',
      enteredById: currentUser.id, enteredBy: currentUser.name, createdAt: Date.now()
    }, currentUser);
    setOpen(null);
    setRet({ amount: '', currency: 'USD', into: '' });
  };
  const field = 'bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs';

  return (
    <div className="mt-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
      <h2 className="font-semibold text-base flex items-center gap-2"><HandCoins className="w-4 h-4 text-amber-400" />
        {t(isDriver ? 'My float statement — to {date}' : 'Driver floats — to {date}', { date: fmtDate(end) })}</h2>
      {drivers.map((drv) => {
        const tot = floatTotals(data.transactions, drv.id, end, data.fxRate);
        const rows = floatByMonth(data.transactions, drv.id, months, data.fxRate);
        // this month's spending by category
        const cats = {};
        for (const x of data.transactions) {
          if (x.memberId === drv.id && x.type === 'expense' && (x.date || '').slice(0, 7) === month) cats[x.category] = (cats[x.category] || 0) + entryUSD(x, data.fxRate);
        }
        return (
          <div key={drv.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-sm">{drv.name}{drv.vehiclePlate ? ' · ' + drv.vehiclePlate : ''}</p>
              <p className="text-xs">{t('Holds')} <strong className={tot.held < 0 ? 'text-rose-300' : 'text-sky-300'}>{formatMoney(tot.held)}</strong></p>
            </div>
            <p className="text-[11px] text-slate-400">{t('Given {given} − spent {spent} − returned {returned}', { given: formatMoney(tot.given), spent: formatMoney(tot.spent), returned: formatMoney(tot.returned) })}
              {tot.held < 0 && <span className="text-rose-300"> {t('(spent more than given — the family owes the driver)')}</span>}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-slate-500 text-left"><th className="py-0.5 font-medium">{t('Month')}</th><th className="text-right font-medium">{t('Given')}</th>
                  <th className="text-right font-medium">{t('Spent')}</th><th className="text-right font-medium">{t('Returned')}</th><th className="text-right font-medium">{t('Held at month end')}</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.month} className="border-t border-slate-800">
                      <td className="py-0.5">{fmtMonth(r.month)}</td>
                      <td className="text-right text-emerald-300">{formatMoney(r.given)}</td>
                      <td className="text-right text-rose-300">{formatMoney(r.spent)}</td>
                      <td className="text-right text-slate-300">{formatMoney(r.returned)}</td>
                      <td className="text-right font-semibold">{formatMoney(r.held)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {Object.keys(cats).length > 0 && (
              <p className="text-[11px] text-slate-400">{t('Spent in {month}:', { month: fmtMonth(month) })} {Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([c, v]) => t(c) + ' ' + formatMoney(v)).join(' · ')}</p>
            )}
            {!isDriver && (open === drv.id ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <input type="number" step="any" min="0" placeholder={t('Amount handed back')} value={ret.amount} onChange={(e) => setRet({ ...ret, amount: e.target.value })} className={field + ' w-36'} />
                <select value={ret.currency} onChange={(e) => setRet({ ...ret, currency: e.target.value })} className={field}><option value="USD">USD</option><option value="KHR">KHR</option></select>
                {(data.accounts || []).length > 0 && (
                  <select value={ret.into} onChange={(e) => setRet({ ...ret, into: e.target.value })} className={field}>
                    <option value="">{t('Into: cash (no account)')}</option>
                    {data.accounts.map((a) => <option key={a.id} value={a.id}>{t('Into: {name}', { name: a.name })}</option>)}
                  </select>
                )}
                <button type="button" onClick={() => saveReturn(drv)} className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-semibold text-xs">{t('Save')}</button>
                <button type="button" onClick={() => setOpen(null)} className="px-2 py-1 rounded-lg bg-slate-800 text-xs">{t('Cancel')}</button>
              </div>
            ) : (
              <button type="button" onClick={() => setOpen(drv.id)} className="text-xs underline text-amber-300">{t('Record cash handed back')}</button>
            ))}
          </div>
        );
      })}
      {!isDriver && <p className="text-[11px] text-slate-500">{t('To top up a float, log a Transfer / Float to the driver as usual.')}</p>}
    </div>
  );
}

// =====================================================================
// Month close (Admin locks; Admin and Co-Admin see the status).
// Locking a month stops anyone adding, changing or deleting its entries —
// the database refuses it, not just this screen — and saves a net-worth
// snapshot for that month end. Unlocking is recorded in the change history.
// =====================================================================
function MonthClosePanel({ data, month, currentUser, isAdmin }) {
  const lock = (data.lockedMonths || {})[month];
  const end = monthEnd(month);
  const today = todayLocal();
  // Account checks for this month (from the Accounts panel).
  const accounts = (data.accounts || []).filter((a) => (a.openingDate || '') <= end);
  const checks = accounts.map((a) => {
    const c = (a.checks || {})[month];
    if (!c) return { a, state: 'none' };
    return { a, state: matches(c.balance - accountBalance(a, data.transactions, c.date), a.currency) ? 'ok' : 'diff' };
  });
  const ok = checks.filter((c) => c.state === 'ok').length;
  const doLock = () => {
    const warn = accounts.length && ok < accounts.length ? '\n\n' + t('{n} of {total} accounts are not checked or do not match.', { n: accounts.length - ok, total: accounts.length }) : '';
    if (!window.confirm(t('Close {month}? Nobody (you included) can then add, change or delete its entries until you reopen it.', { month: fmtMonth(month) }) + warn)) return;
    const nw = computeNetWorth(data, end);
    actions.lockMonth(month, currentUser, { assets: nw.assets, liabilities: nw.liabilities, net: nw.net, asOf: end, fx: nw.fx });
  };
  const doUnlock = () => window.confirm(t('Reopen {month}? Its entries can then be changed again; this is recorded in the change history.', { month: fmtMonth(month) })) && actions.unlockMonth(month, currentUser);

  return (
    <div className="mt-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-base flex items-center gap-2">
          {lock ? <LockKeyhole className="w-4 h-4 text-amber-400" /> : <Unlock className="w-4 h-4 text-slate-400" />} {t('Month close — {month}', { month: fmtMonth(month) })}
        </h2>
        {isAdmin && (lock
          ? <button type="button" onClick={doUnlock} className="text-xs px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700">{t('Reopen month')}</button>
          : <button type="button" onClick={doLock} disabled={month > today.slice(0, 7)}
              className="text-xs px-2.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-semibold disabled:opacity-40">{t('Close month')}</button>)}
      </div>
      {lock
        ? <p className="text-xs text-amber-200">{t('Closed by {name} on {date}. Entries dated in {month} cannot be added, changed or deleted.', { name: lock.by, date: fmtDate(new Date(lock.at).toISOString().slice(0, 10)), month: fmtMonth(month) })}</p>
        : <p className="text-xs text-slate-400">{t('Open. When the month is complete and the accounts match the statements, the Admin closes it.')}</p>}
      {accounts.length > 0 && (
        <ul className="text-xs space-y-0.5">
          {checks.map(({ a, state }) => (
            <li key={a.id} className={state === 'ok' ? 'text-emerald-300' : state === 'diff' ? 'text-rose-300' : 'text-slate-500'}>
              {state === 'ok' ? '✓' : state === 'diff' ? '✗' : '○'} {a.name}: {t(state === 'ok' ? 'matches the statement' : state === 'diff' ? 'does not match' : 'not checked yet')}
            </li>
          ))}
        </ul>
      )}
      {!isAdmin && <p className="text-[11px] text-slate-500">{t('Only the Admin can close or reopen a month.')}</p>}
    </div>
  );
}

// =====================================================================
// Net worth (Admin only): what the family has, what it owes, the
// difference — at the end of the month shown — plus month-end snapshots
// saved when each month was closed, and the loans register.
// =====================================================================
const NW_LABELS = { Accounts: 'Cash & bank', Investments: 'Investments', Property: 'Property', Vehicles: 'Vehicles', Loans: 'Loans' };
function NetWorthTab({ data, month, formatMoney }) {
  const today = todayLocal();
  const asOf = monthEnd(month) < today ? monthEnd(month) : today;
  const nw = computeNetWorth(data, asOf);
  const groups = ['Accounts', 'Investments', 'Property', 'Vehicles', 'Loans'].map((k) => ({ k, lines: nw.lines.filter((l) => l.kind === k) })).filter((g) => g.lines.length);
  const noteText = (n) => n === 'KHR' ? t("KHR at today's rate") : n === 'principal' ? t('at principal') : n === 'estimate' ? t('your estimate')
    : n === 'ledger' ? t('no accounts set up yet') : n.startsWith('as of ') ? t('balance as of {date}', { date: fmtDate(n.slice(6)) }) : n;
  // Month-end snapshots saved when months were closed, oldest first.
  const snaps = Object.entries(data.lockedMonths || {}).filter(([, v]) => v && v.netWorth).sort(([a], [b]) => a.localeCompare(b));

  return (
    <div className="space-y-5">
      <section className="grid grid-cols-3 gap-3">
        <Card label={t('What we have')} value={formatMoney(nw.assets)} tone="text-emerald-400" sub={t('on {date}', { date: fmtDate(asOf) })} />
        <Card label={t('What we owe')} value={formatMoney(nw.liabilities)} tone="text-rose-400" sub={t('{n} loans', { n: (data.loans || []).length })} />
        <Card label={t('Net worth')} value={formatMoney(nw.net)} tone={nw.net >= 0 ? 'text-sky-400' : 'text-amber-400'} sub={t('have − owe')} />
      </section>
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <h2 className="font-semibold text-base flex items-center gap-2"><Scale className="w-4 h-4 text-emerald-400" /> {t('Net worth on {date}', { date: fmtDate(asOf) })}</h2>
        <table className="w-full text-xs">
          <tbody>
            {groups.map((g) => (
              <React.Fragment key={g.k}>
                <tr><td colSpan={3} className="pt-2 pb-1 font-semibold text-slate-300">{t(NW_LABELS[g.k])}</td></tr>
                {g.lines.map((l, i) => (
                  <tr key={g.k + i} className="border-t border-slate-800">
                    <td className="py-1 pl-3">{t(l.label)}</td>
                    <td className="text-slate-500">{l.note && noteText(l.note)}</td>
                    <td className={'text-right ' + (l.group === 'liability' ? 'text-rose-300' : 'text-slate-200')}>{l.group === 'liability' ? '(' + formatMoney(l.usd) + ')' : formatMoney(l.usd)}</td>
                  </tr>
                ))}
              </React.Fragment>
            ))}
            <tr className="border-t border-slate-600 font-semibold"><td className="py-1.5" colSpan={2}>{t('Net worth')}</td><td className="text-right">{formatMoney(nw.net)}</td></tr>
          </tbody>
        </table>
        <p className="text-[11px] text-slate-500">{t('Investments are at principal; property, vehicles and loans at the values you typed in — not market prices. Add an estimated value to each property and car to include them.')}</p>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
        <h2 className="font-semibold text-base">{t('Month-end snapshots')}</h2>
        {snaps.length === 0 ? <p className="text-xs text-slate-500">{t('A snapshot is saved each time a month is closed (Income & Spending → Month close).')}</p> : (
          <table className="w-full text-xs">
            <thead><tr className="text-slate-400 text-left"><th className="py-1 font-medium">{t('Month')}</th><th className="text-right font-medium">{t('What we have')}</th>
              <th className="text-right font-medium">{t('What we owe')}</th><th className="text-right font-medium">{t('Net worth')}</th><th className="text-right font-medium">{t('Change')}</th></tr></thead>
            <tbody>
              {snaps.map(([m, v], i) => {
                const prev = i > 0 ? snaps[i - 1][1].netWorth.net : null;
                const ch = prev === null ? null : v.netWorth.net - prev;
                return (
                  <tr key={m} className="border-t border-slate-800">
                    <td className="py-1">{fmtMonth(m)}</td>
                    <td className="text-right">{formatMoney(v.netWorth.assets)}</td>
                    <td className="text-right text-rose-300">{formatMoney(v.netWorth.liabilities)}</td>
                    <td className="text-right font-semibold">{formatMoney(v.netWorth.net)}</td>
                    <td className={'text-right ' + (ch === null ? 'text-slate-500' : ch < 0 ? 'text-amber-300' : 'text-emerald-300')}>{ch === null ? '—' : (ch >= 0 ? '+' : '') + formatMoney(ch)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <RecordList
        title="Loans" icon={Landmark} canEdit formatMoney={formatMoney}
        rows={[...(data.loans || [])].sort((a, b) => (a.lender || '').localeCompare(b.lender || ''))}
        onSave={(r) => actions.saveRecord('loans', { ...r, balance: Number(r.balance) || 0 })}
        onDelete={(r) => actions.deleteRecord('loans', r.id)}
        fields={[
          { key: 'lender', label: 'Lender', required: true },
          { key: 'purpose', label: 'Purpose' },
          { key: 'currency', label: 'Currency', type: 'select', options: [{ value: 'USD', label: 'USD ($)' }, { value: 'KHR', label: 'KHR (៛)' }] },
          { key: 'balance', label: 'Balance owed', type: 'number', required: true, money: true },
          { key: 'balanceDate', label: 'Balance as of', type: 'date' },
          { key: 'ratePct', label: 'Rate % p.a.', type: 'number' },
          { key: 'monthlyPayment', label: 'Monthly payment', type: 'number', money: true },
          { key: 'startDate', label: 'Start date', type: 'date' },
          { key: 'maturity', label: 'Maturity date', type: 'date' },
          { key: 'notes', label: 'Notes', wide: true }
        ]}
        emptyText={t('No loans recorded.')}
      />
    </div>
  );
}

// =====================================================================
// Change history (Admin and Co-Admin): who added, edited or deleted each
// entry, with the old and new values, and every month close / reopen.
// Starts from the day this feature was added; earlier changes were not kept.
// =====================================================================
const CHANGE_FIELDS = { date: 'Date', type: 'Type', amount: 'Amount', currency: 'Currency', category: 'Category', note: 'Description', member: 'Person', accountId: 'Account', toAccountId: 'To account', paidWith: 'Paid with' };
function ChangeHistory({ data }) {
  const [q, setQ] = useState('');
  const accName = (id) => (data.accounts || []).find((a) => a.id === id)?.name || id;
  const show = (k, v) => v === undefined || v === '' ? '—' : k === 'amount' ? (isHidden() ? MASK : Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 }))
    : k === 'date' ? fmtDate(v) : k === 'accountId' || k === 'toAccountId' ? accName(v) : k === 'category' || k === 'type' ? t(k === 'type' ? ({ income: 'Income', expense: 'Expense', transfer: 'Transfer' })[v] || v : v) : String(v);
  const rows = (data.changes || []).map((c) => {
    const b = c.before || {}, a = c.after || {};
    const what = a.note || b.note || (c.action === 'lock' || c.action === 'unlock' ? fmtMonth(c.docId) : '');
    const diffs = c.action === 'edit'
      ? Object.keys(CHANGE_FIELDS).filter((k) => String(b[k] ?? '') !== String(a[k] ?? '')).map((k) => t(CHANGE_FIELDS[k]) + ': ' + show(k, b[k]) + ' → ' + show(k, a[k]))
      : c.action === 'add' || c.action === 'delete'
        ? [[show('date', (a.date || b.date)), show('amount', a.amount ?? b.amount) + ' ' + (a.currency || b.currency || ''), t(a.category || b.category || '')].join(' · ')]
        : [];
    return { ...c, what, diffs };
  }).filter((c) => !q.trim() || (c.by + ' ' + c.what + ' ' + c.diffs.join(' ')).toLowerCase().includes(q.trim().toLowerCase()));
  const label = { add: 'Added', edit: 'Edited', delete: 'Deleted', lock: 'Closed month', unlock: 'Reopened month' };
  const tone = { add: 'text-emerald-300', edit: 'text-amber-300', delete: 'text-rose-300', lock: 'text-sky-300', unlock: 'text-sky-300' };
  return (
    <div className="mt-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-base flex items-center gap-2"><History className="w-4 h-4 text-sky-400" /> {t('Change history')}</h2>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Filter (name, description…)')}
          className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs w-56" />
      </div>
      <p className="text-[11px] text-slate-500">{t('Every add, edit and delete of an entry, and every month close / reopen — newest first (latest 300). Records cannot be edited or removed by anyone.')}</p>
      {rows.length === 0 && <p className="text-xs text-slate-500">{t('No changes recorded yet.')}</p>}
      <div className="space-y-1.5">
        {rows.map((c) => (
          <div key={c.id} className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs">
            <p><span className={'font-semibold ' + tone[c.action]}>{t(label[c.action] || c.action)}</span> · {c.what} <span className="text-slate-500">— {c.by}, {c.atMs ? fmtDate(new Date(c.atMs).toISOString().slice(0, 10)) + ' ' + new Date(c.atMs).toTimeString().slice(0, 5) : ''}</span></p>
            {c.diffs.map((d, i) => <p key={i} className="text-slate-400 pl-2">{d}</p>)}
          </div>
        ))}
      </div>
    </div>
  );
}

// =====================================================================
// Accounts: where the money sits, with a monthly balance check against the
// real bank statement / cash count (like a bank reconciliation).
// Admin and Co-Admin only.
// =====================================================================
const money2 = (v, cur) => (isHidden() ? MASK : cur === 'KHR'
  ? Math.round(v).toLocaleString() + ' ៛'
  : (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

function AccountsPanel({ data, month, currentUser, isLocked }) {
  const accounts = data.accounts || [];
  const today = todayLocal();
  // Balance date: the end of the month shown (or today, for the current month).
  const asOf = monthEnd(month) < today ? monthEnd(month) : today;
  const [checking, setChecking] = useState({}); // accountId -> typed statement balance
  const driverIds = new Set(data.users.filter((u) => u.role === 'Driver').map((u) => u.id));
  // Entries that should say which account they used, from the first opening date on.
  const firstOpen = accounts.reduce((m, a) => (a.openingDate && a.openingDate < m ? a.openingDate : m), '9999');
  const unassigned = data.transactions.filter((x) => (x.date || '') >= firstOpen && needsAccount(x, driverIds) && !isLocked(x.date));
  const [assignTo, setAssignTo] = useState('');

  const saveCheck = (a) => {
    const v = parseFloat(checking[a.id]);
    if (isNaN(v)) return;
    actions.patchRecord('accounts', a.id, { ['checks.' + month]: { balance: v, date: asOf, by: currentUser.name } });
    setChecking({ ...checking, [a.id]: undefined });
  };
  const assignAll = () => {
    const a = accounts.find((x) => x.id === assignTo);
    if (!a || !window.confirm(t('Set the account of {n} entries to {name}?', { n: unassigned.length, name: a.name }))) return;
    unassigned.forEach((x) => actions.patchTx(x, { accountId: a.id, paidWith: a.name }, currentUser));
  };
  const totalUSD = accounts.reduce((s, a) => {
    const b = accountBalance(a, data.transactions, asOf);
    return s + (a.currency === 'KHR' ? b / data.fxRate : b);
  }, 0);

  return (
    <div className="mt-5">
      <RecordList
        title="Accounts" icon={Landmark} canEdit formatMoney={(v) => v}
        rows={[...accounts].sort((a, b) => (a.name || '').localeCompare(b.name || ''))}
        onSave={(r) => actions.saveRecord('accounts', { ...r, openingBalance: Number(r.openingBalance) || 0 })}
        onDelete={(r) => actions.deleteRecord('accounts', r.id)}
        summary={
          <div className="space-y-1.5 text-xs">
            {accounts.length > 0 && (
              <p className="text-slate-300">{t('Total in accounts on {date}: {amount}', { date: fmtDate(asOf), amount: money2(totalUSD, 'USD') })}
                <span className="text-slate-500"> {t('(KHR accounts at today\'s rate)')}</span></p>
            )}
            {accounts.length > 0 && unassigned.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-amber-300">
                <span>{t('{n} entries since {date} have no account.', { n: unassigned.length, date: fmtDate(firstOpen) })}</span>
                <select value={assignTo} onChange={(e) => setAssignTo(e.target.value)} className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-200">
                  <option value="">{t('Choose account…')}</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <button type="button" disabled={!assignTo} onClick={assignAll} className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-semibold disabled:opacity-40">{t('Set for all')}</button>
                <span className="text-slate-500">{t('or edit them one by one in the ledger.')}</span>
              </div>
            )}
            {accounts.length === 0 && <p className="text-slate-400">{t('Add each place money is kept (cash at home, each bank, Wing…) with its balance on a start date. Then choose the account when logging entries.')}</p>}
          </div>
        }
        fields={[
          { key: 'name', label: 'Account name', required: true },
          { key: 'kind', label: 'Kind', type: 'select', options: ['Bank', 'Cash', 'E-wallet'] },
          { key: 'currency', label: 'Currency', type: 'select', options: [{ value: 'USD', label: 'USD ($)' }, { value: 'KHR', label: 'KHR (៛)' }] },
          { key: 'openingBalance', label: 'Opening balance', type: 'number', required: true, money: true },
          { key: 'openingDate', label: 'Opening date', type: 'date', required: true }
        ]}
        extra={(a) => {
          const bal = accountBalance(a, data.transactions, asOf);
          const chk = (a.checks || {})[month];
          const appAtCheck = chk ? accountBalance(a, data.transactions, chk.date) : 0;
          const diff = chk ? chk.balance - appAtCheck : 0;
          return (
            <div className="pt-2 border-t border-slate-800 space-y-1.5 text-xs">
              <p className="flex justify-between"><span className="text-slate-400">{t('Balance on {date}', { date: fmtDate(asOf) })}</span>
                <strong className={bal < 0 ? 'text-rose-300' : 'text-sky-300'}>{money2(bal, a.currency)}</strong></p>
              {asOf < a.openingDate ? <p className="text-slate-500">{t('Opens on {date}.', { date: fmtDate(a.openingDate) })}</p>
                : chk && checking[a.id] === undefined ? (
                <div className={'rounded-lg px-2 py-1.5 border ' + (matches(diff, a.currency) ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-rose-500/10 border-rose-500/30')}>
                  <p>{t('Checked {date}: statement {stmt}, app {app}', { date: fmtDate(chk.date), stmt: money2(chk.balance, a.currency), app: money2(appAtCheck, a.currency) })}</p>
                  <p className={matches(diff, a.currency) ? 'text-emerald-300' : 'text-rose-300 font-semibold'}>
                    {matches(diff, a.currency) ? '✓ ' + t('Matches') : t('Difference {amount} — look for a missing or wrong entry.', { amount: money2(diff, a.currency) })}
                    <button type="button" onClick={() => setChecking({ ...checking, [a.id]: String(chk.balance) })} className="ml-2 underline text-slate-400">{t('Edit')}</button>
                  </p>
                </div>
              ) : (
                <div className="flex gap-1.5">
                  <input type="number" step="any" placeholder={t('Statement / count on {date}', { date: fmtDate(asOf) })}
                    value={checking[a.id] ?? ''} onChange={(e) => setChecking({ ...checking, [a.id]: e.target.value })}
                    className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1" />
                  <button type="button" onClick={() => saveCheck(a)} className="px-2.5 py-1 rounded-lg bg-sky-500 text-slate-950 font-semibold">{t('Check')}</button>
                </div>
              )}
            </div>
          );
        }}
        emptyText={t('No accounts yet.')}
      />
    </div>
  );
}

// =====================================================================
// History & Search: income vs spending for 12 months, and a search across
// every entry this person may see (a driver: only their own).
// =====================================================================
function HistoryTab({ data, isDriver, visible, month, formatMoney, canEditTx, startEdit }) {
  const usd = (x) => entryUSD(x, data.fxRate);
  // Same counting as the cards: transfers are not income / spending for the
  // household; for a driver, a float received is money in.
  const isIn = (x) => x.type === 'income' || (isDriver && isFloatGiven(x));
  const isOut = (x) => x.type === 'expense';

  // ---- 12 months ending with the month shown ----
  const months = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 - i, 1);
    months.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
  }
  const byMonth = months.map((m) => {
    const list = visible.filter((x) => (x.date || '').slice(0, 7) === m);
    const inc = list.filter(isIn).reduce((s, x) => s + usd(x), 0);
    const out = list.filter(isOut).reduce((s, x) => s + usd(x), 0);
    return { m, inc, out, net: inc - out };
  });
  const max = Math.max(1, ...byMonth.map((r) => Math.max(r.inc, r.out)));
  const tot = byMonth.reduce((s, r) => ({ inc: s.inc + r.inc, out: s.out + r.out }), { inc: 0, out: 0 });

  // ---- search ----
  const [q, setQ] = useState({ text: '', type: '', category: '', person: '', from: '', to: '', min: '', max: '' });
  const set = (k) => (e) => setQ({ ...q, [k]: e.target.value });
  const cats = [...new Set(visible.map((x) => x.category).filter(Boolean))].sort();
  const people = [...new Set(visible.map((x) => x.member).filter(Boolean))].sort();
  const active = Object.values(q).some(Boolean);
  const found = !active ? [] : visible.filter((x) => {
    const text = q.text.trim().toLowerCase();
    if (text && !((x.note || '') + ' ' + (x.member || '') + ' ' + t(x.category || '')).toLowerCase().includes(text)) return false;
    if (q.type && x.type !== q.type) return false;
    if (q.category && x.category !== q.category) return false;
    if (q.person && x.member !== q.person) return false;
    if (q.from && (x.date || '') < q.from) return false;
    if (q.to && (x.date || '') > q.to) return false;
    const v = usd(x);
    if (q.min !== '' && v < parseFloat(q.min)) return false;
    if (q.max !== '' && v > parseFloat(q.max)) return false;
    return true;
  }).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  const foundIn = found.filter(isIn).reduce((s, x) => s + usd(x), 0);
  const foundOut = found.filter(isOut).reduce((s, x) => s + usd(x), 0);
  const field = 'bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs w-full';

  return (
    <div className="space-y-5">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <h2 className="font-semibold text-base flex items-center gap-2"><BarChart3 className="w-4 h-4 text-emerald-400" />
          {t(isDriver ? 'Money in and spending — 12 months to {month}' : 'Income and spending — 12 months to {month}', { month: fmtMonth(month) })}</h2>
        <div className="flex items-center gap-4 text-[11px] text-slate-400">
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> {t(isDriver ? 'Money in' : 'Income')}</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" /> {t('Spending')}</span>
        </div>
        {/* simple bar chart: two bars per month, same scale */}
        <div className="flex items-end gap-1.5 h-40 border-b border-slate-700">
          {byMonth.map((r) => (
            <div key={r.m} className="flex-1 h-full flex items-end justify-center gap-0.5"
              title={fmtMonth(r.m) + ' — ' + t('Income') + ' ' + formatMoney(r.inc) + ' · ' + t('Spending') + ' ' + formatMoney(r.out)}>
              <div className="w-1/2 max-w-3 bg-emerald-500 rounded-t" style={{ height: (r.inc / max) * 100 + '%' }} />
              <div className="w-1/2 max-w-3 bg-rose-500 rounded-t" style={{ height: (r.out / max) * 100 + '%' }} />
            </div>
          ))}
        </div>
        <div className="flex gap-1.5 text-[10px] text-slate-500">
          {byMonth.map((r) => <div key={r.m} className="flex-1 text-center">{fmtMonth(r.m).split(' ')[0]}</div>)}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-slate-400 text-left">
              <th className="py-1 font-medium">{t('Month')}</th><th className="text-right font-medium">{t(isDriver ? 'Money in' : 'Income')}</th>
              <th className="text-right font-medium">{t('Spending')}</th><th className="text-right font-medium">{t('Net')}</th>
            </tr></thead>
            <tbody>
              {[...byMonth].reverse().map((r) => (
                <tr key={r.m} className="border-t border-slate-800">
                  <td className="py-1">{fmtMonth(r.m)}</td>
                  <td className="text-right text-emerald-300">{formatMoney(r.inc)}</td>
                  <td className="text-right text-rose-300">{formatMoney(r.out)}</td>
                  <td className={'text-right ' + (r.net < 0 ? 'text-amber-300' : 'text-slate-200')}>{formatMoney(r.net)}</td>
                </tr>
              ))}
              <tr className="border-t border-slate-600 font-semibold">
                <td className="py-1">{t('12 months')}</td>
                <td className="text-right text-emerald-300">{formatMoney(tot.inc)}</td>
                <td className="text-right text-rose-300">{formatMoney(tot.out)}</td>
                <td className="text-right">{formatMoney(tot.inc - tot.out)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <h2 className="font-semibold text-base flex items-center gap-2"><Search className="w-4 h-4 text-sky-400" /> {t('Search all entries')}</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <input className={field + ' col-span-2'} placeholder={t('Text (description, person, category)')} value={q.text} onChange={set('text')} />
          <select className={field} value={q.type} onChange={set('type')}>
            <option value="">{t('All types')}</option>
            <option value="income">{t('Income')}</option><option value="expense">{t('Expense')}</option><option value="transfer">{t('Transfer')}</option>
          </select>
          <select className={field} value={q.category} onChange={set('category')}>
            <option value="">{t('All categories')}</option>
            {cats.map((c) => <option key={c} value={c}>{t(c)}</option>)}
          </select>
          {!isDriver && (
            <select className={field} value={q.person} onChange={set('person')}>
              <option value="">{t('Everyone')}</option>
              {people.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          )}
          <label className="text-[10px] text-slate-500">{t('From')}<input type="date" className={field} value={q.from} onChange={set('from')} /></label>
          <label className="text-[10px] text-slate-500">{t('To')}<input type="date" className={field} value={q.to} onChange={set('to')} /></label>
          <input type="number" step="any" className={field} placeholder={t('Min USD')} value={q.min} onChange={set('min')} />
          <input type="number" step="any" className={field} placeholder={t('Max USD')} value={q.max} onChange={set('max')} />
        </div>
        {active && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <p className="text-slate-300">{t('{n} entries found', { n: found.length })} · <span className="text-emerald-300">{t('in')} {formatMoney(foundIn)}</span> · <span className="text-rose-300">{t('out')} {formatMoney(foundOut)}</span></p>
            <button type="button" onClick={() => setQ({ text: '', type: '', category: '', person: '', from: '', to: '', min: '', max: '' })} className="underline text-slate-400">{t('Clear')}</button>
          </div>
        )}
        <div className="space-y-1.5">
          {found.slice(0, 100).map((x) => (
            <div key={x.id} className="flex items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs">
              <div className="min-w-0">
                <p className="font-medium truncate">{x.note}</p>
                <p className="text-slate-400">{fmtDate(x.date)} · {t(x.category || '')} · {x.member}{accountLabel(x, data.accounts)}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className={x.type === 'income' ? 'text-emerald-300' : x.type === 'expense' ? 'text-rose-300' : 'text-sky-300'}>{formatMoney(usd(x))}</span>
                {canEditTx(x) && <button type="button" onClick={() => startEdit(x)} className="text-slate-500 hover:text-amber-400 p-1" title={t('Edit')}><Pencil className="w-3.5 h-3.5" /></button>}
              </div>
            </div>
          ))}
          {found.length > 100 && <p className="text-[11px] text-slate-500">{t('Showing the newest 100 — narrow the search to see the rest.')}</p>}
          {active && found.length === 0 && <p className="text-xs text-slate-500">{t('Nothing matches.')}</p>}
        </div>
      </div>
    </div>
  );
}

// =====================================================================
// Monthly recurring entries (school fees, electricity, internet, loans).
// Set up once; each month they show as "due" from their day of the month
// and are added to the ledger only when someone taps Post — never on their
// own, so the amount can be checked first. Admin and Co-Admin only.
// =====================================================================
function recurringInfo(data) {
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

function RecurringPanel({ data, currentUser }) {
  const { month, todayDay, dayOf, dateOf, posted, due, closed } = recurringInfo(data);
  const post = (r) => {
    const member = data.users.find((u) => u.id === r.memberId) || currentUser;
    actions.saveTx({
      type: r.type === 'income' ? 'income' : 'expense', date: dateOf(r), category: r.category, note: r.note,
      amount: Number(r.amount), currency: r.currency === 'KHR' ? 'KHR' : 'USD', fxRate: data.fxRate,
      memberId: member.id, member: member.name, enteredById: currentUser.id, enteredBy: currentUser.name,
      createdAt: Date.now(), recurringId: r.id
    }, currentUser);
  };
  const postAll = () => window.confirm(t('Post {n} entries for {month}?', { n: due.length, month: fmtMonth(month) })) && due.forEach(post);
  const amountText = (r) => isHidden() ? MASK : r.currency === 'KHR' ? Number(r.amount).toLocaleString() + ' ៛'
    : '$' + Number(r.amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rows = [...(data.recurring || [])].sort((a, b) => (Number(a.day) || 0) - (Number(b.day) || 0));
  return (
    <div className="mt-5">
      <RecordList
        title="Monthly recurring entries" icon={Repeat} canEdit formatMoney={(v) => v}
        rows={rows}
        // the day is kept between 1 and 31 (the server checks this too)
        onSave={(r) => actions.saveRecord('recurring', { ...r, day: Math.min(31, Math.max(1, Math.round(Number(r.day) || 1))) })}
        onDelete={(r) => actions.deleteRecord('recurring', r.id)}
        summary={
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <p className={due.length ? 'text-amber-300' : 'text-slate-400'}>
              {due.length ? t('{n} due to post for {month}.', { n: due.length, month: fmtMonth(month) }) : t('Nothing due to post for {month}.', { month: fmtMonth(month) })}{' '}
              <span className="text-slate-500">{t('Nothing is added to the ledger until you tap Post.')}</span>
            </p>
            {due.length > 1 && <button onClick={postAll} className="px-2.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-semibold">{t('Post all due')}</button>}
          </div>
        }
        fields={[
          { key: 'note', label: 'Description', required: true },
          { key: 'amount', label: 'Amount', type: 'number', required: true, money: true },
          { key: 'currency', label: 'Currency', type: 'select', options: [{ value: 'USD', label: 'USD ($)' }, { value: 'KHR', label: 'KHR (៛)' }] },
          { key: 'type', label: 'Type', type: 'select', options: [{ value: 'expense', label: t('Expense') }, { value: 'income', label: t('Income') }] },
          { key: 'category', label: 'Category', type: 'select', options: [...new Set([...EXPENSE_CATS, ...INCOME_CATS])] },
          { key: 'day', label: 'Day of month', type: 'number', required: true },
          { key: 'memberId', label: 'Person', type: 'select', options: data.users.map((u) => ({ value: u.id, label: u.name })) },
          { key: 'active', label: 'Active', type: 'select', options: [{ value: 'yes', label: t('Yes') }, { value: 'no', label: t('No — paused') }] }
        ]}
        extra={(r) => {
          if (r.active === 'no') return <p className="text-[11px] text-slate-500">{t('Paused')}</p>;
          if (posted(r)) return <p className="text-[11px] text-emerald-300">✓ {t('Posted for {month}', { month: fmtMonth(month) })}</p>;
          if (closed) return <p className="text-[11px] text-slate-500">{t('Month closed')}</p>;
          return dayOf(r) <= todayDay
            ? <button onClick={() => post(r)} className="text-xs px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-semibold">{t('Post {amount} for {date}', { amount: amountText(r), date: fmtDate(dateOf(r)) })}</button>
            : <p className="text-[11px] text-slate-400">{t('Due on {date}', { date: fmtDate(dateOf(r)) })}</p>;
        }}
        emptyText={t('No recurring entries yet. Add school fees, electricity, internet or loan payments once, then post them each month with one tap.')}
      />
    </div>
  );
}

// ---------- monthly Excel summary (Admin / Co-Admin) ----------
function ExcelButton({ data, month }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true);
    setErr('');
    try {
      await downloadMonthWorkbook({
        month, transactions: data.transactions, users: data.users, budgets: data.budgets || {},
        openingBalanceUSD: data.openingBalanceUSD, expenseCats: [...new Set([...EXPENSE_CATS, ...DRIVER_EXPENSE_CATS])],
        accounts: data.accounts || []
      });
    } catch (e) {
      setErr(t('Could not make the Excel file ({msg}).', { msg: e.message }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button onClick={go} disabled={busy} className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30">
        <FileSpreadsheet className="w-3.5 h-3.5" /> {busy ? t('Preparing…') : t('Excel summary')}
      </button>
      {err && <span className="text-[11px] text-rose-300">{err}</span>}
    </>
  );
}

function BudgetPanel({ data, isAdmin, month, formatMoney, visible, inMonth }) {
  const budgets = data.budgets || {};
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({});

  // Add up this month's spending per category, in USD.
  const actual = {};
  for (const tx of visible) {
    if (tx.type === 'expense' && inMonth(tx)) actual[tx.category] = (actual[tx.category] || 0) + entryUSD(tx, data.fxRate);
  }
  const allCats = [...new Set([...EXPENSE_CATS, ...DRIVER_EXPENSE_CATS, ...Object.keys(actual)])];
  const rows = allCats
    .map((c) => ({ c, budget: Number(budgets[c]) || 0, actual: actual[c] || 0 }))
    .filter((r) => r.budget > 0 || r.actual > 0)
    .sort((a, b) => b.actual - a.actual);
  const budgeted = rows.filter((r) => r.budget > 0);
  const totalBudget = budgeted.reduce((s, r) => s + r.budget, 0);
  const totalBudgetedActual = budgeted.reduce((s, r) => s + r.actual, 0);
  const unbudgeted = rows.filter((r) => r.budget === 0).reduce((s, r) => s + r.actual, 0);
  const over = budgeted.filter((r) => r.actual > r.budget);

  const startEdit = () => {
    setDraft(Object.fromEntries(allCats.map((c) => [c, budgets[c] ? String(budgets[c]) : ''])));
    setEditing(true);
  };
  const save = (e) => {
    e.preventDefault();
    // Keep only positive numbers; a blank box means "no budget".
    const clean = {};
    for (const [c, v] of Object.entries(draft)) { const n = parseFloat(v); if (n > 0) clean[c] = n; }
    actions.updateSettings({ budgets: clean });
    setEditing(false);
  };
  // Bar colour: green under 80 %, amber 80–100 %, red over budget.
  const tone = (r) => (r.actual > r.budget ? 'bg-rose-500' : r.actual >= 0.8 * r.budget ? 'bg-amber-400' : 'bg-emerald-500');

  return (
    <div className="mt-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-base flex items-center gap-2">
          <PiggyBank className="w-4 h-4 text-emerald-400" /> {t('Budget vs actual — {month}', { month: fmtMonth(month) })}
        </h2>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!editing && <ExcelButton data={data} month={month} />}
          {isAdmin && !editing && (
            <button onClick={startEdit} className="text-xs px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold">
              {Object.keys(budgets).length ? t('Edit budgets') : t('Set budgets')}
            </button>
          )}
        </div>
      </div>

      {editing ? (
        <form onSubmit={save} className="space-y-2">
          <p className="text-[11px] text-slate-400">{t('Monthly budget per category (USD). Leave blank for no budget.')}</p>
          <div className="grid sm:grid-cols-2 gap-2">
            {allCats.map((c) => (
              <label key={c} className="flex items-center justify-between gap-2 text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5">
                <span>{t(c)}</span>
                <input type="number" step="any" min="0" value={draft[c] ?? ''} onChange={(e) => setDraft({ ...draft, [c]: e.target.value })}
                  className="w-28 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-right" />
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <button className="flex-1 bg-emerald-500 text-slate-950 font-semibold py-2 rounded-lg text-sm">{t('Save budgets')}</button>
            <button type="button" onClick={() => setEditing(false)} className="px-3 py-2 rounded-lg text-sm bg-slate-800">{t('Cancel')}</button>
          </div>
        </form>
      ) : rows.length === 0 ? (
        <p className="text-xs text-slate-500">{isAdmin ? t('No budgets set yet.') : t('Only the Admin can change budgets.')}</p>
      ) : (
        <>
          {budgeted.length > 0 && (
            <p className={'text-xs ' + (over.length ? 'text-rose-300' : 'text-emerald-300')}>
              {over.length ? t('{n} of {total} categories over budget', { n: over.length, total: budgeted.length }) : t('All categories within budget')}
            </p>
          )}
          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.c} className="text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-200">{t(r.c)}</span>
                  <span className="text-slate-300">
                    {formatMoney(r.actual)}
                    {r.budget > 0 && <span className="text-slate-500"> / {formatMoney(r.budget)}</span>}
                    {r.budget > 0 && (
                      <span className={'ml-2 ' + (r.actual > r.budget ? 'text-rose-400' : 'text-slate-400')}>
                        {r.actual > r.budget ? t('Over by {amount}', { amount: formatMoney(r.actual - r.budget) }) : t('Left') + ' ' + formatMoney(r.budget - r.actual)}
                      </span>
                    )}
                  </span>
                </div>
                {r.budget > 0 && (
                  <div className="h-1.5 bg-slate-800 rounded-full mt-1 overflow-hidden">
                    <div className={'h-full ' + tone(r)} style={{ width: Math.min(100, (r.actual / r.budget) * 100) + '%' }} />
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-slate-800 text-xs flex flex-wrap justify-between gap-2 text-slate-300">
            {budgeted.length > 0 && <span>{t('Total budgeted')}: {formatMoney(totalBudgetedActual)} / {formatMoney(totalBudget)}</span>}
            {unbudgeted > 0 && <span className="text-slate-400">{t('Spending with no budget: {amount}', { amount: formatMoney(unbudgeted) })}</span>}
          </div>
        </>
      )}
    </div>
  );
}

// =====================================================================
// Holidays & Sila days. Public holidays come from the year's sub-decree
// (lib/calendar.js); Sila days are calculated from the Khmer lunar calendar.
// Helps the family plan: offerings and temple visits on Sila days; banks and
// offices closed on holidays (get cash and run errands before).
// =====================================================================
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const holidayName = (h) => (getLang() === 'km' ? h.km : h.en);

// Small chip under the name in the header when today is special.
function TodayBadge({ onOpen, birthdays = [] }) {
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
const plansOn = (plans, iso) =>
  plans.filter((p) => p.date === iso).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
// The plans that concern this person: for everyone, for them, or made by them.
const myPlans = (plans, iso, me) =>
  plansOn(plans, iso).filter((p) => !p.forMemberId || p.forMemberId === me.id || p.createdById === me.id);
// Special days + days with plans between two dates, in date order.
function daysBetween(fromIso, toIso, plans, birthdays = []) {
  const byIso = new Map(eventsBetween(fromIso, toIso).map((e) => [e.iso, e]));
  const addDay = (iso) => { if (!byIso.has(iso)) byIso.set(iso, { iso, holiday: null, sila: false, lunar: lunarLabel(iso) }); };
  for (const p of plans) if (p.date >= fromIso && p.date <= toIso) addDay(p.date);
  for (let iso = fromIso; iso <= toIso; iso = addDays(iso, 1)) if (birthdaysOn(birthdays, iso).length) addDay(iso);
  return [...byIso.values()].sort((a, b) => a.iso.localeCompare(b.iso));
}
// One birthday line, e.g. "🎂 Kamror — turns 51".
const BirthdayLines = ({ list, iso }) =>
  birthdaysOn(list, iso).map((b) => (
    <p key={b.id} className="text-xs text-pink-300">🎂 {t('{name} — turns {age}', { name: b.name, age: b.age })}</p>
  ));
// Suggested plans for a Sila day (one tap adds them).
const SILA_SUGGESTIONS = ['Prepare food offerings for monks', 'Go to the pagoda'];

// One line for a day: date, what it is, its plans, and how far away. Tap to open the day.
function EventRow({ e, today, plans = [], birthdays = [], onPick }) {
  const away = Math.round((new Date(e.iso) - new Date(today)) / 86400000);
  const list = plansOn(plans, e.iso);
  return (
    <button type="button" onClick={() => onPick?.(e.iso)}
      className="w-full text-left flex items-start justify-between gap-3 bg-slate-950 border border-slate-800 rounded-xl p-3 hover:border-slate-600">
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-medium">{fmtDate(e.iso)} · {t(WEEKDAYS[new Date(e.iso).getDay()])}</p>
        {e.holiday && (
          <p className="text-xs text-rose-300">
            {holidayName(e.holiday)}{e.holiday.days > 1 ? ' — ' + t('Day {n} of {total}', { n: e.holiday.dayNo, total: e.holiday.days }) : ''}
          </p>
        )}
        {e.sila && <p className="text-xs text-amber-300">{t('Sila day')} · {e.lunar}</p>}
        <BirthdayLines list={birthdays} iso={e.iso} />
        {e.holiday && <p className="text-[11px] text-slate-500">{t('Offices and most banks closed — plan cash and errands ahead.')}</p>}
        {list.map((p) => (
          <p key={p.id} className={'text-xs ' + (p.done ? 'text-slate-500 line-through' : 'text-sky-300')}>
            • {p.time ? p.time + ' ' : ''}{p.title}
          </p>
        ))}
      </div>
      <span className="text-[11px] text-slate-400 shrink-0">
        {away === 0 ? t('Today') : away === 1 ? t('Tomorrow') : away > 1 ? t('in {n} days', { n: away }) : t('{n} days ago', { n: -away })}
      </span>
    </button>
  );
}

// =====================================================================
// Day plan: the chosen day's holiday / Sila day, its plans (tick when
// done), and a form to add one — for everyone or for one person.
// The server checks who may tick or delete (see firestore.rules.template).
// =====================================================================
function DayPlan({ iso, data, currentUser, canManage }) {
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('');
  const [forId, setForId] = useState('');
  const h = holidayOn(iso);
  const sila = isSila(iso);
  const list = plansOn(data.plans, iso);

  const add = (text) => {
    const tt = (text ?? title).trim();
    if (!tt) return;
    actions.saveRecord('plans', {
      date: iso, time, title: tt.slice(0, 120), done: false,
      forMemberId: forId, forName: forId ? data.users.find((u) => u.id === forId)?.name || '' : '',
      createdById: currentUser.id, createdBy: currentUser.name, createdAt: Date.now()
    });
    setTitle('');
    setTime('');
  };
  const canTick = (p) => canManage || p.createdById === currentUser.id || p.forMemberId === currentUser.id;
  const canDelete = (p) => canManage || p.createdById === currentUser.id;
  const remove = (p) => window.confirm(t('Delete plan "{name}"?', { name: p.title })) && actions.deleteRecord('plans', p.id);

  return (
    <div className="bg-slate-950 border border-sky-500/30 rounded-xl p-3 space-y-2">
      <div>
        <p className="text-sm font-semibold">{t('Plan for {date}', { date: fmtDate(iso) })} · {t(WEEKDAYS[new Date(iso).getDay()])}</p>
        <p className="text-[11px] text-slate-400">{lunarLabel(iso)}</p>
        {h && <p className="text-xs text-rose-300">{holidayName(h)}</p>}
        {sila && <p className="text-xs text-amber-300">{t('Sila day')}</p>}
        <BirthdayLines list={data.birthdays} iso={iso} />
      </div>

      {sila && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-slate-400">{t('Suggested for Sila day:')}</span>
          {SILA_SUGGESTIONS.map((s) => (
            <button key={s} type="button" onClick={() => add(t(s))}
              className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">+ {t(s)}</button>
          ))}
        </div>
      )}

      {list.length === 0 && <p className="text-xs text-slate-500">{t('No plans for this day.')}</p>}
      {list.map((p) => (
        <div key={p.id} className="flex items-center justify-between gap-2 text-sm">
          <label className="flex items-start gap-2 min-w-0">
            <input type="checkbox" checked={!!p.done} disabled={!canTick(p)}
              onChange={() => actions.patchRecord('plans', p.id, { done: !p.done })} className="mt-1 accent-emerald-500" />
            <span className="min-w-0">
              <span className={p.done ? 'line-through text-slate-500' : ''}>{p.time ? p.time + ' · ' : ''}{p.title}</span>
              <span className="block text-[11px] text-slate-500">
                {p.forMemberId ? t('For {name}', { name: p.forName }) : t('Everyone')} · {t('by {name}', { name: p.createdBy })}
                {p._pending ? ' · ' + t('not uploaded yet') : ''}
              </span>
            </span>
          </label>
          {canDelete(p) && (
            <button onClick={() => remove(p)} className="p-1 text-slate-500 hover:text-rose-400 shrink-0" title={t('Delete')}><Trash2 className="w-4 h-4" /></button>
          )}
        </div>
      ))}

      <form onSubmit={(e) => { e.preventDefault(); add(); }} className="grid grid-cols-2 gap-2 pt-1">
        <input className={input + ' col-span-2'} placeholder={t('What needs doing?')} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        <input className={input} type="time" value={time} onChange={(e) => setTime(e.target.value)} title={t('Time (optional)')} />
        <select className={input} value={forId} onChange={(e) => setForId(e.target.value)}>
          <option value="">{t('Everyone')}</option>
          {data.users.map((u) => <option key={u.id} value={u.id}>{t('For {name}', { name: u.name })}</option>)}
        </select>
        <button className="col-span-2 bg-sky-500 text-slate-950 font-semibold py-2 rounded-lg text-sm">{t('Add plan')}</button>
      </form>
    </div>
  );
}

function CalendarTab({ month, data, currentUser, canManage }) {
  const today = todayLocal();
  const [sel, setSel] = useState(today); // the day whose plan is shown
  const [y, m] = month.split('-').map(Number);
  const first = month + '-01';
  const daysInMonth = new Date(y, m, 0).getDate();
  const last = month + '-' + String(daysInMonth).padStart(2, '0');
  const upcoming = useMemo(() => daysBetween(today, addDays(today, 30), data.plans, data.birthdays), [today, data.plans, data.birthdays]);
  const monthEvents = useMemo(() => daysBetween(first, last, data.plans, data.birthdays), [first, last, data.plans, data.birthdays]);
  const lead = new Date(y, m - 1, 1).getDay(); // empty boxes before the 1st (week starts Sunday)
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => month + '-' + String(i + 1).padStart(2, '0'))];
  const published = holidaysPublished(y);
  const pick = (iso) => { setSel(iso); document.getElementById('day-plan')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  return (
    <div className="grid lg:grid-cols-3 gap-5">
      {/* today, the chosen day's plan, and the next 30 days */}
      <div className="space-y-3">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-400">{t('Today')} · {fmtDate(today)}</p>
          <p className="text-sm mt-1 leading-relaxed">{lunarFull(today)}</p>
        </div>
        <div id="day-plan" className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
          <h2 className="font-semibold text-base">{t('Day plan')}</h2>
          <DayPlan iso={sel} data={data} currentUser={currentUser} canManage={canManage} />
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
          <h2 className="font-semibold text-base">{t('Coming up (next 30 days)')}</h2>
          {upcoming.length === 0 && <p className="text-xs text-slate-500">{t('Nothing in the next 30 days.')}</p>}
          {upcoming.map((e) => <EventRow key={e.iso} e={e} today={today} plans={data.plans} birthdays={data.birthdays} onPick={pick} />)}
        </div>
        <BirthdaysCard data={data} canManage={canManage} today={today} />
      </div>

      {/* month grid for the month chosen in the header */}
      <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <h2 className="font-semibold text-base flex items-center gap-2"><CalendarDays className="w-4 h-4 text-emerald-400" /> {fmtMonth(month)}</h2>
        <p className="text-[11px] text-slate-400">{t('Tap a day to see or add plans.')}</p>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-slate-400">
          {WEEKDAYS.map((d) => <div key={d}>{t(d)}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((iso, i) => {
            if (!iso) return <div key={'e' + i} />;
            const h = holidayOn(iso), sila = isSila(iso);
            const n = plansOn(data.plans, iso).filter((p) => !p.done).length;
            const bd = birthdaysOn(data.birthdays, iso);
            return (
              <button key={iso} type="button" onClick={() => pick(iso)}
                title={[h && holidayName(h), sila && t('Sila day'), ...bd.map((b) => t('{name} — turns {age}', { name: b.name, age: b.age })), n && t('{n} plans', { n })].filter(Boolean).join(' · ')}
                className={'rounded-lg p-1 min-h-12 text-left border ' +
                  (h ? 'bg-rose-500/15 border-rose-500/40' : 'bg-slate-950 border-slate-800') +
                  (iso === today ? ' ring-2 ring-emerald-400' : '') +
                  (iso === sel ? ' outline outline-2 outline-sky-400' : '')}>
                <div className={'text-xs font-semibold ' + (h ? 'text-rose-300' : 'text-slate-200')}>{Number(iso.slice(8))}</div>
                <div className="text-[9px] text-slate-500 leading-tight">{lunarLabel(iso).split(' ')[0]}</div>
                <div className="flex items-center gap-1 mt-0.5">
                  {sila && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />}
                  {bd.length > 0 && <span className="text-[10px] leading-none">🎂</span>}
                  {n > 0 && <span className="text-[9px] leading-none px-1 rounded bg-sky-500/30 text-sky-200">{n}</span>}
                </div>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
          <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-rose-500/40" /> {t('Public holiday')}</span>
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> {t('Sila day')}</span>
          <span className="flex items-center gap-1"><span className="text-[10px]">🎂</span> {t('Birthday')}</span>
          <span className="flex items-center gap-1"><span className="text-[9px] px-1 rounded bg-sky-500/30 text-sky-200">2</span> {t('Plans not done')}</span>
        </div>
        {!published && (
          <Notice text={t('Public holidays for {year} have not been published yet — only Sila days are shown.', { year: y })} />
        )}
        <div className="space-y-2">
          {monthEvents.length === 0 && <p className="text-xs text-slate-500">{t('Nothing this month.')}</p>}
          {monthEvents.map((e) => <EventRow key={e.iso} e={e} today={today} plans={data.plans} birthdays={data.birthdays} onPick={pick} />)}
        </div>
        {published && (
          <p className="text-[11px] text-slate-500">{t('Holidays: {source}. Dates can change by official announcement.', { source: HOLIDAYS[y].source })}</p>
        )}
      </div>
    </div>
  );
}

// =====================================================================
// Family birthdays: everyone sees them; Admin / Co-Admin add or change them.
// Sorted by whose birthday comes next.
// =====================================================================
function BirthdaysCard({ data, canManage, today }) {
  const rows = [...(data.birthdays || [])]
    .filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.birthDate || ''))
    .sort((a, b) => nextBirthday(a, today).iso.localeCompare(nextBirthday(b, today).iso));
  const away = (iso) => Math.round((new Date(iso) - new Date(today)) / 86400000);
  return (
    <RecordList
      title="Family birthdays" icon={Cake} canEdit={canManage} formatMoney={(v) => v}
      rows={rows}
      onSave={(r) => actions.saveRecord('birthdays', r)} onDelete={(r) => actions.deleteRecord('birthdays', r.id)}
      fields={[
        { key: 'name', label: 'Name', required: true },
        { key: 'birthDate', label: 'Date of birth', type: 'date', required: true }
      ]}
      extra={(b) => {
        const nx = nextBirthday(b, today);
        const d = away(nx.iso);
        return (
          <p className="text-xs text-pink-300 pt-1">
            🎂 {t('Next: {date} · turns {age} · {when}', {
              date: fmtDate(nx.iso), age: nx.age,
              when: d === 0 ? t('Today') : d === 1 ? t('Tomorrow') : t('in {n} days', { n: d })
            })}
          </p>
        );
      }}
      emptyText={t('No birthdays added yet.')}
    />
  );
}

// =====================================================================
// Reminder pop-up when the app is opened: today's and TOMORROW's Sila day,
// public holiday and unfinished plans (so there is a day to prepare).
// Shown once each time the app is opened (per day); the header badge stays.
// =====================================================================
function OpenAlert({ data, currentUser, onGo }) {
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
function PrivacyButtons() {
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
function LangSwitch() {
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
let installPrompt = null;
const installListeners = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    installListeners.forEach((fn) => fn(true));
  });
}
function InstallButton() {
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
function Centered({ children }) {
  return <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">{children}</div>;
}
function Logo() {
  return (
    <div className="text-center space-y-1">
      <div className="h-12 w-12 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 font-bold text-lg">1354</div>
      <h1 className="text-xl font-bold">{t('Family Treasury & Fleet')}</h1>
      <div className="flex justify-center pt-1"><LangSwitch /></div>
    </div>
  );
}
function Card({ label, value, sub, tone = 'text-white' }) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
      <p className="text-xs text-slate-400">{label}</p>
      <p className={'text-xl font-bold mt-1 ' + tone}>{value}</p>
      <p className="text-xs text-slate-400 mt-1">{sub}</p>
    </div>
  );
}
function Panel({ children }) {
  return <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4">{children}</div>;
}
function Notice({ text, onClose }) {
  return (
    <div className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 flex justify-between gap-2">
      <span>{text}</span>
      {onClose && <button onClick={onClose} className="text-amber-300">✕</button>}
    </div>
  );
}
