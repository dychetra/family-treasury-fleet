// =====================================================================
// calendar.js — Cambodian public holidays and Buddhist Sila days (ថ្ងៃសីល).
//
// PUBLIC HOLIDAYS are set every year by a Royal Government sub-decree, so
// they are typed in here from the published list — never guessed. A year
// that is not listed shows "not yet published" instead of dates.
//   2026: Sub-Decree No. 167 (18-Sep-2025), 21 days.
//   2027: Sub-Decree No. 198 (signed 16-Sep-2026), 22 days.
// The moon-based ones (Visak Bochea, Royal Ploughing, Pchum Ben, Water
// Festival, Khmer New Year) were cross-checked against the lunar calendar
// below and match exactly. To add a new year: copy a block, use the new
// sub-decree's dates, and keep the source note.
//
// SILA DAYS come from the Khmer lunar calendar (library @thyrith/momentkh):
// the 8th and 15th waxing days (កើត), the 8th waning day (រោច), and the last
// day of the lunar month (14 or 15 រោច). Calculated, so they work for any year.
// =====================================================================
// The library is an older "UMD" package, so take the whole object and pick from it.
import momentkh from '@thyrith/momentkh';
const { fromGregorian, format: khFormat } = momentkh;

const H = (date, en, km, days = 1) => ({ date, en, km, days });

export const HOLIDAYS = {
  2026: {
    source: 'Sub-Decree No. 167, 18-Sep-2025 (21 days)',
    list: [
      H('2026-01-01', 'International New Year', 'ទិវាចូលឆ្នាំសកល'),
      H('2026-01-07', 'Victory over Genocide Day', 'ទិវាជ័យជម្នះលើរបបប្រល័យពូជសាសន៍'),
      H('2026-03-08', "International Women's Day", 'ទិវានារីអន្តរជាតិ'),
      H('2026-04-14', 'Khmer New Year', 'ពិធីបុណ្យចូលឆ្នាំប្រពៃណីជាតិខ្មែរ', 3),
      H('2026-05-01', 'International Labour Day & Visak Bochea', 'ទិវាពលកម្មអន្តរជាតិ និងពិធីបុណ្យវិសាខបូជា'),
      H('2026-05-05', 'Royal Ploughing Ceremony', 'ព្រះរាជពិធីច្រត់ព្រះនង្គ័ល'),
      H('2026-05-14', "King's Birthday", 'ព្រះរាជពិធីបុណ្យចម្រើនព្រះជន្ម ព្រះមហាក្សត្រ'),
      H('2026-06-18', "Queen Mother's Birthday", 'ព្រះរាជពិធីបុណ្យចម្រើនព្រះជន្ម សម្ដេចព្រះមហាក្សត្រី ព្រះវររាជមាតា'),
      H('2026-09-24', 'Constitution Day', 'ទិវាប្រកាសរដ្ឋធម្មនុញ្ញ'),
      H('2026-10-10', 'Pchum Ben Festival', 'ពិធីបុណ្យភ្ជុំបិណ្ឌ', 3),
      H('2026-10-15', 'Commemoration Day of King Father Norodom Sihanouk', 'ទិវាប្រារព្ធពិធីគោរពព្រះវិញ្ញាណក្ខន្ធ ព្រះបរមរតនកោដ្ឋ'),
      H('2026-10-29', "King's Coronation Day", 'ព្រះរាជពិធីគ្រងព្រះបរមរាជសម្បត្តិ'),
      H('2026-11-09', 'Independence Day', 'ពិធីបុណ្យឯករាជ្យជាតិ'),
      H('2026-11-23', 'Water Festival', 'ព្រះរាជពិធីបុណ្យអុំទូក បណ្ដែតប្រទីប និងសំពះព្រះខែ អកអំបុក', 3),
      H('2026-12-29', 'Peace Day', 'ទិវាសន្តិភាព')
    ]
  },
  2027: {
    source: 'Sub-Decree No. 198, signed 16-Sep-2026 (22 days)',
    list: [
      H('2027-01-01', 'International New Year', 'ទិវាចូលឆ្នាំសកល'),
      H('2027-01-07', 'Victory over Genocide Day', 'ទិវាជ័យជម្នះលើរបបប្រល័យពូជសាសន៍'),
      H('2027-03-08', "International Women's Day", 'ទិវានារីអន្តរជាតិ'),
      H('2027-04-14', 'Khmer New Year', 'ពិធីបុណ្យចូលឆ្នាំប្រពៃណីជាតិខ្មែរ', 3),
      H('2027-05-01', 'International Labour Day', 'ទិវាពលកម្មអន្តរជាតិ'),
      H('2027-05-14', "King's Birthday", 'ព្រះរាជពិធីបុណ្យចម្រើនព្រះជន្ម ព្រះមហាក្សត្រ'),
      H('2027-05-20', 'Visak Bochea', 'ពិធីបុណ្យវិសាខបូជា'),
      H('2027-05-24', 'Royal Ploughing Ceremony', 'ព្រះរាជពិធីច្រត់ព្រះនង្គ័ល'),
      H('2027-06-18', "Queen Mother's Birthday", 'ព្រះរាជពិធីបុណ្យចម្រើនព្រះជន្ម សម្ដេចព្រះមហាក្សត្រី ព្រះវររាជមាតា'),
      H('2027-09-24', 'Constitution Day', 'ទិវាប្រកាសរដ្ឋធម្មនុញ្ញ'),
      H('2027-09-29', 'Pchum Ben Festival', 'ពិធីបុណ្យភ្ជុំបិណ្ឌ', 3),
      H('2027-10-15', 'Commemoration Day of King Father Norodom Sihanouk', 'ទិវាប្រារព្ធពិធីគោរពព្រះវិញ្ញាណក្ខន្ធ ព្រះបរមរតនកោដ្ឋ'),
      H('2027-10-29', "King's Coronation Day", 'ព្រះរាជពិធីគ្រងព្រះបរមរាជសម្បត្តិ'),
      H('2027-11-09', 'Independence Day', 'ពិធីបុណ្យឯករាជ្យជាតិ'),
      H('2027-11-12', 'Water Festival', 'ព្រះរាជពិធីបុណ្យអុំទូក បណ្ដែតប្រទីប និងសំពះព្រះខែ អកអំបុក', 3),
      H('2027-12-29', 'Peace Day', 'ទិវាសន្តិភាព')
    ]
  }
};

