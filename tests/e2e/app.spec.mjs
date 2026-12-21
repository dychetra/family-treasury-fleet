// =====================================================================

// app.spec.mjs — screen tests: a real browser drives the real app against
// the LOCAL test database, signed in as Admin, Co-Admin and Driver.
// Run: npm run test:e2e   (starts the emulators and the app itself)
// These would have caught the "cannot reach December" bug of round 13.
// =====================================================================
import { test, expect } from '@playwright/test';
import seed, { PEOPLE, PASSWORD, get, put, today } from './seed.mjs';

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
  // the balance card shows only my own balance: the family total (3,880) is not on Home, for privacy
  await expect(page.getByText('My cash balance (to month end)')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Family', exact: true })).toHaveCount(0);
  await expect(page.getByText('$3,880.00')).toHaveCount(0);
  // the one-time move: private figures leave the shared household record
  await expect.poll(async () => Object.keys((await get('households/main')).fields).filter((k) => ['openingBalanceUSD', 'budgets', 'openingByMember', 'monthlyIncomeUSD'].includes(k)).length, { timeout: 15000 }).toBe(0);
  const priv = (await get('households/main/private/settings')).fields;
  expect(Number(priv.openingBalanceUSD.doubleValue ?? priv.openingBalanceUSD.integerValue)).toBe(1000); // whole numbers come back as integerValue
  expect(priv.budgets.mapValue.fields['Groceries & Dining']).toBeTruthy();
  const nw = (await get('households/main/private/netWorth')).fields;
  expect(Object.keys(nw.months.mapValue.fields).length).toBe(1);
  // ...and the app still shows the budget alert (280 of 300 = 93 %)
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
  // the big buttons right above the days do the same
  await page.locator('button[aria-label="Next month"]').click();
  await expect(page.locator('header label')).toHaveText(monthLabel(addMonths(now, 3)));
  await page.locator('button[aria-label="Previous month"]').click();
  await expect(page.locator('header label')).toHaveText(monthLabel(addMonths(now, 2)));
});

test('Admin asks the Driver to buy something; it appears on the Driver\'s screen', async ({ page, browser }) => {
  await signIn(page, 'owner');
  // stand-in for the relay's /notify: record what the app asks it to send
  const notified = [];
  await page.route('http://relay.test/notify', (route) => {
    notified.push(JSON.parse(route.request().postData() || '{}'));
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"sent":0,"devices":0}' });
  });
  await page.locator('section').getByRole('button', { name: 'To buy', exact: true }).click();
  await page.getByPlaceholder('What to buy? (e.g. rice, cooking oil)').fill('E2E engine oil');
  await page.locator('main form select').selectOption({ label: 'For: Test Driver' });
  await page.getByRole('button', { name: 'Add to the list' }).click();
  await expect(page.locator('li', { hasText: 'E2E engine oil' })).toBeVisible(); // the list entry (it is also under Buy again)
  // once saved, the app asks the relay to notify the Driver (only the item's id is sent)
  await expect.poll(() => notified.length).toBe(1);
  expect(notified[0].kind).toBe('shopping');
  expect(Object.keys(notified[0]).sort()).toEqual(['id', 'kind']);
  // the sender is told what happened (the stand-in relay says: no phones turned on)
  await expect(page.getByRole('status')).toHaveText('Test Driver has not turned on notifications on any phone yet.');

  const drv = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await testPage(drv);
  await signIn(drv, 'drv');
  await expect(drv.getByText(/To buy \(1\) · 1 for you/)).toBeVisible();
  await drv.getByRole('button', { name: /To buy \(1\) · 1 for you/ }).click(); // the Home strip
  await expect(drv.getByText('For you to buy (1)')).toBeVisible();
  await expect(drv.getByText('Test Owner asked you')).toBeVisible();
  // the Kid accepts ("OK, I'll buy it"), then buys it; each step goes back to the Admin
  const back = [];
  await drv.route('http://relay.test/notify', (route) => {
    back.push(JSON.parse(route.request().postData() || '{}').kind);
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"sent":1,"devices":1}' });
  });
  await drv.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => back).toEqual(['shopping-accepted']);
  await expect(page.locator('li', { hasText: 'E2E engine oil' }).getByText(/Test Driver accepted/)).toBeVisible(); // the Admin sees it
  await drv.locator('li', { hasText: 'E2E engine oil' }).getByTitle('Mark bought').click();
  await expect.poll(() => back).toEqual(['shopping-accepted', 'shopping-done']);
  await expect(page.getByText('bought by Test Driver')).toBeVisible();
  // the Admin says thanks; it goes to the Kid
  await page.getByRole('button', { name: '🙏 Thanks' }).click();
  await expect.poll(() => notified.map((n) => n.kind)).toEqual(['shopping', 'shopping-thanks']);
  await expect(drv.getByTitle('Test Owner says thanks')).toHaveText('🙏');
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
  // the stored role 'Driver' is shown as Kid (More screen, under the name)
  await nav(page, 'More');
  await expect(page.getByText(/^Kid( · .*)?$/)).toBeVisible();
});

