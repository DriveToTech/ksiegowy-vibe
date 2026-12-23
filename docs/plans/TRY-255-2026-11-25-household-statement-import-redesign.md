# TRY-255 Household statement import redesign: implementation plan

**Status:** Tasks 1 to 10 and the documentation of Task 11 are done on `feature/personal-mode-household`, not merged. The
final gate, the full E2E suite and the real-API statement import run are still open. Based on the spec approved 2026-11-26.

- Spec: [docs/specs/TRY-255-2026-11-25-household-statement-import-redesign.md](../specs/TRY-255-2026-11-25-household-statement-import-redesign.md)
- Intent: [docs/intents/TRY-255-2026-11-25-household-statement-import-redesign.md](../intents/TRY-255-2026-11-25-household-statement-import-redesign.md)
- Ticket: https://linear.app/trysoft/issue/TRY-255/redesign-household-bank-statement-import-screen

The plan follows the fallback shape: bite-sized tasks, exact paths, test first, a verification command per
task and one commit per task. The `superpowers:writing-plans` skill is not in the available skills list.

## Goal

Replace the single-form household import with the three-step flow in the spec. The backend adds row
statuses, category suggestions, commitment matching with merge at confirm, replacement of an earlier
preview, assignments, result counts, recent imports and two ledger filters. The web app gets a reducer-driven
flow in `apps/web/src/app/household/(app)/ledger/import/`.

## Prerequisites

- Branch and PR title carry the ticket. The current branch is `feature/personal-mode-household`, which has no
  `TRY-255`. Create `feature/TRY-255-household-statement-import` from it before task 1, or put `TRY-255` in
  the PR title. Commit subjects follow Conventional Commits and need not carry the ticket.
- Two Prisma schemas exist: company `apps/api/prisma/schema.prisma` (`@ksiegowy/api`) and household
  `services/household/prisma/schema.prisma` (`@ksiegowy/household-service`). This change touches only the
  household schema.
- Local setup before any gate run (same order as CI in `.github/workflows/ci.yml`):

```bash
pnpm install --frozen-lockfile
pnpm --filter @ksiegowy/types --filter @ksiegowy/shared-utils --filter @ksiegowy/fa3-xml \
     --filter @ksiegowy/ksef-client --filter @ksiegowy/pdf-templates --filter @ksiegowy/household-service build
pnpm --filter @ksiegowy/api exec prisma generate --schema prisma/schema.prisma
pnpm --filter @ksiegowy/household-service exec prisma generate --schema prisma/schema.prisma
```

- Load `.env` for migrations and E2E against a local PostgreSQL. Poppler (`pdftotext`, `pdfinfo`) is needed for
  the real-API E2E variant.

## Dependencies and parallel work

```mermaid
flowchart LR
    T1["1 Migration and parser balances"] --> T2["2 Preview"]
    T2 --> T3["3 Confirm"]
    T3 --> T4["4 Recent imports and cron"]
    T1 --> T5["5 Ledger filters"]
    T3 --> T6["6 Rate limit and dead code"]
    T4 --> T6
    T7a["7a Shared API types"] --> T7b["7b Web foundations"]
    T7a --> T8["8 Reducer and components"]
    T7b --> T8
    T8 --> T9["9 Page wiring and ledger filters"]
    T4 --> T9
    T5 --> T9
    T9 --> T10["10 E2E"]
    T6 --> T10
    T10 --> T11["11 Docs and plan update"]
```

| # | Task | Agent | Depends on | Can run in parallel with |
|---|---|---|---|---|
| 1 | Migration, schema, `builder-pattern`, PDF parser balances | backend-engineer | none | 7a, 7b |
| 2 | Preview statuses, suggestions, matching, replacement, cap, `suggestedMapping` | backend-engineer | 1 | 7a, 7b |
| 3 | Confirm: assignments, merge, digest v2, counts, revalidation | backend-engineer | 2 | 7a, 7b; then secops review |
| 4 | Recent imports GET, retention cron | backend-engineer | 3 | 5 (second backend engineer, rebase on `transactions.routes.ts`) |
| 5 | Ledger filters `importBatchId` and `uncategorized` | backend-engineer | 1 | 2, 3, 4 (rebase conflicts in `transactions.routes.ts`) |
| 6 | Rate limit plugin, dead-code removal | backend-engineer | 3, 4 | 9 |
| 7a | Shared API types (`api-types.ts`) | frontend-engineer | spec approved | 1 to 6 (no backend code needed) |
| 7b | Web foundations: `clientFetch`, format, stepper, chip, API functions, translations | frontend-engineer | 7a | 1 to 6 |
| 8 | Reducer and components per frontend spec | frontend-engineer | 7b | 2 to 6 |
| 9 | Page wiring, `RecentStatementImports`, ledger forwarding, delete old form | frontend-engineer | 4, 5, 8 | 6 |
| 10 | E2E mock-API suite and real-API variant | e2e-test-engineer | 9; 1 to 6 merged for the real-API variant | none |
| 11 | Docs, plan checkboxes, spec status | backend-engineer (README, `household-mode.md`), frontend-engineer (`household-frontend.md`) | 10 | none |

**Review checkpoints**

- After task 3: **secops-security-auditor** reviews the spec section 6 checklist (pinned match, cross-household
  categories, digest and replay, the session replacement scope, logging). Task 4 does not start until it passes.
- Before the PR is opened: **principal-engineer** reviews the full diff against the spec and CLAUDE.md.

Parallel work runs in separate worktrees. Task 5 and task 6 both edit `transactions.routes.ts`; whoever merges
second rebases.

## Commit convention

- One commit per task (or per sub-task where the task says so).
- Subject: Conventional Commits, for example `feat(household): classify statement rows on preview`.
- Body ends with the attribution line required for this session: `Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>`.
- Each task's commit happens only after its verification command passes.

## Conventions for every task (from CLAUDE.md)

