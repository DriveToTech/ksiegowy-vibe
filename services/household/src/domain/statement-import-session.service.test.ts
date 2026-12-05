import { createHash } from 'node:crypto';
import { Builder } from 'builder-pattern';
import { describe, expect, it, vi } from 'vitest';

import { Prisma, type PrismaClient } from '../generated/client/index.js';
import {
  assertStatementSessionCapacity,
  confirmStatementFile,
  deleteExpiredStatementImports,
  listRecentStatementImports,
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
      existing: [
        { date: new Date('2026-11-02'), amount: new Prisma.Decimal('-10.00'), payee: 'Bakery' },
        { date: new Date('2026-11-01'), amount: new Prisma.Decimal('-6.00'), payee: 'Cafe' },
      ],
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
        sourceRow({ date: '2026-11-01', amount: '-6.00', payee: 'Cafe' }),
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
        { ...base, index: 6, date: '2026-11-01', amount: '-6.00', payee: 'Cafe', status: 'ALREADY_IN_LEDGER', issue: 'POSSIBLE_DUPLICATE' },
      ],
    });
    const storedRows = database.statementImport.create.mock.calls[0]![0].data.rows;
    expect(storedRows.map((row) => [row.index, row.matchedTransactionId])).toEqual([
      [0, null], [1, null], [2, 'transaction-1'], [3, null], [4, null], [5, null], [6, null],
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
    expect(sqlParts.join('?')).toContain('"accountId" = ANY(?::text[])');
    expect(sqlParts.join('?')).toContain('lower(btrim(payee))');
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

interface StoredRow {
  index: number;
  date: string;
  amount: string;
  payee: string;
  bankDescription: string | null;
  issue: 'INVALID_ROW' | 'POSSIBLE_DUPLICATE' | null;
  status?: string;
  suggestedCategoryId: string | null;
  matchedTransactionId: string | null;
  matchedCommitmentName: string | null;
  matchedCategoryId: string | null;
}

const storedRow = (overrides: Partial<StoredRow>): StoredRow => ({
  ...Builder<StoredRow>()
    .index(0).date('2026-11-03').amount('-49.99').payee('Netflix').bankDescription(null).issue(null).status('NEEDS_CATEGORY')
    .suggestedCategoryId(null).matchedTransactionId(null).matchedCommitmentName(null).matchedCategoryId(null).build(),
  ...overrides,
});

const v2Digest = (selection: number[], assignments: [number, string | null][]) =>
  createHash('sha256').update(JSON.stringify(['v2', selection, assignments])).digest('hex');

interface ConfirmOverrides {
  rows?: StoredRow[] | null;
  session?: Record<string, unknown>;
  categories?: { id: string }[];
  mergeCount?: number;
  mergeCounts?: number[];
  finalUpdateCount?: number;
  candidates?: ReturnType<typeof netflixTransaction>[];
  existing?: { date: Date; amount: Prisma.Decimal; payee: string }[];
  accountAccessible?: boolean;
  sessionMissing?: boolean;
}

function createConfirmDatabase(overrides: ConfirmOverrides = {}) {
  const session = {
    id: 'import-1', householdId: 'household-1', userId: 'user-1', accountId: 'account-1', expiresAt: new Date(Date.now() + 60_000),
    rows: overrides.rows === undefined ? [] : overrides.rows, selectionDigest: null, createdCount: null, linkedCount: null,
    uncategorizedCount: null, rowCount: null, periodStart: null, periodEnd: null, confirmedAt: null, ...overrides.session,
  };
  const database = {
    householdAccount: {
      findFirst: vi.fn(async () => ({ household: { currency: 'PLN' }, openingBalance: new Prisma.Decimal('100.00') })),
      findMany: vi.fn(async () => overrides.accountAccessible === false ? [] : [{ id: 'account-1' }]),
    },
    householdCategory: { findMany: vi.fn(async (..._query: unknown[]) => overrides.categories ?? []) },
    householdTransaction: {
      findMany: vi.fn(async (query: { where: { commitmentId?: unknown } }) =>
        query.where.commitmentId ? overrides.candidates ?? [] : overrides.existing ?? []),
      updateMany: vi.fn(async (..._query: unknown[]) => ({ count: overrides.mergeCounts?.shift() ?? overrides.mergeCount ?? 1 })),
      createMany: vi.fn(async (query: { data: unknown[] }) => ({ count: query.data.length })),
      aggregate: vi.fn(async () => ({ _sum: { amount: new Prisma.Decimal('-20.00') } })),
    },
    statementImport: {
      findFirst: vi.fn(async (..._query: unknown[]) => overrides.sessionMissing ? null : session),
      updateMany: vi.fn(async (..._query: unknown[]) => ({ count: overrides.finalUpdateCount ?? 1 })),
    },
    $queryRaw: vi.fn(async () => []),
    $transaction: vi.fn(async (callback: (client: unknown) => unknown, _options?: unknown) => callback(database)),
  };
  return database;
}

describe('confirmStatementFile()', () => {
  const rows = [
    storedRow({ index: 0, status: 'NEW', suggestedCategoryId: 'category-food', payee: 'Cafe', amount: '-5.00', date: '2026-11-01' }),
    storedRow({ index: 1, status: 'RULE', suggestedCategoryId: 'category-fuel', payee: 'Shell', amount: '-30.00', date: '2026-11-02' }),
    storedRow({ index: 2, status: 'MATCHES_COMMITMENT', matchedTransactionId: 'transaction-1', matchedCommitmentName: 'Netflix', bankDescription: 'Card', date: '2026-11-03' }),
    storedRow({ index: 3, status: 'NEEDS_CATEGORY', payee: 'Unknown', amount: '-7.00', date: '2026-11-30' }),
    storedRow({ index: 4, status: 'NEW', payee: 'Skipped', amount: '-1.00', date: '2026-11-15' }),
  ];
  const confirm = (database: unknown, selection: number[], assignments?: { index: number; categoryId: string | null }[]) =>
    confirmStatementFile(database as PrismaClient, 'household-1', 'user-1', 'import-1', selection, assignments);

  it('creates, merges and assigns rows, then stores a receipt without personal data', async () => {
    const database = createConfirmDatabase({
      rows,
      categories: [{ id: 'category-other' }, { id: 'category-subscriptions' }, { id: 'category-food' }, { id: 'category-fuel' }],
    });

    const result = await confirm(database, [0, 1, 2, 3], [
      { index: 0, categoryId: 'category-other' },
      { index: 2, categoryId: 'category-subscriptions' },
    ]);

    expect(result).toEqual({
      importBatchId: 'import-1', createdCount: 3, linkedCount: 1, skippedCount: 1, uncategorizedCount: 1,
      accountBalance: '80.00', periodStart: '2026-11-01', periodEnd: '2026-11-30',
    });
    expect(database.householdCategory.findMany).toHaveBeenCalledWith({
      where: { householdId: 'household-1', id: { in: ['category-other', 'category-subscriptions', 'category-food', 'category-fuel'] } },
      select: { id: true },
    });
    expect(database.householdTransaction.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'transaction-1', householdId: 'household-1', accountId: 'account-1', importBatchId: null, commitmentId: { not: null },
        amount: new Prisma.Decimal('-49.99'), categoryId: null,
      },
      data: { bankDescription: 'Card', importBatchId: 'import-1', categoryId: 'category-subscriptions', categorizationSource: 'MANUAL' },
    });
    expect(database.householdTransaction.createMany).toHaveBeenCalledWith({
      data: [
        { householdId: 'household-1', accountId: 'account-1', date: new Date('2026-11-01'), amount: '-5.00', payee: 'Cafe', bankDescription: null,
          categoryId: 'category-other', categorizationSource: 'MANUAL', importBatchId: 'import-1' },
        { householdId: 'household-1', accountId: 'account-1', date: new Date('2026-11-02'), amount: '-30.00', payee: 'Shell', bankDescription: null,
          categoryId: 'category-fuel', categorizationSource: 'IMPORT', importBatchId: 'import-1' },
        { householdId: 'household-1', accountId: 'account-1', date: new Date('2026-11-30'), amount: '-7.00', payee: 'Unknown', bankDescription: null,
          categoryId: null, categorizationSource: 'IMPORT', importBatchId: 'import-1' },
      ],
    });
    expect(database.statementImport.updateMany).toHaveBeenCalledWith({
      where: { id: 'import-1', householdId: 'household-1', userId: 'user-1', confirmedAt: null },
      data: {
        rows: Prisma.DbNull, selectionDigest: v2Digest([0, 1, 2, 3], [[0, 'category-other'], [2, 'category-subscriptions']]),
        createdCount: 3, linkedCount: 1, uncategorizedCount: 1, rowCount: 5,
        periodStart: new Date('2026-11-01'), periodEnd: new Date('2026-11-30'),
        confirmedAt: expect.any(Date), expiresAt: expect.any(Date),
      },
    });
    expect(database.$transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 15_000 });
    expect(database.statementImport.findFirst).toHaveBeenCalledWith({ where: { id: 'import-1', householdId: 'household-1', userId: 'user-1' } });
  });

  it('fails with IMPORT_EXPIRED when the session was confirmed or removed between the read and the final update', async () => {
    const database = createConfirmDatabase({ rows, finalUpdateCount: 0 });

    await expect(confirm(database, [0])).rejects.toMatchObject({ code: 'IMPORT_EXPIRED', statusCode: 404 });
  });

  it('does not count a commitment transaction pinned by an unselected row as a new duplicate', async () => {
    const pinnedRows = [
      storedRow({ index: 0, status: 'MATCHES_COMMITMENT', matchedTransactionId: 'transaction-1', date: '2026-11-03' }),
      storedRow({ index: 1, status: 'NEW', date: '2026-11-04' }),
    ];
    const database = createConfirmDatabase({ rows: pinnedRows });

    await confirm(database, [1]);

    const candidateQuery = database.householdTransaction.findMany.mock.calls.find(([query]) => query.where.commitmentId)![0] as { where: { id: unknown } };
    expect(candidateQuery.where.id).toEqual({ notIn: ['transaction-1'] });
  });

  it('rejects more merge rows than the cap before any write', async () => {
    const mergeRows = Array.from({ length: 201 }, (_, index) => storedRow({ index, status: 'MATCHES_COMMITMENT', matchedTransactionId: `transaction-${index}` }));
    const database = createConfirmDatabase({ rows: mergeRows });

    await expect(confirm(database, mergeRows.map((row) => row.index))).rejects.toMatchObject({ code: 'INVALID_SELECTION' });
    expect(database.householdTransaction.updateMany).not.toHaveBeenCalled();
  });

  it('returns ACCOUNT_NOT_FOUND before looking up any category when the account is no longer visible', async () => {
    const database = createConfirmDatabase({ rows, accountAccessible: false, categories: [] });

    await expect(confirm(database, [0], [{ index: 0, categoryId: 'foreign-category' }])).rejects.toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
    expect(database.householdCategory.findMany).not.toHaveBeenCalled();
  });

  it('rejects a merge row that has no pinned transaction', async () => {
    const database = createConfirmDatabase({ rows: [storedRow({ index: 0, status: 'MATCHES_COMMITMENT', matchedTransactionId: null })] });

    await expect(confirm(database, [0])).rejects.toMatchObject({ code: 'INVALID_SELECTION' });
  });

  it('rejects the whole confirm when the second of two merges touches no row', async () => {
    const mergeRows = [
      storedRow({ index: 0, status: 'MATCHES_COMMITMENT', matchedTransactionId: 'transaction-1' }),
      storedRow({ index: 1, status: 'MATCHES_COMMITMENT', matchedTransactionId: 'transaction-2' }),
      storedRow({ index: 2, status: 'NEW' }),
    ];
    const database = createConfirmDatabase({ rows: mergeRows, mergeCounts: [1, 0] });

    await expect(confirm(database, [0, 1, 2])).rejects.toMatchObject({ code: 'COMMITMENT_MATCH_STALE', statusCode: 409 });
    expect(database.householdTransaction.createMany).not.toHaveBeenCalled();
    expect(database.statementImport.updateMany).not.toHaveBeenCalled();
  });

  it('stores an assignment equal to the suggestion, and a null assignment, as IMPORT', async () => {
    const database = createConfirmDatabase({ rows, categories: [{ id: 'category-food' }, { id: 'category-fuel' }] });

    const result = await confirm(database, [0, 1], [{ index: 0, categoryId: 'category-food' }, { index: 1, categoryId: null }]);

    const created = database.householdTransaction.createMany.mock.calls[0]![0].data as { categoryId: string | null; categorizationSource: string }[];
    expect(created.map((row) => [row.categoryId, row.categorizationSource])).toEqual([['category-food', 'IMPORT'], [null, 'IMPORT']]);
    expect(result.uncategorizedCount).toBe(1);
  });

  it('stores a suggestion whose category was deleted since the preview as null and counts it', async () => {
    const database = createConfirmDatabase({ rows, categories: [] });

    const result = await confirm(database, [0]);

    const created = database.householdTransaction.createMany.mock.calls[0]![0].data as { categoryId: string | null }[];
    expect(created.map((row) => row.categoryId)).toEqual([null]);
    expect(result.uncategorizedCount).toBe(1);
  });

  it('returns CATEGORY_NOT_FOUND for a category of another household, the same as for a missing id', async () => {
    const database = createConfirmDatabase({ rows, categories: [] });

    await expect(confirm(database, [0], [{ index: 0, categoryId: 'foreign-category' }]))
      .rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND', statusCode: 404, message: 'CATEGORY_NOT_FOUND' });
    expect(database.householdTransaction.createMany).not.toHaveBeenCalled();
  });

  it('rejects an assignment on a merge row whose commitment transaction already has a category, or a null assignment', async () => {
    const mergeRows = [storedRow({ index: 0, status: 'MATCHES_COMMITMENT', matchedTransactionId: 'transaction-1', matchedCategoryId: 'category-existing' })];
    const database = createConfirmDatabase({ rows: mergeRows, categories: [{ id: 'category-subscriptions' }] });

    await expect(confirm(database, [0], [{ index: 0, categoryId: 'category-subscriptions' }])).rejects.toMatchObject({ code: 'INVALID_SELECTION' });
    await expect(confirm(createConfirmDatabase({ rows: mergeRows }), [0], [{ index: 0, categoryId: null }])).rejects.toMatchObject({ code: 'INVALID_SELECTION' });
    expect(database.householdTransaction.updateMany).not.toHaveBeenCalled();
  });

  it('merges without touching the category when the commitment transaction has one and no assignment is sent', async () => {
    const mergeRows = [storedRow({ index: 0, status: 'MATCHES_COMMITMENT', matchedTransactionId: 'transaction-1', matchedCategoryId: 'category-existing', bankDescription: 'Card' })];
    const database = createConfirmDatabase({ rows: mergeRows });

    const result = await confirm(database, [0]);

    expect(database.householdTransaction.updateMany).toHaveBeenCalledWith({
      where: { id: 'transaction-1', householdId: 'household-1', accountId: 'account-1', importBatchId: null, commitmentId: { not: null }, amount: new Prisma.Decimal('-49.99') },
      data: { bankDescription: 'Card', importBatchId: 'import-1' },
    });
    expect(database.householdTransaction.createMany).not.toHaveBeenCalled();
    expect(result).toMatchObject({ createdCount: 0, linkedCount: 1, uncategorizedCount: 0 });
  });

  it('counts a merged row without any category as uncategorised', async () => {
    const mergeRows = [storedRow({ index: 0, status: 'MATCHES_COMMITMENT', matchedTransactionId: 'transaction-1' })];

    const result = await confirm(createConfirmDatabase({ rows: mergeRows }), [0]);

    expect(result.uncategorizedCount).toBe(1);
  });

  it.each([0, 2])('fails with COMMITMENT_MATCH_STALE and writes nothing else when the pinned update touches %s rows', async (count) => {
    const mergeRows = [storedRow({ index: 0, status: 'MATCHES_COMMITMENT', matchedTransactionId: 'transaction-1' })];
    const database = createConfirmDatabase({ rows: mergeRows, mergeCount: count });

    await expect(confirm(database, [0])).rejects.toMatchObject({ code: 'COMMITMENT_MATCH_STALE', statusCode: 409 });
    expect(database.householdTransaction.createMany).not.toHaveBeenCalled();
    expect(database.statementImport.updateMany).not.toHaveBeenCalled();
  });

  it('rejects duplicate selection, unknown or INVALID rows, and assignments outside the selection or repeated', async () => {
    const invalidRows = [...rows, storedRow({ index: 5, status: 'INVALID', issue: 'INVALID_ROW' })];
    const attempt = (selection: number[], assignments: { index: number; categoryId: string | null }[] = []) =>
      confirm(createConfirmDatabase({ rows: invalidRows, categories: [{ id: 'category-other' }] }), selection, assignments);

    await expect(attempt([0, 0])).rejects.toMatchObject({ code: 'INVALID_SELECTION' });
    await expect(attempt([99])).rejects.toMatchObject({ code: 'INVALID_SELECTION' });
    await expect(attempt([5])).rejects.toMatchObject({ code: 'INVALID_SELECTION' });
    await expect(attempt([0], [{ index: 1, categoryId: 'category-other' }])).rejects.toMatchObject({ code: 'INVALID_SELECTION' });
    await expect(attempt([0], [{ index: 0, categoryId: 'category-other' }, { index: 0, categoryId: null }])).rejects.toMatchObject({ code: 'INVALID_SELECTION' });
  });

  it('returns NEW_DUPLICATES when a row to create now matches a ledger row or an unclaimed commitment transaction', async () => {
    const ledgerDatabase = createConfirmDatabase({
      rows: [storedRow({ index: 0, status: 'NEW', payee: 'Cafe', amount: '-5.00', date: '2026-11-01' })],
      existing: [{ date: new Date('2026-11-01'), amount: new Prisma.Decimal('-5.00'), payee: 'Cafe' }],
    });
    await expect(confirm(ledgerDatabase, [0])).rejects.toMatchObject({ code: 'NEW_DUPLICATES', statusCode: 409 });

    const commitmentDatabase = createConfirmDatabase({
      rows: [storedRow({ index: 0, status: 'NEW', date: '2026-11-04' })],
      candidates: [netflixTransaction('2026-11-03')],
    });
    await expect(confirm(commitmentDatabase, [0])).rejects.toMatchObject({ code: 'NEW_DUPLICATES', statusCode: 409 });
    expect(commitmentDatabase.householdTransaction.createMany).not.toHaveBeenCalled();
  });

  it('allows a row the user selected although the preview marked it ALREADY_IN_LEDGER', async () => {
    const database = createConfirmDatabase({
      rows: [storedRow({ index: 0, status: 'ALREADY_IN_LEDGER', issue: 'POSSIBLE_DUPLICATE', payee: 'Cafe', amount: '-5.00', date: '2026-11-01' })],
      existing: [{ date: new Date('2026-11-01'), amount: new Prisma.Decimal('-5.00'), payee: 'Cafe' }],
    });

    await expect(confirm(database, [0])).resolves.toMatchObject({ createdCount: 1 });
  });

  it('returns IMPORT_EXPIRED for an unknown, foreign or expired session', async () => {
    await expect(confirm(createConfirmDatabase({ rows, sessionMissing: true }), [0]))
      .rejects.toMatchObject({ code: 'IMPORT_EXPIRED', statusCode: 404 });
    await expect(confirm(createConfirmDatabase({ rows, session: { expiresAt: new Date(Date.now() - 1000) } }), [0]))
      .rejects.toMatchObject({ code: 'IMPORT_EXPIRED', statusCode: 404 });
  });

  it('returns IMPORT_EXPIRED for rows previewed before statuses existed and writes nothing', async () => {
    const database = createConfirmDatabase({ rows: [storedRow({ index: 0, status: undefined })] });

    await expect(confirm(database, [0])).rejects.toMatchObject({ code: 'IMPORT_EXPIRED', statusCode: 404 });
    expect(database.householdTransaction.createMany).not.toHaveBeenCalled();
  });

  it('replays the stored receipt with a live balance and no writes when the v2 digest matches', async () => {
    const receipt = {
      createdCount: 3, linkedCount: 1, uncategorizedCount: 1, rowCount: 5, rows: null,
      periodStart: new Date('2026-11-01'), periodEnd: new Date('2026-11-30'), selectionDigest: v2Digest([0, 1], [[0, null]]),
    };
    const database = createConfirmDatabase({ rows: null, session: receipt });

    const result = await confirm(database, [1, 0], [{ index: 0, categoryId: null }]);

    expect(result).toEqual({
      importBatchId: 'import-1', createdCount: 3, linkedCount: 1, skippedCount: 1, uncategorizedCount: 1,
      accountBalance: '80.00', periodStart: '2026-11-01', periodEnd: '2026-11-30',
    });
    expect(database.householdTransaction.createMany).not.toHaveBeenCalled();
    expect(database.householdTransaction.updateMany).not.toHaveBeenCalled();
    expect(database.statementImport.updateMany).not.toHaveBeenCalled();
    expect(database.householdCategory.findMany).not.toHaveBeenCalled();
  });

  it('returns IMPORT_CONFLICT for a replay with another assignment and ACCOUNT_NOT_FOUND after losing access', async () => {
    const receipt = { createdCount: 3, linkedCount: 1, uncategorizedCount: 1, rowCount: 5, rows: null, selectionDigest: v2Digest([0], []) };

    await expect(confirm(createConfirmDatabase({ rows: null, session: receipt }), [0], [{ index: 0, categoryId: 'category-other' }]))
      .rejects.toMatchObject({ code: 'IMPORT_CONFLICT', statusCode: 409 });
    await expect(confirm(createConfirmDatabase({ rows: null, session: receipt, accountAccessible: false }), [0]))
      .rejects.toMatchObject({ code: 'ACCOUNT_NOT_FOUND', statusCode: 404 });
  });

  it('replays a legacy receipt with the old digest and refuses a legacy replay that sends assignments', async () => {
    const legacyDigest = createHash('sha256').update(JSON.stringify([0, 1])).digest('hex');
    const receipt = { createdCount: 2, rowCount: null, linkedCount: null, uncategorizedCount: null, rows: null, selectionDigest: legacyDigest };

    await expect(confirm(createConfirmDatabase({ rows: null, session: receipt }), [1, 0]))
      .resolves.toEqual({ importBatchId: 'import-1', createdCount: 2, accountBalance: '80.00' });
    await expect(confirm(createConfirmDatabase({ rows: null, session: receipt }), [0, 1], [{ index: 0, categoryId: null }]))
      .rejects.toMatchObject({ code: 'IMPORT_CONFLICT' });
  });
});

