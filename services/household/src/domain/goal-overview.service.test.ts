import { Prisma, type PrismaClient } from '../generated/client/index.js';
import { describe, expect, it, vi } from 'vitest';
import { getGoalsOverview } from './goal-automation.service.js';

describe('getGoalsOverview()', () => {
  it('splits the average surplus of three completed months by monthly demand and forecasts fixed rules', async () => {
    const rule = { ruleType: 'FIXED_ON_DAY', createdByUserId: 'user-1', fundingAccountId: 'account-1', triggerAccountId: null, fixedAmount: new Prisma.Decimal('50.00') };
    const goal = {
      id: 'goal-1', accountId: 'account-1', status: 'ACTIVE', monthlyAmount: new Prisma.Decimal('400.00'), targetAmount: new Prisma.Decimal('100.00'), currentAmount: new Prisma.Decimal('0.00'),
      account: { openingBalance: new Prisma.Decimal('0.00') }, automationRules: [rule]
    };
    const findMany = vi.fn(async () => [
      { amount: new Prisma.Decimal('900.00'), date: new Date('2026-05-10') },
      { amount: new Prisma.Decimal('-300.00'), date: new Date('2026-07-31') }
    ]);
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]) },
      goal: { findMany: vi.fn(async () => [goal]) },
      householdTransaction: { findMany, groupBy: vi.fn(async () => []) },
      goalMovement: { groupBy: vi.fn(async () => []) },
      householdMembership: { findMany: vi.fn(async () => [{ userId: 'user-1' }]) }
    } as unknown as PrismaClient;

    const result = await getGoalsOverview(prisma, 'household-1', 'user-1', new Date('2026-08-29T12:00:00.000Z'));

    expect(result).toEqual({
      goals: [{ goal: { ...goal, activeRules: [rule], accountBalance: '0.00' }, monthlyDemand: '400.00', allocation: '200.00', shortfall: '200.00', forecastDate: '2026-10-29', forecastBasis: 'FIXED_RULES_ONLY', hasVariableRules: false }],
      averageMonthlySurplus: '200.00', availableForGoals: '200.00', scheduledMonthlyDemand: '400.00', fixedAutomationMonthlyDemand: '50.00',
      forecastBasis: 'FIXED_RULES_ONLY', hasVariableRules: false, lookbackMonths: ['2026-05', '2026-06', '2026-07']
    });
    expect(findMany).toHaveBeenCalledWith({
      where: { householdId: 'household-1', accountId: { in: ['account-1'] }, transferGroupId: null, date: { gte: new Date('2026-05-01'), lte: new Date('2026-07-31') } },
      select: { amount: true, date: true }
    });
  });
});
