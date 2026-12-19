# Supabase → Self-Hosted PostgreSQL Migration Analysis

**Scope:** analysis only. No application code or database state was modified. The only created files are `docs/analysis/report.md` and `docs/analysis/inventory.csv`.
**Conventions used below:** `[FACT]` means directly observed in a cited file; `[ASSUMPTION]` means inferred and not proven by this repository. Line citations are `path:line` or `path:start-end`.
**Inventory:** a row-per-hit machine-readable inventory is in `docs/analysis/inventory.csv` (feature, file, line, notes).

## Executive Summary (10 lines)

1. `[FACT]` This is a React 18 + Vite + TypeScript frontend (`src/`) with an Express (Node ESM) backend (`server/`) and two Supabase Postgres SQL migrations (`supabase/migrations/`), using npm for both packages (`package.json:6-14`, `server/package.json:5-20`).
2. `[FACT]` The database layer is seven plain PostgreSQL tables (`users`, `pins`, `pin_likes`, `pin_saves`, `user_follows`, `boards`, `comments`) with standard PK/FK/unique/index/trigger constructs and no views, enums, sequences, or declared extensions (`supabase/migrations/20250802112036_silver_rice.sql:54-214`, `supabase/migrations/20251218000000_boards_comments.sql:20-108`).
3. `[FACT]` There is no Supabase Auth usage: no `auth.users` FK, no `auth.uid()`/`auth.jwt()`/`auth.role()`, no OAuth/MFA configuration, and no signup trigger. Authentication is custom bcrypt + JWT against `public.users` (`server/routes/auth.js:13-15,94-111`, `server/middleware/auth.js:12-23`).
4. `[FACT]` RLS is enabled on all seven tables, but all 16 policies are permissive `USING (true)` / `WITH CHECK (true)`, with no ownership checks and no `TO` role restriction; this is a high-risk direct-access model (`supabase/migrations/20250802112036_silver_rice.sql:109-183`, `supabase/migrations/20251218000000_boards_comments.sql:51-85`).
5. `[FACT]` The Express API uses the Supabase **service role key**, which bypasses RLS, and performs authorization in route code instead (`server/config/database.js:6-13`, `supabase/migrations/20251218000000_boards_comments.sql:14-16`).
6. `[FACT]` There is no Supabase Storage usage; uploads go to Cloudinary and only the resulting URLs are stored in `pins.image_url` and `users.avatar_url` (`server/config/cloudinary.js:6-10`, `server/routes/pins.js:251`, `server/routes/users.js:316`).
7. `[FACT]` There are no realtime publications/subscriptions, Edge Functions, `supabase/functions`, `config.toml`, `pg_cron`, `pg_net`, webhooks, or RPC calls in the repository (repo-wide search recorded in `docs/analysis/inventory.csv`).
8. `[FACT]` All Supabase data access is server-side `@supabase/supabase-js` query-builder usage (74 `.from()` calls across `server/middleware/auth.js`, `server/routes/*.js`, and `server/utils/pins.js`); the frontend only calls the Express API via Axios (`src/lib/api.ts:4-11`).
9. `[FACT]` The migration cost is driven by rewriting the Supabase/PostgREST data-access layer, not by the SQL schema; tables, indexes, and `updated_at` triggers can move to plain PostgreSQL almost as-is.
10. `[FACT]` Blocking decisions remain: whether to keep RLS or enforce authorization only in the API, how to migrate existing data, target PostgreSQL version/extensions, whether Cloudinary stays, and what production/auth/security requirements apply.

---

## 1. Project Overview

### 1.1 Repository Structure and Locations

- `[FACT]` The repository root contains the frontend (`src/`), backend (`server/`), and database migrations (`supabase/migrations/`); the documented structure matches the files on disk (`readme.md:43-60`, `package.json:6-14`).
- `[FACT]` Frontend code is present in this repo under `src/` with `src/main.tsx`, `src/App.tsx`, `src/pages/`, `src/components/`, `src/context/`, `src/lib/`, and `src/types.ts`.
- `[FACT]` Backend code is present in this repo under `server/` with `server/server.js`, `server/routes/`, `server/middleware/`, `server/config/`, and `server/utils/`.
- `[FACT]` Database code is SQL-only: `supabase/migrations/20250802112036_silver_rice.sql` (214 lines) and `supabase/migrations/20251218000000_boards_comments.sql` (108 lines). There is no `supabase/config.toml`, no `supabase/functions/`, and no seed file under `supabase/` (file listing).
- `[FACT]` No Dockerfile, `docker-compose.yml`, GitHub Actions/CI configuration, or deployment configuration is present in the recursive file listing. `.vscode/tasks.json:1-28` contains only an unrelated C/C++ debug task.
- `[FACT]` `.gitignore` excludes `node_modules`, `dist`, and `.env` (`.gitignore:10-25`); the live secrets file `server/.env` is present locally but ignored.

### 1.2 Languages, Frameworks, and Package Managers

| Layer | Facts | Evidence |
| --- | --- | --- |
| Frontend language/framework | React `18.3.1`, TypeScript `5.5.3`, Vite `5.4.2`, Tailwind CSS `3.4.1` | `package.json:20-25,41-43`, `readme.md:5,11`, `src/main.tsx:1-10` |
| Frontend libraries | Axios `1.6.2`, js-cookie `3.0.5`, React Router DOM `6.26.1`, react-hot-toast, react-masonry-css, react-infinite-scroll-component, lucide-react | `package.json:15-25`, `src/lib/api.ts:1-11`, `src/context/AuthContext.tsx:11-12` |
| Backend runtime/language | Node.js ESM (`"type": "module"`) | `server/package.json:4`, `server/server.js:1-6` |
| Backend framework/libs | Express `4.18.2`, CORS, bcryptjs, jsonwebtoken, Multer, Cloudinary, dotenv, `@supabase/supabase-js` `2.38.4` | `server/package.json:9-18`, `server/server.js:1-6` |
| Database | PostgreSQL via Supabase-managed Postgres; schema expressed as SQL in `supabase/migrations/` | `readme.md:12-13`, `supabase/migrations/20250802112036_silver_rice.sql:1-214` |
| Package manager | npm; root `package-lock.json` and `server/package-lock.json` are present, and scripts invoke `npm` | `package.json:7-13`, `server/package-lock.json`, `server/package.json:5-8` |

- `[FACT]` There is no `engines` field in either `package.json` (`package.json:1-45`, `server/package.json:1-22`), so the required Node.js version is not specified by the repo.
- `[FACT]` TypeScript config is split into `tsconfig.json`, `tsconfig.app.json`, and `tsconfig.node.json` (`tsconfig.json:1-6`); ESLint config is at `eslint.config.js:1-28`.

### 1.3 How the App Is Run

- `[FACT]` `npm run dev` runs `server` and `client` concurrently (`package.json:6-9`).
- `[FACT]` `npm run server` executes `cd server && npm run dev`, which runs `nodemon server.js` (`package.json:9`, `server/package.json:5-7`).
- `[FACT]` `npm run client` runs Vite (`package.json:8`); the README states Vite runs at `http://localhost:5173` (`readme.md:99-105`).
- `[FACT]` The Express server listens on `process.env.PORT || 5001` (`server/server.js:12`), and `.env.example` uses `PORT=5001` (`server/.env.example:14-16`).
- `[FACT]` The frontend API base URL is `import.meta.env.VITE_API_URL || 'http://localhost:5001/api'` (`src/lib/api.ts:4`), documented in `.env.example:1-2`.
- `[FACT]` HTTP routes mounted on Express are `/api/auth`, `/api/pins`, `/api/users`, and `/api/boards`, plus `/api/health` and a JSON 404 fallback (`server/server.js:32-58`).
- `[FACT]` Setup docs instruct running migrations against Supabase in order and copying `.env.example` and `server/.env.example` to `.env` and `server/.env` (`readme.md:73-97`).
- `[FACT]` The API uses a `NEXT_PUBLIC_` prefix for backend-only Supabase variables (`server/config/database.js:6-7`, `server/.env.example:1-4`); this is a naming quirk, not evidence of Next.js.

