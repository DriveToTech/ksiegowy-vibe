# Household frontend — Phase 1 and Phase 2 implementation notes

This note records the shipped frontend behavior for personal mode. It does not
change the household architecture or backend contract.

## Interaction boundaries

```mermaid
flowchart LR
    Ledger[Ledger] -->|new payment| Form[Transaction form]
    Form -->|manual payment| Transaction[Transaction API]
    Form -->|transfer| Transfer[Transfer API]
    Transaction --> Detail[Transaction detail]
    Transfer --> Detail
    Detail -->|edit non-transfer fields only| Transaction
    Detail -->|delete transfer atomically| Transfer
```

- Editing a transaction sends only `payee`, `categoryId`, `tag`, `note`, and
  `date`; nullable classification fields are sent as `null` when cleared.
- Transfer legs remain deletable together, but cannot be edited from the
  detail view. Transfer amounts and badges use neutral styling. The frontend
  blocks transfer edits, but the backend still permits transfer `PATCH` requests.
- Recurring and future-categorization controls are not exposed in the manual
  transaction form until a supported workflow exists.

## Mode accent

The green accent follows the route, not stored state. `app/household/layout.tsx` wraps every `/household` route
(shell, onboarding, loading and error states) in a `data-mode="personal"` marker, and `globals.css` selects it
with `html:has([data-mode='personal'])`, in light and dark theme. Do not write the mode on `<html>` in the root
layout: client-side navigation never re-renders it, so the accent stays stale until a reload. Routes outside
`/household` (including `/login` and `/onboarding`) use the business accent.

The `active_mode` cookie still drives the selected mode switch tab and the landing page after sign-in.

```mermaid
flowchart LR
    Navigation[Any navigation] --> Segment{"Under /household?"}
    Segment -->|yes| Marker["Segment layout mounts data-mode='personal'"]
    Segment -->|no| None[No marker]
    Marker --> Green["html:has(...) applies green tokens"]
    None --> Violet[Business violet tokens]
```

`apps/e2e/tests/mode-accent.spec.ts` covers both switch directions, the onboarding redirect and back/forward in
both themes without a reload.

## Statement import

The ledger links to `/household/ledger/import`. The page is a server component that loads accounts,
categories and the five most recent imports (a failure of that last read shows the empty list).
`StatementImportFlow` drives three steps with one pure reducer (`statement-import-state.ts`). The steps are
local state: a reload starts over, and nothing is written to browser storage or the URL.

1. **Account and file.** Account cards show only the last four digits of the number. One PDF or CSV up to
   5 MiB, by button or drag and drop; other types, larger files and multiple files are refused in the
   browser without a request. "Cancel reading" aborts the preview request and keeps the file. Every file
   state (refused, reading, CSV columns, failed preview) is shown inside the drop zone, and focus moves to
   the first action of a problem. Recent imports and the supported formats are shown beside the flow on
   this step only.
2. **Review.** A refused save on top, the file card with "Replace file", four counters, the balance
   reconciliation (not available for CSV), a segmented status filter, and a table on wide screens or a list
   grouped by need on a phone. Amounts are signed and coloured. Nothing is saved before the import button.
3. **Done.** Added (created plus linked), linked and skipped counts and the new balance. "Categorise now"
   appears when `uncategorizedCount > 0`.

Every step ends with `StatementImportFooter`, a bar pinned to the bottom of the household scroller, also on
a short step (the page is a `min-h-full` flex column and the footer is `mt-auto`). Its `data-sticky-footer`
attribute hides the shell's end spacer, so the bar is flush at the end of the scroll. On a phone it keeps
one hint line and one row of actions, and the step 1 reference panels sit above it. Count sentences come from `{ one, few, many }`
translation objects picked with `formatCount`, so the noun and the verb agree with the count.

Default ticks: `MATCHES_COMMITMENT`, `RULE`, `NEW` and `NEEDS_CATEGORY` are ticked, `ALREADY_IN_LEDGER` is
unticked but selectable, and `INVALID` cannot be selected. Suggested categories can be changed in a
`NativeDialog` picker (a sheet on a phone), including "leave for later". A commitment row with a category
shows it read-only; without one it offers the picker.

