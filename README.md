# ksiegowy-vibe

A self-hosted, multi-company Polish VAT accounting platform with KSeF (Krajowy System e-Faktur) integration.

## Disclaimer

This software is provided as-is and does not constitute legal, tax, accounting, or compliance advice. The project creator and maintainer do not accept responsibility for financial loss, tax, accounting, legal, reporting, or formal/compliance consequences, including penalties, interest, or filing mistakes, caused by software defects, misuse, or incorrect output, especially where Polish law or regulatory obligations apply. Users must verify all results independently and consult qualified legal, tax, or accounting professionals before relying on the software for decisions, filings, or statutory compliance.

## Documentation

Private design reference files stay on the developer's machine and are excluded from Git.

| Document | Description |
|----------|-------------|
| [Architecture](docs/architecture.md) | C4 diagrams (context, containers, components) and flow diagrams for key workflows |
| [Development Run Modes](docs/development-run-modes.md) | Supported development setups, exact startup commands, env expectations, and PostgreSQL backup artifact-path caveat |
| [Infrastructure](docs/infrastructure.md) | Docker setup, CI/CD pipelines, environment variables, data persistence, and deployment checklist |
| [Google Drive Backup Setup](docs/google-drive-backup-setup.md) | How to create Google OAuth credentials for Google Drive backup |
| [Data Model](docs/data-model.md) | Database schema, entity relationship diagram, enumerations, and design notes |
| [Dashboard Summary](docs/specs/dashboard-summary.md) | Environment-aware dashboard read model, aggregation semantics, and verification |
| [Mobile-first UX Remediation](docs/specs/mobile-first-remediation.md) | Mobile interaction tokens, shell/navigation contracts, secure KSeF switching, component states, and regression matrix |
| [Household Mode (Personal Budgeting)](docs/household-mode.md) | Backend spec for the household bounded context: account visibility, categorization rules, three-step statement import and receipt retention, envelopes, commitment cron flow |
| [Household Frontend Notes](docs/specs/household-frontend.md) | Household frontend interaction (including the statement import flow), validation, accessibility, and error-state behavior |
| [Environment Context Switcher Plan](spec/environment-context-switcher-plan.md) | Implementation plan and ticket backlog for user-scoped `TEST` / `PRODUCTION` KSeF context switching |
| [Tax Advisor](docs/specs/tax-advisor.md) | Embedded provider setup, AI-reviewed-source contract, subscription connector/OAuth deployment, and current release limits |
| [Tax Advisor Connection UX](docs/specs/tax-advisor-connection-ux.md) | Settings → Doradca behavior, implemented four-state blocked dock/sheet, chosen visual reference and remaining app-level visual sign-off |
| [Tax Advisor Blocked-Entry Reference](docs/specs/tax-advisor-blocked-entry-reference.html) | One Aurora HTML/CSS template for four blockers in both themes at desktop/mobile sizes; serve the repository root to open the 16 variant links in the implementation plan |
| [Tax Advisor Implementation Plan](spec/tax-advisor-implementation-plan.md) | Advisor delivery/release gates and decision-gated customer journey with Aurora-versus-Stitch coverage, design polish, and pixel-perfect visual QA protocol |
| [Advisor Rollout Runbook](docs/advisor-rollout-runbook.md) | Operator steps for advisor migrations, `ADVISOR_*` variables, SSE proxy settings, tax corpus mounting, Ollama placement, OAuth issuer checklist, staged rollout and rollback |
| [PostgreSQL Restore Runbook](docs/restore-postgresql.md) | Initial restore procedure for PostgreSQL logical backups |
| [Production Migration Recovery](docs/production-migration-recovery.md) | Clone-first recovery for failed Prisma migrations and migration-history drift |
| [File Restore Runbook](docs/restore-files.md) | Restore procedure for company Google Drive and platform iCloud file backups |
| [Backup Restore Drill](docs/backup-restore-drill.md) | Repeatable restore drill steps with evidence capture |
| [Demo Screenshots](docs/screenshots/README.md) | Synthetic mock-API fixture and commands for safe UI screenshot capture |

## Features

- **Advisor (opt-in)** — Read-only company-record explanations, desktop/mobile chat, a full `/dashboard/advisor` page (history column plus an on-demand "Podsumowanie okresu" card that only prepares the question), private history and encrypted API-key connections for OpenRouter, OpenAI API, Anthropic API or operator-hosted Ollama. ChatGPT/Claude subscriptions are used in their own apps through a separately configured OAuth/MCP connector; users sign in there, while Księgowy Vibe only grants scoped read access. Embedded chat always uses separate API billing. Out-of-scope questions (PIT/CIT/ZUS, legal opinions, filing) get a `declined` answer, deterministically and without a paid model call when the wording is unambiguous. Tax answers require an operator-supplied AI-reviewed source corpus for the selected month (AI review only, never qualified human review; tax answers carry an AI disclaimer) (the composer explains when a month has none); viewers can disconnect or revoke but cannot save connections or grant access; real provider/connector acceptance remains a release gate. See [setup and limitations](docs/specs/tax-advisor.md).
  Blocked entry shows the highest-priority operator/company/provider/connection reason in the desktop dock or mobile sheet with a disabled composer; only the user's Settings action navigates, and every Settings visit opens in embedded Mode A.
  Contractor Explain carries the selected contractor and month; dashboard and document lists show at most one evidence-linked, dismissible advisor insight per view. Dismissals persist per membership, KSeF environment and insight version. Contractor payment figures are current cumulative invoice values, not historical month-end balances.
  Tax-source deployment is opt-in: mount only a corpus produced by the offline AI review runner (`pnpm --filter @ksiegowy/api advisor:review-sources`, `ADVISOR_REVIEW_*` variables, 30-day expiry) using `docker-compose.advisor-sources.yml`; the repository's draft corpus is deliberately rejected by the API loader. See [AI review runner](docs/specs/tax-advisor-corpus/README.md#ai-review-runner).

