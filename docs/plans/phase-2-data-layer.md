# Phase 2 — Data layer rewrite (`@supabase/supabase-js` → `pg`)

Branch: `migration/phase-2-data-layer` (from `9cdec70`).
Status: **draft — awaiting approval.** No application code changes until approved.

## 1. Goal and guardrails

Replace every Supabase data-access call in `server/` with parameterized SQL over
a `pg.Pool` connected to the self-hosted PostgreSQL 17 database, while keeping:

- every `/api` route path, HTTP method, status code, and JSON response shape
  identical (field names, nesting, types, `null` vs `[]`, counts as numbers);
- custom JWT + bcrypt auth behavior and `JWT_SECRET` handling unchanged
  (existing tokens stay valid at cutover);
- Cloudinary image upload/delete behavior untouched (`server/config/cloudinary.js`,
  `server/middleware/upload.js`);
- the frontend (`src/`) untouched;
- parameterized SQL only. No request value is ever string-concatenated into SQL;
  dynamic `SET`/`WHERE` fragments come from fixed whitelists and `$n` placeholders;
- `app_user` (DML-only role) is sufficient for every runtime query. No DDL from
  the app, no access to `schema_migrations`.

Not in scope for Phase 2: data restore rehearsal, production deployment/cutover,
key rotation, frontend changes, schema changes/migrations.

## 2. Current Supabase surface (74 `.from()` calls)

| File | Calls | Main patterns |
| --- | --- | --- |
| `server/middleware/auth.js` | 1 | `users.select('*').eq('id').maybeSingle()` |
| `server/routes/auth.js` | 5 | `users` lookups by email/username/id, insert returning fields |
| `server/routes/users.js` | 21 | search `ilike` OR, profile + 4 counts, pagination, embedded joins (`pin_saves` → `pins` → `users`/`pin_likes`/`pin_saves` + `boards`), profile updates, follow toggle, followers/following |
| `server/routes/boards.js` | 11 | owner embedded `users`, save counts/covers enrichment, CRUD, board pins |
| `server/routes/pins.js` | 32 | feed/search/category/exclude/following feed, related, CRUD, like toggle, save-to-board/quick-save, comments list/create/delete |
| `server/utils/pins.js` | 4 | `PIN_SELECT`, comments count, default board lookup/create |

All calls go through the service-role client (RLS bypass); ownership/authorization
is enforced in route code. The port keeps that route-level authorization logic
exactly as-is.

## 3. Target architecture

### 3.1 `server/config/database.js`

- Replace `createClient(...)` with `new Pool(...)` from `pg`.
- Config via environment:
  - `DATABASE_URL` (required at startup; clear error if missing). Local example:
    `postgresql://app_user:<url-encoded-password>@127.0.0.1:5432/pixlery`
  - Optional `PGSSLMODE` (`disable` for local loopback; default no TLS for local).
  - Optional `PG_POOL_MAX` (default `10`), `idleTimeoutMillis: 30000`,
    `connectionTimeoutMillis: 5000`.
- Add `pool.on('error', ...)` handler logging only `error.message` (idle client
  errors must not crash the process; never log the connection string/password).
- Exports:
  - `pool` — default executor.
  - `tryQuery(text, params, executor = pool)` — runs a parameterized query and
    returns `{ data, error }` (rows or `null`) instead of throwing, so route
    porting keeps the existing `if (error) ...` branch structure closely.
  - `queryOne` / `queryMaybeOne` helpers matching PostgREST `.single()` /
    `.maybeSingle()` semantics used in ports (`maybe`: 0 rows → `null`;
    `single`: 0 rows → error; multiple rows → error). Lookups are by PK/unique
    keys, so >1-row behavior is only a safety net.
  - `withTransaction(async (client) => ...)` — `BEGIN` / `COMMIT` / `ROLLBACK`
    / `client.release()`.
  - `closePool()` for graceful shutdown.
- Timestamp serialization parity: register a `pg` type parser for `timestamptz`
  (OID 1184) that returns PostgREST-compatible ISO-8601 UTC strings
  (`2026-12-19T07:41:00.123456+00:00`) instead of JS `Date` objects, so plain
  columns and SQL-built JSON both match live Supabase JSON byte-for-byte in
  value. Verified against a live Supabase row before finalizing.
- Existing `dotenv.config()` call remains so `server/.env` keeps working.

### 3.2 `server/utils/pins.js`