- No abbreviations in names. No `helpers` or `utils` files. Services and classes stay under 500 lines.
- Fastify with TypeScript for any service code. Early returns. No `as any`.
- Backend tests: `describe('<methodName>()')`, `builder-pattern` for test data, mocks created inside each test
  with only the fields that test needs, full-payload assertions (`toEqual`, full `toHaveBeenCalledWith`).
- Test commands: `pnpm --filter <package-name> test -- <path>`.
- Logs: only the start and end of a main operation and real errors, with `importId`, `householdId`, `operation`
  and `error.message`. Never payees, amounts, account numbers or file names.
- Errors: `error.message` as is. `.catch()` over try/catch unless cleanup is needed.

---

## Task 1: Migration, schema and PDF balances (backend-engineer)

**Files**

- Modify `services/household/prisma/schema.prisma` (`StatementImport`, `HouseholdTransaction`)
- Create `services/household/prisma/migrations/20261126120000_add_statement_import_receipt_columns/migration.sql`
- Modify `services/household/package.json` (`builder-pattern@2.2.0` as devDependency)
- Modify `apps/api/src/routes/household/statement-file.ts` (parsers return balances)
- Modify `apps/api/src/routes/household/bnp-paribas-statement.ts` (BNP returns both balances)
- Modify `apps/api/src/routes/household/statement-file.test.ts`

**Steps**

- [x] **1.1** Compare the spec 5.1 model with the current `schema.prisma`. Migration `20261123220000_add_statement_import_sessions`
  may already add some columns. Keep only the columns that are missing in the migration SQL from spec 5.2.
- [x] **1.2** Write the failing tests first in `statement-file.test.ts`:
  - `describe('parseStatementPdfLayout()')`: returns `openingBalance` and `closingBalance` as decimal strings.
  - BNP Paribas fixture: returns both balances.
  - Run `pnpm --filter @ksiegowy/api test -- src/routes/household/statement-file.test.ts`. Expect failures.
- [x] **1.3** Change the parser return type to `{ rows, currency, openingBalance?: string, closingBalance?: string }`.
  Format minor units inline in the parser's return. Do not create a formatter file. The fields are optional, so
  existing callers keep compiling.
- [x] **1.4** Edit `schema.prisma` to match spec 5.1, then write the migration SQL from spec 5.2 (only the missing
  columns and indices). Create it with:
  `pnpm --filter @ksiegowy/household-service exec prisma migrate dev --schema prisma/schema.prisma --name add_statement_import_receipt_columns`
  Rename the generated folder to the timestamp above if needed.
- [x] **1.5** Add the test dependency:
  `pnpm --filter @ksiegowy/household-service add -D builder-pattern@2.2.0`
- [x] **1.6** Regenerate the household client:
  `pnpm --filter @ksiegowy/household-service exec prisma generate --schema prisma/schema.prisma`

**Verify**

```bash
pnpm --filter @ksiegowy/household-service exec prisma validate --schema prisma/schema.prisma
pnpm --filter @ksiegowy/api test -- src/routes/household/statement-file.test.ts
pnpm typecheck
```

**Commit:** `feat(household): store statement receipt columns and PDF balances`

**Done 2026-11-26. Deviations**

- The migration SQL was written by hand (spec 5.2), not generated by `migrate dev`. It was checked on a throwaway
  PostgreSQL 16: `migrate deploy` applies it and `migrate diff` against the schema reports no difference.
- `builder-pattern` is pinned as `2.2.0` (exact), matching the other packages.
- Balances are formatted inline as `(Number(minorUnits) / 100).toFixed(2)` in both parsers (no formatter file).
- Fixed a stale `vitest` entry (3.2.4) for `services/household` in `pnpm-lock.yaml` in its own commit,
  `fix(deps): link vitest in household service`. It pointed at a package missing from the lockfile, so `vitest` was
  not linked and the household tests could not run. It now matches 3.2.6.
- `@ksiegowy/api` tests need two migrated PostgreSQL databases (`DATABASE_URL`, `HOUSEHOLD_DATABASE_URL`). With them,
  everything passes except `src/plugins/cors.test.ts` ("keeps the localhost fallback outside production"). The test
  stubs `CORS_ORIGIN` to `''`, but `mutation-origin-guard.ts` falls back to localhost only with `??` (nullish), so the
  empty string is rejected. It is a deterministic existing defect, not environmental, and unrelated to this task.
  Fixed later: outside production, an empty `CORS_ORIGIN` now counts as unset and uses the localhost fallback.

---

## Task 2: Preview statuses, suggestions, matching, replacement and cap (backend-engineer)

**Files**

- Modify `services/household/src/domain/statement-import-session.service.ts`
- Create `services/household/src/domain/statement-commitment-match.service.ts` only if the session service passes
  500 lines (spec section 8)
- Create `services/household/src/domain/statement-import-session.service.test.ts`
- Modify `apps/api/src/routes/household/transactions.routes.ts` (preview route, response schema, pre-parse check)
- Modify `apps/api/src/routes/household/statement-file.ts` and `statement-file.test.ts` (`suggestedMapping`)
- Create `apps/api/src/routes/household/statement-imports.routes.test.ts`

**Steps**

- [x] **2.1** Failing tests, `describe('previewStatementFile()')`:
  - status precedence, one fixture for each of the six statuses, full `rows` payload;
  - tie-break: nearest date wins, then lowest index;
  - a manual commitment never matches;
  - history uses the visible account ids, so another member's private `MANUAL` history gives `NEEDS_CATEGORY`;
  - `IMPORT` rows are not suggestions;
  - `matchedCategoryId` is the matched transaction's category, or `null`, and `null` on other rows.
- [x] **2.2** Implement the rules in spec 4.1, 4.2 and 4.4. Store `matchedTransactionId` and `matchedCategoryId`
  in the row JSON (5.1). Build all candidates in one query. Pairing is greedy, sorted by day distance, row index
  and transaction id.
