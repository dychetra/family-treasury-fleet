// =====================================================================
// rules.test.mjs — checks firestore.rules against a LOCAL fake Firestore
// (the Firebase emulator), never your real data. Each test signs in as a
// different kind of person and checks what they can and cannot do.
// Run with:  npm run test:rules
// =====================================================================
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment, assertSucceeds, assertFails
} from '@firebase/rules-unit-testing';
import {
  doc, setDoc, getDoc, getDocs, collection, query, where, updateDoc, deleteDoc, writeBatch, addDoc
} from 'firebase/firestore';

const OWNER = 'owner@family.test';
const H = 'households/main';
let env;

// People used in the tests (uid -> sign-in token).
const owner = () => env.authenticatedContext('owner', { email: OWNER, email_verified: true }).firestore();
const ownerUnverified = () => env.authenticatedContext('owner', { email: OWNER, email_verified: false }).firestore();
const coadmin = () => env.authenticatedContext('kam', { email: 'kam@family.test', email_verified: true }).firestore();
const driver = () => env.authenticatedContext('drv', { email: 'drv@family.test', email_verified: true }).firestore();
const stranger = () => env.authenticatedContext('bad', { email: 'bad@evil.test', email_verified: true }).firestore();
const anon = () => env.unauthenticatedContext().firestore();

const tx = (extra) => ({ type: 'expense', amount: 10, currency: 'USD', date: '2026-11-28', fxRate: 4050, note: 't', ...extra });

// Saving an entry the way the app does: the entry and its change-history
// record in ONE batch, the entry carrying the record's id (changeId).
const NAMES = { owner: 'Owner', kam: 'Kam', drv: 'Drv' };
const ctxOf = (uid) => (uid === 'owner' ? owner() : uid === 'kam' ? coadmin() : driver());
let seq = 0;
function txBatch(uid, id, action, apply) {
  const db = ctxOf(uid);
  const b = writeBatch(db);
  const changeId = action === 'delete' ? 'del-' + id : 'c' + (++seq) + '-' + id;
  apply(b, db, changeId);
  b.set(doc(db, H, 'changes/' + changeId), { at: 1, atMs: 1, byId: uid, by: NAMES[uid], action, docId: id, before: null, after: null });
  return b;
}
const addTx = (uid, id, data, more) => txBatch(uid, id, 'add', (b, db, c) => {
  b.set(doc(db, H, 'transactions/' + id), { member: NAMES[data.memberId] ?? '', createdAt: Date.now(), ...data, changeId: c });
  if (more) more(b, db);
}).commit();
const editTx = (uid, id, patch) => txBatch(uid, id, 'edit', (b, db, c) => b.update(doc(db, H, 'transactions/' + id), { ...patch, changeId: c })).commit();
const delTx = (uid, id, more) => txBatch(uid, id, 'delete', (b, db) => { b.delete(doc(db, H, 'transactions/' + id)); if (more) more(b, db); }).commit();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-family-rules',
    firestore: {
      host: '127.0.0.1', port: 8080,
      rules: readFileSync('firestore.rules.template', 'utf8').replaceAll('__OWNER_EMAIL__', OWNER)
    }
  });
});
after(async () => env.cleanup());

// Fresh household for every test, written with rules switched off.
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, H), { ownerUid: 'owner', fxRate: 4050 });
    await setDoc(doc(db, H, 'members/owner'), { name: 'Owner', role: 'Admin', vehiclePlate: '' });
    await setDoc(doc(db, H, 'members/kam'), { name: 'Kam', role: 'Co-Admin', vehiclePlate: '' });
    await setDoc(doc(db, H, 'members/drv'), { name: 'Drv', role: 'Driver', vehiclePlate: '2AB-1111' });
    await setDoc(doc(db, H, 'transactions/t-owner'), tx({ type: 'income', memberId: 'owner', enteredById: 'owner' }));
    await setDoc(doc(db, H, 'transactions/t-float'), tx({ type: 'transfer', memberId: 'drv', enteredById: 'owner' }));
    await setDoc(doc(db, H, 'vehicles/v1'), { plate: '2AB-1111' });
    await setDoc(doc(db, H, 'vehicles/v2'), { plate: '2AB-2222' });
    await setDoc(doc(db, H, 'investments/i1'), { name: 'FD', principalUSD: 1000 });
    await setDoc(doc(db, H, 'insurances/p1'), { asset: 'Car' });
    await setDoc(doc(db, H, 'vaultItems/d1'), { title: 'Sticker', uploadedById: 'owner', verified: false });
  });
});

// ---------- people outside the family ----------
test('not signed in: can read nothing', async () => {
  await assertFails(getDoc(doc(anon(), H)));
  await assertFails(getDocs(collection(anon(), H, 'transactions')));
});

test('stranger: cannot read data, cannot make themself a member or Admin', async () => {
  const db = stranger();
  await assertFails(getDoc(doc(db, H)));
  await assertFails(getDocs(collection(db, H, 'transactions')));
  await assertFails(getDocs(collection(db, H, 'members')));
  await assertFails(setDoc(doc(db, H, 'members/bad'), { name: 'Bad', role: 'Admin' }));
  await assertFails(setDoc(doc(db, H, 'members/bad'), { name: 'Bad', role: 'Driver' }));
  // can check their own (missing) member record without an error
  await assertSucceeds(getDoc(doc(db, H, 'members/bad')));
});

test('stranger: may ask to join, but only as themself and only with name/email', async () => {
  const db = stranger();
  await assertSucceeds(setDoc(doc(db, H, 'joinRequests/bad'), { name: 'Bad', email: 'bad@evil.test', emailVerified: true }));
  await assertFails(setDoc(doc(db, H, 'joinRequests/someone'), { name: 'X', email: 'bad@evil.test' }));
  await assertFails(setDoc(doc(db, H, 'joinRequests/bad'), { name: 'Bad', email: 'bad@evil.test', role: 'Admin' }));
  await assertFails(setDoc(doc(db, H, 'joinRequests/bad'), { name: 'Bad', email: 'owner@family.test' }));
});

