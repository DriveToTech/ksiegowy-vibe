# Architecture

This document describes the architecture of `ksiegowy-vibe` using C4 model diagrams and key flow diagrams.

---

## C4 Level 1 — System Context

Shows how the system fits into the world and who/what interacts with it.

```mermaid
C4Context
  title System Context — ksiegowy-vibe

  Person(user, "Accountant / Admin", "Manages invoices, contractors and company settings via browser")

  System(ksiegowy, "ksiegowy-vibe", "Self-hosted Polish VAT accounting platform with KSeF integration")

  System_Ext(google_oauth, "Google OAuth2", "User authentication via Google accounts")
  System_Ext(ksef, "KSeF (MF)", "Poland's National e-Invoice System — FA(3) XML submission and incoming invoice sync")
  System_Ext(gus, "GUS API", "Polish business registry — NIP/company lookup")
  System_Ext(openrouter, "OpenRouter API", "Vision LLM fallback for OCR of uploaded invoices")
  System_Ext(gdrive, "Google Drive", "Cloud backup for uploaded files and generated PDFs/XMLs")

  Rel(user, ksiegowy, "Uses", "HTTPS")
  Rel(ksiegowy, google_oauth, "Authenticates via", "HTTPS / OAuth2")
  Rel(ksiegowy, ksef, "Submits outgoing invoices, syncs incoming invoices", "HTTPS / REST")
  Rel(ksiegowy, gus, "Looks up company data by NIP", "HTTPS / REST")
  Rel(ksiegowy, openrouter, "Calls for vision OCR when Tesseract fails", "HTTPS / REST")
  Rel(ksiegowy, gdrive, "Uploads backup archives", "HTTPS / REST")
```

---

## C4 Level 2 — Containers

Shows the deployable units inside the system and how they communicate.

```mermaid
C4Container
  title Container Diagram — ksiegowy-vibe

  Person(user, "User", "Browser")

  System_Boundary(ksiegowy, "ksiegowy-vibe") {
    Container(web, "Web", "Next.js 16 / React 19", "Server-side rendered frontend. App Router with React Server Components. Port 3000.")
    Container(api, "API", "Fastify 5 / TypeScript / Node.js 24", "REST API. Handles business logic, auth, KSeF integration, OCR, PDF/XML generation. Port 3001.")
    ContainerDb(db, "Business Database", "PostgreSQL 17", "Stores companies, invoices, contractors, KSeF audit trails, and backup records.")
    ContainerDb(household_db, "Household Database", "PostgreSQL 17", "Separate ksiegowy_household database for household tenancy, ledger, goals, investments, and reports.")
    ContainerDb(storage, "File Storage", "Local filesystem (./storage)", "Stores uploaded PDFs/images, generated FA(3) XML files, and invoice PDFs.")
  }

  System_Ext(google_oauth, "Google OAuth2")
  System_Ext(ksef, "KSeF API")
  System_Ext(gus, "GUS API")
  System_Ext(openrouter, "OpenRouter API")
  System_Ext(gdrive, "Google Drive")

  Rel(user, web, "Navigates", "HTTPS :3000")
  Rel(web, api, "Calls REST endpoints", "HTTP :3001 / JWT cookie")
  Rel(api, db, "Reads/writes", "Prisma ORM / TCP")
  Rel(api, household_db, "Reads/writes household data", "household-service Prisma ORM / TCP")
  Rel(api, storage, "Reads/writes files", "Filesystem")
  Rel(api, google_oauth, "Authenticates users", "HTTPS / OAuth2")
  Rel(api, ksef, "Submits and syncs invoices", "HTTPS / REST")
  Rel(api, gus, "Looks up company by NIP", "HTTPS / REST")
  Rel(api, openrouter, "OCR fallback", "HTTPS / REST")
  Rel(api, gdrive, "Backup uploads", "HTTPS / REST")
```

---

## C4 Level 3 — API Components

Zooms into the API container to show its internal building blocks.