---

## 2. Database Schema (from `supabase/migrations`, in order)

### 2.1 Migration Order and Schemas

1. `[FACT]` `20250802112036_silver_rice.sql` is the initial migration; it creates `users`, `pins`, `pin_likes`, `pin_saves`, and `user_follows`, enables RLS, creates indexes, and creates the `update_updated_at_column()` function and two triggers (`supabase/migrations/20250802112036_silver_rice.sql:53-214`).
2. `[FACT]` `20251218000000_boards_comments.sql` is the later migration; it creates `boards` and `comments`, adds `pin_saves.board_id`, creates indexes, enables RLS, defines policies, redefines the trigger function, and creates/recreates board/comment triggers (`supabase/migrations/20251218000000_boards_comments.sql:19-108`).
3. `[FACT]` Both migrations target the default `public` schema implicitly; none of the object names are schema-qualified. The later migration's policy existence checks explicitly filter `schemaname = 'public'` (`supabase/migrations/20251218000000_boards_comments.sql:57-58,65-66,73-74,81-82`).
4. `[FACT]` No other schemas, custom types, enums, domains, or extensions are created or referenced by either migration.

### 2.2 Tables, Columns, Types, Keys, and Constraints

#### `public.users`

| Column | Type | Null / default / constraints | Evidence |
| --- | --- | --- | --- |
| `id` | `uuid` | PK, default `gen_random_uuid()` | `supabase/migrations/20250802112036_silver_rice.sql:55` |
| `email` | `text` | `UNIQUE NOT NULL` | `:56` |
| `username` | `text` | `UNIQUE NOT NULL` | `:57` |
| `first_name` | `text` | `NOT NULL` | `:58` |
| `last_name` | `text` | `NOT NULL` | `:59` |
| `password_hash` | `text` | `NOT NULL` | `:60` |
| `avatar_url` | `text` | nullable, default `''` | `:61` |
| `bio` | `text` | nullable, default `''` | `:62` |
| `created_at` | `timestamptz` | nullable, default `now()` | `:63` |
| `updated_at` | `timestamptz` | nullable, default `now()` | `:64` |

#### `public.pins`

| Column | Type | Null / default / constraints | Evidence |
| --- | --- | --- | --- |
| `id` | `uuid` | PK, default `gen_random_uuid()` | `supabase/migrations/20250802112036_silver_rice.sql:69` |
| `title` | `text` | `NOT NULL` | `:70` |
| `description` | `text` | nullable, default `''` | `:71` |
| `image_url` | `text` | `NOT NULL` | `:72` |
| `link` | `text` | nullable, default `''` | `:73` |
| `category` | `text` | nullable, default `'general'` | `:74` |
| `user_id` | `uuid` | nullable; FK `users(id) ON DELETE CASCADE` | `:75` |
| `created_at` | `timestamptz` | nullable, default `now()` | `:76` |
| `updated_at` | `timestamptz` | nullable, default `now()` | `:77` |

#### `public.pin_likes`

| Column | Type | Null / default / constraints | Evidence |
| --- | --- | --- | --- |
| `id` | `uuid` | PK, default `gen_random_uuid()` | `supabase/migrations/20250802112036_silver_rice.sql:82` |
| `pin_id` | `uuid` | nullable; FK `pins(id) ON DELETE CASCADE` | `:83` |
| `user_id` | `uuid` | nullable; FK `users(id) ON DELETE CASCADE` | `:84` |
| `created_at` | `timestamptz` | nullable, default `now()` | `:85` |
| — | — | `UNIQUE(pin_id, user_id)` | `:86` |

#### `public.pin_saves`

| Column | Type | Null / default / constraints | Evidence |
| --- | --- | --- | --- |
| `id` | `uuid` | PK, default `gen_random_uuid()` | `supabase/migrations/20250802112036_silver_rice.sql:91` |
| `pin_id` | `uuid` | nullable; FK `pins(id) ON DELETE CASCADE` | `:92` |
| `user_id` | `uuid` | nullable; FK `users(id) ON DELETE CASCADE` | `:93` |
| `created_at` | `timestamptz` | nullable, default `now()` | `:94` |
| `board_id` | `uuid` | nullable; added later; FK `boards(id) ON DELETE SET NULL` | `supabase/migrations/20251218000000_boards_comments.sql:34` |
| — | — | `UNIQUE(pin_id, user_id)` | `supabase/migrations/20250802112036_silver_rice.sql:95` |

> `[FACT]` The uniqueness on `(pin_id, user_id)` means a user can have only one save row per Pin; saving a Pin to another board moves the existing save's `board_id` rather than creating a second board association (`server/routes/pins.js:470-505`, `supabase/migrations/20250802112036_silver_rice.sql:95`).

#### `public.user_follows`

| Column | Type | Null / default / constraints | Evidence |
| --- | --- | --- | --- |
| `id` | `uuid` | PK, default `gen_random_uuid()` | `supabase/migrations/20250802112036_silver_rice.sql:100` |
| `follower_id` | `uuid` | nullable; FK `users(id) ON DELETE CASCADE` | `:101` |
| `following_id` | `uuid` | nullable; FK `users(id) ON DELETE CASCADE` | `:102` |
| `created_at` | `timestamptz` | nullable, default `now()` | `:103` |
| — | — | `UNIQUE(follower_id, following_id)` | `:104` |
| — | — | `CHECK (follower_id != following_id)` | `:105` |

#### `public.boards`

| Column | Type | Null / default / constraints | Evidence |
| --- | --- | --- | --- |
| `id` | `uuid` | PK, default `gen_random_uuid()` | `supabase/migrations/20251218000000_boards_comments.sql:21` |
| `user_id` | `uuid` | `NOT NULL`; FK `users(id) ON DELETE CASCADE` | `:22` |
| `name` | `text` | `NOT NULL` | `:23` |
| `description` | `text` | nullable, default `''` | `:24` |
| `is_private` | `boolean` | `NOT NULL DEFAULT false` | `:25` |
| `created_at` | `timestamptz` | nullable, default `now()` | `:26` |
| `updated_at` | `timestamptz` | nullable, default `now()` | `:27` |
| — | — | Unique index on `(user_id, lower(name))` (case-insensitive board name per user) | `:31` |

#### `public.comments`

| Column | Type | Null / default / constraints | Evidence |
| --- | --- | --- | --- |
| `id` | `uuid` | PK, default `gen_random_uuid()` | `supabase/migrations/20251218000000_boards_comments.sql:39` |
| `pin_id` | `uuid` | `NOT NULL`; FK `pins(id) ON DELETE CASCADE` | `:40` |
| `user_id` | `uuid` | `NOT NULL`; FK `users(id) ON DELETE CASCADE` | `:41` |
| `text` | `text` | `NOT NULL` | `:42` |
| `created_at` | `timestamptz` | nullable, default `now()` | `:43` |
| `updated_at` | `timestamptz` | nullable, default `now()` | `:44` |

### 2.3 Indexes and Implicit Constraint Indexes

`[FACT]` Explicit indexes:

