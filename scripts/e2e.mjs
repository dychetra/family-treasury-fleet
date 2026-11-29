// =====================================================================
// e2e.mjs — runs the screen tests: writes TEST rules (owner = the test
// owner), starts the local emulators, runs Playwright, then puts the real
// rules back (if .env.local exists), so a later deploy is never affected.
//   npm run test:e2e
// =====================================================================
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const run = (cmd, env = {}) => spawnSync(cmd, { shell: true, stdio: 'inherit', env: { ...process.env, ...env } }).status;

let code = run('node scripts/make-rules.mjs', { OWNER_EMAIL: 'owner@family.test' });
if (code === 0) {
  // FIREBASE_CMD lets the GitHub check use a fresh copy of the Firebase tools
  const firebase = process.env.FIREBASE_CMD || 'npx firebase';
  code = run(firebase + ' emulators:exec --only auth,firestore --project demo-family-e2e "npx playwright test"');
}
// back to the real rules (this file is never committed; deploy regenerates it too)
if (existsSync('.env.local')) run('node scripts/make-rules.mjs', { OWNER_EMAIL: '' });
process.exit(code ?? 1);