```mermaid
C4Component
  title Component Diagram — API (Fastify)

  System_Boundary(api, "API — apps/api") {

    Boundary(routes, "Routes Layer") {
      Component(route_auth, "auth/google", "Fastify route", "Google OAuth2 login and callback")
      Component(route_companies, "companies/company-*", "Fastify routes", "One thin file per sub-resource: lookup, profile, KSeF settings")
      Component(route_company_backup_policy, "companies/backup-policy", "Fastify route", "Company ADMIN Google Drive backup policy and manual trigger")
      Component(route_company_backup_status, "companies/backup-status", "Fastify route", "Company ADMIN read-only backup status for settings")
      Component(route_invoices, "invoices/outgoing*", "Fastify routes", "One thin file per sub-resource: catalog, draft, issuance, delivery, KSeF, correction, payment")
      Component(route_incoming, "invoices/incoming*", "Fastify routes", "One thin file per sub-resource: upload, catalog, OCR status, review, KSeF sync")
      Component(route_contractors, "contractors", "Fastify route", "Contractor CRUD, turnover-annotated list, per-contractor financial summary")
      Component(route_contractor_rates, "contractor-service-rates.routes", "Fastify route", "Per-contractor service rate overrides")
      Component(route_members, "members", "Fastify route", "Company membership and roles")
      Component(route_reports, "reports", "Fastify route", "VAT register and CSV export")
      Component(route_household_investments, "household/investments.routes", "Fastify route", "Visible portfolio, owner-checked journal mutations, valuation history, contributions")
      Component(route_household_reports, "household/reports.routes", "Fastify route", "Canonical household summary, informational tax evidence, CSV/PDF export")
      Component(route_ksef, "ksef", "Fastify route", "KSeF queue status and session management")
      Component(route_backup, "backup", "Fastify route", "Platform/ops backup endpoints (legacy provider routes)")
    }

    Boundary(services, "Service Layer") {
      Component(svc_invoice, "InvoiceService", "TypeScript class", "Invoice business logic: create, issue, VAT totals, PDF/XML generation")
      Component(svc_invoice_query, "InvoiceQueryService", "TypeScript class", "Filtered, paginated invoice list and single invoice read")
      Component(svc_invoice_draft, "InvoiceDraftService", "TypeScript class", "Create, edit and revert-to-draft")
      Component(svc_invoice_issuance, "InvoiceIssuanceService", "TypeScript class", "Issues a draft, persists PDF and XML, finalizes, triggers backup")
      Component(svc_invoice_document, "InvoiceDocumentService", "TypeScript class", "Reads the stored PDF and FA(3) XML for download")
      Component(svc_invoice_payment, "InvoicePaymentService", "TypeScript class", "Records the amount received")
      Component(svc_invoice_ksef_lifecycle, "InvoiceKsefLifecycleService", "TypeScript class", "Submit, reconcile and poll one invoice, with client-safe errors")
      Component(svc_invoice_email, "InvoiceEmailService", "TypeScript class", "Sends the issued invoice PDF to the buyer via Resend; e-mail copy in invoice-email.template.ts")
      Component(svc_invoice_correction, "InvoiceCorrectionService", "TypeScript class", "Creates KOR correction drafts for invoices accepted by KSeF, idempotent per request")
      Component(svc_company, "CompanyService", "TypeScript class", "List, read, create and update companies")
      Component(svc_company_ksef_settings, "CompanyKsefSettingsService", "TypeScript class", "KSeF tokens per environment and the default environment")
      Component(svc_incoming_upload, "IncomingInvoiceUploadService", "TypeScript class", "Creates the invoice, stores the scan, starts OCR")
      Component(svc_incoming_query, "IncomingInvoiceQueryService", "TypeScript class", "Incoming invoice list, detail and OCR status")
      Component(svc_incoming_review, "IncomingInvoiceReviewService", "TypeScript class", "Confirm and reject after review")
      Component(svc_ksef, "KsefService", "TypeScript class", "KSeF session auth, outgoing submission, offline queue retry")
      Component(svc_ksef_incoming, "KsefIncomingService", "TypeScript class", "Sync incoming invoices from KSeF, upsert by ksefReference")
      Component(svc_ocr, "OcrProcessor", "TypeScript module", "Orchestrates Tesseract + OpenRouter OCR; validates extracted schema")
      Component(svc_backup, "BackupService", "TypeScript module", "Google Drive and iCloud providers + company backup policy scheduler")
      Component(svc_registry, "CompanyRegistryService", "TypeScript class", "GUS API NIP lookup")
      Component(svc_contractor_financials, "ContractorFinancialsService", "TypeScript module", "Turnover/outstanding aggregation per contractor, excluding FORMAL corrections")
      Component(svc_household_investment, "Investment domain service", "TypeScript module", "Owner-scoped positions, immutable journal, projections, allocation, valuation history")
      Component(svc_household_report, "Household report service", "TypeScript module", "Visible cash flow, net-worth completeness, prior-year comparison, IKZE evidence")
    }

    Boundary(plugins, "Plugins") {
      Component(plugin_prisma, "PrismaPlugin", "Fastify plugin", "Provides Prisma client via fastify.prisma")
      Component(plugin_auth, "AuthPlugin", "Fastify plugin", "JWT verification only (identity: sub, email, name)")
      Component(plugin_membership, "CompanyMembershipPlugin", "Fastify plugin", "requireCompanyRole(minimumRole) preHandler: live CompanyMembership lookup, 404 non-member on company REST routes, 403 low role")
    }

    Boundary(packages, "Internal Packages") {
      Component(pkg_fa3, "@ksiegowy/fa3-xml", "TypeScript package", "Builds, parses and XSD-validates FA(3) XML invoices")
      Component(pkg_pdf, "@ksiegowy/pdf-templates", "TypeScript package", "Generates invoice PDFs via Puppeteer")
      Component(pkg_ksef_client, "@ksiegowy/ksef-client", "TypeScript package", "HTTP client for the KSeF REST API")
      Component(pkg_utils, "@ksiegowy/shared-utils", "TypeScript package", "Encryption, NIP validation, VAT calc, Polish number-to-words")
    }
  }

  ContainerDb(db, "PostgreSQL 17")
  ContainerDb(storage, "File Storage")
  System_Ext(ksef_ext, "KSeF API")
  System_Ext(openrouter_ext, "OpenRouter API")
  System_Ext(gdrive_ext, "Google Drive")

  Rel(route_invoices, svc_invoice, "Calls")
  Rel(route_invoices, svc_ksef, "Calls")
  Rel(route_invoices, svc_invoice_email, "Calls")
  Rel(route_incoming, svc_incoming_upload, "Calls")
  Rel(route_incoming, svc_incoming_query, "Calls")
  Rel(route_incoming, svc_incoming_review, "Calls")
  Rel(svc_incoming_upload, svc_ocr, "Starts")
  Rel(route_companies, svc_company, "Calls")
  Rel(route_companies, svc_company_ksef_settings, "Calls")
  Rel(route_incoming, svc_ksef_incoming, "Calls")
  Rel(route_backup, svc_backup, "Calls")
  Rel(route_company_backup_policy, svc_backup, "Calls")
  Rel(route_companies, svc_registry, "Calls")
   Rel(route_contractors, svc_contractor_financials, "Calls")
   Rel(route_household_investments, svc_household_investment, "Calls")
   Rel(route_household_reports, svc_household_report, "Calls")

  Rel(svc_invoice, pkg_fa3, "Builds FA(3) XML")
  Rel(svc_invoice, pkg_pdf, "Generates PDF")
  Rel(svc_invoice, pkg_utils, "VAT calc, encryption")
  Rel(svc_ksef, pkg_ksef_client, "Submits invoices")
  Rel(svc_ksef_incoming, pkg_ksef_client, "Queries KSeF")

  Rel(svc_invoice, plugin_prisma, "DB queries")
  Rel(svc_ksef, plugin_prisma, "DB queries")
  Rel(svc_ocr, openrouter_ext, "Vision LLM fallback")
  Rel(svc_backup, gdrive_ext, "Uploads files")
  Rel(pkg_ksef_client, ksef_ext, "REST calls")
   Rel(svc_invoice, storage, "Writes PDF/XML")
    Rel(svc_household_investment, household_db, "Reads/writes journal and projections")
    Rel(svc_household_report, household_db, "Reads visible report data")
```

