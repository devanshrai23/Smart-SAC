#!/bin/sh
set -e

# With MIGRATION_DATABASE_URL, the migrations run as the database's owner and the app as a role that can't
# change tables. Without it, DATABASE_URL does both.
owner_url="${MIGRATION_DATABASE_URL:-$DATABASE_URL}"

# Bring the database schema up to date before serving traffic
DATABASE_URL="$owner_url" npx prisma migrate deploy
if [ -n "$MIGRATION_DATABASE_URL" ]; then
  node src/db/app-role.js
fi

# Optional demo data for a fresh stack. The seed refuses to touch a database that already has accounts.
if [ "$SEED_DEMO" = "true" ]; then
  DATABASE_URL="$owner_url" node src/seed.js --allow-production || echo "Skipping demo seed (database already has data)."
fi

# The app never sees the owner's password
unset MIGRATION_DATABASE_URL owner_url
exec node src/index.js
