// =====================================================================
// ocr.js — reads text from a photo on the phone (Tesseract) and makes a
// careful guess at a receipt's total. When it is not sure, it says so
// and leaves the field for the person to fill in, rather than guessing.
// Note: the photo stays on the phone, but the first scan downloads the
// English reading model (a few MB) from the internet.
// =====================================================================
import { createWorker } from 'tesseract.js';

export async function readText(file) {
  const worker = await createWorker('eng');
  try {
    const { data } = await worker.recognize(file);
    return data.text || '';
  } finally {
    await worker.terminate();
  }
}

// Numbers like 48,600 / 12.50 / 48600. Long digit runs (phone numbers,
// tax IDs, invoice numbers) and years are thrown out afterwards.
const NUM = /\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?/g;

function numbersIn(line) {
  return Array.from(line.matchAll(NUM))
    .map((m) => m[0])
    .filter((s) => s.replace(/[.,]/g, '').length <= 9) // not a phone / ID number
    .map((s) => parseFloat(s.replace(/,/g, '')))
    .filter((n) => n > 0 && !(Number.isInteger(n) && n >= 2000 && n <= 2099)); // not a year
}

function currencyIn(text) {
  if (/៛|\bKHR\b|riel/i.test(text)) return 'KHR';
  if (/\$|\bUSD\b/i.test(text)) return 'USD';
  return null;
}

// Returns { merchant, amount, currency, sure } — amount/currency may be null.
export function parseReceipt(raw) {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const merchant = (lines.find((l) => /[A-Za-z]{3,}/.test(l)) || 'Scanned receipt').slice(0, 48);

  // 1st choice: a "Grand Total" line; 2nd: any "Total / Amount due" line
  // (but not "Sub-total"). Take the last such line — totals are at the bottom.
  const totalLines = lines.filter(
    (l) => /total|amount\s*due|net\s*amount|balance\s*due/i.test(l) && !/sub\s*-?\s*total/i.test(l)
  );
  const grand = totalLines.filter((l) => /grand/i.test(l));
  const pick = (grand.length ? grand : totalLines).reverse().find((l) => numbersIn(l).length);

  if (pick) {
    const nums = numbersIn(pick);
    return {
      merchant,
      amount: nums[nums.length - 1],
      currency: currencyIn(pick) || currencyIn(raw),
      sure: true
    };
  }
  // No total line found: do not guess an amount.
  return { merchant, amount: null, currency: currencyIn(raw), sure: false };
}

// Cambodian plates look like "2BJ-1354" (digit, 1-2 letters, 4 digits).
export function parseDocument(raw) {
  const plate = (raw.match(/\b\d[A-Z]{1,2}[-\s]?\d{4}\b/i) || [''])[0]
    .toUpperCase()
    .replace(/\s+/, '-');
  const ref = raw.match(/(?:receipt|ref|no|policy)\s*[.:#-]?\s*([A-Z0-9][A-Z0-9-]{3,19})/i);
  const firstLine =
    raw.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 4) || 'Scanned document';
  return {
    plate,
    title: plate ? 'Road Tax Sticker - ' + plate : firstLine.slice(0, 48),
    ref: ref ? ref[1].toUpperCase() : ''
  };
}