// ---------- first-run household creation ----------
test('only the verified owner email can create a household', async () => {
  await env.clearFirestore();
  const make = (db, uid) => {
    const b = writeBatch(db);
    b.set(doc(db, H), { ownerUid: uid, fxRate: 4050 });
    b.set(doc(db, H, 'members/' + uid), { name: 'X', role: 'Admin' });
    return b.commit();
  };
  await assertFails(make(stranger(), 'bad'));
  await assertFails(make(ownerUnverified(), 'owner'));
  await assertSucceeds(make(owner(), 'owner'));
});

// ---------- Admin ----------
test('admin: approve a member; cannot remove the owner or change ownerUid', async () => {
  const db = owner();
  await assertSucceeds(setDoc(doc(db, H, 'members/new'), { name: 'New', role: 'Driver' }));
  await assertFails(setDoc(doc(db, H, 'members/new2'), { name: 'New', role: 'SuperUser' }));
  await assertFails(deleteDoc(doc(db, H, 'members/owner')));
  await assertFails(updateDoc(doc(db, H), { ownerUid: 'kam' }));
  await assertSucceeds(updateDoc(doc(db, H), { fxRate: 4100 }));
  await assertSucceeds(getDocs(collection(db, H, 'investments')));
});

test('server refuses an entry with zero amount or a bad currency', async () => {
  const db = owner();
  void db;
  await assertFails(addTx('owner', 'z', tx({ amount: 0, memberId: 'owner', enteredById: 'owner' })));
  await assertFails(addTx('owner', 'z', tx({ currency: 'EUR', memberId: 'owner', enteredById: 'owner' })));
});

// ---------- Co-Admin ----------
test('co-admin: sees the ledger and investments; cannot manage people or settings', async () => {
  const db = coadmin();
  await assertSucceeds(getDocs(collection(db, H, 'transactions')));
  await assertSucceeds(getDocs(collection(db, H, 'insurances')));
  await assertSucceeds(getDocs(collection(db, H, 'investments')));                 // Co-Admin sees investments
  await assertSucceeds(setDoc(doc(db, H, 'investments/k1'), { name: 'TD', principalUSD: 500 })); // and may add / edit
  await assertSucceeds(deleteDoc(doc(db, H, 'investments/k1')));
  await assertFails(getDocs(collection(db, H, 'loans')));                         // loans stay Admin-only
  await assertFails(updateDoc(doc(db, H, 'members/drv'), { role: 'Admin' }));
  await assertFails(updateDoc(doc(db, H, 'members/kam'), { role: 'Admin' })); // cannot promote herself
  await assertFails(updateDoc(doc(db, H), { fxRate: 1 }));
  await assertFails(getDocs(collection(db, H, 'joinRequests')));
});

// ---------- day plans ----------
const plan = (extra) => ({ title: 'Buy offerings', date: '2026-12-02', done: false, ...extra });

test('day plans: every member reads and adds in own name; strangers cannot', async () => {
  await assertSucceeds(setDoc(doc(driver(), H, 'plans/p1'), plan({ createdById: 'drv' })));
  await assertSucceeds(getDocs(collection(coadmin(), H, 'plans')));
  await assertSucceeds(getDocs(collection(driver(), H, 'plans')));
  await assertFails(setDoc(doc(driver(), H, 'plans/p2'), plan({ createdById: 'owner' })));   // not in someone else's name
  await assertFails(setDoc(doc(driver(), H, 'plans/p3'), plan({ createdById: 'drv', title: '' })));
  await assertFails(getDocs(collection(stranger(), H, 'plans')));
  await assertFails(setDoc(doc(stranger(), H, 'plans/p4'), plan({ createdById: 'bad' })));
});

test('day plans: who may tick, edit and delete', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), H, 'plans/forDrv'), plan({ createdById: 'owner', forMemberId: 'drv' }));
    await setDoc(doc(ctx.firestore(), H, 'plans/ownerOnly'), plan({ createdById: 'owner', forMemberId: '' }));
  });
  await assertSucceeds(updateDoc(doc(driver(), H, 'plans/forDrv'), { done: true }));            // it is for them
  await assertFails(updateDoc(doc(driver(), H, 'plans/ownerOnly'), { done: true }));           // not theirs
  await assertFails(updateDoc(doc(driver(), H, 'plans/forDrv'), { createdById: 'drv' }));       // cannot take it over
  await assertFails(deleteDoc(doc(driver(), H, 'plans/forDrv')));                              // only maker or manager
  await assertSucceeds(updateDoc(doc(coadmin(), H, 'plans/ownerOnly'), { done: true }));       // manager
  await assertSucceeds(deleteDoc(doc(coadmin(), H, 'plans/ownerOnly')));
});

// ---------- IDs and passports (fake test values only) ----------
test('ID documents: managers see all; a member sees only their own; nobody else', async () => {
  const idDoc = (extra) => ({ personName: 'Test Person', docType: 'Passport', number: 'TEST-0001', memberId: '', expiryDate: '2030-01-01', ...extra });
  await assertSucceeds(setDoc(doc(owner(), H, 'idDocs/a'), idDoc({ memberId: 'drv' })));
  await assertSucceeds(setDoc(doc(coadmin(), H, 'idDocs/b'), idDoc({ memberId: 'owner', docType: 'National ID' })));
  await assertSucceeds(getDocs(collection(coadmin(), H, 'idDocs')));
  // driver: may read only the document linked to them
  await assertFails(getDocs(collection(driver(), H, 'idDocs')));
  await assertSucceeds(getDocs(query(collection(driver(), H, 'idDocs'), where('memberId', '==', 'drv'))));
  await assertSucceeds(getDoc(doc(driver(), H, 'idDocs/a')));
  await assertFails(getDoc(doc(driver(), H, 'idDocs/b')));
  // driver cannot add or change, not even their own
  await assertFails(setDoc(doc(driver(), H, 'idDocs/c'), idDoc({ memberId: 'drv' })));
  await assertFails(updateDoc(doc(driver(), H, 'idDocs/a'), { number: 'TEST-9999' }));
  await assertFails(deleteDoc(doc(driver(), H, 'idDocs/a')));
  // bad data and strangers refused
  await assertFails(setDoc(doc(owner(), H, 'idDocs/d'), idDoc({ docType: 'Driving licence' })));
  await assertFails(setDoc(doc(owner(), H, 'idDocs/e'), idDoc({ number: '' })));
  await assertFails(getDoc(doc(stranger(), H, 'idDocs/a')));
  await assertFails(getDocs(collection(anon(), H, 'idDocs')));
});

