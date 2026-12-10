// =====================================================================
// Calendar.jsx — Calendar & Day Plan tab: holidays, Sila days, plans, birthdays.
// (Moved out of App.jsx unchanged; see App.jsx for how the screens fit.)
// =====================================================================
import React, { useState, useMemo } from 'react';
import { Trash2, CalendarDays, Cake, ChevronLeft, ChevronRight } from 'lucide-react';
import { actions } from '../lib/sync.js';
import { todayLocal, fmtDate, fmtMonth } from '../lib/data.js';
import { t } from '../lib/i18n.js';
import { HOLIDAYS, holidayOn, holidaysPublished, isSila, lunarFull, lunarLabel, addDays, birthdaysOn, nextBirthday } from '../lib/calendar.js';
import RecordList from '../components/RecordList.jsx';
import { BirthdayLines, Notice, WEEKDAYS, daysBetween, holidayName, input, plansOn } from '../ui/shared.jsx';

// Suggested plans for a Sila day (one tap adds them).
export const SILA_SUGGESTIONS = ['Prepare food offerings for monks', 'Go to the pagoda'];

// One line for a day: date, what it is, its plans, and how far away. Tap to open the day.
export function EventRow({ e, today, plans = [], birthdays = [], investments = [], onPick }) {
  const away = Math.round((new Date(e.iso) - new Date(today)) / 86400000);
  const list = plansOn(plans, e.iso);
  return (
    <button type="button" onClick={() => onPick?.(e.iso)}
      className="w-full text-left flex items-start justify-between gap-3 bg-slate-950 border border-slate-800 rounded-xl p-3 hover:border-slate-600">
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-medium">{fmtDate(e.iso)} · {t(WEEKDAYS[new Date(e.iso).getDay()])}</p>
        {e.holiday && (
          <p className="text-xs text-rose-300">
            {holidayName(e.holiday)}{e.holiday.days > 1 ? ' — ' + t('Day {n} of {total}', { n: e.holiday.dayNo, total: e.holiday.days }) : ''}
          </p>
        )}
        {e.sila && <p className="text-xs text-amber-300">{t('Sila day')} · {e.lunar}</p>}
        <BirthdayLines list={birthdays} iso={e.iso} />
        {investments.filter((iv) => iv.maturity === e.iso).map((iv) => (
          <p key={iv.id} className="text-xs text-emerald-300">💰 {t(iv.atMaturity === 'Auto-renew' ? '{name} renews' : '{name} matures', { name: iv.name })}</p>
        ))}
        {e.holiday && <p className="text-[11px] text-slate-500">{t('Offices and most banks closed — plan cash and errands ahead.')}</p>}
        {list.map((p) => (
          <p key={p.id} className={'text-xs ' + (p.done ? 'text-slate-500 line-through' : 'text-sky-300')}>
            • {p.time ? p.time + ' ' : ''}{p.title}
          </p>
        ))}
      </div>
      <span className="text-[11px] text-slate-400 shrink-0">
        {away === 0 ? t('Today') : away === 1 ? t('Tomorrow') : away > 1 ? t('in {n} days', { n: away }) : t('{n} days ago', { n: -away })}
      </span>
    </button>
  );
}

