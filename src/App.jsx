// =====================================================================
// App.jsx — the frame of the app: sign-in check, the header, summary
// cards and tabs. Each tab lives in its own file:
//   screens/Spending.jsx   Income & Spending (entry form, ledger, budgets,
//                          accounts, month close, recurring)
//   screens/History.jsx    History & Search, driver floats, change history
//   screens/Calendar.jsx   Calendar & Day Plan
//   screens/NetWorth.jsx   Net Worth (Admin)   screens/Vault.jsx  Documents
//   screens/Users.jsx      Users & Roles       screens/Settings.jsx  Settings
//   screens/Auth.jsx       sign-in and joining
//   ui/shared.jsx          pieces used by several screens
// Fleet, Insurance, Investments and Property are short lists and stay here.
// Live data and saving: lib/sync.js (Firestore). Who may do what is
// enforced on the server by firestore.rules — the app only mirrors it.
// Dates, money and old-data upgrade: lib/data.js. Receipt reading: lib/ocr.js.
// =====================================================================
import React, { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { Wallet, Car, Shield, TrendingUp, Home, Plane, Camera, CheckCircle2, AlertTriangle, Users, Settings, Building2, CloudOff, CalendarDays, BarChart3, Scale, ListChecks, ChevronLeft, ChevronRight, ShoppingCart, Target } from 'lucide-react';
import { auth } from './lib/firebase.js';
import { useAuthUser, useMembership, useHousehold, actions, onSyncError, setProblemContext, logProblem } from './lib/sync.js';
import { tabsFor, thisMonth, todayLocal, fmtDate, fmtMonth, daysUntil, entryUSD } from './lib/data.js';
import { t, useLang } from './lib/i18n.js';
import RecordList from './components/RecordList.jsx';
import { useHidden, MASK, useLockMinutes, useIdleSignOut } from './lib/privacy.js';
import { isFloatGiven, isFloatReturn } from './lib/floats.js';
import { personBalance, familyBalance, balancesByPerson } from './lib/balances.js';
import { budgetAlerts } from './lib/budgetAlerts.js';
import { AuthScreen, CreateHousehold, JoinScreen, SignOutLink } from './screens/Auth.jsx';
import { GoalBar, GoalsTab } from './screens/Goals.jsx';
import { LockScreen } from './ui/Lock.jsx';
import { useFingerprint, lockNow } from './lib/fingerprint.js';
import { refreshPush } from './lib/push.js';
import { useAskedChime, unlockAudio } from './lib/chime.js';
// the ring and chimes can be heard after the first tap (phones keep web apps silent until then)
unlockAudio();
import { useUpdateReady, updateNow } from './lib/update.js';
import { CallLayer } from './ui/CallLayer.jsx';
import { CallFamily } from './screens/CallFamily.jsx';
import { PhoneCall, Eye, EyeOff } from 'lucide-react';
import { MissedCalls } from './ui/MissedCalls.jsx';
import { BankPie } from './ui/BankPie.jsx';
import { MaturityAgeing } from './ui/MaturityAgeing.jsx';
import { InvestmentFiles } from './ui/InvestmentFiles.jsx';
import { round2, investmentTotals, maturityFigures, daysToMaturity, remindNow, interestRecorded, interestStatus, afterPayment, dueAtMaturity, isStock, filterKey, filterGroups, stockStatus, stockTotals } from './lib/investments.js';
import { useStockPrices } from './lib/prices.js';
import { AccountsPanel, BudgetPanel, MonthClosePanel, RecurringPanel, SpendingTab } from './screens/Spending.jsx';
// Tabs that are opened less often are loaded only when first opened, so
// the app starts faster. (Income & Spending, the first screen, loads at once.)
// Screens load on demand. After a new version is published, a phone that
// still shows the old page asks for screen files that no longer exist; then
// reload once (at most every 30 seconds) to get the new version, instead of
// showing an error.
const loadOrReload = (load) => load().catch((err) => {
  const last = Number(sessionStorage.getItem('family_1354_reloaded_at')) || 0;
  if (Date.now() - last > 30000) {
    sessionStorage.setItem('family_1354_reloaded_at', String(Date.now()));
    window.location.reload();
    return new Promise(() => {}); // wait for the reload
  }
  throw err;
});
const pick = (load, name) => lazy(() => loadOrReload(load).then((m) => ({ default: m[name] })));
const loadHistory = () => import('./screens/History.jsx');
const HistoryTab = pick(loadHistory, 'HistoryTab');
const ChangeHistory = pick(loadHistory, 'ChangeHistory');
const ScanAccuracy = pick(loadHistory, 'ScanAccuracy');
const FloatStatement = pick(loadHistory, 'FloatStatement');
const CalendarTab = pick(() => import('./screens/Calendar.jsx'), 'CalendarTab');
const ShoppingTab = pick(() => import('./screens/Shopping.jsx'), 'ShoppingTab');
const GuideTab = pick(() => import('./screens/Guide.jsx'), 'GuideTab');
const NetWorthTab = pick(() => import('./screens/NetWorth.jsx'), 'NetWorthTab');
const SettingsTab = pick(() => import('./screens/Settings.jsx'), 'SettingsTab');
const UsersTab = pick(() => import('./screens/Users.jsx'), 'UsersTab');
const VaultTab = pick(() => import('./screens/Vault.jsx'), 'VaultTab');
import { Card, Centered, Notice, OpenAlert, Panel, TodayBadge, TAB_LABELS, signOut } from './ui/shared.jsx';
// "Mine / Everyone" for the Ledger and History lists (Admin, Co-Admin).
function ScopeSwitch({ scope, setScope }) {
  return (
    <div className="inline-flex rounded-full border border-slate-700 bg-slate-950 p-0.5 text-xs" role="group" aria-label={t('Whose entries')}>
      {[['me', 'Mine'], ['all', 'Everyone']].map(([id, label]) => (
        <button key={id} type="button" aria-pressed={scope === id} onClick={() => setScope(id)}
          className={'px-3 py-1 rounded-full font-semibold ' + (scope === id ? 'bg-emerald-500 text-slate-950' : 'text-slate-300')}>{t(label)}</button>
      ))}
    </div>
  );
}

// The one rule for sensitive screens: amounts open hidden, one tap shows them.
function PeekButton({ shown, onClick, hiddenText = 'Amounts are hidden — tap to show' }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={shown}
      className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 py-2.5 text-sm font-semibold mb-4">
      {shown ? <EyeOff className="w-4 h-4 text-amber-400" /> : <Eye className="w-4 h-4 text-emerald-400" />}
      {shown ? t('Hide the amounts') : t(hiddenText)}
    </button>
  );
}

