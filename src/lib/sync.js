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
  writeBatch, serverTimestamp, deleteField, orderBy, limit, arrayUnion, increment
} from 'firebase/firestore';
import { auth, db, HOUSEHOLD_ID } from './firebase.js';
import { DEFAULT_FX } from './data.js';
import { favKey } from './favorites.js';

const hh = () => doc(db, 'households', HOUSEHOLD_ID);
const col = (name) => collection(db, 'households', HOUSEHOLD_ID, name);
const docIn = (name, id) => doc(db, 'households', HOUSEHOLD_ID, name, id);
// Private figures (security review, Nov 2026): drivers can read the shared
// household record, so money figures live here instead —
//   private/settings  opening cash, expected income, each person's opening
//                     cash, budgets (Admin and Co-Admin read; Admin writes)
//   private/netWorth  the net-worth snapshot of each closed month (Admin only)
const privSettings = () => docIn('private', 'settings');
const privNetWorth = () => docIn('private', 'netWorth');
const PRIVATE_KEYS = ['openingBalanceUSD', 'monthlyIncomeUSD', 'openingByMember', 'budgets'];
const isPrivateKey = (k) => PRIVATE_KEYS.some((p) => k === p || k.startsWith(p + '.'));

// Turn a Firestore snapshot into a plain list; `_pending` = saved on this
// phone but not yet uploaded (e.g. no signal).
const rowsOf = (snap) =>
  snap.docs.map((d) => renamed({ ...d.data(), id: d.id, _pending: d.metadata.hasPendingWrites }));

// Categories that were renamed (Nov 2026: the family is all adults). Saved
// entries keep the old name — rewriting them would touch closed months —
// so the old name is simply read as the new one everywhere in the app.
export const RENAMED_CATS = { 'Kids & Schooling': 'Education & Courses' };
const renamed = (row) => (row.category && RENAMED_CATS[row.category] ? { ...row, category: RENAMED_CATS[row.category] } : row);
const renameKeys = (budgets) => {
  const out = {};
  for (const [k, v] of Object.entries(budgets)) { const n = RENAMED_CATS[k] || k; if (out[n] === undefined || n === k) out[n] = v; }
  return out;
};

// Remove helper fields before saving.
const clean = ({ id, _pending, ...rest }) => rest;

// ---------- problem log (for the Admin) ----------
// Every error a phone shows is also recorded in households/main/problems,
// which only the Admin can read: who, role, which screen, when, and the
// error message (never amounts or descriptions). At most 20 per session,
// and the same message at most once in 10 minutes, so a bad signal cannot
// flood it. If recording fails (e.g. no signal), nothing else happens.
let logWho = null;
let logScreen = '';
export const setProblemContext = (member, screen) => {
  logWho = member ? { id: member.id, name: member.name, role: member.role } : null;
  logScreen = screen || '';
};
const lastLogged = new Map();
let logged = 0;
export function logProblem(message, kind = 'sync') {
  if (!logWho || logged >= 20) return;
  const msg = String(message || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!msg) return;
  const key = kind + '|' + msg;
  if (Date.now() - (lastLogged.get(key) || 0) < 600000) return;
  lastLogged.set(key, Date.now());
  logged++;
  setDoc(doc(col('problems')), {
    at: Date.now(), byId: logWho.id, by: logWho.name, role: logWho.role,
    screen: logScreen.slice(0, 30), kind, message: msg
  }).catch(() => { /* recording is best effort */ });
}

