#!/usr/bin/env bash
set -euo pipefail

application_image_name="${1:?Pass the production API image tag or digest}"
network_name="ksiegowy-api-smoke-$$"
business_container="${network_name}-business"
household_container="${network_name}-household"
application_container="${network_name}-application"

cleanup() {
  result=$?
  if [ "$result" -ne 0 ]; then
    docker logs "$application_container" >&2 || true
    docker logs "$business_container" >&2 || true
    docker logs "$household_container" >&2 || true
  fi
  docker rm -f "$application_container" "$business_container" "$household_container" >/dev/null 2>&1 || true
  docker network rm "$network_name" >/dev/null 2>&1 || true
}
trap cleanup EXIT

wait_for_postgres() {
  local container_name="$1"
  for _ in {1..30}; do
    if [ "$(docker inspect --format='{{.State.Health.Status}}' "$container_name")" = healthy ]; then
      return 0
    fi
    sleep 2
  done
  echo "PostgreSQL did not become healthy in $container_name" >&2
  return 1
}

docker network create "$network_name" >/dev/null
for database in business household; do
  container_name="${network_name}-${database}"
  docker run --detach --name "$container_name" --network "$network_name" --network-alias "$database" \
    --env "POSTGRES_DB=$database" --env POSTGRES_USER=postgres --env POSTGRES_PASSWORD=postgres \
    --health-cmd="pg_isready -h 127.0.0.1 -U postgres -d $database" \
    --health-interval=2s --health-timeout=5s --health-retries=30 postgres:17 >/dev/null
done
wait_for_postgres "$business_container"
wait_for_postgres "$household_container"

database_environment=(
  --env 'DATABASE_URL=postgresql://postgres:postgres@business:5432/business?connect_timeout=3'
  --env 'HOUSEHOLD_DATABASE_URL=postgresql://postgres:postgres@household:5432/household?connect_timeout=3'
)
application_environment=(
  --env JWT_SECRET=ci-smoke-access-secret
  --env JWT_REFRESH_SECRET=ci-smoke-refresh-secret
  --env CORS_ORIGIN=http://localhost:3000
)

# Image file modes must not depend on the build umask: the runtime user (node) must read these.
docker run --rm "$application_image_name" sh -ec '
  test "$(id -un)" = node
  test -r /app/apps/api/migrate-production.sh
  test -r /app/apps/api/prisma/schema.prisma
  test -x /app/apps/api/prisma/migrations
  test -r /app/services/household/prisma/schema.prisma
  test -x /app/services/household/prisma/migrations
  writable_paths="$(find /app/apps/api/prisma /app/services/household/prisma /app/apps/api/migrate-production.sh -perm /022)"
  test -z "$writable_paths"
'

migrate() {
  docker run --rm --network "$network_name" "${database_environment[@]}" \
    "$application_image_name" /bin/sh /app/apps/api/migrate-production.sh
}

migrate
migration_retry_output="$(migrate)"
printf '%s\n' "$migration_retry_output"
test "$(printf '%s\n' "$migration_retry_output" | grep -c 'No pending migrations to apply')" -eq 2

docker run --rm --network "$network_name" "${database_environment[@]}" "$application_image_name" node -e '
  const business = new (require("@prisma/client").PrismaClient)();
  const household = new (require("@ksiegowy/household-service").PrismaClient)();
  Promise.all([business.company.count(), household.household.count()])
    .finally(() => Promise.all([business.$disconnect(), household.$disconnect()]))
    .catch((error) => { console.error(error); process.exitCode = 1; });
'

# packages/types/dist imports zod at runtime; fails if the runner misses packages/types/node_modules.
docker run --rm "$application_image_name" node -e '
  require("@ksiegowy/types").authUserSchema.parse({ id: "user", email: "user@example.com", name: null, avatarUrl: null });
'

docker run --detach --name "$application_container" --network "$network_name" \
  --publish 127.0.0.1::3001 "${database_environment[@]}" "${application_environment[@]}" \
  "$application_image_name" >/dev/null
application_address="http://$(docker port "$application_container" 3001/tcp)"

wait_for_readiness() {
  local expected_status="$1"
  for _ in {1..30}; do
    if [ "$(curl --silent --max-time 5 --output /dev/null --write-out '%{http_code}' "$application_address/ready")" = "$expected_status" ]; then
      return 0
    fi
    if [ "$(docker inspect --format='{{.State.Running}}' "$application_container")" != true ]; then
      break
    fi
    sleep 2
  done
  echo "API readiness did not return HTTP $expected_status" >&2
  return 1
}

wait_for_readiness 200
for container_name in "$business_container" "$household_container"; do
  docker stop "$container_name" >/dev/null
  wait_for_readiness 503
  curl --fail --silent --show-error --max-time 5 "$application_address/health"

  migration_status=0
  migrate || migration_status=$?
  test "$migration_status" -eq 1

  startup_status=0
  docker run --rm --network "$network_name" "${database_environment[@]}" "${application_environment[@]}" \
    "$application_image_name" timeout 30 node dist/main.js || startup_status=$?
  test "$startup_status" -eq 1

  docker start "$container_name" >/dev/null
  wait_for_postgres "$container_name"
  wait_for_readiness 200
done
echo 'API image passed dual-database migration, connectivity, startup, and readiness checks.'
