// Tests for the morning message: what it says (digest.js), the read-only
// key and data reading (firestore.js), and a full run (worker.js) with
// stand-ins for Google, the database and Telegram. Run: node --test relay/digest.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDigest } from './digest.js';
import { plain } from './firestore.js';
import { morningMessage } from './worker.js';

const today = '2026-11-29';
const data = {
  household: { fxRate: 4000, budgets: { 'Groceries & Dining': 400, 'Fuel & EV Charging': 200, Health: 500 } },
  shopping: [{ item: 'Rice', qty: '5 kg', done: false }, { item: 'Soap', done: false }, { item: 'Milk', done: true }],
  plans: [{ date: today, time: '09:00', title: 'Pay school', done: false, forName: 'Kam' }, { date: today, title: 'Done thing', done: true }, { date: '2026-11-30', title: 'Tomorrow', done: false }],
  birthdays: [{ name: 'Grandma', birthDate: '1950-11-30' }, { name: 'Other', birthDate: '1990-05-01' }],
  recurring: [
    { id: 'r1', note: 'Internet', day: 30, amount: 25, currency: 'USD' },
    { id: 'r2', note: 'Electricity', day: 29, amount: 120000, currency: 'KHR' },
    { id: 'r3', note: 'Rent', day: 29, amount: 500, currency: 'USD' },     // already posted this month
    { id: 'r4', note: 'Paused', day: 30, amount: 1, active: 'no' }
  ],
  vehicles: [{ plate: 'TEST-1A', taxDue: '2026-12-08', taxPaid: false, inspectionDue: '2027-03-01' }, { plate: 'TEST-2B', taxDue: '2026-12-01', taxPaid: true }],
  insurances: [{ asset: 'Car', renewal: '2026-12-10', status: 'Active' }, { asset: 'Old', renewal: '2026-12-01', status: 'Lapsed' }],
  idDocs: [{ docType: 'Passport', personName: 'Kam', expiryDate: '2026-12-20' }],
  transactions: [
    { type: 'expense', category: 'Groceries & Dining', amount: 380, currency: 'USD', date: '2026-11-10' },   // 95 %
    { type: 'expense', category: 'Fuel & EV Charging', amount: 980000, currency: 'KHR', fxRate: 4000, date: '2026-11-11' }, // $245, over 200
    { type: 'expense', category: 'Health', amount: 50, currency: 'USD', date: '2026-11-12' },
    { type: 'expense', category: 'Groceries & Dining', amount: 999, currency: 'USD', date: '2026-10-30' },   // last month
    { type: 'expense', recurringId: 'r3', category: 'Property & Home', amount: 500, currency: 'USD', date: '2026-11-01' }
  ]
};

test('managers group: every section, amounts left out by default', () => {
  const m = buildDigest(data, today, { lang: 'en', managers: true });
  assert.match(m, /Family update for 29-Nov-2026/);
  assert.match(m, /To buy \(2\)\n• Rice \(5 kg\)\n• Soap/);
  assert.doesNotMatch(m, /Milk/);                                   // already bought
  assert.match(m, /• 09:00 Pay school \(Kam\)/);
  assert.doesNotMatch(m, /Done thing|Tomorrow\b(?! )/);
  assert.match(m, /Grandma — birthday tomorrow/);
  assert.match(m, /Internet — day 30/); assert.match(m, /Electricity — day 29/);
  assert.doesNotMatch(m, /Rent|Paused/);                            // posted / paused
  assert.match(m, /Road tax TEST-1A — 08-Dec-2026/);
  assert.doesNotMatch(m, /TEST-2B|Inspection/);                     // paid; inspection far off
  assert.match(m, /Insurance Car renews 10-Dec-2026/); assert.doesNotMatch(m, /Old/);
  assert.match(m, /Passport of Kam expires 20-Dec-2026/);
  assert.match(m, /Fuel & EV Charging: over budget/);
  assert.match(m, /Groceries & Dining: 95% used/);
  assert.doesNotMatch(m, /Health/);                                 // 10 %
  assert.doesNotMatch(m, /\$/);                                     // no amounts
});

test('with amounts on, and in Khmer', () => {
  const m = buildDigest(data, today, { lang: 'en', amounts: true, managers: true });
  assert.match(m, /Fuel & EV Charging: over by \$45\.00/);
  assert.match(m, /Groceries & Dining: 95% \(\$380\.00 of \$400\.00\)/);
  assert.match(m, /Internet — day 30 · \$25\.00/);
  assert.match(m, /Electricity — day 29 · 120,000 ៛/);
  const km = buildDigest(data, today);
  assert.match(km, /អរុណសួស្តី/); assert.match(km, /ត្រូវទិញ \(2\)/);
});

