import type { Prisma } from '@prisma/client';
import { InvoiceDomainError } from '../lib/invoice-domain-error.js';

/**
 * Resolves a pattern string to an invoice number by substituting all tokens.
 *
 * Supported tokens: {SEQ}, {YEAR}, {YEAR_SHORT}, {MONTH}, {MONTH_PAD},
 * {DAY}, {DAY_PAD}, {CONTRACTOR_NIP}
 */
const resolveInvoicePattern = (
  pattern: string,
  seq: number,
  issueDate: Date,
  contractorNip?: string | null
): string => {
  const year = issueDate.getUTCFullYear();
  const month = issueDate.getUTCMonth() + 1;
  const day = issueDate.getUTCDate();
  return pattern
    .replace('{SEQ}', String(seq))
    .replace('{YEAR}', String(year))
    .replace('{YEAR_SHORT}', String(year).slice(-2))
    .replace('{MONTH_PAD}', String(month).padStart(2, '0'))
    .replace('{MONTH}', String(month))
    .replace('{DAY_PAD}', String(day).padStart(2, '0'))
    .replace('{DAY}', String(day))
    .replace('{CONTRACTOR_NIP}', contractorNip ?? '');
};

/**
 * Derives the sequence period key from the tokens present in the pattern.
 * The key determines when the counter resets (daily / monthly / yearly / never).
 * When the pattern contains {CONTRACTOR_NIP}, the contractor NIP is included in
 * the key so each contractor gets its own independent sequential counter.
 * KOR invoices use a separate counter via the "KOR-" prefix.
 */
const getPeriodKey = (
  pattern: string,
  invoiceType: 'VAT' | 'KOR',
  issueDate: Date,
  contractorNip?: string | null
): string => {
  const year = issueDate.getUTCFullYear();
  const month = issueDate.getUTCMonth() + 1;
  const day = issueDate.getUTCDate();
  const korPrefix = invoiceType === 'KOR' ? 'KOR-' : '';
  const nipSegment = pattern.includes('{CONTRACTOR_NIP}') && contractorNip ? `-${contractorNip}` : '';

  if (pattern.includes('{DAY}') || pattern.includes('{DAY_PAD}')) {
    return `${korPrefix}${year}-${month}-${day}${nipSegment}`;
  }
  if (pattern.includes('{MONTH}') || pattern.includes('{MONTH_PAD}')) {
    return `${korPrefix}${year}-${month}${nipSegment}`;
  }
  if (pattern.includes('{YEAR}') || pattern.includes('{YEAR_SHORT}')) {
    return `${korPrefix}${year}${nipSegment}`;
  }
  return `${korPrefix}global${nipSegment}`;
};

/**
 * Atomically assigns the next invoice number for the given company in the
 * given period, using SELECT FOR UPDATE on the Company row to prevent races.
 *
 * Default (pattern = null):
 *   VAT invoices: "FV {seq}/{month}/{year}"
 *   KOR invoices: "KOR {seq}/{month}/{year}" (separate sequence)
 *
 * Custom pattern: tokens are resolved from the pattern string; the period key
 * (and thus reset granularity) is derived from which date tokens are present.
 */
export const assignNextInvoiceNumber = async (
  // `$transaction?: never` rejects a plain PrismaClient, which would run the row lock in autocommit.
  transactionClient: Prisma.TransactionClient & { $transaction?: never },
  companyId: string,
  issueDate: Date,
  invoiceType: 'VAT' | 'KOR' = 'VAT',
  pattern: string | null = null,
  contractorNip: string | null = null,
): Promise<string> => {
  const year = issueDate.getUTCFullYear();
  const month = issueDate.getUTCMonth() + 1;

  const effectivePattern = pattern ?? (invoiceType === 'KOR' ? 'KOR {SEQ}/{MONTH}/{YEAR}' : 'FV {SEQ}/{MONTH}/{YEAR}');
  const periodKey = getPeriodKey(effectivePattern, invoiceType, issueDate, contractorNip);

  const rows = await transactionClient.$queryRaw<Array<{ invoice_seq: unknown }>>`
      SELECT "invoiceSeq" AS invoice_seq
      FROM "Company"
      WHERE id = ${companyId}
      FOR UPDATE
    `;

  if (rows.length === 0) throw new InvoiceDomainError('COMPANY_NOT_FOUND', `Company ${companyId} not found`);

  const seqMap = (rows[0]!.invoice_seq ?? {}) as Record<string, number>;
  const nextSeq = (seqMap[periodKey] ?? 0) + 1;
  seqMap[periodKey] = nextSeq;

  await transactionClient.company.update({
    where: { id: companyId },
    data: { invoiceSeq: seqMap }
  });

  if (pattern === null) {
    // Keep original format exactly as before for backwards compatibility
    const prefix = invoiceType === 'KOR' ? 'KOR' : 'FV';
    return `${prefix} ${nextSeq}/${month}/${year}`;
  }

  return resolveInvoicePattern(pattern, nextSeq, issueDate, contractorNip);
};
