// =====================================================================
// i18n.js — Khmer / English.
// How it works: every piece of on-screen text is written in English inside
// t('...'). When the language is Khmer, t() looks the English up in the KM
// list below and shows the Khmer instead (or the English if a line is
// missing, so nothing ever shows blank).
// Saved data (categories, roles, notes) stays in English in the database,
// so switching language never changes anyone's records.
// Words in {braces} are filled in at run time, e.g. t('To {name}', { name }).
// Khmer wording: please have the family check it and tell us what to change.
// =====================================================================
import { useEffect, useState } from 'react';

const LANG_KEY = 'family_1354_lang';
let current = (() => { try { return localStorage.getItem(LANG_KEY) || 'km'; } catch { return 'km'; } })();
const listeners = new Set();

export const getLang = () => current;
export function setLang(lang) {
  current = lang;
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* private mode: just don't remember */ }
  document.documentElement.lang = lang;
  listeners.forEach((fn) => fn(lang));
}
// React hook: re-draws the screen when the language changes.
export function useLang() {
  const [lang, set] = useState(current);
  useEffect(() => { listeners.add(set); document.documentElement.lang = current; return () => listeners.delete(set); }, []);
  return lang;
}

export function t(en, vars) {
  let s = current === 'km' ? KM[en] ?? en : en;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split('{' + k + '}').join(String(v));
  return s;
}

export const MONTHS = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  km: ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ']
};
export const monthName = (i) => (MONTHS[current] || MONTHS.en)[i];

