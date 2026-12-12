#!/bin/sh
set -eu

: "${DATABASE_URL:?DATABASE_URL is required for Business migrations}"
: "${HOUSEHOLD_DATABASE_URL:?HOUSEHOLD_DATABASE_URL is required for Household migrations}"

if [ "$DATABASE_URL" = "$HOUSEHOLD_DATABASE_URL" ]; then
  echo 'Business and Household migrations require separate databases.' >&2
  exit 1
fi

prisma=/app/apps/api/node_modules/.bin/prisma
"$prisma" migrate deploy --schema=/app/apps/api/prisma/schema.prisma
exec "$prisma" migrate deploy --schema=/app/services/household/prisma/schema.prisma
