import crypto from 'node:crypto';
import { type GoalAutomationRule, type Prisma, type PrismaClient } from '../generated/client/index.js';
import { getWarsawDate, MAX_AUTOMATION_CATCH_UP_MONTHS, monthEnd, monthKey, monthStart } from './goal-automation-calendar.js';
import { dateKey, zero } from './goal-input.js';
import { isVisibleAccountForUser } from './goal-ledger.js';
import { createGoalMovement } from './goal-movement.service.js';
import { GoalServiceError } from './goal-service-error.js';

export interface RunGoalAutomationsResult {
  processedRules: number;
  createdMovementCount: number;
  skippedMovementCount: number;
  failedOperationCount: number;
}

const MAX_ROUND_UP_TRANSACTIONS_PER_RULE_PER_RUN = 500;

const stableAutomationEventKey = (rule: GoalAutomationRule, eventIdentity: string): string => `goal-automation:${crypto.createHash('sha256').update([
  rule.householdId, rule.goalId, rule.automationIdentity, eventIdentity
].join(':')).digest('hex')}`;

const completedMonthStarts = (asOfDate: Date, startsOn: Date): Date[] => {
  const first = monthStart(startsOn);
  const last = monthStart(asOfDate);
  const months: Date[] = [];
  for (let cursor = new Date(first); cursor < last; cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))) months.push(cursor);
  return months.slice(-MAX_AUTOMATION_CATCH_UP_MONTHS);
};

const buildFixedDates = (rule: GoalAutomationRule, asOfDate: Date): Date[] => {
  const firstMonth = monthStart(rule.startsOn);
  const lastMonth = monthStart(asOfDate);
  const months: Date[] = [];
  for (let cursor = new Date(firstMonth); cursor <= lastMonth; cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))) months.push(cursor);
  return months.slice(-MAX_AUTOMATION_CATCH_UP_MONTHS).map((month) => new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), rule.dayOfMonth!))).filter((date) => date >= rule.startsOn && date <= asOfDate);
};