- [x] **2.3** Failing test, replacement and cap (4.8): a new preview deletes the same user's earlier unconfirmed
  session on the same account, in the same transaction, before the count. Another account, another user and a
  confirmed receipt are kept. Five sessions on other accounts return `STATEMENT_SESSION_LIMIT` before parsing and
  write nothing. A count of five inside the transaction rolls back and keeps the earlier session.
- [x] **2.4** Implement the create transaction (delete, then count, then create) and the pre-parse check in the
  route, which counts other accounts only.
- [x] **2.5** Failing test for `suggestedMapping` in the CSV headers response. Implement the case-insensitive
  match from spec section 3.1.
- [x] **2.6** Failing route test: the preview response removes `userId`, `matchedTransactionId`, `selectionDigest`
  and the file name, and the schema uses `additionalProperties: false` with `oneOf` for the two shapes.
  Implement the schema and the route change.

**Verify**

```bash
pnpm --filter @ksiegowy/household-service test -- src/domain/statement-import-session.service.test.ts
pnpm --filter @ksiegowy/api test -- src/routes/household/statement-imports.routes.test.ts src/routes/household/statement-file.test.ts
pnpm typecheck
```

**Commit:** `feat(household): classify statement rows and replace earlier previews`. Split into two commits if the
matching change is large: `feat(household): match commitments on statement preview` first.

**Done 2026-11-26. Deviations**

- One commit, because matching, suggestions and replacement share one function. The session service is about 280
  lines, so `statement-commitment-match.service.ts` was not needed.
- `previewStatementFile(database, scope, statement)` now takes one `statement` object
  (`rows`, `currency?`, `openingBalance?`, `closingBalance?`) instead of positional rows and currency.
- `statementAccount()` now returns `{ currency, openingBalance, accessibleAccountIds }` (was the currency), so preview
  reuses the visibility lookup and the opening balance without extra queries.
- The preview response schema is one object with optional properties, not `oneOf`. With `oneOf`,
  fast-json-stringify answers 500 on any undeclared field instead of removing it, which defeats the point of the
  schema. The two shapes never share properties. `additionalProperties: false` stays on every level.
- `assertStatementSessionCapacity(database, userId, replacedAccountId)` is exported and used twice: by the route before
  parsing, and inside the create transaction after the replacement delete.
- A CSV headers-only request also passes the pre-parse capacity check, because the check runs before the file is read.
- The history SQL from spec 4.4 was run against a migrated PostgreSQL 16 to confirm it is valid with array parameters
  (`::text[]` casts added). The service tests mock the database, so there is no integration test for the SQL itself.
- Confirm is untouched. Until Task 3, a `MATCHES_COMMITMENT` row that is selected is still created as a new row.
- Stored rows keep the legacy `issue` field next to `status`, so the current confirm keeps working.
- The `suggestedMapping` tests were added together with the implementation, not before it.

---

## Task 3: Confirm (backend-engineer), then secops review

**Files**

- Modify `services/household/src/domain/statement-import-session.service.ts` (confirm), and
  `statement-commitment-match.service.ts` if it was created
- Modify `services/household/src/domain/statement-import-session.service.test.ts` (`describe('confirmStatementFile()')`)
- Modify `apps/api/src/routes/household/transactions.routes.ts` (confirm schema: `assignments`, up to 1000 items)
- Modify `apps/api/src/routes/household/statement-imports.routes.test.ts`

**Steps**

- [x] **3.1** Failing tests, one per case in spec section 7 (`confirmStatementFile()`):
  - happy path with created, merged and assigned rows: full `createMany`, `updateMany` and session update payloads;
  - a user pick is `MANUAL`; a rule or history row is `IMPORT`; an assignment equal to the suggestion is `IMPORT`;
  - `updateMany` count 0 gives `COMMITMENT_MATCH_STALE`, and `createMany` and the session update are never called;
  - a category from another household gives `CATEGORY_NOT_FOUND`, the same as a missing id;
  - a suggestion whose category was deleted is stored as `null` and counted in `uncategorizedCount`;
  - an assignment on a merge row whose stored `matchedCategoryId` is set gives `INVALID_SELECTION`; a `null` one accepts it;
  - replay with the same v2 digest returns stored counts and a live balance with no writes; a different assignment gives
    `IMPORT_CONFLICT`; losing account access gives `ACCOUNT_NOT_FOUND`;
  - a legacy receipt (`rowCount` null) replays with the old digest; a legacy replay that sends assignments gives `IMPORT_CONFLICT`;
  - a new match since the preview gives `NEW_DUPLICATES`; a foreign `importId` gives `IMPORT_EXPIRED`.
- [x] **3.2** Implement in the order of spec 4.6 and 4.7: selection checks, one category query, re-check of duplicates
  and matches, conditional merge `updateMany` (spec 6.1 conditions, `Prisma.Decimal` for amounts), `createMany`,
  session update with `rows = Prisma.DbNull`, counts, `periodStart` and `periodEnd`, `confirmedAt` and
  `expiresAt = now + 24 h`. Set the interactive transaction `timeout` to 15000 ms.
- [x] **3.3** Update the confirm schema: `assignments` items with `additionalProperties: false`, required `index` and
  `categoryId`. Add the route test for unknown fields.
- [x] **3.4** Confirm that every merge writes to a row found by `id = matchedTransactionId`. Add a test that a merge with
  count 2 rolls back the whole transaction.

**Verify**

```bash
pnpm --filter @ksiegowy/household-service test -- src/domain/statement-import-session.service.test.ts
pnpm --filter @ksiegowy/api test -- src/routes/household/statement-imports.routes.test.ts
pnpm typecheck
```

**Review checkpoint:** secops-security-auditor reviews the section 6 checklist against this diff. Fix any finding
before task 4 starts.

**Commit:** `feat(household): confirm statement assignments with merge and digest v2`

**Done 2026-11-26. Deviations:**