// ---------- error reporting: screens register one handler ----------
let showError = (msg) => console.error(msg);
const reportError = (msg) => { showError(msg); logProblem(msg); };
export const onSyncError = (fn) => { showError = fn; };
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
  properties: [], trips: [], vaultItems: [], joinRequests: [], plans: [], birthdays: [], idDocs: [], recurring: [], accounts: [], loans: [], changes: [], shopping: [], goals: [], scanChecks: [], problems: [], favorites: [], lockedMonths: {}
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

    // The shared household record, plus (for managers) the private figures.
    // Figures still on the shared record (data saved before Nov 2026) are
    // used until the Admin's phone moves them across (moveOldPrivate).
    const raw = { hh: {}, priv: {}, nw: {} };
    const obj = (x) => (x && typeof x === 'object' ? x : {});
    const refresh = () => setData((d) => {
      const s = raw.hh, pick = (k) => (raw.priv[k] !== undefined ? raw.priv[k] : s[k]);
      const locked = {};
      for (const [m, v] of Object.entries(obj(s.lockedMonths))) {
        // net-worth snapshot: from private/netWorth (Admin), or the old place
        const snap = obj(raw.nw.months)[m] || obj(v).netWorth;
        locked[m] = snap ? { ...v, netWorth: snap } : { ...v };
      }
      return {
        ...d,
        ownerUid: s.ownerUid,
        fxRate: Number(s.fxRate) || DEFAULT_FX,
        openingBalanceUSD: Number(pick('openingBalanceUSD')) || 0,
        // each person's own opening cash: { memberId: USD }
        openingByMember: obj(pick('openingByMember')),
        monthlyIncomeUSD: Number(pick('monthlyIncomeUSD')) || 0,
        budgets: renameKeys(obj(pick('budgets'))),
        // date of the last backup download (YYYY-MM-DD), for the monthly reminder
        lastBackup: typeof s.lastBackup === 'string' ? s.lastBackup : '',
        // closed months: { 'YYYY-MM': { by, at, netWorth } }
        lockedMonths: locked,
        // getting-started items the Admin marked "not needed": { loans: true, ... }
        setupSkipped: obj(s.setupSkipped)
      };
    });
    listen('settings', hh(), (snap) => {
      setOffline(snap.metadata.fromCache);
      if (snap.exists()) {
        raw.hh = snap.data();
        refresh();
        if (isAdmin && !snap.metadata.fromCache && !snap.metadata.hasPendingWrites) moveOldPrivate(raw.hh);
      }
      setLoaded(true);
    }, { includeMetadataChanges: true });
    if (isManager) listen('private settings', privSettings(), (snap) => { raw.priv = snap.exists() ? snap.data() : {}; refresh(); });
    if (isAdmin) listen('net-worth snapshots', privNetWorth(), (snap) => { raw.nw = snap.exists() ? snap.data() : {}; refresh(); });

    listen('members', col('members'), put('users'));
    listen('entries', isManager ? col('transactions') : query(col('transactions'), where('memberId', '==', member.id)),
      put('transactions'), { includeMetadataChanges: true });
    if (isManager) listen('vehicles', col('vehicles'), put('vehicles'));
    else if (member.vehiclePlate) listen('vehicle', query(col('vehicles'), where('plate', '==', member.vehiclePlate)), put('vehicles'));
    if (isManager) for (const k of ['insurances', 'properties', 'trips', 'recurring', 'accounts']) listen(k, col(k), put(k));
    // the latest 300 changes (who added / edited / deleted what)
    if (isManager) listen('savings goals', col('goals'), put('goals'));
    if (isManager) listen('scan accuracy', col('scanChecks'), put('scanChecks'));
    if (isManager) listen('change history', query(col('changes'), orderBy('atMs', 'desc'), limit(300)), put('changes'));
    // Investments: Admin and Co-Admin (view and edit).
    if (isManager) listen('investments', col('investments'), put('investments'));
    if (isAdmin) {
      listen('loans', col('loans'), put('loans'));
      listen('join requests', col('joinRequests'), put('joinRequests'));
      listen('problem log', query(col('problems'), orderBy('at', 'desc'), limit(50)), put('problems'));
    }
    listen('documents', col('vaultItems'), put('vaultItems'));
    listen('day plans', col('plans'), put('plans'), { includeMetadataChanges: true });
    listen('birthdays', col('birthdays'), put('birthdays'));
    listen('to-buy list', col('shopping'), put('shopping'), { includeMetadataChanges: true });
    listen('usual items', col('favorites'), put('favorites'));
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
// Returns the record's id: the entry carries it (changeId), and the server
// refuses any entry change that does not come with its own new record.
// A delete uses the record id 'del-<entry id>'.
const logChange = (b, user, action, docId, before, after) => {
  const ref = action === 'delete' ? docIn('changes', 'del-' + docId) : doc(col('changes'));
  b.set(ref, {
    at: serverTimestamp(), atMs: Date.now(), byId: user.id, by: user.name, action, docId,
    before: brief(before), after: brief(after)
  });
  return ref.id;
};

