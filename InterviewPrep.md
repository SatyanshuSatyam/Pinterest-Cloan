# Pixlery — Interview Preparation Guide

> Full-stack Pinterest-style image sharing app built with **React + Vite + TypeScript + Tailwind** on the frontend, **Node.js + Express + PostgreSQL (`pg`)** on the backend, **Cloudinary** for image hosting, and deployed on **Vercel + Render + Neon**.

---

## 1. How to Use This Guide

Use it in three layers:

1. **30-second pitch** — for “Tell me about your project.”
2. **2–3 minute walkthrough** — architecture, features, database, deployment, challenges.
3. **Deep-dive Q&A** — frontend, backend, database, auth/security, deployment, testing, behavioural questions, and tricky follow-ups.

If asked something not covered here, answer with the structure:

> **What I built → Why I chose it → How it works → Trade-off / what I would improve.**

---

## 2. Project at a Glance

| Item | Details |
| --- | --- |
| Project name | **Pixlery** |
| Type | Full-stack Pinterest-style image sharing / discovery app |
| Live site | https://pixlery.vercel.app |
| API | https://pixlery-api.onrender.com |
| Health endpoint | `GET /api/health` |
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, React Router, Axios, js-cookie |
| UI libraries | react-hot-toast, lucide-react, react-masonry-css, react-infinite-scroll-component |
| Backend | Node.js, Express 4, pg, bcryptjs, jsonwebtoken, multer, multer-storage-cloudinary |
| Database | PostgreSQL 17 (Docker locally, Neon in production) |
| Images | Cloudinary CDN + transformations |
| Hosting | Vercel (frontend), Render (API), Neon (database) |
| Repo | https://github.com/SatyanshuSatyam/Pinterest-Cloan |
| Main deployed branch | `MigrationToJustPostgress` |
| Repo structure | `src/` frontend, `server/` API, `migrations/` SQL, `scripts/` migration/backup tools, `docs/` progress and plans |

### One-line explanation

> Pixlery is a full-stack Pinterest clone where users can upload images called Pins, discover them through a masonry infinite-scroll feed, like and save them to boards, comment, follow creators, search for Pins and people, and manage their profile.

### 30-second elevator pitch

> I built Pixlery, a full-stack Pinterest-style image sharing platform. Users can upload images through Cloudinary, browse a masonry feed with infinite scroll, search and filter Pins, like and save them to boards, comment, follow other creators, and edit their profile. The frontend is React + TypeScript + Tailwind on Vercel, the backend is Express REST API on Render, and the database is PostgreSQL 17 on Neon. A key part of the project was migrating the backend from Supabase to direct PostgreSQL using `pg`, keeping all API routes and response shapes identical, and adding production deployment, role-based database security, migrations, backups, and end-to-end verification.

### 2-minute explanation

> Pixlery is a full-stack Pinterest clone with a React + Vite + TypeScript frontend and an Express + PostgreSQL backend.
>
> On the frontend, users authenticate with JWT, browse a responsive masonry feed with infinite scroll, filter by categories, search Pins and people, and open Pin detail pages with related Pins, comments, likes, and saves. They can create Pins through drag-and-drop upload, save or move Pins to boards, follow creators, edit their profile and avatar, and share or download images.
>
> On the backend, Express exposes a REST API under `/api` with routes for auth, Pins, users, and boards. PostgreSQL stores users, Pins, likes, saves, boards, comments, and follows. Images are uploaded to Cloudinary through Multer, so the database stores only image URLs, not binary files.
>
> A major part of the work was the database migration. The original app used Supabase, but the app already had its own JWT authentication; Supabase was mainly providing Postgres plus PostgREST. I migrated it to direct PostgreSQL using the `pg` driver while keeping every route and response shape identical. I created a clean baseline migration, built a checksummed migration runner, used separate `app_owner` and `app_user` PostgreSQL roles, migrated the existing data, and verified parity with 43 response fixtures and 45 smoke assertions.
>
> For production, I deployed the frontend on Vercel, the API on Render, and PostgreSQL 17 on Neon, with Cloudinary still handling uploads. I verified signup, login, feed, CORS, image upload, Pin creation, and Pin deletion end to end. I also documented known trade-offs, such as Render’s free-tier cold start, the need for stronger auth token storage in production, and the need for a separate Neon backup routine.

---

## 3. Purpose of the Project

### Why was Pixlery built?

1. **To build a complete Pinterest-style product**, not just a CRUD demo — image discovery, visual masonry layout, boards, social following, comments, search, and profiles.
2. **To practise full-stack architecture** — React SPA ↔ REST API ↔ relational database ↔ cloud image storage.
3. **To demonstrate real production concerns** — authentication, authorization, file uploads, SQL injection prevention, database roles, migrations, backups, CORS, deployment, and health checks.
4. **To demonstrate a real legacy migration** — moving off Supabase to direct PostgreSQL without breaking API contracts or losing data.
5. **To practise debugging and verification** — schema parity, response-shape parity, deployment debugging, and end-to-end API testing.

### What problem does it solve for users?

- People need a visual way to **discover ideas**, **organise inspiration**, and **share content** with others.
- Pixlery provides a single place to upload images, categorise them, search, save to boards, follow creators, and discuss Pins through comments.
- Boards give users personal organisation; follows and the Following feed give a social discovery experience.

### Target users

- General users looking for inspiration in categories such as art, food, travel, fashion, home, nature, photography, design, and technology.
- Creators who want to share visual content and build a following.
- Users who want to save and organise ideas into boards.

---

## 4. Features Implemented

### Core features

| Feature | What it does | How it is implemented |
| --- | --- | --- |
| Signup / Login | Create account, log in, persist session | `POST /api/auth/signup`, `/login`; bcrypt password hashing; JWT returned; token stored in cookie via `js-cookie`; Axios interceptor attaches `Authorization: Bearer <token>` |
| Session restore | Keeps user logged in on refresh | `AuthContext` reads token cookie and calls `GET /api/auth/me`; 401 clears the session |
| Masonry feed | Pinterest-style visual grid | `react-masonry-css` + `MasonryGrid`; responsive breakpoints |
| Infinite scroll | Loads more Pins while scrolling | `react-infinite-scroll-component`; page/limit pagination (`page`, `limit` default 20 max 50); `hasMore` |
| Categories | Filter feed by category | Category pills on home; `GET /api/pins?category=art`; whitelisted categories in API |
| Search Pins | Search by title/description | `GET /api/pins?search=...`; parameterised `ILIKE`; LIKE wildcards escaped |
| Search people + Pins | Dedicated search page | `GET /api/users/search` + `GET /api/pins?search=...`; keeps search box in sync with URL |
| Following feed | Pins from creators you follow | `GET /api/pins?feed=following`; API resolves followed IDs and filters with `user_id = ANY($n::uuid[])` |
| Like / unlike | One like per user per Pin | `POST /api/pins/:id/like`; transaction; delete-returning then `INSERT ... ON CONFLICT DO NOTHING`; unique `(pin_id, user_id)` |
| Quick save | Save a Pin without choosing a board | `POST /api/pins/:id/save` with no `boardId`; toggles save; default board “Quick saves” created lazily |
| Save to board | Pinterest-style board picker | `POST /api/pins/:id/save` with `boardId`; validates board ownership; moves save if already saved |
| Boards CRUD | Create/edit/delete/browse public/private boards | `/api/boards` endpoints; `is_private`; owner checks; max 100 boards; unique board name per user via `(user_id, lower(name))` |
| Comments | Add/list/delete comments on a Pin | `/api/pins/:id/comments`; ownership check for delete; comment count on Pin detail |
| Follow / unfollow | Social graph and follower/following lists | `POST /api/users/:id/follow`; self-follow blocked; DB check constraint; lists via `/followers`, `/following` modals |
| Create Pin | Drag-and-drop image upload | `POST /api/pins` multipart; client validates image type + 5 MB, shows preview; Multer + Cloudinary Storage; optional save to board after creation |
| Edit / delete Pin | Owner-only Pin management | `PATCH /api/pins/:id`, `DELETE /api/pins/:id`; delete also destroys Cloudinary asset |
| Pin detail | Full Pin view + related Pins | `GET /api/pins/:id`, `GET /api/pins/:id/related`; same-category results with fallback to recent Pins |
| Profile | User profile, Pins, boards, saved Pins, followers | `/api/users/:id`, `/pins`, `/boards/user/:userId`, `/saved`, follower/following lists |
| Profile editing | Edit name, username, bio, avatar | `PATCH /api/users/:id`; `POST /api/users/:id/avatar` uploads to Cloudinary |
| Share / download | Native share/copy link; image download | Frontend actions; download uses Pin image URL |
| Responsive UI | Mobile bottom nav, sticky top bar, skeleton loaders, empty/error states, accessibility labels | Tailwind responsive classes, React state, ARIA labels |
| Avatar fallback | Broken/missing avatar handled gracefully | `Avatar` component falls back to initials; avoids broken image icons |
| 404 page | Unknown routes show friendly not-found page | React Router catch-all `*` route |

