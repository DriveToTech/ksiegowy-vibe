import { Prisma, type PrismaClient } from '../generated/client/index.js';
import { describe, expect, it, vi } from 'vitest';
import { createGoal, setGoalStatus, updateGoal, type CreateGoalInput, type UpdateGoalInput } from './goal.service.js';
import { GoalServiceError } from './goal-service-error.js';

const account = {
  id: 'account-savings', householdId: 'household-1', name: 'Savings', type: 'SAVINGS', accountNumberMask: null,
  visibility: 'SHARED', ownerUserId: null, openingBalance: new Prisma.Decimal('0.00'), creditLimit: null, statementDay: null,
  createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01')
};

const fundingAccount = { ...account, id: 'account-current', name: 'Current', type: 'CURRENT', openingBalance: new Prisma.Decimal('100.00') };

const baseGoal = {
  id: 'goal-1', householdId: 'household-1', accountId: account.id, name: 'Emergency fund', description: null, kind: 'ONE_OFF', status: 'ACTIVE',
  targetAmount: new Prisma.Decimal('100.00'), currentAmount: new Prisma.Decimal('0.00'), targetDate: new Date('2026-12-31'), monthlyAmount: null,
  createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01'), account
};

const visibleAccounts = vi.fn(async () => [{ id: fundingAccount.id }, { id: account.id }]);

