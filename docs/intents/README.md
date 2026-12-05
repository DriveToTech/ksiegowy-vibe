# Intents

Stage 1 of the SDLC (`sdlc` skill). One file per piece of work, in the originator's words, before
any design exists. A proto-spec: what is wanted, why, and under which constraints — not an analyst's
requirements document.

## Naming

```
docs/intents/<TICKET>-YYYY-MM-DD-<short-kebab-slug>.md
```

Ticket ID uppercase, matching the tracker; the date is the day the file was created, not the day it
was last revised: `TRY-123-2026-08-26-short-slug.md`. Specs and plans use the same shape, so there is
one naming rule to remember rather than an exception for stage 1.

The ticket leads all three, so `find docs/intents docs/specs docs/plans -name 'TRY-123-*'` returns
everything filed under it — the lookup stage 0 of the `sdlc` skill runs before routing any ticket.

Revisions keep the original filename. The date is provenance, not a version number: the history is
the git log, and a renamed file breaks every link pointing at it.

## Template

```markdown
# <TICKET> <Title>

Ticket: <issue url>

## Problem

What is wrong or missing today, in concrete terms. Name the files, services or flows involved.

## Proposed outcome

What is true once this is done. Observable, not a task list.

## Affected users and systems

Who notices, which services, which databases, which sibling repos.

## Constraints

What limits the solution: missing secrets, deploy windows, contracts that cannot break, cost.

## Open questions

What is genuinely undecided. An empty list here usually means the intent is not finished.

## Design

One of exactly three, never blank:

- **links** — the Figma frame, Storybook story or canvas that already exists. Stage 2 reads them and
  the spec conforms to them.
- **`UI change, design not made yet`** — stage 2 owes the design before it writes the spec's UI.
- **`No UI surface`** — nothing to draw. The design gate skips this ticket.
```

## Rules

- **`## Design` is required to be present, not required to contain a design.** All three answers are
  legal; a missing section is not. It is the only thing carrying the design question from stage 1
  into stage 2 — without it the next person re-asks, assumes, or redraws a screen that already
  exists.
- `No UI surface` is a claim someone approved, in a committed file, visible in review — which is why
  the gate trusts it. A model deciding the same thing silently, per session, would not be.

- The intent is authoritative; the tracker issue description mirrors it. Both entry paths and the
  preserve-to-comment rule are in the `sdlc` skill.
- Revisions edit the file in place. History is the git log, not a changelog section.
- Deleting an intent is fine when the work is abandoned — say so in the ticket, keep the git history.
