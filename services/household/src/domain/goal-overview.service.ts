import { type Prisma, type PrismaClient } from '../generated/client/index.js';
import { getWarsawDate, monthEnd, monthKey, monthStart } from './goal-automation-calendar.js';
import { dateKey, zero } from './goal-input.js';
import { listGoalsForVisibleAccountIds, type GoalWithAccount } from './goal-read.service.js';
import { visibleAccountIds } from './household-account.service.js';

export interface GoalOverviewItem {
  goal: GoalWithAccount;
  monthlyDemand: string;
  allocation: string;
  shortfall: string;
  forecastDate: string | null;
  forecastBasis: 'FIXED_RULES_ONLY' | 'NONE';
  hasVariableRules: boolean;
}

export interface GoalsOverview {
  goals: GoalOverviewItem[];
  averageMonthlySurplus: string;
  availableForGoals: string;
  scheduledMonthlyDemand: string;
  fixedAutomationMonthlyDemand: string;
  forecastBasis: 'FIXED_RULES_ONLY' | 'NONE';
  hasVariableRules: boolean;
  lookbackMonths: string[];
}

const addMonths = (value: Date, months: number): Date => new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth() + months, value.getUTCDate()));

export const getGoalsOverview = async (prisma: PrismaClient, householdId: string, userId: string, asOfDate = new Date()): Promise<GoalsOverview> => {
  const visibleIds = await visibleAccountIds(prisma, householdId, userId);
  const goals = await listGoalsForVisibleAccountIds(prisma, householdId, userId, visibleIds);
  const calendarDate = getWarsawDate(asOfDate);
  const completedMonths = [0, 1, 2].map((offset) => new Date(Date.UTC(calendarDate.getUTCFullYear(), calendarDate.getUTCMonth() - offset - 1, 1))).reverse();
  const lookbackStart = completedMonths[0] ?? monthStart(calendarDate);
  const lookbackEnd = completedMonths[2] ? monthEnd(completedMonths[2]!) : monthEnd(lookbackStart);
  const transactions = visibleIds.length === 0 ? [] : await prisma.householdTransaction.findMany({
    where: { householdId, accountId: { in: visibleIds }, transferGroupId: null, date: { gte: lookbackStart, lte: lookbackEnd } },
    select: { amount: true, date: true }
  });

  const surplusByMonth = new Map(completedMonths.map((month) => [monthKey(month), { income: zero(), expense: zero() }]));
  for (const transaction of transactions) {
    const bucket = surplusByMonth.get(monthKey(transaction.date));
    if (!bucket) continue;
    if (transaction.amount.gte(0)) bucket.income = bucket.income.add(transaction.amount);
    else bucket.expense = bucket.expense.add(transaction.amount.abs());
  }
  let totalSurplus = zero();
  for (const bucket of surplusByMonth.values()) totalSurplus = totalSurplus.add(bucket.income.sub(bucket.expense));
  const averageMonthlySurplus = totalSurplus.div(3).toDecimalPlaces(2);
  const availableForGoals = averageMonthlySurplus.gt(0) ? averageMonthlySurplus : zero();

  const activeGoals = goals.filter((goal) => goal.status === 'ACTIVE');
  let scheduledMonthlyDemand = zero();
  let fixedAutomationMonthlyDemand = zero();
  let hasVariableRules = false;
  const demandByGoal = new Map<string, Prisma.Decimal>();
  for (const goal of activeGoals) {
    const demand = goal.monthlyAmount ?? zero();
    demandByGoal.set(goal.id, demand);
    scheduledMonthlyDemand = scheduledMonthlyDemand.add(demand);
    for (const rule of goal.activeRules) {
      if (rule.ruleType === 'FIXED_ON_DAY') fixedAutomationMonthlyDemand = fixedAutomationMonthlyDemand.add(rule.fixedAmount ?? zero());
      else hasVariableRules = true;
    }
  }

  const items = goals.map((goal) => {
    const demand = demandByGoal.get(goal.id) ?? zero();
    const allocation = scheduledMonthlyDemand.gt(0) && demand.gt(0) ? availableForGoals.mul(demand).div(scheduledMonthlyDemand).toDecimalPlaces(2) : zero();
    const shortfall = demand.sub(allocation).gt(0) ? demand.sub(allocation).toDecimalPlaces(2) : zero();
    const fixedAmount = goal.activeRules.filter((rule) => rule.ruleType === 'FIXED_ON_DAY').reduce((sum, rule) => sum.add(rule.fixedAmount ?? zero()), zero());
    const headroom = goal.targetAmount?.sub(goal.currentAmount) ?? null;
    const forecastDate = headroom !== null && headroom.gt(0) && fixedAmount.gt(0)
      ? dateKey(addMonths(calendarDate, Number(headroom.div(fixedAmount).ceil())))
      : null;
    return {
      goal,
      monthlyDemand: demand.toFixed(2),
      allocation: allocation.toFixed(2),
      shortfall: shortfall.toFixed(2),
      forecastDate,
      forecastBasis: forecastDate ? 'FIXED_RULES_ONLY' as const : 'NONE' as const,
      hasVariableRules: goal.activeRules.some((rule) => rule.ruleType !== 'FIXED_ON_DAY')
    };
  });

  return {
    goals: items,
    averageMonthlySurplus: averageMonthlySurplus.toFixed(2),
    availableForGoals: availableForGoals.toFixed(2),
    scheduledMonthlyDemand: scheduledMonthlyDemand.toFixed(2),
    fixedAutomationMonthlyDemand: fixedAutomationMonthlyDemand.toFixed(2),
    forecastBasis: goals.some((goal) => goal.activeRules.some((rule) => rule.ruleType === 'FIXED_ON_DAY')) ? 'FIXED_RULES_ONLY' : 'NONE',
    hasVariableRules,
    lookbackMonths: completedMonths.map(monthKey)
  };
};
