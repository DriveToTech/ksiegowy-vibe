import crypto from 'node:crypto';
import { Prisma, type HouseholdTransaction, type HouseholdTransactionCategorizationSource, type PrismaClient } from '../generated/client/index.js';
import { visibleAccountIds } from './household-account.service.js';
import { matchCategoryForPayee, createRule } from './categorization-rule.service.js';
import { categoryExistsInHousehold } from './household-category.service.js';

// ── Types ────────────────────────────────────────────────────────────────────

export interface CreateHouseholdTransactionInput {
  householdId: string;
  userId: string;
  accountId: string;
  payee: string;
  amount: string;
  date: string; // YYYY-MM-DD
  categoryId?: string;
  payerUserId?: string;
  bankDescription?: string;
  tag?: string;
  note?: string;
  isRecurring?: boolean;
  categorizationSource?: HouseholdTransactionCategorizationSource;
  importBatchId?: string;
}

export interface CreateHouseholdTransferInput {
  householdId: string;
  userId: string;
  fromAccountId: string;
  toAccountId: string;
  amount: string; // positive amount moved
  date: string;
  payee?: string;
  note?: string;
  payerUserId?: string;
}

export interface UpdateHouseholdTransactionInput {
  payee?: string;
  categoryId?: string | null;
  tag?: string | null;
  note?: string | null;
  date?: string;
}

export class HouseholdTransactionServiceError extends Error {
  public readonly code: 'TRANSACTION_NOT_FOUND' | 'TRANSACTION_IMMUTABLE' | 'ACCOUNT_NOT_FOUND' | 'CATEGORY_NOT_FOUND' | 'VALIDATION_ERROR';

  public constructor(code: 'TRANSACTION_NOT_FOUND' | 'TRANSACTION_IMMUTABLE' | 'ACCOUNT_NOT_FOUND' | 'CATEGORY_NOT_FOUND' | 'VALIDATION_ERROR', message: string) {
    super(message);
    this.name = 'HouseholdTransactionServiceError';
    this.code = code;
  }
}

