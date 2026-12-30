# Migration Progress

One branch per phase. Current branch: `migration/phase-4-cleanup`.

## Decisions

| Date | Decision |
| --- | --- |
| 2026-12-18 | Docker Engine runs inside the existing WSL Ubuntu distro. |
| 2026-12-18 | Cloudinary stays as the image host; only Postgres moves. |
| 2026-12-18 | Migration tool: plain numbered SQL files plus `scripts/migrate.sh` (`psql` + `schema_migrations` checksums). |
| 2026-12-19 | Supabase live database is **Postgres 17.4**, so the target is pinned **`postgres:17`** (local is 17.12), not 16. Same-or-newer rule. |
| 2026-12-18 | Roles: `app_owner` (DDL/migrations, owns tables) and `app_user` (DML only). `postgres` is break-glass. |
| 2026-12-18 | RLS is dropped in the baseline; all 16 live policies are permissive and provided no protection. |
| 2026-12-19 | Backup destination approved: `C:\Users\satya\PixleryBackups` (`/mnt/c/Users/satya/PixleryBackups`), outside WSL. |
| 2026-12-19 | Production CORS origin: `CLIENT_URL=https://satyanshusatyam.github.io/Pinterest-Cloan`. |
| 2026-12-19 | Supabase dashboard drift (storage buckets, cron, webhooks, hand-made objects) remains unknown by user decision. |
| 2026-12-19 | Backup/restore uses container PG17 tools; host client is 18. |
| 2026-12-19 | Phase 3 cutover is local-only (no hosted backend config in repo); old Supabase keys stay in `server/.env` for rollback until rotated/removed later. |
| 2026-12-19 | Phase 4 removes legacy Supabase files and active Supabase keys from local `server/.env`; no local backup copy retained. External Supabase credential/project cleanup and off-machine backups remain follow-ups. |

## Environment

- WSL distro: `Ubuntu 26.04.1 LTS` (systemd enabled; `docker.service` enabled at boot).
- Docker Engine `29.1.3`, Docker Compose `2.40.3`; user `satyam` in `docker` group.
- Container image: `postgres:17` (server `17.12`). Host client: `psql`/`pg_dump` 18.7.
- `.env.docker` holds generated random passwords (gitignored, mode 600, values never printed).
- `server/.env` was not edited. Only its `SUPABASE_DB_URL` line was read (with user permission).

## Phase 1 — Database in Docker

Status: **complete** (local stack + Supabase preflight/backup/parity).

### Files added

- `compose.yaml` — `postgres:17`, `127.0.0.1:5432:5432`, `restart: unless-stopped`,
  `pg_isready` healthcheck, `TZ`/`PGTZ` = UTC, named volume, init scripts mount.
- `docker/initdb/01-roles.sh` — creates `app_owner`/`app_user`, revokes
  `PUBLIC` access, database ownership, default privileges.
- `migrations/0001_baseline.sql` — clean schema from both Supabase migrations;
  RLS enable/policies removed; `pin_saves.board_id` added via `ALTER` last to
  match live column order; no `BEGIN/COMMIT`.
- `scripts/migrate.sh` — checksummed `psql` runner; transaction + bookkeeping
  per file; refuses edited migrations; grants DML to `app_user`.
- `scripts/backup.sh` — `pg_dump -Fc --schema=public --no-owner --no-privileges`
  to the Windows backup folder via the PG17 container tools.
- `scripts/restore.sh` — restores a dump into a **new** DB (never overwrites);
  skips duplicate `CREATE SCHEMA public`; reapplies grants.
- `scripts/preflight-supabase.sh` — version, table drift, policies, row counts,
  and full backup. Reads `SUPABASE_DB_URL` env or only that line from `server/.env`.
- `scripts/backup-daily.sh` — scheduled wrapper: starts Docker if WSL just
  booted, runs `backup.sh`, appends to `backup.log`. Symlinked in WSL at
  `/usr/local/bin/pixlery-backup.sh`.
- `.env.docker.example`, `.env.docker` (ignored), `.gitignore`, `AGENTS.md`.

### Supabase preflight (2026-12-19)

