# Data Model

This document describes the database schema, entity relationships, enumerations, and key design decisions.

Schema source: [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma)  
Database: PostgreSQL 17, managed by Prisma 6.

---

## Entity Relationship Diagram

```mermaid
erDiagram
    User {
        string id PK
        string email UK
        string googleId UK
        string name
        string avatarUrl
        datetime lastLoginAt
        datetime createdAt
        datetime updatedAt
    }

    Company {
        string id PK
        string nip UK
        string name
        string addressLine1
        string addressLine2
        string email
        string phone
        string bankName
        string bankAccount
        CompanyVatStatus vatStatus
        json invoiceSeq
        string ksefTokenEnc
        string ksefTokenIv
        KsefEnvironment ksefEnv
        datetime createdAt
        datetime updatedAt
    }

    CompanyKsefCredential {
        string id PK
        string companyId FK
        KsefEnvironment environment
        string tokenEnc
        string tokenIv
        datetime createdAt
        datetime updatedAt
    }

    CompanyMembership {
        string id PK
        string companyId FK
        string userId FK
        CompanyMembershipRole role
        datetime createdAt
        datetime updatedAt
    }

    Contractor {
        string id PK
        string companyId FK
        string name
        string nip
        string pesel
        string addressLine1
        string addressLine2
        string countryCode
        string email
        string phone
        string bankAccount
        string notes
        boolean isActive
        datetime createdAt
        datetime updatedAt
    }

    Invoice {
        string id PK
        string companyId FK
        KsefEnvironment environment
        string contractorId FK
        string invoiceNumber
        InvoiceStatus status
        InvoiceType invoiceType
        datetime issueDate
        datetime saleDate
        string sellerName
        string sellerNip
        string buyerName
        string buyerNip
        decimal totalNet
        decimal totalVat
        decimal totalGross
        decimal paymentReceived
        PaymentMethod paymentMethod
        datetime paymentDueDate
        string currency
        string correctedInvoiceId FK
        string correctedKsefRef
        string correctedInvoiceNumber
        string correctionReason
        InvoiceKsefStatus ksefStatus
        string ksefReference
        datetime ksefSubmittedAt
        datetime ksefAcceptedAt
        datetime issuedAt
        datetime createdAt
        datetime updatedAt
    }

    InvoiceLine {
        string id PK
        string invoiceId FK
        int position
        string name
        string unit
        decimal quantity
        decimal unitNetPrice
        string vatRate
        decimal netValue
        decimal vatValue
        decimal grossValue
    }

    InvoiceVatBreakdown {
        string id PK
        string invoiceId FK
        string vatRate
        decimal netAmount
        decimal vatAmount
    }

    KsefSubmission {
        string id PK
        string companyId FK
        string invoiceId FK
        KsefEnvironment environment
        int attemptNumber
        KsefSubmissionStatus status
        string referenceNumber
        string sessionReferenceNumber
        string ksefReference
        string requestHash
        string errorMessage
        int httpStatusCode
        datetime submittedAt
        datetime acceptedAt
        datetime createdAt
    }

    KsefSession {
        string id PK
        string companyId FK
        KsefEnvironment environment
        string tokenEnc
        string tokenIv
        datetime expiresAt
        datetime lastUsedAt
        datetime createdAt
        datetime updatedAt
    }

    InvoiceKsefState {
        string id PK
        string invoiceId FK
        KsefEnvironment environment
        InvoiceKsefStatus status
        string ksefReference
        datetime submittedAt
        datetime acceptedAt
        string lastSubmissionId FK
        datetime createdAt
        datetime updatedAt
    }

    FileRecord {
        string id PK
        string companyId FK
        string invoiceId FK
        string incomingInvoiceId FK
        string type
        string path
        string relativePath
        string mimeType
        int sizeBytes
        string checksum
        datetime backedUpAt
        datetime createdAt
    }

    IncomingInvoice {
        string id PK
        string companyId FK
        string contractorId FK
        IncomingInvoiceStatus status
        string sellerName
        string sellerNip
        string buyerName
        string buyerNip
        string invoiceNumber
        datetime issueDate
        decimal totalNet
        decimal totalVat
        decimal totalGross
        json lineItemsJson
        float ocrConfidence
        json ocrWarnings
        string ocrModel
        string ocrMethod
        KsefEnvironment ksefEnvironment
        string ksefReference
        datetime ksefFetchedAt
        string source
        datetime confirmedAt
        datetime createdAt
        datetime updatedAt
    }

    GoogleDriveCredential {
        string id PK
        string companyId FK, UK
        string credentialsEnc
        string credentialsIv
        datetime expiresAt
        datetime lastBackupAt
        datetime createdAt
        datetime updatedAt
    }

    BackupRun {
        string id PK
        string provider
        string companyId
        string triggerSource
        string status
        int filesCount
        bigint bytesTotal
        string errorMessage
        datetime startedAt
        datetime finishedAt
        datetime createdAt
    }

    CompanyBackupPolicy {
        string id PK
        string companyId FK
        CompanyBackupProvider provider
        boolean automaticOnInvoiceIssued
        CompanyBackupScheduleMode scheduleMode
        int scheduleHour
        int scheduleMinute
        int scheduleDayOfWeek
        string scheduleTimezone
        string lastScheduledRunKey
        datetime lastScheduledRunAt
        datetime createdAt
        datetime updatedAt
    }

    UserInvite {
        string id PK
        string companyId
        string email
        CompanyMembershipRole role
        string token UK
        datetime expiresAt
        datetime acceptedAt
        datetime createdAt
    }

    ServiceTemplate {
        string id PK
        string companyId FK
        string name
        string unit
        string vatRate
        string description
        boolean isActive
        datetime createdAt
        datetime updatedAt
    }

    ContractorServiceRate {
        string id PK
        string contractorId FK
        string serviceTemplateId FK
        decimal unitNetPrice
        string currency
        datetime createdAt
        datetime updatedAt
    }

    KsefIncomingSync {
        string id PK
        string companyId FK
        KsefEnvironment environment
        datetime dateFrom
        datetime dateTo
        int createdCount
        int linkedCount
        int skippedCount
        string errorMessage
        datetime finishedAt
        datetime createdAt
    }

    User ||--o{ CompanyMembership : "has"
    Company ||--o{ CompanyMembership : "has"
    Company ||--o{ CompanyKsefCredential : "stores"
    Company ||--o{ Contractor : "owns"
    Company ||--o{ Invoice : "issues"
    Company ||--o{ IncomingInvoice : "receives"
    Company ||--o{ KsefSession : "holds"
    Company ||--o{ KsefSubmission : "tracks"
    Company ||--o{ FileRecord : "stores"
    Company ||--o{ KsefIncomingSync : "audits"
    Company ||--o{ ServiceTemplate : "defines"
    Company ||--o{ CompanyBackupPolicy : "configures"
    Company ||--o| GoogleDriveCredential : "has"
    Contractor ||--o{ Invoice : "is buyer on"
    Contractor ||--o{ IncomingInvoice : "linked to"
    Contractor ||--o{ ContractorServiceRate : "has"
    Invoice ||--o{ InvoiceLine : "contains"
    Invoice ||--o{ InvoiceVatBreakdown : "has"
    Invoice ||--o{ KsefSubmission : "tracked by"
    Invoice ||--o{ InvoiceKsefState : "tracks per environment"
    Invoice ||--o{ FileRecord : "has"
    Invoice ||--o{ Invoice : "corrected by"
    KsefSubmission ||--o{ InvoiceKsefState : "is last submission for"
    IncomingInvoice ||--o{ FileRecord : "has"
    ServiceTemplate ||--o{ ContractorServiceRate : "priced via"
```

