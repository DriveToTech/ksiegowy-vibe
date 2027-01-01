import { Prisma, type PrismaClient } from '../generated/client/index.js';
import { describe, expect, it, vi } from 'vitest';
import { createGoal, createGoalMovement, getGoalDetail, GoalServiceError, setGoalStatus, updateGoal, type CreateGoalInput, type CreateGoalMovementInput, type UpdateGoalInput } from './goal.service.js';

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
});

describe('createGoal() validation', () => {
  it.each<[Partial<CreateGoalInput>, string, string]>([
    [{ name: '  ' }, 'VALIDATION_ERROR', 'name is required'],
    [{ name: 'n'.repeat(161) }, 'VALIDATION_ERROR', 'name must be at most 160 characters'],
    [{ accountId: 'account-hidden' }, 'ACCOUNT_NOT_FOUND', 'Account was not found or is not visible'],
    [{ targetAmount: '1.001' }, 'VALIDATION_ERROR', 'targetAmount must be a decimal amount with at most two decimal places'],
    [{ targetAmount: '1'.repeat(65) }, 'VALIDATION_ERROR', 'targetAmount is too long'],
    [{ targetDate: '2026-02-30' }, 'VALIDATION_ERROR', 'targetDate must be a valid YYYY-MM-DD date'],
    [{ kind: 'ONGOING', targetDate: undefined }, 'VALIDATION_ERROR', 'ONGOING goals require positive targetAmount and monthlyAmount and no targetDate'],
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

describe('createGoalMovement() rejections and replay', () => {
  const movementInput: CreateGoalMovementInput = {
    householdId: 'household-1', userId: 'user-1', goalId: 'goal-1', accountId: fundingAccount.id, direction: 'ADD', amount: '20.00', effectiveDate: '2026-08-29', idempotencyKey: 'operation-9'
  };
  const movementPrisma = (goalOverride: Record<string, unknown>, counterparty: unknown = fundingAccount) => {
    const currentAmount = (goalOverride.currentAmount as Prisma.Decimal | undefined) ?? baseGoal.currentAmount;
    const transactionClient = {
      goalMovement: { findUnique: vi.fn(async () => null), aggregate: vi.fn(async () => ({ _sum: { amount: currentAmount } })) },
      goal: { findFirst: vi.fn(async () => ({ ...baseGoal, ...goalOverride })) },
      householdAccount: { findFirst: vi.fn(async () => counterparty) },
      householdTransaction: { aggregate: vi.fn(async () => ({ _sum: { amount: new Prisma.Decimal('0.00') } })), findFirst: vi.fn(async () => null) }
    };
    return {
      householdAccount: { findMany: visibleAccounts },
      $transaction: vi.fn(async (callback: (client: typeof transactionClient) => Promise<unknown>) => callback(transactionClient))
    } as unknown as PrismaClient;
  };

  it.each<[Record<string, unknown>, Partial<CreateGoalMovementInput>, string, string]>([
    [{ status: 'ARCHIVED' }, {}, 'GOAL_INVALID_STATE', 'Archived goals are read-only'],
    [{ status: 'COMPLETED' }, {}, 'GOAL_INVALID_STATE', 'Completed goals cannot accept positive movements'],
    [{ targetAmount: new Prisma.Decimal('0.00') }, {}, 'GOAL_TARGET_EXCEEDED', 'The goal has no remaining target headroom'],
    [{ targetAmount: new Prisma.Decimal('10.00') }, {}, 'GOAL_TARGET_EXCEEDED', 'The movement would exceed the goal target'],
    [{}, { direction: 'WITHDRAW' }, 'GOAL_BALANCE_INSUFFICIENT', 'The goal balance is insufficient'],
    [{ currentAmount: new Prisma.Decimal('50.00') }, { direction: 'WITHDRAW' }, 'GOAL_BALANCE_INSUFFICIENT', 'The goal account does not have enough available funds'],
    [{}, { sourceTransactionId: 'expense-1' }, 'VALIDATION_ERROR', 'The source transaction is invalid'],
    [{}, { sourceTransactionId: 'expense-1', sourceTransactionAccountId: 'account-hidden' }, 'ACCOUNT_NOT_FOUND', 'Source transaction account was not found or is not visible']
  ])('rejects %#', async (goalOverride, override, code, message) => {
    await expect(createGoalMovement(movementPrisma(goalOverride), { ...movementInput, ...override })).rejects.toMatchObject({ code, message });
  });

  it('rejects the goal account as its own funding account', async () => {
    await expect(createGoalMovement(movementPrisma({}, account), movementInput)).rejects.toMatchObject({ code: 'VALIDATION_ERROR', message: 'Funding and goal accounts must be different' });
  });

  it.each(['PAUSED', 'COMPLETED'])('skips an automated movement on a %s goal', async (status) => {
    await expect(createGoalMovement(movementPrisma({ status }), { ...movementInput, source: 'AUTOMATION' })).resolves.toBeNull();
  });

  it.each<[Partial<CreateGoalMovementInput>, string, string]>([
    [{ accountId: 'account-hidden' }, 'ACCOUNT_NOT_FOUND', 'Account was not found or is not visible'],
    [{ amount: '0' }, 'VALIDATION_ERROR', 'amount must be greater than zero'],
    [{ idempotencyKey: ' ' }, 'VALIDATION_ERROR', 'idempotencyKey is required'],
    [{ note: 'n'.repeat(501) }, 'VALIDATION_ERROR', 'note must be at most 500 characters']
  ])('validates input %#', async (override, code, message) => {
    await expect(createGoalMovement(movementPrisma({}), { ...movementInput, ...override })).rejects.toMatchObject({ code, message });
  });

  const storedMovement = {
    id: 'movement-9', householdId: 'household-1', goalId: 'goal-1', amount: new Prisma.Decimal('20.00'), source: 'MANUAL', effectiveDate: new Date('2026-08-29'), note: null,
    automationRuleId: null, sourceTransactionId: null, calculationWindowStart: null, calculationWindowEnd: null, goal: { accountId: account.id },
    transactions: [{ accountId: fundingAccount.id, amount: new Prisma.Decimal('-20.00') }, { accountId: account.id, amount: new Prisma.Decimal('20.00') }]
  };

  it('replays the stored movement after a concurrent unique conflict', async () => {
    const prisma = {
      householdAccount: { findMany: visibleAccounts },
      goalMovement: { findUnique: vi.fn(async () => storedMovement) },
      $transaction: vi.fn(async () => Promise.reject(Object.assign(new Error('unique'), { code: 'P2002' })))
    } as unknown as PrismaClient;

    await expect(createGoalMovement(prisma, movementInput)).resolves.toEqual({
      movement: storedMovement, sourceTransaction: storedMovement.transactions[0], goalTransaction: storedMovement.transactions[1], replayed: true
    });
  });

  it('rethrows the serialization conflict after three retries', async () => {
    const conflict = Object.assign(new Error('serialization failure'), { code: 'P2034' });
    const transaction = vi.fn(async () => Promise.reject(conflict));
    const prisma = { householdAccount: { findMany: visibleAccounts }, $transaction: transaction } as unknown as PrismaClient;

    await expect(createGoalMovement(prisma, movementInput)).rejects.toBe(conflict);
    expect(transaction).toHaveBeenCalledTimes(4);
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
  });
});

describe('createGoalMovement()', () => {
  it('creates linked ledger legs and completes a one-off goal atomically at its target', async () => {
    const movementCreate = vi.fn(async (arguments_: { data: Record<string, unknown> }) => ({
      id: 'movement-1', ...arguments_.data, createdAt: new Date('2026-08-29T10:00:00.000Z')
    }));
    const transactionCreate = vi.fn(async (arguments_: { data: Record<string, unknown> }) => ({
      id: arguments_.data.accountId === fundingAccount.id ? 'source-1' : 'goal-leg-1', ...arguments_.data,
      categoryId: null, bankDescription: null, tag: null, isRecurring: false, commitmentId: null, categorizationSource: 'MANUAL', importBatchId: null,
      createdAt: new Date('2026-08-29T10:00:00.000Z'), updatedAt: new Date('2026-08-29T10:00:00.000Z')
    }));
    const transactionClient = {
      goalMovement: { findUnique: vi.fn(async () => null), aggregate: vi.fn(async () => ({ _sum: { amount: new Prisma.Decimal('0.00') } })), create: movementCreate },
      goal: { findFirst: vi.fn(async () => baseGoal), update: vi.fn(async () => baseGoal) },
      householdAccount: { findFirst: vi.fn(async () => fundingAccount) },
      householdTransaction: {
        aggregate: vi.fn(async ({ where }: { where: { accountId: string } }) => ({ _sum: { amount: where.accountId === fundingAccount.id ? new Prisma.Decimal('100.00') : new Prisma.Decimal('0.00') } })),
        create: transactionCreate
      }
    };
    const prisma = {
      householdAccount: { findMany: visibleAccounts },
      $transaction: vi.fn(async (callback: (client: typeof transactionClient) => Promise<unknown>) => callback(transactionClient))
    } as unknown as PrismaClient;
    const input: CreateGoalMovementInput = {
      householdId: 'household-1', userId: 'user-1', goalId: 'goal-1', accountId: fundingAccount.id, direction: 'ADD', amount: '100.00', effectiveDate: '2026-08-29', idempotencyKey: 'operation-1'
    };

    const result = await createGoalMovement(prisma, input);

    expect(result?.replayed).toBe(false);
    expect(movementCreate.mock.calls[0]?.[0].data).toEqual(expect.objectContaining({ amount: new Prisma.Decimal('100.00'), balanceAfter: new Prisma.Decimal('100.00'), source: 'MANUAL' }));
    expect(transactionCreate.mock.calls[0]?.[0].data).toEqual(expect.objectContaining({ accountId: fundingAccount.id, amount: new Prisma.Decimal('-100.00') }));
    expect(transactionCreate.mock.calls[1]?.[0].data).toEqual(expect.objectContaining({ accountId: account.id, amount: new Prisma.Decimal('100.00') }));
    expect(transactionClient.goal.update).toHaveBeenCalledWith({ where: { id: 'goal-1' }, data: { currentAmount: new Prisma.Decimal('100.00'), status: 'COMPLETED' } });
  });

  it('rejects an add when the source account cannot fund it', async () => {
    const transactionClient = {
      goalMovement: { findUnique: vi.fn(async () => null), aggregate: vi.fn(async () => ({ _sum: { amount: new Prisma.Decimal('0.00') } })), create: vi.fn() },
      goal: { findFirst: vi.fn(async () => baseGoal) },
      householdAccount: { findFirst: vi.fn(async () => fundingAccount) },
        householdTransaction: { aggregate: vi.fn(async () => ({ _sum: { amount: new Prisma.Decimal('-90.00') } })) }
    };
    const prisma = {
      householdAccount: { findMany: visibleAccounts },
      $transaction: vi.fn(async (callback: (client: typeof transactionClient) => Promise<unknown>) => callback(transactionClient))
    } as unknown as PrismaClient;

    await expect(createGoalMovement(prisma, {
      householdId: 'household-1', userId: 'user-1', goalId: 'goal-1', accountId: fundingAccount.id, direction: 'ADD', amount: '20.00', effectiveDate: '2026-08-29', idempotencyKey: 'operation-2'
    })).rejects.toMatchObject({ code: 'SOURCE_ACCOUNT_FUNDS_INSUFFICIENT' });
  });

  it('replays the existing result for the same operation and rejects a different payload', async () => {
    const existingMovement = {
      id: 'movement-1', householdId: 'household-1', goalId: 'goal-1', amount: new Prisma.Decimal('20.00'), source: 'MANUAL', effectiveDate: new Date('2026-08-29'), note: null,
      automationRuleId: null, sourceTransactionId: null, calculationWindowStart: null, calculationWindowEnd: null, balanceAfter: new Prisma.Decimal('20.00'),
      transferGroupId: 'transfer-1', idempotencyKey: 'operation-3', createdAt: new Date('2026-08-29T10:00:00.000Z'), goal: { accountId: account.id },
      transactions: [{ accountId: fundingAccount.id, amount: new Prisma.Decimal('-20.00') }, { accountId: account.id, amount: new Prisma.Decimal('20.00') }]
    };
    const findUnique = vi.fn(async () => existingMovement);
    const prisma = {
      householdAccount: { findMany: visibleAccounts },
      $transaction: vi.fn(async (callback: (client: { goalMovement: { findUnique: typeof findUnique } }) => Promise<unknown>) => callback({ goalMovement: { findUnique } }))
    } as unknown as PrismaClient;

    const replay = await createGoalMovement(prisma, {
      householdId: 'household-1', userId: 'user-1', goalId: 'goal-1', accountId: fundingAccount.id, direction: 'ADD', amount: '20.00', effectiveDate: '2026-08-29', idempotencyKey: 'operation-3'
    });
    expect(replay?.replayed).toBe(true);
    await expect(createGoalMovement(prisma, {
      householdId: 'household-1', userId: 'user-1', goalId: 'goal-1', accountId: fundingAccount.id, direction: 'ADD', amount: '21.00', effectiveDate: '2026-08-29', idempotencyKey: 'operation-3'
    })).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('retries a serializable conflict without changing the operation identity', async () => {
    const transactionClient = {
      goalMovement: {
        findUnique: vi.fn(async () => null),
        aggregate: vi.fn(async () => ({ _sum: { amount: new Prisma.Decimal('0.00') } })),
        create: vi.fn(async (arguments_: { data: Record<string, unknown> }) => ({ id: 'movement-retried', ...arguments_.data, createdAt: new Date('2026-08-29T10:00:00.000Z') }))
      },
      goal: { findFirst: vi.fn(async () => baseGoal), update: vi.fn(async () => baseGoal) },
      householdAccount: { findFirst: vi.fn(async () => fundingAccount) },
      householdTransaction: {
        aggregate: vi.fn(async () => ({ _sum: { amount: new Prisma.Decimal('100.00') } })),
        create: vi.fn(async (arguments_: { data: Record<string, unknown> }) => ({ id: 'transaction-retried', ...arguments_.data }))
      }
    };
    let transactionAttempt = 0;
    const serializableConflict = Object.assign(new Error('serialization failure'), { code: 'P2034' });
    const prisma = {
      householdAccount: { findMany: visibleAccounts },
      $transaction: vi.fn(async (callback: (client: typeof transactionClient) => Promise<unknown>) => {
        transactionAttempt += 1;
        if (transactionAttempt === 1) throw serializableConflict;
        return callback(transactionClient);
      })
    } as unknown as PrismaClient;

    const result = await createGoalMovement(prisma, {
      householdId: 'household-1', userId: 'user-1', goalId: 'goal-1', accountId: fundingAccount.id, direction: 'ADD', amount: '20.00', effectiveDate: '2026-08-29', idempotencyKey: 'retry-operation'
    });

    expect(result?.replayed).toBe(false);
    expect(transactionAttempt).toBe(2);
  });
});

describe('getGoalDetail()', () => {
  it('returns a stable reconciliation conflict instead of trusting a drifted currentAmount', async () => {
    const prisma = {
      householdMembership: { findUnique: vi.fn(async () => ({ householdId: 'household-1', userId: 'user-1' })) },
      householdAccount: { findMany: vi.fn(async () => [{ id: account.id }]) },
      goal: { findFirst: vi.fn(async () => ({ ...baseGoal, automationRules: [] })) },
      goalMovement: {
        findMany: vi.fn(async () => []),
        aggregate: vi.fn(async () => ({ _sum: { amount: new Prisma.Decimal('10.00') } }))
      },
      householdTransaction: { aggregate: vi.fn(async () => ({ _sum: { amount: new Prisma.Decimal('0.00') } })) }
    } as unknown as PrismaClient;

    await expect(getGoalDetail(prisma, 'household-1', 'user-1', 'goal-1')).rejects.toMatchObject({ code: 'GOAL_RECONCILIATION_CONFLICT' });
  });
});
