# Phase 4 — Legacy cleanup and restore drill

Branch: `migration/phase-4-cleanup` (from `99c380b`).
Status: **approved and implemented** (see `docs/progress.md`; merged into `MigrationToJustPostgress` and pushed).

## 1. Goal and guardrails

Close out the Supabase → self-hosted PostgreSQL 17 migration by removing the
remaining local Supabase runtime configuration and obsolete repository remnants,
then prove the local backup/restore path end-to-end with a restore drill and the
regression suite.

Guardrails:

- Never read, print, log, or commit secret values. `server/.env` and
  `.env.docker` are only touched programmatically when approved; output is
  limited to key names, counts, and presence booleans.
- Do not modify the frontend (`src/`), runtime API code (`server/`), or applied
  migration (`migrations/0001_baseline.sql`).
- No writes to Supabase and no changes to any hosted/external Supabase
  resource. Credential rotation/project deletion and off-machine backup copies
  remain separate user follow-ups.
- No destructive SQL against persistent `pixlery`. Restore tests use only an
  approved scratch database (`pixlery_test`) and drop only that scratch database
  after validation.
- Keep `JWT_SECRET` unchanged and Cloudinary configuration intact.
- Removed legacy migrations remain available in Git history.

Not in scope: rotating/deleting Supabase API keys or database passwords, deleting
the Supabase project, deleting historical backups, off-machine backup storage,
hosted deployment, schema changes, or application behavior changes.

## 2. Current state

- Persistent local Docker `pixlery` is healthy on `127.0.0.1:5432` with restored
  snapshot data (`users=102, pins=422, pin_likes=184, pin_saves=109,
  user_follows=774, boards=0, comments=0`; `schema_migrations=1`).
- `server/.env` has active `DATABASE_URL` for `app_user` and still carries 4
  active Supabase key lines kept for rollback after Phase 3.
- Latest verified local backup from Phase 3:
  `C:\Users\satya\PixleryBackups\pixlery_20261219T083721Z.dump`
  (104K, `pg_restore --list` passed).
- Remaining tracked legacy items:
  - `scripts/preflight-supabase.sh` — Supabase-only preflight/backup helper.
  - `supabase/migrations/20250802112036_silver_rice.sql` and
    `supabase/migrations/20251218000000_boards_comments.sql` — historical schema
    source; superseded by `migrations/0001_baseline.sql`.
  - `readme.md` tree still lists `supabase/migrations/`; Notes still say boards
    and comments require the second migration.
  - `scripts/restore.sh` and `compose.yaml` contain stale comments referring to
    Supabase.
- `server/` code, `server/package.json`, and `server/package-lock.json` have no
  `@supabase/supabase-js` dependency or imports.
- Scenario already verified in Phase 3: 45 read-only API smoke assertions and
  integration tests 10 pass / 1 Windows-skipped (`SIGTERM`).

## 3. Implementation

### 3.1 Programmatic local env cleanup

Using a temporary Node script (outside the repo, never printing values):

1. Read `server/.env` in-process.
2. Remove only complete active assignment lines whose key contains `SUPABASE`
   (case-insensitive; 4 lines expected). Preserve every other line and value,
   including comments, blank lines, line endings, `DATABASE_URL`, `JWT_SECRET`,
   Cloudinary keys, and server settings byte-for-byte.