---

## Entities

### User

Represents an authenticated user. Authentication is via Google OAuth2 — `googleId` is the stable identifier from Google.

| Column | Type | Notes |
|--------|------|-------|
| `id` | `cuid` | Primary key |
| `email` | `string` | Unique, used as login identity |
| `googleId` | `string?` | Unique Google account identifier |
| `name` | `string?` | Display name from Google profile |
| `avatarUrl` | `string?` | Profile picture URL |
| `lastLoginAt` | `datetime?` | Updated on every successful login |

A user gains access to companies via `CompanyMembership` records — they have no direct relationship to company data.

---

### Company

The central tenant entity. All application data is scoped to a company.

| Column | Type | Notes |
|--------|------|-------|
| `nip` | `string` | Unique Polish VAT number |
| `vatStatus` | enum | `ACTIVE` / `EXEMPT` / `NO_VAT` |
| `invoiceSeq` | `json` | Invoice number sequence counters per year/series, e.g. `{"2025": 42}` |
| `ksefTokenEnc` | `string?` | Legacy AES-256-GCM encrypted KSeF API token retained during migration to `CompanyKsefCredential` |
| `ksefTokenIv` | `string?` | Legacy encryption IV retained during migration to `CompanyKsefCredential` |
| `ksefEnv` | enum | Company default KSeF environment used as the fallback when no user-selected context is provided |

Per-environment KSeF credentials now live in `CompanyKsefCredential`. The legacy company token columns remain temporarily for rollout compatibility.

---

### CompanyKsefCredential

Environment-scoped KSeF API token storage. This is the target store for separate `TEST` and `PRODUCTION` credentials per company.

| Column | Type | Notes |
|--------|------|-------|
| `environment` | enum | `TEST` or `PRODUCTION` |
| `tokenEnc/tokenIv` | `string` | AES-256-GCM encrypted KSeF API token for that environment |
| `(companyId, environment)` | unique | One credential record per company per environment |

---

### CompanyMembership

Join table between `User` and `Company`. Enforces role-based access control at the API layer.

| Column | Type | Notes |
|--------|------|-------|
| `role` | enum | `ADMIN` / `ACCOUNTANT` / `VIEWER` |
| `(companyId, userId)` | unique | A user can only have one role per company |

Authorization reads this row on every company-scoped request (`requireCompanyRole`); roles are not stored in JWT claims. Removing or demoting the last `ADMIN` of a company is rejected inside a Serializable transaction (`409`), so concurrent demotions cannot leave a company without an administrator.

| Role | Access |
|------|--------|
| `ADMIN` | Full access — company settings, members, invoices, contractors |
| `ACCOUNTANT` | Create and manage invoices, contractors, reports |
| `VIEWER` | Read-only |

---

### Contractor

Buyer or seller in the company's trade network. Scoped to a company; NIP is unique per company.

| Column | Type | Notes |
|--------|------|-------|
| `nip` | `string?` | Polish VAT number; unique within the company |
| `pesel` | `string?` | National ID for natural persons |
| `countryCode` | `string` | Default `"PL"` |
| `isActive` | `bool` | Soft delete flag |
| `(companyId, nip)` | unique | Prevents duplicate NIP per company |

---

### Invoice

Outgoing invoice with a document lifecycle kept separate from the KSeF submission lifecycle. All monetary fields use `Decimal(15, 2)` for precision.

#### Status lifecycle

```mermaid
stateDiagram-v2
    [*] --> DRAFT : created
    DRAFT --> ISSUED : issue action\n(PDF + XML generated)
    DRAFT --> CANCELLED : cancelled
    ISSUED --> CANCELLED : cancelled
```

#### KSeF status lifecycle

```mermaid
stateDiagram-v2
    [*] --> NOT_SENT : invoice created
    NOT_SENT --> QUEUED : queued for submission
    NOT_SENT --> OFFLINE_QUEUED : KSeF unavailable
    OFFLINE_QUEUED --> QUEUED : cron retry, stored XML verified
    OFFLINE_QUEUED --> OFFLINE_QUEUED : stored XML missing or corrupted (blockedReason, no KSeF call)
    QUEUED --> SUBMITTED : HTTP call sent
    SUBMITTED --> ACCEPTED : KSeF confirmed
    SUBMITTED --> REJECTED : KSeF rejected
```

#### Key columns

| Column | Type | Notes |
|--------|------|-------|
| `invoiceNumber` | `string?` | Set on issue; unique per company |
| `invoiceType` | enum | `VAT` standard, `KOR` correction, `ZAL` advance, `ROZ` settlement, `UPR` simplified |
| `totalNet/Vat/Gross` | `Decimal(15,2)` | Aggregated from lines at issue time |
| `correctedInvoiceId` | `string?` | Self-referencing FK — points to the original invoice for `KOR` type |
| `correctedKsefRef` | `string?` | KSeF reference of the original (required by FA(3) spec) |
| `ksefReference` | `string?` | Legacy global KSeF reference retained during rollout to `InvoiceKsefState` |