- Keep `transformPin`, `transformPins`, `getUserIdFromReq` behavior unchanged.
- **Remove `isMissingSchema`** and all `PGRST204`/`PGRST205` fallback branches
  (schema is fully migrated in `0001_baseline.sql`).
- Replace `PIN_SELECT` string with a fixed SQL select fragment / helper that
  returns the same row shape:
  - all `pins` columns (`id, title, description, image_url, link, category,
    user_id, created_at, updated_at`);
  - `users` → object `{ id, username, first_name, last_name, avatar_url }`
    (or `null` when `user_id` is null);
  - `pin_likes` → array of `{ user_id }` (empty `[]` when none);
  - `pin_saves` → array of `{ user_id }` (empty `[]` when none).
  Implemented as `LEFT JOIN users` + correlated `json_agg` subqueries using
  existing indexes `idx_pin_likes_pin_id` / `idx_pin_saves_pin_id`.
- `getCommentsCount(pinId)` → `SELECT COUNT(*)::int` (returns 0 on error).
- `getOrCreateDefaultBoard(userId, executor)`:
  - lookup by `user_id` + `name = 'Quick saves'`;
  - create with `INSERT ... ON CONFLICT DO NOTHING RETURNING id`, then re-select
    on conflict (safe inside a transaction without aborting it);
  - keep "log and return `null` on error" behavior (quick save then falls back
    to a plain save without `board_id`).

### 3.3 SQL/parity conventions

- **Parameterized SQL only**: `$1, $2, ...` everywhere; arrays passed as JS
  arrays with explicit casts (`= ANY($n::uuid[])` / `NOT (id = ANY(...))`).
- **Counts**: always `COUNT(*)::int` so `pg` returns a JS number (not string).
- **Pagination**: `parsePagination` unchanged; `LIMIT $n OFFSET $m`
  (`range(offset, offset+limit-1)` ≡ `LIMIT limit OFFSET offset`);
  `hasMore` remains `rows.length === limit`.
- **Ordering**: same `ORDER BY created_at DESC/ASC` as PostgREST calls; no new
  ordering added where the old API had none (followers/following lists).
- **Search**: keep `sanitizeSearch` input cleanup; use parameterized
  `ILIKE '%' || $1 || '%'` over the same fields (`users`: username/first_name/
  last_name; `pins`: title/description), with `%`, `_`, `\` escaped and
  `ESCAPE '\'` so search terms match literally (note: `_` previously acted as
  a single-char wildcard; usernames can contain `_`, literal matching is the
  intended behavior — tiny deliberate difference, covered by tests).
- **`.eq`/`.neq`/`.in` with UUID columns**: pass text parameter; Postgres casts
  to uuid. Invalid UUID input raises `22P02`, which `tryQuery` returns as
  `error` so each route reproduces its existing Supabase error branch
  (examples: profile/pin/board-by-owner/comment/follow lookups → 404;
  boards `GET /:id` → 500 `Failed to fetch board`; pins list with bad
  `exclude` → 500 `Failed to fetch pins`; boards `GET /user/:userId` treats
  lookup error as user-not-found → 404). UUID casts are explicit where needed
  to ensure this behavior.
- **Unique violations** (`23505`): map to the existing 400 messages
  (signup/login username/email, profile username, board name, comment/like/
  follow/save conflicts where handled).
- **Dynamic updates**: build `SET col = $n` only from fixed allow-lists:
  - users: `first_name, last_name, username, bio`, `avatar_url`;
  - pins: `title, description, link, category`;
  - boards: `name, description, is_private`.
  Values are always params. Empty update object still returns 400
  `No fields to update`.
- **Embedded JSON helper shapes** (built in SQL with `json_build_object` /
  `json_agg`, or row mapping where simpler):
  - pin author/board owner/comment author `users` object always contains
    `{ id, username, first_name, last_name, avatar_url }` (comments and pins
    author; boards owner same);
  - many-to-one relations (`users`, `boards`) are objects/null, never arrays;
  - one-to-many (`pin_likes`, `pin_saves`, comment lists) are arrays, empty
    arrays when none.
