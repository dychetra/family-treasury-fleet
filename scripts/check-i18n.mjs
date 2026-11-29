// check-i18n.mjs — lists on-screen English that has no Khmer line yet.
// Run: node scripts/check-i18n.mjs   (exit code 1 if anything is missing)
// It collects: every t('...') text, plus the category / option / label /
// tab-name lists that are translated with t(variable).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const i18n = readFileSync('src/lib/i18n.js', 'utf8');
const kmBlock = i18n.slice(i18n.indexOf('const KM = {'));
const known = new Set();
for (const m of kmBlock.matchAll(/^\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\s*:/gm)) known.add(eval(m[1]));

const files = [];
const walk = (d) => readdirSync(d, { withFileTypes: true }).forEach((e) =>
  e.isDirectory() ? walk(join(d, e.name)) : /\.(jsx?|mjs)$/.test(e.name) && files.push(join(d, e.name)));
walk('src');

const STR = `('(?:[^'\\\\]|\\\\.)*'|"(?:[^"\\\\]|\\\\.)*")`;
const wanted = new Map(); // text -> file
const add = (lit, f) => { const s = eval(lit); if (s.trim()) wanted.set(s, f); };
for (const f of files.filter((x) => !x.endsWith('i18n.js'))) {
  const src = readFileSync(f, 'utf8');
  // t('text'...) and t(cond ? 'a' : 'b', ...)
  for (const m of src.matchAll(new RegExp('\\bt\\(\\s*' + STR, 'g'))) add(m[1], f);
  for (const m of src.matchAll(new RegExp('\\bt\\(\\s*[\\w.]+\\s*\\?\\s*' + STR + '\\s*:\\s*' + STR, 'g'))) { add(m[1], f); add(m[2], f); }
  // lists shown through t(variable)
  for (const m of src.matchAll(new RegExp('\\blabel:\\s*' + STR, 'g'))) add(m[1], f);
  // (in { value, label } options only the label is on screen, so skip value: '...')
  for (const m of src.matchAll(/options:\s*\[([^\]]*)\]/g)) {
    const shown = m[1].replace(new RegExp('value:\\s*' + STR, 'g'), '');
    for (const s of shown.matchAll(new RegExp(STR, 'g'))) add(s[1], f);
  }
  for (const m of src.matchAll(/_CATS\s*=\s*\[([^\]]*)\]/g)) for (const s of m[1].matchAll(new RegExp(STR, 'g'))) add(s[1], f);
  for (const m of src.matchAll(/TAB_LABELS\s*=\s*\{([^}]*)\}/g)) for (const s of m[1].matchAll(new RegExp(':\\s*' + STR, 'g'))) add(s[1], f);
  for (const m of src.matchAll(/<RecordList[\s\S]*?title="([^"]+)"/g)) wanted.set(m[1], f);
  for (const m of src.matchAll(/\[('Road Tax'[^\]]*)\]\.map/g)) for (const s of m[1].matchAll(new RegExp(STR, 'g'))) add(s[1], f);
  // the how-to guide's topics (screens/Guide.jsx): every text in the list
  for (const m of src.matchAll(/const TOPICS = \[([\s\S]*?)\n\];/g)) for (const s of m[1].matchAll(new RegExp(STR, 'g'))) add(s[1], f);
  for (const m of src.matchAll(/SILA_SUGGESTIONS\s*=\s*\[([^\]]*)\]/g)) for (const s of m[1].matchAll(new RegExp(STR, 'g'))) add(s[1], f);
  for (const m of src.matchAll(/WEEKDAYS\s*=\s*\[([^\]]*)\]/g)) for (const s of m[1].matchAll(new RegExp(STR, 'g'))) add(s[1], f);
  for (const m of src.matchAll(/TRANSFER_CAT\s*=\s*('[^']*')/g)) add(m[1], f);
}
for (const r of ['Admin', 'Co-Admin', 'Driver']) wanted.set(r, 'roles');

const missing = [...wanted].filter(([s]) => !known.has(s));
console.log('texts checked: ' + wanted.size + ', missing Khmer: ' + missing.length);
for (const [s, f] of missing) console.log('  MISSING  ' + JSON.stringify(s) + '   (' + f + ')');
process.exit(missing.length ? 1 : 0);
