// =====================================================================
// digest.js — the family's morning message (Telegram), built from the
// household's data. Pure: data in, text out (so it can be tested).
//
// What it lists:
//   🛒 the to-buy list
//   📅 today's plans, and birthdays today / tomorrow
//   ⏰ coming up: recurring payments in the next 7 days not yet posted,
//      road tax / inspection / insurance due within 14 days, ID documents
//      expiring within 30 days
//   💰 budgets at 80 % or more this month
// Amounts are left out unless `amounts` is on (the group chat may be
// read on a shared phone). Khmer ('km') or English ('en').
// =====================================================================

const WORDS = {
  en: {
    hello: 'Good morning! Family update for {date}', buy: '🛒 To buy ({n})', plans: '📅 Today', bday: '🎂 {name} — birthday {when}',
    today: 'today', tomorrow: 'tomorrow', soon: '⏰ Coming up', recurring: '{note} — day {day}', tax: 'Road tax {plate} — {date}',
    insp: 'Inspection {plate} — {date}', ins: 'Insurance {name} renews {date}', id: '{type} of {name} expires {date}',
    budgets: '💰 Budgets', over: '{cat}: over budget', near: '{cat}: {pct}% used', overAmt: '{cat}: over by {amount}',
    nearAmt: '{cat}: {pct}% ({amount} of {budget})', clear: 'Nothing due today. Have a good day!', open: 'Open the app for details.'
  },
  km: {
    hello: 'អរុណសួស្តី! ព័ត៌មានគ្រួសារ {date}', buy: '🛒 ត្រូវទិញ ({n})', plans: '📅 ថ្ងៃនេះ', bday: '🎂 {name} — ខួបកំណើត {when}',
    today: 'ថ្ងៃនេះ', tomorrow: 'ថ្ងៃស្អែក', soon: '⏰ ខាងមុខ', recurring: '{note} — ថ្ងៃទី {day}', tax: 'ពន្ធផ្លូវ {plate} — {date}',
    insp: 'ត្រួតពិនិត្យ {plate} — {date}', ins: 'ធានារ៉ាប់រង {name} បន្ត {date}', id: '{type} របស់ {name} ផុតកំណត់ {date}',
    budgets: '💰 ថវិកា', over: '{cat}: លើសថវិកា', near: '{cat}: ប្រើ {pct}%', overAmt: '{cat}: លើស {amount}',
    nearAmt: '{cat}: {pct}% ({amount} នៃ {budget})', clear: 'ថ្ងៃនេះគ្មានអ្វីត្រូវធ្វើទេ។ សូមរីករាយ!', open: 'បើកកម្មវិធីសម្រាប់ព័ត៌មានលម្អិត។'
  }
};
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => (v[k] ?? ''));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dmy = (iso) => (iso && iso.length >= 10 ? iso.slice(8, 10) + '-' + MON[Number(iso.slice(5, 7)) - 1] + '-' + iso.slice(0, 4) : iso || '');
const days = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
const addDays = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
const usd = (x, fx) => (x.currency === 'KHR' ? (Number(x.amount) || 0) / (Number(x.fxRate) || fx || 4000) : Number(x.amount) || 0);
const money = (n) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// managers: false (default) = only what every family member can already see
// in the app (to-buy list, plans, birthdays, road tax / inspection); true adds
// recurring payments, insurance, ID documents and budgets — for an
// Admin / Co-Admin-only Telegram group (security review, Nov 2026).
const RENAMED_CATS = { 'Kids & Schooling': 'Education & Courses' }; // as in the app (src/lib/sync.js)
const cat = (c) => RENAMED_CATS[c] || c;

