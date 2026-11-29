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
  doc, setDoc, getDoc, getDocs, collection, query, where, updateDoc, deleteDoc, writeBatch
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
  await assertFails(setDoc(doc(db, H, 'transactions/z'), tx({ amount: 0, memberId: 'owner', enteredById: 'owner' })));
  await assertFails(setDoc(doc(db, H, 'transactions/z'), tx({ currency: 'EUR', memberId: 'owner', enteredById: 'owner' })));
});

// ---------- Co-Admin ----------
test('co-admin: sees the ledger but not investments; cannot manage people or settings', async () => {
  const db = coadmin();
  await assertSucceeds(getDocs(collection(db, H, 'transactions')));
  await assertSucceeds(getDocs(collection(db, H, 'insurances')));
  await assertFails(getDocs(collection(db, H, 'investments')));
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
    await setDoc(doc(db, H, 'transactions/d-new'), tx({ memberId: 'drv', enteredById: 'drv', createdAt: now - 3600000 }));
    await setDoc(doc(db, H, 'transactions/d-old'), tx({ memberId: 'drv', enteredById: 'drv', createdAt: now - 2 * 86400000 }));
  });
  // managers
  await assertSucceeds(updateDoc(doc(coadmin(), H, 'transactions/t-owner'), { amount: 12, accountId: 'a1' }));
  await assertSucceeds(updateDoc(doc(owner(), H, 'transactions/d-old'), { amount: 11 }));
  // driver: own, recent entry
  await assertSucceeds(updateDoc(doc(driver(), H, 'transactions/d-new'), { amount: 15, note: 'fixed' }));
  // ...but not into income, not to someone else, not with a new createdAt
  await assertFails(updateDoc(doc(driver(), H, 'transactions/d-new'), { type: 'income' }));
  await assertFails(updateDoc(doc(driver(), H, 'transactions/d-new'), { memberId: 'owner' }));
  await assertFails(updateDoc(doc(driver(), H, 'transactions/d-new'), { createdAt: now }));
  await assertFails(updateDoc(doc(driver(), H, 'transactions/d-new'), { amount: 0 }));
  // driver: too old, or not theirs
  await assertFails(updateDoc(doc(driver(), H, 'transactions/d-old'), { amount: 15 }));
  await assertFails(updateDoc(doc(driver(), H, 'transactions/t-float'), { amount: 999 }));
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
  await assertFails(setDoc(doc(owner(), H, 'transactions/new-oct'), tx({ date: '2026-10-31', memberId: 'owner', enteredById: 'owner' })));
  await assertFails(updateDoc(doc(owner(), H, 'transactions/oct'), { amount: 99 }));
  await assertFails(deleteDoc(doc(coadmin(), H, 'transactions/oct')));
  await assertFails(updateDoc(doc(driver(), H, 'transactions/d-oct'), { amount: 15 }));
  await assertFails(deleteDoc(doc(driver(), H, 'transactions/d-oct')));
  // ...and an open-month entry cannot be moved INTO the closed month.
  await assertFails(updateDoc(doc(owner(), H, 'transactions/t-owner'), { date: '2026-10-10' }));
  // November is still open.
  await assertSucceeds(updateDoc(doc(owner(), H, 'transactions/t-owner'), { amount: 11 }));
  await assertSucceeds(setDoc(doc(owner(), H, 'transactions/new-nov'), tx({ date: '2026-11-02', memberId: 'owner', enteredById: 'owner' })));
  // Reopening October allows changes again.
  const { deleteField } = await import('firebase/firestore');
  await assertSucceeds(updateDoc(doc(owner(), H), { 'lockedMonths.2026-10': deleteField() }));
  await assertSucceeds(updateDoc(doc(owner(), H, 'transactions/oct'), { amount: 99 }));
});

// ---------- change history ----------
test('change history: add-only, in your own name; only managers read it', async () => {
  const change = (by, extra) => ({ byId: by, by: by, action: 'edit', docId: 't1', at: 1, ...extra });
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
  await assertSucceeds(setDoc(doc(db, H, 'transactions/d1'), tx({ memberId: 'drv', enteredById: 'drv' })));
  await assertSucceeds(setDoc(doc(db, H, 'transactions/d2'), tx({ type: 'transfer', memberId: 'drv', enteredById: 'drv' })));
  await assertFails(setDoc(doc(db, H, 'transactions/d3'), tx({ type: 'income', memberId: 'drv', enteredById: 'drv' })));
  await assertFails(setDoc(doc(db, H, 'transactions/d4'), tx({ memberId: 'owner', enteredById: 'drv' })));
  await assertFails(setDoc(doc(db, H, 'transactions/d5'), tx({ memberId: 'drv', enteredById: 'owner' })));
  // can delete what they typed, not the float the Admin gave them
  await assertSucceeds(deleteDoc(doc(db, H, 'transactions/d1')));
  await assertFails(deleteDoc(doc(db, H, 'transactions/t-float')));
  await assertFails(updateDoc(doc(db, H, 'transactions/t-float'), { amount: 999 }));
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
  const b = writeBatch(d);
  b.set(doc(d, H, 'transactions/r1'), tx({ memberId: 'drv', enteredById: 'drv', hasReceipt: true }));
  b.set(doc(d, H, 'receipts/r1'), { photo: JPEG, memberId: 'drv', at: 1 });
  await assertSucceeds(b.commit());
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
  const del = writeBatch(d);
  del.delete(doc(d, H, 'transactions/r1'));
  del.delete(doc(d, H, 'receipts/r1'));
  await assertSucceeds(del.commit());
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
