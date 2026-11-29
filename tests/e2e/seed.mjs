// =====================================================================
// seed.mjs — fills the LOCAL test database (emulators) for the screen
// tests: three people (Admin, Co-Admin, Driver), a household saved in the
// OLD format (private figures on the shared record, as before Nov 2026, so
// the one-time move is tested too), and a few entries dated this month.
// Never touches the real project (the project id starts with "demo-").
// =====================================================================
export const PROJECT = 'demo-family-e2e';
export const AUTH = 'http://127.0.0.1:9099';
export const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
export const PASSWORD = 'test-pass-123';
export const PEOPLE = {
  owner: { email: 'owner@family.test', name: 'Test Owner', role: 'Admin', plate: '' },
  kam: { email: 'kam@family.test', name: 'Test Kam', role: 'Co-Admin', plate: '' },
  drv: { email: 'drv@family.test', name: 'Test Driver', role: 'Driver', plate: 'TEST-1A' }
};

// "Bearer owner" = the emulator's admin pass: rules are skipped for seeding.
const call = async (url, body, method = 'POST') => {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(method + ' ' + url + ' -> ' + res.status + ' ' + text.slice(0, 200));
  return text ? JSON.parse(text) : {};
};
const val = (v) => (v === null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { doubleValue: v }
  : typeof v === 'string' ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } });
export const put = (path, data) => call(`${FS}/${path}`, { fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, val(v)])) }, 'PATCH');
export const get = (path) => call(`${FS}/${path}`, undefined, 'GET');

export const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

export default async function seed() {
  // fresh start
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  const uid = {};
  for (const [key, p] of Object.entries(PEOPLE)) {
    const u = await call(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, { email: p.email, password: PASSWORD, returnSecureToken: true });
    uid[key] = u.localId;
    await call(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, { localId: u.localId, emailVerified: true });
  }
  const day = today(), month = day.slice(0, 7);
  const prev = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7); })();
  // the OLD format: private figures and a net-worth snapshot on the shared record
  await put('households/main', {
    ownerUid: uid.owner, fxRate: 4000, openingBalanceUSD: 1000, monthlyIncomeUSD: 3000,
    // 'Kids & Schooling' = the old category name, as saved before Nov 2026
    budgets: { 'Groceries & Dining': 300, 'Kids & Schooling': 50 }, openingByMember: { [uid.kam]: 200 },
    lockedMonths: { [prev]: { by: 'Test Owner', at: 1, netWorth: { assets: 5000, liabilities: 0, net: 5000 } } }
  });
  for (const [key, p] of Object.entries(PEOPLE)) {
    await put(`households/main/members/${uid[key]}`, { name: p.name, email: p.email, role: p.role, vehiclePlate: p.plate });
  }
  await put('households/main/vehicles/v1', { plate: 'TEST-1A', model: 'Test car', taxPaid: true, taxDue: '2027-06-01' });
  const tx = (id, o) => put(`households/main/transactions/${id}`, { currency: 'USD', fxRate: 4000, date: day, createdAt: Date.now(), ...o });
  await tx('t-salary', { type: 'income', amount: 3000, category: 'Salary', note: 'E2E salary', memberId: uid.owner, member: 'Test Owner', enteredById: uid.owner, enteredBy: 'Test Owner' });
  await tx('t-food', { type: 'expense', amount: 280, category: 'Groceries & Dining', note: 'E2E owner groceries', memberId: uid.owner, member: 'Test Owner', enteredById: uid.owner, enteredBy: 'Test Owner' });
  await tx('t-course', { type: 'expense', amount: 40, category: 'Kids & Schooling', note: 'E2E evening class', memberId: uid.owner, member: 'Test Owner', enteredById: uid.owner, enteredBy: 'Test Owner' });
  await tx('t-float', { type: 'transfer', amount: 50, category: 'Float / Advance', note: 'E2E float', memberId: uid.drv, member: 'Test Driver', enteredById: uid.owner, enteredBy: 'Test Owner' });
  return { uid, month };
}