Environment-aware KSeF state is being moved to `InvoiceKsefState`. The legacy global KSeF columns remain temporarily for rollout compatibility.

---

### InvoiceLine

One line item on an invoice. `position` determines display order and is unique per invoice.

| Column | Type | Notes |
|--------|------|-------|
| `quantity` | `Decimal(15, 4)` | Supports fractional quantities |
| `unitNetPrice` | `Decimal(15, 4)` | Higher precision for unit pricing |
| `vatRate` | `string` | `"23"`, `"8"`, `"5"`, `"0"`, `"ZW"` (exempt), `"NP"` (not subject) |
| `netValue/vatValue/grossValue` | `Decimal(15, 2)` | Pre-calculated and stored for FA(3) XML compliance |
| `(invoiceId, position)` | unique | Enforces ordering uniqueness per invoice |

---

### InvoiceVatBreakdown

Aggregated VAT totals per rate for an invoice. Used directly in the FA(3) XML `P_` fields and in PDF rendering.

| Column | Type | Notes |
|--------|------|-------|
| `vatRate` | `string` | Same values as `InvoiceLine.vatRate` |
| `netAmount/vatAmount` | `Decimal(15, 2)` | Sum of all lines with this rate |
| `(invoiceId, vatRate)` | unique | One row per rate per invoice |

---

### KsefSubmission

Audit trail for every KSeF submission attempt. Supports retry tracking via `attemptNumber`.

| Column | Type | Notes |
|--------|------|-------|
| `environment` | enum | `TEST` or `PRODUCTION` — the KSeF environment used by this submission attempt |
| `attemptNumber` | `int` | Increments on each retry; `(invoiceId, environment, attemptNumber)` is unique |
| `status` | enum | `PENDING` → `SUBMITTED` → `ACCEPTED` / `REJECTED` / `ERROR` |
| `referenceNumber` | `string?` | Invoice reference within the KSeF session (v2 API) |
| `sessionReferenceNumber` | `string?` | KSeF online session reference (v2 API) |
| `ksefReference` | `string?` | Final KSeF identifier after acceptance |
| `requestHash` | `string?` | SHA hash of the submitted XML for deduplication |
| `responseBody` | `string?` | Raw KSeF API response stored for debugging |

---

### KsefSession

Cached KSeF API session token per company and environment. One active session per `(companyId, environment)` pair.

| Column | Type | Notes |
|--------|------|-------|
| `environment` | enum | `TEST` or `PRODUCTION` |
| `tokenEnc/tokenIv` | `string` | AES-256-GCM encrypted session token |
| `expiresAt` | `datetime` | Session expiry — API checks this before reuse |
| `lastUsedAt` | `datetime?` | Updated on each use for session health monitoring |

---

### InvoiceKsefState

Environment-aware KSeF state for an invoice. This model allows the same invoice to have different KSeF lifecycle state in `TEST` and `PRODUCTION`.

| Column | Type | Notes |
|--------|------|-------|
| `environment` | enum | `TEST` or `PRODUCTION` |
| `status` | enum | `NOT_SENT`, `QUEUED`, `SUBMITTED`, `ACCEPTED`, `REJECTED`, `OFFLINE_QUEUED` |
| `ksefReference` | `string?` | Environment-specific KSeF reference |
| `submittedAt/acceptedAt` | `datetime?` | Environment-specific submission lifecycle timestamps |
| `lastSubmissionId` | `string?` | Optional pointer to the latest `KsefSubmission` for this environment |
| `(invoiceId, environment)` | unique | One KSeF state record per invoice per environment |

---

### FileRecord

Tracks every file stored on disk, linking it to invoices or incoming invoices. Used by the backup system.

| Column | Type | Notes |
|--------|------|-------|
| `type` | `string` | `outgoing_pdf`, `outgoing_xml`, `incoming_scan` |
| `path` | `string` | Absolute filesystem path |
| `relativePath` | `string` | Relative to `STORAGE_BASE_PATH` — portable across deployments |
| `checksum` | `string?` | SHA-256 for integrity verification during backup |
| `backedUpAt` | `datetime?` | Generic file-backup marker used by platform-managed providers (company Google Drive policy tracks incremental scope via `GoogleDriveCredential.lastBackupAt`) |

---

### IncomingInvoice

Incoming invoice received either via OCR upload or KSeF sync.

#### Status lifecycle

```mermaid
stateDiagram-v2
    [*] --> UPLOADED : file uploaded
    UPLOADED --> OCR_PROCESSING : OCR started
    OCR_PROCESSING --> OCR_DONE : extraction complete
    OCR_PROCESSING --> OCR_FAILED : extraction failed
    OCR_DONE --> CONFIRMED : user confirms
    OCR_DONE --> REJECTED : user rejects
    [*] --> KSEF_SYNCED : synced from KSeF
```

#### Key columns

| Column | Type | Notes |
|--------|------|-------|
| `source` | `string` | `"upload"` (OCR) or `"ksef"` (synced) |
| `lineItemsJson` | `json?` | Raw extracted line items from OCR |
| `ocrConfidence` | `float?` | 0–1 confidence score from OCR engine |
| `ocrWarnings` | `json?` | Array of field-level warnings from extraction |
| `ocrModel` | `string?` | Model identifier used (e.g. `"tesseract"`, `"openrouter/..."`) |
| `ocrMethod` | `string?` | `"tesseract"` or `"openrouter"` |
| `ksefEnvironment` | `enum?` | Present for KSeF-linked records to distinguish `TEST` vs `PRODUCTION` origin |
| `ksefReference` | `string?` | KSeF reference — used to deduplicate during sync |
| `ksefFetchedAt` | `datetime?` | When this record was last synced from KSeF |

---

### GoogleDriveCredential

Stores Google Drive OAuth2 credentials for backup, encrypted at rest. One record per company.

| Column | Type | Notes |
|--------|------|-------|
| `credentialsEnc/credentialsIv` | `string` | AES-256-GCM encrypted JSON `{access_token, refresh_token, expiry_date}` |
| `expiresAt` | `datetime` | OAuth2 token expiry — API refreshes before use |
| `requiresReauthorization` | `boolean` | Persisted connection health flag set after Google returns `invalid_grant`; cleared on successful OAuth reconnect |
| `lastBackupAt` | `datetime?` | Timestamp of last successful backup for this company |

