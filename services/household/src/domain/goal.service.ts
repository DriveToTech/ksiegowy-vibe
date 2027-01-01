import { type Goal, type Prisma, type PrismaClient } from '../generated/client/index.js';
import { assertTextLength, parseDate, parseOptionalMoney, zero } from './goal-input.js';
import { assertGoalReconciled, ensureAllowedAccount } from './goal-ledger.js';
import { GoalServiceError } from './goal-service-error.js';
import { visibleAccountIds } from './household-account.service.js';

export interface CreateGoalInput {
  householdId: string;
  userId: string;
  accountId: string;
  name: string;
  description?: string;
  kind: 'ONE_OFF' | 'ONGOING' | 'NO_CEILING';
  targetAmount?: string;
  targetDate?: string;
  monthlyAmount?: string;
}

export interface UpdateGoalInput {
  userId: string;
  accountId?: string;
  name?: string;
  description?: string | null;
  kind?: 'ONE_OFF' | 'ONGOING' | 'NO_CEILING';
  targetAmount?: string | null;
  targetDate?: string | null;
  monthlyAmount?: string | null;
  status?: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
}

const MAX_GOAL_NAME_LENGTH = 160;
const MAX_GOAL_DESCRIPTION_LENGTH = 2_000;

const validateGoalShape = (
  kind: CreateGoalInput['kind'],
  targetAmount: Prisma.Decimal | null,
  targetDate: Date | null,
  monthlyAmount: Prisma.Decimal | null,
  currentAmount = zero()
): void => {
  if (currentAmount.lt(0)) {
    throw new GoalServiceError('VALIDATION_ERROR', 'currentAmount cannot be negative');
  }

  if (targetAmount !== null && currentAmount.gt(targetAmount)) {
    throw new GoalServiceError('GOAL_TARGET_EXCEEDED', 'Current amount cannot exceed the goal target');
  }

  if (kind === 'ONE_OFF') {
    if (targetAmount === null || targetAmount.lte(0) || (targetDate === null && (monthlyAmount === null || monthlyAmount.lte(0))) || (targetDate !== null && monthlyAmount !== null)) {
      throw new GoalServiceError('VALIDATION_ERROR', 'ONE_OFF goals require a positive targetAmount and exactly one of targetDate or monthlyAmount');
    }
    return;
  }

  if (kind === 'ONGOING') {
    if (targetAmount === null || targetAmount.lte(0) || targetDate !== null || monthlyAmount === null || monthlyAmount.lte(0)) {
      throw new GoalServiceError('VALIDATION_ERROR', 'ONGOING goals require positive targetAmount and monthlyAmount and no targetDate');
    }
    return;
  }

  if (targetAmount !== null || targetDate !== null || monthlyAmount === null || monthlyAmount.lte(0)) {
    throw new GoalServiceError('VALIDATION_ERROR', 'NO_CEILING goals require positive monthlyAmount and no targetAmount or targetDate');
  }
};

export const createGoal = async (prisma: PrismaClient, input: CreateGoalInput): Promise<Goal> => {
  if (input.name.trim().length === 0) throw new GoalServiceError('VALIDATION_ERROR', 'name is required');
  assertTextLength(input.name.trim(), 'name', MAX_GOAL_NAME_LENGTH);
  assertTextLength(input.description, 'description', MAX_GOAL_DESCRIPTION_LENGTH);
  const accountIds = await visibleAccountIds(prisma, input.householdId, input.userId);
  const account = accountIds.includes(input.accountId)
    ? await prisma.householdAccount.findFirst({ where: { householdId: input.householdId, id: input.accountId } })
    : null;
  ensureAllowedAccount(account);

  const targetAmount = parseOptionalMoney(input.targetAmount, 'targetAmount');
  const targetDate = input.targetDate === undefined ? null : parseDate(input.targetDate, 'targetDate');
  const monthlyAmount = parseOptionalMoney(input.monthlyAmount, 'monthlyAmount');
  validateGoalShape(input.kind, targetAmount, targetDate, monthlyAmount);

  return prisma.goal.create({
    data: {
      householdId: input.householdId,
      accountId: input.accountId,
      name: input.name.trim(),
      description: input.description?.trim() ?? null,
      kind: input.kind,
      targetAmount,
      currentAmount: zero(),
      targetDate,
      monthlyAmount
    }
  });
};

