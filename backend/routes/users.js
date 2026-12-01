// routes/users.js — user management (admin only)
const bcrypt = require('bcrypt');
const { pool } = require('../db/pool');
const { authenticate, requireAdmin, requireSuperAdmin, forgetUser } = require('../middleware/auth');

const ensureUserInstitutes = async () => {
  await pool.query(`CREATE TABLE IF NOT EXISTS user_institutes (
    user_id UUID NOT NULL,
    institute_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, institute_id)
  )`);
  await pool.query(`
    DO $$ BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name='user_institutes' AND column_name='user_id' AND data_type='integer'
      ) THEN
        DROP TABLE user_institutes;
        CREATE TABLE user_institutes (
          user_id UUID NOT NULL,
          institute_id INTEGER NOT NULL,
          PRIMARY KEY (user_id, institute_id)
        );
      END IF;
    END $$
  `);
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** A login email as it is stored: trimmed and lower-case, so "Ann@x.np" and "ann@x.np" are one address. */
const normaliseEmail = (v) => String(v ?? '').trim().toLowerCase();

async function plugin(fastify, opts) {
  fastify.addHook('preHandler', authenticate);

  fastify.get('/', { preHandler: requireAdmin }, async (request, reply) => {
    const query = request.user.role === 'superadmin'
      ? 'SELECT id, name, email, role, is_active, can_access_hr, can_access_tenders, photo, created_at FROM users ORDER BY created_at DESC'
      : "SELECT id, name, email, role, is_active, can_access_hr, can_access_tenders, photo, created_at FROM users WHERE role != 'superadmin' ORDER BY created_at DESC";
    const { rows } = await pool.query(query);
    return rows;
  });

  fastify.post('/', { preHandler: requireAdmin }, async (request, reply) => {
    const { name, email, password, role = 'editor', photo, can_access_hr, can_access_tenders } = request.body;
    if (!name || !email || !password) return reply.code(400).send({ error: 'name, email and password required' });
    if ((role === 'admin' || role === 'superadmin') && request.user.role !== 'superadmin') {
      return reply.code(403).send({ error: 'Only superadmin can create admin users' });
    }
    const loginEmail = normaliseEmail(email);
    if (!EMAIL_RE.test(loginEmail)) return reply.code(400).send({ error: 'Enter a valid email address.' });
    const { rows: [taken] } = await pool.query('SELECT 1 FROM users WHERE lower(email) = $1', [loginEmail]);
    if (taken) return reply.code(409).send({ error: 'Email already registered' });
    const hash = await bcrypt.hash(password, 10);
    try {
      const { rows } = await pool.query(
        'INSERT INTO users (name, email, password, role, is_active, photo, can_access_hr, can_access_tenders) VALUES ($1,$2,$3,$4,TRUE,$5,$6,$7) RETURNING id, name, email, role, is_active, can_access_hr, can_access_tenders, photo, created_at',
        [name, loginEmail, hash, role, photo||null, !!can_access_hr, !!can_access_tenders]
      );
      return reply.code(201).send(rows[0]);
    } catch(e) {
      if (e.code === '23505') return reply.code(409).send({ error: 'Email already registered' });
      throw e;
    }
  });

  fastify.put('/:id', { preHandler: requireAdmin }, async (request, reply) => {
    const { name, email, password, role, is_active, photo, can_access_hr, can_access_tenders } = request.body;
    /*
     * An admin may edit anyone below superadmin — names, access, active, an
     * admin's own details — but only a superadmin changes who is an admin or
     * touches a superadmin. The check is on a role *change*: refusing every
     * save whose role was "admin" left admins unable to edit any admin,
     * themselves included.
     */
    if (request.user.role !== 'superadmin') {
      const { rows: [target] } = await pool.query('SELECT role FROM users WHERE id = $1', [request.params.id]);
      if (!target) return reply.code(404).send({ error: 'Not found' });
      const elevated = (r) => r === 'admin' || r === 'superadmin';
      if (target.role === 'superadmin') return reply.code(403).send({ error: 'Only a superadmin can edit a superadmin account' });
      if (role !== target.role && (elevated(role) || elevated(target.role))) {
        return reply.code(403).send({ error: 'Only a superadmin can make someone an admin or change an admin’s role' });
      }
    }
    // The login email may be changed. It must look like an address and not belong to anyone else.
    // (Someone already linked to single sign-on is found by that link, so their sign-in is not affected.)
    const loginEmail = email == null ? null : normaliseEmail(email);
    if (loginEmail !== null) {
      if (!EMAIL_RE.test(loginEmail)) return reply.code(400).send({ error: 'Enter a valid email address.' });
      const { rows: [taken] } = await pool.query('SELECT 1 FROM users WHERE lower(email) = $1 AND id <> $2', [loginEmail, request.params.id]);
      if (taken) return reply.code(409).send({ error: 'Another user already has that email.' });
    }
    let q, params;
    if (password) {
      const hash = await bcrypt.hash(password, 10);
      q = 'UPDATE users SET name=$1, email=COALESCE($2, email), role=COALESCE($3, role), is_active=COALESCE($4, is_active), password=$5, photo=$6, can_access_hr=$7, can_access_tenders=$9 WHERE id=$8 RETURNING id, name, email, role, is_active, can_access_hr, can_access_tenders, photo, created_at';
      params = [name, loginEmail, role, is_active, hash, photo||null, !!can_access_hr, request.params.id, !!can_access_tenders];
    } else {
      q = 'UPDATE users SET name=$1, email=COALESCE($2, email), role=COALESCE($3, role), is_active=COALESCE($4, is_active), photo=$5, can_access_hr=$6, can_access_tenders=$8 WHERE id=$7 RETURNING id, name, email, role, is_active, can_access_hr, can_access_tenders, photo, created_at';
      params = [name, loginEmail, role, is_active, photo||null, !!can_access_hr, request.params.id, !!can_access_tenders];
    }
    let rows;
    try { ({ rows } = await pool.query(q, params)); }
    catch (e) { if (e.code === '23505') return reply.code(409).send({ error: 'Another user already has that email.' }); throw e; }
    if (!rows.length) return reply.code(404).send({ error: 'Not found' });
    forgetUser(request.params.id);
    return rows[0];
  });

  fastify.delete('/:id', { preHandler: requireSuperAdmin }, async (request, reply) => {
    await pool.query('DELETE FROM users WHERE id=$1', [request.params.id]);
    forgetUser(request.params.id);
    return { deleted: true };
  });

  fastify.get('/:id/institutes', { preHandler: requireAdmin }, async (request, reply) => {
    await ensureUserInstitutes();
    const { rows } = await pool.query(
      'SELECT institute_id FROM user_institutes WHERE user_id=$1', [request.params.id]
    );
    return rows.map(r => r.institute_id);
  });

  fastify.put('/:id/institutes', { preHandler: requireAdmin }, async (request, reply) => {
    const client = await pool.connect();
    try {
      await ensureUserInstitutes();
      const { institute_ids = [] } = request.body;
      await client.query('BEGIN');
      await client.query('DELETE FROM user_institutes WHERE user_id=$1', [request.params.id]);
      for (const iid of institute_ids) {
        await client.query('INSERT INTO user_institutes (user_id, institute_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [request.params.id, iid]);
      }
      await client.query('COMMIT');
      return { assigned: institute_ids };
    } catch(e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  });
}

module.exports = plugin;