---

### BackupRun

Audit log for each backup job execution. Not scoped to a single company — one row per run per provider.

| Column | Type | Notes |
|--------|------|-------|
| `provider` | `string` | `"gdrive"` or `"icloud"` |
| `companyId` | `string?` | `null` for platform-scoped runs, populated for company-scoped Google Drive runs |
| `triggerSource` | `string?` | Source of run trigger (`platform_schedule`, `manual_admin`, `manual_platform` (legacy: historical rows only, no longer written), `invoice_issued`, `policy_schedule`) |
| `status` | `string` | `"success"` or `"error"` |
| `filesCount` | `int` | Number of files processed |
| `bytesTotal` | `bigint` | Total bytes uploaded in this run |

---

### CompanyBackupPolicy

Company-scoped policy for Google Drive backup behavior controlled by company admins.

| Column | Type | Notes |
|--------|------|-------|
| `provider` | `enum` | Currently only `GOOGLE_DRIVE` |
| `automaticOnInvoiceIssued` | `boolean` | Runs company Google Drive backup after issued invoice files are persisted |
| `scheduleMode` | `enum` | `MANUAL`, `DAILY`, `WEEKLY` |
| `scheduleHour` | `int?` | Local hour (`0-23`) for `DAILY`/`WEEKLY` |
| `scheduleMinute` | `int?` | Local minute (`0-59`) for `DAILY`/`WEEKLY` |
| `scheduleDayOfWeek` | `int?` | Weekly day (`1=Monday ... 7=Sunday`) for `WEEKLY` |
| `scheduleTimezone` | `string` | IANA timezone used for schedule evaluation (default `Europe/Warsaw`) |
| `lastScheduledRunKey` | `string?` | Deduplication key used by scheduled one-shot job per schedule slot |
| `lastScheduledRunAt` | `datetime?` | Last schedule slot execution timestamp |

---

### UserInvite

One-time invitation token for adding a new member to a company.

| Column | Type | Notes |
|--------|------|-------|
| `token` | `string` | Unique random token sent in invitation email |
| `expiresAt` | `datetime` | Token expiry |
| `acceptedAt` | `datetime?` | Set when the invitee accepts; null = pending |

---

### ServiceTemplate

Reusable service/product definitions shared across a company's invoices. Serves as a catalog for invoice line items.

| Column | Type | Notes |
|--------|------|-------|
| `vatRate` | `string` | Default VAT rate for this service |
| `unit` | `string` | Default unit, e.g. `"szt."`, `"godz."` |
| `isActive` | `bool` | Soft delete; inactive templates excluded from selectors |

---

### ContractorServiceRate

Contractor-specific pricing for a service template. Allows different prices for different clients.

| Column | Type | Notes |
|--------|------|-------|
| `unitNetPrice` | `Decimal(15, 4)` | Net price per unit for this contractor |
| `(contractorId, serviceTemplateId)` | unique | One rate per service per contractor |

---

### KsefIncomingSync

Audit trail for KSeF incoming invoice sync runs.

| Column | Type | Notes |
|--------|------|-------|
| `environment` | enum | `TEST` or `PRODUCTION` — the KSeF environment used for the sync run |
| `dateFrom/dateTo` | `datetime` | The query window sent to KSeF |
| `createdCount` | `int` | New `IncomingInvoice` records created |
| `linkedCount` | `int` | Existing upload records linked to KSeF references |
| `skippedCount` | `int` | Duplicates skipped |
| `errorMessage` | `string?` | Set if the sync failed partway through |
| `finishedAt` | `datetime?` | Null while in progress |

---

## Enumerations

### `CompanyVatStatus`
| Value | Meaning |
|-------|---------|
| `ACTIVE` | Company is an active VAT payer |
| `EXEMPT` | VAT-exempt (e.g. below threshold) |
| `NO_VAT` | Not a VAT entity |

### `KsefEnvironment`
| Value | Meaning |
|-------|---------|
| `TEST` | KSeF test environment (`ap-test.ksef.mf.gov.pl`) |
| `PRODUCTION` | KSeF production environment |

### `CompanyMembershipRole`
| Value | Meaning |
|-------|---------|
| `ADMIN` | Full access including settings and member management |
| `ACCOUNTANT` | Create/edit invoices, contractors, reports |
| `VIEWER` | Read-only access |

### `InvoiceStatus`
| Value | Meaning |
|-------|---------|
| `DRAFT` | Work in progress, not yet issued |
| `ISSUED` | PDF and FA(3) XML generated; KSeF progress is tracked separately in `ksefStatus` |
| `CANCELLED` | Manually cancelled |

### `InvoiceType`
| Value | FA(3) code | Meaning |
|-------|-----------|---------|
| `VAT` | FA | Standard VAT invoice |
| `KOR` | KOR | Correction invoice |
| `ZAL` | ZAL | Advance invoice |
| `ROZ` | ROZ | Settlement invoice |
| `UPR` | UPR | Simplified invoice |

### `PaymentMethod`
| Value | Meaning |
|-------|---------|
| `BANK_TRANSFER` | Standard bank transfer |
| `CASH` | Cash payment |
| `CARD` | Card payment |
| `OTHER` | Other method |

### `InvoiceKsefStatus`
| Value | Meaning |
|-------|---------|
| `NOT_SENT` | Invoice not submitted to KSeF yet |
| `QUEUED` | Queued internally for submission |
| `SUBMITTED` | HTTP request sent, awaiting response |
| `ACCEPTED` | KSeF returned acceptance |
| `REJECTED` | KSeF returned rejection |
| `OFFLINE_QUEUED` | KSeF was unavailable; will retry via cron. The retry sends the stored issued XML (`outgoing_xml`, checksum verified) and `KsefSubmission.requestHash` equals its SHA-256. If the artifact is missing or fails verification the invoice stays queued and `/ksef/queue` exposes `blockedReason`; restore or regenerate the artifact and backfill `FileRecord.checksum`/`sizeBytes` to unblock |

### `KsefSubmissionStatus`
| Value | Meaning |
|-------|---------|
| `PENDING` | Submission record created, not yet sent |
| `SUBMITTED` | HTTP request completed |
| `ACCEPTED` | KSeF confirmed acceptance |
| `REJECTED` | KSeF rejected the invoice |
| `ERROR` | Network/server error during submission |

