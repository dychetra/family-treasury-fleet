// =====================================================================
// sync.js — the bridge between the screens and Firestore.
//   useAuthUser()        who is signed in (Google or email)
//   useMembership(user)  are they in the household, waiting, or the owner?
//   useHousehold(member) live copy of everything they are allowed to see
//   actions              save / delete / approve / import
// "Live" means onSnapshot: when Kamror saves an expense on her phone, it
// appears on yours within a second or two, without refreshing.
// =====================================================================
import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection, doc, onSnapshot, query, where, getDoc, setDoc, updateDoc, deleteDoc,
  writeBatch, serverTimestamp, deleteField, orderBy, limit, arrayUnion
} from 'firebase/firestore';
import { auth, db, HOUSEHOLD_ID } from './firebase.js';
import { DEFAULT_FX } from './data.js';

const hh = () => doc(db, 'households', HOUSEHOLD_ID);
const col = (name) => collection(db, 'households', HOUSEHOLD_ID, name);
const docIn = (name, id) => doc(db, 'households', HOUSEHOLD_ID, name, id);

// Turn a Firestore snapshot into a plain list; `_pending` = saved on this
// phone but not yet uploaded (e.g. no signal).
const rowsOf = (snap) =>
  snap.docs.map((d) => ({ ...d.data(), id: d.id, _pending: d.metadata.hasPendingWrites }));

// Remove helper fields before saving.
const clean = ({ id, _pending, ...rest }) => rest;

// ---------- error reporting: screens register one handler ----------
let reportError = (msg) => console.error(msg);
export const onSyncError = (fn) => { reportError = fn; };
const explain = (err) =>
  err?.code === 'permission-denied'
    ? 'Not allowed — your role cannot do that (checked by the server).'
    : err?.message || String(err);
// Writes are not awaited: Firestore saves to the phone instantly and uploads
// in the background. If the server later refuses, we show why.
const fire = (promise) => promise.catch((e) => reportError(explain(e)));

// ---------------------------------------------------------------------
export function useAuthUser() {
  const [state, setState] = useState({ ready: false, user: null });
  useEffect(() => onAuthStateChanged(auth, (user) => setState({ ready: true, user })), []);
  return state;
}

// ---------------------------------------------------------------------
// status: 'loading' | 'member' | 'can-create' | 'outsider'
export function useMembership(user) {
  const [state, setState] = useState({ status: 'loading' });
  const [request, setRequest] = useState(null);
  const [tick, setTick] = useState(0);
  // After confirming an email, refresh the sign-in token and check again.
  const recheck = async () => {
    await user.reload();
    await user.getIdToken(true);
    setTick((t) => t + 1);
  };

  useEffect(() => {
    if (!user) return;
    setState({ status: 'loading' });
    let cancelled = false;
    const unsubMember = onSnapshot(
      docIn('members', user.uid),
      { includeMetadataChanges: true },
      async (snap) => {
        // Just created on this phone but not yet confirmed by the server:
        // wait, otherwise the server would refuse the data we ask for next.
        if (snap.exists() && snap.metadata.hasPendingWrites) return;
        if (snap.exists()) return setState({ status: 'member', member: { ...snap.data(), id: snap.id } });
        // Not a member. Only the owner's account is allowed to read a household
        // that it is not a member of, so this tells us who we are.
        try {
          // Fresh token first, so a newly confirmed email is seen by the server.
          await user.getIdToken(true).catch(() => {});
          const h = await getDoc(hh());
          if (!cancelled) setState({ status: h.exists() ? 'outsider' : 'can-create' });
        } catch {
          if (!cancelled) setState({ status: 'outsider' });
        }
      },
      (err) => setState({ status: 'error', message: explain(err) })
    );
    const unsubReq = onSnapshot(
      docIn('joinRequests', user.uid),
      (snap) => setRequest(snap.exists() ? snap.data() : null),
      () => setRequest(null)
    );
    return () => { cancelled = true; unsubMember(); unsubReq(); };
  }, [user?.uid, tick]);

  return { ...state, request, recheck };
}