- A confirm of a session whose stored rows lack `status` returns `IMPORT_EXPIRED` (user decision), with a test.
- The commitment re-check at confirm excludes every transaction pinned at preview, for selected and unselected rows
  (corrected on 2026-11-26 after checking the code; an earlier note here said only selected pins were excluded).
- Merge validation (null pick, or a pick when `matchedCategoryId` is set) returns `INVALID_SELECTION` before the category
  query, so it does not reveal whether a category exists.
- Fastify strips unknown body fields (`additionalProperties: false` with the default `removeAdditional`) instead of
  returning 400, so the route test asserts stripping. Over-limit `assignments` and a negative index return 400.
- Shared `commitmentCandidates` query is used by preview and confirm. Legacy `categoryForPayee` use was removed from confirm.

---

## Task 4: Recent imports and retention cron (backend-engineer)

**Files**

- Modify `services/household/src/domain/statement-import-session.service.ts` (`listRecentStatementImports()`), or create
  `services/household/src/domain/statement-import-history.service.ts` if the file passes 500 lines
- Modify `services/household/src/domain/statement-import-session.service.test.ts` (`describe('listRecentStatementImports()')`)
- Modify `apps/api/src/routes/household/transactions.routes.ts` (`GET /households/:householdId/statement-imports`)
- Modify `apps/api/src/routes/household/statement-imports.routes.test.ts` (limit 1 to 20, default 5)
- Modify `apps/api/src/lib/cron.ts` (two `deleteMany`, spec 5.3)

**Steps**

- [x] **4.1** Failing test: only confirmed, non-legacy sessions on visible accounts, ordered by `confirmedAt DESC`, full payload.
  The response never contains the user, the digest or the file name.
- [x] **4.2** Implement the query with the `StatementImport(householdId, confirmedAt)` index from task 1, and the route
  with `limit` (integer, 1 to 20, default 5, `additionalProperties: false`).
- [x] **4.3** Failing route test: `limit=0` and `limit=21` return 400.
- [x] **4.4** Test first for the cron: unconfirmed and legacy rows expire at `expiresAt <= now`; confirmed rows go after
  24 months. Split the single `deleteMany` into the two parallel deletes. Keep the single log line
  `operation: 'cron:household-statement-import-retention'`.

**Verify**

```bash
pnpm --filter @ksiegowy/household-service test -- src/domain/statement-import-session.service.test.ts
pnpm --filter @ksiegowy/api test -- src/routes/household/statement-imports.routes.test.ts
pnpm typecheck
```

**Commit:** `feat(household): list recent statement imports and split retention`

**Done 2026-11-26. Deviations:**

- The retention deletes live in `deleteExpiredStatementImports()` in the household service (cron calls it), so they are unit
  tested without a cron harness. The cron keeps its single error log line.
- Order is `confirmedAt DESC, id DESC` (the id tie-break was added by the coordinator). The 24 month cut-off uses `setUTCMonth`.
- `limit` outside 1..20 returns 400; unknown query parameters are stripped (repo-wide ajv behaviour).

---

## Task 5: Ledger filters (backend-engineer)

**Files**

- Modify `apps/api/src/routes/household/transactions.routes.ts` (`listTransactionsQuerySchema`)
- Modify `services/household/src/domain/household-transaction.service.ts` (`listTransactions()`)
- Modify `services/household/src/domain/household-transaction.service.test.ts`

**Steps**

- [x] **5.1** Failing test: `listTransactions()` builds `importBatchId = value` and `categoryId IS NULL` when
  `uncategorized` is true. Full `where` is asserted.
- [x] **5.2** Failing route test: `categoryId` together with `uncategorized=true` returns 400 (the
  `not: { required: [...] }` rule). A batch on an invisible account returns an empty page.
- [x] **5.3** Implement the two optional query parameters (spec 3.4). The existing `visibleAccountIds` scope stays.

**Verify**

```bash
pnpm --filter @ksiegowy/household-service test -- src/domain/household-transaction.service.test.ts
pnpm --filter @ksiegowy/api test -- src/routes/household
pnpm typecheck
```

**Commit:** `feat(household): filter ledger by import batch and uncategorised payments`

**Done 2026-11-26. Deviations:**

- The route schema change was written together with the service change, so the route test (conflicting `categoryId` and
  `uncategorized`, malformed `importBatchId`) was not observed red first. The service test was red first.
- The "batch on an invisible account returns an empty page" case is covered by the existing visible-account scope test and the
  unchanged `accountId: { in: visibleAccountIds }` clause, not by a new test.

---

## Task 6: Rate limit and dead-code removal (backend-engineer)

**Files**

- Modify `apps/api/package.json` (`@fastify/rate-limit`, the latest secure release; check the version with
  `npm view @fastify/rate-limit version` and the Fastify compatibility before adding)
- Modify the API plugin registration (`apps/api/src/plugins/`, following the existing pattern, and `apps/api/src/app.ts`)
- Modify `apps/api/src/routes/household/transactions.routes.ts` (route `config.rateLimit`)
- Modify `services/household/src/domain/statement-import.service.ts` (delete the dead functions, spec 5.5)
- Modify `services/household/src/domain/statement-import.service.test.ts` (delete their test blocks)
- Create or extend `apps/api/src/routes/household/statement-imports.routes.test.ts`

**Steps**

- [x] **6.1** Failing route test: the 11th preview from one user in a minute gets 429 `RATE_LIMITED`. The 21st confirm
  gets the same. Another user is not affected.
- [x] **6.2** Register `@fastify/rate-limit` with `global: false`, `hook: 'preHandler'`, `keyGenerator: request => request.user.sub`.
  Set 10 per minute for preview and 20 per minute for confirm. Add the `ponytail:` comment: in-memory store, per
  instance, same ceiling as the company registry limiter, Redis store if the instance count grows.
