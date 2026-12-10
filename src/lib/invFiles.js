// =====================================================================
// invFiles.js — files and photos kept with an investment (the bank's
// certificate, a bond confirmation ...).
//
// One database record can hold at most 1 MB, so:
//   - a photo is shrunk to a readable JPEG (about 300 KB at most);
//   - a PDF is kept as it is, and must be under about 700 KB.
// Each file is its own record in the list "investmentFiles", loaded only
// when someone taps to open it; the investment itself keeps just the
// file's name, so opening the Investments screen stays fast.
// =====================================================================
export const MAX_FILES = 5;             // per investment
export const PDF_MAX_BYTES = 700000;    // a PDF larger than this cannot be saved
export const PHOTO_MAX_CHARS = 420000;  // the data text of a photo (~300 KB of picture)
export const JPEG_HEAD = 'data:image/jpeg;base64,';
export const PDF_HEAD = 'data:application/pdf;base64,';

// What a chosen file is: 'photo', 'pdf', or null (not accepted).
export function fileKind(file) {
  const type = String(file?.type || '').toLowerCase();
  const name = String(file?.name || '').toLowerCase();
  if (type === 'application/pdf' || (!type && name.endsWith('.pdf'))) return 'pdf';
  if (type.startsWith('image/') || (!type && /\.(jpe?g|png|heic|heif|webp)$/.test(name))) return 'photo';
  return null;
}

// Why a file cannot be added (text for the screen), or '' when it can.
export function refusal(file, already) {
  if ((already || 0) >= MAX_FILES) return 'At most 5 files per investment. Remove one first.';
  const kind = fileKind(file);
  if (!kind) return 'Only photos and PDF files can be added.';
  if (kind === 'pdf' && file.size > PDF_MAX_BYTES) return 'This PDF is too large (limit about 700 KB). Take a photo of it instead.';
  return '';
}

// The name shown for a file: its own name, kept short; "Photo" if it has none.
export const shownName = (file, kind) => (String(file?.name || '').trim() || (kind === 'pdf' ? 'File.pdf' : 'Photo')).slice(0, 80);
