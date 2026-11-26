import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '../generated/client/index.js';
import { visibleAccountIds } from './household-account.service.js';
import { categoryForPayee } from './categorization-rule.service.js';

const previewLifetime = 30 * 60 * 1000;
const receiptLifetime = 24 * 60 * 60 * 1000;
export const maximumStatementRows = 1000;

export class StatementImportError extends Error {
  constructor(readonly code: string, readonly statusCode = 400) {
    super(code);
  }
}

export interface StatementSourceRow {
  date: string;
  amount: string;
  payee: string;
  bankDescription: string | null;
}

export type StatementRowStatus = 'INVALID' | 'ALREADY_IN_LEDGER' | 'MATCHES_COMMITMENT' | 'RULE' | 'NEW' | 'NEEDS_CATEGORY';

interface StatementRow extends StatementSourceRow {
  index: number;
  issue: 'INVALID_ROW' | 'POSSIBLE_DUPLICATE' | null;
}

// The row as stored in the session. matchedTransactionId never leaves the server.
interface StatementPreviewRow extends StatementRow {
  status: StatementRowStatus;
  suggestedCategoryId: string | null;
  matchedTransactionId: string | null;
  matchedCommitmentName: string | null;
  matchedCategoryId: string | null;
}

const commitmentMatchWindowDays = 5;
const millisecondsPerDay = 24 * 60 * 60 * 1000;
const maximumOpenStatementSessions = 5;

async function statementAccount(database: Prisma.TransactionClient, householdId: string, userId: string, accountId: string) {
  const account = await database.householdAccount.findFirst({
    where: { id: accountId, householdId, household: { memberships: { some: { userId } } } },
    select: { openingBalance: true, household: { select: { currency: true } } }
  });
  const accessibleAccountIds = await visibleAccountIds(database, householdId, userId);
  if (!account || !accessibleAccountIds.includes(accountId)) {
    throw new StatementImportError('ACCOUNT_NOT_FOUND', 404);
  }
  return { currency: account.household.currency, openingBalance: account.openingBalance, accessibleAccountIds };
}

export { statementAccount };

function normalizeStatementRow(source: StatementSourceRow, index: number): StatementRow {
  const date = source.date.trim().replace(/^(\d{2})[./-](\d{2})[./-](\d{4})$/, '$3-$2-$1');
  const amount = source.amount.trim().replace(/[ \u00a0\u202f]/g, '').replace(',', '.');
  const payee = source.payee.trim();
  const bankDescription = source.bankDescription?.trim() || null;
  const parsedDate = /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date) : null;
  const valid = parsedDate && Number.isFinite(parsedDate.valueOf()) && parsedDate.toISOString().startsWith(date)
    && /^[+-]?\d{1,13}(?:\.\d{1,2})?$/.test(amount) && payee.length > 0 && payee.length <= 255
    && (bankDescription?.length ?? 0) <= 2000;
  return { index, date, amount: valid ? new Prisma.Decimal(amount).toFixed(2) : amount, payee, bankDescription,
    issue: valid ? null : 'INVALID_ROW' };
}

const duplicateKey = (row: StatementSourceRow) => JSON.stringify([row.date, row.amount, row.payee.toLowerCase()]);

async function possibleDuplicates(database: Prisma.TransactionClient, accountId: string, rows: StatementRow[]) {
  if (!rows.length) return new Set<string>();
  const dates = rows.map((row) => row.date).sort();
  const existing = await database.householdTransaction.findMany({
    where: { accountId, date: { gte: new Date(dates[0]!), lte: new Date(dates[dates.length - 1]!) } },
    select: { date: true, amount: true, payee: true },
  });
  return new Set(existing.map((row) => duplicateKey({
    ...row, date: row.date.toISOString().slice(0, 10), amount: row.amount.toFixed(2), bankDescription: null
  })));
}

// A user keeps at most five open previews. Previews on the account being imported are replaced, so they are not counted.
export async function assertStatementSessionCapacity(database: Prisma.TransactionClient, userId: string, replacedAccountId: string) {
  const openSessions = await database.statementImport.count({
    where: { userId, accountId: { not: replacedAccountId }, confirmedAt: null, createdCount: null, expiresAt: { gt: new Date() } }
  });
  if (openSessions >= maximumOpenStatementSessions) throw new StatementImportError('STATEMENT_SESSION_LIMIT', 429);
}

