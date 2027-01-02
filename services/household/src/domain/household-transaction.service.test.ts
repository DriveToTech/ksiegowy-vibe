import { Prisma, type PrismaClient } from '../generated/client/index.js';
import { describe, expect, it, vi } from 'vitest';

import {
  createTransaction,
  createTransfer,
  deleteTransaction,
  HouseholdTransactionServiceError,
  recategorizeTransaction,
  updateTransaction
} from './household-transaction.service.js';

describe('createTransaction()', () => {
  it('applies a matching categorization rule when no categoryId is given', async () => {
    const create = vi.fn(async (args: unknown) => args);
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]), findFirst: vi.fn(async () => ({ id: 'account-1' })) },
      categorizationRule: {
        findMany: vi.fn(async () => [
          { id: 'rule-1', matchType: 'EXACT', payeePattern: 'Netflix', categoryId: 'category-entertainment', createdAt: new Date() }
        ])
      },
      householdCategory: { findFirst: vi.fn(async () => ({ id: 'category-entertainment' })) },
      householdTransaction: { create }
    } as unknown as PrismaClient;

    await createTransaction(prisma, {
      householdId: 'household-1',
      userId: 'user-1',
      accountId: 'account-1',
      payee: 'Netflix',
      amount: '-49.99',
      date: '2026-08-01'
    });

    expect(create).toHaveBeenCalledWith({
      data: {
        householdId: 'household-1',
        accountId: 'account-1',
        categoryId: 'category-entertainment',
        payee: 'Netflix',
         payerUserId: 'user-1',
        bankDescription: null,
        amount: '-49.99',
        date: new Date('2026-08-01'),
        tag: null,
        note: null,
        isRecurring: false,
        categorizationSource: 'RULE',
        importBatchId: null
      }
    });
  });

  it('leaves the transaction uncategorized when no rule matches and no categoryId is given', async () => {
    const create = vi.fn(async (args: { data: { categoryId: string | null; categorizationSource: string } }) => args);
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]), findFirst: vi.fn(async () => ({ id: 'account-1' })) },
      categorizationRule: { findMany: vi.fn(async () => []) },
      householdTransaction: { create }
    } as unknown as PrismaClient;

    await createTransaction(prisma, {
      householdId: 'household-1',
      userId: 'user-1',
      accountId: 'account-1',
      payee: 'Unknown Shop',
      amount: '-10.00',
      date: '2026-08-01'
    });

    expect(create.mock.calls[0]![0].data.categoryId).toBeNull();
    expect(create.mock.calls[0]![0].data.categorizationSource).toBe('MANUAL');
  });

  it('throws when the account does not belong to the household', async () => {
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => []) }
    } as unknown as PrismaClient;

    await expect(
      createTransaction(prisma, { householdId: 'household-1', userId: 'user-1', accountId: 'account-other', payee: 'Shop', amount: '-5.00', date: '2026-08-01' })
    ).rejects.toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
  });

  it('rejects a category from another household before creating the transaction', async () => {
    const create = vi.fn();
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]) },
      householdCategory: { findFirst: vi.fn(async () => null) },
      householdTransaction: { create }
    } as unknown as PrismaClient;

    await expect(createTransaction(prisma, {
      householdId: 'household-1', userId: 'user-1', accountId: 'account-1', payee: 'Shop', amount: '-5.00', date: '2026-08-01', categoryId: 'category-other-household'
    })).rejects.toMatchObject({ code: 'CATEGORY_NOT_FOUND' });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('createTransfer()', () => {
  it('creates two linked rows sharing a transferGroupId: negative on the source, positive on the destination', async () => {
    const householdTransactionCreate = vi.fn((args: { data: { accountId: string } }) => args.data);
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-current' }, { id: 'account-savings' }]) },
      householdTransaction: { create: householdTransactionCreate },
      $transaction: vi.fn(async (operations: unknown[]) => operations)
    } as unknown as PrismaClient;

    const [source, destination] = await createTransfer(prisma, {
      householdId: 'household-1',
      userId: 'user-1',
      fromAccountId: 'account-current',
      toAccountId: 'account-savings',
      amount: '200.00',
      date: '2026-08-01'
    });

    expect(source).toEqual(
      expect.objectContaining({ accountId: 'account-current', amount: new Prisma.Decimal('-200'), payee: 'Transfer' })
    );
    expect(destination).toEqual(
      expect.objectContaining({ accountId: 'account-savings', amount: new Prisma.Decimal('200'), payee: 'Transfer' })
    );
    expect(source.transferGroupId).toBe(destination.transferGroupId);
  });

  it('throws when the source and destination accounts are the same', async () => {
    const prisma = {} as unknown as PrismaClient;

    await expect(
      createTransfer(prisma, {
        householdId: 'household-1',
        userId: 'user-1',
        fromAccountId: 'account-current',
        toAccountId: 'account-current',
        amount: '200.00',
        date: '2026-08-01'
      })
    ).rejects.toThrow('Transfer source and destination accounts must be different');
  });

  it.each([['abc', 'amount must be a valid decimal amount'], ['0', 'amount must be greater than zero']])('rejects %s', async (amount, message) => {
    const prisma = { householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }, { id: 'account-2' }]) } } as unknown as PrismaClient;

    await expect(createTransfer(prisma, { householdId: 'household-1', userId: 'user-1', fromAccountId: 'account-1', toAccountId: 'account-2', amount, date: '2026-08-01' }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', message });
  });
});