- **Write transactions**: use `withTransaction` for multi-step writes:
  - like toggle (verify pin, delete-returning/insert `ON CONFLICT DO NOTHING`,
    count, respond);
  - follow toggle (verify target, delete-returning/insert
    `ON CONFLICT DO NOTHING`, respond);
  - save-to-board (verify pin/board ownership, select save `FOR UPDATE` then
    `UPDATE board_id` or `INSERT`; handle concurrent insert with
    `ON CONFLICT (pin_id, user_id) DO UPDATE SET board_id = EXCLUDED.board_id`
    so state stays consistent);
  - quick save toggle (delete-returning; if none, `getOrCreateDefaultBoard` +
    insert `ON CONFLICT (pin_id, user_id) DO NOTHING`);
  - pin create/update returning embedded `PIN_SELECT` shape (single CTE or
    transaction so the returned row and relations are consistent);
  - comment/board/pin delete checks + delete where state matters (keep
    404 vs 403 distinctions by reading the row first inside the transaction).
- **Error response parity**: route catch blocks keep the existing messages
  (`Server error` vs route-specific `Failed to ...`). Database errors are
  checked in the same order as the old `error || !row`/`if (error)` branches.

## 4. File-by-file port specification

### 4.1 `server/middleware/auth.js`

- `resolveUser(token)`: `jwt.verify` unchanged; query
  `SELECT id, email, username, first_name, last_name, avatar_url, bio,
  created_at, updated_at FROM users WHERE id = $1` (explicitly **no
  `password_hash`**; keep `updated_at` because `/api/auth/me` and login return
  all user columns except the hash).
- On any query error/invalid UUID/0 rows → `null` (same 401 behavior).
- `authenticateToken` / `optionalAuth` responses and token parsing unchanged.

### 4.2 `server/routes/auth.js`

| Endpoint | SQL replacement | Response / error parity |
| --- | --- | --- |
| `GET /check-username` | validated `SELECT id FROM users WHERE username=$1` maybeOne | `{ available: !existing }`; invalid format `{ available:false, message:'Invalid username format' }`; query error ignored as "not existing" (existing code ignored `error`) |
| `POST /signup` | existing-email and existing-username lookups; `INSERT INTO users (email, username, first_name, last_name, password_hash, avatar_url) VALUES (...) RETURNING id, email, username, first_name, last_name, avatar_url, bio, created_at` | 201 `{ message, token, user }`; `23505` → 400 `Email or username already exists`; other insert error → 500 `Failed to create user`; bcrypt cost 12 and validation unchanged |
| `POST /login` | `SELECT * FROM users WHERE email=$1` maybeOne | error/none → 401 `Invalid email or password`; bcrypt compare unchanged; success `{ message, token, user: withoutPassword(user) }` (keeps all columns except `password_hash`) |
| `GET /me` | uses `req.user` from middleware | `{ user: withoutPassword(req.user) }`; field set unchanged incl. `updated_at` |

### 4.3 `server/routes/users.js`

- `GET /search`: `SELECT id, username, first_name, last_name, avatar_url, bio
  FROM users WHERE username ILIKE $1 OR first_name ILIKE $1 OR last_name ILIKE $1
  LIMIT $2` (escaped pattern); empty query → `{ users: [] }`; returns
  `{ users }`.
- `GET /:id`: user `SELECT id, username, first_name, last_name, avatar_url, bio,
  created_at FROM users WHERE id=$1` (invalid UUID/error/no row → 404
  `User not found`); four `COUNT(*)::int` queries (`pins`, `user_follows.
  following_id`, `user_follows.follower_id`, `boards`, each error → 0); viewer
  follow lookup `SELECT id FROM user_follows WHERE follower_id=$1 AND
  following_id=$2` maybeOne (errors ignored → false); returns spread user +
  `pins_count`, `followers_count`, `following_count`, `boards_count`,
  `is_following`.
- `GET /:id/pins`: paginated pins with embedded pin shape where `user_id=$1`
  order `created_at DESC`; errors → 500 `Failed to fetch user pins`; returns
  `{ pins: transformPins, page, hasMore }`.
- `GET /:id/saved` (auth, self only → 403 `Not authorized`): paginated
  `pin_saves` rows for user with `LEFT JOIN boards` for `board_name` and
  embedded pin shape; order `pin_saves.created_at DESC`; response pin shape =
  transformed pin + `board_id` (save.board_id || null) + `board_name`; skip
  rows with missing pin; `hasMore` based on raw save row count. **Remove
  missing-schema fallback** (always includes board columns).