**CSV mapping.** The flow guesses the separator, previews without a mapping, and when `suggestedMapping`
covers date, amount and payee immediately previews again with it (the review header says the columns were
matched by name). Otherwise the user matches the columns by hand.

**Errors.** `statement-import-problems.ts` maps each error code to a tone and actions, with Polish copy from
the translations; server messages are not shown, and an unknown code shows the generic error.
`IMPORT_EXPIRED`, `NEW_DUPLICATES`, `COMMITMENT_MATCH_STALE` and `IMPORT_CONFLICT` block the import until the
file is read again. `IMPORT_TIMEOUT` offers "try again", which sends the same confirm request.
`CATEGORY_NOT_FOUND` also refreshes the categories.

**Categorise now.** The link opens
`/household/ledger?accountId=...&importBatchId=...&uncategorized=true`. The ledger forwards `importBatchId`
only when it is a UUID and `uncategorized` only when it is `true` and no `categoryId` is set, shows an info banner for an import
filter, and counts both as active filters that "clear" resets. Picking a category in the filter bar drops
`uncategorized`.

```mermaid
stateDiagram-v2
    [*] --> choose
    choose --> choose: accountChosen / fileChosen / columnChosen
    choose --> parsing: previewRequested
    parsing --> choose: previewCancelled / previewFailed / columnsRequired
    parsing --> review: previewReceived
    review --> review: rowToggled / categoryPicked
    review --> choose: backRequested / replaceRequested
    review --> committing: commitRequested
    committing --> review: commitFailed
    committing --> done: commitSucceeded
    done --> [*]
```

