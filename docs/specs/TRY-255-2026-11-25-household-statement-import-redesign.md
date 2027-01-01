# TRY-255 Household statement import redesign: specification

**Status:** Approved by user 2026-11-26. Implemented on `feature/personal-mode-household`, not yet merged to `main`.
Known follow-ups are listed at the end.

## 1. Summary

The household import becomes a three-step flow: choose the account and file, review the rows before
saving, then see the result. This specification covers the backend contract and domain rules (sections 2
to 9), the frontend (F1 to F10) and the frontend and end-to-end tests. On the backend, the change only adds
fields and endpoints. Nothing in the earlier preview and confirm contract is removed. The backend change has
four parts:

- The preview response gains a status for each row, a category suggestion, a commitment match and its category, the
  account balance and the statement balances used for reconciliation.
- The confirm request gains optional category assignments for each row. The confirm response gains
  result counts, the import period and the new account balance.
- A new read endpoint lists recent imports.
- The ledger list endpoint gains two optional filters, `importBatchId` and `uncategorized`, for the
  "Categorise now" prompt.

Links:

- Intent: [docs/intents/TRY-255-2026-11-25-household-statement-import-redesign.md](../intents/TRY-255-2026-11-25-household-statement-import-redesign.md)
- Ticket: https://linear.app/trysoft/issue/TRY-255/redesign-household-bank-statement-import-screen
- Design, canvas "Ksiegowy Vibe redesign":
  - Artboard 38, choose account and file (desktop): https://claude.ai/artifact/Jt73urJQDr5qBjQQf13dLJ#artboard-1a608645bfa4
  - Artboard 39, review before saving (desktop): page "Ksiegowy Vibe Household" on the same canvas
  - Artboard 40, import on a phone (account and file, review, done): page "Ksiegowy Vibe Household Mobile"
  - Undrawn states, artboards 41-58: https://claude.ai/artifact/Jt73urJQDr5qBjQQf13dLJ#page-Ksiegowy-Vibe-Household-Import-States
    and https://claude.ai/artifact/Jt73urJQDr5qBjQQf13dLJ#page-Ksiegowy-Vibe-Household-Import-States-Mobile

## 2. Decisions

These decisions come from the intent and were made on 2026-11-25, after the architects' check.

- **The scope is everything in the design.** This covers the review status for each row, category
  suggestions from rules and past corrections, a category pick for each row at confirm, the balance
  reconciliation values, the result counts and new balance, a durable list of recent imports, and
  commitment matching with a merge at confirm.
- **A balance mismatch keeps blocking the import.** A PDF whose balances do not add up still fails
  with `PDF_BALANCE_MISMATCH`. The client offers "use CSV" as the fallback.
- **The team writes the Polish copy** from the design's English source. The copy is reviewed in the
  pull request.
- **The undrawn states are approved** in Claude Design (artboards 41-58): errors, parsing, the CSV
  column mapping fallback, desktop step 3, the light theme, and row selection on a phone.

### Decisions made in this specification

| Topic | Decision |
|---|---|
| Category source for a row where the user picked the category | `MANUAL` |
| Category source for a row categorised by a rule or a history suggestion | `IMPORT`. Suggestions never feed later suggestions. |
| An assignment equal to the stored suggestion | Treated as the suggestion, so the source is `IMPORT`. A no-op pick does not feed history. |
| Too many open sessions | `429 STATEMENT_SESSION_LIMIT`, counted over the user's open sessions on other accounts. The oldest session is not deleted. |
| A new preview for the same user and account | The user's earlier unconfirmed session on that account is deleted in the same transaction that creates the new session, before the cap count (4.8). Confirmed receipts and other users' sessions are never touched. |
| Commitment match window | Equal amount, and the statement date is no more than **5 calendar days** from the generated transaction date. This covers weekends and bank booking lag. |
| Uncategorised count after an import | Stored in a new `uncategorizedCount` column, so a replay returns stored values |
| Replay window | `expiresAt` becomes `confirmedAt + 24 h`, the same replay window as today. Retention of the receipt is driven by `confirmedAt`. |
| Merge cap and final update | At most 200 `MATCHES_COMMITMENT` rows can be selected (more returns `INVALID_SELECTION`). The receipt update is conditional on `confirmedAt IS NULL`; zero rows updated returns `IMPORT_EXPIRED`. Prisma `P2028` maps to `IMPORT_TIMEOUT` and `P2025` to `IMPORT_EXPIRED`. |
| Payee comparison | History and duplicate keys use `lower(btrim(payee))` in SQL and `trim().toLowerCase()` in code. Non-ASCII case folding follows the database collation, so a payee that differs only in such letters may miss a suggestion. This is accepted. |
| Sessions previewed by earlier code | A session whose stored rows lack `status` returns `404 IMPORT_EXPIRED` at confirm and writes nothing. The user previews again. |
| Re-check commitment matches at confirm | A row that would be created, but now matches an unclaimed generated commitment transaction, returns `409 NEW_DUPLICATES`. This stops a payment from being imported twice when the commitment job runs between preview and confirm. |
| CSV column auto-match | Done on the server, which already recognises the currency header. The headers-only response gains `suggestedMapping`. |
| Legacy `issue` field on preview rows | Kept and marked deprecated. It is removed after the web client reads `status` instead. |
| Category of a commitment row (`matchedCategoryId`) | The preview row carries the category of the matched transaction, or `null`. The client shows it read-only and offers a picker only when it is `null` (4.3). Decided 2026-11-26. |
| Step 3 headline | `createdCount + linkedCount`. The line "N of them were linked to scheduled commitments" shows when `linkedCount > 0`. The receipt keeps the two counts separate. Decided 2026-11-26. |
| "PICK ONE" with no suggestion | No suggestion. The status is `NEEDS_CATEGORY`. |
| Manual commitments | Never match. The merge never moves `nextDueDate`, because the cron job already advanced it. |
| Who sees recent imports | Every member who can see the account (`visibleAccountIds`). The importer is not shown. |
| Account number on screen | Only the last four digits, through `formatAccountNumberMask`. The raw mask is never rendered. |
| CSV reconciliation | `reconciliation: null`, shown as "not available". There is no optional balance column. |
| Category pick and rules | A pick never creates a categorisation rule. |
| CSV columns | Auto-matched by header name (`suggestedMapping`), with manual mapping as the fallback. |
| "Categorise now" | The ledger list gains `importBatchId` and `uncategorized` (3.4). |

## 3. Contract

All three endpoints keep their current authentication: `fastify.authenticate`, then
`requireHouseholdMembership`. Every response schema sets `additionalProperties: false`, so Fastify
removes any field that is not declared. Errors keep the existing Fastify shape:
`{ statusCode, code, error, message }`, where `message` is the code.

### 3.1 Preview: `POST /households/:householdId/statement-imports/preview`

The multipart request is unchanged: `accountId`, `file`, and optionally `separator`, `date`,
`amount`, `payee`, `description` and `currency`.

**A CSV without a mapping** still returns its headers. The response gains a suggested mapping:

```json
{
  "headers": ["Data operacji", "Kwota", "Kontrahent", "Opis", "Waluta"],
  "suggestedMapping": { "date": 0, "amount": 1, "payee": 2, "description": 3, "currency": 4 }
}
```

`suggestedMapping` holds only the columns that were recognised. Each column is matched once, by
name and ignoring case:

| Field | Recognised headers |
|---|---|
| date | `Data`, `Data operacji`, `Data księgowania`, `Date` |
| amount | `Kwota`, `Amount` |
| payee | `Kontrahent`, `Odbiorca`, `Payee` |
| description | `Opis`, `Tytuł`, `Description` |
| currency | `Waluta`, `Currency` |

These are the labels the PDF parser and the currency detection already accept. The client
pre-fills the mapping from these values and falls back to manual mapping (design artboard 45). The
server still validates the submitted indices.

**A PDF, or a CSV with a mapping**, returns:

```json
{
  "importId": "6f1c…uuid",
  "currency": "PLN",
  "accountBalance": "4210.55",
  "reconciliation": { "openingBalance": "3120.00", "closingBalance": "4210.55" },
  "rows": [
    {
      "index": 0,
      "date": "2026-11-03",
      "amount": "-49.99",
      "payee": "Netflix",
      "bankDescription": "Card payment",
      "status": "MATCHES_COMMITMENT",
      "issue": null,
      "suggestedCategoryId": null,
      "matchedCommitmentName": "Netflix",
      "matchedCategoryId": "cat_subscriptions"
    }
  ]
}
```

| Field | Type | Notes |
|---|---|---|
| `accountBalance` | decimal string | The live balance of the account before the import (`openingBalance + SUM(amount)`) |
| `reconciliation` | object or `null` | Holds the statement's opening and closing balances, as decimal strings, when the PDF parser read both. A CSV always returns `null`, which the client shows as "not available". |
| `rows[].status` | enum | `INVALID`, `ALREADY_IN_LEDGER`, `MATCHES_COMMITMENT`, `RULE`, `NEW` or `NEEDS_CATEGORY`. See section 4.1. |
| `rows[].issue` | enum or `null` | Deprecated. `INVALID_ROW` or `POSSIBLE_DUPLICATE`. It is derived from `status`. |
| `rows[].suggestedCategoryId` | string or `null` | Set only for `RULE` and `NEW` rows |
| `rows[].matchedCommitmentName` | string or `null` | Set only for `MATCHES_COMMITMENT` rows |
| `rows[].matchedCategoryId` | string or `null` | Set only for `MATCHES_COMMITMENT` rows, `null` otherwise. The category of the matched transaction, or `null` when that transaction has none. It is a category id, not a transaction id, so it is returned. |

The preview response **never** contains `matchedTransactionId`, `userId`, `selectionDigest` or the
file name. The matched transaction id is kept on the server only, inside the stored session rows.

The preview response schema is one object with optional properties and `additionalProperties: false` on
every level. It does not use `oneOf`: with `oneOf`, fast-json-stringify answers 500 on an undeclared field
instead of removing it. The headers response and the rows response never share properties.

The two PDF parsers already compute the opening and closing balances, as minor units in `bigint`.
Today they discard both. Change their return type to
`{ rows, currency, openingBalance?: string, closingBalance?: string }`. The balances are formatted
as decimal strings, and the BNP Paribas parser always returns both.

### 3.2 Confirm: `POST /households/:householdId/statement-imports/confirm`

Request:

```json
{
  "importId": "6f1c…uuid",
  "selection": [0, 1, 4],
  "assignments": [
    { "index": 1, "categoryId": "cat_food" },
    { "index": 4, "categoryId": null }
  ]
}
```

Notes on the JSON schema:

- The body keeps `additionalProperties: false`. `selection` is unchanged. Fastify removes unknown body fields
  (`removeAdditional`) instead of answering 400.
- `assignments` is optional. It is an array of up to `maximumStatementRows` (1000) items. Each item
  sets `additionalProperties: false` and requires `index` and `categoryId`.
- `index` is an integer of at least 0. `categoryId` is either a string of 1 to 64 characters or
  `null`.
- `null` means "leave this row uncategorised". An index that has no assignment means "use the stored
  suggestion". The two cases are different, both in behaviour and in the digest.
- JSON Schema `uniqueItems` cannot check uniqueness by a key, so the server checks it. A duplicate
  `index`, or an assignment for an index that is not in `selection`, returns `INVALID_SELECTION`.

Response:

```json
{
  "importBatchId": "6f1c…uuid",
  "createdCount": 41,
  "linkedCount": 3,
  "skippedCount": 2,
  "uncategorizedCount": 5,
  "accountBalance": "4210.55",
  "periodStart": "2026-11-01",
  "periodEnd": "2026-11-30"
}
```

- `skippedCount` is `rowCount - createdCount - linkedCount`.
- `accountBalance` is read live, inside the transaction, after the writes.
- Every count comes from a stored column, so a replay returns the same counts.
- A replay of a legacy receipt (a session confirmed before this change, where `rowCount` is `null`)
  returns only `importBatchId`, `createdCount` and `accountBalance`. The other fields are absent from
  that response.

### 3.3 Recent imports (new): `GET /households/:householdId/statement-imports`

- **Query schema:** `{ limit: integer, minimum 1, maximum 20, default 5 }`, with
  `additionalProperties: false`.
- **Rows returned:** sessions in the household where `confirmedAt IS NOT NULL` and
  `rowCount IS NOT NULL`, on an account in `visibleAccountIds`, ordered by `confirmedAt DESC, id DESC`.