- Initial migration (`supabase/migrations/20250802112036_silver_rice.sql:186-194`):
  - `idx_pins_user_id` on `pins(user_id)`
  - `idx_pins_created_at` on `pins(created_at DESC)`
  - `idx_pins_category` on `pins(category)`
  - `idx_pin_likes_pin_id` on `pin_likes(pin_id)`
  - `idx_pin_likes_user_id` on `pin_likes(user_id)`
  - `idx_pin_saves_pin_id` on `pin_saves(pin_id)`
  - `idx_pin_saves_user_id` on `pin_saves(user_id)`
  - `idx_user_follows_follower` on `user_follows(follower_id)`
  - `idx_user_follows_following` on `user_follows(following_id)`
- Later migration (`supabase/migrations/20251218000000_boards_comments.sql:30-31,35,47-48`):
  - `idx_boards_user_id` on `boards(user_id)`
  - `idx_boards_user_name_unique` UNIQUE on `boards(user_id, lower(name))`
  - `idx_pin_saves_board_id` on `pin_saves(board_id)`
  - `idx_comments_pin_id` on `comments(pin_id)`
  - `idx_comments_created_at` on `comments(created_at)`

`[FACT]` PostgreSQL also creates implicit unique indexes for each PK and UNIQUE constraint: `users.email`, `users.username`, `pin_likes(pin_id,user_id)`, `pin_saves(pin_id,user_id)`, and `user_follows(follower_id,following_id)` (`supabase/migrations/20250802112036_silver_rice.sql:55-57,86,95,104`). `[FACT]` No explicit index exists on `comments.user_id` or `pin_saves.created_at`.

### 2.4 Functions, Triggers, Views, Sequences, Enums, Extensions

| Object kind | Finding | Evidence |
| --- | --- | --- |
| Views / materialized views | None | `[FACT]` no `CREATE VIEW`/`CREATE MATERIALIZED VIEW` in either migration (migration search) |
| Enums / domains / custom types | None | `[FACT]` no `CREATE TYPE`/`CREATE DOMAIN` in either migration |
| Sequences | None explicit; UUID PKs use `gen_random_uuid()` | `[FACT]` no `CREATE SEQUENCE`; defaults at `supabase/migrations/20250802112036_silver_rice.sql:55,69,82,91,100` and `supabase/migrations/20251218000000_boards_comments.sql:21,39` |
| Functions | `update_updated_at_column()` returns `trigger`, sets `NEW.updated_at = now()` and returns `NEW`; redefined in later migration | `supabase/migrations/20250802112036_silver_rice.sql:197-203`; `supabase/migrations/20251218000000_boards_comments.sql:90-96` |
| Trigger `update_users_updated_at` | `BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()` | `supabase/migrations/20250802112036_silver_rice.sql:206-209` |
| Trigger `update_pins_updated_at` | `BEFORE UPDATE ON pins FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()` | `:211-214` |
| Trigger `update_boards_updated_at` | Dropped if exists, then `BEFORE UPDATE ON boards FOR EACH ROW` | `supabase/migrations/20251218000000_boards_comments.sql:98-102` |
| Trigger `update_comments_updated_at` | Dropped if exists, then `BEFORE UPDATE ON comments FOR EACH ROW` | `:104-108` |
| Extensions | No `CREATE EXTENSION` or extension-specific type/operator; `gen_random_uuid()` is used without declaring `pgcrypto` or `uuid-ossp` | `[FACT]` search across both migrations; calls at `supabase/migrations/20250802112036_silver_rice.sql:55` etc. |
| RPC functions | None beyond the trigger function | `[FACT]` no RPC/other `CREATE FUNCTION` in migrations; no `.rpc(` calls in repo |

`[ASSUMPTION]` On modern PostgreSQL (13+), `gen_random_uuid()` is built in; on older PostgreSQL or if an extension-based implementation is expected, an extension such as `pgcrypto` may need to be enabled. The migration files do not record which PostgreSQL version or extension set is installed.

### 2.5 ER Diagram

```mermaid
erDiagram
  USERS ||--o{ PINS : "user_id"
  USERS ||--o{ PIN_LIKES : "user_id"
  PINS ||--o{ PIN_LIKES : "pin_id"
  USERS ||--o{ PIN_SAVES : "user_id"
  PINS ||--o{ PIN_SAVES : "pin_id"
  USERS ||--o{ USER_FOLLOWS : "follower_id"
  USERS ||--o{ USER_FOLLOWS : "following_id"
  USERS ||--o{ BOARDS : "user_id"
  BOARDS ||--o{ PIN_SAVES : "board_id (nullable, SET NULL)"
  USERS ||--o{ COMMENTS : "user_id"
  PINS ||--o{ COMMENTS : "pin_id"

  USERS {
    uuid id PK
    text email UK
    text username UK
    text first_name
    text last_name
    text password_hash
    text avatar_url
    text bio
    timestamptz created_at
    timestamptz updated_at
  }
  PINS {
    uuid id PK
    text title
    text description
    text image_url
    text link
    text category
    uuid user_id FK
    timestamptz created_at
    timestamptz updated_at
  }
  PIN_LIKES {
    uuid id PK
    uuid pin_id FK
    uuid user_id FK
    timestamptz created_at
  }
  PIN_SAVES {
    uuid id PK
    uuid pin_id FK
    uuid user_id FK
    uuid board_id FK
    timestamptz created_at
  }
  USER_FOLLOWS {
    uuid id PK
    uuid follower_id FK
    uuid following_id FK
    timestamptz created_at
  }
  BOARDS {
    uuid id PK
    uuid user_id FK
    text name
    text description
    boolean is_private
    timestamptz created_at
    timestamptz updated_at
  }
  COMMENTS {
    uuid id PK
    uuid pin_id FK
    uuid user_id FK
    text text
    timestamptz created_at
    timestamptz updated_at
  }
```

### 2.6 Migration History: Alterations and Drops

- `[FACT]` The initial migration is present from commit `afea750`; the later `boards_comments` migration was added in commit `0927490` (`git log --all -- supabase/migrations`).
- `[FACT]` Nothing in the SQL migrations drops a table, column, index, or type. The later migration only:
  - adds `pin_saves.board_id` with `ADD COLUMN IF NOT EXISTS` (`supabase/migrations/20251218000000_boards_comments.sql:34`),
  - redefines `update_updated_at_column()` with `CREATE OR REPLACE` (`:90-96`),
  - drops and recreates the board and comment triggers (`:98-102,104-108`).
- `[FACT]` The policy creation in the first migration is not guarded by `IF NOT EXISTS`/existence checks (`supabase/migrations/20250802112036_silver_rice.sql:116-183`); the later migration guards its policies with a `DO $$ ... pg_policies ...` block (`supabase/migrations/20251218000000_boards_comments.sql:54-87`). `[FACT]` There are no down migrations or data backfill statements.
- `[FACT]` The later migration does not backfill `pin_saves.board_id` for existing saves, so pre-existing saves retain `NULL` unless updated by application code (`supabase/migrations/20251218000000_boards_comments.sql:34`; app behavior at `server/routes/pins.js:519-537`).

---

## 3. Security Model

### 3.1 RLS Status

- `[FACT]` RLS is enabled on `users`, `pins`, `pin_likes`, `pin_saves`, and `user_follows` (`supabase/migrations/20250802112036_silver_rice.sql:109-113`).
- `[FACT]` RLS is enabled on `boards` and `comments` (`supabase/migrations/20251218000000_boards_comments.sql:51-52`).
- `[FACT]` All policies are `CREATE POLICY` without `AS RESTRICTIVE` and without a `TO` clause, so each is a PERMISSIVE policy applied to all roles subject to RLS (the `CREATE POLICY` statements at the cited lines; no `RESTRICTIVE`/`TO` tokens in either migration).
- `[FACT]` There are no `FORCE ROW LEVEL SECURITY` statements in either migration.

