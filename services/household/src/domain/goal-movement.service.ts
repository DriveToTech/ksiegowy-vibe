import crypto from 'node:crypto';
import { type Goal, type GoalMovement, type HouseholdTransaction, type Prisma, type PrismaClient } from '../generated/client/index.js';
import { assertTextLength, dateKey, parseDate, requirePositiveMoney, zero } from './goal-input.js';
import { assertGoalReconciled, ensureAllowedAccount, getAccountBalance } from './goal-ledger.js';
import { GoalServiceError } from './goal-service-error.js';
import { visibleAccountIds } from './household-account.service.js';

const MAX_GOAL_MOVEMENT_PAGE_SIZE = 200;
const MAX_GOAL_MOVEMENT_CURSOR_LENGTH = 512;
const MAX_MOVEMENT_NOTE_LENGTH = 500;
const MAX_IDEMPOTENCY_KEY_LENGTH = 128;
const MAX_SERIALIZABLE_RETRIES = 3;

export interface CreateGoalMovementInput {
  householdId: string;
  userId: string;
  goalId: string;
  accountId: string;
  direction: 'ADD' | 'WITHDRAW';
  amount: string;
  effectiveDate: string;
  idempotencyKey: string;
  source?: 'MANUAL' | 'AUTOMATION' | 'ROUND_UP';
  note?: string;
  createdByUserId?: string;
  automationRuleId?: string;
  sourceTransactionId?: string;
  sourceTransactionAccountId?: string;
  calculationWindowStart?: string;
  calculationWindowEnd?: string;
}

export interface GoalMovementResult {
  movement: GoalMovement;
  sourceTransaction: HouseholdTransaction;
  goalTransaction: HouseholdTransaction;
  replayed: boolean;
}

export interface ListGoalMovementsInput {
  cursor?: string;
  limit?: number;
}

export interface ListGoalMovementsResult {
  data: GoalMovement[];
  nextCursor: string | null;
}

const encodeCursor = (movement: GoalMovement): string => Buffer.from(JSON.stringify({ createdAt: movement.createdAt.toISOString(), id: movement.id }), 'utf8').toString('base64url');

const decodeCursor = (cursor: string): { createdAt: Date; id: string } => {
  if (cursor.length > MAX_GOAL_MOVEMENT_CURSOR_LENGTH) throw new GoalServiceError('VALIDATION_ERROR', 'cursor is too long');
  try {
    const decoded: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof decoded !== 'object' || decoded === null || !('createdAt' in decoded) || !('id' in decoded) || typeof decoded.createdAt !== 'string' || typeof decoded.id !== 'string') throw new Error('invalid');
    const createdAt = new Date(decoded.createdAt);
    if (Number.isNaN(createdAt.getTime())) throw new Error('invalid');
    return { createdAt, id: decoded.id };
  } catch {
    throw new GoalServiceError('VALIDATION_ERROR', 'cursor is invalid');
  }
};

export const listGoalMovements = async (prisma: PrismaClient, householdId: string, userId: string, goalId: string, input: ListGoalMovementsInput = {}): Promise<ListGoalMovementsResult> => {
  const accountIds = await visibleAccountIds(prisma, householdId, userId);
  if (accountIds.length === 0) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal was not found');
  const goal = await prisma.goal.findFirst({ where: { id: goalId, householdId, accountId: { in: accountIds } }, select: { id: true } });
  if (!goal) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal was not found');

  const limit = input.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_GOAL_MOVEMENT_PAGE_SIZE) throw new GoalServiceError('VALIDATION_ERROR', 'limit must be between 1 and 200');
  const cursor = input.cursor ? decodeCursor(input.cursor) : null;
  const movements = await prisma.goalMovement.findMany({
    where: { householdId, goalId, ...(cursor ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] } : {}) },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1
  });
  const hasNext = movements.length > limit;
  const data = hasNext ? movements.slice(0, limit) : movements;
  return { data, nextCursor: hasNext && data.length > 0 ? encodeCursor(data[data.length - 1]!) : null };
};

