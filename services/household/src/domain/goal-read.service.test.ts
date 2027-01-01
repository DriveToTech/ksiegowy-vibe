import { Builder } from 'builder-pattern';
import { Prisma, type PrismaClient } from '../generated/client/index.js';
import { describe, expect, it, vi } from 'vitest';
import { getGoalDetail, listGoals } from './goal.service.js';

interface GoalRow {
  id: string;
  accountId: string;
  currentAmount: Prisma.Decimal;
  account: { id: string; openingBalance: Prisma.Decimal };
  automationRules: Array<{ id: string; createdByUserId: string; fundingAccountId: string; triggerAccountId: string | null; isActive: boolean }>;
}

const goalRow = () => Builder<GoalRow>()
  .id('goal-1')
  .accountId('account-savings')
  .currentAmount(new Prisma.Decimal('10.00'))
  .account({ id: 'account-savings', openingBalance: new Prisma.Decimal('5.00') })
  .automationRules([
    { id: 'rule-member', createdByUserId: 'user-1', fundingAccountId: 'account-current', triggerAccountId: null, isActive: true },
    { id: 'rule-paused', createdByUserId: 'user-1', fundingAccountId: 'account-current', triggerAccountId: null, isActive: false },
    { id: 'rule-former-member', createdByUserId: 'user-gone', fundingAccountId: 'account-current', triggerAccountId: null, isActive: true }
  ])
  .build();

const visibleAccounts = async () => [{ id: 'account-current' }, { id: 'account-savings' }];
const sum = (amount: string) => ({ _sum: { amount: new Prisma.Decimal(amount) } });

describe('listGoals()', () => {
  it('returns nothing without querying goals when no account is visible', async () => {
    const findMany = vi.fn();
    const prisma = { householdAccount: { findMany: vi.fn(async () => []) }, goal: { findMany } } as unknown as PrismaClient;

    await expect(listGoals(prisma, 'household-1', 'user-1')).resolves.toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('adds account balances and keeps only rules created by current members', async () => {
    const goal = goalRow();
    const prisma = {
      householdAccount: { findMany: vi.fn(visibleAccounts) },
      goal: { findMany: vi.fn(async () => [goal]) },
      householdTransaction: { groupBy: vi.fn(async () => [{ accountId: 'account-savings', _sum: { amount: new Prisma.Decimal('20.00') } }]) },
      goalMovement: { groupBy: vi.fn(async () => [{ goalId: 'goal-1', _sum: { amount: new Prisma.Decimal('10.00') } }]) },
      householdMembership: { findMany: vi.fn(async () => [{ userId: 'user-1' }]) }
    } as unknown as PrismaClient;

    const result = await listGoals(prisma, 'household-1', 'user-1');

    expect(result).toEqual([{ ...goal, activeRules: goal.automationRules.slice(0, 2), accountBalance: '25.00' }]);
  });

  it('rejects a goal whose balance drifted from its movements', async () => {
    const prisma = {
      householdAccount: { findMany: vi.fn(visibleAccounts) },
      goal: { findMany: vi.fn(async () => [goalRow()]) },
      householdTransaction: { groupBy: vi.fn(async () => []) },
      goalMovement: { groupBy: vi.fn(async () => []) }
    } as unknown as PrismaClient;

    await expect(listGoals(prisma, 'household-1', 'user-1')).rejects.toMatchObject({ code: 'GOAL_RECONCILIATION_CONFLICT', message: 'Goal balance does not match its movement history' });
  });
});

describe('getGoalDetail()', () => {
  it('returns null for a non-member', async () => {
    const prisma = { householdMembership: { findUnique: vi.fn(async () => null) } } as unknown as PrismaClient;

    await expect(getGoalDetail(prisma, 'household-1', 'user-1', 'goal-1')).resolves.toBeNull();
  });

  it('returns active member rules, totals and at most 100 movements', async () => {
    const goal = goalRow();
    const movements = Array.from({ length: 101 }, (_, index) => ({ id: `movement-${index}` }));
    const findMany = vi.fn(async () => movements);
    const prisma = {
      householdMembership: { findUnique: vi.fn(async () => ({ userId: 'user-1' })), findMany: vi.fn(async () => [{ userId: 'user-1' }]) },
      householdAccount: { findMany: vi.fn(visibleAccounts) },
      goal: { findFirst: vi.fn(async () => goal) },
      goalMovement: { findMany, aggregate: vi.fn().mockResolvedValueOnce(sum('10.00')).mockResolvedValueOnce(sum('30.00')).mockResolvedValueOnce(sum('-20.00')) },
      householdTransaction: { aggregate: vi.fn(async () => sum('7.00')) }
    } as unknown as PrismaClient;

    const result = await getGoalDetail(prisma, 'household-1', 'user-1', 'goal-1');

    expect(result).toEqual({
      goal: { ...goal, activeRules: [goal.automationRules[0]], accountBalance: '12.00' },
      movements: movements.slice(0, 100),
      totals: { added: '30.00', withdrawn: '20.00' }
    });
    expect(findMany).toHaveBeenCalledWith({ where: { householdId: 'household-1', goalId: 'goal-1' }, orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], take: 101 });
  });
});
