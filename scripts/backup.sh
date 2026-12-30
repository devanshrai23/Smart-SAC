#!/bin/sh
# Save the Docker stack's database to backups/, or to the folder given. Copies older than 14 days are deleted.
# Run it every day (cron) and copy the file to another machine: a backup on the same disk is lost with it.
set -eu
cd "$(dirname "$0")/.."
umask 077 # the file holds students' personal data

dir=${1:-backups}
mkdir -p "$dir"
file="$dir/smart-sac-$(date +%Y%m%d-%H%M%S).dump"
trap 'rm -f "$file.part"' EXIT

docker compose exec -T postgres pg_dump -U smartsac -d smart_sac --format=custom > "$file.part"
mv "$file.part" "$file"
find "$dir" -name 'smart-sac-*.dump' -mtime +14 -delete
echo "Saved $file"