- **Index:** the query uses `StatementImport(householdId, confirmedAt)`.

```json
{
  "data": [
    {
      "importId": "6f1c…uuid",
      "accountId": "acc_1",
      "confirmedAt": "2026-11-25T10:12:00.000Z",
      "periodStart": "2026-11-01",
      "periodEnd": "2026-11-30",
      "rowCount": 46,
      "createdCount": 41,
      "linkedCount": 3,
      "uncategorizedCount": 5
    }
  ]
}
```

The response never contains the user who imported the statement, the digest or the file name. The
client takes the account name and mask from the existing accounts list.

### 3.4 Ledger list delta: `GET /households/:householdId/transactions`

Add two optional query parameters to `listTransactionsQuerySchema`. This is needed for the
"Categorise now" link on step 3.

| Parameter | Schema | Filter |
|---|---|---|
| `importBatchId` | `{ type: 'string', format: 'uuid' }` | `importBatchId = value` |
| `uncategorized` | `{ type: 'boolean' }` | When `true`, `categoryId IS NULL` |

- Sending `uncategorized` (with any value) together with `categoryId` is rejected by the schema with
  `not: { required: ['categoryId', 'uncategorized'] }`. Fastify then returns its standard 400
  validation error.
- The existing scope by `visibleAccountIds` still applies, so a batch on an account the user cannot
  see returns an empty page.
- The filter also matches merged commitment transactions, because they carry the `importBatchId`.

### 3.5 Error codes

| Code | HTTP | Endpoint | Status | Meaning |
|---|---|---|---|---|
| `INVALID_STATEMENT_REQUEST` | 400 | preview | existing | Malformed multipart, a missing file or a missing account |
| `UNSUPPORTED_STATEMENT_TYPE` | 400 | preview | existing | The file is neither `.pdf` nor `.csv` |
| `INVALID_CSV` | 400 | preview | existing | Not UTF-8, a bad separator or bad headers |
| `INVALID_COLUMN_MAPPING` | 400 | preview | existing | A mapped index is out of range or used twice |
| `CURRENCY_MISMATCH` | 400 | preview | existing | The statement currency is not the household currency |
| `STATEMENT_ROW_COUNT` | 400 | preview | existing | No rows, or more than 1000 rows |
| `INVALID_PDF` | 400 | preview | existing | Not a PDF, or the PDF is unreadable |
| `PDF_ENCRYPTED` | 400 | preview | existing | The PDF is password protected |
| `PDF_PAGE_LIMIT` | 400 | preview | existing | More than 25 pages |
| `PDF_NO_TEXT` | 400 | preview | existing | The PDF has no text layer, for example a scan |
| `PDF_UNSUPPORTED_LAYOUT` | 400 | preview | existing | The table layout is not recognised |
| `PDF_BALANCE_MISMATCH` | 400 | preview | existing | The balances do not add up. This still blocks the import. |
| `PDF_PROCESSING_LIMIT` | 400 | preview | existing | Poppler hit its time or output limit |
| `PDF_BUSY` | 503 | preview | existing | Two PDF extractions are already running |
| `PDF_UNAVAILABLE` | 503 | preview | existing | Poppler is not installed |
| `FST_REQ_FILE_TOO_LARGE` | 413 | preview | existing (multipart) | The file is larger than 5 MiB |
| `ACCOUNT_NOT_FOUND` | 404 | preview, confirm | existing | The account is missing or not visible to the user |
| `IMPORT_EXPIRED` | 404 | confirm | existing, wider | The session is unknown, expired, or belongs to another user or household, its stored rows lack `status` (4.6), or it was confirmed or removed during the confirm. There is one code for all of these cases, so the response reveals nothing. Any Prisma `P2025` on the preview or confirm route also maps to it. |
| `IMPORT_CONFLICT` | 409 | confirm | existing | A replay with a different selection or different assignments |
| `NEW_DUPLICATES` | 409 | confirm | existing, wider | A row that would be created now duplicates a ledger row or matches an unclaimed commitment transaction |
| `INVALID_SELECTION` | 400 | confirm | existing, wider | Duplicate or unknown indices, an `INVALID` row, an assignment outside the selection, a duplicate assignment index, an invalid assignment on a merge row, or more than 200 selected `MATCHES_COMMITMENT` rows |
| `COMMITMENT_MATCH_STALE` | 409 | confirm | **new** | The pinned commitment transaction changed or was already claimed. The whole confirm is rolled back. |
| `IMPORT_TIMEOUT` | 503 | confirm | **new** | The confirm transaction exceeded its 15 s timeout and was rolled back. The client may retry the same request. The preview route uses the same Prisma error mapping (`P2028`). |
| `CATEGORY_NOT_FOUND` | 404 | confirm | **new** | An assigned category does not exist in this household. A category from another household returns the same response. |
| `STATEMENT_SESSION_LIMIT` | 429 | preview | **new** | The user already has 5 open, unconfirmed sessions on other accounts. A session on the same account is replaced, not counted (4.8). |
| `RATE_LIMITED` | 429 | preview, confirm | **new** | The per-user request rate was exceeded |

### 3.6 Sequence

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Web as apps/web
    participant Api as apps/api routes
    participant Service as household-service
    participant Database as Household database

    User->>Web: choose account and file
    Web->>Api: POST statement-imports/preview (multipart)
    Api->>Api: authenticate, membership, rate limit
    Api->>Service: statementAccount + pre-parse session check (other accounts)
    Api->>Api: read PDF (Poppler) or CSV
    Api->>Service: previewStatementFile(rows, currency, balances)
    Service->>Database: duplicates, commitment candidates, rules, history (visible accounts)
    Service->>Database: BEGIN, delete earlier unconfirmed session on this account, count open sessions (5 = 429), create StatementImport (rows JSON, expiresAt +30 min), COMMIT
    Service-->>Web: importId, accountBalance, reconciliation, rows with status
    User->>Web: tick rows, pick categories
    Web->>Api: POST statement-imports/confirm {importId, selection, assignments}
    Api->>Service: confirmStatementFile
    Service->>Database: BEGIN, lock HouseholdAccount FOR UPDATE
    alt already confirmed
        Service->>Service: compare v2 or legacy digest
        Service-->>Web: stored receipt + live accountBalance
    else first confirm
        Service->>Database: validate categories, re-check duplicates and matches
        Service->>Database: updateMany per merge row (count must be 1)
        Service->>Database: createMany new rows
        Service->>Database: update session (rows DbNull, counts, confirmedAt)
        Service->>Database: COMMIT
        Service-->>Web: receipt
    end
    Web->>Api: GET statement-imports?limit=5
    Api-->>Web: recent imports
```

### 3.7 Import session states

```mermaid
stateDiagram-v2
    [*] --> Previewed: preview (expiresAt = now + 30 min)
    Previewed --> Confirmed: confirm (confirmedAt = now, expiresAt = now + 24 h, rows = DbNull)
    Previewed --> Expired: expiresAt passed
    Previewed --> Replaced: new preview of the same user and account (same transaction)
    Replaced --> [*]
    Expired --> [*]: cron deletes (confirmedAt IS NULL AND expiresAt <= now)
    Confirmed --> Confirmed: replay with same digest before expiresAt
    Confirmed --> Receipt: expiresAt passed (replay returns IMPORT_EXPIRED)
    Receipt --> [*]: cron deletes after 24 months (confirmedAt <= now - 24 months)
```

A legacy receipt has `createdCount` set and `confirmedAt` null. The rule for unconfirmed sessions
deletes it when it expires, which is the same as today's behaviour.

## 4. Domain rules

### 4.1 Row status and precedence

Each row gets exactly one status. The first rule that applies wins:

`INVALID` > `ALREADY_IN_LEDGER` > `MATCHES_COMMITMENT` > `RULE` > `NEW` > `NEEDS_CATEGORY`

| Status | When | Ticked by default | Category |
|---|---|---|---|
| `INVALID` | The row fails `normalizeStatementRow` | No, and the row cannot be selected | none |
| `ALREADY_IN_LEDGER` | `duplicateKey` (date, amount, lower-case payee) matches a ledger row on the account | No | none |
| `MATCHES_COMMITMENT` | The row is paired with a generated automatic commitment transaction (4.2) | Yes | The matched transaction's category, read-only (`matchedCategoryId`). A picker is offered only when it is `null` (4.3). |
| `RULE` | `categoryForPayee(rules, payee)` returns a category | Yes | the rule's category |
| `NEW` | There is a history suggestion (4.4) | Yes | the suggested category |
| `NEEDS_CATEGORY` | There is no suggestion. This is the design's "PICK ONE". | Yes | none until the user picks one |

The client derives the default ticks from `status`. The server stays authoritative: whatever the
client checks beforehand is checked again at confirm.

### 4.2 Commitment matching

- **Candidates.** A candidate is a `HouseholdTransaction` on the same account where all of these
  hold:
  - `commitmentId IS NOT NULL`
  - `commitment.isAutomatic = true`
  - `importBatchId IS NULL`
  - the date is between the earliest statement date minus 5 days and the latest statement date plus
    5 days
  - the amount equals the row amount

  All candidates are fetched in one query.
- **Manual commitments never match.** A commitment with `isAutomatic = false` never matches,
  because the cron job does not generate transactions for it.
- **Amounts** are compared with `Prisma.Decimal.equals`. Floats and strings are never compared.
- **One-to-one pairing.** Build every pair of an eligible row (a row that is not `INVALID` and not
  `ALREADY_IN_LEDGER`) and a candidate within the window. Sort the pairs by:
  1. the absolute difference in days,
  2. the row index,
  3. the transaction id.

  Then assign the pairs greedily and skip any row or transaction already used. With the same inputs,
  the result is always the same.
- **Storage.** The paired `matchedTransactionId` is stored inside the session's row JSON. It is never
  sent to the client.

### 4.3 Merge at confirm

A selected `MATCHES_COMMITMENT` row merges into the transaction it is pinned to. No new row is
created.

- The merge sets only `bankDescription` (from the statement row) and `importBatchId`. It never
  changes `amount`, `date`, `payee` or `commitmentId`.
- `matchedCategoryId` is stored in the row JSON at preview (5.1). The client uses it to decide whether
  to offer a picker, and the server uses it to check assignments. The conditional update in 6.1 also
  checks `categoryId IS NULL` at confirm, so a category set after the preview returns
  `COMMITMENT_MATCH_STALE`.
- The category is set only when the existing `categoryId` is null **and** the user sent a non-null
  assignment for the row. The source is then `MANUAL`. Any other assignment on a merge row returns
  `INVALID_SELECTION`: an assignment while the existing category is set, or a `null` assignment.
- Stored suggestions never apply to merge rows.
- Merged rows count towards `linkedCount`, not `createdCount`.

### 4.4 History suggestion

The history suggestion is computed only at preview, and only for rows that have no rule match. It
runs as one query:

```sql
SELECT DISTINCT ON (lower(btrim(payee))) lower(btrim(payee)) AS "payeeKey", "categoryId"
FROM "HouseholdTransaction"
WHERE "householdId" = $1
  AND "accountId" = ANY($visibleAccountIds::text[])
  AND "categorizationSource" = 'MANUAL'
  AND "categoryId" IS NOT NULL
  AND "date" >= current_date - interval '12 months'
  AND lower(btrim(payee)) = ANY($statementPayeeKeys::text[])