// ---------- birthdays ----------
test('birthdays: family reads; only Admin / Co-Admin change; strangers see nothing', async () => {
  const bd = { name: 'Test Child', birthDate: '2004-10-04' };
  await assertSucceeds(setDoc(doc(coadmin(), H, 'birthdays/b1'), bd));
  await assertSucceeds(getDocs(collection(driver(), H, 'birthdays')));
  await assertFails(setDoc(doc(driver(), H, 'birthdays/b2'), bd));
  await assertFails(updateDoc(doc(driver(), H, 'birthdays/b1'), { birthDate: '2004-10-05' }));
  await assertFails(deleteDoc(doc(driver(), H, 'birthdays/b1')));
  await assertFails(setDoc(doc(owner(), H, 'birthdays/b3'), { name: '', birthDate: '2004-10-04' }));
  await assertFails(getDocs(collection(stranger(), H, 'birthdays')));
  await assertSucceeds(deleteDoc(doc(owner(), H, 'birthdays/b1')));
});

// ---------- monthly recurring entries ----------
const rec = (extra) => ({ note: 'School fees', type: 'expense', amount: 120, currency: 'USD', day: 5, active: 'yes', ...extra });

test('recurring: Admin / Co-Admin manage them; drivers and strangers cannot see them', async () => {
  await assertSucceeds(setDoc(doc(owner(), H, 'recurring/r1'), rec()));
  await assertSucceeds(setDoc(doc(coadmin(), H, 'recurring/r2'), rec({ note: 'Electricity', currency: 'KHR', amount: 250000, day: 31 })));
  await assertSucceeds(getDocs(collection(coadmin(), H, 'recurring')));
  await assertFails(getDocs(collection(driver(), H, 'recurring')));
  await assertFails(setDoc(doc(driver(), H, 'recurring/r3'), rec()));
  await assertFails(getDocs(collection(stranger(), H, 'recurring')));
  await assertSucceeds(deleteDoc(doc(coadmin(), H, 'recurring/r2')));
});

test('recurring: server refuses a bad amount, day, type or currency', async () => {
  await assertFails(setDoc(doc(owner(), H, 'recurring/b1'), rec({ amount: 0 })));
  await assertFails(setDoc(doc(owner(), H, 'recurring/b2'), rec({ day: 0 })));
  await assertFails(setDoc(doc(owner(), H, 'recurring/b3'), rec({ day: 32 })));
  await assertFails(setDoc(doc(owner(), H, 'recurring/b4'), rec({ type: 'transfer' })));
  await assertFails(setDoc(doc(owner(), H, 'recurring/b5'), rec({ currency: 'EUR' })));
  await assertFails(setDoc(doc(owner(), H, 'recurring/b6'), rec({ note: '' })));
});

// ---------- accounts (cash / bank / e-wallet) ----------
const acct = (extra) => ({ name: 'ABA', kind: 'Bank', currency: 'USD', openingBalance: 500, openingDate: '2026-11-01', ...extra });

test('accounts: Admin / Co-Admin manage them and record balance checks; others cannot see them', async () => {
  await assertSucceeds(setDoc(doc(owner(), H, 'accounts/a1'), acct()));
  await assertSucceeds(updateDoc(doc(coadmin(), H, 'accounts/a1'), { 'checks.2026-11': { balance: 480, date: '2026-11-30' } }));
  await assertFails(getDocs(collection(driver(), H, 'accounts')));
  await assertFails(setDoc(doc(driver(), H, 'accounts/a2'), acct()));
  await assertFails(getDocs(collection(stranger(), H, 'accounts')));
  await assertFails(setDoc(doc(owner(), H, 'accounts/a3'), acct({ currency: 'EUR' })));
  await assertFails(setDoc(doc(owner(), H, 'accounts/a4'), acct({ openingBalance: '500' })));
});

// ---------- editing entries ----------
test('editing: managers correct any entry; a driver only their own, within 24 hours', async () => {
  const now = Date.now();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, H, 'transactions/d-new'), tx({ memberId: 'drv', member: 'Drv', enteredById: 'drv', createdAt: now - 3600000 }));
    await setDoc(doc(db, H, 'transactions/d-old'), tx({ memberId: 'drv', member: 'Drv', enteredById: 'drv', createdAt: now - 2 * 86400000 }));
  });
  // managers
  await assertSucceeds(editTx('kam', 't-owner', { amount: 12, accountId: 'a1' }));
  await assertSucceeds(editTx('owner', 'd-old', { amount: 11 }));
  // driver: own, recent entry
  await assertSucceeds(editTx('drv', 'd-new', { amount: 15, note: 'fixed' }));
  // ...but not into income, not to someone else, not with a new createdAt
  await assertFails(editTx('drv', 'd-new', { type: 'income' }));
  await assertFails(editTx('drv', 'd-new', { memberId: 'owner' }));
  await assertFails(editTx('drv', 'd-new', { createdAt: now }));
  await assertFails(editTx('drv', 'd-new', { amount: 0 }));
  // driver: too old, or not theirs
  await assertFails(editTx('drv', 'd-old', { amount: 15 }));
  await assertFails(editTx('drv', 't-float', { amount: 999 }));
});

