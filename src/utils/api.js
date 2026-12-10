import { servicesTemplateIdOf } from './specificTemplates.js';
import { OCCUPATIONS } from '../constants/data.js';
import { getPass, clearPass } from './maintenance.js';

// API base URL — reads from localStorage so self-hosted users can point at their own backend.
export const API_URL_KEY = 'tvettrack_api_url';
export function getApiBase() {
  try {
    const custom = localStorage.getItem(API_URL_KEY);
    if (custom && custom.trim()) return custom.replace(/\/+$/, '');
  } catch {}
  return ''; // empty = use relative '/api'
}
export const API_BASE_PATH = '/api';

export async function api(method, path, body, token, _retry = 0) {
  const base = getApiBase();
  const url = (base || '') + API_BASE_PATH + path;
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const maintPass = getPass()?.pass;
  if (maintPass) headers['X-Maintenance-Pass'] = maintPass;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      // GETs revalidate (the server answers 304 for the lists it tags); everything else is never stored.
      cache: method === 'GET' ? 'no-cache' : 'no-store',
    });
  } catch(fetchErr) {
    if (_retry < 2) {
      await new Promise(r => setTimeout(r, 300 * (_retry + 1)));
      return api(method, path, body, token, _retry + 1);
    }
    throw new Error('Network error — could not reach server. Check your internet connection.');
  }
  if (!res.ok) {
    // Every failure has to carry a message. Over HTTP/2 res.statusText is
    // always the empty string, so a response our API did not write — a proxy's
    // HTML error page while the container restarts, a gateway timeout —
    // produced a bare "Failed: " with nothing after it, which told nobody
    // anything. Fall back through the body, then the status line.
    const raw = await res.text().catch(() => '');
    let msg = '';
    try { msg = (JSON.parse(raw) || {}).error || ''; } catch {}
    if (!msg) {
      msg = res.statusText
        || (res.status >= 500
              ? `Server error ${res.status} — the server did not complete the request.`
              : `Request failed (HTTP ${res.status}).`);
      // A non-JSON body means this never reached the API; say so plainly.
      if (raw && !raw.trimStart().startsWith('{')) msg += ' The server returned a non-JSON response.';
    }
    const e = new Error(msg);
    e.status = res.status;
    e.rawBody = raw;
    let errBody = null; try { errBody = JSON.parse(raw); } catch { /* not ours */ }

    // Held by maintenance mode: the page shows the maintenance screen. A pass that no longer works is dropped.
    if (res.status === 503 && errBody?.error === 'maintenance') {
      e.message = errBody.message || e.message;
      clearPass();
      window.dispatchEvent(new CustomEvent('tvettrack:maintenance', { detail: { message: errBody.message } }));
      throw e;
    }

    /**
     * A gateway error whose body is not ours never reached the API — retry it.
     *
     * Measured against production: a POST sent on an upstream connection that
     * has been idle ~30s comes back 502 with nginx's HTML page in about 45ms,
     * and the identical request immediately after succeeds. nginx retries
     * idempotent requests itself but excludes non-idempotent ones by default,
     * so GETs never showed this while POSTs silently failed — which is how a
     * bulk save could drop only its first row and keep the rest.
     *
     * Gated on a non-JSON body, so anything the API itself answered is left
     * alone. That is also what makes the retry safe for a POST: the response
     * came from the proxy, so the request was never delivered and cannot have
     * been applied.
     */
    const neverDelivered = (res.status === 502 || res.status === 503 || res.status === 504)
      && raw && !raw.trimStart().startsWith('{') && !raw.trimStart().startsWith('[');
    if (neverDelivered && _retry < 2) {
      await new Promise(r => setTimeout(r, 250 * (_retry + 1)));
      return api(method, path, body, token, _retry + 1);
    }

    if (res.status === 401 && _retry === 0 && token) {
      // Try to silently refresh the token once before giving up
      try {
        const base = getApiBase();
        const refreshRes = await fetch((base || '') + API_BASE_PATH + '/auth/refresh', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (refreshRes.ok) {
          const { token: newToken } = await refreshRes.json();
          // Persist the new token and retry the original request
          try {
            const raw = localStorage.getItem('tvettrack_session');
            if (raw) {
              const sess = JSON.parse(raw);
              sess.token = newToken;
              localStorage.setItem('tvettrack_session', JSON.stringify(sess));
            }
          } catch {}
          return api(method, path, body, newToken, 1);
        }
      } catch {}
      // Refresh failed — session is genuinely invalid
      try { localStorage.removeItem('tvettrack_session'); } catch {}
      window.dispatchEvent(new CustomEvent('tvettrack:session-expired', { detail: { reason: errBody?.code === 'idle' ? 'idle' : 'expired' } }));
    } else if (res.status === 401 && (_retry > 0 || !token)) {
      try { localStorage.removeItem('tvettrack_session'); } catch {}
      window.dispatchEvent(new CustomEvent('tvettrack:session-expired'));
    }
    throw e;
  }
  return res.json();
}

