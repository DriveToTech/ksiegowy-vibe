import { type PrismaClient } from '../generated/client/index.js';
import { describe, expect, it, vi } from 'vitest';

import {
  calculateMoneySummary,
  getMonthlyInOutSummary
} from './household-money-summary.service.js';

describe('getMonthlyInOutSummary()', () => {
  it('buckets income and expense by month, with the anchor month as the last entry', async () => {
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]) },
      householdTransaction: {
        findMany: vi.fn(async () => [
          { amount: '1500.00', date: new Date('2026-08-03') },
          { amount: '-420.50', date: new Date('2026-08-10') },
          { amount: '-50.00', date: new Date('2026-07-15') }
        ])
      }
    } as unknown as PrismaClient;

    const result = await getMonthlyInOutSummary(prisma, 'household-1', 'user-1', 2, '2026-08');

    expect(result).toEqual([
      { month: '2026-07', income: '0.00', expense: '50.00' },
      { month: '2026-08', income: '1500.00', expense: '420.50' }
    ]);
  });

  it('returns an empty array without querying transactions when no accounts are visible', async () => {
    const findMany = vi.fn();
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => []) },
      householdTransaction: { findMany }
    } as unknown as PrismaClient;

    const result = await getMonthlyInOutSummary(prisma, 'household-1', 'user-1');

    expect(result).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });
});

describe('calculateMoneySummary()', () => {
  it('derives money in/out, net worth, and savings rate from already-fetched accounts and monthly totals', () => {
    const accounts = [
      { balance: '8000.00' },
      { balance: '2000.00' }
    ] as unknown as Parameters<typeof calculateMoneySummary>[0];
    const monthlyInOut = [
      { month: '2026-07', income: '4000.00', expense: '3000.00' },
      { month: '2026-08', income: '5000.00', expense: '3800.00' }
    ];

    const result = calculateMoneySummary(accounts, monthlyInOut);

    expect(result).toEqual({
      moneyIn: '5000.00',
      moneyOut: '3800.00',
      netWorth: '10000.00',
      netWorthChangePercent: '13.64',
      savingsRatePercent: '24.00',
      savingsAmountThisMonth: '1200.00'
    });
  });

  it('returns zeroed rates instead of dividing by zero when there is no income or prior net worth', () => {
    const accounts = [{ balance: '0.00' }] as unknown as Parameters<typeof calculateMoneySummary>[0];
    const monthlyInOut = [{ month: '2026-08', income: '0.00', expense: '0.00' }];

    const result = calculateMoneySummary(accounts, monthlyInOut);

    expect(result.netWorthChangePercent).toBe('0.00');
    expect(result.savingsRatePercent).toBe('0.00');
  });
});