ORDER BY lower(btrim(payee)), "date" DESC, "updatedAt" DESC
LIMIT 1000;
```

- The payee key is normalised the same way as in `duplicateKey`: the payee is trimmed, then
  lower-cased.
- `$statementPayeeKeys` holds at most 1000 distinct keys, because a statement has at most 1000
  rows. That also caps the result at 1000.
- The visibility filter runs in SQL, before the limit. Private accounts of other members never shape
  a suggestion.
- Only `MANUAL` rows feed the history. Rows written by the import itself (`IMPORT`) never do, so a
  suggestion cannot reinforce itself.

### 4.5 Category source on created rows

| How the row got its category | `categorizationSource` |
|---|---|
| The user sent an assignment that differs from the stored suggestion | `MANUAL` |
| A rule, or an assignment equal to the rule's suggestion | `IMPORT` |
| A history suggestion, or an assignment equal to it | `IMPORT` |
| No category | `IMPORT` |

### 4.6 Revalidation at confirm

A session whose stored rows are missing or lack `status` was previewed by earlier code. Confirm returns
`404 IMPORT_EXPIRED` and writes nothing, and the user previews again. This check runs after the replay
check (4.7) and before the checks below.

These checks run in this order:

1. **Selection.** `selection` must be unique and must not contain an `INVALID` row. Every assignment
   index must be unique and must be in the selection. Any failure returns `INVALID_SELECTION`.
   Selecting an `ALREADY_IN_LEDGER` row is allowed, as it is today. At most 200 selected rows can be
   `MATCHES_COMMITMENT` (merges run one by one inside the transaction); more returns `INVALID_SELECTION`.
   An invalid assignment on a merge row (4.3) is also refused here, before the category query.
2. **Categories.** One query reads `householdCategory` where `householdId` matches and the id is in
   the union of the non-null assignments and the stored suggestions.
   - An assignment to a category that does not exist returns `CATEGORY_NOT_FOUND`. A category from
     another household gets the same 404.
   - A stored suggestion whose category was deleted since the preview becomes `null`, and the row is
     counted in `uncategorizedCount`. It is not an error.
3. **Duplicates and matches.** Rows that would be created are checked against `possibleDuplicates`
   again, as today. Rows already flagged as duplicates at preview are skipped. Commitment candidates are
   queried again for the checked rows, without any transaction pinned at preview (for a selected or an
   unselected row). A newly found duplicate, or a new match, returns `NEW_DUPLICATES`.
4. **Merges.** Each merge row is applied with a conditional `updateMany` (6.1). The count must be
   exactly 1.
5. **Creates.** One `createMany` writes the new rows.
6. **Session update.** The session is updated with `updateMany`, conditional on `confirmedAt IS NULL`
   (a count other than 1 returns `IMPORT_EXPIRED`), with:
   - `rows = Prisma.DbNull`
   - `selectionDigest` (v2)
   - `createdCount`, `linkedCount`, `uncategorizedCount`. The last one counts created and merged rows
     that end with no category.
   - `rowCount` (all rows read, including invalid ones)
   - `periodStart` and `periodEnd` (the earliest and latest date of the valid rows)
   - `confirmedAt = now`
   - `expiresAt = now + 24 h`

Every step runs inside the existing interactive transaction, after the `FOR UPDATE` lock on the
account. Set the transaction `timeout` to 15 seconds, because a confirm can run up to 1000 merge
updates.

### 4.7 Digest and replay

- **v2 digest.** `sha256(JSON.stringify(['v2', sortedSelection, sortedAssignments]))`.
  - `sortedAssignments` is `assignments.map(({ index, categoryId }) => [index, categoryId])`, sorted
    by index. Indices are unique.
  - An index with no assignment does not appear in the list. An assignment of `null` appears as
    `[index, null]`. The two produce different digests.
- **Replay runs before validation.** The current order stays:
  1. find the session,
  2. lock the account,
  3. call `statementAccount` (so a user who lost access to the account is still refused),
  4. re-read the session and check `expiresAt`,
  5. if `createdCount !== null`, compare digests, then return the stored counts and a live
     `accountBalance`.

  A replay skips the category and selection validation.
- **Legacy receipts** (`rowCount IS NULL`) are compared with the old digest:
  `sha256(JSON.stringify(sortedSelection))`. A legacy replay that sends `assignments` returns
  `IMPORT_CONFLICT`.

### 4.8 Replacing an earlier preview and the session cap

- **Replacement.** A new preview for the same user, household and account deletes that user's earlier
  unconfirmed session on that account. The delete runs in the same transaction that creates the new
  session, before the cap count, so a failed read keeps the earlier session. The filter is `userId`,
  `householdId`, `accountId`, `confirmedAt IS NULL` and `createdCount IS NULL`. It never removes a
  confirmed receipt, a legacy receipt or another member's session.
- **Cap.** After the delete, the same transaction counts the user's open sessions
  (`confirmedAt IS NULL AND createdCount IS NULL AND expiresAt > now`). Five or more returns
  `429 STATEMENT_SESSION_LIMIT`, and the transaction rolls back, so the earlier session is kept.
- **Early check.** Before the file is parsed, the route counts the user's open sessions on other
  accounts. The session on this account would be replaced, so it is not counted. A user with five open
  sessions elsewhere is refused before the file is parsed (the multipart upload is already buffered).
- **Other tabs.** A second tab that still holds the replaced `importId` gets `IMPORT_EXPIRED` at
  confirm. The client already shows that code (F9).
- **Concurrency.** Two previews for the same account that run at the same moment can both create a
  session. The cap stays soft (section 6), and the rate limit bounds it.

## 5. Data model and migration

### 5.1 Prisma schema delta

```prisma
model StatementImport {
  id                 String           @id @default(uuid())
  householdId        String
  accountId          String
  userId             String
  expiresAt          DateTime
  rows               Json?
  selectionDigest    String?
  createdCount       Int?
  linkedCount        Int?
  uncategorizedCount Int?
  rowCount           Int?
  periodStart        DateTime?        @db.Date
  periodEnd          DateTime?        @db.Date
  confirmedAt        DateTime?
  household          Household        @relation(fields: [householdId], references: [id], onDelete: Cascade)
  account            HouseholdAccount @relation(fields: [householdId, accountId], references: [householdId, id], onDelete: Cascade)

  @@index([expiresAt])
  @@index([householdId, accountId])
  @@index([householdId, confirmedAt])
}

model HouseholdTransaction {
  // …unchanged fields…
  @@index([importBatchId])
}
```

The row JSON stored during preview grows to:
`{ index, date, amount, payee, bankDescription, status, suggestedCategoryId, matchedTransactionId, matchedCategoryId }`.
`matchedTransactionId` and `matchedCategoryId` live only in this JSON and are not columns.

### 5.2 Migration SQL

```sql
ALTER TABLE "StatementImport"
  ADD COLUMN "confirmedAt" TIMESTAMP(3),
  ADD COLUMN "rowCount" INTEGER,
  ADD COLUMN "linkedCount" INTEGER,
  ADD COLUMN "uncategorizedCount" INTEGER,
  ADD COLUMN "periodStart" DATE,
  ADD COLUMN "periodEnd" DATE;

CREATE INDEX "StatementImport_householdId_confirmedAt_idx" ON "StatementImport"("householdId", "confirmedAt");
CREATE INDEX "HouseholdTransaction_importBatchId_idx" ON "HouseholdTransaction"("importBatchId");
```

- Every new column is nullable, so the migration only adds columns. There is no backfill. Legacy
  receipts expire through the existing 24-hour rule.
- The import batch index serves the new ledger filter. It also serves any later lookup by batch.

### 5.3 Retention cron (`apps/api/src/lib/cron.ts`, the job that runs every 15 minutes)

The job calls `deleteExpiredStatementImports()` in the household service, which runs two deletes in
parallel, following the advisor retention pattern:

- `deleteMany({ where: { confirmedAt: null, expiresAt: { lte: now } } })` deletes unconfirmed
  previews and legacy receipts.
- `deleteMany({ where: { confirmedAt: { lte: now minus 24 months } } })` keeps confirmed receipts for
  24 months.

Failures are logged once by the cron lock wrapper (`runJobExclusively`): `operation: 'cron:household-statement-import-retention'`
and `err` (the error with its stack).

### 5.4 Rollback by batch

There is no rollback endpoint today, and none is in scope. Any future rollback by `importBatchId`
must delete only rows where `commitmentId IS NULL` for that batch. On merged rows it must only set
`importBatchId` back to null. It must never delete a merged commitment transaction.

### 5.5 Dead code and documentation fixes

- Delete `previewStatementImport`, `confirmStatementImport`, `StatementColumnMapping`,
  `StatementImportRow`, `ConfirmStatementImportRow`, the private `parseStatementDate` and
  `buildDuplicateKey` from `services/household/src/domain/statement-import.service.ts`. Delete their
  test blocks as well.
- Keep `parseCsvStatement`, which is still used.
- Fix `docs/household-mode.md:39`. It still names `confirmStatementImport()`. It should describe
  `confirmStatementFile()` and the categorisation source rules in 4.5.

## 6. Security requirements (normative)

This checklist comes from the SecOps review. Every item must be met before the change merges.

- [ ] **Pinned match.** The `matchedTransactionId` is pinned at preview. At confirm, each merge runs
  `updateMany` with all of these conditions:
  - `id = matchedTransactionId`
  - `householdId` and `accountId` match the session
  - `importBatchId IS NULL`
  - `commitmentId IS NOT NULL`
  - `amount = new Prisma.Decimal(row.amount)`
  - when a category is assigned, `categoryId IS NULL`

  If `count !== 1`, the service throws `COMMITMENT_MATCH_STALE`. The whole interactive transaction
  rolls back, and nothing is partly written.
- [ ] **History visibility.** The history query filters by `visibleAccountIds` in SQL before `LIMIT`.
- [ ] **Response schemas.** Every response schema sets `additionalProperties: false`. No response
  ever contains `userId`, `selectionDigest`, `matchedTransactionId` or the file name.
- [ ] **Rate limit for each user.** Use `@fastify/rate-limit`, latest secure release, registered with
  `global: false`:
  - `hook: 'preHandler'`, so `request.user` is set
  - `keyGenerator: request => request.user.sub`
  - preview: 10 requests per minute
  - confirm: 20 requests per minute
  - over the limit: 429 with code `RATE_LIMITED`

  The in-memory store has the same ceiling with several instances as the company registry limiter.
  Mark it with a `ponytail:` comment.
- [ ] **Session cap.** A user can have at most 5 open unconfirmed sessions
  (`confirmedAt IS NULL AND createdCount IS NULL AND expiresAt > now`). Over the cap, preview returns
  `429 STATEMENT_SESSION_LIMIT`.
  - The check runs before the file is parsed, over the user's sessions on other accounts. The same
    count runs again inside the create transaction, after the replacement delete (4.8).
  - It is a soft cap: two concurrent previews can briefly exceed it, and the rate limit bounds how
    far.
- [ ] **No personal data after confirm.** After confirm, the session keeps no payee, description,
  file name or raw rows. `rows` is set to `Prisma.DbNull`. Only counts and dates are kept.
- [ ] **Logs.** Logs contain only `importId`, `householdId`, `operation` and `error.message`. Never
  log payees, amounts, account numbers or the file name.
- [ ] **One expiry code.** A foreign, unknown or expired `importId` returns the same `IMPORT_EXPIRED`
  404.
- [ ] **Account before category.** `statementAccount` (visibility) runs before category validation.
  A user who lost access to the account never learns whether a category exists.
- [ ] **No export.** CSV and XLSX export are out of scope. If one is added later, any cell that starts
  with `=`, `+`, `-`, `@`, a tab or a carriage return gets a `'` prefix.
- [ ] **File name.** The file name is never stored, never logged and never passed to Poppler as an
  argument. Poppler gets the fixed `statement.pdf` path inside a temporary directory (already the
  case today).
- [ ] **Server authority.** The server is authoritative. What the client checks beforehand (file
  type, size, ticks) is checked again on the server.
- [ ] **Amount comparison.** Every amount comparison uses `Prisma.Decimal`.

## 7. Backend tests

These tests follow `CLAUDE.md`:

- Tests are grouped by method with `describe('<methodName>()')`.
- Test data comes from `builder-pattern`. Add `builder-pattern@2.2.0` as a dev dependency of
  `@ksiegowy/household-service`, the same version the other packages use.
- Mocks are created locally and contain only the fields each test needs.
- Assertions compare the full payload with `toEqual` or `toHaveBeenCalledWith`.

`services/household/src/domain/statement-import-session.service.test.ts` (new):

- `describe('previewStatementFile()')`
  - Status precedence: one fixture produces each of the six statuses, and the full `rows` payload is
    asserted.
  - The tie-break: two rows compete for one commitment transaction. The nearest date wins, then the
    lowest index wins when the distance is equal.
  - A manual commitment (`isAutomatic = false`) never matches.
  - The history query is called with the visible account ids. A payee whose only `MANUAL` history is
    on another member's private account gets `NEEDS_CATEGORY`.
  - `IMPORT` history rows are not used as suggestions.
  - The session cap returns `STATEMENT_SESSION_LIMIT` before parsing, counting only the other accounts,
    and writes nothing.
  - A new preview deletes the same user's earlier unconfirmed session on the same account, inside the
    create transaction and before the count. A session of another account, of another user, or a
    confirmed receipt is not deleted.
  - When the count inside the transaction reaches 5, the transaction rolls back and the earlier
    session is kept.
  - A matched commitment row returns its `matchedCategoryId`. A row without a match returns `null`.
