/**
 * A token proves who someone is; the database decides what they may still do.
 * A suspended, deleted or demoted user is refused or downgraded on their next request,
 * even though their 30-day token has not expired.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
process.env.IDLE_TIMEOUT_MINUTES = '0';
const jwt = require('../backend/node_modules/jsonwebtoken');
const { authenticate, requireAdmin, forgetUser, setUserLookup, JWT_SECRET } = require('../backend/middleware/auth.js');

let row;
const call = async (claims = { id: 'u1', role: 'admin' }) => {
  const token = jwt.sign(claims, JWT_SECRET, { expiresIn: '30d' });
  const reply = { status: 200, body: null, code(n) { this.status = n; return this; }, send(b) { this.body = b; return this; } };
  const request = { headers: { authorization: `Bearer ${token}` } };
  await authenticate(request, reply);
  return { reply, request };
};

describe('authenticate checks the user against the database', () => {
  beforeEach(() => { row = { role: 'admin', is_active: true }; setUserLookup(async () => row); });

  it('lets an active user through', async () => {
    expect((await call()).reply.status).toBe(200);
  });

  it('refuses a suspended user, with a code the page can act on', async () => {
    row = { role: 'admin', is_active: false };
    const { reply } = await call();
    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ code: 'suspended' });
  });

  it('refuses a user who has been deleted', async () => {
    row = null;
    expect((await call()).reply.status).toBe(401);
  });

  it('uses the database role, so a demoted admin is no longer an admin', async () => {
    row = { role: 'viewer', is_active: true };
    const { request } = await call({ id: 'u1', role: 'admin' });
    expect(request.user.role).toBe('viewer');
    const reply = { status: 200, code(n) { this.status = n; return this; }, send() { return this; } };
    await requireAdmin(request, reply);
    expect(reply.status).toBe(403);
  });

  it('applies a change at once once the user is forgotten, not after the cache expires', async () => {
    expect((await call()).reply.status).toBe(200);
    row = { role: 'admin', is_active: false };
    expect((await call()).reply.status).toBe(200);   // still cached: a few seconds of lag is the price of one query per burst
    forgetUser('u1');
    expect((await call()).reply.status).toBe(403);
  });

  it('refuses rather than waves through when the database cannot be reached', async () => {
    setUserLookup(async () => { throw new Error('connection refused'); });
    expect((await call()).reply.status).toBe(503);
  });
});
