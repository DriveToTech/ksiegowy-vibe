import { z } from 'zod';

// Contracts for the /households/:householdId/investments endpoints. Response schemas stay non-strict.
export const householdInvestmentWrapperSchema = z.enum(['TAXABLE', 'IKE', 'IKZE']);
export type HouseholdInvestmentWrapper = z.infer<typeof householdInvestmentWrapperSchema>;

export const householdInvestmentVisibilitySchema = z.enum(['SHARED', 'PRIVATE']);
export type HouseholdInvestmentVisibility = z.infer<typeof householdInvestmentVisibilitySchema>;

export const householdInvestmentTransactionTypeSchema = z.enum(['BUY', 'SELL', 'VALUATION_UPDATE', 'CONTRIBUTION']);
export type HouseholdInvestmentTransactionType = z.infer<typeof householdInvestmentTransactionTypeSchema>;

export const householdInvestmentPositionSchema = z.object({
  id: z.string(),
  householdId: z.string(),
  ownerUserId: z.string(),
  wrapper: householdInvestmentWrapperSchema,
  visibility: householdInvestmentVisibilitySchema,
  instrument: z.string(),
  units: z.string(),
  costBasis: z.string(),
  currentValue: z.string().nullable(),
  targetAllocationPercent: z.string().nullable(),
  lastValuedAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type HouseholdInvestmentPosition = z.infer<typeof householdInvestmentPositionSchema>;

export const householdInvestmentPortfolioPositionSchema = z.object({
  position: householdInvestmentPositionSchema,
  currentAllocationPercent: z.string().nullable(),
  driftPercent: z.string().nullable(),
});
export type HouseholdInvestmentPortfolioPosition = z.infer<typeof householdInvestmentPortfolioPositionSchema>;

export const householdInvestmentPortfolioSchema = z.object({
  positions: z.array(householdInvestmentPortfolioPositionSchema),
  totalCurrentValue: z.string(),
  valuedCurrentValue: z.string(),
  missingValuationCount: z.number(),
  dataQuality: z.enum(['COMPLETE', 'PARTIAL']),
  targetAllocation: z.object({ status: z.enum(['COMPLETE', 'INCOMPLETE', 'NONE']), totalPercent: z.string() }),
});
export type HouseholdInvestmentPortfolio = z.infer<typeof householdInvestmentPortfolioSchema>;

export const householdInvestmentTransactionSchema = z.object({
  id: z.string(),
  householdId: z.string(),
  positionId: z.string(),
  type: householdInvestmentTransactionTypeSchema,
  units: z.string().nullable(),
  amount: z.string(),
  date: z.string(),
  operationId: z.string(),
  voidedAt: z.string().nullable(),
  voidedByUserId: z.string().nullable(),
  createdAt: z.string(),
});
export type HouseholdInvestmentTransaction = z.infer<typeof householdInvestmentTransactionSchema>;

export const householdInvestmentTransactionResultSchema = z.object({
  transaction: householdInvestmentTransactionSchema,
  position: householdInvestmentPositionSchema,
  replayed: z.boolean(),
});
export type HouseholdInvestmentTransactionResult = z.infer<typeof householdInvestmentTransactionResultSchema>;

export const householdInvestmentValueHistoryPointSchema = z.object({
  transactionId: z.string(),
  positionId: z.string(),
  instrument: z.string(),
  wrapper: householdInvestmentWrapperSchema,
  date: z.string(),
  value: z.string(),
});
export type HouseholdInvestmentValueHistoryPoint = z.infer<typeof householdInvestmentValueHistoryPointSchema>;

export const householdInvestmentValueHistorySchema = z.object({
  data: z.array(householdInvestmentValueHistoryPointSchema),
  from: z.string().nullable(),
  to: z.string().nullable(),
  missingValuationPositionIds: z.array(z.string()),
});
export type HouseholdInvestmentValueHistory = z.infer<typeof householdInvestmentValueHistorySchema>;

export const householdInvestmentContributionRecordSchema = z.object({
  transaction: householdInvestmentTransactionSchema,
  positionId: z.string(),
  instrument: z.string(),
  wrapper: householdInvestmentWrapperSchema,
});
export type HouseholdInvestmentContributionRecord = z.infer<typeof householdInvestmentContributionRecordSchema>;

export const householdInvestmentContributionsSchema = z.object({
  data: z.array(householdInvestmentContributionRecordSchema),
  totalContribution: z.string(),
  ikzeContribution: z.string(),
  year: z.number().nullable(),
  annualLimit: z.string().nullable(),
  annualLimitSource: z.string().nullable(),
  annualLimitConfirmation: z.literal('USER_CONFIRMED').nullable(),
  ikzeHeadroom: z.string().nullable(),
});
export type HouseholdInvestmentContributions = z.infer<typeof householdInvestmentContributionsSchema>;

export const householdInvestmentValueHistoryQuerySchema = z.object({ from: z.exactOptional(z.string()), to: z.exactOptional(z.string()) });
export type HouseholdInvestmentValueHistoryQuery = z.infer<typeof householdInvestmentValueHistoryQuerySchema>;

export const householdInvestmentContributionsQuerySchema = z.object({
  year: z.exactOptional(z.number()),
  annualLimit: z.exactOptional(z.string()),
  annualLimitSource: z.exactOptional(z.string()),
  annualLimitConfirmation: z.exactOptional(z.literal('USER_CONFIRMED')),
});
export type HouseholdInvestmentContributionsQuery = z.infer<typeof householdInvestmentContributionsQuerySchema>;

export const createHouseholdInvestmentPositionBodySchema = z.object({
  wrapper: householdInvestmentWrapperSchema,
  instrument: z.string(),
  visibility: z.exactOptional(householdInvestmentVisibilitySchema),
  targetAllocationPercent: z.exactOptional(z.string().nullable()),
});
export type CreateHouseholdInvestmentPositionBody = z.infer<typeof createHouseholdInvestmentPositionBodySchema>;

export const updateHouseholdInvestmentPositionBodySchema = z.object({
  wrapper: z.exactOptional(householdInvestmentWrapperSchema),
  instrument: z.exactOptional(z.string()),
  visibility: z.exactOptional(householdInvestmentVisibilitySchema),
  targetAllocationPercent: z.exactOptional(z.string().nullable()),
  archive: z.exactOptional(z.boolean()),
});
export type UpdateHouseholdInvestmentPositionBody = z.infer<typeof updateHouseholdInvestmentPositionBodySchema>;

export const createHouseholdInvestmentTransactionBodySchema = z.object({
  type: householdInvestmentTransactionTypeSchema,
  units: z.exactOptional(z.string()),
  amount: z.string(),
  date: z.string(),
  operationId: z.string(),
});
export type CreateHouseholdInvestmentTransactionBody = z.infer<typeof createHouseholdInvestmentTransactionBodySchema>;
