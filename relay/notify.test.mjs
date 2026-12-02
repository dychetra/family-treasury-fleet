// Tests for /notify (notify.js): who may trigger a notification, what is
// sent to Google, and that each item notifies once. No internet: Google's
// keys, the database, Google sign-in and Cloud Messaging are stand-ins.
// Run: node --test relay/notify.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from './worker.js';

const PROJECT = 'demo-project';
const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1', alg: 'RS256' };
const pem = '-----BEGIN PRIVATE KEY-----\n' + Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64').replace(/(.{64})/g, '$1\n') + '\n-----END PRIVATE KEY-----\n';
const env = {
  FIREBASE_PROJECT: PROJECT, ALLOWED_ORIGINS: 'https://app.test', ANTHROPIC_API_KEY: 'k',
  FCM_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'push@test.iam', private_key: pem })
};

async function token(sub) {
  const now = Math.floor(Date.now() / 1000);
  const head = enc({ alg: 'RS256', kid: 'k1' });
  const body = enc({ aud: PROJECT, iss: 'https://securetoken.google.com/' + PROJECT, sub, iat: now - 10, exp: now + 3600 });
  const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(head + '.' + body))).toString('base64url');
  return head + '.' + body + '.' + sig;
}

// Firestore's way of writing values.
const fsv = (v) => typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) }
  : Array.isArray(v) ? { arrayValue: { values: v.map(fsv) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fsv(x)])) } };
const docJson = (o) => JSON.stringify({ name: 'x', fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fsv(v)])) });

// items: the to-buy list; devices: uid -> phones; sends: what went to Google.
function world({ items = {}, devices = {}, fcmStatus = 200 } = {}) {
  const sends = [];
  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('securetoken')) return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'cache-control': 'max-age=3600' } });
    if (u.includes('/members/')) return new Response('{}', { status: /members\/(sam\d*|kam)$/.test(u) ? 200 : 403 });
    if (u.includes('/shopping/')) { const x = items[u.split('/shopping/')[1]]; return x ? new Response(docJson(x)) : new Response('{}', { status: 404 }); }
    if (u.includes('/pushDevices/')) { const d = devices[decodeURIComponent(u.split('/pushDevices/')[1])]; return d ? new Response(docJson({ devices: d })) : new Response('{}', { status: 404 }); }
    if (u.includes('/pushDevices?')) { // everyone's phones
      return new Response(JSON.stringify({ documents: Object.entries(devices).map(([uid, d]) => ({ ...JSON.parse(docJson({ devices: d })), name: 'x/pushDevices/' + uid })) }));
    }
    if (u === 'https://oauth2.googleapis.com/token') {
      const claims = JSON.parse(Buffer.from(String(opts.body).split('assertion=')[1].split('.')[1], 'base64url'));
      assert.equal(claims.scope, 'https://www.googleapis.com/auth/firebase.messaging'); // only the notification right
      return new Response(JSON.stringify({ access_token: 'pass-1' }));
    }
    if (u === `https://fcm.googleapis.com/v1/projects/${PROJECT}/messages:send`) {
      assert.equal(new Headers(opts.headers).get('authorization'), 'Bearer pass-1');
      sends.push(JSON.parse(opts.body).message);
      return new Response(fcmStatus === 200 ? '{}' : '{"error":{"status":"NOT_FOUND"}}', { status: fcmStatus });
    }
    throw new Error('unexpected ' + u);
  };
  return { fetchFn, sends };
}

const req = (tok, body, origin = 'https://app.test') => new Request('https://relay.test/notify', {
  method: 'POST', headers: { origin, authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: JSON.stringify(body)
});
const item = (over = {}) => ({ item: 'Rice', qty: '5 kg', done: false, addedById: 'sam', addedBy: 'Sam', forMemberId: 'kam', forName: 'Kam', at: Date.now(), ...over });

test('the person an item is for gets a notification on each of their phones, in their language', async () => {
  const w = world({ items: { a1: item() }, devices: { kam: [{ token: 'phone-1', lang: 'km', at: 1 }, { token: 'phone-2', lang: 'en', at: 2 }] } });
  const res = await handle(req(await token('sam'), { kind: 'shopping', id: 'a1' }), env, w.fetchFn);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { sent: 2, devices: 2 });
  assert.equal(w.sends.length, 2);
  assert.equal(w.sends[0].token, 'phone-1');
  assert.equal(w.sends[0].data.body, 'Sam សុំឲ្យអ្នកទិញ៖ Rice · 5 kg');
  assert.equal(w.sends[1].data.body, 'Sam asked you to buy: Rice · 5 kg');
  assert.equal(w.sends[0].data.go, 'shopping');
  assert.equal(w.sends[0].notification, undefined); // data only: the app shows it
});

