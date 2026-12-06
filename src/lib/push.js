// =====================================================================
// push.js — phone notifications ("someone asked you to buy something").
//
// How it works:
//  1. On each phone, the person taps "Turn on notifications" once. The phone
//     asks their permission, then Google (Firebase Cloud Messaging) gives
//     this phone an address for notifications (a "device token").
//  2. That address is saved in the database under the person's id
//     (households/main/pushDevices/<uid>), at most 5 phones per person.
//  3. When someone adds a to-buy item "For" a person, their phone asks the
//     relay to notify that person. The relay checks the item really exists
//     and was added by the sender, then sends the notification to the
//     person's saved phones. Nothing else is in the message.
//  4. The app's service worker (public/sw.js) shows it, even when the app
//     is closed. On iPhone this needs the app added to the Home Screen.
//
// Needs VITE_FIREBASE_VAPID_KEY (the public "web push" key from the Firebase
// console — public by design) and the relay (VITE_RECEIPT_RELAY_URL).
// =====================================================================
import { doc, getDoc, getDocs, collection, setDoc, serverTimestamp } from 'firebase/firestore';
import { app, auth, db, HOUSEHOLD_ID } from './firebase.js';
import { getLang } from './i18n.js';
import { RELAY_URL } from './receiptAI.js';
import { mergeDevice, removeDevice, deviceKind } from './pushDevices.js';
export { MAX_DEVICES } from './pushDevices.js';

const VAPID_KEY = import.meta.env?.VITE_FIREBASE_VAPID_KEY || '';
const SAVED = 'family_1354_push_token'; // this phone's address, to skip needless saves
const SAVED_UID = 'family_1354_push_uid'; // whose list it was saved in
const SAVED_V = 'family_1354_push_v';     // the app version saved with it
export const APP_VERSION = import.meta.env?.VITE_BUILD_STAMP || ''; // when this version was built (empty while developing)
const OFF = 'family_1354_push_off';       // the person switched notifications OFF on this phone: do not switch back on by itself
// Told to the screen whenever this phone's notification state changes (ui/NotifyCard.jsx listens).
export const PUSH_EVENT = 'ftf-push';
const changed = () => { try { window.dispatchEvent(new Event(PUSH_EVENT)); } catch { /* no window (tests) */ } };

// What this phone can do: 'ready' | 'on' | 'blocked' | 'homescreen' (iPhone:
// add to Home Screen first) | 'unsupported' | 'not-set-up' (no key / relay).
export function pushState(w = globalThis) {
  if (!VAPID_KEY || !RELAY_URL) return 'not-set-up';
  const nav = w.navigator || {};
  const iOS = /iPhone|iPad|iPod/.test(nav.userAgent || '');
  const standalone = nav.standalone === true || w.matchMedia?.('(display-mode: standalone)')?.matches;
  if (!('serviceWorker' in nav) || !('PushManager' in w) || !('Notification' in w)) return iOS && !standalone ? 'homescreen' : 'unsupported';
  if (w.Notification.permission === 'denied') return 'blocked';
  if (w.Notification.permission === 'granted' && w.localStorage?.getItem(SAVED)) return 'on';
  return 'ready';
}

// ---------- on the phone ----------
const devicesRef = (uid) => doc(db, 'households', HOUSEHOLD_ID, 'pushDevices', uid);

async function currentToken() {
  const { getMessaging, getToken, isSupported } = await import('firebase/messaging');
  if (!(await isSupported())) throw new Error('This phone cannot receive notifications from a web app.');
  const reg = await navigator.serviceWorker.ready; // our own sw.js shows the notifications
  return getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
}

async function saveToken(uid, token) {
  const snap = await getDoc(devicesRef(uid));
  const kind = deviceKind(navigator.userAgent, navigator.maxTouchPoints);
  const devices = mergeDevice(snap.exists() ? snap.data().devices : [], token, getLang(), Date.now(), APP_VERSION, kind);
  await setDoc(devicesRef(uid), { devices, updatedAt: serverTimestamp() });
  localStorage.setItem(SAVED, token);
  localStorage.setItem(SAVED_UID, uid);
  localStorage.setItem(SAVED_V, APP_VERSION);
  changed();
}

