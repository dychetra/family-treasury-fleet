// =====================================================================
// ocr.js — reads text from a photo on the phone (Tesseract) and makes a
// careful guess at a receipt's total. When it is not sure, it says so
// and leaves the field for the person to fill in, rather than guessing.
// Note: the photo stays on the phone, but the first scan downloads the
// English reading model (a few MB) from the internet.
//
// Why the photo is cleaned first: phone photos of receipts are often
// sideways, very large, shadowed, or faded thermal paper. The reader
// copes badly with all of these, so before reading we
//   1. turn the photo the right way up (from the camera's own record),
//   2. resize it so the text is a size the reader likes,
//   3. make it pure black-and-white, judging each spot against its own
//      neighbourhood — so a shadow or faded print still separates
//      cleanly from the paper ("adaptive threshold").
// If the cleaned photo gives no total, the original photo is tried too.
//
// Besides the total it also reads the date printed on the bill, how it
// was paid (ABA / ACLEDA / Wing / card / cash), the items bought, and
// guesses a category from words on the bill. Anything not found is left
// for the person to fill in. The reader is English-only: Khmer text on a
// bill is not read (numbers and English words still are).
// =====================================================================
// The reader library is loaded only when a photo is first scanned (keeps the app quick to open).
const createWorker = async (...a) => (await import('tesseract.js')).createWorker(...a);

// ---------- 1. cleaning the photo (pure maths, no browser needed) ----------
// gray: one 0-255 value per pixel. Returns a new array of 0 (ink) / 255 (paper).
// Bradley-Roth adaptive threshold: a pixel is ink when it is darker than
// the average of the square around it by more than `t` (15 %).
export function adaptiveThreshold(gray, w, h, t = 0.15) {
  const s = Math.max(15, Math.round(w / 12)) >> 1; // half the square's side
  // Running totals ("integral image") make every square's sum a 4-number lookup.
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - s), y1 = Math.min(h - 1, y + s);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - s), x1 = Math.min(w - 1, x + s);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum = integral[(y1 + 1) * (w + 1) + x1 + 1] - integral[y0 * (w + 1) + x1 + 1]
        - integral[(y1 + 1) * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      out[y * w + x] = gray[y * w + x] * count <= sum * (1 - t) ? 0 : 255;
    }
  }
  return out;
}

// How wide to make the photo: big phone photos are shrunk (faster, less
// grain), small ones enlarged (letters too small to read otherwise).
export function targetScale(width) {
  if (width > 1600) return 1400 / width;
  if (width < 900) return Math.min(2.5, 1200 / width);
  return 1;
}

// Browser only: photo file -> { gray, w, h } (turned upright, resized, grey).
async function loadGray(file) {
  // imageOrientation 'from-image' turns phone photos the right way up.
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = targetScale(bmp.width);
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const px = ctx.getImageData(0, 0, w, h).data;
  const gray = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) gray[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  return { gray, w, h };
}