export interface RecategorizeTransactionInput {
  categoryId: string;
  applyToFutureFromPayee?: boolean;
  ruleMatchType?: 'EXACT' | 'SUBSTRING';
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const assertVisibleAccount = async (
  prisma: PrismaClient,
  householdId: string,
  accountId: string,
  userId: string
): Promise<void> => {
  const accountIds = await visibleAccountIds(prisma, householdId, userId);
  if (!accountIds.includes(accountId)) throw new HouseholdTransactionServiceError('ACCOUNT_NOT_FOUND', 'Account not found');
};

const findVisibleTransaction = async (prisma: PrismaClient, householdId: string, userId: string, transactionId: string): Promise<HouseholdTransaction> => {
  const accountIds = await visibleAccountIds(prisma, householdId, userId);
  const transaction = await prisma.householdTransaction.findFirst({ where: { id: transactionId, householdId, accountId: { in: accountIds } } });
  if (!transaction) throw new HouseholdTransactionServiceError('TRANSACTION_NOT_FOUND', 'Transaction not found');
  return transaction;
};

// ── Create ───────────────────────────────────────────────────────────────────

/**
 * Creates a single ledger transaction. When categoryId is omitted, applies
 * the household's categorization rules (exact-then-longest-substring
 * precedence) before falling back to uncategorized.
 */
export const createTransaction = async (
  prisma: PrismaClient,
  input: CreateHouseholdTransactionInput
): Promise<HouseholdTransaction> => {
  await assertVisibleAccount(prisma, input.householdId, input.accountId, input.userId);

  let categoryId = input.categoryId ?? null;
  let categorizationSource: HouseholdTransactionCategorizationSource = input.categorizationSource ?? 'MANUAL';

  if (!categoryId) {
    const matchedCategoryId = await matchCategoryForPayee(prisma, input.householdId, input.payee);
    if (matchedCategoryId) {
      categoryId = matchedCategoryId;
      categorizationSource = 'RULE';
    }
  }
  if (categoryId && !(await categoryExistsInHousehold(prisma, input.householdId, categoryId))) {
    throw new HouseholdTransactionServiceError('CATEGORY_NOT_FOUND', 'Category not found');
  }

  return prisma.householdTransaction.create({
    data: {
      householdId: input.householdId,
      accountId: input.accountId,
      categoryId,
      payee: input.payee,
      payerUserId: input.userId,
      bankDescription: input.bankDescription ?? null,
      amount: input.amount,
      date: new Date(input.date),
      tag: input.tag ?? null,
      note: input.note ?? null,
      isRecurring: input.isRecurring ?? false,
      categorizationSource,
      importBatchId: input.importBatchId ?? null
    }
  });
};

/**
 * Creates a transfer between two household accounts as two linked rows
 * sharing transferGroupId (negative on the source, positive on the
 * destination) rather than a type enum, so every SUM(amount) aggregate keeps
 * working with one added `transferGroupId IS NULL` predicate.
 */
export const createTransfer = async (
  prisma: PrismaClient,
  input: CreateHouseholdTransferInput
): Promise<[HouseholdTransaction, HouseholdTransaction]> => {
  if (input.fromAccountId === input.toAccountId) {
    throw new Error('Transfer source and destination accounts must be different');
  }

  await assertVisibleAccount(prisma, input.householdId, input.fromAccountId, input.userId);
  await assertVisibleAccount(prisma, input.householdId, input.toAccountId, input.userId);

  const transferGroupId = crypto.randomUUID();
  let amount: Prisma.Decimal;
  try {
    amount = new Prisma.Decimal(input.amount).abs();
  } catch {
    throw new HouseholdTransactionServiceError('VALIDATION_ERROR', 'amount must be a valid decimal amount');
  }
  if (!amount.isFinite() || amount.lte(0)) throw new HouseholdTransactionServiceError('VALIDATION_ERROR', 'amount must be greater than zero');
  const date = new Date(input.date);
  const payee = input.payee ?? 'Transfer';

  return prisma.$transaction([
    prisma.householdTransaction.create({
      data: {
        householdId: input.householdId,
        accountId: input.fromAccountId,
        payee,
        amount: amount.negated(),
        date,
        note: input.note ?? null,
        payerUserId: input.userId,
        transferGroupId
      }
    }),
    prisma.householdTransaction.create({
      data: {
        householdId: input.householdId,
        accountId: input.toAccountId,
        payee,
        amount,
        date,
        note: input.note ?? null,
        payerUserId: input.userId,
        transferGroupId
      }
    })
  ]) as Promise<[HouseholdTransaction, HouseholdTransaction]>;
};

// ── Update / recategorize ────────────────────────────────────────────────────

export const updateTransaction = async (
  prisma: PrismaClient,
  householdId: string,
  transactionId: string,
  userId: string,
  input: UpdateHouseholdTransactionInput
): Promise<HouseholdTransaction> => {
  const transaction = await findVisibleTransaction(prisma, householdId, userId, transactionId);
  if (transaction.goalMovementId) {
    throw new HouseholdTransactionServiceError('TRANSACTION_IMMUTABLE', 'Goal movement ledger entries are immutable');
  }

  const data: Record<string, string | Date | null> = {};
  if (input.payee !== undefined) data.payee = input.payee;
  if ('categoryId' in input) {
    if (input.categoryId !== null && !(await categoryExistsInHousehold(prisma, householdId, input.categoryId))) {
      throw new HouseholdTransactionServiceError('CATEGORY_NOT_FOUND', 'Category not found');
    }
    data.categoryId = input.categoryId ?? null;
  }
  if ('tag' in input) data.tag = input.tag ?? null;
  if ('note' in input) data.note = input.note ?? null;
  if (input.date !== undefined) data.date = new Date(input.date);

  return prisma.householdTransaction.update({ where: { id: transactionId }, data });
};

/**
 * Recategorizes one transaction. Only creates a categorization rule when the
 * caller explicitly opts in ("also apply to future transactions from this
 * payee") — never automatically, so one correction never silently redirects
 * every future purchase from that payee.
 */
export const recategorizeTransaction = async (
  prisma: PrismaClient,
  householdId: string,
  transactionId: string,
  userId: string,
  input: RecategorizeTransactionInput
): Promise<HouseholdTransaction> => {
  const transaction = await findVisibleTransaction(prisma, householdId, userId, transactionId);
  if (transaction.goalMovementId) {
    throw new HouseholdTransactionServiceError('TRANSACTION_IMMUTABLE', 'Goal movement ledger entries are immutable');
  }
  if (!(await categoryExistsInHousehold(prisma, householdId, input.categoryId))) {
    throw new HouseholdTransactionServiceError('CATEGORY_NOT_FOUND', 'Category not found');
  }

  const updated = await prisma.householdTransaction.update({
    where: { id: transactionId },
    data: { categoryId: input.categoryId, categorizationSource: 'MANUAL' }
  });

  if (input.applyToFutureFromPayee) {
    await createRule(prisma, {
      householdId,
      matchType: input.ruleMatchType ?? 'EXACT',
      payeePattern: transaction.payee,
      categoryId: input.categoryId
    });
  }

  return updated;
};

// ── Delete ───────────────────────────────────────────────────────────────────

/**
 * Deletes a transaction. When it's one leg of a transfer, both linked rows
 * are deleted together — a lone transfer leg would silently unbalance the
 * accounts it moved money between.
 */
export const deleteTransaction = async (prisma: PrismaClient, householdId: string, transactionId: string, userId: string): Promise<void> => {
  const transaction = await findVisibleTransaction(prisma, householdId, userId, transactionId);
  if (transaction.goalMovementId) {
    throw new HouseholdTransactionServiceError('TRANSACTION_IMMUTABLE', 'Goal movement ledger entries are immutable');
  }

  const sourceMovement = await prisma.goalMovement.findFirst({ where: { householdId, sourceTransactionId: transactionId }, select: { id: true } });
  if (sourceMovement) {
    throw new HouseholdTransactionServiceError('TRANSACTION_IMMUTABLE', 'Transactions referenced by goal movements are immutable');
  }

  if (transaction.transferGroupId) {
    const accountIds = await visibleAccountIds(prisma, householdId, userId);
    const transferLegs = await prisma.householdTransaction.findMany({ where: { householdId, transferGroupId: transaction.transferGroupId }, select: { accountId: true, goalMovementId: true } });
    if (transferLegs.some((leg) => !accountIds.includes(leg.accountId) || leg.goalMovementId)) {
      throw new HouseholdTransactionServiceError('TRANSACTION_IMMUTABLE', 'The linked transfer cannot be modified');
    }
    await prisma.householdTransaction.deleteMany({ where: { transferGroupId: transaction.transferGroupId } });
    return;
  }

  await prisma.householdTransaction.delete({ where: { id: transactionId } });
};