### `IncomingInvoiceStatus`
| Value | Meaning |
|-------|---------|
| `UPLOADED` | File stored, OCR not started |
| `OCR_PROCESSING` | OCR job running |
| `OCR_DONE` | Extraction complete, awaiting user review |
| `OCR_FAILED` | OCR could not extract data |
| `CONFIRMED` | User confirmed the extracted data |
| `REJECTED` | User rejected the invoice |
| `KSEF_SYNCED` | Created via KSeF sync, no OCR |

### `CompanyBackupProvider`
| Value | Meaning |
|-------|---------|
| `GOOGLE_DRIVE` | Company policy currently supports Google Drive only |

### `CompanyBackupScheduleMode`
| Value | Meaning |
|-------|---------|
| `MANUAL` | No automatic schedule (manual + invoice-issued trigger only) |
| `DAILY` | Backup executes once per day at configured local time |
| `WEEKLY` | Backup executes once per week at configured local day/time |

### Household goal enumerations

| Enum | Values |
|------|--------|
| `GoalKind` | `ONE_OFF`, `ONGOING`, `NO_CEILING` |
| `GoalStatus` | `ACTIVE`, `PAUSED`, `COMPLETED`, `ARCHIVED` |
| `GoalMovementSource` | `MANUAL`, `AUTOMATION`, `ROUND_UP` |
| `GoalAutomationRuleType` | `FIXED_ON_DAY`, `PERCENT_OF_INCOME_OVER_THRESHOLD`, `ROUND_UP` |

---

## Design Notes

### Multi-tenancy
Every entity is scoped to a `Company` via a `companyId` foreign key. The API enforces isolation by verifying `CompanyMembership` on every company-scoped route before executing any query.

### Encryption at rest
Sensitive credentials are never stored in plaintext:
- **KSeF API token** — `Company.ksefTokenEnc` + `Company.ksefTokenIv`
- **KSeF session token** — `KsefSession.tokenEnc` + `KsefSession.tokenIv`
- **Google Drive credentials** — `GoogleDriveCredential.credentialsEnc` + `GoogleDriveCredential.credentialsIv`

All use AES-256-GCM via `@ksiegowy/shared-utils`. The key is supplied via the `ENCRYPTION_KEY` environment variable.

### Decimal precision
All monetary values use `Decimal(15, 2)` (except unit prices which use `Decimal(15, 4)` for precision before rounding). This matches the FA(3) XML specification requirements for Polish VAT invoices.

### Cascade deletes
Most child records cascade delete when the parent company is deleted. Exceptions:
- `Invoice.contractorId` → `SetNull` (invoices survive contractor deletion)
- `FileRecord.invoiceId` → `SetNull` (file records survive invoice deletion for backup integrity)
- `IncomingInvoice.contractorId` → `SetNull`

### Invoice corrections
A `KOR` (correction) invoice self-references the original via `correctedInvoiceId`. The `corrections` relation allows querying all corrections for an invoice. `correctedKsefRef` is stored separately because corrections submitted to KSeF must reference the original KSeF number, not the internal database ID.

Formal corrections that fix only invoice metadata, such as the original invoice number, can additionally store `correctedInvoiceNumber`. In this mode the correction keeps the original financial values unchanged while still referencing the accepted original invoice in KSeF.

### Invoice number sequencing
`Company.invoiceSeq` is a JSON object keyed by year (and optionally series prefix), e.g. `{"2025": 42, "2025/KOR": 3}`. The API increments the counter atomically when issuing an invoice.

---

## Environment-Aware KSeF Operating Model

The platform supports per-user KSeF environment switching between `TEST` and `PRODUCTION`. This section documents how the environment context is resolved, how credentials and state are scoped, and what happens when an environment is not configured.

### Environment resolution flow

The browser shell stores the selection synchronously in the company-scoped `active_ksef_environment_{companyId}` cookie and sends it as the `x-ksef-environment` header. Financially scoped and KSeF-sensitive mutations require exactly one valid header value, `TEST` or `PRODUCTION`; they do not infer a target environment from a cookie or company default. Read-only resolution (`resolveEffectiveKsefEnvironment`) may retain compatibility fallbacks using this priority:

1. **Explicit request context** — validated `x-ksef-environment` header or environment query value
2. **Legacy cookie** — the active environment cookie during rollout compatibility
3. **Company default** — `Company.ksefEnv`

```mermaid
flowchart TD
    A[User request] --> B{Mutation?}
    B -->|Yes| C{Exactly one valid header?}
    C -->|No| D[Reject request]
    C -->|Yes| G[Resolve credentials for environment]
    B -->|No| E{Header or query value?}
    E -->|Yes| G
    E -->|No| F[Use legacy cookie or company default]
    F --> G
    G --> H{Token found?}
    H -->|Yes| I[Execute KSeF action]
    H -->|No| J[Error: no token configured]
```

### Per-environment credential resolution

`loadCompanyKsefAuthConfiguration` resolves the KSeF API token for the effective environment in this order:

1. **`CompanyKsefCredential`** — the per-environment credential record (`companyId + environment` unique key)
2. **Legacy `Company.ksefTokenEnc/ksefTokenIv`** — only when `Company.ksefEnv` matches the selected environment (retained for rollout compatibility)
3. **Environment variable `KSEF_AUTH_TOKEN`** — only for the `TEST` environment (development/fallback)

If no token is found, the function throws an error and the KSeF action is blocked.

### Invoice KSeF state

`InvoiceKsefState` is the source of truth for per-environment KSeF status. Each invoice can have independent KSeF lifecycle state in `TEST` and `PRODUCTION` via the `(invoiceId, environment)` unique key.

Legacy fields on `Invoice` (`ksefStatus`, `ksefReference`, `ksefSubmittedAt`, `ksefAcceptedAt`) are still written in parallel during submit and poll flows for rollout compatibility. These are marked with `// LEGACY: parallel write for rollout compatibility` comments in `invoice-ksef-submission.service.ts` and must not be removed until the transition is validated.

### Document visibility and ownership

Outgoing invoices are now tagged directly on the `Invoice` record with an `environment` field. This means:

- a draft created while the active environment is `TEST` remains a `TEST` invoice for its full lifecycle
- a draft created while the active environment is `PRODUCTION` remains a `PRODUCTION` invoice for its full lifecycle
- invoice list, detail, edit, issue, correction, payment, report, and queue reads are filtered by the active environment
- existing invoices created before this change are backfilled to `TEST`

Incoming invoices are now tagged directly on the `IncomingInvoice` record with an `environment` field. This means:

- an uploaded OCR document remains visible only in the environment where it was uploaded
- a KSeF-synced incoming document remains visible only in the environment where it was synced
- incoming list, detail, OCR review, confirm, reject, and SSE status reads are filtered by the active environment
- existing incoming invoices created before this change are backfilled to `TEST`

The company record remains shared, but outgoing and incoming invoice visibility is environment-specific.

### KSeF session management

`KsefSession` stores the encrypted refresh token per `(companyId, environment)` pair. This prevents `TEST` and `PRODUCTION` sessions from overwriting each other. Session lookup, creation, and refresh all operate against the effective environment.

### Incoming sync

- `KsefIncomingSync` records the `environment` used for each sync run.
- `IncomingInvoice.ksefEnvironment` tags KSeF-linked incoming records with their origin environment.
- Deduplication during sync scopes by `ksefEnvironment` so that `TEST` and `PRODUCTION` records are never accidentally merged.

### Missing token behavior

When the selected environment has no token configured:

- **UI** — KSeF actions are blocked with a visible warning and a direct link to the KSeF settings page where the user can configure the token.
- **API** — `loadCompanyKsefAuthConfiguration` throws an error (`Company <id> has no KSeF token configured for <environment>`), which surfaces as a 500/502 error response.

### Safety UX

- The shell displays a persistent environment badge (`TEST` or `PRODUCTION`) visible without opening settings.
- `PRODUCTION` actions require explicit confirmation with stronger language.
- The environment switcher persists the user's selection synchronously in the company-scoped `active_ksef_environment_{companyId}` cookie with a 30-day max age, `path=/`, and `SameSite=Lax`; it survives page refreshes without a server persistence endpoint.

## Advisor ownership and retention

Migration `20260919080000_tax_advisor` adds `CompanyAdvisorPolicy`, `AdvisorConnection`, `AdvisorConversation`, `AdvisorTurn` and `AdvisorConnectorGrant`. Policy is company-owned; credentials, history and connector grants are membership-owned and cascade on membership deletion. Provider secrets use the existing encryption mechanism. Turns have a unique `(conversationId, requestId)` and an atomic `startedAt` claim. Conversations pin provider, model and environment. Grants bind issuer/client/environment and expire independently; all grants are read-only. No tax-profile fields are added to Company.

```mermaid
erDiagram
  Company ||--o| CompanyAdvisorPolicy : controls
  CompanyMembership ||--o{ AdvisorConnection : owns
  CompanyMembership ||--o{ AdvisorConversation : owns
  CompanyMembership ||--o{ AdvisorConnectorGrant : authorises
  AdvisorConversation ||--o{ AdvisorTurn : contains
  CompanyMembership ||--o{ AdvisorInsightDismissal : dismisses
```

History expires 1–30 days after conversation creation; lowering policy retention clamps existing expiry. Expired history is hidden immediately and removed by hourly cleanup. Connector grants expire within 30 days. Migration `20260930090000_advisor_connector_grant_lifecycle` adds nullable `AdvisorConnectorGrant.lastUsedAt` (updated on each authorised MCP tool request) and `revokedAt` (set on revocation instead of deleting the row), plus an index on `revokedAt`. Revoked and expired grants are retained for 30 days (from `revokedAt`, or `expiresAt` when never revoked) and then removed by hourly cleanup; they never authorise requests. See [advisor specification](specs/tax-advisor.md) for scope and token rules.

Migration `20261001090000_advisor_model_preview_usage` adds `AdvisorModelPreviewUsage` (`id`, `userId`, `companyId`, `day` as UTC `YYYY-MM-DD`, `count`), unique on `(userId, companyId, day)` and indexed by `(companyId, day)` and `day`. It is a counter of model-discovery attempts (30 per user and 100 per company per day) with no credentials and no foreign keys; rows older than 7 days are removed by the hourly retention cron.

Migration `20261002100000_advisor_insight_dismissal` adds `AdvisorInsightDismissal`: one dismissal per `(membershipId, environment, insightKey, version)`, timestamped and cascaded when the membership is deleted. A membership binds the user to the company; TEST and PRODUCTION dismissals remain independent. Incrementing an insight version allows revised advice to appear again without removing older dismissal records.
- The environment switcher persists the user's selection in a cookie (`active_ksef_environment`) that survives page refreshes.

---

## Household Data Model (Personal Mode)

Schema source: [`services/household/prisma/schema.prisma`](../services/household/prisma/schema.prisma)
Database: PostgreSQL 17, **separate database** (`ksiegowy_household`) from the business schema above — no cross-database foreign keys or joins are possible.