- `PATCH /:id`: existing validation/messages unchanged; username pre-check
  `SELECT id FROM users WHERE username=$1 AND id <> $2`; parameterized update
  of whitelisted fields returning `id, email, username, first_name, last_name,
  avatar_url, bio, created_at`; `23505` → 400 `Username already exists`; other
  error → 500 `Failed to update profile`; returns `{ user }`.
- `POST /:id/avatar`: update `avatar_url=$1` returning same field list; error →
  500 `Failed to update avatar`; returns `{ user }`. Multer/Cloudinary
  middleware unchanged.
- `GET /:id/followers` / `GET /:id/following`: first query `SELECT
  follower_id/following_id FROM user_follows WHERE following_id/follower_id=$1
  LIMIT 100`; error → 500 respective `Failed to fetch followers/following`;
  then `SELECT id, username, first_name, last_name, avatar_url, bio FROM users
  WHERE id = ANY($1::uuid[])`; returns `{ users }`.
- `POST /:id/follow`: self → 400 `Cannot follow yourself`; target `SELECT id
  FROM users WHERE id=$1` error/none → 404 `User not found`; transactional
  delete-returning/insert `ON CONFLICT DO NOTHING`; errors → 500 `Failed to
  unfollow user` / `Failed to follow user`; returns `{ message: 'User
  unfollowed', following:false }` or `{ message:'User followed', following:true }`.

### 4.4 `server/routes/boards.js`

- `OWNER_SELECT` shape: board columns (`id, user_id, name, description,
  is_private, created_at, updated_at`) + `users` owner object (`id, username,
  first_name, last_name, avatar_url`).
- `enrichBoards(boards)`: empty → same; otherwise one aggregate query over
  `pin_saves LEFT JOIN pins` where `board_id = ANY($1::uuid[])`:
  `COUNT(*)::int` per board and cover image = first saved pin image
  (`ARRAY_AGG(image_url ORDER BY pin_saves.created_at ASC, pin_saves.id ASC)
  FILTER (WHERE image_url IS NOT NULL AND image_url <> '')`)[1]; maps
  `pins_count` and `cover_url`; on query error returns boards with
  `pins_count: 0, cover_url: null` (same graceful behavior, missing-schema log
  suppression removed).
- `GET /user/:userId`: user existence lookup (error/none → 404 `User not
  found`); boards with owner object where `user_id=$1` order `created_at DESC`
  (error → 500 `Failed to fetch boards`); filter private unless exact owner
  compare `req.user?.id === req.params.userId`; returns `{ boards:
  await enrichBoards(visible), enabled: true }` (missing-schema
  `enabled:false` fallback removed).
- `POST /`: count boards for user (`COUNT(*)::int`); `>=100` → 400 `You can
  create up to 100 boards`; insert with `RETURNING` owner shape; `23505` → 400
  `You already have a board with that name`; other error → 500 `Failed to
  create board`; 201 `{ ...board, pins_count: 0, cover_url: null }`.
- `GET /:id`: board with owner; **query error → 500 `Failed to fetch board`**
  (invalid UUID too), none → 404 `Board not found`; private check → 403 `This
  board is private`; saves for board with embedded pin shape order
  `pin_saves.created_at DESC` (error → 500 `Failed to fetch board Pins`);
  returns `{ board: { ...board, pins_count: pins.length, cover_url:
  pins[0]?.image_url || null }, pins }`.
- `PATCH /:id`: lookup `id, user_id` (error/none → 404 `Board not found`);
  owner check → 403; validation unchanged; whitelisted parenthesized update
  returning owner shape; `23505` → 400 board name message; other error → 500
  `Failed to update board`; response `enrichBoards([updated])[0]`.
- `DELETE /:id`: lookup `id, user_id` (error/none → 404); owner check → 403
  `Not authorized to delete this board`; delete (FK `ON DELETE SET NULL` keeps
  saves/pins); error → 500 `Failed to delete board`; `{ message: 'Board deleted
  successfully' }`.

### 4.5 `server/routes/pins.js`

- `GET /`: dynamic filters over pins with embedded pin shape, order
  `created_at DESC`, pagination:
  - `search` → `(title ILIKE $n ESCAPE '\' OR description ILIKE $n ESCAPE '\')`;
  - `category` → `category = $n`;
  - `exclude` → `id <> $n::uuid` (invalid UUID → query error → 500 `Failed to
    fetch pins`);
  - `feed === 'following'`: unauthenticated → `{ pins: [], page, hasMore:false }`;
    follow fetch `SELECT following_id FROM user_follows WHERE follower_id=$1`
    (error → 500 `Failed to load following feed`); empty → empty result;
    otherwise `user_id = ANY($n::uuid[])`.
  - Query error → 500 `Failed to fetch pins`; response `{ pins: transformPins,
    page, hasMore }`.