- [x] **6.3** Before deleting, run `grep -rn "previewStatementImport\|confirmStatementImport\|StatementColumnMapping\|StatementImportRow\|ConfirmStatementImportRow\|buildDuplicateKey\|parseStatementDate" apps services` and confirm that only the file itself and its tests use them.
- [x] **6.4** Delete the dead functions, types and their tests. Keep `parseCsvStatement`.

**Verify**

```bash
pnpm --filter @ksiegowy/api test -- src/routes/household/statement-imports.routes.test.ts
pnpm --filter @ksiegowy/household-service test
pnpm typecheck && pnpm lint
```

**Commit:** `feat(api): rate limit statement imports per user and remove unused import code`

**Done 2026-11-26. Deviations:**

- `@fastify/rate-limit` `^11.3.0` (latest, peer `fastify ^5`), options checked in the installed README: `global`, `hook`,
  `keyGenerator`, route `config.rateLimit`, `errorResponseBuilder`. The key falls back to `request.ip` when `request.user` is
  missing (both routes authenticate first). Counters are per route, so preview and confirm do not share a budget.
- One test covers 6.1 with a single app (a new app resets the in-memory store).
- 6.3: the grep only matched the file, its tests and `suggestStatementColumnMapping` (a substring match). The dead functions,
  types and tests were removed; `parseCsvStatement` and its tests stay.

---

## Task 7a: Shared API types (frontend-engineer)

**Files**

- Modify `apps/web/src/lib/api-types.ts`

**Steps**

- [x] **7a.1** Add `StatementPreviewRow` (with `matchedCategoryId: string | null`, `status`, `suggestedCategoryId`,
  `matchedCommitmentName`, and no `issue` field), `StatementPreview`, `StatementPreviewHeaders` (with
  `suggestedMapping`), `StatementImportReceipt` (`linkedCount`, `skippedCount`, `uncategorizedCount`, `periodStart`,
  `periodEnd` optional), and `RecentStatementImport`. Mirror spec section 3 exactly.
- [x] **7a.2** Write a compile-time check in the test file for the status union: the `StatementImportStatus` union
  must equal the six spec values.

**Verify:** `pnpm --filter @ksiegowy/web typecheck` (the old form still compiles, because the types are additive).

**Commit:** `feat(web): add statement import API types`

---

## Task 7b: Web foundations (frontend-engineer)

**Files**

- Modify `apps/web/src/lib/api-client.ts`: no `Content-Type: application/json` when `body instanceof FormData`;
  add `previewHouseholdStatement(householdId, formData, signal)` and `confirmHouseholdStatement(householdId, body)`.
- Modify `apps/web/src/lib/api.ts`: `getHouseholdStatementImports(householdId, limit)`.
- Modify `apps/web/src/lib/format.ts` and `apps/web/src/lib/format.test.ts`: `formatAccountNumberMask`,
  `formatFileSize`, `formatCount` (spec F3, F9).
- Modify `apps/web/src/components/molecules/ClearanceStepper.tsx`: `'current'` state (`aria-current="step"`),
  optional `meta`, `<ol>` rendering, the visually hidden `steps.doneSuffix`, and the phone label `sm:hidden`.
- Modify `apps/web/src/components/molecules/StatusChip.tsx`: `StatementRowStatusChip({ status })` with the tone table from spec F3.
- Modify `apps/web/src/lib/translations.ts`: add the new keys from spec F9 **only**. Keep the old `statementImport`
  keys until task 9, because `ImportStatementForm.tsx` still uses them and typecheck must pass after each commit.

**Steps**

- [x] **7b.1** Failing tests in `format.test.ts`: `•••• 4417` stays, a full IBAN gives its last four digits, `null` and
  `'abc'` give `null`; `formatCount` gives the right Polish forms for 1, 2, 5 and 22.
- [x] **7b.2** Implement the three format functions in `format.ts`. Keep them under 300 lines together.
- [x] **7b.3** Failing test for `clientFetch` with a `FormData` body: the `Content-Type` header is not set. Implement.
- [x] **7b.4** Implement the stepper `current` state and the chip tone table. Check the test convention in `apps/web` first.
  If there is no component test, cover them in E2E (task 10).
- [x] **7b.5** Add the new translation keys with `satisfies` typing from spec F9. Check that the `errors` map covers every
  code in spec 3.5 (typecheck fails otherwise).

**Verify**

```bash
pnpm --filter @ksiegowy/web test -- src/lib/format.test.ts
pnpm --filter @ksiegowy/web typecheck
pnpm --filter @ksiegowy/web lint
```

**Commit:** `feat(web): add statement import foundations` (one commit per sub-task group if the diff is large)

---

## Task 8: Reducer and components (frontend-engineer)

**Files**: all under `apps/web/src/app/household/(app)/ledger/import/`

- Create `statement-import-state.ts` (types, reducer, `defaultSelection`, `statementReviewTotals`,
  `statementConfirmRequest`, `statementFileProblem`, `detectStatementSeparator`, `statementImportProblem`)
- Create `statement-import-state.test.ts`
- Create `StatementImportFlow.tsx` (`'use client'`, `useReducer`, `readStatement()`, `commitStatement()`, the `AbortController`)
- Create `StatementAccountChoice.tsx`, `StatementDropZone.tsx`, `StatementColumnMapping.tsx`
- Create `StatementReview.tsx`, `StatementReviewTable.tsx`, `StatementReviewList.tsx`, `StatementCategoryPicker.tsx`
- Create `StatementImportDone.tsx`
- Create `RecentStatementImports.tsx` and `StatementFormatsPanel.tsx` (server components, passed as the `aside` prop)

**Steps**

- [x] **8.1** Failing reducer tests, `describe('statementImportReducer()')`: default ticks from `previewReceived` for six
  statuses; `rowToggled` on `INVALID` is a no-op; `backRequested` and `replaceRequested` keep `accountId`;
  `previewFailed` keeps the file; a late `previewReceived` in `choose` is ignored; `commitFailed('CATEGORY_NOT_FOUND')`
  empties `categoryPicks`.