// Move private figures saved before Nov 2026 off the shared household
// record (Admin's phone, once): into private/settings and private/netWorth.
let moving = false;
async function moveOldPrivate(h) {
  const old = PRIVATE_KEYS.filter((k) => h[k] !== undefined);
  const snaps = Object.entries(h.lockedMonths || {}).filter(([, v]) => v && v.netWorth);
  if (moving || (!old.length && !snaps.length)) return;
  moving = true;
  try {
    const b = writeBatch(db);
    const clear = {};
    if (old.length) {
      // only figures not already in the private record (never overwrite a newer one)
      const have = (await getDoc(privSettings())).data() || {};
      const move = Object.fromEntries(old.filter((k) => have[k] === undefined).map((k) => [k, h[k]]));
      b.set(privSettings(), move, { merge: true });
      for (const k of old) clear[k] = deleteField();
    }
    if (snaps.length) {
      b.set(privNetWorth(), { months: Object.fromEntries(snaps.map(([m, v]) => [m, v.netWorth])) }, { merge: true });
      for (const [m, v] of snaps) { const { netWorth, ...rest } = v; void netWorth; clear['lockedMonths.' + m] = rest; }
    }
    b.update(hh(), clear);
    await b.commit();
  } catch (e) {
    reportError('Could not move the private figures: ' + explain(e));
  } finally {
    moving = false;
  }
}

let currentImporter = null;

// Reopen a closed month (Admin): the writes, as one batch for the caller to commit.
function reopenBatch(month, user) {
  const b = writeBatch(db);
  b.update(hh(), { ['lockedMonths.' + month]: deleteField() });
  b.set(privNetWorth(), {}, { merge: true });
  b.update(privNetWorth(), { ['months.' + month]: deleteField() });
  b.set(doc(col('changes')), { at: serverTimestamp(), atMs: Date.now(), byId: user.id, by: user.name, action: 'unlock', docId: month, before: null, after: null });
  return b;
}

