// =====================================================================
// data.js — everything about the app's saved data lives here:
//   * what an empty household looks like (NO real family data in code,
//     because the built app is public on Firebase Hosting)
//   * loading, saving and upgrading data saved by older versions
//   * PIN hashing, local dates and money helpers
// =====================================================================

export const STORAGE_KEY = 'family_1354_state_v5';
const OLD_STORAGE_KEY = 'family_1354_state_v4'; // the previous version's key
export const SESSION_KEY = 'family_1354_active_user';
export const LOCKOUT_KEY = 'family_1354_pin_lockout';
export const DEFAULT_FX = 4050;
import { monthName } from './i18n.js';

// Which tabs each role can open. Worked out from the role every time,
// so changing this list takes effect for existing users too.
export const ROLE_TABS = {
  Admin: ['spending', 'shopping', 'calls', 'goals', 'history', 'calendar', 'fleet', 'insurance', 'investments', 'networth', 'property', 'vault', 'users', 'settings'],
  'Co-Admin': ['spending', 'shopping', 'calls', 'goals', 'history', 'calendar', 'fleet', 'insurance', 'investments', 'property', 'vault'],
  Driver: ['spending', 'shopping', 'calls', 'history', 'calendar', 'fleet', 'vault']
};
export const tabsFor = (user) => ROLE_TABS[user?.role] || ROLE_TABS.Driver;

// An empty household. The first person to open the app creates the Admin.
export const EMPTY_STATE = {
  version: 5,
  users: [],
  fxRate: DEFAULT_FX,
  openingBalanceUSD: 0, // cash on hand before the first recorded entry
  monthlyIncomeUSD: 0, // expected monthly income, shown for comparison only
  transactions: [],
  vehicles: [],
  insurances: [],
  investments: [],
  properties: [],
  trips: [],
  vaultItems: []
};

// ---------- small helpers ----------

// A unique id: time + random, so two quick saves never clash.
export const newId = (prefix = 'id') =>
  prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Today's date in the PHONE's time zone (Cambodia = UTC+7).
// The old code used toISOString(), which is UTC, so anything logged
// before 7:00 am was dated the previous day.
export const todayLocal = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
};
export const thisMonth = () => todayLocal().slice(0, 7); // "YYYY-MM"

// "2026-11-28" -> "28-Nov-2026". Anything that isn't a date is shown as-is.
export const fmtDate = (iso) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '—';
  const [y, m, d] = iso.split('-');
  return d + '-' + monthName(Number(m) - 1) + '-' + y;
};
export const fmtMonth = (ym) => {
  const [y, m] = ym.split('-');
  return monthName(Number(m) - 1) + ' ' + y;
};

// Whole days from today to a date (negative = already past).
export const daysUntil = (iso) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86400000);
};

// Convert one entry to USD. Each entry keeps the exchange rate that applied
// when it was logged, so changing the rate later does not restate history.
export const entryUSD = (t, fallbackRate) =>
  t.currency === 'KHR' ? t.amount / (t.fxRate || fallbackRate || DEFAULT_FX) : t.amount;

