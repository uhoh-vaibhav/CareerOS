#!/bin/sh
set -e

if [ "${SKIP_DB_MIGRATE:-false}" != "true" ]; then
  echo "Applying Prisma migrations..."
  npx prisma migrate deploy
fi

exec "$@"
