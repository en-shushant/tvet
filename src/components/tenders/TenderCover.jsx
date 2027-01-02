import { clientNameLines } from '../../utils/clientName.js';
import { useEffect, useRef, useState } from 'react';
import CoverOptions from '../CoverOptions.jsx';
import { api, normInst } from '../../utils/api.js';
import { toDataUrl } from '../../reports/coverPage.js';

/**
 * The cover page of this bidder's EOI/RFP, chosen here with a live preview. The choices are kept on
 * the bidder (settings.cover) and the report builder starts from them when the document is built.
 */
export default function TenderCover({ tender, bidder, token, canWrite }) {
  const [firms, setFirms] = useState(null);
  const [view, setView] = useState(null);
  const [assets, setAssets] = useState({ logos: {}, crest: '' });
  const [value, setValue] = useState(bidder.settings?.cover || {});
  const first = useRef(true);
  const ids = (bidder.firms || []).map(f => f.institute_id).join(',');

  useEffect(() => {
    let live = true;
    (async () => {
      const [insts, pack, clients] = await Promise.all([
        Promise.all((bidder.firms || []).map(f => api('GET', `/institutes/${f.institute_id}`, null, token).then(normInst).catch(() => null))),
        api('GET', `/tenders/${tender.id}/cv?bidder_id=${bidder.id}`, null, token).catch(() => null),
        api('GET', '/clients', null, token).catch(() => []),
      ]);
      if (!live) return;
      const list = insts.filter(Boolean);
      const t = pack?.tender || {};
      const c = (clients || []).find(x => String(x.id) === String(t.client_id));
      const logo = c ? (c.useGonLogo ? '' : c.logo || '') : '';
      setView({
        title: t.title || tender.title, applicant: t.institute_name || bidder.display_name, reference: t.reference_no, stage: t.stage || tender.stage,
        submissionDate: t.submission_date, submissionTime: t.submission_time, trades: t.trades || [],
        client: { fullName: clientNameLines(t.client_name_lines).join(', ') || c?.fullName || t.client_name_manual || '', nameLines: clientNameLines(t.client_name_lines), topLines: [t.letter_top_1, t.letter_top_2].filter(Boolean), bottomLines: [t.letter_bottom_1, t.letter_bottom_2].filter(Boolean), gon: !!c?.useGonLogo, address: t.client_address || c?.address || '', phone: t.client_phone || c?.phone || '',
                  fax: t.client_fax || c?.fax || '', email: t.client_email || c?.email || '', logo },
      });
      setFirms(list.map(inst => ({ inst, exps: [] })));
      const logos = await Promise.all(list.filter(i => i.logo).map(async i => [i.id, await toDataUrl(i.logo)]));
      const crest = await toDataUrl(logo);
      if (live) setAssets({ logos: Object.fromEntries(logos), crest: crest || '' });
    })();
    return () => { live = false; };
  }, [tender.id, bidder.id, ids, token]);

  // Keep the choice: shortly after the last change, so typing is not a request per key.
  useEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    if (!canWrite) return undefined;
    const t = setTimeout(async () => {
      try {
        const r = await api('PUT', `/tenders/${tender.id}/bidders/${bidder.id}/settings`, { cover: value, coverOnly: true }, token);
        bidder.settings = r.settings;
      } catch { /* the next change tries again */ }
    }, 700);
    return () => clearTimeout(t);
  }, [value]);

  /** The design picked for this bid becomes the lead firm's own, so its next cover starts from it. */
  const keepAsFirmDesign = async (design) => {
    const lead = firms?.[0]?.inst;
    if (!lead?.id) return '';
    const style = { ...(typeof lead.coverStyle === 'string' ? JSON.parse(lead.coverStyle || '{}') : (lead.coverStyle || {})), ...design };
    try {
      await api('PUT', `/institutes/${lead.id}/cover-style`, { style }, token);
      lead.coverStyle = style;
      return `Kept as ${lead.acronym || lead.name}’s standard design.`;
    } catch { return 'Could not keep it: you are not assigned to that firm.'; }
  };
  if (!firms || !view) return null;
  return (
    <div style={{ margin: '10px 0' }}>
      <CoverOptions value={value} onChange={setValue} firms={firms} tender={view} assets={assets} startOpen onKeepFirm={canWrite ? keepAsFirmDesign : null} />
    </div>
  );
}
