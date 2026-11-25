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

interface StatementPreviewRow extends StatementSourceRow {
  index: number;
  issue: 'INVALID_ROW' | 'POSSIBLE_DUPLICATE' | null;
}

async function statementAccount(database: Prisma.TransactionClient, householdId: string, userId: string, accountId: string) {
  const account = await database.householdAccount.findFirst({
    where: { id: accountId, householdId, household: { memberships: { some: { userId } } } },
    select: { household: { select: { currency: true } } }
  });
  if (!account || !(await visibleAccountIds(database, householdId, userId)).includes(accountId)) {
    throw new StatementImportError('ACCOUNT_NOT_FOUND', 404);
  }
  return account.household.currency;
}

export { statementAccount };

function normalizeStatementRow(source: StatementSourceRow, index: number): StatementPreviewRow {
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

async function possibleDuplicates(database: Prisma.TransactionClient, accountId: string, rows: StatementPreviewRow[]) {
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

export async function previewStatementFile(database: PrismaClient, scope: { householdId: string; accountId: string; userId: string },
  sourceRows: StatementSourceRow[], sourceCurrency?: string) {
  const currency = await statementAccount(database, scope.householdId, scope.userId, scope.accountId);
  if (sourceCurrency && sourceCurrency !== currency) throw new StatementImportError('CURRENCY_MISMATCH');
  if (!sourceRows.length || sourceRows.length > maximumStatementRows) throw new StatementImportError('STATEMENT_ROW_COUNT');
  const rows = sourceRows.map(normalizeStatementRow);
  const duplicates = await possibleDuplicates(database, scope.accountId, rows.filter((row) => !row.issue));
  for (const row of rows) {
    if (!row.issue && duplicates.has(duplicateKey(row))) row.issue = 'POSSIBLE_DUPLICATE';
  }
  const session = await database.statementImport.create({
    data: { ...scope, rows: rows.map((row) => ({ ...row })), expiresAt: new Date(Date.now() + previewLifetime) },
    select: { id: true }
  });
  return { importId: session.id, currency, rows };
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