- Connection: direct host `db.qrzpifjgjkxaqlhpzjdi.supabase.co` resolves to IPv6
  only and this network has no IPv6 route. Session pooler used instead:
  `aws-0-ap-south-1.pooler.supabase.com:5432`, user
  `postgres.qrzpifjgjkxaqlhpzjdi`, `sslmode=require`.
- Note on `server/.env`: the stored `SUPABASE_DB_URL` wraps the password in
  `[` `]` and the password itself contains `@` and brackets. `preflight-supabase.sh`
  parses the URI into `PG*` variables and strips one outer bracket pair; values
  are never printed. Consider encoding/fixing the stored URL later.
- Server version: `17.4` (`server_version_num=170004`).
- Public tables: exactly `boards, comments, pin_likes, pin_saves, pins,
  user_follows, users` — **no table drift**.
- RLS policies live: **16** (all permissive; intentionally not migrated).
- Row counts: `users=102`, `pins=422`, `pin_likes=184`, `pin_saves=109`,
  `user_follows=774`, `boards=0`, `comments=0`.
- Initial backups (custom format, `--schema=public --no-owner --no-privileges`,
  verified with `pg_restore --list`):
  - `C:\Users\satya\PixleryBackups\supabase_public_20261219T074121Z.dump` (108K)
  - `C:\Users\satya\PixleryBackups\supabase_public_20261219T074758Z.dump` (108K)

### Parity vs Supabase (live + local 17.12)

Compared via `information_schema` / catalog queries on both servers:

| Aspect | Result |
| --- | --- |
| Columns (name, order, type, nullable, default) | **identical** |
| Constraints (PK, FK, UNIQUE, CHECK + definitions) | **identical** |
| Indexes (names + definitions) | **identical** |
| Triggers (names, timing, events, function) | **identical** |
| Functions (`update_updated_at_column`, invoker) | **identical** |
| RLS enabled flags | live `true` (7 tables) → local `false` (intentional) |
| Policy count | live `16` → local `0` (intentional) |
| Local-only table | `public.schema_migrations` (runner bookkeeping) |

### Local validation (Postgres 17)

| Check | Result |
| --- | --- |
| `docker compose up -d` healthy | PASS (`17.12`) |
| Baseline applies to empty volume | PASS (`applied=1`) |
| Re-run is idempotent | PASS (`skipped=1`) |
| `app_user` DML | PASS |
| `app_user` DDL (`CREATE TABLE`) | PASS — denied (`permission denied for schema public`) |
| `app_user` reads `schema_migrations` | PASS — denied |
| Local backup + restore into fresh DB | PASS — schema + counts identical |
| Scratch DB cleanup | DONE — validation DBs dropped |

### Notes

- First PG16 attempt exposed `pg_dump` 18 vs PG16 `transaction_timeout`
  incompatibility; all dump/restore tooling now uses the PG17 container.
- PG16 volume and container were removed with user approval and rebuilt on
  `postgres:17` after discovering Supabase 17.4.
- Scratch validation databases were dropped with user approval.

### Scheduled backup

- Windows Task Scheduler task `Pixlery Postgres Daily Backup`, daily at 02:00
  local time, action `wsl.exe -d Ubuntu -u root -- bash /usr/local/bin/pixlery-backup.sh`.
- Verified by running the task manually: appends to
  `C:\Users\satya\PixleryBackups\backup.log` and writes `pixlery_<UTC>.dump`.
- Dumps stay on the same machine (Windows filesystem, outside WSL). Off-machine
  copy is still recommended before cutover.

### Remaining follow-ups (after Phase 4)

- Off-machine copy of backups.
- Rotate/delete Supabase keys and database password in the external Supabase
  account; legacy local keys were removed in Phase 4.
- Hosted production deployment, if needed, requires its own approved runbook.
- Keep `JWT_SECRET` unchanged.

## Phase 2 — Data layer (`pg`)

Status: **complete** (all `/api` routes ported; parity and integration tests pass).

Approved plan: `docs/plans/phase-2-data-layer.md`.

### Files changed

