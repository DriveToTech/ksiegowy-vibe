# Production database migrations

Use the same immutable API image digest for the migration container and the API.
The image includes both migration histories, the Prisma CLI, and both clients
generated for Alpine. The command runs as the image's `node` user.

```sh
/bin/sh /app/apps/api/migrate-production.sh
```

Set `DATABASE_URL` to the Business PostgreSQL database and
`HOUSEHOLD_DATABASE_URL` to the separate Household PostgreSQL database. Inject
both URLs from Kubernetes Secrets. Use connection strings whose roles can apply
DDL to their respective schemas. Use the same database names and schemas for
the application and migration runner.

For the self-hosted deployment, set the following fields on the migration container
in an Argo CD PreSync Job or the API Pod's init container. Supply the actual
image digest and Secret references from the deployment.

```yaml
command: ["/bin/sh", "/app/apps/api/migrate-production.sh"]
```

Use one migration Job per release when multiple API replicas roll out together.
For a Job, use Pod `restartPolicy: Never` and `backoffLimit: 0` so a failed run
is visible for investigation. An init container gates each Pod on successful
completion and can be retried by Kubernetes. Use one migration mechanism per
rollout. See [Kubernetes init containers](https://kubernetes.io/docs/concepts/workloads/pods/init-containers/).

```mermaid
flowchart LR
    Business[Deploy Business migrations] -->|Success| Household[Deploy Household migrations]
    Household -->|Success| API[Start API]
    Business -->|Failure| Blocked[Block rollout]
    Household -->|Failure| Blocked
```

The runner validates both environment variables before applying migrations.
Prisma applies committed pending migrations in order and records them in each
database's own `_prisma_migrations` table. A second successful run has no work
to do. The first failure exits non-zero. If Household fails after Business
succeeds, Business changes remain applied. Investigate before retrying.
[Prisma CLI reference](https://www.prisma.io/docs/orm/v6/reference/prisma-cli-reference) · [Migration recovery runbook](production-migration-recovery.md)

The API connects to both databases before listening and exits with status 1
if either connection fails. After startup, use `GET /ready` as the readiness
probe. It returns HTTP 503 when either database query fails and HTTP 200 after
both recover. Use `GET /health` for liveness so a database outage does not
trigger an API restart. Readiness checks connectivity. The migration runner
gates schema deployment. [Kubernetes probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/)

## Existing data and rollout preflight

This image change packages the migration history at release candidate
`53b73a7ef3a2d8496021cc7696f1c761ce05a302` with its original SQL and checksums.
The latest Business migration renames an Advisor index and expects the
original index name. The latest Household migration adds nullable receipt
columns and indexes, preserving existing statement-import records. Older
Household migrations enforce same-household foreign keys, replace indexes
and constraints by name, and backfill automation identities and category
relationships. Pending migrations can fail on legacy rows or divergent
constraint names.

Before rollout, compare both production migration ledgers with the image's
histories. Restore current snapshots into separate isolated databases and run
the same migration command twice against those copies. Check representative
Business invoices and Household accounts, transactions, goals and statement
imports before and after the migration, and validate the previous API version
against the migrated copies if it will serve traffic during rollout. Prisma
`migrate deploy` does not detect schema drift. Use the
[migration recovery runbook](production-migration-recovery.md) for missing
history, failed migrations or unexpected schema objects.

## Verify the production image locally

```sh
docker build -f apps/api/Dockerfile -t ksiegowy-vibe/api:local .
bash scripts/smoke-api-image.sh ksiegowy-vibe/api:local
```

The same smoke test runs in CI with two disposable PostgreSQL 17 instances.
It applies and reruns the migration command, queries real tables through both
Prisma clients, and checks startup failure, migration failure, liveness and
readiness recovery during each database outage.

The API Dockerfile normalizes source file modes (`chmod -R u=rwX,go=rX`) in
the builder stage, so the image does not depend on the build host umask. CI
reproduces a restrictive umask by running `chmod -R go-rwx` on the checkout
before building. The smoke test asserts that the image runs as `node`, that
`node` can read `migrate-production.sh` and both Prisma schemas and traverse
both `migrations` directories, and that nothing under those paths is group- or
world-writable.