const isPrismaErrorCode = (error: unknown, code: string): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === code;

const runSerializableTransaction = async <Result>(
  prisma: PrismaClient,
  operation: (transactionClient: Prisma.TransactionClient) => Promise<Result>
): Promise<Result> => {
  for (let retry = 0; retry <= MAX_SERIALIZABLE_RETRIES; retry += 1) {
    try {
      return await prisma.$transaction(operation, { isolationLevel: 'Serializable' });
    } catch (error: unknown) {
      if (!isPrismaErrorCode(error, 'P2034') || retry === MAX_SERIALIZABLE_RETRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, (retry + 1) * 10));
    }
  }

  throw new Error('Serializable transaction retry limit reached');
};

const compareExistingMovement = (
  existing: GoalMovement & { transactions: HouseholdTransaction[]; goal: Pick<Goal, 'accountId'> },
  input: CreateGoalMovementInput,
  signedAmount: Prisma.Decimal
): boolean => {
  const sourceTransaction = (input.source ?? 'MANUAL') === 'MANUAL'
    ? existing.transactions.find((transaction) => transaction.accountId === input.accountId)
    : existing.transactions.find((transaction) => transaction.accountId !== existing.goal.accountId);
  const requestedAmountMatches = (input.source ?? 'MANUAL') === 'MANUAL'
    ? existing.amount.eq(signedAmount)
    : existing.amount.mul(signedAmount).gt(0) && existing.amount.abs().lte(signedAmount.abs());
  const existingSourceAmount = existing.amount.negated();
  return existing.householdId === input.householdId
    && existing.goalId === input.goalId
    && requestedAmountMatches
    && existing.source === (input.source ?? 'MANUAL')
    && dateKey(existing.effectiveDate) === input.effectiveDate
    && existing.note === (input.note?.trim() ?? null)
    && ((input.source ?? 'MANUAL') === 'MANUAL' ? existing.automationRuleId === null : true)
    && existing.sourceTransactionId === (input.sourceTransactionId ?? null)
    && dateKey(existing.calculationWindowStart ?? new Date(0)) === (input.calculationWindowStart ?? dateKey(new Date(0)))
    && dateKey(existing.calculationWindowEnd ?? new Date(0)) === (input.calculationWindowEnd ?? dateKey(new Date(0)))
    && sourceTransaction !== undefined
    && sourceTransaction.amount.eq(existingSourceAmount);
};