- `server/config/database.js` — `pg.Pool` from `DATABASE_URL`, optional `PGSSLMODE`
  / `PG_POOL_MAX`, pool error handler, `tryQuery` / `queryOne` / `queryMaybeOne` /
  `withTransaction` / `closePool`, and a timestamptz (OID 1184) parser that emits
  PostgREST-style ISO strings (`+00:00`, preserved fractional precision).
- `server/utils/pins.js` — shared `PIN_SELECT_COLUMNS` (embedded `users`,
  `pin_likes`, `pin_saves` as JSON), `transformPin` / `transformPins`,
  `getCommentsCount`, race-safe `getOrCreateDefaultBoard`; removed
  `isMissingSchema` schema-fallback logic.
- `server/middleware/auth.js` — explicit user column list (includes `updated_at`,
  excludes `password_hash`), same 401 behavior.
- `server/routes/auth.js` — parameterized queries, unique violation handling
  (`23505`), unchanged signup/login/me/check-username response shapes.
- `server/routes/users.js` — parameterized list/profile/save/search/follow
  queries; transactions + delete-returning + `ON CONFLICT` toggles; escaped
  `ILIKE` wildcards for search.
- `server/routes/boards.js` — parameterized board CRUD, embedded owner shape,
  aggregated `pins_count` / `cover_url` enrichment.
- `server/routes/pins.js` — parameterized feed filters (search/category/exclude/
  following), detail/related/comments, transactions for like/save toggles and
  board moves, Cloudinary cleanup preserved.
- `server/server.js` — graceful `SIGINT`/`SIGTERM` shutdown closing HTTP server
  and pool, with forced-exit timer.
- `server/package.json`, `server/package-lock.json` — added `pg`, removed
  `@supabase/supabase-js`, added `test: node --test`.
- `server/.env.example` — `DATABASE_URL` and optional pool/SSL notes.
- `server/test/api.test.js` — integration suite (starts real server on ephemeral
  port, `app_user` DSN against scratch `*_test` database).
- `readme.md` — backend/database setup references updated.
- `scripts/restore.sh` — guard so `schema_migrations` revoke is skipped when a
  dump has no migration bookkeeping table.

`server/.env` was not edited or read during Phase 2; tests inject env vars.

### Validation

| Check | Result |
| --- | --- |
| Fresh Supabase preflight + backup | PASS — no drift, counts unchanged; snapshot `supabase_public_20261219T080646Z.dump` |
| Scratch DB `pixlery_test` from baseline + snapshot data | PASS — counts match live snapshot; `app_user` denied `schema_migrations` |
| Read-only parity fixtures (old Supabase server → new `pg` server) | PASS — 43/43 responses deep-equal (timestamps, shapes, counts, errors) |
| Integration tests (`node --test` via `app_user`) | PASS — 10 passed, 1 skipped (`SIGTERM` handler requires POSIX signals; skipped on Windows) |
| `node --check` on changed server files | PASS |
| `npm run lint` | PASS |
| `docker compose up` health | PASS — `postgres:17` (17.12) healthy on `127.0.0.1:5432` |
| Test cleanup | PASS — snapshot row counts restored; scratch DB dropped after validation |

## Phase 3 — Data migration and local cutover

Status: **complete** (local-only cutover; no hosted backend changed).

Approved plan: `docs/plans/phase-3-data-cutover.md`.

### Approvals received

- Plan approval including restore into persistent local `pixlery`, programmatic
  `server/.env` update, read-only live fingerprints, and scratch `pixlery_test`
  create/drop.
- Confirmed no live writes to Supabase during cutover.
- Confirmed Phase 3 is local-only; no hosted production backend.

### Actions and results

- Fresh read-only Supabase preflight: server `17.4`, no table drift, 16 policies;
  backup `C:\Users\satya\PixleryBackups\supabase_public_20261219T083149Z.dump`
  (108K, verified with `pg_restore --list`).
- Read-only live per-table fingerprints captured (counts + MD5 of ordered rows,
  UTC) — only digests printed, no secrets/row contents.