describe('createGoal()', () => {
  it('accepts a one-off goal with exactly one scheduling field', async () => {
    const create = vi.fn(async (arguments_: unknown) => arguments_);
    const prisma = {
      householdAccount: { findMany: visibleAccounts, findFirst: vi.fn(async () => account) },
      goal: { create }
    } as unknown as PrismaClient;

    await createGoal(prisma, {
      householdId: 'household-1', userId: 'user-1', accountId: account.id, name: 'Emergency fund', kind: 'ONE_OFF', targetAmount: '100.00', targetDate: '2026-12-31'
    });

    expect(create).toHaveBeenCalledWith({
      data: {
        householdId: 'household-1', accountId: account.id, name: 'Emergency fund', description: null, kind: 'ONE_OFF',
        targetAmount: new Prisma.Decimal('100.00'), currentAmount: new Prisma.Decimal('0'), targetDate: new Date('2026-12-31T00:00:00.000Z'), monthlyAmount: null
      }
    });
  });

  it('rejects a one-off goal when both scheduling fields are supplied', async () => {
    const prisma = {
      householdAccount: { findMany: visibleAccounts, findFirst: vi.fn(async () => account) },
      goal: { create: vi.fn() }
    } as unknown as PrismaClient;

    await expect(createGoal(prisma, {
      householdId: 'household-1', userId: 'user-1', accountId: account.id, name: 'Emergency fund', kind: 'ONE_OFF', targetAmount: '100.00', targetDate: '2026-12-31', monthlyAmount: '10.00'
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it.each<[Partial<CreateGoalInput>, string, string]>([
    [{ name: '  ' }, 'VALIDATION_ERROR', 'name is required'],
    [{ name: 'n'.repeat(161) }, 'VALIDATION_ERROR', 'name must be at most 160 characters'],
    [{ accountId: 'account-hidden' }, 'ACCOUNT_NOT_FOUND', 'Account was not found or is not visible'],
    [{ targetAmount: '1.001' }, 'VALIDATION_ERROR', 'targetAmount must be a decimal amount with at most two decimal places'],
    [{ targetAmount: '1'.repeat(65) }, 'VALIDATION_ERROR', 'targetAmount is too long'],
    [{ targetDate: '2026-02-30' }, 'VALIDATION_ERROR', 'targetDate must be a valid YYYY-MM-DD date'],
    [{ kind: 'ONGOING' }, 'VALIDATION_ERROR', 'ONGOING goals require positive targetAmount and monthlyAmount and no targetDate'],
    [{ kind: 'NO_CEILING' }, 'VALIDATION_ERROR', 'NO_CEILING goals require positive monthlyAmount and no targetAmount or targetDate']
  ])('rejects %o', async (override, code, message) => {
    const prisma = { householdAccount: { findMany: visibleAccounts, findFirst: vi.fn(async () => account) } } as unknown as PrismaClient;

    const failure = await createGoal(prisma, { householdId: 'household-1', userId: 'user-1', accountId: account.id, name: 'Fund', kind: 'ONE_OFF', targetAmount: '100.00', targetDate: '2026-12-31', ...override }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(GoalServiceError);
    expect(failure).toMatchObject({ code, message });
  });

  it('rejects a credit card account', async () => {
    const prisma = { householdAccount: { findMany: visibleAccounts, findFirst: vi.fn(async () => ({ ...account, type: 'CREDIT_CARD' })) } } as unknown as PrismaClient;

    await expect(createGoal(prisma, { householdId: 'household-1', userId: 'user-1', accountId: account.id, name: 'Fund', kind: 'NO_CEILING', monthlyAmount: '1' }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', message: 'Credit card accounts cannot fund or hold goals' });
  });
});

describe('updateGoal()', () => {
  const updatePrisma = (goalOverride: Record<string, unknown>, movementTotal: string, movementCount = 0) => {
    const update = vi.fn(async () => ({ id: 'goal-1' }));
    const prisma = {
      householdAccount: { findMany: visibleAccounts, findFirst: vi.fn(async () => fundingAccount) },
      goal: { findFirst: vi.fn(async () => ({ ...baseGoal, ...goalOverride })), update },
      goalMovement: { aggregate: vi.fn(async () => ({ _sum: { amount: new Prisma.Decimal(movementTotal) } })), count: vi.fn(async () => movementCount) }
    } as unknown as PrismaClient;
    return { prisma, update };
  };

  it('writes only the supplied fields', async () => {
    const { prisma, update } = updatePrisma({}, '0.00');

    await updateGoal(prisma, 'household-1', 'goal-1', { userId: 'user-1', name: ' New ', description: ' Note ', accountId: fundingAccount.id, targetDate: null, monthlyAmount: '5.00' });

    expect(update).toHaveBeenCalledWith({
      where: { id: 'goal-1' },
      data: { name: 'New', description: 'Note', account: { connect: { id: fundingAccount.id } }, targetDate: null, monthlyAmount: new Prisma.Decimal('5.00') }
    });
  });

  it.each<[Record<string, unknown>, string, number, Partial<UpdateGoalInput>, string]>([
    [{ status: 'ARCHIVED' }, '0.00', 0, { name: 'x' }, 'Archived goals are read-only'],
    [{}, '0.00', 1, { kind: 'ONGOING' }, 'Account and kind cannot change after the first movement'],
    [{ status: 'COMPLETED' }, '0.00', 0, { status: 'ACTIVE' }, 'A completed goal can be reactivated only by a withdrawal'],
    [{ currentAmount: new Prisma.Decimal('1.00') }, '1.00', 0, { status: 'ARCHIVED' }, 'A goal can be archived only with zero current amount'],
    [{}, '0.00', 0, { status: 'COMPLETED' }, 'Only a fully funded ONE_OFF goal can be completed']
  ])('rejects an invalid state change %#', async (goalOverride, movementTotal, movementCount, change, message) => {
    const { prisma, update } = updatePrisma(goalOverride, movementTotal, movementCount);

    await expect(updateGoal(prisma, 'household-1', 'goal-1', { userId: 'user-1', ...change })).rejects.toMatchObject({ code: 'GOAL_INVALID_STATE', message });
    expect(update).not.toHaveBeenCalled();
  });

  it('reports a missing goal when no account is visible', async () => {
    const prisma = { householdAccount: { findMany: vi.fn(async () => []) } } as unknown as PrismaClient;

    await expect(updateGoal(prisma, 'household-1', 'goal-1', { userId: 'user-1' })).rejects.toMatchObject({ code: 'GOAL_NOT_FOUND', message: 'Goal was not found' });
  });
});

describe('setGoalStatus()', () => {
  it('requires a status', async () => {
    await expect(setGoalStatus({} as unknown as PrismaClient, 'household-1', 'goal-1', 'user-1', undefined)).rejects.toMatchObject({ code: 'VALIDATION_ERROR', message: 'status is required' });
  });
});