---

## Route data access

Route files validate input, authorize and map HTTP responses. They pass `fastify.prisma` to a
domain service and do not query it themselves. Services throw `CompanyDomainError` for 4xx
business failures; the global error handler turns it into the `{ statusCode, error, message }`
body. Advisor routes are not covered by this section.

```mermaid
flowchart LR
    googleRoute["auth/google"] --> userSession["user-session.service"]
    membersRoute["members"] --> membership["company-membership.service"]
    membersRoute --> invite["company-invite.service"]
    contractorsRoute["contractors"] --> contractor["contractor.service"]
    contractorsRoute --> financials["contractor-financials.service"]
    ratesRoute["contractor-service-rates"] --> rate["contractor-service-rate.service"]
    rate --> contractor
    rate --> template["service-template.service"]
    templatesRoute["service-templates"] --> template
    ksefRoute["ksef"] --> queue["ksef-offline-queue.service"]
    reportsRoute["reports"] --> vatRegister["vat-register.service"]
    filesRoute["files/serve"] --> storage["storage/local-fs"]
    backupRoute["backup"] --> manualBackup["backup/manual-google-drive-backup"]
    readyRoute["ready"] --> readiness["database-readiness"]
```

---

## Contractor Financials

`GET /companies/:companyId/contractors` accepts `status` (`active` | `inactive` | `all`,
default `active`) and `year` (default current UTC year) querystring parameters. Each
contractor in the response now carries `turnover` (year-to-date gross, decimal string)
and `turnoverYear`. `GET /companies/:companyId/contractors/:id/summary` returns a
per-contractor card: year-scoped `turnover`/`paidThisYear`, an **all-time** `outstanding`
balance (a prior year's unpaid invoice is still owed this year, so it is never
year-scoped), and up to 3 `recentDocuments` (newest first, not year-scoped, so a
dormant contractor still shows its history).

Both are backed by `apps/api/src/services/contractor-financials.service.ts`. Every
aggregate query there filters `status: 'ISSUED'` and, critically, `NOT: { correctionMode:
'FORMAL' }`: a FORMAL correction stores a full positive duplicate of the original
invoice's totals (KSeF "formal correction" = same amounts, corrected metadata only), so
including it would roughly double the contractor's turnover. CANCELLATION corrections
store negative totals and stay included — they net the sum back down to the correct
figure. Money is handled exclusively via Prisma `Decimal` arithmetic (never
`parseFloat`/JS number math), and `outstanding` is clamped at zero to avoid showing a
misleading negative balance on overpayment.

The list endpoint stays at 2 queries (contractors + one `groupBy` for turnover); the
summary endpoint runs its 3 queries (year aggregate, all-time aggregate, recent
documents) in a single `Promise.all`.

The per-contractor service-rate CRUD (`/companies/:companyId/contractors/:id/service-rates`)
lives in its own route file, `contractor-service-rates.routes.ts`, split out from
`contractors.ts` to keep contractor identity/financials and rate-override management as
separate concerns.

---

## Flow Diagrams

### Outgoing Invoice Lifecycle

