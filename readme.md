# Pixlery — Pinterest-style image sharing app

Pixlery is a full-stack Pinterest clone for discovering, saving and organizing visual ideas. Users upload images ("Pins"), browse a masonry feed, like and save Pins to boards, comment, follow creators, search Pins and people, and manage their profile.

The repository contains a **React + Vite + TypeScript + Tailwind** frontend and an **Express + PostgreSQL + Cloudinary** REST API.

## Tech stack

| Layer | Tools |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, React Router, Axios, react-hot-toast, react-masonry-css, react-infinite-scroll-component |
| Backend | Node.js, Express, PostgreSQL via `pg`, JWT + bcrypt auth, Multer + Cloudinary uploads |
| Database | Dockerized PostgreSQL 17 with SQL migrations in `migrations/` |

## What was fixed

- Removed all TypeScript/ESLint errors and hardcoded API URLs (`VITE_API_URL` is now configurable).
- Likes, saves and follow state now persist from the API on page load instead of resetting to `false`.
- Fixed invalid nested links in `PinCard` (Pin link inside another link broke profile navigation).
- Optimistic counts now use functional updates and server-returned totals.
- 401 responses clear stale sessions; expired/invalid tokens are handled consistently.
- Search now goes to a dedicated search page (Pins + people) and keeps the search box in sync.
- Fixed crashes on Pins missing a category, broken avatar images (initials fallback), and missing Pin images.
- Fixed saved/followed state, unsafe `any` error handling, hook dependency warnings, and route/loading edge cases.
- Added validation and sanitization to auth, Pin, comment, board and profile endpoints.
- Added a 404 route, mobile bottom navigation, skeleton loaders, empty states, error states and accessibility labels.
- Deleting a Pin now also removes its Cloudinary image.

## Features added to match Pinterest

- **Boards** — create, edit, delete and browse public/private boards; save or move a Pin to any board (quick-save creates a default "Quick saves" board). Profile has a Boards tab and a board detail page.
- **Save to board dialog** — Pinterest-style board picker with inline board creation and "Remove from saved".
- **Comments** — list, post and delete comments on a Pin, with comment counts.
- **Follow creators** — follow/unfollow from a Pin or profile; **Following** feed tab shows Pins from followed creators.
- **Profile editing** — edit name, username, bio and upload a profile photo.
- **Pin editing and deletion** — Pin owners can edit title, description, link, category, and delete Pins.
- **Related Pins** — "More like this" section on Pin details based on category.
- **Search** — dedicated search results page for Pins and people.
- **Explore** — category discovery page; category filters on the home feed.
- **Share and download** — native share/copy-link on Pins and image download on details.
- **Drag-and-drop upload** — create a Pin by dropping an image, with optional board selection.

## Project structure

```
.
├── src/                     # React frontend
│   ├── components/          # Navbar, PinCard, MasonryGrid, modals, comments, Avatar
│   ├── context/AuthContext  # Session, login/signup/logout, token handling
│   ├── lib/                 # API client, formatting helpers, categories
│   ├── pages/               # Home, Explore, Search, PinDetails, Profile, Board, Create, auth
│   ├── types.ts             # Shared TypeScript models
│   └── App.tsx              # Routes
├── server/                  # Express API
│   ├── config/              # PostgreSQL pool + Cloudinary client
│   ├── middleware/          # JWT auth (required + optional), Multer upload
│   ├── routes/              # auth, pins, users, boards
│   ├── utils/               # Shared Pin queries/transforms
│   └── server.js
├── migrations/              # SQL migrations (0001_baseline.sql)
├── scripts/                 # migrate.sh, backup.sh, restore.sh
└── supabase/migrations/     # legacy SQL schema history (pre-migration)
```

## Getting started

### 1. Install dependencies

```bash
npm install
# postinstall also installs server dependencies; or manually:
cd server && npm install
```

### 2. Configure environment variables

Copy the examples and fill them in:

```bash
cp .env.example .env
cp server/.env.example server/.env
```

Root `.env`:

```env
VITE_API_URL=http://localhost:5001/api
```

`server/.env`: `DATABASE_URL` (local Postgres `app_user` DSN), `JWT_SECRET`, Cloudinary credentials, `PORT`, optional `PGSSLMODE`/`PG_POOL_MAX`.

### 3. Set up the database

Start the local PostgreSQL 17 container and apply migrations:

```bash
cp .env.docker.example .env.docker   # fill in generated passwords
docker compose up -d
scripts/migrate.sh
```

The baseline schema lives in `migrations/0001_baseline.sql`. Backups and restores use `scripts/backup.sh` and `scripts/restore.sh`.

### 4. Run the app

```bash
npm run dev
```

This starts the Express API on `http://localhost:5001` and Vite on `http://localhost:5173`.

Other scripts:

```bash
npm run client   # Vite only
npm run server   # Express only
npm run lint     # ESLint (frontend + server JS)
npm run build    # Production frontend build
```

Health check: `GET http://localhost:5001/api/health`

## API overview

| Method | Endpoint | Description |
| --- | --- | --- |
| POST | `/api/auth/signup` | Create account |
| POST | `/api/auth/login` | Login |
| GET | `/api/auth/me` | Current user |
| GET | `/api/auth/check-username` | Username availability |
| GET | `/api/pins` | Feed (`search`, `category`, `feed=following`, `page`, `limit`) |
| GET | `/api/pins/:id` | Pin details, counts, viewer state |
| GET | `/api/pins/:id/related` | Related Pins |
| POST | `/api/pins` | Create Pin (multipart image) |
| PATCH | `/api/pins/:id` | Edit own Pin |
| DELETE | `/api/pins/:id` | Delete own Pin |
| POST | `/api/pins/:id/like` | Toggle like |
| POST | `/api/pins/:id/save` | Save to board (`boardId`) or toggle quick save |
| GET/POST | `/api/pins/:id/comments` | List / add comments |
| DELETE | `/api/pins/:id/comments/:commentId` | Delete comment |
| GET | `/api/users/search` | Search people |
| GET | `/api/users/:id` | Profile with counts + follow state |
| PATCH | `/api/users/:id` | Edit own profile |
| POST | `/api/users/:id/avatar` | Upload avatar |
| GET | `/api/users/:id/pins` | Pins by user |
| GET | `/api/users/:id/saved` | Own saved Pins (with board info) |
| POST | `/api/users/:id/follow` | Toggle follow |
| GET | `/api/users/:id/followers` / `following` | Follow lists |
| GET | `/api/boards/user/:userId` | Boards for profile |
| POST | `/api/boards` | Create board |
| GET | `/api/boards/:id` | Board + Pins |
| PATCH | `/api/boards/:id` | Edit board |
| DELETE | `/api/boards/:id` | Delete board |

## Notes

- Boards and comments require the second migration. Until it is applied, the core app still works and those endpoints degrade gracefully (empty boards/comments, quick save without a board).
- Followers/following lists open in a modal from the profile stats.
- Ideas for future work: notifications, dark mode, password reset, video Pins, and richer board collaboration.