// ---------- small date helpers (local dates, "YYYY-MM-DD") ----------
const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const dateOf = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (iso, n) => { const d = dateOf(iso); d.setDate(d.getDate() + n); return isoOf(d); };

// Every holiday day by date (multi-day festivals expanded): { '2026-04-15': {..., dayNo: 2} }
const HOLIDAY_BY_DATE = {};
for (const year of Object.values(HOLIDAYS)) {
  for (const h of year.list) {
    for (let i = 0; i < h.days; i++) HOLIDAY_BY_DATE[addDays(h.date, i)] = { ...h, dayNo: i + 1 };
  }
}
export const holidayOn = (iso) => HOLIDAY_BY_DATE[iso] || null;
export const holidaysPublished = (year) => !!HOLIDAYS[year];

// ---------- lunar calendar ----------
const lunarCache = new Map();
// The lunar date for one day: { day, moonPhase (0 កើត, 1 រោច), monthName, ... }
export function lunarOf(iso) {
  if (!lunarCache.has(iso)) {
    const [y, m, d] = iso.split('-').map(Number);
    lunarCache.set(iso, fromGregorian(y, m, d).khmer);
  }
  return lunarCache.get(iso);
}
// Short Khmer label, e.g. "៨កើត ខែមិគសិរ"
const KH_DIGITS = '០១២៣៤៥៦៧៨៩';
const khNum = (n) => String(n).replace(/\d/g, (c) => KH_DIGITS[c]);
export const lunarLabel = (iso) => { const k = lunarOf(iso); return khNum(k.day) + k.moonPhaseName + ' ខែ' + k.monthName; };
// Full Khmer date line, e.g. "ថ្ងៃសៅរ៍ ៤រោច ខែកត្ដិក ឆ្នាំមមី អដ្ឋស័ក ពុទ្ធសករាជ ២៥៧០"
export const lunarFull = (iso) => { const [y, m, d] = iso.split('-').map(Number); return khFormat(fromGregorian(y, m, d)); };

// Is this a Sila day? 8 & 15 កើត, 8 រោច, and the last រោច day of the month.
export function isSila(iso) {
  const k = lunarOf(iso);
  if (k.moonPhase === 0) return k.day === 8 || k.day === 15;
  if (k.day === 8) return true;
  const next = lunarOf(addDays(iso, 1));
  return next.moonPhase === 0 && next.day === 1; // tomorrow starts a new lunar month
}

// ---------- birthdays ----------
// The birth dates themselves live in the shared database (never in this
// code, which is public). These helpers only work out when they fall.
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

// Birthdays falling on a date, with the age being turned that day.
// Someone born on 29-Feb celebrates on 28-Feb in years that have no 29th.
export function birthdaysOn(list, iso) {
  const y = Number(iso.slice(0, 4));
  const md = iso.slice(5);
  return (list || [])
    .filter((b) => {
      const bmd = (b.birthDate || '').slice(5);
      if (bmd.length !== 5) return false;
      return bmd === '02-29' && !isLeap(y) ? md === '02-28' : bmd === md;
    })
    .map((b) => ({ ...b, age: y - Number(b.birthDate.slice(0, 4)) }));
}

// The next birthday on or after a date: { iso, age }.
export function nextBirthday(b, fromIso) {
  for (let y = Number(fromIso.slice(0, 4)); y <= Number(fromIso.slice(0, 4)) + 1; y++) {
    const bmd = b.birthDate.slice(5);
    const iso = y + '-' + (bmd === '02-29' && !isLeap(y) ? '02-28' : bmd);
    if (iso >= fromIso) return { iso, age: y - Number(b.birthDate.slice(0, 4)) };
  }
  return null;
}

// Everything special between two dates (inclusive), in date order.
export function eventsBetween(fromIso, toIso) {
  const out = [];
  for (let iso = fromIso; iso <= toIso; iso = addDays(iso, 1)) {
    const h = holidayOn(iso);
    const sila = isSila(iso);
    if (h || sila) out.push({ iso, holiday: h, sila, lunar: lunarLabel(iso) });
  }
  return out;
}