### Feature quality details

- Optimistic like/save/follow counts use functional state updates and reconcile with server-returned counts.
- PinCard no longer nests a link inside another link, fixing invalid HTML and broken profile navigation.
- Search state is stored in URL query params so sharing/back navigation keeps filters.
- `AuthContext` global state avoids prop drilling.
- API errors are converted to user-friendly messages through `getErrorMessage`.

---

## 5. Tech Stack and Why These Choices

| Layer | Choice | Why chosen | Alternatives / trade-off |
| --- | --- | --- | --- |
| Frontend framework | React 18 | Component model, hooks, huge ecosystem, suitable for interactive SPA feed and modals | Next.js adds SSR/SEO but more complexity; Angular heavier; Vue viable but team familiarity matters |
| Build tool | Vite | Very fast dev server/HMR and simple production build; first-class React support | Create React App is slower/deprecated; Webpack config heavier |
| Language | TypeScript | Type safety for API models, props, state, catch errors at compile time | Plain JS faster to write initially but more runtime bugs |
| Styling | Tailwind CSS | Fast responsive UI implementation, consistent spacing/colors, no large CSS files | CSS Modules/Styled Components offer co-location/scoping; Tailwind markup can get long |
| Routing | React Router | Standard SPA routing, protected routes, URL params, search params | Next.js file router if SSR needed |
| HTTP client | Axios | Interceptors for JWT and 401 handling, good error object shape | `fetch` is native but needs more boilerplate for interceptors |
| Backend | Node.js + Express | Same language as frontend, simple REST API, lightweight middleware ecosystem | NestJS better structure/DI for large teams but more boilerplate; Fastify faster but smaller ecosystem |
| Database | PostgreSQL 17 | Relational data with joins, foreign keys, transactions, constraints, indexes; existing data was already Postgres | MongoDB lacks strong relational integrity for social graph/boards; MySQL viable but weaker JSON/features; Postgres chosen |
| DB driver | `pg` | Thin, explicit SQL, direct control over queries and pool; avoids heavy ORM hidden behavior | Prisma/Drizzle improve type safety, but raw SQL made PostgREST response parity easier to reason about |
| Auth | JWT + bcryptjs | Stateless auth fits separate Vercel/Render hosting; bcrypt for password hashing; bcryptjs avoids native build issues | Sessions with Redis are easier to revoke; HttpOnly secure cookies + refresh tokens are stronger production setup |
| Image uploads | Multer + Cloudinary | Cloudinary handles storage, CDN, resizing/quality optimisation; app stores only URLs | S3 + CloudFront needs separate image transformation pipeline; local disk is not durable on free hosts |
| Local DB | Docker + Docker Compose Postgres 17 | Reproducible local environment, matches production major version, isolated roles, easy reset for tests | Installing Postgres directly pollutes host and is harder to share |
| Production DB | Neon PostgreSQL 17 | Managed Postgres, free tier, Singapore region near Render, serverless scaling, good latency | Render Postgres/other managed providers valid; Neon chosen for modern PG17 and pooling |
| Hosting | Vercel + Render + Neon | Free tier, Git-friendly deploy, managed TLS/CDN, minimal ops for a portfolio project | Single VPS/ECS gives full control but higher cost/ops; serverless functions require different Express setup |
| Testing | Node test runner + fetch | No extra test framework dependency; real server against scratch DB | Jest/Vitest/Supertest more features but heavier; integration tests give realistic confidence |

### Why not stay on Supabase?

- The app already had custom JWT auth and did not use Supabase Auth, Storage, Realtime, or Edge Functions. Supabase was mostly providing Postgres + PostgREST.
- Moving to direct PostgreSQL removed vendor lock-in and gave full control over schema, roles, migrations, connection pooling, and hosting.
- Trade-off: we had to rewrite the data layer, recreate PostgREST-style JSON response shapes, and manage database backups/ops ourselves.

### Why not use an ORM?

- The goal was preserving exact API shapes and porting queries directly from PostgREST behavior.
- Explicit SQL with parameterised queries is transparent and easy to performance-tune.
- Trade-off: more manual mapping; for a larger team, Drizzle or Prisma would improve schema typing and migration workflows.

### Why keep Cloudinary instead of S3?

- Cloudinary includes CDN delivery and on-the-fly image transformations (we use limit to 800×800 and auto quality).
- The original app already stored Cloudinary URLs in the database, so keeping it preserved existing images.
- Trade-off: vendor dependency and usage limits. S3 + CloudFront + Sharp/Lambda is an alternative for self-managed pipelines.

---

## 6. Architecture

### High-level architecture

```text
┌──────────────────────────┐
│        User Browser      │
│  React + Vite SPA (TS)   │
└────────────┬─────────────┘
             │ HTTPS
             ▼
┌──────────────────────────┐
│  Vercel (static hosting) │
│  https://pixlery.vercel  │
│  SPA rewrite -> index    │
└────────────┬─────────────┘
             │ Axios JSON / multipart + Bearer JWT
             │ CORS origin: https://pixlery.vercel.app
             ▼
┌──────────────────────────┐
│ Render (Express API)     │
│  https://pixlery-api...  │
│  /api/auth /api/pins    │
│  /api/users /api/boards │
└───────┬─────────┬────────┘
        │ pg pool │ Cloudinary SDK
        │ TLS     │ HTTPS
        ▼         ▼
┌──────────────┐  ┌──────────────────┐
│ Neon Postgres│  │ Cloudinary CDN   │
│ 17 (prod)    │  │ image storage    │
└──────────────┘  └──────────────────┘
```

### Local development architecture

```text
Vite dev server (5173) ──► Express API (5001) ──► Docker Postgres 17 (127.0.0.1:5432)
                                     └─────────► Cloudinary
```

### Key request flows

**1. Login flow**

```text
Login form
  -> POST /api/auth/login { email, password }
  -> Express finds user by email
  -> bcrypt.compare(password, password_hash)
  -> jwt.sign({ userId }, JWT_SECRET, { expiresIn: '7d' })
  -> response { token, user }
  -> frontend stores token in cookie via js-cookie
  -> AuthContext sets user
  -> Axios interceptor adds Authorization: Bearer <token> to future requests
```

**2. Authenticated API request**

```text
Request with Authorization: Bearer <token>
  -> authenticateToken middleware reads token
  -> jwt.verify(token, JWT_SECRET)
  -> SELECT safe user columns FROM users WHERE id = decoded.userId
  -> attach req.user
  -> route handler runs, uses req.user.id for ownership checks
```

**3. Feed request**

```text
HomePage (page, limit, search, category, feed)
  -> GET /api/pins?...
  -> parsePagination (page >= 1, limit 1..50)
  -> build parameterised WHERE clauses
  -> single SQL query with:
       p.*,
       users JSON object,
       pin_likes JSON array,
       pin_saves JSON array
       LEFT JOIN users, correlated subqueries
  -> transformPins adds likes_count, saves_count, liked, saved
  -> response { pins, page, hasMore }
```

**4. Image upload / create Pin**

```text
CreatePinPage selects/drops image
  -> client validates file type + <=5MB, preview via URL.createObjectURL
  -> POST /api/pins (multipart FormData)
  -> authenticateToken
  -> Multer + CloudinaryStorage uploads image to Cloudinary folder pinterest-clone
  -> req.file.path is the Cloudinary URL
  -> INSERT INTO pins ... RETURNING with joined user/JSON shape
  -> response 201 { message, pin }
  -> optional save to selected board via POST /api/pins/:id/save
```

**5. Delete Pin**

```text
DELETE /api/pins/:id
  -> owner check (pin.user_id === req.user.id)
  -> DELETE FROM pins (cascade deletes likes/saves/comments)
  -> parse Cloudinary public ID from image_url
  -> cloudinary.uploader.destroy(publicId)
  -> response { message: 'Pin deleted successfully' }
```

---

## 7. Database Design

### Tables (7)