- `GET /:id/related`: pin `SELECT id, category FROM pins WHERE id=$1`
  (error/none → 404 `Pin not found`); if category truthy, same-category pins
  excluding id order `created_at DESC LIMIT $n` (error → 500 `Failed to fetch
  related pins`); if fewer than limit, fetch extra pins with `id <> ALL($n::
  uuid[])` excluding `[pin.id, ...relatedIds]` order `created_at DESC LIMIT
  remaining` (errors ignored, same as old `const { data: extra }`); response
  `{ pins: transformPins(related) }`. Note: when category is falsy the old
  code still fills extras excluding only `pin.id` — preserve.
- `GET /:id`: pin by id with embedded shape (error/none → 404 `Pin not found`);
  transform + `comments_count = getCommentsCount(pin.id)` +
  `author_is_following` (viewer ≠ author → follow lookup error ignored →
  false); response flat pin object.
- `POST /`: validation/Cloudinary behavior unchanged; `INSERT ... RETURNING`
  embedded pin shape (no likes/saves arrays → transform gives 0/false);
  error → destroy Cloudinary asset + 500 `Failed to create pin`; catch with
  uploaded file also destroys asset + 500 `Server error`; 201 `{ message: 'Pin
  created successfully', pin: transformPin(...) }`.
- `PATCH /:id`: lookup `id, user_id` (error/none → 404 `Pin not found`); owner
  → 403 `Not authorized to edit this pin`; validation unchanged; whitelisted
  update returning embedded shape; error → 500 `Failed to update pin`;
  response transformed pin.
- `DELETE /:id`: lookup `id, user_id, image_url` (error/none → 404); owner →
  403 `Not authorized to delete this pin`; delete (cascades likes/saves/
  comments); error → 500 `Failed to delete pin`; destroy Cloudinary asset;
  `{ message: 'Pin deleted successfully' }`.
- `POST /:id/like`: pin existence (error/none → 404 `Pin not found`);
  transactional delete-returning/insert `ON CONFLICT DO NOTHING`; delete error
  → 500 `Failed to unlike pin`; insert error → 500 `Failed to like pin`;
  `COUNT(*)::int` likes for pin; response `{ message: 'Pin liked'/'Pin
  unliked', liked, likes_count }`.
- `POST /:id/save`:
  - pin existence (error/none → 404 `Pin not found`);
  - if `boardId` present: board lookup `id, user_id` error → 500 `Failed to
    verify board` (missing-schema 503 removed); none → 404 `Board not found`;
    not owner → 403 `Not authorized to use this board`; transactional existing
    save check `FOR UPDATE` then update (`Failed to move pin to board`) or
    insert (`Failed to save pin to board`), handling concurrent insert via
    upsert; response `{ message: 'Pin saved to board', saved: true, boardId }`
    (original string value preserved);
  - no `boardId`: existing save → delete (error → 500 `Failed to unsave pin`)
    → `{ message: 'Pin unsaved', saved: false, boardId: null }`; otherwise
    `getOrCreateDefaultBoard` + insert with `board_id` (missing-schema retry
    removed; error → 500 `Failed to save pin`) → `{ message: 'Pin saved',
    saved: true, boardId: defaultBoard?.id || null }`.
- `GET /:id/comments`: pin existence (error ignored/none → 404 `Pin not
  found`); comments with `*` columns + author `users` object order
  `created_at ASC`; error → 500 `Failed to load comments` (missing-schema
  fallback removed); response `{ comments, enabled: true }`.
- `POST /:id/comments`: validation unchanged; pin existence (error ignored/
  none → 404); insert `(pin_id, user_id, text)` returning `*` + author user
  object; error → 500 `Failed to post comment` (503 branch removed); 201
  comment object directly.
- `DELETE /:pinId/comments/:commentId`: comment lookup `id, user_id, pin_id`
  (error/none → 404 `Comment not found`); pin owner lookup `user_id` (error
  ignored → undefined); canDelete = comment author or pin owner, else 403 `Not
  authorized to delete this comment`; delete error → 500 `Failed to delete
  comment`; `{ message: 'Comment deleted' }`.
