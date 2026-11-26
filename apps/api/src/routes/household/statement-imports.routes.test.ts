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