// ---------------------------------------------------------------------
const EMPTY = {
  fxRate: DEFAULT_FX, openingBalanceUSD: 0, openingByMember: {}, monthlyIncomeUSD: 0, ownerUid: '', budgets: {}, lastBackup: '',
  users: [], transactions: [], vehicles: [], insurances: [], investments: [],
  properties: [], trips: [], vaultItems: [], joinRequests: [], plans: [], birthdays: [], idDocs: [], recurring: [], accounts: [], loans: [], changes: [], shopping: [], goals: [], lockedMonths: {}
};

// Subscribes ONLY to what this role may read. Asking for more would be
// refused by the security rules anyway.
export function useHousehold(member) {
  const [data, setData] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    if (!member) return;
    const isManager = member.role === 'Admin' || member.role === 'Co-Admin';
    const isAdmin = member.role === 'Admin';
    const put = (key) => (snap) => setData((d) => ({ ...d, [key]: rowsOf(snap) }));
    const subs = [];
    const timers = [];
    let stopped = false;
    // listen(): subscribe; if the server refuses, try again up to 3 times, 3 s apart.
    const listen = (key, target, onData, opts = {}, tries = 0) => {
      const unsub = onSnapshot(target, opts, onData, (err) => {
        if (stopped) return;
        if (tries < 3) timers.push(setTimeout(() => !stopped && listen(key, target, onData, opts, tries + 1), 3000));
        else reportError('Could not load ' + key + ': ' + explain(err));
      });
      subs.push(unsub);
    };

    listen('settings', hh(), (snap) => {
      setOffline(snap.metadata.fromCache);
      if (snap.exists()) {
        const s = snap.data();
        setData((d) => ({
          ...d,
          ownerUid: s.ownerUid,
          fxRate: Number(s.fxRate) || DEFAULT_FX,
          openingBalanceUSD: Number(s.openingBalanceUSD) || 0,
          // each person's own opening cash: { memberId: USD }
          openingByMember: s.openingByMember && typeof s.openingByMember === 'object' ? s.openingByMember : {},
          monthlyIncomeUSD: Number(s.monthlyIncomeUSD) || 0,
          budgets: s.budgets && typeof s.budgets === 'object' ? s.budgets : {},
          // date of the last backup download (YYYY-MM-DD), for the monthly reminder
          lastBackup: typeof s.lastBackup === 'string' ? s.lastBackup : '',
          // closed months: { 'YYYY-MM': { by, at, netWorth } }
          lockedMonths: s.lockedMonths && typeof s.lockedMonths === 'object' ? s.lockedMonths : {},
          // getting-started items the Admin marked "not needed": { loans: true, ... }
          setupSkipped: s.setupSkipped && typeof s.setupSkipped === 'object' ? s.setupSkipped : {}
        }));
      }
      setLoaded(true);
    }, { includeMetadataChanges: true });

    listen('members', col('members'), put('users'));
    listen('entries', isManager ? col('transactions') : query(col('transactions'), where('memberId', '==', member.id)),
      put('transactions'), { includeMetadataChanges: true });
    if (isManager) listen('vehicles', col('vehicles'), put('vehicles'));
    else if (member.vehiclePlate) listen('vehicle', query(col('vehicles'), where('plate', '==', member.vehiclePlate)), put('vehicles'));
    if (isManager) for (const k of ['insurances', 'properties', 'trips', 'recurring', 'accounts']) listen(k, col(k), put(k));
    // the latest 300 changes (who added / edited / deleted what)
    if (isManager) listen('savings goals', col('goals'), put('goals'));
    if (isManager) listen('change history', query(col('changes'), orderBy('atMs', 'desc'), limit(300)), put('changes'));
    if (isAdmin) {
      listen('investments', col('investments'), put('investments'));
      listen('loans', col('loans'), put('loans'));
      listen('join requests', col('joinRequests'), put('joinRequests'));
    }
    listen('documents', col('vaultItems'), put('vaultItems'));
    listen('day plans', col('plans'), put('plans'), { includeMetadataChanges: true });
    listen('birthdays', col('birthdays'), put('birthdays'));
    listen('to-buy list', col('shopping'), put('shopping'), { includeMetadataChanges: true });
    listen('ID documents', isManager ? col('idDocs') : query(col('idDocs'), where('memberId', '==', member.id)), put('idDocs'));

    return () => { stopped = true; timers.forEach(clearTimeout); subs.forEach((u) => u()); setData(EMPTY); setLoaded(false); };
  }, [member?.id, member?.role, member?.vehiclePlate]);

  return { data, loaded, offline };
}

