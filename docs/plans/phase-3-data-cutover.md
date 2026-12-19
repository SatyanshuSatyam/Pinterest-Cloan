# Phase 3 — Data migration and local cutover

Branch: `migration/phase-3-data-cutover` (from `60478d4`).
Status: **draft — awaiting approval.** No data, env, or code changes until approved.

## 1. Goal and guardrails

Move the current Supabase data into the persistent local Docker PostgreSQL 17
database (`pixlery`), switch the local Express runtime to `app_user` on
`127.0.0.1:5432/pixlery`, and verify the result without changing application
behavior or the frontend.

Guardrails:

- Never print, commit, or expose secrets. Secret-bearing files (`server/.env`,
  `.env.docker`) are only touched programmatically if approved; output is limited
  to key names/status booleans.
- Do not modify the frontend (`src/`), baseline migration, or schema shape.
- Do not write to Supabase. Only read-only preflight queries and backups.
- No destructive SQL (`DROP`, `TRUNCATE`, `down -v`). The restore is additive
  into an empty local `pixlery` database and aborts before writing if any
  application table is non-empty.
- Keep `JWT_SECRET` unchanged so existing tokens stay valid.
- Cloudinary stays the image host; only URL strings move in Postgres.
- Backups stay outside WSL in `C:\Users\satya\PixleryBackups`.

Not in scope for Phase 3: external/hosted deployment (the repository has no
deployment config), Supabase project deletion or key rotation, frontend changes,
schema migrations, or removing historical `supabase/migrations/` files. If a
hosted backend is still serving production traffic, its deployment requires a
separate approved step/runbook.

## 2. Current verified state

- Local Docker PostgreSQL 17 (`17.12`) is healthy on `127.0.0.1:5432`.
- Persistent `pixlery` has `schema_migrations = 1` baseline applied and all seven
  application tables have **0 rows** (verified 2026-12-19).
- Phase 2 code uses `pg.Pool` (`DATABASE_URL`), has no `@supabase/supabase-js`
  runtime references, and passed 43/43 parity fixtures and 10 integration tests
  (1 Windows-skipped SIGTERM test).
- Latest Supabase backup:
  `C:\Users\satya\PixleryBackups\supabase_public_20261219T080646Z.dump`
  (live counts: `users=102, pins=422, pin_likes=184, pin_saves=109,
  user_follows=774, boards=0, comments=0`).
- `server/.env` currently still has the pre-Phase-2 configuration; Phase 2
  deliberately left it untouched.

## 3. Cutover procedure

### 3.1 Final snapshot and preflight

1. Confirm no writes are occurring against Supabase during the cutover window;
   if a live backend is serving traffic, stop/freeze it first or pause here.
2. Run `scripts/preflight-supabase.sh` to take a fresh verified backup:
   server version, no table drift, policy count, and per-table row counts.
3. Record the fresh dump path and counts in a temp working file outside the repo.
4. Optionally take a safety backup of the empty local `pixlery` database using
   `scripts/backup.sh` before loading anything.

### 3.2 Read-only data fingerprint (live vs local)

- Compute deterministic per-table content fingerprints from live Supabase using
  read-only `psql` queries (`SET TIME ZONE 'UTC'`; count plus `md5` of rows
  ordered by primary key). Only counts/digests are printed — never row contents
  or secrets.
- Connection parsing for the read-only live queries reuses the existing
  `scripts/preflight-supabase.sh` approach: read only the `SUPABASE_DB_URL=` line
  from `server/.env` in-process, strip one outer bracket pair, never print.
- This requires a write-free window; if writes cannot be frozen, fingerprinting
  falls back to comparing local restored rows to the freshly taken dump only and
  documents that limitation.

### 3.3 Load snapshot data into persistent `pixlery`

1. Pre-check: query `pixlery` counts; abort if any of the seven application
   tables is non-empty or if `schema_migrations` is not `1` baseline row.
2. Restore **data only** from the fresh Supabase dump into `pixlery` inside the
   PG17 container as `postgres`:
   - `pg_restore --data-only --disable-triggers --single-transaction
     --exit-on-error -d pixlery < fresh-snapshot.dump`.
   - `--disable-triggers` preserves existing `updated_at` values and avoids
     load-order trigger issues; it is re-enabled by `pg_restore` inside the same
     transaction. It requires the superuser role (break-glass, one-time load
     only; Express never uses it).
   - No schema objects or `schema_migrations` are touched by `--data-only`.
3. Post-load checks:
   - per-table row counts equal the fresh snapshot preflight counts;
   - referential integrity: zero orphan rows for every FK relationship
     (`pins.user_id`, `pin_likes.pin_id/user_id`, `pin_saves.pin_id/user_id/
     board_id`, `user_follows.follower_id/following_id`, `boards.user_id`,
     `comments.pin_id/user_id`);
   - all four `updated_at` triggers still present and enabled;
   - local per-table fingerprints equal the live fingerprints (when frozen);
   - `scripts/migrate.sh` remains idempotent (`applied=0 skipped=1`).
