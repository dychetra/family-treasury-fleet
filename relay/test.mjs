// Tests for the receipt relay (worker.js). No internet: Google's keys,
// the database and Claude are all stand-ins. Run: node --test relay/test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, verifyIdToken } from './worker.js';

const PROJECT = 'demo-project';
const env = { FIREBASE_PROJECT: PROJECT, ANTHROPIC_API_KEY: 'test-key', ALLOWED_ORIGINS: 'https://app.test' };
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
const sent = []; // what the relay sent to Claude
function fakeFetch({ members = ['u1'], answer = { isReceipt: true, shop: 'TEST CAFE', total: 4.7, currency: 'USD', items: [] }, claudeStatus = 200, stopReason = 'end_turn' } = {}) {
  return async (url, opts = {}) => {
    calls.push(String(url));
    if (String(url).includes('securetoken')) return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'cache-control': 'max-age=3600' } });
    if (String(url).includes('/members/')) return new Response('{}', { status: members.some((m) => String(url).endsWith('/members/' + m)) ? 200 : 403 });
    if (String(url).startsWith('https://api.anthropic.com/v1/messages')) {
      // the key goes to Claude only (this SDK sends it as "Authorization: Bearer <key>")
      assert.equal(new Headers(opts.headers).get('authorization'), 'Bearer test-key');
      sent.push(JSON.parse(opts.body));
      if (claudeStatus !== 200) return new Response(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'down' } }), { status: claudeStatus, headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify({
        id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: stopReason, stop_sequence: null,
        content: stopReason === 'refusal' ? [] : [{ type: 'text', text: JSON.stringify(answer) }],
        usage: { input_tokens: 10, output_tokens: 10 }
      }), { status: 200, headers: { 'content-type': 'application/json' } });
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

test('Claude down: a clear error, so the app falls back to the phone reader', async () => {
  const res = await handle(req(await token({ sub: 'u2' })), env, fakeFetch({ members: ['u2'], claudeStatus: 500 }));
  assert.equal(res.status, 502);
});

test('no key set up yet: says so', async () => {
  assert.equal((await handle(req(await token()), { ...env, ANTHROPIC_API_KEY: '' }, fakeFetch())).status, 503);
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

test('what is sent to Claude: the photo, the fixed answer shape, the default model and the refusal fallback', async () => {
  sent.length = 0;
  const res = await handle(req(await token({ sub: 'u3' })), env, fakeFetch({ members: ['u3'] }));
  assert.equal(res.status, 200);
  const body = sent[0];
  assert.equal(body.model, 'claude-opus-5-5');
  assert.equal(body.output_config.format.type, 'json_schema');
  assert.equal(body.output_config.format.schema.additionalProperties, false);
  assert.equal(body.fallbacks, 'default');
  const [image, text] = body.messages[0].content;
  assert.equal(image.type, 'image'); assert.equal(image.source.media_type, 'image/jpeg'); assert.equal(image.source.data, 'QUJD');
  assert.match(text.text, /Never guess or invent a figure/);
});

test('Claude declines (refusal): a clear error, so the app reads on the phone instead', async () => {
  const res = await handle(req(await token({ sub: 'u4' })), env, fakeFetch({ members: ['u4'], stopReason: 'refusal' }));
  assert.equal(res.status, 502);
});

test('another model can be chosen in the settings (no fallback where it is not offered)', async () => {
  sent.length = 0;
  await handle(req(await token({ sub: 'u5' })), { ...env, CLAUDE_MODEL: 'claude-haiku-5-5' }, fakeFetch({ members: ['u5'] }));
  assert.equal(sent[0].model, 'claude-haiku-5-5');
  assert.equal(sent[0].fallbacks, undefined);
});
