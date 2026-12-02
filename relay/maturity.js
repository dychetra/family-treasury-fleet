// =====================================================================
// maturity.js — every morning (07:00 Phnom Penh, Cloudflare's daily timer):
// a phone notification to the Admin and Co-Admin when a fixed deposit is
// about to mature.
//
// 1. Reads the investments, the members (to find Admin and Co-Admin) and
//    their phones (pushDevices) with a Google key — FIREBASE_SERVICE_ACCOUNT
//    if set (read-only), else the notification key FCM_SERVICE_ACCOUNT,
//    which then also needs the role "Cloud Datastore Viewer" (read-only).
// 2. Picks the deposits due a reminder today: on the day chosen for each
//    ("Remind me": 30 / 14 / 7 / 60 days before), a week before, the day
//    before and on the day (src/lib/investments.js pushDue).
// 3. Sends each Admin / Co-Admin phone a short message: the deposit's name
//    and when. No amounts — they stay inside the app.
// =====================================================================
import { accessToken, readList } from './firestore.js';
import { fcmPass } from './notify.js';
import { phonesFor } from './devices.js';
import { pushDue, daysToMaturity } from '../src/lib/investments.js';

const fmt = (iso) => { const [y, m, d] = iso.split('-'); return `${d}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1]}-${y}`; };

export const MAT_TEXT = {
  km: { title: '💰 ប្រាក់បញ្ញើជិតដល់កាលកំណត់', body: (name, n, iso) => (n === 0 ? `${name} ដល់កាលកំណត់ថ្ងៃនេះ` : `${name} ដល់កាលកំណត់ក្នុង ${n} ថ្ងៃទៀត (${fmt(iso)})`) },
  en: { title: '💰 Deposit maturing', body: (name, n, iso) => (n === 0 ? `${name} matures today` : `${name} matures in ${n} day${n === 1 ? '' : 's'} (${fmt(iso)})`) }
};

// Returns what it did, for the log and the tests.
export async function maturityPush(env, fetchFn = fetch, now = Date.now()) {
  if (!env.FCM_SERVICE_ACCOUNT) return 'not set up';
  const today = new Date(now + 7 * 3600000).toISOString().slice(0, 10); // Phnom Penh
  const reader = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT || env.FCM_SERVICE_ACCOUNT);
  const token = await accessToken(reader, fetchFn, now);
  // The key is only ever sent to Google's database, or to this computer in a local test.
  const base = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(env.FIRESTORE_BASE || '') ? env.FIRESTORE_BASE : undefined;
  const read = (name) => readList(env.FIREBASE_PROJECT, token, name, fetchFn, base);

  const due = (await read('investments')).filter((iv) => iv.name && pushDue(iv, today));
  if (!due.length) return 'nothing due';
  const managers = new Set((await read('members')).filter((m) => m.role === 'Admin' || m.role === 'Co-Admin').map((m) => m.id));
  // each manager's phones — a phone signed in as someone else since is skipped (devices.js)
  const all = await read('pushDevices');
  const phones = [...managers].flatMap((uid) => phonesFor(all, uid));
  if (!phones.length) return 'no phones';

  const pass = await fcmPass(env, fetchFn, now);
  let sent = 0;
  for (const iv of due) {
    const n = daysToMaturity(iv, today);
    for (const d of phones) {
      const words = MAT_TEXT[d.lang] || MAT_TEXT.km;
      const res = await fetchFn(`https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT}/messages:send`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + pass },
        body: JSON.stringify({ message: {
          token: d.token,
          data: { title: words.title, body: words.body(String(iv.name).slice(0, 60), n, iv.maturity), go: 'investments', tag: 'mat-' + iv.id + '-' + n },
          webpush: { headers: { Urgency: 'normal', TTL: '86400' } }
        } })
      });
      if (res.ok) sent++;
      else console.log('maturity notify failed', res.status, (await res.text()).slice(0, 200));
    }
  }
  return 'sent ' + sent;
}
