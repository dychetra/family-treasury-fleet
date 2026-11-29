// =====================================================================
// app.spec.mjs — screen tests: a real browser drives the real app against
// the LOCAL test database, signed in as Admin, Co-Admin and Driver.
// Run: npm run test:e2e   (starts the emulators and the app itself)
// These would have caught the "cannot reach December" bug of round 13.
// =====================================================================
import { test, expect } from '@playwright/test';
import seed, { PEOPLE, PASSWORD, get, today } from './seed.mjs';

let ids;
test.beforeAll(async () => { ids = await seed(); });

// Every test page: English (the app starts in Khmer), and today's reminder
// pop-up marked as seen (it opens a moment after sign-in and would cover
// the screen); one sign-in helper.
const testPage = async (page) => page.addInitScript(() => {
  if (!localStorage.getItem('family_1354_lang')) localStorage.setItem('family_1354_lang', 'en');
  const d = new Date();
  sessionStorage.setItem('family_1354_alert_' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), '1');
});
test.beforeEach(async ({ page }) => { await testPage(page); });
async function signIn(page, who) {
  await page.goto('/');
  await page.getByPlaceholder('Email').fill(PEOPLE[who].email);
  await page.getByPlaceholder('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in with email' }).click();
  await expect(page.getByText('Hello, ' + PEOPLE[who].name)).toBeVisible({ timeout: 20000 });
  const ok = page.getByRole('button', { name: 'OK', exact: true });
  if (await ok.isVisible().catch(() => false)) await ok.click();
}
const nav = (page, name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
const monthLabel = (ym) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleString('en-GB', { month: 'short', year: 'numeric' });
const addMonths = (ym, n) => { const d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };

test.describe.configure({ mode: 'serial' });

test('Admin: home, moving private figures, adding an expense with its change record', async ({ page }) => {
  await signIn(page, 'owner');
  // the balance card: family = opening 1,000 + Kam's opening 200 + income 3,000 − spending 280 = 3,920
  await expect(page.getByText('My cash balance (to month end)')).toBeVisible();
  await page.getByRole('button', { name: 'Family', exact: true }).click();
  await expect(page.getByText('$3,920.00').first()).toBeVisible();
  // the one-time move: private figures leave the shared household record
  await expect.poll(async () => Object.keys((await get('households/main')).fields).filter((k) => ['openingBalanceUSD', 'budgets', 'openingByMember', 'monthlyIncomeUSD'].includes(k)).length, { timeout: 15000 }).toBe(0);
  const priv = (await get('households/main/private/settings')).fields;
  expect(Number(priv.openingBalanceUSD.doubleValue ?? priv.openingBalanceUSD.integerValue)).toBe(1000); // whole numbers come back as integerValue
  expect(priv.budgets.mapValue.fields['Groceries & Dining']).toBeTruthy();
  const nw = (await get('households/main/private/netWorth')).fields;
  expect(Object.keys(nw.months.mapValue.fields).length).toBe(1);
  // ...and the app still shows the same family balance and the budget alert (280 of 300 = 93 %)
  await expect(page.getByText('$3,920.00').first()).toBeVisible();
  await expect(page.getByText('Groceries & Dining: 93% of budget')).toBeVisible();

  // add an expense with the big + button
  await page.getByTitle('Log entry').click();
  await page.getByPlaceholder('Description (e.g. EV charge)').fill('E2E coffee');
  await page.getByPlaceholder('Amount').fill('3.5');
  await page.locator('form').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('E2E coffee')).toBeVisible();
  // the database holds the entry WITH its change record (the rules demand it)
  await expect.poll(async () => {
    const list = await get('households/main/transactions?pageSize=50');
    const e = (list.documents || []).find((d) => d.fields.note?.stringValue === 'E2E coffee');
    if (!e?.fields.changeId) return 'missing';
    const c = await get('households/main/changes/' + e.fields.changeId.stringValue);
    return c.fields.action.stringValue + ' by ' + c.fields.by.stringValue;
  }, { timeout: 15000 }).toBe('add by Test Owner');
});

test('Admin: month switcher reaches next month and next year (the round-13 bug)', async ({ page }) => {
  await signIn(page, 'owner');
  await nav(page, 'Calendar');
  const now = today().slice(0, 7);
  await expect(page.locator('header label')).toHaveText(monthLabel(now));
  for (let i = 1; i <= 2; i++) {
    await page.getByTitle('Next month').click();
    await expect(page.locator('header label')).toHaveText(monthLabel(addMonths(now, i)));
  }
});

