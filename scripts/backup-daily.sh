#!/usr/bin/env bash
# Daily backup wrapper for Windows Task Scheduler.
#
# Scheduled task runs:
#   wsl.exe -d Ubuntu -u root -- bash /usr/local/bin/pixlery-backup.sh
# where /usr/local/bin/pixlery-backup.sh is a symlink to this file.
#
# Starts the Docker daemon if WSL just booted, then runs scripts/backup.sh and
# appends everything to backup.log next to the dumps.
set -euo pipefail

LOG_DIR="${LOG_DIR:-/mnt/c/Users/satya/PixleryBackups}"
PROJECT_DIR="${PROJECT_DIR:-/mnt/c/Users/satya/Downloads/webDev Project/Pinterest Clone project}"

mkdir -p "$LOG_DIR"
exec >>"$LOG_DIR/backup.log" 2>&1

echo "=== $(date -u +%Y-%m-%dT%H:%M:%SZ) scheduled backup ==="

if command -v systemctl >/dev/null 2>&1; then
  systemctl start docker >/dev/null 2>&1 || true
fi

docker_ready=0
for _ in $(seq 1 60); do
  if docker info >/dev/null 2>&1; then docker_ready=1; break; fi
  sleep 1
done
if [[ "$docker_ready" != "1" ]]; then
  echo "error: Docker daemon did not become ready" >&2
  exit 1
fi

cd "$PROJECT_DIR"
bash scripts/backup.sh

echo "=== done $(date -u +%Y-%m-%dT%H:%M:%SZ) ==="
