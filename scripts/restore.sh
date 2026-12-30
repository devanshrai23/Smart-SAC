#!/bin/sh
# Replace the Docker stack's database with a backup: scripts/restore.sh backups/smart-sac-....dump
# Everything saved after that backup is lost. If the restore fails, the database stays as it was.
set -eu
[ -f "${1:-}" ] || { echo "Usage: scripts/restore.sh <file.dump>" >&2; exit 1; }
file=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
cd "$(dirname "$0")/.."

if [ "${2:-}" != "--yes" ]; then
  printf 'This replaces the whole database with %s. Type "restore" to go on: ' "$file"
  read -r answer
  [ "$answer" = "restore" ] || { echo "Nothing was changed."; exit 1; }
fi

docker compose stop backend
# The backend grants its own role access again when it starts
docker compose exec -T postgres pg_restore -U smartsac -d smart_sac \
  --clean --if-exists --single-transaction --no-owner --no-privileges < "$file" || {
  docker compose start backend
  echo "The restore failed; the database was not changed." >&2
  exit 1
}
docker compose up -d --wait backend
echo "Restored $file"