// =====================================================================
// Day plan: the chosen day's holiday / Sila day, its plans (tick when
// done), and a form to add one — for everyone or for one person.
// The server checks who may tick or delete (see firestore.rules.template).
// =====================================================================
export function DayPlan({ iso, data, currentUser, canManage }) {
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('');
  const [forId, setForId] = useState('');
  const h = holidayOn(iso);
  const sila = isSila(iso);
  const list = plansOn(data.plans, iso);

  const add = (text) => {
    const tt = (text ?? title).trim();
    if (!tt) return;
    actions.saveRecord('plans', {
      date: iso, time, title: tt.slice(0, 120), done: false,
      forMemberId: forId, forName: forId ? data.users.find((u) => u.id === forId)?.name || '' : '',
      createdById: currentUser.id, createdBy: currentUser.name, createdAt: Date.now()
    });
    setTitle('');
    setTime('');
  };
  const canTick = (p) => canManage || p.createdById === currentUser.id || p.forMemberId === currentUser.id;
  const canDelete = (p) => canManage || p.createdById === currentUser.id;
  const remove = (p) => window.confirm(t('Delete plan "{name}"?', { name: p.title })) && actions.deleteRecord('plans', p.id);

  return (
    <div className="bg-slate-950 border border-sky-500/30 rounded-xl p-3 space-y-2">
      <div>
        <p className="text-sm font-semibold">{t('Plan for {date}', { date: fmtDate(iso) })} · {t(WEEKDAYS[new Date(iso).getDay()])}</p>
        <p className="text-[11px] text-slate-400">{lunarLabel(iso)}</p>
        {h && <p className="text-xs text-rose-300">{holidayName(h)}</p>}
        {sila && <p className="text-xs text-amber-300">{t('Sila day')}</p>}
        <BirthdayLines list={data.birthdays} iso={iso} />
      </div>

      {sila && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-slate-400">{t('Suggested for Sila day:')}</span>
          {SILA_SUGGESTIONS.map((s) => (
            <button key={s} type="button" onClick={() => add(t(s))}
              className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">+ {t(s)}</button>
          ))}
        </div>
      )}

      {list.length === 0 && <p className="text-xs text-slate-500">{t('No plans for this day.')}</p>}
      {list.map((p) => (
        <div key={p.id} className="flex items-center justify-between gap-2 text-sm">
          <label className="flex items-start gap-2 min-w-0">
            <input type="checkbox" checked={!!p.done} disabled={!canTick(p)}
              onChange={() => actions.patchRecord('plans', p.id, { done: !p.done })} className="mt-1 accent-emerald-500" />
            <span className="min-w-0">
              <span className={p.done ? 'line-through text-slate-500' : ''}>{p.time ? p.time + ' · ' : ''}{p.title}</span>
              <span className="block text-[11px] text-slate-500">
                {p.forMemberId ? t('For {name}', { name: p.forName }) : t('Everyone')} · {t('by {name}', { name: p.createdBy })}
                {p._pending ? ' · ' + t('not uploaded yet') : ''}
              </span>
            </span>
          </label>
          {canDelete(p) && (
            <button onClick={() => remove(p)} className="p-1 text-slate-500 hover:text-rose-400 shrink-0" title={t('Delete')}><Trash2 className="w-4 h-4" /></button>
          )}
        </div>
      ))}

      <form onSubmit={(e) => { e.preventDefault(); add(); }} className="grid grid-cols-2 gap-2 pt-1">
        <input className={input + ' col-span-2'} placeholder={t('What needs doing?')} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        <input className={input} type="time" value={time} onChange={(e) => setTime(e.target.value)} title={t('Time (optional)')} />
        <select className={input} value={forId} onChange={(e) => setForId(e.target.value)}>
          <option value="">{t('Everyone')}</option>
          {data.users.map((u) => <option key={u.id} value={u.id}>{t('For {name}', { name: u.name })}</option>)}
        </select>
        <button className="col-span-2 bg-sky-500 text-slate-950 font-semibold py-2 rounded-lg text-sm">{t('Add plan')}</button>
      </form>
    </div>
  );
}

