import type { PrismaClient } from '@prisma/client';
import { StatementImportError } from '@ksiegowy/household-service';
import type * as HouseholdService from '@ksiegowy/household-service';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuildAppOptions } from '../../app.js';
import type { AccessTokenPayload, AuthConfig } from '../../lib/auth-config.js';

const mockedStatementOperations = vi.hoisted(() => ({
  statementAccount: vi.fn(),
  assertStatementSessionCapacity: vi.fn(),
  previewStatementFile: vi.fn(),
  confirmStatementFile: vi.fn(),
  listRecentStatementImports: vi.fn(),
}));

vi.mock('@ksiegowy/household-service', async () => ({
  ...(await vi.importActual<typeof HouseholdService>('@ksiegowy/household-service')),
  ...mockedStatementOperations,
}));

const authConfig: AuthConfig = {
  nodeEnv: 'test',
  jwt: { accessSecret: 'test-access-secret', refreshSecret: 'test-refresh-secret', accessTtl: '15m', refreshTtl: '30d' },
  cookies: { accessTokenName: 'auth_token', refreshTokenName: 'refresh_token', accessMaxAgeSeconds: 900, refreshMaxAgeSeconds: 2592000, secure: false, sameSite: 'lax', path: '/' },
  google: { enabled: false, missingEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'], providedEnv: [] },
};

const householdDatabase = {
  householdMembership: {
    findUnique: vi.fn(async () => ({ householdId: 'household-1', userId: 'user-1' })),
    updateMany: vi.fn(async () => ({ count: 1 })),
  },
  $disconnect: vi.fn(async () => undefined),
} as unknown as NonNullable<BuildAppOptions['householdDatabaseClient']>;

const signAccessToken = (app: Awaited<ReturnType<typeof buildApp>>, payload: AccessTokenPayload): string =>
  (app.jwt as unknown as { access: { sign: (value: AccessTokenPayload) => string } }).access.sign(payload);

const boundary = 'statement-boundary';
const multipartCsv = (fields: Record<string, string>, content: string) => [
  ...Object.entries(fields).map(([name, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`),
  `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="statement.csv"\r\nContent-Type: text/csv\r\n\r\n${content}\r\n`,
  `--${boundary}--\r\n`,
].join('');

async function previewRequest(fields: Record<string, string>) {
  const app = await buildApp({ logger: false, prismaClient: {} as PrismaClient, householdDatabaseClient: householdDatabase, authConfig });
  const authToken = signAccessToken(app, { sub: 'user-1', email: 'test@example.com', name: 'Test User', companies: [] });
  const response = await app.inject({
    method: 'POST',
    url: '/households/household-1/statement-imports/preview',
    headers: { origin: 'http://localhost:3000', 'content-type': `multipart/form-data; boundary=${boundary}` },
    cookies: { auth_token: authToken },
    payload: multipartCsv({ accountId: 'account-1', ...fields }, 'Data operacji;Kwota;Kontrahent;Opis\r\n2026-11-03;-49,99;Netflix;Card'),
  });
  await app.close();
  return response;
}

describe('statement preview route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedStatementOperations.statementAccount.mockResolvedValue({ currency: 'PLN' });
    mockedStatementOperations.assertStatementSessionCapacity.mockResolvedValue(undefined);
  });

  it('returns the headers with a suggested column mapping for a CSV without a mapping', async () => {
    const response = await previewRequest({ separator: ';' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      headers: ['Data operacji', 'Kwota', 'Kontrahent', 'Opis'],
      suggestedMapping: { date: 0, amount: 1, payee: 2, description: 3 },
    });
  });

  it('removes every field the response schema does not declare', async () => {
    mockedStatementOperations.previewStatementFile.mockResolvedValue({
      importId: 'import-1',
      currency: 'PLN',
      accountBalance: '110.50',
      reconciliation: null,
      userId: 'user-1',
      selectionDigest: 'digest',
      rows: [{
        index: 0, date: '2026-11-03', amount: '-49.99', payee: 'Netflix', bankDescription: 'Card', status: 'MATCHES_COMMITMENT', issue: null,
        suggestedCategoryId: null, matchedCommitmentName: 'Netflix', matchedCategoryId: 'category-1', matchedTransactionId: 'transaction-1',
      }],
    });

    const response = await previewRequest({ separator: ';', date: '0', amount: '1', payee: '2', description: '3' });

    expect(response.json()).toEqual({
      importId: 'import-1',
      currency: 'PLN',
      accountBalance: '110.50',
      reconciliation: null,
      rows: [{
        index: 0, date: '2026-11-03', amount: '-49.99', payee: 'Netflix', bankDescription: 'Card', status: 'MATCHES_COMMITMENT', issue: null,
        suggestedCategoryId: null, matchedCommitmentName: 'Netflix', matchedCategoryId: 'category-1',
      }],
    });
  });

  it('refuses a user with five open sessions before the file is read', async () => {
    mockedStatementOperations.assertStatementSessionCapacity.mockRejectedValue(new StatementImportError('STATEMENT_SESSION_LIMIT', 429));

    const response = await previewRequest({ separator: ';', date: '0', amount: '1', payee: '2' });

    expect(response.statusCode).toBe(429);
    expect(response.json().code).toBe('STATEMENT_SESSION_LIMIT');
    expect(mockedStatementOperations.previewStatementFile).not.toHaveBeenCalled();
  });
});

describe('statement confirm route', () => {
  const importId = '3f2b8c1e-5d4a-4b6c-9e7f-1a2b3c4d5e6f';

  async function confirmRequest(body: unknown) {
    const app = await buildApp({ logger: false, prismaClient: {} as PrismaClient, householdDatabaseClient: householdDatabase, authConfig });
    const authToken = signAccessToken(app, { sub: 'user-1', email: 'test@example.com', name: 'Test User', companies: [] });
    const response = await app.inject({
      method: 'POST',
      url: '/households/household-1/statement-imports/confirm',
      headers: { origin: 'http://localhost:3000' },
      cookies: { auth_token: authToken },
      payload: body as Record<string, unknown>,
    });
    await app.close();
    return response;
  }

  beforeEach(() => vi.clearAllMocks());

  it('passes selection and assignments to the service and strips undeclared response fields', async () => {
    mockedStatementOperations.confirmStatementFile.mockResolvedValue({
      importBatchId: importId, createdCount: 1, linkedCount: 0, skippedCount: 0, uncategorizedCount: 0,
      accountBalance: '80.00', periodStart: '2026-11-01', periodEnd: '2026-11-30', payee: 'Leaked',
    });

    const response = await confirmRequest({ importId, selection: [0], assignments: [{ index: 0, categoryId: null }] });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      importBatchId: importId, createdCount: 1, linkedCount: 0, skippedCount: 0, uncategorizedCount: 0,
      accountBalance: '80.00', periodStart: '2026-11-01', periodEnd: '2026-11-30',
    });
    expect(mockedStatementOperations.confirmStatementFile).toHaveBeenCalledWith(
      householdDatabase, 'household-1', 'user-1', importId, [0], [{ index: 0, categoryId: null }],
    );
  });

  it('strips unknown fields at body level and inside an assignment before the service sees them', async () => {
    mockedStatementOperations.confirmStatementFile.mockResolvedValue({ importBatchId: importId });

    await confirmRequest({ importId, selection: [0], extra: true, assignments: [{ index: 0, categoryId: 'category-1', extra: 1 }] });

    expect(mockedStatementOperations.confirmStatementFile).toHaveBeenCalledWith(
      householdDatabase, 'household-1', 'user-1', importId, [0], [{ index: 0, categoryId: 'category-1' }],
    );
  });

  it('maps a transaction timeout to IMPORT_TIMEOUT 503 and a missing record to IMPORT_EXPIRED 404 without leaking the database message', async () => {
    mockedStatementOperations.confirmStatementFile
      .mockRejectedValueOnce(Object.assign(new Error('Transaction already closed: internal details'), { code: 'P2028' }))
      .mockRejectedValueOnce(Object.assign(new Error('Record to update not found: internal details'), { code: 'P2025' }));

    const timeout = await confirmRequest({ importId, selection: [0] });
    const missing = await confirmRequest({ importId, selection: [0] });

    expect([timeout.statusCode, timeout.json().code]).toEqual([503, 'IMPORT_TIMEOUT']);
    expect([missing.statusCode, missing.json().code]).toEqual([404, 'IMPORT_EXPIRED']);
    expect(JSON.stringify([timeout.json(), missing.json()])).not.toContain('internal details');
  });

  it('answers 500 instead of crashing when the operation rejects with null', async () => {
    mockedStatementOperations.confirmStatementFile.mockRejectedValueOnce(null);

    expect((await confirmRequest({ importId, selection: [0] })).statusCode).toBe(500);
  });

  it('rejects more assignments than the row limit and an invalid index', async () => {
    const tooManyAssignments = await confirmRequest({
      importId, selection: [0], assignments: Array.from({ length: 1001 }, () => ({ index: 0, categoryId: null })),
    });
    const negativeIndex = await confirmRequest({ importId, selection: [0], assignments: [{ index: -1, categoryId: null }] });

    expect([tooManyAssignments.statusCode, negativeIndex.statusCode]).toEqual([400, 400]);
    expect(mockedStatementOperations.confirmStatementFile).not.toHaveBeenCalled();
  });
});

describe('statement rate limit', () => {
  const importId = '3f2b8c1e-5d4a-4b6c-9e7f-1a2b3c4d5e6f';

  beforeEach(() => {
    vi.clearAllMocks();
    mockedStatementOperations.statementAccount.mockResolvedValue({ currency: 'PLN' });
    mockedStatementOperations.assertStatementSessionCapacity.mockResolvedValue(undefined);
    mockedStatementOperations.confirmStatementFile.mockResolvedValue({ importBatchId: importId });
  });

  it('answers the 11th preview and the 21st confirm of one user in a minute with 429 RATE_LIMITED, and leaves another user alone', async () => {
    const app = await buildApp({ logger: false, prismaClient: {} as PrismaClient, householdDatabaseClient: householdDatabase, authConfig });
    const tokenOf = (userId: string) => signAccessToken(app, { sub: userId, email: `${userId}@example.com`, name: userId, companies: [] });
    const preview = (userId: string) => app.inject({
      method: 'POST',
      url: '/households/household-1/statement-imports/preview',
      headers: { origin: 'http://localhost:3000', 'content-type': `multipart/form-data; boundary=${boundary}` },
      cookies: { auth_token: tokenOf(userId) },
      payload: multipartCsv({ accountId: 'account-1', separator: ';' }, 'Data operacji;Kwota;Kontrahent;Opis\r\n2026-11-03;-49,99;Netflix;Card'),
    });
    const confirm = (userId: string) => app.inject({
      method: 'POST',
      url: '/households/household-1/statement-imports/confirm',
      headers: { origin: 'http://localhost:3000' },
      cookies: { auth_token: tokenOf(userId) },
      payload: { importId, selection: [0] },
    });

    const previewStatuses: number[] = [];
    for (let attempt = 0; attempt < 11; attempt++) previewStatuses.push((await preview('user-1')).statusCode);
    const confirmStatuses: number[] = [];
    for (let attempt = 0; attempt < 21; attempt++) confirmStatuses.push((await confirm('user-1')).statusCode);
    const limited = await preview('user-1');
    const otherUser = await preview('user-2');
    await app.close();

    expect(previewStatuses.slice(0, 10).every((status) => status === 200)).toBe(true);
    expect(previewStatuses[10]).toBe(429);
    expect(confirmStatuses.slice(0, 20).every((status) => status === 200)).toBe(true);
    expect(confirmStatuses[20]).toBe(429);
    expect(limited.json()).toMatchObject({ statusCode: 429, code: 'RATE_LIMITED' });
    expect(otherUser.statusCode).toBe(200);
  });
});

describe('ledger filters route', () => {
  it('rejects uncategorized together with categoryId and a malformed importBatchId', async () => {
    const app = await buildApp({ logger: false, prismaClient: {} as PrismaClient, householdDatabaseClient: householdDatabase, authConfig });
    const authToken = signAccessToken(app, { sub: 'user-1', email: 'test@example.com', name: 'Test User', companies: [] });
    const get = (query: string) => app.inject({ method: 'GET', url: `/households/household-1/transactions${query}`, cookies: { auth_token: authToken } });

    const conflicting = await get('?categoryId=category-1&uncategorized=true');
    const malformed = await get('?importBatchId=not-a-uuid');
    await app.close();

    expect([conflicting.statusCode, malformed.statusCode]).toEqual([400, 400]);
  });
});

describe('recent statement imports route', () => {
  async function recentRequest(query: string) {
    const app = await buildApp({ logger: false, prismaClient: {} as PrismaClient, householdDatabaseClient: householdDatabase, authConfig });
    const authToken = signAccessToken(app, { sub: 'user-1', email: 'test@example.com', name: 'Test User', companies: [] });
    const response = await app.inject({
      method: 'GET',
      url: `/households/household-1/statement-imports${query}`,
      cookies: { auth_token: authToken },
    });
    await app.close();
    return response;
  }

  beforeEach(() => vi.clearAllMocks());

  it('uses limit 5 by default and returns only the declared fields', async () => {
    mockedStatementOperations.listRecentStatementImports.mockResolvedValue([{
      importId: 'import-1', accountId: 'account-1', confirmedAt: '2026-11-25T10:12:00.000Z', periodStart: '2026-11-01', periodEnd: '2026-11-30',
      rowCount: 46, createdCount: 41, linkedCount: 3, uncategorizedCount: 5, userId: 'user-1', selectionDigest: 'secret',
    }]);

    const response = await recentRequest('');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      data: [{
        importId: 'import-1', accountId: 'account-1', confirmedAt: '2026-11-25T10:12:00.000Z', periodStart: '2026-11-01', periodEnd: '2026-11-30',
        rowCount: 46, createdCount: 41, linkedCount: 3, uncategorizedCount: 5,
      }],
    });
    expect(mockedStatementOperations.listRecentStatementImports).toHaveBeenCalledWith(householdDatabase, 'household-1', 'user-1', 5);
  });

  it('rejects a limit below 1 or above 20', async () => {
    const zero = await recentRequest('?limit=0');
    const twentyOne = await recentRequest('?limit=21');

    expect([zero.statusCode, twentyOne.statusCode]).toEqual([400, 400]);
    expect(mockedStatementOperations.listRecentStatementImports).not.toHaveBeenCalled();
  });
});
