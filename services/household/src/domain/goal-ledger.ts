import { type HouseholdAccount, type Prisma, type PrismaClient } from '../generated/client/index.js';
import { zero } from './goal-input.js';
import { GoalServiceError } from './goal-service-error.js';

export const ensureAllowedAccount = (account: HouseholdAccount | null, code: 'ACCOUNT_NOT_FOUND' | 'VALIDATION_ERROR' = 'ACCOUNT_NOT_FOUND'): HouseholdAccount => {
  if (!account) {
    throw new GoalServiceError(code, 'Account was not found or is not visible');
  }
  if (account.type === 'CREDIT_CARD') {
    throw new GoalServiceError('VALIDATION_ERROR', 'Credit card accounts cannot fund or hold goals');
  }
  return account;
};

export const getAccountBalance = async (prisma: PrismaClient | Prisma.TransactionClient, householdId: string, account: HouseholdAccount): Promise<Prisma.Decimal> => {
  const result = await prisma.householdTransaction.aggregate({
    where: { householdId, accountId: account.id },
    _sum: { amount: true }
  });
  return account.openingBalance.add(result._sum.amount ?? zero());
};

export const assertGoalReconciled = (currentAmount: Prisma.Decimal, movementSum: Prisma.Decimal): void => {
  if (!currentAmount.eq(movementSum)) {
    throw new GoalServiceError('GOAL_RECONCILIATION_CONFLICT', 'Goal balance does not match its movement history');
  }
};

export const isVisibleAccountForUser = (account: HouseholdAccount | null, userId: string): account is HouseholdAccount =>
  account !== null && (account.visibility === 'SHARED' || account.ownerUserId === userId) && account.type !== 'CREDIT_CARD';
