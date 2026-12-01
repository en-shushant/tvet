# TVETtrack

A registry and reporting system for TVET (Technical and Vocational Education and Training) institutes in Nepal. Tracks assignments, NSTB skill tests, tax clearances, CTEVT affiliations and institute profiles, with a live Nepal administrative map. It also covers tenders, quotations, contracts, shortlists and a human-resource (trainer) pool.

---

## Live URL

https://tvet.shushant.app

---

## Architecture

```
Browser → tvet.shushant.app → Coolify (one Docker container, port 4000)
                                ├─ Fastify backend: /api/*, /health
                                ├─ Built React/Vite app (served from backend/public)
                                └─→ PostgreSQL (DATABASE_URL)
```

| Layer | Technology |
|-------|-----------|
| Frontend | React + Vite (`src/`), built to `dist/` |
| Backend | Node.js 20 + Fastify (`backend/`), serves the API and the built frontend |
| Database | PostgreSQL |
| Hosting | Coolify (cool.shushant.app), built from the `main` branch of this repo |
| Sign-in | Password, or single sign-on through Zitadel (OIDC, code flow + PKCE) |

The `Dockerfile` builds in two stages: Vite builds the frontend, then a Node 20 Alpine image installs the backend's production dependencies and copies the built frontend into `backend/public/`. The container health check calls `/health`.

---

## Project Structure

```
├── Dockerfile                   # Two-stage build (frontend, then backend)
├── index.html, vite.config.js   # Vite entry and config (dev proxy: /api → localhost:4000)
├── src/                         # React app
│   ├── App.jsx, main.jsx
│   ├── components/              # Screens and forms (InstituteList, TendersView, TrainerPool, ...)
│   ├── reports/                 # Printable and Word/PDF exports
│   ├── utils/                   # api.js (API client), auth.js (session)
│   └── constants/
├── test/                        # Vitest tests (frontend and backend)
├── public/                      # Static assets copied verbatim into the build
├── nepal_locations_final.json   # Province/district/local-level data
├── TVETtrack.html               # Legacy single-file app (kept for reference)
└── backend/
    ├── server.js                # Fastify app, route registration, startup migrations, /health
    ├── middleware/              # auth.js (JWT, role and access checks), visibility.js
    ├── lib/                     # oidc.js (SSO), hrDuplicates.js, cvWording.js, maintenance.js, ...
    ├── db/                      # pool.js, schema.sql, seed.sql
    └── routes/                  # One file per feature, mounted under /api/<name>
```

---

## API

Every route is under `/api/<name>`. All require `Authorization: Bearer <token>` except sign-in, `/api/auth/config` and the SSO redirects. The route files in `backend/routes/` are the source of truth:

`auth`, `users`, `institutes`, `assignments`, `nstb`, `tax`, `affiliations`, `clients`, `hr`, `tenders`, `occupations`, `templates`, `summary`, `documents`, `locations`, `occupation-tools`, `infrastructure`, `dashboard`, `shortlists`, `standing-lists`, `contracts`, `quotations`, `upload`, `transliterate`, `maintenance`.

`GET /health` (no auth) is used by the container health check.

### Sign-in and sessions

- `POST /api/auth/login` signs in with email and password (rate-limited, with a Cloudflare Turnstile check when `TURNSTILE_SECRET` is set).
- SSO: `/api/auth/oidc/login` → Zitadel → `/api/auth/oidc/callback` → `/api/auth/oidc/exchange`.
- A token lasts 30 days. On every request the server also checks that the user still exists and is active, takes their role from the database, and signs them out after 15 idle minutes (`IDLE_TIMEOUT_MINUTES`, `0` turns it off).
- Access to the HR pool and to tenders is a separate per-user grant, re-read from the database on each request.

---

## Database

The schema is in `backend/db/schema.sql`. Columns and tables added later are applied automatically on backend startup by `runMigrations()` in `server.js`: append an `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` statement to its list. Migrations are not rolled back by a rollback deploy.

---

## Local Development

```bash
# Backend (port 4000)
cd backend
npm install
# create backend/.env.local or .env with at least DATABASE_URL and JWT_SECRET
npm run db:setup      # creates the schema and seeds initial data
npm run dev           # nodemon

# Frontend (separate terminal, from the repo root)
npm install
npm run dev           # Vite; /api is proxied to http://localhost:4000
```

Tests and lint: `npm test` (eslint on `src` and `backend`, then vitest). The backend's own dependencies must be installed (`cd backend && npm install`) for the backend tests.

---

## Deployment (Coolify)

Settings are Coolify environment variables, never files in the repo. The code reads:

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | PostgreSQL connection |
| `JWT_SECRET` | Signs session tokens. **Required in production**: with `NODE_ENV=production` the server refuses to start without it. |
| `OIDC_COOKIE_SECRET` | Signs the short-lived SSO state cookie (falls back to `JWT_SECRET`) |
| `NODE_ENV`, `PORT` | Runtime (`production`, `4000`) |
| `IDLE_TIMEOUT_MINUTES` | Server-side idle sign-out, default 15 |
| `OIDC_ENABLED`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | SSO with Zitadel |
| `OIDC_REDIRECT_URI`, `OIDC_POST_LOGOUT_REDIRECT_URI`, `OIDC_SCOPES` | Return addresses and scopes (include the Zitadel roles scope) |
| `OIDC_ADMIN_GROUPS`, `OIDC_ROLE_MAP` | Which IdP roles map to admin or other roles |
| `OIDC_AUTO_CREATE`, `OIDC_RELINK_BY_EMAIL` | Create users on first SSO sign-in; link existing users by verified email (turn the second off once everyone has signed in through SSO) |
| `TURNSTILE_SECRET` | Cloudflare bot check on password sign-in |
| `CLOUDFLARE_*`, `CF_ACCOUNT_ID`, R2 variables | Cloudflare services and file storage |
| `NSTB_RESULT_URL`, `TRANSLIT_URL`, `CAP_SERVER_URL` | External services |

### To deploy

1. `npm test` and `npm run build` locally.
2. Commit and push to `main`. **A push alone does not deploy.**
3. Trigger a deploy in Coolify (dashboard, or `POST /api/v1/deploy?uuid=<app uuid>` with an API token).
4. Wait for the deployment status `finished`. A failed build leaves the old container running.
5. Check that https://tvet.shushant.app and https://tvet.shushant.app/health return 200.

### Rolling back

Redeploy the previous successful deployment from the app's Deployments tab in Coolify, or revert the commit on `main`, push and deploy again. Neither undoes schema changes.

### Troubleshooting

- Site works but changes are missing: hard refresh, and check the page loads the new chunk. Cloudflare or the browser may be caching old assets.
- SSO sign-in fails: check `OIDC_REDIRECT_URI` against the Zitadel app's redirect list, that the user's TVETtrack email matches their Zitadel email, and that the roles scope is set.
- `/health` is not 200: check `DATABASE_URL` and the container logs.
