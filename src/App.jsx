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
  ArrowRightLeft, ScanLine, Settings, Download, Upload, Building2, CloudOff, Mail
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
import { readText, parseReceipt, parseDocument } from './lib/ocr.js';
import RecordList from './components/RecordList.jsx';

// Categories offered in the entry form.
const INCOME_CATS = ['Salary', 'Side Income / Bonus', 'Reimbursement', 'Rental Income', 'Interest / Dividends', 'Other Income'];
const EXPENSE_CATS = ['Groceries & Dining', 'Fuel & EV Charging', 'Car Maintenance', 'Kids & Schooling', 'Bills & Utilities', 'Property & Home', 'Health', 'Insurance', 'Tax', 'Other'];
const DRIVER_EXPENSE_CATS = ['Fuel & EV Charging', 'Car Maintenance', 'Parking & Tolls', 'Other'];
const TRANSFER_CAT = 'Float / Advance';

const input = 'w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm';
const signOut = () => fbSignOut(auth);

export default function App() {
  // Step 1: who is signed in? Step 2: are they in the household?
  const { ready, user } = useAuthUser();
  const membership = useMembership(user);

  if (!ready) return <Centered><p className="text-slate-400 text-sm">Loading…</p></Centered>;
  if (!user) return <AuthScreen />;
  if (membership.status === 'loading') return <Centered><p className="text-slate-400 text-sm">Checking your access…</p></Centered>;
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

  const isDriver = member.role === 'Driver';
  const isAdmin = member.role === 'Admin';
  const canManage = !isDriver; // Admin or Co-Admin

  // If the current tab isn't allowed for this role, fall back to the first allowed one.
  useEffect(() => {
    if (!tabsFor(member).includes(tab)) setTab(tabsFor(member)[0]);
  }, [member, tab]);

  const formatMoney = (usd) => {
    const v = Number(usd) || 0;
    if (displayCurrency === 'KHR') return Math.round(v * data.fxRate).toLocaleString() + ' ៛';
    const s = '$' + Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return v < 0 ? '-' + s : s;
  };

  if (!loaded) return <Centered><p className="text-slate-400 text-sm">Loading household…</p></Centered>;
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
      'auth/invalid-credential': 'Wrong email or password.',
      'auth/wrong-password': 'Wrong email or password.',
      'auth/user-not-found': 'No account with that email — tap "New here? Create an account".',
      'auth/email-already-in-use': 'That email already has an account — sign in instead.',
      'auth/weak-password': 'Password must be at least 6 characters.',
      'auth/invalid-email': 'That email address is not valid.',
      'auth/missing-password': 'Type your password.',
      'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
      'auth/network-request-failed': 'No internet connection. Check your signal and try again.',
      'auth/user-disabled': 'This account has been switched off. Ask the family Admin.',
      'auth/operation-not-allowed': 'This sign-in method is not switched on yet. Try "Continue with Google", or ask the Admin to turn it on.',
      'auth/configuration-not-found': 'Sign-in is not set up yet. The Admin needs to turn it on in Firebase.',
      'auth/unauthorized-domain': 'This web address is not yet allowed to sign in. The Admin needs to add it in Firebase.',
      'auth/popup-closed-by-user': 'The Google window was closed before signing in. Try again.',
      'auth/cancelled-popup-request': 'Sign-in was interrupted. Try again.',
      'auth/account-exists-with-different-credential': 'This email already signs in another way — try the other button.'
    })[e.code] || 'Sign-in did not work' + (e.code ? ' (' + e.code.replace('auth/', '') + ')' : '') + '. Please try again.';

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
    if (!email.trim()) return setMsg('Type your email first, then tap "Forgot password".');
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setMsg('Password reset email sent to ' + email.trim() + '.');
    } catch (ex) {
      setMsg(friendly(ex));
    }
  };

  return (
    <Centered>
      <Panel>
        <Logo />
        <button onClick={google} className="w-full bg-white text-slate-900 font-semibold py-3 rounded-xl text-sm">
          Continue with Google
        </button>
        <div className="flex items-center gap-2 text-[11px] text-slate-500"><span className="flex-1 border-t border-slate-800" />or<span className="flex-1 border-t border-slate-800" /></div>
        <form onSubmit={submit} className="space-y-3">
          <input className={input} type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input className={input} type="password" autoComplete={mode === 'create' ? 'new-password' : 'current-password'} placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <button disabled={busy} className="w-full bg-emerald-500 text-slate-950 font-semibold py-3 rounded-xl text-sm">
            {mode === 'create' ? 'Create account' : 'Sign in with email'}
          </button>
        </form>
        {msg && <Notice text={msg} />}
        <div className="flex justify-between text-[11px]">
          <button onClick={() => setMode(mode === 'create' ? 'signin' : 'create')} className="text-emerald-400 underline">
            {mode === 'create' ? 'I already have an account' : 'New here? Create an account'}
          </button>
          {mode === 'signin' && <button onClick={reset} className="text-slate-400 underline">Forgot password</button>}
        </div>
        <p className="text-[11px] text-center text-slate-500">After signing in for the first time, the family Admin must approve you.</p>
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
    if (!name.trim()) return setErr('Enter your name.');
    setBusy(true);
    try {
      // Refresh the sign-in token so a just-confirmed email counts.
      await user.reload();
      await user.getIdToken(true);
      await actions.createHousehold(user, name.trim());
    } catch (ex) {
      setErr(
        ex.code !== 'permission-denied' ? ex.message
          : !auth.currentUser?.emailVerified ? 'Confirm your email first (we sent a link to ' + user.email + '), then tap Create again.'
          : 'Only the owner account can create the household.'
      );
      setBusy(false);
    }
  };
  return (
    <Centered>
      <Panel>
        <Logo />
        <p className="text-sm text-center text-slate-300">Welcome. Set up the family household — you will be its Admin.</p>
        <form onSubmit={go} className="space-y-3">
          <input className={input} placeholder="Your name as the family sees it" value={name} onChange={(e) => setName(e.target.value)} />
          <button disabled={busy} className="w-full bg-emerald-500 text-slate-950 font-semibold py-3 rounded-xl text-sm">Create household</button>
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
    if (!name.trim()) return setErr('Enter your name.');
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
              Request sent as <strong>{request.name}</strong>. Ask the family Admin to approve you in Users &amp; Roles.
              This page opens the app by itself once you are approved.
            </p>
            <button onClick={() => actions.cancelJoin(user)} className="w-full text-xs text-slate-400 underline">Cancel request</button>
          </>
        ) : (
          <form onSubmit={send} className="space-y-3">
            <p className="text-sm text-center text-slate-300">You are signed in but not yet part of the household.</p>
            <input className={input} placeholder="Your name as the family knows you" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="w-full bg-emerald-500 text-slate-950 font-semibold py-3 rounded-xl text-sm">Ask to join</button>
          </form>
        )}
        {err && <Notice text={err} />}
        {!user.emailVerified && user.email && (
          <div className="space-y-1">
            <p className="text-[11px] text-amber-300 flex items-center gap-1"><Mail className="w-3.5 h-3.5" /> Please confirm your email — we sent a link to {user.email}.</p>
            <button onClick={recheck} className="text-[11px] text-emerald-400 underline">I have confirmed my email</button>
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
      {email ? 'Signed in as ' + email + ' · ' : ''}
      <button onClick={signOut} className="underline">Sign out</button>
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
    const isIn = (t) => t.type === 'income' || (isDriver && t.type === 'transfer');
    const isOut = (t) => t.type === 'expense';
    const monthIn = sum(m.filter(isIn));
    const monthOut = sum(m.filter(isOut));
    const opening = isDriver ? 0 : data.openingBalanceUSD;
    const balance = opening + sum(toDate.filter(isIn)) - sum(toDate.filter(isOut));

    // Household only: how much float drivers still hold (given − spent by them).
    let floatHeld = 0;
    if (!isDriver) {
      const driverIds = new Set(data.users.filter((u) => u.role === 'Driver').map((u) => u.id));
      floatHeld =
        sum(toDate.filter((t) => t.type === 'transfer' && driverIds.has(t.memberId))) -
        sum(toDate.filter((t) => t.type === 'expense' && driverIds.has(t.memberId)));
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
    { id: 'fleet', label: 'Fleet & Road Tax', icon: Car },
    { id: 'insurance', label: 'Insurance', icon: Shield },
    { id: 'investments', label: 'Investments', icon: TrendingUp },
    { id: 'property', label: 'Property & Trips', icon: Home },
    { id: 'vault', label: 'Documents', icon: Camera },
    { id: 'users', label: 'Users & Roles', icon: Users },
    { id: 'settings', label: 'Settings & Backup', icon: Settings }
  ].filter((n) => tabsFor(currentUser).includes(n.id));

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-16">
      {/* ---------- header ---------- */}
      <header className="sticky top-0 z-30 bg-slate-900/90 backdrop-blur border-b border-slate-800">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 font-bold">1354</div>
            <div>
              <h1 className="font-bold text-base sm:text-lg">Family Treasury &amp; Fleet</h1>
              <p className="text-xs text-slate-400">{currentUser.name} · {currentUser.role}{currentUser.vehiclePlate ? ' · ' + currentUser.vehiclePlate : ''}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs" title="Month shown" />
            <div className="flex items-center bg-slate-800 rounded-lg p-1 border border-slate-700 text-xs">
              {['USD', 'KHR'].map((c) => (
                <button key={c} onClick={() => setDisplayCurrency(c)}
                  className={'px-2.5 py-1 rounded-md font-medium ' + (displayCurrency === c ? 'bg-emerald-500 text-slate-950' : 'text-slate-300')}>
                  {c}
                </button>
              ))}
            </div>
            <button onClick={signOut} className="flex items-center gap-1.5 text-xs bg-slate-800 border border-slate-700 px-3 py-1.5 rounded-lg">
              <LogOut className="w-3.5 h-3.5 text-rose-400" /> Sign out
            </button>
          </div>
        </div>
        {taxDueSoon.length > 0 && (
          <div className="bg-amber-500/15 border-t border-amber-500/30 px-4 py-2 text-xs text-amber-200">
            <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                Road tax not yet marked paid:{' '}
                {taxDueSoon.map((v) => {
                  const d = daysUntil(v.taxDue);
                  return <strong key={v.id} className="mr-2">{v.plate} (due {fmtDate(v.taxDue)}{d < 0 ? ', ' + -d + ' days overdue' : ''})</strong>;
                })}
              </span>
              <button onClick={() => setTab('fleet')} className="underline font-semibold text-amber-300">Open Fleet</button>
            </div>
          </div>
        )}
      </header>

      {offline && (
        <div className="bg-slate-800 border-b border-slate-700 px-4 py-1.5 text-xs text-slate-300 flex items-center justify-center gap-2">
          <CloudOff className="w-3.5 h-3.5" /> Offline — you can keep working; changes upload when the signal returns.
        </div>
      )}
      {notice && (
        <div className="max-w-6xl mx-auto px-4 pt-4">
          <Notice text={notice} onClose={() => setNotice('')} />
        </div>
      )}

      {/* ---------- summary cards for the chosen month ---------- */}
      <section className="max-w-6xl mx-auto px-4 pt-5 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card label={(isDriver ? 'Money in' : 'Income') + ' — ' + fmtMonth(month)} value={formatMoney(figures.monthIn)} tone="text-emerald-400"
          sub={isDriver ? 'Floats received + other income' : data.monthlyIncomeUSD ? 'Expected ' + formatMoney(data.monthlyIncomeUSD) + '/mo' : 'Set expected income in Settings'} />
        <Card label={'Spending — ' + fmtMonth(month)} value={formatMoney(figures.monthOut)} tone="text-rose-400" sub={figures.count + ' expense entries'} />
        <Card label={isDriver ? 'Float left (to month end)' : 'Cash balance (to month end)'} value={formatMoney(figures.balance)}
          tone={figures.balance >= 0 ? 'text-sky-400' : 'text-amber-400'}
          sub={isDriver ? 'Received minus spent' : 'Opening + income − spending' + (figures.floatHeld ? ' · drivers hold ' + formatMoney(figures.floatHeld) : '')} />
        {isAdmin ? (
          <Card label="Investments" value={formatMoney(totalPortfolio)} sub={data.investments.length + ' holdings'} />
        ) : isDriver ? (
          <Card label="Assigned vehicle" value={currentUser.vehiclePlate || '—'} sub={myCar ? myCar.model : 'Not in Fleet list'} />
        ) : (
          <Card label="Annual insurance" value={formatMoney(annualInsurance)} sub={formatMoney(annualInsurance / 12) + '/mo to set aside'} />
        )}
      </section>

      {/* ---------- tabs ---------- */}
      <nav className="max-w-6xl mx-auto px-4 mt-5 flex gap-2 overflow-x-auto pb-2">
        {nav.map(({ id, label, icon: Icon }) => (
          <button key={id} onClick={() => setTab(id)}
            className={'flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium whitespace-nowrap border ' + (tab === id ? 'bg-emerald-500 text-slate-950 border-emerald-400' : 'bg-slate-900 text-slate-300 border-slate-800')}>
            <Icon className="w-4 h-4" /> {label}
          </button>
        ))}
      </nav>

      <main className="max-w-6xl mx-auto px-4 mt-4">
        {tab === 'spending' && <SpendingTab {...props} visible={visible} inMonth={inMonth} />}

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
              { key: 'notes', label: 'Notes', wide: true }
            ]}
            extra={(v) => <VehicleStatus v={v} canManage={canManage} />}
            emptyText={isDriver ? 'Your vehicle has not been added yet — ask the Admin.' : 'No vehicles yet. Tap Add.'}
          />
        )}

        {tab === 'insurance' && (
          <RecordList
            title="Insurance Policies" icon={Shield} formatMoney={formatMoney} canEdit={canManage}
            rows={data.insurances} onSave={(r) => actions.saveRecord('insurances', r)} onDelete={(r) => actions.deleteRecord('insurances', r.id)}
            summary={<p className="text-xs text-slate-400">Total {formatMoney(annualInsurance)}/yr · {formatMoney(annualInsurance / 12)}/mo to set aside ·{' '}
              {data.insurances.filter((p) => { const d = daysUntil(p.renewal); return d !== null && d <= 60; }).length} renewing within 60 days</p>}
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
function SpendingTab({ data, currentUser, isDriver, canManage, month, formatMoney, visible, inMonth }) {
  const types = isDriver ? ['expense', 'transfer'] : ['income', 'expense', 'transfer'];
  const [type, setType] = useState('expense');
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [date, setDate] = useState(todayLocal());
  const cats = type === 'income' ? INCOME_CATS : isDriver ? DRIVER_EXPENSE_CATS : EXPENSE_CATS;
  const [category, setCategory] = useState(cats[0]);
  const others = data.users.filter((u) => u.id !== currentUser.id);
  const [toMember, setToMember] = useState(others[0]?.id || '');
  const [ocr, setOcr] = useState({ busy: false, msg: '' });

  const switchType = (t) => {
    setType(t);
    setCategory(t === 'income' ? INCOME_CATS[0] : t === 'expense' ? (isDriver ? DRIVER_EXPENSE_CATS : EXPENSE_CATS)[0] : TRANSFER_CAT);
  };

  // Read a receipt photo. Only fills the amount when a "Total" line is found.
  const scan = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setOcr({ busy: true, msg: 'Reading receipt… (first scan downloads the reader, needs internet)' });
    try {
      const r = parseReceipt(await readText(file));
      setNote(r.merchant);
      if (r.amount != null) setAmount(String(r.amount));
      if (r.currency) setCurrency(r.currency);
      setOcr({
        busy: false,
        msg: r.amount != null
          ? 'Found total ' + r.amount + (r.currency ? ' ' + r.currency : ' — currency not shown, please check') + '. Check before saving.'
          : 'No "Total" line found — please type the amount.'
      });
    } catch {
      setOcr({ busy: false, msg: 'Could not read the photo — please type it in.' });
    }
  };

  const save = (e) => {
    e.preventDefault();
    const num = parseFloat(amount);
    if (!note.trim() || !(num > 0) || !date) return;
    // Transfers belong to the person RECEIVING the float.
    const member = type === 'transfer' && !isDriver ? data.users.find((u) => u.id === toMember) : currentUser;
    if (!member) return;
    // memberId = whose entry it is; enteredById = who typed it (the server checks both).
    actions.saveRecord('transactions', {
      type, date, category: type === 'transfer' ? TRANSFER_CAT : category, note: note.trim(),
      amount: num, currency, fxRate: data.fxRate, memberId: member.id, member: member.name,
      enteredById: currentUser.id, enteredBy: currentUser.name, createdAt: Date.now()
    });
    setNote('');
    setAmount('');
    setOcr({ busy: false, msg: '' });
  };

  const remove = (t) => {
    if (window.confirm('Delete "' + t.note + '" (' + fmtDate(t.date) + ')? This cannot be undone.')) {
      actions.deleteRecord('transactions', t.id);
    }
  };

  // Chosen month only, newest first.
  const rows = visible.filter(inMonth).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  const label = { income: '+ Income', expense: '− Expense', transfer: isDriver ? 'Float received' : 'Transfer / Float' };
  const colour = { income: 'bg-emerald-500 text-slate-950', expense: 'bg-rose-500 text-white', transfer: 'bg-sky-500 text-slate-950' };

  return (
    <div className="grid lg:grid-cols-3 gap-5">
      <form onSubmit={save} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 h-fit">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-base flex items-center gap-2"><Plus className="w-4 h-4 text-emerald-400" /> Log entry</h2>
          <label className="cursor-pointer inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30">
            <ScanLine className="w-3.5 h-3.5" /> {ocr.busy ? 'Reading…' : 'Scan receipt'}
            <input type="file" accept="image/*" onChange={scan} disabled={ocr.busy} className="hidden" />
          </label>
        </div>
        {ocr.msg && <p className="text-[11px] text-sky-300 bg-sky-500/10 border border-sky-500/20 rounded-lg px-2.5 py-1.5">{ocr.msg}</p>}

        <div className={'grid gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 ' + (types.length === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
          {types.map((t) => (
            <button key={t} type="button" onClick={() => switchType(t)}
              className={'py-2 rounded-lg text-xs font-semibold ' + (type === t ? colour[t] : 'text-slate-400')}>
              {label[t]}
            </button>
          ))}
        </div>
        {type === 'transfer' && (
          <p className="text-[11px] text-slate-400">
            {isDriver ? 'Money the family gave you to spend (fuel, trips).' : 'Money handed to a family member. Not income or spending — their expenses are counted when they log them.'}
          </p>
        )}
        {type === 'transfer' && !isDriver && (
          <select className={input} value={toMember} onChange={(e) => setToMember(e.target.value)}>
            {others.length === 0 && <option value="">Add another user first</option>}
            {others.map((u) => <option key={u.id} value={u.id}>To {u.name} ({u.role})</option>)}
          </select>
        )}
        <input className={input} placeholder={type === 'income' ? 'Source (e.g. November salary)' : 'Description (e.g. EV charge)'} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <input className={input} type="number" step="any" min="0" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <select className={input} value={currency} onChange={(e) => setCurrency(e.target.value)}>
            <option value="USD">USD ($)</option>
            <option value="KHR">KHR (៛)</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input className={input} type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
          {type !== 'transfer' ? (
            <select className={input} value={category} onChange={(e) => setCategory(e.target.value)}>
              {cats.map((c) => <option key={c}>{c}</option>)}
            </select>
          ) : (
            <div className={input + ' text-slate-400'}>{TRANSFER_CAT}</div>
          )}
        </div>
        <button className={'w-full font-semibold py-2.5 rounded-xl text-sm ' + colour[type]}>Save</button>
        <p className="text-[11px] text-slate-500">KHR is converted at today's rate (1 USD = {data.fxRate.toLocaleString()} ៛) and that rate is kept with the entry.</p>
      </form>

      <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
        <h2 className="font-semibold text-base mb-2">{isDriver ? 'My entries' : 'Household ledger'} — {fmtMonth(month)}</h2>
        {rows.length === 0 && <p className="text-xs text-slate-500">No entries in {fmtMonth(month)}.</p>}
        {rows.map((t) => {
          const Icon = t.type === 'income' ? ArrowUpCircle : t.type === 'transfer' ? ArrowRightLeft : ArrowDownCircle;
          const tone = t.type === 'income' ? 'text-emerald-400' : t.type === 'transfer' ? 'text-sky-400' : 'text-rose-400';
          const sign = t.type === 'expense' ? '−' : t.type === 'income' ? '+' : isDriver ? '+' : '→';
          return (
            <div key={t.id} className="flex items-center justify-between gap-3 bg-slate-950 border border-slate-800 rounded-xl p-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className={'w-4 h-4 shrink-0 ' + tone} />
                <div className="min-w-0">
                  <p className="font-medium text-sm truncate">{t.note}</p>
                  <p className="text-xs text-slate-400">
                    {fmtDate(t.date)} · {t.category} · <span className="text-emerald-400">{t.type === 'transfer' ? 'to ' : ''}{t.member}</span>
                    {t.enteredBy && t.enteredBy !== t.member ? ' · by ' + t.enteredBy : ''}
                    {t._pending && <span className="text-amber-300"> · not uploaded yet</span>}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="text-right">
                  <p className={'font-semibold text-sm ' + tone}>
                    {sign}{t.currency === 'KHR' ? t.amount.toLocaleString() + ' ៛' : '$' + t.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                  {t.currency !== displayCurrencyOf(formatMoney) && <p className="text-xs text-slate-400">≈ {formatMoney(entryUSD(t, data.fxRate))}</p>}
                </div>
                {(canManage || t.enteredById === currentUser.id) && (
                  <button onClick={() => remove(t)} className="text-slate-500 hover:text-rose-400 p-1" title="Delete"><Trash2 className="w-4 h-4" /></button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
// Small trick: which currency is the display set to? (formatMoney(0) starts with "$" for USD)
const displayCurrencyOf = (formatMoney) => (formatMoney(0).startsWith('$') ? 'USD' : 'KHR');

// Road-tax status under each vehicle card. Marking paid asks for the real
// receipt number (it can be left blank) — the app no longer invents one.
function VehicleStatus({ v, canManage }) {
  const toggle = () => {
    if (!v.taxPaid) {
      const receipt = window.prompt('Road tax receipt number for ' + v.plate + ' (leave blank if you do not have it):', v.taxReceiptNo || '');
      if (receipt === null) return; // cancelled
      actions.patchRecord('vehicles', v.id, { taxPaid: true, taxReceiptNo: receipt.trim() });
    } else if (window.confirm('Mark road tax for ' + v.plate + ' as NOT paid?')) {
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
        {v.taxPaid ? 'Road tax ' + (v.taxYear || '') + ' paid' + (v.taxReceiptNo ? '' : ' (no receipt no.)') : canManage ? 'Mark road tax paid' : 'Road tax not paid'}
      </button>
      {kmLeft !== null && (
        <span className={'text-xs ' + (kmLeft <= 500 ? 'text-amber-300' : 'text-slate-400')}>
          {kmLeft > 0 ? kmLeft.toLocaleString() + ' km to service' : 'Service overdue by ' + (-kmLeft).toLocaleString() + ' km'}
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
      Total {formatMoney(total)} · weighted rate {avg.toFixed(2)}% · about {formatMoney((base * avg) / 100)}/yr simple interest ·{' '}
      {maturing.length} maturing within 90 days
    </p>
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
    setOcr({ busy: true, msg: 'Reading document…' });
    try {
      const d = parseDocument(await readText(file));
      setTitle(d.title);
      if (d.plate) setCat('Road Tax');
      setRef(d.ref);
      setOcr({ busy: false, msg: (d.plate ? 'Plate ' + d.plate + '. ' : '') + (d.ref ? 'Ref ' + d.ref + '. ' : 'No reference found. ') + 'Check before saving.' });
    } catch {
      setOcr({ busy: false, msg: 'Could not read the photo — please type it in.' });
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
  const remove = (it) => window.confirm('Delete "' + it.title + '"?') && actions.deleteRecord('vaultItems', it.id);

  return (
    <div className="grid lg:grid-cols-3 gap-5">
      <form onSubmit={save} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 h-fit">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-base flex items-center gap-2"><Camera className="w-4 h-4 text-emerald-400" /> Add document</h2>
          <label className="cursor-pointer inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30">
            <ScanLine className="w-3.5 h-3.5" /> {ocr.busy ? 'Reading…' : 'Scan photo'}
            <input type="file" accept="image/*" onChange={scan} disabled={ocr.busy} className="hidden" />
          </label>
        </div>
        {ocr.msg && <p className="text-[11px] text-sky-300 bg-sky-500/10 border border-sky-500/20 rounded-lg px-2.5 py-1.5">{ocr.msg}</p>}
        <input className={input} placeholder="Title (e.g. Road tax sticker 2AB-1234)" value={title} onChange={(e) => setTitle(e.target.value)} />
        <select className={input} value={cat} onChange={(e) => setCat(e.target.value)}>
          {['Road Tax', 'Insurance', 'Property Deed / Tax', 'Vehicle Registration', 'Other'].map((c) => <option key={c}>{c}</option>)}
        </select>
        <input className={input} placeholder="Receipt / policy reference (optional)" value={ref} onChange={(e) => setRef(e.target.value)} />
        <button className="w-full bg-emerald-500 text-slate-950 font-semibold py-2.5 rounded-xl text-sm">Save</button>
        <p className="text-[11px] text-slate-500">The photo is read for text only and is not saved — keep the original document.</p>
      </form>
      <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
        <h2 className="font-semibold text-base mb-2">Receipts, stickers &amp; policies</h2>
        {data.vaultItems.length === 0 && <p className="text-xs text-slate-500">Nothing recorded yet.</p>}
        {data.vaultItems.map((it) => (
          <div key={it.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <FileText className="w-5 h-5 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <p className="font-medium text-sm truncate">{it.title}</p>
                <p className="text-xs text-slate-400">{it.category} · Ref: {it.ref || 'not recorded'} · {it.uploadedBy} · {fmtDate(it.date)}</p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button onClick={canManage ? () => toggleChecked(it) : undefined} disabled={!canManage}
                title={it.verified ? 'Checked by ' + it.verifiedBy : canManage ? 'Tap after checking the original' : ''}
                className={'text-xs px-2.5 py-1 rounded-full ' + (it.verified ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400')}>
                {it.verified ? 'Checked' : 'Not checked'}
              </button>
              {(canManage || it.uploadedById === currentUser.id) && (
                <button onClick={() => remove(it)} className="p-1 text-slate-500 hover:text-rose-400"><Trash2 className="w-4 h-4" /></button>
              )}
            </div>
          </div>
        ))}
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
    if (isOwner(u) && role !== 'Admin') return alert('The household owner always stays Admin.');
    actions.patchRecord('members', u.id, { role });
  };
  const remove = (u) => {
    if (u.id === currentUser.id || isOwner(u)) return alert('The owner and yourself cannot be removed.');
    if (window.confirm('Remove ' + u.name + ' from the household? They lose access at once. Their past entries stay.')) {
      actions.deleteRecord('members', u.id);
    }
  };

  return (
    <div className="grid lg:grid-cols-3 gap-5">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 h-fit">
        <h2 className="font-semibold text-base flex items-center gap-2"><UserPlus className="w-4 h-4 text-emerald-400" /> Waiting to join</h2>
        <p className="text-[11px] text-slate-400">To add someone: send them the app link. They sign in (Google or email) and tap "Ask to join". Check the email is really theirs before approving.</p>
        {data.joinRequests.length === 0 && <p className="text-xs text-slate-500">No requests.</p>}
        {data.joinRequests.map((r) => {
          const c = { role: 'Driver', plate: '', ...choice[r.id] };
          return (
            <div key={r.id} className="bg-slate-950 border border-amber-500/30 rounded-xl p-3 space-y-2">
              <p className="text-sm font-semibold">{r.name}</p>
              <p className="text-xs text-slate-400 break-all">{r.email || 'no email'} {r.emailVerified ? '· verified' : '· email NOT verified'}</p>
              <div className="grid grid-cols-2 gap-2">
                <select className={input} value={c.role} onChange={(e) => pick(r.id, { role: e.target.value })}>
                  {Object.keys(ROLE_TABS).map((x) => <option key={x}>{x}</option>)}
                </select>
                <select className={input} value={c.plate} onChange={(e) => pick(r.id, { plate: e.target.value })}>
                  <option value="">No vehicle</option>
                  {plates.map((p) => <option key={p}>{p}</option>)}
                </select>
              </div>
              <div className="flex gap-2">
                <button onClick={() => actions.approve(r, c.role, c.plate)} className="flex-1 bg-emerald-500 text-slate-950 font-semibold py-2 rounded-lg text-xs">Approve as {c.role}</button>
                <button onClick={() => window.confirm('Reject ' + r.name + '?') && actions.deleteRecord('joinRequests', r.id)} className="px-3 py-2 rounded-lg text-xs bg-slate-800">Reject</button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
        <h2 className="font-semibold text-base flex items-center gap-2 mb-2"><KeyRound className="w-4 h-4 text-emerald-400" /> People &amp; permissions</h2>
        {data.users.map((u) => (
          <div key={u.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold text-sm">
                {u.name} {u.id === currentUser.id && <span className="text-[11px] text-emerald-400">(you)</span>}
                {isOwner(u) && <span className="text-[11px] text-sky-400"> owner</span>}
              </p>
              <p className="text-xs text-slate-400 mt-0.5 break-all">{u.email}</p>
              <p className="text-xs text-slate-500">Can open: {tabsFor(u).join(', ')}</p>
            </div>
            <div className="flex items-center gap-2">
              <select value={u.role} onChange={(e) => changeRole(u, e.target.value)} className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs">
                {Object.keys(ROLE_TABS).map((r) => <option key={r}>{r}</option>)}
              </select>
              <select value={u.vehiclePlate || ''} onChange={(e) => actions.patchRecord('members', u.id, { vehiclePlate: e.target.value })} className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs">
                <option value="">No vehicle</option>
                {[...new Set([...plates, u.vehiclePlate].filter(Boolean))].map((p) => <option key={p}>{p}</option>)}
              </select>
              <button onClick={() => remove(u)} className="p-1.5 text-slate-500 hover:text-rose-400" title="Remove"><Trash2 className="w-4 h-4" /></button>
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
    if (!(f > 0)) return setMsg('Exchange rate must be above zero.');
    actions.updateSettings({ fxRate: f, openingBalanceUSD: isNaN(o) ? 0 : o, monthlyIncomeUSD: isNaN(b) ? 0 : b });
    setMsg('Saved for the whole family. New entries use the new rate; past entries keep their own rate.');
  };

  const backup = () => {
    const strip = (rows) => rows.map(({ _pending, ...r }) => r);
    const out = { exportedAt: new Date().toISOString(), fxRate: data.fxRate, openingBalanceUSD: data.openingBalanceUSD,
      monthlyIncomeUSD: data.monthlyIncomeUSD, users: strip(data.users) };
    for (const k of ['transactions', 'vehicles', 'insurances', 'investments', 'properties', 'trips', 'vaultItems']) out[k] = strip(data[k]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
    a.download = 'family-treasury-backup-' + todayLocal() + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
    setMsg('Backup downloaded. Keep it private — it contains all your figures.');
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
    if (!raw) return setMsg('No old data with people in it was found on this phone.');
    try { await prepare(raw); } catch { setMsg('Could not read the old data on this phone.'); }
  };
  const fromFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { await prepare(JSON.parse(await file.text())); } catch { setMsg('That file is not a valid backup.'); }
  };
  const runImport = async () => {
    const memberMap = Object.fromEntries(Object.entries(map).map(([oldId, mid]) => [oldId, data.users.find((u) => u.id === mid) || null]));
    const n = ['transactions', 'vehicles', 'insurances', 'investments', 'properties', 'trips', 'vaultItems'].reduce((s, k) => s + incoming[k].length, 0);
    if (!window.confirm('Copy ' + n + ' records into the shared household? Importing the same data again overwrites, it does not duplicate.')) return;
    setBusy(true);
    try {
      const r = await actions.importAll(incoming, memberMap);
      setMsg('Imported ' + r.written + ' records.' + (r.skipped.length ? ' Skipped ' + r.skipped.length + ' entries with no amount or date: ' + r.skipped.join('; ') : ''));
      setIncoming(null);
    } catch (ex) {
      setMsg('Import stopped: ' + (ex.code === 'permission-denied' ? 'the server refused one of the records.' : ex.message) + ' Nothing after that point was copied.');
    } finally {
      setBusy(false);
    }
  };
  const clearOld = () => {
    if (window.confirm('Delete the OLD phone-only copy from this phone? Only do this after checking the import.')) {
      OLD_KEYS.forEach((k) => localStorage.removeItem(k));
      setMsg('Old phone-only copy removed from this phone.');
    }
  };

  return (
    <div className="grid lg:grid-cols-2 gap-5">
      <form onSubmit={saveSettings} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 h-fit">
        <h2 className="font-semibold text-base flex items-center gap-2"><Settings className="w-4 h-4 text-emerald-400" /> Household settings</h2>
        <label className="block text-xs text-slate-400">Exchange rate (KHR per 1 USD)
          <input className={input + ' mt-1'} type="number" step="any" value={fx} onChange={(e) => setFx(e.target.value)} /></label>
        <label className="block text-xs text-slate-400">Opening cash balance (USD) — cash on hand before the first entry
          <input className={input + ' mt-1'} type="number" step="any" value={opening} onChange={(e) => setOpening(e.target.value)} /></label>
        <label className="block text-xs text-slate-400">Expected monthly income (USD) — for comparison only
          <input className={input + ' mt-1'} type="number" step="any" value={base} onChange={(e) => setBase(e.target.value)} /></label>
        <button className="w-full bg-emerald-500 text-slate-950 font-semibold py-2.5 rounded-xl text-sm">Save settings</button>
        <p className="text-[11px] text-slate-500">Currently: 1 USD = {data.fxRate.toLocaleString()} ៛ · opening {formatMoney(data.openingBalanceUSD)}</p>
      </form>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <h2 className="font-semibold text-base flex items-center gap-2"><Download className="w-4 h-4 text-emerald-400" /> Backup &amp; import</h2>
        <p className="text-xs text-slate-400">The shared copy lives in Firebase. A backup file is an extra copy for your records.</p>
        <button onClick={backup} className="w-full flex items-center justify-center gap-2 bg-sky-500 text-slate-950 font-semibold py-2.5 rounded-xl text-sm">
          <Download className="w-4 h-4" /> Download backup
        </button>

        {!incoming && (
          <>
            {hasOldPhoneData && (
              <button onClick={fromPhone} className="w-full flex items-center justify-center gap-2 bg-amber-500 text-slate-950 font-semibold py-2.5 rounded-xl text-sm">
                <Upload className="w-4 h-4" /> Import the old data saved on this phone
              </button>
            )}
            <label className="w-full flex items-center justify-center gap-2 bg-slate-800 border border-slate-700 font-semibold py-2.5 rounded-xl text-sm cursor-pointer">
              <Upload className="w-4 h-4" /> Import a backup file
              <input type="file" accept="application/json,.json" onChange={fromFile} className="hidden" />
            </label>
            {hasOldPhoneData && <button onClick={clearOld} className="w-full text-xs text-rose-400 underline">Remove old phone-only copy</button>}
          </>
        )}

        {incoming && (
          <div className="bg-slate-950 border border-amber-500/40 rounded-xl p-3 space-y-2">
            <p className="text-xs text-slate-300">
              Found {incoming.transactions.length} entries, {incoming.vehicles.length} vehicles, {incoming.insurances.length} policies,{' '}
              {incoming.investments.length} investments, {incoming.vaultItems.length} documents.
            </p>
            <p className="text-[11px] text-slate-400">Match each old person to a household member (approve them first). Unmatched entries are still imported, visible to Admins only.</p>
            {incoming.users.map((u) => (
              <label key={u.id} className="flex items-center justify-between gap-2 text-xs">
                <span>{u.name} <span className="text-slate-500">({u.role})</span></span>
                <select value={map[u.id] || ''} onChange={(e) => setMap({ ...map, [u.id]: e.target.value })} className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1">
                  <option value="">— not matched —</option>
                  {data.users.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
            ))}
            <div className="flex gap-2 pt-1">
              <button disabled={busy} onClick={runImport} className="flex-1 bg-emerald-500 text-slate-950 font-semibold py-2 rounded-lg text-xs">{busy ? 'Importing…' : 'Import'}</button>
              <button onClick={() => setIncoming(null)} className="px-3 py-2 rounded-lg text-xs bg-slate-800">Cancel</button>
            </div>
          </div>
        )}
        {msg && <Notice text={msg} onClose={() => setMsg('')} />}
      </div>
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
      <h1 className="text-xl font-bold">Family Treasury &amp; Fleet</h1>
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