3. Abort before writing if required keys (`DATABASE_URL`, `JWT_SECRET`,
   `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) would
   be missing or if `DATABASE_URL` is not unique.
4. Report only removed key names/count and preserved-key presence booleans. Do
   not print values. Confirm `server/.env` remains gitignored.

Note: no backup copy of the old Supabase env lines is retained. Their removal
closes the local rollback-to-Supabase path; if rollback were ever needed, values
would have to be re-obtained from the Supabase dashboard/secret store.

### 3.2 Remove obsolete tracked files and stale docs

1. `git rm scripts/preflight-supabase.sh`.
2. `git rm supabase/migrations/20250802112036_silver_rice.sql
   supabase/migrations/20251218000000_boards_comments.sql` (the empty `supabase/`
   directory disappears; content remains in Git history).
3. `readme.md`:
   - remove `supabase/migrations/` from the project tree and fix tree ordering;
   - mention the retained operational scripts in the tree/description;
   - remove/replace the stale second-migration note because
     `migrations/0001_baseline.sql` already includes boards/comments.
4. Comment-only cleanup in `scripts/restore.sh` (generic "legacy dump" wording)
   and `compose.yaml` header rationale (no Supabase dependency implied). No
   behavior changes.
5. Leave historical documents unchanged: `docs/analysis/*`, prior phase plans,
   and the historical migration narrative in `docs/progress.md`. Add a new
   Phase 4 section to `docs/progress.md` and update the current branch/decisions.

### 3.3 Restore drill (scratch database only)

1. Confirm scratch database `pixlery_test` does not exist.
2. Restore the latest verified local backup with the repository restore script:
   `scripts/restore.sh /mnt/c/Users/satya/PixleryBackups/pixlery_20261219T083721Z.dump pixlery_test`.
   The script creates a new database owned by `app_owner` and refuses to
   overwrite an existing database.
3. Verify restored state:
   - counts equal persistent `pixlery`: `users=102, pins=422, pin_likes=184,
     pin_saves=109, user_follows=774, boards=0, comments=0`;
   - per-table content fingerprints match persistent `pixlery`;
   - all four `updated_at` triggers present and enabled;
   - `app_user` can DML but is denied DDL and denied `schema_migrations`;
   - `scripts/migrate.sh` on the restored scratch DB is idempotent
     (`applied=0 skipped=1`).
4. Start the API against restored `pixlery_test` using an ephemeral port and
   temporary `DATABASE_URL` override and run the read-only 45-assertion smoke
   suite.
5. Run the integration test suite with `TEST_DATABASE_URL` pointing at
   `pixlery_test` as `app_user` (expected: 10 pass, 1 skipped on Windows).
   Tests mutate only the scratch database.
6. Drop only `pixlery_test` and confirm it is absent.

### 3.4 Runtime verification after env cleanup

Start the Express server normally using `server/.env` alone (no override) on an
ephemeral port and run the same read-only 45-assertion smoke suite against
persistent `pixlery`. Confirm the server connects as `app_user` without any
Supabase keys and shuts down cleanly. Persistent data must remain unchanged.

### 3.5 Static and final checks

- `npm run lint` and `npm run build` pass.
- `bash -n` passes on all remaining shell scripts (`backup.sh`,
  `backup-daily.sh`, `migrate.sh`, `restore.sh`).
- `node --check` on changed/new JS if any (none expected in `server/`).
- `git grep -nIi supabase -- server scripts migrations compose.yaml readme.md`
  returns no runtime/config references (historical docs intentionally excluded).
- No `@supabase` dependency remains in `server/package.json` /
  `server/package-lock.json`.
- `git diff` confirms no `src/`, `server/` runtime, or applied-migration changes
  and no secrets/fixtures committed. API response shapes are unchanged because no
  API code is modified; Phase 2's 43/43 parity result remains the shape baseline
  and the Phase 4 smoke/regression runs verify behavior.
- `docker compose ps` shows `pixlery-postgres` healthy on loopback; persistent
  `pixlery` counts and fingerprints are unchanged after smoke/tests.
- Update `docs/progress.md`, mark this plan approved/implemented, commit on
  `migration/phase-4-cleanup`, and push the branch.

## 4. Rollback

- Repository cleanup is recoverable from Git; removed legacy files are preserved
  in history.
- If env cleanup fails verification before writing, `server/.env` is unchanged.
  After the Supabase keys are removed there is no local copy; recovering them
  requires re-fetching credentials from Supabase (intentional).
- Restore drills only create/modify/drop scratch `pixlery_test`; persistent
  `pixlery` is never restored over or modified by tests.
- A failed restore creates only scratch `pixlery_test`; it is dropped with
  approval granted for this plan, and persistent `pixlery` remains untouched.

## 5. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Secret values printed while editing env | Temp Node script reads in-process; only key names/counts/booleans output; shell never cats/prints `.env` |
| Removing non-Supabase env config | Match only active keys containing `SUPABASE`; preserve all other bytes; verify required keys and single `DATABASE_URL` before write; output removed key names |
| Restore drill accidentally touches persistent DB | `restore.sh` refuses existing DB; use only scratch `pixlery_test`; tests require `*_test`; verify persistent counts/fingerprints before and after; drop scratch |
| Removing legacy history breaks references | Historical docs stay; removed SQL remains in Git history; readme/tree updated |
| Runtime still depends on removed Supabase keys | Smoke suite runs using `server/.env` alone after cleanup |
| Stale backup or incompatible restore | Verify latest backup with `pg_restore --list`, then restore/validate with container PG17 tools |

## 6. Approvals needed before implementation

1. Approve this Phase 4 plan (including removing the legacy tracked files,
   docs/comment updates, and committing/pushing `migration/phase-4-cleanup`).
2. Approve programmatic removal of the 4 active Supabase key lines from
   `server/.env` with all other lines/values preserved, no secret values printed,
   and no local backup copy retained.
3. Approve restoring the latest verified local backup into scratch
   `pixlery_test` via `scripts/restore.sh`, running smoke/tests against it, and
   dropping `pixlery_test` when validation completes.

## 7. Definition of done (Phase 4)

- `server/.env` contains `DATABASE_URL` and required app keys, no active
  Supabase keys, values never printed/committed.
- Obsolete `scripts/preflight-supabase.sh` and `supabase/migrations/` files are
  removed; readme and stale comments updated; historical docs intact.
- Restore drill from latest local backup succeeds in scratch `pixlery_test`:
  counts/fingerprints/triggers/privileges/migration idempotency verified, API
  smoke 45 assertions pass, integration suite passes (10 pass / 1 Windows
  skipped), scratch DB dropped.
- Post-cleanup smoke using `server/.env` alone passes against persistent
  `pixlery`; persistent data unchanged.
- Lint, build, shell syntax, Git cleanliness/secrecy checks pass; Docker healthy.
- `docs/progress.md` updated; branch committed and pushed.
