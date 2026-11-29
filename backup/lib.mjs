// =====================================================================
// lib.mjs — the shared parts of the nightly backup:
//   * lock / unlock a backup file with a password (AES-256-GCM)
//   * turn database values into plain JSON and back
//
// How the lock works (plain English):
//   1. The password is stretched into a 256-bit key with scrypt — slow on
//      purpose, so guessing passwords one by one is very expensive.
//   2. The data is packed small (gzip) and locked with AES-256-GCM, which
//      also detects any change to the file: a wrong password or a damaged
//      file gives an error, never wrong data.
//   File layout: "FTFB1" | salt (16 bytes) | iv (12) | tag (16) | locked data
// =====================================================================
import { scryptSync, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

const MAGIC = Buffer.from('FTFB1');
const KEY = (password, salt) => scryptSync(password, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

export function checkPassword(pw) {
  if (!pw || pw.length < 16) throw new Error('BACKUP_PASSWORD must be at least 16 characters.');
}

export function lock(obj, password) {
  checkPassword(password);
  const salt = randomBytes(16), iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', KEY(password, salt), iv);
  const body = Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(obj)))), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
}

export function unlock(buf, password) {
  if (!buf.subarray(0, 5).equals(MAGIC)) throw new Error('Not a family backup file.');
  const salt = buf.subarray(5, 21), iv = buf.subarray(21, 33), tag = buf.subarray(33, 49);
  const decipher = createDecipheriv('aes-256-gcm', KEY(password, salt), iv);
  decipher.setAuthTag(tag);
  try {
    return JSON.parse(gunzipSync(Buffer.concat([decipher.update(buf.subarray(49)), decipher.final()])).toString());
  } catch {
    throw new Error('Wrong password, or the file is damaged.');
  }
}

// Database dates (Timestamps) become {"_ts": "2026-11-29T..."} so they
// survive JSON and can be turned back into dates on restore.
export function toPlain(v) {
  if (v === null || typeof v !== 'object') return v;
  if (typeof v.toDate === 'function' && 'seconds' in v) return { _ts: v.toDate().toISOString() };
  if (Array.isArray(v)) return v.map(toPlain);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toPlain(x)]));
}
export function fromPlain(v, Timestamp) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => fromPlain(x, Timestamp));
  if (Object.keys(v).length === 1 && typeof v._ts === 'string') return Timestamp.fromDate(new Date(v._ts));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fromPlain(x, Timestamp)]));
}
