# @ksiegowy/ksef-client

HTTP client for the KSeF v2 API (token authentication, online sessions, invoice submission, incoming invoice query).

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
| Auth poll treats only status 400 as failure | failures are 415/425/450/460/470/480/500/550, so the client waits for the 60 s timeout |
| Invoice status poll stops only on status 400 | rejections are 405/410/415/430/435/440/450/500/550 |
| `fetchInvoiceXml` sends `Accept: application/octet-stream` | 200 documents only `application/xml` |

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