- **KSeF Integration** — Submit VAT invoices and sync incoming invoices from the National e-Invoice System (FA(3) XML generation, XSD validation, session management, offline queue with retry; KSeF always receives the exact XML archived at issuance)
- **KSeF Environment Context** — Per-user `TEST` / `PRODUCTION` environment context with separate credentials, sessions, invoice visibility, invoice KSeF state, and direct PDF/file access per environment. The shell shows a passive environment indicator; context changes stay in the dedicated settings flow. Token presence is exposed without token values so KSeF actions can fail closed. See the [implementation plan](spec/environment-context-switcher-plan.md) and [data model docs](docs/data-model.md#environment-aware-ksef-operating-model) for details.
- **Invoice Management** — Full lifecycle: draft → issue → PDF/XML generation → KSeF submission, including KOR correction invoices linked to accepted KSeF originals, with support for formal corrections such as invoice-number fixes and catalogue-based line-item selection
- **Incoming Invoices** — Upload PDFs/images with OCR, or sync directly from KSeF; review & confirm
- **Multi-company Support** — Manage multiple VAT entities with role-based access (Admin / Accountant / Viewer)
- **Contractor Management** — Buyer/seller database with NIP lookup (GUS API)
- **VAT Reporting** — VAT register with CSV export
- **Reports & JPK** — UI placeholder; report generation and JPK_V7M submission are not available yet
- **Backup** — Platform-managed PostgreSQL + iCloud backup, plus company-admin Google Drive backup policy (manual, invoice-issued trigger, daily/weekly schedule via host cron one-shot job)
- **Authentication** — Google OAuth2 with short-lived access tokens, refresh tokens, and httpOnly cookies
- **Personal Mode (Household Budgeting)** — Multi-user household ledger with signed transactions, atomic account transfers, shared/private visibility, computed budget envelopes, commitments, savings goals, manual investment positions with owner-scoped immutable journals, visible portfolio allocation/drift, and canonical household reports with bounded direct CSV/PDF export. Backed by `@ksiegowy/household-service` and its own database. See the [household backend reference](docs/household-mode.md), [data model](docs/data-model.md#household-data-model-personal-mode), and [frontend notes](docs/specs/household-frontend.md).

## Tech Stack

| Layer | Technology |
|-------|-----------|
| API | Fastify 5 + TypeScript (Node.js 24 LTS) |
| Frontend | Next.js 16 + React 19 (App Router) |
| Database | PostgreSQL 17 + Prisma 6 |
| File Storage | Local filesystem (`./storage/`) |
| Auth | Google OAuth2 + JWT |
| OCR | Poppler native PDF text extraction + Tesseract (local, Polish) + OpenRouter API (vision LLM fallback) |
| PDF Generation | Puppeteer |
| XML | xmlbuilder2 + libxmljs2 (XSD validation) |
| Email | Resend (optional) |
| Scheduling | node-cron (API iCloud + KSeF retry) + host cron (PostgreSQL + scheduled company Google Drive one-shot jobs) |
| Monorepo | pnpm workspaces |

## Monorepo Workflow

- This repository is a `pnpm` workspace monorepo. Use `pnpm` for root-level and package-scoped commands.
- Run commands for a single package with `pnpm --filter <package-name> ...`, for example `pnpm --filter @ksiegowy/api test`.
- Package scripts are defined in each workspace package such as `apps/api/package.json`, `apps/web/package.json`, `packages/*/package.json`, and `services/*/package.json`.
- `services/*` holds framework-agnostic domain/business-logic packages (one per bounded context, e.g. `@ksiegowy/household-service`) — no Fastify import, consumed by `apps/api` as a thin HTTP layer. Distinct from `packages/*` (generic cross-cutting utilities).

### Shared API DTOs

API request/response contracts live in `packages/types/src/<domain>.ts` as a Zod schema plus its inferred type (for example `authMeResponseSchema` and `AuthMeResponse` in `auth.ts`). To add one: write the schema with `z.object` (never `.strict()` on responses; dates and decimals as `z.string()`), export `type <Name> = z.infer<typeof <name>Schema>`, re-export the file from `packages/types/src/index.ts` (for the API), add a test next to it, and in `apps/web` import it as `@ksiegowy/types/<domain>` (not the barrel; keep DTO files free of sibling imports, Turbopack cannot resolve their `.js` specifiers) and pass the schema as the third argument of `apiFetch`/`clientFetch`. A mismatching payload throws `ApiClientError` with code `RESPONSE_CONTRACT_VIOLATION`. For `/auth/me` and `/companies` the session loader lets it reach an error boundary instead of redirecting to login. Covered so far: auth, companies, contractors, service templates, members, household mode (`household*.ts`), outgoing invoices and the dashboard (`outgoing-invoice.ts`), incoming invoices (`incoming-invoice.ts`) and KSeF submissions (`ksef-submission.ts`). Company backup DTOs (`company-backup.ts`) are plain types without runtime schemas. `packages/types` is source-only for the web app (`transpilePackages` + tsconfig path, no `dist/`). Flow and roadmap: [docs/architecture.md](docs/architecture.md#shared-api-contracts-dtos).

## Project Structure

```
ksiegowy-vibe/
├── apps/
│   ├── api/              # Fastify REST API (port 3001)
│   │   └── prisma/       # Schema & migrations
│   └── web/              # Next.js frontend (port 3000)
├── packages/
│   ├── types/            # Shared types + Zod API DTOs (source-only for web)
│   ├── shared-utils/     # Utility functions
│   ├── ksef-client/      # KSeF HTTP client (OpenAPI contract tests: see its README)
│   ├── fa3-xml/          # FA(3) XML builder, parser + XSD validation
│   └── pdf-templates/    # HTML → PDF templates (Puppeteer)
├── scripts/              # DB seeding, KSeF CLI
├── ops/backup/           # PostgreSQL one-shot backup container + script
├── storage/              # Local file storage (gitignored)
├── backups/              # Local PostgreSQL backup artifacts (gitignored)
├── apps/api/Dockerfile   # API container (Node 24, Poppler, Tesseract)
├── apps/web/Dockerfile   # Web container (Next.js standalone)
├── docker-compose.yml    # Full stack: API + Web + PostgreSQL 17 + Adminer
├── .dockerignore
└── PLAN.md               # Implementation roadmap
```

## Error response contract

Every API error has the shape `{ statusCode, error, message, code? }`. It is produced by the global handler in `apps/api/src/plugins/error-handler.ts` (flow in `docs/architecture.md`, "API Error Flow").

- 4xx errors from Fastify validation and `httpErrors` pass through unchanged.
- `InvoiceDomainError` carries a stable `code` and its status comes from one map in `apps/api/src/lib/invoice-domain-error.ts`. Codes: `COMPANY_NOT_FOUND`, `INVOICE_NOT_FOUND`, `INVOICE_NOT_DRAFT`, `INVOICE_ISSUANCE_IN_PROGRESS`, `INVOICE_ISSUANCE_STALE`, `INVOICE_ISSUANCE_ARTIFACTS_MISSING`, `INVOICE_MISSING_LINES`, `INVOICE_MISSING_CONTRACTOR`, `INVOICE_BUYER_NIP_INVALID`, `KOR_REFERENCE_MISSING`, `CORRECTION_INPUT_INVALID`, `CORRECTION_NUMBER_MUST_DIFFER`, `KSEF_REFERENCE_NOT_ACCEPTED`, `INVOICE_NOT_ACCEPTED_BY_KSEF` (not exposed in the response), `KSEF_TOKEN_MISSING`, `INVOICE_SNAPSHOT_INCOMPLETE`, `INVOICE_XML_INVALID`, `INVOICE_TOTALS_MISMATCH`, `KSEF_SUBMISSION_FAILED`, `KSEF_RECONCILIATION_FAILED`, `KSEF_STATUS_POLL_FAILED`.
- Other typed errors: `KSEF_SUBMISSION_CONFLICT` and `KSEF_MANUAL_RECONCILIATION_REQUIRED` (409), `ISSUED_INVOICE_XML_UNAVAILABLE` (409), `STORED_FILE_INTEGRITY` (500), rate limits (429, `Retry-After`).
- A `KsefClientError` becomes 502, or 504 when there was no HTTP response; only its summary sentence is returned, while `environment`, endpoint URL, `details` and cause are logged. Untyped failures in the KSeF submit/reconcile/poll routes return a fixed `KSeF ... failed` text.
- A 5xx passes through only when a route authored it with `fastify.httpErrors` (a foreign error carrying a status cannot spoof this). Known remaining raw-message 5xx and status-by-message mappings are tracked for #35 PR 2.
- Unknown errors are logged and answered with `500 { message: "Internal server error" }`; the raw message is never exposed.
- The web app matches some messages by substring (`InvoiceActions.tsx`); `apps/api/src/lib/web-error-message-contract.test.ts` guards them.

## Frontend Design System

The visual system is **Aurora Solid** — opaque layered surfaces, no `blur()`/`backdrop-filter`, one shadow per page frame, Sora + IBM Plex Mono typography. Tokens live as CSS custom properties in `apps/web/src/app/globals.css` and are exposed to Tailwind v4 via `@theme inline`.

Source of truth: **`spec/aurora-solid-redesign-plan.md`** (completed redesign plus 2026 live-Stitch production-alignment audit) and **`docs/specs/aurora-solid-tokens.md`** (implemented theme tokens and historical design decisions). The live Stitch project has a separate generic theme; verify its individual screenshots before changing Aurora tokens. `spec/stitch-ui-implementation-plan.md` and `spec/ui/00-06` describe the previous "Aeon Ethereal" system and are superseded historical record.

- The web app uses the themed SVG wordmarks from `apps/web/src/components/brand/assets/` in the app and onboarding headers, the stacked lockup on the login panel, and the SVG mark as the favicon.
- The 60px chrome bar is the sole global brand anchor and contains company, KSeF, theme, and session context.
- The 226px desktop rail contains navigation plus contextual status widgets (JPK_V7M filing deadline, rejected-invoice count); page actions live beside the content they affect.
- Light mode is the default, with an explicit dark preference stored locally in the browser. Both themes are held to WCAG AA on text and interactive boundaries.
- Mobile uses the redesign's 90px persistent bottom navigation: Start, Zakupy, the tax-advisor trigger, Sprzedaż, and Więcej. The shell reserves the bar and safe-area inset so content and focused controls are not covered while scrolling. Advisor access depends on company/operator configuration and reviewed-source availability.
- Mobile retains persistent bottom navigation in a reserved shell region and scrollable main content, so content and focused controls are not covered while scrolling; household navigation keeps every item at a practical 44px touch target and preserves the central `Dodaj płatność` action.

## Web Route Protection

`apps/web/src/proxy.ts` is the only request interceptor (Next.js 16 `proxy` convention). It must live in `src/`, next to `app/`; a file in `apps/web/` is silently ignored.

```mermaid
flowchart LR
  Request --> Section{Path}
  Section -->|/dashboard| Cookie{auth_token or refresh_token?}
  Cookie -->|no| Login[307 /login?next=path]
  Cookie -->|yes| Mode[set active_mode cookie]
  Section -->|/household| Mode
  Mode --> Layout[layout: requireAuthSession validates or refreshes]
```

The `next` parameter is user-controlled. `/login` and `/api/session/refresh` must pass it through `resolveRedirectDestination()` (`apps/web/src/lib/redirect-destination.ts`), which accepts only same-origin paths starting with `/`; anything else falls back to the default landing path.

### Origin guard and server-side API calls

The API's mutation origin guard (`apps/api/src/plugins/mutation-origin-guard.ts`) rejects any cookie-authenticated `POST`/`PUT`/`PATCH`/`DELETE` whose `Origin` is not exactly `CORS_ORIGIN`, including a missing `Origin`. Browsers always send it; Node `fetch` on the web server does not. Every server-side call from `apps/web` that forwards the session therefore builds its headers with `forwardedSessionHeaders()` (`apps/web/src/lib/api-base.ts`), which adds `Origin: <APP_URL origin>` next to the session cookies. `APP_URL` must equal the API's `CORS_ORIGIN`.

```mermaid
sequenceDiagram
  participant Browser
  participant Web as Web route handler
  participant API
  Browser->>Web: GET /api/session/refresh (session cookies)
  Web->>API: POST /auth/refresh, Cookie + Origin: APP_URL
  API-->>Web: 200 + Set-Cookie (guard passes)
  Web-->>Browser: 307 to validated next + Set-Cookie
```

The web handlers do not turn this into a CSRF bypass:

- `POST /api/session/logout` repeats the guard: it answers `403` unless the browser's `Origin` equals `APP_URL`.
- `GET /api/session/refresh` only re-issues the caller's own stateless JWTs and redirects to a `resolveRedirectDestination()` path. It also answers `403` to a navigation with `Sec-Fetch-Site: cross-site` (same-origin, same-site, `none` and a missing header are allowed). It clears the session cookies only when the API answers `401`; on an API outage (5xx or network error) it keeps them and sends the browser to `/login?next=...`.
- No other route handler or server action forwards a mutation; server components only read. A new one that does must verify the incoming request's `Origin` against `webOrigin()` before calling the API.
- All web redirects (`proxy.ts`, refresh, logout) are built from `webOrigin()`, never from `request.url`, which behind a reverse proxy or in a container holds an internal host.
- `APP_URL` is required when the web runs with `NODE_ENV=production`: `src/instrumentation.ts` fails startup when it is missing or not an absolute http(s) URL. The API refuses to start when `APP_URL` is set and its origin differs from `CORS_ORIGIN`.

## First-Run Flow

A signed-in user with no company is redirected from `/dashboard` into the onboarding wizard at `/onboarding`, rather than seeing an empty dashboard:

1. **Account** — already satisfied by sign-in.
2. **Company data** — NIP register lookup (`GET /companies/lookup`) then create (`POST /companies`).
3. **KSeF connection** — token per environment (`PATCH /companies/:id/ksef-settings`).
4. **Invite your accountant** — optional (`POST /companies/:companyId/invites`); no email is sent, so the UI surfaces a copyable invite link.

Progress is not stored separately — the wizard resumes by deriving the first incomplete step from the session and the company record, so "Save and finish later" is simply a link back to `/dashboard`. **Production blocker:** the optional accountant invitation currently generates `/invite/{token}` without a browser route to accept it; do not offer invitations to real recipients until an acceptance journey is shipped and verified.

## Prerequisites

### Local development (pnpm)
- Node.js 24 LTS
- pnpm 12.5.1 (pinned in the root `package.json`)
- Install scripts are explicitly reviewed in `pnpm-workspace.yaml`.
- Docker (for PostgreSQL)
- Poppler (`brew install poppler` / `apt-get install poppler-utils`)
- Tesseract with Polish pack (`brew install tesseract tesseract-lang` / `apt-get install tesseract-ocr tesseract-ocr-pol`)
- Google OAuth2 credentials

### Fully containerised
- Docker + Docker Compose
- Google OAuth2 credentials

## Security verification

Dependency policy checks and production image checks use the same lockfile and
runtime build inputs as deployment:

```bash
pnpm audit --audit-level=high
docker build -t ksiegowy-vibepl-api:security -f apps/api/Dockerfile .
docker build -t ksiegowy-vibepl-web:security -f apps/web/Dockerfile .
docker run --rm -v /var/run/docker.sock:/var/run/docker.sock \
  -v trivy-cache:/root/.cache aquasec/trivy:0.76.2 image \
  --scanners vuln --severity HIGH,CRITICAL ksiegowy-vibepl-api:security
```

The final images contain production dependencies only. The API image keeps the
Prisma CLI in production dependencies because the deployment migration Job
runs `prisma migrate deploy` from that image. The API image uses Node.js 24 on
Alpine, while the web image uses Node.js 24 on Alpine; both runtime layers
upgrade the base distribution packages during the build.
Their dependency-install stages expose the optional `NODE_USE_ENV_PROXY`
build argument to Node.js so Corepack and pnpm can use the proxy provided to
Docker builds.
The API production-dependency stage runs `prisma generate` for both schemas on Alpine so the
generated client and musl query engine stay in the same dependency tree used
by the runner. The runner also preserves the PDF-template workspace's
production dependencies for Puppeteer-based PDF generation.
The [November 2026 dependency remediation](docs/specs/security-vulnerability-remediation.md#november-2026-release-dependency-remediation) records patched versions and verification for the blocked release revision.
The [December 2026 audit remediation](docs/specs/security-vulnerability-remediation.md#december-2026-critical-audit-remediation) covers high and critical findings in production and development dependencies across the pnpm workspace.

Promotion requires scanning both final images with a current Trivy database and
recording their immutable image digests. Current scan evidence and any release
blockers are maintained in [the security remediation specification](docs/specs/security-vulnerability-remediation.md).

## Getting Started

For supported development setups, see [Development Run Modes](docs/development-run-modes.md). It covers:

- full Docker runtime
- full local app runtime with PostgreSQL in Docker
- local web with API + PostgreSQL in Docker
- the local `POSTGRESQL_BACKUP_ARTIFACTS_PATH` caveat for PostgreSQL backup freshness status

### Option A — Fully containerised (recommended)

Runs API, web frontend, and database inside Docker. Poppler and Tesseract are included in the API image — no local installation needed. To build the API image without Tesseract, set `API_INSTALL_TESSERACT=false` (in `.env` or inline: `API_INSTALL_TESSERACT=false docker compose up --build`); OCR then falls back to the OpenRouter vision LLM, so `OPENROUTER_API_KEY` is required. See [Infrastructure](docs/infrastructure.md#api--appsapidockerfile).

#### 1. Clone and configure environment

```bash
git clone <repo-url>
cd ksiegowy-vibe
cp .env.example .env
```

Fill in the required variables in `.env` (see [Environment Variables](#environment-variables)). The `DATABASE_URL` is overridden automatically by Docker Compose to point at the postgres container.

#### 2. Build and start all services

```bash
docker compose up --build
```

On first run this builds both Docker images (takes a few minutes). Subsequent starts are fast.

#### 3. Run database migrations

```bash
pnpm --filter @ksiegowy/api exec prisma migrate deploy --schema prisma/schema.prisma
pnpm --filter @ksiegowy/household-service exec prisma migrate deploy --schema prisma/schema.prisma
```

#### 4. (Optional) Seed initial data

```bash
pnpm db:seed
```

See [Seed Scripts](#seed-scripts) for available options including KSeF test data.

Services:
- Web: http://localhost:3000
- API: http://localhost:3001
- Adminer (DB GUI): http://localhost:8080 *(start with `docker compose --profile tools up`)*

#### Useful container commands

```bash
# Start in background
docker compose up -d --build

# View API logs
docker compose logs -f api

# Rebuild a single service after code changes
docker compose up --build api

# Stop all services
docker compose down

# Stop and remove all data volumes
docker compose down -v
```

---

### Option B — Local development (pnpm)

#### 1. Clone and install dependencies

```bash
git clone <repo-url>
cd ksiegowy-vibe
pnpm install
```

#### 2. Start the database

```bash
docker compose up -d postgres
docker compose --profile tools up -d      # + Adminer GUI (optional)
```

#### 3. Configure environment

```bash
cp .env.example .env
```

Fill in the required variables (see [Environment Variables](#environment-variables)).

If you run the API locally, set `POSTGRESQL_BACKUP_ARTIFACTS_PATH` to an absolute path pointing at repo `backups/postgresql` (see [Development Run Modes](docs/development-run-modes.md)). Using the default relative path can make PostgreSQL backup status appear unavailable.

#### 4. Run migrations and seed

```bash
pnpm db:migrate:company
pnpm db:migrate:household
pnpm db:seed
```

`pnpm db:migrate` remains available as a shorthand that runs both local
development migrations sequentially. These root commands load `.env` without
printing its values and use Prisma `migrate dev`; production and release jobs
must run `prisma migrate deploy` separately for the company and household
databases, as shown in the containerised setup above.

Prisma Studio is long-running, so open each database with a separate command:

```bash
pnpm db:studio:company    # Business database
pnpm db:studio:household  # Household database
```

`pnpm db:studio` remains a backward-compatible alias for company Studio.

See [Seed Scripts](#seed-scripts) for available options including KSeF test data.

#### 5. Start development

```bash
pnpm dev
```

- API: http://localhost:3001
- Web: http://localhost:3000
- Adminer (DB GUI): http://localhost:8080 *(requires `--profile tools`)*

## Environment Variables

### Required

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | Business PostgreSQL connection string (needs `connection_limit=10` or more, see [cron connection use](#in-process-cron-jobs-and-multi-replica-locking)) for `apps/api/prisma/schema.prisma` |
| `HOUSEHOLD_DATABASE_URL` | Household (personal mode) PostgreSQL connection string (same `connection_limit` requirement) — separate database, read by `@ksiegowy/household-service` |
| `GOOGLE_CLIENT_ID` | Google OAuth2 client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth2 client secret |
| `GOOGLE_REDIRECT_URI` | Google OAuth2 redirect URI (e.g. `http://localhost:3001/auth/google/callback`) |
| `JWT_SECRET` | Access token signing secret |
| `JWT_REFRESH_SECRET` | Refresh token signing secret |
| `ENCRYPTION_KEY` | AES encryption key for KSeF tokens and backup credentials |

### Optional

| Variable | Description |
|----------|-------------|
| `POSTGRES_HOST_PORT` | Host port for the Docker PostgreSQL service; defaults to `5432`, while the container remains on `5432` |
| `OPENROUTER_API_KEY` | Required for incoming invoice OCR |
| `GDRIVE_CLIENT_ID` | Google Drive backup |
| `GDRIVE_CLIENT_SECRET` | Google Drive backup |
| `GDRIVE_REDIRECT_URI` | Google Drive backup OAuth callback URL, including any public API path prefix |
| `RESEND_API_KEY` | Email PDF delivery |
| `GUS_API_KEY` | NIP lookup via GUS API |
| `STORAGE_BASE_PATH` | File storage path (default: `./storage`) |
| `ICLOUD_BACKUP_PATH` | iCloud backup (macOS only) |
| `ICLOUD_RCLONE_REMOTE` | rclone remote name used for iCloud backup on Linux/VPS |
| `ICLOUD_RCLONE_DEST` | Destination path on `ICLOUD_RCLONE_REMOTE` for iCloud backups |
| `DB_BACKUP_ENABLED` | Enable one-shot PostgreSQL backup container job (`true`/`false`) |
| `DB_BACKUP_ENVIRONMENT_NAME` | Environment tag used in backup artifact names (e.g. `production`) |
| `DB_BACKUP_RETENTION_DAYS` | Remote retention window for PostgreSQL artifacts |
| `DB_BACKUP_DATABASE_LABEL` | PostgreSQL backup selector (default: `all`): `all`, `business` (company database), or `household`; each selected database is backed up in full |
| `DB_BACKUP_LOCAL_RETENTION_DAYS` | Local retention window for selected PostgreSQL artifacts in `./backups/postgresql` (default: `14`) |
| `DB_BACKUP_POSTGRES_READY_TIMEOUT_SECONDS` | How long backup job waits for PostgreSQL readiness before failing |
| `BACKUP_DESTINATION_ROOT` | Optional canonical remote backup root shared by Google Drive file backups and PostgreSQL remote publishing; set it to opt in PostgreSQL remote publishing to `<root>/postgresql/<environment>/...` |
| `DB_BACKUP_REMOTE_BASE_PATH` | Legacy PostgreSQL remote base path used only when `BACKUP_DESTINATION_ROOT` is unset |
| `DB_BACKUP_REMOTE_PRIMARY_NAME` | Primary rclone remote name for PostgreSQL backups |
| `DB_BACKUP_REMOTE_SECONDARY_NAME` | Secondary rclone remote name for PostgreSQL backups |
| `DB_BACKUP_RCLONE_CONFIG_PATH` | Absolute host path to source `rclone.conf` mounted read-only in remote mode; backup container seeds a writable runtime copy from it (leave empty in local-only mode) |
| `POSTGRESQL_BACKUP_ARTIFACTS_PATH` | Path used by API freshness checks to read local PostgreSQL artifacts; for local API runtime use an absolute path to repo `backups/postgresql` |
| `BACKUP_FRESHNESS_ENABLED` | Enable one-shot freshness verification service |
| `BACKUP_FRESHNESS_REQUIRE_POSTGRESQL_BACKUP` | Requirement mode (`true`/`false`/`auto`) for PostgreSQL backup freshness |
| `BACKUP_FRESHNESS_REQUIRE_GDRIVE_BACKUP` | Requirement mode (`true`/`false`/`auto`) for Google Drive file backup freshness |
| `BACKUP_FRESHNESS_REQUIRE_ICLOUD_BACKUP` | Requirement mode (`true`/`false`/`auto`) for iCloud file backup freshness |
| `BACKUP_FRESHNESS_POSTGRESQL_MAX_AGE_HOURS` | Max allowed age for latest PostgreSQL artifact |
| `BACKUP_FRESHNESS_GDRIVE_MAX_AGE_HOURS` | Max allowed age for latest successful Google Drive `BackupRun` |
| `BACKUP_FRESHNESS_ICLOUD_MAX_AGE_HOURS` | Max allowed age for latest successful iCloud `BackupRun` |
| `NEXT_PUBLIC_API_URL` | API base URL for the web frontend (default: `http://localhost:3001`) |
| `PUPPETEER_EXECUTABLE_PATH` | `/usr/bin/chromium` in the API image; use a local Chrome/Chromium path for local development |
| `CORS_ORIGIN` | The one browser origin the API accepts for CORS and for cookie-authenticated mutations; must equal the web `APP_URL` origin |
| `APP_URL` | Public web origin, set on both web and API and equal to `CORS_ORIGIN` (https in production). The web server sends it as `Origin` on its own calls to the API and builds every redirect from it (see [Web Route Protection](#web-route-protection)). Required in production: the web refuses to start without it, and the API refuses to start when it differs from `CORS_ORIGIN` |

## PostgreSQL Backup Job (first slice)

This repository now includes a dedicated one-shot Docker Compose service named `backup-postgres` that runs outside the API process.

It runs only as its own manual or externally scheduled job. Starting Docker Compose does not trigger it, and `POST /companies/:companyId/backup-policy/run` does not trigger it. To create PostgreSQL backups, run `docker compose --profile backup run --rm backup-postgres` or schedule that command externally.

- API still runs daily iCloud backup cron and hourly KSeF retry cron. The platform iCloud backup runs only via this cron; there is no HTTP route to trigger it or to read platform-wide backup status (use `GET /companies/:companyId/backup-status` per company).
- PostgreSQL artifacts are written to `./backups/postgresql` (not `./storage`).
- In Docker Compose runtime, the API mounts `./backups/postgresql` read-only and reads freshness from `POSTGRESQL_BACKUP_ARTIFACTS_PATH=/app/backups/postgresql`.
- `BACKUP_DESTINATION_ROOT` is the canonical remote backup root for company Google Drive file backups and for PostgreSQL remote publishing only when you explicitly set it.
- The backup job waits for PostgreSQL readiness before starting `pg_dump`.
- Local retention cleanup is applied after each successful run (`DB_BACKUP_LOCAL_RETENTION_DAYS`) and is scoped to the selected database label. A company-only run never removes household artifacts, and a household-only run never removes business artifacts.
- The Postgres instance holds two databases — business/company (`POSTGRES_DB`) and household/personal-mode (`HOUSEHOLD_POSTGRES_DB`) — each backed up as a full logical dump, not a per-company or per-household subset.
- A combined run creates one artifact set per database sharing one timestamp. A database-only run creates only its selected artifact set; separate runs may therefore have different timestamps (`<database-label>` is `business` or `household`):
  - `postgresql-<database-label>-<environment>-<timestamp>.sql.gz`
  - `postgresql-<database-label>-<environment>-<timestamp>.sql.gz.sha256`
  - `postgresql-<database-label>-<environment>-<timestamp>.manifest.json`

Canonical remote destinations:

- PostgreSQL: `<BACKUP_DESTINATION_ROOT>/postgresql/<environment>/<timestamp>/...`
- Company Google Drive files: `<BACKUP_DESTINATION_ROOT>/files/<environment>/company-<companyId>/...`

Backward compatibility note:

- when `BACKUP_DESTINATION_ROOT` is unset, PostgreSQL remote publishing stays on legacy `DB_BACKUP_REMOTE_BASE_PATH/<environment>/...`
- setting `BACKUP_DESTINATION_ROOT` is the explicit opt-in to the unified PostgreSQL remote path

Backup modes:

- **Local-only mode** (no remotes configured): backup writes local artifacts and applies local retention only.
- **Remote mode** (at least one remote configured): local artifacts are still written first, then uploaded through staged remote publish flow.

Remote publishing behavior (remote mode only):
- artifacts are uploaded to a remote staging directory first
- remote presence of the full set is checked (`.sql.gz`, `.sha256`, `.manifest.json`)
- the set is promoted to a final timestamped remote directory
- if verification/promotion fails, partial remote set is cleaned up and job fails

Verification scope note:
- current checks confirm remote artifact-set presence only
- they do not prove remote checksum integrity or restore ability on the remote destination

```mermaid
flowchart LR
    hostCron[Host cron] --> composeRun[docker compose run --rm backup-postgres]
    composeRun --> dump[pg_dump + gzip]
    dump --> localArtifacts[./backups/postgresql]
    dump --> remotePrimary[rclone primary remote optional]
    dump --> remoteSecondary[rclone secondary remote optional]
```

### Run manually

```bash
docker compose --profile backup run --rm backup-postgres
```

#### Quick commands

```bash
# Production — backs up and uploads to Google Drive
pnpm backup:postgres
pnpm backup:postgres:company    # Company/business database only
pnpm backup:postgres:household  # Household database only

# Local test — backs up both databases and skips remote upload
pnpm backup:postgres:local
pnpm backup:postgres:local:company
pnpm backup:postgres:local:household
```

The combined `backup:postgres` and `backup:postgres:local` commands remain
available and continue to back up both databases. The company and household
commands select one full database; they do not create per-company or
per-household subsets.

> **Note:** If you update your host rclone config after the first backup run (e.g. add a remote or re-authenticate), remove the cached volume first so the container picks up the new config:
> ```bash
> docker volume rm ksiegowy-vibe-pl_backup_postgres_rclone_runtime
> ```

The job does **not** require remotes in local-only mode.

### PostgreSQL Restore

Full restore workflow: download from Google Drive → inspect → restore.

```bash
# 1. Download latest backup from Google Drive to local artifacts folder
pnpm backup:postgres:download

# 2. Inspect what was downloaded
ls -lh backups/postgresql/

# 3. Stop the API, restore each database, start API
docker compose stop api
DB_RESTORE_CONFIRMED=yes DB_RESTORE_DATABASE_LABEL=business pnpm restore:postgres
DB_RESTORE_CONFIRMED=yes DB_RESTORE_DATABASE_LABEL=household pnpm restore:postgres
docker compose start api
```

The download command verifies the latest complete set for each selected
`DB_BACKUP_DATABASE_LABEL` (`all` by default), so business and household
artifacts may have different timestamps after independent backup runs.

`DB_RESTORE_DATABASE_LABEL` defaults to `business`. To restore a specific artifact instead of the latest for that label:

```bash
DB_RESTORE_CONFIRMED=yes DB_RESTORE_DATABASE_LABEL=business DB_RESTORE_ARTIFACT_NAME=postgresql-business-production-20260531T201833Z.sql.gz pnpm restore:postgres
```

See [`docs/restore-postgresql.md`](docs/restore-postgresql.md) for the full runbook including manual fallback steps.

Docker Compose backup profile ships with a local placeholder rclone config file, so local-only mode runs without configuring `DB_BACKUP_RCLONE_CONFIG_PATH`.

In remote mode, Compose mounts the source `rclone.conf` read-only and the backup service uses a separate writable runtime volume for `/tmp/rclone-runtime/rclone.conf`. The backup script seeds that runtime file from the source config when needed, so rclone can persist runtime updates safely.

The job fails fast only when remote upload is configured incorrectly (for example remote name is set but `DB_BACKUP_RCLONE_CONFIG_PATH` does not point to a valid mounted `rclone.conf` with required remotes).

### Host cron wiring example

Local/host scheduling example only. Docker Compose does not start this job automatically; cron on your developer machine or host must run it explicitly.

```bash
# Example local crontab entry: every day at 03:15 host local time
15 3 * * * cd /path/to/ksiegowy-vibe.pl && docker compose --profile backup run --rm backup-postgres >> /var/log/ksiegowy-postgres-backup.log 2>&1
```

Before enabling cron:
- set `DB_BACKUP_ENABLED=true`
- set local retention (`DB_BACKUP_LOCAL_RETENTION_DAYS`)
- ensure PostgreSQL service is reachable by the Compose stack

If you want **local-only mode**:
- leave both remote names empty (`DB_BACKUP_REMOTE_PRIMARY_NAME`, `DB_BACKUP_REMOTE_SECONDARY_NAME`)
- leave `DB_BACKUP_RCLONE_CONFIG_PATH` empty (Compose uses local placeholder config)

If you want **remote mode**:
- set at least one remote name (`DB_BACKUP_REMOTE_PRIMARY_NAME` and/or `DB_BACKUP_REMOTE_SECONDARY_NAME`)
- set `BACKUP_DESTINATION_ROOT` to opt in to the unified PostgreSQL remote path, or keep using legacy `DB_BACKUP_REMOTE_BASE_PATH`
- set `DB_BACKUP_RCLONE_CONFIG_PATH` to an absolute path available on the host
- set remote retention (`DB_BACKUP_RETENTION_DAYS`)
- use encrypted backup storage (`rclone crypt` or an encrypted provider/storage class with strict IAM)

> Security note: this slice does not automatically verify whether a configured remote is encrypted. Encryption posture must be enforced by operator configuration.
> Operator note: in local-only mode, Compose mounts a bundled placeholder config file. In remote mode, `DB_BACKUP_RCLONE_CONFIG_PATH` must point to a real host `rclone.conf` file.
> Compatibility note: `BACKUP_DESTINATION_ROOT` is the canonical setting. The PostgreSQL backup script falls back to legacy `DB_BACKUP_REMOTE_BASE_PATH` only when `BACKUP_DESTINATION_ROOT` is unset.

## Scheduled Company Google Drive Backup Job

Scheduled company Google Drive policy execution now runs outside the API process through a dedicated one-shot service named `backup-gdrive-scheduled`.

- Service command: `node dist/scheduled-company-google-drive-backup-runner.js`
- Uses API runtime and existing policy logic (`runScheduledCompanyGoogleDriveBackups`)
- Uses `DATABASE_URL` and `STORAGE_BASE_PATH`
- Mounts `./storage` as read-only (`/app/storage:ro`)

Manual company Google Drive backup trigger and invoice-issued trigger are unchanged.

- `POST /companies/:companyId/backup-policy/run` still triggers immediate company Google Drive file backup only. It does not run the PostgreSQL backup job.
- Invoice-issued trigger remains async best-effort and can be delayed or skipped during API downtime/restart windows.

### Host cron wiring example

```bash
# Every minute. Runs policy scheduling outside API process.
* * * * * cd /path/to/ksiegowy-vibe.pl && docker compose --profile backup run --rm backup-gdrive-scheduled >> /var/log/ksiegowy-gdrive-scheduled-backup.log 2>&1
```

## Backup Freshness Check (alerting-ready)

Use one-shot `verify-backups` service to fail fast when required backups are stale, missing, or latest run status is failed.

```bash
docker compose --profile backup run --rm verify-backups
```

What it checks:
- latest PostgreSQL backup complete set (`.sql.gz`, `.sha256`, `.manifest.json`) in `./backups/postgresql`
- local checksum validation of the latest PostgreSQL backup set
- latest PostgreSQL backup artifact age in `./backups/postgresql`
- latest `BackupRun` status and successful run age for `gdrive` (company-scoped or platform-scoped)
- latest `BackupRun` status and successful run age for `icloud` when required

Requirement mode defaults to `auto` and follows env-level enablement signals:
- PostgreSQL required when `DB_BACKUP_ENABLED=true`
- Google Drive required when `GDRIVE_CLIENT_ID`, `GDRIVE_CLIENT_SECRET`, `GDRIVE_REDIRECT_URI`, and `ENCRYPTION_KEY` are present
- iCloud required when `ICLOUD_BACKUP_PATH` or `ICLOUD_RCLONE_REMOTE` is set

`auto` does not prove end-to-end provider readiness (credentials validity, remote access health, or restoreability).

Alert wiring example (host cron):

```bash
# Optional local crontab entry: every 30 minutes on the host machine.
# Non-zero exit can be captured by cron mail, systemd, or external monitors.
*/30 * * * * cd /path/to/ksiegowy-vibe.pl && docker compose --profile backup run --rm verify-backups >> /var/log/ksiegowy-backup-freshness.log 2>&1
```

Verification scope limit:
- current check validates local PostgreSQL complete-set presence, local checksum validation, local artifact age, and `BackupRun` metadata
- it does not prove remote artifact checksum integrity or full restoreability

## Company Backup Settings APIs

Company admins can manage **company-scoped Google Drive file backup behavior** through dedicated company endpoints. Platform PostgreSQL backup stays platform-managed and is exposed in company settings as a **read-only status indicator**.

Google Drive runs are company-scoped and use company-specific remote folders.

`iCloud` remains platform/ops-managed only and is intentionally not part of company policy options in this slice.

In the web app, this configuration is available in **Dashboard → Ustawienia** as an admin-only card, with a clear split between read-only platform PostgreSQL status and editable company Google Drive policy. Technical status fields are available in the advanced details accordion.

### Endpoints

- `GET /companies/:companyId/backup-status`
  - ADMIN only
  - Preferred read model for the settings UI status card
  - Returns:
    - overall backup status for the settings view
    - read-only platform PostgreSQL status indicator (`FRESH` / `STALE` / `MISSING` / `INCOMPLETE` / `UNAVAILABLE`)
    - company Google Drive connection and automation summary, including `REAUTHORIZATION_REQUIRED` when OAuth consent must be restored

- `GET /companies/:companyId/backup-policy`
  - ADMIN only
  - Returns:
    - Google Drive connection status for this company, including persisted `requiresReauthorization`
    - company policy (`MANUAL` / `DAILY` / `WEEKLY`, local schedule fields, invoice-issued toggle)
    - read-only platform PostgreSQL backup freshness for compatibility with the existing policy payload

`backup-status` is the indicator-focused status endpoint used by the settings UI. `backup-policy` remains the editable Google Drive policy endpoint and manual-run entry point.

If the status read model cannot be loaded but `backup-policy` still loads, the settings page keeps Google Drive policy editing available and degrades the PostgreSQL indicator to unavailable.

- `PATCH /companies/:companyId/backup-policy`
  - ADMIN only
  - Updates company policy fields:
    - `automaticOnInvoiceIssued`
    - `scheduleMode`
    - `scheduleHour`
    - `scheduleMinute`
    - `scheduleDayOfWeek` (`1=Monday ... 7=Sunday`)
    - `scheduleTimezone` (IANA timezone)

- `POST /companies/:companyId/backup-policy/run`
  - ADMIN only
  - Triggers immediate company-scoped Google Drive file backup only (`triggerSource=manual_admin`)
  - Does not trigger the separate PostgreSQL backup job
  - Returns `409` with code `REAUTHORIZATION_REQUIRED` when the stored Google refresh token is no longer valid and the admin must reconnect Google Drive

### Schedule semantics

- `MANUAL` — no automatic schedule
- `DAILY` — once per day at configured local hour/minute
- `WEEKLY` — once per week at configured local day/hour/minute

The scheduled one-shot job evaluates schedule slots and records a deduplication key per slot (`CompanyBackupPolicy.lastScheduledRunKey`) to avoid duplicate runs for the same policy slot.

Current execution model note: scheduled and invoice-issued company Google Drive backups are both best-effort.

- Scheduled run (`backup-gdrive-scheduled`) is best-effort per slot and currently has no catch-up semantics for missed slots during downtime.
- Invoice-issued run remains API async best-effort and can be delayed or skipped during API downtime/restart windows.

## Development Scripts

```bash
pnpm dev           # Start API + web in parallel
pnpm build         # Build all packages and apps
pnpm test          # Run all tests
pnpm lint          # Lint all packages
pnpm typecheck     # Type check web and build backend TypeScript references

pnpm db:migrate:company    # Create/update a company migration with migrate dev
pnpm db:migrate:household  # Create/update a household migration with migrate dev
pnpm db:migrate             # Run both local migration commands sequentially
pnpm db:studio:company     # Open Prisma Studio for the business database
pnpm db:studio:household   # Open Prisma Studio for the household database
pnpm db:studio              # Backward-compatible alias for company Studio
pnpm db:migrate:deploy   # Apply committed migrations without migrate-dev drift/reset behavior
pnpm db:seed       # Seed initial data
```

Tenant isolation of company routes is covered by `fastify.inject` tests with mocked Prisma (`plugins/auth.test.ts`, `routes/files/serve.test.ts`, `routes/invoices/incoming.test.ts`, `routes/invoices/incoming-upload-and-review.test.ts`, `routes/companies/company-profile.test.ts`, `routes/companies/company-ksef.test.ts`, `routes/reports.test.ts`, `routes/service-templates.test.ts`, `routes/contractor-service-rates.routes.test.ts` and `routes/members.test.ts`, all under `apps/api/src`; shared setup in `apps/api/src/routes/tenant-isolation-fixtures.ts`): 401 without a valid token, 404 for another company's resources, 403 for `VIEWER` mutations.

Tenant isolation of household routes (no roles: membership is the only gate) is covered by `fastify.inject` tests with mocked household services, one file per route file in `apps/api/src/routes/household/` (`accounts`, `categories`, `commitments`, `dashboard`, `envelopes`, `households` and `transactions` `.routes.test.ts`, and `reports.routes.test.ts`), reusing `buildHouseholdTestApplication` from `tenant-isolation-fixtures.ts`: 401 without a token and no database access, 403 `Access denied` for a non-member with no service call, and child resource ids passed to the services scoped by the URL household. `goals`, `investments` and statement imports keep their existing tests.

The Compose API listens on port 3001 inside the container. Use `API_HOST_PORT` to select the host port.

If the API container reports a missing Household Prisma query engine, rebuild it with `docker compose up -d --build api`. The [Household database notes](docs/household-mode.md) describe the Alpine runtime targets.

The GitHub Actions `container-build` job builds the API, web and backup images on pushes and pull requests. The production API smoke test migrates two separate PostgreSQL 17 databases, repeats the migration, queries both databases through Prisma, and verifies startup and readiness during each database outage.

Run production migrations from the API image before starting the API:

```sh
/bin/sh /app/apps/api/migrate-production.sh
```

Set `DATABASE_URL` for Business and `HOUSEHOLD_DATABASE_URL` for Household. See the [production database migration runbook](docs/production-database-migrations.md) for the deployment container configuration and existing-data preflight.

## KSeF Correction Flow

- The `Wystaw korektę (KOR)` action is available on the outgoing invoice detail view for invoices with `status=ISSUED` and `ksefStatus=ACCEPTED`.
- Creating the correction opens a new `KOR` draft that keeps a reference to the original invoice number, issue date, and original KSeF reference number.
- Correction lines use signed adjustment values, so issuing and editing a `KOR` draft supports negative net, VAT, and gross amounts when reversing the original invoice.
- The correction draft then follows the standard flow: issue the correction, then use `Wyślij korektę do KSeF` on the correction detail view.
- KSeF submission and offline retry (including KOR) send the exact checksum-verified XML archived at issuance; correction metadata is already inside that XML, so nothing is rebuilt at submit time.
- If the archived XML is missing or fails its checksum/size check, submission is blocked with `409`. A queued retry stays `OFFLINE_QUEUED` and `GET /companies/:companyId/ksef/queue` reports `blockedReason` (`no checksummed XML record exists`, `stored file missing`, `size mismatch` or `checksum mismatch`). Legacy remediation: restore the file from backup or regenerate the issued artifact and backfill its `FileRecord.checksum`/`sizeBytes`; the next hourly retry then proceeds.

### Package test convention

The following packages (`shared-utils`, `fa3-xml`, `pdf-templates`, `ksef-client`) run tests with Vitest and the same layout:

- `vitest.config.ts` includes only `src/**/*.test.ts`, so compiled `dist/` output is never executed as tests.
- `tsconfig.json` excludes `src/**/*.test.ts`, so `build` never emits test files to `dist/`.
- `tsconfig.test.json` covers all of `src/**/*.ts` (tests included) with `noEmit`; the package `typecheck` script uses it, so tests stay type-checked.

```mermaid
flowchart LR
  Source["src/**/*.ts"] -->|tsconfig.json build| Dist["dist/ (no test files)"]
  Tests["src/**/*.test.ts"] -->|vitest.config.ts| Vitest["vitest run"]
  Source -->|tsconfig.test.json noEmit| Typecheck["typecheck"]
  Tests -->|tsconfig.test.json noEmit| Typecheck
```

```bash
pnpm --filter @ksiegowy/ksef-client test -- src/auth.test.ts
```

### Running unit tests

```bash
pnpm --filter @ksiegowy/api test -- src/services/<filename>.test.ts
```

### In-process cron jobs and multi-replica locking

The API schedules seven in-process jobs (`apps/api/src/lib/cron.ts`). Every run goes through `runJobExclusively()` (`apps/api/src/lib/exclusive-job-run.ts`), so with several API replicas only one replica runs a given job at a time. A replica that does not obtain the lock skips that run: no queueing and no retry, the next scheduled tick tries again. Lock failures and job failures are logged with the job name (`operation`) and never crash the process.

```mermaid
sequenceDiagram
    participant Cron as node-cron tick (every replica)
    participant Runner as runJobExclusively()
    participant Database as PostgreSQL (the job's own database)
    participant Job as Job body

    Cron->>Runner: job name + job body
    Runner->>Database: BEGIN (interactive transaction, 6 h timeout)
    Runner->>Database: SELECT pg_try_advisory_xact_lock(hashtext(job name))
    alt lock obtained
        Runner->>Job: run on its own pooled connections
        Job-->>Runner: done or failed (failure is logged)
        Runner->>Database: COMMIT (lock released)
    else held by another replica
        Runner->>Runner: log "skipped", return
        Runner->>Database: COMMIT
    end
```

Design choice: a transaction-level lock (`pg_try_advisory_xact_lock`) rather than a session-level one (`pg_try_advisory_lock`). Prisma pools connections, so a session lock and its `pg_advisory_unlock` can land on different connections and leak the lock until the process restarts. The transaction lock is released by PostgreSQL itself on commit, rollback or connection loss, so a crashed replica cannot block the job forever. The transaction only holds the lock; the job body runs on other pooled connections (use a pool of at least two connections), and the transaction timeout is 6 hours.

Operational requirements and known limits:

- **Connection use.** While a job runs, its lock transaction keeps one connection idle-in-transaction for the whole run. The PostgreSQL server, provider or PgBouncer must not set `idle_in_transaction_session_timeout` shorter than the longest job (the backup), and the main `DATABASE_URL` pool must be comfortably larger than twice the number of jobs that can run concurrently. Prisma's default pool (`num_cpus * 2 + 1`, only 3 on one vCPU) is too small, because the 02:00 backup and the KSeF retry overlap. Deployment requirement: `connection_limit=10` or more on the main and household database URLs.
- **No free connection.** If no pooled connection is available within 10 seconds (`maxWait`), the run is skipped and logged as an error (`Cron job lock failed or no connection was available`); it is not retried until the next tick.
- **Runs longer than 6 hours.** The Prisma transaction timeout rolls back the lock transaction, which releases the lock, but it does not stop the job body. Another replica may then start the same job while the first still runs. This is a known ceiling and is logged as `Cron job outlived its lock transaction; the lock lapsed`.
- **Logs.** Skipped runs are logged at debug level; failures at error level with `operation` set to the job name and the error in `err`. Operation names changed to the job names below (previously `advisor.retention` and `household.statementImport.retention`).

Advisory locks are per database, so each job locks through the client of the database it works on. Lock key = `hashtext(<job name>)`; a test asserts the seven keys are distinct.

| Job name (lock key source) | Schedule | Database |
|---|---|---|
| `cron:daily-backup` | `0 2 * * *` | main |
| `cron:ksef-offline-queue-retry` | `0 * * * *` | main |
| `cron:advisor-retention` | `15 * * * *` | main |
| `cron:household-statement-import-retention` | `*/15 * * * *` | household |
| `cron:household-commitment-generation` | `0 3 * * *` | household |
| `cron:household-renewal-reminder-sweep` | `30 3 * * *` | household |
| `cron:household-goal-automation` | `0 4 * * *` Europe/Warsaw | household |

### Integration tests (real PostgreSQL)

Unit tests (`pnpm test`) mock Prisma and need no database. Files named `*.integration.test.ts` are excluded from `pnpm test` and run only through `test:integration` against a real PostgreSQL, so row locks (`SELECT ... FOR UPDATE`), unique constraints and transactions are actually exercised.

```mermaid
flowchart LR
    subgraph unit["pnpm test (no database)"]
        unitTest["*.test.ts"] --> mockedPrisma["Mocked Prisma and transactions"]
    end
    subgraph integration["pnpm test:integration"]
        integrationTest["*.integration.test.ts"] --> realPrisma["Prisma client"] --> postgres[("PostgreSQL 17")]
    end
```

Covered today: cron advisory locks with two concurrent runners (main and household database), invoice numbering under concurrency, issuance (`ISSUING` to `ISSUED`, stale recovery), KSeF submission (overlapping `submitInvoiceToKsef` calls yield one `KsefSubmission` and one KSeF call), KSeF incoming upsert (repeated and concurrent runs), household goal tenancy foreign keys. Each test creates its own company/household with unique ids and removes only its own rows; the database is never truncated.

Local run (host port 5432 is the compose default; adjust if you changed `POSTGRES_HOST_PORT`):

```bash
docker compose up -d postgres
docker compose exec postgres psql -U ksiegowy -d ksiegowy_dev -c 'CREATE DATABASE ksiegowy_test' -c 'CREATE DATABASE ksiegowy_household_test'

export DATABASE_URL='postgresql://ksiegowy:devpassword@localhost:5432/ksiegowy_test?connection_limit=10'
export HOUSEHOLD_INTEGRATION_DATABASE_URL=postgresql://ksiegowy:devpassword@localhost:5432/ksiegowy_household_test

pnpm --filter "./packages/*" build
pnpm --filter @ksiegowy/api prisma:generate
pnpm --filter @ksiegowy/api exec prisma migrate deploy --schema prisma/schema.prisma
HOUSEHOLD_DATABASE_URL=$HOUSEHOLD_INTEGRATION_DATABASE_URL pnpm --filter @ksiegowy/household-service exec prisma migrate deploy --schema prisma/schema.prisma

pnpm --filter @ksiegowy/api test:integration
pnpm --filter @ksiegowy/household-service test:integration
```

Both integration configs fail immediately when their environment variable is missing, or when the database name does not end with `_test`, so a suite can never be silently skipped or run against a development database. `connection_limit=10` lets the concurrency tests truly overlap (the test client adds it when absent). CI runs the same commands in the `test-integration` job.

### KSeF live tests (KSeF TEST environment)

Opt-in tests that talk to the real KSeF **TEST** environment with synthetic invoices. The environment is a literal in the test code, so configuration cannot point them at demo or production. They are excluded from `pnpm test` and `test:integration`.

| Test | Covers |
|---|---|
| `packages/ksef-client/src/ksef.live.test.ts` | Token authentication, refresh, online session (open, send, close), status polling until accepted, incoming invoice query (response shape only) |
| `apps/api/src/services/ksef-submission.live.test.ts` | Issue an invoice, submit it, poll, and check the `ACCEPTED` state in PostgreSQL (PDF rendering is stubbed) |

```mermaid
sequenceDiagram
    participant Test as Live test
    participant Database as PostgreSQL (API test only)
    participant Ksef as KSeF TEST

    Test->>Database: issue synthetic FA(3) invoice
    Test->>Ksef: authenticate with token, refresh
    Test->>Ksef: open session, send invoice, close session
    loop bounded polling
        Test->>Ksef: invoice status
    end
    Test->>Database: assert ACCEPTED and KSeF reference
```

Get a token as described in [Getting a KSeF API token](#getting-a-ksef-api-token-test-environment) (permission to issue and to read invoices), then run with the PostgreSQL `_test` database prepared as in [Integration tests](#integration-tests-real-postgresql) and `xmllint` installed:

```bash
export KSEF_TEST_TOKEN='<test token>'
export KSEF_TEST_NIP='<NIP the token belongs to>'
export DATABASE_URL='postgresql://ksiegowy:devpassword@localhost:5432/ksiegowy_test?connection_limit=10'

pnpm test:ksef-live
```

Without `KSEF_TEST_TOKEN` or `KSEF_TEST_NIP` the command prints a `SKIPPED` message and exits successfully on a developer machine; in GitHub Actions it fails. The client test runs first and needs no database. The tests never print the KSeF token, access or refresh tokens, or session keys, and a failed KSeF call is reported by error code and status only, without the response body.

CI: `.github/workflows/ksef-live.yml` runs on push to `main`, nightly and on manual dispatch, never for pull requests. It needs the repository secrets `KSEF_TEST_TOKEN` and `KSEF_TEST_NIP` and fails without them. Dependencies are built in a step that has no access to the secrets.

## E2E Tests (Playwright)

End-to-end tests live in `apps/e2e/` and cover authentication, navigation, contractors, invoices, and household Phase 1 flows.

### How it works

Playwright starts two servers automatically before running tests:

1. **Mock API** (`apps/e2e/mock-api/server.js`) on port `3199` — a lightweight Node.js HTTP server that simulates the real API without a database. It handles the routes needed by the dashboard and returns deterministic synthetic data. It checks its successful JSON responses against the schemas in `packages/types` (see below).
2. **Next.js web** (`apps/web`) on port `3200` — a production build (`next build --webpack`, then `next start`) with both `API_URL=http://localhost:3199` and `NEXT_PUBLIC_API_URL=http://localhost:3199` so server-side and browser-side calls use the mock without the CI-only Turbopack `next/font/google` resolver failure. Every run builds first, so startup takes longer than with `next dev`. `next dev` is not used because on-demand compilation made tests flaky: first-visit compiles consumed the 30 s test budget, and a hot update could force a full page reload that dropped an in-flight client navigation (the URL then never changed). `next build` rewrites `apps/web/next-env.d.ts`; do not commit that change.

Authentication is simulated by injecting an `auth_token` cookie before each test via a shared fixture (`tests/fixtures/auth.ts`). No Google OAuth or real JWT is needed.

The Playwright config starts both servers fresh (`reuseExistingServer: false`) and uses exactly one worker locally and in CI because the mock API keeps mutable fixture maps in one process. Local retries are `0`; CI retries are `2`.

### Mock response contracts

`mock-api/response-contracts.js` maps every successful JSON route of the mock to its schema in `packages/types`, or to `null` when there is none. A response that does not match, or a route missing from the map, is answered with `500`, printed as `[mock-api] ...` with the route and field, and fails the whole run in `response-contract-teardown.ts`, even when every test passed. Add a map entry with each new mock route.

The check covers 2xx JSON bodies only, not status codes. Like the web app, the schemas strip unknown fields, so extra mock fields are not reported. Responses faked in a spec with `page.route` never reach the mock and are not checked; use that for deliberately invalid responses.

```mermaid
flowchart LR
    MOCK["mock API respond()"] --> CHECK{"matches packages/types schema?"}
    CHECK -->|yes| WEB["200 to web"]
    CHECK -->|no| FAILED["500 + logged violation"]
    FAILED --> TEARDOWN["global teardown fails the run"]
```

### Running

```bash
# Run all e2e tests
pnpm test:e2e

# Run a single spec file
pnpm --filter @ksiegowy/e2e exec playwright test tests/contractors.spec.ts

# Interactive UI mode (recommended for debugging)
pnpm --filter @ksiegowy/e2e test:ui

# Debug mode (step through tests)
pnpm --filter @ksiegowy/e2e test:debug

# Open the last HTML report
pnpm --filter @ksiegowy/e2e report
```

Visual baselines (dashboard, invoices, advisor) are generated and verified in the pinned Playwright `1.59.1` Linux container with one command. It bind-mounts the repository, keeps Linux `node_modules` and the production web build in named Docker volumes (host files stay untouched), and takes about 2 minutes:

```bash
pnpm --filter @ksiegowy/e2e visual                                           # verify
pnpm --filter @ksiegowy/e2e visual -- --update tests/advisor-visual.spec.ts  # regenerate one spec
```

Do not use a floating Playwright package range or a different container image
for visual comparisons.

Focused dashboard and responsive header checks:

```bash
pnpm --filter @ksiegowy/web typecheck
pnpm --filter @ksiegowy/web lint
pnpm --filter @ksiegowy/e2e test
```

At a 390px viewport, the authenticated app header keeps the brand and theme/session controls on the first row, the company and passive KSeF indicator on the second row, and verifies that the page does not overflow horizontally.

### First run setup

Playwright browsers must be installed once before running tests:

```bash
pnpm --filter @ksiegowy/e2e exec playwright install chromium
```

### Local vs CI behaviour

| | Local | CI |
|---|---|---|
| Web server | Fresh `:3200` server | Fresh `:3200` server |
| Mock API | Fresh `:3199` server | Fresh `:3199` server |
| Workers | 1 (sequential) | 1 (sequential) |
| Retries | 0 | 2 |
| Report | Opens on failure | Uploaded as artifact |

> **Note for local development:** Playwright does not reuse an existing Next.js or mock API process. The config starts the web server on `:3200` with both API variables set to `http://localhost:3199`. Stop any other process on those ports first.

### Test structure

```
apps/e2e/
├── mock-api/
│   ├── server.js          # Standalone mock HTTP server
│   └── response-contracts.js # Route to response schema map
├── response-contract-teardown.ts # Fails the run on a mock contract violation
├── tests/
│   ├── fixtures/
│   │   └── auth.ts        # authenticatedPage / authenticatedPageNoCompany fixtures
│   ├── smoke.spec.ts      # Home and login page smoke tests
│   ├── dashboard.spec.ts  # Dashboard metrics, empty state, auth redirect
│   ├── contractors.spec.ts # Contractor list, search, new contractor form
│   ├── invoices.spec.ts   # Invoice list, new invoice form, line items
│   ├── incoming.spec.ts   # Incoming invoice actions and KSeF import modal
│   ├── mobile-regression.spec.ts # Mobile width/theme, shell, route, and safety checks
│   ├── navigation.spec.ts # Sidebar navigation and routing
│   └── onboarding.spec.ts # First-run company, KSeF, and team flow
│   ├── household-ledger.spec.ts # Household ledger and transaction flows
│   ├── household-onboarding-entrypoint.spec.ts # Household onboarding entrypoint
│   └── household-phase1-ux.spec.ts # Phase 1 household UX and accessibility regressions
└── playwright.config.ts
```

## Seed Scripts

### `scripts/seed.ts` — database bootstrap

Creates the base company, a default contractor, and the admin user. Safe to re-run — skips records that already exist.

```bash
# Local
pnpm tsx scripts/seed.ts

# With a custom admin email
pnpm tsx scripts/seed.ts --email your@email.com

# Wipe and recreate all seed data
pnpm tsx scripts/seed.ts --reset

# Docker
pnpm db:seed
```

Creates:
- **Acme Software sp. z o.o.** — company (NIP `1234563218`, `ksefEnv=TEST`)
- **Example Client sp. z o.o.** — contractor (NIP `9876543210`)
- Admin user linked to the provided email

---

### `scripts/ksef-seed-incoming.ts` — KSeF TEST incoming invoices

> ⚠️ **TEST environment only.** Never run with `--production` unless you intend to create real, permanent invoices in KSeF.

Submits FA(3) invoices to KSeF TEST where **Trysoft is the buyer**, so the incoming sync feature has data to work with.

#### Environment variables

| Variable | Required | Description |
|----------|----------|-------------|
| `KSEF_CONTRACTOR_TOKEN` | No¹ | KSeF API token of the contractor (submitter) |
| `KSEF_CONTRACTOR_NIP` | No | Contractor NIP — defaults to `9876543210` |
| `KSEF_AUTH_TOKEN` | Fallback | Trysoft's token — used when `KSEF_CONTRACTOR_TOKEN` is absent |
| `KSEF_NIP` | No | Trysoft's buyer NIP — defaults to `1234563218` |

¹ If `KSEF_CONTRACTOR_TOKEN` is not set, the script falls back to self-invoice mode (Trysoft as both seller and buyer), which is valid in the TEST environment.

#### Usage

```bash
# Dry run — build and validate XML, no network calls
pnpm tsx scripts/ksef-seed-incoming.ts --dry-run

# Submit 5 invoices (default)
KSEF_CONTRACTOR_TOKEN=<token> pnpm tsx scripts/ksef-seed-incoming.ts

# Submit a custom number of invoices
KSEF_CONTRACTOR_TOKEN=<token> pnpm tsx scripts/ksef-seed-incoming.ts --count 10

# Self-invoice fallback (Trysoft token used as both submitter and buyer)
KSEF_AUTH_TOKEN=<token> pnpm tsx scripts/ksef-seed-incoming.ts

# Show all options
pnpm tsx scripts/ksef-seed-incoming.ts --help
```

#### CLI flags

| Flag | Default | Description |
|------|---------|-------------|
| `--count <n>` | `5` | Number of invoices to submit |
| `--dry-run` | false | Validate XML but skip KSeF submission |
| `--production` | false | Target production KSeF (requires explicit opt-in, 5 s warning delay) |
| `--help` | — | Print usage |

#### What it creates

Each run submits invoices with:
- **Sellers** — rotated across 3 fixture contractors
- **Issue dates** — spread evenly over the last 90 days
- **Services** — Usługi IT, Konsulting, Hosting, Licencje oprogramowania, Szkolenia (rotated)
- **Amounts** — 500–4 500 PLN net, 23% VAT
- **Payment** — bank transfer, due date +30 days

#### After seeding

Once invoices are submitted, import them into the system:

```bash
POST /companies/{companyId}/incoming/ksef-sync
Content-Type: application/json

{
  "dateFrom": "YYYY-MM-DD",
  "dateTo": "YYYY-MM-DD"
}
```

Or use the **"Synchronizuj z KSeF"** button on the Incoming Invoices page in the web UI.

## API Routes

All company-scoped routes require a valid JWT and are authorized by a live `CompanyMembership` lookup on every request (the JWT carries only `sub`, `email` and `name` - no company or role claims), so a removed or demoted member loses access on the next request. On company REST routes a non-member (or another tenant's company) gets `404` (advisor routes answer `403 ACCESS_DENIED`; household routes use their own live guard); a member with an insufficient role gets `403`. Roles rank `ADMIN` > `ACCOUNTANT` > `VIEWER`, enforced by the `requireCompanyRole(minimumRole)` preHandler. The last `ADMIN` of a company cannot be removed or demoted (`409`).

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Health check |
| GET | `/ready` | Readiness check |
| GET/POST | `/auth/google` | Google OAuth2 login |
| GET/POST/PATCH/DELETE | `/companies` | Company management |
| GET/POST/PATCH/DELETE | `/companies/:companyId/invoices` | Outgoing invoices |
| POST | `/companies/:companyId/invoices/:id/issue` | Issue invoice + generate PDF/XML |
| POST | `/companies/:companyId/invoices/:id/submit-ksef` | Submit the stored, checksum-verified issued XML to KSeF (`409` with a fixed reason when it is missing or corrupted) |
| GET/POST | `/companies/:companyId/incoming` | Incoming invoices + OCR upload |
| POST | `/companies/:companyId/incoming/ksef-sync` | Sync incoming invoices from KSeF |
| GET/POST/PATCH/DELETE | `/companies/:companyId/contractors` | Contractor CRUD (list supports `status`/`year` query params, returns per-contractor `turnover`) |
| GET | `/companies/:companyId/contractors/:id/summary` | Per-contractor financial summary: year turnover/paid, all-time outstanding, recent documents |
| GET/POST/PATCH/DELETE | `/companies/:companyId/members` | User membership |
| GET/POST | `/companies/:companyId/invites` | User invitations |
| GET | `/companies/:companyId/reports` | VAT register + CSV export |
| GET | `/companies/:companyId/ksef/queue` | KSeF offline queue; `blockedReason` is set when the stored XML blocks the retry |
| GET | `/companies/:companyId/backup-status` | Company ADMIN read-only backup status for settings |
| GET/PATCH | `/companies/:companyId/backup-policy` | Company ADMIN Google Drive backup policy + compatibility freshness fields |
| POST | `/companies/:companyId/backup-policy/run` | Company ADMIN immediate Google Drive backup run |
| GET | `/backup/gdrive/connect` | Start Google Drive OAuth connection flow |
| GET | `/backup/gdrive/callback` | Complete Google Drive OAuth callback |

All household routes below require a valid JWT and a live `HouseholdMembership` check (no JWT claim — see [household mode docs](docs/household-mode.md)).

| Method | Path | Description |
|--------|------|-------------|
| GET/POST | `/households` | List the user's households / create a household (seeds default categories + OWNER membership) |
| GET | `/households/:householdId` | Household details |
| GET/POST | `/households/:householdId/accounts` | Accounts visible to the caller, with computed balance |
| GET/PATCH | `/households/:householdId/accounts/:accountId` | Single account |
| GET/POST | `/households/:householdId/categories` | Category CRUD |
| GET/POST | `/households/:householdId/categorization-rules` | Explicit opt-in categorization rules |
| GET/POST | `/households/:householdId/transactions` | Ledger list/create; list filters include `importBatchId` and `uncategorized` (not together with `categoryId`) |
| GET/PATCH/DELETE | `/households/:householdId/transactions/:transactionId` | Single transaction |
| PATCH | `/households/:householdId/transactions/:transactionId/recategorize` | Recategorize (with opt-in rule creation) |
| POST | `/households/:householdId/transfers` | Account-to-account transfer (two linked transactions) |
| POST | `/households/:householdId/statement-imports/preview` \| `/confirm` | PDF or CSV statement import: preview with row statuses, then confirmation with optional category assignments and commitment merge; includes BNP Paribas PDF with inline or separate statement totals and trailing notices ([details](docs/household-mode.md#statement-import-pdf-and-csv)) |
| GET | `/households/:householdId/statement-imports` | Recent confirmed statement imports on visible accounts (`limit` 1 to 20, default 5) |
| GET/POST | `/households/:householdId/envelopes` | Budget envelopes with computed spend |
| GET | `/households/:householdId/envelopes/safe-to-spend` | Total remaining budget across envelopes |
| GET/POST | `/households/:householdId/commitments` | Commitments register (insurance/loan/subscription/utility) |
| GET | `/households/:householdId/commitments/upcoming` | Commitments due soon |
| GET | `/households/:householdId/commitments/:commitmentId/amortization-schedule` | Loan amortization schedule (computed on read) |
| GET | `/households/:householdId/dashboard` | Aggregate: accounts, safe-to-spend, envelopes, upcoming commitments, 6-month chart |
| GET/POST | `/households/:householdId/goals` | List/create savings goals |
| GET/PATCH | `/households/:householdId/goals/:goalId` | Goal detail/update and lifecycle |
| POST | `/households/:householdId/goals/:goalId/transfers` | Atomic add/withdraw movement between an account and a goal |
| GET | `/households/:householdId/goals/:goalId/movements` | Paginated goal movement history |
| GET/POST | `/households/:householdId/goals/:goalId/automation-rules` | List/create goal automation rules |
| PATCH/DELETE | `/households/:householdId/goals/:goalId/automation-rules/:ruleId` | Update/delete an automation rule |
| GET | `/households/:householdId/goals/overview` | Competing-goals allocation and fixed-rule projection overview |

## KSeF Integration

The platform supports full KSeF integration:

- **FA(3) format** — XML generation and parsing validated against official XSDs (`@ksiegowy/fa3-xml`); `validateFa3XmlAgainstXsd()` is async (non-blocking `xmllint`, 30s timeout) and fails closed when `xmllint` is unavailable
- **Invoice types** — VAT, KOR (corrections)
- **Session management** — Token-based authentication with encryption at rest
- **Outgoing flow** — Submit → poll status → store reference number
- **Incoming sync** — Query KSeF for invoices where company is buyer, upsert into IncomingInvoice (link OCR-uploaded or create new)
- **Offline queue** — Queue submissions when KSeF is unavailable, retry via cron job

### Getting a KSeF API token (test environment)

The token saved in company settings (`PATCH /companies/:id/ksef-settings`) must be the **short API token generated in the KSeF portal** — not a JWT session token from the auth flow. Storing a JWT causes `KSeF token is too long to encrypt`.

**Step 1 — Open the test portal**

Go to **https://ap-test.ksef.mf.gov.pl**

**Step 2 — Prepare a test NIP**

Generate a 10-digit NIP at **http://generatory.it/** — in the test environment it does not have to belong to a real company.

**Step 3 — Log in**

1. Click **"Zaloguj się"**
2. Enter the NIP from step 2
3. Choose **"Certyfikat kwalifikowany"** (Qualified Certificate) as the authentication method
4. When asked if the certificate acts as a signature with NIP — choose **"Tak"** (Yes), then **"Dalej"**
5. Set Identifier Type to **"Pieczęć z NIP"** (Stamp with NIP), re-enter the NIP
6. Click **"Uwierzytelnij"** (Authenticate)

> No real qualified certificate is required in the test environment.

**Step 4 — Generate the token**

1. In the left menu find **"Tokeny"** or **"Generuj token"**
2. Give the token a name (e.g. `integration-test`)
3. Select permissions: at minimum **"Wystawianie faktur"** (Invoice issuing)
4. Click **"Generuj"**
5. **Copy the token immediately** — it is shown only once

The generated token is a short alphanumeric string with no dots, not a three-part JWT.

**Step 5 — Save in the app**

```
PATCH /companies/:id/ksef-settings
{
  "ksefToken": "<the short token copied above>",
  "ksefEnv": "TEST"
}
```

## Remediation Baseline And Release Gates

The mobile-first remediation and backend safety changes are implemented as a code and automated-coverage baseline. The recorded API verification result is 140 tests passing with a clean typecheck. This repository does not claim that the current Prisma migrations were applied to a shared database, that live KSeF submission/reconciliation was verified, or that iOS Safari manual verification was completed.

KSeF-sensitive and financially scoped mutations require exactly one `x-ksef-environment` header with `TEST` or `PRODUCTION`. Missing, repeated, invalid, or mismatched values are rejected; mutations must not infer the target environment from a cookie or company default. Read-only routes may retain compatibility fallbacks during rollout. The browser shell selection is persisted synchronously in the company-scoped `active_ksef_environment_{companyId}` cookie and browser/API mutation clients send the explicit header.

Before release:

- [ ] Apply the current Prisma migration set to a real staging database from the immutable release artifact and run migration/schema/data preflight checks.
- [ ] Take and verify a staging or pre-production backup, checksum, and isolated restore before production schema rollout.
- [ ] Run authorized live KSeF TEST and controlled PRODUCTION flows, including interrupted submission handling and manual reconciliation.
- [ ] Manually verify iOS Safari software-keyboard focus/scroll behavior, safe-area insets, and bottom-navigation clearance.
- [ ] Use a rollback plan that recognizes application rollback does not undo a successful Prisma migration; use a compatible release or forward migration, or isolated restore/cutover for unsafe schema/data state.

## Deployment

The application is designed for self-hosted deployment. The public repository intentionally stops at **generic OCI image publication** from your workstation or deployment host. GitHub Actions runs CI and builds images for verification. A private operations repository can pull a validated upstream revision and handle image publication, promotion, and rollout.

### Publish production images to a private registry

The repository ships a local script that builds and pushes **both** production images:

- `apps/api/Dockerfile`
- `apps/web/Dockerfile`

Required environment variables:

| Variable | Description |
|----------|-------------|
| `REGISTRY_HOST` | Private registry host, for example `registry.example.internal` |
| `IMAGE_NAMESPACE` | Registry namespace or project |
| `REGISTRY_USERNAME` | Registry username |
| `REGISTRY_PASSWORD` | Registry password or robot-account secret |
| `IMAGE_TAG` | Primary image tag, for example `2026-06-13` or `git-sha` |

Optional environment variables:

| Variable | Default | Description |
|----------|---------|-------------|
| `CONTAINER_ENGINE` | `docker` | Container engine command, for example `docker` or `podman` |
| `BUILD_CONTEXT_DIRECTORY` | repo root | Build context used for both images |
| `API_DOCKERFILE_PATH` | `apps/api/Dockerfile` | API Dockerfile path |
| `WEB_DOCKERFILE_PATH` | `apps/web/Dockerfile` | Web Dockerfile path |
| `API_IMAGE_NAME` | `api` | API image name inside the registry namespace |
| `WEB_IMAGE_NAME` | `web` | Web image name inside the registry namespace |
| `SECONDARY_IMAGE_TAG` | unset | Optional second tag to publish for both images, for example `latest` |
| `WEB_NEXT_PUBLIC_API_URL` | unset | Specific override for the required browser API URL build arg |
| `NEXT_PUBLIC_API_URL` | unset | Standard browser API URL build arg. The publish script uses this when `WEB_NEXT_PUBLIC_API_URL` is not set |

Example:

```bash
export REGISTRY_HOST="registry.example.internal"
export IMAGE_NAMESPACE="accounting-apps"
export REGISTRY_USERNAME="publisher"
export REGISTRY_PASSWORD="<registry-secret>"
export IMAGE_TAG="2026-06-13"
export SECONDARY_IMAGE_TAG="latest"
export API_IMAGE_NAME="api"
export WEB_IMAGE_NAME="web"
export NEXT_PUBLIC_API_URL="https://app.example.com/backend"

pnpm publish:container:images
```

The script fails fast on missing configuration, requires a real browser API URL for the web image, logs in with `--password-stdin`, and prints the published image references at the end so you can hand them off to whatever private deployment or GitOps system you use.

### Docker Compose (full stack)

```bash
cp .env.example .env        # fill in secrets
docker compose up -d --build
pnpm --filter @ksiegowy/api exec prisma migrate deploy --schema prisma/schema.prisma
pnpm --filter @ksiegowy/household-service exec prisma migrate deploy --schema prisma/schema.prisma
```

File uploads are persisted via a bind mount at `./storage` on the host.

### Bare Node.js (VPS)

```bash
# System dependencies
apt-get install -y poppler-utils tesseract-ocr tesseract-ocr-pol

pnpm install --frozen-lockfile
pnpm --filter @ksiegowy/api exec prisma migrate deploy --schema prisma/schema.prisma
pnpm --filter @ksiegowy/household-service exec prisma migrate deploy --schema prisma/schema.prisma
pnpm build
node apps/api/dist/main.js
```

For a more detailed private-registry publishing guide, see [docs/infrastructure.md](docs/infrastructure.md#local-private-registry-image-publishing).

## Roles

| Role | Permissions |
|------|------------|
| `ADMIN` | Full access — manage company settings, members, invoices |
| `ACCOUNTANT` | Create and manage invoices, contractors, reports |
| `VIEWER` | Read-only access |

## License

Private — all rights reserved.