test('each item notifies once', async () => {
  const w = world({ items: { a2: item() }, devices: { kam: [{ token: 'phone-1', lang: 'km', at: 1 }] } });
  await handle(req(await token('sam'), { kind: 'shopping', id: 'a2' }), env, w.fetchFn);
  const again = await handle(req(await token('sam'), { kind: 'shopping', id: 'a2' }), env, w.fetchFn);
  assert.equal((await again.json()).already, true);
  assert.equal(w.sends.length, 1);
});

test('refused: an item added by someone else, for nobody, for yourself, bought, or old', async () => {
  const w = world({ items: {
    b1: item({ addedById: 'kam' }), b2: item({ addedById: 'sam3', forMemberId: '' }), b3: item({ addedById: 'sam3', forMemberId: 'sam3' }),
    b4: item({ addedById: 'sam3', done: true }), b5: item({ addedById: 'sam3', at: Date.now() - 60 * 60 * 1000 })
  }, devices: { kam: [{ token: 'phone-1', lang: 'km', at: 1 }] } });
  for (const id of ['b1', 'b2', 'b3', 'b4', 'b5']) {
    assert.equal((await handle(req(await token('sam3'), { kind: 'shopping', id }), env, w.fetchFn)).status, 400, id);
  }
  assert.equal(w.sends.length, 0);
});

test('refused: strangers, other websites, a missing item, odd ids, no key set up', async () => {
  const w = world({ items: { c1: item({ addedById: 'sam4' }) }, devices: { kam: [{ token: 'phone-1', lang: 'km', at: 1 }] } });
  assert.equal((await handle(req(await token('stranger'), { kind: 'shopping', id: 'c1' }), env, w.fetchFn)).status, 403);
  assert.equal((await handle(req(await token('sam4'), { kind: 'shopping', id: 'c1' }, 'https://evil.test'), env, w.fetchFn)).status, 403);
  assert.equal((await handle(req(await token('sam4'), { kind: 'shopping', id: 'nope' }), env, w.fetchFn)).status, 404);
  assert.equal((await handle(req(await token('sam4'), { kind: 'shopping', id: '../members/x' }), env, w.fetchFn)).status, 400);
  assert.equal((await handle(req(await token('sam4'), { kind: 'other', id: 'c1' }), env, w.fetchFn)).status, 400);
  assert.equal((await handle(req(await token('sam4'), { kind: 'shopping', id: 'c1' }), { ...env, FCM_SERVICE_ACCOUNT: '' }, w.fetchFn)).status, 503);
  assert.equal(w.sends.length, 0);
});

test('the person has not turned notifications on: nothing sent, no error', async () => {
  const w = world({ items: { d1: item({ addedById: 'sam5' }) } });
  const res = await handle(req(await token('sam5'), { kind: 'shopping', id: 'd1' }), env, w.fetchFn);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { sent: 0, devices: 0 });
});

test('a phone Google no longer knows: counted as not sent, the others still go', async () => {
  const w = world({ items: { e1: item({ addedById: 'sam6' }) }, devices: { kam: [{ token: 'old-phone', lang: 'km', at: 1 }] }, fcmStatus: 404 });
  const res = await handle(req(await token('sam6'), { kind: 'shopping', id: 'e1' }), env, w.fetchFn);
  assert.deepEqual(await res.json(), { sent: 0, devices: 1 });
});

test('receipt reading still works next to it', async () => {
  const res = await handle(new Request('https://relay.test/other', { method: 'POST', headers: { origin: 'https://app.test' } }), env, world().fetchFn);
  assert.equal(res.status, 404);
});

test('every step goes back to the person who asked: accepted, then bought', async () => {
  const now = Date.now();
  const w = world({ items: {
    f1: item({ addedById: 'kam', addedBy: 'Kam', forMemberId: 'sam7', forName: 'Sam', acceptedById: 'sam7', acceptedBy: 'Sam', acceptedAt: now }),
    f2: item({ addedById: 'kam', addedBy: 'Kam', forMemberId: 'sam7', forName: 'Sam', done: true, doneById: 'sam7', doneBy: 'Sam', doneAt: now })
  }, devices: { kam: [{ token: 'kam-phone', lang: 'en', at: 1 }] } });
  const a = await handle(req(await token('sam7'), { kind: 'shopping-accepted', id: 'f1' }), env, w.fetchFn);
  assert.equal(a.status, 200);
  assert.equal(w.sends[0].token, 'kam-phone');
  assert.equal(w.sends[0].data.body, 'Sam will buy: Rice · 5 kg');
  const d = await handle(req(await token('sam7'), { kind: 'shopping-done', id: 'f2' }), env, w.fetchFn);
  assert.equal(d.status, 200);
  assert.equal(w.sends[1].data.body, 'Sam bought: Rice · 5 kg');
  assert.equal(w.sends.length, 2);
});

