// make-rules.mjs — builds firestore.rules from firestore.rules.template,
// putting in the owner's email from .env.local (OWNER_EMAIL=...).
// Kept out of the code so the email is not in the public app or the repo.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const env = existsSync('.env.local') ? readFileSync('.env.local', 'utf8') : '';
const owner = process.env.OWNER_EMAIL || (env.match(/^OWNER_EMAIL=(.+)$/m) || [])[1]?.trim();
if (!owner || !/^[^@\s'"]+@[^@\s'"]+$/.test(owner)) {
  console.error('Set OWNER_EMAIL=<your Google email> in .env.local first.');
  process.exit(1);
}
const rules = readFileSync('firestore.rules.template', 'utf8').replaceAll('__OWNER_EMAIL__', owner);
writeFileSync('firestore.rules', rules);
console.log('firestore.rules written for owner ' + owner.replace(/^(.).*@/, '$1***@'));
