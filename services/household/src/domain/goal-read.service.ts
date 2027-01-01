import { type Goal, type GoalAutomationRule, type GoalMovement, type HouseholdAccount, type PrismaClient } from '../generated/client/index.js';
import { zero } from './goal-input.js';
import { assertGoalReconciled, getAccountBalance } from './goal-ledger.js';
import { visibleAccountIds } from './household-account.service.js';
import { findHouseholdMembership } from './household.service.js';

export interface GoalWithAccount extends Goal {
  account: HouseholdAccount;
  activeRules: GoalAutomationRule[];
  accountBalance: string;
}

export interface GoalDetail {
  goal: GoalWithAccount;
  movements: GoalMovement[];
  totals: { added: string; withdrawn: string };
}

const filterRulesForCurrentMember = async (prisma: PrismaClient, householdId: string, userId: string, accountIds: string[], rules: GoalAutomationRule[]): Promise<GoalAutomationRule[]> => {
  if (rules.length === 0) return [];
  const creatorIds = [...new Set(rules.map((rule) => rule.createdByUserId))];
  const memberships = await prisma.householdMembership.findMany({ where: { householdId, userId: { in: creatorIds } }, select: { userId: true } });
  const memberIds = new Set(memberships.map((membership) => membership.userId));
  return rules.filter((rule) => memberIds.has(rule.createdByUserId) && accountIds.includes(rule.fundingAccountId) && (rule.triggerAccountId === null || accountIds.includes(rule.triggerAccountId)));
};

export const listGoalsForVisibleAccountIds = async (prisma: PrismaClient, householdId: string, userId: string, accountIds: string[]): Promise<GoalWithAccount[]> => {
  if (accountIds.length === 0) return [];

  const goals = await prisma.goal.findMany({
    where: { householdId, accountId: { in: accountIds } },
    include: {
      account: true,
      automationRules: {
        where: { deletedAt: null, isActive: true, fundingAccountId: { in: accountIds }, OR: [{ triggerAccountId: null }, { triggerAccountId: { in: accountIds } }] },
        orderBy: { createdAt: 'asc' }
      }
    },
    orderBy: { createdAt: 'asc' }
  });
  if (goals.length === 0) return [];

  const balances = await prisma.householdTransaction.groupBy({
    by: ['accountId'],
    where: { householdId, accountId: { in: [...new Set(goals.map((goal) => goal.accountId))] } },
    _sum: { amount: true }
  });
  const movementSums = await prisma.goalMovement.groupBy({
    by: ['goalId'],
    where: { householdId, goalId: { in: goals.map((goal) => goal.id) } },
    _sum: { amount: true }
  });
  const movementSumByGoalId = new Map(movementSums.map((movementSum) => [movementSum.goalId, movementSum._sum.amount ?? zero()]));
  for (const goal of goals) assertGoalReconciled(goal.currentAmount, movementSumByGoalId.get(goal.id) ?? zero());
  const balanceByAccountId = new Map(balances.map((balance) => [balance.accountId, balance._sum.amount ?? zero()]));

  return Promise.all(goals.map(async (goal) => ({
    ...goal,
    activeRules: await filterRulesForCurrentMember(prisma, householdId, userId, accountIds, goal.automationRules),
    accountBalance: goal.account.openingBalance.add(balanceByAccountId.get(goal.accountId) ?? zero()).toFixed(2)
  })));
};

export const listGoals = async (prisma: PrismaClient, householdId: string, userId: string): Promise<GoalWithAccount[]> => {
  return listGoalsForVisibleAccountIds(prisma, householdId, userId, await visibleAccountIds(prisma, householdId, userId));
};

export const getGoalDetail = async (prisma: PrismaClient, householdId: string, userId: string, goalId: string): Promise<GoalDetail | null> => {
  if (!(await findHouseholdMembership(prisma, householdId, userId))) return null;
  const accountIds = await visibleAccountIds(prisma, householdId, userId);
  if (accountIds.length === 0) return null;

  const goal = await prisma.goal.findFirst({
    where: { id: goalId, householdId, accountId: { in: accountIds } },
    include: {
      account: true,
      automationRules: {
        where: { deletedAt: null, fundingAccountId: { in: accountIds }, OR: [{ triggerAccountId: null }, { triggerAccountId: { in: accountIds } }] },
        orderBy: { createdAt: 'asc' }
      }
    }
  });
  if (!goal) return null;

  const [movements, accountBalance, movementSum, added, withdrawn] = await Promise.all([
    prisma.goalMovement.findMany({ where: { householdId, goalId }, orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], take: 101 }),
    getAccountBalance(prisma, householdId, goal.account),
    prisma.goalMovement.aggregate({ where: { householdId, goalId }, _sum: { amount: true } }),
    prisma.goalMovement.aggregate({ where: { householdId, goalId, amount: { gte: 0 } }, _sum: { amount: true } }),
    prisma.goalMovement.aggregate({ where: { householdId, goalId, amount: { lt: 0 } }, _sum: { amount: true } })
  ]);
  assertGoalReconciled(goal.currentAmount, movementSum._sum.amount ?? zero());

  return {
    goal: { ...goal, activeRules: (await filterRulesForCurrentMember(prisma, householdId, userId, accountIds, goal.automationRules)).filter((rule) => rule.isActive), accountBalance: accountBalance.toFixed(2) },
    movements: movements.slice(0, 100),
    totals: { added: (added._sum.amount ?? zero()).toFixed(2), withdrawn: (withdrawn._sum.amount ?? zero()).abs().toFixed(2) }
  };
};
