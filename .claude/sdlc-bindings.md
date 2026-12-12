# Project bindings — ksiegowy-vibe.pl

The slots `SKILL.md` leaves open, filled for this repo. Read before stage 1.

| Slot                   | This repo |
| ---------------------- | --------- |
| Tracker                | Linear, team key `TRY`, ticket IDs `TRY-123` (read/write via the `plugin:design:linear` MCP connector); no hook enforces the ID; status comment: off |
| Git host               | github (`git@github.com:DriveToTech/ksiegowy-vibe.git`); PR command `gh pr create` |
| CI/CD                  | GitHub Actions, `.github/workflows/ci.yml` (typecheck, lint, test, e2e sharded); runs on PRs and pushes to `main`; deploy trigger: none in CI (images via `pnpm publish:container:images`) |
| Observability          | none — no error tracker or APM SDK in the repo |
| Design intent          | claude-design canvas; URL kept in Claude memory, not in this public repo; in-repo design system in `docs/specs/aurora-solid-tokens.md` and `docs/redesign` |
| Component source       | none — no Storybook; components live in `apps/web` |
| Model policy           | delegated to the `it-task-master` agent and each specialist agent's own `model:` setting; no routing table here |
| Artifact paths         | the defaults: `docs/intents`, `docs/specs`, `docs/plans` (older work lives in `docs/superpowers/{specs,plans}`; leave in place) |
| Integration branch     | `main`; feature branches `feature/*`, `feat/*`, `fix/*`; worktrees in `.worktree/` |
| Verification gate      | `pnpm typecheck && pnpm lint && pnpm test` (E2E: `pnpm test:e2e`, run for UI-flow changes) |
| Review checklist       | none (no REVIEW.md, CONTRIBUTING.md or PR template); skill `superpowers:requesting-code-review`; standard is `CLAUDE.md` |
| Policy skills          | none; `CLAUDE.md` code-style, testing and logging rules apply to every spec |
| Release artifact       | none (no CHANGELOG.md); docs updated per `CLAUDE.md`: README.md, `docs/`, `docs/specs` |
| Deterministic controls | none |
| Eval command           | none |
| Stage 6                | not built |

## Notes that only apply here

- `CLAUDE.md` demands Conventional Commits and no abbreviations; put the `TRY-123` ID in the branch name and PR title, not enforced in commit subjects.
- Two Prisma schemas (company `@ksiegowy/api`, household `@ksiegowy/household-service`); typecheck needs shared packages built and both Prisma clients generated first (see CI).
- `.claude/` is gitignored except this file.
