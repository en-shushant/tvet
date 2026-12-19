// routes/dashboard.js
const { pool } = require('../db/pool');
const { authenticate } = require('../middleware/auth');
const { assignmentScope, instituteScope } = require('../middleware/visibility');

async function plugin(fastify, opts) {
  fastify.addHook('preHandler', authenticate);

  // Returns counts of records added/updated in the last 30 days
  fastify.get('/activity', async (request, reply) => {
    const [assignments, tax, nstb, affiliations, institutes] = await Promise.all([
      pool.query(`SELECT COUNT(*) FROM assignments a WHERE a.created_at >= NOW() - INTERVAL '30 days'${assignmentScope(request.user, 'a')}`),
      pool.query(`SELECT COUNT(*) FROM tax_clearances WHERE created_at >= NOW() - INTERVAL '30 days'`),
      pool.query(`SELECT COUNT(*) FROM nstb_records WHERE created_at >= NOW() - INTERVAL '30 days'`),
      pool.query(`SELECT COUNT(*) FROM affiliations WHERE created_at >= NOW() - INTERVAL '30 days'`),
      pool.query(`SELECT COUNT(*) FROM institutes WHERE created_at >= NOW() - INTERVAL '30 days'`),
    ]);
    return {
      assignments: parseInt(assignments.rows[0].count),
      tax: parseInt(tax.rows[0].count),
      nstb: parseInt(nstb.rows[0].count),
      affiliations: parseInt(affiliations.rows[0].count),
      institutes: parseInt(institutes.rows[0].count),
    };
  });

  /**
   * Registry-wide totals for the dashboard.
   *
   * GET /institutes omits assignments entirely (`'[]'::json AS experience`) and
   * carries no district data, so these cannot be derived on the client — the
   * dashboard would have to invent them. Counted here instead.
   */
  fastify.get('/totals', async (request, reply) => {
    // Optional "last N fiscal years" window: only assignments from this FY on.
    // Validated to the BS "YYYY/YY" shape and bound as a parameter.
    const from = String((request.query || {}).from || '').trim();
    if (from && !/^\d{4}\/\d{2}$/.test(from)) {
      return reply.code(400).send({ error: 'from must look like 2078/79' });
    }
    // Optional training-hours band: an assignment counts when any of its occupations runs at least this many hours.
    const rawHours = String((request.query || {}).min_hours || '').trim();
    if (rawHours && !/^\d{1,4}$/.test(rawHours)) return reply.code(400).send({ error: 'min_hours must be a whole number' });
    const minHours = rawHours ? parseInt(rawHours, 10) : 0;
    const hours = minHours ? ` AND EXISTS (SELECT 1 FROM assignment_occupations hx WHERE hx.assignment_id = a.id AND hx.duration_hours >= ${minHours})` : '';
    const fy = (from ? ' AND a.fiscal_year >= $1' : '') + hours;
    const args = from ? [from] : [];
    const [assignments, clients, districts, byFy, sums, st] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS n FROM assignments a WHERE 1=1${fy}${assignmentScope(request.user, 'a')}`, args),
      // Distinct clients actually engaged, not rows in the clients table.
      pool.query(`SELECT COUNT(DISTINCT a.client_id)::int AS n FROM assignments a WHERE a.client_id IS NOT NULL${fy}${assignmentScope(request.user, 'a')}`, args),
      // Districts live in the per-occupation locations JSONB.
      pool.query(`
        SELECT COUNT(DISTINCT loc->>'district')::int AS n
        FROM assignment_occupations ao
        JOIN assignments a ON a.id = ao.assignment_id
        CROSS JOIN LATERAL jsonb_array_elements(COALESCE(ao.locations, '[]'::jsonb)) AS loc
        WHERE COALESCE(loc->>'district', '') <> ''${fy}${assignmentScope(request.user, 'a')}`, args),
      pool.query(`
        SELECT a.fiscal_year AS fy,
               COUNT(DISTINCT a.id)::int AS assignments,
               COALESCE(SUM(ao.trainees), 0)::int AS trainees
        FROM assignments a
        LEFT JOIN assignment_occupations ao ON ao.assignment_id = a.id
        WHERE COALESCE(a.fiscal_year, '') <> ''${fy}${assignmentScope(request.user, 'a')}
        GROUP BY a.fiscal_year
        ORDER BY a.fiscal_year`, args),
      // Trainee and skill-test sums for the window; firms kept only for
      // shortlisting never count towards registry figures.
      pool.query(`
        SELECT COALESCE(SUM(ao.trainees), 0)::int AS trainees,
               COALESCE(SUM(ao.skill_test_appeared), 0)::int AS st_appeared
        FROM assignments a
        JOIN institutes i ON i.id = a.institute_id
        JOIN assignment_occupations ao ON ao.assignment_id = a.id
        WHERE COALESCE(i.is_shortlisting_only, false) = false${fy}${assignmentScope(request.user, 'a')}`, args),
      // Skill-test appeared comes from the NSTB results, not from assignments.
      pool.query(`
        SELECT COALESCE(SUM(n.appeared), 0)::int AS n
        FROM nstb_records n
        JOIN institutes i ON i.id = n.institute_id
        WHERE COALESCE(i.is_shortlisting_only, false) = false${from ? ' AND n.fiscal_year >= $1' : ''}${instituteScope(request.user, 'i')}`, args),
    ]);
    return {
      from, minHours,
      assignments: assignments.rows[0].n,
      clients: clients.rows[0].n,
      districts: districts.rows[0].n,
      trainees: sums.rows[0].trainees,
      stAppeared: minHours ? sums.rows[0].st_appeared : st.rows[0].n,
      byFy: byFy.rows,
    };
  });
}

module.exports = plugin;