See [the Household import reference](../household-mode.md#statement-import-pdf-and-csv) for formats, row
statuses and limits, and the
[TRY-255 specification](TRY-255-2026-11-25-household-statement-import-redesign.md) for known follow-ups.

## Resilience and input rules

- Household page data errors are allowed to reach the existing route error UI;
  an actual empty response still renders its empty state.
- Decimal input accepts Polish comma decimals and regular, non-breaking, or
  narrow non-breaking grouping spaces. Invalid non-empty opening balances are
  rejected instead of becoming zero.
- Commitment amounts and loan percentage input are normalized before submit;
  weekly frequency and required insurance/account/date/loan-term validation
  are supported.
- Calendar dates are formatted and defaulted without UTC conversion, avoiding
  date drift in local time zones. Displayed percentages use the shared Polish
  formatter.

## Mobile and accessibility

- Mobile household navigation keeps the desktop navigation unchanged, gives
  every item a practical 44px touch target at 320px, and adds a central,
  labelled `Dodaj płatność` link to `/household/ledger/new`.
- The central payment action and the five-position Goals/More mobile navigation
  are implemented.
- AccountPicker uses a focused listbox with stable option IDs,
  `aria-activedescendant`, Arrow/Home/End navigation, Enter/Space selection,
  and focus restoration after Escape, selection, or an outside close when the
  listbox owns focus. Empty account collections disable the trigger.
- Ledger filters expose labels, a named direction group, and pressed state for
  direction choices. Mobile buttons retain a 44px minimum target.
- Transaction forms associate amount and note labels with their controls;
  transaction direction and commitment type segmented controls expose their
  selected state with `aria-pressed`.

## Phase 2 — Goals

The Goals route tree is real routed UI, not modal state:

- `/household/goals` — overview, available surplus, competing-goal allocation,
  and fixed-rule projection disclosure.
- `/household/goals/new` — conditional one-off/ongoing/no-ceiling goal form.
- `/household/goals/:goalId` — progress, account balance, lifecycle actions,
  movement history, totals, and projection details.
- `/household/goals/:goalId/edit` — goal editing subject to backend lifecycle
  and post-movement immutability rules.
- `/household/goals/:goalId/add` and `/withdraw` — confirmed add/withdraw
  transfers with refreshed balances and movement history.
- `/household/goals/:goalId/rules` — fixed-day, percentage-over-threshold, and
  round-up automation rule management.
- `/household/more` — the household secondary navigation destination.

`api-client.ts`, `api.ts`, and `packages/types/src/household-goal.ts` expose the goal overview, CRUD,
movement, and automation-rule contracts. Goal errors are mapped to stable,
non-sensitive user messages. Projection copy explicitly says that percentage
and round-up rules are variable and are not forecast; the UI does not imply a
production guarantee or security approval.

Goal detail uses a labelled progress bar, table headings for movement history,
visible lifecycle/status text, confirmation for archiving, disabled submit
states during transfer confirmation, and the shared account listbox. Archived
goals hide mutation links and render read-only forms. Private goals omitted by
the backend render the generic financial error state rather than leaking their
existence.

The five-position mobile household navigation remains touchable at 320px,
including the central labelled `Dodaj płatność` action, `Cele`, and `Więcej`.
Goal forms preserve associated labels, keyboard-operable segmented controls,
pressed/selected state, focus-visible controls, and practical 44px touch targets.

## Phase 3 — Investments and reports

The investment and reporting routes are server-rendered by default, with client
components limited to form submissions, explicit voiding, period selection, and
file downloads:

```mermaid
flowchart LR
    Portfolio[Investment portfolio] --> Position[Position detail]
    Position --> Journal[Immutable operation journal]
    Journal -->|owner only| Mutations[Buy / sell / valuation / contribution]
    Journal -->|owner only| Void[Explicit void operation]
    Reports[Household reports] --> Summary[Server summary]
    Reports --> Export[Bounded CSV / PDF export]
```

- `/household/investing` shows visible positions, current values, cost basis,
  valuation completeness, target allocation, and drift. Missing valuations and
  incomplete target allocations remain explicit instead of being inferred.
- `/household/investing/new`, `/[positionId]/edit`, and
  `/[positionId]/transactions/new` expose only the backend-supported manual
  investment contract. Buy and sell operations require positive units; valuation
  updates may be zero; contributions do not accept units.
- `/household/investing/[positionId]` shows the operation journal and allows
  mutation controls only for the position owner. Voiding is explicit and keeps
  the journal traceable; archived positions are read-only.
- `/household/investing/contributions` shows recorded contribution history and
  only displays IKZE headroom when the backend supplies a limit, source, and
  `USER_CONFIRMED` evidence.
- `/household/reports` uses URL-backed preset or custom inclusive periods shorter
  than one year. Cash flow, category comparison, net worth, data quality, and
  informational IKZE evidence are rendered from server responses. No forecast,
  market data, PIT calculation, or tax advice is presented.
- CSV/PDF downloads use the same bounded period and safe stable-code error
  mapping as report reads. Unknown backend details are not shown to users.

Phase 3 focused unit coverage is in `apps/web/src/lib/household-*test.ts` for
investment input rules, report periods, and financial error mapping.

## Phase 2 regression coverage

`apps/e2e/tests/household-goals.spec.ts` covers empty and conditional goal
creation, accessible progress and projection disclosure, add/withdraw transfers
and validation, pause/resume/archive lifecycle, all three automation forms,
competing-goal allocation, private-goal omission, mobile navigation, and failed
goal reads. Latest final verification: 9 Goals tests passed serially and 9 in
parallel. Final Phase 1 household regression coverage passed 7/7.

The broader full-E2E diagnostic is separate from these focused gates: serial
execution reported 66 passed, 3 failed, and 3 skipped; parallel execution
reported 55 passed, 14 failed, and 3 skipped. Persistent failures are
`dashboard.spec.ts:342` (expects `/onboarding`, received `/onboarding/company`)
and `navigation.spec.ts:9` and `:79` (expects 5 links, received 6 including
Compliance). Additional parallel-only failures are caused by shared mutable
mock state.

## Regression coverage

- `apps/e2e/tests/household-statement-import.spec.ts` covers the statement import flow against the mock API.
  `household-statement-import-layout.spec.ts` covers the pinned footers, the phone footer height, tap
  targets, reduced motion, the signed amounts, the status tabs at 1280px, the focus targets (reading,
  missing CSV column, `INVALID_COLUMN_MAPPING`, saving) and the rate limit after a manual CSV mapping. Shared
  builders and mocks live in `apps/e2e/tests/fixtures/statement-import.ts`.
  Its real-API tests run only with `STATEMENT_IMPORT_E2E=true` and have not been run for this redesign.
- `apps/e2e/tests/household-phase1-ux.spec.ts` permanently covers the Phase 1
  UX blockers and accessibility paths. The temporary UX audit capture spec and
  screenshot directory are absent.