// The boxes about interest and maturity: for deposits and bonds, not for US stocks.
const notStock = (r) => !isStock(r);

// Securities firms in Cambodia (names as on the CSX member list and the SERC list of
// licensed firms, read 21-Dec-2026). A broker not on the list: choose Other.
const BROKERS = [
  { value: '', label: '— choose —' },
  'ACLEDA Securities Plc.',
  'Cambodia Securities Plc.',
  'Campu Securities Plc.',
  'Canadia Securities Co., Ltd.',
  'Golden Fortune (Cambodia) Securities Plc.',
  'RHB Securities (Cambodia) Plc.',
  'Royal Group Securities Plc.',
  'SBI Royal Securities Plc.',
  'Yuanta Securities (Cambodia) Plc.',
  'Other (write the name in Notes)'
];

// Investments: the buttons that narrow the list to deposits or to one stock exchange.
// Shown only when there is more than one group. The totals and charts stay for everything.
function InvestmentFilter({ list, value, onChange }) {
  const groups = filterGroups(list);
  if (groups.length < 2) return null;
  return (
    <div className="flex flex-wrap gap-1.5 pt-1" role="group" aria-label={t('Show')} data-inv-filter>
      {['all', ...groups].map((k) => (
        <button key={k} type="button" onClick={() => onChange(k)} aria-pressed={value === k}
          className={'text-xs px-2.5 py-1 rounded-full border ' + (value === k ? 'bg-emerald-500 text-slate-950 border-emerald-500 font-semibold' : 'border-slate-700 text-slate-300')}>
          {k === 'all' ? t('All') : t(k)} ({k === 'all' ? list.length : list.filter((i) => filterKey(i) === k).length})
        </button>
      ))}
    </div>
  );
}

// Where the family's deposits and bonds are held: the drop-down list on the Investments form.
// Short everyday name first, registered name in brackets. The first line (empty) = not chosen yet.
// An investment saved earlier with another name keeps it (RecordList adds it to the list).
const ISSUERS = [
  { value: '', label: '— choose —' },
  'ABA Bank (Advanced Bank of Asia Limited)',
  'ACLEDA Bank Plc.',
  'AMK Microfinance Institution Plc.',
  'Chief (Cambodia) Commercial Bank Plc.',
  'Hattha Bank Plc.',
  'J Trust Royal Bank Plc.',
  'KB PRASAC Bank Plc.',
  'LOLC (Cambodia) Plc.',
  'Wing Bank (Cambodia) Plc.',
  'Botum Sakor Energy Co., Ltd. (bond)',
  'Other (write the name in Notes)'
];

const FAMILY_VIEW = false; // Home: family balance switch (off for privacy)
import { BalanceCard, BudgetAlertStrip, ToBuyStrip, GoalsStrip, PeopleBalances, ServiceGrid, RecentList, BottomBar, MoreScreen, Avatar } from './screens/Home.jsx';

// Screens that show one chosen month (they get the ‹ month › switcher).
const MONTH_TABS = ['spending', 'history', 'calendar', 'networth'];
// '2026-11' moved by n months: shiftMonth('2026-12', 1) = '2027-01'.
const shiftMonth = (ym, n) => {
  const d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
};

export default function App() {
  // A newer version was published: the Update bar (lib/update.js).
  const updateReady = useUpdateReady();
  return (
    <>
      {updateReady && (
        <div className="fixed top-0 inset-x-0 z-[70] bg-emerald-500 text-slate-950 px-4 pb-2.5 flex items-center gap-3 text-sm shadow-lg" role="alert"
          // an installed iPhone / iPad app draws under the clock and battery: keep the bar below them
          style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.625rem)' }}>
          <span className="flex-1 font-medium">{t('New version ready')}</span>
          <button type="button" onClick={updateNow} className="shrink-0 bg-slate-950 text-emerald-300 font-semibold rounded-lg px-3 py-1.5 text-xs">{t('Update')}</button>
        </div>
      )}
      <AppBody />
    </>
  );
}