test('refused: accepting or buying in someone else\'s name, or not really accepted / bought', async () => {
  const now = Date.now();
  const w = world({ items: {
    g1: item({ addedById: 'kam', forMemberId: 'sam8', acceptedById: 'sam8', acceptedBy: 'Sam', acceptedAt: now }), // accepted by sam8…
    g2: item({ addedById: 'kam', forMemberId: 'sam9' }),                                                           // not accepted
    g3: item({ addedById: 'kam', forMemberId: 'sam9', done: false })                                               // not bought
  }, devices: { kam: [{ token: 'kam-phone', lang: 'en', at: 1 }] } });
  assert.equal((await handle(req(await token('sam9'), { kind: 'shopping-accepted', id: 'g1' }), env, w.fetchFn)).status, 400); // …not by sam9
  assert.equal((await handle(req(await token('sam9'), { kind: 'shopping-accepted', id: 'g2' }), env, w.fetchFn)).status, 400);
  assert.equal((await handle(req(await token('sam9'), { kind: 'shopping-done', id: 'g3' }), env, w.fetchFn)).status, 400);
  assert.equal(w.sends.length, 0);
});

test('a phone signed in as someone else since gets nothing: alerts go only to the assigned person\'s own phone', async () => {
  // Chetra's phone was once registered for Kam (at 1), then for sam10 (at 5): it is sam10's phone now.
  const w = world({ items: { h1: item({ addedById: 'sam10', forMemberId: 'kam' }) },
    devices: { kam: [{ token: 'shared-phone', lang: 'en', at: 1 }, { token: 'kam-own-phone', lang: 'en', at: 2 }], sam10: [{ token: 'shared-phone', lang: 'en', at: 5 }] } });
  const res = await handle(req(await token('sam10'), { kind: 'shopping', id: 'h1' }), env, w.fetchFn);
  assert.equal(res.status, 200);
  assert.deepEqual(w.sends.map((m) => m.token), ['kam-own-phone']); // not the shared phone
});

test('after Bought, the asker\'s thanks goes to whoever bought it — only from the asker', async () => {
  const now = Date.now();
  const w = world({ items: {
    t1: item({ addedById: 'sam11', addedBy: 'Sam', forMemberId: 'kam', done: true, doneById: 'kam', doneBy: 'Kam', doneAt: now, thanks: '🙏', thankedAt: now }),
    t2: item({ addedById: 'kam', forMemberId: 'sam11', done: true, doneById: 'sam11', doneAt: now, thanks: '👍', thankedAt: now })
  }, devices: { kam: [{ token: 'kam-phone', lang: 'en', at: 1 }] } });
  const ok = await handle(req(await token('sam11'), { kind: 'shopping-thanks', id: 't1' }), env, w.fetchFn);
  assert.equal(ok.status, 200);
  assert.equal(w.sends[0].token, 'kam-phone');
  assert.equal(w.sends[0].data.body, 'Sam 🙏 for buying: Rice · 5 kg');
  // sam11 did not ask for t2 (Kam did): refused
  assert.equal((await handle(req(await token('sam11'), { kind: 'shopping-thanks', id: 't2' }), env, w.fetchFn)).status, 400);
  assert.equal(w.sends.length, 1);
});

test('incoming call: the caller rings the person called, only while ringing, only as themselves', async () => {
  const now = Date.now();
  const calls = { k1: { fromId: 'sam12', fromName: 'Sam', toId: 'kam', video: true, status: 'ringing', createdAt: now },
                  k2: { fromId: 'sam12', fromName: 'Sam', toId: 'kam', video: false, status: 'ringing', createdAt: now - 120000 }, // stale
                  k3: { fromId: 'kam', fromName: 'Kam', toId: 'sam12', video: false, status: 'ringing', createdAt: now } };        // not sam12's call
  const w = world({ devices: { kam: [{ token: 'kam-phone', lang: 'en', at: 1 }] } });
  const f = async (url, opts) => {
    const u = String(url);
    if (u.includes('/calls/')) { const c = calls[u.split('/calls/')[1]]; return c ? new Response(JSON.stringify({ name: 'x', fields: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v }])) })) : new Response('{}', { status: 404 }); }
    return w.fetchFn(url, opts);
  };
  const ok = await handle(req(await token('sam12'), { kind: 'call', id: 'k1' }), env, f);
  assert.equal(ok.status, 200);
  assert.equal(w.sends[0].token, 'kam-phone');
  assert.equal(w.sends[0].data.body, 'Sam is calling (video call)');
  assert.equal(w.sends[0].webpush.headers.TTL, '30'); // a ring is useless later (a new one follows every 10 s)
  assert.equal((await handle(req(await token('sam12'), { kind: 'call', id: 'k2' }), env, f)).status, 400);
  assert.equal((await handle(req(await token('sam12'), { kind: 'call', id: 'k3' }), env, f)).status, 400);
});

