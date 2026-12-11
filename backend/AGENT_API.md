# Agent API

Lets software agents feed data in directly, with their own revocable keys (never a user's session).

**Make a key** (signed-in superadmin): `POST /api/agent/keys {"name":"nstb-reader-agent","scopes":["institutes:read","nstb:write","experience:write"]}`.
The key (`tvk_…`) is shown once; only its hash is stored. List: `GET /api/agent/keys`. Revoke: `DELETE /api/agent/keys/:id`.

**Use it** with the header `X-API-Key: tvk_…`:

- `GET /api/agent/docs` — what may be sent.
- `GET /api/agent/institutes?q=` — find an institute id (scope `institutes:read`).
- `POST /api/agent/nstb` (scope `nstb:write`) — `{ institute, dry_run?, records:[{ fiscal_year:"2076/77", occupation, level:1, applied, appeared, pass, letter_no?, letter_date?, letter_type?, remarks? }] }`, up to 500 a call.
  A record with the same year, trade and level (or the same numbers under a differently spelled trade) is updated; others are added.
  All or nothing: if any record is rejected (bad year, level, or pass > appeared > applied), nothing is written and the reply says which.
  `dry_run:true` reports what would happen and writes nothing.

- `POST /api/agent/experience` (scope `experience:write`) — a firm's past assignments: `{ institute, dry_run?, records:[{ assignment_name, fiscal_year, client?, training_type?, contract_value?, start_date?, end_date?, is_jv?, jv_partner_names?, duration_months?, total_person_months?, description_of_work?, narrative_description?, …, occupations?:[{ name_in_letter, trainees?, duration_hours?, level?, skill_test_appeared?, skill_test_pass?, employment_actual_pct?, locations?:[{ district, province?, local_levels?:[name] }] }] }] }`, up to 200 a call.
  Matched by year + assignment name; an update changes only the fields sent (occupations only if sent) and never renames. `client` links an existing client by name, else is kept as typed.
  An agent cannot mark a record restricted, change one that is, attach files, or delete. All or nothing. `GET /api/agent/docs` lists every field.

New data kinds are added by giving them a scope and an endpoint in `routes/agent.js`.