// ---------- PIN hashing ----------
// PINs are stored as a salted SHA-256 hash, never as the digits themselves.
// Honest limit: a 4-digit PIN can still be guessed by someone who copies the
// phone's storage. It stops casual snooping, not a determined attacker.
// Real protection needs server-side login (e.g. Firebase Auth).
export async function hashPin(pin, salt) {
  if (!globalThis.crypto?.subtle) {
    throw new Error('This browser cannot hash PINs. Open the app over https.');
  }
  const bytes = new TextEncoder().encode(salt + ':' + pin);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
export const newSalt = () => {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
};
export async function makePinFields(pin) {
  const pinSalt = newSalt();
  return { pinSalt, pinHash: await hashPin(pin, pinSalt) };
}

// ---------- tidy up any data (new, imported or from an old version) ----------
// Makes sure every list exists and every record has the fields the screens
// expect. Anything unknown is kept, so nothing is silently thrown away.
export function normalize(raw) {
  const s = { ...EMPTY_STATE, ...(raw || {}) };
  for (const k of ['users', 'transactions', 'vehicles', 'insurances', 'investments', 'properties', 'trips', 'vaultItems']) {
    if (!Array.isArray(s[k])) s[k] = [];
  }
  s.fxRate = Number(s.fxRate) > 0 ? Number(s.fxRate) : DEFAULT_FX;
  s.openingBalanceUSD = Number(s.openingBalanceUSD) || 0;
  s.monthlyIncomeUSD = Number(s.monthlyIncomeUSD) || 0;
  s.version = 5;

  // Users: link by id, drop the stored tab list (worked out from the role now).
  s.users = s.users.map(({ allowedTabs, ...u }) => u);
  const idByName = Object.fromEntries(s.users.map((u) => [u.name, u.id]));

  s.transactions = s.transactions.map((t) => ({
    ...t,
    id: t.id ?? newId('tx'),
    type: t.type || 'expense',
    amount: Number(t.amount) || 0,
    currency: t.currency === 'KHR' ? 'KHR' : 'USD',
    fxRate: Number(t.fxRate) || s.fxRate,
    memberId: t.memberId || idByName[t.member] || null
  }));

  s.vehicles = s.vehicles.map((v) => ({
    id: v.id || newId('veh'),
    plate: v.plate || '',
    model: v.model || '',
    driver: v.driver || '',
    fuelType: v.fuelType || '',
    taxYear: v.taxYear ?? '',
    taxDue: v.taxDue ?? v.gdtTaxDue ?? '',
    taxPaid: v.taxPaid ?? v.gdtPaid ?? false,
    taxReceiptNo: v.taxReceiptNo ?? v.gdtReceiptNo ?? '',
    currentKm: Number(v.currentKm) || 0,
    nextServiceKm: Number(v.nextServiceKm) || 0,
    monthlyBudgetUSD: Number(v.monthlyBudgetUSD) || 0,
    notes: v.notes || ''
  }));

  s.vaultItems = s.vaultItems.map((it) => ({
    ...it,
    id: it.id || newId('doc'),
    ref: it.ref === 'DOC-1354' ? '' : it.ref || '', // old placeholder, not a real reference
    verified: it.verified === true,
    verifiedBy: it.verifiedBy || ''
  }));
  return s;
}

// ---------- upgrade data saved by the previous version (v4) ----------
// v4 stored PINs as plain digits and recorded driver floats as income.
// This runs once per phone, then the old copy is removed.
async function migrateV4(old) {
  const users = [];
  for (const u of old.users || []) {
    const { pin, allowedTabs, ...rest } = u;
    users.push({ ...rest, ...(await makePinFields(String(pin ?? '0000'))) });
  }
  const s = normalize({ ...old, users, monthlyIncomeUSD: old.monthlyIncomeUSD || 0 });

  // A float given to a driver is money moving inside the family, not new
  // income. v4 counted it as income AND counted what it paid for as spending.
  s.transactions = s.transactions.map((t) =>
    t.type === 'income' && t.category === 'Fuel / Trip Advance'
      ? { ...t, type: 'transfer', category: 'Float / Advance' }
      : t
  );

  // v4's "Mark GDT Paid" invented a receipt number "GDT-2026-<plate>".
  // Those were never real receipts, so they are cleared.
  s.vehicles = s.vehicles.map((v) => {
    const invented = 'GDT-2026-' + v.plate.replace('-', '');
    return v.taxReceiptNo === invented ? { ...v, taxReceiptNo: '' } : v;
  });
  if (s.vehicles.length) s.vehicles = s.vehicles.map((v) => ({ ...v, taxYear: v.taxYear || '2026' }));
  return s;
}

// Load saved data for this phone (upgrading v4 if that's all there is).
export async function loadState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return { state: normalize(JSON.parse(saved)), migrated: false };
    const old = localStorage.getItem(OLD_STORAGE_KEY);
    if (old) {
      const state = await migrateV4(JSON.parse(old));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      localStorage.removeItem(OLD_STORAGE_KEY); // removes the plain-text PINs
      return { state, migrated: true };
    }
  } catch (err) {
    console.error('Could not read saved data', err);
  }
  return { state: normalize(EMPTY_STATE), migrated: false };
}

// Restore from a backup file. A file from the old version (plain PINs) is
// upgraded the same way as old saved data.
export async function importState(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.users)) throw new Error('Not a backup');
  const old = raw.users.some((u) => 'pin' in u && !u.pinHash);
  return old ? migrateV4(raw) : normalize(raw);
}

export const saveState = (s) => localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