// ---------- closed (locked) months ----------
test('locked month: nobody can add, change or delete its entries; Admin alone locks / reopens', async () => {
  const now = Date.now();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, H, 'transactions/oct'), tx({ date: '2026-10-15', memberId: 'owner', enteredById: 'owner' }));
    await setDoc(doc(db, H, 'transactions/d-oct'), tx({ date: '2026-10-20', memberId: 'drv', enteredById: 'drv', createdAt: now - 3600000 }));
  });
  // Co-Admin cannot close a month; Admin can.
  await assertFails(updateDoc(doc(coadmin(), H), { 'lockedMonths.2026-10': { by: 'Kam' } }));
  await assertSucceeds(updateDoc(doc(owner(), H), { 'lockedMonths.2026-10': { by: 'Owner', at: now } }));
  // October is now closed for everyone, Admin included.
  await assertFails(addTx('owner', 'new-oct', tx({ date: '2026-10-31', memberId: 'owner', enteredById: 'owner' })));
  await assertFails(editTx('owner', 'oct', { amount: 99 }));
  await assertFails(delTx('kam', 'oct'));
  await assertFails(editTx('drv', 'd-oct', { amount: 15 }));
  await assertFails(delTx('drv', 'd-oct'));
  // ...and an open-month entry cannot be moved INTO the closed month.
  await assertFails(editTx('owner', 't-owner', { date: '2026-10-10' }));
  // November is still open.
  await assertSucceeds(editTx('owner', 't-owner', { amount: 11 }));
  await assertSucceeds(addTx('owner', 'new-nov', tx({ date: '2026-11-02', memberId: 'owner', enteredById: 'owner' })));
  // Reopening October allows changes again.
  const { deleteField } = await import('firebase/firestore');
  await assertSucceeds(updateDoc(doc(owner(), H), { 'lockedMonths.2026-10': deleteField() }));
  await assertSucceeds(editTx('owner', 'oct', { amount: 99 }));
});

// ---------- change history ----------
test('change history: add-only, in your own name; only managers read it', async () => {
  const change = (by, extra) => ({ byId: by, by: NAMES[by], action: 'edit', docId: 't1', at: 1, ...extra });
  await assertSucceeds(setDoc(doc(driver(), H, 'changes/c1'), change('drv')));
  await assertSucceeds(setDoc(doc(coadmin(), H, 'changes/c2'), change('kam', { action: 'delete' })));
  await assertFails(setDoc(doc(driver(), H, 'changes/c3'), change('owner'))); // not in someone else's name
  await assertFails(setDoc(doc(owner(), H, 'changes/c4'), change('owner', { action: 'wipe' })));
  await assertFails(updateDoc(doc(owner(), H, 'changes/c1'), { by: 'x' })); // cannot be edited...
  await assertFails(deleteDoc(doc(owner(), H, 'changes/c1'))); // ...or removed, even by the Admin
  await assertSucceeds(getDocs(collection(coadmin(), H, 'changes')));
  await assertFails(getDocs(collection(driver(), H, 'changes')));
  await assertFails(getDocs(collection(stranger(), H, 'changes')));
});

// ---------- loans ----------
test('loans: Admin only; validated', async () => {
  const loan = (extra) => ({ lender: 'TEST Bank', currency: 'USD', balance: 25000, ...extra });
  await assertSucceeds(setDoc(doc(owner(), H, 'loans/l1'), loan()));
  await assertFails(getDocs(collection(coadmin(), H, 'loans')));
  await assertFails(setDoc(doc(coadmin(), H, 'loans/l2'), loan()));
  await assertFails(getDocs(collection(driver(), H, 'loans')));
  await assertFails(setDoc(doc(owner(), H, 'loans/l3'), loan({ balance: -1 })));
  await assertFails(setDoc(doc(owner(), H, 'loans/l4'), loan({ currency: 'EUR' })));
});

// ---------- Driver ----------
test('driver: sees only own entries and own car', async () => {
  const db = driver();
  await assertFails(getDocs(collection(db, H, 'transactions')));
  await assertSucceeds(getDocs(query(collection(db, H, 'transactions'), where('memberId', '==', 'drv'))));
  await assertFails(getDoc(doc(db, H, 'transactions/t-owner')));
  await assertFails(getDocs(collection(db, H, 'vehicles')));
  await assertSucceeds(getDocs(query(collection(db, H, 'vehicles'), where('plate', '==', '2AB-1111'))));
  await assertFails(getDocs(query(collection(db, H, 'vehicles'), where('plate', '==', '2AB-2222'))));
  await assertFails(getDocs(collection(db, H, 'investments')));
  await assertFails(getDocs(collection(db, H, 'insurances')));
});

test('driver: can log own expense/float only; cannot log income or for others', async () => {
  const db = driver();
  await assertSucceeds(addTx('drv', 'd1', tx({ memberId: 'drv', enteredById: 'drv' })));
  await assertSucceeds(addTx('drv', 'd2', tx({ type: 'transfer', memberId: 'drv', enteredById: 'drv' })));
  await assertFails(addTx('drv', 'd3', tx({ type: 'income', memberId: 'drv', enteredById: 'drv' })));
  await assertFails(addTx('drv', 'd4', tx({ memberId: 'owner', enteredById: 'drv' })));
  await assertFails(addTx('drv', 'd5', tx({ memberId: 'drv', enteredById: 'owner' })));
  // can delete what they typed, not the float the Admin gave them
  await assertSucceeds(delTx('drv', 'd1'));
  await assertFails(delTx('drv', 't-float'));
  await assertFails(editTx('drv', 't-float', { amount: 999 }));
  void db;
});

test('driver: cannot mark road tax paid, cannot self-verify documents', async () => {
  const db = driver();
  await assertFails(updateDoc(doc(db, H, 'vehicles/v1'), { taxPaid: true }));
  await assertSucceeds(setDoc(doc(db, H, 'vaultItems/x'), { title: 'Receipt', uploadedById: 'drv', verified: false }));
  await assertFails(setDoc(doc(db, H, 'vaultItems/y'), { title: 'Receipt', uploadedById: 'drv', verified: true }));
  await assertFails(updateDoc(doc(db, H, 'vaultItems/x'), { verified: true }));
  await assertFails(updateDoc(doc(db, H, 'members/drv'), { role: 'Admin' }));
});

