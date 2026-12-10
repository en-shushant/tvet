import { useEffect, useMemo, useState } from 'react';
import { Btn } from '../../md.jsx';
import { api } from '../../utils/api.js';
import cv from '../../reports/cv.jsx';
import { formatCvDate } from '../../reports/cvDate.js';

const safe = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 80);
const toBase64 = (blob) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1]);
  r.onerror = () => rej(new Error('Could not read the built file.'));
  r.readAsDataURL(blob);
});

/**
 * The bidder's team one person at a time: the CV as it will print, the experience letters each of
 * their firms issues for it, and a button to save either as the final file on the tender.
 */
export default function CvPeople({ tender, bidder, token, signing, docs = [], canWrite, onSaved, renderSaved }) {
  const [pack, setPack] = useState(null);
  const [view, setView] = useState({});      // person index -> 'cv' | 'letters'
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const team = (tender.people || []).filter(p => p.bidder_id === bidder.id).length;

  useEffect(() => {
    let live = true;
    setPack(null);
    api('GET', `/tenders/${tender.id}/cv?bidder_id=${bidder.id}`, null, token)
      .then(r => { if (live) setPack(r); }).catch(e => { if (live) { setPack({ cvs: [] }); setErr(e.message || 'Could not load the CVs.'); } });
    return () => { live = false; };
  }, [tender.id, bidder.id, team, token]);

  const dated = useMemo(() => pack && pack.tender
    ? { ...pack, tender: { ...pack.tender, cv_date: formatCvDate(signing.date, signing.style) } } : pack, [pack, signing.date, signing.style]);

  if (!dated) return <p className="tw-hint">Loading the CVs…</p>;
  if (!dated.cvs.length) return null;

  const one = (i) => ({ ...dated, cvs: [dated.cvs[i]] });
  const savedAs = (name, kind) => docs.find(d => d.bidder_id === bidder.id && d.kind === kind && d.file_name === name);

  const saveFile = async (i, kind) => {
    const c = dated.cvs[i];
    const name = `${safe(c.person.full_name)} - ${kind === 'CV' ? 'CV' : 'Experience letters'}.docx`;
    setBusy(`${i}:${kind}`); setErr('');
    try {
      const built = await cv.downloadDOCX(one(i), kind === 'CV' ? { letters: false, capture: true, fileName: name } : { only: 'letters', capture: true, fileName: name });
      await api('POST', `/tenders/${tender.id}/documents`, { bidder_id: bidder.id, kind, file_name: name, file_data: await toBase64(built.blob) }, token);
      await onSaved?.();
    } catch (e) { setErr(e.message || 'Could not save it.'); } finally { setBusy(''); }
  };

  return (
    <section className="tw-pack" aria-label="CVs person by person" style={{ marginTop: 14 }}>
      <div className="tw-section-head" style={{ marginBottom: 8 }}>
        <h3 className="tw-section-title" style={{ fontWeight: 600 }}>Person by person</h3>
        <span className="tw-hint">Each CV as it will print, with the experience letters behind it. Save the final ones to the tender.</span>
      </div>
      {err && <p className="tw-hint" role="alert" style={{ color: 'var(--red)' }}>{err}</p>}
      {dated.cvs.map((c, i) => {
        const nLetters = (c.letters || []).length;
        const mode = view[i] === 'letters' && nLetters ? 'letters' : 'cv';
        const html = cv.buildPrintHTML(one(i), mode === 'letters' ? { only: 'letters' } : { letters: false });
        const cvName = `${safe(c.person.full_name)} - CV.docx`, lName = `${safe(c.person.full_name)} - Experience letters.docx`;
        return (
          <details key={c.person.id ?? i} className="lt-card" open={i === 0}>
            <summary>
              <span className="lt-name">{c.person.full_name}</span>
              <span className="tw-hint" style={{ fontWeight: 400 }}>{c.proposed_position || ''}</span>
              {savedAs(cvName, 'CV') && <span className="lt-chip is-ok">CV saved</span>}
              {savedAs(lName, 'Experience letters') && <span className="lt-chip is-ok">Letters saved</span>}
            </summary>
            <div className="lt-body">
              <div className="lt-edit">
                <div className="tw-seg" role="group" aria-label="What to preview">
                  <button type="button" aria-pressed={mode === 'cv'} onClick={() => setView(v => ({ ...v, [i]: 'cv' }))}>CV</button>
                  <button type="button" aria-pressed={mode === 'letters'} disabled={!nLetters} onClick={() => setView(v => ({ ...v, [i]: 'letters' }))}>
                    Experience letters{nLetters ? ` (${nLetters})` : ''}</button>
                </div>
                <p className="tw-hint" style={{ margin: '8px 0 0' }}>
                  {mode === 'letters'
                    ? 'One letter from each of our firms this person worked for, stating what the CV states.'
                    : 'Dated with the CV date chosen above.'}
                </p>
                {canWrite && (
                  <div className="lt-actions">
                    <Btn disabled={!!busy} onClick={() => saveFile(i, 'CV')}>{busy === `${i}:CV` ? 'Saving…' : savedAs(cvName, 'CV') ? 'Save the CV again' : 'Save final CV'}</Btn>
                    {nLetters > 0 && <Btn variant="tonal" disabled={!!busy} onClick={() => saveFile(i, 'Experience letters')}>
                      {busy === `${i}:Experience letters` ? 'Saving…' : savedAs(lName, 'Experience letters') ? 'Save the letters again' : 'Save experience letters'}</Btn>}
                  </div>
                )}
              </div>
              <div className="lt-page">
                <iframe title={`Preview of ${c.person.full_name}`} srcDoc={html}
                  style={{ width: 794, height: 1123, border: 0, transform: 'scale(.705)', transformOrigin: 'top left', background: '#fff' }} />
              </div>
            </div>
          </details>
        );
      })}
      {renderSaved?.('CV')}
      {renderSaved?.('Experience letters')}
    </section>
  );
}
