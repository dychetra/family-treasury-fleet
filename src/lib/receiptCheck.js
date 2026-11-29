// =====================================================================
// receiptCheck.js — turns Claude's answer into the form's fields and
// CHECKS it (items vs total, date, currency, reader notes). Pure logic,
// no internet — so it can be tested on its own. See receiptAI.js.
// =====================================================================
import { t } from './i18n.js';

// Claude's answer → the same shape the phone reader gives.
export function toReceipt(g) {
  const items = (g.items || []).filter((i) => i && i.name && Number(i.amount) > 0).map((i) => ({ name: String(i.name).slice(0, 40), amount: Number(i.amount) }));
  const lines = [
    g.shop && 'Shop: ' + g.shop, g.date && 'Date: ' + g.date,
    ...items.map((i) => '  ' + i.name + '  ' + i.amount),
    g.subtotal != null && 'Sub-total: ' + g.subtotal, g.tax != null && 'Tax: ' + g.tax, g.discount != null && 'Discount: ' + g.discount,
    g.total != null && 'Total: ' + g.total + ' ' + (g.currency || ''), g.paidWith && 'Paid with: ' + g.paidWith, g.unclear && 'Unclear: ' + g.unclear
  ].filter(Boolean);
  return {
    merchant: g.shop ? String(g.shop).slice(0, 48) : 'Scanned receipt',
    amount: Number(g.total) > 0 ? Number(g.total) : null,
    currency: g.currency === 'USD' || g.currency === 'KHR' ? g.currency : null,
    date: /^\d{4}-\d{2}-\d{2}$/.test(g.date || '') ? g.date : null,
    paidWith: g.paidWith && g.paidWith !== 'Other' ? g.paidWith : null,
    items, category: g.category || null,
    subtotal: g.subtotal ?? null, tax: g.tax ?? null, discount: g.discount ?? null,
    unclear: g.unclear || '', isReceipt: g.isReceipt !== false,
    sure: Number(g.total) > 0, confidence: 90, text: lines.join('\n'), source: 'claude'
  };
}

const near = (a, b, cur) => Math.abs(a - b) <= (cur === 'KHR' ? 100 : Math.max(0.01, 0.005 * Math.abs(b)));
const money = (n, cur) => (cur === 'KHR' ? Math.round(n).toLocaleString() + ' ៛' : '$' + n.toFixed(2));

// Problems worth a second look. today: 'YYYY-MM-DD'.
export function checkReceipt(r, today) {
  const out = [];
  if (!r.isReceipt) out.push(t('This does not look like a receipt.'));
  if (r.amount == null) out.push(t('No total found — please type the amount.'));
  const cur = r.currency;
  if (r.amount != null && r.items.length) {
    const sum = r.items.reduce((s, i) => s + i.amount, 0);
    const expected = sum + (Number(r.tax) || 0) - (Number(r.discount) || 0);
    if (!near(expected, r.amount, cur) && !(r.subtotal != null && near(sum, r.subtotal, cur) && near(r.subtotal + (Number(r.tax) || 0) - (Number(r.discount) || 0), r.amount, cur))) {
      out.push(t('Items add up to {sum}, but the total says {total} (difference {diff}). Check both.', {
        sum: money(expected, cur), total: money(r.amount, cur), diff: money(Math.abs(expected - r.amount), cur) }));
    }
  }
  if (r.date) {
    const days = (Date.parse(today) - Date.parse(r.date)) / 86400000;
    if (days < 0) out.push(t('The date on the bill ({date}) is in the future — check it.', { date: r.date }));
    else if (days > 366) out.push(t('The bill is more than a year old ({date}) — check the date.', { date: r.date }));
  }
  if (r.amount != null && cur === 'KHR' && (r.amount < 100 || !Number.isInteger(r.amount))) out.push(t('The total looks small or has cents for riel — is it really in riel?'));
  if (r.amount != null && cur === 'USD' && r.amount >= 5000) out.push(t('The total is large for dollars — is it really in USD, not riel?'));
  if (r.amount != null && !cur) out.push(t('Currency not shown — please choose USD or KHR.'));
  if (r.unclear) out.push(t('Reader note: {note}', { note: r.unclear }));
  return out;
}
