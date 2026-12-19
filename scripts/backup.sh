#!/usr/bin/env bash
# Dump the public schema to a custom-format file outside the Docker host.
#
# Default target: the local Docker Postgres (pixlery / app_owner).
# Set DATABASE_URL to dump a remote database with the same approach instead.
#
# pg_dump/pg_restore run inside the postgres:17 container so dump and restore
# tool versions always match the server and the migrations directory.
# (The host client is 18; avoid mixing client and server majors unnecessarily.)
#
# Usage:
#   scripts/backup.sh
#   BACKUP_DIR=/mnt/c/Users/satya/PixleryBackups scripts/backup.sh
#
# Restore (into an empty database):
#   docker compose exec -T postgres pg_restore --no-owner --no-privileges \
#     -d <target_db> < file.dump
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

BACKUP_DIR="${BACKUP_DIR:-/mnt/c/Users/satya/PixleryBackups}"
RETENTION_DAYS="${RETENTION_DAYS:-0}"   # 0 = keep everything
PREFIX="${PREFIX:-pixlery}"
TARGET_DB="${TARGET_DB:-pixlery}"
TARGET_USER="${TARGET_USER:-app_owner}"
PG_SERVICE="${PG_SERVICE:-postgres}"

command -v docker >/dev/null 2>&1 || { echo "error: docker not found" >&2; exit 1; }
command -v pg_restore >/dev/null 2>&1 || { echo "error: pg_restore not found" >&2; exit 1; }

mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$BACKUP_DIR/${PREFIX}_${stamp}.dump"

if [[ -n "${DATABASE_URL:-}" ]]; then
  docker compose exec -T "$PG_SERVICE" \
    pg_dump "$DATABASE_URL" -Fc --schema=public --no-owner --no-privileges > "$file"
else
  docker compose exec -T "$PG_SERVICE" \
    pg_dump -U "$TARGET_USER" -d "$TARGET_DB" -Fc --schema=public --no-owner --no-privileges > "$file"
fi

# A dump that pg_restore cannot list is not a usable backup.
pg_restore --list "$file" >/dev/null

size="$(du -h "$file" | awk '{print $1}')"
echo "backup: $file ($size)"

if [[ "$RETENTION_DAYS" -gt 0 ]]; then
  find "$BACKUP_DIR" -maxdepth 1 -type f -name "${PREFIX}_*.dump" \
    -mtime +"$RETENTION_DAYS" -print -delete
fi
