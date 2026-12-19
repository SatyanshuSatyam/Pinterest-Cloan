#!/usr/bin/env bash
# Restore a custom-format dump into a NEW database (never overwrites an
# existing one). Run from anywhere; uses the compose Postgres container.
#
# Usage: scripts/restore.sh <file.dump> <new_db_name>
#
# The dump's `CREATE SCHEMA public` entry is skipped because every database
# already has a public schema; restoring it otherwise logs a benign
# "schema public already exists" error.
set -euo pipefail

file="${1:?usage: restore.sh <file.dump> <new_db_name>}"
target="${2:?usage: restore.sh <file.dump> <new_db_name>}"
[[ -f "$file" ]] || { echo "error: dump file not found: $file" >&2; exit 1; }
[[ "$target" =~ ^[a-zA-Z0-9_]+$ ]] || { echo "error: invalid database name" >&2; exit 1; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

exists="$(docker compose exec -T postgres psql -X -U postgres -d postgres -tAc \
  "SELECT 1 FROM pg_database WHERE datname = '$target'")"
if [[ "$exists" == "1" ]]; then
  echo "error: database '$target' already exists; refusing to overwrite" >&2
  exit 1
fi

echo "create  $target (owner app_owner)"
docker compose exec -T postgres createdb -U postgres -O app_owner "$target"

docker compose exec -T postgres psql -X -q -U postgres -d "$target" -v ON_ERROR_STOP=1 <<SQL
REVOKE ALL ON DATABASE "$target" FROM PUBLIC;
GRANT CONNECT ON DATABASE "$target" TO app_owner, app_user;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO app_owner;
GRANT USAGE ON SCHEMA public TO app_user;
REVOKE CREATE ON SCHEMA public FROM app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO app_user;
SQL

list="/tmp/pixlery_restore_${target}.list"
pg_restore --list "$file" | grep -v -E '^[0-9]+; [0-9]+ [0-9]+ SCHEMA - public ' > "$list"

echo "restore $file -> $target"
docker compose cp "$list" "postgres:/tmp/pixlery_restore.list" >/dev/null
docker compose exec -T postgres pg_restore -U app_owner --no-owner --no-privileges \
  -L /tmp/pixlery_restore.list -d "$target" < "$file"
docker compose exec -T postgres rm -f /tmp/pixlery_restore.list

# Match the runner: app_user gets DML, never schema_migrations (absent in a
# Supabase dump restored without the migration runner's bookkeeping table).
docker compose exec -T postgres psql -X -q -U app_owner -d "$target" -v ON_ERROR_STOP=1 <<'SQL'
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;
DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NOT NULL THEN
    REVOKE ALL ON TABLE schema_migrations FROM app_user;
  END IF;
END $$;
SQL

echo "restore: done"
