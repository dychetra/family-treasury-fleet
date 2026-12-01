// Tests for the morning deposit-maturity notifications (maturity.js).
// No internet: Google sign-in, the database and Cloud Messaging are stand-ins.
// Run: node --test relay/maturity.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maturityPush } from './maturity.js';

const PROJECT = 'demo-project';
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const pem = '-----BEGIN PRIVATE KEY-----\n' + Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64').replace(/(.{64})/g, '$1\n') + '\n-----END PRIVATE KEY-----\n';
const env = { FIREBASE_PROJECT: PROJECT, FCM_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'push@test.iam', private_key: pem }) };
// 07:00 Phnom Penh on 31-Dec-2026 = 00:00 UTC
const NOW = Date.parse('2026-12-31T00:00:00Z');

const fsv = (v) => typeof v === 'string' ? { stringValue: v } : typeof v === 'number' ? { doubleValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(fsv) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fsv(x)])) } };
const docs = (rows) => JSON.stringify({ documents: rows.map(({ id, ...r }) => ({ name: 'x/' + id, fields: Object.fromEntries(Object.entries(r).map(([k, v]) => [k, fsv(v)])) })) });

function world({ investments, members = [{ id: 'own', role: 'Admin' }, { id: 'kam', role: 'Co-Admin' }, { id: 'kid', role: 'Driver' }], devices }) {
  const sends = [], scopes = [];
  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    if (u === 'https://oauth2.googleapis.com/token') {
      scopes.push(JSON.parse(Buffer.from(String(opts.body).split('assertion=')[1].split('.')[1], 'base64url')).scope);
      return new Response(JSON.stringify({ access_token: 'pass' }));
    }
    if (u.includes('/investments?')) return new Response(docs(investments));
    if (u.includes('/members?')) return new Response(docs(members));
    if (u.includes('/pushDevices?')) return new Response(docs(devices));
    if (u.includes('messages:send')) { sends.push(JSON.parse(opts.body).message); return new Response('{}'); }
    throw new Error('unexpected ' + u);
  };
  return { fetchFn, sends, scopes };
}
const DEVICES = [
  { id: 'own', devices: [{ token: 'phone-own', lang: 'en', at: 1 }] },
  { id: 'kam', devices: [{ token: 'phone-kam', lang: 'km', at: 1 }] },
  { id: 'kid', devices: [{ token: 'phone-kid', lang: 'km', at: 1 }] }
];

test('a deposit 14 days from maturity with "Remind me 14 days": Admin and Co-Admin phones, not the Kid', async () => {
  const w = world({ investments: [{ id: 'a', name: 'TD …778', maturity: '2027-01-14', remindDays: '14' }], devices: DEVICES });
  assert.equal(await maturityPush(env, w.fetchFn, NOW), 'sent 2');
  assert.deepEqual(w.sends.map((m) => m.token).sort(), ['phone-kam', 'phone-own']);
  const en = w.sends.find((m) => m.token === 'phone-own').data;
  assert.equal(en.body, 'TD …778 matures in 14 days (14-Jan-2027)');
  assert.equal(en.go, 'investments');
  assert.ok(!/\$|\d+\.\d\d/.test(en.body + en.title), 'no amounts in the notification');
  assert.match(w.sends.find((m) => m.token === 'phone-kam').data.body, /ក្នុង 14 ថ្ងៃទៀត/);
  // reads with the database scope, sends with the notification scope (that pass is then kept for 50 minutes)
  assert.deepEqual(w.scopes, ['https://www.googleapis.com/auth/datastore', 'https://www.googleapis.com/auth/firebase.messaging']);
});

test('not every day: nothing on a day between reminders', async () => {
  const w = world({ investments: [{ id: 'a', name: 'TD …778', maturity: '2027-01-14', remindDays: '30' }], devices: DEVICES }); // 14 days out, not 30/7/1/0
  assert.equal(await maturityPush(env, w.fetchFn, NOW), 'nothing due');
  assert.equal(w.sends.length, 0);
});

test('on the day itself', async () => {
  const w = world({ investments: [{ id: 'b', name: 'TD …744', maturity: '2026-12-31' }], devices: DEVICES });
  assert.equal(await maturityPush(env, w.fetchFn, NOW), 'sent 2');
  assert.equal(w.sends.find((m) => m.token === 'phone-own').data.body, 'TD …744 matures today');
  assert.equal(w.scopes[0], 'https://www.googleapis.com/auth/datastore');
});

test('no notification key: does nothing', async () => {
  assert.equal(await maturityPush({ FIREBASE_PROJECT: PROJECT }, async () => { throw new Error('no call expected'); }, NOW), 'not set up');
});
