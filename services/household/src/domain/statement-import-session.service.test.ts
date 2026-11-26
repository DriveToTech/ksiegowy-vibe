import { Builder } from 'builder-pattern';
import { describe, expect, it, vi } from 'vitest';

import { Prisma, type PrismaClient } from '../generated/client/index.js';
import {
  assertStatementSessionCapacity,
  previewStatementFile,
  type StatementSourceRow,
} from './statement-import-session.service.js';

const scope = { householdId: 'household-1', accountId: 'account-1', userId: 'user-1' };

const sourceRow = (overrides: Partial<StatementSourceRow>): StatementSourceRow => ({
  ...Builder<StatementSourceRow>().date('2026-11-03').amount('-49.99').payee('Netflix').bankDescription(null).build(),
  ...overrides,
});

const netflixTransaction = (date: string, categoryId: string | null = null) => ({
  id: 'transaction-1', date: new Date(date), amount: new Prisma.Decimal('-49.99'), categoryId, commitment: { name: 'Netflix' },
});

interface DatabaseOverrides {
  existing?: { date: Date; amount: Prisma.Decimal; payee: string }[];
  candidates?: ReturnType<typeof netflixTransaction>[];
  rules?: { matchType: 'EXACT' | 'SUBSTRING'; payeePattern: string; categoryId: string; createdAt: Date }[];
  history?: { payeeKey: string; categoryId: string }[];
  openSessions?: number;
  visibleAccounts?: { id: string }[];
}

function createDatabase(overrides: DatabaseOverrides = {}) {
  const database = {
    householdAccount: {
      findFirst: vi.fn(async () => ({ household: { currency: 'PLN' }, openingBalance: new Prisma.Decimal('100.00') })),
      findMany: vi.fn(async () => overrides.visibleAccounts ?? [{ id: 'account-1' }, { id: 'account-2' }]),
    },
    householdTransaction: {
      findMany: vi.fn(async (query: { where: { commitmentId?: unknown } }) =>
        query.where.commitmentId ? overrides.candidates ?? [] : overrides.existing ?? []),
      aggregate: vi.fn(async () => ({ _sum: { amount: new Prisma.Decimal('10.50') } })),
    },
    categorizationRule: { findMany: vi.fn(async () => overrides.rules ?? []) },
    statementImport: {
      deleteMany: vi.fn(async () => ({ count: 1 })),
      count: vi.fn(async () => overrides.openSessions ?? 0),
      create: vi.fn(async (_query: { data: { rows: { index: number; matchedTransactionId: string | null }[] } }) => ({ id: 'import-1' })),
    },
    $queryRaw: vi.fn(async (..._query: unknown[]) => overrides.history ?? []),
    $transaction: vi.fn(async (callback: (client: unknown) => unknown) => callback(database)),
  };
  return database;
}