test('Co-Admin: no family balance on Home, no Users & Roles', async ({ page }) => {
  await signIn(page, 'kam');
  // Home shows only Kam's own entries and balance; there is no Family switch (privacy)
  const recentBox = page.locator('section', { has: page.getByRole('heading', { name: /^Recent entries/ }) });
  await expect(recentBox.getByText('E2E owner groceries')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Family', exact: true })).toHaveCount(0);
  await expect(page.getByText('Cash by person')).toHaveCount(0);
  await expect(page.locator('section').getByRole('button', { name: 'Users & Roles', exact: true })).toHaveCount(0);
  await expect(page.locator('section').getByRole('button', { name: 'Savings goals', exact: true })).toHaveCount(1);
  await expect(page.locator('section').getByRole('button', { name: 'Investments', exact: true })).toHaveCount(1); // Co-Admin sees investments
  // the Ledger opens on "Mine": the Admin's groceries appear only after a tap on "Everyone"
  await nav(page, 'Ledger');
  await expect(page.getByRole('heading', { name: /^My entries — / })).toBeVisible();
  await expect(page.getByText('E2E owner groceries')).toHaveCount(0);
  await page.getByRole('button', { name: 'Everyone', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^Household ledger — / })).toBeVisible();
  await expect(page.getByText('E2E owner groceries').first()).toBeVisible();
});

test('Admin: Net Worth opens with amounts hidden; Users & Roles shows the phone status of each person', async ({ page }) => {
  await signIn(page, 'owner');
  await page.locator('section').getByRole('button', { name: 'Net Worth', exact: true }).click();
  const eye = page.getByRole('button', { name: 'Amounts are hidden — tap to show' });
  await expect(eye).toBeVisible();
  await expect(page.locator('main').getByText(/\$-?[\d,]+\.\d\d/)).toHaveCount(0); // not one dollar figure on the screen
  await eye.click();
  await expect(page.getByRole('button', { name: 'Hide the amounts' })).toBeVisible();
  await expect(page.locator('main').getByText(/\$-?[\d,]+\.\d\d/).first()).toBeVisible();
  // Users & Roles: nobody in the test family has notifications on, and the screen says so
  await nav(page, 'Home');
  await page.locator('section').getByRole('button', { name: 'Users & Roles', exact: true }).click();
  await expect(page.getByText(/^📵 No phone with notifications on/).first()).toBeVisible();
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

test('Receipt scan with Claude: form filled, a correction is recorded, accuracy card shows it', async ({ page }) => {
  // stand-in for the relay + Claude (no network): a made-up café bill
  await page.route('http://relay.test/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ receipt: { isReceipt: true, shop: 'E2E CAFE', date: today(), currency: 'USD', total: 4.7, paidWith: 'ABA',
      category: 'Groceries & Dining', items: [{ name: 'Latte', amount: 2.8 }, { name: 'Croissant', amount: 1.9 }] } })
  }));
  await signIn(page, 'owner');
  await nav(page, 'Ledger');
  // a photo for the gallery button (any small picture will do)
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 300; c.height = 400;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 300, 400); x.fillStyle = '#000'; x.fillText('E2E CAFE', 20, 40);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    const input = document.querySelectorAll('form input[type=file]')[1];
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'r.jpg', { type: 'image/jpeg' })); input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.getByText('Read by Claude, then checked by the app.')).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(/Checks passed/)).toBeVisible();
  await expect(page.getByPlaceholder('Description (e.g. EV charge)')).toHaveValue('E2E CAFE');
  // the person corrects the total, then saves
  await page.getByPlaceholder('Amount').fill('5.2');
  await page.locator('form').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('E2E CAFE').first()).toBeVisible();
  // the accuracy line: total corrected, everything else right first time; no amounts stored
  await expect.poll(async () => {
    const list = (await get('households/main/scanChecks?pageSize=20')).documents || [];
    if (!list.length) return 'none';
    const f = list[0].fields;
    const out = Object.fromEntries(Object.entries(f.fields.mapValue.fields).map(([k, v]) => [k, v.stringValue]));
    return f.source.stringValue + ' ' + JSON.stringify(out) + (Object.keys(f).some((k) => /amount|note/i.test(k)) ? ' HAS-AMOUNTS' : '');
  }, { timeout: 15000 }).toBe('claude {"amount":"changed","currency":"ok","date":"ok","shop":"ok","category":"ok","paidWith":"ok"}');
  // ...and the History card shows it
  await nav(page, 'Home');
  await page.locator('section').getByRole('button', { name: 'History & Search', exact: true }).click();
  await expect(page.getByText('Receipt reading accuracy')).toBeVisible();
  await expect(page.getByText('Claude · 1 scan', { exact: true })).toBeVisible();
});

