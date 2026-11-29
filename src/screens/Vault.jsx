// =====================================================================
// Vault.jsx — Documents tab: IDs & passports register and the documents list.
// (Moved out of App.jsx unchanged; see App.jsx for how the screens fit.)
// =====================================================================
import React, { useState } from 'react';
import { Camera, Trash2, FileText, ScanLine, IdCard } from 'lucide-react';
import { actions } from '../lib/sync.js';
import { todayLocal, fmtDate, daysUntil } from '../lib/data.js';
import { readText, parseDocument } from '../lib/ocr.js';
import { t } from '../lib/i18n.js';
import RecordList from '../components/RecordList.jsx';
import { input } from '../ui/shared.jsx';

// =====================================================================
// National IDs and passports (sensitive). Admin / Co-Admin see everyone's;
// a member sees only documents linked to their own account; the server
// enforces this (firestore.rules.template). Numbers stay hidden (••••1234)
// until someone taps the eye. No photos are stored.
// =====================================================================
export function IdDocsCard({ data, canManage }) {
  const docs = [...(data.idDocs || [])].sort((a, b) =>
    (a.personName || '').localeCompare(b.personName || '') || (a.docType || '').localeCompare(b.docType || ''));
  const people = [{ value: '', label: t('Not linked to an account') }, ...data.users.map((u) => ({ value: u.id, label: u.name }))];
  // Valid / renew soon (within 6 months) / expired, from the expiry date.
  const status = (d) => {
    const days = daysUntil(d.expiryDate);
    if (days === null) return null;
    if (days < 0) return { tone: 'bg-rose-500/15 text-rose-300 border-rose-500/30', text: t('Expired on {date}', { date: fmtDate(d.expiryDate) }) };
    if (days <= 180) return { tone: 'bg-amber-500/15 text-amber-300 border-amber-500/30', text: t('Renew soon — expires in {n} days', { n: days }) };
    return { tone: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', text: t('Valid until {date}', { date: fmtDate(d.expiryDate) }) };
  };
  const renewSoon = docs.filter((d) => { const n = daysUntil(d.expiryDate); return n !== null && n <= 180; }).length;
  return (
    <RecordList
      title="IDs & Passports" icon={IdCard} canEdit={canManage} formatMoney={(v) => v}
      rows={docs}
      onSave={(r) => actions.saveRecord('idDocs', { memberId: '', ...r })}
      onDelete={(r) => actions.deleteRecord('idDocs', r.id)}
      summary={
        <p className="text-[11px] text-slate-400">
          {canManage ? t('Private: only the Admin and Co-Admin see everyone\'s documents; each person sees only their own. Numbers stay hidden until tapped.')
            : t('Only your own documents are shown here.')}
          {renewSoon > 0 && <span className="text-amber-300"> {t('{n} to renew within 6 months.', { n: renewSoon })}</span>}
        </p>
      }
      fields={[
        { key: 'personName', label: 'Person', required: true },
        { key: 'docType', label: 'Document', type: 'select', options: ['National ID', 'Passport'] },
        { key: 'number', label: 'Document number', type: 'secret', required: true },
        { key: 'memberId', label: 'Linked account', type: 'select', options: people },
        { key: 'issueDate', label: 'Issue date', type: 'date' },
        { key: 'expiryDate', label: 'Expiry date', type: 'date' },
        { key: 'issuedBy', label: 'Issued by / place' },
        { key: 'notes', label: 'Notes', wide: true }
      ]}
      extra={(d) => {
        const st = status(d);
        return st && <p className={'inline-block text-[11px] px-2 py-0.5 rounded-full border ' + st.tone}>{st.text}</p>;
      }}
      emptyText={canManage ? t('No documents recorded yet.') : t('No documents linked to your account.')}
    />
  );
}

// =====================================================================
// Documents tab. The photo is only READ for text — it is not stored, so
// keep the original. Items start "Not checked" until a manager confirms them.
// =====================================================================
export function VaultTab({ data, currentUser, canManage }) {
  const [title, setTitle] = useState('');
  const [cat, setCat] = useState('Road Tax');
  const [ref, setRef] = useState('');
  const [ocr, setOcr] = useState({ busy: false, msg: '' });

  const scan = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setOcr({ busy: true, msg: t('Reading document…') });
    try {
      const d = parseDocument(await readText(file));
      setTitle(d.title);
      if (d.plate) setCat('Road Tax');
      setRef(d.ref);
      setOcr({ busy: false, msg: (d.plate ? t('Plate {plate}. ', { plate: d.plate }) : '') + (d.ref ? t('Ref {ref}. ', { ref: d.ref }) : t('No reference found. ')) + t('Check before saving.') });
    } catch {
      setOcr({ busy: false, msg: t('Could not read the photo — please type it in.') });
    }
  };

  const save = (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    actions.saveRecord('vaultItems', { title: title.trim(), category: cat, date: todayLocal(), ref: ref.trim(),
      uploadedBy: currentUser.name, uploadedById: currentUser.id, verified: false, verifiedBy: '' });
    setTitle(''); setRef(''); setOcr({ busy: false, msg: '' });
  };

  const toggleChecked = (it) =>
    actions.patchRecord('vaultItems', it.id, { verified: !it.verified, verifiedBy: !it.verified ? currentUser.name + ' ' + fmtDate(todayLocal()) : '' });
  const remove = (it) => window.confirm(t('Delete "{name}"?', { name: it.title })) && actions.deleteRecord('vaultItems', it.id);

  return (
    <div className="space-y-5">
    <IdDocsCard data={data} canManage={canManage} />
    <div className="grid lg:grid-cols-3 gap-5">
      <form onSubmit={save} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 h-fit">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-base flex items-center gap-2"><Camera className="w-4 h-4 text-emerald-400" /> {t('Add document')}</h2>
          <label className="cursor-pointer inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30">
            <ScanLine className="w-3.5 h-3.5" /> {ocr.busy ? t('Reading…') : t('Scan photo')}
            <input type="file" accept="image/*" onChange={scan} disabled={ocr.busy} className="hidden" />
          </label>
        </div>
        {ocr.msg && <p className="text-[11px] text-sky-300 bg-sky-500/10 border border-sky-500/20 rounded-lg px-2.5 py-1.5">{ocr.msg}</p>}
        <input className={input} placeholder={t('Title (e.g. Road tax sticker 2AB-1234)')} value={title} onChange={(e) => setTitle(e.target.value)} />
        <select className={input} value={cat} onChange={(e) => setCat(e.target.value)}>
          {['Road Tax', 'Insurance', 'Property Deed / Tax', 'Vehicle Registration', 'Other'].map((c) => <option key={c} value={c}>{t(c)}</option>)}
        </select>
        <input className={input} placeholder={t('Receipt / policy reference (optional)')} value={ref} onChange={(e) => setRef(e.target.value)} />
        <button className="w-full bg-emerald-500 text-slate-950 font-semibold py-2.5 rounded-xl text-sm">{t('Save')}</button>
        <p className="text-[11px] text-slate-500">{t('The photo is read for text only and is not saved — keep the original document.')}</p>
      </form>
      <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
        <h2 className="font-semibold text-base mb-2">{t('Receipts, stickers & policies')}</h2>
        {data.vaultItems.length === 0 && <p className="text-xs text-slate-500">{t('Nothing recorded yet.')}</p>}
        {data.vaultItems.map((it) => (
          <div key={it.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <FileText className="w-5 h-5 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <p className="font-medium text-sm truncate">{it.title}</p>
                <p className="text-xs text-slate-400">{t(it.category)} · {t('Ref: {ref}', { ref: it.ref || t('not recorded') })} · {it.uploadedBy} · {fmtDate(it.date)}</p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button onClick={canManage ? () => toggleChecked(it) : undefined} disabled={!canManage}
                title={it.verified ? t('Checked by {name}', { name: it.verifiedBy }) : canManage ? t('Tap after checking the original') : ''}
                className={'text-xs px-2.5 py-1 rounded-full ' + (it.verified ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400')}>
                {it.verified ? t('Checked') : t('Not checked')}
              </button>
              {(canManage || it.uploadedById === currentUser.id) && (
                <button onClick={() => remove(it)} className="p-1 text-slate-500 hover:text-rose-400"><Trash2 className="w-4 h-4" /></button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
    </div>
  );
}