export function buildDigest(d, today, { amounts = false, lang = 'km', managers = false } = {}) {
  const w = WORDS[lang] || WORDS.en;
  const month = today.slice(0, 7);
  const out = [fill(w.hello, { date: dmy(today) })];

  // 🛒 to buy
  const buy = (d.shopping || []).filter((x) => !x.done);
  if (buy.length) out.push('', fill(w.buy, { n: buy.length }), ...buy.slice(0, 15).map((x) => '• ' + x.item + (x.qty ? ' (' + x.qty + ')' : '') + (x.forName ? ' → ' + x.forName : '')));

  // 📅 today: plans not done, birthdays today / tomorrow
  const plans = (d.plans || []).filter((p) => p.date === today && !p.done).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  const tomorrow = addDays(today, 1);
  const bdays = (d.birthdays || []).flatMap((b) => {
    const md = (b.birthDate || '').slice(5);
    return md === today.slice(5) ? [fill(w.bday, { name: b.name, when: w.today })] : md === tomorrow.slice(5) ? [fill(w.bday, { name: b.name, when: w.tomorrow })] : [];
  });
  if (plans.length || bdays.length) out.push('', w.plans, ...plans.map((p) => '• ' + (p.time ? p.time + ' ' : '') + p.title + (p.forName ? ' (' + p.forName + ')' : '')), ...bdays.map((b) => '• ' + b));

  // ⏰ coming up
  const soon = [];
  const lastDay = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const todayDay = Number(today.slice(8, 10));
  for (const r of managers ? d.recurring || [] : []) {
    if (r.active === 'no') continue;
    const day = Math.min(Math.max(Math.round(Number(r.day)) || 1, 1), lastDay);
    const posted = (d.transactions || []).some((x) => x.recurringId === r.id && (x.date || '').slice(0, 7) === month);
    if (!posted && day >= todayDay && day - todayDay <= 7) soon.push(fill(w.recurring, { note: r.note, day }) + (amounts ? ' · ' + (r.currency === 'KHR' ? Number(r.amount).toLocaleString('en-US') + ' ៛' : money(Number(r.amount) || 0)) : ''));
  }
  const within = (iso, n) => iso && days(today, iso) >= 0 && days(today, iso) <= n;
  for (const v of d.vehicles || []) {
    if (!v.taxPaid && within(v.taxDue, 14)) soon.push(fill(w.tax, { plate: v.plate, date: dmy(v.taxDue) }));
    if (within(v.inspectionDue, 14)) soon.push(fill(w.insp, { plate: v.plate, date: dmy(v.inspectionDue) }));
  }
  for (const p of managers ? d.insurances || [] : []) if (p.status !== 'Lapsed' && p.status !== 'Cancelled' && within(p.renewal, 14)) soon.push(fill(w.ins, { name: p.asset, date: dmy(p.renewal) }));
  for (const x of managers ? d.idDocs || [] : []) if (within(x.expiryDate, 30)) soon.push(fill(w.id, { type: x.docType, name: x.personName, date: dmy(x.expiryDate) }));
  if (soon.length) out.push('', w.soon, ...soon.map((s) => '• ' + s));

  // 💰 budgets at 80 % or more (same figures as the app: every member's spending, USD)
  const fx = Number(d.household?.fxRate) || 4000;
  const actual = {};
  for (const x of d.transactions || []) if (x.type === 'expense' && (x.date || '').slice(0, 7) === month) actual[cat(x.category)] = (actual[cat(x.category)] || 0) + usd(x, fx);
  const flags = Object.entries(managers ? d.household?.budgets || {} : {})
    .map(([c, b]) => ({ cat: cat(c), budget: Number(b) || 0, spent: actual[cat(c)] || 0 }))
    .filter((r) => r.budget > 0 && r.spent >= 0.8 * r.budget)
    .sort((a, b) => b.spent / b.budget - a.spent / a.budget);
  if (flags.length) {
    out.push('', w.budgets, ...flags.map((r) => '• ' + (r.spent > r.budget
      ? (amounts ? fill(w.overAmt, { cat: r.cat, amount: money(r.spent - r.budget) }) : fill(w.over, { cat: r.cat }))
      : (amounts ? fill(w.nearAmt, { cat: r.cat, pct: Math.floor((100 * r.spent) / r.budget), amount: money(r.spent), budget: money(r.budget) }) : fill(w.near, { cat: r.cat, pct: Math.floor((100 * r.spent) / r.budget) })))));
  }

  if (out.length === 1) out.push('', w.clear);
  else out.push('', w.open);
  return out.join('\n');
}