### 3.2 Every RLS Policy (Plain English)

| Table | Policy name | Command | USING / WITH CHECK | Plain-English effect | Source |
| --- | --- | --- | --- | --- | --- |
| `users` | "Public profiles are viewable by everyone" | `SELECT` | `USING (true)` | Anyone can read every row and every column of `users` (subject to table SELECT privileges), including `email` and `password_hash`. | `supabase/migrations/20250802112036_silver_rice.sql:116-119` |
| `users` | "Users can update own profile" | `UPDATE` | `USING (true) WITH CHECK (true)` | Anyone can update any user row to any values; there is no `auth.uid()` or ownership condition. | `:121-125` |
| `pins` | "Pins are viewable by everyone" | `SELECT` | `USING (true)` | Anyone can read every Pin row. | `:128-131` |
| `pins` | "Authenticated users can create pins" | `INSERT` | `WITH CHECK (true)` | Any role able to insert can create a Pin row with any `user_id`; despite the name, the policy does not test authentication. | `:133-136` |
| `pins` | "Users can update own pins" | `UPDATE` | `USING (true) WITH CHECK (true)` | Anyone can update any Pin row, including changing `user_id`. | `:138-142` |
| `pins` | "Users can delete own pins" | `DELETE` | `USING (true)` | Anyone can delete any Pin row; no ownership test. | `:144-147` |
| `pin_likes` | "Pin likes are viewable by everyone" | `SELECT` | `USING (true)` | Anyone can read all like rows. | `:150-153` |
| `pin_likes` | "Authenticated users can manage their likes" | `ALL` | `USING (true) WITH CHECK (true)` | Any role can select, insert, update, or delete any like row; no ownership test. | `:155-159` |
| `pin_saves` | "Pin saves are viewable by everyone" | `SELECT` | `USING (true)` | Anyone can read all save rows. | `:162-165` |
| `pin_saves` | "Authenticated users can manage their saves" | `ALL` | `USING (true) WITH CHECK (true)` | Any role can select, insert, update, or delete any save row; no ownership test. | `:167-171` |
| `user_follows` | "User follows are viewable by everyone" | `SELECT` | `USING (true)` | Anyone can read all follow rows. | `:174-177` |
| `user_follows` | "Authenticated users can manage their follows" | `ALL` | `USING (true) WITH CHECK (true)` | Any role can select, insert, update, or delete any follow row; no ownership test. | `:179-183` |
| `boards` | "Boards are viewable by everyone" | `SELECT` | `USING (true)` | Anyone can read every board, including boards marked `is_private`. | `supabase/migrations/20251218000000_boards_comments.sql:60-61` |
| `boards` | "Authenticated users can manage their boards" | `ALL` | `USING (true) WITH CHECK (true)` | Any role can create, read, update, or delete any board; no ownership test. | `:68-69` |
| `comments` | "Comments are viewable by everyone" | `SELECT` | `USING (true)` | Anyone can read all comments. | `:76-77` |
| `comments` | "Authenticated users can manage their comments" | `ALL` | `USING (true) WITH CHECK (true)` | Any role can create, read, update, or delete any comment; no ownership test. | `:84-85` |

`[FACT]` There is no `INSERT` or `DELETE` policy on `users`; with RLS enabled, direct anon/authenticated inserts into `users` are not permitted by policy unless another role bypasses RLS (e.g., service role) or a future policy is added. The application creates users through the service-role API (`server/routes/auth.js:94-111`, `server/config/database.js:6-13`).

### 3.3 Roles and Grants

- `[FACT]` The migrations contain no `CREATE ROLE`, `GRANT`, `REVOKE`, `ALTER DEFAULT PRIVILEGES`, or `SET ROLE` statements (migration-wide search).
- `[FACT]` No custom roles are defined in the repository.
- `[FACT]` The migration comment says the Express API uses the service role key, which bypasses RLS, and that ownership checks are enforced in API routes (`supabase/migrations/20251218000000_boards_comments.sql:14-16`).
- `[FACT]` The backend reads `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY` and creates the client with it (`server/config/database.js:6-13`). `[FACT]` `server/.env` contains that variable (`server/.env:4`, value redacted) and also contains `NEXT_PUBLIC_SUPABASE_ANON_KEY` (`server/.env:3`) even though no code reads the anon key (`server/config/database.js:6-7`).
- `[ASSUMPTION]` Supabase projects normally provide the `anon`, `authenticated`, and `service_role` roles and default table grants. The repository cannot prove the live database's actual grants or default privileges; those are dashboard/database-internal settings.
- `[FACT]` Because `service_role` bypasses RLS, every data-integrity/ownership rule for the running app depends on Express route logic and not on the RLS policies.

### 3.4 `auth.uid()`, `auth.jwt()`, `auth.role()`, and `auth` Schema References

- `[FACT]` A search of both migrations for `auth.`, `auth.uid`, `auth.jwt`, `auth.role`, and `auth.users` returned no matches.
- `[FACT]` The only schema/role-related runtime identity is the custom JWT payload `{ userId }` verified in Express (`server/middleware/auth.js:12-23`, `server/routes/auth.js:13-15`); it is not a Supabase auth claim or database session variable.
- `[FACT]` The SQL policies never consult `current_setting('request.jwt.claims', ...)`, `auth.uid()`, or any database session identity; every policy is literal `true`.

### 3.5 SECURITY DEFINER and Risky/Overly Open Policies

- `[FACT]` No function in the migrations is declared `SECURITY DEFINER`; `update_updated_at_column()` is created without a `SECURITY DEFINER` clause and therefore defaults to invoker security (`supabase/migrations/20250802112036_silver_rice.sql:197-203`, `supabase/migrations/20251218000000_boards_comments.sql:90-96`).
- `[FACT]` No RPC functions are exposed; no `.rpc(` calls exist in the repo (inventory `not-found:rpc`).
- **High-risk findings (FACTS + consequences):**
  - `[FACT]` The `users` SELECT policy exposes every column including `password_hash` and `email` to any role that can select from `users` (`supabase/migrations/20250802112036_silver_rice.sql:60,116-119`). This is a credential-hash disclosure risk if the anon/authenticated key can read the table directly; the app avoids returning hashes by explicit field lists/`withoutPassword` (`server/routes/auth.js:17-21,11,168-175`; `server/middleware/auth.js:15-19` still selects `*` internally).
  - `[FACT]` Every RLS policy is `USING (true)`/`WITH CHECK (true)`, so with any direct role grants there is no row-level ownership or privacy enforcement, including for private boards and destructive operations (`supabase/migrations/20250802112036_silver_rice.sql:121-183`, `supabase/migrations/20251218000000_boards_comments.sql:60-85`).
  - `[FACT]` The backend's actual checks are route-level: board ownership (`server/routes/boards.js:216-227,279-290`), pin ownership for edit/delete (`server/routes/pins.js:279-290,352-363`), comment deletion by comment author or Pin owner (`server/routes/pins.js:643-662`), profile edit only for own user (`server/routes/users.js:218-222`), private board visibility and own saved list (`server/routes/boards.js:77-80,166-168`; `server/routes/users.js:129-133`). Likes, saves, and follows use `req.user.id` when toggling (`server/routes/pins.js:395-414,470-515`; `server/routes/users.js:414-436`).
  - `[FACT]` CORS falls back to `origin: true` (reflect any origin) when `CLIENT_URL` is unset (`server/server.js:14-24`), and `CLIENT_URL` is only an optional commented setting in `server/.env.example:18-19`.
  - `[FACT]` The JWT is stored in a client-side JavaScript cookie set with `js-cookie` (`expires: 7`, `sameSite: 'lax'`), without `httpOnly` or `secure` options (`src/context/AuthContext.tsx:11,113,124`). This makes it readable by page JavaScript if XSS occurs.
  - `[FACT]` The auth middleware loads `select('*')` including `password_hash` into `req.user` (`server/middleware/auth.js:15-19`). Routes mostly sanitize output (`server/routes/auth.js:17-21,168-175`), but any future route that returns `req.user` directly would leak the hash.