| Table | Purpose | Important columns / constraints |
| --- | --- | --- |
| `users` | Accounts | `id uuid PK default gen_random_uuid()`, `email UNIQUE NOT NULL`, `username UNIQUE NOT NULL`, `password_hash NOT NULL`, `first_name`, `last_name`, `avatar_url`, `bio`, timestamps |
| `pins` | Uploaded images | `id uuid PK`, `title NOT NULL`, `description`, `image_url NOT NULL`, `link`, `category default 'general'`, `user_id FK users ON DELETE CASCADE`, timestamps |
| `pin_likes` | User likes on Pins | `id`, `pin_id FK pins CASCADE`, `user_id FK users CASCADE`, `UNIQUE(pin_id, user_id)`, timestamps |
| `pin_saves` | Saves (and board link) | `id`, `pin_id FK pins CASCADE`, `user_id FK users CASCADE`, `board_id FK boards ON DELETE SET NULL`, `UNIQUE(pin_id, user_id)`, timestamps |
| `boards` | User boards | `id`, `user_id FK users CASCADE`, `name`, `description`, `is_private boolean default false`, timestamps, unique index on `(user_id, lower(name))` |
| `comments` | Pin comments | `id`, `pin_id FK pins CASCADE`, `user_id FK users CASCADE`, `text NOT NULL`, timestamps |
| `user_follows` | Social graph | `id`, `follower_id FK users CASCADE`, `following_id FK users CASCADE`, `UNIQUE(follower_id, following_id)`, `CHECK (follower_id != following_id)`, timestamps |
| `schema_migrations` | Migration bookkeeping | `version`, `checksum`, `applied_at`; owned by `app_owner`, not readable by `app_user` |

### Relationships

- One `user` has many `pins`, `boards`, `pin_likes`, `pin_saves`, `comments`.
- One `pin` has many `pin_likes`, `pin_saves`, `comments`.
- One `board` has many `pin_saves`; deleting a board sets `pin_saves.board_id` to `NULL` so the saved Pin remains in the user's saved collection.
- Users follow users via `user_follows` (self-join through `users`); self-follow is blocked by a `CHECK` constraint.
- Deleting a user cascades their Pins, comments, likes, saves, boards, and follow rows.
- Deleting a Pin cascades its likes, saves, comments.

### Why a separate `pin_saves` table with `board_id`?

- One user should save a Pin only once (`UNIQUE(pin_id, user_id)`), but Pinterest lets that saved Pin live inside a board.
- Saving to a board updates `board_id` on the existing save row instead of duplicating the save.
- Deleting a board uses `ON DELETE SET NULL` so the user does not lose the saved Pin entirely.

### Indexes

- Foreign key lookup indexes on `pins(user_id)`, `pins(category)`, `pins(created_at DESC)`.
- Likes/saves lookup indexes on `pin_id`, `user_id`, and `pin_saves(board_id)`.
- Follows indexes on `follower_id` and `following_id`.
- Boards index on `user_id` plus unique index on `(user_id, lower(name))` to make board names case-insensitively unique per user.
- Comments indexes on `pin_id`, `created_at`.

### Triggers

- `update_updated_at_column()` PL/pgSQL trigger function sets `NEW.updated_at = now()`.
- Attached as `BEFORE UPDATE` triggers on `users`, `pins`, `boards`, `comments`.

### PostgreSQL roles and least privilege

| Role | Used by | Permissions |
| --- | --- | --- |
| `app_owner` | Migrations only | Owns database/schema/tables, can run DDL |
| `app_user` | Express API runtime | `USAGE` on `public` + `SELECT/INSERT/UPDATE/DELETE` only; no DDL, no `CREATE` on public, no access to `schema_migrations` |
| `postgres` / superuser | Local break-glass only | Never used by the app |

Why: if a SQL injection or app compromise happens, the runtime user cannot drop tables or change schema. Migrations run under a separate owner role.

### Why RLS was not enabled in the baseline

- The original Supabase project had 16 RLS policies, but every one was effectively `USING (true)` / `WITH CHECK (true)` — no real row-level protection, just a false sense of security.
- Authorization lives in the Express API (JWT + ownership checks).
- In the new architecture, protection comes from `app_user` having DML only on required tables, plus parameterised queries and route-level ownership checks.
- If multiple tenant apps shared the database, PostgreSQL RLS with real policies would be valuable; here there is one backend role.

### Migrations

- Plain numbered SQL files in `migrations/`, e.g. `0001_baseline.sql`.
- `scripts/migrate.sh` applies files in filename order inside a transaction with a `schema_migrations` row containing version + SHA checksum.
- If an already-applied migration file is edited, checksum mismatch makes the runner refuse to continue.
- Why not edit applied migrations: production DB already ran them; editing creates drift. Always add a new numbered migration.
- Baseline intentionally has no `BEGIN/COMMIT`; the runner wraps it transactionally.

### Data migration validation done

- Original Supabase snapshot: 102 users, 422 Pins, 184 likes, 109 saves, 774 follows, 0 boards, 0 comments.
- Verified schema parity: columns, order, types, nullability, defaults, PK/FK/unique/check constraints, indexes, triggers, functions.
- Verified data fingerprints and zero orphan foreign keys.
- Restore drill into scratch database, then dropped scratch DB.
- API parity: 43/43 fixtures deep-equal; 45 smoke assertions; integration tests 10 passed, 1 skipped on Windows.
- Production Neon restored with same counts and verified through live API.

---

## 8. API Overview

Base URL in production: `https://pixlery-api.onrender.com/api`

### Auth

| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/auth/check-username?username=` | Public | Check username availability/format |
| POST | `/auth/signup` | Public | Create account and return token |
| POST | `/auth/login` | Public | Validate credentials and return token |
| GET | `/auth/me` | Bearer | Return current safe user |

### Pins

| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/pins` | Optional | Feed/search/category/following with `page`, `limit`, `search`, `category`, `feed=following`, `exclude` |
| GET | `/pins/:id/related` | Optional | Same-category related Pins, fallback to recent |
| GET | `/pins/:id` | Optional | Pin detail with counts + viewer like/save/follow state |
| POST | `/pins` | Bearer | Create Pin (multipart image) |
| PATCH | `/pins/:id` | Bearer + owner | Edit title/description/link/category |
| DELETE | `/pins/:id` | Bearer + owner | Delete Pin and Cloudinary image |
| POST | `/pins/:id/like` | Bearer | Toggle like |
| POST | `/pins/:id/save` | Bearer | Toggle quick save or save/move to `boardId` |
| GET | `/pins/:id/comments` | Public | List comments |
| POST | `/pins/:id/comments` | Bearer | Add comment |
| DELETE | `/pins/:pinId/comments/:commentId` | Bearer + comment owner | Delete comment |

### Users

| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/users/search?search=` | Public | Search people |
| GET | `/users/:id` | Optional | Profile with counts and follow state |
| GET | `/users/:id/pins` | Optional | Pins by user |
| GET | `/users/:id/saved` | Bearer + self | Saved Pins with board info |
| PATCH | `/users/:id` | Bearer + self | Edit name/username/bio |
| POST | `/users/:id/avatar` | Bearer + self | Upload avatar to Cloudinary |
| GET | `/users/:id/followers` | Public | Follower list |
| GET | `/users/:id/following` | Public | Following list |
| POST | `/users/:id/follow` | Bearer | Toggle follow |

### Boards

| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/boards/user/:userId` | Optional | Boards for profile; private boards hidden from non-owners |
| POST | `/boards` | Bearer | Create board (max 100 per user) |
| GET | `/boards/:id` | Optional | Board + saved Pins; private board forbidden to non-owner |
| PATCH | `/boards/:id` | Bearer + owner | Edit name/description/privacy |
| DELETE | `/boards/:id` | Bearer + owner | Delete board; Pin saves remain with `board_id = NULL` |

### Health

| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | Public | Render health check; returns `{"message":"Pixlery API is running!"}` |

### Response shape summary

- Feed: `{ pins: [...], page, hasMore }`
- Pin: `{ id, title, description, image_url, link, category, user_id, created_at, updated_at, users: {...}, likes_count, saves_count, liked, saved }`
- Errors: `{ message: "..." }` with appropriate 400/401/403/404/500 status.

---

## 9. Security Model

### Password security

- Passwords hashed with `bcryptjs`, salt rounds = 12.
- Plain passwords never stored or returned.
- Safe user columns selected explicitly; `password_hash` excluded from public responses (login queries it only for comparison).

### JWT authentication

- `jwt.sign({ userId }, JWT_SECRET, { expiresIn: '7d' })`.
- Middleware `authenticateToken` requires valid Bearer token; `optionalAuth` sets `req.user` when valid but allows guests on public endpoints.
- Invalid/expired token returns 401; Axios response interceptor clears local session.

### Authorization

- Ownership checks in handlers:
  - Only Pin owner can edit/delete Pin.
  - Only board owner can edit/delete board or save into that board.
  - Only comment author can delete comment.
  - Only user can edit own profile/avatar/saved Pins.