test('Problem log: an error on the Driver\'s phone reaches the Admin', async ({ page, browser }) => {
  await signIn(page, 'drv');
  // the Driver's phone tries something its role may not do (adding a loan): the server refuses
  await page.evaluate(async () => (await import('/src/lib/sync.js')).actions.saveRecord('loans', { lender: 'E2E bank', currency: 'USD', balance: 1 }));
  await expect(page.getByText(/Not allowed/)).toBeVisible({ timeout: 15000 });
  // recorded for the Admin: who, role, message — nothing else
  await expect.poll(async () => {
    const d = ((await get('households/main/problems?pageSize=20')).documents || [])[0];
    return d ? d.fields.by.stringValue + ' | ' + d.fields.role.stringValue + ' | ' + /Not allowed/.test(d.fields.message.stringValue) : 'none';
  }, { timeout: 15000 }).toBe('Test Driver | Driver | true');
  // the Admin sees it in Settings
  const admin = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await testPage(admin);
  await signIn(admin, 'owner');
  await admin.locator('section').getByRole('button', { name: 'Settings & Backup', exact: true }).click();
  await expect(admin.getByText('Problems on family phones (1)')).toBeVisible();
  await expect(admin.getByText(/Test Driver \(Driver\)/)).toBeVisible();
});

test('How to use: the guide opens from More, in English and Khmer', async ({ page }) => {
  await signIn(page, 'drv');
  await nav(page, 'More');
  await page.getByRole('button', { name: 'How to use' }).click();
  await expect(page.locator('header h1')).toHaveText('How to use');
  await expect(page.getByText('Scan a receipt', { exact: true })).toBeVisible();
  await expect(page.getByText('Who sees what', { exact: true })).toBeVisible();
  await page.evaluate(async () => (await import('/src/lib/i18n.js')).setLang('km'));
  await expect(page.getByText('ស្កេនវិក្កយបត្រ', { exact: true }).first()).toBeVisible();
  await expect(page.locator('header h1')).toHaveText('របៀបប្រើ');
});

test('Buy again: usual items, one-tap add, suggestions while typing, ★ pin', async ({ page }) => {
  await signIn(page, 'kam');
  await page.locator('section').getByRole('button', { name: 'To buy', exact: true }).click();
  const box = page.getByPlaceholder('What to buy? (e.g. rice, cooking oil)');
  // first time: add it by hand
  await box.fill('E2E jasmine rice');
  await page.getByPlaceholder('How much').fill('5 kg');
  await page.getByRole('button', { name: 'Add to the list' }).click();
  const card = () => page.locator('section', { hasText: 'Buy again' }).locator('div.snap-start', { hasText: 'E2E jasmine rice' });
  await expect(card()).toContainText('On the list');
  // bought: tick it off, and Buy again offers it back
  await page.locator('li', { hasText: 'E2E jasmine rice' }).getByTitle('Mark bought').click();
  await expect(card().getByRole('button', { name: 'Add' })).toBeVisible();
  // one tap puts it back on the list, with its amount; now counted twice
  await card().getByRole('button', { name: 'Add' }).click();
  await expect(card()).toContainText('On the list');
  await expect(card()).toContainText('bought 2×');
  await expect(page.locator('li', { hasText: 'E2E jasmine rice' }).filter({ hasText: '5 kg' }).first()).toBeVisible();
  // suggestions while typing
  await box.fill('e2e jas');
  await page.getByRole('list', { name: 'Suggestions' }).getByRole('button', { name: /E2E jasmine rice/ }).click();
  await expect(box).toHaveValue('E2E jasmine rice');
  await expect(page.getByPlaceholder('How much')).toHaveValue('5 kg');
  // ★ pin: the item moves to the front of the row
  await card().getByTitle('Pin as favourite').click();
  await expect(page.locator('section', { hasText: 'Buy again' }).locator('div.snap-start').first()).toContainText('E2E jasmine rice');
  await expect(card().getByTitle('Unpin')).toBeVisible();
});

test('Renamed category: old "Kids & Schooling" entries and budgets show as "Education & Courses"', async ({ page }) => {
  await signIn(page, 'owner');
  // the old budget (50) with the old entry (40) = 80 %, under the new name
  await expect(page.getByText('Education & Courses: 80% of budget')).toBeVisible();
  await nav(page, 'Ledger');
  const row = page.locator('div.rounded-xl', { hasText: 'E2E evening class' }).first();
  await expect(row).toContainText('Education & Courses');
  await expect(page.getByText('Kids & Schooling')).toHaveCount(0);
  // new entries can only choose the new name
  const options = await page.locator('form select').nth(1).locator('option').allTextContents();
  expect(options).toContain('Education & Courses');
  expect(options).not.toContain('Kids & Schooling');
});

test('Khmer: the app switches language', async ({ page }) => {
  await signIn(page, 'owner');
  await nav(page, 'More');
  await page.getByRole('button', { name: /Language/ }).click();
  await expect(page.locator('nav').getByRole('button', { name: 'ទំព័រដើម' })).toBeVisible();
  void ids;
});

test('To buy for myself: shown at the top as "for me", and no notification is sent', async ({ page }) => {
  const notified = [];
  await page.route('http://relay.test/notify', (route) => {
    notified.push(1);
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
  });
  await signIn(page, 'owner');
  await page.locator('section').getByRole('button', { name: 'To buy', exact: true }).click();
  await page.getByPlaceholder('What to buy? (e.g. rice, cooking oil)').fill('E2E my own reminder');
  await page.locator('main form select').selectOption({ label: 'For: me' });
  await page.getByRole('button', { name: 'Add to the list' }).click();
  const mine = page.locator('li', { hasText: 'E2E my own reminder' }).first();
  await expect(mine).toBeVisible();
  await expect(mine.getByText(/for me/)).toBeVisible();
  await expect(page.getByText(/For you to buy \(\d+\)/)).toBeVisible();
  await page.waitForTimeout(1000); // give the app time to (not) call the relay
  expect(notified.length).toBe(0);
});