export function CalendarTab({ month, onMonth, data, currentUser, canManage }) {
  const today = todayLocal();
  const [sel, setSel] = useState(today); // the day whose plan is shown
  const [y, m] = month.split('-').map(Number);
  const first = month + '-01';
  const daysInMonth = new Date(y, m, 0).getDate();
  const last = month + '-' + String(daysInMonth).padStart(2, '0');
  const inv = data.investments || []; // deposits (Admin and Co-Admin only)
  const upcoming = useMemo(() => daysBetween(today, addDays(today, 30), data.plans, data.birthdays, inv), [today, data.plans, data.birthdays, inv]);
  const monthEvents = useMemo(() => daysBetween(first, last, data.plans, data.birthdays, inv), [first, last, data.plans, data.birthdays, inv]);
  const lead = new Date(y, m - 1, 1).getDay(); // empty boxes before the 1st (week starts Sunday)
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => month + '-' + String(i + 1).padStart(2, '0'))];
  const published = holidaysPublished(y);
  const pick = (iso) => { setSel(iso); document.getElementById('day-plan')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  return (
    <div className="grid lg:grid-cols-3 gap-5">
      {/* today, the chosen day's plan, and the next 30 days */}
      <div className="space-y-3">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-400">{t('Today')} · {fmtDate(today)}</p>
          <p className="text-sm mt-1 leading-relaxed">{lunarFull(today)}</p>
        </div>
        <div id="day-plan" className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
          <h2 className="font-semibold text-base">{t('Day plan')}</h2>
          <DayPlan iso={sel} data={data} currentUser={currentUser} canManage={canManage} />
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
          <h2 className="font-semibold text-base">{t('Coming up (next 30 days)')}</h2>
          {upcoming.length === 0 && <p className="text-xs text-slate-500">{t('Nothing in the next 30 days.')}</p>}
          {upcoming.map((e) => <EventRow key={e.iso} e={e} today={today} plans={data.plans} birthdays={data.birthdays} investments={inv} onPick={pick} />)}
        </div>
        <BirthdaysCard data={data} canManage={canManage} today={today} />
      </div>

      {/* month grid for the month chosen in the header */}
      <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        {/* big ‹ month › buttons right above the days: easy to reach with a thumb
            (the small ones in the top bar are still there) */}
        <div className="flex items-center justify-between gap-2">
          <button type="button" onClick={() => onMonth(-1)} aria-label={t('Previous month')}
            className="h-11 w-14 flex items-center justify-center rounded-xl bg-slate-950 border border-slate-700 text-slate-200"><ChevronLeft className="w-6 h-6" /></button>
          <h2 className="font-semibold text-base flex items-center gap-2"><CalendarDays className="w-4 h-4 text-emerald-400" /> {fmtMonth(month)}</h2>
          <button type="button" onClick={() => onMonth(1)} aria-label={t('Next month')}
            className="h-11 w-14 flex items-center justify-center rounded-xl bg-slate-950 border border-slate-700 text-slate-200"><ChevronRight className="w-6 h-6" /></button>
        </div>
        <p className="text-[11px] text-slate-400">{t('Tap a day to see or add plans.')}</p>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-slate-400">
          {WEEKDAYS.map((d) => <div key={d}>{t(d)}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((iso, i) => {
            if (!iso) return <div key={'e' + i} />;
            const h = holidayOn(iso), sila = isSila(iso);
            const n = plansOn(data.plans, iso).filter((p) => !p.done).length;
            const bd = birthdaysOn(data.birthdays, iso);
            return (
              <button key={iso} type="button" onClick={() => pick(iso)}
                title={[h && holidayName(h), sila && t('Sila day'), ...bd.map((b) => t('{name} — turns {age}', { name: b.name, age: b.age })), n && t('{n} plans', { n })].filter(Boolean).join(' · ')}
                className={'rounded-lg p-1 min-h-12 text-left border ' +
                  (h ? 'bg-rose-500/15 border-rose-500/40' : 'bg-slate-950 border-slate-800') +
                  (iso === today ? ' ring-2 ring-emerald-400' : '') +
                  (iso === sel ? ' outline outline-2 outline-sky-400' : '')}>
                <div className={'text-xs font-semibold ' + (h ? 'text-rose-300' : 'text-slate-200')}>{Number(iso.slice(8))}</div>
                <div className="text-[9px] text-slate-500 leading-tight">{lunarLabel(iso).split(' ')[0]}</div>
                <div className="flex items-center gap-1 mt-0.5">
                  {sila && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />}
                  {bd.length > 0 && <span className="text-[10px] leading-none">🎂</span>}
                  {inv.some((iv) => iv.maturity === iso) && <span className="text-[10px] leading-none">💰</span>}
                  {n > 0 && <span className="text-[9px] leading-none px-1 rounded bg-sky-500/30 text-sky-200">{n}</span>}
                </div>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
          <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-rose-500/40" /> {t('Public holiday')}</span>
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> {t('Sila day')}</span>
          <span className="flex items-center gap-1"><span className="text-[10px]">🎂</span> {t('Birthday')}</span>
          {inv.length > 0 && <span className="flex items-center gap-1"><span className="text-[10px]">💰</span> {t('Deposit matures')}</span>}
          <span className="flex items-center gap-1"><span className="text-[9px] px-1 rounded bg-sky-500/30 text-sky-200">2</span> {t('Plans not done')}</span>
        </div>
        {!published && (
          <Notice text={t('Public holidays for {year} have not been published yet — only Sila days are shown.', { year: y })} />
        )}
        <div className="space-y-2">
          {monthEvents.length === 0 && <p className="text-xs text-slate-500">{t('Nothing this month.')}</p>}
          {monthEvents.map((e) => <EventRow key={e.iso} e={e} today={today} plans={data.plans} birthdays={data.birthdays} investments={inv} onPick={pick} />)}
        </div>
        {published && (
          <p className="text-[11px] text-slate-500">{t('Holidays: {source}. Dates can change by official announcement.', { source: HOLIDAYS[y].source })}</p>
        )}
      </div>
    </div>
  );
}

// =====================================================================
// Family birthdays: everyone sees them; Admin / Co-Admin add or change them.
// Sorted by whose birthday comes next.
// =====================================================================
export function BirthdaysCard({ data, canManage, today }) {
  const rows = [...(data.birthdays || [])]
    .filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.birthDate || ''))
    .sort((a, b) => nextBirthday(a, today).iso.localeCompare(nextBirthday(b, today).iso));
  const away = (iso) => Math.round((new Date(iso) - new Date(today)) / 86400000);
  return (
    <RecordList
      title="Family birthdays" icon={Cake} canEdit={canManage} formatMoney={(v) => v}
      rows={rows}
      onSave={(r) => actions.saveRecord('birthdays', r)} onDelete={(r) => actions.deleteRecord('birthdays', r.id)}
      fields={[
        { key: 'name', label: 'Name', required: true },
        { key: 'birthDate', label: 'Date of birth', type: 'date', required: true }
      ]}
      extra={(b) => {
        const nx = nextBirthday(b, today);
        const d = away(nx.iso);
        return (
          <p className="text-xs text-pink-300 pt-1">
            🎂 {t('Next: {date} · turns {age} · {when}', {
              date: fmtDate(nx.iso), age: nx.age,
              when: d === 0 ? t('Today') : d === 1 ? t('Tomorrow') : t('in {n} days', { n: d })
            })}
          </p>
        );
      }}
      emptyText={t('No birthdays added yet.')}
    />
  );
}
