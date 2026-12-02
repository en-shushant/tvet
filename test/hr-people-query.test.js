/**
 * The trainer pool list worked out "who can train what" once per person: each of the thousand people re-ran the
 * whole eligibility set, which took about 15 seconds on the live site (under a second locally, 17x slower than now).
 * It is now worked out once for everyone and joined. Checked against the SQL text, since a regression here is silent
 * on small data.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const hr = readFileSync(resolve(process.cwd(), 'backend/routes/hr.js'), 'utf8');
const listQuery = hr.slice(hr.indexOf("fastify.get('/people', async"), hr.indexOf("fastify.get('/people/:id'"));

describe('GET /people', () => {
  it('aggregates eligibility once and joins it, instead of a correlated subquery per person', () => {
    expect(listQuery).toMatch(/elig_agg AS \(/);
    expect(listQuery).toMatch(/main_agg AS \(/);
    expect(listQuery).toMatch(/level_agg AS \(/);
    expect(listQuery).toMatch(/LEFT JOIN elig_agg ea ON ea\.person_id = p\.id/);
    expect(listQuery).toMatch(/LEFT JOIN main_agg ma ON ma\.person_id = p\.id/);
    expect(listQuery).toMatch(/LEFT JOIN level_agg la ON la\.person_id = p\.id/);
  });
  it('does not look the eligibility sets up per person any more', () => {
    expect(listQuery).not.toMatch(/FROM eligible e JOIN occupations o ON o\.id = e\.occupation_id AND o\.is_active\s+WHERE e\.person_id = p\.id/);
    expect(listQuery).not.toMatch(/FROM main_granted m\s+WHERE m\.person_id = p\.id/);
    expect(listQuery).not.toMatch(/FROM level_ruled l\s+WHERE l\.person_id = p\.id/);
  });
  it('still returns the same three lists under the same names', () => {
    for (const name of ['eligible_occupations', 'main_occupations', 'level_ruled_occupations']) expect(listQuery).toContain(`AS ${name}`);
  });
});
