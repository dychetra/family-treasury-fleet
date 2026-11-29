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
import { Wallet, Car, Shield, TrendingUp, Home, Plane, Camera, CheckCircle2, AlertTriangle, LogOut, Users, Settings, Building2, CloudOff, CalendarDays, BarChart3, Scale, ListChecks } from 'lucide-react';
import { auth } from './lib/firebase.js';
import { useAuthUser, useMembership, useHousehold, actions, onSyncError } from './lib/sync.js';
import { tabsFor, thisMonth, fmtDate, fmtMonth, daysUntil, entryUSD } from './lib/data.js';
import { t, useLang } from './lib/i18n.js';
import RecordList from './components/RecordList.jsx';
import { useHidden, MASK, useLockMinutes, useIdleSignOut } from './lib/privacy.js';
import { isFloatGiven, isFloatReturn } from './lib/floats.js';
import { AuthScreen, CreateHousehold, JoinScreen, SignOutLink } from './screens/Auth.jsx';
import { AccountsPanel, BudgetPanel, MonthClosePanel, RecurringPanel, SpendingTab } from './screens/Spending.jsx';
// Tabs that are opened less often are loaded only when first opened, so
// the app starts faster. (Income & Spending, the first screen, loads at once.)
const pick = (load, name) => lazy(() => load().then((m) => ({ default: m[name] })));
const loadHistory = () => import('./screens/History.jsx');
const HistoryTab = pick(loadHistory, 'HistoryTab');
const ChangeHistory = pick(loadHistory, 'ChangeHistory');
const FloatStatement = pick(loadHistory, 'FloatStatement');
const CalendarTab = pick(() => import('./screens/Calendar.jsx'), 'CalendarTab');
const NetWorthTab = pick(() => import('./screens/NetWorth.jsx'), 'NetWorthTab');
const SettingsTab = pick(() => import('./screens/Settings.jsx'), 'SettingsTab');
const UsersTab = pick(() => import('./screens/Users.jsx'), 'UsersTab');
const VaultTab = pick(() => import('./screens/Vault.jsx'), 'VaultTab');
import { Card, Centered, InstallButton, LangSwitch, Notice, OpenAlert, Panel, PrivacyButtons, TodayBadge, signOut } from './ui/shared.jsx';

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
        <Suspense fallback={<p className="text-xs text-slate-500 py-6 text-center">{t('Loading…')}</p>}>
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
        </Suspense>
      </main>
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
