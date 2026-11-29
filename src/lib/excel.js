// =====================================================================
// excel.js — the monthly summary workbook (.xlsx), built in the browser.
// Nothing is sent anywhere: the file is made on the phone / PC and saved.
//
// Sheet "Entries": every entry up to the end of the chosen month, one row
//   each, with its own exchange rate and a USD formula.
// Sheet "Summary": income, spending, closing balance, budget vs actual by
//   category and totals by person — all LIVE formulas (SUMIFS) over the
//   Entries sheet, so a corrected entry flows through.
// Figures are USD; a KHR entry is converted at the rate saved with it,
// exactly as the app does. Transfers (floats to a family member) are not
// income or spending, again as in the app.
// The Excel library is large, so it is only downloaded when first used.
// =====================================================================
import { t } from './i18n.js';
import { fmtMonth } from './data.js';

const NUM = '#,##0.00;(#,##0.00);"-"';

export async function downloadMonthWorkbook({ month, transactions, users, budgets, openingBalanceUSD, expenseCats, accounts = [] }) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();

  // The same words are used in the Entries sheet and inside the formulas,
  // so the SUMIFS match in either language.
  const typeName = { income: t('Income'), expense: t('Expense'), transfer: t('Transfer') };
  // A move between two of our own accounts is neither a transfer to family nor income / spending.
  const typeOf = (x) => (x.floatReturn ? t('Float returned') : x.type === 'transfer' && x.toAccountId ? t('Account transfer') : typeName[x.type] || x.type);
  const accName = Object.fromEntries(accounts.map((a) => [a.id, a.name]));
  const accountOf = (x) => (x.accountId ? accName[x.accountId] || '?' : x.paidWith || '') + (x.toAccountId ? ' → ' + (accName[x.toAccountId] || '?') : '');
  const q = (s) => '"' + String(s).replace(/"/g, '""') + '"'; // text inside a formula

  // ---------- Entries ----------
  const rows = transactions
    .filter((x) => (x.date || '').slice(0, 7) <= month)
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.createdAt || 0) - (b.createdAt || 0));
  const s = wb.addWorksheet(t('Summary')); // first tab, so the file opens on the summary
  const es = wb.addWorksheet(t('Entries'), { views: [{ state: 'frozen', ySplit: 1 }] });
  es.columns = [
    { header: t('Date'), width: 13, style: { numFmt: 'dd-mmm-yyyy' } },
    { header: t('Type'), width: 12 },
    { header: t('Category'), width: 22 },
    { header: t('Description'), width: 30 },
    { header: t('Person'), width: 16 },
    { header: t('Entered by'), width: 16 },
    { header: t('Currency'), width: 9 },
    { header: t('Amount'), width: 14, style: { numFmt: NUM } },
    { header: t('Rate (KHR per USD)'), width: 12, style: { numFmt: '#,##0' } },
    { header: 'USD', width: 14, style: { numFmt: NUM } },
    { header: t('Month'), width: 9 },
    { header: t('Paid with / account'), width: 20 }
  ];
  es.getRow(1).font = { bold: true };
  rows.forEach((x, i) => {
    const r = i + 2;
    const [y, m, d] = (x.date || '').split('-').map(Number);
    es.addRow([
      y ? new Date(Date.UTC(y, m - 1, d)) : x.date,
      typeOf(x), t(x.category || ''), x.note || '', x.member || '', x.enteredBy || '',
      x.currency, Number(x.amount) || 0, Number(x.fxRate) || null,
      { formula: `IF(G${r}="KHR",H${r}/I${r},H${r})` },
      (x.date || '').slice(0, 7),
      accountOf(x)
    ]);
  });
  const last = Math.max(rows.length + 1, 2); // ranges need at least one row
  const sheetRef = "'" + t('Entries').replace(/'/g, "''") + "'"; // sheet name in quotes (it may have spaces)
  const col = (c) => `${sheetRef}!$${c}$2:$${c}$${last}`;
  const USD = col('J'), TYPE = col('B'), CAT = col('C'), WHO = col('E'), MON = col('K');
  const sumIf = (...pairs) => `SUMIFS(${USD},${pairs.join(',')})`;
  const inMonth = `${MON},${q(month)}`;

  // ---------- Summary ----------
  s.columns = [{ width: 34 }, { width: 16 }, { width: 16 }, { width: 18 }, { width: 10 }];
  s.addRow([t('Family Treasury — monthly summary')]).font = { bold: true, size: 14 };
  s.addRow([t('Month'), fmtMonth(month)]);
  s.addRow([t("Figures in USD. KHR entries use the exchange rate saved with each entry. Transfers to family members are not income or spending.")]).font = { italic: true, color: { argb: 'FF666666' } };
  s.addRow([]);
  const head = (cells) => { const r = s.addRow(cells); r.font = { bold: true }; r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F5E9' } }; return r; };
  const money = (r) => r.eachCell((c, i) => { if (i > 1) c.numFmt = NUM; });

  head([t('Item'), 'USD']);
  const r0 = s.rowCount + 1;
  money(s.addRow([t('Opening balance (start of records)'), Number(openingBalanceUSD) || 0]));
  money(s.addRow([t('Income this month'), { formula: sumIf(TYPE, q(typeName.income), inMonth) }]));
  money(s.addRow([t('Spending this month'), { formula: sumIf(TYPE, q(typeName.expense), inMonth) }]));
  money(s.addRow([t('Net this month'), { formula: `B${r0 + 1}-B${r0 + 2}` }]));
  const closing = s.addRow([t('Closing balance (to month end)'),
    { formula: `B${r0}+${sumIf(TYPE, q(typeName.income))}-${sumIf(TYPE, q(typeName.expense))}` }]);
  money(closing); closing.font = { bold: true };
  money(s.addRow([t('Transfers to family this month (not counted above)'), { formula: sumIf(TYPE, q(typeName.transfer), inMonth) }]));
  s.addRow([]);

  // Budget vs actual: every category with a budget or spending this month.
  const spent = new Set(rows.filter((x) => x.type === 'expense' && (x.date || '').slice(0, 7) === month).map((x) => x.category));
  const cats = [...new Set([...expenseCats, ...spent])].filter((c) => Number(budgets[c]) > 0 || spent.has(c));
  head([t('Category'), t('Budget'), t('Actual'), t('Variance (budget − actual)'), t('% used')]);
  const c0 = s.rowCount + 1;
  for (const c of cats) {
    const r = s.rowCount + 1;
    const row = s.addRow([t(c), Number(budgets[c]) || 0,
      { formula: sumIf(TYPE, q(typeName.expense), CAT, q(t(c)), inMonth) },
      { formula: `B${r}-C${r}` },
      { formula: `IF(B${r}>0,C${r}/B${r},"")` }]);
    money(row); row.getCell(5).numFmt = '0.0%';
  }
  if (cats.length) {
    const c1 = s.rowCount;
    const tot = s.addRow([t('Total'), { formula: `SUM(B${c0}:B${c1})` }, { formula: `SUM(C${c0}:C${c1})` },
      { formula: `SUM(D${c0}:D${c1})` }, { formula: `IF(B${c1 + 1}>0,C${c1 + 1}/B${c1 + 1},"")` }]);
    money(tot); tot.getCell(5).numFmt = '0.0%'; tot.font = { bold: true };
    // check: the category total must equal spending this month
    const chk = s.addRow([t('Check: categories = spending this month'), { formula: `IF(ABS(C${c1 + 1}-B${r0 + 2})<0.005,"OK","DIFFERENCE")` }]);
    chk.font = { italic: true, color: { argb: 'FF666666' } };
  } else s.addRow([t('No spending in this month.')]);
  s.addRow([]);

  // By person.
  const people = [...new Set([...users.map((u) => u.name), ...rows.filter((x) => (x.date || '').slice(0, 7) === month).map((x) => x.member)])].filter(Boolean);
  head([t('Person'), t('Income'), t('Spending'), t('Transfers received')]);
  for (const p of people) {
    money(s.addRow([p,
      { formula: sumIf(TYPE, q(typeName.income), WHO, q(p), inMonth) },
      { formula: sumIf(TYPE, q(typeName.expense), WHO, q(p), inMonth) },
      { formula: sumIf(TYPE, q(typeName.transfer), WHO, q(p), inMonth) }]));
  }

  // Save the file.
  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = 'family-summary-' + month + '.xlsx';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