- `describe('confirmStatementFile()')`
  - The happy path with created rows, merged rows and assignments: the full `createMany`,
    `updateMany` and session update payloads, plus the receipt.
  - A user pick is stored as `MANUAL`. A rule or history row is stored as `IMPORT`. An assignment
    equal to the suggestion is stored as `IMPORT`.
  - A stale match (`updateMany` count 0) returns `COMMITMENT_MATCH_STALE`. `createMany` and the
    session update are never called.
  - An assignment to a category from another household returns `CATEGORY_NOT_FOUND`, the same
    response as a missing id.
  - A suggestion whose category was deleted is stored as `null` and counted in `uncategorizedCount`.
  - An assignment on a merge row whose stored `matchedCategoryId` is set returns `INVALID_SELECTION`.
    A merge row with a `null` `matchedCategoryId` accepts an assignment, stored as `MANUAL`.
  - Replay with the same v2 digest returns the stored counts and a live balance, with no writes.
    Replay with a different assignment returns `IMPORT_CONFLICT`. Replay after losing account access
    returns `ACCOUNT_NOT_FOUND`.
  - A legacy receipt replays with the old digest.
  - A new commitment match since the preview returns `NEW_DUPLICATES`.
  - A foreign `importId` returns `IMPORT_EXPIRED`.
- `describe('listRecentStatementImports()')`
  - Returns only confirmed, non-legacy sessions on visible accounts, ordered by `confirmedAt`, with
    the full payload.

`apps/api/src/routes/household/statement-file.test.ts`:

- `describe('parseStatementPdfLayout()')`: returns the opening and closing balances as decimal
  strings.
- BNP Paribas: returns both balances.

`apps/api` route tests (new file `statement-imports.routes.test.ts`):

- The preview response removes undeclared fields, such as `matchedTransactionId` and `userId`.
- The confirm schema strips unknown body fields. The GET endpoint rejects `limit` outside 1 to 20 with 400.
- Rate limiting returns 429 `RATE_LIMITED`.
- The ledger list rejects `categoryId` together with `uncategorized=true`, and passes
  `importBatchId` and `uncategorized` to `listTransactions`.

`household-transaction-read.service.test.ts`:

- `describe('listTransactions()')`: the `importBatchId` and `uncategorized` filters build the
  expected `where`.

## 8. Backend implementation order

1. **Migration and schema.** Add the columns and indices (5.1, 5.2). Regenerate the Prisma client.
   Add `builder-pattern` as a dev dependency.
2. **Parsers.** Return the opening and closing balances from both PDF parsers. Add `suggestedMapping`
   to the CSV headers response. Update the parser tests.
3. **Preview.** Add status precedence, commitment matching, rule and history suggestions, the
   session cap, the replacement of an earlier preview (4.8) and the extended row JSON in
   `statement-import-session.service.ts`. Add the preview
   response schema.
4. **Confirm.** Add assignments, the v2 digest and legacy replay, category revalidation, the
   conditional merge, the new counts and the live balance. Update the confirm schemas.
5. **Read endpoint and ledger filter.** Add `listRecentStatementImports` and the GET route. Add the
   `importBatchId` and `uncategorized` ledger filters.
6. **Rate limiting.** Register `@fastify/rate-limit` for preview and confirm.
7. **Retention and dead code.** Split the retention cron. Delete the dead
   `previewStatementImport` and `confirmStatementImport` and their tests.
8. **Tests and documentation.** Write the section 7 tests. Run
   `pnpm --filter @ksiegowy/household-service test` and `pnpm --filter @ksiegowy/api test`. Update
   the documentation in section 9.

`statement-import-session.service.ts` is about 125 lines today. If preview and confirm push it past
500 lines, move commitment matching into `statement-commitment-match.service.ts`.

## 9. Documentation to update after implementation

- `README.md`: in the endpoint table (line 906), add `GET /households/:householdId/statement-imports`
  and the new ledger filters.
- `docs/household-mode.md`:
  - Fix line 39 (`confirmStatementImport()`).
  - Describe the row statuses, the commitment merge and its category rule, category sources, the
    replacement of an earlier preview, recent imports and the new retention rule (24 months for
    confirmed receipts).
  - Add the state diagram from 3.7.
- `docs/specs/household-frontend.md`: the "Statement import" section describes the 3-step flow,
  default ticks and the "Categorise now" link.

## Frontend

The frontend replaces `ImportStatementForm.tsx` (one form with 10 `useState` hooks) with a flow made
of three steps. One reducer drives the flow. The route stays `/household/ledger/import`. The steps
are local state, not routes: a preview session cannot survive a reload, and a `File` cannot be put
in a URL. All code lives in the vertical slice `apps/web/src/app/household/(app)/ledger/import/`.
Only parts that other screens can use are promoted to `components/` or `lib/`.

### F1. Artboard-to-state map

The phase and problem names refer to F2. All files are under `ledger/import/` unless a path says
otherwise.

| Artboard | What it shows | Phase and problem | Component |
|---|---|---|---|
| 38 | Step 1, empty, desktop | `choose`, no file | `StatementAccountChoice`, `StatementDropZone`, `RecentStatementImports`, `StatementFormatsPanel` |
| 39 | Step 2, review, desktop | `review` | `StatementReview`, `StatementReviewTable` |
| 40 (screen 1) | Step 1 on a phone | `choose` | Same as 38. The drop zone shows the phone copy (`sm:hidden`). |
| 40 (screen 2) | Step 2 on a phone | `review` | `StatementReview`, `StatementReviewList` |
| 40 (screen 3) | Step 3 on a phone | `done` | `StatementImportDone` |
| 41 | File too big, refused in the browser | `choose`, `clientRejection: FILE_TOO_LARGE` | `StatementDropZone` |
| 42 | Reading the file | `parsing` | `StatementDropZone` (the parsing card), with the account cards and the footer disabled |
| 43 | PDF without a text layer | `choose`, `previewFailure: PDF_NO_TEXT` | `StatementDropZone` (a banner inside the drop zone) |
| 44 (wrong type) | Refused in the browser | `choose`, `clientRejection: UNSUPPORTED_TYPE` | `StatementDropZone` |
| 44 (layout) | Unsupported layout | `previewFailure: PDF_UNSUPPORTED_LAYOUT` | `StatementDropZone` |
| 44 (balances) | Balances do not add up | `previewFailure: PDF_BALANCE_MISMATCH` | `StatementDropZone`. It uses the generic copy, see F9. |
| 44 (password) | Encrypted PDF | `previewFailure: PDF_ENCRYPTED` | `StatementDropZone` |
| 44 (busy) | Service busy | `previewFailure: PDF_BUSY` (warning tone, "Try again") | `StatementDropZone` |
| 45 | Match the CSV columns | `choose` with `columns` set (the mapping fallback) | `StatementColumnMapping` |
| 46 | CSV review: category picker, locked row, no balance check | `review`, `reconciliation === null`, an `INVALID` row, the picker open | `StatementReview`, `StatementCategoryPicker` |
| 47 | Everything is already in the ledger | `review`, where the derived `willBeAdded` is 0 | `StatementReview` (`EmptyState` in the "New" tab, Import disabled) |
| 48 | Saving | `committing` | `StatementReview`, all controls disabled, live status in the footer |
| 49 | New duplicates found | `review`, `commitFailure: NEW_DUPLICATES` (blocking) | `StatementReview` (the banner takes focus) |
| 50 (expired) | Preview expired | `review`, `commitFailure: IMPORT_EXPIRED` (blocking) | `StatementReview` |
| 50 (conflict) | Conflict | `review`, `commitFailure: IMPORT_CONFLICT` (blocking). The copy is corrected, see F9. | `StatementReview` |
| 51 | Done, some payments still need a category | `done`, `uncategorizedCount > 0` | `StatementImportDone` with the "Categorise now" link |
| 52 | Done, nothing to categorise | `done`, `uncategorizedCount === 0` | `StatementImportDone` |
| 53-55 | Light theme of steps 1-3 | Any phase. Theme only, no state. | Aurora light tokens through `data-theme` |
| 56 | Phone: refused, reading, cannot read | The same as 41, 42 and 43 at 390 px | The same components |
| 57 | Phone: untick a row, category sheet | `review` on a phone | `StatementReviewList`, `StatementCategoryPicker` (a `NativeDialog` with `sheet="mobile"`) |
| 58 | Phone: save refused | The same as 49 and 50 at 390 px | The same components |

Artboards 39 and 57 show a commitment row (`MATCHES_COMMITMENT`). The row shows `review.commitment(name)`.
When `matchedCategoryId` is set, it also shows a read-only category chip with the category name, looked
up by id in the categories list that the page loads. There is no picker. When `matchedCategoryId` is
`null`, the row shows the same "PICK ONE" trigger as `NEEDS_CATEGORY`. A chip whose id is not in the
list is left out.

Problem codes that no artboard draws reuse the banner slot of the artboard closest to them:

- `RATE_LIMITED` and `STATEMENT_SESSION_LIMIT` use the slot of 44 (busy).
- `COMMITMENT_MATCH_STALE` uses the slot of 49.
- `CATEGORY_NOT_FOUND` uses the banner slot of 49 with the warning tone. It does not block the
  import.

### F2. Phase model (`statement-import-state.ts`)

The model is one pure reducer with no side effects. `fetch`, the abort controller and focus moves
live in `StatementImportFlow.tsx`. The reducer stores only facts: the inputs, the server responses
and the user's picks. Counters are always derived.

```ts
type StatementImportPhase = 'choose' | 'parsing' | 'review' | 'committing' | 'done';

type ChooseProblem =
  | { kind: 'clientRejection'; reason: 'FILE_TOO_LARGE' | 'UNSUPPORTED_TYPE' | 'MULTIPLE_FILES'; fileName: string; fileSize: number }
  | { kind: 'previewFailure'; code: StatementPreviewErrorCode | 'UNKNOWN' };

type ReviewProblem = { kind: 'commitFailure'; code: StatementConfirmErrorCode | 'UNKNOWN' };

interface StatementColumns {
  separator: ',' | ';';
  headers: string[];
  mapping: Partial<Record<StatementColumnField, number>>; // pre-filled from suggestedMapping
  suggestedFields: StatementColumnField[];                // marked "Matched by column name"
}

type StatementImportState =
  | { phase: 'choose'; accountId: string; file: File | null; columns: StatementColumns | null; problem: ChooseProblem | null }
  | { phase: 'parsing'; accountId: string; file: File; columns: StatementColumns | null }
  | { phase: 'review' | 'committing'; accountId: string; file: File; columns: StatementColumns | null;
      preview: StatementPreview; selection: ReadonlySet<number>; categoryPicks: ReadonlyMap<number, string | null>;
      problem: ReviewProblem | null }
  | { phase: 'done'; accountId: string; fileName: string; preview: StatementPreview;
      selection: ReadonlySet<number>; receipt: StatementImportReceipt };
```

**Actions.** Each action is a discriminated union member. Each one is accepted only in the phases
listed. Any other phase returns the same state, so a late response cannot move the flow back.

| Action | Accepted in | Result |
|---|---|---|
| `accountChosen(accountId)` | `choose` | Keeps the file and the columns. Clears `problem`. |
| `fileChosen(files: File[])` | `choose` | Runs `statementFileProblem()`. On a problem it sets `clientRejection` and `file: null`. Otherwise it sets `file` and clears `columns` and `problem`. |
| `separatorChosen(separator)` | `choose` | Sets `columns.separator` and clears `headers` and `mapping`. The component then reads the headers again. |
| `columnChosen(field, index \| null)` | `choose` | Updates `columns.mapping`. |
| `previewRequested` | `choose` with a file | Moves to `parsing`. |
| `columnsRequired(separator, headers, suggestedMapping)` | `parsing` | Moves to `choose` with `columns` (artboard 45). |
| `previewReceived(preview, columns?)` | `parsing` | Moves to `review`. `columns` holds the automatic CSV mapping. `selection` comes from `defaultSelection(rows)`. `categoryPicks` starts as an empty Map. |
| `previewFailed(code)` | `parsing` | Moves to `choose` with `previewFailure`. The file is kept, so "Try again" works. |
| `previewCancelled` | `parsing` | Moves to `choose` with the file kept and no problem. |
| `rowToggled(index)` | `review` | Toggles the row. `INVALID` rows are ignored. |
| `categoryPicked(index, categoryId \| null)` | `review` | `null` means "Leave for later". Clears a `CATEGORY_NOT_FOUND` problem. |
| `commitRequested` | `review`, when the derived `willBeAdded > 0` and there is no blocking problem | Moves to `committing`. |
| `commitSucceeded(receipt)` | `committing` | Moves to `done`. |
| `commitFailed(code)` | `committing` | Moves to `review` with `commitFailure`. On `CATEGORY_NOT_FOUND` it also empties `categoryPicks`. |
| `backRequested` | `review` | Moves to `choose`. Keeps the account, the file and the columns. Drops the preview, the ticks and the picks. |
| `replaceRequested` | `review`, or `choose` with a problem | Moves to `choose` with the account kept, `file: null` and `columns: null`. The component opens the file picker. |

