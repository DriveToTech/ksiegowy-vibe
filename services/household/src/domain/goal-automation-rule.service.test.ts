import { Builder } from 'builder-pattern';
import { Prisma, type PrismaClient } from '../generated/client/index.js';
import { describe, expect, it, vi } from 'vitest';
import { createGoalAutomationRule, deleteGoalAutomationRule, listGoalAutomationRules, updateGoalAutomationRule, type CreateGoalAutomationRuleInput } from './goal-automation-rule.service.js';

interface Account { id: string; type: string; visibility: string; ownerUserId: string | null }

const sharedAccount = (id: string) => Builder<Account>().id(id).type('CURRENT').visibility('SHARED').ownerUserId(null).build();
const visibleAccounts = async () => [sharedAccount('goal-account'), sharedAccount('funding-account'), sharedAccount('trigger-account')];
const goal = { id: 'goal-1', accountId: 'goal-account', status: 'ACTIVE', account: sharedAccount('goal-account') };
const fixedInput: CreateGoalAutomationRuleInput = {
  householdId: 'household-1', userId: 'user-1', goalId: 'goal-1', ruleType: 'FIXED_ON_DAY', fundingAccountId: 'funding-account', startsOn: '2026-08-01', fixedAmount: '25.00', dayOfMonth: 15
};
const storedRule = {
  id: 'rule-1', goalId: 'goal-1', ruleType: 'FIXED_ON_DAY', createdByUserId: 'user-1', fundingAccountId: 'funding-account', triggerAccountId: null, startsOn: new Date('2026-08-01'),
  isActive: true, fixedAmount: new Prisma.Decimal('25.00'), dayOfMonth: 15, percentage: null, incomeThreshold: null, roundUpToAmount: null, automationIdentity: 'series-1', goal
};

const rulePrisma = (goalAutomationRule: Record<string, unknown>, goalRow: unknown = goal) => ({
  householdMembership: { findUnique: vi.fn(async () => ({ userId: 'user-1' })), findMany: vi.fn(async () => [{ userId: 'user-1' }]) },
  householdAccount: { findMany: vi.fn(visibleAccounts) },
  goal: { findFirst: vi.fn(async () => goalRow) },
  goalAutomationRule
} as unknown as PrismaClient);

