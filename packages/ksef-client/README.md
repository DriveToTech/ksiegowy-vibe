# @ksiegowy/ksef-client

HTTP client for the KSeF v2 API (token authentication, online sessions, invoice submission, incoming invoice query).

## Modules

`createKsefClient` (`src/client.ts`) composes one client from these modules; the package entry point exports are unchanged.

```mermaid
flowchart TD
  Client[client.ts] --> Authentication[ksef-authentication.ts]
  Client --> Session[ksef-invoice-session.ts]
  Client --> Incoming[ksef-incoming-invoices.ts]
  Client --> Keys[ksef-public-keys.ts]
  Authentication --> Request[ksef-request.ts]
  Session --> Request
  Incoming --> Request
  Keys --> Request
```

## Error semantics

`KsefClientError.statusCode` is always the HTTP status of the response. KSeF processing outcomes arrive inside a 200 response
body and are exposed separately as `ksefStatusCode`. A failed authentication (`KSEF_AUTH_FAILED`, processing codes 400, 415, 425, 450,
460, 470, 480, 500, 550) therefore has `statusCode === undefined`, so callers that retry on `statusCode === 401` never mistake it
for an expired token. Codes 100 (pending) and 200 (success) and unknown codes keep polling / resolve as before.
`submitInvoice` stops polling on any code in the exported `invoiceRejectionStatusCodes` (400, 410, 415, 430, 435, 440, 450);
`pollInvoiceStatus` returns that code as `statusCode`.
Codes 405 (processing cancelled because of a session error), 500 (unknown error) and 550 (cancelled by the system, "try again")
are deliberately non-terminal: the specification marks them recoverable or unknown, and `apps/api` maps a rejection to `REJECTED`,
which blocks resubmission. Their behaviour is unchanged from before. The `KSEF_AUTH_FAILED` message includes the KSeF description
(for example the 550 retry hint); the client adds no retry logic.

## Contract tests

`src/ksef-contract.*.test.ts` drive the real client against a fake KSeF server (`src/ksef-openapi-contract-server.ts`)
that is built from the official OpenAPI document. For every request the client makes, the fake server checks that:

- the path and method exist in the specification (use of a deprecated operation is recorded and asserted by its own `it.fails` test),
- a Bearer token is sent where the operation requires one, path, query and required header parameters are present and valid against their schemas,
- the JSON body validates against the specification request schema (`nullable` handled, formats checked with Ajv),
- the `Accept` header is among the documented 200 content types.

Every response the fake server returns is validated against the schema the specification declares for that status
code (200/201/202/204 and the 400/401/410/429 problem responses), so a fixture can never drift from the contract.
Fixtures (`src/ksef-openapi-contract-fixtures.ts`) are minimal schema-valid payloads, not recordings from the test environment;
the only cryptographic material is a throwaway public certificate with a discarded private key.

```mermaid
flowchart LR
  Snapshot[contract/ksef-openapi.snapshot.json] --> Server[KsefOpenApiContractServer]
  Client[createKsefClient] -- fetch --> Server
  Server -- request violations --> Assertions[contract tests]
  Server -- schema-valid fixture response --> Client
```

### Known deviations (`it.fails` tests)

Tests marked `it.fails` describe documented behaviour the client does not meet yet. Their body runs and is expected to fail, so
the suite stays green; they turn red when the client is fixed, then change `it.fails` to `it`. Current list:

| Deviation | Specification evidence |
| --- | --- |
| Base URL `https://api.ksef.mf.gov.pl/api/v2` | `servers[0].url` is `https://api.ksef.mf.gov.pl/v2` |
| Polls deprecated `GET /auth/{referenceNumber}` | `deprecated: true`; `GET /auth/rev2/{referenceNumber}` is the replacement |
| `POST /auth/challenge` sends a JSON body | operation declares no `requestBody` |
| `contextIdentifier.type` is `nip` | enum is `Nip`, `InternalId`, `NipVatUe`, `PeppolId` |

### Refreshing the specification snapshot

`contract/ksef-openapi.snapshot.json` is a verbatim, trimmed copy of <https://api.ksef.mf.gov.pl/docs/v2/openapi.json>
(the paths the client calls, the related legacy and UPO paths, and every transitively referenced schema). Source version, build and fetch date are in its `x-snapshot` field.

```sh
pnpm --filter @ksiegowy/ksef-client contract:refresh
pnpm --filter @ksiegowy/ksef-client test
```

Review the snapshot diff: failing contract tests that are not `it.fails` mean KSeF changed an operation the client relies on.
When you add a client call, add its path to `includedPaths` in `contract/refresh-openapi-snapshot.mjs` first.
The test environment (`api-test.ksef.mf.gov.pl`) is not listed in the specification, which only declares the production server.