---

## 4. Auth

### 4.1 Model in Use

- `[FACT]` Auth is custom, not Supabase Auth/GoTrue. Users live in `public.users` with a `password_hash` column (`supabase/migrations/20250802112036_silver_rice.sql:54-65`).
- `[FACT]` Signup validates email/password/username/names, hashes the password with `bcrypt.hash(password, 12)`, inserts a row into `public.users`, and returns a JWT (`server/routes/auth.js:44-125`, hash/insert at `:94-111`).
- `[FACT]` Login looks up `users` by lowercased email, compares the password with `bcrypt.compare` against `password_hash`, and returns a JWT (`server/routes/auth.js:132-161`).
- `[FACT]` The JWT is signed with `process.env.JWT_SECRET`, payload `{ userId }`, expiry `7d` (`server/routes/auth.js:13-15`). The server warns if `JWT_SECRET` is missing (`server/server.js:28-30`).
- `[FACT]` `authenticateToken` verifies the Bearer JWT, looks up the user in `public.users`, and attaches `req.user`; `optionalAuth` does the same when a valid token is present (`server/middleware/auth.js:12-58`).
- `[FACT]` The frontend stores the token in cookie `token` and sends it as `Authorization: Bearer <token>` via an Axios request interceptor; a 401 response clears the cookie (`src/context/AuthContext.tsx:51-75,78-104,106-129`; `src/lib/api.ts:15-20`).
- `[FACT]` Protected frontend routes redirect unauthenticated users to `/login` (`src/components/ProtectedRoute.tsx:9-24`); only `/create` is wrapped in `ProtectedRoute` in the router (`src/App.tsx:36-54`), while Profile/Save/etc. calls enforce auth on the API side.

### 4.2 Supabase Auth References and Auth Providers

- `[FACT]` No references to `auth.users`, `auth.uid()`, `auth.jwt()`, `auth.role()`, the `auth` schema, or any Supabase Auth client exist in the migrations or application code.
- `[FACT]` No `on signup` trigger creates a profile in `public.users`; signup is an Express insert (`server/routes/auth.js:96-111`).
- `[FACT]` There is no evidence of OAuth providers, magic links, MFA/2FA, OTP, SSO, custom claims, or roles stored in Supabase user metadata anywhere in the repository. There is no `supabase.auth` call (`src/` has no Supabase SDK import; only `src/pages/HomePage.tsx:252` contains unrelated `Array.from`).
- `[FACT]` There are no refresh-token, token-revocation, logout-endpoint, password-reset, email-verification, or session-table implementations in the backend/frontend; `logout` only removes the cookie (`src/context/AuthContext.tsx:51-58`). The README lists password reset as future work (`readme.md:154`).
- `[FACT]` Existing password hashes are bcrypt strings compatible with keeping the bcrypt/JWT auth stack during a self-hosted migration (`server/routes/auth.js:94,152`).

---

## 5. Storage

- `[FACT]` No Supabase Storage usage exists: no `storage.buckets`, `storage.objects`, storage policies, or `/storage/v1` references appear in migrations or application code (inventory absence rows; repo-wide search).
- `[FACT]` Uploads use Cloudinary via `cloudinary` and `multer-storage-cloudinary` (`server/package.json:15-16`, `server/config/cloudinary.js:1-12`, `server/middleware/upload.js:1-30`).
- `[FACT]` Cloudinary is configured from `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` (`server/config/cloudinary.js:6-10`; placeholders in `server/.env.example:9-12`; `server/.env:10-12` present, values redacted).
- `[FACT]` File path / naming conventions are Cloudinary-managed:
  - folder `pinterest-clone` (`server/middleware/upload.js:9`),
  - allowed formats `jpg`, `jpeg`, `png`, `gif`, `webp` (`:10`),
  - transformation width/height 800, crop `limit`, quality `auto` (`:11-13`),
  - Multer file size limit 5 MiB and image MIME filter (`:18-30`).
- `[FACT]` Pin creation stores `req.file.path` (the Cloudinary URL) in `pins.image_url` (`server/routes/pins.js:243-253`). Avatar upload stores `req.file.path` in `users.avatar_url` (`server/routes/users.js:300-319`).
- `[FACT]` Pin deletion derives a Cloudinary public id by splitting the URL on `/upload/`, removing an optional `v<digits>/` prefix, and stripping the extension, then calls `cloudinary.uploader.destroy` (`server/routes/pins.js:54-65,365-371`).
- `[FACT]` Avatar replacement/update does not delete the previous Cloudinary asset (`server/routes/users.js:300-331` only updates `avatar_url`); no cleanup is present.
- `[FACT]` The database stores only URL strings, not binary objects (`pins.image_url` at `supabase/migrations/20250802112036_silver_rice.sql:72`; `users.avatar_url` at `:61`). Migrating Postgres alone will not migrate image assets; Cloudinary remains an external SaaS dependency unless separately replaced.
- `[ASSUMPTION]` Cloudinary URL format `.../upload/...` is assumed by `destroyCloudinaryAsset`; changing CDN/storage providers would break cleanup unless that logic is rewritten (`server/routes/pins.js:54-65`).

---

## 6. Realtime, Functions, Cron, and Webhooks

- `[FACT]` No `supabase_realtime` publication, no `realtime` schema usage, no Realtime client subscriptions, and no `postgres_changes`/broadcast code exists in the repo (repo-wide search; inventory absence rows).
- `[FACT]` No `supabase/functions/` directory, Edge Function source, `config.toml`, Deno imports, or function-secrets code exists (recursive file listing).
- `[FACT]` No `pg_cron`, `pg_net`, `pg_notify`, queue table, background job, or webhook endpoint exists in migrations or server code (migration search; server/client search).
- `[FACT]` The only database triggers are the four `updated_at` triggers for `users`, `pins`, `boards`, and `comments`; they call a local PL/pgSQL function and do not notify or call external systems (`supabase/migrations/20250802112036_silver_rice.sql:197-214`, `supabase/migrations/20251218000000_boards_comments.sql:90-108`).
- `[FACT]` Server-side external I/O is to Cloudinary from request handlers (`server/config/cloudinary.js:6-10`, `server/middleware/upload.js:6-30`, `server/routes/pins.js:54-65`); this is not a webhook or Supabase Edge Function.
- `[ASSUMPTION]` If notifications/realtime updates become a requirement, they would be new work; there is no existing implementation to migrate.

---

## 7. Supabase Usage Outside Migrations

### 7.1 Search Method and Overall Result

`[FACT]` Searched all non-`node_modules`/non-`dist` files (including `.env.example`, `server/.env` key names, docs, and all source) for: `supabase`, `createClient`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `/rest/v1`, `/auth/v1`, `/storage/v1`, `/realtime/v1`, `.rpc(`, `.from(`, `gotrue`, `postgrest`. Full per-line results are in `docs/analysis/inventory.csv`; each hit is listed below.

