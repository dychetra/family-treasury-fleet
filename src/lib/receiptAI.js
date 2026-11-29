// =====================================================================
// receiptAI.js — reading a receipt with Claude (through the family's
// relay, see relay/worker.js), and CHECKING what comes back.
//
// Claude reads Khmer and English and copes with poor photos far better
// than the reader on the phone, but it can still misread. So the app
// checks the answer before anyone relies on it:
//   * do the items (plus tax, less discount) add up to the total?
//   * is the date in the future, or more than a year old?
//   * does the currency fit the amounts (riel has no cents; a $25,000
//     coffee is probably riel)?
//   * did Claude say anything was unclear, or that it is not a receipt?
// Each problem is shown on the check card; nothing is hidden or fixed
// silently. With no relay set up, no signal, or Claude down, the app
// reads on the phone as before.
// =====================================================================
import { auth } from './firebase.js';
import { smallPhoto } from './photo.js';
import { toReceipt } from './receiptCheck.js';
export { toReceipt, checkReceipt } from './receiptCheck.js';

export const RELAY_URL = import.meta.env?.VITE_RECEIPT_RELAY_URL || '';

// Send the photo to the relay. Throws if anything goes wrong (the app
// then reads on the phone instead).
export async function readWithClaude(file) {
  if (!RELAY_URL) throw new Error('no relay');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('offline');
  const url = await smallPhoto(file, { maxSide: 1600, maxChars: 1_500_000, qualities: [0.85, 0.7, 0.55] });
  if (!url) throw new Error('photo');
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('signed out');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(RELAY_URL.replace(/\/$/, '') + '/read-receipt', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ image: url.split(',')[1], mime: 'image/jpeg' })
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.receipt) throw new Error(body.error || 'relay ' + res.status);
    return toReceipt(body.receipt);
  } finally {
    clearTimeout(timer);
  }
}