describe('listRecentStatementImports()', () => {
  it('lists only confirmed sessions on visible accounts, newest first, without the user or digest', async () => {
    const database = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]) },
      statementImport: {
        findMany: vi.fn(async (..._query: unknown[]) => [{
          id: 'import-1', accountId: 'account-1', confirmedAt: new Date('2026-11-25T10:12:00.000Z'),
          periodStart: new Date('2026-11-01'), periodEnd: new Date('2026-11-30'),
          rowCount: 46, createdCount: 41, linkedCount: 3, uncategorizedCount: 5,
        }]),
      },
    };

    const result = await listRecentStatementImports(database as unknown as PrismaClient, 'household-1', 'user-1', 5);

    expect(database.statementImport.findMany).toHaveBeenCalledWith({
      where: { householdId: 'household-1', accountId: { in: ['account-1'] }, confirmedAt: { not: null }, rowCount: { not: null } },
      orderBy: [{ confirmedAt: 'desc' }, { id: 'desc' }],
      take: 5,
      select: {
        id: true, accountId: true, confirmedAt: true, periodStart: true, periodEnd: true,
        rowCount: true, createdCount: true, linkedCount: true, uncategorizedCount: true,
      },
    });
    expect(result).toEqual([{
      importId: 'import-1', accountId: 'account-1', confirmedAt: '2026-11-25T10:12:00.000Z',
      periodStart: '2026-11-01', periodEnd: '2026-11-30', rowCount: 46, createdCount: 41, linkedCount: 3, uncategorizedCount: 5,
    }]);
  });
});

describe('deleteExpiredStatementImports()', () => {
  it('deletes unconfirmed expired sessions and receipts confirmed over 24 months ago, in two deletes', async () => {
    const now = new Date('2026-11-26T12:00:00.000Z');
    const database = { statementImport: { deleteMany: vi.fn(async (..._query: unknown[]) => ({ count: 0 })) } };

    await deleteExpiredStatementImports(database as unknown as PrismaClient, now);

    expect(database.statementImport.deleteMany).toHaveBeenCalledTimes(2);
    expect(database.statementImport.deleteMany).toHaveBeenCalledWith({ where: { confirmedAt: null, expiresAt: { lte: now } } });
    expect(database.statementImport.deleteMany).toHaveBeenCalledWith({ where: { confirmedAt: { lte: new Date('2024-11-26T12:00:00.000Z') } } });
  });
});
