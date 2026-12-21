// =====================================================================
// worker.js — the receipt relay (a Cloudflare Worker).
//
// Why it exists: the app's code is public, so the Claude API key cannot
// be in it. This small server holds the key. The phone sends a receipt
// photo here; the relay
//   1. checks the sender is signed in to the family app (their Firebase
//      sign-in token, checked against Google's public keys),
//   2. checks they are a member of the household (asks the database with
//      the person's own sign-in, so the database's own rules decide),
//   3. sends the photo to Claude with the key, asking for the receipt's
//      details in a fixed shape (structured output: the answer always
//      matches RECEIPT_SCHEMA), and returns that to the phone.
// Nothing is stored here. Photos too big, or too many from one person in
// a minute, are refused.
//
// Settings (Cloudflare → Worker → Settings → Variables, or wrangler.toml):
//   ANTHROPIC_API_KEY secret — the Claude API key (only the Admin types it in)
//   FIREBASE_PROJECT  family-1354-app-bb937
//   ALLOWED_ORIGINS   the app's addresses, comma separated
//   CLAUDE_MODEL      optional, default claude-opus-5-5
// For a local test only: ANTHROPIC_BASE (a fake Claude), FIRESTORE_BASE and
// AUTH_EMULATOR=1 (accepts the local test sign-in; never set it online).
// =====================================================================

import Anthropic from '@anthropic-ai/sdk';
import { buildDigest } from './digest.js';
import { accessToken, readHousehold } from './firestore.js';
import { notifyShopping } from './notify.js';
import { maturityPush } from './maturity.js';
import { getPrices } from './prices.js';

const MAX_IMAGE_CHARS = 2_000_000;   // ~1.5 MB photo
const PER_MINUTE = 10;               // scans per person per minute
const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

// What Claude is asked for. Kept small and exact so the app can check it.
// Every field is present in the answer; a field that is not on the bill is null.
const nullable = (schema, description) => ({ ...(description ? { description } : {}), anyOf: [schema, { type: 'null' }] });
export const RECEIPT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['shop', 'date', 'currency', 'total', 'subtotal', 'tax', 'discount', 'paidWith', 'category', 'items', 'isReceipt', 'unclear'],
  properties: {
    shop: nullable({ type: 'string' }, 'Shop or company name as printed (Khmer or English)'),
    date: nullable({ type: 'string' }, 'Date on the bill as YYYY-MM-DD'),
    currency: nullable({ type: 'string', enum: ['USD', 'KHR'] }),
    total: nullable({ type: 'number' }, 'The amount actually paid (grand total), in the bill currency'),
    subtotal: nullable({ type: 'number' }),
    tax: nullable({ type: 'number' }, 'VAT or other tax added'),
    discount: nullable({ type: 'number' }, 'Discount taken off, as a positive number'),
    paidWith: nullable({ type: 'string', enum: ['Cash', 'ABA', 'ACLEDA', 'Wing', 'Card', 'Other'] }),
    category: nullable({ type: 'string', enum: ['Groceries & Dining', 'Fuel & EV Charging', 'Car Maintenance', 'Education & Courses', 'Bills & Utilities', 'Property & Home', 'Health', 'Insurance', 'Tax', 'Parking & Tolls', 'Other'] }),
    items: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['name', 'qty', 'amount'],
        properties: { name: { type: 'string' }, qty: nullable({ type: 'number' }), amount: { type: 'number' } }
      }
    },
    isReceipt: { type: 'boolean', description: 'false if the photo is not a receipt or bill' },
    unclear: nullable({ type: 'string' }, 'Anything hard to read or uncertain, in a few words')
  }
};

export const PROMPT = `You read shop receipts and bills from Cambodia for a family's expense records.
They may be in Khmer, English or both, with amounts in US dollars ($, USD) or riel (៛, KHR, R).
Return only what is printed. Never guess or invent a figure: use null when it is not on the bill or not readable.
- total: the final amount paid (grand total), not the sub-total, not the cash handed over, not the change.
- items: each line bought with its line amount (not the unit price), in the bill currency.
- date: the bill's own date as YYYY-MM-DD. Cambodian bills write the day first (28/11/2026).
- paidWith: only if the bill shows it (ABA, ACLEDA, Wing, card, cash).
- category: your best fit from the list, or null.
- unclear: mention anything you could not read with confidence.`;

// ---------- small helpers ----------
const b64urlToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const json = (body, status, cors) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...cors } });

