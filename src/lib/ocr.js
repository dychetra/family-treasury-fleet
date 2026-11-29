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
  const worker = await createWorker('eng');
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
      .replace(/(?<=[\d.,])[Oo](?=[\d.,Oo\s]|$)|(?<=^|[\s$])[Oo](?=[\d.,])/g, '0')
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
  if (/\$|\bU\s?S\s?[DB]\b/i.test(text)) return 'USD'; // USD, also when read as "USB"
  return null;
}

// "TOTAL", also when read as T0TAL / TOTA1, and the Khmer word សរុប.
const TOTAL = /t[o0]ta[l1i]|amount\s*due|net\s*amount|balance\s*due|amount\s*payable|សរុប/i;
const SUBTOTAL = /sub\s*-?\s*t[o0]ta[l1i]/i;

export function parseReceipt(raw) {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // The shop name: the first line with a real word in it (3+ letters, mostly letters).
  const merchant = (lines.find((l) => /[A-Za-z]{3,}/.test(l) && (l.match(/[A-Za-z]/g) || []).length >= l.length / 2) || 'Scanned receipt').slice(0, 48);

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
    if (nums.length) candidates.push({ grand: /grand/i.test(l), nums, from, i });
  });
  const grand = candidates.filter((c) => c.grand);
  const pick = (grand.length ? grand : candidates).at(-1);

  if (pick) {
    // the currency may be on the line just after the amount ("42.00" / "USD")
    const near = lines.slice(pick.i, pick.i + 4).join(' ');
    return {
      merchant,
      amount: pick.nums[pick.nums.length - 1],
      currency: currencyIn(pick.from) || currencyIn(near) || currencyIn(raw),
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