```mermaid
erDiagram
    Household {
        string id PK
        string name
        string currency
        datetime createdAt
        datetime updatedAt
    }

    HouseholdMembership {
        string id PK
        string householdId FK
        string userId "plain string, not a relation — User lives in the business database"
        string userEmail "identity snapshot, refreshed when the token identity differs"
        string displayName "identity snapshot"
        HouseholdMembershipRole role "OWNER | MEMBER"
    }

    HouseholdAccount {
        string id PK
        string householdId FK
        string name
        HouseholdAccountType type "CURRENT | SAVINGS | CREDIT_CARD | CASH"
        string accountNumberMask "display-only disambiguator, never used to move money"
        HouseholdAccountVisibility visibility "SHARED | PRIVATE"
        string ownerUserId "required iff PRIVATE"
        decimal openingBalance "balance is openingBalance + SUM(transactions), never stored"
        decimal creditLimit
        int statementDay
    }

    HouseholdCategory {
        string id PK
        string householdId FK
        string name "max 160 characters"
        string parentCategoryId FK "same-household composite self-reference"
        HouseholdCategoryCashFlowTreatment cashFlowTreatment "STANDARD | TRANSFER"
    }

    HouseholdTransaction {
        string id PK
        string householdId FK
        string accountId FK
        string categoryId FK
        string payee
        string payerUserId "who spent it — may differ from the account owner"
        string bankDescription "raw import/bank-line text"
        decimal amount "signed: positive=in, negative=out"
        date date
        string tag
        string note
        boolean isRecurring
        string commitmentId FK "set when cron-generated"
        HouseholdTransactionCategorizationSource categorizationSource "MANUAL | RULE | IMPORT"
        string importBatchId
        string transferGroupId "two rows share this for a transfer between accounts"
        string goalMovementId FK
    }

    StatementImport {
        string id PK
        string householdId FK
        string accountId FK
        string userId
        datetime expiresAt "preview 30 min, receipt replay 24 h"
        json rows "temporary validated preview, cleared at confirm"
        string selectionDigest "identifies the confirmed selection and assignments"
        int createdCount "receipt for a committed import"
        int linkedCount "rows merged into commitment transactions"
        int uncategorizedCount
        int rowCount "all rows read, null on legacy receipts"
        date periodStart
        date periodEnd
        datetime confirmedAt "receipts are kept 24 months"
    }

    BudgetEnvelope {
        string id PK
        string householdId FK
        string categoryId FK, UK
        decimal monthlyLimit "spent is computed at read time, not stored"
    }

    Commitment {
        string id PK
        string householdId FK
        string accountId FK
        CommitmentType type "INSURANCE | LOAN | SUBSCRIPTION | UTILITY | OTHER"
        string name
        decimal amount
        CommitmentBillingFrequency billingFrequency "WEEKLY | MONTHLY | QUARTERLY | YEARLY"
        date nextDueDate
        CommitmentStatus status "ACTIVE | PAUSED | CANCELLED"
        boolean isAutomatic "standing order/direct debit vs. paid manually — default true"
        string provider "insurance-only"
        string policyNumber "insurance-only"
        decimal sumInsured "insurance-only"
        json coverBreakdown "insurance-only — {label, amount}[]"
        decimal principal "loan-only"
        decimal outstandingBalance "loan-only"
        decimal interestRate "loan-only — decimal fraction (0.0740 = 7.40%), amortization schedule computed on read"
        int termMonths "loan-only"
        datetime lastUsedAt "subscription-only — drives the unused nudge"
    }

    Goal {
        string id PK
        string householdId FK
        string accountId FK
        string name
        GoalKind kind "ONE_OFF | ONGOING | NO_CEILING"
        GoalStatus status "ACTIVE | PAUSED | COMPLETED | ARCHIVED"
        decimal targetAmount
        decimal currentAmount
        date targetDate
        decimal monthlyAmount
    }

    GoalMovement {
        string id PK
        string householdId FK
        string goalId FK
        decimal amount "signed"
        GoalMovementSource source "MANUAL | AUTOMATION | ROUND_UP"
        date effectiveDate
        string transferGroupId UK
        string idempotencyKey UK
        decimal balanceAfter
    }

    GoalAutomationRule {
        string id PK
        string householdId FK
        string goalId FK
        GoalAutomationRuleType ruleType
        string automationIdentity UK
        string fundingAccountId FK
        string triggerAccountId FK
        date startsOn
        boolean isActive
    }

    InvestmentPosition {
        string id PK
        string householdId FK
        string ownerUserId "immutable authenticated owner"
        InvestmentWrapper wrapper "TAXABLE | IKE | IKZE"
        InvestmentPositionVisibility visibility "SHARED | PRIVATE"
        string instrument
        decimal units
        decimal costBasis
        decimal currentValue "nullable until manually valued"
        decimal targetAllocationPercent
        datetime lastValuedAt
        datetime archivedAt
    }

    InvestmentTransaction {
        string id PK
        string householdId FK
        string positionId FK
        InvestmentTransactionType type "BUY | SELL | VALUATION_UPDATE | CONTRIBUTION"
        decimal units
        decimal amount
        date date
        string operationId UK "household-scoped idempotency key"
        datetime voidedAt
        string voidedByUserId
    }

    CategorizationRule {
        string id PK
        string householdId FK
        CategorizationRuleMatchType matchType "EXACT | SUBSTRING"
        string payeePattern
        string categoryId FK
    }

    Household ||--o{ StatementImport : scopes
    HouseholdAccount ||--o{ StatementImport : receives
    Household ||--o{ HouseholdMembership : "has"
    Household ||--o{ HouseholdAccount : "has"
    Household ||--o{ HouseholdCategory : "has"
    Household ||--o{ HouseholdTransaction : "has"
    Household ||--o{ BudgetEnvelope : "has"
    Household ||--o{ Commitment : "has"
    Household ||--o{ CategorizationRule : "has"
    HouseholdAccount ||--o{ HouseholdTransaction : "posts"
    HouseholdAccount ||--o{ Commitment : "bills to"
    HouseholdCategory ||--o| BudgetEnvelope : "budgets"
    HouseholdCategory ||--o{ HouseholdTransaction : "categorizes"
    HouseholdCategory ||--o{ CategorizationRule : "targets"
    HouseholdCategory ||--o{ HouseholdCategory : "parent of"
    Commitment ||--o{ HouseholdTransaction : "generates"
    Household ||--o{ Goal : "has"
    Household ||--o{ GoalMovement : "records"
    Household ||--o{ GoalAutomationRule : "configures"
    HouseholdAccount ||--o{ Goal : "holds"
    Goal ||--o{ GoalMovement : "has"
    Goal ||--o{ GoalAutomationRule : "automates"
    GoalMovement ||--o{ HouseholdTransaction : "posts"
    GoalAutomationRule ||--o{ GoalMovement : "generates"
    Household ||--o{ InvestmentPosition : "owns"
    Household ||--o{ InvestmentTransaction : "records"
    InvestmentPosition ||--o{ InvestmentTransaction : "journals"
```

### Why a separate database

Household (personal-mode budgeting) is deliberately isolated from the business/bookkeeping schema at the storage-engine level, not just a separate schema namespace: a household-side migration or bug cannot touch `Company`/`Invoice` tables, and if household ever becomes its own product, extraction is a connection-string change, not a data migration. The one designed cross-domain link — "what the company pays you arrives as one income line" — is a single application-level operation (business side computes a payout figure; household side receives a manually-confirmed `HouseholdTransaction`), never a SQL-level join.

### User identity without a cross-database relation