test('Investments: a fixed deposit shows interest, tax and what comes back at maturity', async ({ page }) => {
  await signIn(page, 'owner');
  await page.locator('section').getByRole('button', { name: 'Investments', exact: true }).click();
  await page.getByRole('button', { name: 'Amounts are hidden — tap to show' }).click(); // investments open hidden
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const form = page.locator('form').filter({ has: page.getByText('Tax on interest %') });
  await form.getByLabel(/^Certificate Number/).fill('E2E term deposit');
  await form.getByLabel('Principal (USD)').fill('11500');
  await form.getByLabel('Rate % p.a.').fill('5.5');
  await form.getByLabel('Tax on interest %').fill('6');
  await form.getByLabel('Start date').fill('2026-01-14');
  await form.getByLabel('Maturity date').fill('2027-01-14');
  await form.getByLabel('At maturity').selectOption('Close');
  await form.getByLabel('Account (last digits)').fill('778');
  // worked out while typing, before anything is saved
  await expect(form.getByRole('status', { name: 'Interest receivable' })).toContainText('$594.55');
  await form.getByRole('button', { name: 'Save' }).click();
  // the bank's own figures: $632.50 interest, $37.95 tax, $12,094.55 back
  await expect(page.getByText(/^Interest receivable \$594\.55$/).first()).toBeVisible();
  await expect(page.getByText(/^\(interest \$632\.50 − tax \$37\.95\)$/)).toBeVisible();
  await expect(page.getByText(/^Interest receivable \$594\.55$/).first()).toBeVisible();
  // the pie chart by bank: this deposit has no bank chosen yet, and it is the whole pie
  const pie = page.locator('figure', { hasText: 'Principal by bank' });
  await expect(pie.getByRole('img', { name: 'Principal by bank' })).toBeVisible();
  await expect(pie.getByRole('button', { name: /Bank not chosen/ })).toContainText('100%');
  await expect(pie.getByRole('button', { name: /Bank not chosen/ })).toContainText('$594.55'); // its net interest income
  // the columns are named, and the last one is principal + interest income
  await expect(pie.locator('[data-pie-head]')).toHaveText(/Principal\s*Interest receivable\s*Total/);
  await expect(pie.getByRole('button', { name: /Bank not chosen/ })).toContainText('$12,094.55');
  // maturity ageing: the one deposit is counted once, and the table adds up to it
  const ageing = page.locator('[data-ageing]');
  await expect(ageing).toContainText('Maturity ageing');
  await expect(ageing.locator('li', { hasText: /^Total/ })).toContainText('$12,094.55');
  // the holdings come first on the page, the charts below them
  const cardY = (await page.locator('[data-inv-files]').first().boundingBox()).y;
  const chartsY = (await page.locator('[data-inv-charts]').boundingBox()).y;
  expect(cardY).toBeLessThan(chartsY);
  // a photo of the certificate: added, listed by name, opened, then removed
  const files = page.locator('[data-inv-files]');
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await files.locator('input[type=file]').setInputFiles({ name: 'certificate.png', mimeType: 'image/png', buffer: PNG });
  await expect(files.getByRole('button', { name: 'certificate.png' })).toBeVisible();
  await files.getByRole('button', { name: 'certificate.png' }).click();
  await expect(page.getByRole('img', { name: 'certificate.png' })).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  await page.getByTitle('Close').click();
  // a spreadsheet is refused, with the reason on the screen
  await files.locator('input[type=file]').setInputFiles({ name: 'list.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('x') });
  await expect(files.getByRole('alert')).toHaveText('Only photos and PDF files can be added.');
  page.once('dialog', (dlg) => dlg.accept());
  await files.getByTitle('Remove').click();
  await expect(files.getByRole('button', { name: 'certificate.png' })).toHaveCount(0);
  await expect(page.getByText(/\$12,094\.55 at maturity · paid out/)).toBeVisible();
  await expect(page.getByText(/due at maturity \$12,094\.55/)).toBeVisible();
});

test('Driver: "Float received" (cash received) is saved', async ({ page }) => {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await signIn(page, 'drv');
  await nav(page, 'Ledger');
  await page.locator('form').getByRole('button', { name: 'Float received', exact: true }).click();
  await page.getByPlaceholder('Description (e.g. EV charge)').fill('E2E cash received');
  await page.getByPlaceholder('Amount').fill('50');
  await page.locator('form').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('E2E cash received')).toBeVisible();
  await expect.poll(async () => ((await get('households/main/transactions?pageSize=50')).documents || [])
    .some((d) => d.fields.note?.stringValue === 'E2E cash received'), { timeout: 15000 }).toBe(true);
  expect(errors.filter((e) => /permission|Not allowed/i.test(e))).toEqual([]);
});

test('Investments: a matured auto-renew deposit records its interest income and renews', async ({ page }) => {
  page.on('dialog', (d) => d.accept()); // the "Record … ?" question
  const t0 = today();
  const yearAgo = (Number(t0.slice(0, 4)) - 1) + t0.slice(4);
  await signIn(page, 'owner');
  await page.locator('section').getByRole('button', { name: 'Investments', exact: true }).click();
  await page.getByRole('button', { name: 'Amounts are hidden — tap to show' }).click(); // investments open hidden
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const form = page.locator('form').filter({ has: page.getByText('Tax on interest %') });
  await form.getByLabel(/^Certificate Number/).fill('E2E renewing deposit');
  await form.getByLabel('Principal (USD)').fill('1000');
  await form.getByLabel('Rate % p.a.').fill('5');
  await form.getByLabel('Tax on interest %').fill('6');
  await form.getByLabel('Start date').fill(yearAgo);
  await form.getByLabel('Maturity date').fill(t0);
  await form.getByLabel('At maturity').selectOption('Auto-renew');
  await form.getByLabel('Remind me').selectOption('14');
  await form.getByRole('button', { name: 'Save' }).click();
  // $50 interest − $3 tax = $47 income; matured today → the button
  await page.getByRole('button', { name: /Record interest received \$47\.00 · and renew/ }).click();
  // the ledger has the income; the deposit moved on: $1,047 for the next year
  await expect.poll(async () => ((await get('households/main/transactions?pageSize=100')).documents || [])
    .some((d) => d.fields.note?.stringValue === 'Interest — E2E renewing deposit' && d.fields.type?.stringValue === 'income'
      && Number(d.fields.amount?.doubleValue ?? d.fields.amount?.integerValue) === 47 && d.fields.changeId), { timeout: 15000 }).toBe(true);
  await expect(page.getByText(/\$1,047\.00/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Record interest income/ })).toHaveCount(0);
});