```mermaid
flowchart TD
    A([User creates invoice]) --> B[Save as DRAFT\nInvoice + InvoiceLines stored in DB]
    B --> C{Edit / add lines}
    C -->|continue editing| B
    C -->|issue| D[Issue invoice\nCalculate VAT breakdown\nGenerate FA3 XML\nGenerate PDF\nSave FileRecords\nStatus → ISSUED]
    D --> E{Send to KSeF?}
    E -->|yes| F{KSeF available?}
    F -->|yes| G[Submit FA3 XML to KSeF\nKsefSubmission → SUBMITTED\nInvoice.status stays ISSUED\nInvoice.ksefStatus → SUBMITTED]
    F -->|no| H[Enqueue offline\nKsefSubmission → OFFLINE_QUEUED]
    H --> I[Daily cron retries queue]
    I --> F
    G --> J{Poll KSeF status}
    J -->|accepted| K[KsefSubmission → ACCEPTED\nStore KSeF reference number\nInvoice.ksefStatus → ACCEPTED]
    J -->|rejected| L[KsefSubmission → REJECTED\nInvoice.ksefStatus → REJECTED\nLog error]
    K --> N{Need correction?}
    N -->|yes| O[Create KOR draft from accepted original\nPersist original invoice number, issue date, and KSeF reference]
    O --> D
    N -->|no| P([Invoice stays accepted])
    E -->|no, keep issued| M([Invoice stays ISSUED])
```

### Invoice Issuance Flow

`POST /companies/:companyId/invoices/:id/issue` only resolves the KSeF environment and serializes the result in the route; `InvoiceIssuanceService` owns the rest. The number reservation and the final status are the transactions inside `invoice-issuance-transaction.service.ts`.

```mermaid
sequenceDiagram
    participant Route as invoices/outgoing-issuance
    participant Service as InvoiceIssuanceService
    participant DB as PostgreSQL
    participant Storage as File Storage

    Route->>Service: issueInvoice(companyId, invoiceId, environment)
    Service->>DB: invoice status
    alt already ISSUED
        Service->>Storage: read stored PDF and XML (409 if either is missing)
    else
        Service->>DB: issueInvoice (reserve number, ISSUING, build PDF and XML)
        Service->>Storage: save PDF, then XML
        Service->>DB: finalizeInvoiceIssuance (verify files, ISSUED)
        Service-)Service: trigger company backup (not awaited)
    end
    Service->>DB: invoice with lines, VAT breakdown, KSeF state
    Service-->>Route: invoice, or InvoiceDomainError
```

### Invoice and KSeF service modules

Draft creation, numbering, issuance and each KSeF operation live in separate modules. Arrows point from the importer to its dependency.

```mermaid
flowchart TD
  Draft[invoice-draft.service] --> Creation[invoice-draft-creation.service]
  Issuance[invoice-issuance.service] --> Transaction[invoice-issuance-transaction.service]
  Transaction --> Numbering[invoice-numbering.service]
  Transaction --> Snapshot[invoice-issuance-snapshot]
  Lifecycle[invoice-ksef-lifecycle.service] --> Submission[invoice-ksef-submission.service]
  Lifecycle --> Status[ksef-submission-status.service]
  Cron[lib/cron] --> Queue[ksef-offline-queue.service]
  Queue --> Submission
  Queue --> Status
  Incoming[ksef-incoming.service] --> Session[ksef-session.service]
  Submission --> Session
  Status --> Session
  Status --> State[invoice-ksef-state.service]
```

### Invoice E-mail Flow

`POST /companies/:companyId/invoices/:id/send-email` only resolves the KSeF environment in the route; `InvoiceEmailService` owns the rest.

```mermaid
sequenceDiagram
    participant Route as invoices/outgoing-delivery
    participant Service as InvoiceEmailService
    participant DB as PostgreSQL
    participant Storage as File Storage
    participant Resend

    Route->>Service: sendInvoiceEmail(companyId, invoiceId, environment)
    Service->>DB: invoice + company, contractor, latest PDF record
    Service->>Storage: read PDF
    Service->>Resend: send (subject and HTML from invoice-email.template.ts)
    Service-->>Route: emailId, or InvoiceDomainError
```

### Invoice Correction Flow

`POST /companies/:companyId/invoices/:id/correct` only resolves the KSeF environment and serializes the result in the route; `InvoiceCorrectionService` owns the rest. A new draft answers 201, a repeated request 200.

```mermaid
sequenceDiagram
    participant Route as invoices/outgoing-correction
    participant Service as InvoiceCorrectionService
    participant DB as PostgreSQL

    Route->>Service: createCorrection(companyId, invoiceId, environment, request)
    Service->>DB: original invoice with lines, VAT breakdown, KSeF state
    Service->>Service: require KSeF accepted, normalize request, hash it
    rect rgb(240, 240, 240)
        Note over Service,DB: one transaction
        Service->>DB: find correction by request hash
        Service->>DB: lock original (FOR UPDATE)
        Service->>DB: create KOR draft
    end
    Note over Service,DB: on a unique-hash race (P2002) the existing draft is read back
    Service-->>Route: correction and wasAlreadyCreated, or InvoiceDomainError
```

### API Error Flow

Services throw typed errors and never import Fastify. The global handler (`apps/api/src/plugins/error-handler.ts`) is the only place that maps them to HTTP.

```mermaid
flowchart LR
  Service["Service layer<br/>throws InvoiceDomainError / KsefClientError / unknown"] --> Handler["Global error handler<br/>(fastify-plugin)"]
  Routes["Routes<br/>httpErrors, schema validation"] --> Handler
  Handler -->|"4xx passthrough, typed errors"| Body["{ statusCode, error, message, code? }"]
  Handler -->|"KsefClientError: 502 / 504 (no details)"| Body
  Handler -->|"unknown: log + generic 500"| Body
  Body --> Web["web clientFetch<br/>ApiClientError"]
```