describe('previewStatementFile()', () => {
  it('classifies every row with exactly one status and keeps the pinned match on the server only', async () => {
    const database = createDatabase({
      existing: [{ date: new Date('2026-11-02'), amount: new Prisma.Decimal('-10.00'), payee: 'Bakery' }],
      candidates: [netflixTransaction('2026-11-01', 'category-subscriptions')],
      rules: [{ matchType: 'EXACT', payeePattern: 'shell', categoryId: 'category-fuel', createdAt: new Date('2026-01-01') }],
      history: [{ payeeKey: 'cafe', categoryId: 'category-food' }],
    });

    const result = await previewStatementFile(database as unknown as PrismaClient, scope, {
      currency: 'PLN',
      openingBalance: '100.00',
      closingBalance: '90.00',
      rows: [
        sourceRow({ date: 'not a date' }),
        sourceRow({ date: '2026-11-02', amount: '-10.00', payee: 'Bakery' }),
        sourceRow({}),
        sourceRow({ date: '2026-11-04', amount: '-30.00', payee: 'Shell' }),
        sourceRow({ date: '2026-11-04', amount: '-5.00', payee: 'Cafe' }),
        sourceRow({ date: '2026-11-05', amount: '-7.00', payee: 'Unknown' }),
      ],
    });

    const base = { suggestedCategoryId: null, matchedCommitmentName: null, matchedCategoryId: null, bankDescription: null };
    expect(result).toEqual({
      importId: 'import-1',
      currency: 'PLN',
      accountBalance: '110.50',
      reconciliation: { openingBalance: '100.00', closingBalance: '90.00' },
      rows: [
        { ...base, index: 0, date: 'not a date', amount: '-49.99', payee: 'Netflix', status: 'INVALID', issue: 'INVALID_ROW' },
        { ...base, index: 1, date: '2026-11-02', amount: '-10.00', payee: 'Bakery', status: 'ALREADY_IN_LEDGER', issue: 'POSSIBLE_DUPLICATE' },
        { ...base, index: 2, date: '2026-11-03', amount: '-49.99', payee: 'Netflix', status: 'MATCHES_COMMITMENT', issue: null, matchedCommitmentName: 'Netflix', matchedCategoryId: 'category-subscriptions' },
        { ...base, index: 3, date: '2026-11-04', amount: '-30.00', payee: 'Shell', status: 'RULE', issue: null, suggestedCategoryId: 'category-fuel' },
        { ...base, index: 4, date: '2026-11-04', amount: '-5.00', payee: 'Cafe', status: 'NEW', issue: null, suggestedCategoryId: 'category-food' },
        { ...base, index: 5, date: '2026-11-05', amount: '-7.00', payee: 'Unknown', status: 'NEEDS_CATEGORY', issue: null },
      ],
    });
    const storedRows = database.statementImport.create.mock.calls[0]![0].data.rows;
    expect(storedRows.map((row) => [row.index, row.matchedTransactionId])).toEqual([
      [0, null], [1, null], [2, 'transaction-1'], [3, null], [4, null], [5, null],
    ]);
    expect(JSON.stringify(result)).not.toContain('transaction-1');
  });

  it('pairs one row to one commitment transaction, nearest date first and lowest index on a tie', async () => {
    const nearest = await previewStatementFile(createDatabase({ candidates: [netflixTransaction('2026-11-03')] }) as unknown as PrismaClient, scope, {
      currency: 'PLN',
      rows: [sourceRow({ date: '2026-11-05' }), sourceRow({ date: '2026-11-04' }), sourceRow({ date: '2026-11-01' }), sourceRow({ date: '2026-11-09' })],
    });
    expect(nearest.rows.map((row) => [row.index, row.status])).toEqual([
      [0, 'NEEDS_CATEGORY'], [1, 'MATCHES_COMMITMENT'], [2, 'NEEDS_CATEGORY'], [3, 'NEEDS_CATEGORY'],
    ]);

    const tied = await previewStatementFile(createDatabase({ candidates: [netflixTransaction('2026-11-03')] }) as unknown as PrismaClient, scope, {
      currency: 'PLN',
      rows: [sourceRow({ date: '2026-11-04' }), sourceRow({ date: '2026-11-02' })],
    });
    expect(tied.rows.map((row) => row.status)).toEqual(['MATCHES_COMMITMENT', 'NEEDS_CATEGORY']);
  });

  it('queries only automatic, not yet imported commitment transactions in one query', async () => {
    const database = createDatabase();

    await previewStatementFile(database as unknown as PrismaClient, scope, { currency: 'PLN', rows: [sourceRow({})] });

    expect(database.householdTransaction.findMany).toHaveBeenCalledWith({
      where: {
        householdId: 'household-1',
        accountId: 'account-1',
        commitmentId: { not: null },
        commitment: { isAutomatic: true },
        importBatchId: null,
        date: { gte: new Date('2026-10-29'), lte: new Date('2026-11-08') },
        amount: { in: ['-49.99'] },
      },
      select: { id: true, date: true, amount: true, categoryId: true, commitment: { select: { name: true } } },
    });
  });

  it('reads history only from visible accounts and falls back to NEEDS_CATEGORY without visible history', async () => {
    const database = createDatabase({ visibleAccounts: [{ id: 'account-1' }], history: [] });

    const result = await previewStatementFile(database as unknown as PrismaClient, scope, {
      currency: 'PLN',
      rows: [sourceRow({ payee: 'Private Shop' })],
    });

    const [sqlParts, householdId, visibleIds, payeeKeys] = database.$queryRaw.mock.calls[0] as [string[], string, string[], string[]];
    expect({ householdId, visibleIds, payeeKeys }).toEqual({ householdId: 'household-1', visibleIds: ['account-1'], payeeKeys: ['private shop'] });
    expect(sqlParts.join('?')).toContain(`"categorizationSource" = 'MANUAL'`);
    expect(result.rows[0]).toMatchObject({ status: 'NEEDS_CATEGORY', suggestedCategoryId: null });
  });

  it('returns a null reconciliation when the statement has no balances', async () => {
    const result = await previewStatementFile(createDatabase() as unknown as PrismaClient, scope, { currency: 'PLN', rows: [sourceRow({})] });

    expect(result.reconciliation).toBeNull();
  });

  it('rejects a statement in another currency and writes nothing', async () => {
    const database = createDatabase();

    await expect(previewStatementFile(database as unknown as PrismaClient, scope, { currency: 'EUR', rows: [sourceRow({})] }))
      .rejects.toThrow('CURRENCY_MISMATCH');
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('replaces the earlier unconfirmed session of the same user and account before counting and creating', async () => {
    const database = createDatabase();

    await previewStatementFile(database as unknown as PrismaClient, scope, { currency: 'PLN', rows: [sourceRow({})] });

    expect(database.statementImport.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', householdId: 'household-1', accountId: 'account-1', confirmedAt: null, createdCount: null },
    });
    expect(database.statementImport.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(database.statementImport.count.mock.invocationCallOrder[0]!);
    expect(database.statementImport.count.mock.invocationCallOrder[0]).toBeLessThan(database.statementImport.create.mock.invocationCallOrder[0]!);
  });

  it('fails with STATEMENT_SESSION_LIMIT inside the transaction when five other sessions are open', async () => {
    const database = createDatabase({ openSessions: 5 });

    await expect(previewStatementFile(database as unknown as PrismaClient, scope, { currency: 'PLN', rows: [sourceRow({})] }))
      .rejects.toMatchObject({ code: 'STATEMENT_SESSION_LIMIT', statusCode: 429 });
    expect(database.statementImport.create).not.toHaveBeenCalled();
  });
});

describe('assertStatementSessionCapacity()', () => {
  it('counts the open unconfirmed sessions of the user on other accounts only', async () => {
    const database = createDatabase({ openSessions: 4 });

    await expect(assertStatementSessionCapacity(database as unknown as PrismaClient, 'user-1', 'account-1')).resolves.toBeUndefined();

    expect(database.statementImport.count).toHaveBeenCalledWith({
      where: { userId: 'user-1', accountId: { not: 'account-1' }, confirmedAt: null, createdCount: null, expiresAt: { gt: expect.any(Date) } },
    });
  });

  it('refuses a sixth open session before any file is read', async () => {
    const database = createDatabase({ openSessions: 5 });

    await expect(assertStatementSessionCapacity(database as unknown as PrismaClient, 'user-1', 'account-1'))
      .rejects.toMatchObject({ code: 'STATEMENT_SESSION_LIMIT', statusCode: 429 });
  });
});