**Derived values.** `statementReviewTotals(preview, selection, categoryPicks)` is pure and is
recomputed on every render with `useMemo`. It returns:

- `rowsRead`, `cannotImport`, `willBeAdded`, `alreadyInLedger` and `needCategory`;
- `moneyIn` and `moneyOut`, the sums in minor units over the selected rows;
- `periodStart` and `periodEnd`, the earliest and latest date of the valid rows;
- the count for each tab.

`needCategory` counts the selected rows that would be saved without a category:

- `NEEDS_CATEGORY` rows that have no non-null pick;
- `RULE` and `NEW` rows that the user explicitly set to `null`.
- `MATCHES_COMMITMENT` rows with a `null` `matchedCategoryId` and no non-null pick.

None of these values is stored.

**Default selection** (`defaultSelection`), from `status` (section 4.1):

| Status | Ticked | Can be selected | Category control |
|---|---|---|---|
| `MATCHES_COMMITMENT` | yes | yes | Shows `matchedCommitmentName`. A read-only chip shows `matchedCategoryId` when it is set. The "PICK ONE" trigger shows only when it is `null`. |
| `RULE`, `NEW` | yes | yes | The suggested category name. A picker lets the user change it. |
| `NEEDS_CATEGORY` | yes | yes | A "PICK ONE" trigger |
| `ALREADY_IN_LEDGER` | no | yes (section 4.6 allows it) | None |
| `INVALID` | no | no. It has no checkbox and states the reason instead. | None |

**Confirm body.** `statementConfirmRequest(state)` is pure and sits in the same file:

- `selection` is the ticked indices, sorted.
- `assignments` holds one entry for each selected row that has a pick different from
  `suggestedCategoryId`. A merge row qualifies only when its `matchedCategoryId` is `null`.
- A pick equal to the suggestion is left out, because the server treats both cases the same (section
  4.5). The payload stays small.
- `assignments` itself is left out when it is empty.
- The client never sends an assignment for a `MATCHES_COMMITMENT` row whose `matchedCategoryId` is set.

**Category picks** are a `Map<number, string | null>`, keyed by row index. A missing key means
"use the suggestion".

**Navigation.**

- On step 2, "Back" (and "← File" on the phone) runs `backRequested`. "Replace file" runs
  `replaceRequested`. Neither one loses the chosen account. On step 2, "Replace file" shows the empty
  drop zone and does not open the file picker, because the input lives in the drop zone.
- On step 1, "Cancel" and "Back to ledger" are links to `/household/ledger`.
- After `done`, the flow cannot go back.

```mermaid
stateDiagram-v2
    [*] --> choose
    choose --> choose: accountChosen / fileChosen (clientRejection or file set) / columnChosen
    choose --> parsing: previewRequested
    parsing --> choose: previewCancelled (AbortController)
    parsing --> choose: previewFailed(code) [previewFailure]
    parsing --> choose: columnsRequired [CSV mapping fallback, artboard 45]
    parsing --> review: previewReceived [defaultSelection]
    review --> review: rowToggled / categoryPicked
    review --> choose: backRequested / replaceRequested [account kept]
    review --> committing: commitRequested [willBeAdded > 0]
    committing --> review: commitFailed(code) [commitFailure]
    committing --> done: commitSucceeded
    done --> [*]
```

**Effects in `StatementImportFlow.tsx`.** `readStatement()` is the only preview call site:

1. It sends the preview with no mapping. For a CSV it sends the separator found by
   `detectStatementSeparator()`.
2. If the response holds `headers` and `suggestedMapping` covers `date`, `amount` and `payee`, it
   sends a second preview with that mapping right away. The user sees one "Reading" state.
3. Otherwise it dispatches `columnsRequired`.

`detectStatementSeparator()` compares the counts of `;` and `,` in the first line, read with
`file.slice(0, 4096).text()`. It is only a default. The server validates the separator.

**Errors.**

- A `fetch` that rejects with `AbortError` dispatches nothing.
- Any other rejection maps to `'UNKNOWN'`.
- The error `code` comes from `ApiClientError.code`.

**Server and client split.** `page.tsx` stays a Server Component. It:

- calls `requireAuthSession`;
- runs `Promise.all` over `getHouseholdAccounts`, `getHouseholdCategories` and
  `getHouseholdStatementImports(householdId, 5)`;
- adds `.catch(() => null)` on the recent imports call, so a failure there shows the empty list and
  never breaks the page.

`RecentStatementImports` and `StatementFormatsPanel` render on the server. They are passed into the
client flow as the `aside` `ReactNode` prop. Only `StatementImportFlow` and its children are
`'use client'`.

### F3. Components

The vertical slice is `apps/web/src/app/household/(app)/ledger/import/`. Every file stays under 300
lines, which is well under the 500-line limit in `CLAUDE.md`. There are no `helpers` or `utils`
files.

| File | Kind | Responsibility |
|---|---|---|
| `page.tsx` | Server | Fetches the data (F2) and renders `PageHeader` with "Back to ledger". With no accounts, it shows `EmptyState` with `noAccounts` and `accountsLink`. |
| `statement-import-state.ts` | Pure TS | Types, the reducer, `defaultSelection`, `statementReviewTotals`, `statementConfirmRequest`, `statementFileProblem`, `detectStatementSeparator` and `statementImportProblem` (code to tone, copy key and actions). About 250 lines. |
| `StatementImportFlow.tsx` | Client | `useReducer`, `readStatement()`, `commitStatement()`, the `AbortController` ref, focus moves, the step indicator, and the step 1 layout: main column, aside, then the footer (a flex column on phone, a grid from `lg`). The aside renders on step 1 only. |
| `StatementImportFooter.tsx` | Client | The action bar of every step, `sticky bottom-0` in the household scroller. One hint line and one row of actions on phone, with the primary action filling the row. |
| `StatementFileCard.tsx` | Client | The chosen file: a file tile, the name, a meta line (size, type, account or period) and an optional action. Used by the drop zone and the review. |
| `StatementAccountChoice.tsx` | Client | The account cards as a native radio group (`fieldset` and `legend`). Each card shows the name, the type label, the masked number and `formatMoney(balance)`. |
| `StatementDropZone.tsx` | Client | Every step 1 file state inside one zone: empty, file chosen, refused in the browser (one "Choose another file"), reading (indeterminate progress bar), CSV columns (a `columnMapping` slot) and a failed preview (the problem banner above the file card). It moves focus to the first problem action (38, 41-45, 56). |
| `StatementColumnMapping.tsx` | Client | The separator and the column selects, with "Detected in the file" and "Matched by column name" hints and a warning border on a missing required column (45) |
| `StatementReview.tsx` | Client | The problem banner (on top), the file card with "Replace file", 4 `MetricCard`s, the reconciliation `Banner`, the all-in-ledger banner, the `SegmentedControl` status filter, the rows and the footer (39, 46-50, 54) |
| `StatementReviewTable.tsx` | Client | The desktop table (`hidden sm:block`), with a checkbox, the category control and a status chip on each row. A `MATCHES_COMMITMENT` row shows the read-only category chip, or the picker trigger when `matchedCategoryId` is `null`. |
| `StatementReviewList.tsx` | Client | The phone list grouped by need (`sm:hidden`): need a category, new, already in ledger, cannot be imported. Each checkbox has a 48 × 56 px tap area. Commitment rows follow the same category rule as the table. |
| `StatementCategoryPicker.tsx` | Client | A `NativeDialog` with `sheet="mobile"`, a search field and a category list, plus "Leave for later" (46, 57) |
| `StatementImportDone.tsx` | Client | Step 3 (51, 52, 40): the counts, the balance and the "Categorise now" link. The headline is `createdCount + linkedCount`. The linked line shows when `linkedCount > 0`. |
| `statement-import-problems.ts` | Pure TS | `statementImportProblem()` and its rules, re-exported by `statement-import-state.ts` |
| `StatementProblemBanner.tsx` | Client | One banner for client rejections, preview failures and commit failures |
| `StatementRowCategory.tsx` | Client | The category control shared by the table and the phone list |
| `RecentStatementImports.tsx` | Server | The recent imports list, or its empty line |
| `StatementFormatsPanel.tsx` | Server | The static "What we can read" panel |
| `statement-import-state.test.ts` | Test | See the frontend tests section |

The file to delete is `ImportStatementForm.tsx`.

**Promoted to shared code.** These are changes to existing files, with no new shared files.

- `components/molecules/ClearanceStepper.tsx`:
  - Add `'current'` to `ClearanceStep['state']`. It uses the primary rail and sets
    `aria-current="step"`.
  - Make `meta` optional.
  - Render the steps as an `<ol>`.
  - A done step adds a visually hidden ", done" (`steps.doneSuffix`). The design reads "Account and
    file, done".
  - On the phone, the import shows the text `Krok N z 3 · {label}` (`sm:hidden`) instead of the rail.
- `components/molecules/StatusChip.tsx`: add `StatementRowStatusChip({ status })`. It maps each status
  to a label from `statementImport.rowStatus` and a `Badge` tone, with `variant="tag"`:

  | Status | Tone |
  |---|---|
  | `NEW`, `NEEDS_CATEGORY` | `primary` |
  | `RULE` | `success` |
  | `MATCHES_COMMITMENT` | `primary` |
  | `ALREADY_IN_LEDGER` | `draft` |
  | `INVALID` | `danger` |

  The label is always text, so the status never relies on colour alone.
- `lib/format.ts`:
  - `formatAccountNumberMask(mask: string | null): string | null` matches `/(\d{4})\D*$/` and
    returns `•••• 1234`, or `null`. It never returns the full value.
  - `formatFileSize(bytes)` returns text such as `412 KB` or `7,8 MB`.
  - `formatCount(count, forms)` picks the Polish plural form through
    `Intl.PluralRules('pl-PL')`.
  - Unit tests go in `format.test.ts`.
- `lib/api-client.ts`:
  - `clientFetch` must not set `Content-Type: application/json` when `body instanceof FormData`.
    This is a fix: today the old form calls `fetch` directly for that reason.
  - Add `previewHouseholdStatement(householdId, formData, signal)` and
    `confirmHouseholdStatement(householdId, body)`.
- `lib/api.ts`: add `getHouseholdStatementImports(householdId, limit)`.
- `lib/api-types.ts`: add `StatementPreviewRow`, `StatementPreview`, `StatementPreviewHeaders`,
  `StatementImportReceipt` and `RecentStatementImport`, mirroring section 3 exactly.
  - In `StatementImportReceipt`, `linkedCount`, `skippedCount`, `uncategorizedCount`, `periodStart`
    and `periodEnd` are optional, because a legacy replay omits them (section 3.2).
  - `StatementPreviewRow` declares `matchedCategoryId: string | null` and does not declare `issue`. The
    client reads `status` only, so the backend can remove `issue`.

**Promoted in the 2026-12 design pass:**

- `components/molecules/SegmentedControl.tsx` (new): a `role="group"` row of `aria-pressed` buttons with the
  ledger's active style. Used by the review filter and `LedgerFilterBar`.
- `components/molecules/Banner.tsx`: an opt-in decorative `icon` in the tone's ink colour.
- `components/atoms/NativeDialog.tsx`: an opt-in `closeLabel` that adds a 44 px × button beside the title.
- `components/icons/AppIcon.tsx`: `file`, `fileError`, `alert`, `warning`, `check` and `close`.
- `lib/format.ts`: `formatMoney(value, { signed: true })` puts `+` on income, the mask uses a
  non-breaking space, and `formatCount` is generic so it can pick whole sentences.