### Incoming invoice and company route layout

Route files handle authentication, roles, schemas, input checks and serialization; services own the queries, transactions and business rules.

```mermaid
flowchart LR
  incoming[incoming.ts] --> upload[incoming-upload.ts] --> Upload[IncomingInvoiceUploadService]
  incoming --> catalog[incoming-catalog.ts] --> Query[IncomingInvoiceQueryService]
  incoming --> status[incoming-ocr-status.ts] --> Query
  incoming --> review[incoming-review.ts] --> Review[IncomingInvoiceReviewService]
  incoming --> sync[incoming-ksef-sync.ts] --> Sync[syncIncomingInvoicesFromKsef]
  companies[companies.ts] --> lookup[company-lookup.ts] --> Registry[company-registry.service]
  companies --> profile[company-profile.ts] --> Company[CompanyService]
  companies --> ksef[company-ksef.ts] --> Settings[CompanyKsefSettingsService]
```

### Incoming Invoice — OCR Upload

```mermaid
flowchart TD
    A([User uploads PDF or image]) --> B[Store file in ./storage\nCreate FileRecord\nIncomingInvoice → UPLOADED]
    B --> C[Start OCR processing\nStatus → OCR_PROCESSING]
    C --> D{Try Tesseract\nlocal Polish OCR}
    D -->|success| E[Extract invoice fields\nValidate schema\nConfidence score]
    D -->|fail / low confidence| F[Call OpenRouter\nvision LLM fallback]
    F --> E
    E --> G[Status → OCR_DONE\nStore extracted data\nStore warnings]
    G --> H([User reviews OCR results])
    H --> I{Confirm or reject?}
    I -->|confirm| J[Link to Contractor optional\nStatus → CONFIRMED]
    I -->|reject| K[Status → REJECTED]
```

### Incoming Invoice — KSeF Sync

```mermaid
flowchart TD
    A([User triggers KSeF sync\nor scheduled run]) --> B[Create KsefIncomingSync record\nStatus → IN_PROGRESS]
    B --> C[Authenticate KSeF session\nusing encrypted token]
    C --> D[Query KSeF for invoices\nwhere company is buyer\nfor requested date range]
    D --> E{For each invoice\nfrom KSeF}
    E --> F{Exists in DB\nby ksefReference?}
    F -->|yes| G[Update existing\nIncomingInvoice]
    F -->|no| H[Create new\nIncomingInvoice\nStatus → KSEF_SYNCED]
    G --> I{More invoices?}
    H --> I
    I -->|yes| E
    I -->|no| J[KsefIncomingSync → COMPLETED\nStore count of synced invoices]
    J --> K([Invoices visible\nin Incoming view])
```

### Authentication Flow

```mermaid
sequenceDiagram
    actor User as User (Browser)
    participant Web as Web (Next.js)
    participant API as API (Fastify)
    participant Google as Google OAuth2
    participant DB as PostgreSQL

    User->>Web: Click "Sign in with Google"
    Web->>API: GET /auth/google
    API->>Google: Redirect to OAuth consent
    Google-->>User: Show consent screen
    User->>Google: Approve
    Google->>API: Callback with auth code
    API->>Google: Exchange code for tokens
    Google-->>API: Access token + user info
    API->>API: Upsert User record in DB
    API->>API: Sign JWT access token + refresh token
    API-->>Web: Set httpOnly cookies (auth_token, refresh_token)
    Web-->>User: Redirect to /dashboard

    Note over User,Web: First run — no company yet
    Web->>Web: /dashboard finds no active company
    Web-->>User: Redirect to /onboarding (company → KSeF → invite)
    Note over User,Web: The JWT carries identity only, so a new company needs no re-mint;<br/>the next request finds the new CompanyMembership row

    Note over User,API: Subsequent requests
    User->>Web: Navigate to page
    Web->>API: REST call with auth_token cookie
    API->>API: Verify JWT signature (identity only)
    API->>DB: requireCompanyRole: find CompanyMembership by (companyId, userId)
    alt no membership
        API-->>Web: 404 Company not found
    else role below required minimum
        API-->>Web: 403 Insufficient role
    else authorized
        API-->>Web: Response
    end
    Web-->>User: Rendered page

    Note over API: Company REST routes only. Advisor routes answer 403 ACCESS_DENIED<br/>and household routes use their own live guard.

    Note over User,API: Token refresh
    Web->>API: GET /api/session/refresh (refresh_token cookie)
    API->>API: Verify refresh token
    API-->>Web: New auth_token cookie
```

### Package Dependency Graph

```mermaid
flowchart LR
    subgraph apps["Apps"]
        API["apps/api\nFastify REST API"]
        WEB["apps/web\nNext.js Frontend"]
        E2E["apps/e2e\nPlaywright Tests"]
    end

    subgraph packages["Shared Packages"]
        TYPES["@ksiegowy/types\nShared TypeScript types"]
        UTILS["@ksiegowy/shared-utils\nEncryption · NIP · VAT calc"]
        KSEF["@ksiegowy/ksef-client\nKSeF HTTP client"]
        FA3["@ksiegowy/fa3-xml\nFA3 builder · parser · XSD"]
        PDF["@ksiegowy/pdf-templates\nPuppeteer PDF generator"]
    end

    subgraph services["Domain Services"]
        HOUSEHOLD["@ksiegowy/household-service\nHousehold domain logic + Prisma schema"]
    end

    API --> TYPES
    API --> UTILS
    API --> KSEF
    API --> FA3
    API --> PDF
    API --> HOUSEHOLD

    WEB --> TYPES

    KSEF --> TYPES
    FA3 --> TYPES
    FA3 --> UTILS
    PDF --> TYPES
```

