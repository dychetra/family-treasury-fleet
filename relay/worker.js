// =====================================================================
// worker.js — the receipt relay (a Cloudflare Worker).
//
// Why it exists: the app's code is public, so the Gemini key cannot be in
// it. This small server holds the key. The phone sends a receipt photo
// here; the relay
//   1. checks the sender is signed in to the family app (their Firebase
//      sign-in token, checked against Google's public keys),
//   2. checks they are a member of the household (asks the database with
//      the person's own sign-in, so the database's own rules decide),
//   3. sends the photo to Gemini with the key, asking for the receipt's
//      details in a fixed shape, and returns that to the phone.
// Nothing is stored here. Photos too big, or too many from one person in
// a minute, are refused.
//
// Settings (Cloudflare → Worker → Settings → Variables):
//   GEMINI_API_KEY   secret — the Gemini key (only the Admin types it in)
//   FIREBASE_PROJECT family-1354-app-bb937
//   ALLOWED_ORIGINS  the app's addresses, comma separated
//   GEMINI_MODEL     optional, default gemini-3.6-flash
// For a local test only: GEMINI_BASE (a fake Gemini), FIRESTORE_BASE and
// AUTH_EMULATOR=1 (accepts the local test sign-in; never set it online).
// =====================================================================

import { buildDigest } from './digest.js';
import { accessToken, readHousehold } from './firestore.js';

const MAX_IMAGE_CHARS = 2_000_000;   // ~1.5 MB photo
const PER_MINUTE = 10;               // scans per person per minute
const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

// What Gemini is asked for. Kept small and exact so the app can check it.
export const RECEIPT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    shop: { type: 'STRING', description: 'Shop or company name as printed (Khmer or English)', nullable: true },
    date: { type: 'STRING', description: 'Date on the bill as YYYY-MM-DD', nullable: true },
    currency: { type: 'STRING', enum: ['USD', 'KHR'], nullable: true },
    total: { type: 'NUMBER', description: 'The amount actually paid (grand total), in the bill currency', nullable: true },
    subtotal: { type: 'NUMBER', nullable: true },
    tax: { type: 'NUMBER', description: 'VAT or other tax added', nullable: true },
    discount: { type: 'NUMBER', description: 'Discount taken off, as a positive number', nullable: true },
    paidWith: { type: 'STRING', enum: ['Cash', 'ABA', 'ACLEDA', 'Wing', 'Card', 'Other'], nullable: true },
    category: {
      type: 'STRING', nullable: true,
      enum: ['Groceries & Dining', 'Fuel & EV Charging', 'Car Maintenance', 'Education & Courses', 'Bills & Utilities', 'Property & Home', 'Health', 'Insurance', 'Tax', 'Parking & Tolls', 'Other']
    },
    items: {
      type: 'ARRAY',
      items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, qty: { type: 'NUMBER', nullable: true }, amount: { type: 'NUMBER' } }, required: ['name', 'amount'] }
    },
    isReceipt: { type: 'BOOLEAN', description: 'false if the photo is not a receipt or bill' },
    unclear: { type: 'STRING', description: 'Anything hard to read or uncertain, in a few words', nullable: true }
  },
  required: ['isReceipt', 'items']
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

// Ask Gemini to read the photo; returns the parsed receipt object.
async function askGemini(image, mime, env, fetchFn) {
  const model = env.GEMINI_MODEL || 'gemini-3.6-flash';
  const base = env.GEMINI_BASE || 'https://generativelanguage.googleapis.com';
  const res = await fetchFn(`${base}/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ inline_data: { mime_type: mime, data: image } }, { text: PROMPT }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: RECEIPT_SCHEMA }
    })
  });
  if (!res.ok) throw new Error('gemini ' + res.status);
  const out = await res.json();
  const text = out?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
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
  if (request.method !== 'POST' || new URL(request.url).pathname !== '/read-receipt') return json({ error: 'not found' }, 404, cors);
  if (!env.GEMINI_API_KEY) return json({ error: 'relay not set up' }, 503, cors);

  // 1-2. who is asking
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  let uid;
  try { uid = await verifyIdToken(token, env, fetchFn); } catch { return json({ error: 'sign in again' }, 401, cors); }
  if (!(await isMember(uid, token, env, fetchFn))) return json({ error: 'not a household member' }, 403, cors);
  if (tooMany(uid, Date.now())) return json({ error: 'too many scans, wait a minute' }, 429, cors);

  // 3. the photo
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad request' }, 400, cors); }
  const image = String(body.image || '');
  const mime = body.mime === 'image/png' ? 'image/png' : 'image/jpeg';
  if (!image || image.length > MAX_IMAGE_CHARS || !/^[A-Za-z0-9+/=]+$/.test(image)) return json({ error: 'photo missing or too big' }, 413, cors);
  try {
    return json({ receipt: await askGemini(image, mime, env, fetchFn) }, 200, cors);
  } catch (e) {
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
  scheduled: (event, env, ctx) => ctx.waitUntil(morningMessage(env))
};
