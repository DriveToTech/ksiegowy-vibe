import crypto from 'node:crypto';
import { Prisma, type Goal, type GoalAutomationRule, type HouseholdAccount, type PrismaClient } from '../generated/client/index.js';
import { MAX_MONEY_INPUT_LENGTH, parseDate } from './goal-input.js';
import { isVisibleAccountForUser } from './goal-ledger.js';
import { GoalServiceError } from './goal-service-error.js';
import { visibleAccountIds } from './household-account.service.js';
import { findHouseholdMembership } from './household.service.js';

export interface CreateGoalAutomationRuleInput {
  householdId: string;
  userId: string;
  goalId: string;
  ruleType: 'FIXED_ON_DAY' | 'PERCENT_OF_INCOME_OVER_THRESHOLD' | 'ROUND_UP';
  fundingAccountId: string;
  triggerAccountId?: string;
  startsOn: string;
  isActive?: boolean;
  fixedAmount?: string;
  dayOfMonth?: number;
  percentage?: string;
  incomeThreshold?: string;
  roundUpToAmount?: string;
  automationIdentity?: string;
}

export interface UpdateGoalAutomationRuleInput {
  userId: string;
  fundingAccountId?: string;
  triggerAccountId?: string | null;
  startsOn?: string;
  isActive?: boolean;
  fixedAmount?: string | null;
  dayOfMonth?: number | null;
  percentage?: string | null;
  incomeThreshold?: string | null;
  roundUpToAmount?: string | null;
}

const MAX_AUTOMATION_IDENTITY_LENGTH = 128;

const parseMoney = (value: string, fieldName: string): Prisma.Decimal => {
  const normalizedValue = value.trim();
  if (normalizedValue.length > MAX_MONEY_INPUT_LENGTH || !/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(normalizedValue)) {
    throw new GoalServiceError('VALIDATION_ERROR', `${fieldName} must be a decimal amount with at most two decimal places`);
  }
  const parsed = new Prisma.Decimal(value);
  if (!parsed.isFinite()) throw new GoalServiceError('VALIDATION_ERROR', `${fieldName} must be finite`);
  return parsed;
};

const optionalMoney = (value: string | null | undefined, fieldName: string): Prisma.Decimal | null => value === undefined || value === null ? null : parseMoney(value, fieldName);

const isUniqueConstraintViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === 'P2002';

const loadRuleAccounts = async (
  prisma: PrismaClient,
  householdId: string,
  userId: string,
  goalId: string,
  fundingAccountId: string,
  triggerAccountId: string | null
): Promise<{ goal: Goal; goalAccount: HouseholdAccount; fundingAccount: HouseholdAccount; triggerAccount: HouseholdAccount | null }> => {
  const membership = await findHouseholdMembership(prisma, householdId, userId);
  if (!membership) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal was not found');
  const accountIds = await visibleAccountIds(prisma, householdId, userId);
  const goal = await prisma.goal.findFirst({ where: { id: goalId, householdId, accountId: { in: accountIds } }, include: { account: true } });
  if (!goal) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal was not found');
  if (goal.status === 'ARCHIVED') throw new GoalServiceError('GOAL_INVALID_STATE', 'Archived goals are read-only');
  if (!isVisibleAccountForUser(goal.account, userId)) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal was not found');

  const requestedAccountIds = [fundingAccountId, ...(triggerAccountId ? [triggerAccountId] : [])];
  const accounts = await prisma.householdAccount.findMany({ where: { householdId, id: { in: requestedAccountIds } } });
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const fundingAccount = accountById.get(fundingAccountId) ?? null;
  const triggerAccount = triggerAccountId ? accountById.get(triggerAccountId) ?? null : null;
  if (!isVisibleAccountForUser(fundingAccount, userId)) throw new GoalServiceError('ACCOUNT_NOT_FOUND', 'Funding account was not found or is not visible');
  if (triggerAccountId && !isVisibleAccountForUser(triggerAccount, userId)) throw new GoalServiceError('ACCOUNT_NOT_FOUND', 'Trigger account was not found or is not visible');
  if (fundingAccount.id === goal.accountId) throw new GoalServiceError('VALIDATION_ERROR', 'Funding and goal accounts must be different');
  return { goal, goalAccount: goal.account, fundingAccount, triggerAccount };
};

