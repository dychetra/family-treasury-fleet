// =====================================================================
// pushDevices.js — the list of a person's phones that get notifications
// (households/main/pushDevices/<uid>.devices). Kept apart from push.js so
// it can be tested without Firebase (tests/push.test.mjs).
// =====================================================================
export const MAX_DEVICES = 5;

// Add or refresh one phone: newest first, no repeats, at most 5.
export function mergeDevice(list, token, lang, now) {
  const rest = (Array.isArray(list) ? list : []).filter((d) => d && d.token && d.token !== token);
  return [{ token, lang: lang === 'en' ? 'en' : 'km', at: now }, ...rest].slice(0, MAX_DEVICES);
}

// Take one phone off the list.
export const removeDevice = (list, token) => (Array.isArray(list) ? list : []).filter((d) => d && d.token !== token);