export async function previewStatementFile(database: PrismaClient, scope: { householdId: string; accountId: string; userId: string },
  statement: { rows: StatementSourceRow[]; currency?: string; openingBalance?: string; closingBalance?: string }) {
  const { householdId, accountId, userId } = scope;
  const { currency, openingBalance, accessibleAccountIds } = await statementAccount(database, householdId, userId, accountId);
  if (statement.currency && statement.currency !== currency) throw new StatementImportError('CURRENCY_MISMATCH');
  if (!statement.rows.length || statement.rows.length > maximumStatementRows) throw new StatementImportError('STATEMENT_ROW_COUNT');
  const rows = statement.rows.map(normalizeStatementRow);
  const validRows = rows.filter((row) => !row.issue);
  const duplicates = await possibleDuplicates(database, accountId, validRows);
  for (const row of validRows) {
    if (duplicates.has(duplicateKey(row))) row.issue = 'POSSIBLE_DUPLICATE';
  }

  // Commitment matching: every candidate in one query, then a deterministic one-to-one pairing.
  const eligibleRows = validRows.filter((row) => !row.issue);
  const matches = new Map<number, { id: string; categoryId: string | null; commitmentName: string }>();
  if (eligibleRows.length) {
    const eligibleDates = eligibleRows.map((row) => row.date).sort();
    const windowStart = new Date(Date.parse(eligibleDates[0]!) - commitmentMatchWindowDays * millisecondsPerDay);
    const windowEnd = new Date(Date.parse(eligibleDates[eligibleDates.length - 1]!) + commitmentMatchWindowDays * millisecondsPerDay);
    const candidates = await database.householdTransaction.findMany({
      where: {
        householdId, accountId, commitmentId: { not: null }, commitment: { isAutomatic: true }, importBatchId: null,
        date: { gte: windowStart, lte: windowEnd }, amount: { in: [...new Set(eligibleRows.map((row) => row.amount))] }
      },
      select: { id: true, date: true, amount: true, categoryId: true, commitment: { select: { name: true } } }
    });
    const pairs = eligibleRows.flatMap((row) => candidates
      .filter((candidate) => new Prisma.Decimal(row.amount).equals(candidate.amount))
      .map((candidate) => ({ row, candidate, distance: Math.abs(Date.parse(row.date) - candidate.date.getTime()) / millisecondsPerDay }))
      .filter((pair) => pair.distance <= commitmentMatchWindowDays))
      .sort((first, second) => first.distance - second.distance || first.row.index - second.row.index
        || first.candidate.id.localeCompare(second.candidate.id));
    const pairedTransactions = new Set<string>();
    for (const { row, candidate } of pairs) {
      if (matches.has(row.index) || pairedTransactions.has(candidate.id)) continue;
      matches.set(row.index, { id: candidate.id, categoryId: candidate.categoryId, commitmentName: candidate.commitment!.name });
      pairedTransactions.add(candidate.id);
    }
  }

  // Suggestions: a rule first, then the manual history of the visible accounts, selected in SQL before the limit.
  const unmatchedRows = eligibleRows.filter((row) => !matches.has(row.index));
  const rules = unmatchedRows.length
    ? await database.categorizationRule.findMany({ where: { householdId }, orderBy: { createdAt: 'desc' } })
    : [];
  const ruleCategories = new Map(unmatchedRows.map((row) => [row.index, categoryForPayee(rules, row.payee)]));
  const payeeKeys = [...new Set(unmatchedRows.filter((row) => !ruleCategories.get(row.index)).map((row) => row.payee.toLowerCase()))];
  const history = payeeKeys.length
    ? await database.$queryRaw<{ payeeKey: string; categoryId: string }[]>`
        SELECT DISTINCT ON (lower(payee)) lower(payee) AS "payeeKey", "categoryId"
        FROM "HouseholdTransaction"
        WHERE "householdId" = ${householdId}
          AND "accountId" = ANY(${accessibleAccountIds}::text[])
          AND "categorizationSource" = 'MANUAL'
          AND "categoryId" IS NOT NULL
          AND "date" >= current_date - interval '12 months'
          AND lower(payee) = ANY(${payeeKeys}::text[])
        ORDER BY lower(payee), "date" DESC, "updatedAt" DESC
        LIMIT 1000`
    : [];
  const historyCategories = new Map(history.map((entry) => [entry.payeeKey, entry.categoryId]));

  const previewRows: StatementPreviewRow[] = rows.map((row) => {
    const match = matches.get(row.index);
    const ruleCategoryId = ruleCategories.get(row.index) ?? null;
    const historyCategoryId = ruleCategoryId ? null : historyCategories.get(row.payee.toLowerCase()) ?? null;
    const status: StatementRowStatus = row.issue === 'INVALID_ROW' ? 'INVALID'
      : row.issue === 'POSSIBLE_DUPLICATE' ? 'ALREADY_IN_LEDGER'
      : match ? 'MATCHES_COMMITMENT'
      : ruleCategoryId ? 'RULE'
      : historyCategoryId ? 'NEW'
      : 'NEEDS_CATEGORY';
    return {
      ...row, status,
      suggestedCategoryId: match ? null : ruleCategoryId ?? historyCategoryId,
      matchedTransactionId: match?.id ?? null,
      matchedCommitmentName: match?.commitmentName ?? null,
      matchedCategoryId: match?.categoryId ?? null
    };
  });

  const ledgerTotal = await database.householdTransaction.aggregate({ where: { accountId }, _sum: { amount: true } });
  const session = await database.$transaction(async (transaction) => {
    await transaction.statementImport.deleteMany({ where: { userId, householdId, accountId, confirmedAt: null, createdCount: null } });
    await assertStatementSessionCapacity(transaction, userId, accountId);
    return transaction.statementImport.create({
      data: { ...scope, rows: previewRows.map((row) => ({ ...row })), expiresAt: new Date(Date.now() + previewLifetime) },
      select: { id: true }
    });
  });
  return {
    importId: session.id,
    currency,
    accountBalance: openingBalance.add(ledgerTotal._sum.amount ?? 0).toFixed(2),
    reconciliation: statement.openingBalance !== undefined && statement.closingBalance !== undefined
      ? { openingBalance: statement.openingBalance, closingBalance: statement.closingBalance }
      : null,
    rows: previewRows.map(({ matchedTransactionId: _pinnedTransactionId, ...row }) => row)
  };
}

