// =====================================================================
// restore.mjs — puts a backup back into the database, every record with
// its original id. Records that exist in the database but not in the
// backup are left alone (nothing is deleted).
//
//   node restore.mjs <backup-file> --yes
//
// This WRITES to the database and overwrites records with the backup's
// copy. Without --yes it only shows what it would write. Needs a key that
// can write (the nightly read-only key cannot) — for a real restore, the
// Admin creates a temporary write key and deletes it afterwards.
// =====================================================================
import { readFileSync } from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { unlock, fromPlain } from './lib.mjs';

const [file, flag] = process.argv.slice(2);
if (!file) throw new Error('Usage: node restore.mjs <backup-file> [--yes]');
const data = unlock(readFileSync(file), process.env.BACKUP_PASSWORD || '');

const app = process.env.FIRESTORE_EMULATOR_HOST
  ? initializeApp({ projectId: process.env.GCLOUD_PROJECT })
  : initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
const db = getFirestore(app);

// Every record in the backup, with where it goes.
const writes = [];
const walk = (node, path) => {
  if (node.data) writes.push([path, fromPlain(node.data, Timestamp)]);
  for (const [list, rows] of Object.entries(node.lists)) for (const r of rows) walk(r, path + '/' + list + '/' + r.id);
};
for (const h of data.households) walk(h, 'households/' + h.id);

console.log('Backup taken', data.exportedAt, '-', writes.length, 'records to write.');
if (flag !== '--yes') {
  console.log('Nothing written. Run again with --yes to restore.');
  process.exit(0);
}
for (let i = 0; i < writes.length; i += 400) {
  const b = db.batch();
  for (const [path, d] of writes.slice(i, i + 400)) b.set(db.doc(path), d);
  await b.commit();
}
console.log('Restored', writes.length, 'records.');