// Google's public keys change every few hours; keep them for the time Google says.
let keyCache = { at: 0, maxAge: 0, keys: [] };
async function googleKeys(fetchFn) {
  if (Date.now() - keyCache.at < keyCache.maxAge) return keyCache.keys;
  const res = await fetchFn(JWKS_URL);
  const age = Number((res.headers.get('cache-control') || '').match(/max-age=(\d+)/)?.[1] || 3600);
  keyCache = { at: Date.now(), maxAge: age * 1000, keys: (await res.json()).keys || [] };
  return keyCache.keys;
}

// Check a Firebase sign-in token. Returns the person's id (uid) or throws.
export async function verifyIdToken(token, env, fetchFn = fetch, now = Date.now()) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('bad token');
  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
  const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  const project = env.FIREBASE_PROJECT;
  const t = Math.floor(now / 1000);
  if (claims.aud !== project || claims.iss !== 'https://securetoken.google.com/' + project) throw new Error('token for another project');
  if (!(claims.exp > t) || !(claims.iat <= t + 300) || !claims.sub) throw new Error('token expired');
  if (env.AUTH_EMULATOR === '1' && header.alg === 'none') return claims.sub; // local test only
  if (header.alg !== 'RS256') throw new Error('bad token');
  const jwk = (await googleKeys(fetchFn)).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('unknown key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) throw new Error('bad signature');
  return claims.sub;
}

// Is this person a household member? Asked with their own sign-in, so the
// database's rules answer (a stranger gets "permission denied").
async function isMember(uid, token, env, fetchFn) {
  const base = env.FIRESTORE_BASE || 'https://firestore.googleapis.com';
  const url = `${base}/v1/projects/${env.FIREBASE_PROJECT}/databases/(default)/documents/households/main/members/${encodeURIComponent(uid)}`;
  const res = await fetchFn(url, { headers: { authorization: 'Bearer ' + token } });
  return res.status === 200;
}

// Models that take the server-side refusal fallback ("default" form).
const FALLBACK_MODELS = /^claude-(opus-5-5|opus-5$|sonnet-5-5|fable-5)/;

// Ask Claude to read the photo; returns the parsed receipt object.
// Structured output (output_config.format) makes the answer always match
// RECEIPT_SCHEMA. If Claude declines (a "refusal"), the API retries on
// another model by itself (fallbacks: "default"); if that declines too,
// the app reads the receipt on the phone instead.
export async function askClaude(image, mime, env, fetchFn = fetch) {
  const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(env.ANTHROPIC_BASE || '');
  const client = new Anthropic({
    apiKey: env.ANTHROPIC_API_KEY,
    fetch: (...a) => fetchFn(...a),   // (wrapped: Workers' fetch must not be called detached)
    maxRetries: 1,
    timeout: 60_000,
    ...(local ? { baseURL: env.ANTHROPIC_BASE } : {})
  });
  const model = env.CLAUDE_MODEL || 'claude-opus-5-5';
  const message = await client.beta.messages.create({
    model,
    max_tokens: 16000,
    ...(FALLBACK_MODELS.test(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: RECEIPT_SCHEMA } },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mime, data: image } },
        { type: 'text', text: PROMPT }
      ]
    }]
  });
  if (message.stop_reason === 'refusal') throw new Error('declined');
  if (message.stop_reason === 'max_tokens') throw new Error('answer too long');
  const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return JSON.parse(text);
}

// A rough limit per person, kept in this server's memory (resets now and then).
const recent = new Map();
function tooMany(uid, now) {
  const list = (recent.get(uid) || []).filter((t) => now - t < 60_000);
  list.push(now);
  recent.set(uid, list);
  return list.length > PER_MINUTE;
}