### Shared API contracts (DTOs)

Request/response DTOs live in `packages/types/src/<domain>.ts` as a Zod schema plus its `z.infer` type (`authMeResponseSchema` / `AuthMeResponse`). `packages/types` is **source-only for the web app**: Next.js compiles it through `transpilePackages` and the `@ksiegowy/types/*` tsconfig path, and the web Vitest config aliases the same source files. Its `dist/` is still built for the API: by the CI `typecheck`, `test-unit`, `build` and `test-e2e` jobs ("Build shared packages") and by the API Docker image.

The web app imports per-domain entries (`@ksiegowy/types/auth`), never the barrel. `packages/types` compiles to ESM with NodeNext resolution (the API itself compiles to CommonJS and loads that `dist/`), so the barrel needs explicit `./x.js` specifiers, and Turbopack does not map them to `./x.ts`. Importing the barrel from web reproduces it with `pnpm --filter @ksiegowy/web build`:

```
Error: Turbopack build failed with 6 errors:
Error: Module not found: Can't resolve './advisor.js'
Error: Module not found: Can't resolve './auth.js'
...
./packages/types/src/index.ts:5:1
```

Domain DTO files therefore import only `zod`, no sibling files. ESLint enforces both rules (`no-restricted-imports` in `eslint.config.mjs`). `scripts/smoke-api-image.sh` checks that the API runner image resolves `zod` from `packages/types/dist`. The runner image copies `packages/types/node_modules` for this, because the root `node_modules` holds only `.pnpm`. `apps/api/src/routes/auth/google.test.ts` parses the real `GET /auth/me` response with `authMeResponseSchema`, so drift between the route's inline JSON schema and the shared DTO fails CI.

The session loader (`getAuthSession` / `requireAuthSession` in `apps/web/src/lib/auth.ts`) parses `GET /auth/me` with `authMeResponseSchema`. A contract violation is never read as "signed out", because a redirect to login could loop: it reaches an error boundary. `/` and `/login` use `getOptionalAuthSession()`, which treats other lookup failures as anonymous and rethrows the violation. `app/error.tsx` covers `/`, `/login` and errors thrown by the dashboard and onboarding layouts; errors under `/household` stay with `app/household/error.tsx`. Production builds strip a server error down to its digest, so `ApiClientError` presets `digest` to `RESPONSE_CONTRACT_VIOLATION` and `RouteErrorState` shows the generic translated description for it instead of `error.message`. A 200 body that is not JSON counts as a violation.

```mermaid
flowchart TD
    ME["GET /auth/me"] -->|401| ANONYMOUS["anonymous session\n(protected routes: refresh or login redirect)"]
    ME -->|"200"| PARSE{"authMeResponseSchema"}
    ME -->|"other status / network error"| FAILED["error thrown\n(/ and /login: read as anonymous)"]
    PARSE -->|valid| SESSION["AuthSession"]
    PARSE -->|violation| BOUNDARY["error boundary\n(no redirect)"]
```

Response parsing is **hard**: when a schema is passed to `apiFetch` (server) or `clientFetch` (browser), a payload that misses or mistypes a required field throws `ApiClientError` with code `RESPONSE_CONTRACT_VIOLATION` and the Zod issue paths only (no payload dump). Response schemas are never `.strict()`: unknown fields are stripped, so additive API changes stay compatible. Parse server-side first; reserve browser parsing for critical calls so Zod stays out of the client bundle.

```mermaid
flowchart LR
    DTO["packages/types/src/domain.ts\nZod schema + z.infer type"]
    API["apps/api\nroute handlers"]
    WEBSERVER["apps/web apiFetch\n(Server Components)"]
    WEBCLIENT["apps/web clientFetch\n(browser, critical calls)"]
    MOCK["e2e mock API"]
    ERROR["ApiClientError\nRESPONSE_CONTRACT_VIOLATION"]

    DTO -- "handler types from z.infer\n(auth/me: contract test only)" --> API
    DTO -- "schema.parse(json)" --> WEBSERVER
    DTO -- "schema.parse(json)" --> WEBCLIENT
    MOCK -- "schema.safeParse(response)" --> DTO
    API -. "response contract tests" .-> DTO
    WEBSERVER -- "required field missing" --> ERROR
    WEBCLIENT -- "required field missing" --> ERROR
```