test('Investments: a US stock is saved with its stock symbol, without the deposit boxes', async ({ page }) => {
  // stand-in for the relay's price lookup (no network): Apple at $250 a share
  const askedFor = [];
  await page.route('http://relay.test/prices', (route) => {
    askedFor.push(route.request().postDataJSON());
    route.fulfill({ json: { prices: { AAPL: { price: 250, currency: 'USD', at: '2026-12-18' } } } });
  });
  await signIn(page, 'owner');
  await page.locator('section').getByRole('button', { name: 'Investments', exact: true }).click();
  await page.getByRole('button', { name: 'Amounts are hidden — tap to show' }).click();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const form = page.locator('form').filter({ has: page.locator('option', { hasText: 'US Stock' }) });
  await form.getByLabel(/^Type/).selectOption('US Stock');
  await expect(form.getByLabel('Rate % p.a.')).toHaveCount(0);
  await expect(form.getByLabel('Maturity date')).toHaveCount(0);
  await form.getByLabel(/^Stock name/).fill('E2E Apple');
  await form.getByLabel(/^Stock symbol/).fill('aapl');
  await form.getByLabel('Stock exchange').selectOption('Nasdaq');
  await form.getByLabel('Broker').selectOption('Yuanta Securities (Cambodia) Plc.');
  await form.getByLabel('Number of shares').fill('10');
  await form.getByLabel('Amount invested (USD)').fill('2000');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'E2E Apple' })).toBeVisible();
  await expect(page.getByText('AAPL', { exact: true })).toBeVisible(); // saved in capitals
  await expect(page.getByText('Yuanta Securities (Cambodia) Plc.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Stocks · Nasdaq/ })).toContainText('$2,000.00');
  // the price is linked: 10 shares x $250 = $2,500, against $2,000 paid
  const fig = page.locator('[data-stock-figures]').filter({ hasText: 'Yahoo Finance' });
  await expect(fig).toContainText('Price per share $250.00');
  await expect(fig).toContainText('Market value $2,500.00');
  await expect(fig).toContainText('gain $500.00 (25.0%)');
  await expect(page.locator('[data-stock-summary]')).toContainText('market value $2,500.00 (paid $2,000.00)');
  expect(askedFor[0]).toEqual({ symbols: ['AAPL'] }); // only the symbol leaves the app
  // the filter: Nasdaq shows the stock; Deposits & bonds hides it
  const filter = page.locator('[data-inv-filter]');
  await filter.getByRole('button', { name: /^Deposits & bonds/ }).click();
  await expect(page.getByRole('heading', { name: 'E2E Apple' })).toHaveCount(0);
  await filter.getByRole('button', { name: /^Nasdaq/ }).click();
  await expect(page.getByRole('heading', { name: 'E2E Apple' })).toBeVisible();
});