- [x] **8.2** Implement the reducer and the action table from spec F2. Each action is accepted only in the phases listed.
- [x] **8.3** Failing tests, then code, for the pure helpers: `statementReviewTotals()` (including a `RULE` row picked as
  `null`, a `NEEDS_CATEGORY` row with a pick, and a `MATCHES_COMMITMENT` row with `null` `matchedCategoryId` and no pick),
  `statementConfirmRequest()` (leaves out picks equal to the suggestion; `null` for a `RULE` row left for later;
  an assignment for a `MATCHES_COMMITMENT` row only when `matchedCategoryId` is `null`; `assignments` left out when empty;
  full body with `toEqual`), `statementFileProblem()` (`.PDF` accepted, `.xlsx` rejected, 5 MiB + 1 byte rejected),
  `detectStatementSeparator()`, `statementImportProblem()` (every code has a title, body and tone; `PDF_BUSY` actions;
  unknown string gives `UNKNOWN`).
- [x] **8.4** Build the components from the spec F3 table, including the commitment-row rule from the F1 notes.
  The category picker is a `NativeDialog` with `sheet="mobile"`. The desktop popover versus `NativeDialog` question
  is still open (F10), so build the spec's `NativeDialog` and flag it for UX.
- [x] **8.5** Check file lengths. Each file stays under 300 lines.

**Verify**

```bash
pnpm --filter @ksiegowy/web test -- "src/app/household/(app)/ledger/import/statement-import-state.test.ts"
pnpm --filter @ksiegowy/web typecheck
pnpm --filter @ksiegowy/web lint
```

**Commit:** `feat(web): add statement import reducer and step components` (one commit for the reducer, one for components)

---

## Task 9: Page wiring and ledger filters (frontend-engineer)

**Files**

- Modify `apps/web/src/app/household/(app)/ledger/import/page.tsx` (Server Component; `requireAuthSession`,
  `Promise.all` over `getHouseholdAccounts`, `getHouseholdCategories`, and `getHouseholdStatementImports(householdId, 5).catch(() => null)`)
- Modify `apps/web/src/app/household/(app)/ledger/page.tsx` (forward `importBatchId`; forward `uncategorized` only when `'true'`;
  count both in `hasFilters`; info banner `ledger.importFilterActive`)
- Modify `apps/web/src/components/organisms/LedgerFilterBar.tsx` (drop `uncategorized` when the user picks a `categoryId`)
- Modify `apps/web/src/lib/translations.ts` (remove the old `statementImport` keys and add `importFilterActive` if not added in 7b)
- Delete `apps/web/src/app/household/(app)/ledger/import/ImportStatementForm.tsx`

**Steps**

- [x] **9.1** Failing check: `grep -rn "ImportStatementForm" apps/web/src` returns the old file before the change. Note it.
- [x] **9.2** Wire `page.tsx` and pass `RecentStatementImports` and `StatementFormatsPanel` as the `aside`.
- [x] **9.3** Forward the ledger parameters in `ledger/page.tsx` and clear them in `LedgerFilterBar`.
- [x] **9.4** Delete the old form and the old translation keys. Confirm with the grep from 9.1 that nothing imports them.

**Verify**

```bash
pnpm --filter @ksiegowy/web typecheck
pnpm --filter @ksiegowy/web lint
pnpm --filter @ksiegowy/web test
```

**Commit:** `feat(web): wire statement import flow and ledger import filters`

---

## Task 10: End-to-end tests (e2e-test-engineer)

**Files**

- Modify `apps/e2e/mock-api/server.js` (`GET /households/:id/statement-imports` returns one recent import)
- Rewrite `apps/e2e/tests/household-statement-import.spec.ts`
- Modify `apps/e2e/package.json` (`builder-pattern@2.2.0` as devDependency)
- Use the existing fixture `apps/e2e/tests/fixtures/statements/text-statement.pdf`

**Steps**

- [x] **10.1** Add `builder-pattern@2.2.0` to `@ksiegowy/e2e`:
  `pnpm --filter @ksiegowy/e2e add -D builder-pattern@2.2.0`.
- [x] **10.2** Write the mock-API tests first, from the spec 7 E2E table. Group them with `test.describe` by step (1, 2, 3),
  then the phone and themes. Route calls go through `page.route` inside each test, with builders for the responses.
  Run them before task 9 is merged to see the failures.
- [x] **10.3** Cover: masked account number and no full number in the DOM; 5 MiB + 1 byte shows the 41 alert and sends no request;
  `PDF_NO_TEXT` banner; CSV mapping fallback and the second request; complete `suggestedMapping` goes straight to review;
  cancel during a delayed route; default ticks and the confirm body (`toEqual`); `NEW_DUPLICATES` focus and Back keeps the account;
  nothing to import; `MATCHES_COMMITMENT` chip vs picker; step 3 headline and "Categorise now" with `uncategorizedCount` 2 and 0;
  phone 390 px checkbox targets at least 44 px and no horizontal scroll; dark theme via `addInitScript`.
- [x] **10.4** Real-API variant behind `STATEMENT_IMPORT_E2E=true`: CSV auto-mapping with an invalid row, confirm, replay equality,
  step 3, "Categorise now" opens the filtered ledger; PDF `text-statement.pdf` reaches step 3 with reconciliation; recent imports
  list after reload.

**Verify**

```bash
pnpm test:e2e
STATEMENT_IMPORT_E2E=true pnpm --filter @ksiegowy/e2e test -- tests/household-statement-import.spec.ts
```

The real-API run needs PostgreSQL (migrated) and Poppler. Defects found here go back to the owning task, not into the spec.

**Commit:** `test(e2e): cover the statement import flow`

---

## Task 11: Documentation and plan update (backend-engineer, frontend-engineer)

**Files**

