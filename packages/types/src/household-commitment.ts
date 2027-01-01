import { z } from 'zod';

// Contracts for the /households/:householdId/commitments endpoints. Response schemas stay non-strict.
export const commitmentTypeSchema = z.enum(['INSURANCE', 'LOAN', 'SUBSCRIPTION', 'UTILITY', 'OTHER']);
export type CommitmentType = z.infer<typeof commitmentTypeSchema>;

export const commitmentBillingFrequencySchema = z.enum(['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY']);
export type CommitmentBillingFrequency = z.infer<typeof commitmentBillingFrequencySchema>;

export const commitmentStatusSchema = z.enum(['ACTIVE', 'PAUSED', 'CANCELLED']);
export type CommitmentStatus = z.infer<typeof commitmentStatusSchema>;

export const commitmentCoverBreakdownEntrySchema = z.object({ label: z.string(), amount: z.string() });
export type CommitmentCoverBreakdownEntry = z.infer<typeof commitmentCoverBreakdownEntrySchema>;

export const commitmentSchema = z.object({
  id: z.string(),
  householdId: z.string(),
  accountId: z.string(),
  type: commitmentTypeSchema,
  name: z.string(),
  amount: z.string(),
  billingFrequency: commitmentBillingFrequencySchema,
  nextDueDate: z.string(),
  status: commitmentStatusSchema,
  provider: z.string().nullable(),
  policyNumber: z.string().nullable(),
  insuredObject: z.string().nullable(),
  sumInsured: z.string().nullable(),
  // A free-form JSON column that no endpoint writes: an unreadable value is hidden, never an error page.
  coverBreakdown: z.array(commitmentCoverBreakdownEntrySchema).nullable().catch(null),
  principal: z.string().nullable(),
  outstandingBalance: z.string().nullable(),
  interestRate: z.string().nullable(),
  termMonths: z.number().nullable(),
  isAutomatic: z.boolean(),
  lastUsedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Commitment = z.infer<typeof commitmentSchema>;

export const upcomingCommitmentSchema = commitmentSchema.extend({ daysUntilDue: z.number() });
export type UpcomingCommitment = z.infer<typeof upcomingCommitmentSchema>;

export const commitmentAmortizationScheduleEntrySchema = z.object({
  month: z.number(),
  payment: z.string(),
  principalPortion: z.string(),
  interestPortion: z.string(),
  remainingBalance: z.string(),
});
export type CommitmentAmortizationScheduleEntry = z.infer<typeof commitmentAmortizationScheduleEntrySchema>;

export const commitmentListQuerySchema = z.object({ status: z.exactOptional(commitmentStatusSchema) });
export type CommitmentListQuery = z.infer<typeof commitmentListQuerySchema>;

export const upcomingCommitmentQuerySchema = z.object({ withinDays: z.exactOptional(z.number()) });
export type UpcomingCommitmentQuery = z.infer<typeof upcomingCommitmentQuerySchema>;

export const createCommitmentBodySchema = z.object({
  accountId: z.string(),
  type: commitmentTypeSchema,
  name: z.string(),
  amount: z.string(),
  billingFrequency: commitmentBillingFrequencySchema,
  nextDueDate: z.string(),
  provider: z.exactOptional(z.string()),
  policyNumber: z.exactOptional(z.string()),
  insuredObject: z.exactOptional(z.string()),
  sumInsured: z.exactOptional(z.string()),
  principal: z.exactOptional(z.string()),
  outstandingBalance: z.exactOptional(z.string()),
  interestRate: z.exactOptional(z.string()),
  termMonths: z.exactOptional(z.number()),
  isAutomatic: z.exactOptional(z.boolean()),
});
export type CreateCommitmentBody = z.infer<typeof createCommitmentBodySchema>;

export const updateCommitmentBodySchema = z.object({
  name: z.exactOptional(z.string()),
  amount: z.exactOptional(z.string()),
  billingFrequency: z.exactOptional(commitmentBillingFrequencySchema),
  nextDueDate: z.exactOptional(z.string()),
  status: z.exactOptional(commitmentStatusSchema),
  outstandingBalance: z.exactOptional(z.string()),
  lastUsedAt: z.exactOptional(z.string()),
  isAutomatic: z.exactOptional(z.boolean()),
});
export type UpdateCommitmentBody = z.infer<typeof updateCommitmentBodySchema>;