export const createGoalMovement = async (prisma: PrismaClient, input: CreateGoalMovementInput): Promise<GoalMovementResult | null> => {
  const accountIds = await visibleAccountIds(prisma, input.householdId, input.userId);
  if (accountIds.length === 0) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal was not found');
  if (!accountIds.includes(input.accountId)) throw new GoalServiceError('ACCOUNT_NOT_FOUND', 'Account was not found or is not visible');
  const requestedAmount = requirePositiveMoney(input.amount, 'amount');
  const signedAmount = input.direction === 'ADD' ? requestedAmount : requestedAmount.negated();
  const source = input.source ?? 'MANUAL';
  const effectiveDate = parseDate(input.effectiveDate, 'effectiveDate');
  const calculationWindowStart = input.calculationWindowStart === undefined ? null : parseDate(input.calculationWindowStart, 'calculationWindowStart');
  const calculationWindowEnd = input.calculationWindowEnd === undefined ? null : parseDate(input.calculationWindowEnd, 'calculationWindowEnd');
  const idempotencyKey = input.idempotencyKey.trim();
  if (idempotencyKey.length === 0) throw new GoalServiceError('VALIDATION_ERROR', 'idempotencyKey is required');
  assertTextLength(idempotencyKey, 'idempotencyKey', MAX_IDEMPOTENCY_KEY_LENGTH);
  assertTextLength(input.note?.trim(), 'note', MAX_MOVEMENT_NOTE_LENGTH);

  const execute = async (transactionClient: Prisma.TransactionClient): Promise<GoalMovementResult | null> => {
    const existing = await transactionClient.goalMovement.findUnique({ where: { idempotencyKey }, include: { transactions: true, goal: { select: { accountId: true } } } });
    if (existing) {
      if (!accountIds.includes(existing.goal.accountId)) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal was not found');
      if (!compareExistingMovement(existing, input, signedAmount)) throw new GoalServiceError('IDEMPOTENCY_CONFLICT', 'The idempotency key was already used with a different payload');
      const sourceTransaction = source === 'MANUAL'
        ? existing.transactions.find((transaction) => transaction.accountId === input.accountId)
        : existing.transactions.find((transaction) => transaction.accountId !== existing.goal.accountId);
      const goalTransaction = existing.transactions.find((transaction) => transaction.accountId === existing.goal.accountId);
      if (!sourceTransaction || !goalTransaction) throw new GoalServiceError('IDEMPOTENCY_CONFLICT', 'The existing goal movement is incomplete');
      return { movement: existing, sourceTransaction, goalTransaction, replayed: true };
    }

    const goal = await transactionClient.goal.findFirst({ where: { id: input.goalId, householdId: input.householdId, accountId: { in: accountIds } }, include: { account: true } });
    if (!goal) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal was not found');
    const movementSum = await transactionClient.goalMovement.aggregate({ where: { householdId: input.householdId, goalId: input.goalId }, _sum: { amount: true } });
    assertGoalReconciled(goal.currentAmount, movementSum._sum.amount ?? zero());
    ensureAllowedAccount(goal.account, 'VALIDATION_ERROR');
    if (goal.status === 'ARCHIVED') throw new GoalServiceError('GOAL_INVALID_STATE', 'Archived goals are read-only');
    if (source !== 'MANUAL' && goal.status !== 'ACTIVE') return null;

    const counterpartyAccountCandidate = accountIds.includes(input.accountId)
      ? await transactionClient.householdAccount.findFirst({ where: { householdId: input.householdId, id: input.accountId } })
      : null;
    const counterpartyAccount = ensureAllowedAccount(counterpartyAccountCandidate);
    if (counterpartyAccount.id === goal.accountId) throw new GoalServiceError('VALIDATION_ERROR', 'Funding and goal accounts must be different');

    let movementAmount = signedAmount;
    if (movementAmount.gt(0) && goal.status === 'COMPLETED') {
      if (source !== 'MANUAL') return null;
      throw new GoalServiceError('GOAL_INVALID_STATE', 'Completed goals cannot accept positive movements');
    }
    if (movementAmount.gt(0) && goal.targetAmount !== null) {
      const headroom = goal.targetAmount.sub(goal.currentAmount);
      if (headroom.lte(0)) {
        if (source !== 'MANUAL') return null;
        throw new GoalServiceError('GOAL_TARGET_EXCEEDED', 'The goal has no remaining target headroom');
      }
      if (movementAmount.gt(headroom)) {
        if (source !== 'MANUAL') movementAmount = headroom;
        else throw new GoalServiceError('GOAL_TARGET_EXCEEDED', 'The movement would exceed the goal target');
      }
    }

    const nextAmount = goal.currentAmount.add(movementAmount);
    if (nextAmount.lt(0)) throw new GoalServiceError('GOAL_BALANCE_INSUFFICIENT', 'The goal balance is insufficient');
    if (goal.targetAmount !== null && nextAmount.gt(goal.targetAmount)) throw new GoalServiceError('GOAL_TARGET_EXCEEDED', 'The movement would exceed the goal target');

    if (movementAmount.gt(0)) {
      const sourceBalance = await getAccountBalance(transactionClient, input.householdId, counterpartyAccount);
      if (sourceBalance.lt(movementAmount)) throw new GoalServiceError('SOURCE_ACCOUNT_FUNDS_INSUFFICIENT', 'The source account does not have enough available funds');
    } else {
      const goalAccountBalance = await getAccountBalance(transactionClient, input.householdId, goal.account);
      if (goalAccountBalance.lt(movementAmount.abs())) throw new GoalServiceError('GOAL_BALANCE_INSUFFICIENT', 'The goal account does not have enough available funds');
    }

    if (input.sourceTransactionId !== undefined) {
      const sourceTransactionAccountId = input.sourceTransactionAccountId ?? counterpartyAccount.id;
      if (!accountIds.includes(sourceTransactionAccountId)) throw new GoalServiceError('ACCOUNT_NOT_FOUND', 'Source transaction account was not found or is not visible');
      const sourceTransaction = await transactionClient.householdTransaction.findFirst({ where: { id: input.sourceTransactionId, householdId: input.householdId, accountId: sourceTransactionAccountId, transferGroupId: null, amount: { lt: 0 } } });
      if (!sourceTransaction) throw new GoalServiceError('VALIDATION_ERROR', 'The source transaction is invalid');
    }

    const transferGroupId = crypto.randomUUID();
    const movement = await transactionClient.goalMovement.create({
      data: {
        householdId: input.householdId,
        goalId: input.goalId,
        amount: movementAmount,
        source,
        effectiveDate,
        note: input.note?.trim() ?? null,
        createdByUserId: input.createdByUserId ?? input.userId,
        automationRuleId: input.automationRuleId ?? null,
        sourceTransactionId: input.sourceTransactionId ?? null,
        transferGroupId,
        idempotencyKey,
        calculationWindowStart,
        calculationWindowEnd,
        balanceAfter: nextAmount
      }
    });
    const sourceTransaction = await transactionClient.householdTransaction.create({
      data: {
        householdId: input.householdId,
        accountId: counterpartyAccount.id,
        payee: `Goal: ${goal.name}`,
        payerUserId: input.userId,
        amount: movementAmount.negated(),
        date: effectiveDate,
        note: input.note?.trim() ?? null,
        transferGroupId,
        goalMovementId: movement.id
      }
    });
    const goalTransaction = await transactionClient.householdTransaction.create({
      data: {
        householdId: input.householdId,
        accountId: goal.accountId,
        payee: input.direction === 'ADD' ? `Goal funding: ${goal.name}` : `Goal withdrawal: ${goal.name}`,
        payerUserId: input.userId,
        amount: movementAmount,
        date: effectiveDate,
        note: input.note?.trim() ?? null,
        transferGroupId,
        goalMovementId: movement.id
      }
    });
    await transactionClient.goal.update({
      where: { id: goal.id },
      data: {
        currentAmount: nextAmount,
        ...(movementAmount.gt(0) && goal.kind === 'ONE_OFF' && goal.targetAmount !== null && nextAmount.eq(goal.targetAmount) ? { status: 'COMPLETED' as const } : {}),
        ...(movementAmount.lt(0) && goal.status === 'COMPLETED' ? { status: 'ACTIVE' as const } : {})
      }
    });

    return { movement, sourceTransaction, goalTransaction, replayed: false };
  };

  return runSerializableTransaction(prisma, execute).catch(async (error: unknown) => {
    if (!isPrismaErrorCode(error, 'P2002')) throw error;
    const existing = await prisma.goalMovement.findUnique({ where: { idempotencyKey }, include: { transactions: true, goal: { select: { accountId: true } } } });
    if (existing && !accountIds.includes(existing.goal.accountId)) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal was not found');
    if (!existing || !compareExistingMovement(existing, input, signedAmount)) {
      throw new GoalServiceError('IDEMPOTENCY_CONFLICT', 'The idempotency key was already used with a different payload');
    }
    const sourceTransaction = source === 'MANUAL'
      ? existing.transactions.find((transaction) => transaction.accountId === input.accountId)
      : existing.transactions.find((transaction) => transaction.accountId !== existing.goal.accountId);
    const goalTransaction = existing.transactions.find((transaction) => transaction.accountId === existing.goal.accountId);
    if (!sourceTransaction || !goalTransaction) throw new GoalServiceError('IDEMPOTENCY_CONFLICT', 'The existing goal movement is incomplete');
    return { movement: existing, sourceTransaction, goalTransaction, replayed: true };
  });
};
