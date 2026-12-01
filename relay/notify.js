// =====================================================================
// notify.js — send a phone notification to the person a to-buy item is for.
//
// The sender's phone calls POST /notify { kind: 'shopping', id } right after
// saving the item. The relay (already sure the sender is a family member):
//   1. reads that item with the SENDER's own sign-in (the database rules
//      decide what they may read) and checks it is real: added by the sender,
//      for someone else, not yet bought, and added in the last 15 minutes;
//   2. reads that person's phones (pushDevices/<uid>);
//   3. sends each phone a short message through Google's Firebase Cloud
//      Messaging, signed with FCM_SERVICE_ACCOUNT (a Google key whose only
//      role is "Firebase Cloud Messaging API Admin").
// The message holds the sender's first name and the item — no amounts.
// So a phone cannot send any text it likes, and each item notifies once.
// =====================================================================
import { accessToken, plain } from './firestore.js';

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const FRESH_MS = 15 * 60 * 1000;

// The notification's words, in the language the person's phone uses.
export const TEXT = {
  km: { title: '🛒 គេសុំឲ្យអ្នកទិញ', body: (by, item) => `${by} សុំឲ្យអ្នកទិញ៖ ${item}` },
  en: { title: '🛒 Asked to buy', body: (by, item) => `${by} asked you to buy: ${item}` }
};

// One Google pass is good for an hour; keep it for 50 minutes.
let pass = { token: '', until: 0 };
export async function fcmPass(env, fetchFn, now) {
  if (pass.token && now < pass.until) return pass.token;
  const token = await accessToken(JSON.parse(env.FCM_SERVICE_ACCOUNT), fetchFn, now, FCM_SCOPE);
  pass = { token, until: now + 50 * 60 * 1000 };
  return token;
}

// Items already notified (in this copy of the relay): never twice.
const done = new Map();

// Read one record with the sender's sign-in. null if missing or not allowed.
async function readDoc(url, idToken, fetchFn) {
  const res = await fetchFn(url, { headers: { authorization: 'Bearer ' + idToken } });
  if (!res.ok) return null;
  const d = await res.json();
  return plain({ mapValue: { fields: d.fields || {} } });
}

// Returns { status, body } for the relay to send back.
export async function notifyShopping({ id, uid, idToken, env, fetchFn = fetch, now = Date.now() }) {
  if (!env.FCM_SERVICE_ACCOUNT) return { status: 503, body: { error: 'notifications not set up' } };
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(id || ''))) return { status: 400, body: { error: 'bad item' } };
  if (done.has(id)) return { status: 200, body: { sent: 0, already: true } };

  const base = env.FIRESTORE_BASE || 'https://firestore.googleapis.com';
  const root = `${base}/v1/projects/${env.FIREBASE_PROJECT}/databases/(default)/documents/households/main`;
  const item = await readDoc(`${root}/shopping/${id}`, idToken, fetchFn);
  if (!item) return { status: 404, body: { error: 'item not found' } };
  const to = String(item.forMemberId || '');
  if (item.addedById !== uid || !to || to === uid || item.done === true || !(now - Number(item.at || 0) < FRESH_MS)) {
    return { status: 400, body: { error: 'nothing to notify' } };
  }
  done.set(id, now);
  for (const [k, at] of done) if (now - at > FRESH_MS) done.delete(k); // keep the memory small

  const person = await readDoc(`${root}/pushDevices/${encodeURIComponent(to)}`, idToken, fetchFn);
  const devices = (person?.devices || []).filter((d) => d && typeof d.token === 'string' && d.token).slice(0, 5);
  if (!devices.length) return { status: 200, body: { sent: 0, devices: 0 } };

  const pass = await fcmPass(env, fetchFn, now);
  const by = String(item.addedBy || '?').slice(0, 40);
  const what = String(item.item || '').slice(0, 80) + (item.qty ? ' · ' + String(item.qty).slice(0, 30) : '');
  let sent = 0;
  for (const d of devices) {
    const words = TEXT[d.lang] || TEXT.km;
    // Data only: the app's own service worker (public/sw.js) shows it.
    const res = await fetchFn(`https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT}/messages:send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + pass },
      body: JSON.stringify({ message: {
        token: d.token,
        data: { title: words.title, body: words.body(by, what), go: 'shopping', tag: 'shop-' + id },
        webpush: { headers: { Urgency: 'high', TTL: '86400' } }
      } })
    });
    if (res.ok) sent++;
    else console.log('notify failed', res.status, (await res.text()).slice(0, 200));
  }
  return { status: 200, body: { sent, devices: devices.length } };
}