// helper used by expToAPI
function getOccupation(id) {
  const rawId = typeof id === 'string' && id.startsWith('c:') ? parseInt(id.slice(2)) : id;
  return OCCUPATIONS.find(o => o.id === rawId) || {};
}

// helper uid for normExp locations
function uid() { return Math.random().toString(36).slice(2,9); }

// ── Normalize API snake_case → frontend camelCase ────────────────────────────

export function normInst(r) {
  return {
    id: r.id,
    name: r.name || '',
    acronym: r.acronym || '',
    regNo: r.reg_no || '',
    regDate: r.reg_date || '',
    pan: r.pan || '',
    permanentAccountNo: r.permanent_account_no || '',
    contactPerson: r.contact_person || '',
    phone: r.phone || '',
    mobile: r.mobile || '',
    email: r.email || '',
    address: r.address || '',
    type: r.type || 'Private',
    status: r.status || 'Active',
    renewalDue: r.renewal_due || '',
    remarks: r.remarks || '',
    logo: r.logo || null,
    letterhead: r.letterhead || null,
    sign: r.sign || null,
    stamp: r.stamp || null,
    ocrRegistration: r.ocr_registration || null,
    ocrRenewal: r.ocr_renewal || null,
    localLevelRegistration: r.local_level_registration || null,
    localLevelRenewal: r.local_level_renewal || null,
    vatRegistration: r.vat_registration || null,
    vatExtension: r.vat_extension || null,
    ctevtAffiliation: r.ctevt_affiliation || null,
    ctevtRenewal: r.ctevt_renewal || null,
    website: r.website || '',
    descTemplateId: r.desc_template_id || '',
    narrativeTemplateId: r.narrative_template_id || '',
    servicesTemplateId: servicesTemplateIdOf(r.services_template_id),
    cvFormat: r.cv_format || '',
    cvActivitiesSet: r.cv_activities_set || '',
    cvShowEvents: r.cv_show_events !== false,
    coverStyle: r.cover_style || null,
    // Roster the "Name of Senior Staff ... Functions Performed" field is
    // auto-written from, same pattern as the three narrative templates above.
    keyStaff: Array.isArray(r.key_staff) ? r.key_staff : [],
    googleMapLink: r.google_map_link || '',
    latitude: r.latitude != null ? String(r.latitude) : '',
    longitude: r.longitude != null ? String(r.longitude) : '',
    experience: (r.experience || []).map(normExp),
    nstb: (r.nstb || []).map(n => n.fiscal_year !== undefined ? normNSTBR(n) : n),
    taxClearance: (r.taxClearance || r.tax_clearance || []).map(t => t.fiscal_year !== undefined ? normTaxR(t) : t),
    affiliation: (r.affiliation || []).map(a => a.affiliation_date !== undefined ? normAffR(a) : a),
    // GET /institutes/:id already returns these; they were being dropped here.
    // Section 4(B) of the EOI report reads them.
    infrastructure: (r.infrastructure || []).map(x => ({
      id: x.id,
      particular: x.particular || '',
      description: x.description || '',
      unit: x.unit || '',
      size: x.size || '',
      ownership: x.ownership || 'Own',
      remark: x.remark || '',
      sortOrder: x.sort_order ?? 0,
    })),
    totalTrainees: parseInt(r.total_trainees) || 0,
    totalStAppeared: parseInt(r.total_st_appeared) || 0,
    totalClients: parseInt(r.total_clients) || 0,
    totalAffPrograms: parseInt(r.total_aff_programs) || 0,
    isShortlistingOnly: !!r.is_shortlisting_only,
    nameNp: r.name_np || '',
    addressNp: r.address_np || '',
    contactPersonNp: r.contact_person_np || '',
    taxClearanceDoc: r.tax_clearance_doc || null,
    letterTopMargin: r.letter_top_margin != null ? Number(r.letter_top_margin) : null,
    letterLrPadding: r.letter_lr_padding != null ? Number(r.letter_lr_padding) : null,
    letterBottomPadding: r.letter_bottom_padding != null ? Number(r.letter_bottom_padding) : null,
    letterStampScale: r.letter_stamp_scale != null ? Number(r.letter_stamp_scale) : null,
    letterSignScale: r.letter_sign_scale != null ? Number(r.letter_sign_scale) : null,
    serviceType: r.service_type || '',
    // Bolpatra / Standard EOI — Section 2 (Applicant's Information Form)
    constitutionType: r.constitution_type || '',
    fax: r.fax || '',
    contactDesignation: r.contact_designation || '',
    letterFormat: r.letter_format || '',
    expLetterTemplate: r.exp_letter_template || '',
    letterTemplates: r.letter_templates || {},
    letterFont: r.letter_font || '',
    letterSize: r.letter_size ? Number(r.letter_size) : undefined,
    poaGrantors: Array.isArray(r.poa_grantors) ? r.poa_grantors : [],
    separatorTheme: r.separator_theme || '',
    separatorTitles: Array.isArray(r.separator_titles) ? r.separator_titles : [],
    separatorOpts: r.separator_opts && typeof r.separator_opts === 'object' ? r.separator_opts : {},
    localAgent: r.local_agent || '',
    orgProfile: r.org_profile || '',
    totalStaff: r.total_staff != null ? String(r.total_staff) : '',
    professionalStaff: r.professional_staff != null ? String(r.professional_staff) : '',
  };
}