- Modify `README.md` (endpoint table near line 906: `GET /households/:householdId/statement-imports` and the two ledger filters)
- Modify `docs/household-mode.md` (fix line 39 `confirmStatementImport()`; describe statuses, commitment merge and its category rule,
  category sources, preview replacement, recent imports, 24-month receipt retention; add the spec 3.7 state diagram in mermaid;
  update the user-flow paragraph that still says "read the header and map")
- Modify `docs/specs/household-frontend.md` (rewrite the "Statement import" section per spec "Frontend documentation";
  add `household-statement-import.spec.ts` to "Regression coverage")
- Modify `docs/specs/TRY-255-2026-11-25-household-statement-import-redesign.md` (status line to `Implemented` once merged)
- Modify this plan: tick every checkbox that was done, and add the final gate results

**Steps**

- [ ] **11.1** Check: `grep -rn "confirmStatementImport\|previewStatementImport" docs README.md` returns nothing.
- [x] **11.2** Update the docs above. Diagrams in mermaid only.
- [x] **11.3** Tick this plan's checkboxes and record the gate results and the PR link.

**Verify**

```bash
grep -rn "confirmStatementImport\|previewStatementImport" docs README.md || echo "clean"
```

**Commit:** `docs: document the household statement import redesign`

**Done 2026-11-26: 11.2. Deviations:**

- 11.1 stays unticked because the grep does not return nothing. The remaining hits for the removed names are in this plan and in the TRY-255 spec (section 5.5), which
  describe their removal. `README.md` and the other docs are clean.
- The spec status says implemented but not merged, so it is not set to a plain `Implemented`.
- `docs/data-model.md` and `docs/architecture.md` were also updated (receipt columns, retention job).
- 11.3 closed 2026-12-01. Pull request: https://github.com/DriveToTech/ksiegowy-vibe/pull/24 (its title differs from the one
  proposed below, because it ships the whole household branch).
- Final gate on `8861f4b`: build, typecheck and lint passed. Unit tests passed with two migrated PostgreSQL databases (API 384,
  web 136, household service 139 with 1 skipped, shared packages). E2E with retries off: 211 passed, 0 failed, 61 skipped.
  Not run locally: the real-API statement import tests and the Docker visual suite.
- When task 11.2 was done, no tests had run, because it changed docs only. Known follow-ups are listed in the spec under "Known follow-ups".

---

## Final gate before the PR

Run from the repository root after the CI prerequisites above:

```bash
pnpm typecheck && pnpm lint && pnpm test
pnpm test:e2e
```

- `pnpm test` runs both household and API test suites (it excludes `@ksiegowy/e2e`).
- `pnpm test:e2e` runs because the change alters a UI flow (the verification gate in `.claude/sdlc-bindings.md`).
- Then the principal-engineer review, then `gh pr create` with the title `feat(household): TRY-255 statement import redesign`.

## Risks

| Risk | Mitigation |
|---|---|
| In-flight sessions from the old code confirm after deploy, with rows lacking `status`, `matchedTransactionId` or `matchedCategoryId` | Sessions live 30 minutes. Decided 2026-11-26 (user): confirm rejects sessions whose row JSON lacks `status` with `IMPORT_EXPIRED`; the user previews again. Task 3 must add this rule and a test, and the spec gets one line in the confirm rules. |
| Commitment match window (5 days) is wrong for some banks | Single constant. QA against real statements (open question in the spec). |
| Replacement surprises a second tab | That tab gets `IMPORT_EXPIRED` at confirm, which the client already shows. |
| Soft session cap and in-memory rate limit per instance | Documented in the spec and marked with a `ponytail:` comment. Upgrade to a shared store if instances grow. |
| Merge writes race a category change | Conditional `updateMany` (count must be 1) rolls back the whole confirm. |
| Migration index on `HouseholdTransaction.importBatchId` locks writes briefly | The household table is small per tenant. Run the migration outside peak hours. |
| Digest v2 changes replay for receipts | Legacy receipts keep the old digest. New receipts replay with v2 only. |
| Polish copy quality | Reviewed in the PR, as the decisions say. |
| The branch name lacks `TRY-255` | Rename or open the PR with the ticket in its title (Prerequisites). |

## Rollout and rollback

The feature has no flag. Rollout order:

1. Run the migrations: `pnpm db:migrate:deploy` (both schemas). The change is additive: nullable columns and two indices, no backfill.
2. Deploy `@ksiegowy/household-service` and `@ksiegowy/api` together. The old web client still works, because the spec removes no field.
3. Deploy `@ksiegowy/web`.

Rollback is code, in reverse order: revert web first, then API and service to the previous image. The new columns stay
in place, and the old code ignores them. Known effect: a receipt confirmed under v2 digest replays as `IMPORT_CONFLICT`
on the old code. No data is lost. The old retention rule (one `deleteMany`) still works with the new columns.

## Plan updates

Tick each checkbox as its step finishes. Record the gate output and the PR link in task 11.

### Deviations recorded during tasks 7a and 7b

- 7a also exports `StatementImportErrorCode` and `statementImportErrorCodes` (spec 3.5 plus `RATE_LIMITED`), `StatementColumnField` and `ConfirmStatementImportBody`. Task 7b.5 needs the code type for the `satisfies` check, and task 8 needs the other two.
- 7b: `statementImport.errors` and `selectRow` change shape now (spec F9), so the old `ImportStatementForm.tsx` got a two line edit (`.body`, `selectRow(index, payee)`) to keep typecheck green. The other old keys stay until task 9.
- 7b: `ClearanceStepper` takes optional `doneSuffix` and `phoneProgress` props, so the shared component stays copy-free. `translations.ts` imports `formatCount` from `format.ts` while `format.ts` imports `t` (a cycle that is only used at call time, never at module load).
- 7b: `formatCount(count, { one, few, many })` returns the noun form only, not the number.
- 7b: the stepper and the chip have no unit tests (the web package only runs node-environment `*.test.ts`), so they are covered by task 10 E2E.

### Deviations recorded during task 8