- Error messages and status codes listed above must match current behavior
  exactly.

### 4.6 `server/server.js`

- Import `closePool` and store the HTTP server returned by `app.listen`.
- Add `SIGINT`/`SIGTERM` handlers: stop accepting connections, `closePool()`,
  exit cleanly (with a short forced-exit safety timer).
- No route/middleware/response changes; `/api/health` stays
  `{ message: 'Pixlery API is running!' }`.

### 4.7 Dependencies and env docs

- `server/package.json`:
  - add `pg` (current stable 8.x);
  - remove `@supabase/supabase-js`;
  - regenerate `server/package-lock.json` via npm;
  - add `"test": "node --test"` script (Node 24 built-in test runner; no new
    dev dependencies).
- `server/.env.example`: replace the Supabase block with `DATABASE_URL`
  placeholder for `app_user` on `127.0.0.1:5432/pixlery`, optional `PGSSLMODE`,
  keep `JWT_SECRET`, Cloudinary, `PORT`, `NODE_ENV`, `CLIENT_URL` notes.
- **`server/.env` is not edited or read** during Phase 2. Tests inject
  `DATABASE_URL` via process env (dotenv does not override existing env vars).
- Update `readme.md` backend/database references minimally if appropriate
  (no frontend/source changes).
- Keep `supabase/migrations/` files for history (not deleted in this phase).
- No change to `AGENTS.md`, `compose.yaml`, `migrations/`, or `scripts/`
  except a small guard in `scripts/restore.sh` if needed for test DB setup
  (only to tolerate missing `schema_migrations` when restoring a Supabase dump
  — documented if touched).

## 5. Implementation order

1. `server/config/database.js` (`pg.Pool`, helpers, type parser, pool error
   handler, `closePool`), `server/package.json` + lockfile (`pg` added,
   Supabase removed after fixtures captured).
2. `server/middleware/auth.js`.
3. `server/utils/pins.js` (remove `isMissingSchema`, new pin select helper,
   comments count, default board).
4. `server/routes/auth.js`.
5. `server/routes/users.js`.
6. `server/routes/boards.js`.
7. `server/routes/pins.js`.
8. `server/server.js` graceful shutdown.
9. `server/.env.example`, README notes, test files.

## 6. Testing and validation plan

### 6.1 Read-only parity fixtures vs live Supabase (before removing old code)

- Take a fresh read-only preflight backup of Supabase (`scripts/preflight-supabase.sh`)
  and restore that snapshot's data into a **scratch local database** using the
  clean baseline schema (no RLS) + snapshot data.
- Before rewrite, run the current Supabase-backed Express server and capture
  JSON responses for representative read-only endpoints into a temp folder
  **outside the repo** (responses contain live user data; never commit them):
  health; pins feed pages/search/category/exclude/following (signed JWT for an
  existing user via `JWT_SECRET` loaded from env, never printed); pin detail +
  related + comments; users search/profile/pins/followers/following; boards by
  user; auth me/check-username; saved pins (own user token); 401/403/404 edge
  cases.
- After rewrite, run the new `pg` server against the local snapshot and diff
  parsed JSON response bodies against the fixtures (deep equality; normalize
  only endpoints whose old SQL had no explicit ordering — followers/following
  lists compare as sets; cover ordering deterministic empty live boards).
- Verifies embedded object/array shapes, column sets, counts as numbers,
  timestamps (`+00:00` microsecond format), null handling, and search behavior.
- Also verify a fresh timestamp inserted locally matches the Supabase/PostgREST
  format.

### 6.2 Automated integration tests (`server/test/`, built-in `node:test`)

- Run against local Docker Postgres using the **`app_user`** DSN (verifies
  DML-only role works for every query; no DDL, no `schema_migrations`).
- Test DB: scratch database from baseline + snapshot data (or seeded fixture),
  created/dropped with user approval (see §8). No writes to Supabase or to the
  persistent local `pixlery` database.
