// =====================================================================
// pushDevices.js — the list of a person's phones that get notifications
// (households/main/pushDevices/<uid>.devices). Kept apart from push.js so
// it can be tested without Firebase (tests/push.test.mjs).
// =====================================================================
export const MAX_DEVICES = 5;

// Add or refresh one phone: newest first, no repeats, at most 5.
// v = the app version on that phone (its build stamp), kind = 'iPhone' | 'iPad' | 'Android' | 'Computer':
// shown to the Admin in Users & Roles, so a phone stuck on an old version is easy to spot.
export function mergeDevice(list, token, lang, now, v = '', kind = '') {
  const rest = (Array.isArray(list) ? list : []).filter((d) => d && d.token && d.token !== token);
  const entry = { token, lang: lang === 'en' ? 'en' : 'km', at: now };
  if (v) entry.v = String(v).slice(0, 30);
  if (kind) entry.kind = String(kind).slice(0, 20);
  return [entry, ...rest].slice(0, MAX_DEVICES);
}

// Take one phone off the list.
export const removeDevice = (list, token) => (Array.isArray(list) ? list : []).filter((d) => d && d.token !== token);

// What kind of device this is, from the browser's own description.
// (An iPad often calls itself a Mac; a Mac with a touch screen is an iPad.)
export function deviceKind(ua = '', touchPoints = 0) {
  if (/iPhone|iPod/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  return 'Computer';
}