describe('createGoalAutomationRule()', () => {
  const goalAccount = {
    id: 'goal-account', householdId: 'household-1', name: 'Savings', type: 'SAVINGS', accountNumberMask: null, visibility: 'SHARED', ownerUserId: null,
    openingBalance: new Prisma.Decimal('0.00'), creditLimit: null, statementDay: null, createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01')
  };
  const fundingAccount = { ...goalAccount, id: 'funding-account', name: 'Current', type: 'CURRENT', openingBalance: new Prisma.Decimal('500.00') };
  const goal = {
    id: 'goal-1', householdId: 'household-1', accountId: goalAccount.id, name: 'Emergency fund', description: null, kind: 'ONE_OFF', status: 'ACTIVE',
    targetAmount: new Prisma.Decimal('10000.00'), currentAmount: new Prisma.Decimal('0.00'), targetDate: new Date('2026-12-31'), monthlyAmount: null,
    createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01'), account: goalAccount
  };

  it('stores fixed rule configuration with no trigger account', async () => {
    const create = vi.fn(async (arguments_: unknown) => arguments_);
    const prisma = {
      householdAccount: {
        findMany: vi.fn(async () => [fundingAccount]),
        findFirst: vi.fn(async () => fundingAccount)
      },
      householdMembership: { findUnique: vi.fn(async () => ({ householdId: 'household-1', userId: 'user-1' })) },
      goal: { findFirst: vi.fn(async () => goal) },
      goalAutomationRule: { findFirst: vi.fn(async () => null), create }
    } as unknown as PrismaClient;

    await createGoalAutomationRule(prisma, {
      householdId: 'household-1', userId: 'user-1', goalId: goal.id, ruleType: 'FIXED_ON_DAY', fundingAccountId: fundingAccount.id, startsOn: '2026-08-01', fixedAmount: '25.00', dayOfMonth: 15
    });

    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ ruleType: 'FIXED_ON_DAY', fixedAmount: new Prisma.Decimal('25.00'), dayOfMonth: 15, triggerAccountId: null, percentage: null, incomeThreshold: null, roundUpToAmount: null }) });
  });

  it('maps a database duplicate configuration error to a stable conflict', async () => {
    const duplicateError = Object.assign(new Error('duplicate'), { code: 'P2002' });
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [fundingAccount]), findFirst: vi.fn(async () => fundingAccount) },
      householdMembership: { findUnique: vi.fn(async () => ({ householdId: 'household-1', userId: 'user-1' })) },
      goal: { findFirst: vi.fn(async () => goal) },
      goalAutomationRule: { findFirst: vi.fn(async () => null), create: vi.fn(async () => Promise.reject(duplicateError)) }
    } as unknown as PrismaClient;

    await expect(createGoalAutomationRule(prisma, {
      householdId: 'household-1', userId: 'user-1', goalId: goal.id, ruleType: 'FIXED_ON_DAY', fundingAccountId: fundingAccount.id, startsOn: '2026-08-01', fixedAmount: '25.00', dayOfMonth: 15
    })).rejects.toMatchObject({ code: 'GOAL_RULE_CONFLICT' });
  });

  it.each<[Partial<CreateGoalAutomationRuleInput>, string, string]>([
    [{ startsOn: '2026-13-01' }, 'VALIDATION_ERROR', 'startsOn must be a valid YYYY-MM-DD date'],
    [{ fixedAmount: '-1' }, 'VALIDATION_ERROR', 'fixedAmount must be a decimal amount with at most two decimal places'],
    [{ dayOfMonth: 29 }, 'VALIDATION_ERROR', 'FIXED_ON_DAY requires positive fixedAmount, dayOfMonth from 1 to 28, and no trigger account'],
    [{ ruleType: 'PERCENT_OF_INCOME_OVER_THRESHOLD' }, 'VALIDATION_ERROR', 'PERCENT_OF_INCOME_OVER_THRESHOLD requires a trigger, percentage from 0 to 100, and non-negative incomeThreshold'],
    [{ ruleType: 'ROUND_UP' }, 'VALIDATION_ERROR', 'ROUND_UP requires a trigger account and positive roundUpToAmount'],
    [{ automationIdentity: ' ' }, 'VALIDATION_ERROR', 'automationIdentity must be between 1 and 128 characters'],
    [{ fundingAccountId: 'goal-account' }, 'VALIDATION_ERROR', 'Funding and goal accounts must be different'],
    [{ fundingAccountId: 'account-hidden' }, 'ACCOUNT_NOT_FOUND', 'Funding account was not found or is not visible'],
    [{ triggerAccountId: 'account-hidden' }, 'ACCOUNT_NOT_FOUND', 'Trigger account was not found or is not visible']
  ])('rejects %o', async (override, code, message) => {
    await expect(createGoalAutomationRule(rulePrisma({ findFirst: vi.fn(async () => null) }), { ...fixedInput, ...override })).rejects.toMatchObject({ code, message });
  });

  it('revives a deleted rule under its original series identity', async () => {
    const update = vi.fn(async () => storedRule);
    const prisma = rulePrisma({ findFirst: vi.fn(async () => ({ id: 'rule-1', goalId: 'goal-1', ruleType: 'FIXED_ON_DAY', automationIdentity: 'series-1' })), update });

    await createGoalAutomationRule(prisma, fixedInput);

    expect(update).toHaveBeenCalledWith({
      where: { id: 'rule-1' },
      data: {
        goalId: 'goal-1', ruleType: 'FIXED_ON_DAY', fundingAccountId: 'funding-account', triggerAccountId: null, createdByUserId: 'user-1', startsOn: new Date('2026-08-01'), isActive: true,
        fixedAmount: new Prisma.Decimal('25.00'), dayOfMonth: 15, percentage: null, incomeThreshold: null, roundUpToAmount: null,
        automationIdentity: 'series-1', deletedAt: null, roundUpCursorDate: null, roundUpCursorId: null
      }
    });
  });

  it('requires the series identity to recreate a differently configured deleted rule', async () => {
    const findFirst = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'rule-1' });

    await expect(createGoalAutomationRule(rulePrisma({ findFirst }), fixedInput))
      .rejects.toMatchObject({ code: 'GOAL_RULE_CONFLICT', message: 'Recreating a deleted automation requires its automationIdentity' });
  });

  it('rejects a series identity that belongs to another goal', async () => {
    const findFirst = vi.fn(async () => ({ id: 'rule-1', goalId: 'goal-other', ruleType: 'FIXED_ON_DAY' }));

    await expect(createGoalAutomationRule(rulePrisma({ findFirst }), { ...fixedInput, automationIdentity: 'series-1' }))
      .rejects.toMatchObject({ code: 'GOAL_RULE_CONFLICT', message: 'automationIdentity belongs to a different goal rule' });
  });
});

