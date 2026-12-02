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
import { phonesFor } from './devices.js';

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const FRESH_MS = 15 * 60 * 1000;

// The notification's words, in the language the person's phone uses.
export const TEXT = {
  km: { title: '🛒 គេសុំឲ្យអ្នកទិញ', body: (by, item) => `${by} សុំឲ្យអ្នកទិញ៖ ${item}` },
  en: { title: '🛒 Asked to buy', body: (by, item) => `${by} asked you to buy: ${item}` }
};
// Back to the person who asked: accepted, then bought.
export const BACK = {
  'shopping-accepted': { km: { title: '👍 បានទទួលយក', body: (by, item) => `${by} នឹងទិញ៖ ${item}` }, en: { title: '👍 Accepted', body: (by, item) => `${by} will buy: ${item}` } },
  'shopping-done': { km: { title: '✅ បានទិញហើយ', body: (by, item) => `${by} បានទិញ៖ ${item}` }, en: { title: '✅ Bought', body: (by, item) => `${by} bought: ${item}` } },
  // an in-app call is ringing (what = 'voice call' / 'video call')
  'call-missed': { km: { title: '📵 ខកខានការហៅ', body: (by) => `ខកខានការហៅពី ${by} — ចុចដើម្បីបើកកម្មវិធី` }, en: { title: '📵 Missed call', body: (by) => `Missed call from ${by} — tap to open the app` } },
  call: { km: { title: '📞 ការហៅចូល', body: (by, what) => `${by} កំពុងហៅមក (${what === 'video call' ? 'វីដេអូ' : 'សំឡេង'})` }, en: { title: '📞 Incoming call', body: (by, what) => `${by} is calling (${what})` } },
  // the asker thanks whoever bought it (by = '<name> <emoji>')
  'shopping-thanks': { km: { title: '🙏 អរគុណ', body: (by, item) => `${by} អរគុណសម្រាប់៖ ${item}` }, en: { title: '🙏 Thanks', body: (by, item) => `${by} for buying: ${item}` } }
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
// kind: 'shopping' (sender → the person it is for), 'shopping-accepted' or
// 'shopping-done' (that person → whoever asked). Each item and kind notifies once.
// n: for a ringing call, which ring this is (1–6, sent every 10 s while it rings).
export async function notifyShopping({ id, uid, idToken, env, fetchFn = fetch, now = Date.now(), kind = 'shopping', n = 1 }) {
  if (!env.FCM_SERVICE_ACCOUNT) return { status: 503, body: { error: 'notifications not set up' } };
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(id || ''))) return { status: 400, body: { error: 'bad item' } };
  if (kind === 'call' && !(Number.isInteger(n) && n >= 1 && n <= 6)) return { status: 400, body: { error: 'bad ring' } };
  const key = kind + ':' + id + (kind === 'call' ? ':' + n : '');
  if (done.has(key)) return { status: 200, body: { sent: 0, already: true } };

  const base = env.FIRESTORE_BASE || 'https://firestore.googleapis.com';
  const root = `${base}/v1/projects/${env.FIREBASE_PROJECT}/databases/(default)/documents/households/main`;
  // a call record, or a to-buy item
  const isCall = kind === 'call' || kind === 'call-missed';
  const item = await readDoc(`${root}/${isCall ? 'calls' : 'shopping'}/${id}`, idToken, fetchFn);
  if (!item) return { status: 404, body: { error: 'item not found' } };
  // Who is told, and is it real? (checked against the saved item, not the phone's word)
  let to = '', by = '', fresh = false;
  if (kind === 'shopping') {
    to = String(item.forMemberId || ''); by = item.addedBy;
    fresh = item.addedById === uid && item.done !== true && now - Number(item.at || 0) < FRESH_MS;
  } else if (kind === 'shopping-accepted') {
    to = String(item.addedById || ''); by = item.acceptedBy;
    fresh = item.forMemberId === uid && item.acceptedById === uid && now - Number(item.acceptedAt || 0) < FRESH_MS;
  } else if (kind === 'shopping-done') {
    to = String(item.addedById || ''); by = item.doneBy;
    fresh = item.forMemberId === uid && item.done === true && item.doneById === uid && now - Number(item.doneAt || 0) < FRESH_MS;
  } else if (kind === 'call') {
    // the caller rings the person called, while it is still ringing (just over a minute)
    to = String(item.toId || ''); by = item.fromName;
    fresh = item.fromId === uid && item.status === 'ringing' && now - Number(item.createdAt || 0) < 75000;
  } else if (kind === 'call-missed') {
    // nobody answered: the person called hears about it
    to = String(item.toId || ''); by = item.fromName;
    fresh = item.fromId === uid && item.status === 'missed' && now - Number(item.endedAt || 0) < 120000;
  } else if (kind === 'shopping-thanks') {
    to = String(item.doneById || ''); by = String(item.addedBy || '?').slice(0, 30) + ' ' + (item.thanks === '👍' ? '👍' : '🙏');
    fresh = item.addedById === uid && item.done === true && ['🙏', '👍'].includes(item.thanks) && now - Number(item.thankedAt || 0) < FRESH_MS;
  }
  if (!fresh || !to || to === uid) return { status: 400, body: { error: 'nothing to notify' } };
  done.set(key, now);
  for (const [k, at] of done) if (now - at > FRESH_MS) done.delete(k); // keep the memory small

  // Everyone's phones, so a phone signed in as someone else since is skipped (devices.js).
  const res0 = await fetchFn(`${root}/pushDevices?pageSize=300`, { headers: { authorization: 'Bearer ' + idToken } });
  const all = res0.ok ? ((await res0.json()).documents || []).map((d) => ({ id: d.name.split('/').pop(), ...plain({ mapValue: { fields: d.fields || {} } }) })) : [];
  const devices = phonesFor(all, to);
  if (!devices.length) return { status: 200, body: { sent: 0, devices: 0 } };

  const pass = await fcmPass(env, fetchFn, now);
  by = String(by || '?').slice(0, 40);
  const what = isCall ? (item.video ? 'video call' : 'voice call') : String(item.item || '').slice(0, 80) + (item.qty ? ' · ' + String(item.qty).slice(0, 30) : '');
  let sent = 0;
  for (const d of devices) {
    const set = kind === 'shopping' ? TEXT : BACK[kind];
    const words = set[d.lang] || set.km;
    // Data only: the app's own service worker (public/sw.js) shows it.
    const res = await fetchFn(`https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT}/messages:send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + pass },
      body: JSON.stringify({ message: {
        token: d.token,
        // one tag per call: each ring replaces the last and rings again; missed replaces the ring
        data: { title: words.title, body: words.body(by, what), go: isCall ? 'home' : 'shopping', tag: isCall ? 'call-' + id : kind + '-' + id },
        webpush: { headers: { Urgency: 'high', TTL: kind === 'call' ? '30' : '86400' } }
      } })
    });
    if (res.ok) sent++;
    else console.log('notify failed', res.status, (await res.text()).slice(0, 200));
  }
  return { status: 200, body: { sent, devices: devices.length } };
}