- `app/globals.css`: the `--animate-indeterminate` motion token (transform only).

**Reused unchanged:** `Button`, `Surface`, `Badge`, `MetricCard`, `ErrorState` (for an
`UNKNOWN` failure), `EmptyState` (47, no accounts), `PageHeader`, `NativeDialog`, `formatMoney`,
`formatDate` and `t.household.accountPicker.typeLabels`.

### F4. Drop zone and file handling

- **The input.** A hidden `<input type="file" accept=".pdf,.csv">` holds one file (no `multiple`).
  The visible "Choose file" `Button` calls `inputRef.current.click()`.
  - "Use CSV" sets `accept=".csv"` before the click. The `change` handler restores `.pdf,.csv`.
  - "Replace file" uses the default `accept`.
- **Drag and drop** uses the native events: `onDragOver` and `onDrop` with `preventDefault`, then
  `event.dataTransfer.files`. No library is used.
  - Dropping more than one file gives `clientRejection: MULTIPLE_FILES`.
  - The drag-over highlight is a class on the zone. The design does not draw it, so it is a token
    border only.
- **Keyboard.** The zone itself is not focusable, so it adds no extra tab stop. The keyboard path is
  the "Choose file" button. After a valid file is chosen, focus moves to "Show preview".
- **The pre-check** (`statementFileProblem`) only improves the UX. The server stays authoritative
  (section 6).
  - The type check is the lower-case extension, `.pdf` or `.csv`. MIME types are not reliable for CSV.
  - The size limit is `5 * 1024 * 1024` bytes, which matches the server's 5 MiB.
  - A rejected file is never sent.
- **Cancel.** "Cancel reading" calls `abortController.abort()` and dispatches `previewCancelled`. The
  controller is also aborted when the component unmounts. An abort does not stop the server. A
  session the server already created stays open until the next preview of the same account replaces it (4.8).
- **Display.**
  - The file card shows `{name}`, then `formatFileSize`, the type, and the account name.
  - The design's page count ("From 4 pages") and line count ("149 lines") are left out, because the
    contract does not return them.
  - The first-rows table on artboard 45 is left out too. Only the headers come back, and parsing the
    CSV on the client is out of scope.
  - The separator choices are a comma and a semicolon only. The server rejects a tab.

### F5. Accessibility

- **Labels.**
  - Every control has a visible label or an `aria-label`.
  - The account cards use a native `fieldset`, `legend` and radios.
  - Row checkboxes reuse `selectRow(n)`, extended with the payee name.
  - The picker trigger is labelled "Pick a category for {payee}".
- **Problems.**
  - A client rejection and a preview failure render in a `Banner` with `role="alert"`, and the banner
    is tied to its first action with `aria-describedby`.
  - After a client rejection, focus moves to "Choose another file" (41).
  - After a commit failure, focus moves to the banner (49). The banner has `tabIndex={-1}`.
- **Live regions.**
  - During parsing, a `role="status"` line reads `parsing.status`.
  - During committing, the footer line is `role="status"` (48).
  - On `done`, focus moves to the step 3 heading.
  - When the flow moves to `review`, focus moves to the step 2 heading (`tabIndex={-1}`).
- **Focus order.** Step indicator, then the account, the drop zone actions and the footer actions (Cancel,
  then the primary action). In the DOM the aside comes before the footer, so the footer can pin to the
  bottom on phone. The aside has no focusable elements, so it adds no tab stop and does not change the order.
- **Focus targets.**
  - After any step 1 preview failure, focus moves to the banner's first action ("Use CSV", "Try again",
    "Replace file").
  - Reading: focus moves to "Przerwij odczyt", the only action left.
  - CSV columns: the first missing column select takes focus and scrolls into view.
  - `INVALID_COLUMN_MAPPING` (no banner actions): the first required column select, otherwise "Replace file".
  - Saving: the step 2 heading (`preventScroll`), because `fieldset disabled` disables every button. The
    footer `role="status"` line announces the save. A failed save returns to `review`, and the banner
    takes focus.
  - The category picker moves focus to its search field. `NativeDialog` returns focus to the trigger
    on Escape or on close.
- **Targets.**
  - Every interactive target is at least 44 px. `Button` sizes are already `h-11`.
  - Phone checkbox tap areas are 48 × 56 px.
  - The 44 px desktop table row comes from the tokens.
- **Disabled states.**
  - During `parsing`, the account radios, the footer primary action and "Replace file" are disabled.
  - During `committing`, every control is disabled through `fieldset disabled`.
  - "Import 0 payments" is disabled and reads `importNothing` (47).
- **Motion.** The spinner and the progress bar use `motion-safe:`, so they stop under reduced motion.

### F6. Layout and theme

- **The phone uses CSS breakpoints only.** There is no `matchMedia` and no separate route.
  - The review renders `StatementReviewList` (`sm:hidden`) and `StatementReviewTable`
    (`hidden sm:block`) from the same derived data.
  - Rendering both doubles the DOM, at most 2 × 1000 rows. This is accepted. Upgrade path: virtualise
    the rows if the review profiles slow.
  - Every step has a `StatementImportFooter`, `sticky bottom-0` inside `#household-content`. The
    scroller has no bottom padding, so the bar sits flush with its bottom edge.
  - The footer also pins on a short step. The page root is `flex min-h-full flex-col` (the direct child
    of the scroller, so `min-h-full` resolves), and the levels below it are `flex-1` flex columns. The
    footer is `mt-auto` and carries `data-sticky-footer`; the shell's `::after` end spacer hides with
    `has-[[data-sticky-footer]]`, so the bar is flush at the top and at the end of the scroll.
  - The review `fieldset` is `display: contents` inside a flex `div`: Chromium does not flex a
    fieldset's content. It still disables every control while saving.
  - On phone the review footer stays within 128 px at 390 × 844: one hint line (`line-clamp-2`), the
    "cannot import" and "unticked" lines hidden, and one row of actions.
  - The aside (formats and recent imports) shows on step 1 only. Below `lg` it sits above the footer.
  - Amounts are signed (`+` on income) and coloured with `text-success-ink` or `text-error-ink`.
  - There is no horizontal scroll at 320 px.
- **Theme.** Only Aurora token utilities are used (`bg-surface-panel`, `text-foreground-secondary`,
  `border-outline`, the `Badge` and `Banner` tones). Light and dark both come from `data-theme`, with
  no component branches.
  - Every amount uses `tabular-nums`.
  - Colours and spacing are decided by the UX architect, not by this specification.
- **Account number.**
  - The account cards and the step 3 copy render the number only through `formatAccountNumberMask`.
  - With no digits, they render nothing.
  - The raw `accountNumberMask` is never put in the DOM, in attributes or in `title`.

### F7. "Categorise now" and the ledger filters

- **The link.** `StatementImportDone` shows "Categorise now" only when `uncategorizedCount > 0`. It is
  a `Button` with this `href`:
  `/household/ledger?accountId={accountId}&importBatchId={importBatchId}&uncategorized=true`.
- **`ledger/page.tsx`:**
  - Forwards `importBatchId` only when it has the UUID shape (the server validates it again).
  - Forwards `uncategorized` only when it equals `'true'`.
  - Counts both parameters in `hasFilters`, so "Clear filters" resets them.
  - Shows an info `Banner` (`ledger.importFilterActive`) while `importBatchId` is set.
- **`LedgerFilterBar`.** When the user picks a `categoryId`, the bar drops `uncategorized`. The API
  rejects the two together (section 3.4).
- **"Back to ledger"** on step 3 goes to `/household/ledger?accountId={accountId}`, as today.

### F8. Security alignment

- **Text only.**
  - The payee, the bank description, the file name, the CSV headers and the category names render as
    React text.
  - There is no `dangerouslySetInnerHTML`.
  - No server `message` is ever shown. The copy comes only from the code map (F9). `'UNKNOWN'` shows
    `genericError`.
- **No storage.**
  - Rows, the file, the picks and `importId` live in reducer memory only. There is no
    `localStorage`, `sessionStorage`, IndexedDB or URL state.
  - A reload starts over. The server session expires on its own.
- **No logging.**
  - There is no `console.*` for the file name, rows or amounts.
  - There are no analytics events that carry the file name.
  - The file name is shown only to the user who chose it.
- **The trust boundary is unchanged.** `credentials: 'include'` and the existing cookie and Origin
  checks still apply.
  - `importBatchId` is the only id the client puts in a URL. It is scoped by `visibleAccountIds` on
    the server (section 3.4).
  - `matchedTransactionId` is never received.
- **The pre-check is not a control.** The size, type and tick checks are repeated on the server
  (section 6, "Server authority").

### F9. Polish copy (`apps/web/src/lib/translations.ts`, `t.household.ledger.statementImport`)

The team writes the Polish copy from the English design source. It is reviewed in the pull request.
The text below is the proposed Polish. The key names keep the existing camelCase style.

**Reuse unchanged:** `noAccounts`, `accountsLink`, `separator`, `comma`, `semicolon`, `date`,
`amount`, `payee`, `description`, `currency`, `currencyAuto`, `skip`, `columnPlaceholder`,
`preview` ("Pokaż podgląd") and `genericError`. Also reuse `t.household.transactionForm.cancel`
("Anuluj") and `t.household.accountPicker.typeLabels`.

**Count sentences.** Sentences with a count are `{ one, few, many }` objects of functions, picked with
`formatCount(count, forms)(count, …)`, so the noun and the verb agree: `footer.willBeAdded`,
`footer.unticked`, `review.noNewBody`, `review.everythingInLedgerBody`, `done.linked` and
`done.needCategoryTitle`. `footer.cannotImport` and `review.cannotImportMeta` always use the genitive
"pozycji". Added keys: `columnMapping.separatorDetected`, `parsing.button`, `parsing.progress`,
`review.fileMeta`, `footer.tryAgain` and `footer.replaceFile`. The bank line names BNP Paribas only,
because it is the only dedicated PDF parser.

**Change:**

- `selectRow` becomes `(index, payee) => \`Zaznacz pozycję ${index}: ${payee}\``.
- `errors` changes from `Record<code, string>` to `Record<code, { title: string; body: string }>`,
  typed `satisfies Record<StatementImportErrorCode, …>`.

**Remove:** `account`, `file`, `fileHint`, `readColumns`, `invalidRow`, `duplicate`, `confirm`,
`processing`, `success` and `openLedger`.

**New keys:**

