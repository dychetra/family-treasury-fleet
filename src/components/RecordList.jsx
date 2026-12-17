// =====================================================================
// RecordList — one reusable "list with add / edit / delete" block.
// Fleet, Insurance, Investments, Property and Trips all use it; each just
// describes its fields. This replaces the old read-only cards that only
// ever showed the sample data written into the code.
// =====================================================================
import React, { useState } from 'react';
import { Plus, Pencil, Trash2, X, Eye, EyeOff } from 'lucide-react';
import { fmtDate } from '../lib/data.js';
import { t } from '../lib/i18n.js';
import { isHidden, MASK } from '../lib/privacy.js';

// field = { key, label, type: 'text'|'number'|'usd'|'date'|'select'|'secret', options, required, wide, money }
// money: true = a plain number that is an amount, hidden when "Hide amounts" is on.
// options: plain strings (saved in English, shown translated) or { value, label }
//          when what is saved differs from what is shown (e.g. a person's id).
// when: optional (record) => true/false: the box is only for some records (e.g. stocks);
//       where it does not apply it is not shown, and saved empty.
// labelFor: optional (record) => another label for some records (already translated).
// upper: true = saved in capital letters without spaces around it (e.g. a stock symbol).
// 'secret': shown as •••• plus the last 4 characters until someone taps the eye.
const optValue = (o) => (typeof o === 'object' ? o.value : o);
const applies = (f, r) => !f.when || f.when(r);
const labelOf = (f, r) => (f.labelFor && f.labelFor(r)) || t(f.label);
const optLabel = (o) => (typeof o === 'object' ? o.label : t(o));
const mask = (v) => { const s = String(v); return s.length <= 4 ? '••••' : '••••' + s.slice(-4); };
export default function RecordList({
  title,
  icon: Icon,
  fields,
  rows,
  onSave, // save one record (new if it has no id)
  onDelete, // delete one record
  canEdit,
  formatMoney,
  extra, // optional: (row) => extra buttons/info under a card
  summary, // optional: element shown under the title
  footer, // optional: element shown below the list (e.g. charts)
  preview, // optional: (draft) => a line worked out from what is typed in the form, shown above Save
  emptyText
}) {
  // private fields (e.g. a car's value) are only shown to those who can edit the list
  if (!canEdit) fields = fields.filter((f) => !f.private);
  const [draft, setDraft] = useState(null); // the record being added/edited, or null
  const [shown, setShown] = useState({}); // which secret values are revealed: { 'rowId:key': true }

  const blank = () => Object.fromEntries(fields.map((f) => [f.key, f.type === 'select' ? optValue(f.options[0]) : '']));

  // Show one value in the right format.
  const show = (f, v) => {
    if (v === '' || v === null || v === undefined) return '—';
    if (f.money && isHidden()) return MASK;
    if (f.type === 'usd') return formatMoney(Number(v));
    if (f.type === 'number') return Number(v).toLocaleString();
    if (f.type === 'date') return fmtDate(v);
    if (f.type === 'select') { const o = f.options.find((x) => optValue(x) === v); return o ? optLabel(o) : t(String(v)); }
    return String(v);
  };

  const save = (e) => {
    e.preventDefault();
    // Number fields are stored as numbers, not text.
    const clean = { ...draft };
    for (const f of fields) {
      if (!applies(f, draft)) { clean[f.key] = ''; continue; }
      if (f.upper) clean[f.key] = String(clean[f.key] ?? '').trim().toUpperCase();
      if ((f.type === 'number' || f.type === 'usd') && clean[f.key] !== '') clean[f.key] = Number(clean[f.key]);
    }
    if (fields.some((f) => f.required && applies(f, draft) && String(clean[f.key] ?? '').trim() === '')) return;
    onSave(clean);
    setDraft(null);
  };

  const remove = (row) => {
    const name = row[fields[0].key] || '';
    if (window.confirm(t('Delete "{name}"? This cannot be undone.', { name }))) {
      onDelete(row);
    }
  };

  const [main, sub, ...rest] = fields;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-base flex items-center gap-2">
          {Icon && <Icon className="w-5 h-5 text-emerald-400" />} {t(title)}
        </h2>
        {canEdit && !draft && (
          <button
            onClick={() => setDraft(blank())}
            className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold"
          >
            <Plus className="w-3.5 h-3.5" /> {t('Add')}
          </button>
        )}
      </div>
      {summary}

      {/* Add / edit form */}
      {draft && (
        <form onSubmit={save} className="bg-slate-950 border border-emerald-500/40 rounded-xl p-3 grid grid-cols-2 gap-2">
          {fields.filter((f) => applies(f, draft)).map((f) => (
            <label key={f.key} className={'text-[11px] text-slate-400 ' + (f.wide ? 'col-span-2' : '')}>
              {labelOf(f, draft)}
              {f.required && ' *'}
              {f.type === 'select' ? (
                <select
                  value={draft[f.key] ?? ''}
                  onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                  className="mt-0.5 w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-sm text-slate-100"
                >
                  {f.options.map((o) => (
                    <option key={optValue(o)} value={optValue(o)}>{optLabel(o)}</option>
                  ))}
                  {/* a value saved before the list existed (e.g. a bank typed by hand) stays selectable */}
                  {draft[f.key] && !f.options.some((o) => optValue(o) === draft[f.key]) && <option value={draft[f.key]}>{draft[f.key]}</option>}
                </select>
              ) : (
                <input
                  autoComplete={f.type === 'secret' ? 'off' : undefined}
                  type={f.type === 'usd' || f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                  step="any"
                  value={draft[f.key] ?? ''}
                  onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                  className="mt-0.5 w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-sm text-slate-100"
                />
              )}
            </label>
          ))}
          {preview && <div className="col-span-2">{preview(draft)}</div>}
          <div className="col-span-2 flex gap-2 pt-1">
            <button type="submit" className="flex-1 bg-emerald-500 text-slate-950 font-semibold py-2 rounded-lg text-sm">
              {t('Save')}
            </button>
            <button type="button" onClick={() => setDraft(null)} className="px-3 py-2 rounded-lg text-sm bg-slate-800">
              <X className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      {/* The list itself */}
      {rows.length === 0 && !draft && <p className="text-xs text-slate-500">{emptyText || t('Nothing recorded yet.')}</p>}
      <div className="grid md:grid-cols-2 gap-3">
        {rows.map((r) => (
          <div key={r.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold text-sm">
                  {show(main, r[main.key])}
                  {r._pending && <span className="ml-2 text-[10px] text-amber-300">{t('not uploaded yet')}</span>}
                </h3>
                {sub && <p className="text-xs text-slate-400">{t(sub.label)}: {show(sub, r[sub.key])}</p>}
              </div>
              {canEdit && (
                <div className="flex gap-1 shrink-0">
                  <button onClick={() => setDraft({ ...r })} className="p-1 text-slate-500 hover:text-sky-400" title={t('Edit')}>
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button onClick={() => remove(r)} className="p-1 text-slate-500 hover:text-rose-400" title={t('Delete')}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
            <dl className="text-xs grid grid-cols-2 gap-x-3 gap-y-0.5">
              {rest.filter((f) => applies(f, r)).map((f) => (
                <React.Fragment key={f.key}>
                  <dt className="text-slate-500">{labelOf(f, r)}</dt>
                  <dd className="text-slate-300 text-right break-words">
                    {f.type === 'secret' && r[f.key] ? (
                      <button type="button" onClick={() => setShown((s) => ({ ...s, [r.id + ':' + f.key]: !s[r.id + ':' + f.key] }))}
                        className="inline-flex items-center gap-1 font-mono" title={t('Show / hide')}>
                        {shown[r.id + ':' + f.key] ? String(r[f.key]) : mask(r[f.key])}
                        {shown[r.id + ':' + f.key] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    ) : show(f, r[f.key])}
                  </dd>
                </React.Fragment>
              ))}
            </dl>
            {extra && extra(r)}
          </div>
        ))}
      </div>
      {footer}
    </div>
  );
}