- Follow self is blocked.
- Private boards hidden from non-owners in list and detail endpoints.

### SQL injection prevention

- All user values passed as `$1`, `$2` parameters to `pg`; never string-concatenated.
- `ILIKE` patterns escape `\`, `%`, `_` so user input cannot change wildcard behaviour.
- Dynamic SQL fragments (WHERE clauses, PATCH SET columns) are built only from server-controlled column names and placeholder indexes, never raw user strings.
- Pagination and limits clamped to safe numbers.

### Input validation

- Email format, password length 6–128, username regex `[a-zA-Z0-9_]{3,20}`, name lengths ≤50.
- Pin title required ≤100, description ≤500, category whitelisted, URL normalised/validated with `new URL` and only http/https.
- Board name ≤50, description ≤300, max 100 boards.
- Comment text required/validated (see route for max length), ownership checks.
- Upload validation: image MIME type, max 5 MB, allowed formats jpg/jpeg/png/gif/webp.
- Unknown fields ignored; safe defaults applied.

### CORS

- Server reads `CLIENT_URL` (comma-separated origins). In production `CLIENT_URL=https://pixlery.vercel.app`.
- Requests from unknown origins do not receive the CORS allow header.
- Preflight `OPTIONS` works with Authorization and Content-Type headers.

### Secrets management

- `.env`, `.env.*`, `.env.docker` are gitignored; only `.example` files are committed.
- Production secrets live in Render environment variables.
- No secret values are committed or printed in docs.
- Vercel `VITE_API_URL` is public by design (baked into frontend bundle); no server secrets are stored in `VITE_*` variables.

### Known security limitations / production hardening

Be ready to mention these honestly:

1. **Token storage**: token is in a JS-readable cookie (`js-cookie`), not HttpOnly. XSS could steal it. Better: HttpOnly + Secure + SameSite cookie, or memory access token + HttpOnly refresh token with rotation.
2. **No refresh-token flow / revocation**: stateless 7-day JWT cannot be revoked individually. Add short-lived access tokens + refresh token table/Redis blacklist.
3. **No rate limiting**: login/signup/upload/comment endpoints should have rate limiting (e.g. express-rate-limit + Redis) and brute-force protection.
4. **No CSRF protection if moving to cookies**: if using cookie auth for state-changing requests, add CSRF tokens/SameSite.
5. **Security headers**: add Helmet (CSP, HSTS, etc.).
6. **No email verification / password reset**: future work.
7. **Cloudinary deletion ordering**: if Cloudinary destroy fails, DB row already deleted; cleanup errors are logged and not returned to user. Better: retry queue/outbox or mark-for-deletion job.
8. **No audit logging**: admin/security events could be logged.

---

## 10. Deployment & Infrastructure

### Production setup

| Component | Service | Notes |
| --- | --- | --- |
| Frontend | Vercel project `pixlery` | `https://pixlery.vercel.app`; Vite build; `vercel.json` rewrites all routes to `/index.html`; `VITE_API_URL` set in Vercel Production & Preview env; not Git-connected, deployed via Vercel CLI |
| Backend | Render `pixlery-api` | Service ID `srv-dcqjh20ae00c7386c1ag`; Singapore, Free plan; root `server`; build `npm install`; start `npm start`; health `/api/health`; auto-deploys `server/` changes on branch `MigrationToJustPostgress` |
| Database | Neon project `pixlery` | Project ID `falling-recipe-88641009`; PostgreSQL 17.12; Singapore; database `pixlery`; roles `app_owner`, `app_user`; runtime uses pooled `app_user` URL |
| Images | Cloudinary | Cloud name `daypygqgw`; folder `pinterest-clone`; keys only in Render env |
| Local DB | Docker Compose | `postgres:17`; `127.0.0.1:5432`; named volume; init roles; not used by production |

### Environment variables (names only)

Render:
- `DATABASE_URL` — Neon pooled `app_user` connection string
- `PGSSLMODE=require`
- `PG_POOL_MAX=5`
- `NODE_ENV=production`
- `JWT_SECRET`
- `CLIENT_URL=https://pixlery.vercel.app`
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`

Vercel:
- `VITE_API_URL=https://pixlery-api.onrender.com/api`

Local `server/.env`:
- `DATABASE_URL` (local Docker `app_user`), `JWT_SECRET`, `CLOUDINARY_*`, `PORT`, optional `PGSSLMODE`/`PG_POOL_MAX`

### Why CORS was needed

- Frontend Vercel domain and API Render domain are different origins.
- Browser blocks cross-origin responses unless API sends `Access-Control-Allow-Origin`.
- Server explicitly allows `CLIENT_URL`; unknown origins do not get the header.

### Why `vercel.json` SPA rewrite was needed

- React Router handles `/login`, `/pin/:id`, etc. client-side.
- On refresh, Vercel would request `/login` from the server and return 404 without rewrite.
- Rewrite all non-file routes to `/index.html` so React Router boots and renders the right page.

### Why `VITE_API_URL` must be set at build time

- Vite replaces `import.meta.env.VITE_*` values during build; they are static in the bundle.
- If missing at build time, the app falls back to `http://localhost:5001/api`, which works locally but fails in production.
- Changing `VITE_API_URL` requires rebuilding/redeploying frontend.

### Why the Render deploy needed `server/package.json` fix

- `server/middleware/upload.js` imports `multer-storage-cloudinary`.
- It was listed only in root `package.json`, so local dev worked because root `node_modules` had it.
- Render builds with root directory `server`, installing only `server/package.json` deps → `ERR_MODULE_NOT_FOUND`.
- Fixed by adding `multer-storage-cloudinary` to `server/package.json` and lockfile.

### Free-tier caveats

- Render Free spins down after 15 minutes idle; first request takes ~30–50 seconds to wake.
- Neon Free suspends compute when idle; first query after suspend is slightly slower.
- Free tiers have usage limits; monitor dashboards.
- No external uptime/keepalive monitor configured.

### Backup / ops caveat

- Local scheduled backup targets local Docker DB only, not production Neon.
- A 2026-12-28 local scheduled run produced a 0-byte dump and incomplete log; needs investigation.
- Production Neon needs its own periodic dump/export and restore test.

---

## 11. Major Challenges and How They Were Solved

Use these as STAR stories.

### Challenge 1: Migrating from Supabase without breaking the API

**Situation:** Original Express routes returned PostgREST-shaped responses (embedded `users`, `pin_likes`, `pin_saves`; ISO timestamps; `maybeSingle`-style behavior).

**Task:** Replace `@supabase/supabase-js` with `pg` while keeping every route and response shape identical.

**Action:**
- Created a `pg.Pool` wrapper with `tryQuery`, `queryOne`, `queryMaybeOne`, `withTransaction`, `closePool`.
- Built `PIN_SELECT_COLUMNS` using `json_build_object` and correlated `json_agg` subqueries to recreate embedded objects/arrays.
- Wrote `transformPin` to derive `likes_count`, `saves_count`, `liked`, `saved`.
- Added custom `timestamptz` parser to preserve `+00:00` style.
- Wrote parity fixtures and smoke tests; compared old and new responses.

**Result:** 43/43 fixtures deep-equal; 45 API smoke assertions passed; all routes preserved.

**Learning:** API contracts are as important as database rows; migration should verify shapes, not only counts.

### Challenge 2: PostgreSQL version mismatch and dump tooling

**Situation:** Initial Docker setup used PG16, then discovered live Supabase was Postgres 17.4. Host `pg_dump` 18 vs PG16 also caused `transaction_timeout` incompatibility.

**Action:** Rebuilt Docker DB on `postgres:17`; ran all dump/restore tools from PG17 container; updated backup scripts; re-ran migration and validation.

**Result:** Local DB 17.12, production Neon 17.12, target version same or newer than source 17.4; reliable backups.

### Challenge 3: Schema parity and hidden RLS weakness

**Situation:** Supabase migration history had two files and live schema drift risk; 16 RLS policies existed.

**Action:** Built clean `0001_baseline.sql` matching live columns/constraints/indexes/triggers; intentionally dropped RLS after auditing policies and finding all were permissive; moved authorization to Express and least-privilege DB roles.

**Result:** Exact schema parity except intentional RLS removal; clear security model with `app_owner` vs `app_user`.

### Challenge 4: Race conditions in likes, saves, follows, default board

**Situation:** Toggle endpoints and lazy default board creation can race under concurrent requests.

**Action:**
- Unique constraints on `(pin_id, user_id)`, `(follower_id, following_id)`, and case-insensitive board name per user.
- Transactions with `DELETE ... RETURNING`, `INSERT ... ON CONFLICT DO NOTHING`, row locks `FOR UPDATE` where needed.
- Default board creation on conflict re-selects the existing row.

