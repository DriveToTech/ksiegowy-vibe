# ksiegowy-vibe.pl

Polish bookkeeping application (invoices, KSeF, tax advisor, household finance). `pnpm` workspace monorepo. Start with `README.md`, then `docs/`, `docs/specs/` and `spec/`.

## Project Map

- `apps/api` (`@ksiegowy/api`): company API, Fastify and Prisma.
- `apps/web` (`@ksiegowy/web`): Next.js frontend. Read `apps/web/AGENTS.md` before changing it.
- `apps/e2e` (`@ksiegowy/e2e`): Playwright tests.
- `services/household` (`@ksiegowy/household-service`): household domain with its own Prisma schema and database.
- `packages/*`: shared types, KSeF client, FA(3) XML, PDF templates, shared utilities.

## Commands

- Verification gate: `pnpm typecheck && pnpm lint && pnpm test`.
- Tests for one file: `pnpm --filter <package-name> test <path-to-test-file>` (no `--` before the path, or Vitest runs every test file).
- Integration tests: `pnpm --filter <package-name> test:integration`. They need a real PostgreSQL database whose name ends with `_test` (see README "Integration tests").
- End-to-end tests, for changes to UI flows: `pnpm test:e2e`. First run needs `pnpm --filter @ksiegowy/e2e exec playwright install chromium`.
- `test:live` suites call real external services and are not part of `pnpm test` (see README).

In a fresh checkout or worktree, `typecheck` and `test` need shared packages built and both Prisma clients generated first. XML validation tests also need `xmllint` (`libxml2-utils` on Debian and Ubuntu):

```bash
pnpm install --frozen-lockfile
pnpm --filter @ksiegowy/types --filter @ksiegowy/shared-utils --filter @ksiegowy/fa3-xml \
  --filter @ksiegowy/ksef-client --filter @ksiegowy/pdf-templates --filter @ksiegowy/household-service build
pnpm --filter @ksiegowy/api exec prisma generate --schema prisma/schema.prisma
pnpm --filter @ksiegowy/household-service exec prisma generate --schema prisma/schema.prisma
```

## Tooling

- Use secure, current versions when adding or upgrading a dependency. Do not change `overrides` in `pnpm-workspace.yaml` as a side effect of other work: they pin transitive versions on purpose.
- HTTP services use Fastify with TypeScript. Domain packages in `services/*` stay framework-agnostic.
- Between services, keep coupling low and cohesion high.

## Code Style

- Never abbreviate names of variables, parameters, functions or any other identifier. Full names keep the code readable without guessing.
- Use business names for files, classes and functions. Do not create new `helpers` or `utils` modules; `packages/shared-utils` is an existing exception.
- Write simple, readable code following SOLID, KISS, DRY and YAGNI.
- Keep related logic together. Do not extract trivial conditions or small pieces of logic into separate functions; a method of 30–50 lines is fine when it reads top to bottom.
- When logic really repeats within one business domain, extract it into a shared class or service. Do not abstract in advance.
- Keep new and changed services and classes under 500 lines (translation files are exempt).
- Use early returns to avoid deep nesting.
- Before adding a field to a business model, check whether remodelling the existing fields is better than growing the model.
- Never use `as any`, because it switches type checking off. Use a proper type, or `as never` when unavoidable.
- Write code in English only. Polish and other languages appear only in translations.

## Database

- Fetch the data you need in as few round trips as possible, ideally one query.

## Error Handling

- Prefer `.catch()` for asynchronous operations. Use `try/catch` only for complex handling or cleanup.
- Use `error.message` directly; do not rewrite error messages without a reason.

## Logging

- Log only the start and end of main operations, and actual errors. Extra logging buries the important entries in production. Avoid verbose debug logging.
- Error logs include context (identifiers, operation name) and the error message.

## Testing

The project's own test commands and tooling take precedence over these general rules.

### Specifications and honesty

- Tests are executable specifications. Never weaken or delete a failing test to make a build pass; change an expectation only when the specification or the user confirms that the required behaviour changed.
- Do not guess vague requirements. Clarify the expected behaviour before writing the test.
- Structure tests as Arrange, Act, Assert. Keep them simple, readable and aligned with current service signatures and contracts.
- Test public interfaces and observable behaviour (persisted state, returned payloads, emitted events), including retry and error behaviour. Never test private methods or internals.

### Test level

- Choose the level by the failure you must catch: unit tests for pure logic, focused vertical-slice integration tests for service, database and API wiring.
- Reserve end-to-end tests for irreversible actions, money and access flows, and real external channels.
- Cover core happy paths and key failure and validation paths. Skip low-value or repetitive cases.
- Name suites so that scope (unit, integration) and subject are clear, and group tests by method with `describe('<methodName>()')`.
- While iterating, run only the affected test files.

### Test doubles and boundaries

- Mock only at external boundaries. Do not mock internal business services unless the test explicitly requires it.
- Prefer fakes over mocks, and model realistic error states.
- Backend integration tests use a real test database, including failure and concurrency cases. Frontend tests use the real state store and fake the network.
- Keep third-party SDK mocks and shared test setup in one place, and reset mock state before each test.
- Keep test harnesses narrow (wiring, seed and reset helpers); register domain dependencies in each test suite.
- Reuse shared contract types instead of duplicating local shapes.
- Assert on calls only at external boundaries. Do not assert on reads unless the request itself is the behaviour under test.
- Prefer full payload assertions (`toEqual`, full `toHaveBeenCalledWith`) over partial matching.

### Design for testability

- Separate pure core logic from side effects.
- Inject dependencies explicitly, without adding trivial abstractions.

### Fixtures, parallelism and stability

- Use `builder-pattern` and existing factories for test data and mocks. Include only the fields the test needs.
- Create mocks inside each test case or the nearest local scope, not as large global mock sets.
- Do not bypass the type system: never `as any`; use `as unknown as Type` for complex assertions and `as never` for mocks returning complex types.
- Keep tests parallel-safe with unique values per test. Run independent asynchronous setup concurrently.
- Never use fixed sleeps, drop assertions or silently quarantine flaky tests.

### Legacy and untested code

- Prioritise untested code by change frequency, incident history and cost of failure.
- Pin current behaviour with characterization tests, refactor under that safety net, then add clean target tests.

### Quality verification

- Treat coverage as a trend, not a target. Do not write tests only to raise the number.
- Verify that tests fail when the logic breaks, without coupling them to internals.
- Use property-based tests where clear invariants exist, and review every snapshot diff manually.

## Documentation and Delivery

- When behaviour, configuration or an API changes, update `README.md` and the matching file in `docs/`, `docs/specs/` or `spec/`; create one if none exists.
- If you worked from a plan, update it after implementation.
- Draw diagrams with Mermaid.
- Use Conventional Commits with an imperative subject.
