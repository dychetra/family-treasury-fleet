// =====================================================================
// photo.js — a small copy of a receipt photo to keep with the entry.
//
// A phone photo is 2–5 MB; one database record can hold at most 1 MB,
// and every family phone downloads what it opens. So the copy is
// shrunk to at most 1000 px on its long side and saved as JPEG, lowering
// the quality (then the size) until it is under ~130 KB — still easy to
// read, about 50–100 KB for a normal receipt.
// Photos are kept in their own list (receipts), loaded only when someone
// taps to see one, so they never slow down opening the app.
// =====================================================================
export const MAX_PHOTO_CHARS = 180000; // the data text of the photo (~130 KB of picture)

// Options (for the copy sent to Gemini, which needs more detail):
// maxSide, maxChars and the qualities to try, best first.
export async function smallPhoto(file, { maxSide = 1000, maxChars = MAX_PHOTO_CHARS, qualities = [0.7, 0.55, 0.4] } = {}) {
  // Right way up (from the camera's own record), where the browser can do it.
  let img;
  try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { img = await createImageBitmap(file); }
  let scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  for (let round = 0; round < 6; round++) {
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const q of qualities) {
      const url = canvas.toDataURL('image/jpeg', q);
      if (url.length <= maxChars) return url;
    }
    scale *= 0.75; // still too big: make it smaller and try again
  }
  return null; // could not get it small enough (very unusual): keep no photo
}