const validateRuleShape = (input: {
  ruleType: CreateGoalAutomationRuleInput['ruleType'];
  fixedAmount: Prisma.Decimal | null;
  dayOfMonth: number | null;
  percentage: Prisma.Decimal | null;
  incomeThreshold: Prisma.Decimal | null;
  roundUpToAmount: Prisma.Decimal | null;
  triggerAccountId: string | null;
}): void => {
  if (input.ruleType === 'FIXED_ON_DAY') {
    if (input.fixedAmount === null || input.fixedAmount.lte(0) || input.dayOfMonth === null || !Number.isInteger(input.dayOfMonth) || input.dayOfMonth < 1 || input.dayOfMonth > 28 || input.triggerAccountId !== null || input.percentage !== null || input.incomeThreshold !== null || input.roundUpToAmount !== null) {
      throw new GoalServiceError('VALIDATION_ERROR', 'FIXED_ON_DAY requires positive fixedAmount, dayOfMonth from 1 to 28, and no trigger account');
    }
    return;
  }

  if (input.ruleType === 'PERCENT_OF_INCOME_OVER_THRESHOLD') {
    if (input.triggerAccountId === null || input.percentage === null || input.percentage.lte(0) || input.percentage.gt(100) || input.incomeThreshold === null || input.incomeThreshold.lt(0) || input.fixedAmount !== null || input.dayOfMonth !== null || input.roundUpToAmount !== null) {
      throw new GoalServiceError('VALIDATION_ERROR', 'PERCENT_OF_INCOME_OVER_THRESHOLD requires a trigger, percentage from 0 to 100, and non-negative incomeThreshold');
    }
    return;
  }

  if (input.triggerAccountId === null || input.roundUpToAmount === null || input.roundUpToAmount.lte(0) || input.fixedAmount !== null || input.dayOfMonth !== null || input.percentage !== null || input.incomeThreshold !== null) {
    throw new GoalServiceError('VALIDATION_ERROR', 'ROUND_UP requires a trigger account and positive roundUpToAmount');
  }
};

