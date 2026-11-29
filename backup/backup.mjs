// =====================================================================
// backup.mjs — copies the whole household (every record, every list,
// receipt photos included) into one locked file.
//
//   node backup.mjs <output-file>
//
// Needs (as environment values, never written in code):
//   FIREBASE_SERVICE_ACCOUNT  the read-only access key (JSON text)
//   BACKUP_PASSWORD           the password that locks the file (16+ chars)
// For a test against the local emulator, set FIRESTORE_EMULATOR_HOST
// and GCLOUD_PROJECT instead of the access key.
// It only READS the database; it never changes anything.
// =====================================================================
import { writeFileSync } from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { lock, toPlain, checkPassword } from './lib.mjs';

const out = process.argv[2];
if (!out) throw new Error('Usage: node backup.mjs <output-file>');
const password = process.env.BACKUP_PASSWORD;
checkPassword(password);

// Who we are: the access key, or (for a local test) the emulator.
const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
const app = emulator
  ? initializeApp({ projectId: process.env.GCLOUD_PROJECT })
  : initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}')) });
const db = getFirestore(app);

// Read one record and, under it, every list and record (any depth).
async function readDoc(ref) {
  const snap = await ref.get();
  const node = { id: ref.id, data: snap.exists ? toPlain(snap.data()) : null, lists: {} };
  for (const c of await ref.listCollections()) {
    const docs = await c.listDocuments(); // includes records that only hold lists
    node.lists[c.id] = [];
    for (const d of docs) node.lists[c.id].push(await readDoc(d));
  }
  return node;
}

const households = [];
for (const d of await db.collection('households').listDocuments()) households.push(await readDoc(d));

// A short count of what was copied, shown in the job log (no amounts, no names).
const counts = {};
for (const h of households) for (const [name, rows] of Object.entries(h.lists)) counts[name] = (counts[name] || 0) + rows.length;

const backup = { kind: 'family-treasury-backup', version: 1, exportedAt: new Date().toISOString(), project: app.options.projectId || '', households };
writeFileSync(out, lock(backup, password));
console.log('Backup written:', out);
console.log('Records per list:', JSON.stringify(counts));