export function normExp(r) {
  return {
    id: r.id,
    clientId: r.client_id,
    clientName: r.client_name_manual || '',
    manualClient: !!r.client_name_manual && !r.client_id,
    assignmentName: r.assignment_name || '',
    trainingType: r.training_type || '',
    fy: r.fiscal_year || '',
    startDate: r.start_date || '',
    endDate: r.end_date || '',
    contractValue: r.contract_value != null ? String(r.contract_value) : '',
    startFY: r.start_fy || '',
    endFY: r.end_fy || '',
    remarks: r.remarks || '',
    referenceFile: r.reference_file || r.letter_file || null,
    referenceFileName: r.reference_file_name || r.letter_file_name || '',
    isGesi: !!r.is_gesi,
    isResidential: !!r.is_residential,
    isOngoing: !!r.is_ongoing,
    isSuperAdminOnly: !!r.is_superadmin_only,
    isJV: !!r.is_jv,
    jvRole: r.jv_role || 'Lead',
    jvPartners: r.jv_partners != null ? String(r.jv_partners) : '',
    country: r.country || 'Nepal',
    descriptionOfWork: r.description_of_work || '',
    durationMonths: r.duration_months != null ? String(r.duration_months) : '',
    totalPersonMonths: r.total_person_months != null ? String(r.total_person_months) : '',
    ownServiceValue: r.own_service_value != null ? String(r.own_service_value) : '',
    jvPartnerNames: r.jv_partner_names || '',
    jvPartnerPersonMonths: r.jv_partner_person_months != null ? String(r.jv_partner_person_months) : '',
    narrativeDescription: r.narrative_description || '',
    actualServicesDescription: r.actual_services_description || '',
    seniorStaffDescription: r.senior_staff_description || '',
    staffCount: r.staff_count != null ? String(r.staff_count) : '',
    numGroups: r.num_groups != null ? String(r.num_groups) : '',
    durationDays: r.duration_days != null ? String(r.duration_days) : '',
    occupations: (r.occupations || []).map(o => ({
      id: o.id,
      nameInLetter: o.name_in_letter || '',
      ctevtOccupationId: o.ctevt_occupation_id || '',
      trainees: o.trainees ?? '',
      duration: o.duration_hours ?? '',
      level: o.level || '',
      skillTestProvisioned: !!o.skill_test_provisioned,
      skillTestAppeared: o.skill_test_appeared ?? '',
      skillTestPass: o.skill_test_pass ?? '',
      employmentProvisioned: !!o.employment_provisioned,
      employmentActual: o.employment_actual_pct ?? '',
      locations: (o.locations || []).map(l => ({
        id: uid(),
        province: l.province || '',
        district: l.district || '',
        localLevels: l.local_levels || (l.local_level ? [{name: l.local_level, type: l.local_level_type || ''}] : []),
      })),
    })),
    locations: [],
  };
}