// ---------------------------------------------------------------------
// English -> Khmer
// ---------------------------------------------------------------------
const KM = {
  // general
  'Family Treasury & Fleet': 'ហិរញ្ញវត្ថុ និងរថយន្តគ្រួសារ',
  'Loading…': 'កំពុងផ្ទុក…',
  'Checking your access…': 'កំពុងពិនិត្យសិទ្ធិរបស់អ្នក…',
  'Loading household…': 'កំពុងផ្ទុកទិន្នន័យគ្រួសារ…',
  'Save': 'រក្សាទុក',
  'Cancel': 'បោះបង់',
  'Add': 'បន្ថែម',
  'Edit': 'កែ',
  'Delete': 'លុប',
  'Remove': 'ដកចេញ',
  'Sign out': 'ចាកចេញ',
  'Signed in as {email}': 'បានចូលជា {email}',
  'Nothing recorded yet.': 'មិនទាន់មានកំណត់ត្រានៅឡើយ។',
  'Delete "{name}"? This cannot be undone.': 'លុប "{name}"? មិនអាចយកមកវិញបានទេ។',
  'not uploaded yet': 'មិនទាន់បានបញ្ជូន',
  'Month shown': 'ខែដែលបង្ហាញ',
  'Install app': 'ដំឡើងកម្មវិធី',
  'To install: tap Share, then "Add to Home Screen".': 'ដើម្បីដំឡើង៖ ចុច Share រួច "Add to Home Screen"។',

  // roles
  'Admin': 'អ្នកគ្រប់គ្រង',
  'Co-Admin': 'អ្នកគ្រប់គ្រងរង',
  'Driver': 'អ្នកបើកបរ',

  // sign-in
  'Continue with Google': 'បន្តជាមួយ Google',
  'or': 'ឬ',
  'Email': 'អ៊ីមែល',
  'Password': 'ពាក្យសម្ងាត់',
  'Create account': 'បង្កើតគណនី',
  'Sign in with email': 'ចូលដោយអ៊ីមែល',
  'I already have an account': 'ខ្ញុំមានគណនីរួចហើយ',
  'New here? Create an account': 'ថ្មី? បង្កើតគណនី',
  'Forgot password': 'ភ្លេចពាក្យសម្ងាត់',
  'After signing in for the first time, the family Admin must approve you.': 'បន្ទាប់ពីចូលលើកដំបូង អ្នកគ្រប់គ្រងគ្រួសារត្រូវអនុម័តអ្នក។',
  'Type your email first, then tap "Forgot password".': 'វាយអ៊ីមែលរបស់អ្នកជាមុនសិន រួចចុច "ភ្លេចពាក្យសម្ងាត់"។',
  'Password reset email sent to {email}.': 'បានផ្ញើអ៊ីមែលកំណត់ពាក្យសម្ងាត់ថ្មីទៅ {email}។',
  'Wrong email or password.': 'អ៊ីមែល ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ។',
  'No account with that email — tap "New here? Create an account".': 'គ្មានគណនីប្រើអ៊ីមែលនេះទេ — ចុច "ថ្មី? បង្កើតគណនី"។',
  'That email already has an account — sign in instead.': 'អ៊ីមែលនេះមានគណនីរួចហើយ — សូមចូលវិញ។',
  'Password must be at least 6 characters.': 'ពាក្យសម្ងាត់ត្រូវមានយ៉ាងតិច ៦ តួ។',
  'That email address is not valid.': 'អាសយដ្ឋានអ៊ីមែលមិនត្រឹមត្រូវ។',
  'Type your password.': 'សូមវាយពាក្យសម្ងាត់។',
  'Too many attempts. Wait a few minutes and try again.': 'ព្យាយាមច្រើនដងពេក។ សូមរង់ចាំបន្តិច រួចសាកម្ដងទៀត។',
  'No internet connection. Check your signal and try again.': 'គ្មានអ៊ីនធឺណិត។ សូមពិនិត្យសញ្ញា រួចសាកម្ដងទៀត។',
  'This account has been switched off. Ask the family Admin.': 'គណនីនេះត្រូវបានបិទ។ សូមសួរអ្នកគ្រប់គ្រងគ្រួសារ។',
  'This sign-in method is not switched on yet. Try "Continue with Google", or ask the Admin to turn it on.': 'វិធីចូលនេះមិនទាន់បើកនៅឡើយ។ សាក "បន្តជាមួយ Google" ឬសុំអ្នកគ្រប់គ្រងឱ្យបើក។',
  'Sign-in is not set up yet. The Admin needs to turn it on in Firebase.': 'ការចូលគណនីមិនទាន់បានរៀបចំ។ អ្នកគ្រប់គ្រងត្រូវបើកវានៅក្នុង Firebase។',
  'This web address is not yet allowed to sign in. The Admin needs to add it in Firebase.': 'អាសយដ្ឋានវេបនេះមិនទាន់ត្រូវបានអនុញ្ញាតឱ្យចូលទេ។ អ្នកគ្រប់គ្រងត្រូវបន្ថែមវានៅក្នុង Firebase។',
  'The Google window was closed before signing in. Try again.': 'ផ្ទាំង Google ត្រូវបានបិទមុនពេលចូល។ សូមសាកម្ដងទៀត។',
  'Sign-in was interrupted. Try again.': 'ការចូលត្រូវបានរំខាន។ សូមសាកម្ដងទៀត។',
  'This email already signs in another way — try the other button.': 'អ៊ីមែលនេះចូលតាមវិធីផ្សេង — សូមសាកប៊ូតុងមួយទៀត។',
  'Sign-in did not work{code}. Please try again.': 'ការចូលមិនបានសម្រេច{code}។ សូមសាកម្ដងទៀត។',

  // create household / join
  'Enter your name.': 'សូមបញ្ចូលឈ្មោះរបស់អ្នក។',
  'Confirm your email first (we sent a link to {email}), then tap Create again.': 'សូមបញ្ជាក់អ៊ីមែលជាមុន (យើងបានផ្ញើតំណទៅ {email}) រួចចុចបង្កើតម្ដងទៀត។',
  'Only the owner account can create the household.': 'មានតែគណនីម្ចាស់ទេដែលអាចបង្កើតគ្រួសារបាន។',
  'Welcome. Set up the family household — you will be its Admin.': 'សូមស្វាគមន៍។ រៀបចំគ្រួសាររបស់អ្នក — អ្នកនឹងក្លាយជាអ្នកគ្រប់គ្រង។',
  'Your name as the family sees it': 'ឈ្មោះរបស់អ្នកដែលគ្រួសារស្គាល់',
  'Your name as the family knows you': 'ឈ្មោះរបស់អ្នកដែលគ្រួសារស្គាល់',
  'Create household': 'បង្កើតគ្រួសារ',
  'Request sent as {name}. Ask the family Admin to approve you in Users & Roles. This page opens the app by itself once you are approved.': 'បានផ្ញើសំណើជា {name}។ សូមសុំអ្នកគ្រប់គ្រងគ្រួសារឱ្យអនុម័តអ្នកនៅក្នុង "អ្នកប្រើ និងតួនាទី"។ ទំព័រនេះនឹងបើកកម្មវិធីដោយខ្លួនឯង នៅពេលអ្នកត្រូវបានអនុម័ត។',
  'Cancel request': 'បោះបង់សំណើ',
  'You are signed in but not yet part of the household.': 'អ្នកបានចូលហើយ ប៉ុន្តែមិនទាន់ជាសមាជិកគ្រួសារនៅឡើយ។',
  'Ask to join': 'ស្នើសុំចូលរួម',
  'Please confirm your email — we sent a link to {email}.': 'សូមបញ្ជាក់អ៊ីមែលរបស់អ្នក — យើងបានផ្ញើតំណទៅ {email}។',
  'I have confirmed my email': 'ខ្ញុំបានបញ្ជាក់អ៊ីមែលរួចហើយ',

  // header, banners, cards, tabs
  'Road tax not yet marked paid:': 'ពន្ធផ្លូវមិនទាន់កត់ថាបានបង់៖',
  '{plate} (due {date})': '{plate} (ផុតកំណត់ {date})',
  '{plate} (due {date}, {days} days overdue)': '{plate} (ផុតកំណត់ {date}, ហួស {days} ថ្ងៃ)',
  'Open Fleet': 'បើករថយន្ត',
  'Offline — you can keep working; changes upload when the signal returns.': 'គ្មានអ៊ីនធឺណិត — អ្នកអាចបន្តប្រើបាន ការផ្លាស់ប្ដូរនឹងបញ្ជូននៅពេលមានសញ្ញាវិញ។',
  'Money in — {month}': 'ប្រាក់ចូល — {month}',
  'Income — {month}': 'ចំណូល — {month}',
  'Spending — {month}': 'ចំណាយ — {month}',
  'Floats received + other income': 'ប្រាក់បុរេប្រទានដែលបានទទួល + ចំណូលផ្សេងៗ',
  'Expected {amount}/mo': 'រំពឹងទុក {amount}/ខែ',
  'Set expected income in Settings': 'កំណត់ចំណូលរំពឹងទុកនៅក្នុងការកំណត់',
  '{n} expense entries': 'ចំណាយ {n} ដង',
  'Float left (to month end)': 'ប្រាក់បុរេប្រទាននៅសល់ (ដល់ចុងខែ)',
  'Cash balance (to month end)': 'សមតុល្យសាច់ប្រាក់ (ដល់ចុងខែ)',
  'Received minus spent': 'ទទួល ដក ចំណាយ',
  'Opening + income − spending': 'ដើមគ្រា + ចំណូល − ចំណាយ',
  ' · drivers hold {amount}': ' · អ្នកបើកបរកាន់ {amount}',
  'Investments': 'ការវិនិយោគ',
  '{n} holdings': '{n} មុខ',
  'Assigned vehicle': 'រថយន្តដែលបានចាត់ឱ្យ',
  'Not in Fleet list': 'មិនមាននៅក្នុងបញ្ជីរថយន្ត',
  'Annual insurance': 'ធានារ៉ាប់រងប្រចាំឆ្នាំ',
  '{amount}/mo to set aside': 'ទុក {amount}/ខែ',
  'Income & Spending': 'ចំណូល និងចំណាយ',
  'Fleet & Road Tax': 'រថយន្ត និងពន្ធផ្លូវ',
  'Insurance': 'ធានារ៉ាប់រង',
  'Property & Trips': 'អចលនទ្រព្យ និងដំណើរកម្សាន្ត',
  'Documents': 'ឯកសារ',
  'Users & Roles': 'អ្នកប្រើ និងតួនាទី',
  'Settings & Backup': 'ការកំណត់ និងបម្រុងទុក',

  // record lists (fleet, insurance, investments, property, trips)
  'Plate': 'ស្លាកលេខ',
  'Model': 'ម៉ូដែល',
  'Main driver': 'អ្នកបើកបរចម្បង',
  'Fuel': 'ប្រេងឥន្ធនៈ',
  'Diesel': 'ម៉ាស៊ូត',
  'Gasoline': 'សាំង',
  'Electric (EV)': 'អគ្គិសនី (EV)',
  'Hybrid': 'កូនកាត់ (Hybrid)',
  'Odometer km': 'គីឡូម៉ែត្រសរុប',
  'Next service km': 'ថែទាំបន្ទាប់ (គម)',
  'Running budget /mo': 'ថវិកាប្រើប្រាស់ /ខែ',
  'Road tax year': 'ឆ្នាំពន្ធផ្លូវ',
  'Road tax due': 'ថ្ងៃផុតកំណត់ពន្ធផ្លូវ',
  'Tax receipt no.': 'លេខបង្កាន់ដៃពន្ធ',
  'Notes': 'កំណត់ចំណាំ',
  'Your vehicle has not been added yet — ask the Admin.': 'រថយន្តរបស់អ្នកមិនទាន់បានបញ្ចូល — សូមសួរអ្នកគ្រប់គ្រង។',
  'No vehicles yet. Tap Add.': 'មិនទាន់មានរថយន្ត។ ចុច បន្ថែម។',
  'Insurance Policies': 'បណ្ណសន្យារ៉ាប់រង',
  'Total {amount}/yr · {monthly}/mo to set aside · {n} renewing within 60 days': 'សរុប {amount}/ឆ្នាំ · ទុក {monthly}/ខែ · {n} ត្រូវបន្តក្នុង ៦០ ថ្ងៃ',
  'What is insured': 'អ្វីដែលធានា',
  'Type': 'ប្រភេទ',
  'Motor Comprehensive': 'រថយន្ត (គ្រប់ជ្រុងជ្រោយ)',
  'Motor Third-Party': 'រថយន្ត (ភាគីទីបី)',
  'Health & Life': 'សុខភាព និងអាយុជីវិត',
  'Property Fire & Home': 'អគ្គិភ័យ និងផ្ទះ',
  'Travel': 'ការធ្វើដំណើរ',
  'Other': 'ផ្សេងៗ',
  'Insurer': 'ក្រុមហ៊ុនធានារ៉ាប់រង',
  'Policy no.': 'លេខបណ្ណសន្យា',
  'Premium /yr': 'បុព្វលាភ /ឆ្នាំ',
  'Renewal date': 'ថ្ងៃបន្ត',
  'Status': 'ស្ថានភាព',
  'Active': 'សកម្ម',
  'Lapsed': 'ផុតសុពលភាព',
  'Cancelled': 'បានលុបចោល',
  'Investments & Reserves': 'ការវិនិយោគ និងប្រាក់បម្រុង',
  'Name': 'ឈ្មោះ',
  'Fixed Deposit': 'ប្រាក់បញ្ញើមានកាលកំណត់',
  'Bond': 'សញ្ញាបណ្ណ',
  'Savings': 'សន្សំ',
  'CSX Equity': 'ភាគហ៊ុន CSX',
  'Bank / issuer': 'ធនាគារ / អ្នកបោះផ្សាយ',
  'Principal (USD)': 'ប្រាក់ដើម (ដុល្លារ)',
  'Rate % p.a.': 'អត្រា % ក្នុងមួយឆ្នាំ',
  'Start date': 'ថ្ងៃចាប់ផ្ដើម',
  'Maturity date': 'ថ្ងៃដល់កាលកំណត់',
  'Total {amount} · weighted rate {rate}% · about {interest}/yr simple interest · {n} maturing within 90 days': 'សរុប {amount} · អត្រាមធ្យម {rate}% · ការប្រាក់ប្រហែល {interest}/ឆ្នាំ · {n} ដល់កាលកំណត់ក្នុង ៩០ ថ្ងៃ',
  'Property': 'អចលនទ្រព្យ',
  'House & Land': 'ផ្ទះ និងដី',
  'Apartment / Condo': 'អាផាតមិន / ខុនដូ',
  'Land': 'ដី',
  'Shophouse': 'ផ្ទះល្វែង',
  'Upkeep /mo': 'ថែទាំ /ខែ',
  'Property tax /yr': 'ពន្ធលើអចលនទ្រព្យ /ឆ្នាំ',
  'Tax status': 'ស្ថានភាពពន្ធ',
  'Trip Plan': 'ផែនការដំណើរកម្សាន្ត',
  'Destination': 'គោលដៅ',
  'When': 'ពេលណា',
  'Scope': 'វិសាលភាព',
  'Local': 'ក្នុងស្រុក',
  'Overseas': 'ក្រៅប្រទេស',
  'Budget': 'ថវិកា',
  'Idea': 'គំនិត',
  'Saving': 'កំពុងសន្សំ',
  'Planned': 'បានគ្រោង',
  'Booked': 'បានកក់',
  'Done': 'រួចរាល់',

  // vehicle status
  'Road tax receipt number for {plate} (leave blank if you do not have it):': 'លេខបង្កាន់ដៃពន្ធផ្លូវសម្រាប់ {plate} (ទុកទទេ បើមិនមាន)៖',
  'Mark road tax for {plate} as NOT paid?': 'កត់ពន្ធផ្លូវសម្រាប់ {plate} ថា មិនទាន់បង់?',
  'Road tax {year} paid': 'បានបង់ពន្ធផ្លូវ {year}',
  ' (no receipt no.)': ' (គ្មានលេខបង្កាន់ដៃ)',
  'Mark road tax paid': 'កត់ថាបានបង់ពន្ធផ្លូវ',
  'Road tax not paid': 'មិនទាន់បង់ពន្ធផ្លូវ',
  '{km} km to service': 'នៅសល់ {km} គម ដល់ការថែទាំ',
  'Service overdue by {km} km': 'ហួសកាលថែទាំ {km} គម',

  // spending tab
  'Salary': 'ប្រាក់ខែ',
  'Side Income / Bonus': 'ចំណូលបន្ថែម / ប្រាក់រង្វាន់',
  'Reimbursement': 'ប្រាក់សងវិញ',
  'Rental Income': 'ចំណូលពីការជួល',
  'Interest / Dividends': 'ការប្រាក់ / ភាគលាភ',
  'Other Income': 'ចំណូលផ្សេងៗ',
  'Monthly Salary / Base': 'ប្រាក់ខែ',
  'Groceries & Dining': 'ម្ហូបអាហារ និងទំនិញ',
  'Fuel & EV Charging': 'ប្រេង និងសាកថ្មរថយន្ត',
  'Car Maintenance': 'ថែទាំរថយន្ត',
  'Kids & Schooling': 'កូន និងការសិក្សា',
  'Bills & Utilities': 'វិក្កយបត្រ ទឹក ភ្លើង',
  'Property & Home': 'ផ្ទះ និងអចលនទ្រព្យ',
  'Health': 'សុខភាព',
  'Tax': 'ពន្ធ',
  'Parking & Tolls': 'ចំណត និងថ្លៃផ្លូវ',
  'Float / Advance': 'ប្រាក់បុរេប្រទាន',
  'Reading receipt… (first scan downloads the reader, needs internet)': 'កំពុងអានវិក្កយបត្រ… (លើកដំបូងត្រូវការអ៊ីនធឺណិត)',
  'Found total {amount} {currency}. Check before saving.': 'រកឃើញសរុប {amount} {currency}។ សូមពិនិត្យមុនរក្សាទុក។',
  'Found total {amount} — currency not shown, please check. Check before saving.': 'រកឃើញសរុប {amount} — មិនឃើញរូបិយប័ណ្ណ សូមពិនិត្យមុនរក្សាទុក។',
  'No "Total" line found — please type the amount.': 'រកមិនឃើញបន្ទាត់ "សរុប" — សូមវាយចំនួនទឹកប្រាក់។',
  'Could not read the photo — please type it in.': 'មិនអាចអានរូបថតបាន — សូមវាយបញ្ចូល។',
  'Delete "{note}" ({date})? This cannot be undone.': 'លុប "{note}" ({date})? មិនអាចយកមកវិញបានទេ។',
  '+ Income': '+ ចំណូល',
  '− Expense': '− ចំណាយ',
  'Float received': 'ប្រាក់បុរេប្រទានបានទទួល',
  'Transfer / Float': 'ផ្ទេរ / បុរេប្រទាន',
  'Log entry': 'កត់ត្រា',
  'Reading…': 'កំពុងអាន…',
  'Scan receipt': 'ស្កេនវិក្កយបត្រ',
  'Money the family gave you to spend (fuel, trips).': 'ប្រាក់ដែលគ្រួសារឱ្យអ្នកចាយ (ប្រេង ដំណើរ)។',
  'Money handed to a family member. Not income or spending — their expenses are counted when they log them.': 'ប្រាក់ដែលប្រគល់ឱ្យសមាជិកគ្រួសារ។ មិនមែនចំណូល ឬចំណាយទេ — ចំណាយរបស់គេនឹងរាប់នៅពេលគេកត់ត្រា។',
  'Add another user first': 'សូមបន្ថែមអ្នកប្រើម្នាក់ទៀតជាមុន',
  'To {name} ({role})': 'ទៅ {name} ({role})',
  'Source (e.g. November salary)': 'ប្រភព (ឧ. ប្រាក់ខែវិច្ឆិកា)',
  'Description (e.g. EV charge)': 'ពិពណ៌នា (ឧ. សាកថ្មរថយន្ត)',
  'Amount': 'ចំនួនទឹកប្រាក់',
  'KHR is converted at today\'s rate (1 USD = {rate} ៛) and that rate is kept with the entry.': 'ប្រាក់រៀលត្រូវបានប្ដូរតាមអត្រាថ្ងៃនេះ (1 USD = {rate} ៛) ហើយអត្រានោះត្រូវរក្សាទុកជាមួយកំណត់ត្រា។',
  'My entries — {month}': 'កំណត់ត្រារបស់ខ្ញុំ — {month}',
  'Household ledger — {month}': 'សៀវភៅចំណូលចំណាយគ្រួសារ — {month}',
  'No entries in {month}.': 'គ្មានកំណត់ត្រានៅខែ {month}។',
  'to {name}': 'ទៅ {name}',
  ' · by {name}': ' · ដោយ {name}',

  // budget vs actual
  'Budget vs actual — {month}': 'ថវិកា ធៀបនឹងជាក់ស្ដែង — {month}',
  'Category': 'ប្រភេទ',
  'Actual': 'ជាក់ស្ដែង',
  'Left': 'នៅសល់',
  'Over by {amount}': 'លើស {amount}',
  'Total budgeted': 'ថវិកាសរុប',
  'Spending with no budget: {amount}': 'ចំណាយគ្មានថវិកា៖ {amount}',
  'No budgets set yet.': 'មិនទាន់កំណត់ថវិកា។',
  'Set budgets': 'កំណត់ថវិកា',
  'Edit budgets': 'កែថវិកា',
  'Monthly budget per category (USD). Leave blank for no budget.': 'ថវិកាប្រចាំខែតាមប្រភេទ (ដុល្លារ)។ ទុកទទេ បើគ្មានថវិកា។',
  'Save budgets': 'រក្សាទុកថវិកា',
  'Only the Admin can change budgets.': 'មានតែអ្នកគ្រប់គ្រងទេដែលអាចកែថវិកាបាន។',
  '{n} of {total} categories over budget': '{n} ក្នុងចំណោម {total} ប្រភេទ លើសថវិកា',
  'All categories within budget': 'គ្រប់ប្រភេទស្ថិតក្នុងថវិកា',

  // documents
  'Road Tax': 'ពន្ធផ្លូវ',
  'Property Deed / Tax': 'ប្លង់ / ពន្ធអចលនទ្រព្យ',
  'Vehicle Registration': 'កាតគ្រីរថយន្ត',
  'Reading document…': 'កំពុងអានឯកសារ…',
  'Plate {plate}. ': 'ស្លាកលេខ {plate}។ ',
  'Ref {ref}. ': 'លេខយោង {ref}។ ',
  'No reference found. ': 'រកមិនឃើញលេខយោង។ ',
  'Check before saving.': 'សូមពិនិត្យមុនរក្សាទុក។',
  'Delete "{name}"?': 'លុប "{name}"?',
  'Add document': 'បន្ថែមឯកសារ',
  'Scan photo': 'ស្កេនរូបថត',
  'Title (e.g. Road tax sticker 2AB-1234)': 'ចំណងជើង (ឧ. ស្ទីគ័រពន្ធផ្លូវ 2AB-1234)',
  'Receipt / policy reference (optional)': 'លេខបង្កាន់ដៃ / បណ្ណសន្យា (ស្រេចចិត្ត)',
  'The photo is read for text only and is not saved — keep the original document.': 'រូបថតត្រូវបានអានយកតែអក្សរ មិនបានរក្សាទុកទេ — សូមរក្សាឯកសារដើម។',
  'Receipts, stickers & policies': 'បង្កាន់ដៃ ស្ទីគ័រ និងបណ្ណសន្យា',
  'Ref: {ref}': 'លេខយោង៖ {ref}',
  'not recorded': 'មិនបានកត់',
  'Checked by {name}': 'ពិនិត្យដោយ {name}',
  'Tap after checking the original': 'ចុចបន្ទាប់ពីពិនិត្យឯកសារដើម',
  'Checked': 'បានពិនិត្យ',
  'Not checked': 'មិនទាន់ពិនិត្យ',

  // users
  'The household owner always stays Admin.': 'ម្ចាស់គ្រួសារតែងតែជាអ្នកគ្រប់គ្រង។',
  'The owner and yourself cannot be removed.': 'មិនអាចដកម្ចាស់ ឬខ្លួនឯងចេញបានទេ។',
  'Remove {name} from the household? They lose access at once. Their past entries stay.': 'ដក {name} ចេញពីគ្រួសារ? គេនឹងបាត់សិទ្ធិភ្លាមៗ។ កំណត់ត្រាចាស់ៗនៅដដែល។',
  'Waiting to join': 'កំពុងរង់ចាំចូលរួម',
  'To add someone: send them the app link. They sign in (Google or email) and tap "Ask to join". Check the email is really theirs before approving.': 'ដើម្បីបន្ថែមនរណាម្នាក់៖ ផ្ញើតំណកម្មវិធីទៅគេ។ គេចូល (Google ឬអ៊ីមែល) ហើយចុច "ស្នើសុំចូលរួម"។ សូមពិនិត្យថាអ៊ីមែលពិតជារបស់គេ មុននឹងអនុម័ត។',
  'No requests.': 'គ្មានសំណើ។',
  'no email': 'គ្មានអ៊ីមែល',
  '· verified': '· បានបញ្ជាក់',
  '· email NOT verified': '· អ៊ីមែលមិនទាន់បញ្ជាក់',
  'No vehicle': 'គ្មានរថយន្ត',
  'Approve as {role}': 'អនុម័តជា {role}',
  'Reject {name}?': 'បដិសេធ {name}?',
  'Reject': 'បដិសេធ',
  'People & permissions': 'មនុស្ស និងសិទ្ធិ',
  '(you)': '(អ្នក)',
  'owner': 'ម្ចាស់',
  'Can open: {tabs}': 'អាចបើក៖ {tabs}',

  // settings
  'Exchange rate must be above zero.': 'អត្រាប្ដូរប្រាក់ត្រូវតែធំជាងសូន្យ។',
  'Saved for the whole family. New entries use the new rate; past entries keep their own rate.': 'បានរក្សាទុកសម្រាប់គ្រួសារទាំងមូល។ កំណត់ត្រាថ្មីប្រើអត្រាថ្មី កំណត់ត្រាចាស់រក្សាអត្រារបស់វា។',
  'Backup downloaded. Keep it private — it contains all your figures.': 'បានទាញយកឯកសារបម្រុង។ សូមរក្សាជាការសម្ងាត់ — វាមានតួលេខទាំងអស់។',
  'No old data with people in it was found on this phone.': 'រកមិនឃើញទិន្នន័យចាស់នៅលើទូរស័ព្ទនេះទេ។',
  'Could not read the old data on this phone.': 'មិនអាចអានទិន្នន័យចាស់នៅលើទូរស័ព្ទនេះបានទេ។',
  'That file is not a valid backup.': 'ឯកសារនេះមិនមែនជាឯកសារបម្រុងត្រឹមត្រូវទេ។',
  'Copy {n} records into the shared household? Importing the same data again overwrites, it does not duplicate.': 'ចម្លង {n} កំណត់ត្រា ចូលគ្រួសាររួម? ការនាំចូលម្ដងទៀតនឹងសរសេរជាន់ មិនស្ទួនទេ។',
  'Imported {n} records.': 'បាននាំចូល {n} កំណត់ត្រា។',
  ' Skipped {n} entries with no amount or date: {list}': ' បានរំលង {n} កំណត់ត្រាដែលគ្មានចំនួន ឬកាលបរិច្ឆេទ៖ {list}',
  'Import stopped: {why} Nothing after that point was copied.': 'ការនាំចូលបានឈប់៖ {why} គ្មានអ្វីបន្ទាប់ពីនោះត្រូវបានចម្លងទេ។',
  'the server refused one of the records.': 'ម៉ាស៊ីនមេបានបដិសេធកំណត់ត្រាមួយ។',
  'Delete the OLD phone-only copy from this phone? Only do this after checking the import.': 'លុបច្បាប់ចម្លងចាស់ចេញពីទូរស័ព្ទនេះ? ធ្វើបែបនេះតែក្រោយពីពិនិត្យការនាំចូលរួច។',
  'Old phone-only copy removed from this phone.': 'បានលុបច្បាប់ចម្លងចាស់ចេញពីទូរស័ព្ទនេះ។',
  'Household settings': 'ការកំណត់គ្រួសារ',
  'Exchange rate (KHR per 1 USD)': 'អត្រាប្ដូរប្រាក់ (រៀល ក្នុង ១ ដុល្លារ)',
  'Opening cash balance (USD) — cash on hand before the first entry': 'សមតុល្យសាច់ប្រាក់ដើមគ្រា (ដុល្លារ) — សាច់ប្រាក់មុនកំណត់ត្រាដំបូង',
  'Expected monthly income (USD) — for comparison only': 'ចំណូលប្រចាំខែរំពឹងទុក (ដុល្លារ) — សម្រាប់ប្រៀបធៀបតែប៉ុណ្ណោះ',
  'Save settings': 'រក្សាទុកការកំណត់',
  'Currently: 1 USD = {rate} ៛ · opening {amount}': 'បច្ចុប្បន្ន៖ 1 USD = {rate} ៛ · ដើមគ្រា {amount}',
  'Backup & import': 'បម្រុងទុក និងនាំចូល',
  'The shared copy lives in Firebase. A backup file is an extra copy for your records.': 'ច្បាប់រួមត្រូវបានរក្សាទុកក្នុង Firebase។ ឯកសារបម្រុងគឺជាច្បាប់បន្ថែមសម្រាប់អ្នក។',
  'Download backup': 'ទាញយកឯកសារបម្រុង',
  'Import the old data saved on this phone': 'នាំចូលទិន្នន័យចាស់នៅលើទូរស័ព្ទនេះ',
  'Import a backup file': 'នាំចូលឯកសារបម្រុង',
  'Remove old phone-only copy': 'លុបច្បាប់ចម្លងចាស់លើទូរស័ព្ទ',
  'Found {e} entries, {v} vehicles, {p} policies, {i} investments, {d} documents.': 'រកឃើញ {e} កំណត់ត្រា {v} រថយន្ត {p} បណ្ណសន្យា {i} ការវិនិយោគ {d} ឯកសារ។',
  'Match each old person to a household member (approve them first). Unmatched entries are still imported, visible to Admins only.': 'ផ្គូផ្គងមនុស្សចាស់ម្នាក់ៗទៅសមាជិកគ្រួសារ (អនុម័តគេជាមុន)។ កំណត់ត្រាដែលមិនបានផ្គូផ្គងនៅតែនាំចូល ហើយមើលឃើញតែអ្នកគ្រប់គ្រង។',
  '— not matched —': '— មិនបានផ្គូផ្គង —',
  'Importing…': 'កំពុងនាំចូល…',
  'Import': 'នាំចូល',
  'Language': 'ភាសា'
};

// Used by the check script (scripts/check-i18n.mjs) to find missing lines.
export const KM_KEYS = Object.keys(KM);