export const actions = {
  // ---------- entries, always with a change-history record ----------
  // photo (optional): a small receipt photo (data text from lib/photo.js),
  // saved in its own list under the entry's id, in the same batch — so the
  // entry and its photo are saved together or not at all.
  // scanLine (optional): how the receipt reader did on this entry
  // (lib/scanAccuracy.js) — outcomes only, saved under the entry's id.
  saveTx(row, user, before = null, photo = null, scanLine = null) {
    const b = writeBatch(db);
    const ref = row.id ? docIn('transactions', row.id) : doc(col('transactions'));
    const changeId = logChange(b, user, before ? 'edit' : 'add', ref.id, before, row);
    b.set(ref, { ...clean(row), ...(photo ? { hasReceipt: true } : {}), changeId, updatedAt: serverTimestamp() });
    if (photo) b.set(docIn('receipts', ref.id), { photo, memberId: row.memberId, at: Date.now() });
    if (scanLine) b.set(docIn('scanChecks', ref.id), { ...scanLine, byId: user.id, at: Date.now() });
    fire(b.commit());
  },
  // The receipt photo of one entry (loaded only when someone asks to see it).
  async getReceipt(txId) {
    const snap = await getDoc(docIn('receipts', txId));
    return snap.exists() ? snap.data().photo : null;
  },
  patchTx(tx, patch, user) {
    const b = writeBatch(db);
    const changeId = logChange(b, user, 'edit', tx.id, tx, { ...tx, ...patch });
    b.update(docIn('transactions', tx.id), { ...patch, changeId, updatedAt: serverTimestamp() });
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
    b.update(hh(), { ['lockedMonths.' + month]: { by: user.name, byId: user.id, at: Date.now() } });
    b.set(privNetWorth(), { months: { [month]: netWorth } }, { merge: true });
    b.set(doc(col('changes')), { at: serverTimestamp(), atMs: Date.now(), byId: user.id, by: user.name, action: 'lock', docId: month, before: null, after: null });
    fire(b.commit());
  },
  unlockMonth(month, user) {
    fire(reopenBatch(month, user).commit());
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
    // Buy again: count it among the family's usual items (same batch).
    const key = favKey(row.item);
    if (key) b.set(docIn('favorites', key), { item: row.item, qty: row.qty || '', shop: row.shop || 'Other', count: increment(1), lastAt: Date.now(), byId: row.addedById }, { merge: true });
    // Returns the new item's id once the server has it (used to notify the
    // person it is for); a refusal is still shown by fire() as before.
    const saved = b.commit();
    fire(saved);
    return saved.then(() => ref.id, () => null);
  },
  // The person an item is for accepts it ("OK, I'll buy it").
  // Returns true once the server has it (then the asker is notified).
  // After Bought, whoever asked says thanks ('🙏') or ('👍'). Only the asker
  // can (the server lets the person who added an item change it).
  thankShopping(x, emoji) {
    const p = updateDoc(docIn('shopping', x.id), { thanks: emoji, thankedAt: Date.now(), updatedAt: serverTimestamp() });
    fire(p);
    return p.then(() => true, () => false);
  },
  acceptShopping(x, user) {
    const p = updateDoc(docIn('shopping', x.id), { acceptedById: user.id, acceptedBy: user.name, acceptedAt: Date.now(), updatedAt: serverTimestamp() });
    fire(p);
    return p.then(() => true, () => false);
  },
  // Tick an item bought (or back to not bought). Returns true once saved.
  tickShopping(x, user) {
    const p = updateDoc(docIn('shopping', x.id), x.done
      ? { done: false, doneById: '', doneBy: '', doneAt: 0, updatedAt: serverTimestamp() }
      : { done: true, doneById: user.id, doneBy: user.name, doneAt: Date.now(), updatedAt: serverTimestamp() });
    fire(p);
    return p.then(() => true, () => false);
  },
  // ★ pin or unpin a usual item; or take it off the Buy again row.
  pinFavorite(f, pinned) { fire(updateDoc(docIn('favorites', favKey(f.item)), { pinned })); },
  removeFavorite(f) { fire(deleteDoc(docIn('favorites', favKey(f.item)))); },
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
  // A deposit has matured: add its interest (after tax) as an Income entry,
  // with its change-history line, and mark the term as recorded. An
  // auto-renewing deposit also moves on to its next term (principal =
  // what was due). All in one step, so it can never be recorded twice.
  // pay = the payment received { date, amount }; patch = what changes on
  // the holding (lib/investments.js afterPayment). Until this is done the
  // interest is only receivable; this is the step that makes it income.
  recordInterest(inv, pay, user, fxRate, patch) {
    const b = writeBatch(db);
    const ref = doc(col('transactions'));
    const row = {
      type: 'income', date: pay.date, note: 'Interest — ' + inv.name, amount: pay.amount, currency: 'USD',
      category: 'Interest / Dividends', accountId: '', toAccountId: '', paidWith: '', fxRate,
      memberId: user.id, member: user.name, enteredById: user.id, enteredBy: user.name, createdAt: Date.now()
    };
    const changeId = logChange(b, user, 'add', ref.id, null, row);
    b.set(ref, { ...row, changeId, updatedAt: serverTimestamp() });
    b.update(docIn('investments', inv.id), { ...patch, updatedAt: serverTimestamp() });
    fire(b.commit());
  },
  // Admin "Start fresh": remove every record in the chosen lists.
  // includeClosed: also remove entries in closed months — each such month is
  // reopened first (recorded in the change history, like Reopen month) and
  // stays open afterwards, empty.
  // lists = { transactions: [...rows], shopping: [...], ... } (rows as loaded).
  // Entries are removed the same way as one by one: each with its receipt
  // photo and a "deleted" line in the change history (the server insists);
  // entries in a closed month are kept (the server refuses them) and counted.
  // To-buy items take their photo with them. Waits for the server and
  // returns { removed, keptLocked, failed }.
  async clearLists(lists, user, lockedMonths = {}, { includeClosed = false } = {}) {
    const out = { removed: 0, keptLocked: 0, failed: 0, reopened: 0 };
    if (includeClosed) {
      // the closed months that hold entries being removed: reopen them, one by one, and wait
      const months = [...new Set((lists.transactions || []).map((r) => String(r?.date || '').slice(0, 7)).filter((m) => lockedMonths[m]))];
      const still = { ...lockedMonths };
      for (const m of months) {
        try { await reopenBatch(m, user).commit(); delete still[m]; out.reopened++; } catch (e) { reportError(explain(e)); }
      }
      lockedMonths = still; // a month that would not reopen keeps its entries (counted below)
    }
    const ops = [];                     // one op = the writes for one record
    for (const [name, rows] of Object.entries(lists)) {
      for (const r of rows || []) {
        if (!r?.id) continue;
        if (name === 'transactions') {
          if (lockedMonths[String(r.date || '').slice(0, 7)]) { out.keptLocked++; continue; }
          ops.push((b) => {
            b.delete(docIn('transactions', r.id));
            if (r.hasReceipt) b.delete(docIn('receipts', r.id));
            logChange(b, user, 'delete', r.id, r, null);
          });
        } else if (name === 'shopping') {
          ops.push((b) => { b.delete(docIn('shopping', r.id)); if (r.hasPhoto) b.delete(docIn('shoppingPhotos', r.id)); });
        } else if (name === 'investments') {
          ops.push((b) => { b.delete(docIn('investments', r.id)); for (const f of r.files || []) b.delete(docIn('investmentFiles', f.id)); });
        } else {
          ops.push((b) => b.delete(docIn(name, r.id)));
        }
      }
    }
    // At most 150 records (≤ 450 writes) per batch, one batch after another.
    for (let i = 0; i < ops.length; i += 150) {
      const part = ops.slice(i, i + 150);
      const b = writeBatch(db);
      part.forEach((op) => op(b));
      try { await b.commit(); out.removed += part.length; } catch (e) { out.failed += part.length; reportError(explain(e)); }
    }
    return out;
  },
  // Admin: clear the problem log (the entries shown).
  clearProblems(list) {
    const b = writeBatch(db);
    for (const p of list.slice(0, 450)) b.delete(docIn('problems', p.id));
    fire(b.commit());
  },
  deleteRecord(listName, id) {
    fire(deleteDoc(docIn(listName, id)));
  },
  // ---------- files / photos kept with an investment ----------
  // The file is its own record (list "investmentFiles"); the investment
  // keeps only its name. Both are written in one step, so there is never
  // a name without a file. Returns true once the server has it.
  addInvestmentFile(inv, file, user) {
    const b = writeBatch(db);
    const ref = doc(col('investmentFiles'));
    const at = Date.now();
    b.set(ref, { invId: inv.id, name: file.name, data: file.data, byId: user.id, at });
    b.update(docIn('investments', inv.id), { files: arrayUnion({ id: ref.id, name: file.name, kind: file.kind, at }), updatedAt: serverTimestamp() });
    const p = b.commit();
    fire(p);
    return p.then(() => true, () => false);
  },
  removeInvestmentFile(inv, f) {
    const b = writeBatch(db);
    b.delete(docIn('investmentFiles', f.id));
    b.update(docIn('investments', inv.id), { files: (inv.files || []).filter((x) => x.id !== f.id), updatedAt: serverTimestamp() });
    fire(b.commit());
  },
  // One file's content (loaded only when someone taps to open it).
  async getInvestmentFile(id) {
    const snap = await getDoc(docIn('investmentFiles', id));
    return snap.exists() ? snap.data().data : null;
  },
  // Deleting an investment also deletes its files.
  deleteInvestment(inv) {
    const b = writeBatch(db);
    b.delete(docIn('investments', inv.id));
    for (const f of inv.files || []) b.delete(docIn('investmentFiles', f.id));
    fire(b.commit());
  },
  // Shared settings go on the household record; money figures (budgets,
  // opening cash, expected income) go to private/settings.
  updateSettings(patch) {
    const priv = Object.fromEntries(Object.entries(patch).filter(([k]) => isPrivateKey(k)));
    const shared = Object.fromEntries(Object.entries(patch).filter(([k]) => !isPrivateKey(k)));
    const b = writeBatch(db);
    if (Object.keys(priv).length) {
      b.set(privSettings(), {}, { merge: true }); // make sure it exists
      b.update(privSettings(), priv);             // exact replace, dotted keys allowed
    }
    if (Object.keys(shared).length) b.update(hh(), shared);
    fire(b.commit());
  },

  // First run: the owner creates the household and becomes its Admin,
  // both in one batch so the rules can check them together.
  async createHousehold(user, name) {
    const b = writeBatch(db);
    b.set(hh(), { ownerUid: user.uid, fxRate: DEFAULT_FX, createdAt: serverTimestamp() });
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
  // who is importing (for the change records): set by the Settings screen
  setImporter(user) { currentImporter = user; },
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
        writes.push([name, docIn(name, 'imp-' + String(row.id).replace(/[^\w-]/g, '_')), r]);
      }
    }
    // Firestore batches hold up to 500 writes; 200 records (+ 200 change
    // records for entries) per batch is safe.
    const me = currentImporter;
    for (let i = 0; i < writes.length; i += 200) {
      const b = writeBatch(db);
      for (const [name, ref, r] of writes.slice(i, i + 200)) {
        if (name === 'transactions') r.changeId = logChange(b, me, 'add', ref.id, null, r);
        b.set(ref, r);
      }
      await b.commit();
    }
    actions.updateSettings({
      fxRate: state.fxRate || DEFAULT_FX,
      openingBalanceUSD: state.openingBalanceUSD || 0,
      monthlyIncomeUSD: state.monthlyIncomeUSD || 0
    });
    return { written: writes.length, skipped };
  }
};