- Restored `--data-only --disable-triggers --single-transaction --exit-on-error`
  into empty persistent `pixlery` (baseline schema + `schema_migrations` intact).
- Post-load verification:
  - counts match snapshot: `users=102, pins=422, pin_likes=184, pin_saves=109,
    user_follows=774, boards=0, comments=0`;
  - all seven local table fingerprints equal live Supabase digests;
  - zero orphan FK rows across all relationships;
  - all four `updated_at` triggers present and enabled;
  - `scripts/migrate.sh` idempotent: `applied=0 skipped=1`.
- `server/.env` updated programmatically: added
  `DATABASE_URL` for `app_user` on `127.0.0.1:5432/pixlery`; `JWT_SECRET`,
  Cloudinary credentials, and 4 existing Supabase lines preserved (values never
  printed; `.env` remains gitignored).
- Read-only API smoke against restored `pixlery`: 45 assertions passed both via
  temporary env override and via `server/.env` (health, feed/filter/search,
  detail/related/comments, users, boards, auth/me, saved, 401/403/404 edge cases;
  DB count parity for likes/saves/comments).
- Post-restore local backup verified:
  `C:\Users\satya\PixleryBackups\pixlery_20261219T083721Z.dump` (104K,
  `pg_restore --list` pass).
- Regression: scratch `pixlery_test` recreated from baseline + final snapshot,
  `node --test` passed 10, 1 skipped (SIGTERM on Windows), scratch DB dropped.
- `npm run lint`, `npm run build`, `bash -n` on scripts all pass.
- `docker compose up -d` / `docker compose ps`: `pixlery-postgres` healthy on
  `127.0.0.1:5432`; persistent `pixlery` counts unchanged after smoke/tests.

## Phase 4 — Legacy cleanup and restore drill

Status: **implemented** (local cleanup and restore drill complete; merged into
`MigrationToJustPostgress` and pushed).

Approved plan: `docs/plans/phase-4-cleanup.md` (plan commit `e446326`).

### Approvals received

- Plan approved; commit locally and do not push.
- Programmatic removal of the 4 active Supabase key lines from `server/.env`
  approved (no secret values printed; no backup copy retained).
- Restore drill into scratch `pixlery_test` from latest verified local backup,
  validation, then drop of `pixlery_test` approved.

### Actions and results

- Removed obsolete tracked legacy files (retained in Git history):
  - `scripts/preflight-supabase.sh`
  - `supabase/migrations/20250802112036_silver_rice.sql`
  - `supabase/migrations/20251218000000_boards_comments.sql`
- Updated `readme.md` project tree/scripts notes, `scripts/restore.sh` comment,
  and `compose.yaml` header comment. Historical `docs/analysis/*`, prior phase
  plans, and the applied baseline migration were left untouched.
- `server/.env` cleaned programmatically:
  - removed 4 active keys: `NEXT_PUBLIC_SUPABASE_URL`,
    `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY`,
    `SUPABASE_DB_URL`;
  - preserved `DATABASE_URL` (exactly one), `JWT_SECRET`, Cloudinary keys, and
    all other lines/values; no values printed; file remains gitignored.
- Restore drill using `scripts/restore.sh` and verified local backup
  `C:\Users\satya\PixleryBackups\pixlery_20261219T083721Z.dump` into scratch
  `pixlery_test`:
  - restored counts match persistent `pixlery`: `users=102, pins=422,
    pin_likes=184, pin_saves=109, user_follows=774, boards=0, comments=0`;
  - restored per-table fingerprints equal persistent `pixlery`;
  - all four `updated_at` triggers present and enabled;
  - `app_user` DML allowed (test insert rolled back), DDL denied,
    `schema_migrations` denied;
  - `scripts/migrate.sh` idempotent on restored DB: `applied=0 skipped=1`;
  - read-only API smoke 45 assertions passed against restored scratch;
  - integration suite passed 10, 1 skipped (`SIGTERM` requires POSIX signals on
    Windows);
  - scratch `pixlery_test` dropped; persistent `pixlery` fingerprints unchanged
    and `schema_migrations=1`.
- Post-cleanup runtime smoke using `server/.env` alone (no override): 45
  assertions passed against persistent `pixlery`.
