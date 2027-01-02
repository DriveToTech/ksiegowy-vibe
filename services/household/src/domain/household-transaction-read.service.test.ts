import { Prisma, type PrismaClient } from '../generated/client/index.js';
import { describe, expect, it, vi } from 'vitest';

import {
  getVisibleTransaction,
  listTransactions
} from './household-transaction-read.service.js';

describe('listTransactions()', () => {
  it('scopes the query to the accounts visible to the requesting user', async () => {
    const findMany = vi.fn(async () => []);
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-shared' }]) },
      householdTransaction: { findMany }
    } as unknown as PrismaClient;

    await listTransactions(prisma, 'household-1', 'user-1', { excludeTransfers: true });

    expect(findMany).toHaveBeenNthCalledWith(1, {
      where: {
        householdId: 'household-1',
        accountId: { in: ['account-shared'] },
        transferGroupId: null
      },
      orderBy: { date: 'desc' },
      take: 50,
      skip: 0
    });
    expect(findMany).toHaveBeenNthCalledWith(2, {
      where: {
        householdId: 'household-1',
        accountId: { in: ['account-shared'] },
        transferGroupId: null
      },
      select: { amount: true, transferGroupId: true }
    });
  });

  it('filters by import batch and uncategorised payments while keeping the visible account scope', async () => {
    const findMany = vi.fn(async () => []);
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-shared' }]) },
      householdTransaction: { findMany }
    } as unknown as PrismaClient;

    await listTransactions(prisma, 'household-1', 'user-1', { importBatchId: 'import-1', uncategorized: true });

    expect(findMany).toHaveBeenNthCalledWith(1, {
      where: { householdId: 'household-1', accountId: { in: ['account-shared'] }, importBatchId: 'import-1', categoryId: null },
      orderBy: { date: 'desc' },
      take: 50,
      skip: 0
    });
  });

  it('returns an empty page without querying transactions when no accounts are visible', async () => {
    const findMany = vi.fn();
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => []) },
      householdTransaction: { findMany }
    } as unknown as PrismaClient;

    const result = await listTransactions(prisma, 'household-1', 'user-1');

    expect(result).toEqual({ data: [], total: 0, page: 1, limit: 50, moneyIn: '0.00', moneyOut: '0.00' });
    expect(findMany).not.toHaveBeenCalled();
  });

  it('paginates using page and limit, and returns total/moneyIn/moneyOut across all matching transactions', async () => {
    const pageOfTransactions = [{ id: 'transaction-3', amount: '-25.00' }];
     const allMatchingAmounts = [{ amount: new Prisma.Decimal('100.00') }, { amount: new Prisma.Decimal('-25.00') }, { amount: new Prisma.Decimal('-15.50') }];
    const findMany = vi.fn(async (args: { select?: unknown }) => (args.select ? allMatchingAmounts : pageOfTransactions));
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-shared' }]) },
      householdTransaction: { findMany }
    } as unknown as PrismaClient;

    const result = await listTransactions(prisma, 'household-1', 'user-1', { page: 2, limit: 1 });

    expect(findMany).toHaveBeenNthCalledWith(1, {
      where: { householdId: 'household-1', accountId: { in: ['account-shared'] } },
      orderBy: { date: 'desc' },
      take: 1,
      skip: 1
    });
    expect(result).toEqual({
      data: pageOfTransactions,
      total: 3,
      page: 2,
      limit: 1,
      moneyIn: '100.00',
      moneyOut: '40.50'
    });
  });

  it('excludes transfer legs from moneyIn/moneyOut even when the rows themselves are not filtered out', async () => {
    const allMatchingAmounts = [
       { amount: new Prisma.Decimal('300.00'), transferGroupId: null },
       { amount: new Prisma.Decimal('-300.00'), transferGroupId: 'transfer-group-1' },
       { amount: new Prisma.Decimal('300.00'), transferGroupId: 'transfer-group-1' },
       { amount: new Prisma.Decimal('-120.50'), transferGroupId: null }
    ];
    const findMany = vi.fn(async (args: { select?: unknown }) => (args.select ? allMatchingAmounts : []));
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-shared' }]) },
      householdTransaction: { findMany }
    } as unknown as PrismaClient;

    const result = await listTransactions(prisma, 'household-1', 'user-1');

    expect(result.moneyIn).toBe('300.00');
    expect(result.moneyOut).toBe('120.50');
  });

  it('combines search, amount, date and direction filters', async () => {
    const findMany = vi.fn(async () => []);
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]) },
      householdTransaction: { findMany }
    } as unknown as PrismaClient;

    await listTransactions(prisma, 'household-1', 'user-1', { accountId: 'account-1', categoryId: 'category-1', tag: 'home', direction: 'out', dateFrom: '2026-08-01', dateTo: '2026-08-31', search: ' 12,5 ' });

    expect(findMany).toHaveBeenLastCalledWith({
      where: {
        householdId: 'household-1', accountId: 'account-1', categoryId: 'category-1', tag: 'home', amount: { lt: '0' },
        date: { gte: new Date('2026-08-01'), lte: new Date('2026-08-31') },
        OR: [
          { payee: { contains: '12,5', mode: 'insensitive' } }, { note: { contains: '12,5', mode: 'insensitive' } }, { bankDescription: { contains: '12,5', mode: 'insensitive' } },
          { amount: '12.5' }, { amount: '-12.5' }
        ]
      },
      select: { amount: true, transferGroupId: true }
    });
  });

  it('returns an empty page for a hidden account filter', async () => {
    const prisma = { householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]) } } as unknown as PrismaClient;

    await expect(listTransactions(prisma, 'household-1', 'user-1', { accountId: 'account-hidden' })).resolves.toEqual({ data: [], total: 0, page: 1, limit: 50, moneyIn: '0.00', moneyOut: '0.00' });
  });
});

describe('getVisibleTransaction()', () => {
  it.each([['account-1', true], ['account-hidden', false]])('returns a transaction of %s only when visible', async (accountId, visible) => {
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]) },
      householdTransaction: { findFirst: vi.fn(async () => ({ accountId })) }
    } as unknown as PrismaClient;

    await expect(getVisibleTransaction(prisma, 'household-1', 'user-1', 'transaction-1')).resolves.toEqual(visible ? { accountId } : null);
  });
});
