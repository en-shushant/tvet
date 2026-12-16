/**
 * The institute's statutory documents, and the upload widgets they use.
 *
 * The uploads live here rather than in ui/ because nothing else uses them: they
 * are shaped around this tab's storage format, where a field holds either a
 * single image or a JSON array of them.
 */
import { useState, useEffect } from 'react';
import { saveAs } from 'file-saver';
import { Btn, MdTextField } from '../../md.jsx';
import { api, instToAPI } from '../../utils/api.js';
import { safeHref } from '../../utils/safeWindow.js';
import NepaliInput from '../ui/NepaliInput.jsx';
import LetterPreview from '../shortlisting/LetterPreview.jsx';
import LetterWriter from '../letters/LetterWriter.jsx';
import FirmLettersCard from './FirmLettersCard.jsx';
import AnnexSeparatorsCard from './AnnexSeparatorsCard.jsx';
import { getCurrentFY } from '../../constants/data.js';

const ACCEPT = 'image/*';

function parseFiles(val) {
  if (!val) return [];
  try { const p = JSON.parse(val); return Array.isArray(p) ? p : [val]; }
  catch { return [val]; }
}
function filesToStore(arr) {
  if (!arr.length) return null;
  return arr.length === 1 ? arr[0] : JSON.stringify(arr);
}

// Remove white/near-white background from an image file, returns a new PNG File.
// Skips processing if the image already has transparency or has a dark background.
async function removeImageBackground(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = data.data;
      const w = canvas.width, h = canvas.height;
      // Sample corner pixel indices
      const cornerIdxs = [0, (w - 1) * 4, (h - 1) * w * 4, ((h - 1) * w + w - 1) * 4];
      // If any corner is already transparent, image already has no background — skip
      const anyTransparent = cornerIdxs.some(i => d[i + 3] < 128);
      if (anyTransparent) { URL.revokeObjectURL(url); return resolve(file); }
      const corners = cornerIdxs.map(i => [d[i], d[i + 1], d[i + 2]]);
      const bgR = Math.round(corners.reduce((s, c) => s + c[0], 0) / 4);
      const bgG = Math.round(corners.reduce((s, c) => s + c[1], 0) / 4);
      const bgB = Math.round(corners.reduce((s, c) => s + c[2], 0) / 4);
      const bgLuma = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
      const threshold = 40;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const dr = Math.abs(d[i] - bgR);
        const dg = Math.abs(d[i + 1] - bgG);
        const db = Math.abs(d[i + 2] - bgB);
        if (dr < threshold && dg < threshold && db < threshold) d[i + 3] = 0;
      }
      ctx.putImageData(data, 0, 0);
      canvas.toBlob(blob => {
        if (!blob) return reject(new Error('Canvas conversion failed'));
        resolve(new File([blob], file.name.replace(/\.[^.]+$/, '') + '.png', { type: 'image/png' }));
      }, 'image/png');
    };
    img.onerror = reject;
    img.src = url;
  });
}

