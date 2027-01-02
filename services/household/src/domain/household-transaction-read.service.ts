import { Prisma, type HouseholdTransaction, type PrismaClient } from '../generated/client/index.js';
import { visibleAccountIds } from './household-account.service.js';

export interface ListHouseholdTransactionsFilter {
  accountId?: string;
  categoryId?: string;
  dateFrom?: string;
  dateTo?: string;
  tag?: string;
  excludeTransfers?: boolean;
  search?: string;
  direction?: 'in' | 'out';
  importBatchId?: string;
  uncategorized?: boolean;
  page?: number;
  limit?: number;
}

export interface ListHouseholdTransactionsResult {
  data: HouseholdTransaction[];
  total: number;
  page: number;
  limit: number;
  moneyIn: string;
  moneyOut: string;
}

// ── Listing ──────────────────────────────────────────────────────────────────

/**
 * Lists ledger transactions matching the given filter, paginated. `total`,
 * `moneyIn` and `moneyOut` are computed over every matching transaction (not
 * just the returned page), so pagination controls and the ledger's in/out
 * footer stay consistent with each other from a single call. The full
 * matching set is fetched once (amount only, no `data` duplication) rather
 * than run a separate COUNT/SUM query, keeping this to two queries total.
 */
export const listTransactions = async (
  prisma: PrismaClient,
  householdId: string,
  userId: string,
  filter: ListHouseholdTransactionsFilter = {}
): Promise<ListHouseholdTransactionsResult> => {
  const accountIds = await visibleAccountIds(prisma, householdId, userId);
  const page = filter.page ?? 1;
  const limit = filter.limit ?? 50;

  if (accountIds.length === 0) {
    return { data: [], total: 0, page, limit, moneyIn: '0.00', moneyOut: '0.00' };
  }

  const dateFilter: { gte?: Date; lte?: Date } = {};
  if (filter.dateFrom) dateFilter.gte = new Date(filter.dateFrom);
  if (filter.dateTo) dateFilter.lte = new Date(filter.dateTo);

  const search = filter.search?.trim();
  const searchedAmount = search ? Number(search.replace(',', '.')) : NaN;

  if (filter.accountId && !accountIds.includes(filter.accountId)) {
    return { data: [], total: 0, page, limit, moneyIn: '0.00', moneyOut: '0.00' };
  }

  const where = {
    householdId,
    accountId: filter.accountId ? filter.accountId : { in: accountIds },
    ...(filter.importBatchId ? { importBatchId: filter.importBatchId } : {}),
    ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
    ...(filter.uncategorized ? { categoryId: null } : {}),
    ...(filter.tag ? { tag: filter.tag } : {}),
    ...(filter.excludeTransfers ? { transferGroupId: null } : {}),
    ...(filter.direction === 'in' ? { amount: { gte: '0' } } : {}),
    ...(filter.direction === 'out' ? { amount: { lt: '0' } } : {}),
    ...(Object.keys(dateFilter).length > 0 ? { date: dateFilter } : {}),
    ...(search
      ? {
          OR: [
            { payee: { contains: search, mode: 'insensitive' as const } },
            { note: { contains: search, mode: 'insensitive' as const } },
            { bankDescription: { contains: search, mode: 'insensitive' as const } },
            ...(Number.isFinite(searchedAmount) ? [{ amount: searchedAmount.toString() }, { amount: (-searchedAmount).toString() }] : [])
          ]
        }
      : {})
  };

  const [data, matchingTransactions] = await Promise.all([
    prisma.householdTransaction.findMany({
      where,
      orderBy: { date: 'desc' },
      take: limit,
      skip: (page - 1) * limit
    }),
    prisma.householdTransaction.findMany({ where, select: { amount: true, transferGroupId: true } })
  ]);

  // moneyIn/moneyOut are an income/expense aggregate, so transfer legs are
  // always excluded regardless of the `excludeTransfers` row-display filter —
  // a transfer between your own accounts is not income or spending.
  let moneyIn = new Prisma.Decimal(0);
  let moneyOut = new Prisma.Decimal(0);
  for (const transaction of matchingTransactions) {
    if (transaction.transferGroupId) continue;
    if (transaction.amount.gte(0)) {
      moneyIn = moneyIn.add(transaction.amount);
    } else {
      moneyOut = moneyOut.add(transaction.amount.abs());
    }
  }

  return { data, total: matchingTransactions.length, page, limit, moneyIn: moneyIn.toFixed(2), moneyOut: moneyOut.toFixed(2) };
};

export const getVisibleTransaction = async (
  prisma: PrismaClient,
  householdId: string,
  userId: string,
  transactionId: string
): Promise<HouseholdTransaction | null> => {
  const accountIds = await visibleAccountIds(prisma, householdId, userId);
  const transaction = await prisma.householdTransaction.findFirst({ where: { id: transactionId, householdId } });

  if (!transaction || !accountIds.includes(transaction.accountId)) {
    return null;
  }

  return transaction;
};