// ---------- receipt photos ----------
const JPEG = 'data:image/jpeg;base64,' + 'A'.repeat(1000);
test('receipt photos: saved with the entry, seen only by who sees the entry', async () => {
  // a driver saves an expense and its photo together, in one batch
  const d = driver();
  await assertSucceeds(addTx('drv', 'r1', tx({ memberId: 'drv', enteredById: 'drv', hasReceipt: true }),
    (b, db) => b.set(doc(db, H, 'receipts/r1'), { photo: JPEG, memberId: 'drv', at: 1 })));
  await assertSucceeds(getDoc(doc(d, H, 'receipts/r1')));
  await assertSucceeds(getDoc(doc(coadmin(), H, 'receipts/r1')));   // managers see it
  // a driver cannot put a photo under someone else's name, or read others'
  await assertFails(setDoc(doc(d, H, 'receipts/r2'), { photo: JPEG, memberId: 'owner', at: 1 }));
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), H, 'receipts/r3'), { photo: JPEG, memberId: 'owner', at: 1 }));
  await assertFails(getDoc(doc(d, H, 'receipts/r3')));
  await assertFails(getDoc(doc(stranger(), H, 'receipts/r1')));
  // only a small JPEG photo, nothing else
  await assertFails(setDoc(doc(d, H, 'receipts/r4'), { photo: 'data:image/png;base64,AAAA', memberId: 'drv', at: 1 }));
  await assertFails(setDoc(doc(d, H, 'receipts/r5'), { photo: JPEG + 'A'.repeat(200000), memberId: 'drv', at: 1 }));
  await assertFails(setDoc(doc(d, H, 'receipts/r6'), { photo: JPEG, memberId: 'drv', at: 1, extra: 'x' }));
  // deleting the entry deletes its photo too
  await assertSucceeds(delTx('drv', 'r1', (b, db) => b.delete(doc(db, H, 'receipts/r1'))));
  await assertFails(deleteDoc(doc(d, H, 'receipts/r3'))); // not theirs
});

// ---------- the "to buy" list ----------
test('to-buy list: everyone adds in their own name and ticks; only the adder or a manager deletes', async () => {
  const d = driver(), k = coadmin();
  await assertSucceeds(setDoc(doc(d, H, 'shopping/s1'), { item: 'Rice 5 kg', done: false, addedById: 'drv', addedBy: 'Drv', at: 1 }));
  await assertFails(setDoc(doc(d, H, 'shopping/s2'), { item: 'Milk', done: false, addedById: 'owner', at: 1 }));   // not in someone else's name
  await assertFails(setDoc(doc(d, H, 'shopping/s3'), { item: '', done: false, addedById: 'drv', at: 1 }));         // empty
  await assertSucceeds(getDoc(doc(k, H, 'shopping/s1')));                                                         // the family sees it
  await assertSucceeds(updateDoc(doc(k, H, 'shopping/s1'), { done: true, doneById: 'kam', doneBy: 'Kam' }));       // anyone ticks it off
  await assertFails(updateDoc(doc(k, H, 'shopping/s1'), { addedById: 'kam' }));                                    // who added it is fixed
  await assertFails(getDoc(doc(stranger(), H, 'shopping/s1')));
  await assertSucceeds(setDoc(doc(k, H, 'shopping/s4'), { item: 'Soap', done: false, addedById: 'kam', at: 1 }));
  await assertFails(deleteDoc(doc(d, H, 'shopping/s4')));                                                         // not the driver's
  await assertSucceeds(deleteDoc(doc(d, H, 'shopping/s1')));                                                      // their own
  await assertSucceeds(deleteDoc(doc(owner(), H, 'shopping/s4')));                                                // a manager
});

test('to-buy photos and savings goals', async () => {
  const d = driver(), k = coadmin(), o = owner();
  const JPG = 'data:image/jpeg;base64,' + 'B'.repeat(500);
  // an item FOR the driver, with its photo, added by the Co-Admin in one batch
  const b = writeBatch(k);
  b.set(doc(k, H, 'shopping/p1'), { item: 'Milk', done: false, addedById: 'kam', forMemberId: 'drv', forName: 'Drv', hasPhoto: true, at: 1 });
  b.set(doc(k, H, 'shoppingPhotos/p1'), { photo: JPG, addedById: 'kam', at: 1 });
  await assertSucceeds(b.commit());
  await assertSucceeds(getDoc(doc(d, H, 'shoppingPhotos/p1')));                                   // the driver sees the photo
  await assertFails(setDoc(doc(d, H, 'shoppingPhotos/p2'), { photo: JPG, addedById: 'kam', at: 1 })); // not in someone else's name
  await assertFails(setDoc(doc(d, H, 'shoppingPhotos/p3'), { photo: 'data:text/html;base64,AAAA', addedById: 'drv', at: 1 }));
  await assertFails(deleteDoc(doc(d, H, 'shoppingPhotos/p1')));                                   // not theirs
  await assertFails(getDoc(doc(stranger(), H, 'shoppingPhotos/p1')));
  // savings goals: Admin and Co-Admin only
  const goal = { name: 'School fees', targetUSD: 3000, targetDate: '2027-08-31', entries: [] };
  await assertSucceeds(setDoc(doc(k, H, 'goals/g1'), goal));
  await assertSucceeds(updateDoc(doc(o, H, 'goals/g1'), { entries: [{ amountUSD: 100, date: '2026-11-29' }] }));
  await assertFails(getDoc(doc(d, H, 'goals/g1')));
  await assertFails(setDoc(doc(d, H, 'goals/g2'), goal));
  await assertFails(setDoc(doc(k, H, 'goals/g3'), { ...goal, targetUSD: -5 }));
});


// =====================================================================
// Security review findings (round 20) — each test failed before the fix.
// =====================================================================
test('review 1: private figures — drivers cannot read them; net worth is Admin only', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, H, 'private/settings'), { openingBalanceUSD: 1000, budgets: { Health: 100 }, openingByMember: { owner: 5 } });
    await setDoc(doc(db, H, 'private/netWorth'), { months: { '2026-10': { net: 1 } } });
  });
  await assertFails(getDoc(doc(driver(), H, 'private/settings')));
  await assertFails(getDoc(doc(driver(), H, 'private/netWorth')));
  await assertSucceeds(getDoc(doc(coadmin(), H, 'private/settings')));
  await assertFails(getDoc(doc(coadmin(), H, 'private/netWorth')));
  await assertSucceeds(getDoc(doc(owner(), H, 'private/netWorth')));
  await assertFails(setDoc(doc(coadmin(), H, 'private/settings'), { budgets: {} }));
  await assertSucceeds(setDoc(doc(owner(), H, 'private/settings'), { budgets: {} }, { merge: true }));
  await assertFails(getDoc(doc(stranger(), H, 'private/settings')));
});