- Static checks: `npm run lint` passed; `bash -n` passed on all remaining shell
  scripts; no `@supabase` dependency in `server` manifests; no Supabase
  references in `server/`, `scripts/`, `compose.yaml`, or `readme.md`; no
  changes to `src/`, `server/`, or `migrations/0001_baseline.sql`.
- `docker compose ps`: `pixlery-postgres` healthy on loopback `127.0.0.1:5432`.
- `npm run build`: passed in 7.24s using an approved temporary pure-WASM Rollup
  fallback outside the repo (`@rollup/wasm-node@4.71.1`; no repo/package
  changes). Normal `npm run build` remains blocked in this environment by
  Windows Application Control on Rollup's native `.node` binary. Output hashes
  match the Phase 3 build (`index-BPFt7UQP.css`, `index-CvHvpUyl.js`).
- Final integration: `MigrationToJustPostgress` fast-forwarded to include all
  Phase 1–4 commits and pushed to `origin`.

## Production deployment — Vercel + Render + Neon + Cloudinary

Status: **live** (2026-12-30).

### Endpoints

| Component | Provider | Details |
| --- | --- | --- |
| Frontend | Vercel (Hobby) | `https://pixlery.vercel.app` (project `pixlery`, production alias) |
| API | Render (Free, Singapore) | `https://pixlery-api.onrender.com` (service `pixlery-api`, health `/api/health`) |
| Database | Neon (Free, Singapore) | Project `falling-recipe-88641009`, PostgreSQL 17.12, database `pixlery` |
| Images | Cloudinary | Existing cloud `daypygqgw`; keys stored in Render env only |

### Configuration

- Render service built from `MigrationToJustPostgress` (`server/` root,
  `npm install` / `npm start`). Env vars set directly on Render:
  `DATABASE_URL` (pooled `app_user`), `PGSSLMODE=require`, `PG_POOL_MAX=5`,
  `NODE_ENV=production`, generated `JWT_SECRET`, `CLIENT_URL` (Vercel
  production URL), and the three `CLOUDINARY_*` credentials. Secret values
  were never printed or committed.
- Neon baseline migration applied as `app_owner` via `scripts/migrate.sh`;
  local data restored (`users=102, pins=422, pin_likes=184, pin_saves=109,
  user_follows=774, boards=0, comments=0`). Runtime uses pooled DML-only
  `app_user`; DDL and `schema_migrations` remain denied.
- Frontend deployed with `VITE_API_URL=https://pixlery-api.onrender.com/api`
  and `vercel.json` SPA rewrite to `index.html`.
- Added missing `multer-storage-cloudinary` to `server/package.json` (it was
  previously only a root dependency). The first Render deploy failed with
  `ERR_MODULE_NOT_FOUND`; commit `0d06877` fixed it and the service is live.

### Verification

- `GET /api/health` → 200; CORS allows `https://pixlery.vercel.app` and omits
  the header for unknown origins; preflight returns 204.
- Feed endpoint reads restored Neon data (`pins=2` sample, `hasMore=true`).
- End-to-end API check passed: signup, login, authenticated `/me`, multipart
  image upload to Cloudinary (`res.cloudinary.com`), pin creation, pin delete
  with Cloudinary cleanup. Test user removed afterward; data counts restored.
- Vercel `/` and `/login` serve the built SPA; generated JS bundle contains
  `pixlery-api.onrender.com`.
- Note: Render Free spins down after 15 minutes idle, so the first request
  after idle may take ~30–50 s to wake; Neon Free scales to zero when idle.
- Added project-root operational docs: `CHANGELOG.txt` (full change history)
  and `DEPLOYMENT_INFO.txt` (live URLs, configuration, backups, troubleshooting,
  and status checklist). Vercel `VITE_API_URL` is also stored in project
  Production/Preview env; Vercel is not Git-connected.
- Added project-root `InterviewPrep.md`: project introduction, purpose, feature
  list, tech-stack rationale, architecture, database design, API/security
  summary, deployment notes, challenges, and interview Q&A (about the project).

