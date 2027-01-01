import { z } from 'zod';

// Contracts for the household accounts, categories, categorization rules, transactions, transfers,
// envelopes and dashboard endpoints. They share one file because the dashboard reuses the account
// and envelope schemas, and DTO files cannot import each other. Response schemas stay non-strict.

// ── Accounts ─────────────────────────────────────────────────────────────────

export const householdAccountTypeSchema = z.enum(['CURRENT', 'SAVINGS', 'CREDIT_CARD', 'CASH']);
export type HouseholdAccountType = z.infer<typeof householdAccountTypeSchema>;

export const householdAccountVisibilitySchema = z.enum(['SHARED', 'PRIVATE']);
export type HouseholdAccountVisibility = z.infer<typeof householdAccountVisibilitySchema>;

export const householdAccountSchema = z.object({
  id: z.string(),
  householdId: z.string(),
  name: z.string(),
  type: householdAccountTypeSchema,
  accountNumberMask: z.string().nullable(),
  visibility: householdAccountVisibilitySchema,
  ownerUserId: z.string().nullable(),
  openingBalance: z.string(),
  creditLimit: z.string().nullable(),
  statementDay: z.number().nullable(),
  balance: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type HouseholdAccount = z.infer<typeof householdAccountSchema>;

export const createHouseholdAccountBodySchema = z.object({
  name: z.string(),
  type: householdAccountTypeSchema,
  accountNumberMask: z.exactOptional(z.string()),
  visibility: z.exactOptional(householdAccountVisibilitySchema),
  openingBalance: z.exactOptional(z.string()),
  creditLimit: z.exactOptional(z.string()),
  statementDay: z.exactOptional(z.number()),
});
export type CreateHouseholdAccountBody = z.infer<typeof createHouseholdAccountBodySchema>;

export const updateHouseholdAccountBodySchema = z.object({
  name: z.exactOptional(z.string()),
  accountNumberMask: z.exactOptional(z.string().nullable()),
  creditLimit: z.exactOptional(z.string().nullable()),
  statementDay: z.exactOptional(z.number().nullable()),
});
export type UpdateHouseholdAccountBody = z.infer<typeof updateHouseholdAccountBodySchema>;

// ── Categories and categorization rules ──────────────────────────────────────

export const householdCategoryCashFlowTreatmentSchema = z.enum(['STANDARD', 'TRANSFER']);

export const householdCategorySchema = z.object({
  id: z.string(),
  householdId: z.string(),
  name: z.string(),
  parentCategoryId: z.string().nullable(),
  cashFlowTreatment: householdCategoryCashFlowTreatmentSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type HouseholdCategory = z.infer<typeof householdCategorySchema>;

export const createHouseholdCategoryBodySchema = z.object({
  name: z.string(),
  parentCategoryId: z.exactOptional(z.string()),
  cashFlowTreatment: z.exactOptional(householdCategoryCashFlowTreatmentSchema),
});
export type CreateHouseholdCategoryBody = z.infer<typeof createHouseholdCategoryBodySchema>;

export const updateHouseholdCategoryBodySchema = z.object({
  name: z.exactOptional(z.string()),
  parentCategoryId: z.exactOptional(z.string().nullable()),
  cashFlowTreatment: z.exactOptional(householdCategoryCashFlowTreatmentSchema),
});
export type UpdateHouseholdCategoryBody = z.infer<typeof updateHouseholdCategoryBodySchema>;

export const householdCategorizationRuleMatchTypeSchema = z.enum(['EXACT', 'SUBSTRING']);

export const householdCategorizationRuleSchema = z.object({
  id: z.string(),
  householdId: z.string(),
  matchType: householdCategorizationRuleMatchTypeSchema,
  payeePattern: z.string(),
  categoryId: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type HouseholdCategorizationRule = z.infer<typeof householdCategorizationRuleSchema>;

export const createHouseholdCategorizationRuleBodySchema = z.object({
  matchType: householdCategorizationRuleMatchTypeSchema,
  payeePattern: z.string(),
  categoryId: z.string(),
});
export type CreateHouseholdCategorizationRuleBody = z.infer<typeof createHouseholdCategorizationRuleBodySchema>;

// ── Transactions and transfers ───────────────────────────────────────────────

export const householdTransactionCategorizationSourceSchema = z.enum(['MANUAL', 'RULE', 'IMPORT']);
export type HouseholdTransactionCategorizationSource = z.infer<typeof householdTransactionCategorizationSourceSchema>;

export const householdTransactionSchema = z.object({
  id: z.string(),
  householdId: z.string(),
  accountId: z.string(),
  categoryId: z.string().nullable(),
  payee: z.string(),
  payerUserId: z.string().nullable(),
  bankDescription: z.string().nullable(),
  amount: z.string(),
  date: z.string(),
  tag: z.string().nullable(),
  note: z.string().nullable(),
  isRecurring: z.boolean(),
  commitmentId: z.string().nullable(),
  goalMovementId: z.string().nullable(),
  categorizationSource: householdTransactionCategorizationSourceSchema,
  importBatchId: z.string().nullable(),
  transferGroupId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type HouseholdTransaction = z.infer<typeof householdTransactionSchema>;

export const householdTransactionListSchema = z.object({
  data: z.array(householdTransactionSchema),
  total: z.number(),
  page: z.number(),
  limit: z.number(),
  moneyIn: z.string(),
  moneyOut: z.string(),
});
export type HouseholdTransactionList = z.infer<typeof householdTransactionListSchema>;

/** The source leg and the destination leg. */
export const householdTransferSchema = z.tuple([householdTransactionSchema, householdTransactionSchema]);
export type HouseholdTransfer = z.infer<typeof householdTransferSchema>;

export const householdTransactionListQuerySchema = z.object({
  accountId: z.exactOptional(z.string()),
  categoryId: z.exactOptional(z.string()),
  dateFrom: z.exactOptional(z.string()),
  dateTo: z.exactOptional(z.string()),
  tag: z.exactOptional(z.string()),
  excludeTransfers: z.exactOptional(z.boolean()),
  search: z.exactOptional(z.string()),
  direction: z.exactOptional(z.enum(['in', 'out'])),
  importBatchId: z.exactOptional(z.string()),
  uncategorized: z.exactOptional(z.boolean()),
  page: z.exactOptional(z.number()),
  limit: z.exactOptional(z.number()),
});
export type HouseholdTransactionListQuery = z.infer<typeof householdTransactionListQuerySchema>;

export const createHouseholdTransactionBodySchema = z.object({
  accountId: z.string(),
  payee: z.string(),
  amount: z.string(),
  date: z.string(),
  categoryId: z.exactOptional(z.string()),
  bankDescription: z.exactOptional(z.string()),
  tag: z.exactOptional(z.string()),
  note: z.exactOptional(z.string()),
  isRecurring: z.exactOptional(z.boolean()),
});
export type CreateHouseholdTransactionBody = z.infer<typeof createHouseholdTransactionBodySchema>;

export const updateHouseholdTransactionBodySchema = z.object({
  payee: z.exactOptional(z.string()),
  categoryId: z.exactOptional(z.string().nullable()),
  tag: z.exactOptional(z.string().nullable()),
  note: z.exactOptional(z.string().nullable()),
  date: z.exactOptional(z.string()),
});
export type UpdateHouseholdTransactionBody = z.infer<typeof updateHouseholdTransactionBodySchema>;

export const recategorizeHouseholdTransactionBodySchema = z.object({
  categoryId: z.string(),
  applyToFutureFromPayee: z.exactOptional(z.boolean()),
  ruleMatchType: z.exactOptional(householdCategorizationRuleMatchTypeSchema),
});
export type RecategorizeHouseholdTransactionBody = z.infer<typeof recategorizeHouseholdTransactionBodySchema>;

export const createHouseholdTransferBodySchema = z.object({
  fromAccountId: z.string(),
  toAccountId: z.string(),
  amount: z.string(),
  date: z.string(),
  payee: z.exactOptional(z.string()),
  note: z.exactOptional(z.string()),
});
export type CreateHouseholdTransferBody = z.infer<typeof createHouseholdTransferBodySchema>;

// ── Envelopes ────────────────────────────────────────────────────────────────

export const budgetEnvelopeSchema = z.object({
  id: z.string(),
  householdId: z.string(),
  categoryId: z.string(),
  categoryName: z.string(),
  monthlyLimit: z.string(),
  spent: z.string(),
  remaining: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BudgetEnvelope = z.infer<typeof budgetEnvelopeSchema>;

export const householdSafeToSpendSchema = z.object({ safeToSpend: z.string() });
export type HouseholdSafeToSpend = z.infer<typeof householdSafeToSpendSchema>;

/** `month` is YYYY-MM; also used by the dashboard. */
export const householdMonthQuerySchema = z.object({ month: z.exactOptional(z.string()) });
export type HouseholdMonthQuery = z.infer<typeof householdMonthQuerySchema>;

export const createBudgetEnvelopeBodySchema = z.object({ categoryId: z.string(), monthlyLimit: z.string() });
export type CreateBudgetEnvelopeBody = z.infer<typeof createBudgetEnvelopeBodySchema>;

export const updateBudgetEnvelopeBodySchema = z.object({ monthlyLimit: z.string() });
export type UpdateBudgetEnvelopeBody = z.infer<typeof updateBudgetEnvelopeBodySchema>;

// ── Dashboard ────────────────────────────────────────────────────────────────

export const householdDashboardSchema = z.object({
  safeToSpend: z.string(),
  moneyIn: z.string(),
  moneyOut: z.string(),
  netWorth: z.string(),
  netWorthChangePercent: z.string(),
  savingsRatePercent: z.string(),
  savingsAmountThisMonth: z.string(),
  accounts: z.array(householdAccountSchema),
  envelopes: z.array(budgetEnvelopeSchema),
  upcomingCommitments: z.array(z.object({
    id: z.string(),
    name: z.string(),
    type: z.string(),
    amount: z.string(),
    nextDueDate: z.string(),
    daysUntilDue: z.number(),
  })),
  monthlyInOut: z.array(z.object({ month: z.string(), income: z.string(), expense: z.string() })),
});
export type HouseholdDashboard = z.infer<typeof householdDashboardSchema>;
