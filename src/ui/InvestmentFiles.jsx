// =====================================================================
// InvestmentFiles.jsx — under each investment: its files and photos
// (the certificate, a bond confirmation ...), and "Add file or photo".
// A photo is shrunk before saving; a PDF is kept as it is (limit about
// 700 KB). Tap a name to open it; the bin removes it.
// While amounts are hidden on this screen the files stay closed too —
// a certificate shows the amount.
// =====================================================================
import React, { useEffect, useState } from 'react';
import { Paperclip, FileText, Image as ImageIcon, Trash2, X } from 'lucide-react';
import { t } from '../lib/i18n.js';
import { actions } from '../lib/sync.js';
import { smallPhoto } from '../lib/photo.js';
import { fileKind, refusal, shownName, PHOTO_MAX_CHARS, PDF_HEAD } from '../lib/invFiles.js';

// Read a file as "data:...;base64,..." text.
const asDataText = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(file);
});

// One file, full screen. Loaded from the server only now.
function FileViewer({ f, onClose }) {
  const [state, setState] = useState({ busy: true, data: null, url: '' });
  useEffect(() => {
    let live = true, url = '';
    actions.getInvestmentFile(f.id).then(async (data) => {
      if (!live) return;
      // a PDF is opened by the phone's own PDF viewer, through a temporary link
      if (data && f.kind === 'pdf') url = URL.createObjectURL(await (await fetch(data)).blob());
      if (live) setState({ busy: false, data, url });
    }).catch(() => live && setState({ busy: false, data: null, url: '' }));
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [f.id, f.kind]);
  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex flex-col items-center justify-center p-4" onClick={onClose}>
      <div className="w-full max-w-md flex items-center justify-between text-sm text-slate-200 mb-2">
        <span className="truncate">{f.name}</span>
        <button type="button" onClick={onClose} className="p-1" title={t('Close')}><X className="w-5 h-5" /></button>
      </div>
      {state.busy ? <p className="text-slate-400 text-sm">{t('Loading…')}</p>
        : !state.data ? <p className="text-slate-400 text-sm">{t('File not available (no signal, or it was removed).')}</p>
        : f.kind === 'pdf'
          ? <a href={state.url} target="_blank" rel="noreferrer" download={f.name} onClick={(e) => e.stopPropagation()}
              className="bg-emerald-500 text-slate-950 font-semibold rounded-lg px-4 py-2 text-sm">{t('Open PDF')}</a>
          : <img src={state.data} alt={f.name} className="max-h-[80vh] max-w-full rounded-lg bg-white" />}
    </div>
  );
}

export function InvestmentFiles({ inv, currentUser, locked }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [viewing, setViewing] = useState(null);
  const files = inv.files || [];

  const add = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // so the same file can be chosen again
    if (!file) return;
    const no = refusal(file, files.length);
    if (no) { setProblem(no); return; }
    setProblem('');
    setBusy(true);
    try {
      const kind = fileKind(file);
      let data;
      if (kind === 'pdf') {
        const text = await asDataText(file);
        data = PDF_HEAD + text.slice(text.indexOf(',') + 1);
      } else {
        // sharper than a receipt copy: a certificate has small print
        data = await smallPhoto(file, { maxSide: 1800, maxChars: PHOTO_MAX_CHARS, qualities: [0.8, 0.65, 0.5] });
      }
      if (!data) { setProblem('Could not read this photo. Try another one.'); return; }
      const ok = await actions.addInvestmentFile(inv, { name: shownName(file, kind), kind, data }, currentUser);
      if (!ok) setProblem('Could not save the file. Check the signal and try again.');
    } catch {
      setProblem('Could not read this photo. Try another one.');
    } finally {
      setBusy(false);
    }
  };
  const remove = (f) => window.confirm(t('Remove the file "{name}"?', { name: f.name })) && actions.removeInvestmentFile(inv, f);

  return (
    <div className="text-[11px] border-t border-slate-800 pt-1.5 mt-1.5 space-y-1" data-inv-files>
      {files.map((f) => (
        <div key={f.id} className="flex items-center gap-1">
          <button type="button" disabled={locked} onClick={() => setViewing(f)}
            className={'flex-1 min-w-0 flex items-center gap-1.5 text-left ' + (locked ? 'text-slate-500' : 'text-sky-300')}>
            {f.kind === 'pdf' ? <FileText className="w-3.5 h-3.5 shrink-0" /> : <ImageIcon className="w-3.5 h-3.5 shrink-0" />}
            <span className="truncate">{f.name}</span>
          </button>
          <button type="button" onClick={() => remove(f)} className="p-1 text-slate-500" title={t('Remove')}><Trash2 className="w-3.5 h-3.5" /></button>
        </div>
      ))}
      {locked && files.length > 0 && <p className="text-slate-500">{t('Show the amounts to open the files.')}</p>}
      <label className={'inline-flex items-center gap-1.5 text-slate-300 border border-slate-700 rounded-lg px-2 py-1 cursor-pointer ' + (busy ? 'opacity-50' : '')}>
        <Paperclip className="w-3.5 h-3.5" /> {busy ? t('Saving…') : t('Add file or photo')}
        <input type="file" accept="image/*,application/pdf" onChange={add} disabled={busy} className="hidden" />
      </label>
      {problem && <p className="text-amber-300" role="alert">{t(problem)}</p>}
      {viewing && <FileViewer f={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