export async function handle(request, env, fetchFn = fetch) {
  const origin = request.headers.get('origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const cors = allowed.includes(origin)
    ? { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin' }
    : {};
  if (request.method === 'OPTIONS') return new Response(null, { status: allowed.includes(origin) ? 204 : 403, headers: cors });
  if (!allowed.includes(origin)) return json({ error: 'not allowed' }, 403, cors);
  // Two addresses: /read-receipt (Claude reads a photo) and /notify (a phone
  // notification to the person a to-buy item is for — see notify.js).
  const path = new URL(request.url).pathname;
  if (request.method !== 'POST' || !['/read-receipt', '/notify', '/turn', '/prices'].includes(path)) return json({ error: 'not found' }, 404, cors);
  if (path === '/read-receipt' && !env.ANTHROPIC_API_KEY) return json({ error: 'relay not set up' }, 503, cors);

  // 1-2. who is asking
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  let uid;
  try { uid = await verifyIdToken(token, env, fetchFn); } catch { return json({ error: 'sign in again' }, 401, cors); }
  if (!(await isMember(uid, token, env, fetchFn))) return json({ error: 'not a household member' }, 403, cors);
  if (tooMany(uid, Date.now())) return json({ error: 'too many scans, wait a minute' }, 429, cors);

  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad request' }, 400, cors); }

  // Stock prices for the Investments screen (prices.js): only the symbols go out.
  if (path === '/prices') return json({ prices: await getPrices(body.symbols, fetchFn) }, 200, cors);

  // In-app calls: short-lived passes for Cloudflare's call relay (TURN), for
  // family members only. Without the TURN key: free STUN only (most Wi-Fi works).
  if (path === '/turn') {
    const stun = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return json({ iceServers: stun, turn: false }, 200, cors);
    try {
      const res = await fetchFn(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
        method: 'POST', headers: { authorization: 'Bearer ' + env.TURN_KEY_API_TOKEN, 'content-type': 'application/json' }, body: JSON.stringify({ ttl: 43200 })
      });
      const out = await res.json();
      if (!res.ok || !Array.isArray(out.iceServers)) throw new Error('turn ' + res.status);
      return json({ iceServers: out.iceServers, turn: true }, 200, cors);
    } catch (e) {
      console.log('turn failed', String(e?.message || e).slice(0, 120));
      return json({ iceServers: stun, turn: false }, 200, cors);
    }
  }

  if (path === '/notify') {
    if (!['shopping', 'shopping-accepted', 'shopping-done', 'shopping-thanks', 'call', 'call-missed'].includes(body.kind)) return json({ error: 'bad request' }, 400, cors);
    const out = await notifyShopping({ id: body.id, uid, idToken: token, env, fetchFn, kind: body.kind, n: body.n === undefined ? 1 : body.n }).catch((e) => {
      console.log('notify error', String(e?.message || e).slice(0, 200));
      return { status: 502, body: { error: 'could not notify' } };
    });
    // one line per notification for 'wrangler tail': what kind, how many phones, result (no names)
    console.log('notify', body.kind, 'ring ' + (body.n || 1), 'status ' + out.status, JSON.stringify(out.body).slice(0, 120));
    return json(out.body, out.status, cors);
  }

  // 3. the photo
  const image = String(body.image || '');
  const mime = body.mime === 'image/png' ? 'image/png' : 'image/jpeg';
  if (!image || image.length > MAX_IMAGE_CHARS || !/^[A-Za-z0-9+/=]+$/.test(image)) return json({ error: 'photo missing or too big' }, 413, cors);
  try {
    return json({ receipt: await askClaude(image, mime, env, fetchFn) }, 200, cors);
  } catch (e) {
    // Log why Claude failed (status + Claude's own message; never the key or photo)
    // so 'wrangler tail' shows the reason.
    console.log('claude failed', e?.status ?? '', String(e?.message || e).slice(0, 300));
    return json({ error: 'reader unavailable', detail: String(e.message || e).slice(0, 80) }, 502, cors);
  }
}

// ---------- the morning message (Telegram), run by Cloudflare's daily timer ----------
// Needs (Settings → Variables): TELEGRAM_BOT_TOKEN and FIREBASE_SERVICE_ACCOUNT
// as secrets, TELEGRAM_CHAT_ID (the family group), optional DIGEST_LANG
// ('km' or 'en', default km) and DIGEST_AMOUNTS ('1' to include amounts).
// Today's date is Phnom Penh time (UTC+7).
export async function morningMessage(env, fetchFn = fetch, now = Date.now()) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID || !env.FIREBASE_SERVICE_ACCOUNT) return 'not set up';
  const today = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
  const token = await accessToken(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT), fetchFn, now);
  // The key is only ever sent to Google's database, or to this computer in a local test.
  const base = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(env.FIRESTORE_BASE || '') ? env.FIRESTORE_BASE : undefined;
  const data = await readHousehold(env.FIREBASE_PROJECT, token, fetchFn, base);
  // DIGEST_AUDIENCE: 'family' (default) = only what every member can already see
  // in the app; 'managers' = also payments, IDs, insurance and budgets — use it
  // only when the Telegram group is Admin / Co-Admin only.
  const text = buildDigest(data, today, { amounts: env.DIGEST_AMOUNTS === '1', lang: env.DIGEST_LANG || 'km', managers: env.DIGEST_AUDIENCE === 'managers' });
  const res = await fetchFn(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true })
  });
  if (!res.ok) throw new Error('telegram ' + res.status);
  return 'sent';
}

export default {
  fetch: (request, env) => handle(request, env),
  // Every morning: the Telegram message, and deposit-maturity notifications (maturity.js).
  scheduled: (event, env, ctx) => ctx.waitUntil(Promise.allSettled([morningMessage(env), maturityPush(env)])
    .then((r) => console.log('morning', r.map((x) => x.status === 'fulfilled' ? x.value : 'error: ' + String(x.reason?.message || x.reason).slice(0, 120)).join(' | '))))
};
