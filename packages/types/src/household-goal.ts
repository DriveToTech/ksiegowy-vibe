import { z } from 'zod';

// Contracts for the /households/:householdId/goals endpoints. Response schemas stay non-strict.
export const householdGoalKindSchema = z.enum(['ONE_OFF', 'ONGOING', 'NO_CEILING']);
export type HouseholdGoalKind = z.infer<typeof householdGoalKindSchema>;

export const householdGoalStatusSchema = z.enum(['ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED']);
export type HouseholdGoalStatus = z.infer<typeof householdGoalStatusSchema>;

export const householdGoalMovementSourceSchema = z.enum(['MANUAL', 'AUTOMATION', 'ROUND_UP']);
export type HouseholdGoalMovementSource = z.infer<typeof householdGoalMovementSourceSchema>;

export const householdGoalAutomationRuleTypeSchema = z.enum(['FIXED_ON_DAY', 'PERCENT_OF_INCOME_OVER_THRESHOLD', 'ROUND_UP']);
export type HouseholdGoalAutomationRuleType = z.infer<typeof householdGoalAutomationRuleTypeSchema>;

export const householdGoalForecastBasisSchema = z.enum(['FIXED_RULES_ONLY', 'NONE']);

export const householdGoalAutomationRuleSchema = z.object({
  id: z.string(),
  householdId: z.string(),
  goalId: z.string(),
  ruleType: householdGoalAutomationRuleTypeSchema,
  automationIdentity: z.string(),
  fundingAccountId: z.string(),
  triggerAccountId: z.string().nullable(),
  createdByUserId: z.string(),
  startsOn: z.string(),
  isActive: z.boolean(),
  fixedAmount: z.string().nullable(),
  dayOfMonth: z.number().nullable(),
  percentage: z.string().nullable(),
  incomeThreshold: z.string().nullable(),
  roundUpToAmount: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type HouseholdGoalAutomationRule = z.infer<typeof householdGoalAutomationRuleSchema>;

export const householdGoalSchema = z.object({
  id: z.string(),
  householdId: z.string(),
  accountId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  kind: householdGoalKindSchema,
  status: householdGoalStatusSchema,
  targetAmount: z.string().nullable(),
  currentAmount: z.string(),
  targetDate: z.string().nullable(),
  monthlyAmount: z.string().nullable(),
  accountBalance: z.string(),
  activeRules: z.array(householdGoalAutomationRuleSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type HouseholdGoal = z.infer<typeof householdGoalSchema>;

export const householdGoalMovementSchema = z.object({
  id: z.string(),
  householdId: z.string(),
  goalId: z.string(),
  amount: z.string(),
  source: householdGoalMovementSourceSchema,
  effectiveDate: z.string(),
  note: z.string().nullable(),
  createdByUserId: z.string().nullable(),
  automationRuleId: z.string().nullable(),
  sourceTransactionId: z.string().nullable(),
  transferGroupId: z.string(),
  idempotencyKey: z.string(),
  calculationWindowStart: z.string().nullable(),
  calculationWindowEnd: z.string().nullable(),
  balanceAfter: z.string(),
  createdAt: z.string(),
});
export type HouseholdGoalMovement = z.infer<typeof householdGoalMovementSchema>;

export const householdGoalDetailSchema = z.object({
  goal: householdGoalSchema,
  movements: z.array(householdGoalMovementSchema),
  totals: z.object({ added: z.string(), withdrawn: z.string() }),
});
export type HouseholdGoalDetail = z.infer<typeof householdGoalDetailSchema>;

export const householdGoalOverviewItemSchema = z.object({
  goal: householdGoalSchema,
  monthlyDemand: z.string(),
  allocation: z.string(),
  shortfall: z.string(),
  forecastDate: z.string().nullable(),
  forecastBasis: householdGoalForecastBasisSchema,
  hasVariableRules: z.boolean(),
});
export type HouseholdGoalOverviewItem = z.infer<typeof householdGoalOverviewItemSchema>;

export const householdGoalsOverviewSchema = z.object({
  goals: z.array(householdGoalOverviewItemSchema),
  averageMonthlySurplus: z.string(),
  availableForGoals: z.string(),
  scheduledMonthlyDemand: z.string(),
  fixedAutomationMonthlyDemand: z.string(),
  forecastBasis: householdGoalForecastBasisSchema,
  hasVariableRules: z.boolean(),
  lookbackMonths: z.array(z.string()),
});
export type HouseholdGoalsOverview = z.infer<typeof householdGoalsOverviewSchema>;

export const householdGoalMovementPageSchema = z.object({
  data: z.array(householdGoalMovementSchema),
  nextCursor: z.string().nullable(),
});
export type HouseholdGoalMovementPage = z.infer<typeof householdGoalMovementPageSchema>;

/** Takes the transaction schema from household-ledger.ts, because DTO files cannot import each other. */
export const householdGoalMovementResultSchema = <TransactionSchema extends z.ZodType>(transactionSchema: TransactionSchema) => z.object({
  movement: householdGoalMovementSchema,
  sourceTransaction: transactionSchema,
  goalTransaction: transactionSchema,
  replayed: z.boolean(),
});
export type HouseholdGoalMovementResult<Transaction> = z.infer<ReturnType<typeof householdGoalMovementResultSchema<z.ZodType<Transaction>>>>;

export const householdGoalOverviewQuerySchema = z.object({ asOfDate: z.exactOptional(z.string()) });
export type HouseholdGoalOverviewQuery = z.infer<typeof householdGoalOverviewQuerySchema>;

export const householdGoalMovementQuerySchema = z.object({ cursor: z.exactOptional(z.string()), limit: z.exactOptional(z.number()) });
export type HouseholdGoalMovementQuery = z.infer<typeof householdGoalMovementQuerySchema>;

export const createHouseholdGoalBodySchema = z.object({
  accountId: z.string(),
  name: z.string(),
  description: z.exactOptional(z.string()),
  kind: householdGoalKindSchema,
  targetAmount: z.exactOptional(z.string()),
  targetDate: z.exactOptional(z.string()),
  monthlyAmount: z.exactOptional(z.string()),
});
export type CreateHouseholdGoalBody = z.infer<typeof createHouseholdGoalBodySchema>;

export const updateHouseholdGoalBodySchema = z.object({
  accountId: z.exactOptional(z.string()),
  name: z.exactOptional(z.string()),
  description: z.exactOptional(z.string().nullable()),
  kind: z.exactOptional(householdGoalKindSchema),
  targetAmount: z.exactOptional(z.string().nullable()),
  targetDate: z.exactOptional(z.string().nullable()),
  monthlyAmount: z.exactOptional(z.string().nullable()),
  status: z.exactOptional(householdGoalStatusSchema),
});
export type UpdateHouseholdGoalBody = z.infer<typeof updateHouseholdGoalBodySchema>;

export const createHouseholdGoalMovementBodySchema = z.object({
  accountId: z.string(),
  direction: z.enum(['ADD', 'WITHDRAW']),
  amount: z.string(),
  effectiveDate: z.string(),
  operationId: z.string(),
  note: z.exactOptional(z.string()),
});
export type CreateHouseholdGoalMovementBody = z.infer<typeof createHouseholdGoalMovementBodySchema>;

export const createHouseholdGoalAutomationRuleBodySchema = z.object({
  ruleType: householdGoalAutomationRuleTypeSchema,
  automationIdentity: z.exactOptional(z.string()),
  fundingAccountId: z.string(),
  triggerAccountId: z.exactOptional(z.string()),
  startsOn: z.string(),
  isActive: z.exactOptional(z.boolean()),
  fixedAmount: z.exactOptional(z.string()),
  dayOfMonth: z.exactOptional(z.number()),
  percentage: z.exactOptional(z.string()),
  incomeThreshold: z.exactOptional(z.string()),
  roundUpToAmount: z.exactOptional(z.string()),
});
export type CreateHouseholdGoalAutomationRuleBody = z.infer<typeof createHouseholdGoalAutomationRuleBodySchema>;

export const updateHouseholdGoalAutomationRuleBodySchema = z.object({
  fundingAccountId: z.exactOptional(z.string()),
  triggerAccountId: z.exactOptional(z.string().nullable()),
  startsOn: z.exactOptional(z.string()),
  isActive: z.exactOptional(z.boolean()),
  fixedAmount: z.exactOptional(z.string().nullable()),
  dayOfMonth: z.exactOptional(z.number().nullable()),
  percentage: z.exactOptional(z.string().nullable()),
  incomeThreshold: z.exactOptional(z.string().nullable()),
  roundUpToAmount: z.exactOptional(z.string().nullable()),
});
export type UpdateHouseholdGoalAutomationRuleBody = z.infer<typeof updateHouseholdGoalAutomationRuleBodySchema>;