export function normNSTBR(r) {
  return {
    id: r.id,
    fy: r.fiscal_year || '',
    letterNo: r.letter_no || '',
    letterDate: r.letter_date || '',
    letterType: r.letter_type || '',
    occupation: r.occupation || '',
    level: r.level || '',
    applied: r.applied ?? '',
    appeared: r.appeared ?? '',
    pass: r.pass ?? '',
    remarks: r.remarks || '',
  };
}

export function normTaxR(r) {
  return {
    id: r.id,
    fy: r.fiscal_year || '',
    turnover: r.turnover || '',
    taxableIncome: r.taxable_income || '',
    taxPaid: r.tax_paid || '',
    certDate: r.cert_date || '',
    karChutaNo: r.kar_chuta_no || '',
    patraNo: r.patra_no || '',
    incomeStatementDate: r.income_statement_date || '',
    remarks: r.remarks || '',
  };
}

export function normAffR(r) {
  return {
    id: r.id,
    patraNo: r.patra_no || '',
    chalaniNo: r.chalani_no || '',
    affiliationDate: r.affiliation_date || '',
    validityYears: r.validity_years || '',
    expiryDate: r.expiry_date || '',
    status: r.status || 'Active',
    remarks: r.remarks || '',
    programs: (r.programs || []).map(p => ({
      id: p.id,
      name: p.name || '',
      level: p.level || '',
      duration: p.duration_hours || '',
      seats: p.seats_per_batch || '',
    })),
  };
}

export function normClient(r) {
  return {
    id: r.id,
    fullName: r.full_name || '',
    shortName: r.short_name || '',
    type: r.type || 'Government',
    address: r.address || '',
    remarks: r.remarks || '',
    phone: r.phone || '',
    email: r.email || '',
    fax: r.fax || '',
    website: r.website || '',
    signatoryName: r.signatory_name || '',
    signatoryPosition: r.signatory_position || '',
    includesOjt: !!r.includes_ojt,
    // undefined = the list was sent without the images (they arrive separately); null = really none.
    letterhead: r.letterhead === undefined ? undefined : (r.letterhead || null),
    logo: r.logo === undefined ? undefined : (r.logo || null),
    useGonLogo: !!r.use_gon_logo,
    nameNp: r.name_np || '',
    addressNp: r.address_np || '',
  };
}

// ── Reverse maps: frontend camelCase → API snake_case ────────────────────────