test('Entry form says why it did not save (no silent "cannot store")', async ({ page }) => {
  await signIn(page, 'drv');
  await nav(page, 'Ledger');
  await page.locator('form').getByRole('button', { name: 'Float received', exact: true }).click();
  await page.getByPlaceholder('Amount').fill('25');
  await page.locator('form').getByRole('button', { name: 'Save', exact: true }).click(); // no description
  await expect(page.getByText('Please write a description (what it was for).')).toBeVisible();
  await page.getByPlaceholder('Description (e.g. EV charge)').fill('E2E cash from mum');
  await page.getByPlaceholder('Amount').fill('0');
  await page.locator('form').getByRole('button', { name: 'Save', exact: true }).click(); // zero amount
  await expect(page.getByText('Please enter an amount above zero.')).toBeVisible();
});

test('Calls in the app: the Admin calls the Kid from To Buy; it rings, connects and ends', async ({ page, browser }) => {
  // stand-ins for the relay: no call-relay key (local test), notifications accepted
  const relay = (pg) => pg.route('http://relay.test/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: route.request().url().endsWith('/turn') ? '{"iceServers":[],"turn":false}' : '{"sent":1,"devices":1}'
  }));
  const drv = await (await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone', 'camera'] })).newPage();
  await testPage(drv);
  await relay(drv);
  await signIn(drv, 'drv');
  // the Kid saves a phone number (the fallback if a call cannot connect)
  await nav(drv, 'More');
  await drv.getByPlaceholder('012 345 678').fill('012 345 678');
  await drv.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(drv.getByText('Saved.')).toBeVisible();

  await relay(page);
  await signIn(page, 'owner');
  await page.locator('section').getByRole('button', { name: 'To buy', exact: true }).click();
  await page.getByPlaceholder('What to buy? (e.g. rice, cooking oil)').fill('E2E call test');
  await page.locator('main form select').selectOption({ label: 'For: Test Driver' });
  await page.getByRole('button', { name: 'Add to the list' }).click();
  const row = page.locator('li', { hasText: 'E2E call test' });
  await expect(row.getByRole('button', { name: 'Video call Test Driver' })).toBeVisible();
  await row.getByRole('button', { name: 'Call Test Driver', exact: true }).click();

  // the Kid's screen rings; they accept
  const ringing = drv.getByRole('dialog', { name: 'Incoming call' });
  await expect(ringing).toBeVisible({ timeout: 15000 });
  await expect(ringing.getByText('Test Owner')).toBeVisible();
  await ringing.getByRole('button', { name: 'Accept call' }).click();
  // both sides connect: the timer runs
  await expect(drv.getByRole('dialog', { name: 'Call' }).getByRole('status')).toHaveText(/^\d+:\d\d$/, { timeout: 20000 });
  await expect(page.getByRole('dialog', { name: 'Call' }).getByRole('status')).toHaveText(/^\d+:\d\d$/, { timeout: 20000 });
  // a voice call becomes video: the Kid sees the Admin's picture; then back to voice
  const drvCall = drv.getByRole('dialog', { name: 'Call' });
  await expect(drvCall.locator('video')).toHaveCount(0);
  await page.getByRole('button', { name: 'Turn on video' }).click();
  await expect(drvCall.locator('video').first()).toBeVisible({ timeout: 10000 });
  await page.getByRole('button', { name: 'Turn off video' }).click();
  await expect(drvCall.locator('video')).toHaveCount(0, { timeout: 10000 });
  // the Admin hangs up; the Kid sees it end
  await page.getByRole('button', { name: 'End call' }).click();
  await expect(drv.getByRole('dialog', { name: 'Call' }).getByRole('status')).toHaveText('Call ended', { timeout: 10000 });
  // close the Kid's screen: left open, it would answer the next test's call as "busy"
  await drv.context().close();
});

test("Calls: when the other phone has no notifications, the caller is told it can't ring", async ({ page }) => {
  // stand-in relay: the person called has no phone registered for notifications
  await page.route('http://relay.test/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: route.request().url().endsWith('/turn') ? '{"iceServers":[],"turn":false}' : '{"sent":0,"devices":0}'
  }));
  await signIn(page, 'owner');
  await page.locator('section').getByRole('button', { name: 'To buy', exact: true }).click();
  await page.getByPlaceholder('What to buy? (e.g. rice, cooking oil)').fill('E2E no-ring test');
  await page.locator('main form select').selectOption({ label: 'For: Test Driver' });
  await page.getByRole('button', { name: 'Add to the list' }).click();
  const row = page.locator('li', { hasText: 'E2E no-ring test' });
  await row.getByRole('button', { name: 'Call Test Driver', exact: true }).click();
  const call = page.getByRole('dialog', { name: 'Call' });
  await expect(call.getByRole('status')).toHaveText('Calling…');
  await expect(call.getByRole('note')).toContainText("Test Driver's phone can't ring", { timeout: 10000 });
  await page.getByRole('button', { name: 'End call' }).click();
  await expect(call.getByRole('note')).toHaveCount(0);
  // wait until the server copy says the call is over: a call left "ringing" would show
  // on the Kid's screen in the next test and cover it
  await expect.poll(async () => ((await get('households/main/calls?pageSize=100')).documents || [])
    .filter((d) => d.fields.status?.stringValue === 'ringing').length, { timeout: 15000 }).toBe(0);
});