export const createGoalAutomationRule = async (prisma: PrismaClient, input: CreateGoalAutomationRuleInput): Promise<GoalAutomationRule> => {
  const startsOn = parseDate(input.startsOn, 'startsOn');
  const triggerAccountId = input.triggerAccountId ?? null;
  await loadRuleAccounts(prisma, input.householdId, input.userId, input.goalId, input.fundingAccountId, triggerAccountId);
  const fixedAmount = optionalMoney(input.fixedAmount, 'fixedAmount');
  const dayOfMonth = input.dayOfMonth ?? null;
  const percentage = optionalMoney(input.percentage, 'percentage');
  const incomeThreshold = optionalMoney(input.incomeThreshold, 'incomeThreshold');
  const roundUpToAmount = optionalMoney(input.roundUpToAmount, 'roundUpToAmount');
  validateRuleShape({ ruleType: input.ruleType, fixedAmount, dayOfMonth, percentage, incomeThreshold, roundUpToAmount, triggerAccountId });

  const requestedAutomationIdentity = input.automationIdentity?.trim();
  if (requestedAutomationIdentity !== undefined && (requestedAutomationIdentity.length === 0 || requestedAutomationIdentity.length > MAX_AUTOMATION_IDENTITY_LENGTH)) {
    throw new GoalServiceError('VALIDATION_ERROR', 'automationIdentity must be between 1 and 128 characters');
  }

  // Deleted rules remain as tombstones. Recreating the same configuration reuses
  // its immutable series identity; a different configuration must provide a new
  // explicit identity so it is a deliberate new automation series, not a replay.
  const deletedRule = requestedAutomationIdentity
    ? await prisma.goalAutomationRule.findFirst({ where: { householdId: input.householdId, automationIdentity: requestedAutomationIdentity, deletedAt: { not: null } } })
    : await prisma.goalAutomationRule.findFirst({
      where: {
        householdId: input.householdId,
        goalId: input.goalId,
        ruleType: input.ruleType,
        deletedAt: { not: null },
        fundingAccountId: input.fundingAccountId,
        triggerAccountId,
        startsOn,
        fixedAmount,
        dayOfMonth,
        percentage,
        incomeThreshold,
        roundUpToAmount
      }
    });

  if (deletedRule && (deletedRule.goalId !== input.goalId || deletedRule.ruleType !== input.ruleType)) {
    throw new GoalServiceError('GOAL_RULE_CONFLICT', 'automationIdentity belongs to a different goal rule');
  }

  if (!requestedAutomationIdentity && !deletedRule) {
    const previousSeries = await prisma.goalAutomationRule.findFirst({
      where: { householdId: input.householdId, goalId: input.goalId, ruleType: input.ruleType, deletedAt: { not: null } },
      select: { id: true }
    });
    if (previousSeries) {
      throw new GoalServiceError('GOAL_RULE_CONFLICT', 'Recreating a deleted automation requires its automationIdentity');
    }
  }

  const data = {
    goalId: input.goalId,
    ruleType: input.ruleType,
    fundingAccountId: input.fundingAccountId,
    triggerAccountId,
    createdByUserId: input.userId,
    startsOn,
    isActive: input.isActive ?? true,
    fixedAmount,
    dayOfMonth,
    percentage,
    incomeThreshold,
    roundUpToAmount,
     automationIdentity: deletedRule?.automationIdentity ?? requestedAutomationIdentity ?? crypto.randomUUID(),
    ...(deletedRule ? { deletedAt: null, roundUpCursorDate: null, roundUpCursorId: null } : {})
  };

  const saveRule = deletedRule
    ? prisma.goalAutomationRule.update({ where: { id: deletedRule.id }, data })
    : prisma.goalAutomationRule.create({ data: { householdId: input.householdId, ...data } });

  return saveRule.catch((error: unknown) => {
    if (isUniqueConstraintViolation(error)) throw new GoalServiceError('GOAL_RULE_CONFLICT', 'An active rule with the same configuration already exists');
    throw error;
  });
};

export const listGoalAutomationRules = async (prisma: PrismaClient, householdId: string, userId: string, goalId?: string): Promise<GoalAutomationRule[]> => {
  if (!(await findHouseholdMembership(prisma, householdId, userId))) return [];
  const accountIds = await visibleAccountIds(prisma, householdId, userId);
  if (accountIds.length === 0) return [];
  if (goalId !== undefined) {
    const goal = await prisma.goal.findFirst({ where: { id: goalId, householdId, accountId: { in: accountIds } }, select: { id: true } });
    if (!goal) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal was not found');
  }
  const rules = await prisma.goalAutomationRule.findMany({
    where: { householdId, deletedAt: null, goal: { accountId: { in: accountIds } }, fundingAccountId: { in: accountIds }, OR: [{ triggerAccountId: null }, { triggerAccountId: { in: accountIds } }], ...(goalId ? { goalId } : {}) },
    orderBy: { createdAt: 'asc' }
  });
  const creatorIds = [...new Set(rules.map((rule) => rule.createdByUserId))];
  const memberships = creatorIds.length === 0 ? [] : await prisma.householdMembership.findMany({ where: { householdId, userId: { in: creatorIds } }, select: { userId: true } });
  const memberIds = new Set(memberships.map((membership) => membership.userId));
  return rules.filter((rule) => memberIds.has(rule.createdByUserId) && accountIds.includes(rule.fundingAccountId) && (rule.triggerAccountId === null || accountIds.includes(rule.triggerAccountId)));
};