Covered domains (issue #33):

| File | Contracts | Parsed by the web app on the server |
| --- | --- | --- |
| `auth.ts` | `GET /auth/me` | session loader |
| `company.ts` | companies, KSeF settings, registry lookup, request bodies | `/companies` (session loader and `getCompanies`), company detail, KSeF settings |
| `contractor.ts` | contractor, list item with turnover, summary, request bodies | list and detail |
| `service-template.ts` | service templates and contractor rates | both lists |
| `member.ts` | members, invites, request bodies | members and pending invites |
| `household.ts` | households and household members, create body | members |
| `household-ledger.ts` | accounts, categories, categorization rules, transactions, transfers, envelopes, dashboard, request bodies | accounts, categories, transactions, envelopes, dashboard |
| `household-commitment.ts` | commitments, upcoming commitments, amortization schedule, request bodies | list, detail and amortization schedule |
| `household-goal.ts` | goals, overview, movements, automation rules, request bodies | every goal read |
| `household-investment.ts` | portfolio, positions, journal, value history, contributions, request bodies | every investment read |
| `household-report.ts` | report summary, tax evidence, report and export queries | both reports |
| `household-statement-import.ts` | preview, receipt, recent imports, confirm body | recent imports |
| `outgoing-invoice.ts` | invoice list, detail and mutations, e-mail delivery, dashboard summary, query and request bodies | list, detail, dashboard summary |
| `incoming-invoice.ts` | incoming list, detail, upload, confirm, OCR status event, KSeF sync | list and detail |
| `ksef-submission.ts` | KSeF submit, status, reconciliation and offline queue | status |

Detail, create and update of a contractor return no turnover, so `Contractor` and `ContractorWithTurnover` are separate schemas. Browser mutations, the registry lookup and the contractor summary are typed but not parsed. DTO files cannot import each other, so the dashboard lives in `household-ledger.ts` next to the account and envelope schemas it reuses, and `householdGoalMovementResultSchema` takes the transaction schema as an argument. `commitment.coverBreakdown` is a free-form JSON column that no endpoint writes; an unreadable value is read as `null`. The deprecated preview row `issue` is left out of the DTO. Request schemas provide types only: Fastify JSON schemas in the routes still validate input, and changing one means changing the other. `apps/api/src/routes/company-contracts.test.ts` and `apps/api/src/routes/household/household-contracts.test.ts` send real route responses through the shared schemas.

A contract violation always reaches the error boundary. Pages that fall back on a failed lookup (an empty service catalogue, for example) use `.catch(fallbackUnlessContractViolation(fallback))` from `apps/web/src/lib/api-client.ts`: it keeps the fallback for other errors and rethrows the violation. A non-JSON 200 on a parsed read is a violation too.

```mermaid
flowchart TD
    READ["parsed read"] -->|failed| KIND{"contract violation?"}
    KIND -->|yes| BOUNDARY["error boundary"]
    KIND -->|no| FALLBACK["page fallback"]
```

#### Invoices, incoming invoices, KSeF and dashboard

The dashboard lives in `outgoing-invoice.ts` because its recent invoices are invoice list items. The incoming list has no `ksefReference` (its Fastify response schema strips it), so `IncomingInvoiceSummary` lacks it while the upload and detail schemas require it. Line and VAT breakdown rates, the correction impact type and the incoming payment method are free text columns, so responses accept any string. `apps/api/src/routes/invoice-contracts.test.ts` sends real route responses through these schemas.

The invoice detail and edit pages (`rethrowContractViolation`) and the incoming review page (`fallbackUnlessContractViolation`) render their own error states, but rethrow a contract violation. The one exception is the summary read of the dashboard shell: it only feeds sidebar badges on every `/dashboard` page, so any failure hides them, while the overview page's own read still reaches the error boundary.

```mermaid
sequenceDiagram
    participant Page as Server Component
    participant Client as apiFetch
    participant API as Fastify route
    Page->>Client: getInvoice()
    Client->>API: GET /companies/:companyId/invoices/:id
    API-->>Client: 200 JSON
    Client->>Client: invoiceDetailSchema.safeParse()
    alt valid
        Client-->>Page: InvoiceDetail
    else violation
        Client-->>Page: ApiClientError RESPONSE_CONTRACT_VIOLATION
        Page->>Page: rethrow to the error boundary
    end
```

The web app imports DTOs directly from `@ksiegowy/types/<domain>`. Backup DTOs (`company-backup.ts`) are plain TypeScript types without runtime schemas. The e2e mock API checks its successful JSON responses against the same schemas (`apps/e2e/mock-api/response-contracts.js`) and a violation fails the Playwright run; see "Mock response contracts" in the README.

## Contextual advisor

The advisor runs inside the existing Fastify API and Next.js shell. It adds authenticated read-only context assembly, provider transports, validated answer persistence and an optional MCP resource endpoint. No additional microservice is required. An external maintained OAuth issuer is needed for ChatGPT/Claude connectors; browser sign-in remains the existing Google OAuth flow. See [advisor contracts and deployment](specs/tax-advisor.md).

```mermaid
flowchart LR
  Web[Next.js advisor panel or page] --> API[Fastify authenticated advisor routes]
  API --> Database[(Memberships, invoices, private history)]
  API --> Provider[Chosen API provider or Ollama]
  Corpus[Reviewed source file] --> API
  Host[ChatGPT or Claude] --> MCP[Fastify read-only MCP]
  Issuer[External OAuth issuer] --> Host
  MCP --> Database
  Corpus --> MCP
```

Advisor route files handle authentication, authorization, input validation and HTTP or SSE responses; data access lives in the services under `apps/api/src/services/advisor`.

```mermaid
flowchart LR
  Routes[advisor route files] --> Access[advisor-access]
  Routes --> Conversations[advisor-conversations]
  Routes --> Settings[advisor-settings]
  Routes --> Insights[advisor-insights]
  Routes --> Connector[advisor-connector]
  Access --> Database[(PostgreSQL)]
  Conversations --> Database
  Settings --> Database
  Insights --> Database
  Connector --> Database
```
---

## Household Bounded Context (Personal Mode)

Personal/household budgeting is a separate bounded context from company bookkeeping: its own Prisma schema and Postgres database (`ksiegowy_household`), owned end-to-end by the `@ksiegowy/household-service` package (`services/household/`). `apps/api` depends on it as a thin HTTP layer only — no household query logic exists inside `apps/api` itself, and no household service imports from the company/invoice/KSeF services or vice versa.

```mermaid
C4Component
  title Household Bounded Context

  Container_Boundary(api, "apps/api") {
    Component(householdRoutes, "routes/household/*", "Fastify plugins", "Schema validation, live membership guard, HTTP mapping — no business logic")
    Component(householdPlugin, "plugins/household-database.ts", "Fastify plugin", "Decorates fastify.householdDatabase from the package's factory")
     Component(cronJobs, "lib/cron.ts", "node-cron", "Every job runs under a PostgreSQL advisory lock (runJobExclusively). Every 15 min: statement import retention. Daily: commitment generation, renewal reminder sweep, and 04:00 Europe/Warsaw goal automation")
  }

  Container_Boundary(pkg, "@ksiegowy/household-service") {
     Component(domainServices, "src/domain/*.service.ts", "TypeScript", "Household, account, transaction, categorization-rule, statement-import, budget-envelope, commitment, goal, movement, automation — zero Fastify imports")
    ContainerDb(householdDb, "Household Prisma Client", "generated client", "services/household/src/generated/client")
  }

  ContainerDb(householdPostgres, "ksiegowy_household", "PostgreSQL 17", "Separate database from the business schema — no cross-database joins")

  Rel(householdRoutes, domainServices, "Calls", "function calls, fastify.householdDatabase passed in")
  Rel(householdPlugin, domainServices, "Constructs client via", "createHouseholdDatabase()")
   Rel(cronJobs, domainServices, "Calls directly", "generateDueCommitmentTransactions(), runRenewalReminderSweep(), runGoalAutomations()")
  Rel(domainServices, householdDb, "Uses")
  Rel(householdDb, householdPostgres, "Queries", "Prisma / TCP")
```

### Household Goals flow

Goals remain inside the existing household bounded context. The Fastify route
layer validates requests and checks live membership; `@ksiegowy/household-service`
owns goal, movement, automation, visibility, and projection rules; all data is
written to the separate `ksiegowy_household` database. The daily automation job
uses the same package without introducing a second API process or a broker.

```mermaid
sequenceDiagram
    participant Web as Next.js household UI
    participant API as apps/api Fastify
    participant Service as @ksiegowy/household-service
    participant DB as ksiegowy_household
    participant Cron as node-cron 04:00 Europe/Warsaw

    Web->>API: GET/POST/PATCH /households/:id/goals
    API->>Service: live membership + goal operation
    Service->>DB: scoped goal/visibility query or serializable movement write
    DB-->>Service: goal detail, movement, or projection data
    Service-->>API: domain result
    API-->>Web: JSON response
    Cron->>Service: runGoalAutomations()
    Service->>DB: bounded rule windows + idempotent movement transfers
```

Key backend decisions (full detail in [`docs/household-mode.md`](./household-mode.md)):
- **No JWT `households` claim** — every household route does a live `HouseholdMembership` lookup instead, so a removed member loses access immediately rather than after the access-token TTL.
- **Private-account visibility** is enforced by one function, `visibleAccountIds()`, used by every list and aggregate query — a private account owned by someone else is omitted, never returned with a redacted balance.
- **Transfers** between accounts are two `HouseholdTransaction` rows sharing `transferGroupId` (not a `type` enum), so every income/expense/envelope aggregate stays a plain `SUM(amount)` with one `transferGroupId IS NULL` predicate.
- **Cron jobs are exclusive across replicas** via PostgreSQL advisory locks taken on each job's own database (see README "In-process cron jobs and multi-replica locking").
- **Commitment-generation cron is idempotent** at the database level via `@@unique([commitmentId, date])` — a retry or double-run cannot double-charge a commitment.

### Phase 3 investment and report flow

```mermaid
flowchart LR
    Request[Authenticated household request] --> Guard[Live membership guard]
    Guard --> Investment[Investment service]
    Guard --> Report[Canonical report service]
    Investment --> Journal[(InvestmentTransaction journal)]
    Journal --> Projection[Position projection: units, cost basis, valuation]
    Projection --> Portfolio[Visible portfolio and allocation/drift]
    Report --> Ledger[(Visible ledger and categories)]
    Report --> Accounts[(Visible account balances)]
    Report --> Projection
    Portfolio --> JSON[Decimal-string JSON]
    Report --> JSON
    Report --> CSV[Direct private CSV]
    Report --> PDF[HTML-escaped PDF via pdf-templates/Puppeteer]
```

The report service never reads company tables and never adds goals as a
separate net-worth source. Missing manual valuations remain partial data.
`VALUATION_UPDATE` is the only investment journal fact that changes a
position's current value; `BUY`, `SELL`, and `CONTRIBUTION` cannot fabricate a
price.