export const updateGoal = async (prisma: PrismaClient, householdId: string, goalId: string, input: UpdateGoalInput): Promise<Goal> => {
  if (input.name !== undefined && input.name.trim().length === 0) throw new GoalServiceError('VALIDATION_ERROR', 'name is required');
  assertTextLength(input.name?.trim(), 'name', MAX_GOAL_NAME_LENGTH);
  assertTextLength(input.description, 'description', MAX_GOAL_DESCRIPTION_LENGTH);
  const accountIds = await visibleAccountIds(prisma, householdId, input.userId);
  if (accountIds.length === 0) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal was not found');

  const goal = await prisma.goal.findFirst({ where: { id: goalId, householdId, accountId: { in: accountIds } } });
  if (!goal) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal was not found');
  const movementSum = await prisma.goalMovement.aggregate({ where: { householdId, goalId }, _sum: { amount: true } });
  assertGoalReconciled(goal.currentAmount, movementSum._sum.amount ?? zero());
  if (goal.status === 'ARCHIVED') {
    throw new GoalServiceError('GOAL_INVALID_STATE', 'Archived goals are read-only');
  }

  const hasImmutableChange = input.accountId !== undefined && input.accountId !== goal.accountId || input.kind !== undefined && input.kind !== goal.kind;
  if (hasImmutableChange) {
    const movementCount = await prisma.goalMovement.count({ where: { householdId, goalId } });
    if (movementCount > 0) throw new GoalServiceError('GOAL_INVALID_STATE', 'Account and kind cannot change after the first movement');
  }

  let accountId = goal.accountId;
  if (input.accountId !== undefined) {
    const account = accountIds.includes(input.accountId)
      ? await prisma.householdAccount.findFirst({ where: { householdId, id: input.accountId } })
      : null;
    ensureAllowedAccount(account);
    accountId = input.accountId;
  }

  const kind = input.kind ?? goal.kind;
  const targetAmount = 'targetAmount' in input ? parseOptionalMoney(input.targetAmount, 'targetAmount') : goal.targetAmount;
  const targetDate = 'targetDate' in input ? input.targetDate === null ? null : parseDate(input.targetDate!, 'targetDate') : goal.targetDate;
  const monthlyAmount = 'monthlyAmount' in input ? parseOptionalMoney(input.monthlyAmount, 'monthlyAmount') : goal.monthlyAmount;
  validateGoalShape(kind, targetAmount, targetDate, monthlyAmount, goal.currentAmount);

  const nextStatus = input.status ?? goal.status;
  if (goal.status === 'COMPLETED' && nextStatus !== 'COMPLETED') {
    throw new GoalServiceError('GOAL_INVALID_STATE', 'A completed goal can be reactivated only by a withdrawal');
  }
  if (nextStatus === 'ARCHIVED' && !goal.currentAmount.eq(0)) {
    throw new GoalServiceError('GOAL_INVALID_STATE', 'A goal can be archived only with zero current amount');
  }
  if (nextStatus === 'COMPLETED' && (kind !== 'ONE_OFF' || targetAmount === null || !goal.currentAmount.eq(targetAmount))) {
    throw new GoalServiceError('GOAL_INVALID_STATE', 'Only a fully funded ONE_OFF goal can be completed');
  }

  const data: Prisma.GoalUpdateInput = {
    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
    ...(input.description !== undefined ? { description: input.description?.trim() ?? null } : {}),
    ...(input.accountId !== undefined ? { account: { connect: { id: accountId } } } : {}),
    ...(input.kind !== undefined ? { kind } : {}),
    ...(input.targetAmount !== undefined ? { targetAmount } : {}),
    ...(input.targetDate !== undefined ? { targetDate } : {}),
    ...(input.monthlyAmount !== undefined ? { monthlyAmount } : {}),
    ...(input.status !== undefined ? { status: nextStatus } : {})
  };

  return prisma.goal.update({ where: { id: goalId }, data });
};

export const setGoalStatus = async (prisma: PrismaClient, householdId: string, goalId: string, userId: string, status: UpdateGoalInput['status']): Promise<Goal> => {
  if (status === undefined) throw new GoalServiceError('VALIDATION_ERROR', 'status is required');
  return updateGoal(prisma, householdId, goalId, { userId, status });
};