- `[FACT]` No literal `/rest/v1`, `/auth/v1`, `/storage/v1`, `/realtime/v1`, `gotrue`, or `postgrest` strings were found in repo source; no `.rpc(` calls were found.
- `[FACT]` The Supabase SDK is used only in the server package (`server/package.json:17`, `server/config/database.js:1`) and only through the service-role client (`server/config/database.js:6-13`).
- `[FACT]` The frontend has no Supabase SDK dependency or import (`package.json:15-43`; `src/` searches). It calls the Express API through Axios (`src/lib/api.ts:4-11`).

### 7.2 Non-Query Hits (Config, Docs, Imports, Env, False Positive)

| File:line | Hit / classification | Notes |
| --- | --- | --- |
| `server/package.json:17` | SDK dependency (`db`) | `@supabase/supabase-js` `^2.38.4` |
| `server/config/database.js:1` | `createClient` import (`db`) | imports from `@supabase/supabase-js` |
| `server/config/database.js:6` | Supabase URL env (`db/config`) | reads `NEXT_PUBLIC_SUPABASE_URL` |
| `server/config/database.js:7` | service-role key env (`db/config`) | reads `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY` |
| `server/config/database.js:9-10` | env validation (`db/config`) | throws if URL/service key missing |
| `server/config/database.js:13` | `createClient(...)` (`db`) | client uses service-role key |
| `server/config/database.js:15` | client export (`db`) | default export |
| `server/.env.example:1` | config doc (`db/config`) | Supabase section comment |
| `server/.env.example:2` | config doc (`db/config`) | URL placeholder |
| `server/.env.example:3` | config doc (`db/config`) | anon key placeholder; no code reads it |
| `server/.env.example:4` | config doc (`db/config`) | service-role key placeholder |
| `server/.env:2` | live config (`db/config`) | URL present, value redacted |
| `server/.env:3` | live config (`db/config`) | anon key present, value redacted; unused in code |
| `server/.env:4` | live config (`db/config`) | service-role key present, value redacted |
| `readme.md:5` | docs (`docs`) | describes Express + Supabase + Cloudinary |
| `readme.md:12-13` | docs (`docs`) | stack table |
| `readme.md:55` | docs (`docs`) | `server/config/` description |
| `readme.md:60` | docs (`docs`) | `supabase/migrations/` description |
| `readme.md:88` | docs (`docs`) | `server/.env` Supabase keys description |
| `readme.md:92` | docs (`docs`) | run migrations against Supabase |
| `readme.md:97` | docs (`docs`) | free-tier pause note |
| `supabase/migrations/20251218000000_boards_comments.sql:14-16` | SQL comment (`db/security`) | says API uses service role key that bypasses RLS |
| `server/middleware/auth.js:2` | client import (`db`) | imports shared supabase client |
| `server/routes/auth.js:4` | client import (`db`) | imports shared supabase client |
| `server/routes/boards.js:2` | client import (`db`) | imports shared supabase client |
| `server/routes/pins.js:2` | client import (`db`) | imports shared supabase client |
| `server/routes/users.js:2` | client import (`db`) | imports shared supabase client |
| `server/utils/pins.js:1` | client import (`db`) | imports shared supabase client |
| `src/pages/HomePage.tsx:252` | false positive | `Array.from({ length: 10 })`; not Supabase |

### 7.3 All `.from(...)` Query-Builder Hits (classify as `db`/PostgREST query)

`[FACT]` Each of the following 74 hits is `supabase.from('<table>')` (or a chained `.from` call) and therefore uses the Supabase JS data API; the table name is visible at each line in the source.

| File | Every `.from` line | Classification |
| --- | --- | --- |
| `server/middleware/auth.js` | `16` | db: `users` lookup in auth middleware |
| `server/routes/auth.js` | `32, 75, 85, 97, 143` | db: `users` availability/signup/login queries |
| `server/routes/boards.js` | `24, 54, 64, 105, 114, 150, 171, 217, 254, 280, 292` | db: `pin_saves`, `users`, `boards` queries |
| `server/routes/pins.js` | `77, 98, 137, 149, 166, 186, 201, 244, 280, 331, 353, 365, 386, 396, 404, 411, 417, 440, 451, 471, 480, 493, 511, 523, 527, 548, 558, 599, 609, 644, 654, 664` | db: `pins`, `user_follows`, `pin_likes`, `pin_saves`, `boards`, `comments` queries |
| `server/routes/users.js` | `30, 53, 63, 65, 69, 72, 78, 106, 141, 164, 253, 278, 315, 338, 350, 368, 380, 405, 415, 423, 433` | db: `users`, `pins`, `user_follows`, `boards`, `pin_saves` queries |
| `server/utils/pins.js` | `52, 65, 78, 92` | db: `comments`, `boards` helpers |

`[FACT]` The code also relies on PostgREST-specific embedded-resource syntax and query modifiers, e.g. `users!pins_user_id_fkey`, `pin_likes (...)`, `pin_saves (...)`, `users!comments_user_id_fkey`, `boards (...)` (`server/utils/pins.js:3-18`; `server/routes/boards.js:8-17,170-185`; `server/routes/pins.js:557-568,608-619`; `server/routes/users.js:140-160`). These are not plain SQL and must be rewritten for a direct PostgreSQL client.

### 7.4 Feature Classification Summary

| Supabase feature | Present? | Where |
| --- | --- | --- |
| Postgres database | Yes | `server/config/database.js:6-13`; all `.from` lines above; migrations |
| Supabase JS client | Yes | `server/package.json:17`, `server/config/database.js:1-15` |
| Supabase Auth / GoTrue | No | no imports/calls; custom JWT/bcrypt at `server/routes/auth.js:13-15,94-161`, `server/middleware/auth.js:12-58` |
| Supabase Storage | No | Cloudinary at `server/config/cloudinary.js:6-10`, `server/middleware/upload.js:6-30` |
| Supabase Realtime | No | no references in repo search |
| Edge Functions / RPC | No | no `supabase/functions`; no `.rpc(` |
| Cron / webhooks / pg_net | No | no references in migrations/server search |

---

## 8. Migration Mapping

**Effort scale:** `S` = hours to ~1 day; `M` = 1–3 days; `L` = >3 days (rough planning estimates, not commitments). **Risk** = migration/regression/security risk.