export async function confirmStatementFile(database: PrismaClient, householdId: string, userId: string, importId: string, selection: number[]) {
  if (!selection.length || new Set(selection).size !== selection.length) throw new StatementImportError('INVALID_SELECTION');
  const selectionDigest = createHash('sha256').update(JSON.stringify([...selection].sort((first, second) => first - second))).digest('hex');
  return database.$transaction(async (transaction) => {
    const scope = { id: importId, householdId, userId };
    const initial = await transaction.statementImport.findFirst({ where: scope, select: { accountId: true } });
    if (!initial) throw new StatementImportError('IMPORT_EXPIRED', 404);
    // Lock the account before reading the preview again to serialize confirmations on this account.
    await transaction.$queryRaw`SELECT 1 FROM "HouseholdAccount" WHERE "id" = ${initial.accountId} AND "householdId" = ${householdId} FOR UPDATE`;
    await statementAccount(transaction, householdId, userId, initial.accountId);
    const session = await transaction.statementImport.findFirst({ where: scope });
    if (!session || session.expiresAt <= new Date()) throw new StatementImportError('IMPORT_EXPIRED', 404);
    if (session.createdCount !== null) {
      if (selectionDigest !== session.selectionDigest) throw new StatementImportError('IMPORT_CONFLICT', 409);
      return { importBatchId: importId, createdCount: session.createdCount };
    }
    const preview = session.rows as unknown as StatementPreviewRow[];
    const rows = preview.filter((row) => selection.includes(row.index) && row.issue !== 'INVALID_ROW');
    if (rows.length !== selection.length) throw new StatementImportError('INVALID_SELECTION');
    const duplicates = await possibleDuplicates(transaction, session.accountId, rows);
    if (rows.some((row) => row.issue !== 'POSSIBLE_DUPLICATE' && duplicates.has(duplicateKey(row)))) {
      throw new StatementImportError('NEW_DUPLICATES', 409);
    }
    const rules = await transaction.categorizationRule.findMany({ where: { householdId }, orderBy: { createdAt: 'desc' } });
    const result = await transaction.householdTransaction.createMany({
      data: rows.map((row) => ({
        householdId, accountId: session.accountId, date: new Date(row.date), amount: row.amount,
        payee: row.payee, bankDescription: row.bankDescription, categoryId: categoryForPayee(rules, row.payee),
        categorizationSource: 'IMPORT', importBatchId: importId
      }))
    });
    await transaction.statementImport.update({
      where: { id: importId },
      data: { rows: Prisma.DbNull, selectionDigest, createdCount: result.count, expiresAt: new Date(Date.now() + receiptLifetime) }
    });
    return { importBatchId: importId, createdCount: result.count };
  });
}