test('a quiet day says so', () => {
  assert.match(buildDigest({ household: {} }, today, { lang: 'en' }), /Nothing due today/);
});

test('Firestore values unwrap to ordinary values', () => {
  assert.deepEqual(plain({ mapValue: { fields: { a: { stringValue: 'x' }, n: { integerValue: '5' }, d: { doubleValue: 1.5 }, b: { booleanValue: true },
    l: { arrayValue: { values: [{ stringValue: 'y' }] } }, z: { nullValue: null } } } }), { a: 'x', n: 5, d: 1.5, b: true, l: ['y'], z: null });
});

// ---------- a full run, with stand-ins ----------
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const pem = '-----BEGIN PRIVATE KEY-----\n' + Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64').replace(/(.{64})/g, '$1\n') + '\n-----END PRIVATE KEY-----\n';
const wrap = (v) => (typeof v === 'string' ? { stringValue: v } : typeof v === 'number' ? { doubleValue: v } : typeof v === 'boolean' ? { booleanValue: v } : v == null ? { nullValue: null }
  : Array.isArray(v) ? { arrayValue: { values: v.map(wrap) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wrap(x)])) } });
const docs = (rows) => ({ documents: rows.map((r, i) => ({ name: 'x/' + (r.id || 'd' + i), fields: wrap(r).mapValue.fields })) });

test('full run: key exchange checked, data read, message sent to the family chat', async () => {
  const sent = [];
  const fetchFn = async (url, opts = {}) => {
    url = String(url);
    if (url === 'https://oauth2.googleapis.com/token') {
      // the signed request must verify with the service account's public key
      const jwt = new URLSearchParams(opts.body).get('assertion');
      const [h, c, s] = jwt.split('.');
      const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pair.publicKey, Buffer.from(s, 'base64url'), new TextEncoder().encode(h + '.' + c));
      const claims = JSON.parse(Buffer.from(c, 'base64url'));
      assert.ok(ok); assert.equal(claims.scope, 'https://www.googleapis.com/auth/datastore'); assert.equal(claims.iss, 'backup@test.iam');
      return new Response(JSON.stringify({ access_token: 'pass-123' }));
    }
    if (url.includes('firestore.googleapis.com')) {
      assert.equal(opts.headers.authorization, 'Bearer pass-123');
      if (url.endsWith('/households/main')) return new Response(JSON.stringify({ fields: wrap(data.household).mapValue.fields }));
      const name = url.split('/households/main/')[1].split('?')[0];
      return new Response(JSON.stringify(docs(data[name] || [])));
    }
    if (url.startsWith('https://api.telegram.org/botBOT-TOKEN/sendMessage')) { sent.push(JSON.parse(opts.body)); return new Response('{"ok":true}'); }
    throw new Error('unexpected ' + url);
  };
  const env = { FIREBASE_PROJECT: 'demo', TELEGRAM_BOT_TOKEN: 'BOT-TOKEN', TELEGRAM_CHAT_ID: '-100123', DIGEST_LANG: 'en',
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'backup@test.iam', private_key: pem }) };
  // 23:30 UTC on 28-Nov = 06:30 on 29-Nov in Phnom Penh
  assert.equal(await morningMessage(env, fetchFn, Date.parse('2026-11-28T23:30:00Z')), 'sent');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, '-100123');
  assert.match(sent[0].text, /Family update for 29-Nov-2026/);
  assert.match(sent[0].text, /Rice \(5 kg\)/);
  assert.equal(await morningMessage({ ...env, TELEGRAM_BOT_TOKEN: '' }, fetchFn), 'not set up');
});

test('family group (default): only what every member already sees in the app', () => {
  const m = buildDigest(data, today, { lang: 'en' });
  assert.match(m, /Rice \(5 kg\)/);                         // to-buy list
  assert.match(m, /09:00 Pay school/);                      // plans
  assert.match(m, /Grandma — birthday tomorrow/);
  assert.match(m, /Road tax TEST-1A/);
  assert.doesNotMatch(m, /Internet|Electricity/);          // recurring payments: managers only
  assert.doesNotMatch(m, /Passport|Insurance/);             // IDs and insurance: managers only
  assert.doesNotMatch(m, /Budgets|over budget|% used/);     // budgets: managers only
});
