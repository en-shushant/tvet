// routes/institutes.js
const { pool } = require('../db/pool');
// Which variation of each post's CV activities the firm uses ('' = rotate by firm).
const ACTIVITY_SETS = ['A', 'B', 'C', 'D', 'E'];
const { cleanCoverStyle } = require('../lib/coverStyle');
const { authenticate, requireAdmin, requireWriter } = require('../middleware/auth');
const { assignmentScope, instituteScope } = require('../middleware/visibility');
const { canWriteInstitutes } = require('../lib/instituteAccess');
const { SEPARATOR_THEME_KEYS } = require('../lib/separatorThemes');

async function plugin(fastify, opts) {
  fastify.addHook('preHandler', authenticate);

  fastify.get('/', async (request, reply) => {
    const { status, search } = request.query;
    // Heavy blob columns (letterhead, logo, sign, stamp, document URLs) are
    // fetched only on GET /:id — they're not needed for the list and were
    // the main cause of slow list loads (each can be several hundred KB).
    // Correlated subqueries replaced with aggregated CTEs for a single pass.
    let q = `
      WITH asgn_stats AS (
        SELECT a.institute_id,
          SUM(ao.trainees)           AS total_trainees,
          -- Manual clients count too. Assignments record a client either by id
          -- or as free text in client_name_manual, and counting only the former
          -- made an institute whose clients are all manual read "0 Clients" in
          -- the list while its own page listed them. Prefixed so a client_id of
          -- 5 and a manual client literally named "5" stay distinct.
          COUNT(DISTINCT COALESCE('id:' || a.client_id::text,
                                  'm:'  || NULLIF(a.client_name_manual, ''))) AS total_clients
        FROM assignments a
        JOIN assignment_occupations ao ON ao.assignment_id = a.id
        WHERE 1=1${assignmentScope(request.user, 'a')}
        GROUP BY a.institute_id
      ),
      nstb_stats AS (
        SELECT institute_id, SUM(appeared) AS total_st_appeared
        FROM nstb_records GROUP BY institute_id
      ),
      aff_stats AS (
        SELECT af.institute_id, COUNT(ap.id) AS total_aff_programs
        FROM affiliations af
        JOIN affiliation_programs ap ON ap.affiliation_id = af.id
        GROUP BY af.institute_id
      )
      SELECT
        i.id, i.name, i.acronym, i.reg_no, i.reg_date, i.pan, i.permanent_account_no,
        i.contact_person, i.phone, i.mobile, i.email, i.address, i.type, i.status,
        i.renewal_due, i.remarks, i.website, i.google_map_link, i.latitude, i.longitude,
        i.is_shortlisting_only, i.name_np, i.address_np, i.contact_person_np,
        i.letter_top_margin, i.letter_lr_padding, i.letter_bottom_padding, i.letter_stamp_scale, i.letter_sign_scale,
        i.service_type, i.letter_format, i.exp_letter_template, i.letter_templates, i.created_by, i.created_at,
        i.desc_template_id, i.narrative_template_id, i.services_template_id, i.cv_format, i.cv_activities_set, i.cv_show_events, i.cover_style,
        COALESCE(json_agg(DISTINCT jsonb_build_object('fy', t.fiscal_year, 'turnover', t.turnover)) FILTER (WHERE t.id IS NOT NULL), '[]') AS "taxClearance",
        COALESCE(json_agg(DISTINCT jsonb_build_object('fy', n.fiscal_year)) FILTER (WHERE n.id IS NOT NULL), '[]') AS nstb,
        COALESCE(json_agg(DISTINCT jsonb_build_object('status', a.status, 'expiryDate', a.expiry_date, 'affiliationDate', a.affiliation_date)) FILTER (WHERE a.id IS NOT NULL), '[]') AS affiliation,
        '[]'::json AS experience,
        COALESCE(MAX(s.total_trainees), 0)      AS total_trainees,
        COALESCE(MAX(ns.total_st_appeared), 0)  AS total_st_appeared,
        COALESCE(MAX(s.total_clients), 0)        AS total_clients,
        COALESCE(MAX(af.total_aff_programs), 0)  AS total_aff_programs
      FROM institutes i
      LEFT JOIN tax_clearances t    ON t.institute_id = i.id
      LEFT JOIN nstb_records n      ON n.institute_id = i.id
      LEFT JOIN affiliations a      ON a.institute_id = i.id
      LEFT JOIN asgn_stats s        ON s.institute_id = i.id
      LEFT JOIN nstb_stats ns       ON ns.institute_id = i.id
      LEFT JOIN aff_stats af        ON af.institute_id = i.id
      WHERE 1=1`;
    const params = [];
    if (request.user.role === 'editor') {
      params.push(request.user.id);
      q += ` AND i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length})`;
    }
    if (request.user.role === 'shortlist') {
      params.push(request.user.id);
      q += ` AND (i.created_by=$${params.length} OR i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length}))`;
    }
    // Shortlisting-only firms are visible to admins/superadmins and to users
    // explicitly assigned to those firms; hidden from everyone else.
    if (request.user.role !== 'admin' && request.user.role !== 'superadmin') {
      params.push(request.user.id);
      q += ` AND (i.is_shortlisting_only IS NULL OR i.is_shortlisting_only = false
        OR i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length}))`;
    }
    q += instituteScope(request.user);
    if (status) { params.push(status); q += ` AND i.status = $${params.length}`; }
    if (search) { params.push(`%${search}%`); q += ` AND (i.name ILIKE $${params.length} OR i.acronym ILIKE $${params.length} OR i.reg_no ILIKE $${params.length} OR i.pan ILIKE $${params.length})`; }
    q += ' GROUP BY i.id ORDER BY i.name';
    const { rows } = await pool.query(q, params);
    return rows;
  });

  // Bulk payload for cross-firm search (Project Compliance). Returns every
  // institute with just the assignment/occupation/turnover data those filters
  // read, in three queries — the caller previously fetched GET /:id once per
  // institute, which was six queries per firm and unbounded in the number of firms.
  // Declared before '/:id' so "compliance" is never parsed as an id.
  fastify.get('/compliance', async (request, reply) => {
    const [insts, assignments, tax] = await Promise.all([
      pool.query(`SELECT id, name, acronym, type, status FROM institutes i WHERE 1=1${instituteScope(request.user)} ORDER BY name`),
      pool.query(`
        SELECT a.id, a.institute_id, a.client_id, a.client_name_manual, a.fiscal_year,
               a.assignment_name, a.contract_amount, a.contract_value,
               json_agg(
                 jsonb_build_object(
                   'id', ao.id,
                   'ctevt_occupation_id', ao.ctevt_occupation_id,
                   'name_in_letter', ao.name_in_letter,
                   'trainees', ao.trainees,
                   -- Column is duration_hours; the key stays 'duration' because
                   -- JVGroupPanel.computeInstStats reads occ.duration. Selecting
                   -- ao.duration made this whole endpoint 500 with "column
                   -- ao.duration does not exist", taking Project Compliance down.
                   'duration', ao.duration_hours,
                   'level', ao.level,
                   'locations', ao.locations
                 ) ORDER BY ao.sort_order, ao.id
               ) FILTER (WHERE ao.id IS NOT NULL) AS occupations
        FROM assignments a
        LEFT JOIN assignment_occupations ao ON ao.assignment_id = a.id
        WHERE 1=1${assignmentScope(request.user, 'a')}
        GROUP BY a.id`),
      pool.query('SELECT institute_id, fiscal_year, turnover FROM tax_clearances'),
    ]);

    const byInst = new Map(insts.rows.map(i => [i.id, { ...i, experience: [], taxClearance: [] }]));
    for (const a of assignments.rows) byInst.get(a.institute_id)?.experience.push(a);
    for (const t of tax.rows) byInst.get(t.institute_id)?.taxClearance.push(t);
    return [...byInst.values()];
  });

  /**
   * What each firm has and has not filled in, for the tender forms.
   *
   * The list strips the signature, stamp and certificates, and carries no
   * assignments, key staff or infrastructure, so a check on it would call
   * every firm empty. This answers it in the database instead and sends back
   * only yes/no and counts, no blobs. Same visibility as the list.
   */
  fastify.get('/data-check', async (request) => {
    const has = (col) => `(btrim(coalesce(i.${col}::text,'')) <> '')`;
    const params = [];
    let scope = '';
    if (request.user.role === 'editor') {
      params.push(request.user.id);
      scope += ` AND i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length})`;
    }
    if (request.user.role === 'shortlist') {
      params.push(request.user.id);
      scope += ` AND (i.created_by=$${params.length} OR i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length}))`;
    }
    if (request.user.role !== 'admin' && request.user.role !== 'superadmin') {
      params.push(request.user.id);
      scope += ` AND (i.is_shortlisting_only IS NULL OR i.is_shortlisting_only = false
        OR i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length}))`;
    }
    const { rows } = await pool.query(`
      SELECT i.id, i.name, i.acronym,
        ${has('name')} AS name_ok, ${has('address')} AS address, ${has('contact_person')} AS contact_person,
        ${has('contact_designation')} AS contact_designation, ${has('email')} AS email,
        (${has('phone')} OR ${has('mobile')}) AS phone,
        ${has('reg_no')} AS reg_no, ${has('reg_date')} AS reg_date,
        (${has('pan')} OR ${has('permanent_account_no')}) AS pan,
        ${has('constitution_type')} AS constitution_type, ${has('org_profile')} AS org_profile,
        ${has('total_staff')} AS total_staff, ${has('professional_staff')} AS professional_staff,
        ${has('sign')} AS sign, ${has('stamp')} AS stamp,
        ${has('ocr_registration')} AS ocr_registration, ${has('vat_registration')} AS vat_registration,
        CASE WHEN jsonb_typeof(i.key_staff) = 'array' THEN jsonb_array_length(i.key_staff) ELSE 0 END AS key_staff,
        (SELECT COUNT(*) FROM institute_infrastructure x WHERE x.institute_id = i.id)::int AS infrastructure,
        (SELECT COUNT(*) FROM tax_clearances t WHERE t.institute_id = i.id)::int AS tax_clearance,
        (SELECT COUNT(*) FROM tax_clearances t WHERE t.institute_id = i.id AND btrim(coalesce(t.turnover::text,'')) <> '')::int AS turnover,
        (SELECT COUNT(*) FROM assignments a WHERE a.institute_id = i.id)::int AS assignments,
        (SELECT COUNT(*) FROM assignments a WHERE a.institute_id = i.id AND (
            btrim(coalesce(a.assignment_name,'')) = ''
            OR (a.client_id IS NULL AND btrim(coalesce(a.client_name_manual,'')) = '')
            OR (a.contract_value IS NULL AND a.contract_amount IS NULL)
            OR btrim(coalesce(a.start_date,'')) = '' OR btrim(coalesce(a.end_date,'')) = ''
            OR a.total_person_months IS NULL))::int AS assignments_incomplete
      FROM institutes i WHERE COALESCE(i.is_shortlisting_only, false) = false${scope}${instituteScope(request.user)}
      ORDER BY i.name`, params);
    return rows;
  });

  /** Which house style this firm's EOI letters (POA, declarations, ethics) are drawn in. */
  fastify.put('/:id/letter-format', { preHandler: requireWriter }, async (request, reply) => {
    const fmt = String(request.body?.letter_format ?? '');
    if (fmt && !['letterhead', 'banner', 'plain'].includes(fmt)) return reply.code(400).send({ error: 'Unknown letter format' });
    if (!(await canWriteInstitutes(request.user, [request.params.id]))) return reply.code(403).send({ error: 'You are not assigned to this firm.' });
    const { rows } = await pool.query('UPDATE institutes SET letter_format=$1 WHERE id=$2 RETURNING id, letter_format', [fmt || null, request.params.id]);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });

  /** Which CV layout this firm's staff CVs use by default (blank = the tender decides). */
  fastify.put('/:id/cv-format', { preHandler: requireWriter }, async (request, reply) => {
    const fmt = String(request.body?.cv_format ?? '');
    if (fmt && !['ppmo_eoi', 'ppmo_rfp', 'helvetas', 'eoi_form5'].includes(fmt)) return reply.code(400).send({ error: 'Unknown CV format' });
    if (!(await canWriteInstitutes(request.user, [request.params.id]))) return reply.code(403).send({ error: 'You are not assigned to this firm.' });
    const { rows } = await pool.query('UPDATE institutes SET cv_format=$1 WHERE id=$2 RETURNING id, cv_format', [fmt || null, request.params.id]);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });

  /** One of this firm's own EOI letter wordings (key: poa, sdBlacklist, …, optionally ':jv'). A blank body removes it. */
  fastify.put('/:id/letter-templates', { preHandler: requireWriter }, async (request, reply) => {
    const key = String(request.body?.key ?? '');
    if (!/^(poa|sdBlacklist|sdConflict|sdTor|conduct)(:jv)?$/.test(key)) return reply.code(400).send({ error: 'Unknown letter' });
    if (!(await canWriteInstitutes(request.user, [request.params.id]))) return reply.code(403).send({ error: 'You are not assigned to this firm.' });
    const body = String(request.body?.body ?? '').slice(0, 20000).trim();
    const subject = String(request.body?.subject ?? '').slice(0, 300).trim();
    const { rows } = body
      ? await pool.query(`UPDATE institutes SET letter_templates = COALESCE(letter_templates,'{}'::jsonb) || jsonb_build_object($1::text, jsonb_build_object('subject',$2::text,'body',$3::text)) WHERE id=$4 RETURNING id, letter_templates`, [key, subject, body, request.params.id])
      : await pool.query(`UPDATE institutes SET letter_templates = COALESCE(letter_templates,'{}'::jsonb) - $1::text WHERE id=$2 RETURNING id, letter_templates`, [key, request.params.id]);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });

  /** The typeface this firm's letters and CVs are set in (blank = the letter style's own). */
  fastify.put('/:id/letter-font', { preHandler: requireWriter }, async (request, reply) => {
    const FONTS = ['Arial', 'Times New Roman', 'Calibri', 'Cambria', 'Georgia', 'Book Antiqua', 'Tahoma', 'Verdana', 'Palatino Linotype', 'Century Gothic'];
    const font = String(request.body?.letter_font ?? '').trim();
    if (font && !FONTS.includes(font)) return reply.code(400).send({ error: 'Unknown font' });
    if (!(await canWriteInstitutes(request.user, [request.params.id]))) return reply.code(403).send({ error: 'You are not assigned to this firm.' });
    // The size is optional: sent with the font, it is kept; a blank size goes back to the font's own.
    const sz = Number(request.body?.letter_size);
    const size = sz >= 8 && sz <= 16 ? Math.round(sz * 2) / 2 : null;
    const { rows } = await pool.query('UPDATE institutes SET letter_font=$1, letter_size=$2 WHERE id=$3 RETURNING id, letter_font, letter_size', [font || null, size, request.params.id]);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });

  /** The people who authorise this firm's attorney on the power of attorney: [{ name, designation }]. */
  fastify.put('/:id/poa-grantors', { preHandler: requireWriter }, async (request, reply) => {
    if (!(await canWriteInstitutes(request.user, [request.params.id]))) return reply.code(403).send({ error: 'You are not assigned to this firm.' });
    const raw = Array.isArray(request.body?.grantors) ? request.body.grantors : [];
    const grantors = raw.slice(0, 10).map(g => ({ name: String(g?.name ?? '').trim().slice(0, 120), designation: String(g?.designation ?? '').trim().slice(0, 120) })).filter(g => g.name);
    const { rows } = await pool.query('UPDATE institutes SET poa_grantors = $1::jsonb WHERE id = $2 RETURNING id, poa_grantors', [JSON.stringify(grantors), request.params.id]);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });

  /** The design of this firm's annex separator sheets and the annex titles on them. */
  fastify.put('/:id/separators', { preHandler: requireWriter }, async (request, reply) => {
    const theme = String(request.body?.theme ?? '');
    if (theme && !SEPARATOR_THEME_KEYS.includes(theme)) return reply.code(400).send({ error: 'Unknown design' });
    const titles = (Array.isArray(request.body?.titles) ? request.body.titles : []).map(t => String(t || '').trim().slice(0, 160)).filter(Boolean).slice(0, 60);
    const style = ['annex', 'annexure', 'annexTo', 'annexureTo'].includes(request.body?.style) ? request.body.style : 'annex';
    const numbering = ['num', 'alpha', 'roman'].includes(request.body?.numbering) ? request.body.numbering : 'num';
    if (!(await canWriteInstitutes(request.user, [request.params.id]))) return reply.code(403).send({ error: 'You are not assigned to this firm.' });
    const { rows } = await pool.query('UPDATE institutes SET separator_theme=$1, separator_titles=$2::jsonb, separator_opts=$3::jsonb WHERE id=$4 RETURNING id, separator_theme, separator_titles, separator_opts', [theme || null, titles.length ? JSON.stringify(titles) : null, JSON.stringify({ style, numbering, showFirm: request.body?.showFirm !== false, showAssignment: request.body?.showAssignment !== false }), request.params.id]);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });

  /** The look of this firm's cover pages (layout, colours, typeface), kept as its standard. */
  fastify.put('/:id/cover-style', { preHandler: requireWriter }, async (request, reply) => {
    if (!(await canWriteInstitutes(request.user, [request.params.id]))) return reply.code(403).send({ error: 'You are not assigned to this firm.' });
    const { rows } = await pool.query('UPDATE institutes SET cover_style=$1 WHERE id=$2 RETURNING id, cover_style', [cleanCoverStyle(request.body?.style), request.params.id]);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });

  /** This firm's own experience-letter text (blank = the standard wording). */
  fastify.put('/:id/exp-letter-template', { preHandler: requireWriter }, async (request, reply) => {
    const t = String(request.body?.template ?? '').slice(0, 8000).trim();
    if (!(await canWriteInstitutes(request.user, [request.params.id]))) return reply.code(403).send({ error: 'You are not assigned to this firm.' });
    const { rows } = await pool.query('UPDATE institutes SET exp_letter_template=$1 WHERE id=$2 RETURNING id, exp_letter_template', [t || null, request.params.id]);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });

  /**
   * Save how this firm's shortlisting letter is laid out: the top, bottom and side
   * margins and the stamp and signature sizes. Only these are touched, so the live
   * preview can save without sending the whole firm record back.
   */
  fastify.put('/:id/letter-layout', { preHandler: requireWriter }, async (request, reply) => {
    const b = request.body || {};
    const num = (v, lo, hi) => {
      if (v === undefined) return undefined;
      if (v === null || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : undefined;
    };
    const f = {
      letter_top_margin: num(b.letter_top_margin, 0, 150),
      letter_bottom_padding: num(b.letter_bottom_padding, 0, 150),
      letter_lr_padding: num(b.letter_lr_padding, 0, 60),
      letter_stamp_scale: num(b.letter_stamp_scale, 0.3, 3),
      letter_sign_scale: num(b.letter_sign_scale, 0.3, 3),
    };
    const sets = [], vals = [];
    for (const [k, v] of Object.entries(f)) if (v !== undefined) { vals.push(v); sets.push(`${k}=$${vals.length}`); }
    if (!sets.length) return reply.code(400).send({ error: 'Nothing to save' });
    if (!(await canWriteInstitutes(request.user, [request.params.id]))) return reply.code(403).send({ error: 'You are not assigned to this firm.' });
    vals.push(request.params.id);
    const { rows } = await pool.query(
      `UPDATE institutes SET ${sets.join(', ')} WHERE id=$${vals.length}
       RETURNING id, letter_top_margin, letter_bottom_padding, letter_lr_padding, letter_stamp_scale, letter_sign_scale`, vals);
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    return rows[0];
  });

  /**
   * Logos only, as a second request.
   *
   * Logos are uploaded through FileReader.readAsDataURL, so this column holds
   * base64 data URIs, not links — they are exactly the blobs the list query
   * strips to keep it fast. Folding them back into the list would undo that,
   * but leaving them out meant an institute only ever showed its logo once its
   * detail page had been visited and merged one in.
   *
   * So: the list paints immediately with initials, this fills the logos in
   * behind it. Same visibility rules as the list — an editor must not be able
   * to enumerate logos for institutes they cannot otherwise see.
   */
  fastify.get('/logos', async (request, reply) => {
    let q = `SELECT i.id, i.logo FROM institutes i WHERE i.logo IS NOT NULL AND i.logo <> ''`;
    const params = [];
    q += instituteScope(request.user);
    if (request.user.role === 'editor') {
      params.push(request.user.id);
      q += ` AND i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length})`;
    }
    if (request.user.role === 'shortlist') {
      params.push(request.user.id);
      q += ` AND (i.created_by=$${params.length} OR i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length}))`;
    }
    if (request.user.role !== 'admin' && request.user.role !== 'superadmin') {
      params.push(request.user.id);
      q += ` AND (i.is_shortlisting_only IS NULL OR i.is_shortlisting_only = false
        OR i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length}))`;
    }
    const { rows } = await pool.query(q, params);
    return rows;
  });

  /**
   * Which statutory documents each institute holds — presence only.
   *
   * These columns store base64 uploads, so selecting them for all 25 institutes
   * would move megabytes to answer a yes/no question. Booleans instead: enough
   * to show who is missing what, and the file itself is still fetched only when
   * someone opens that institute.
   */
  fastify.get('/documents', async (request, reply) => {
    let q = `SELECT i.id,
        (i.ocr_registration IS NOT NULL AND i.ocr_registration <> '') AS ocr_registration,
        (i.ocr_renewal IS NOT NULL AND i.ocr_renewal <> '') AS ocr_renewal,
        (i.local_level_registration IS NOT NULL AND i.local_level_registration <> '') AS local_level_registration,
        (i.local_level_renewal IS NOT NULL AND i.local_level_renewal <> '') AS local_level_renewal,
        (i.vat_registration IS NOT NULL AND i.vat_registration <> '') AS vat_registration,
        (i.vat_extension IS NOT NULL AND i.vat_extension <> '') AS vat_extension,
        (i.tax_clearance_doc IS NOT NULL AND i.tax_clearance_doc <> '') AS tax_clearance_doc,
        (i.ctevt_affiliation IS NOT NULL AND i.ctevt_affiliation <> '') AS ctevt_affiliation,
        (i.ctevt_renewal IS NOT NULL AND i.ctevt_renewal <> '') AS ctevt_renewal
      FROM institutes i WHERE 1=1`;
    const params = [];
    if (request.user.role === 'editor') {
      params.push(request.user.id);
      q += ` AND i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length})`;
    }
    if (request.user.role === 'shortlist') {
      params.push(request.user.id);
      q += ` AND (i.created_by=$${params.length} OR i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length}))`;
    }
    if (request.user.role !== 'admin' && request.user.role !== 'superadmin') {
      params.push(request.user.id);
      q += ` AND (i.is_shortlisting_only IS NULL OR i.is_shortlisting_only = false
        OR i.id IN (SELECT institute_id FROM user_institutes WHERE user_id=$${params.length}))`;
    }
    const { rows } = await pool.query(q, params);
    return rows;
  });

  fastify.get('/:id', async (request, reply) => {
    const { id } = request.params;
    const [inst, assignments, nstb, tax, affiliations, infrastructure] = await Promise.all([
      // The same aggregates the list computes. The client merges this response
      // into its institutes array, so anything the list carries and this does
      // not is destroyed for that institute the moment it is opened — which is
      // how the dashboard's trainee and programme totals shrank as you browsed.
      pool.query(`
        SELECT i.*,
          COALESCE((SELECT SUM(ao.trainees)
                    FROM assignments a JOIN assignment_occupations ao ON ao.assignment_id = a.id
                    WHERE a.institute_id = i.id${assignmentScope(request.user, 'a')}), 0) AS total_trainees,
          COALESCE((SELECT SUM(appeared) FROM nstb_records WHERE institute_id = i.id), 0) AS total_st_appeared,
          COALESCE((SELECT COUNT(DISTINCT COALESCE('id:' || a.client_id::text,
                                                   'm:'  || NULLIF(a.client_name_manual, '')))
                    FROM assignments a WHERE a.institute_id = i.id${assignmentScope(request.user, 'a')}), 0) AS total_clients,
          COALESCE((SELECT COUNT(ap.id)
                    FROM affiliations af JOIN affiliation_programs ap ON ap.affiliation_id = af.id
                    WHERE af.institute_id = i.id), 0)           AS total_aff_programs
        FROM institutes i WHERE i.id = $1${instituteScope(request.user)}`, [id]),
      pool.query(`
        SELECT a.*,
          json_agg(ao.* ORDER BY ao.sort_order, ao.id) FILTER (WHERE ao.id IS NOT NULL) as occupations,
          json_agg(DISTINCT al.*) FILTER (WHERE al.id IS NOT NULL) as locations
        FROM assignments a
        LEFT JOIN assignment_occupations ao ON ao.assignment_id = a.id
        LEFT JOIN assignment_locations al ON al.assignment_id = a.id
        WHERE a.institute_id = $1${assignmentScope(request.user, 'a')}
        GROUP BY a.id ORDER BY a.fiscal_year DESC, a.id`, [id]),
      pool.query('SELECT * FROM nstb_records WHERE institute_id = $1 ORDER BY fiscal_year DESC', [id]),
      pool.query('SELECT * FROM tax_clearances WHERE institute_id = $1 ORDER BY fiscal_year DESC', [id]),
      pool.query(`
        SELECT af.*, json_agg(ap.* ORDER BY ap.sort_order) FILTER (WHERE ap.id IS NOT NULL) as programs
        FROM affiliations af
        LEFT JOIN affiliation_programs ap ON ap.affiliation_id = af.id
        WHERE af.institute_id = $1
        GROUP BY af.id ORDER BY af.affiliation_date DESC`, [id]),
      pool.query('SELECT * FROM institute_infrastructure WHERE institute_id = $1 ORDER BY sort_order, id', [id]),
    ]);
    if (!inst.rows.length) return reply.code(404).send({ error: 'Institute not found' });
    return {
      ...inst.rows[0],
      experience: assignments.rows,
      nstb: nstb.rows,
      taxClearance: tax.rows,
      affiliation: affiliations.rows,
      infrastructure: infrastructure.rows,
    };
  });

  fastify.post('/', async (request, reply) => {
    const role = request.user?.role;
    if (!role || (role !== 'admin' && role !== 'superadmin' && role !== 'shortlist')) {
      return reply.code(403).send({ error: 'Access denied' });
    }
    const { name, acronym, reg_no, reg_date, pan, permanent_account_no,
      contact_person, phone, email, address, type, status, renewal_due, remarks, logo, website,
      desc_template_id, narrative_template_id, services_template_id,
      google_map_link, latitude, longitude, is_shortlisting_only,
      letterhead, sign, stamp,
      ocr_registration, ocr_renewal, vat_registration, vat_extension,
      ctevt_affiliation, ctevt_renewal,
      name_np, address_np, contact_person_np,
      tax_clearance_doc, letter_top_margin, letter_lr_padding, letter_bottom_padding, mobile,
      service_type, local_level_registration, local_level_renewal,
      constitution_type, fax, contact_designation, local_agent, org_profile,
      total_staff, professional_staff, key_staff, cv_format, cv_activities_set, cv_show_events, cover_style } = request.body;
    if (!name) return reply.code(400).send({ error: 'name is required' });
    if (!reg_no && !is_shortlisting_only) return reply.code(400).send({ error: 'reg_no is required' });
    if (name.length > 300) return reply.code(400).send({ error: 'name too long (max 300 chars)' });
    if (remarks && remarks.length > 2000) return reply.code(400).send({ error: 'remarks too long (max 2000 chars)' });
    const createdBy = role === 'shortlist' ? request.user.id : null;
    const isShortlistingOnly = role === 'shortlist' ? true : !!is_shortlisting_only;
    const { rows } = await pool.query(
      `INSERT INTO institutes (name,acronym,reg_no,reg_date,pan,permanent_account_no,
        contact_person,phone,mobile,email,address,type,status,renewal_due,remarks,logo,website,
        desc_template_id,narrative_template_id,services_template_id,
        google_map_link,latitude,longitude,is_shortlisting_only,
        letterhead,sign,stamp,ocr_registration,ocr_renewal,vat_registration,vat_extension,
        ctevt_affiliation,ctevt_renewal,name_np,address_np,contact_person_np,tax_clearance_doc,
        letter_top_margin,letter_lr_padding,letter_bottom_padding,
        service_type,local_level_registration,local_level_renewal,created_by,
        constitution_type,fax,contact_designation,local_agent,org_profile,
        total_staff,professional_staff,key_staff,cv_format,cv_activities_set,cv_show_events,cover_style)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46,$47,$48,$49,$50,$51,$52,$53,$54,$55,$56) RETURNING *`,
      [name,acronym,reg_no||null,reg_date,pan,permanent_account_no,
       contact_person,phone,mobile||null,email,address,type,status||'Active',renewal_due,remarks,logo||null,website||null,
       desc_template_id||null,narrative_template_id||null,services_template_id||null,
       google_map_link||null,latitude||null,longitude||null,isShortlistingOnly,
       letterhead||null,sign||null,stamp||null,
       ocr_registration||null,ocr_renewal||null,vat_registration||null,vat_extension||null,
       ctevt_affiliation||null,ctevt_renewal||null,
       name_np||null,address_np||null,contact_person_np||null,tax_clearance_doc||null,
       letter_top_margin||null,letter_lr_padding||null,letter_bottom_padding||null,
       service_type||null,local_level_registration||null,local_level_renewal||null,createdBy,
       constitution_type||null,fax||null,contact_designation||null,local_agent||null,org_profile||null,
       total_staff||null,professional_staff||null,JSON.stringify(key_staff||[]),cv_format||null,ACTIVITY_SETS.includes(cv_activities_set)?cv_activities_set:null,cv_show_events!==false,cleanCoverStyle(cover_style)]
    );
    // Only a superadmin can mark a firm superadmin-only (the flag is not part of the insert above).
    if (role === 'superadmin' && request.body.is_superadmin_only === true) {
      const r = await pool.query('UPDATE institutes SET is_superadmin_only=TRUE WHERE id=$1 RETURNING *', [rows[0].id]);
      return reply.code(201).send(r.rows[0]);
    }
    return reply.code(201).send(rows[0]);
  });

  fastify.put('/:id', async (request, reply) => {
    const { id } = request.params;
    const role = request.user?.role;
    if (!role || (role !== 'admin' && role !== 'superadmin' && role !== 'editor' && role !== 'shortlist')) {
      return reply.code(403).send({ error: 'Write access required. Contact your administrator.' });
    }
    if (role !== 'superadmin') {
      const { rows: hidden } = await pool.query('SELECT 1 FROM institutes WHERE id=$1 AND is_superadmin_only IS TRUE', [id]);
      if (hidden.length) return reply.code(404).send({ error: 'Institute not found' });
    }
    if (role === 'editor') {
      const { rows: assigned } = await pool.query('SELECT 1 FROM user_institutes WHERE user_id=$1 AND institute_id=$2', [request.user.id, id]);
      if (!assigned.length) return reply.code(403).send({ error: 'Not assigned to this institute' });
    }
    if (role === 'shortlist') {
      const { rows: accessible } = await pool.query(
        `SELECT 1 FROM institutes WHERE id=$1 AND (created_by=$2 OR id IN (SELECT institute_id FROM user_institutes WHERE user_id=$2))`,
        [id, request.user.id]
      );
      if (!accessible.length) return reply.code(403).send({ error: 'Not assigned to this institute' });
    }
    const { name, acronym, reg_no, reg_date, pan, permanent_account_no,
      contact_person, phone, email, address, type, status, renewal_due, remarks, logo, website,
      desc_template_id, narrative_template_id, services_template_id,
      google_map_link, latitude, longitude, is_shortlisting_only,
      letterhead, sign, stamp,
      ocr_registration, ocr_renewal, vat_registration, vat_extension,
      ctevt_affiliation, ctevt_renewal,
      name_np, address_np, contact_person_np,
      tax_clearance_doc, letter_top_margin, letter_lr_padding, letter_bottom_padding, mobile,
      service_type, local_level_registration, local_level_renewal,
      constitution_type, fax, contact_designation, local_agent, org_profile,
      total_staff, professional_staff, key_staff, cv_format, cv_activities_set, cv_show_events, cover_style } = request.body;
    const { rows } = await pool.query(
      `UPDATE institutes SET name=$1,acronym=$2,reg_no=$3,reg_date=$4,pan=$5,
        permanent_account_no=$6,contact_person=$7,phone=$8,mobile=$9,email=$10,address=$11,
        type=$12,status=$13,renewal_due=$14,remarks=$15,logo=$16,website=$17,
        desc_template_id=$18,narrative_template_id=$19,services_template_id=$20,
        google_map_link=$21,latitude=$22,longitude=$23,is_shortlisting_only=$24,
        letterhead=$25,sign=$26,stamp=$27,
        ocr_registration=$28,ocr_renewal=$29,vat_registration=$30,vat_extension=$31,
        ctevt_affiliation=$32,ctevt_renewal=$33,
        name_np=$34,address_np=$35,contact_person_np=$36,tax_clearance_doc=$37,
        letter_top_margin=$38,letter_lr_padding=$39,letter_bottom_padding=$40,
        service_type=$41,local_level_registration=$42,local_level_renewal=$43,
        constitution_type=$45,fax=$46,contact_designation=$47,local_agent=$48,
        org_profile=$49,total_staff=$50,professional_staff=$51,key_staff=$52,cv_format=$53,cv_activities_set=$54,cv_show_events=$55,cover_style=$56
       WHERE id=$44 RETURNING *`,
      [name,acronym,reg_no||null,reg_date,pan,permanent_account_no,
       contact_person,phone,mobile||null,email,address,type,status,renewal_due,remarks,logo||null,website||null,
       desc_template_id||null,narrative_template_id||null,services_template_id||null,
       google_map_link||null,latitude||null,longitude||null,!!is_shortlisting_only,
       letterhead||null,sign||null,stamp||null,
       ocr_registration||null,ocr_renewal||null,vat_registration||null,vat_extension||null,
       ctevt_affiliation||null,ctevt_renewal||null,
       name_np||null,address_np||null,contact_person_np||null,tax_clearance_doc||null,
       letter_top_margin||null,letter_lr_padding||null,letter_bottom_padding||null,
       service_type||null,local_level_registration||null,local_level_renewal||null,id,
       constitution_type||null,fax||null,contact_designation||null,local_agent||null,
       org_profile||null,total_staff||null,professional_staff||null,JSON.stringify(key_staff||[]),cv_format||null,ACTIVITY_SETS.includes(cv_activities_set)?cv_activities_set:null,cv_show_events!==false,cleanCoverStyle(cover_style)]
    );
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    if (role === 'superadmin' && typeof request.body.is_superadmin_only === 'boolean') {
      const r = await pool.query('UPDATE institutes SET is_superadmin_only=$2 WHERE id=$1 RETURNING *', [id, request.body.is_superadmin_only]);
      return r.rows[0];
    }
    return rows[0];
  });

  fastify.delete('/:id', { preHandler: requireAdmin }, async (request, reply) => {
    await pool.query('DELETE FROM institutes WHERE id = $1', [request.params.id]);
    return { deleted: true };
  });
}

module.exports = plugin;
