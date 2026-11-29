// =====================================================================
// statement.js — a monthly cash statement for each person (.xlsx).
//
// Sheet "Summary": one line per person — cash at the start of the month,
//   money in, money out, cash at the end — each a live formula pointing
//   at that person's own sheet, plus a check against the app.
// One sheet per person: their entries for the month, one row each:
//   date, description, category, what it was (income, spending, float
//   received from / handed to someone, float returned), currency,
//   amount, the rate saved with it, USD (formula) and In / Out.
//   Underneath: start + in − out = end, all formulas, and a check row
//   comparing the end figure with the app's own figure (should be 0.00).
//
// "Start of the month" is the person's opening cash plus everything
// before this month, worked out by the app with the same rule as the
// Home card (lib/balances.js moveFor). Figures in USD; a KHR entry uses
// the rate saved with it.
// =====================================================================
import { t } from './i18n.js';
import { fmtMonth, entryUSD } from './data.js';
import { moveFor, personBalance } from './balances.js';

const NUM = '#,##0.00;(#,##0.00);"-"';

// What an entry was, from this person's side.
const whatFor = (x, kind, nameOf) => ({
  income: t('Income'),
  spending: t('Spending'),
  received: x.enteredById && x.enteredById !== x.memberId ? t('Float received from {name}', { name: nameOf(x.enteredById) || x.enteredBy || '?' }) : t('Float received'),
  handed: t('Float handed to {name}', { name: x.member || nameOf(x.memberId) || '?' }),
  returned: t('Float returned to {name}', { name: x.enteredBy || nameOf(x.enteredById) || '?' }),
  'got back': t('Float returned by {name}', { name: x.member || nameOf(x.memberId) || '?' })
}[kind]);

// Excel sheet names: at most 31 characters, none of : \ / ? * [ ], unique.
function sheetName(name, used) {
  let base = String(name || '?').replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 28) || '?';
  let n = base, i = 2;
  while (used.has(n.toLowerCase()) || n.toLowerCase() === t('Summary').toLowerCase()) n = base.slice(0, 26) + ' ' + i++;
  used.add(n.toLowerCase());
  return n;
}