| Supabase feature / construct | Evidence | Self-hosted PostgreSQL replacement | As-is or rewrite? | Effort | Risk |
| --- | --- | --- | --- | --- | --- |
| 7 tables, columns, PK/FK/unique/check constraints | `supabase/migrations/20250802112036_silver_rice.sql:54-106`; `20251218000000_boards_comments.sql:20-45` | Plain PostgreSQL DDL; re-run migrations or consolidate into one baseline migration | **As-is**, except verify `gen_random_uuid()` availability and clean legacy nulls | S | Low |
| 14 explicit indexes + implicit unique indexes | `20250802112036_silver_rice.sql:186-194`; `20251218000000_boards_comments.sql:30-31,35,47-48` | Same `CREATE INDEX` statements; tune for PostgreSQL version | **As-is** | S | Low |
| `update_updated_at_column()` function + 4 `updated_at` triggers | `20250802112036_silver_rice.sql:197-214`; `20251218000000_boards_comments.sql:90-108` | Same PL/pgSQL function/triggers | **As-is** | S | Low |
| RLS enabled + 16 permissive policies | `20250802112036_silver_rice.sql:109-183`; `20251218000000_boards_comments.sql:51-85` | Do **not** copy `USING (true)` policies. Either (a) drop RLS and enforce in API with a restricted app DB role, or (b) write ownership-based RLS using session claims set by the backend. Also revoke direct `PUBLIC`/anon grants. | **Rewrite** (or drop RLS by decision) | M | High |
| Custom `users` + bcrypt + JWT auth | `server/routes/auth.js:13-15,94-161`; `server/middleware/auth.js:12-58`; `supabase/migrations/20250802112036_silver_rice.sql:54-65` | Keep bcrypt hashes and JWT scheme; point auth queries at local Postgres; no Supabase Auth migration needed. Consider rotating/keeping existing `JWT_SECRET`, `httpOnly` cookie, rate limiting. | **As-is** (data + logic), with security improvements | S–M | Medium |
| Supabase JS client and 74 `.from()` queries | `server/config/database.js:1-15`; `.from` lines in section 7.3 | Replace `@supabase/supabase-js` with `pg` (or Prisma/Drizzle/Kysely); port each route to SQL/query builder | **Rewrite** | L | Medium |
| PostgREST embedded selects and modifiers (`!fk`, nested relations, `.or`, `.neq`, `.in`, `.range`, `.maybeSingle`, `.not(..., 'in', ...)`) | e.g. `server/utils/pins.js:3-18`; `server/routes/boards.js:8-17,170-185`; `server/routes/pins.js:82-90,163-170,557-568`; `server/routes/users.js:140-160` | Explicit SQL joins/subqueries or ORM relations; count queries with `COUNT(*)`; pagination with `LIMIT/OFFSET`; JSON aggregation if needed | **Rewrite** | M–L | Medium |
| PostgREST error-code handling (`42P01`, `42703`, `PGRST204`, `PGRST205`, schema-cache messages) | `server/utils/pins.js:38-47`; used throughout routes | Replace with direct Postgres error handling/migrations; remove compatibility fallbacks once schema is applied | **Rewrite/simplify** | S | Low |
| Supabase service-role key and `NEXT_PUBLIC_SUPABASE_*` env vars | `server/config/database.js:6-13`; `server/.env.example:1-4`; `server/.env:2-4` | `DATABASE_URL` or discrete `PGHOST`/`PGPORT`/`PGDATABASE`/`PGUSER`/`PGPASSWORD`/`PGSSLMODE`; dedicated least-privilege DB role; secrets manager/env | **Rewrite** | S | Low–Medium |
| Cloudinary uploads and stored URLs | `server/config/cloudinary.js:6-10`; `server/middleware/upload.js:6-30`; `server/routes/pins.js:251,371`; `server/routes/users.js:316` | Keep Cloudinary (external dependency remains) or replace with self-hosted S3-compatible storage (MinIO) plus URL rewrite/upload/delete migration. No Supabase Storage to move. | **As-is if keeping Cloudinary; rewrite if replacing storage** | S (keep) / L (replace) | Low (keep) / Medium (replace) |
| Realtime publications/subscriptions | None in repo | None needed for parity; add later only if product requires live updates (e.g. LISTEN/NOTIFY/WebSocket) | **No work** | — | — |
| Edge Functions / RPC | None in repo | None needed for parity | **No work** | — | — |
| Cron / webhooks / pg_net | None in repo | None needed for parity | **No work** | — | — |
| Existing data in Supabase Postgres | Migrations are schema only; no seed/export scripts | Use `pg_dump`/restore or CSV copy into Docker Postgres; validate constraints and orphan/null data before cutover | **Data migration task** | M | Medium |

### 8.1 As-Is vs Rewrite Summary

- **Can migrate essentially as-is:** all table DDL, FK/unique/check constraints, indexes, `updated_at` function/triggers, custom bcrypt/JWT auth logic, and Cloudinary integration (if Cloudinary is retained). `[FACT]` These constructs are standard PostgreSQL/Node code (`supabase/migrations/20250802112036_silver_rice.sql:53-214`, `server/routes/auth.js:13-161`).
- **Must be rewritten:** all Supabase JS data access (74 `.from()` calls plus PostgREST embeds/filters), environment/client initialization, and error-code compatibility checks. `[FACT]` The server imports the Supabase SDK (`server/config/database.js:1-15`) and every route directly uses its query builder (section 7.3).
- **Should be rewritten or explicitly dropped:** the 16 permissive RLS policies. They do not express ownership and cannot be reused unchanged on a plain PostgreSQL deployment with a least-privilege app role. `[FACT]` No policy uses `auth.uid()` or any ownership predicate (`supabase/migrations/20250802112036_silver_rice.sql:116-183`, `20251218000000_boards_comments.sql:60-85`).
- **Not present, so no migration work:** Supabase Auth providers, Supabase Storage buckets/policies, Realtime, Edge Functions, cron, webhooks, RPCs.

---

## 9. Risks and Gaps

### 9.1 Supabase-Only Constructs That Will Break on Plain PostgreSQL