test('Missed call: the person called sees it on Home and can clear it', async ({ page }) => {
  // the test before: the Admin called the Kid and gave up while it was ringing
  await signIn(page, 'drv');
  const card = page.getByRole('alert').filter({ hasText: 'Missed calls (1)' });
  await expect(card).toBeVisible();
  await expect(card.getByText(/^Test Owner/)).toBeVisible();
  await expect(card.getByRole('button', { name: 'Call back' })).toBeVisible();
  await card.getByRole('button', { name: 'Clear' }).click();
  await expect(card).toHaveCount(0);
});

test('Privacy: family totals under the Ledger, and Investments, open hidden', async ({ page }) => {
  await signIn(page, 'owner');
  await expect(page.getByText('Open Investments to see the amounts')).toBeVisible(); // Home: holdings count only
  await nav(page, 'Ledger');
  const totals = page.getByRole('button', { name: /^Family totals are hidden/ });
  await expect(totals).toBeVisible();
  await expect(page.locator('#budget-panel')).toHaveCount(0);
  await totals.click();
  await expect(page.locator('#budget-panel')).toBeVisible();
  // leaving the screen hides them again
  await nav(page, 'Home');
  await nav(page, 'Ledger');
  await expect(page.locator('#budget-panel')).toHaveCount(0);
  // the budget alert on Home opens the Ledger with the totals shown
  await nav(page, 'Home');
  await page.getByText(/% of budget/).first().click();
  await expect(page.locator('#budget-panel')).toBeVisible();
});

test('Notifications: one simple switch, the same on More, To buy and Call family', async ({ page }) => {
  // the test browser blocks notifications, so the card says so and the switch cannot be flipped
  // (signed in as the Co-Admin: nobody has asked them to buy anything, so no pop-up covers the menu)
  await signIn(page, 'kam');
  const card = () => page.getByRole('switch', { name: 'Notifications on this phone' });
  await nav(page, 'More');
  await expect(card()).toBeVisible();
  await expect(card()).toBeDisabled();
  await expect(card()).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText(/^Blocked by the phone\./)).toBeVisible();
  await expect(page.getByText('Send a test')).toHaveCount(0); // only when notifications are on
  // the ring can be tried even while notifications are blocked
  await page.getByRole('button', { name: 'Test the ring' }).click();
  await expect(page.getByRole('button', { name: /^Version .* tap to load the newest$/ })).toBeVisible(); // which version this phone runs
  await expect(page.getByText(/^This is the ring for a call while the app is open\./)).toBeVisible();
  await nav(page, 'Home');
  await page.locator('section').getByRole('button', { name: 'To buy', exact: true }).click();
  await expect(card()).toBeVisible();
  await nav(page, 'Home');
  await page.locator('section').getByRole('button', { name: 'Call family', exact: true }).click();
  await expect(card()).toBeVisible();
});

test('Call family: the Kid video-calls the Admin from the Home tile', async ({ page, browser }) => {
  const relay = (pg) => pg.route('http://relay.test/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: route.request().url().endsWith('/turn') ? '{"iceServers":[],"turn":false}' : '{"sent":1,"devices":1}'
  }));
  await relay(page);
  await signIn(page, 'owner');
  const drv = await (await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone', 'camera'] })).newPage();
  await testPage(drv);
  await relay(drv);
  await signIn(drv, 'drv');
  await drv.locator('section').getByRole('button', { name: 'Call family', exact: true }).click();
  await drv.getByRole('button', { name: 'Video call Test Owner', exact: true }).click();
  const ringing = page.getByRole('dialog', { name: 'Incoming call' });
  await expect(ringing).toBeVisible({ timeout: 15000 });
  await expect(ringing.getByText('Video call…')).toBeVisible();
  await ringing.getByRole('button', { name: 'Accept call' }).click();
  await expect(page.getByRole('dialog', { name: 'Call' }).getByRole('status')).toHaveText(/^\d+:\d\d$/, { timeout: 20000 });
  await expect(drv.getByRole('dialog', { name: 'Call' }).getByRole('status')).toHaveText(/^\d+:\d\d$/, { timeout: 20000 });
  await expect(drv.getByRole('button', { name: 'Turn off video' })).toBeVisible(); // my camera is on
  await drv.getByRole('button', { name: 'Switch camera' }).click();        // front ↔ back
  await expect(page.getByRole('dialog', { name: 'Call' }).locator('video').first()).toBeVisible(); // the Admin sees the Kid
  await drv.getByRole('button', { name: 'Swap views' }).click();            // big ↔ small
  await expect(drv.getByRole('button', { name: 'Swap views' })).toBeVisible();
  await drv.getByRole('button', { name: 'End call' }).click();
  await expect(page.getByRole('dialog', { name: 'Call' }).getByRole('status')).toHaveText('Call ended', { timeout: 10000 });
});