4. Create a fresh local backup with `scripts/backup.sh` and verify it with
   `pg_restore --list`.

### 3.4 Switch local runtime environment

1. Before editing `server/.env`, start the Phase 2 API with an environment
   override (`DATABASE_URL` from `.env.docker` `app_user` password, URL-encoded)
   and run the read-only API smoke suite against restored `pixlery`.
2. If smoke checks pass, programmatically update `server/.env` in place:
   - add/replace `DATABASE_URL=postgresql://app_user:<url-encoded-password>@127.0.0.1:5432/pixlery`
     using the value from `.env.docker` (never printed);
   - preserve all existing lines/values (`JWT_SECRET`, Cloudinary, `PORT`,
     `NODE_ENV`, `CLIENT_URL`) byte-for-byte where possible;
   - leave existing Supabase lines untouched for now as rollback safety (the new
     code does not read them); removing them / rotating Supabase credentials is a
     post-cutover cleanup step;
   - script reports only which key names were found/updated.
3. Start the server normally (no env override) on an ephemeral port and verify it
   connects to local `pixlery` and shuts down cleanly when stopped.

### 3.5 Read-only API smoke against restored data

Start the Phase 2 server against `pixlery` and verify representative endpoints
return `200` and internally consistent shapes/counts without mutating data:

- `/api/health`
- `/api/pins` (pagination/filter/search), `/api/pins/:id`, related, comments
- `/api/users/search`, `/api/users/:id`, user pins, followers/following
- `/api/boards/user/:userId`
- `/api/auth/me` and own saved list using a token signed in-process with the
  existing `JWT_SECRET` (loaded from env, never printed) for an existing user id
- auth/error edge cases (401/403/404) unaffected by the data move

Phase 2's 43-fixture parity diff remains the response-shape proof; Phase 3
fingerprints prove the restored dataset equals the frozen source.

## 4. Regression and completion checks

- Recreate scratch local database `pixlery_test` from baseline + fresh snapshot
  data, run `npm test` as `app_user`, then drop only that scratch database.
- `npm run lint`; `npm run build` sanity; `bash -n` on touched shell scripts;
  `node --check` on touched/modified JS if any.
- `docker compose up -d` reports healthy; `docker compose ps` shows only
  `pixlery-postgres` healthy on loopback.
- No `src/` changes; no secrets or live data fixtures added to repo/temp logs.
- Update `docs/progress.md` with Phase 3 results and remaining post-cutover
  items; commit on `migration/phase-3-data-cutover` and push the branch.

## 5. Rollback

- If data load or verification fails before `.env` update: local `pixlery` can be
  left untouched/aborted; Supabase remains the source and `.env` is unchanged.
  If data was partially committed, the import is single-transaction so it rolls
  back automatically.
- If smoke fails after `.env` update: old Supabase keys remain in `server/.env`;
  rollback is checking out/redeploying the pre-Phase-3 commit and using existing
  Supabase config. No external service was changed.
- No Supabase resources are deleted or rotated during this phase.

## 6. Approvals needed before implementation

1. **Plan approval** (this document).
2. **Restore snapshot into persistent local `pixlery`**: permission to load the
   fresh Supabase snapshot data into the empty local Docker `pixlery` database
   (baseline schema retained; aborts if non-empty).
3. **Update `server/.env` programmatically**: permission to read it in-process to
   add `DATABASE_URL` from `.env.docker`, preserving existing secrets/lines and
   never printing values. Confirm leaving existing Supabase lines in place for
   rollback is acceptable.
4. **Read-only live fingerprints**: permission to run read-only count/hash queries
   against Supabase using the existing `SUPABASE_DB_URL` line parser (no row data
   printed, no writes).
5. **Write-free window**: confirm no writes to Supabase during the final snapshot
   and fingerprint step (or tell me if a live backend needs coordinating).
6. **Scratch test database**: permission to create and later drop `pixlery_test`
   for the Phase 3 regression run.
7. **Scope confirmation**: Phase 3 covers the local environment here. If a hosted
   production backend exists, provide its deployment target/details separately;
   it is not changed by this plan.

## 7. Definition of done (Phase 3)

- Fresh Supabase preflight backup verified and recorded.
- Persistent `pixlery` holds snapshot data with counts/fingerprints/FK/triggers
  matching the frozen source; `schema_migrations` still has exactly baseline.
- Local `server/.env` has `DATABASE_URL` for `app_user`; `JWT_SECRET` unchanged;
  no secret values printed or committed.
- Read-only API smoke passes against restored `pixlery`; Phase 2 integration
  suite, lint, and build pass; scratch DB dropped.
- Post-restore local backup verified; `docs/progress.md` updated; branch
  committed and pushed.