test('/turn: family members get call-relay passes; without the key, free STUN only', async () => {
  const turnReq = async (sub) => new Request('https://relay.test/turn', { method: 'POST', headers: { origin: 'https://app.test', authorization: 'Bearer ' + await token(sub), 'content-type': 'application/json' }, body: '{}' });
  // no key set up
  let res = await handle(await turnReq('sam13'), env, world().fetchFn);
  assert.equal(res.status, 200);
  let body = await res.json();
  assert.equal(body.turn, false);
  assert.match(body.iceServers[0].urls[0], /^stun:/);
  // with the key: asks Cloudflare, passes the answer on
  const seen = [];
  const w = world();
  const f = async (url, opts) => {
    if (String(url).startsWith('https://rtc.live.cloudflare.com/')) {
      seen.push({ url: String(url), auth: new Headers(opts.headers).get('authorization'), body: JSON.parse(opts.body) });
      return new Response(JSON.stringify({ iceServers: [{ urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'c' }] }), { status: 201 });
    }
    return w.fetchFn(url, opts);
  };
  res = await handle(await turnReq('sam13'), { ...env, TURN_KEY_ID: 'key1', TURN_KEY_API_TOKEN: 'secret1' }, f);
  body = await res.json();
  assert.equal(body.turn, true);
  assert.equal(body.iceServers[0].username, 'u');
  assert.equal(seen[0].url, 'https://rtc.live.cloudflare.com/v1/turn/keys/key1/credentials/generate-ice-servers');
  assert.equal(seen[0].auth, 'Bearer secret1');
  assert.equal(seen[0].body.ttl, 43200);
  // strangers get nothing
  assert.equal((await handle(await turnReq('stranger'), { ...env, TURN_KEY_ID: 'key1', TURN_KEY_API_TOKEN: 'secret1' }, f)).status, 403);
});

test('a ringing call rings again (rings 1–6, each once); a missed call is notified once', async () => {
  const now = Date.now();
  const calls = { r1: { fromId: 'sam14', fromName: 'Sam', toId: 'kam', video: false, status: 'ringing', createdAt: now },
                  m1: { fromId: 'sam14', fromName: 'Sam', toId: 'kam', video: false, status: 'missed', createdAt: now - 60000, endedAt: now } };
  const w = world({ devices: { kam: [{ token: 'kam-phone', lang: 'en', at: 1 }] } });
  const f = async (url, opts) => {
    const u = String(url);
    if (u.includes('/calls/')) { const c = calls[u.split('/calls/')[1]]; return c ? new Response(JSON.stringify({ name: 'x', fields: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v }])) })) : new Response('{}', { status: 404 }); }
    return w.fetchFn(url, opts);
  };
  const ring = async (body) => handle(req(await token('sam14'), body), env, f);
  assert.equal((await ring({ kind: 'call', id: 'r1', n: 1 })).status, 200);
  assert.equal((await ring({ kind: 'call', id: 'r1', n: 2 })).status, 200);
  assert.equal((await (await ring({ kind: 'call', id: 'r1', n: 2 })).json()).already, true); // same ring twice: once
  assert.equal((await ring({ kind: 'call', id: 'r1', n: 7 })).status, 400);                // at most 6 rings
  assert.equal(w.sends.length, 2);
  assert.equal(w.sends[0].data.tag, 'call-r1');                                            // each ring replaces the last
  const missed = await ring({ kind: 'call-missed', id: 'm1' });
  assert.equal(missed.status, 200);
  assert.equal(w.sends[2].data.body, 'Missed call from Sam — tap to open the app');
  assert.equal(w.sends[2].data.tag, 'call-m1');
  assert.equal((await ring({ kind: 'call-missed', id: 'r1' })).status, 400);              // not missed: refused
});
