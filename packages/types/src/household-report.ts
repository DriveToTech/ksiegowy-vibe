import { z } from 'zod';

// Contracts for the /households/:householdId/reports endpoints. The export endpoint answers a file,
// so only its query is described. Response schemas stay non-strict.
const completenessSchema = z.enum(['COMPLETE', 'PARTIAL']);

export const householdReportExportFormatSchema = z.enum(['csv', 'pdf']);
export type HouseholdReportExportFormat = z.infer<typeof householdReportExportFormatSchema>;

export const householdReportSummarySchema = z.object({
  from: z.string(),
  to: z.string(),
  cashFlow: z.object({
    income: z.string(),
    spending: z.string(),
    surplus: z.string(),
    categories: z.array(z.object({
      categoryId: z.string().nullable(),
      categoryName: z.string(),
      income: z.string(),
      spending: z.string(),
    })),
  }),
  categoryComparison: z.object({
    basis: z.literal('EQUIVALENT_PRIOR_YEAR'),
    from: z.string(),
    to: z.string(),
    categories: z.array(z.object({
      categoryName: z.string(),
      currentIncome: z.string(),
      priorIncome: z.string(),
      incomeDelta: z.string(),
      currentSpending: z.string(),
      priorSpending: z.string(),
      spendingDelta: z.string(),
    })),
  }),
  netWorth: z.object({
    total: z.string(),
    accounts: z.array(z.object({
      accountId: z.string(),
      name: z.string(),
      value: z.string(),
      openingBalanceBoundary: z.string(),
      completeness: completenessSchema,
    })),
    investments: z.array(z.object({
      positionId: z.string(),
      instrument: z.string(),
      wrapper: z.string(),
      value: z.string().nullable(),
      valuationDate: z.string().nullable(),
      completeness: completenessSchema,
    })),
    components: z.object({ accounts: z.string(), investments: z.string() }),
  }),
  dataQuality: z.object({
    status: completenessSchema,
    visibleOnly: z.boolean(),
    missingInvestmentValuationCount: z.number(),
    accountOpeningBalanceBoundary: z.string().nullable(),
    notes: z.array(z.string()),
  }),
});
export type HouseholdReportSummary = z.infer<typeof householdReportSummarySchema>;

export const householdTaxReturnEvidenceSchema = z.object({
  kind: z.literal('IKZE_CONTRIBUTION'),
  positionId: z.string(),
  instrument: z.string(),
  date: z.string(),
  amount: z.string(),
});
export type HouseholdTaxReturnEvidence = z.infer<typeof householdTaxReturnEvidenceSchema>;

export const householdTaxReturnReportSchema = z.object({
  from: z.string(),
  to: z.string(),
  ikzeContributions: z.array(householdTaxReturnEvidenceSchema),
  totalIkzeContributions: z.string(),
  calculations: z.object({ annualLimit: z.null(), ikzeHeadroom: z.null(), taxLiability: z.null() }),
  informationalOnly: z.boolean(),
  notice: z.string(),
});
export type HouseholdTaxReturnReport = z.infer<typeof householdTaxReturnReportSchema>;

export const householdReportQuerySchema = z.object({ from: z.string(), to: z.string() });
export type HouseholdReportQuery = z.infer<typeof householdReportQuerySchema>;

export const householdReportExportQuerySchema = householdReportQuerySchema.extend({ format: householdReportExportFormatSchema });
export type HouseholdReportExportQuery = z.infer<typeof householdReportExportQuerySchema>;
