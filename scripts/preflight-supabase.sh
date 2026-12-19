#!/usr/bin/env bash
# Supabase preflight: version, schema drift, policy count, row counts, and a
# full public-schema backup.
#
# Connection:
#   * uses SUPABASE_DB_URL if it is already exported, otherwise
#   * reads ONLY the `SUPABASE_DB_URL=` line from server/.env (nothing else).
#
# The connection string is parsed into PG* variables because libpq treats raw
# `@` / `[` `]` characters in a URI password as syntax. If the stored password
# is wrapped in square brackets, one pair of brackets is stripped.
#
# Backup uses a pg_dump matching the source server major version
# (docker run postgres:<major>).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

BACKUP_DIR="${BACKUP_DIR:-/mnt/c/Users/satya/PixleryBackups}"
EXPECTED_TABLES=(
  boards comments pin_likes pin_saves pins user_follows users
)

eval "$(python3 - <<'PY'
import os, re, shlex
raw = os.environ.get("SUPABASE_DB_URL", "").strip()
if not raw:
    env_path = "server/.env"
    if os.path.exists(env_path):
        lines = open(env_path, encoding="utf-8", errors="replace").read().splitlines()
        matches = [l for l in lines if re.match(r"^\s*SUPABASE_DB_URL=", l)]
        if matches:
            raw = matches[-1].split("=", 1)[1].strip()
if not raw:
    raise SystemExit("error: SUPABASE_DB_URL is not set and was not found in server/.env")
if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in "\"'":
    raw = raw[1:-1]
if "://" not in raw:
    raise SystemExit("error: SUPABASE_DB_URL is not a postgresql:// URI")
rest = raw.split("://", 1)[1]
userinfo, hostpart = rest.rsplit("@", 1)
user, password = userinfo.split(":", 1)
if password.startswith("[") and password.endswith("]"):
    password = password[1:-1]
hostport, db = hostpart.split("/", 1)
host, port = hostport.rsplit(":", 1) if ":" in hostport else (hostport, "5432")
print("export PGHOST=" + shlex.quote(host))
print("export PGPORT=" + shlex.quote(port))
print("export PGUSER=" + shlex.quote(user))
print("export PGPASSWORD=" + shlex.quote(password))
print("export PGDATABASE=" + shlex.quote(db.split("?", 1)[0].split("#", 1)[0]))
PY
)"
export PGSSLMODE="${PGSSLMODE:-require}"
export PGCONNECT_TIMEOUT="${PGCONNECT_TIMEOUT:-20}"

echo "=== server version ==="
version_num="$(psql -X -tA -c 'SHOW server_version_num;')"
major=$((version_num / 10000))
echo "server_version_num=$version_num major=$major"
psql -X -tA -c 'SHOW server_version;'

echo
echo "=== public tables (live) ==="
psql -X -tA -c \
  "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename;" > /tmp/live_tables.txt
cat /tmp/live_tables.txt

echo
echo "=== drift vs migrations (< expected only, > extra in live DB) ==="
printf '%s\n' "${EXPECTED_TABLES[@]}" > /tmp/expected_tables.txt
if diff -u /tmp/expected_tables.txt /tmp/live_tables.txt; then
  echo "PASS: no table drift"
else
  echo "NOTE: table list differs; investigate before migrating"
fi

echo
echo "=== RLS policies in public ==="
psql -X -tA -c "SELECT count(*) FROM pg_policies WHERE schemaname='public';"

echo
echo "=== row counts ==="
for table in "${EXPECTED_TABLES[@]}"; do
  count="$(psql -X -tA -c "SELECT count(*) FROM public.${table};" 2>/dev/null || echo "n/a")"
  printf '%-14s %s\n' "$table" "$count"
done

echo
echo "=== full public-schema backup ==="
mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$BACKUP_DIR/supabase_public_${stamp}.dump"

docker run --rm --network host \
  -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGSSLMODE \
  "postgres:${major}" \
  pg_dump -Fc --schema=public --no-owner --no-privileges > "$file"

pg_restore --list "$file" >/dev/null
echo "backup: $file ($(du -h "$file" | awk '{print $1}'))"