export function instToAPI(f) {
  return {
    name: f.name, acronym: f.acronym,
    reg_no: f.regNo, reg_date: f.regDate || null,
    pan: f.pan, permanent_account_no: f.permanentAccountNo,
    contact_person: f.contactPerson, phone: f.phone, mobile: f.mobile || null,
    email: f.email, address: f.address,
    type: f.type, status: f.status,
    renewal_due: f.renewalDue || null, remarks: f.remarks,
    logo: f.logo || null,
    letterhead: f.letterhead || null,
    sign: f.sign || null,
    stamp: f.stamp || null,
    ocr_registration: f.ocrRegistration || null,
    ocr_renewal: f.ocrRenewal || null,
    local_level_registration: f.localLevelRegistration || null,
    local_level_renewal: f.localLevelRenewal || null,
    vat_registration: f.vatRegistration || null,
    vat_extension: f.vatExtension || null,
    ctevt_affiliation: f.ctevtAffiliation || null,
    ctevt_renewal: f.ctevtRenewal || null,
    website: f.website || null,
    desc_template_id: f.descTemplateId || null,
    narrative_template_id: f.narrativeTemplateId || null,
    services_template_id: f.servicesTemplateId || null,
    cv_format: f.cvFormat || null,
    cv_activities_set: f.cvActivitiesSet || null,
    cv_show_events: f.cvShowEvents !== false,
    cover_style: f.coverStyle || null,
    key_staff: (f.keyStaff || []).filter(s => (s.name || '').trim()),
    google_map_link: f.googleMapLink || null,
    latitude: f.latitude ? parseFloat(f.latitude) : null,
    longitude: f.longitude ? parseFloat(f.longitude) : null,
    is_shortlisting_only: !!f.isShortlistingOnly,
    name_np: f.nameNp || null,
    address_np: f.addressNp || null,
    contact_person_np: f.contactPersonNp || null,
    tax_clearance_doc: f.taxClearanceDoc || null,
    letter_top_margin: f.letterTopMargin != null ? f.letterTopMargin : null,
    letter_lr_padding: f.letterLrPadding != null ? f.letterLrPadding : null,
    letter_bottom_padding: f.letterBottomPadding != null ? f.letterBottomPadding : null,
    service_type: f.serviceType || null,
    // Bolpatra / Standard EOI — Section 2 (Applicant's Information Form)
    constitution_type: f.constitutionType || null,
    fax: f.fax || null,
    contact_designation: f.contactDesignation || null,
    local_agent: f.localAgent || null,
    org_profile: f.orgProfile || null,
    total_staff: f.totalStaff ? parseInt(f.totalStaff) : null,
    professional_staff: f.professionalStaff ? parseInt(f.professionalStaff) : null,
  };
}

export function expToAPI(f, instituteId) {
  return {
    institute_id: instituteId,
    client_id: f.manualClient ? null : (f.clientId || null),
    client_name_manual: f.manualClient ? (f.clientName || '') : null,
    assignment_name: f.assignmentName,
    training_type: f.trainingType || '',
    fiscal_year: f.fy,
    start_date: f.startDate || null,
    end_date: f.endDate || null,
    contract_value: f.contractValue || null,
    start_fy: f.startFY || null,
    end_fy: f.endFY || null,
    remarks: f.remarks || '',
    reference_file: f.referenceFile || null,
    reference_file_name: f.referenceFileName || '',
    is_gesi: !!f.isGesi,
    is_residential: !!f.isResidential,
    is_ongoing: !!f.isOngoing,
    // Ignored by the server unless the caller is a superadmin.
    is_superadmin_only: !!f.isSuperAdminOnly,
    is_jv: !!f.isJV,
    jv_role: f.isJV ? (f.jvRole || 'Lead') : null,
    jv_partners: f.isJV ? (f.jvPartners || null) : null,
    country: f.country || 'Nepal',
    description_of_work: f.descriptionOfWork || null,
    duration_months: f.durationMonths || null,
    total_person_months: f.totalPersonMonths || null,
    own_service_value: f.ownServiceValue || null,
    jv_partner_names: f.isJV ? (f.jvPartnerNames || null) : null,
    jv_partner_person_months: f.isJV ? (f.jvPartnerPersonMonths || null) : null,
    narrative_description: f.narrativeDescription || null,
    actual_services_description: f.actualServicesDescription || null,
    senior_staff_description: f.seniorStaffDescription || null,
    staff_count: f.staffCount || null,
    num_groups: f.numGroups || null,
    duration_days: f.durationDays || null,
    occupations: (f.occupations || []).filter(o => o.nameInLetter || o.ctevtOccupationId).map(o => ({
      name_in_letter: o.nameInLetter || getOccupation(o.ctevtOccupationId).name || '',
      ctevt_occupation_id: (() => { const v = o.ctevtOccupationId; return v ? (typeof v === 'string' && v.startsWith('c:') ? parseInt(v.slice(2)) : v) : null; })(),
      trainees: (o.trainees === '' || o.trainees == null) ? null : o.trainees,
      duration: (o.duration === '' || o.duration == null) ? null : o.duration,
      level: o.level || null,
      skill_test_provisioned: !!o.skillTestProvisioned,
      skill_test_appeared: (o.skillTestAppeared === '' || o.skillTestAppeared == null) ? null : o.skillTestAppeared,
      skill_test_pass: (o.skillTestPass === '' || o.skillTestPass == null) ? null : o.skillTestPass,
      employment_provisioned: !!o.employmentProvisioned,
      employment_actual_pct: (o.employmentActual === '' || o.employmentActual == null) ? null : o.employmentActual,
      locations: (o.locations || []).filter(l => l.district).map(l => ({
        province: l.province, district: l.district,
        local_levels: (l.localLevels || []),
      })),
    })),
    locations: [],
  };
}