- Start the API on an ephemeral port; test:
  - auth: signup validation/duplicate email+username, login wrong/correct,
    `/me`, `check-username` (existing tokens valid);
  - users: search (incl. special chars/`_`), profile counts + follow state,
    paginated pins, saved pins with board info, profile patch (ownership,
    validation, duplicate username), follow/unfollow toggle + self-follow,
    followers/following;
  - boards: owner shape, privacy filtering, 100-board limit, duplicate name
    (23505), private board access 403, create/get/patch/delete, save-to-board
    + move board + board deletion keeps saves with null board_id;
  - pins: feed filters/pagination/search/category/exclude/following feed,
    detail counts/state/author_is_following, related fallback fill, CRUD
    ownership/validation, like/unlike toggle count, quick-save (default board
    creation + toggle), comments list/create/delete permissions, cascade on
    pin delete;
  - error parity: invalid UUID paths (profile/pin/board/follow/comment/related/
    exclude), unauthenticated 401, non-owner 403, missing 404 messages;
  - transaction/toggle idempotency and consistent counts;
  - graceful shutdown closes pool.
- Upload success paths that call Cloudinary are not automated (avoid external
  side effects); validation/error paths are tested; DB pin/comment creation is
  tested via non-upload routes or seeded rows.

### 6.3 Checks

- `node --check` on every modified/new server JS file.
- Root `npm run lint` (ESLint passes; frontend untouched) and `npm run build`
  unaffected sanity check.
- `docker compose up -d` healthy; `scripts/migrate.sh` idempotent check
  (existing local volume unchanged).
- `git diff` confirms no `src/` changes, no remaining `@supabase/supabase-js`
  imports, no secrets printed/committed.
- Update `docs/progress.md` with Phase 2 results, decisions, test evidence,
  and next phase notes.

## 7. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| JSON shape drift (embedded relation null vs `[]`, counts as strings, timestamp format) | Fixture parity diff against live Supabase; `COUNT(*)::int`; explicit JSON builders; timestamptz parser verified against live sample |
| Invalid UUID/type errors change status/message | Route ports keep `tryQuery` error branches in original order; explicit tests for invalid UUID paths |
| Toggle races / duplicate key 500s | Transactions + delete-returning + `ON CONFLICT` upsert/do-nothing; counts computed inside transaction |
| SQL injection in dynamic updates/filters | Whitelisted column/filter fragments only; all values as `$n` params; ILIKE wildcard escaping |
| `app_user` permission gaps (triggers, schema_migrations) | Integration tests connect exclusively as `app_user`; no access to `schema_migrations` |
| Search behavior change with `_` | Deliberate literal matching with `ESCAPE '\'`; documented and tested (usernames can contain `_`) |
| Live data PII in test fixtures | Fixtures stored only in temp folder outside repo; not committed |
| Wrong DB modified during tests | Separate scratch DB only; never write to Supabase; drop only with approval |

## 8. Approvals needed before implementation

1. **Plan approval** (this document).
2. **Dependency change**: permission to run `npm install pg` /
   `npm uninstall @supabase/supabase-js` in `server/` (updates
   `package.json` + `package-lock.json`; network access needed).
3. **Scratch test database**: permission to create a temporary local Docker
   database (e.g. `pixlery_test`) loaded from the Supabase backup snapshot and
   to drop it after tests finish. No changes to Supabase or the existing local
   `pixlery` database.
4. **`server/.env`**: kept untouched in Phase 2; tests pass `DATABASE_URL` via
   env. Confirm this is acceptable (local runtime env update deferred to
   Phase 3/cutover or a later approved change).
5. **Search wildcard behavior**: recommended escape `%`, `_`, `\` for literal
   substring search (minor fix for `_` compared to PostgREST wildcard); confirm
   or request strict wildcard parity.
6. **Timestamp format**: recommended PostgREST-identical `+00:00` microsecond
   ISO strings (exact parity); alternative is standard JS `Z` millisecond format
   (frontend accepts both, but raw JSON diff would differ). Recommended: exact
   parity.

## 9. Definition of done (Phase 2)

- `server/` has zero `@supabase/supabase-js` references; all 74 queries ported
  to parameterized SQL via `pg.Pool`.
- `PGRST204`/`PGRST205`/`isMissingSchema` fallbacks removed.
- Every `/api` route matches previous response shapes and status/error
  behavior (read-only parity diff clean against live snapshot; integration
  tests pass against restored snapshot using `app_user`).
- `docker compose up` works, `scripts/migrate.sh` unchanged and idempotent,
  `npm run lint` passes, `node --check` passes on server files.
- No `src/` changes; no secrets in repo/logs; scratch test DB cleaned up with
  approval.
- `docs/progress.md` updated; changes committed on
  `migration/phase-2-data-layer` (not pushed unless requested).