| Key | Polish |
|---|---|
| `backToLedger` | Wróć do rejestru |
| `steps.chooseFile` / `steps.review` / `steps.done` | Rachunek i plik / Przegląd / Gotowe |
| `steps.doneSuffix` | , ukończono |
| `steps.phoneProgress(step, label)` | Krok {step} z 3 · {label} |
| `accountQuestion` / `accountQuestionShort` | Którego rachunku dotyczy ten wyciąg? / Który rachunek? |
| `dropZone.title` / `dropZone.hint` / `dropZone.choose` | Upuść tutaj wyciąg / PDF lub CSV, do 5 MB / Wybierz plik |
| `dropZone.phoneTitle` / `dropZone.phoneHint` / `dropZone.phoneChoose` | Dodaj wyciąg / PDF lub CSV, do 5 MB. PDF musi mieć zaznaczalny tekst – skanów nie da się odczytać. / Wybierz z Plików |
| `fileCard(size, type, account)` | {size} · {type} · {account} |
| `nothingSavedUntilConfirm` | Nic nie zostanie zapisane, dopóki nie potwierdzisz w następnym kroku. |
| `nothingSaved` | Nic nie zostało zapisane. |
| `footer.chooseFile` | Wybierz plik, aby kontynuować. |
| `footer.chooseValidFile` | Wybierz plik PDF lub CSV do 5 MB, aby kontynuować. |
| `footer.fixFile` | Użyj CSV albo zamień plik, aby kontynuować. |
| `footer.chooseColumn(column)` | Wybierz kolumnę „{column}”, aby kontynuować. |
| `footer.locked` | Rachunek i plik są zablokowane podczas odczytu. |
| `footer.willBeAdded(count, account)` | {count} {płatność/płatności} zostanie dodanych do: {account}. |
| `footer.cannotImport(count)` | {count} {pozycja/pozycje/pozycji} nie można zaimportować. |
| `footer.unticked(count)` | {count} {płatność/płatności} odznaczono – nie zostaną zaimportowane. |
| `footer.nothingToImport` | Nie ma czego importować. Zamień plik albo wróć do rejestru. |
| `footer.saving(count, account)` | Zapisujemy {count} {płatność/płatności} na rachunku {account}. Nie zamykaj tej strony. |
| `chooseAnotherFile` / `replaceFile` / `useCsv` / `tryAgain` | Wybierz inny plik / Zamień plik / Użyj CSV / Spróbuj ponownie |
| `readAgain` / `backToStepOne` | Odczytaj plik ponownie / Wróć do kroku 1 |
| `parsing.title` | Odczytujemy wyciąg… |
| `parsing.body` | Szukamy pozycji, porównujemy je z rejestrem i sprawdzamy saldo. Nic jeszcze nie zapisano. |
| `parsing.cancel` / `parsing.status` | Przerwij odczyt / Odczytywanie wyciągu… |
| `clientRejection.title` | Nie można użyć tego pliku |
| `clientRejection.FILE_TOO_LARGE(name, size)` | Plik {name} ma {size}. Limit to 5 MB. |
| `clientRejection.UNSUPPORTED_TYPE(name)` | Plik {name} nie jest plikiem PDF ani CSV. |
| `clientRejection.MULTIPLE_FILES` | Upuść jeden plik naraz. |
| `clientRejection.hints.FILE_TOO_LARGE` | Wyeksportuj z banku krótszy okres albo użyj eksportu CSV – jest dużo mniejszy. |
| `clientRejection.hints.UNSUPPORTED_TYPE` | Wyeksportuj wyciąg z banku jako CSV lub PDF. |
| `clientRejection.hints.MULTIPLE_FILES` | Wybierz jeden plik PDF lub CSV. |
| `footer.fixColumns` | Wybierz oddzielne kolumny, aby kontynuować. |
| `formats.title` / `formats.csv` | Co potrafimy odczytać / CSV – eksport z dowolnego banku. |
| `formats.pdf` | PDF – musi mieć zaznaczalny tekst. Skanu ani zdjęcia papierowego wyciągu nie da się odczytać. |
| `formats.banks` | Rozpoznajemy wyciągi PDF BNP Paribas oraz tabele z typowymi nazwami kolumn. W innych przypadkach użyj CSV. |
| `recentImports.title` / `recentImports.empty` | Ostatnie importy / Nie zaimportowano jeszcze żadnego wyciągu. |
| `recentImports.period(month, account)` | {month} · {account} |
| `recentImports.summary(added, skipped, date)` | dodano {added} · pominięto {skipped} · {date} |
| `columnMapping.title` | Nie wszystkie kolumny udało się dopasować automatycznie |
| `columnMapping.body(column)` | Wskaż kolumnę „{column}”. Rozpoznane kolumny są już uzupełnione – sprawdź je przed przejściem dalej. Nic jeszcze nie zapisano. |
| `columnMapping.heading` / `columnMapping.usedOnce` | Dopasuj kolumny / Dotyczy tylko tego pliku. |
| `columnMapping.matchedByName` / `columnMapping.required` | Dopasowano po nazwie kolumny / Wymagane – wybierz kolumnę |
| `review.fileSummary(size, account, period)` | {size} · {account} · {period} |
| `review.matchedByName` | kolumny dopasowane po nazwie |
| `review.rowsRead` / `review.willBeAdded` / `review.alreadyInLedger` / `review.needCategory` | Odczytane pozycje / Zostanie dodanych / Już w rejestrze / Wymaga kategorii |
| `review.cannotImportMeta(count)` | {count} nie można zaimportować |
| `review.moneyInOut(moneyIn, moneyOut)` | Wpływy {moneyIn} · wydatki {moneyOut} |
| `review.alreadyInLedgerMeta` / `review.needCategoryMeta` / `review.nothingNewMeta` / `review.nothingToPickMeta` | Pozostawione odznaczone, bez duplikatów / Wybierz teraz albo później / Brak nowych pozycji w pliku / Nie ma czego wybierać |
| `review.balancesAgree(opening, movements, closing)` | Salda się zgadzają: otwarcie {opening} + obroty {movements} = zamknięcie {closing}, tak jak na wyciągu. |
| `review.balanceNotAvailable` | Ten plik nie zawiera salda otwarcia ani zamknięcia, więc nie sprawdzimy salda. Przed importem porównaj sumę z bankiem. (an info `Banner`) |
| `review.everythingInLedgerTitle` / `review.everythingInLedgerBody(count, account)` | Wszystko z tego pliku jest już w rejestrze / Wszystkie {count} płatności pasują do zapisanych na rachunku {account}. Nie ma czego dodać. |
| `review.tabs.all` / `.new` / `.alreadyInLedger` / `.needCategory` | Wszystkie / Nowe / Już w rejestrze / Wymaga kategorii |
| `review.categoriesSource` | Kategorie pochodzą z Twoich reguł i wcześniejszych poprawek. |
| `review.columns.date` / `.payee` / `.category` / `.amount` / `.status` / `.select` | Data / Kontrahent / Kategoria / Kwota / Status / Zaznacz |
| `review.shownCount(shown, total)` | Widoczne: {shown} z {total} |
| `review.noNewTitle` / `review.noNewBody(count, account)` / `review.showAll(count)` | Brak nowych płatności / Wszystkie {count} pozycje z pliku są już na rachunku {account}. / Pokaż wszystkie ({count}) |
| `review.pickOne` / `review.pickCategoryFor(payee)` | Wybierz / Wybierz kategorię dla: {payee} |
| `review.commitment(name)` | Zobowiązanie: {name} |
| `review.untickedHint` | Odznaczona – nie zostanie zaimportowana |
| `review.groups.needCategory` / `.new` / `.alreadyInLedger` / `.cannotImport` | Wymaga kategorii / Nowe / Już w rejestrze / Nie można zaimportować |
| `review.invalidReason` | Nie udało się odczytać daty lub kwoty tej pozycji. |
| `rowStatus.NEW` / `.NEEDS_CATEGORY` / `.RULE` / `.MATCHES_COMMITMENT` / `.ALREADY_IN_LEDGER` / `.INVALID` | Nowa / Nowa / Reguła / Zobowiązanie / W rejestrze / Nie do importu |
| `categoryPicker.title` / `.search` / `.leaveForLater` / `.close` / `.empty` | Wybierz kategorię / Szukaj kategorii / Zostaw na później / Zamknij / Brak pasujących kategorii |
| `categoryPicker.rowSummary(payee, date, amount)` | {payee} · {date} · {amount} (the picker description) |
| `importPayments(count)` | Importuj {count} {płatność/płatności} |
| `importing(count)` | Importujemy {count} {płatność/płatności}… |
| `importNothing` | Nic do zaimportowania |
| `back` | Wstecz |
| `done.title(count)` | Dodano {count} {płatność/płatności} |
| `done.balance(account, balance)` | Saldo rachunku {account} wynosi teraz {balance}. |
| `done.linked(count)` | W tym {count} połączono z zaplanowanymi zobowiązaniami. |
| `done.skipped(count)` | Pominięto {count} {pozycję/pozycje/pozycji} (odznaczone lub już w rejestrze). |
| `done.added` / `done.skippedLabel` / `done.closingBalance` | Dodane / Pominięte / Saldo końcowe |
| `done.skippedMeta` | Odznaczone lub już w rejestrze |
| `done.matchesStatement` | Zgadza się z wyciągiem |
| `done.needCategoryTitle(count)` | {count} {płatność/płatności} nadal wymaga kategorii |
| `done.needCategoryBody` | Przypisz kategorie teraz, a koperty budżetowe od razu się zaktualizują. |
| `done.categoriseNow` | Przypisz kategorie |
| `done.allCategorised` | Każda płatność ma kategorię, więc budżet jest już aktualny. |
| `done.importedFrom(fileName, account)` | Zaimportowano z pliku {fileName} na rachunek {account}. |
| `t.household.ledger.importFilterActive` | Pokazujesz płatności z importu, które nie mają kategorii. |

The `done.title` count is `createdCount + linkedCount`, the same headline as in F3. The `done.linked`
line is shown when `linkedCount > 0`.

The `errors` map holds the title and body for each code, plus the tone and actions from
`statementImportProblem()`. Every code in section 3.5 has an entry, and so does `UNKNOWN`
(`genericError`). Each preview failure adds `nothingSaved`. Each commit failure says that nothing
was saved.

| Code | Tone | Actions | Title | Body |
|---|---|---|---|---|
| `INVALID_STATEMENT_REQUEST` | error | Replace file | Nie udało się wysłać pliku | Wybierz rachunek i plik, a potem spróbuj ponownie. |
| `UNSUPPORTED_STATEMENT_TYPE` | error | Choose another file | Nie można użyć tego pliku | Wybierz plik PDF lub CSV. |
| `INVALID_CSV` | error | Replace file | Nie udało się odczytać pliku CSV | Sprawdź separator i kodowanie UTF-8. |
| `INVALID_COLUMN_MAPPING` | error | none (fix the selects) | Kolumny się powtarzają | Wybierz oddzielne kolumny daty, kwoty i kontrahenta. |
| `CURRENCY_MISMATCH` | error | Replace file | Inna waluta wyciągu | Waluta wyciągu różni się od waluty gospodarstwa domowego. |
| `STATEMENT_ROW_COUNT` | error | Replace file | Nieobsługiwana liczba pozycji | Wyciąg musi zawierać od 1 do 1000 pozycji. Wyeksportuj krótszy okres. |
| `INVALID_PDF` | error | Use CSV, Replace file | Nie udało się odczytać tego pliku PDF | Plik może być uszkodzony. Pobierz go ponownie z banku albo użyj eksportu CSV. |
| `PDF_ENCRYPTED` | error | Use CSV, Replace file | Ten PDF jest chroniony hasłem | Nie otwieramy chronionych plików i nigdy nie prosimy o hasło. Zapisz w banku kopię bez hasła albo użyj eksportu CSV. |
| `PDF_PAGE_LIMIT` | error | Use CSV, Replace file | Za dużo stron | Wyciąg PDF może mieć maksymalnie 25 stron. Wyeksportuj krótszy okres albo użyj CSV. |
| `PDF_NO_TEXT` | error | Use CSV, Replace file | Ten PDF nie ma warstwy tekstowej | Wygląda na skan lub zdjęcie, więc nie da się odczytać pozycji. Pobierz z banku eksport CSV i dodaj go zamiast PDF. |
| `PDF_UNSUPPORTED_LAYOUT` | error | Use CSV, Replace file | Nie rozpoznajemy układu tego wyciągu | PDF zawiera tekst, ale jego tabela nie pasuje do żadnego obsługiwanego układu. Eksport CSV działa z każdym bankiem. |
| `PDF_BALANCE_MISMATCH` | error | Use CSV, Replace file | Salda na tym wyciągu się nie zgadzają | Część pozycji nie została odczytana, więc tego pliku nie można zaimportować. Użyj eksportu CSV albo innego PDF z tego samego okresu. |
| `PDF_PROCESSING_LIMIT` | error | Use CSV, Replace file | Odczyt trwał zbyt długo | Przetwarzanie wyciągu przekroczyło limit. Użyj krótszego wyciągu albo CSV. |
| `PDF_BUSY` | warning | Try again, Replace file | Nie udało się teraz odczytać pliku | Usługa jest zajęta. Plik jest w porządku – spróbuj ponownie za chwilę. |
| `PDF_UNAVAILABLE` | warning | Use CSV, Try again | Odczyt PDF jest chwilowo niedostępny | Spróbuj ponownie później albo użyj eksportu CSV. |
| `FST_REQ_FILE_TOO_LARGE` | error | Choose another file | Nie można użyć tego pliku | Plik może mieć maksymalnie 5 MB. |
| `ACCOUNT_NOT_FOUND` | error | Back to ledger | Ten rachunek jest niedostępny | Mógł zostać usunięty albo nie masz już do niego dostępu. |
| `STATEMENT_SESSION_LIMIT` | warning | Try again | Masz zbyt wiele otwartych podglądów | Dokończ jeden z rozpoczętych importów albo spróbuj ponownie za 30 minut. |
| `RATE_LIMITED` | warning | Try again | Zbyt wiele prób | Odczekaj minutę i spróbuj ponownie. |
| `IMPORT_EXPIRED` | error (blocking) | Read the file again | Ten podgląd wygasł | Odczytaj plik ponownie, aby zobaczyć aktualny podgląd. Zaznaczenia i wybrane kategorie trzeba będzie ustawić od nowa. |
| `NEW_DUPLICATES` | warning (blocking) | Back to step 1 | Część płatności trafiła do rejestru w trakcie przeglądu | Pasują do pozycji z tego pliku, więc import teraz by je zdublował. Wróć do kroku 1 i odczytaj plik ponownie. |
| `COMMITMENT_MATCH_STALE` | error (blocking) | Back to step 1 | Zaplanowana płatność zmieniła się w trakcie przeglądu | Płatność z zobowiązania, z którą łączyliśmy pozycję, została zmieniona lub już połączona. Odczytaj plik ponownie. |
| `IMPORT_CONFLICT` | error (blocking) | Read the file again | Ten import został już zapisany z innym wyborem | Prawdopodobnie zatwierdzono go w innej karcie. Odczytaj plik ponownie – zapisane pozycje będą oznaczone jako „W rejestrze”. |
| `IMPORT_TIMEOUT` | warning | Try again (sends the same confirm again, safe after the rollback) | Zapis trwał zbyt długo | Nic nie zostało zapisane. Możesz bezpiecznie spróbować ponownie z tym samym wyborem. |
| `INVALID_SELECTION` | error | none (adjust the ticks) | Nie można zapisać tego wyboru | Odśwież zaznaczenia i spróbuj ponownie. |
| `CATEGORY_NOT_FOUND` | warning | none (pick again) | Jedna z kategorii już nie istnieje | Wybrane kategorie zostały wyczyszczone. Wybierz je ponownie. The flow also calls `router.refresh()`, so the category list is fetched again. |