test('review 2: a driver cannot date an entry in the future to keep editing it', async () => {
  await assertFails(addTx('drv', 'fut', tx({ memberId: 'drv', enteredById: 'drv', createdAt: Date.now() + 86400000 })));
  await assertSucceeds(addTx('drv', 'ok', tx({ memberId: 'drv', enteredById: 'drv' })));
});

test('review 3: a driver cannot touch family accounts, fake a return, or use another name', async () => {
  const mine = (extra) => tx({ memberId: 'drv', enteredById: 'drv', ...extra });
  await assertFails(addTx('drv', 'x1', mine({ type: 'transfer', toAccountId: 'acc1' })));
  await assertFails(addTx('drv', 'x2', mine({ accountId: 'acc1' })));
  await assertFails(addTx('drv', 'x3', mine({ type: 'transfer', floatReturn: true })));
  await assertFails(addTx('drv', 'x4', mine({ member: 'Owner' })));
  await assertFails(addTx('drv', 'x5', mine({ somethingElse: 'x' })));
  await assertSucceeds(addTx('drv', 'x6', mine({ accountId: '', toAccountId: '', paidWith: 'Cash' })));
  await assertFails(editTx('drv', 'x6', { toAccountId: 'acc1' }));
});

test('review 4: every entry change must come with its own change record, in the real name', async () => {
  // a manager writing an entry with no change record
  await assertFails(updateDoc(doc(owner(), H, 'transactions/t-owner'), { amount: 99 }));
  await assertFails(setDoc(doc(owner(), H, 'transactions/n1'), { ...tx({ memberId: 'owner', enteredById: 'owner' }), changeId: 'nope' }));
  await assertFails(deleteDoc(doc(owner(), H, 'transactions/t-owner')));
  // reusing an old record instead of writing a new one
  await assertSucceeds(editTx('owner', 't-owner', { amount: 20 }));
  const { getDoc: g } = await import('firebase/firestore');
  const used = (await g(doc(owner(), H, 'transactions/t-owner'))).data().changeId;
  await assertFails(updateDoc(doc(owner(), H, 'transactions/t-owner'), { amount: 21, changeId: used }));
  // records in someone else's name, or with extra fields
  await assertFails(setDoc(doc(driver(), H, 'changes/f1'), { byId: 'drv', by: 'Owner', action: 'edit', docId: 't1', at: 1 }));
  await assertFails(setDoc(doc(driver(), H, 'changes/f2'), { byId: 'drv', by: 'Drv', action: 'edit', docId: 't1', at: 1, junk: 'x'.repeat(5000) }));
});

test('review 5: a join request cannot claim a verified email that is not', async () => {
  const unverified = env.authenticatedContext('new1', { email: 'relative@family.test', email_verified: false }).firestore();
  await assertFails(setDoc(doc(unverified, H, 'joinRequests/new1'), { name: 'Relative', email: 'relative@family.test', emailVerified: true, createdAt: 1 }));
  await assertSucceeds(setDoc(doc(unverified, H, 'joinRequests/new1'), { name: 'Relative', email: 'relative@family.test', emailVerified: false, createdAt: 1 }));
});

test('review 6: a driver cannot overwrite someone else\'s receipt photo', async () => {
  const JPG = 'data:image/jpeg;base64,' + 'C'.repeat(200);
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), H, 'receipts/other'), { photo: JPG, memberId: 'owner', at: 1 }));
  await assertFails(setDoc(doc(driver(), H, 'receipts/other'), { photo: JPG, memberId: 'drv', at: 2 }));
});

test('review 8: no Admin can demote the owner', async () => {
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), H, 'members/kam'), { name: 'Kam', role: 'Admin', vehiclePlate: '' }));
  await assertFails(updateDoc(doc(coadmin(), H, 'members/owner'), { role: 'Co-Admin' }));
  await assertSucceeds(updateDoc(doc(coadmin(), H, 'members/owner'), { vehiclePlate: '2AB-1111' }));
});

test('review 9: the to-buy list — others may tick an item off but not rewrite it', async () => {
  await assertSucceeds(setDoc(doc(owner(), H, 'shopping/s9'), { item: 'Rice', done: false, addedById: 'owner', at: 1 }));
  await assertFails(updateDoc(doc(driver(), H, 'shopping/s9'), { item: 'Something else' }));
  await assertSucceeds(updateDoc(doc(driver(), H, 'shopping/s9'), { done: true, doneById: 'drv', doneBy: 'Drv', doneAt: 1 }));
});

test('review (suspicion): a driver with no car assigned sees no car', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, H, 'members/drv'), { name: 'Drv', role: 'Driver', vehiclePlate: '' });
    await setDoc(doc(db, H, 'vehicles/blank'), { plate: '' });
  });
  await assertFails(getDocs(query(collection(driver(), H, 'vehicles'), where('plate', '==', ''))));
});

test('receipt-reading accuracy lines: added in your own name with outcomes only; managers read', async () => {
  const line = (byId, extra) => ({ source: 'claude', month: '2026-11', warned: 0, byId, at: 1,
    fields: { amount: 'ok', currency: 'ok', date: 'changed', shop: 'ok', category: 'missing', paidWith: 'ok' }, ...extra });
  await assertSucceeds(setDoc(doc(driver(), H, 'scanChecks/a1'), line('drv')));
  await assertFails(setDoc(doc(driver(), H, 'scanChecks/a2'), line('owner')));                  // not in someone else's name
  await assertFails(setDoc(doc(driver(), H, 'scanChecks/a3'), line('drv', { amount: 4.7 })));    // no amounts
  await assertFails(setDoc(doc(driver(), H, 'scanChecks/a4'), line('drv', { fields: { amount: 'ok', note: 'TEST CAFE' } })));
  await assertFails(getDoc(doc(driver(), H, 'scanChecks/a1')));                                  // drivers do not read them
  await assertSucceeds(getDoc(doc(coadmin(), H, 'scanChecks/a1')));
  await assertFails(updateDoc(doc(owner(), H, 'scanChecks/a1'), { warned: 5 }));
});