// ---------------------------------------------------------------------
// The parts of an entry worth keeping in the change history.
const TX_KEYS = ['date', 'type', 'amount', 'currency', 'category', 'note', 'member', 'accountId', 'toAccountId', 'paidWith'];
const brief = (x) => (x ? Object.fromEntries(TX_KEYS.filter((k) => x[k] !== undefined && x[k] !== '').map((k) => [k, x[k]])) : null);
// One change-history record, written in the same batch as the change itself,
// so either both are saved or neither is.
const logChange = (b, user, action, docId, before, after) =>
  b.set(doc(col('changes')), {
    at: serverTimestamp(), atMs: Date.now(), byId: user.id, by: user.name, action, docId,
    before: brief(before), after: brief(after)
  });

export const actions = {
  // ---------- entries, always with a change-history record ----------
  // photo (optional): a small receipt photo (data text from lib/photo.js),
  // saved in its own list under the entry's id, in the same batch — so the
  // entry and its photo are saved together or not at all.
  saveTx(row, user, before = null, photo = null) {
    const b = writeBatch(db);
    const ref = row.id ? docIn('transactions', row.id) : doc(col('transactions'));
    b.set(ref, { ...clean(row), ...(photo ? { hasReceipt: true } : {}), updatedAt: serverTimestamp() });
    if (photo) b.set(docIn('receipts', ref.id), { photo, memberId: row.memberId, at: Date.now() });
    logChange(b, user, before ? 'edit' : 'add', ref.id, before, row);
    fire(b.commit());
  },
  // The receipt photo of one entry (loaded only when someone asks to see it).
  async getReceipt(txId) {
    const snap = await getDoc(docIn('receipts', txId));
    return snap.exists() ? snap.data().photo : null;
  },
  patchTx(tx, patch, user) {
    const b = writeBatch(db);
    b.update(docIn('transactions', tx.id), { ...patch, updatedAt: serverTimestamp() });
    logChange(b, user, 'edit', tx.id, tx, { ...tx, ...patch });
    fire(b.commit());
  },
  deleteTx(tx, user) {
    const b = writeBatch(db);
    b.delete(docIn('transactions', tx.id));
    if (tx.hasReceipt) b.delete(docIn('receipts', tx.id)); // its photo goes with it
    logChange(b, user, 'delete', tx.id, tx, null);
    fire(b.commit());
  },
  // ---------- month close (Admin) ----------
  lockMonth(month, user, netWorth) {
    const b = writeBatch(db);
    b.update(hh(), { ['lockedMonths.' + month]: { by: user.name, byId: user.id, at: Date.now(), netWorth } });
    b.set(doc(col('changes')), { at: serverTimestamp(), atMs: Date.now(), byId: user.id, by: user.name, action: 'lock', docId: month, before: null, after: null });
    fire(b.commit());
  },
  unlockMonth(month, user) {
    const b = writeBatch(db);
    b.update(hh(), { ['lockedMonths.' + month]: deleteField() });
    b.set(doc(col('changes')), { at: serverTimestamp(), atMs: Date.now(), byId: user.id, by: user.name, action: 'unlock', docId: month, before: null, after: null });
    fire(b.commit());
  },

  // Add (no id) or replace (with id) one record in a list.
  saveRecord(listName, row) {
    const ref = row.id ? docIn(listName, row.id) : doc(col(listName));
    fire(setDoc(ref, { ...clean(row), updatedAt: serverTimestamp() }));
  },
  patchRecord(listName, id, patch) {
    fire(updateDoc(docIn(listName, id), { ...patch, updatedAt: serverTimestamp() }));
  },
  // A to-buy item, with its photo (optional) saved in its own list under
  // the same id — loaded only when someone taps to see it.
  addShopping(row, photo = null) {
    const b = writeBatch(db);
    const ref = doc(col('shopping'));
    b.set(ref, { ...clean(row), ...(photo ? { hasPhoto: true } : {}), updatedAt: serverTimestamp() });
    if (photo) b.set(docIn('shoppingPhotos', ref.id), { photo, addedById: row.addedById, at: Date.now() });
    fire(b.commit());
  },
  deleteShopping(x) {
    const b = writeBatch(db);
    b.delete(docIn('shopping', x.id));
    if (x.hasPhoto) b.delete(docIn('shoppingPhotos', x.id));
    fire(b.commit());
  },
  async getShoppingPhoto(id) {
    const snap = await getDoc(docIn('shoppingPhotos', id));
    return snap.exists() ? snap.data().photo : null;
  },
  // Money put aside for a savings goal: added to the goal's list in one
  // step (arrayUnion), so two phones adding at once both count.
  addGoalEntry(goalId, entry) {
    fire(updateDoc(docIn('goals', goalId), { entries: arrayUnion(entry), updatedAt: serverTimestamp() }));
  },
  deleteRecord(listName, id) {
    fire(deleteDoc(docIn(listName, id)));
  },
  updateSettings(patch) {
    fire(updateDoc(hh(), patch));
  },

  // First run: the owner creates the household and becomes its Admin,
  // both in one batch so the rules can check them together.
  async createHousehold(user, name) {
    const b = writeBatch(db);
    b.set(hh(), { ownerUid: user.uid, fxRate: DEFAULT_FX, openingBalanceUSD: 0, monthlyIncomeUSD: 0, createdAt: serverTimestamp() });
    b.set(docIn('members', user.uid), { name, email: user.email || '', role: 'Admin', vehiclePlate: '', title: 'Household Admin' });
    await b.commit();
  },

  // A new person asks to join.
  async requestJoin(user, name) {
    await setDoc(docIn('joinRequests', user.uid), {
      name, email: user.email || '', emailVerified: !!user.emailVerified, createdAt: serverTimestamp()
    });
  },
  async cancelJoin(user) {
    await deleteDoc(docIn('joinRequests', user.uid));
  },

  // Admin approves: the person becomes a member; the request is removed.
  approve(req, role, vehiclePlate) {
    const b = writeBatch(db);
    b.set(docIn('members', req.id), { name: req.name, email: req.email || '', role, vehiclePlate: vehiclePlate || '', title: role + ' profile' });
    b.delete(docIn('joinRequests', req.id));
    fire(b.commit());
  },

  // Copy data from the old phone-only version (or a backup file) into
  // Firestore. memberMap turns old local user ids into real members.
  async importAll(state, memberMap) {
    const writes = [];
    const skipped = [];
    const lists = ['transactions', 'vehicles', 'insurances', 'investments', 'properties', 'trips', 'vaultItems'];
    for (const name of lists) {
      for (const row of state[name] || []) {
        const r = clean(row);
        if (name === 'transactions') {
          // The server refuses entries with no amount or a bad date, and one
          // refusal would cancel the whole batch — so list them instead.
          if (!(Number(r.amount) > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) {
            skipped.push((r.date || 'no date') + ' ' + (r.note || '') + ' ' + (r.amount ?? ''));
            continue;
          }
          const m = memberMap[r.memberId] || null;
          r.memberId = m?.id || null;
          r.member = m?.name || r.member || '';
          r.enteredById = m?.id || null;
          r.importedFromPhone = true;
        }
        if (name === 'vaultItems') r.uploadedById = memberMap[Object.keys(memberMap).find((k) => memberMap[k]?.name === r.uploadedBy)]?.id || null;
        // Keep the old id so importing twice overwrites instead of duplicating.
        writes.push([docIn(name, 'imp-' + String(row.id).replace(/[^\w-]/g, '_')), r]);
      }
    }
    // Firestore batches hold up to 500 writes; use 400 to be safe.
    for (let i = 0; i < writes.length; i += 400) {
      const b = writeBatch(db);
      writes.slice(i, i + 400).forEach(([ref, r]) => b.set(ref, r));
      await b.commit();
    }
    await updateDoc(hh(), {
      fxRate: state.fxRate || DEFAULT_FX,
      openingBalanceUSD: state.openingBalanceUSD || 0,
      monthlyIncomeUSD: state.monthlyIncomeUSD || 0
    });
    return { written: writes.length, skipped };
  }
};