// The "Turn on" button. Must run from a tap (iPhone only asks then).
export async function enablePush(uid) {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error(permission === 'denied' ? 'blocked' : 'not allowed');
  localStorage.removeItem(OFF);
  await saveToken(uid, await currentToken());
}

// When the app opens: Google sometimes changes a phone's address; save the new one.
// Also: the phone already allows notifications but is not on this person's list (the list was
// cleared, the app was added again, or another family member used this phone) → put it back by
// itself, so nobody has to find the switch again. Never after the person switched it OFF here.
export async function refreshPush(uid) {
  const s = pushState();
  const allowed = s === 'ready' && globalThis.Notification?.permission === 'granted' && !localStorage.getItem(OFF);
  if (s !== 'on' && !allowed) return;
  const token = await currentToken();
  // save again if Google changed the address, another profile is signed in on this phone now,
  // or the app was updated (so the Admin's list shows the version this phone really runs)
  if (token && (token !== localStorage.getItem(SAVED) || localStorage.getItem(SAVED_UID) !== uid
    || (localStorage.getItem(SAVED_V) || '') !== APP_VERSION)) await saveToken(uid, token);
}

// The "Turn off" button: this phone stops receiving them.
export async function disablePush(uid) {
  const token = localStorage.getItem(SAVED);
  localStorage.removeItem(SAVED);
  localStorage.removeItem(SAVED_UID);
  localStorage.setItem(OFF, '1');
  changed();
  if (!token) return;
  const snap = await getDoc(devicesRef(uid));
  await setDoc(devicesRef(uid), { devices: removeDevice(snap.exists() ? snap.data().devices : [], token), updatedAt: serverTimestamp() });
  try { const { getMessaging, deleteToken } = await import('firebase/messaging'); await deleteToken(getMessaging(app)); } catch { /* already gone */ }
}

// The "Send a test" link: show a notification on THIS phone now, exactly as a real one is
// shown (same sound and buzz), so the person sees how their phone treats it. Nothing is sent
// over the internet.
export async function testPush() {
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification(getLang() === 'en' ? '🔔 Test notification' : '🔔 សាកល្បងការជូនដំណឹង', {
    body: getLang() === 'en' ? 'Notifications work on this phone.' : 'ការជូនដំណឹងដំណើរការលើទូរស័ព្ទនេះ។',
    icon: '/icon-192.png', badge: '/icon-192.png', tag: 'test', renotify: true, silent: false, vibrate: [200, 100, 200], data: { go: 'home' }
  });
}

// After a to-buy item "For" someone is saved: ask the relay to notify them.
// If it fails, the person still sees it in the app as before. Returns what
// happened, so the sender's screen can say so:
//   { status: 'sent' | 'no-phones' | 'failed' | 'off', error }
// kind: 'shopping' (asked of someone), 'shopping-accepted' or 'shopping-done'
// (back to the person who asked).
export async function notifyAssigned(itemId, kind = 'shopping', extra = {}) {
  if (!RELAY_URL || !itemId) return { status: 'off' };
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return { status: 'failed', error: 'signed out' };
    const res = await fetch(RELAY_URL.replace(/\/$/, '') + '/notify', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ kind, id: itemId, ...extra })
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { status: 'failed', error: 'relay ' + res.status + (body.error ? ' ' + body.error : '') };
    if (body.already || body.sent > 0) return { status: 'sent' };
    if (!body.devices) return { status: 'no-phones' };
    return { status: 'failed', error: 'Google did not deliver to ' + body.devices + ' phone(s)' };
  } catch (e) {
    return { status: 'failed', error: String(e?.message || e).slice(0, 120) };
  }
}

// For the Admin (Users & Roles): every person's phones that have notifications on,
// as { uid: [{ kind, v, at }] }. The phone addresses themselves are left out.
export async function listPhones() {
  const snap = await getDocs(collection(db, 'households', HOUSEHOLD_ID, 'pushDevices'));
  const out = {};
  snap.forEach((d) => { out[d.id] = (d.data().devices || []).filter((x) => x && x.token).map((x) => ({ kind: x.kind || '', v: x.v || '', at: Number(x.at) || 0 })); });
  return out;
}