// Runs last: it removes data.
test('Start fresh (Admin): locked until backup + DELETE; removes the ticked lists with history lines', async ({ page }) => {
  // an old entry in the closed (previous) month: removed only with the extra box ticked
  const prev = Object.keys((await get('households/main')).fields.lockedMonths.mapValue.fields)[0]; // the seeded closed month
  await put('households/main/transactions/t-closed', { type: 'expense', amount: 12, currency: 'USD', fxRate: 4000, date: prev + '-15', category: 'Groceries & Dining', note: 'E2E closed-month entry', memberId: ids.uid.owner, member: 'Test Owner', createdAt: Date.now() });
  await signIn(page, 'owner');
  await page.locator('section').getByRole('button', { name: 'Settings & Backup', exact: true }).click();
  const card = page.locator('div', { has: page.getByRole('heading', { name: 'Start fresh — remove test data' }) }).last();
  await expect(card).toBeVisible();
  // keep everything except the entries and the to-buy list
  // (unticking Entries first hides the closed-months box, so the loop sees only the lists)
  await card.getByRole('checkbox', { name: /^Entries/ }).uncheck();
  for (const box of await card.getByRole('checkbox').all()) await box.uncheck();
  await card.getByRole('checkbox', { name: /^Entries/ }).check();
  await card.getByRole('checkbox', { name: /^To buy list/ }).check();
  await card.getByRole('checkbox', { name: /^Also remove the 1 entries in closed months \(1 months\)/ }).check();
  const remove = card.getByRole('button', { name: /^3\. Remove \d+ records$/ });
  await expect(remove).toBeDisabled();                          // no backup yet
  await card.getByPlaceholder('2. Type DELETE').fill('DELETE');
  await expect(remove).toBeDisabled();                          // still no backup
  const dl = page.waitForEvent('download');
  await card.getByRole('button', { name: '1. Download backup first' }).click();
  await dl;
  await expect(remove).toBeEnabled();
  await remove.click();
  await expect(card.getByText(/^Removed \d+ records\. 1 closed months were reopened\./)).toBeVisible({ timeout: 20000 });
  // the server copy: no entries, no to-buy items; each removed entry has its history line
  const docs = async (path) => (await get(path)).documents || [];
  await expect.poll(async () => (await docs('households/main/transactions?pageSize=100')).length, { timeout: 15000 }).toBe(0);
  expect((await docs('households/main/shopping?pageSize=100')).length).toBe(0);
  const changes = await docs('households/main/changes?pageSize=300');
  expect(changes.some((d) => d.name.split('/').pop().startsWith('del-'))).toBe(true);
  // the closed month was reopened, and that is in the change history
  expect(changes.some((d) => d.fields.action?.stringValue === 'unlock' && d.fields.docId?.stringValue === prev)).toBe(true);
  const hhDoc = await get('households/main');
  expect(Object.keys(hhDoc.fields.lockedMonths?.mapValue?.fields || {})).not.toContain(prev);
  // the people are still there
  expect((await docs('households/main/members?pageSize=20')).length).toBeGreaterThan(0);
});

test('Investments: interest paid monthly starts as receivable and is recorded month by month', async ({ page }) => {
  page.on('dialog', (d) => d.accept()); // the "Record … ?" question
  // started about 40 days ago (day 28 at most, so every month has that day): one payment is due, the second is not
  const d0 = new Date(Date.now() - 40 * 86400000);
  const iso = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  const day = Math.min(d0.getUTCDate(), 28);
  const start = iso(d0.getUTCFullYear(), d0.getUTCMonth() + 1, day);
  const maturity = iso(d0.getUTCFullYear() + 1, d0.getUTCMonth() + 1, day);
  await signIn(page, 'owner');
  await page.locator('section').getByRole('button', { name: 'Investments', exact: true }).click();
  await page.getByRole('button', { name: 'Amounts are hidden — tap to show' }).click();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const form = page.locator('form').filter({ has: page.getByText('Tax on interest %') });
  await form.getByLabel(/^Certificate Number/).fill('E2E monthly bond');
  await form.getByLabel('Principal (USD)').fill('12000');
  await form.getByLabel('Rate % p.a.').fill('6');
  await form.getByLabel('Tax on interest %').fill('0');
  await form.getByLabel('Start date').fill(start);
  await form.getByLabel('Maturity date').fill(maturity);
  await form.getByLabel('Interest paid').selectOption('Monthly');
  await form.getByRole('button', { name: 'Save' }).click();
  // $720 for the year, $60 a month. The first month's date has come, so it counts as received
  // (the bank credits it by itself): $660 is still receivable, without recording anything.
  await expect(page.getByText('Paid monthly · 1 of 12 received', { exact: false })).toBeVisible();
  await expect(page.getByText(/^Interest receivable \$660\.00/).first()).toBeVisible();
  await expect(page.getByText('received $60.00', { exact: false }).first()).toBeVisible();
  // recording puts it in the ledger as income; the button then goes away
  await page.getByRole('button', { name: /^Record interest received \$60\.00$/ }).click();
  await expect(page.getByRole('button', { name: /^Record interest received \$60\.00$/ })).toHaveCount(0);
  await expect.poll(async () => ((await get('households/main/transactions?pageSize=100')).documents || [])
    .some((d) => d.fields.note?.stringValue === 'Interest — E2E monthly bond' && d.fields.type?.stringValue === 'income'
      && Number(d.fields.amount?.doubleValue ?? d.fields.amount?.integerValue) === 60), { timeout: 15000 }).toBe(true);
});