test('problem log: added in your own name and real name, message only; only the Admin reads and clears', async () => {
  const p = (byId, by, extra) => ({ at: 1, byId, by, role: 'Driver', screen: 'spending', kind: 'sync', message: 'Not allowed', ...extra });
  await assertSucceeds(setDoc(doc(driver(), H, 'problems/p1'), p('drv', 'Drv')));
  await assertFails(setDoc(doc(driver(), H, 'problems/p2'), p('drv', 'Owner')));                    // someone else's name
  await assertFails(setDoc(doc(driver(), H, 'problems/p3'), p('owner', 'Owner')));
  await assertFails(setDoc(doc(driver(), H, 'problems/p4'), p('drv', 'Drv', { message: 'x'.repeat(301) })));
  await assertFails(setDoc(doc(driver(), H, 'problems/p5'), p('drv', 'Drv', { amount: 50 })));       // no data fields
  await assertFails(getDoc(doc(driver(), H, 'problems/p1')));
  await assertFails(getDoc(doc(coadmin(), H, 'problems/p1')));
  await assertSucceeds(getDoc(doc(owner(), H, 'problems/p1')));
  await assertFails(updateDoc(doc(owner(), H, 'problems/p1'), { message: 'edited' }));
  await assertSucceeds(deleteDoc(doc(owner(), H, 'problems/p1')));
  await assertFails(setDoc(doc(stranger(), H, 'problems/p6'), p('bad', 'Bad')));
});

test('usual items (Buy again): shared; counted in your own name; names and amounts only, no prices', async () => {
  const { increment } = await import('firebase/firestore');
  const fav = (byId, extra) => ({ item: 'Rice', qty: '5 kg', shop: 'Market', count: 1, lastAt: 1, byId, ...extra });
  await assertSucceeds(setDoc(doc(driver(), H, 'favorites/rice'), fav('drv')));
  await assertSucceeds(setDoc(doc(coadmin(), H, 'favorites/rice'), { ...fav('kam'), count: increment(1) }, { merge: true }));  // counted again by someone else
  await assertSucceeds(updateDoc(doc(driver(), H, 'favorites/rice'), { pinned: true }));
  await assertFails(setDoc(doc(driver(), H, 'favorites/oil'), fav('owner')));                 // not in someone else's name
  await assertFails(setDoc(doc(driver(), H, 'favorites/oil2'), fav('drv', { price: 3.5 })));  // no prices
  await assertFails(setDoc(doc(driver(), H, 'favorites/oil3'), fav('drv', { item: '' })));
  await assertSucceeds(getDoc(doc(owner(), H, 'favorites/rice')));
  await assertFails(getDoc(doc(stranger(), H, 'favorites/rice')));
  await assertSucceeds(deleteDoc(doc(driver(), H, 'favorites/rice')));
});

test('phones that get notifications: only your own list, at most 5; family can read it', async () => {
  const d = driver(), k = coadmin(), o = owner();
  const phones = [{ token: 'phone-1', lang: 'km', at: 1 }];
  await assertSucceeds(setDoc(doc(d, H, 'pushDevices/drv'), { devices: phones }));               // your own
  await assertFails(setDoc(doc(d, H, 'pushDevices/kam'), { devices: phones }));                  // not someone else's
  await assertFails(setDoc(doc(o, H, 'pushDevices/drv'), { devices: [] }));                      // not even the Admin
  await assertFails(setDoc(doc(d, H, 'pushDevices/drv'), { devices: phones, note: 'x' }));        // nothing extra
  await assertFails(setDoc(doc(d, H, 'pushDevices/drv'), { devices: Array.from({ length: 6 }, (_, i) => ({ token: 't' + i })) })); // at most 5
  await assertFails(setDoc(doc(d, H, 'pushDevices/drv'), { devices: 'phone-1' }));               // a list only
  await assertSucceeds(getDoc(doc(k, H, 'pushDevices/drv')));                                    // the family reads it (to notify)
  await assertFails(getDoc(doc(stranger(), H, 'pushDevices/drv')));
  await assertSucceeds(setDoc(doc(k, H, 'pushDevices/kam'), { devices: phones }));
  await assertFails(deleteDoc(doc(d, H, 'pushDevices/kam')));                                    // not someone else's
  await assertSucceeds(deleteDoc(doc(d, H, 'pushDevices/drv')));                                 // turn all off
});

test('to-buy accept: only the person it is for, in their own name', async () => {
  const d = driver(), k = coadmin();
  await assertSucceeds(setDoc(doc(k, H, 'shopping/a1'), { item: 'Bread', done: false, addedById: 'kam', forMemberId: 'drv', forName: 'Drv', at: 1 }));
  await assertSucceeds(setDoc(doc(k, H, 'shopping/a2'), { item: 'Milk', done: false, addedById: 'kam', forMemberId: 'owner', forName: 'Owner', at: 1 }));
  await assertFails(updateDoc(doc(d, H, 'shopping/a1'), { acceptedById: 'kam', acceptedBy: 'Kam', acceptedAt: 1 }));   // not in someone else's name
  await assertFails(updateDoc(doc(d, H, 'shopping/a2'), { acceptedById: 'drv', acceptedBy: 'Drv', acceptedAt: 1 }));   // not for the driver
  await assertFails(updateDoc(doc(d, H, 'shopping/a1'), { acceptedById: 'drv', acceptedBy: 'Drv', acceptedAt: 1, item: 'Cake' })); // nothing else
  await assertSucceeds(updateDoc(doc(d, H, 'shopping/a1'), { acceptedById: 'drv', acceptedBy: 'Drv', acceptedAt: 1 }));
  await assertSucceeds(updateDoc(doc(d, H, 'shopping/a1'), { done: true, doneById: 'drv', doneBy: 'Drv', doneAt: 2 })); // then bought
});