**Result:** No duplicate likes/saves/follows or duplicate “Quick saves” boards; counts returned from DB inside transaction.

### Challenge 5: Migration data verification

**Action:** Pre/post row counts, ordered-row MD5 fingerprints, orphan FK checks, trigger checks, schema migration idempotency check, restore drill into scratch database.

**Result:** Local and Neon data matched source snapshot; restore procedure validated before being needed.

### Challenge 6: Production deployment debugging

**Issues hit and fixed:**
1. **Render deploy failed** with `ERR_MODULE_NOT_FOUND: multer-storage-cloudinary` → added missing dependency to `server/package.json`.
2. **Cloudinary 401 cloud_name mismatch** → corrected `CLOUDINARY_CLOUD_NAME` to existing cloud `daypygqgw`; verified with ping and real upload.
3. **CORS** → set Render `CLIENT_URL` to exact Vercel production origin; tested allowed and disallowed origins.
4. **Vercel SPA 404 on refresh** → added `vercel.json` rewrite and verified `/login`.
5. **Vite API URL** → built with `VITE_API_URL` and stored it in Vercel project env for future deploys.

**Result:** Live site verified end-to-end: signup, login, /me, Cloudinary upload, Pin create, Pin delete and Cloudinary cleanup; test data cleaned up.

---

## 12. Interview Questions & Answers

### A. Project / Product Questions

**Q1. Tell me about yourself and this project.**
> Use the 30-second or 2-minute pitch in Section 2. Keep it structured: what it is, stack, main features, one hard challenge, result.

**Q2. What is Pixlery?**
> A full-stack Pinterest-style image sharing app where users upload images called Pins, discover them in a masonry feed, like/save to boards, comment, follow creators, search, and manage profiles.

**Q3. What was the purpose of building this project?**
> To build a complete visual discovery product and demonstrate full-stack skills: React/TypeScript UI, REST API design, relational data modelling, auth/security, image uploads, database migration, deployment, and testing.

**Q4. What are the main features?**
> Auth, masonry infinite feed, categories, search Pins/people, following feed, create/edit/delete Pins with image upload, likes, saves, boards, comments, follows, profiles/avatar upload, related Pins, share/download, responsive/accessible UI, 404 handling.

**Q5. Who are the users?**
> People seeking visual inspiration, creators sharing content, and users who want to organise ideas into boards.

**Q6. What makes this different from a simple CRUD app?**
> Relational social features (follows, likes, saves, boards, comments), image pipeline with Cloudinary, response-shape-compatible database migration, least-privilege PostgreSQL roles, and production deployment with CORS, SPA routing, and backup considerations.

**Q7. What part of the project are you most proud of?**
> The Supabase-to-PostgreSQL migration with parity tests and least-privilege DB roles, because it required understanding both the application contract and database internals.

**Q8. What would you improve if you had more time?**
> HttpOnly refresh-token auth, rate limiting/Helmet, cursor pagination, Neon automated backups, frontend Git-connected auto deploys, image/content moderation, email verification/password reset, notifications, dark mode, tests for frontend components/E2E, observability.

**Q9. What are the biggest limitations of the current project?**
> Render free cold starts, token in JS-readable cookie, no rate limiting/refresh tokens, offset pagination duplicates under high write concurrency, correlated subqueries may not scale to huge datasets, frontend not Git-connected, no automated production DB backup.

**Q10. How would you scale this to millions of users?**
> CDN/cache feed, keyset pagination, read replicas, partition/denormalise counters, async jobs for image deletion/notifications, Redis caching, rate limiting, horizontal API scaling, object storage/CDN, search service (OpenSearch/Meilisearch) if needed, observability.

### B. Frontend Questions

**Q11. Why React?**
> Component model suits reusable Pin cards, modals, feeds; hooks manage state/effects; large ecosystem. Good fit for highly interactive SPA. Next.js could be considered if SEO/SSR becomes important.

**Q12. Why Vite instead of Create React App?**
> Faster dev server/HMR, modern ESM build, simpler config, smaller toolchain; CRA is deprecated/slow.

**Q13. Why TypeScript?**
> Shared `types.ts` models for `User`, `Pin`, `Board`, API responses; catches wrong props/fields at compile time; better refactoring and editor support.

**Q14. Why Tailwind CSS?**
> Fast responsive UI, consistent spacing/color palette, no CSS naming overhead; trade-off is verbose className strings. Could extract repeated classes into components.

**Q15. How is global auth state managed?**
> React Context (`AuthContext`) holds `user`, `loading`, `login`, `signup`, `logout`, `refreshUser`, `updateUser`. `useAuth` throws outside provider. On first load, token cookie → `/auth/me` → set user; 401 clears session.

**Q16. Why use Context and not Redux?**
> Auth state is small and shared broadly; Context + hooks is enough. Redux/Zustand worth it for complex global client state. Keep server state local or use React Query.

**Q17. How does Axios attach JWT?**
> Module-level Axios instance with baseURL from `VITE_API_URL` and a request interceptor that reads cookie token and sets `Authorization: Bearer <token>`. Response interceptor in AuthContext clears session on 401.

**Q18. How does infinite scroll work?**
> `react-infinite-scroll-component` calls `loadMore`; HomePage tracks `page`, `hasMore`, `pins`; API returns 20 per page; append results. `loadingRef` prevents duplicate concurrent requests; `requestIdRef` prevents stale responses overwriting newer filters.

**Q19. How do you prevent stale requests when filters change?**
> Each reset increments `requestIdRef.current`; older request responses compare captured ID and ignore results if mismatched.

**Q20. Why masonry layout?**
> Pinterest images have different aspect ratios; masonry packs columns without cropping; `react-masonry-css` with responsive column breakpoints.

**Q21. How are optimistic updates implemented?**
> Like/save/follow UI updates state immediately using functional setState, then reconciles with server response (`liked`, `likes_count`, etc.); errors revert/show toast.

**Q22. What was the PinCard nested link bug?**
> A Pin link was wrapped inside another link/profile link; invalid HTML causes browser to close anchors early and breaks navigation. Fixed by restructuring `PinCard` so links are siblings, not nested.

**Q23. How do you handle loading/error/empty states?**
> Skeleton cards during initial load; empty states for no Pins/following; error card with retry; toasts for action errors; 404 route. Accessibility labels/ARIA used.

**Q24. How is search synced with URL?**
> `useSearchParams` stores `search`, `category`, `feed`; UI updates params, effects refetch; back/forward and sharing preserve state.

**Q25. How do you handle auth-protected routes?**
> `ProtectedRoute` checks auth context; redirects to `/login` if not authenticated; API also enforces auth (never rely only on frontend guards).

**Q26. How are selected image previews handled without memory leaks?**
> `URL.createObjectURL` for preview; revoke old URL on change/remove and on unmount cleanup.

**Q27. How do you handle missing/broken avatars?**
> `Avatar` component falls back to initials/background when no URL or image fails.

**Q28. What accessibility aspects were considered?**
> Semantic labels, aria-label on icon buttons, focus styles, keyboard-accessible buttons/forms, alt text, toast feedback, color contrast.

**Q29. Why React Router?**
> Client-side SPA navigation, nested routes, params (`/pin/:id`), search params, protected routes. Requires server SPA fallback (`vercel.json`).

**Q30. Would you choose Next.js? Why or why not?**
> Current app is authenticated/interactive SPA where SEO is less critical; Vite simple/fast. Next.js would help public Pin pages SEO, image optimisation, SSR caching, but adds server/deployment complexity.

### C. Backend / API Questions

**Q31. Why Express?**
> Minimal, familiar, huge middleware ecosystem (cors, multer, jwt); good for REST API. Trade-offs: less built-in structure than NestJS; organize routes/middleware/utils clearly.

**Q32. Explain the backend folder structure.**
> `server.js` app setup/CORS/routes/health/error handling; `config/` database pool + Cloudinary; `middleware/` auth + upload; `routes/` auth/pins/users/boards; `utils/` shared pin queries/transforms; `test/` integration tests.

**Q33. How is the database connection pooled?**
> `pg.Pool` created once from `DATABASE_URL`, max controlled by `PG_POOL_MAX` (5 on Render), idle timeout 30s, connection timeout 5s, `application_name: pixlery-api`; `PGSSLMODE=require` uses SSL for Neon. Graceful shutdown calls `closePool`.

**Q34. Why connection pooling?**
> Opening a Postgres connection per request is expensive; pool reuses connections, limits concurrency per instance, protects database from connection exhaustion. Neon pooled URL also helps serverless/connection-heavy environments.

