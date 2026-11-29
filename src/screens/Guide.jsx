// =====================================================================
// Guide.jsx — "How to use": one page for the family, in English and Khmer
// (the Khmer is in lib/i18n.js — please have the family check the wording).
// Opened from More → How to use. Everyone can open it.
// =====================================================================
import React from 'react';
import { Plus, ScanLine, ShoppingCart, CalendarDays, CalendarHeart, Eye, Users, CloudOff, LifeBuoy } from 'lucide-react';
import { t } from '../lib/i18n.js';

// Each topic: an icon, a title and two or three short lines.
const TOPICS = [
  [Plus, 'Add spending or income', [
    'Tap the big + at the bottom (or Expense / Income on the Home card).',
    'Type what it was and the amount; choose USD or KHR, the category and how it was paid.',
    'Tap Save. The family sees it within seconds.']],
  [ScanLine, 'Scan a receipt', [
    'Tap Scan receipt: the camera opens. Lay the bill flat, in good light.',
    'The form fills itself and a card shows what was read. Check it, correct anything, then Save.',
    'A warning (⚠) means something does not add up — look again before saving.']],
  [ShoppingCart, 'To-buy list', [
    'Add things when you think of them at home, and where to buy them.',
    'Choose "For" a person to ask them; it appears on their screen.',
    'Tick items off at the shop; "Log spending" then fills in the expense.']],
  [CalendarDays, 'Change month', [
    'On Ledger, History, Calendar and Net Worth, use the ‹ › arrows at the top.',
    'Tap the month name to jump to any month.']],
  [CalendarHeart, 'Plans and birthdays', [
    'Calendar: tap a day to add a plan, for everyone or for one person.',
    'Holidays and Sila days are shown; reminders appear when the app opens.']],
  [Eye, 'Privacy on your phone', [
    'The eye on the balance card hides all amounts.',
    'More → auto sign-out (or the fingerprint lock) protects a phone others may pick up.']],
  [Users, 'Who sees what', [
    'Admin: everything, including people, settings, investments and net worth.',
    'Co-Admin: the family money, budgets and plans — not people, settings or investments.',
    'Driver: only their own entries, floats and car, plus family plans and the to-buy list.']],
  [CloudOff, 'No signal?', [
    'Keep working: entries are kept on the phone and upload when the signal returns.',
    '"Not uploaded yet" beside an entry means it is still waiting.']],
  [LifeBuoy, 'Something wrong?', [
    'If the app shows an error, the Admin is told automatically.',
    'Close the app fully and open it again — that loads the newest version.']]
];

export function GuideTab() {
  return (
    <div className="max-w-2xl mx-auto space-y-3">
      {TOPICS.map(([Icon, title, lines]) => (
        <section key={title} className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <h2 className="font-semibold text-sm flex items-center gap-2 mb-1.5"><Icon className="w-4 h-4 text-emerald-400" /> {t(title)}</h2>
          <ul className="space-y-1 text-[13px] text-slate-300 list-disc pl-5">
            {lines.map((l) => <li key={l}>{t(l)}</li>)}
          </ul>
        </section>
      ))}
    </div>
  );
}
