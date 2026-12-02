// =====================================================================
// phone.js — phone numbers for the "Call" button (to-buy list).
// People type numbers the local way (012 345 678) or with the country code
// (+855 12 345 678 / 85512345678). For calling, a Cambodian number starting
// with 0 becomes +855 without the 0. Anything too short gives no link.
// =====================================================================

// What may be saved: digits, spaces and one leading +, at most 20 characters.
export const validPhone = (s) => /^[+0-9 ]{0,20}$/.test(String(s ?? '')) && !/.\+/.test(String(s ?? ''));

// The tel: link for a number, or '' if there is no usable number.
export function telHref(phone) {
  let d = String(phone || '').replace(/\s+/g, '');
  if (!/^\+?\d{6,15}$/.test(d)) return '';
  if (d.startsWith('+')) return 'tel:' + d;
  if (d.startsWith('855')) return 'tel:+' + d;
  if (d.startsWith('0')) return 'tel:+855' + d.slice(1);
  return 'tel:' + d;
}