// Black-and-white canvas from the grey photo. t = how much darker than its
// surroundings a spot must be to count as ink (smaller = picks up fainter print).
function toCanvas({ gray, w, h }, t) {
  const bw = adaptiveThreshold(gray, w, h, t);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = bw[i]; img.data[i * 4 + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// Normal print first; then faint print (faded thermal receipts).
export const INK_LEVELS = [0.15, 0.06];
export async function cleanPhoto(file, t = INK_LEVELS[0]) {
  return toCanvas(await loadGray(file), t);
}

// ---------- 2. reading ----------
// Page layout "6" = one block of text, read line by line — this keeps an
// amount printed far to the right (or on its own line) with the receipt.
// Keeping the spaces helps match amounts to labels.
const READ_OPTIONS = { tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' };

async function recognize(worker, image) {
  const { data } = await worker.recognize(image);
  return { text: data.text || '', confidence: data.confidence ?? 0 };
}

// Plain text from a photo (used for documents / road-tax stickers).
export async function readText(file) {
  const worker = await createWorker('eng');
  try {
    await worker.setParameters(READ_OPTIONS);
    let image = file;
    try { image = await cleanPhoto(file); } catch { /* old browser: read the photo as it is */ }
    return (await recognize(worker, image)).text;
  } finally {
    await worker.terminate();
  }
}

// A receipt: try the cleaned photo (normal, then faint print), then the
// original photo; stop at the first read that finds a total. If none
// does, keep the read the reader was most confident about.
// Returns { merchant, amount, currency, sure, confidence, text } (text = what was read).
export async function readReceipt(file) {
  // English and Khmer together: shop names, items and "សរុប" are often in Khmer.
  const worker = await createWorker(['eng', 'khm']);
  try {
    await worker.setParameters(READ_OPTIONS);
    const tries = [];
    let grey = null;
    try { grey = await loadGray(file); } catch { /* old browser: only the original photo */ }
    const images = [...(grey ? INK_LEVELS.map((t) => () => toCanvas(grey, t)) : []), () => file];
    for (const make of images) {
      const read = await recognize(worker, make());
      const r = { ...parseReceipt(read.text), confidence: read.confidence, text: read.text };
      if (r.sure) return r;
      tries.push(r);
    }
    return tries.sort((a, b) => b.confidence - a.confidence)[0];
  } finally {
    await worker.terminate();
  }
}

// ---------- 3. finding the total ----------
// Numbers like 48,600 / 12.50 / 48600 / 12,50. Long digit runs (phone
// numbers, tax IDs, invoice numbers) and years are thrown out afterwards.
const NUM = /\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+,\d{2}(?!\d)|\d+(?:\.\d{1,2})?/g;

// Common reading slips inside numbers: O for 0, l / I for 1 — only when
// touching a digit, and repeated so "5OO" becomes "500" (one per pass).
const fixDigits = (line) => {
  let s = line;
  for (let i = 0; i < 4; i++) {
    const next = s
      .replace(/(?<=[\d.,/-])[Oo](?=[\d.,Oo\s/-]|$)|(?<=^|[\s$/-])[Oo](?=[\d.,])/g, '0')
      .replace(/(?<=\d)[lI](?=[\d.,])|(?<=[\d.,])[lI](?=\d)/g, '1');
    if (next === s) break;
    s = next;
  }
  return s;
};

function numbersIn(line) {
  return Array.from(fixDigits(line).matchAll(NUM))
    .map((m) => m[0])
    .filter((s) => s.replace(/[.,]/g, '').length <= 9) // not a phone / ID number
    // "12,50" (two digits after a comma) is a decimal comma; "48,600" is thousands.
    .map((s) => parseFloat(/^\d+,\d{2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '')))
    .filter((n) => n > 0 && !(Number.isInteger(n) && n >= 2000 && n <= 2099)); // not a year
}

function currencyIn(text) {
  if (/៛|\bKHR\b|riels?\b|\d\s*R\b/i.test(fixDigits(text))) return 'KHR'; // "10,500 R" = riel
  // On a Khmer bill the riel sign ៛ is often read as ៖ or ¢ right after the amount.
  if (/[ក-៝]/.test(text) && /\d\s*[៖¢](\s|$)/.test(text)) return 'KHR';
  if (/\$|\bU\s?S\s?[DB]\b/i.test(text)) return 'USD'; // USD, also when read as "USB"
  return null;
}

// "TOTAL", also when read as T0TAL / TOTA1, and the Khmer word សរុប.
// Khmer: សរុប (total), សរុបរួម (grand total), ត្រូវបង់ (to pay); សរុបរង = sub-total.
const TOTAL = /t[o0]ta[l1i]|amount\s*due|net\s*amount|balance\s*due|amount\s*payable|សរុប|ត្រូវបង់/i;
const SUBTOTAL = /sub\s*-?\s*t[o0]ta[l1i]|សរុបរង/i;
const GRAND = /grand|សរុបរួម/i;

// Khmer digits (០១២៣៤៥៦៧៨៩) become 0-9, so amounts and dates read the same.
export const latinDigits = (s) => String(s).replace(/[០-៩]/g, (d) => String(d.charCodeAt(0) - 0x17E0));

export function parseReceipt(raw) {
  raw = latinDigits(raw);
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // The shop name: the first line with a real word in it (3+ letters, mostly letters).
  // (English or Khmer letters; a Khmer shop name counts too)
  const letters = (l) => (l.match(/[A-Za-zក-៝]/g) || []).length;
  // The shop name: within the first 3 lines, not a date line, not ending in a price.
  // A Latin line that is clearly a misread (a capital in the middle of a
  // lower-case word, e.g. "unEAMIUIiE") is skipped on a Khmer bill.
  const khmerBill = /[ក-៝]{3,}/.test(raw);
  const garbled = (l) => khmerBill && !/[ក-៝]/.test(l) && /[a-z][A-Z]{2,}|[A-Z]{2,}[a-z][A-Z]/.test(l);
  const merchant = (lines.slice(0, 3).find((l) => /[A-Za-z]{3,}|[ក-៝]{3,}/.test(l) && letters(l) >= l.replace(/\s/g, '').length / 2 && !garbled(l) && !/\d{1,4}[\/.-]\d{1,2}[\/.-]\d{2,4}/.test(l) && !/(\d{1,3}(,\d{3})+|\d+[.,]\d{2})\s*[$៛R៖¢]?\s*$/.test(l)) || 'Scanned receipt').slice(0, 48);

  // 1st choice: a "Grand Total" line; 2nd: any "Total / Amount due" line
  // (but not "Sub-total"). Take the last such line — totals are at the bottom.
  // When the amount is printed on the line BELOW its label, use that line.
  const candidates = [];
  lines.forEach((l, i) => {
    if (!TOTAL.test(l) || SUBTOTAL.test(l)) return;
    let nums = numbersIn(l), from = l;
    if (!nums.length) {
      const next = lines.slice(i + 1, i + 3).find((x) => numbersIn(x).length && !TOTAL.test(x));
      if (next) { nums = numbersIn(next); from = l + ' ' + next; }
    }
    if (nums.length) candidates.push({ grand: GRAND.test(l), nums, from, i });
  });
  const grand = candidates.filter((c) => c.grand);
  const pick = (grand.length ? grand : candidates).at(-1);

  // The rest of the bill: date, how it was paid, the items bought.
  // Items: a line whose amount equals the total, or the sum of the items
  // above it, is a (misread) sub-total — not something bought.
  const total = pick ? pick.nums[pick.nums.length - 1] : null;
  let running = 0;
  const items = itemsIn(lines, pick ? pick.i : lines.length).filter((it) => {
    const isSum = (total != null && Math.abs(it.amount - total) < 0.005) || (running > 0 && Math.abs(it.amount - running) < 0.005);
    if (!isSum) running += it.amount;
    return !isSum;
  });
  const extra = { date: dateIn(lines), paidWith: paymentIn(raw), items };
  if (pick) {
    // the currency may be on the line just after the amount ("42.00" / "USD")
    const near = lines.slice(pick.i, pick.i + 4).join(' ');
    return {
      merchant,
      amount: pick.nums[pick.nums.length - 1],
      currency: currencyIn(pick.from) || currencyIn(near) || currencyIn(raw),
      sure: true,
      ...extra
    };
  }
  // No total line found: do not guess an amount.
  return { merchant, amount: null, currency: currencyIn(raw), sure: false, ...extra };
}

// ---------- 4. the rest of the bill ----------
// The date printed on the bill, as YYYY-MM-DD. Cambodian bills write the
// day first (29/11/2026); a US-style date is accepted only when it cannot
// be read day-first (11/29/2026). A date in the future, or more than a
// year old, is treated as a misread and ignored.
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export function dateIn(lines, today = new Date()) {
  const iso = (y, m, d) => {
    y = y < 100 ? 2000 + y : y;
    if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    const dt = new Date(y, m - 1, d);
    if (dt.getMonth() !== m - 1) return null; // 31/02 and the like
    const age = (today - dt) / 86400000;
    if (age < -1 || age > 366) return null;
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  };
  for (const raw of lines) {
    const l = fixDigits(raw);
    let m = l.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/); // 2026-11-29
    if (m) { const r = iso(+m[1], +m[2], +m[3]); if (r) return r; }
    m = l.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/); // 29/11/2026 or 29-11-26
    if (m) {
      const a = +m[1], b = +m[2], y = +m[3];
      const r = (b <= 12 ? iso(y, b, a) : null) || (a <= 12 ? iso(y, a, b) : null);
      if (r) return r;
    }
    m = l.match(/\b(\d{1,2})[\s-]*([A-Za-z]{3})[a-z]*[\s,-]*(\d{4}|\d{2})\b/); // 29 Nov 2026 / 29-Nov-26
    if (m && MONTHS[m[2].toLowerCase()]) { const r = iso(+m[3], MONTHS[m[2].toLowerCase()], +m[1]); if (r) return r; }
    m = l.match(/\b([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})\b/); // Nov 29, 2026
    if (m && MONTHS[m[1].toLowerCase()]) { const r = iso(+m[3], MONTHS[m[1].toLowerCase()], +m[2]); if (r) return r; }
  }
  return null;
}

// How the bill was paid, when it says so. Bank names first (a bank QR or
// card payment often also prints "card"); "cash" last, because many bills
// print "Cash" and "Change" even for the cash register itself.
export function paymentIn(raw) {
  const t = raw.toUpperCase();
  if (/\bABA\b/.test(t)) return 'ABA';
  if (/ACLEDA|ACL[E3]DA/.test(t)) return 'ACLEDA';
  if (/\bWING\b|វីង/.test(t)) return 'Wing';
  if (/\bVISA\b|MASTER\s*CARD|\bCARD\b|\bUNIONPAY\b/.test(t)) return 'Card';
  if (/\bCASH\b|សាច់ប្រាក់/.test(t)) return 'Cash';
  return null;
}

// The items bought: lines between the shop name and the total that end
// in a price, leaving out sub-total, tax, discount, cash, change and
// reference-number lines. A price must look like money (12.50, 48,000,
// or a plain number with a currency mark) — so "TEST CAFE 1354" or a
// till number is not taken for an item. A unit-price line such as
// "40.00 x 1.05" is skipped too. At most 15.
const NOT_ITEM = /sub\s*-?\s*t[o0]ta[l1i]|t[o0]ta[l1i]|vat|tax|discount|service\s*charge|cash|change|tend|paid|balance|rate|tel\b|phone|invoice|\binv\b|\bno\b\.?|receipt|date|time|table|cashier|qty\b|pump|សរុប|អាករ|ពន្ធ|បញ្ចុះតម្លៃ|ប្រាក់អាប់|ប្រាក់ទទួល|កាលបរិច្ឆេទ|ទូរស័ព្ទ|វិក្កយបត្រ|សាច់ប្រាក់/i;
const ITEM_LINE = /^(.*?[A-Za-zក-៿].*?)\s+([$៛]\s*)?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+[.,]\d{2}|\d+)\s*([$៛R៖¢]|USD|KHR)?$/i;
export function itemsIn(lines, before) {
  const out = [];
  for (const l of lines.slice(1, before)) { // line 0 is the shop name
    if (NOT_ITEM.test(l)) continue;
    const m = fixDigits(l).match(ITEM_LINE);
    if (!m) continue;
    const [, label, sign, price, mark] = m;
    if (/^\d+$/.test(price) && !sign && !mark) continue; // "1354" alone is not a price
    if (/\d\s*[xX@]\s*$/.test(label)) continue;           // "40.00 x 1.05": a unit price, not an item
    const name = label.replace(/\s+\d+\s*[xX@]?\s*$/, '').replace(/[.:-]+$/, '').trim();
    const nums = numbersIn(price);
    if (name.length < 2 || !nums.length) continue;
    out.push({ name: name.slice(0, 40), amount: nums[0] });
    if (out.length >= 15) break;
  }
  return out;
}