test('phone numbers: each person sets only their own; nothing else changes', async () => {
  const d = driver();
  await assertSucceeds(updateDoc(doc(d, H, 'members/drv'), { phone: '012 345 678' }));
  await assertFails(updateDoc(doc(d, H, 'members/kam'), { phone: '012 345 678' }));           // not someone else's
  await assertFails(updateDoc(doc(d, H, 'members/drv'), { phone: '012 345 678', role: 'Admin' })); // not the role
  await assertFails(updateDoc(doc(d, H, 'members/drv'), { phone: '<script>' }));                // digits only
  await assertSucceeds(updateDoc(doc(owner(), H, 'members/drv'), { phone: '+855 12 000 111' }));   // the Admin may
});

test('calls: only the two people on a call see it; each writes only their own side', async () => {
  const d = driver(), k = coadmin(), o = owner();
  await assertSucceeds(setDoc(doc(k, H, 'calls/c1'), { fromId: 'kam', fromName: 'Kam', toId: 'drv', toName: 'Drv', video: false, status: 'ringing', createdAt: 1 }));
  await assertFails(setDoc(doc(k, H, 'calls/c2'), { fromId: 'drv', toId: 'kam', video: false, status: 'ringing', createdAt: 1 }));   // not in someone else's name
  await assertFails(setDoc(doc(k, H, 'calls/c3'), { fromId: 'kam', toId: 'nobody', video: false, status: 'ringing', createdAt: 1 })); // not a member
  await assertFails(setDoc(doc(k, H, 'calls/c4'), { fromId: 'kam', toId: 'kam', video: false, status: 'ringing', createdAt: 1 }));    // not yourself
  await assertSucceeds(getDoc(doc(d, H, 'calls/c1')));                                     // the person called
  await assertFails(getDoc(doc(o, H, 'calls/c1')));                                        // not even the Admin
  await assertSucceeds(updateDoc(doc(d, H, 'calls/c1'), { status: 'accepted', answer: { type: 'answer', sdp: 'x' } }));
  await assertFails(updateDoc(doc(d, H, 'calls/c1'), { toId: 'owner' }));                   // who is on the call is fixed
  await assertSucceeds(updateDoc(doc(d, H, 'calls/c1'), { toVideo: true }));                // my camera is on
  await assertFails(updateDoc(doc(d, H, 'calls/c1'), { note: 'x' }));                       // nothing else
  await assertSucceeds(addDoc(collection(d, H, 'calls/c1/toCandidates'), { c: 'x' }));      // the person called: "to" side
  await assertFails(addDoc(collection(d, H, 'calls/c1/fromCandidates'), { c: 'x' }));       // not the caller's side
  await assertSucceeds(addDoc(collection(k, H, 'calls/c1/fromCandidates'), { c: 'x' }));
  await assertFails(getDocs(collection(o, H, 'calls/c1/fromCandidates')));                  // outsiders cannot read them
});

// =====================================================================
// Files / photos kept with an investment (certificates): Admin and
// Co-Admin only; a JPEG photo or a PDF; under 1 MB; never changed.
// =====================================================================
test('investment files: managers add, open and remove; drivers and strangers cannot; only JPEG or PDF', async () => {
  const o = owner(), k = coadmin(), d = driver();
  const JPG = 'data:image/jpeg;base64,' + 'D'.repeat(500);
  const PDF = 'data:application/pdf;base64,' + 'E'.repeat(500);
  const file = (data, byId) => ({ invId: 'i1', name: 'certificate', data, byId, at: 1 });
  // the Co-Admin adds a photo together with its name on the investment, in one batch (as the app does)
  const b = writeBatch(k);
  b.set(doc(k, H, 'investmentFiles/f1'), file(JPG, 'kam'));
  b.update(doc(k, H, 'investments/i1'), { files: [{ id: 'f1', name: 'certificate', kind: 'photo', at: 1 }] });
  await assertSucceeds(b.commit());
  await assertSucceeds(setDoc(doc(o, H, 'investmentFiles/f2'), file(PDF, 'owner')));   // the Admin adds a PDF
  await assertSucceeds(getDoc(doc(o, H, 'investmentFiles/f1')));                        // each manager opens the other's file
  await assertSucceeds(getDoc(doc(k, H, 'investmentFiles/f2')));
  // a driver or a stranger: nothing
  await assertFails(getDoc(doc(d, H, 'investmentFiles/f1')));
  await assertFails(getDocs(collection(d, H, 'investmentFiles')));
  await assertFails(setDoc(doc(d, H, 'investmentFiles/f3'), file(JPG, 'drv')));
  await assertFails(deleteDoc(doc(d, H, 'investmentFiles/f1')));
  await assertFails(getDoc(doc(stranger(), H, 'investmentFiles/f1')));
  // refused content
  await assertFails(setDoc(doc(k, H, 'investmentFiles/f4'), file(JPG, 'owner')));                            // not in someone else's name
  await assertFails(setDoc(doc(k, H, 'investmentFiles/f5'), file('data:text/html;base64,AAAA' + 'A'.repeat(40), 'kam'))); // not a photo or PDF
  await assertFails(setDoc(doc(k, H, 'investmentFiles/f6'), file('data:image/jpeg;base64,' + 'F'.repeat(1000000), 'kam'))); // too large
  await assertFails(setDoc(doc(k, H, 'investmentFiles/f7'), { ...file(JPG, 'kam'), extra: 1 }));              // no other fields
  await assertFails(setDoc(doc(k, H, 'investmentFiles/f8'), { ...file(JPG, 'kam'), name: '' }));              // a name is needed
  await assertFails(updateDoc(doc(k, H, 'investmentFiles/f1'), { name: 'changed' }));                         // never changed
  // removed by either manager
  await assertSucceeds(deleteDoc(doc(o, H, 'investmentFiles/f1')));
  await assertSucceeds(deleteDoc(doc(k, H, 'investmentFiles/f2')));
});