**Q35. How do you prevent SQL injection?**
> Parameterised `$n` placeholders for all values; no string concatenation of user input; dynamic WHERE/UPDATE fragments use only server-controlled column names; LIKE patterns escaped.

**Q36. How do you handle errors in routes?**
> Each handler try/catch logs server-side and returns safe JSON `{ message }`; expected cases get 400/401/403/404; unexpected 500. Global Express error middleware handles multer/file-size and upload errors; 404 JSON fallback for unknown routes.

**Q37. Why does API return consistent shapes?**
> Frontend and previous Supabase API depend on nested `users`, counts, `liked`/`saved` flags, etc. Shared `PIN_SELECT_COLUMNS` and transforms enforce consistency and prevent drift.

**Q38. How does search endpoint work?**
> Parses/trims search, escapes `%`, `_`, `\`, builds `ILIKE` pattern `%term%` on title/description, parameterised; category exact; limit max 50. Could upgrade to full-text search (tsvector/GIN) at scale.

**Q39. How does the Following feed work?**
> If no logged-in user return empty; fetch `following_id` list from `user_follows`; if none return empty; filter `p.user_id = ANY($n::uuid[])`. Alternative at huge following counts: join `user_follows` directly.

**Q40. How are Pagination and hasMore implemented?**
> `page` default 1, `limit` default 20 max 50, `offset=(page-1)*limit`; `hasMore = results.length === limit`; ordered by `created_at DESC`. Trade-off: offset pagination can duplicate/skip items if new Pins arrive; keyset cursor better at scale.

**Q41. How do you handle CORS?**
> `cors` middleware configured with allowed origins from `CLIENT_URL`; if unset fallback allows all for local dev; credentials true. In production only Vercel origin allowed. Tested allowed origin returns header, evil origin does not, preflight returns 204.

**Q42. How do you handle file upload errors?**
> Multer limits file to 5MB; fileFilter allows only `image/*`, custom message; Cloudinary storage formats restricted; `handleUploadError` catches `LIMIT_FILE_SIZE` and invalid image errors → 400 JSON; global error middleware catches rest.

**Q43. Why is `/api/health` separate from DB?**
> Render health check should be cheap and not depend on external DB; if DB is briefly waking/cold, API can still show alive. Trade-off: health says app process alive, not DB health; could add `/api/health/ready` with DB ping for readiness.

**Q44. What status codes do you use?**
> 200 success, 201 created (signup, Pin/board creation), 204 preflight, 400 validation/duplicate, 401 missing/invalid token or wrong login, 403 authenticated but not owner/private board, 404 missing resource/route, 500 unexpected server error.

**Q45. How do you handle async errors in Express 4?**
> Handlers wrap await in try/catch and send responses; global middleware catches sync errors forwarded via `next(error)`. Express 5 auto-forwards rejected promises, but project uses Express 4 so explicit catches are needed.

### D. Database / PostgreSQL Questions

**Q46. Why PostgreSQL?**
> Strong relational integrity (FKs, unique, check), transactions, joins for boards/follows/likes, JSON aggregation, indexes, mature managed providers, existing schema already Postgres.

**Q47. Why not MongoDB?**
> Social graph and board membership are inherently relational; MongoDB would require manual joins/referential integrity, transactions across documents, and application-level uniqueness checks. Postgres constraints prevent orphan rows and duplicates.

**Q48. Explain the schema.**
> 7 tables: users, pins, boards, pin_likes, pin_saves, comments, user_follows. Many-to-many users↔pins via likes and saves; boards owned by users; saves optionally belong to a board; comments belong to pin+user; follows self-referencing users. See Section 7.

**Q49. Why is `pin_saves` unique on `(pin_id, user_id)` rather than `(pin_id, user_id, board_id)`?**
> Product rule: a user can save a Pin once; saving to a different board moves that save. It also makes quick-save toggle straightforward and affects `saved` state. Trade-off: cannot save same Pin to two boards; if required, then uniqueness would change and saved count semantics would need redesign.

**Q50. What does `ON DELETE CASCADE` do?**
> Deleting parent row automatically deletes dependent rows. Example: deleting a Pin deletes its likes/saves/comments; deleting user deletes their content; board delete uses `SET NULL` on saves so saved Pins remain.

**Q51. Why UUIDs instead of serial integers?**
> Non-enumerable IDs, safe to expose in URLs, can be generated in DB with `gen_random_uuid()`, avoids ID collision across distributed systems. Trade-off: slightly larger indexes than bigint; fine here.

**Q52. What is the difference between `timestamptz` and `timestamp`?**
> `timestamptz` stores UTC instant and converts for session timezone; `timestamp` has no timezone context. All timestamps in schema are `timestamptz` with UTC settings, preventing timezone bugs.

**Q53. How are `updated_at` fields maintained?**
> Postgres trigger function `update_updated_at_column()` sets `NEW.updated_at = now()` on `BEFORE UPDATE`; avoids application developers forgetting to update it; triggers on users, pins, boards, comments.

**Q54. Why index `pins(created_at DESC)`?**
> Feed orders by newest first; descending index supports ordered scans/limits. Indexes on `category`, `user_id`, foreign keys support filters/joins; unique indexes enforce constraints.

**Q55. How do you ensure board names are unique per user?**
> Unique index `idx_boards_user_name_unique ON boards(user_id, lower(name))`; API catches Postgres error code `23505` and returns 400 “You already have a board with that name”. Case-insensitive unique handles “Travel” vs “travel”.

**Q56. What is `schema_migrations` and how does checksum work?**
> Table stores each applied migration version, SHA checksum, applied_at. Runner computes checksum of file; skips if same, refuses if edited, applies new files transactionally with bookkeeping row.

**Q57. Why use a migration runner and not manual SQL?**
> Repeatable, ordered, safe local/prod parity, prevents duplicate application, catches edited files, records history, can be run in CI/CD.

**Q58. Why `app_owner` and `app_user` roles?**
> Separation of privileges: DDL/migrations run as owner; runtime uses DML-only role so compromised app cannot drop/alter schema or read `schema_migrations`. Least privilege.

**Q59. Why not enable RLS?**
> Original RLS policies were all permissive (`USING true`), so they gave no security. Single trusted Express backend + least-privilege DB user handles authorization. If direct client DB access or multi-tenant sharing existed, RLS with real policies would be appropriate.

**Q60. How do you compute like/save counts and viewer state?**
> SQL selects subqueries aggregated with `json_agg` into `pin_likes`/`pin_saves` arrays; `transformPin` derives counts + checks whether current user ID is present. One query for page of Pins avoids N+1 count queries, though correlated subqueries can be costly at large scale.

**Q61. How do you avoid duplicate likes/saves/follows under concurrency?**
> DB unique constraints + transactions + `ON CONFLICT DO NOTHING`; toggles delete first and check rowCount, then insert if needed; counts queried inside transaction.

**Q62. Explain the default “Quick saves” board race handling.**
> `getOrCreateDefaultBoard`: select existing; if missing insert `ON CONFLICT DO NOTHING RETURNING id`; if insert lost race, select again. Unique index on `(user_id, lower(name))` guarantees one board.

**Q63. How would you improve query performance at scale?**
> Add cursor pagination, denormalised counts/triggers or materialized views, indexes for search (GIN/trigram), avoid correlated subqueries by pre-aggregating counts, cache hot feeds, consider partitioning large tables, use `EXPLAIN ANALYZE` to verify query plans.

**Q64. How does the migration preserve production data?**
> Backups, restore into new DB, validate counts/fingerprints/orphans/triggers, restore drill, checksummed migration, then switch runtime connection to Neon. Original local Docker DB remains fallback snapshot.

**Q65. What is connection pooling on Neon pooled URL?**
> Neon pooler multiplexes connections through PgBouncer-like proxy; app still uses `pg.Pool` with small max. Important for many serverless/API instances. For transaction pooling avoid session-level features.

### E. Auth / Security Questions

**Q66. How does authentication work?**
> Signup hashes password with bcrypt (12 rounds), inserts user, returns JWT; login compares hash, signs JWT with userId + 7d expiry; frontend stores token in cookie; Axios sends Bearer; middleware verifies token, loads safe user, attaches `req.user`. `/auth/me` restores sessions.

**Q67. Why JWT?**
> Stateless, no session store needed across separate frontend/backend hosting; easy horizontal scaling. Trade-off: revocation and token theft; production should use short-lived access + rotating refresh tokens.

**Q68. Where is JWT stored and is it secure?**
> Currently in a cookie set via `js-cookie`; readable by JavaScript, so XSS could steal it. `sameSite: lax` gives some CSRF mitigation but no HttpOnly. Improvement: HttpOnly+Secure+SameSite cookie, or in-memory access token + HttpOnly refresh cookie, plus CSP/XSS protection.

**Q69. Why bcrypt and not SHA-256?**
> Password hashing needs slow adaptive algorithm with salt to resist brute force/rainbow tables. SHA-256 is fast and unsuitable for passwords. bcrypt embeds salt and cost factor; 12 rounds balances security/performance. `bcryptjs` pure JS avoids native build issues, though native `bcrypt`/`argon2` may be faster.

**Q70. How is authorization different from authentication?**
> Authentication verifies identity (JWT login); authorization checks permission (owner check for edit/delete, private board, saved list self-only). Both enforced server-side; frontend protected routes are UX only.

**Q71. How do you prevent users from editing/deleting others' resources?**
> Middleware ensures `req.user`; handlers load row and compare `user_id` with `req.user.id`, return 403 if not owner; comments check comment owner; boards check owner; saves verify board owner before saving.

**Q72. How do you handle expired tokens?**
> `jwt.verify` throws; auth middleware returns 401; Axios response interceptor detects 401 and clears local token/user; user is redirected/logs in again.

**Q73. How do you prevent XSS?**
> React escapes rendered text by default; no `dangerouslySetInnerHTML`; URLs handled carefully. Gaps: no CSP/Helmet, token not HttpOnly. Future: sanitize user-generated URLs, CSP headers, HttpOnly cookies.

**Q74. How do you prevent CSRF?**
> Currently Bearer header token (not automatically sent by browser) reduces traditional CSRF risk; token in cookie is read by JS and attached explicitly to Authorization header. If moving to HttpOnly cookie auth, add SameSite + CSRF tokens. `sameSite: lax` already helps.

**Q75. What secrets exist and how are they protected?**
> DB credentials, JWT_SECRET, Cloudinary API key/secret. Stored in Render env / local gitignored env; not in repo, not in logs/docs. Vercel `VITE_API_URL` is non-secret public config. If leaked, rotate in provider and redeploy.

**Q76. What is the principle of least privilege in this project?**
> `app_user` can only DML on public tables; migrations use `app_owner`; superuser unused by app; only required env secrets exposed; frontend bundle contains no server secrets.

**Q77. What security improvements would you prioritise first?**
> HttpOnly tokens + refresh rotation, rate limiting on auth/upload, Helmet security headers, input sanitisation/body size limits, audit logging, dependency scanning, Cloudinary upload preset restrictions.

### F. Image Upload / Cloudinary Questions

**Q78. Why Cloudinary?**
> Managed image storage + CDN + transformations; avoids running storage/image processing; image URLs stored in DB remain portable. Trade-off: third-party dependency and limits.

**Q79. How does upload work technically?**
> Frontend sends multipart FormData with `image`; `multer` with `CloudinaryStorage` streams file to Cloudinary; config restricts formats jpg/jpeg/png/gif/webp and transforms width/height 800 crop limit quality auto; `req.file.path` is secure URL stored in `pins.image_url` / avatar_url.

**Q80. Why store URLs and not image bytes in Postgres?**
> Databases are not ideal for large blobs; bloat backups, slow queries, memory; object storage/CDN is designed for files. DB stores only metadata/URL.

**Q81. How do you prevent huge or non-image uploads?**
> Client and server both check type/size (defence in depth); Multer `limits.fileSize = 5MB`; fileFilter `image/*`; Cloudinary allowed_formats; error handler returns 400.

**Q82. How do you delete Cloudinary images?**
> On Pin delete, parse URL after `/upload/`, remove optional `v<number>/`, strip extension to get public ID, call `cloudinary.uploader.destroy(publicId)`. Errors are logged so DB delete still succeeds. Avatar replacement does not delete old asset — known limitation/future cleanup.

**Q83. What happens if DB insert fails after Cloudinary upload?**
> Create Pin catch block calls `destroyCloudinaryAsset(req.file.path)` to clean up orphaned Cloudinary asset, then returns 500. Good best-effort cleanup; production-grade would use outbox/retry queue.

**Q84. What if Cloudinary delete fails after Pin row is deleted?**
> Delete endpoint logs `Cloudinary cleanup error` and still returns success to user; orphan file may remain. Future: background deletion job/outbox with retries.

**Q85. Why did Cloudinary fail during deployment and how fixed?**
> `cloud_name mismatch` 401 because wrong cloud name was configured in Render env; fixed `CLOUDINARY_CLOUD_NAME` to existing cloud `daypygqgw`, verified with ping and real upload/create/delete test.

### G. Deployment / DevOps Questions

**Q86. Explain the production deployment.**
> Static React SPA on Vercel CDN; Express API on Render; Neon PostgreSQL 17; Cloudinary images. Frontend built with `VITE_API_URL` pointing to Render; Render connects to Neon via pooled `app_user` URL with SSL; Render env has CORS `CLIENT_URL` and secrets; `/api/health` used by Render health checks.

**Q87. Why separate frontend and backend hosting?**
> Vercel is excellent for static/CDN frontend; Render runs long-lived Node server (better fit Express/Multer than serverless functions, which have timeouts/body limits); Neon managed Postgres. Cost-free and independent scaling. Trade-off: CORS and two deploy pipelines.

**Q88. Why not deploy everything on one platform?**
> Possible (e.g., Render static + API), but Vercel CDN/SPA DX and Render backend fit well; free tiers. Trade-off is more dashboards; for production simplicity, could consolidate.

**Q89. Why does the app need CORS config?**
> Different origins (vercel.app vs onrender.com). Server allows exact frontend origin; preflight for Authorization/JSON handles OPTIONS.

**Q90. What happens on page refresh at `/pin/123`?**
> Vercel rewrite serves `/index.html`; React Router reads URL and renders PinDetailsPage. Without rewrite → 404. `vercel.json` handles it.

**Q91. Why is `VITE_API_URL` set at build time?**
> Vite statically replaces `import.meta.env.VITE_*` during build; runtime env not available in static bundle. Changing API URL requires rebuild/redeploy. Stored in Vercel Production/Preview env.

**Q92. Why is Vercel not automatic on Git push right now?**
> Project was created/deployed via Vercel CLI without Git connection. Backend Render auto-deploys from branch; frontend needs `npx vercel deploy --project pixlery --prod --yes` or connect Git in Vercel dashboard. Documented in `DEPLOYMENT_INFO.txt`.

**Q93. How does Render auto-deploy work?**
> Service points to repo branch `MigrationToJustPostgress`, root `server`. Commits touching `server/` trigger build `npm install` then start `npm start`; health check `/api/health` must pass. Commits outside `server/` may be ignored.

**Q94. What is Render cold start and how would you fix it?**
> Free web services spin down after 15 min idle; next request waits ~30–50s. Options: paid always-on instance, external ping keepalive (e.g., cron job) or move to platform without spin-down. Current docs note this; no monitor configured.

**Q95. Why did first Render deploy fail?**
> Server imports `multer-storage-cloudinary`, but it was only in root `package.json`. Render installs from `server/` root, so module missing. Added dependency to `server/package.json` + lockfile; redeploy live.

**Q96. How do you manage DB migrations in production?**
> Write new numbered SQL file; run as `app_owner` via `scripts/migrate.sh` from WSL with Neon owner connection string; never edit applied migrations; verify health/API afterward. Baseline already applied to local and Neon.

**Q97. How do you back up production data?**
> Currently local scheduled backup only covers local Docker DB; Neon has provider history/branching. Recommended: periodic PostgreSQL 17 dump from Neon to off-machine storage and test restore. This is a known gap documented in `DEPLOYMENT_INFO.txt`.

**Q98. How monitor production?**
> Render health check `/api/health`, Render logs/events, Neon dashboard usage, Cloudinary usage, Vercel deployments. Could add Sentry/OpenTelemetry, uptime monitor, structured logs.

### H. Testing / Debugging / Performance Questions

**Q99. What tests exist?**
> `server/test/api.test.js` integration suite using Node test runner: spins real server on free port against scratch `*_test` DB, exercises API flows. Also parity scripts/43 fixtures, 45 smoke assertions, lint, build, production E2E verification script. Frontend unit/E2E tests are not yet present.

**Q100. Why integration tests with real DB?**
> Catches SQL/constraint/transaction mistakes that mocks miss; verifies HTTP contracts. Tests require DB name ending `_test` to avoid destroying real data.

**Q101. Why was 1 test skipped on Windows?**
> SIGTERM graceful shutdown test relies on POSIX signals; Windows signal behavior differs. It passes conceptually on Linux/Render; Node test marked skipped on Windows.

**Q102. How did you verify API response parity after migration?**
> Captured old Supabase responses for reads and compared deep-equal to new `pg` server responses: 43/43 passed including timestamps, shapes, counts, errors. Then 45 runtime smoke assertions against restored DB.

**Q103. How did you debug the production upload failure?**
> Ran end-to-end script: health, CORS, feed, signup/login/me passed; upload failed server-side. Checked Render local helper/Cloudinary ping; discovered cloud name mismatch; corrected env and redeployed; reran full pass including delete cleanup.

**Q104. How do you debug a slow API?**
> Check Render cold start vs warm; inspect logs; use `EXPLAIN ANALYZE` on queries; add indexes; avoid N+1; measure DB pool; cache; paginate; use Neon metrics.

**Q105. What are likely performance bottlenecks?**
> Feed query correlated JSON subqueries, offset pagination on large offset, rendering many images, Cloudinary transformations/bandwidth, Render single free instance, cold starts, following feed with huge follow list.

**Q106. How would you implement caching?**
> Cache hot public feeds briefly in Redis/CDN with invalidation on new Pin/like, HTTP cache headers for static assets/Cloudinary images; avoid caching personalized liked/saved state unless keyed by user.

**Q107. How would you implement cursor pagination?**
> Order by `(created_at, id)`; cursor encodes last row values; query `WHERE (created_at, id) < ($1, $2)` with `LIMIT n+1`; stable under inserts, better index usage, no large offsets.

**Q108. What would you log/monitor in production?**
> Request IDs, status codes, latency, 5xx rates, DB pool waits/errors, Cloudinary failures, auth failure spikes, deploy health; never log secrets/tokens/passwords.

### I. Scenario / Design Questions

**Q109. A user reports their like disappeared after refresh. What could be wrong?**
> Check if optimistic state overwritten by stale feed response; confirm `liked` computed from `req.user` via optionalAuth — frontend must send Authorization on feed too. Check token validity/401; DB unique row exists; transform uses same user id. In current app optionalAuth + transform supports persistence.

**Q110. Two requests hit like simultaneously. What happens?**
> Transaction deletes then inserts with unique constraint/ON CONFLICT; at most one like row exists. Counts computed inside transaction. Final toggle may reflect last committed operation; idempotent safety via unique constraint prevents duplicates.

**Q111. A user can see someone else's private board. What check is missing?**
> Check `GET /boards/:id` and `GET /boards/user/:userId`: both compare `req.user?.id` with board owner. Also ensure `/api/users/:id/saved` only self and board queries don't leak private boards. Fix by server-side filter and 403/404.

**Q112. Upload works locally but fails on Render. Why?**
> Check env vars, missing server dependency, Cloudinary credentials/cloud name, file size limits, Node runtime; logs showed ERR_MODULE_NOT_FOUND first, then cloud_name mismatch later.

**Q113. Frontend works locally but shows localhost errors in production. What is wrong?**
> `VITE_API_URL` missing at build time, so fallback localhost baked in. Set Vercel env and redeploy.

**Q114. Site loads but all API calls fail with CORS. How debug?**
> DevTools Network shows blocked request; check API `CLIENT_URL` exact origin, trailing slash, HTTPS, preflight headers; check Render env loaded after redeploy; verify with curl Origin header.

**Q115. A Pin image returns 404 from Cloudinary but DB row exists. What happened?**
> Asset deleted or malformed URL/transform; check Cloudinary console; maybe deletion succeeded but DB rollback? Check `image_url`; add fallback placeholder and cleanup. Could store Cloudinary public_id explicitly instead of parsing URL.

**Q116. How would you support multiple images per Pin or video Pins?**
> New `pin_media` table (pin_id, url, type, order) replacing single image_url; upload providers support video; frontend carousel/player; update API shapes carefully.

**Q117. How would you add comments with nested replies?**
> Add `parent_id` self-FK to comments, validate parent same Pin, build threaded tree or recursive CTE; indexes on parent_id.

**Q118. How would you add notifications?**
> Events on like/comment/follow produce rows in notifications table or queue; WebSocket/SSE/polling; background worker for email/push; don't block main request.

**Q119. How would you protect against spam uploads?**
> Auth required, rate limiting per user/IP, image moderation (Cloudinary moderation/AWS Rekognition), quota, blocklist, CAPTCHA on signup, admin reporting.

**Q120. How would you implement Google login?**
> OAuth 2.0 Authorization Code flow with PKCE; backend verifies Google ID token/exchange code; creates/links user; issues own JWT/session. Never trust frontend-only email claims; manage account linking carefully.

### J. Behavioural / HR Questions

**Q121. What was the hardest part of this project?**
> Migrating off Supabase while preserving exact API response shapes and data, especially JSON embeddings/timestamp serialization and verifying parity. Also production debugging (Render missing dep, Cloudinary config, CORS).

**Q122. Describe a bug you debugged.**
> Use STAR: Render upload failed despite passing signup/login; traced to Cloudinary cloud name mismatch, fixed env, redeployed, E2E passed. Or first deploy failed `ERR_MODULE_NOT_FOUND` due dependency only in root package.json.

**Q123. How did you handle a mistake?**
> Cloudinary cloud name mismatch / missing dependency: owned it, checked logs, made minimal fix, re-ran end-to-end tests, documented it in changelog/deployment guide to prevent repeats.

**Q124. How do you approach learning a new technology?**
> Build small working slice, read official docs, verify with command/output, write notes, then integrate. Example: learning Render CLI/Neon flow and validating with psql/ping before deploying.

**Q125. How do you prioritise when time is limited?**
> Correctness/security/data safety first: auth/authorization, parameterised SQL, backups/migrations; then core user flows; then polish; defer non-critical features like notifications/dark mode.

**Q126. How do you ensure code quality?**
> TypeScript/lint/build checks, integration/smoke tests, parameterised queries, consistent error shapes, small helpers/shared SQL fragments, docs/progress and changelog, code review/self-review, verify deployed behavior.

**Q127. How would you onboard a new developer to this repo?**
> Point to README for setup, `DEPLOYMENT_INFO.txt` for live ops, `CHANGELOG.txt` for history, `docs/progress.md` for migration evidence, `server/` routes/API table, `migrations/0001_baseline.sql` for schema, and local Docker + `.env.example` templates; never share secrets, use provider dashboards.

**Q128. Where do you see this project going?**
> Production hardening (auth, backups, monitoring), social features (notifications, messaging), richer media, recommendations/search, mobile app/PWA, scaling with caching/read replicas, analytics.

---

## 13. Quick Whiteboard Cheat Sheet

### Request lifecycle in one line

`React → Axios (+JWT) → CORS → Express route → middleware (auth/upload) → pg parameterised SQL → Neon → JSON transform → React state`

### Data model in one line

`users 1─* pins; users 1─* boards; users *─* pins via pin_likes/pin_saves; pins 1─* comments; users *─* users via user_follows; pin_saves *─0..1 boards`

### What to say for “Why this stack?”

> React/Vite/TS gives a fast, typed SPA; Express keeps the API simple and explicit; PostgreSQL gives relational integrity and transactions for social/board data; Cloudinary removes image storage/CDN work; Vercel/Render/Neon give free managed deployment. Trade-offs are CORS, cold starts, vendor reliance, and manual frontend deploy — all documented with mitigations.

### What to say for “What did you learn?”

> How to migrate a real database safely under an unchanged API contract, how to use PostgreSQL roles/migrations/transactions, how to debug production deployment/CORS/uploads, and how to communicate trade-offs and operational caveats clearly.

### Numbers worth remembering

- 7 public tables (+ `schema_migrations`).
- 102 users, 422 Pins, 184 likes, 109 saves, 774 follows at migration.
- 43/43 parity fixtures.
- 45 smoke assertions.
- 10 integration tests passed, 1 skipped on Windows.
- Password hashing: bcrypt 12 rounds; JWT expiry 7 days.
- Upload limit: 5 MB; Cloudinary transform: 800×800 limit + auto quality.
- Feed default 20, max 50 per page; related Pins max 24.
- Board limit: 100 per user; name 50 chars; description 300 chars.
- Pin title 100 chars; description 500 chars.

### Red flags to avoid saying

- Don’t claim RLS secures the app — it was intentionally removed because original policies were permissive.
- Don’t claim tokens are HttpOnly — they are currently JS-readable cookies.
- Don’t claim high-scale tested — describe realistic scale and improvements.
- Don’t claim frontend auto-deploys — Vercel is manual right now.
- Don’t claim production backups are automated — local backup covers Docker only; Neon backup is a known gap.