- The import cycle between `format.ts` and `translations.ts` is gone. The plural forms now live in `statementImport.nouns`, and the copy functions take the already pluralised noun (for example `footer.willBeAdded(count, payment, account)`). Callers use `formatCount(count, labels.nouns.payment)`.
- `statementImportProblem()` and its rules sit in `statement-import-problems.ts` (re-exported from `statement-import-state.ts`) to keep the state file under 300 lines. The preview and confirm code types are one `StatementProblemCode` (`StatementImportErrorCode | UNKNOWN`).
- New files beyond the spec F3 table: `StatementProblemBanner.tsx` (one banner for client rejections, preview failures and commit failures) and `StatementRowCategory.tsx` (the category control shared by the table and the phone list).
- `columnsRequired` also carries the `separator`. `detectStatementSeparator(text)` takes the text of the first 4096 bytes, and the flow reads it with `file.slice(0, 4096).text()`.
- "Replace file" on step 2 runs `replaceRequested` and shows the empty drop zone; it does not open the file picker automatically, because the input lives in the drop zone.
- The reducer tests were written before the implementation, but the first run was already green (no separate red run was recorded).
- The category picker is the spec `NativeDialog` with `sheet="mobile"`. F10 stays open for UX: the design draws a popover on desktop.
- The components are not wired into `page.tsx` (Task 9). `ImportStatementForm.tsx` is still the live page.

### Deviations recorded during task 9

- 9.1: before the change `grep -rn "ImportStatementForm" apps/web/src` returned the old file and the old `page.tsx` import. After the change it returns nothing.
- `IMPORT_TIMEOUT` (spec 3.5, 503, confirm rolled back) was missing on the web side. It is added to `statementImportErrorCodes`, to the problem table (warning, `tryAgain`, not blocking), and to the Polish copy map. In the review phase, "Try again" now sends the same confirm request again (safe, because the server rolled back). A test covers the new rule.
- Old `statementImport` keys removed: `account`, `file`, `fileHint`, `readColumns`, `invalidRow`, `duplicate`, `confirm`, `processing`, `success`, `openLedger`. `noAccounts` and `accountsLink` stay (used by the page `EmptyState`). `importFilterActive` already existed from 7b.
- `page.tsx` shows "Back to ledger" as a `PageHeader` action and the `EmptyState` uses the page title as its title and `noAccounts` as the description.
- `LedgerFilterBar` carries `importBatchId` through "Apply" and carries `uncategorized` only while no category is picked. "Clear filters" resets both.
- Verified in a browser against the e2e mock API: step 1 renders with both accounts, the empty recent imports list, and the formats panel. The ledger shows the info banner for `importBatchId`. The mock API has no recent imports route yet (Task 10), so the list fell back to its empty line.
- `pnpm test` stops at 9 pre-existing `@ksiegowy/api` failures caused by missing env (`CORS_ORIGIN`, `DATABASE_URL`) in this worktree. The web (110) and household service (139) suites pass.

### Deviations recorded during task 10

- 10.2: the tests were written after task 9 was merged, so there was no red run against the old UI.
- The mock API gets only `GET /households/:id/statement-imports` (one October 2026 import on the first visible account). Preview and confirm stay `page.route` mocks in each test, as the spec says. There is no `recentStatementImportBuilder`, because the mock server serves the recent import.
- The masked-number test creates an account with a full IBAN-like value through the mock API and asserts that the page text shows only the last four digits. The mock returns what it stores, so the full number is also in the server-rendered data of the page. The real API stores only the mask.
- The step 3 link text is "Przypisz kategorie". Next.js adds its own empty `role="alert"` route announcer, so banners are located with `[role="alert"]:not(#__next-route-announcer__)`.
- `@axe-core/playwright` is not in the repository, so the dark theme test checks roles and names only.
- Fixed in the follow-up (reducer `previewReceived` now carries the matched columns, the review header shows the file name, the date cell has a gap): after the automatic CSV mapping the review header does not show "kolumny dopasowane po nazwie" (`state.columns` stays `null` on that path), and the date and payee cells of the review table touch each other.
- The real-API variant (10.4) is written but was not run here: the worktree has no PostgreSQL or Poppler.


### Design pass (2026-12)

A UX review against Claude Design artboards 38 to 58 found the review footer floating above the bottom of the
scroller, step 1 problems shown outside the drop zone, a dead end after a rate limit during manual CSV mapping,
Polish count sentences that did not agree, and small touch targets. Fixed in seven commits:

1. The household scroller lost its bottom padding (an `::after` spacer replaces it), so sticky bars sit flush.
2. Shared pieces: `SegmentedControl`, `Banner` `icon`, `NativeDialog` `closeLabel`, six `AppIcon` icons, the
   indeterminate motion token, signed `formatMoney` and a generic `formatCount`.
3. Step 1 grid with `StatementImportFooter` before the aside, which shows on step 1 only.
4. All file states inside the drop zone, with the CSV columns as a slot, so a failed retry keeps the mapping.
5. Review and category sheet layout, plural sentences, 44 px targets, `NEW_DUPLICATES` as a warning.
6. Done hero and footer, and these documents.
7. Plain-language copy in investing and reports.

Deviations: the bank line names BNP Paribas only; the "Przegląd" heading stays visible as the focus target;
the status filter keeps "(n)" counts and the ledger's active style; on short steps the footer follows the
content instead of sitting at the bottom of the viewport.

### CI fixes on pull request 24

- Unit Tests: application tests that came from `main` injected only a fake `prismaClient`. `buildApp` also registers the household database plugin, which builds a real client unless one is injected, so 44 tests failed without `HOUSEHOLD_DATABASE_URL`. They now inject a fake `householdDatabaseClient`. Run the unit tests without database variables to match the CI job.
- Integration Tests: the first run of the real-API variant (10.4) found a test setup error. The account opened at 0.00 and the statement at 100.00, so step 3 correctly hid "Zgadza się z wyciągiem". The account now opens at 100.00, and the test also asserts the resulting balance.
