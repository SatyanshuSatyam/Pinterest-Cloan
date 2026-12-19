#!/usr/bin/env bash
# Apply pending SQL migrations in filename order.
#
# Connection comes from DATABASE_URL, or from the standard PG* variables:
#   PGHOST=127.0.0.1 PGPORT=5432 PGDATABASE=pixlery PGUSER=app_owner PGPASSWORD=...
#
# The role must own the schema objects (app_owner). Never run this as the
# container superuser or as app_user.
#
# Behaviour:
#   * creates schema_migrations (version, checksum, applied_at)
#   * skips migrations already applied with the same checksum
#   * refuses to continue if an applied migration file was edited
#   * applies each migration and its bookkeeping row in one transaction
#   * grants app_user DML on everything after the run
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATIONS_DIR="${MIGRATIONS_DIR:-$SCRIPT_DIR/../migrations}"
APP_USER="${APP_USER:-app_user}"

if ! command -v psql >/dev/null 2>&1; then
  echo "error: psql not found on PATH" >&2
  exit 1
fi

PSQL=(psql -X -v ON_ERROR_STOP=1)
if [[ -n "${DATABASE_URL:-}" ]]; then
  PSQL+=("$DATABASE_URL")
fi

echo "migrate: using $MIGRATIONS_DIR"

"${PSQL[@]}" -q <<'SQL'
CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);
SQL

shopt -s nullglob
files=("$MIGRATIONS_DIR"/*.sql)
if [[ ${#files[@]} -eq 0 ]]; then
  echo "migrate: no migrations found" >&2
  exit 1
fi

applied_count=0
skipped_count=0

for file in "${files[@]}"; do
  version="$(basename "$file")"
  checksum="$(sha256sum "$file" | awk '{print $1}')"

  existing="$("${PSQL[@]}" -tA -v version="$version" <<'SQL'
SELECT checksum FROM schema_migrations WHERE version = :'version';
SQL
)"
  existing="${existing//[[:space:]]/}"

  if [[ -n "$existing" ]]; then
    if [[ "$existing" != "$checksum" ]]; then
      echo "error: $version was already applied but its contents changed." >&2
      echo "       Never edit an applied migration. Add a new one instead." >&2
      exit 1
    fi
    echo "skip    $version"
    skipped_count=$((skipped_count + 1))
    continue
  fi

  echo "apply   $version"
  "${PSQL[@]}" --single-transaction -q \
    -v version="$version" \
    -v checksum="$checksum" \
    -f "$file" \
    -f - <<'SQL'
INSERT INTO schema_migrations (version, checksum)
VALUES (:'version', :'checksum');
SQL
  applied_count=$((applied_count + 1))
done

echo "grant   DML on public schema to $APP_USER"
"${PSQL[@]}" -q -v app_user="$APP_USER" <<'SQL'
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"app_user";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"app_user";
-- Bookkeeping is owner-only: the runtime role must never rewrite migration state.
REVOKE ALL ON TABLE schema_migrations FROM :"app_user";
SQL

echo "migrate: applied=$applied_count skipped=$skipped_count"