// A first guess at the category, from words on the bill. Only expense
// categories that exist in the list given are returned; null = no guess.
const CATEGORY_WORDS = [
  ['Fuel & EV Charging', /petrol|diesel|gasoline|fuel|station|caltex|\bptt\b|tela|sokimex|charging|\bev\b|octane|ron\s*9\d|សាំង|ប្រេង|ម៉ាស៊ូត|ស្ថានីយ/i],
  ['Parking & Tolls', /parking|toll|expressway|ចំណត|ផ្លូវល្បឿនលឿន/i],
  ['Car Maintenance', /tyre|tire|garage|car\s*wash|lube|engine\s*oil|service\s*centre|battery|ជួសជុល|ថែទាំ|កង់ឡាន|លាងឡាន/i],
  ['Health', /pharmac|clinic|hospital|medic|dental|doctor|ឱសថ|ឪសថ|ពេទ្យ|គ្លីនិក|មន្ទីរពេទ្យ/i],
  ['Bills & Utilities', /electric|\bedc\b|water\s*supply|ppwsa|internet|metfone|cellcard|smart\s*axiata|ezecom|opennet|top\s*-?up|អគ្គិសនី|ភ្លើង|អ៊ីនធឺណិត|ទឹកស្អាត/i],
  ['Education & Courses', /course|class\b|training|workshop|school|tuition|book\s*shop|stationery|kindergarten|សាលា|សិក្សា|សៀវភៅ|មត្តេយ្យ/i],
  ['Groceries & Dining', /mart|market|supermarket|grocery|aeon|lucky|chip\s*mong|cafe|coffee|restaurant|bakery|food|pizza|kitchen|bbq|noodle|tea\b|ផ្សារ|ហាង|កាហ្វេ|ភោជនីយដ្ឋាន|អាហារ|ម្ហូប|នំ|ភេសជ្ជៈ/i]
];
export function categoryFor(text, cats) {
  for (const [cat, re] of CATEGORY_WORDS) if (cats.includes(cat) && re.test(text)) return cat;
  return null;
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