export const runGoalAutomations = async (prisma: PrismaClient, asOfDate = new Date()): Promise<RunGoalAutomationsResult> => {
  const calendarDate = getWarsawDate(asOfDate);
  const candidateRules = await prisma.goalAutomationRule.findMany({
    where: { deletedAt: null, isActive: true, startsOn: { lte: calendarDate } },
    include: { goal: { include: { account: true } }, fundingAccount: true, triggerAccount: true },
    orderBy: { createdAt: 'asc' }
  });
  if (candidateRules.length === 0) return { processedRules: 0, createdMovementCount: 0, skippedMovementCount: 0, failedOperationCount: 0 };

  const activeMemberships = await prisma.householdMembership.findMany({
    where: { householdId: { in: [...new Set(candidateRules.map((rule) => rule.householdId))] }, userId: { in: [...new Set(candidateRules.map((rule) => rule.createdByUserId))] } },
    select: { householdId: true, userId: true }
  });
  const activeMembershipKeys = new Set(activeMemberships.map((membership) => `${membership.householdId}:${membership.userId}`));
  const rules = candidateRules.filter((rule) => activeMembershipKeys.has(`${rule.householdId}:${rule.createdByUserId}`));
  if (rules.length === 0) return { processedRules: candidateRules.length, createdMovementCount: 0, skippedMovementCount: candidateRules.length, failedOperationCount: 0 };

  let createdMovementCount = 0;
  let skippedMovementCount = 0;
  let failedOperationCount = 0;
  for (const rule of rules) {
    if (!isVisibleAccountForUser(rule.goal.account, rule.createdByUserId) || !isVisibleAccountForUser(rule.fundingAccount, rule.createdByUserId) || rule.fundingAccountId === rule.goal.accountId || rule.triggerAccount && !isVisibleAccountForUser(rule.triggerAccount, rule.createdByUserId)) {
      skippedMovementCount += 1;
      continue;
    }

    const operations: Array<{ amount: Prisma.Decimal; effectiveDate: Date; idempotencyKey: string; sourceTransactionId?: string; calculationWindowStart?: Date; calculationWindowEnd?: Date }> = [];
    if (rule.ruleType === 'FIXED_ON_DAY') {
      for (const effectiveDate of buildFixedDates(rule, calendarDate)) {
        operations.push({ amount: rule.fixedAmount!, effectiveDate, idempotencyKey: stableAutomationEventKey(rule, `fixed:${monthKey(effectiveDate)}`) });
      }
    } else if (rule.ruleType === 'PERCENT_OF_INCOME_OVER_THRESHOLD') {
      for (const month of completedMonthStarts(calendarDate, rule.startsOn)) {
        const incomeStart = rule.startsOn > month ? rule.startsOn : month;
        const incomeResult = await prisma.householdTransaction.aggregate({
          where: { householdId: rule.householdId, accountId: rule.triggerAccountId!, transferGroupId: null, amount: { gt: 0 }, date: { gte: incomeStart, lte: monthEnd(month) } },
          _sum: { amount: true }
        });
        const income = incomeResult._sum.amount ?? zero();
        const excess = income.sub(rule.incomeThreshold!).gt(0) ? income.sub(rule.incomeThreshold!) : zero();
        const amount = excess.mul(rule.percentage!).div(100).toDecimalPlaces(2);
        if (amount.gt(0)) operations.push({ amount, effectiveDate: monthEnd(month), idempotencyKey: stableAutomationEventKey(rule, `income:${monthKey(month)}`), calculationWindowStart: month, calculationWindowEnd: monthEnd(month) });
      }
    } else {
      const sourceTransactions = await prisma.householdTransaction.findMany({
        where: {
          householdId: rule.householdId,
          accountId: rule.triggerAccountId!,
          transferGroupId: null,
          amount: { lt: 0 },
          date: { gte: rule.startsOn, lte: calendarDate },
          ...(rule.roundUpCursorDate && rule.roundUpCursorId ? { OR: [{ date: { gt: rule.roundUpCursorDate } }, { date: rule.roundUpCursorDate, id: { gt: rule.roundUpCursorId } }] } : {})
        },
        select: { id: true, accountId: true, amount: true, date: true },
        orderBy: [{ date: 'asc' }, { id: 'asc' }],
        take: MAX_ROUND_UP_TRANSACTIONS_PER_RULE_PER_RUN + 1
      });
      for (const transaction of sourceTransactions.slice(0, MAX_ROUND_UP_TRANSACTIONS_PER_RULE_PER_RUN)) {
        const transactionAmount = transaction.amount.abs();
        const amount = transactionAmount.div(rule.roundUpToAmount!).ceil().mul(rule.roundUpToAmount!).sub(transactionAmount).toDecimalPlaces(2);
        if (amount.gt(0)) operations.push({ amount, effectiveDate: transaction.date, idempotencyKey: stableAutomationEventKey(rule, `round-up:${transaction.id}`), sourceTransactionId: transaction.id, calculationWindowStart: transaction.date, calculationWindowEnd: transaction.date });
      }

      // Advance only after the page is handled. A failed source operation stays
      // at the cursor so a later sweep can retry it instead of losing it.
      let canAdvanceCursor = true;
      for (const operation of operations) {
        const result = await createGoalMovement(prisma, {
          householdId: rule.householdId,
          userId: rule.createdByUserId,
          goalId: rule.goalId,
          accountId: rule.fundingAccountId,
          direction: 'ADD',
          amount: operation.amount.toFixed(2),
          effectiveDate: dateKey(operation.effectiveDate),
          idempotencyKey: operation.idempotencyKey,
          source: 'ROUND_UP',
          createdByUserId: rule.createdByUserId,
          automationRuleId: rule.id,
          ...(operation.sourceTransactionId ? { sourceTransactionId: operation.sourceTransactionId } : {}),
          ...(operation.sourceTransactionId && rule.triggerAccountId ? { sourceTransactionAccountId: rule.triggerAccountId } : {}),
          ...(operation.calculationWindowStart ? { calculationWindowStart: dateKey(operation.calculationWindowStart) } : {}),
          ...(operation.calculationWindowEnd ? { calculationWindowEnd: dateKey(operation.calculationWindowEnd) } : {})
        }).catch((error: unknown) => {
          if (error instanceof GoalServiceError && (error.code === 'SOURCE_ACCOUNT_FUNDS_INSUFFICIENT' || error.code === 'GOAL_INVALID_STATE' || error.code === 'GOAL_TARGET_EXCEEDED')) {
            if (error.code === 'SOURCE_ACCOUNT_FUNDS_INSUFFICIENT') canAdvanceCursor = false;
            return null;
          }
          failedOperationCount += 1;
          canAdvanceCursor = false;
          return null;
        });
        if (result?.replayed) skippedMovementCount += 1;
        else if (result) createdMovementCount += 1;
        else skippedMovementCount += 1;
        if (!canAdvanceCursor) break;
      }

      const lastProcessedSourceTransaction = sourceTransactions[Math.min(sourceTransactions.length, MAX_ROUND_UP_TRANSACTIONS_PER_RULE_PER_RUN) - 1];
      if (canAdvanceCursor && lastProcessedSourceTransaction) {
        await prisma.goalAutomationRule.update({ where: { id: rule.id }, data: { roundUpCursorDate: lastProcessedSourceTransaction.date, roundUpCursorId: lastProcessedSourceTransaction.id } });
      }
      continue;
    }

    for (const operation of operations) {
      const result = await createGoalMovement(prisma, {
        householdId: rule.householdId,
        userId: rule.createdByUserId,
        goalId: rule.goalId,
        accountId: rule.fundingAccountId,
        direction: 'ADD',
        amount: operation.amount.toFixed(2),
        effectiveDate: dateKey(operation.effectiveDate),
        idempotencyKey: operation.idempotencyKey,
        source: 'AUTOMATION',
        createdByUserId: rule.createdByUserId,
        automationRuleId: rule.id,
        ...(operation.sourceTransactionId ? { sourceTransactionId: operation.sourceTransactionId } : {}),
        ...(operation.sourceTransactionId && rule.triggerAccountId ? { sourceTransactionAccountId: rule.triggerAccountId } : {}),
        ...(operation.calculationWindowStart ? { calculationWindowStart: dateKey(operation.calculationWindowStart) } : {}),
        ...(operation.calculationWindowEnd ? { calculationWindowEnd: dateKey(operation.calculationWindowEnd) } : {})
      }).catch((error: unknown) => {
        if (error instanceof GoalServiceError && (error.code === 'SOURCE_ACCOUNT_FUNDS_INSUFFICIENT' || error.code === 'GOAL_INVALID_STATE' || error.code === 'GOAL_TARGET_EXCEEDED')) return null;
        failedOperationCount += 1;
        return null;
      });
      if (result?.replayed) skippedMovementCount += 1;
      else if (result) createdMovementCount += 1;
      else skippedMovementCount += 1;
    }
  }

  return { processedRules: rules.length, createdMovementCount, skippedMovementCount, failedOperationCount };
};
