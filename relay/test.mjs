// Tests for the receipt relay (worker.js). No internet: Google's keys,
// the database and Gemini are all stand-ins. Run: node --test relay/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, verifyIdToken } from './worker.js';

const PROJECT = 'demo-project';
const env = { FIREBASE_PROJECT: PROJECT, GEMINI_API_KEY: 'test-key', ALLOWED_ORIGINS: 'https://app.test' };
const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

// A signing key standing in for Google's, and a second one for forgeries.
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const other = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1', alg: 'RS256' };

async function token(claims = {}, key = pair.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const head = enc({ alg: 'RS256', kid: 'k1' });
  const body = enc({ aud: PROJECT, iss: 'https://securetoken.google.com/' + PROJECT, sub: 'u1', iat: now - 10, exp: now + 3600, ...claims });
  const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head + '.' + body))).toString('base64url');
  return head + '.' + body + '.' + sig;
}

// Stand-ins for the internet. members: uids the database says are members.
const calls = [];
function fakeFetch({ members = ['u1'], gemini = { isReceipt: true, shop: 'TEST CAFE', total: 4.7, currency: 'USD', items: [] }, geminiStatus = 200 } = {}) {
  return async (url, opts = {}) => {
    calls.push(String(url));
    if (String(url).includes('securetoken')) return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'cache-control': 'max-age=3600' } });
    if (String(url).includes('/members/')) return new Response('{}', { status: members.some((m) => String(url).endsWith('/members/' + m)) ? 200 : 403 });
    if (String(url).includes(':generateContent')) {
      assert.equal(opts.headers['x-goog-api-key'], 'test-key');            // the key goes to Gemini only
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(gemini) }] } }] }), { status: geminiStatus });
    }
    throw new Error('unexpected ' + url);
  };
}
const req = (tok, body = { image: 'QUJD', mime: 'image/jpeg' }, origin = 'https://app.test') => new Request('https://relay.test/read-receipt', {
  method: 'POST', headers: { origin, authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: JSON.stringify(body)
});

test('a signed-in family member gets the receipt read', async () => {
  const res = await handle(req(await token()), env, fakeFetch());
  assert.equal(res.status, 200);
  assert.equal((await res.json()).receipt.shop, 'TEST CAFE');
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://app.test');
});

test('refused: forged, expired, other-project or missing sign-in', async () => {
  assert.equal((await handle(req(await token({}, other.privateKey)), env, fakeFetch())).status, 401);
  assert.equal((await handle(req(await token({ exp: Math.floor(Date.now() / 1000) - 5 })), env, fakeFetch())).status, 401);
  assert.equal((await handle(req(await token({ aud: 'someone-else' })), env, fakeFetch())).status, 401);
  assert.equal((await handle(req(''), env, fakeFetch())).status, 401);
  // a token claiming "no signature needed" is refused unless the local-test switch is on
  const none = enc({ alg: 'none' }) + '.' + (await token()).split('.')[1] + '.';
  assert.equal((await handle(req(none), env, fakeFetch())).status, 401);
});

test('refused: signed in but not in the household', async () => {
  assert.equal((await handle(req(await token({ sub: 'stranger' })), env, fakeFetch())).status, 403);
});

test('refused: other websites, wrong path, too big a photo', async () => {
  assert.equal((await handle(req(await token(), undefined, 'https://evil.test'), env, fakeFetch())).status, 403);
  assert.equal((await handle(new Request('https://relay.test/other', { method: 'POST', headers: { origin: 'https://app.test' } }), env, fakeFetch())).status, 404);
  assert.equal((await handle(req(await token(), { image: 'A'.repeat(2_000_001) }), env, fakeFetch())).status, 413);
  assert.equal((await handle(req(await token(), { image: 'not base64!' }), env, fakeFetch())).status, 413);
});

test('Gemini down: a clear error, so the app falls back to the phone reader', async () => {
  const res = await handle(req(await token({ sub: 'u2' })), env, fakeFetch({ members: ['u2'], geminiStatus: 500 }));
  assert.equal(res.status, 502);
});

test('no key set up yet: says so', async () => {
  assert.equal((await handle(req(await token()), { ...env, GEMINI_API_KEY: '' }, fakeFetch())).status, 503);
});

test('too many scans in a minute from one person', async () => {
  const f = fakeFetch({ members: ['busy'] });
  let last;
  for (let i = 0; i < 11; i++) last = await handle(req(await token({ sub: 'busy' })), env, f);
  assert.equal(last.status, 429);
});

test('the token check on its own', async () => {
  assert.equal(await verifyIdToken(await token(), env, fakeFetch()), 'u1');
});