test('Admin asks the Driver to buy something; it appears on the Driver\'s screen', async ({ page, browser }) => {
  await signIn(page, 'owner');
  await page.locator('section').getByRole('button', { name: 'To buy', exact: true }).click();
  await page.getByPlaceholder('What to buy? (e.g. rice, baby milk)').fill('E2E engine oil');
  await page.locator('main form select').selectOption({ label: 'For: Test Driver' });
  await page.getByRole('button', { name: 'Add to the list' }).click();
  await expect(page.getByText('E2E engine oil')).toBeVisible();

  const drv = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await testPage(drv);
  await signIn(drv, 'drv');
  await expect(drv.getByText(/To buy \(1\) · 1 for you/)).toBeVisible();
  await drv.getByRole('button', { name: /To buy \(1\) · 1 for you/ }).click(); // the Home strip
  await expect(drv.getByText('For you to buy (1)')).toBeVisible();
  await expect(drv.getByText('Test Owner asked you')).toBeVisible();
});

test('Driver: only their own things — no income, no family figures, no admin screens', async ({ page }) => {
  await signIn(page, 'drv');
  await expect(page.getByText('Float left (to month end)')).toBeVisible();
  const card = page.locator('section').first();
  await expect(card.getByRole('button', { name: 'Income', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Family', exact: true })).toHaveCount(0);
  for (const hidden of ['Net Worth', 'Users & Roles', 'Settings & Backup', 'Savings goals', 'Investments']) {
    await expect(page.locator('section').getByRole('button', { name: hidden, exact: true })).toHaveCount(0);
  }
  // the driver's ledger shows their float, never the Admin's groceries
  await nav(page, 'Ledger');
  await expect(page.getByText('E2E float')).toBeVisible();
  await expect(page.getByText('E2E owner groceries')).toHaveCount(0);
  // a driver can log their own expense (with its change record — else the server refuses)
  await page.getByPlaceholder('Description (e.g. EV charge)').fill('E2E driver fuel');
  await page.getByPlaceholder('Amount').fill('20');
  await page.locator('form').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('E2E driver fuel')).toBeVisible();
  await expect.poll(async () => ((await get('households/main/transactions?pageSize=50')).documents || [])
    .some((d) => d.fields.note?.stringValue === 'E2E driver fuel' && d.fields.changeId), { timeout: 15000 }).toBe(true);
});

test('Co-Admin: family view, no Users & Roles', async ({ page }) => {
  await signIn(page, 'kam');
  await page.getByRole('button', { name: 'Family', exact: true }).click();
  await expect(page.getByText('Cash by person')).toBeVisible();
  await expect(page.locator('section').getByRole('button', { name: 'Users & Roles', exact: true })).toHaveCount(0);
  await expect(page.locator('section').getByRole('button', { name: 'Savings goals', exact: true })).toHaveCount(1);
});

test('Fingerprint lock: locks, wrong finger stays locked, right finger opens', async ({ page }) => {
  // stand-in for the phone's sensor (the test browser has none)
  await page.addInitScript(() => {
    window.__fpOk = true;
    window.PublicKeyCredential = window.PublicKeyCredential || function () {};
    window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = async () => true;
    navigator.credentials.create = async () => ({ rawId: new Uint8Array([9, 9, 9]).buffer });
    navigator.credentials.get = async () => { const a = new Uint8Array(37); a[32] = window.__fpOk ? 0x05 : 0x01; return { response: { authenticatorData: a.buffer } }; };
  });
  await signIn(page, 'owner');
  await nav(page, 'More');
  await page.getByRole('button', { name: /Fingerprint \/ Face ID unlock/ }).click();
  await expect(page.getByRole('button', { name: /Fingerprint \/ Face ID unlock\s*On/ })).toBeVisible();
  await page.evaluate(async () => (await import('/src/lib/fingerprint.js')).lockNow());
  await expect(page.getByText('Locked', { exact: true })).toBeVisible();
  await page.evaluate(() => { window.__fpOk = false; });
  await page.getByRole('button', { name: 'Unlock with fingerprint / Face ID' }).click();
  await expect(page.getByText('Not recognised — try again, or use your password.')).toBeVisible();
  await page.evaluate(() => { window.__fpOk = true; });
  await page.getByRole('button', { name: 'Unlock with fingerprint / Face ID' }).click();
  await expect(page.getByText('Locked', { exact: true })).toHaveCount(0);
  await expect(page.locator('header h1')).toHaveText('More');
});

test('Khmer: the app switches language', async ({ page }) => {
  await signIn(page, 'owner');
  await nav(page, 'More');
  await page.getByRole('button', { name: /Language/ }).click();
  await expect(page.locator('nav').getByRole('button', { name: 'ទំព័រដើម' })).toBeVisible();
  void ids;
});
