import { Prisma, type PrismaClient } from '../generated/client/index.js';
import { visibleAccountIds, type HouseholdAccountWithBalance } from './household-account.service.js';

export interface MonthlyInOutSummary {
  month: string; // YYYY-MM
  income: string;
  expense: string;
}

export interface HouseholdMoneySummary {
  moneyIn: string;
  moneyOut: string;
  netWorth: string;
  netWorthChangePercent: string;
  savingsRatePercent: string;
  savingsAmountThisMonth: string;
}

// ── Reporting ────────────────────────────────────────────────────────────────

/**
 * Feeds the dashboard's 6-month in/out chart. Excludes transfers (same
 * transferGroupId IS NULL predicate as every other income/expense aggregate)
 * and is scoped to the accounts visible to the requesting user. Anchored on
 * the current month unless `anchorMonth` (YYYY-MM) is given — the last entry
 * of the returned array is always the anchor month, so dashboard callers can
 * read this month's totals off the tail instead of running a second query.
 */
export const getMonthlyInOutSummary = async (
  prisma: PrismaClient,
  householdId: string,
  userId: string,
  monthsBack = 6,
  anchorMonth?: string
): Promise<MonthlyInOutSummary[]> => {
  const accountIds = await visibleAccountIds(prisma, householdId, userId);
  if (accountIds.length === 0) {
    return [];
  }

  const now = new Date();
  const [anchorYear, anchorMonthNumber] = anchorMonth
    ? anchorMonth.split('-').map(Number)
    : [now.getUTCFullYear(), now.getUTCMonth() + 1];

  const rangeStart = new Date(Date.UTC(anchorYear!, anchorMonthNumber! - 1 - (monthsBack - 1), 1));

  const transactions = await prisma.householdTransaction.findMany({
    where: {
      householdId,
      accountId: { in: accountIds },
      transferGroupId: null,
      date: { gte: rangeStart }
    },
    select: { amount: true, date: true }
  });

  const summaryByMonth = new Map<string, { income: Prisma.Decimal; expense: Prisma.Decimal }>();
  for (let offset = monthsBack - 1; offset >= 0; offset -= 1) {
    const monthDate = new Date(Date.UTC(anchorYear!, anchorMonthNumber! - 1 - offset, 1));
    const monthKey = `${monthDate.getUTCFullYear()}-${String(monthDate.getUTCMonth() + 1).padStart(2, '0')}`;
    summaryByMonth.set(monthKey, { income: new Prisma.Decimal(0), expense: new Prisma.Decimal(0) });
  }

  for (const transaction of transactions) {
    const monthKey = `${transaction.date.getUTCFullYear()}-${String(transaction.date.getUTCMonth() + 1).padStart(2, '0')}`;
    const bucket = summaryByMonth.get(monthKey);
    if (!bucket) continue;

    const amount = new Prisma.Decimal(transaction.amount);
    if (amount.gte(0)) {
      bucket.income = bucket.income.add(amount);
    } else {
      bucket.expense = bucket.expense.add(amount.abs());
    }
  }

  return Array.from(summaryByMonth.entries()).map(([month, totals]) => ({
    month,
    income: totals.income.toFixed(2),
    expense: totals.expense.toFixed(2)
  }));
};

/**
 * Derives the dashboard's headline money numbers from data the caller
 * already fetched (visible accounts with balance, and the monthly in/out
 * series) — a pure calculation, no extra database round trip.
 *
 * netWorthChangePercent has no historical balance snapshot to compare
 * against, so it's approximated as this month's net-worth-affecting flow
 * (moneyIn - moneyOut, transfers excluded) against the net worth that flow
 * implies for the start of the month (current net worth minus that flow).
 *
 * savingsRatePercent/savingsAmountThisMonth use the moneyIn - moneyOut
 * surplus definition rather than tracing transfers into savings-type
 * accounts — simpler, and correct for any household regardless of whether
 * it actually moves savings into a separate account.
 */
export const calculateMoneySummary = (
  accounts: HouseholdAccountWithBalance[],
  monthlyInOut: MonthlyInOutSummary[]
): HouseholdMoneySummary => {
  const netWorth = accounts.reduce((total, account) => total.add(account.balance), new Prisma.Decimal(0));

  const currentMonth = monthlyInOut[monthlyInOut.length - 1];
  const moneyIn = new Prisma.Decimal(currentMonth?.income ?? '0');
  const moneyOut = new Prisma.Decimal(currentMonth?.expense ?? '0');
  const savingsAmountThisMonth = moneyIn.sub(moneyOut);
  const netWorthAtStartOfMonth = netWorth.sub(savingsAmountThisMonth);

  return {
    moneyIn: moneyIn.toFixed(2),
    moneyOut: moneyOut.toFixed(2),
    netWorth: netWorth.toFixed(2),
    netWorthChangePercent: !netWorthAtStartOfMonth.eq(0)
      ? savingsAmountThisMonth.div(netWorthAtStartOfMonth.abs()).mul(100).toFixed(2)
      : '0.00',
    savingsRatePercent: !moneyIn.eq(0) ? savingsAmountThisMonth.div(moneyIn).mul(100).toFixed(2) : '0.00',
    savingsAmountThisMonth: savingsAmountThisMonth.toFixed(2)
  };
};
