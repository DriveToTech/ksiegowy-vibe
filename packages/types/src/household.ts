import { z } from 'zod';

// Contracts for the /households and /households/:householdId/members endpoints.
// Response schemas stay non-strict, see auth.ts.
export const householdRoleSchema = z.enum(['OWNER', 'MEMBER']);
export type HouseholdRole = z.infer<typeof householdRoleSchema>;

export const householdSchema = z.object({
  id: z.string(),
  name: z.string(),
  currency: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Household = z.infer<typeof householdSchema>;

export const householdMembershipSummarySchema = z.object({
  householdId: z.string(),
  role: householdRoleSchema,
  name: z.string(),
});
export type HouseholdMembershipSummary = z.infer<typeof householdMembershipSummarySchema>;

export const householdMemberSchema = z.object({
  userId: z.string(),
  role: householdRoleSchema,
  displayName: z.string().nullable(),
  userEmail: z.string(),
});
export type HouseholdMember = z.infer<typeof householdMemberSchema>;

export const createHouseholdBodySchema = z.object({
  name: z.string(),
  currency: z.exactOptional(z.string()),
});
export type CreateHouseholdBody = z.infer<typeof createHouseholdBodySchema>;
