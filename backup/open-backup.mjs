// =====================================================================
// open-backup.mjs — unlocks a backup file into readable JSON, to look at
// or to check. Changes nothing anywhere.
//
//   node open-backup.mjs <backup-file> <output.json>
//   (BACKUP_PASSWORD as an environment value)
// The JSON holds the family's data: keep it private and delete it after use.
// =====================================================================
import { readFileSync, writeFileSync } from 'node:fs';
import { unlock } from './lib.mjs';

const [file, out] = process.argv.slice(2);
if (!file || !out) throw new Error('Usage: node open-backup.mjs <backup-file> <output.json>');
const data = unlock(readFileSync(file), process.env.BACKUP_PASSWORD || '');
writeFileSync(out, JSON.stringify(data, null, 2));
const count = (n) => Object.values(n.lists).reduce((s, rows) => s + rows.length + rows.reduce((t, r) => t + count(r), 0), 0);
console.log('Unlocked. Taken at', data.exportedAt, '-', data.households.reduce((s, h) => s + count(h), 0), 'records. Written to', out);