describe('listGoalAutomationRules()', () => {
  it('returns only rules created by current members, oldest first', async () => {
    const findMany = vi.fn(async () => [storedRule, { ...storedRule, id: 'rule-2', createdByUserId: 'user-gone' }]);

    await expect(listGoalAutomationRules(rulePrisma({ findMany }), 'household-1', 'user-1', 'goal-1')).resolves.toEqual([storedRule]);
    const ids = ['goal-account', 'funding-account', 'trigger-account'];
    expect(findMany).toHaveBeenCalledWith({
      where: { householdId: 'household-1', deletedAt: null, goal: { accountId: { in: ids } }, fundingAccountId: { in: ids }, OR: [{ triggerAccountId: null }, { triggerAccountId: { in: ids } }], goalId: 'goal-1' },
      orderBy: { createdAt: 'asc' }
    });
  });

  it('reports a missing goal', async () => {
    await expect(listGoalAutomationRules(rulePrisma({}, null), 'household-1', 'user-1', 'goal-1')).rejects.toMatchObject({ code: 'GOAL_NOT_FOUND', message: 'Goal was not found' });
  });
});

describe('updateGoalAutomationRule()', () => {
  it('keeps unspecified configuration and updates the rest', async () => {
    const update = vi.fn(async () => storedRule);
    const prisma = rulePrisma({ findFirst: vi.fn(async () => storedRule), update });

    await updateGoalAutomationRule(prisma, 'household-1', 'rule-1', { userId: 'user-1', isActive: false, fixedAmount: '30.00' }, 'goal-1');

    expect(update).toHaveBeenCalledWith({
      where: { id: 'rule-1' },
      data: {
        fundingAccountId: 'funding-account', triggerAccountId: null, startsOn: new Date('2026-08-01'), isActive: false,
        fixedAmount: new Prisma.Decimal('30.00'), dayOfMonth: 15, percentage: null, incomeThreshold: null, roundUpToAmount: null
      }
    });
  });

  it('maps a duplicate configuration to a conflict', async () => {
    const prisma = rulePrisma({ findFirst: vi.fn(async () => storedRule), update: vi.fn(async () => Promise.reject(Object.assign(new Error('duplicate'), { code: 'P2002' }))) });

    await expect(updateGoalAutomationRule(prisma, 'household-1', 'rule-1', { userId: 'user-1' }))
      .rejects.toMatchObject({ code: 'GOAL_RULE_CONFLICT', message: 'An active rule with the same configuration already exists' });
  });

  it('reports a rule of another goal as missing', async () => {
    const prisma = rulePrisma({ findFirst: vi.fn(async () => storedRule) });

    await expect(updateGoalAutomationRule(prisma, 'household-1', 'rule-1', { userId: 'user-1' }, 'goal-other')).rejects.toMatchObject({ message: 'Goal automation rule was not found' });
  });
});

describe('deleteGoalAutomationRule()', () => {
  it('keeps the rule as an inactive tombstone', async () => {
    const update = vi.fn(async () => storedRule);
    const prisma = rulePrisma({ findFirst: vi.fn(async () => storedRule), update });

    await deleteGoalAutomationRule(prisma, 'household-1', 'rule-1', 'user-1', 'goal-1');

    expect(update).toHaveBeenCalledWith({ where: { id: 'rule-1' }, data: { isActive: false, deletedAt: expect.any(Date), roundUpCursorDate: null, roundUpCursorId: null } });
  });

  it('keeps rules of an archived goal read-only', async () => {
    await expect(deleteGoalAutomationRule(rulePrisma({}, { id: 'goal-1', status: 'ARCHIVED' }), 'household-1', 'rule-1', 'user-1', 'goal-1'))
      .rejects.toMatchObject({ code: 'GOAL_INVALID_STATE', message: 'Archived goals are read-only' });
  });
});
