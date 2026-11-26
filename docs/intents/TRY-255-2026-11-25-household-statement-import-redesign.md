# TRY-255 Household statement import redesign

Ticket: https://linear.app/trysoft/issue/TRY-255/redesign-household-bank-statement-import-screen

## Problem

The household (Dom mode) "Importuj wyciąg" screen is a single plain form in `apps/web`: a native file
input ("Wybierz plik Nie wybrano pliku"), an account select, a disabled "Pokaż podgląd" button and a
two-column layout that does not follow the Aurora design system. It gives no guidance, no drag and
drop, no visible file state and no feedback while a statement is parsed or when it fails.

A full flow already exists in the design, and the app does not match it: account and file, review
before saving, and done.

## Proposed outcome

- The household import is a 3-step flow that matches the approved design: account and file, review
  before saving, done.
- Step 1: account cards (type, last four digits, balance), a drop zone with a button fallback,
  accepted formats and the 5 MB limit, a "recent imports" panel.
- Step 2: summary counters (rows read, to add, already in ledger, need a category), a balance
  reconciliation line, a filterable review table with per-row checkboxes, an import button showing
  the number of payments.
- Step 3: confirmation with the final account balance, skipped rows, and a prompt to categorise
  the payments that still need a category.
- Works on desktop and on a phone, in dark and light themes. UI copy is Polish with English kept
  as translation, per the repository rules.
- Error and parsing states exist (file too big, wrong type, PDF without a text layer, unsupported
  table layout, parsing in progress), because the design does not draw them yet.

## Affected users and systems

- Household users importing PDF or CSV statements.
- `apps/web` (household import screens), `@ksiegowy/household-service` (statement import API and its
  Prisma schema), shared packages if the import contract is shared.
- Which parts of steps 2 and 3 the existing API already provides (duplicate detection, balance check,
  category suggestions, recent imports) is not known yet; the architects' check decides this.

## Constraints

- Follow `docs/specs/aurora-solid-tokens.md` and `docs/specs/household-frontend.md`.
- The existing import contract (PDF and CSV, up to 5 MB, PDF needs a text layer) must not break.
- Nothing is saved before the user confirms on step 2.
- `CLAUDE.md` rules apply: English naming without abbreviations, Fastify with TypeScript for services,
  Conventional Commits, README and docs updated after implementation.

## Decisions (2026-11-25, after the architects' check)

- Scope is everything in the design: review status per row, category suggestion from rules and past
  corrections, per-row category pick at confirm, balance reconciliation values, result counts and
  new balance, durable recent imports, and commitment matching with merge at confirm.
- The backend change is additive: new fields on preview and confirm, one new read endpoint for recent
  imports, one migration. Account list with balances already exists.
- Balance mismatch on a PDF keeps blocking the import (`PDF_BALANCE_MISMATCH`), with a "use CSV"
  fallback.
- Undrawn states are drawn in Claude Design before the spec: errors, parsing, CSV column mapping
  fallback, desktop step 3, light theme, phone row selection.
- UI copy is Polish, written by the team from the design's English source and reviewed in the PR.
- Found on the way: statement rows for payments the commitment job already generated are imported
  twice today. Commitment matching fixes this.

## Open questions

- "PICK ONE": no category suggestion (assumed) or an ambiguous match?
- Selected "MATCHES COMMITMENT" row: merge into the transaction the commitment job generated (assumed),
  and should manual commitments (not automatic) count and move their next due date?
- Recent imports: visible to all household members on shared accounts (assumed), or only own imports?
- Is `accountNumberMask` stored in a displayable form so the client can show the last four digits?
- CSV has no reconciliation: show "not available" (assumed), or map an optional balance column?
- Can picking a category in review create a categorisation rule? Left out for now.
- CSV columns: auto-match by name with today's manual mapping as fallback (design implies this)?
- "Categorise now" needs a ledger filter by import and uncategorised payments, which does not exist.

## Design

Design exists in Claude Design, canvas "Ksiegowy Vibe redesign":

- https://claude.ai/artifact/Jt73urJQDr5qBjQQf13dLJ#artboard-1a608645bfa4 — 38, Import statement, choose account and file (desktop)
- Same canvas, page "Ksiegowy Vibe Household": 39, Import statement, review before saving (desktop)
- Same canvas, page "Ksiegowy Vibe Household Mobile": 40, Import statement on a phone (account and file, review, done)

Missing states, approved 2026-11-25, same canvas (artboards 41-58: client rejections, parsing, server
parse failures, CSV column mapping, review edge cases, commit failures, desktop step 3, light theme,
phone row selection and category sheet):

- https://claude.ai/artifact/Jt73urJQDr5qBjQQf13dLJ#page-Ksiegowy-Vibe-Household-Import-States
- https://claude.ai/artifact/Jt73urJQDr5qBjQQf13dLJ#page-Ksiegowy-Vibe-Household-Import-States-Mobile

Not drawn: real drag feedback, swipe-to-dismiss on the sheet, light theme of error states.
