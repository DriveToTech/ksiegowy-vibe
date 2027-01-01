import { z } from 'zod';

// Contracts for the /households/:householdId/statement-imports endpoints. Response schemas stay non-strict.
export const statementImportStatusSchema = z.enum(['INVALID', 'ALREADY_IN_LEDGER', 'MATCHES_COMMITMENT', 'RULE', 'NEW', 'NEEDS_CATEGORY']);
export type StatementImportStatus = z.infer<typeof statementImportStatusSchema>;

export const statementColumnFieldSchema = z.enum(['date', 'amount', 'payee', 'description', 'currency']);
export type StatementColumnField = z.infer<typeof statementColumnFieldSchema>;

// The API also sends the deprecated `issue` (derived from status); no client reads it, so it is left out.
export const statementPreviewRowSchema = z.object({
  index: z.number(),
  date: z.string(),
  amount: z.string(),
  payee: z.string(),
  bankDescription: z.string().nullable(),
  status: statementImportStatusSchema,
  suggestedCategoryId: z.string().nullable(),
  matchedCommitmentName: z.string().nullable(),
  matchedCategoryId: z.string().nullable(),
});
export type StatementPreviewRow = z.infer<typeof statementPreviewRowSchema>;

export const statementPreviewSchema = z.object({
  importId: z.string(),
  currency: z.string(),
  accountBalance: z.string(),
  reconciliation: z.object({ openingBalance: z.string(), closingBalance: z.string() }).nullable(),
  rows: z.array(statementPreviewRowSchema),
});
export type StatementPreview = z.infer<typeof statementPreviewSchema>;

/** The preview answer for a CSV file sent without a column mapping. */
export const statementPreviewHeadersSchema = z.object({
  headers: z.array(z.string()),
  suggestedMapping: z.partialRecord(statementColumnFieldSchema, z.number()),
});
export type StatementPreviewHeaders = z.infer<typeof statementPreviewHeadersSchema>;

export const statementImportReceiptSchema = z.object({
  importBatchId: z.string(),
  createdCount: z.number(),
  accountBalance: z.string(),
  // The fields below are absent from the replay of a receipt confirmed before the redesign.
  linkedCount: z.number().optional(),
  skippedCount: z.number().optional(),
  uncategorizedCount: z.number().optional(),
  periodStart: z.string().optional(),
  periodEnd: z.string().optional(),
});
export type StatementImportReceipt = z.infer<typeof statementImportReceiptSchema>;

export const recentStatementImportSchema = z.object({
  importId: z.string(),
  accountId: z.string(),
  confirmedAt: z.string(),
  periodStart: z.string(),
  periodEnd: z.string(),
  rowCount: z.number(),
  createdCount: z.number(),
  linkedCount: z.number(),
  uncategorizedCount: z.number(),
});
export type RecentStatementImport = z.infer<typeof recentStatementImportSchema>;

export const recentStatementImportListSchema = z.object({ data: z.array(recentStatementImportSchema) });
export type RecentStatementImportList = z.infer<typeof recentStatementImportListSchema>;

export const recentStatementImportQuerySchema = z.object({ limit: z.number() });
export type RecentStatementImportQuery = z.infer<typeof recentStatementImportQuerySchema>;

export const confirmStatementImportBodySchema = z.object({
  importId: z.string(),
  selection: z.array(z.number()),
  assignments: z.exactOptional(z.array(z.object({ index: z.number(), categoryId: z.string().nullable() }))),
});
export type ConfirmStatementImportBody = z.infer<typeof confirmStatementImportBodySchema>;