"Read the file again" runs `backRequested` and then reads the file again. "Back to step 1" runs only
`backRequested`: it stops on step 1 and lets the user press "Show preview".

### F10. Frontend open questions

1. **Desktop picker.** The design draws a popover on desktop. The specification uses `NativeDialog`
   (centred on desktop, a sheet on the phone) to reuse its focus handling. UX to confirm.

The merge-row category, the step 3 headline and the session replacement were decided on 2026-11-26.
See section 2.

## Frontend and end-to-end tests

These tests follow `CLAUDE.md`:

- Only public functions are tested, grouped by `describe('<functionName>()')`.
- Test data comes from `builder-pattern@2.2.0`. It is already a dependency of `@ksiegowy/web`. Add it
  as a dev dependency of `@ksiegowy/e2e`.
- Mocks are created inside each test and contain only the fields that test needs.
- Assertions compare the full payload with `toEqual`.

### Unit tests (Vitest, always run)

Run them with `pnpm --filter @ksiegowy/web test -- src/app/household/(app)/ledger/import/statement-import-state.test.ts`.

- `describe('statementImportReducer()')`
  - `previewReceived` sets the default ticks: one row for each of the six statuses, with the full
    `selection` asserted.
  - `rowToggled` on an `INVALID` row leaves the state unchanged.
  - `backRequested` and `replaceRequested` keep `accountId`.
  - `previewFailed` keeps the file.
  - A late `previewReceived` in `choose` (after a cancel) is ignored.
  - `commitFailed('CATEGORY_NOT_FOUND')` empties `categoryPicks`.
- `describe('statementReviewTotals()')`: the counters for the fixture with six statuses, including a
  `RULE` row picked as `null`, a `NEEDS_CATEGORY` row with a pick, and a `MATCHES_COMMITMENT` row with
  a `null` `matchedCategoryId` and no pick.
- `describe('statementConfirmRequest()')`:
  - It leaves out picks equal to the suggestion.
  - It sends `null` for a `RULE` row left for later.
  - It sends an assignment for a `MATCHES_COMMITMENT` row only when its `matchedCategoryId` is `null`.
  - It leaves out `assignments` when it is empty.
  - The full body is asserted.
- `describe('statementFileProblem()')`: `.PDF` in upper case is accepted, `.xlsx` is rejected, and
  5 MiB plus 1 byte is rejected.
- `describe('detectStatementSeparator()')`: a header with `;` and a header with `,`.
- `describe('statementImportProblem()')`: every code in `statementImportErrorCodes` returns a title, a
  body and a non-empty tone. `PDF_BUSY` returns the actions `['tryAgain', 'replaceFile']`. An unknown
  string maps to `UNKNOWN`. The type `satisfies Record` already proves completeness at compile time.
  This test guards the action mapping.
- `format.test.ts`:
  - `describe('formatAccountNumberMask()')`: `•••• 4417` gives `•••• 4417`. A full IBAN gives only
    its last 4 digits. `null` and `'abc'` give `null`.
  - `describe('formatCount()')`: 1, 2, 5 and 22 give the right Polish forms.

### End-to-end tests (`apps/e2e/tests/household-statement-import.spec.ts`)

**Always run (mock API).**

- The server-side reads (accounts, categories, recent imports) come from `apps/e2e/mock-api/server.js`.
  Add `GET /households/:id/statement-imports`, which returns one recent import.
- The browser calls (`preview` and `confirm`) are mocked inside each test with `page.route`. The
  responses are built by local builders.
- The tests are grouped with `test.describe` by step: step 1, step 2, step 3, then the phone and the
  themes.

| Test | Checks |
|---|---|
| Step 1 | The account radios show the masked number. A full number in the mock never appears in the DOM. |
| Step 1 | A file of 5 MiB plus 1 byte shows the 41 alert, and no request is sent (`page.route` counts zero calls). |
| Step 1 | A preview returning `PDF_NO_TEXT` shows the 43 banner. "Replace file" opens the chooser. |
| Step 1 | A CSV whose `suggestedMapping` lacks `payee` shows the 45 mapping. After the user picks the payee, the second request carries `payee`. |
| Step 1 | A CSV with a complete `suggestedMapping` goes straight to review after two requests. |
| Step 1 | "Cancel reading" during a delayed route returns to step 1 with the file kept. |
| Step 2 | The default ticks match the statuses. Picking a category for a `NEEDS_CATEGORY` row and unticking one row gives the full confirm body (`toEqual`). |
| Step 2 | `NEW_DUPLICATES` moves focus to the banner, disables Import, and "Back to step 1" keeps the account. |
| Step 2 | A `MATCHES_COMMITMENT` row with `matchedCategoryId` set shows its category as a chip and no picker. With `null` it shows the picker trigger. |
| Step 2 | Everything already in the ledger (47) shows "Nothing to import" disabled. |
| Step 3 | A receipt with `uncategorizedCount: 2` shows "Categorise now" linking to `?accountId=…&importBatchId=…&uncategorized=true`. With 0 the link is absent. The headline is `createdCount + linkedCount`, and the linked line shows when `linkedCount > 0`. |
| Phone and themes | At 390 × 844 in the light theme (the default), step 1 to step 2: the list is visible and the table hidden, checkbox targets are at least 44 px (`boundingBox`), and there is no horizontal scroll (`scrollWidth <= clientWidth`). |
| Phone and themes | The dark theme (`addInitScript` sets `ksiegowy-theme` to `dark`): step 2 renders with no axe violations on the review region, if `@axe-core/playwright` is already present. Otherwise the test checks roles and names only. |

**Run only with `STATEMENT_IMPORT_E2E=true`** (real API, PostgreSQL and Poppler). Rewrite the
existing two tests for the new UI. Remove `readColumns`, which is replaced by the auto-mapping, and
add one test.

- **CSV:** a header `Data;Kwota;Kontrahent;Waluta` is auto-mapped. The invalid row is locked. The
  confirm, the replay equality (kept from today) and step 3 follow. "Categorise now" opens the ledger
  filtered to the uncategorised rows of that batch only.
- **PDF:** `text-statement.pdf` goes through to step 3. The reconciliation line shows the balances.
  The test account's opening balance is 100.00, the statement's opening balance, so step 3 shows the
  statement's closing balance (107.50) and `done.matchesStatement`.
- **Recent imports:** after a confirm, reloading `/household/ledger/import` lists the import.

**Fixtures.**

- Already present: `tests/fixtures/statements/text-statement.pdf`.
- Builders inside the spec: `statementPreviewRowBuilder`, `statementPreviewBuilder`,
  `statementHeadersBuilder`, `statementReceiptBuilder` and `recentStatementImportBuilder`.
- Inline buffers: the CSV text and a 5 MiB plus 1 byte buffer.
- No new binary PDFs are needed. The failure codes are mocked.

### Frontend implementation order

1. **Shared pieces:**
   - `ClearanceStepper` `current` state;
   - `StatementRowStatusChip`;
   - `formatAccountNumberMask`, `formatFileSize` and `formatCount`, with their tests;
   - the `clientFetch` FormData fix;
   - the API types, `getHouseholdStatementImports`, `previewHouseholdStatement` and
     `confirmHouseholdStatement`.
2. **Translations:** restructure `statementImport` (F9) and add `importFilterActive`.
3. **State:** `statement-import-state.ts` with its unit tests.
4. **Step 1:** `page.tsx` (with the parallel reads), `StatementImportFlow`, `StatementAccountChoice`,
   `StatementDropZone`, `StatementFormatsPanel` and `RecentStatementImports`. Delete
   `ImportStatementForm.tsx`.
5. **Mapping fallback:** `StatementColumnMapping` and the two-request auto-mapping in
   `readStatement()`.
6. **Step 2:** `StatementReview`, `StatementReviewTable`, `StatementReviewList`,
   `StatementCategoryPicker`, and the commit with its failures.
7. **Step 3 and the ledger:** `StatementImportDone`, and the `importBatchId` and `uncategorized`
   forwarding in `ledger/page.tsx` and `LedgerFilterBar`.
8. **End-to-end tests and docs:** the mock API route, the spec rewrite, then
   `pnpm --filter @ksiegowy/web test`, `pnpm --filter @ksiegowy/web lint`, a type check and
   `pnpm --filter @ksiegowy/e2e test -- tests/household-statement-import.spec.ts`. Run it with and
   without `STATEMENT_IMPORT_E2E`.

### Frontend documentation to update after implementation

- **`docs/specs/household-frontend.md`:** rewrite the "Statement import" section to cover:
  - the 3 steps and the default ticks;
  - the CSV auto-mapping and its fallback;
  - the error behaviour;
  - "Categorise now" and the ledger filters;
  - the phone list;
  - the state diagram from F2.

  Also add `household-statement-import.spec.ts` to "Regression coverage".
- **`docs/household-mode.md`:** update the user flow paragraph. It still describes "read the header
  and map".
- **`README.md`:** describe the import screen only if the household route list mentions it.
- **This specification:** after implementation, update the status line and the open questions table.

## Known follow-ups

Recorded on 2026-11-26. None of them is fixed in this change.

- **Rate limit.** The `@fastify/rate-limit` store is in memory and per instance, so the limits multiply with
  the instance count. A shared store (for example Redis) is needed before scaling out.
- **Merge cap message.** More than 200 selected `MATCHES_COMMITMENT` rows returns the generic
  `INVALID_SELECTION`. The user is not told about the cap.
- **`P2025` mapping.** The preview and confirm routes map every Prisma `P2025` to `IMPORT_EXPIRED`,
  whichever record is missing, so another cause would be reported as an expired preview.
- **Payee case folding.** The history query uses `lower()`, so non-ASCII case folding depends on the
  database collation (section 2, "Payee comparison").
- **Category picker.** The implementation is a `NativeDialog`. The design draws a popover on desktop.
- **DashboardShell padding.** The business `DashboardShell` scroller has the same bottom padding that made
  the household sticky footer float. Apply the household fix there when a sticky bar is added.
- **Phone review rows.** Phone review rows are about 88px (44px targets), not 60–66px.
- **Match window.** The 5-day commitment match window is pending QA against real statements.
- **Verification not run.** The full end-to-end suite and the real-API statement import run
  (`STATEMENT_IMPORT_E2E=true`) have not been run.

## Open questions

Answered items moved to section 2 on 2026-11-26.

| Question | Status |
|---|---|
| Is the 5-day match window right for every bank? | Open, for QA. Check it against real statements. The decision in section 2 stands, and the window is a single constant. |
| Desktop category picker: popover (design) or `NativeDialog` (spec)? | Open, for UX. See F10. |