`HouseholdMembership.userId` is a plain `String`, validated at the application layer against the authenticated session (JWT `sub`) — Prisma cannot declare a relation to a model (`User`) that doesn't exist in this schema. The display-name/email gap this creates is solved by an **identity snapshot** on `HouseholdMembership` (`userEmail`, `displayName`), written at invite/join time and refreshed on that member's own next authenticated request, only when it differs from the session — not by syncing the `User` table, which would need real replication machinery to guard a table with two to five rows per household.

### Private-account visibility

A single function, `visibleAccountIds(householdId, userId)` in `household-account.service.ts`, is the only place any query builds an account-visibility filter. A `PRIVATE` account owned by someone else is **omitted** from that member's account list and every aggregate (dashboard sums, envelope spend, reports) — never returned with a redacted balance.

### Transfers

Moving money between two `HouseholdAccount`s is modeled as two `HouseholdTransaction` rows sharing one `transferGroupId` (negative on the source, positive on the destination) rather than a `type` enum on a single row. Every income/expense/envelope/report query filters `transferGroupId IS NULL`, so a transfer is automatically excluded from spend and income totals without special-casing.

### Commitment idempotency

`@@unique([commitmentId, date])` on `HouseholdTransaction` (with a nullable `commitmentId`, so manual transactions are unaffected — Postgres treats `NULL`s as distinct) makes the daily commitment-generation cron idempotent at the database level: a restart, retry, or double-run cannot double-charge a commitment. See [`docs/household-mode.md`](./household-mode.md) for the full cron flow.

### Goal

`Goal` is a household-scoped savings target held by one `HouseholdAccount`.
`currentAmount` is maintained from `GoalMovement` writes and must equal the sum
of that goal's movements. `targetAmount`, `targetDate`, and `monthlyAmount` are
validated together by the service according to `GoalKind`; the schema keeps
these conditional invariants in the domain layer. Goal account and kind become
immutable after the first movement. The account relation includes
`householdId`, preventing an account from another household being attached.

### GoalMovement

Each movement is signed (`ADD` positive, `WITHDRAW` negative) and records its
source, effective date, resulting `balanceAfter`, and optional automation/source
transaction metadata. A movement owns two linked ledger rows through one unique
`transferGroupId`; the serializable service transaction creates both rows and
updates the goal together. `idempotencyKey` is unique, and identical retries
return the existing operation while payload conflicts are rejected.

### GoalAutomationRule

Rules belong to a goal and reference a funding account plus an optional trigger
account. The discriminator is `FIXED_ON_DAY`,
`PERCENT_OF_INCOME_OVER_THRESHOLD`, or `ROUND_UP`; nullable parameter columns
are checked by the service. `automationIdentity` is unique per household and
survives soft deletion, while `deletedAt` preserves a tombstone. Round-up rules
also store a `(roundUpCursorDate, roundUpCursorId)` cursor. The automation cron
uses deterministic movement idempotency keys, processes at most 36 months of
calendar catch-up and 500 round-up source transactions per rule per run, and
does not forecast variable rules.

### Goal relations and visibility

Goals, movements, and rules carry `householdId` and are read through the same
live membership and visible-account checks as the rest of household mode. A
private account and its goal are omitted from another member's responses. The
separate household database has no relation to the company-side `User` model;
user identifiers on these records are application-level identity strings.

### HouseholdCategory cash-flow treatment

`cashFlowTreatment` defaults to `STANDARD` for every existing and newly created
category. `TRANSFER` is reserved for category-labelled money movements that
must not appear as income or spending in household reports. The migration
adds one `Investment transfers` category per existing household using a stable
household-derived identifier; household creation seeds the same category for
new households. Budget envelopes retain their existing `transferGroupId`
semantics and are not changed by this field. Transaction, rule, and envelope
category references are household-scoped composite foreign keys, so a category
from another household cannot be attached or used for report treatment.

Category hierarchy uses the same household scope for its self-reference:
`(householdId, parentCategoryId)` references `(householdId, id)`. The domain
validates same-household parents and rejects self/descendant cycles. Category
and account display names, plus investment instrument labels used by reports,
are limited to 160 characters; report reads reject legacy overlong values
before CSV/PDF export.

### InvestmentPosition

An investment position is a household-scoped aggregate owned by one
authenticated user. `ownerUserId` is immutable and is never accepted from a
request body. `SHARED` affects read visibility only; `PRIVATE` positions are
owner-only. The position stores a projection of its immutable journal:
`units`, total `costBasis`, nullable manually entered `currentValue`, and the
latest valuation date. A null current value means “not valued”, not zero.
`targetAllocationPercent` is optional and is used for drift only when all
visible active positions have targets summing to 100%. Archive is allowed only
for zero units and a known zero current value.

### InvestmentTransaction

The transaction table is append-only apart from void audit metadata. A
household-scoped unique `operationId` makes retries deterministic. `BUY`
increases units and cost basis; `SELL` removes units and the proportional
average cost basis; `VALUATION_UPDATE` is the only value-changing fact; and
`CONTRIBUTION` is history only. Voiding keeps the original row, sets
`voidedAt`/`voidedByUserId`, and rebuilds the position projection from all
remaining facts. This journal deliberately has no market-data, broker, FX,
dividend, return, or tax-liability fields.

```mermaid
stateDiagram-v2
    [*] --> ActivePosition
    ActivePosition --> ActivePosition : BUY / SELL / VALUATION_UPDATE / CONTRIBUTION
    ActivePosition --> ActivePosition : void journal fact + rebuild projection
    ActivePosition --> ArchivedPosition : units = 0 and currentValue = 0
    ArchivedPosition --> ArchivedPosition : read history only
```

### Household report read models

The summary report reads visible accounts and visible positions only. Cash
flow excludes both linked ledger transfers and `TRANSFER` categories. Account
net worth is `openingBalance + ledger sum through to`, with
`HouseholdAccount.createdAt` as the temporary opening-balance boundary.
Investment net worth uses the latest non-voided valuation through `to`; missing
valuations stay null and make data quality partial rather than contributing a
fabricated value. Goals are not separately added because their account is
already an account component.

The category comparison uses the same inclusive date range shifted back one
calendar year and is labelled `EQUIVALENT_PRIOR_YEAR`. The tax-return model is
informational evidence of recorded IKZE contributions only. IKZE headroom is
null unless the request supplies both a year-specific user-confirmed annual
limit and its source.