export const updateGoalAutomationRule = async (prisma: PrismaClient, householdId: string, ruleId: string, input: UpdateGoalAutomationRuleInput, goalId?: string): Promise<GoalAutomationRule> => {
  const existing = await prisma.goalAutomationRule.findFirst({ where: { id: ruleId, householdId, deletedAt: null }, include: { goal: { include: { account: true } } } });
  if (!existing || goalId !== undefined && existing.goalId !== goalId) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal automation rule was not found');
  if (!(await findHouseholdMembership(prisma, householdId, existing.createdByUserId))) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal automation rule was not found');

  const accountIds = await visibleAccountIds(prisma, householdId, input.userId);
  if (!accountIds.includes(existing.goal.accountId)) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal automation rule was not found');
  const fundingAccountId = input.fundingAccountId ?? existing.fundingAccountId;
  const triggerAccountId = 'triggerAccountId' in input ? input.triggerAccountId ?? null : existing.triggerAccountId;
  const triggerAccountChanged = triggerAccountId !== existing.triggerAccountId;
  await loadRuleAccounts(prisma, householdId, input.userId, existing.goalId, fundingAccountId, triggerAccountId);

  const fixedAmount = 'fixedAmount' in input ? optionalMoney(input.fixedAmount, 'fixedAmount') : existing.fixedAmount;
  const dayOfMonth = 'dayOfMonth' in input ? input.dayOfMonth ?? null : existing.dayOfMonth;
  const percentage = 'percentage' in input ? optionalMoney(input.percentage, 'percentage') : existing.percentage;
  const incomeThreshold = 'incomeThreshold' in input ? optionalMoney(input.incomeThreshold, 'incomeThreshold') : existing.incomeThreshold;
  const roundUpToAmount = 'roundUpToAmount' in input ? optionalMoney(input.roundUpToAmount, 'roundUpToAmount') : existing.roundUpToAmount;
  validateRuleShape({ ruleType: existing.ruleType, fixedAmount, dayOfMonth, percentage, incomeThreshold, roundUpToAmount, triggerAccountId });

  return prisma.goalAutomationRule.update({
    where: { id: ruleId },
    data: {
      fundingAccountId,
      triggerAccountId,
      startsOn: input.startsOn === undefined ? existing.startsOn : parseDate(input.startsOn, 'startsOn'),
      isActive: input.isActive ?? existing.isActive,
      fixedAmount,
      dayOfMonth,
      percentage,
      incomeThreshold,
      roundUpToAmount,
      ...(triggerAccountChanged ? { roundUpCursorDate: null, roundUpCursorId: null } : {})
    }
  }).catch((error: unknown) => {
    if (isUniqueConstraintViolation(error)) throw new GoalServiceError('GOAL_RULE_CONFLICT', 'An active rule with the same configuration already exists');
    throw error;
  });
};

export const deleteGoalAutomationRule = async (prisma: PrismaClient, householdId: string, ruleId: string, userId: string, goalId?: string): Promise<void> => {
  if (!(await findHouseholdMembership(prisma, householdId, userId))) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal automation rule was not found');
  const accountIds = await visibleAccountIds(prisma, householdId, userId);
  const goal = goalId === undefined ? null : await prisma.goal.findFirst({ where: { id: goalId, householdId, accountId: { in: accountIds } }, select: { id: true, status: true } });
  if (goalId !== undefined && !goal) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal automation rule was not found');
  if (goal?.status === 'ARCHIVED') throw new GoalServiceError('GOAL_INVALID_STATE', 'Archived goals are read-only');
  const rule = await prisma.goalAutomationRule.findFirst({
    where: {
      id: ruleId,
      householdId,
      deletedAt: null,
      ...(goalId ? { goalId } : {}),
      goal: { accountId: { in: accountIds } },
      fundingAccountId: { in: accountIds },
      OR: [{ triggerAccountId: null }, { triggerAccountId: { in: accountIds } }]
    },
    select: { id: true, createdByUserId: true }
  });
  if (!rule) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal automation rule was not found');
  if (!(await findHouseholdMembership(prisma, householdId, rule.createdByUserId))) throw new GoalServiceError('GOAL_NOT_FOUND', 'Goal automation rule was not found');
  await prisma.goalAutomationRule.update({ where: { id: ruleId }, data: { isActive: false, deletedAt: new Date(), roundUpCursorDate: null, roundUpCursorId: null } });
};