export function nstbToAPI(f, instituteId) {
  return {
    institute_id: instituteId,
    fiscal_year: f.fy,
    letter_no: f.letterNo || '',
    letter_date: f.letterDate || null,
    letter_type: f.letterType || '',
    occupation: f.occupation || '',
    level: f.level || '',
    applied: (f.applied === '' || f.applied == null) ? null : f.applied,
    appeared: (f.appeared === '' || f.appeared == null) ? null : f.appeared,
    pass: (f.pass === '' || f.pass == null) ? null : f.pass,
    remarks: f.remarks || '',
  };
}

export function taxToAPI(f, instituteId) {
  return {
    institute_id: instituteId,
    fiscal_year: f.fy,
    turnover: f.turnover || null,
    taxable_income: f.taxableIncome || null,
    tax_paid: f.taxPaid || null,
    cert_date: f.certDate || null,
    kar_chuta_no: f.karChutaNo || '',
    patra_no: f.patraNo || '',
    income_statement_date: f.incomeStatementDate || null,
    remarks: f.remarks || '',
  };
}

export function affToAPI(f, instituteId) {
  return {
    institute_id: instituteId,
    patra_no: f.patraNo || '',
    chalani_no: f.chalaniNo || '',
    affiliation_date: f.affiliationDate || null,
    validity_years: f.validityYears || null,
    expiry_date: f.expiryDate || null,
    remarks: f.remarks || '',
    programs: (f.programs || []).filter(p => p.name).map(p => ({
      name: p.name,
      level: p.level || '',
      duration_hours: p.duration || null,
      seats_per_batch: p.seats || null,
    })),
  };
}

export function clientToAPI(f) {
  return {
    full_name: f.fullName,
    short_name: f.shortName,
    type: f.type,
    address: f.address || '',
    remarks: f.remarks || '',
    phone: f.phone || null,
    email: f.email || null,
    fax: f.fax || null,
    website: f.website || null,
    signatory_name: f.signatoryName || null,
    signatory_position: f.signatoryPosition || null,
    // Left out when never loaded, so saving cannot wipe an image that simply had not arrived yet.
    letterhead: f.letterhead === undefined ? undefined : (f.letterhead || null),
    logo: f.logo === undefined ? undefined : (f.logo || null),
    use_gon_logo: !!f.useGonLogo,
    name_np: f.nameNp || null,
    address_np: f.addressNp || null,
    includes_ojt: !!f.includesOjt,
  };
}

/** The Government of Nepal emblem, used when a client is set to "Government of Nepal logo". */
export const GON_LOGO = '/gon-logo.png';
/** The logo to show for a client: the national emblem if chosen, else its own upload, else none. */
export const clientLogoOf = (c) => (c?.useGonLogo ? GON_LOGO : c?.logo || null);
