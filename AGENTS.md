# Migration rules

Goal: replace `@supabase/supabase-js` with `pg` plus Dockerized PostgreSQL 17
(Supabase live database is 17.4; target must be same or newer).
Keep all `/api` routes and response shapes identical.

- NEVER read or print `server/.env` or any secrets. Use `.env.example` files.
- Do not modify the frontend (`src/`) unless explicitly asked.
- Never edit an applied migration; add a new one.
- Never run destructive commands (`docker compose down -v`, `DROP`, `TRUNCATE`)
  without asking first.
- Parameterized SQL only. No string-concatenated queries.
- Every phase: write a plan first, wait for approval, implement, run tests, and
  update `docs/progress.md`.
- Definition of done: `docker compose up` works, tests pass, lint passes, and
  the parity diff is clean.

## Phase 1 layout

| Path | Purpose |
| --- | --- |
| `compose.yaml` | PostgreSQL 16 service, named volume, loopback-only port |
| `docker/initdb/` | One-time role bootstrap (runs only on an empty volume) |
| `migrations/` | Numbered SQL migrations; `0001_baseline.sql` is the clean schema |
| `scripts/migrate.sh` | `psql` migration runner with checksums |
| `.env.docker` | Real Docker secrets (gitignored) |
| `.env.docker.example` | Placeholders only |

## Roles

- `app_owner` — owns the database and tables, runs migrations. DDL.
- `app_user` — what Express connects as. `USAGE` on `public` plus
  `SELECT/INSERT/UPDATE/DELETE` only. No DDL, no `CREATE` on `public`.
- `postgres` — container superuser. Break-glass only; never used by the app.