// `kind` tells the server how to normalise: 'letterhead' (full-bleed A4),
// 'asset' (signature/stamp — keeps transparency), or 'document' (scanned page).
async function uploadToR2(file, token, kind = 'document') {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`/api/upload?kind=${encodeURIComponent(kind)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    if (err.error === 'blank_page') throw new Error('Blank page detected — skipped.');
    throw new Error(err.message || err.error || 'Upload failed');
  }
  const { url } = await res.json();
  return url;
}

const THUMB_SIZE = 80;

const extOf = (u) => (String(u).split('?')[0].match(/\.([a-z0-9]{2,5})$/i) || [, 'jpg'])[1].toLowerCase();
const fileName = (base, i, total, u) => `${base}${total > 1 ? ` - page ${i + 1}` : ''}.${extOf(u)}`.replace(/[\\/:*?"<>|]/g, '-');
/** Save one file under a readable name; when the host blocks reading it, open it so the browser can save it. */
async function downloadFile(url, name) {
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error('fetch');
    saveAs(await r.blob(), name);
  } catch { window.open(safeHref(url), '_blank', 'noopener'); }
}
/** Several files as one zip, named after their document. */
async function downloadZip(entries, zipName) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  let got = 0;
  await Promise.all(entries.map(async ({ url, name }) => {
    try { const r = await fetch(url); if (!r.ok) return; zip.file(name, await r.blob()); got++; } catch { /* skipped */ }
  }));
  if (!got) { entries.slice(0, 1).forEach(e => window.open(safeHref(e.url), '_blank', 'noopener')); return false; }
  saveAs(await zip.generateAsync({ type: 'blob' }), zipName);
  return true;
}

function FileThumb({ src, onRemove, onReplace, onOpen, onDownload, busy, size = THUMB_SIZE, caption }) {
  const [confirming, setConfirming] = useState(false);
  const isPdf = /\.pdf($|\?)/i.test(src);
  const act = { background:'none', border:'none', padding:'2px 4px', cursor:'pointer', display:'inline-flex', color:'var(--text2)', borderRadius:6 };
  return (
    <div style={{flexShrink:0, width:size + 12, textAlign:'left'}}>
      <a href={safeHref(src)} target="_blank" rel="noreferrer" title="Open in a new tab"
        onClick={onOpen && !isPdf ? (e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); onOpen(); }) : undefined}
        style={{display:'flex', margin:0, width:size, height: size === THUMB_SIZE ? size : Math.round(size * .75), borderRadius:10, overflow:'hidden',
          // white (not var(--bg)) so transparent signatures/stamps stay legible in dark mode
          border:'1.5px solid var(--border)', background:'#fff', alignItems:'center', justifyContent:'center',
          flexDirection:'column', textDecoration:'none', opacity: busy ? .4 : 1}}>
        {isPdf
          ? <><span className="material-icons-round" style={{fontSize:32, color:'var(--error)'}}>picture_as_pdf</span>
              <span style={{fontSize:12, fontWeight:700, color:'var(--text2)'}}>PDF</span></>
          : <img src={src} alt="" style={{width:'100%', height:'100%', objectFit:'contain', display:'block'}}/>}
      </a>
      {caption && <div title={caption} style={{fontSize:12, fontWeight:600, color:'var(--text2)', marginTop:6, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap'}}>{caption}</div>}
      <div style={{display:'flex', justifyContent:'flex-start', gap:2, marginTop:4, minHeight:24}}>
        {confirming ? (
          <>
            <span style={{fontSize:12, alignSelf:'center', color:'#c0391e', fontWeight:600}}>Remove?</span>
            <button type="button" style={{...act, color:'#c0391e', fontWeight:700, fontSize:12}} onClick={() => { onRemove(); setConfirming(false); }}>Yes</button>
            <button type="button" style={{...act, fontSize:12}} onClick={() => setConfirming(false)}>No</button>
          </>
        ) : (
          <>
            <a href={safeHref(src)} target="_blank" rel="noreferrer" title="View" aria-label="View" style={act}>
              <span className="material-icons-round" style={{fontSize:16}}>visibility</span></a>
            {onDownload && (
              <button type="button" title="Download" aria-label="Download" style={act} onClick={onDownload}>
                <span className="material-icons-round" style={{fontSize:16}}>download</span></button>
            )}
            {onReplace && (
              <label title="Replace with another file" aria-label="Replace" style={act}>
                <input type="file" accept={ACCEPT} style={{display:'none'}} disabled={busy}
                  onChange={e => { const f = e.target.files[0]; e.target.value = ''; if (f) onReplace(f); }}/>
                <span className="material-icons-round" style={{fontSize:16, cursor:'pointer'}}>swap_horiz</span>
              </label>
            )}
            {onRemove && (
              <button type="button" title="Remove" aria-label="Remove" style={act} onClick={() => setConfirming(true)}>
                <span className="material-icons-round" style={{fontSize:16}}>delete_outline</span></button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function DocMultiUpload({ label, hint, value, onChange, disabled, token, processFile, kind, onView, nameBase, size, list }) {
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState('');
  const files = parseFiles(value);

  const addFiles = async e => {
    const picked = Array.from(e.target.files); e.target.value = '';
    if (!picked.length) return;
    setErr(''); setUploading(true);
    try {
      const processed = processFile ? await Promise.all(picked.map(f => processFile(f))) : picked;
      const urls = await Promise.all(processed.map(f => uploadToR2(f, token, kind)));
      onChange(filesToStore([...files, ...urls]));
    } catch (ex) { setErr(ex.message); }
    finally { setUploading(false); }
  };
  const remove = idx => onChange(filesToStore(files.filter((_, i) => i !== idx)));
  // Swap one file for another in the same place, so the order is kept.
  const replace = async (idx, picked) => {
    setErr(''); setUploading(true);
    try {
      const f = processFile ? await processFile(picked) : picked;
      const url = await uploadToR2(f, token, kind);
      onChange(filesToStore(files.map((u, i) => (i === idx ? url : u))));
    } catch (ex) { setErr(ex.message); }
    finally { setUploading(false); }
  };

  return (
    <div style={{marginBottom:20}}>
      {label && <label style={{fontSize:13, fontWeight:600, color:'var(--text2)', display:'block', marginBottom:8}}>{label}</label>}
      <div style={{display:'flex', alignItems:'center', gap:8, flexWrap:'wrap'}}>
        {list ? files.map((src, i) => (
          <div key={i} style={{flexBasis:'100%', display:'flex', alignItems:'center', gap:12, padding:'6px 8px', border:'1px solid var(--border)', borderRadius:8}}>
            <span className="material-icons-round" style={{fontSize:22, color: /\.pdf($|\?)/i.test(src) ? 'var(--error)' : 'var(--primary)'}}>{/\.pdf($|\?)/i.test(src) ? 'picture_as_pdf' : 'image'}</span>
            <button type="button" onClick={() => onView ? onView(files, i) : window.open(safeHref(src), '_blank', 'noopener')}
              style={{flex:1, textAlign:'left', background:'none', border:'none', cursor:'pointer', fontSize:13, fontWeight:600, color:'var(--text)', padding:0}}>
              {fileName(nameBase || 'Document', i, files.length, src)}</button>
            <span style={{fontSize:11, color:'var(--text3)', textTransform:'uppercase'}}>{extOf(src)}</span>
            <button type="button" title="Download" aria-label="Download" onClick={() => downloadFile(src, fileName(nameBase || 'Document', i, files.length, src))}
              style={{background:'none', border:'none', cursor:'pointer', color:'var(--text2)', display:'inline-flex'}}><span className="material-icons-round" style={{fontSize:18}}>download</span></button>
            {!disabled && <button type="button" title="Remove" aria-label="Remove" onClick={() => remove(i)}
              style={{background:'none', border:'none', cursor:'pointer', color:'var(--text2)', display:'inline-flex'}}><span className="material-icons-round" style={{fontSize:18}}>delete_outline</span></button>}
          </div>
        )) : files.map((src, i) => (
          <FileThumb key={i} src={src} busy={uploading} size={size} caption={nameBase ? `${nameBase}${files.length > 1 ? ` · p${i + 1}` : ''}` : undefined}
            onDownload={nameBase ? () => downloadFile(src, fileName(nameBase, i, files.length, src)) : null}
            onOpen={onView ? () => onView(files, i) : null} onRemove={!disabled ? () => remove(i) : null}
            onReplace={!disabled ? (f) => replace(i, f) : null}/>
        ))}
        {!disabled && (
          <label style={{cursor: uploading ? 'wait' : 'pointer', flexShrink:0}}>
            <input type="file" accept={ACCEPT} multiple style={{display:'none'}} onChange={addFiles} disabled={uploading}/>
            <div style={{
              width: size || THUMB_SIZE, height: size ? Math.round(size * .75) : THUMB_SIZE,
              border:'1.5px dashed color-mix(in srgb,var(--primary) 55%,var(--border))', borderRadius:10,
              display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:4,
              color:'var(--primary)', background:'color-mix(in srgb,var(--primary) 5%,transparent)',
              transition:'background .15s',
            }}
              onMouseEnter={e=>e.currentTarget.style.background='color-mix(in srgb,var(--primary) 12%,transparent)'}
              onMouseLeave={e=>e.currentTarget.style.background='color-mix(in srgb,var(--primary) 5%,transparent)'}
            >
              {uploading
                ? <span style={{fontSize:12, fontWeight:600}}>Uploading…</span>
                : <>
                    <span className="material-icons-round" style={{fontSize:22}}>add_photo_alternate</span>
                    <span style={{fontSize:12, fontWeight:600, lineHeight:1}}>Add</span>
                  </>
              }
            </div>
          </label>
        )}
        {!files.length && disabled && (
          <div style={{width:THUMB_SIZE, height:THUMB_SIZE, border:'1px dashed var(--border)', borderRadius:10,
            background:'var(--bg)', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:3}}>
            <span className="material-icons-round" style={{fontSize:20, color:'var(--text3)', opacity:.4}}>image_not_supported</span>
            <span style={{fontSize:12, color:'var(--text3)'}}>None</span>
          </div>
        )}
      </div>
      {err && <div style={{fontSize:12, color:'#c0391e', marginTop:4}}>{err}</div>}
      {hint && <div style={{fontSize:12, color:'var(--text3)', marginTop:8}}>{hint}</div>}
    </div>
  );
}

/** Full-size view of one document's pages, with arrow keys and Esc. */
function DocViewer({ title, files, start, onClose }) {
  const [i, setI] = useState(start);
  const n = files.length;
  useEffect(() => {
    const k = e => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') setI(x => Math.min(n - 1, x + 1));
      else if (e.key === 'ArrowLeft') setI(x => Math.max(0, x - 1));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [n, onClose]);
  const src = files[i];
  const nav = { background:'rgba(255,255,255,.14)', color:'#fff', border:'none', borderRadius:'50%', width:44, height:44, cursor:'pointer', display:'inline-flex', alignItems:'center', justifyContent:'center' };
  return (
    <div role="dialog" aria-modal="true" aria-label={title} onClick={onClose}
      style={{position:'fixed', inset:0, background:'rgba(10,14,20,.86)', zIndex:1000, display:'flex', flexDirection:'column'}}>
      <div onClick={e => e.stopPropagation()} style={{display:'flex', alignItems:'center', gap:12, padding:'12px 20px', color:'#fff'}}>
        <div style={{fontWeight:700, fontSize:15, flex:1}}>{title}
          <span style={{fontWeight:400, opacity:.7, marginLeft:10, fontSize:13}}>Page {i + 1} of {n}</span></div>
        <button type="button" onClick={() => downloadFile(src, fileName(title.split(' · ')[0], i, n, src))}
          style={{background:'rgba(255,255,255,.16)', color:'#fff', border:'none', borderRadius:8, padding:'7px 14px', fontSize:13, fontWeight:600, cursor:'pointer', display:'inline-flex', alignItems:'center', gap:6}}>
          <span className="material-icons-round" style={{fontSize:18}}>download</span>Download</button>
        <a href={safeHref(src)} target="_blank" rel="noreferrer" style={{color:'#fff', fontSize:13}}>Open in new tab</a>
        <button type="button" aria-label="Close" onClick={onClose} style={{...nav, width:36, height:36}}>
          <span className="material-icons-round" style={{fontSize:20}}>close</span></button>
      </div>
      <div style={{flex:1, minHeight:0, display:'flex', alignItems:'center', justifyContent:'center', gap:16, padding:'0 16px 16px'}}>
        <button type="button" aria-label="Previous page" disabled={i === 0} onClick={e => { e.stopPropagation(); setI(i - 1); }} style={{...nav, opacity: i === 0 ? .3 : 1}}>
          <span className="material-icons-round">chevron_left</span></button>
        <div onClick={e => e.stopPropagation()} style={{flex:1, height:'100%', display:'flex', alignItems:'center', justifyContent:'center', minWidth:0}}>
          {/\.pdf($|\?)/i.test(src)
            ? <iframe title={title} src={safeHref(src)} style={{width:'100%', height:'100%', border:0, background:'#fff', borderRadius:8}}/>
            : <img src={src} alt={`${title}, page ${i + 1}`} style={{maxWidth:'100%', maxHeight:'100%', objectFit:'contain', background:'#fff', borderRadius:6}}/>}
        </div>
        <button type="button" aria-label="Next page" disabled={i === n - 1} onClick={e => { e.stopPropagation(); setI(i + 1); }} style={{...nav, opacity: i === n - 1 ? .3 : 1}}>
          <span className="material-icons-round">chevron_right</span></button>
      </div>
      {n > 1 && (
        <div onClick={e => e.stopPropagation()} style={{display:'flex', gap:8, justifyContent:'center', padding:'0 16px 14px', overflowX:'auto'}}>
          {files.map((f, j) => (
            <button key={j} type="button" aria-label={`Page ${j + 1}`} onClick={() => setI(j)}
              style={{flex:'0 0 auto', width:64, height:48, padding:0, borderRadius:6, overflow:'hidden', background:'#fff', cursor:'pointer',
                border: j === i ? '2px solid #fff' : '2px solid transparent', opacity: j === i ? 1 : .55}}>
              {/\.pdf($|\?)/i.test(f) ? <span className="material-icons-round" style={{color:'var(--error)'}}>picture_as_pdf</span>
                : <img src={f} alt="" style={{width:'100%', height:'100%', objectFit:'cover'}}/>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function DocImgUpload({ label, hint, value, onChange, disabled, token, processFile, kind, nameBase }) {
  return (
    <DocMultiUpload
      label={label} hint={hint} token={token} disabled={disabled}
      processFile={processFile} kind={kind} nameBase={nameBase}
      value={value ? JSON.stringify([value]) : null}
      onChange={v => {
        const arr = parseFiles(v);
        onChange(arr.length ? arr[arr.length - 1] : null);
      }}
    />
  );
}

export function DocumentsTab({ institute, token, canEdit, onUpdate, isShortlistOnly }) {
  const fromInst = (inst) => ({
    nameNp: inst.nameNp || '',
    addressNp: inst.addressNp || '',
    contactPersonNp: inst.contactPersonNp || '',
    letterhead: inst.letterhead || null,
    sign: inst.sign || null,
    stamp: inst.stamp || null,
    serviceType: inst.serviceType || 'सीपमूलक तथा व्यावसायिक तालिम कार्यक्रमहरु सञ्चालन',
    letterTopMargin: inst.letterTopMargin ?? null,
    letterBottomPadding: inst.letterBottomPadding ?? null,
    letterLrPadding: inst.letterLrPadding ?? null,
    letterStampScale: inst.letterStampScale ?? null,
    letterSignScale: inst.letterSignScale ?? null,
    ocrRegistration: inst.ocrRegistration || null,
    ocrRenewal: inst.ocrRenewal || null,
    localLevelRegistration: inst.localLevelRegistration || null,
    localLevelRenewal: inst.localLevelRenewal || null,
    vatRegistration: inst.vatRegistration || null,
    taxClearanceDoc: inst.taxClearanceDoc || null,
    vatExtension: inst.vatExtension || null,
    ctevtAffiliation: inst.ctevtAffiliation || null,
    ctevtRenewal: inst.ctevtRenewal || null,
  });

  const [fields, setFields] = useState(() => fromInst(institute));
  const [designing, setDesigning] = useState(false);
  const [writing, setWriting] = useState(false);
  /** The firm's own letter with a stand-in recipient, built from what is on screen, saved or not. */
  const sampleRow = () => ({
    institute_id: institute.id, institute_name: institute.name, institute_acronym: institute.acronym,
    institute_address: institute.address, institute_phone: institute.phone, institute_mobile: institute.mobile,
    institute_email: institute.email, institute_website: institute.website, institute_reg_no: institute.regNo,
    institute_pan: institute.pan, institute_contact: institute.contactPerson,
    institute_name_np: fields.nameNp, institute_address_np: fields.addressNp, institute_contact_np: fields.contactPersonNp,
    institute_logo: institute.logo, institute_letterhead: fields.letterhead, institute_sign: fields.sign, institute_stamp: fields.stamp,
    institute_letter_top_margin: institute.letterTopMargin, institute_letter_lr_padding: institute.letterLrPadding,
    institute_letter_bottom_padding: institute.letterBottomPadding,
    institute_letter_stamp_scale: institute.letterStampScale, institute_letter_sign_scale: institute.letterSignScale,
    institute_service_type: fields.serviceType,
    client_name_manual: 'नमूना कार्यालय', client_address_manual: 'काठमाडौं', list_addressee: 'कार्यालय प्रमुख',
    standing_list_name: 'Standing List', fy: getCurrentFY(), list_date: new Date().toISOString().slice(0, 10),
    status: 'Active', list_letter_type: 'basic',
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Re-sync from server when institute doc fields arrive (e.g. after initial load),
  // but only if the user hasn't started editing — otherwise uploads would be lost
  // when another tab's save triggers a parent re-render with a refreshed institute prop.
  useEffect(() => {
    if (!dirty) { setFields(fromInst(institute)); setSaved(false); }
  }, [institute.id, institute.ctevtAffiliation, institute.ocrRegistration]);

  // Always reset when switching to a different institute
  useEffect(() => { setFields(fromInst(institute)); setSaved(false); setDirty(false); }, [institute.id]);

  const set = (k, v) => { setSaved(false); setDirty(true); setFields(f => ({...f, [k]: v})); };

  const handleSave = async () => {
    setSaving(true); setErr('');
    try {
      // The letter design is saved from its own editor, so it is always taken from the firm as it stands now:
      // this page's copy of it can be older, and saving that would put an earlier design back.
      const layout = { letterTopMargin: institute.letterTopMargin, letterBottomPadding: institute.letterBottomPadding, letterLrPadding: institute.letterLrPadding,
                       letterStampScale: institute.letterStampScale, letterSignScale: institute.letterSignScale };
      await api('PUT', `/institutes/${institute.id}`, instToAPI({ ...institute, ...fields, ...layout }), token);
      if (onUpdate) onUpdate({ ...institute, ...fields, ...layout });
      setSaved(true); setDirty(false);
    } catch(e) { setErr(e.message); }
    finally { setSaving(false); }
  };

  const SectionTitle = ({children}) => (
    <div style={{fontWeight:700, fontSize:13, color:'var(--text2)', marginBottom:12, marginTop:20, paddingTop:16, borderTop:'1px solid var(--border)'}}>{children}</div>
  );

  const DOC_GROUPS = [
    { title: 'Company registration', docs: [
      { label: 'OCR दर्ता', sub: 'Registration', key: 'ocrRegistration' },
      { label: 'OCR नवीकरण', sub: 'Renewal', key: 'ocrRenewal' },
      { label: 'स्थानीय तह दर्ता', sub: 'Local Level Reg.', key: 'localLevelRegistration' },
      { label: 'स्थानीय तह नवीकरण', sub: 'Local Level Renewal', key: 'localLevelRenewal' } ] },
    { title: 'Tax and VAT', docs: [
      { label: 'भ्याट दर्ता', sub: 'VAT Registration', key: 'vatRegistration' },
      { label: 'कर चुक्ता', sub: 'Tax Clearance', key: 'taxClearanceDoc' },
      { label: 'भ्याट म्याद थप', sub: 'VAT Date Extension', key: 'vatExtension' } ] },
    { title: 'CTEVT', docs: [
      { label: 'CTEVT सम्बन्धन', sub: 'Affiliation', key: 'ctevtAffiliation' },
      { label: 'CTEVT नवीकरण', sub: 'Renewal', key: 'ctevtRenewal' } ] },
  ];
  const DOC_ROWS = DOC_GROUPS.flatMap(g => g.docs);
  const [view, setView] = useState(null);       // { title, files, start }
  const [docFilter, setDocFilter] = useState('all');
  const [layout, setLayout] = useState('grid');   // 'grid' | 'list'
  const [zipping, setZipping] = useState('');
  const zipDocs = async (docs, zipName) => {
    const entries = docs.flatMap(d => { const fs = parseFiles(fields[d.key]); return fs.map((url, i) => ({ url, name: `${d.sub === 'Registration' || d.sub === 'Renewal' ? d.label : d.sub}/${fileName(d.sub, i, fs.length, url)}`.replace(/\/+/g, '/') })); });
    if (!entries.length) return;
    setZipping(zipName); try { await downloadZip(entries, zipName); } finally { setZipping(''); }
  };

  return (
    <div style={{display:'flex', flexDirection:'column', gap:16}}>

      {/* ── Nepali Fields + Letter Images + Settings ── */}
      {!isShortlistOnly && <>
        <div className="card">
          <div className="section-title" style={{marginBottom:4}}>नेपाली विवरण</div>
          <div style={{fontSize:12, color:'var(--text3)', marginBottom:16}}>Used in the generated letter. Leave blank to fall back to English fields.</div>
          <div className="form-group">
            <label>संस्थाको नाम (नेपालीमा)</label>
            <NepaliInput className="tw-in" value={fields.nameNp||''} disabled={!canEdit}
              onChange={e=>set('nameNp',e.target.value)} placeholder="e.g. वर्ल्ड लिङ्क टेक्निकल ट्रेनिङ् इन्स्टिच्च्यूट प्रा.लि."/>
          </div>
          <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'0 20px'}}>
            <div className="form-group">
              <label>ठेगाना (नेपालीमा)</label>
              <NepaliInput className="tw-in" value={fields.addressNp||''} disabled={!canEdit}
                onChange={e=>set('addressNp',e.target.value)} placeholder="e.g. टोखा-१०, काठमाडौं"/>
            </div>
            <div className="form-group">
              <label>मुख्य व्यक्तिको नाम (नेपालीमा)</label>
              <NepaliInput className="tw-in" value={fields.contactPersonNp||''} disabled={!canEdit}
                onChange={e=>set('contactPersonNp',e.target.value)} placeholder="e.g. ठाकुर सुवेदी"/>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="section-title" style={{marginBottom:4}}>Letter Images</div>
          <div style={{fontSize:12, color:'var(--text3)', marginBottom:16}}>Signature and stamp are shown individually — toggle each in the Generate Letter dialog.</div>
          <DocImgUpload label="Letterhead" nameBase={`${institute.acronym || institute.name} letterhead`} hint="Stretched full-bleed to A4 behind generated letters." value={fields.letterhead} onChange={v=>set('letterhead',v)} disabled={!canEdit} token={token} kind="letterhead"/>
          <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'0 20px'}}>
            <DocImgUpload label="Authorized Signature" nameBase={`${institute.acronym || institute.name} signature`} value={fields.sign} onChange={v=>set('sign',v)} disabled={!canEdit} token={token} processFile={removeImageBackground} kind="asset"/>
            <DocImgUpload label="Stamp / Seal" nameBase={`${institute.acronym || institute.name} stamp`} value={fields.stamp} onChange={v=>set('stamp',v)} disabled={!canEdit} token={token} processFile={removeImageBackground} kind="asset"/>
          </div>
        </div>

        <FirmLettersCard institute={institute} token={token} canEdit={canEdit}/>

        <AnnexSeparatorsCard institute={institute} token={token} canEdit={canEdit}/>

        <div className="card">
          <div className="section-title" style={{marginBottom:4}}>Letter Settings</div>
          <div style={{fontSize:12, color:'var(--text3)', marginBottom:16}}>Controls the layout of the generated letter.</div>
          <div className="form-group">
            <label style={{fontSize:12, fontWeight:600, color:'var(--text3)', display:'block', marginBottom:6}} htmlFor="doc-service-type">सेवाको प्रकार (Service Type)</label>
            <input id="doc-service-type" list="service-type-list" value={fields.serviceType} onChange={e=>set('serviceType',e.target.value)} disabled={!canEdit}
              style={{width:'100%', padding:'10px 12px', borderRadius:8, border:'1px solid var(--border)', background:'var(--surface)', color:'var(--text)', fontSize:14}}/>
            <datalist id="service-type-list">
              <option value="सीपमूलक तथा व्यावसायिक तालिम कार्यक्रमहरु सञ्चालन"/>
              <option value="मालसामान आपूर्ति"/>
              <option value="परामर्श सेवा"/>
              <option value="अन्य सेवा"/>
            </datalist>
          </div>
          <div className="dt-design">
            <div className="dt-design-summary">
              <div style={{fontWeight:600, fontSize:13}}>Letter design</div>
              <div style={{fontSize:12.5, color:'var(--text2)', lineHeight:1.6}}>
                {institute.letterTopMargin == null && institute.letterBottomPadding == null && institute.letterStampScale == null && institute.letterSignScale == null
                  ? 'Not set yet: letters use the standard layout.'
                  : <>Top {institute.letterTopMargin ?? 'standard'} mm · Bottom {institute.letterBottomPadding ?? 'standard'} mm · Sides {institute.letterLrPadding ?? 'standard'} mm
                    {' · '}Stamp {Math.round((institute.letterStampScale ?? 1) * 100)}% · Signature {Math.round((institute.letterSignScale ?? 1) * 100)}%</>}
              </div>
              <div style={{fontSize:12, color:'var(--text3)'}}>
                Saved once, used by every letter this firm sends: shortlisting, experience and the letter builder. Shortlisting letters are scaled to fit one page between the margins.
              </div>
            </div>
            <Btn className="btn btn-secondary" onClick={() => setWriting(true)}>
              <span className="material-icons-round" style={{fontSize:16, verticalAlign:'middle', marginRight:4}}>edit_note</span>
              Write a letter
            </Btn>
            <Btn className="btn btn-primary" onClick={() => setDesigning(true)}>
              <span className="material-icons-round" style={{fontSize:16, verticalAlign:'middle', marginRight:4}}>tune</span>
              {canEdit ? 'Design the letter' : 'Preview the letter'}
            </Btn>
            {writing && <LetterWriter institutes={[institute]} firmId={institute.id} onClose={() => setWriting(false)} />}
          </div>
          {designing && (
            <LetterPreview sample title="Letter design" row={sampleRow()} token={token} canSave={!!canEdit}
              opts={{ includeSign: !!fields.sign, includeStamp: !!fields.stamp, includeLh: !!fields.letterhead, docs: {}, serviceType: fields.serviceType }}
              onClose={() => setDesigning(false)}
              onPdf={({ url }) => { window.open(url, '_blank', 'noopener'); }}
              onSaved={(l) => {
                const next = { letterTopMargin: l.top, letterBottomPadding: l.bottom, letterLrPadding: l.lr, letterStampScale: l.stamp, letterSignScale: l.sign };
                if (onUpdate) onUpdate({ ...institute, ...next });
              }} />
          )}
        </div>
      </>}

      {/* ── Supporting Documents ── */}
      <div className="card" style={{padding:0, overflow:'hidden', order: isShortlistOnly ? 0 : -1}}>
        {(() => {
          const count = k => parseFiles(fields[k]).length;
          const filled = DOC_ROWS.filter(d => count(d.key) > 0).length;
          const pct = Math.round(filled / DOC_ROWS.length * 100);
          const chip = (id, label) => (
            <button key={id} type="button" onClick={() => setDocFilter(id)} aria-pressed={docFilter === id}
              style={{padding:'5px 12px', borderRadius:100, fontSize:12, fontWeight:600, cursor:'pointer',
                border:'1px solid ' + (docFilter === id ? 'var(--primary)' : 'var(--border)'),
                background: docFilter === id ? 'var(--primary-light)' : 'transparent',
                color: docFilter === id ? 'var(--primary-dark)' : 'var(--text2)'}}>{label}</button>
          );
          return (
            <>
              <div style={{padding:'18px 24px', borderBottom:'1px solid var(--border)'}}>
                <div style={{display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:12}}>
                  <div>
                    <div style={{fontWeight:700, fontSize:15, color:'var(--text)'}}>Documents</div>
                    <div style={{fontSize:12, color:'var(--text3)', marginTop:2}}>
                      Scanned certificates{!isShortlistOnly && ', attached to generated letters'}. Click a page to view it full size.
                    </div>
                  </div>
                  <div style={{display:'flex', gap:6, flexWrap:'wrap', alignItems:'center'}}>
                    <div role="group" aria-label="Layout" style={{display:'inline-flex', border:'1px solid var(--border)', borderRadius:8, overflow:'hidden'}}>
                      {[['grid','grid_view','Grid'],['list','view_list','List']].map(([id, ic, lb]) => (
                        <button key={id} type="button" title={lb} aria-label={lb} aria-pressed={layout === id} onClick={() => setLayout(id)}
                          style={{border:'none', padding:'4px 8px', cursor:'pointer', display:'inline-flex', background: layout === id ? 'var(--primary-light)' : 'transparent', color: layout === id ? 'var(--primary-dark)' : 'var(--text2)'}}>
                          <span className="material-icons-round" style={{fontSize:18}}>{ic}</span></button>))}
                    </div>
                    <button type="button" disabled={!filled || !!zipping} onClick={() => zipDocs(DOC_ROWS, `${institute.acronym || institute.name} - documents.zip`)}
                      style={{padding:'5px 12px', borderRadius:100, fontSize:12, fontWeight:600, cursor: filled ? 'pointer' : 'default', border:'1px solid var(--border)', background:'transparent', color:'var(--text2)', display:'inline-flex', alignItems:'center', gap:4}}>
                      <span className="material-icons-round" style={{fontSize:15}}>folder_zip</span>{zipping.includes('documents.zip') ? 'Preparing…' : 'Download all'}</button>
                    {chip('all', `All ${DOC_ROWS.length}`)}
                    {chip('have', `Uploaded ${filled}`)}
                    {chip('missing', `Missing ${DOC_ROWS.length - filled}`)}
                  </div>
                </div>
                <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Documents uploaded"
                  style={{height:6, borderRadius:3, background:'var(--border)', marginTop:14, overflow:'hidden'}}>
                  <div style={{width:`${pct}%`, height:'100%', background: pct === 100 ? 'var(--success)' : 'var(--primary)'}}/>
                </div>
              </div>
              {DOC_GROUPS.map(g => {
                const shown = g.docs.filter(d => docFilter === 'all' || (docFilter === 'have') === (count(d.key) > 0));
                if (!shown.length) return null;
                return (
                  <div key={g.title}>
                    <div style={{padding:'10px 24px', fontSize:11, fontWeight:700, letterSpacing:'.06em', textTransform:'uppercase', color:'var(--text3)', background:'var(--bg)', borderBottom:'1px solid var(--border)', display:'flex', alignItems:'center', justifyContent:'space-between'}}>
                      <span>{g.title}</span>
                      {g.docs.some(d => count(d.key)) && (
                        <button type="button" disabled={!!zipping} onClick={() => zipDocs(g.docs, `${g.title}.zip`)}
                          style={{background:'none', border:'none', cursor:'pointer', color:'var(--primary)', fontSize:11, fontWeight:700, textTransform:'none', letterSpacing:0, display:'inline-flex', alignItems:'center', gap:4}}>
                          <span className="material-icons-round" style={{fontSize:15}}>download</span>{zipping === `${g.title}.zip` ? 'Preparing…' : 'Download folder'}</button>)}
                    </div>
                    {shown.map(doc => {
                      const n = count(doc.key);
                      return (
                        <div key={doc.key} style={{display:'flex', alignItems:'flex-start', gap:16, padding:'14px 24px', borderBottom:'1px solid var(--border)'}}>
                          <div style={{flex:'0 0 240px', minWidth:0}}>
                            <div style={{fontWeight:600, fontSize:14, color:'var(--text)'}}>{doc.label}</div>
                            <div style={{fontSize:12, color:'var(--text3)', marginTop:1}}>{doc.sub}</div>
                            <span style={{display:'inline-block', marginTop:8, fontSize:11, fontWeight:700, padding:'2px 10px', borderRadius:100,
                              background: n ? 'var(--success-light)' : 'var(--bg)', color: n ? '#0b9b85' : 'var(--text3)', border: n ? 'none' : '1px solid var(--border)'}}>
                              {n ? `${n} page${n > 1 ? 's' : ''}` : 'Missing'}</span>
                          </div>
                          <div style={{flex:1, minWidth:0}}>
                            <DocMultiUpload label="" value={fields[doc.key]} onChange={v=>set(doc.key,v)} disabled={!canEdit} token={token}
                              nameBase={doc.sub === 'Registration' || doc.sub === 'Renewal' ? `${doc.label} ${doc.sub}` : doc.sub}
                              size={layout === 'grid' ? 150 : undefined} list={layout === 'list'}
                              onView={(files, start) => setView({ title: `${doc.label} · ${doc.sub}`, files, start })}/>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </>
          );
        })()}
        {view && <DocViewer title={view.title} files={view.files} start={view.start} onClose={() => setView(null)}/>}

        {/* Save footer */}
        {canEdit && (
          <div style={{padding:'16px 24px', borderTop:'1px solid var(--border)', background:'var(--bg)', display:'flex', alignItems:'center', gap:12}}>
            <Btn className="btn btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving…' : 'Save documents'}
            </Btn>
            {saved && <span style={{fontSize:12, color:'var(--success)', fontWeight:500}}><span className="material-icons-round" style={{fontSize:13, verticalAlign:'middle', marginRight:3}}>check</span>Saved</span>}
            {err  && <span style={{fontSize:12, color:'var(--error)'}}>{err}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