describe('recategorizeTransaction()', () => {
  it('updates the category without creating a rule when applyToFutureFromPayee is not set', async () => {
    const ruleCreate = vi.fn();
    const prisma = {
      householdTransaction: {
        findFirst: vi.fn(async () => ({ id: 'transaction-1', accountId: 'account-1', payee: 'Netflix', goalMovementId: null })),
        update: vi.fn(async () => ({ id: 'transaction-1', categoryId: 'category-entertainment' }))
      },
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]) },
      householdCategory: { findFirst: vi.fn(async () => ({ id: 'category-entertainment' })) },
      categorizationRule: { create: ruleCreate }
    } as unknown as PrismaClient;

     await recategorizeTransaction(prisma, 'household-1', 'transaction-1', 'user-1', { categoryId: 'category-entertainment' });

    expect(ruleCreate).not.toHaveBeenCalled();
  });

  it('creates an EXACT rule for the transaction payee when applyToFutureFromPayee is set', async () => {
    const ruleCreate = vi.fn(async () => ({ id: 'rule-1' }));
    const prisma = {
      householdTransaction: {
        findFirst: vi.fn(async () => ({ id: 'transaction-1', accountId: 'account-1', payee: 'Netflix', goalMovementId: null })),
        update: vi.fn(async () => ({ id: 'transaction-1', categoryId: 'category-entertainment' }))
      },
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]) },
      householdCategory: { findFirst: vi.fn(async () => ({ id: 'category-entertainment' })) },
      categorizationRule: { create: ruleCreate }
    } as unknown as PrismaClient;

     await recategorizeTransaction(prisma, 'household-1', 'transaction-1', 'user-1', {
      categoryId: 'category-entertainment',
      applyToFutureFromPayee: true
    });

    expect(ruleCreate).toHaveBeenCalledWith({
      data: { householdId: 'household-1', matchType: 'EXACT', payeePattern: 'Netflix', categoryId: 'category-entertainment' }
    });
  });
});

describe('deleteTransaction()', () => {
  it('deletes both legs of a transfer when the transaction is part of one', async () => {
    const deleteMany = vi.fn(async () => ({ count: 2 }));
    const deleteOne = vi.fn();
    const prisma = {
      householdTransaction: {
        findFirst: vi.fn(async () => ({ id: 'transaction-1', accountId: 'account-1', transferGroupId: 'transfer-group-1', goalMovementId: null })),
        findMany: vi.fn(async () => [{ accountId: 'account-1', goalMovementId: null }, { accountId: 'account-2', goalMovementId: null }]),
        deleteMany,
        delete: deleteOne
      },
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }, { id: 'account-2' }]) },
      goalMovement: { findFirst: vi.fn(async () => null) }
    } as unknown as PrismaClient;

    await deleteTransaction(prisma, 'household-1', 'transaction-1', 'user-1');

    expect(deleteMany).toHaveBeenCalledWith({ where: { transferGroupId: 'transfer-group-1' } });
    expect(deleteOne).not.toHaveBeenCalled();
  });

  it('deletes only the single row for a non-transfer transaction', async () => {
    const deleteOne = vi.fn(async () => ({ id: 'transaction-1' }));
    const prisma = {
      householdTransaction: {
        findFirst: vi.fn(async () => ({ id: 'transaction-1', accountId: 'account-1', transferGroupId: null, goalMovementId: null })),
        delete: deleteOne
      },
      goalMovement: { findFirst: vi.fn(async () => null) },
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]) }
    } as unknown as PrismaClient;

    await deleteTransaction(prisma, 'household-1', 'transaction-1', 'user-1');

    expect(deleteOne).toHaveBeenCalledWith({ where: { id: 'transaction-1' } });
  });

  it('returns the stable immutable conflict when a transaction is a round-up source', async () => {
    const prisma = {
      householdTransaction: {
        findFirst: vi.fn(async () => ({ id: 'transaction-1', accountId: 'account-1', transferGroupId: null, goalMovementId: null }))
      },
      goalMovement: { findFirst: vi.fn(async () => ({ id: 'movement-1' })) },
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]) }
    } as unknown as PrismaClient;

    await expect(deleteTransaction(prisma, 'household-1', 'transaction-1', 'user-1')).rejects.toMatchObject({ code: 'TRANSACTION_IMMUTABLE' });
  });
});

describe('updateTransaction()', () => {
  it('writes only the supplied fields', async () => {
    const update = vi.fn(async () => ({ id: 'transaction-1' }));
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]) },
      householdTransaction: { findFirst: vi.fn(async () => ({ id: 'transaction-1', goalMovementId: null })), update }
    } as unknown as PrismaClient;

    await updateTransaction(prisma, 'household-1', 'transaction-1', 'user-1', { payee: 'Shop', categoryId: null, tag: null, date: '2026-08-02' });

    expect(update).toHaveBeenCalledWith({ where: { id: 'transaction-1' }, data: { payee: 'Shop', categoryId: null, tag: null, date: new Date('2026-08-02') } });
  });

  it.each([
    [null, 'TRANSACTION_NOT_FOUND', 'Transaction not found'],
    [{ goalMovementId: 'movement-1' }, 'TRANSACTION_IMMUTABLE', 'Goal movement ledger entries are immutable']
  ])('rejects %o', async (transaction, code, message) => {
    const prisma = {
      householdAccount: { findMany: vi.fn(async () => [{ id: 'account-1' }]) },
      householdTransaction: { findFirst: vi.fn(async () => transaction) }
    } as unknown as PrismaClient;

    const failure = await updateTransaction(prisma, 'household-1', 'transaction-1', 'user-1', {}).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(HouseholdTransactionServiceError);
    expect(failure).toMatchObject({ code, message });
  });
});