function AppBody() {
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
  // a chime when someone asks me to buy something while the app is open
  useAskedChime(loaded ? data.shopping : null, member?.id);
  const [notice, setNotice] = useState('');
  useEffect(() => onSyncError(setNotice), []);
  // Crashes in the app itself also go to the Admin's problem log
  // (the message and the file / line only).
  useEffect(() => {
    const onError = (e) => {
      if (/ResizeObserver/.test(e.message || '')) return; // harmless browser noise
      logProblem((e.message || 'error') + (e.filename ? ' @ ' + e.filename.split('/').pop() + ':' + e.lineno : ''), 'crash');
    };
    const onReject = (e) => logProblem('Unhandled: ' + (e.reason?.message || String(e.reason)), 'crash');
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onReject);
    return () => { window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onReject); };
  }, []);

  // 'home' and 'more' are open to everyone; the other tabs depend on the role.
  const [tab, setTabState] = useState('home');
  // the problem log notes who and which screen (no data)
  useEffect(() => { setProblemContext(member, tab); }, [member, tab]);
  // Changing screen adds a step to the browser history, so the phone's
  // Back button returns to the previous screen instead of leaving the app.
  const setTab = (id) => {
    if (id === tab) return;
    window.history.pushState({ tab: id }, '');
    setTabState(id);
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    // Opened from a phone notification (?go=shopping): start on that screen.
    const go = new URLSearchParams(window.location.search).get('go');
    window.history.replaceState({ tab: 'home' }, '', go ? '/' : undefined);
    if (go) { window.history.pushState({ tab: go }, ''); setTabState(go); }
    const back = (e) => setTabState(e.state?.tab || 'home');
    window.addEventListener('popstate', back);
    // Notification tapped while the app was already open: switch screen.
    const fromNote = (e) => { if (e.data?.go) { window.history.pushState({ tab: e.data.go }, ''); setTabState(e.data.go); } };
    navigator.serviceWorker?.addEventListener('message', fromNote);
    return () => { window.removeEventListener('popstate', back); navigator.serviceWorker?.removeEventListener('message', fromNote); };
  }, []);
  // Google sometimes changes a phone's notification address: keep it saved.
  useEffect(() => { if (member?.id) refreshPush(member.id).catch(() => {}); }, [member?.id]);
  const [displayCurrency, setDisplayCurrency] = useState('USD');
  const [month, setMonth] = useState(thisMonth());
  // Privacy on this phone: hide amounts, and sign out after X idle minutes.
  const hidden = useHidden();
  const lockMin = useLockMinutes();
  const signedInAt = Date.parse(auth.currentUser?.metadata?.lastSignInTime || '') || 0;
  // With fingerprint unlock on this phone, being idle LOCKS the app (the
  // phone's fingerprint / face opens it again); otherwise it signs out.
  const fp = useFingerprint();
  useIdleSignOut(lockMin, signedInAt, fp.enabled ? lockNow : signOut);

  const isDriver = member.role === 'Driver';
  const isAdmin = member.role === 'Admin';
  const canManage = !isDriver; // Admin or Co-Admin

  // If the current tab isn't allowed for this role, fall back to the first allowed one.
  useEffect(() => {
    if (!['home', 'more', 'guide'].includes(tab) && !tabsFor(member).includes(tab)) setTabState('home');
  }, [member, tab]);

  const formatMoney = (usd) => {
    // Hidden: keep the currency sign so the screen still makes sense.
    if (hidden) return displayCurrency === 'KHR' ? MASK + ' ៛' : '$' + MASK;
    const v = Number(usd) || 0;
    if (displayCurrency === 'KHR') return Math.round(v * data.fxRate).toLocaleString() + ' ៛';
    const s = '$' + Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return v < 0 ? '-' + s : s;
  };

  if (fp.locked) return <LockScreen name={member.name} />;
  if (!loaded) return <Centered><p className="text-slate-400 text-sm">{t('Loading household…')}</p></Centered>;
  return (
    <Main
      {...{ data, currentUser: member, isDriver, isAdmin, canManage, tab, setTab, displayCurrency,
        setDisplayCurrency, month, setMonth, formatMoney, notice, setNotice, offline }}
    />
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
  // Privacy (Admin / Co-Admin): the Ledger and History open on "Mine" — entries in my name or
  // typed by me — and show the whole family's only after a tap on "Everyone". Not remembered:
  // every time the app opens it is back on "Mine". Totals such as budgets still count everyone.
  const [scope, setScope] = useState('me'); // 'me' | 'all'
  // latest stock prices, asked for only while the Investments screen is open
  const stockPrices = useStockPrices(tab === 'investments' && canManage ? data.investments : []);
  const [invFilter, setInvFilter] = useState('all'); // Investments list: 'all', deposits, or one stock exchange
  const listed = useMemo(
    () => (isDriver || scope === 'all' ? visible : visible.filter((t) => t.memberId === currentUser.id || t.enteredById === currentUser.id)),
    [visible, isDriver, scope, currentUser.id]
  );
  const scopeSwitch = canManage ? <ScopeSwitch scope={scope} setScope={setScope} /> : null;
  // Privacy: Investments, Savings goals and the family totals under the Ledger (budgets, accounts,
  // month close, recurring) open hidden. "peekTab" = the screen whose amounts were asked for;
  // leaving that screen hides them again.
  const [peekTab, setPeekTab] = useState('');
  const peek = peekTab === tab;
  if (peekTab && !peek) setPeekTab(''); // moved to another screen: forget it, so coming back opens hidden again
  const peekMoney = peek ? formatMoney : () => MASK;
  const togglePeek = () => setPeekTab(peek ? '' : tab);
  // The entry being corrected (opened from the ledger or from search).
  const [editTx, setEditTx] = useState(null);
  // Managers may edit any entry; anyone may edit what they typed in their
  // own name within 24 hours (the server checks the same thing).
  // A closed month cannot be changed by anyone until the Admin reopens it.
  const isLocked = (iso) => !!(data.lockedMonths || {})[(iso || '').slice(0, 7)];
  const canEditTx = (x) => !isLocked(x.date) && (canManage
    || (x.enteredById === currentUser.id && x.memberId === currentUser.id && typeof x.createdAt === 'number' && Date.now() - x.createdAt < 86400000));
  const startEdit = (x) => { setMonth((x.date || '').slice(0, 7) || month); setEditTx(x); setTab('spending'); };
  // A quick action from Home (expense / income / scan / transfer) opens the
  // entry form already set up for it. n changes on every tap.
  const [quick, setQuick] = useState(null);
  const doQuick = (kind, note = '') => { setEditTx(null); setQuick({ kind, note, n: Date.now() }); setTab('spending'); };
  const types = isDriver ? ['expense', 'transfer'] : ['income', 'expense', 'transfer'];

  const usd = (t) => entryUSD(t, data.fxRate);
  const inMonth = (t) => (t.date || '').slice(0, 7) === month;
  const upToMonthEnd = (t) => (t.date || '').slice(0, 7) <= month;
  const sum = (list) => list.reduce((s, t) => s + usd(t), 0);

  // ---------- the month's numbers ----------
  // Every person has their own cash balance (lib/balances.js): their own
  // income and spending, plus transfers handed to them, minus transfers
  // they handed on. Admin and Co-Admin can switch the card to the whole
  // family. Family view: transfers (floats to a driver) are money moving
  // inside the family, so they are NOT income and NOT spending; what the
  // driver spends from the float is counted once, as an expense.
  const [view, setView] = useState('me'); // 'me' | 'family'
  // 06-Dec-2026: the Family view (family total + everyone's balance) was taken off Home for
  // privacy, for every profile. Home shows only the person's own balance and entries.
  // Set FAMILY_VIEW to true to bring the "My balance / Family" switch back.
  const showFamily = FAMILY_VIEW && canManage && view === 'family';
  // Recent entries on Home follow the same switch: "Me" = entries in my name
  // or typed by me (e.g. cash I handed to someone); "Family" = everyone's.
  const recent = useMemo(() => [...visible]
    .filter((t) => showFamily || t.memberId === currentUser.id || t.enteredById === currentUser.id)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 5), [visible, showFamily, currentUser.id]);
  const figures = useMemo(() => {
    const end = month + '-31'; // "up to the end of the month" (a string compare)
    const fx = data.fxRate;
    const openings = data.openingByMember || {};
    if (!showFamily) {
      const p = personBalance(visible, currentUser.id, openings[currentUser.id], end, month, fx);
      const count = visible.filter((t) => inMonth(t) && t.type === 'expense' && t.memberId === currentUser.id).length;
      return { monthIn: p.monthIn, monthOut: p.monthOut, net: p.monthIn - p.monthOut, balance: p.balance, floatHeld: 0, count };
    }
    const m = visible.filter(inMonth);
    const toDate = visible.filter(upToMonthEnd);
    const monthIn = sum(m.filter((t) => t.type === 'income'));
    const monthOut = sum(m.filter((t) => t.type === 'expense'));
    const balance = familyBalance(visible, data.openingBalanceUSD, openings, end, fx);
    // how much float drivers still hold (given − spent − handed back)
    const driverIds = new Set(data.users.filter((u) => u.role === 'Driver').map((u) => u.id));
    const floatHeld =
      sum(toDate.filter((t) => isFloatGiven(t) && driverIds.has(t.memberId))) -
      sum(toDate.filter((t) => t.type === 'expense' && driverIds.has(t.memberId))) -
      sum(toDate.filter((t) => isFloatReturn(t) && driverIds.has(t.memberId)));
    return { monthIn, monthOut, net: monthIn - monthOut, balance, floatHeld, count: m.filter((t) => t.type === 'expense').length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, month, showFamily, currentUser.id, data.openingBalanceUSD, data.openingByMember, data.fxRate, data.users]);
  // Budgets at 80 % or more this month (Admin / Co-Admin only; drivers have no budgets).
  const alerts = useMemo(() => (canManage ? budgetAlerts(visible, data.budgets, month, data.fxRate, todayLocal()) : []),
    [canManage, visible, data.budgets, month, data.fxRate]);
  // Open the Income & Spending screen and bring the budget panel into view.
  // (the panel appears a moment after the screen opens, so try a few times)
  const openBudgets = () => {
    setTab('spending');
    setPeekTab('spending'); // the budget panel is among the hidden family totals: show them
    let tries = 0;
    const scroll = () => {
      const el = document.getElementById('budget-panel');
      if (el) el.scrollIntoView({ block: 'start' });
      else if (tries++ < 30) setTimeout(scroll, 100);
    };
    setTimeout(scroll, 150);
  };
  // Family view: everyone's balance, so the Admin can see who holds what.
  const people = useMemo(() => (showFamily ? balancesByPerson(data, month + '-31', month) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showFamily, month, data.transactions, data.users, data.openingByMember, data.openingBalanceUSD, data.fxRate]);

  // ---------- road tax reminder (from each vehicle's own due date) ----------
  const myVehicles = isDriver ? data.vehicles.filter((v) => v.plate === currentUser.vehiclePlate) : data.vehicles;
  const taxDueSoon = myVehicles.filter((v) => !v.taxPaid && daysUntil(v.taxDue) !== null && daysUntil(v.taxDue) <= 30);

  const totalPortfolio = data.investments.reduce((s, i) => s + (Number(i.principalUSD) || 0), 0);
  const annualInsurance = data.insurances.reduce((s, p) => s + (Number(p.premiumUSD) || 0), 0);
  const myCar = data.vehicles.find((v) => v.plate === currentUser.vehiclePlate);

  const nav = [
    { id: 'spending', label: 'Income & Spending', icon: Wallet },
    { id: 'history', label: 'History & Search', icon: BarChart3 },
    { id: 'shopping', label: 'To buy', icon: ShoppingCart },
    { id: 'calls', label: 'Call family', icon: PhoneCall },
    { id: 'goals', label: 'Savings goals', icon: Target },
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
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-28">
      <OpenAlert data={data} currentUser={currentUser} onGo={setTab} />
      {/* in-app voice / video calls: ringing and call screens (lib/calls.js) */}
      <CallLayer currentUser={currentUser} users={data.users} />
      {/* ---------- header: greeting on Home, back arrow + title elsewhere ---------- */}
      <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur border-b border-slate-900" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className={(tab === 'home' || tab === 'more' ? 'max-w-3xl' : 'max-w-6xl') + ' mx-auto px-4 py-3 flex items-center justify-between gap-3'}>
          {tab === 'home' ? (
            <div className="flex items-center gap-3 min-w-0">
              <Avatar name={currentUser.name} />
              <div className="min-w-0">
                <p className="text-[11px] text-slate-400">{t('Family Treasury & Fleet')}</p>
                <h1 className="font-semibold text-sm truncate">{t('Hello, {name}', { name: currentUser.name })}</h1>
                <TodayBadge onOpen={() => setTab('calendar')} birthdays={data.birthdays} />
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <button type="button" onClick={() => window.history.back()} className="p-1.5 -ml-1.5 rounded-full bg-slate-900 border border-slate-800" title={t('Back')}>
                <ChevronLeft className="w-5 h-5" />
              </button>
              <h1 className="font-semibold text-base truncate">{tab === 'more' ? t('More') : t(TAB_LABELS[tab] || '')}</h1>
            </div>
          )}
          {MONTH_TABS.includes(tab) ? (
            // Screens that show one month get their own month switcher: ‹ Nov 2026 ›.
            // (Tap the name to jump to any month, past or future.)
            <div className="flex items-center gap-1 shrink-0 bg-slate-900 border border-slate-800 rounded-full px-1 py-0.5 text-xs">
              <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} className="p-1" title={t('Previous month')}><ChevronLeft className="w-4 h-4" /></button>
              <label className="relative cursor-pointer font-semibold whitespace-nowrap">
                {fmtMonth(month)}
                <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)}
                  className="absolute inset-0 opacity-0 cursor-pointer" title={t('Month shown')} />
              </label>
              <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} className="p-1" title={t('Next month')}><ChevronRight className="w-4 h-4" /></button>
            </div>
          ) : (
            <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 font-bold text-[11px] shrink-0">1354</div>
          )}
        </div>
      </header>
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

      {/* ---------- Home: balance card, quick actions, services, latest entries ---------- */}
      {tab === 'home' && (
        <div className="max-w-3xl mx-auto px-4 pt-4 space-y-4">
          <BalanceCard {...{ figures, isDriver, month, setMonth, displayCurrency, setDisplayCurrency, formatMoney, types, view, setView }} canSwitch={FAMILY_VIEW && canManage} onQuick={doQuick} />
          {people && <PeopleBalances {...people} formatMoney={formatMoney} />}
          <MissedCalls currentUser={currentUser} users={data.users} />
          <ToBuyStrip list={data.shopping} meId={currentUser.id} onOpen={() => setTab('shopping')} />
          {canManage && <BudgetAlertStrip alerts={alerts} formatMoney={formatMoney} onOpen={openBudgets} />}
          {canManage && <GoalsStrip goals={data.goals} formatMoney={() => MASK} today={todayLocal()} onOpen={() => setTab('goals')} GoalBar={GoalBar} />}
          <ServiceGrid nav={nav} go={setTab} />
          {canManage ? (
            <Card label={t('Investments')} value={t('{n} holdings', { n: data.investments.length })} sub={t('Open Investments to see the amounts')} />
          ) : isDriver ? (
            <Card label={t('Assigned vehicle')} value={currentUser.vehiclePlate || '—'} sub={myCar ? myCar.model : t('Not in Fleet list')} />
          ) : (
            <Card label={t('Annual insurance')} value={formatMoney(annualInsurance)} sub={t('{amount}/mo to set aside', { amount: formatMoney(annualInsurance / 12) })} />
          )}
          <RecentList rows={recent} data={data} isDriver={isDriver} formatMoney={formatMoney} go={setTab} family={showFamily} />
          {isAdmin && <SetupChecklist data={data} setTab={setTab} />}
        </div>
      )}
      {tab === 'more' && <div className="px-4 pt-4"><MoreScreen nav={nav} go={setTab} currentUser={currentUser} /></div>}

      <main className="max-w-6xl mx-auto px-4 mt-4">
        <Suspense fallback={<p className="text-xs text-slate-500 py-6 text-center">{t('Loading…')}</p>}>
        {tab === 'spending' && <SpendingTab {...props} quick={quick} visible={visible} listed={listed} scopeSwitch={scopeSwitch} everyone={scope === 'all'} inMonth={inMonth} editTx={editTx} setEditTx={setEditTx} canEditTx={canEditTx} isLocked={isLocked} />}
        {tab === 'spending' && canManage && <div className="mt-5"><PeekButton shown={peek} onClick={togglePeek} hiddenText="Family totals are hidden (budgets, accounts, month close) — tap to show" /></div>}
        {tab === 'spending' && canManage && peek && <BudgetPanel {...props} visible={visible} inMonth={inMonth} />}
        {tab === 'spending' && canManage && peek && <AccountsPanel data={data} month={month} currentUser={currentUser} isLocked={isLocked} />}
        {tab === 'spending' && canManage && peek && <MonthClosePanel data={data} month={month} currentUser={currentUser} isAdmin={isAdmin} />}
        {tab === 'spending' && canManage && peek && <RecurringPanel data={data} currentUser={currentUser} />}
        {tab === 'history' && <HistoryTab data={data} isDriver={isDriver} visible={listed} scopeSwitch={scopeSwitch} month={month} formatMoney={formatMoney} canEditTx={canEditTx} startEdit={startEdit} />}
        {tab === 'history' && <FloatStatement data={data} currentUser={currentUser} isDriver={isDriver} month={month} formatMoney={formatMoney} isLocked={isLocked} />}
        {tab === 'history' && canManage && <ScanAccuracy data={data} month={month} />}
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

        {tab === 'investments' && canManage && <PeekButton shown={peek} onClick={togglePeek} />}
        {tab === 'investments' && canManage && (
          <RecordList
            title="Investments & Reserves" icon={TrendingUp} formatMoney={peekMoney} canEdit
            rows={data.investments.filter((i) => invFilter === 'all' || filterKey(i) === invFilter).sort((a, b) => String(a.maturity || '9999').localeCompare(String(b.maturity || '9999')))}
            onSave={(r) => actions.saveRecord('investments', r)} onDelete={(r) => actions.deleteInvestment(r)}
            summary={<>
              <InvestmentSummary list={data.investments} formatMoney={peekMoney} />
              <StockSummary list={data.investments} prices={stockPrices} formatMoney={peekMoney} />
              <InvestmentFilter list={data.investments} value={invFilter} onChange={setInvFilter} />
            </>}
            footer={<InvestmentCharts list={data.investments} formatMoney={peekMoney} />}
            preview={(d) => !isStock(d) && <InterestPreview draft={d} formatMoney={formatMoney} />}
            extra={(r) => (<>
              <InvestmentFigures inv={r} formatMoney={peekMoney} currentUser={currentUser} fxRate={data.fxRate} />
              <StockFigures inv={r} prices={stockPrices} formatMoney={peekMoney} />
              <InvestmentFiles inv={r} currentUser={currentUser} locked={!peek} />
            </>)}
            fields={[
              { key: 'name', label: 'Certificate Number', labelFor: (r) => isStock(r) && t('Stock name (e.g. Apple)'), required: true },
              { key: 'category', label: 'Type', type: 'select', options: ['Fixed Deposit', 'Bond', 'Savings', 'CSX Equity', 'US Stock', 'Other'] },
              { key: 'symbol', label: 'Stock symbol (e.g. AAPL)', upper: true, required: true, when: isStock },
              { key: 'exchange', label: 'Stock exchange', type: 'select', options: [{ value: '', label: '— choose —' }, 'CSX', 'Nasdaq', 'NYSE', 'Other exchange'], when: isStock },
              { key: 'broker', label: 'Broker', type: 'select', options: BROKERS, when: isStock },
              { key: 'shares', label: 'Number of shares', type: 'number', when: isStock },
              { key: 'priceUSD', label: 'Price per share now (USD), if not automatic', type: 'usd', when: isStock },
              { key: 'institution', label: 'Bank / issuer', type: 'select', options: ISSUERS, when: notStock },
              { key: 'principalUSD', label: 'Principal (USD)', labelFor: (r) => isStock(r) && t('Amount invested (USD)'), type: 'usd' },
              { key: 'ratePct', label: 'Rate % p.a.', type: 'number', when: notStock },
              { key: 'taxPct', label: 'Tax on interest %', type: 'number', when: notStock },
              { key: 'start', label: 'Start date', labelFor: (r) => isStock(r) && t('Purchase date'), type: 'date' },
              { key: 'maturity', label: 'Maturity date', type: 'date', when: notStock },
              { key: 'atMaturity', label: 'At maturity', type: 'select', options: ['Close', 'Auto-renew'], when: notStock },
              { key: 'interestPaid', label: 'Interest paid', type: 'select', options: [{ value: '', label: 'Automatic (monthly for Chief Bank and the Botum Sakor bond)' }, 'At the end of the term', 'Monthly'], when: notStock },
              { key: 'interestPaidTo', label: 'Interest recorded in the ledger up to (monthly only)', type: 'date', when: notStock },
              { key: 'remindDays', label: 'Remind me', type: 'select', options: ['30', '7', '14', '60'].map((n) => ({ value: n, label: t('{n} days before', { n }) })), when: notStock },
              { key: 'account', label: 'Account (last digits)' },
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

        {tab === 'goals' && canManage && <PeekButton shown={peek} onClick={togglePeek} />}
        {tab === 'goals' && canManage && <GoalsTab data={data} currentUser={currentUser} formatMoney={peekMoney} />}
        {tab === 'guide' && <GuideTab />}
        {tab === 'calls' && <CallFamily data={data} currentUser={currentUser} />}
        {tab === 'shopping' && <ShoppingTab data={data} currentUser={currentUser} canManage={canManage} onLogSpending={(note) => doQuick('expense', note)} />}
        {tab === 'calendar' && <CalendarTab month={month} onMonth={(n) => setMonth(shiftMonth(month, n))} data={data} currentUser={currentUser} canManage={canManage} />}
        {tab === 'vault' && <VaultTab {...props} />}
        {tab === 'users' && isAdmin && <UsersTab {...props} />}
        {tab === 'settings' && isAdmin && <SettingsTab {...props} />}
        </Suspense>
      </main>
      <BottomBar tab={tab} go={setTab} onAdd={() => doQuick('expense')} />
    </div>
  );
}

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
// The list's totals: principal, weighted rate, interest to maturity before and
// after tax, and what comes back at maturity (lib/investments.js).
// In the Investments form, above Save: the net interest income worked out from what is typed
// so far (principal × rate × term, less tax on the interest). Not a box to fill in — it is
// always calculated, so it can never disagree with the principal, rate, tax and dates.
function InterestPreview({ draft, formatMoney }) {
  const f = maturityFigures(draft);
  return (
    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs" role="status" aria-label={t('Interest receivable')}>
      <p className="text-slate-400">{t('Interest receivable')}</p>
      {f ? (
        <>
          <p className="text-base font-bold text-emerald-300">{formatMoney(round2(f.interest - f.tax))}</p>
          <p className="text-slate-400">{t('Interest {gross} − tax {tax} · due at maturity {due}', { gross: formatMoney(f.interest), tax: formatMoney(f.tax), due: formatMoney(f.net) })}</p>
        </>
      ) : <p className="text-slate-500">{t('Fill in principal, rate, start date and maturity date to see it.')}</p>}
    </div>
  );
}

function InvestmentSummary({ list, formatMoney }) {
  const today = todayLocal();
  const tot = investmentTotals(list, today);
  const withRate = list.filter((i) => Number(i.ratePct) > 0);
  const base = withRate.reduce((s, i) => s + Number(i.principalUSD || 0), 0);
  const avg = base ? withRate.reduce((s, i) => s + Number(i.principalUSD || 0) * Number(i.ratePct), 0) / base : 0;
  const maturing = list.filter((i) => { const d = daysUntil(i.maturity); return d !== null && d >= 0 && d <= 90; });
  return (
    <div className="text-xs text-slate-400 space-y-0.5">
      <p>{t('Total {amount} · weighted rate {rate}% · {n} maturing within 90 days', { amount: formatMoney(tot.principal), rate: avg.toFixed(2), n: maturing.length })}</p>
      {tot.counted > 0 && (
        <>
          <p className="text-emerald-300 font-semibold">
            {t('Interest receivable {amount}', { amount: formatMoney(tot.receivable) })}
            {tot.received > 0 && <span className="text-slate-300 font-normal">{' · ' + t('received {amount}', { amount: formatMoney(tot.received) })}</span>}
          </p>
          <p>{t('Interest {gross} − tax {tax} · due at maturity {due}', { gross: formatMoney(tot.interest), tax: formatMoney(tot.tax), due: formatMoney(tot.due) })}</p>
        </>
      )}
    </div>
  );
}

// Gain or loss in words, green or red.
function GainText({ gain, pct, formatMoney }) {
  const up = gain >= 0;
  return (
    <span className={up ? 'text-emerald-300' : 'text-rose-300'}>
      {t(up ? 'gain {amount}' : 'loss {amount}', { amount: formatMoney(Math.abs(gain)) })}{pct !== null ? ' (' + Math.abs(pct).toFixed(1) + '%)' : ''}
    </span>
  );
}

// Under the totals: all stocks at today's price against what was paid.
function StockSummary({ list, prices, formatMoney }) {
  const s = stockTotals(list, prices);
  if (s.count === 0) return null;
  return (
    <p className="text-xs text-slate-400" data-stock-summary>
      {t('Stocks: market value {value} (paid {cost})', { value: formatMoney(s.value), cost: formatMoney(s.cost) })}{' · '}
      <GainText gain={s.gain} pct={s.cost > 0 ? Math.round((s.gain / s.cost) * 1000) / 10 : null} formatMoney={formatMoney} />
      {s.missing > 0 ? ' · ' + t('{n} without a price', { n: s.missing }) : ''}
    </p>
  );
}

// Under each stock: the price per share now, what the holding is worth, and the gain or loss.
function StockFigures({ inv, prices, formatMoney }) {
  const st = stockStatus(inv, prices);
  if (!st) return null;
  const auto = st.source === 'auto';
  return (
    <div className="text-[11px] border-t border-slate-800 pt-1.5 space-y-1" data-stock-figures>
      {st.price ? (
        <p className="text-slate-300">
          {t('Price per share {price}', { price: formatMoney(st.price) })}
          <span className="text-slate-500">{' · ' + t(auto ? 'Yahoo Finance, delayed' : 'typed by you') + (st.at ? ' · ' + fmtDate(st.at) : '')}</span>
        </p>
      ) : <p className="text-slate-500">{t('No price yet — it appears by itself for Nasdaq and NYSE stocks, or type one in the form.')}</p>}
      {st.value !== null ? (
        <p>
          <strong className="text-slate-100">{t('Market value {value}', { value: formatMoney(st.value) })}</strong>{' · '}
          <GainText gain={st.gain} pct={st.gainPct} formatMoney={formatMoney} />
        </p>
      ) : st.price ? <p className="text-slate-500">{t('Add the number of shares to see the market value.')}</p> : null}
    </div>
  );
}

// The charts sit below the list, so the holdings (earliest maturity
// first) are the first thing on the page.
function InvestmentCharts({ list, formatMoney }) {
  const today = todayLocal();
  return (
    <div className="text-xs text-slate-400 space-y-0.5" data-inv-charts>
      <BankPie list={list} today={today} formatMoney={formatMoney} />
      <MaturityAgeing list={list} today={today} formatMoney={formatMoney} />
    </div>
  );
}

// Under each holding: interest income after tax, what comes back at
// maturity, how soon, and — once matured — "Record interest income".
function InvestmentFigures({ inv, formatMoney, currentUser, fxRate }) {
  const f = maturityFigures(inv);
  if (!f) return null;
  const today = todayLocal();
  const st = interestStatus(inv, today);
  const left = daysToMaturity(inv, today);
  const renew = inv.atMaturity === 'Auto-renew';
  const pay = st.post; // the payment to record in the ledger now (null if none)
  const record = () => {
    const patch = afterPayment(inv, pay);
    const msg = t('Record {amount} interest received for {name} on {date}?', { amount: formatMoney(pay.amount), name: inv.name, date: fmtDate(pay.date) })
      + (patch.start ? '\n' + t('It then renews: {amount} from {from} to {to}.', { amount: formatMoney(patch.principalUSD), from: fmtDate(patch.start), to: fmtDate(patch.maturity) }) : '');
    if (window.confirm(msg)) actions.recordInterest(inv, pay, currentUser, fxRate, patch);
  };
  return (
    <div className="text-[11px] border-t border-slate-800 pt-1.5 space-y-1">
      <p className="text-emerald-300">
        <strong>{t('Interest receivable {amount}', { amount: formatMoney(st.receivable) })}</strong>
        {st.received > 0 && <span className="text-slate-300">{' · ' + t('received {amount}', { amount: formatMoney(st.received) })}</span>}
        {' '}<span className="text-slate-400">{t('(interest {gross} − tax {tax})', { gross: formatMoney(f.interest), tax: formatMoney(f.tax) })}</span>
      </p>
      {st.monthly && (
        <p className="text-slate-300">
          {t('Paid monthly · {paid} of {count} received', { paid: st.paid, count: st.count })}
          {st.next ? ' · ' + t('next {amount} on {date}', { amount: formatMoney(st.next.amount), date: fmtDate(st.next.date) }) : ''}
        </p>
      )}
      <p className="text-slate-300">
        {t('{due} at maturity', { due: formatMoney(dueAtMaturity(inv)) })}
        {renew ? ' · ' + t('renews') : inv.atMaturity === 'Close' ? ' · ' + t('paid out') : ''}
        {left !== null && left > 0 ? ' · ' + t('in {n} days', { n: left }) : ''}
      </p>
      {remindNow(inv, today) && left > 0 && <p className="text-amber-300">⏰ {t('Matures soon — reminder is on.')}</p>}
      {interestRecorded(inv) && <p className="text-slate-500">✓ {t('Interest for this term recorded.')}</p>}
      {st.dueNow && (
        <button type="button" onClick={record} className="w-full mt-1 bg-emerald-500 text-slate-950 font-semibold rounded-lg py-1.5 text-xs">
          {t('Record interest received {amount}', { amount: formatMoney(pay.amount) })}{pay.last && renew ? ' · ' + t('and renew') : ''}
        </button>
      )}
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
    { key: 'recurring', label: 'Recurring payments (electricity, internet, loan…)', done: (data.recurring || []).length > 0, tab: 'spending' },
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
    <section>
      <div className="bg-slate-900 border border-emerald-500/30 rounded-3xl p-4 space-y-2">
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