- `[FACT]` `@supabase/supabase-js` client creation and all `.from()` calls depend on the Supabase/PostgREST data API, not a direct Postgres connection (`server/config/database.js:1-13`; 74 `.from` hits in section 7.3). A plain Postgres container will not expose PostgREST automatically.
- `[FACT]` PostgREST embedded selects, FK-hint relation names (`users!pins_user_id_fkey`, `comments_user_id_fkey`, `pin_saves_pin_id_fkey`), nested `pin_likes`/`pin_saves`/`boards` selects, and modifiers like `.or`, `.neq`, `.in`, `.range`, `.maybeSingle`, `.not('id','in',...)` are used throughout (`server/utils/pins.js:3-18`; `server/routes/boards.js:8-17,170-185`; `server/routes/pins.js:82-90,163-170,557-568`; `server/routes/users.js:140-160`).
- `[FACT]` Error-code handling checks Supabase/PostgREST codes `PGRST204`/`PGRST205` (plus Postgres `42P01`/`42703`) (`server/utils/pins.js:38-47`); those branches become dead or need replacement with pg error handling.
- `[FACT]` `service_role` bypass behavior is a Supabase convention; a plain Postgres role with superuser/owner rights would have similar bypass but should not be used by the app. The current migration comment explicitly relies on service-role bypass (`supabase/migrations/20251218000000_boards_comments.sql:14-16`).
- `[FACT]` RLS policies are permissive and not tied to roles or ownership; porting them unchanged would leave the same security exposure. They also do not perform ownership checks that the app assumes (`supabase/migrations/20250802112036_silver_rice.sql:116-183`; `20251218000000_boards_comments.sql:60-85`).
- `[ASSUMPTION]` `gen_random_uuid()` may require `pgcrypto` on older PostgreSQL images; the migrations do not declare any extension (`supabase/migrations/20250802112036_silver_rice.sql:55` et al.; no `CREATE EXTENSION`). Verify the Docker Postgres version first.
- `[FACT]` Environment variable names are Supabase-specific (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY`) and use a browser-style `NEXT_PUBLIC_` prefix in the server (`server/config/database.js:6-7`, `server/.env.example:1-4`).

### 9.2 Security / Data-Model Risks

- **Credential exposure through RLS:** `users` SELECT is `USING (true)` and exposes `password_hash`/`email` to any direct role with SELECT (`supabase/migrations/20250802112036_silver_rice.sql:60,116-119`). If the old Supabase anon key has ever been shared, direct reads could leak hashes; verify and rotate/disable exposure as part of cutover.
- **No database ownership enforcement:** direct table access can modify/delete any row under the policies (`supabase/migrations/20250802112036_silver_rice.sql:121-183`; `20251218000000_boards_comments.sql:60-85`). Route-level checks are the only real guard for service-role traffic.
- **Nullable ownership/FK columns:** `pins.user_id`, `pin_likes.pin_id/user_id`, `pin_saves.pin_id/user_id`, and `user_follows.follower_id/following_id` are nullable (`supabase/migrations/20250802112036_silver_rice.sql:75,83-84,92-93,101-102`). Application validation generally supplies values, but existing data may contain orphans/nulls. Clean/validate before adding `NOT NULL` in the new database.
- **One save per user per Pin:** `UNIQUE(pin_id,user_id)` limits a Pin to one board per user (`supabase/migrations/20250802112036_silver_rice.sql:95`; move semantics at `server/routes/pins.js:477-505`). If Pinterest-style multi-board saving is desired, this is a schema/product change, not a pure migration.
- **No length/category CHECK constraints:** title/description/comment/bio length limits and the category allow-list are enforced only in Express (`server/routes/pins.js:229-241,295-323`; `server/routes/auth.js:59-72`; `server/routes/users.js:265-271`; categories at `server/routes/pins.js:17-28`). Invalid legacy data could violate future constraints.
- **Case sensitivity:** `users.email` and `users.username` are plain unique `text` (`supabase/migrations/20250802112036_silver_rice.sql:56-57`), while the app lowercases email on signup/login (`server/routes/auth.js:47,135`) and only boards use a `lower(name)` unique index (`20251218000000_boards_comments.sql:31`). Mixed-case legacy emails/usernames may need normalization and duplicate checks before cutover.
- **No audit/soft-delete:** table deletes are physical (`server/routes/pins.js:365`; `server/routes/boards.js:292`; `server/routes/comments...`), and cascades can remove related rows. Confirm whether retention/audit is required.
- **Frontend token handling:** cookie is JS-readable (`src/context/AuthContext.tsx:113,124`) and `JWT_SECRET`/DB creds are in env files; migration plan should address `httpOnly`/`secure` cookies, secret management, CORS allow-list (`server/server.js:14-24`), and token revocation.
- **Cloudinary coupling:** deletion parses URL structure (`server/routes/pins.js:54-65`); a self-hosted object store would require rewriting upload/deletion and possibly rewriting existing URLs. Avatar replacement leaks old assets (`server/routes/users.js:300-331`).

### 9.3 Things That Cannot Be Determined From the Repo (Dashboard/Environment Unknowns)

- `[FACT]` The repo has no Supabase project config, secrets, or live connection details: no `supabase/config.toml`, no `.env` committed (`.gitignore:25`), and `.env.example` files contain placeholders only (`server/.env.example:1-19`). Values in local `server/.env` are outside source control and were not treated as evidence.
- Unknown dashboard-only or deployment settings:
  - PostgreSQL major version, region, installed extensions, default privileges/grants, actual RLS state, database size, and existing data quality.
  - Supabase project API settings/keys, whether anon key is used elsewhere, network restrictions/IP allow-list, connection pooling (Supavisor), backups/PITR, and logs.
  - Supabase Auth settings (providers, email templates, SMTP, MFA, redirect URLs) — not used by code, but could exist in the dashboard.
  - Supabase Storage buckets/policies — not used by code, but could exist.
  - Edge Functions, cron jobs, webhooks, Realtime publications — none in repo, but dashboard could contain uncommitted configuration.
  - Cloudinary account plan, asset count, transformation usage, and whether existing URLs are expected to remain permanent.
  - Production `VITE_API_URL`, CORS `CLIENT_URL`, `JWT_SECRET`, and Cloudinary credentials; target Docker host/reverse proxy/TLS; Node version; CI/CD and secrets management.

---

## 10. Questions for Me

1. **Blocking:** What exact PostgreSQL Docker image/version should we target, and are extensions allowed (e.g. `pgcrypto`, `pg_trgm`, `pgcron`)? This determines whether `gen_random_uuid()` and future search/ops work without changes.
2. **Blocking:** Should we keep RLS in the self-hosted database with ownership-based policies, or drop RLS and rely solely on Express authorization using a least-privilege DB role? The current policies are all permissive and have no `auth.uid()`.
3. **Blocking:** Is Cloudinary staying as the image host, or must we move uploads to a self-hosted object store (MinIO/S3/local disk)? If moving, who owns URL migration and old asset cleanup?
4. **Blocking:** Do we need to migrate existing production data (users, pins, boards, saves, comments, follows, Cloudinary URLs), and approximately how many rows/bytes? Is there any downtime allowed for cutover?
5. **Blocking:** Keep the existing Express JS backend and `/api/...` routes as-is, or rewrite the backend as part of this migration? (The frontend currently depends on the Express API at `src/lib/api.ts:4-11`.)
6. **Blocking:** Which database access library/ORM should replace `@supabase/supabase-js` — `pg` directly, Prisma, Drizzle, Kysely, or another?
7. **Blocking:** What are the target PostgreSQL connection details, TLS/SSL requirements, and whether a connection pooler is available?
8. **Blocking:** What database roles and least-privilege model do you want (app role vs read-only/reporting roles), and should we revoke all direct `PUBLIC`/anon access?
9. **Blocking:** Should auth remain custom bcrypt + JWT, or do you want Supabase-Auth-like capabilities added (OAuth providers, magic links, MFA, password reset, email verification)? Current repo has none of those.
10. **Blocking:** How should JWT tokens be stored after migration — keep the current `js-cookie` token (JS-readable) or move to `httpOnly`/`Secure` cookies (which changes frontend/API auth handling)?
11. **Blocking:** What is the production CORS origin list and domain/TLS setup? Current config reflects any origin if `CLIENT_URL` is unset (`server/server.js:14-24`).
12. **Blocking:** How are secrets (`DATABASE_URL`, `JWT_SECRET`, Cloudinary keys) supplied in the new environment — Docker env, Docker secrets, vault, or systemd? Should existing `JWT_SECRET` be preserved so active sessions survive cutover?
13. **Blocking:** What is the cutover/rollback plan and acceptable downtime window? Should we build a reverse-compatible phase where both backends can run?
14. **Nice to know:** Do you want to preserve the current one-save-per-user-per-Pin rule, or change it to allow saving the same Pin to multiple boards? Changing it requires a schema/product redesign.
15. **Nice to know:** Do you want to add full-text search indexes (`tsvector`/`pg_trgm`) instead of the current `ILIKE` searches (`server/routes/pins.js:82-84`; `server/routes/users.js:32-34`)?
16. **Nice to know:** Are realtime notifications/live updates needed in the future? None exist today; adding them changes the architecture.
17. **Nice to know:** What backup, retention, monitoring/logging, and compliance requirements apply to the self-hosted database?
18. **Nice to know:** Where will the Docker Postgres and Express server run (local Docker Compose, VPS, Kubernetes), and who manages upgrades/backups?
19. **Nice to know:** Are there dashboard-only Supabase settings (Auth providers, Storage buckets, Edge Functions, cron, webhooks, network restrictions) used outside this repo that must be preserved or intentionally retired?
20. **Nice to know:** Do you want existing data constraints tightened during migration (e.g., `NOT NULL` on `pins.user_id` and join FKs, length/category CHECK constraints) after cleaning legacy rows?

---

### Analysis Notes

- This report is based solely on repository contents. No database queries, migrations, installs, builds, or code changes were run during this analysis.
- `docs/analysis/inventory.csv` is the per-row feature inventory; use it to trace every `.from()` hit and schema/policy item to its file and line.