// people: [{ id, name, role }]. Returns the workbook (ExcelJS) — built
// separately from saving, so it can be tested.
export function buildStatementBook(ExcelJS, { month, transactions, people, openings = {}, fx }) {
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  const nameOf = (id) => people.find((p) => p.id === id)?.name;
  const prevEnd = (() => { const [y, m] = month.split('-').map(Number); const d = new Date(y, m - 1, 0); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-31'; })();
  const end = month + '-31'; // "up to the end of the month" (a string compare)
  const used = new Set();

  const sum = wb.addWorksheet(t('Summary'));
  sum.columns = [{ width: 24 }, { width: 12 }, { width: 16 }, { width: 14 }, { width: 14 }, { width: 16 }, { width: 14 }];
  sum.addRow([t('Monthly cash statement')]).font = { bold: true, size: 14 };
  sum.addRow([t('Month'), fmtMonth(month)]);
  sum.addRow([t('Figures in USD. KHR entries use the exchange rate saved with each entry.')]).font = { italic: true, color: { argb: 'FF666666' } };
  sum.addRow([]);
  const sh = sum.addRow([t('Person'), t('Role'), t('Cash at start'), t('Money in'), t('Money out'), t('Cash at end'), t('Check')]);
  sh.font = { bold: true };

  for (const p of people) {
    const name = sheetName(p.name, used);
    const ref = "'" + name.replace(/'/g, "''") + "'";
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 6 }] });
    ws.columns = [
      { width: 13, style: { numFmt: 'dd-mmm-yyyy' } }, { width: 30 }, { width: 20 }, { width: 28 },
      { width: 9 }, { width: 14, style: { numFmt: NUM } }, { width: 10, style: { numFmt: '#,##0' } },
      { width: 14, style: { numFmt: NUM } }, { width: 7 }
    ];
    const start = personBalance(transactions, p.id, openings[p.id], prevEnd, month, fx).balance;
    const app = personBalance(transactions, p.id, openings[p.id], end, month, fx).balance;
    ws.addRow([p.name, t(p.role || '')]).font = { bold: true, size: 13 };
    ws.addRow([t('Month'), fmtMonth(month)]);
    const sr = ws.addRow([t('Cash at start of month'), start]); sr.getCell(2).numFmt = NUM;
    ws.addRow([t('(opening cash plus everything before this month)')]).font = { italic: true, color: { argb: 'FF666666' } };
    ws.addRow([]);
    const hr = ws.addRow([t('Date'), t('Description'), t('Category'), t('What'), t('Currency'), t('Amount'), t('Rate (KHR per USD)'), 'USD', t('In / Out')]);
    hr.font = { bold: true };

    // This month's entries that move this person's cash, oldest first.
    const rows = transactions
      .filter((x) => (x.date || '').slice(0, 7) === month)
      .map((x) => ({ x, m: moveFor(x, p.id) }))
      .filter((r) => r.m.dir)
      .sort((a, b) => (a.x.date || '').localeCompare(b.x.date || '') || (a.x.createdAt || 0) - (b.x.createdAt || 0));
    const first = ws.rowCount + 1;
    for (const { x, m } of rows) {
      const r = ws.rowCount + 1;
      const [y, mo, d] = (x.date || '').split('-').map(Number);
      ws.addRow([
        y ? new Date(Date.UTC(y, mo - 1, d)) : x.date, x.note || '', t(x.category || ''), whatFor(x, m.kind, nameOf),
        x.currency || 'USD', Number(x.amount) || 0, Number(x.fxRate) || fx,
        { formula: `IF(E${r}="KHR",F${r}/G${r},F${r})`, result: entryUSD(x, fx) },
        m.dir > 0 ? t('In') : t('Out')
      ]);
    }
    const last = Math.max(ws.rowCount, first); // at least one row in the ranges
    if (!rows.length) ws.addRow([t('No entries this month.')]);
    ws.addRow([]);
    const tot = (label, formula, bold) => { const r = ws.addRow([label, { formula }]); r.getCell(2).numFmt = NUM; if (bold) r.font = { bold: true }; return ws.rowCount; };
    const rIn = tot(t('Money in'), `SUMIFS(H${first}:H${last},I${first}:I${last},"${t('In')}")`);
    const rOut = tot(t('Money out'), `SUMIFS(H${first}:H${last},I${first}:I${last},"${t('Out')}")`);
    const rEnd = tot(t('Cash at end of month'), `B3+B${rIn}-B${rOut}`, true);
    const ra = ws.addRow([t('Cash at end, as shown in the app'), app]); ra.getCell(2).numFmt = NUM;
    const rChk = tot(t('Check: difference (should be 0.00)'), `ROUND(B${rEnd}-B${ws.rowCount},2)`);
    ws.getRow(rChk).font = { italic: true, color: { argb: 'FF666666' } };

    const line = sum.addRow([p.name, t(p.role || ''),
      { formula: `${ref}!B3` }, { formula: `${ref}!B${rIn}` }, { formula: `${ref}!B${rOut}` },
      { formula: `${ref}!B${rEnd}` }, { formula: `IF(${ref}!B${rChk}=0,"OK","DIFFERENCE")` }]);
    for (let c = 3; c <= 6; c++) line.getCell(c).numFmt = NUM;
  }
  return wb;
}

// Make the workbook in the browser and save it.
export async function downloadStatements(args) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = buildStatementBook(ExcelJS, args);
  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = 'cash-statement-' + args.month + (args.people.length === 1 ? '-' + args.people[0].name.replace(/[^\w-]+/g, '_') : '') + '.xlsx';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
