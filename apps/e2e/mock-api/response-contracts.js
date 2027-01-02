// @ts-check
'use strict';

// Checks the mock's successful JSON responses against the schemas the web client and API share.
const types = require('@ksiegowy/types');

/**
 * Every successful JSON route of the mock needs an entry: its response schema, or `null` when
 * packages/types has none. The first match wins, so literal segments go before `:parameters`.
 */
const RESPONSE_SCHEMAS = {
  'GET /health': null,
  'GET /contract-violations': null,
  'POST /auth/refresh': null,
  'GET /auth/me': types.authMeResponseSchema,

  'GET /companies/lookup': types.companyLookupResultSchema,
  'GET /companies': types.companySchema.array(),
  'POST /companies': types.companySchema,
  'GET /companies/:companyId': types.companySchema,
  'PATCH /companies/:companyId': types.companySchema,
  'GET /companies/:companyId/ksef-settings': types.companyKsefSettingsSchema,
  'GET /companies/:companyId/dashboard-summary': types.dashboardSummarySchema,
  'GET /companies/:companyId/members': types.memberSchema.array(),
  'GET /companies/:companyId/invites': types.inviteSchema.array(),
  'POST /companies/:companyId/invites': types.createdInviteSchema,

  'GET /companies/:companyId/invoices': types.invoiceListResponseSchema,
  'GET /companies/:companyId/invoices/:invoiceId': types.invoiceDetailSchema,
  'PUT /companies/:companyId/invoices/:invoiceId': types.invoiceDetailSchema,
  'POST /companies/:companyId/invoices/:invoiceId/correct': types.invoiceDetailSchema,
  'POST /companies/:companyId/invoices/:invoiceId/issue': types.invoiceDetailSchema,

  'GET /companies/:companyId/contractors': types.contractorWithTurnoverSchema.array(),
  'GET /companies/:companyId/contractors/:contractorId': types.contractorSchema,
  'GET /companies/:companyId/contractors/:contractorId/summary': types.contractorSummarySchema,
  'GET /companies/:companyId/contractors/:contractorId/service-rates': types.contractorServiceRateSchema.array(),
  'GET /companies/:companyId/service-templates': types.serviceTemplateSchema.array(),

  'GET /companies/:companyId/incoming': types.incomingInvoiceListResponseSchema,
  'GET /companies/:companyId/incoming/:invoiceId': types.incomingInvoiceDetailSchema,
  'GET /companies/:companyId/incoming/:invoiceId/ocr-status': types.incomingOcrStatusEventSchema,
  'POST /companies/:companyId/incoming/:invoiceId/confirm': types.incomingInvoiceDetailSchema,
  'POST /companies/:companyId/incoming/ksef-sync': types.ksefIncomingSyncResultSchema,

  'GET /companies/:companyId/backup-policy': null,
  'PATCH /companies/:companyId/backup-policy': null,
  'POST /companies/:companyId/backup-policy/run': null,
  'GET /companies/:companyId/backup-status': null,
  'GET /compliance/:companyId/reports/:reportId': null,

  'GET /households': types.householdMembershipSummarySchema.array(),
  'POST /households': types.householdSchema,
  'GET /households/:householdId': types.householdSchema,
  'GET /households/:householdId/members': types.householdMemberSchema.array(),
  'GET /households/:householdId/accounts': types.householdAccountSchema.array(),
  'POST /households/:householdId/accounts': types.householdAccountSchema,
  'GET /households/:householdId/categories': types.householdCategorySchema.array(),
  'GET /households/:householdId/envelopes': types.budgetEnvelopeSchema.array(),
  'GET /households/:householdId/dashboard': types.householdDashboardSchema,
  'GET /households/:householdId/transactions': types.householdTransactionListSchema,
  'POST /households/:householdId/transactions': types.householdTransactionSchema,
  'GET /households/:householdId/transactions/:transactionId': types.householdTransactionSchema,
  'PATCH /households/:householdId/transactions/:transactionId': types.householdTransactionSchema,
  'POST /households/:householdId/transfers': types.householdTransferSchema,
  'GET /households/:householdId/statement-imports': types.recentStatementImportListSchema,

  'GET /households/:householdId/commitments': types.commitmentSchema.array(),
  'POST /households/:householdId/commitments': types.commitmentSchema,
  'GET /households/:householdId/commitments/:commitmentId': types.commitmentSchema,

  'GET /households/:householdId/goals/overview': types.householdGoalsOverviewSchema,
  'GET /households/:householdId/goals': types.householdGoalSchema.array(),
  'POST /households/:householdId/goals': types.householdGoalSchema,
  'GET /households/:householdId/goals/:goalId': types.householdGoalDetailSchema,
  'PATCH /households/:householdId/goals/:goalId': types.householdGoalDetailSchema,
  'POST /households/:householdId/goals/:goalId/transfers': types.householdGoalMovementResultSchema(types.householdTransactionSchema),
  'GET /households/:householdId/goals/:goalId/movements': types.householdGoalMovementPageSchema,
  'GET /households/:householdId/goals/:goalId/automation-rules': types.householdGoalAutomationRuleSchema.array(),
  'POST /households/:householdId/goals/:goalId/automation-rules': types.householdGoalAutomationRuleSchema,
  'PATCH /households/:householdId/goals/:goalId/automation-rules/:ruleId': types.householdGoalAutomationRuleSchema,

  'GET /households/:householdId/investments': types.householdInvestmentPortfolioSchema,
  'POST /households/:householdId/investments': types.householdInvestmentPositionSchema,
  'GET /households/:householdId/investments/value-history': types.householdInvestmentValueHistorySchema,
  'GET /households/:householdId/investments/contributions': types.householdInvestmentContributionsSchema,
  'PATCH /households/:householdId/investments/:positionId': types.householdInvestmentPositionSchema,
  'GET /households/:householdId/investments/:positionId/transactions': types.householdInvestmentTransactionSchema.array(),
  'POST /households/:householdId/investments/:positionId/transactions': types.householdInvestmentTransactionResultSchema,
  'POST /households/:householdId/investments/:positionId/transactions/:transactionId/void': types.householdInvestmentTransactionResultSchema,

  'GET /households/:householdId/reports/summary': types.householdReportSummarySchema,
  'GET /households/:householdId/reports/tax-return': types.householdTaxReturnReportSchema,
};

// A renamed or removed export reads as `undefined`; only an explicit `null` may skip the check.
for (const [route, schema] of Object.entries(RESPONSE_SCHEMAS)) {
  if (schema === undefined) throw new Error(`${route} refers to a schema that packages/types does not export`);
}

const RESPONSE_ROUTES = Object.entries(RESPONSE_SCHEMAS).map(([route, schema]) => ({
  route,
  pattern: new RegExp(`^${route.replace(/:[A-Za-z]+/g, '[^/]+')}$`),
  schema,
}));

/** Read by the Playwright global teardown, which fails the run when this is not empty. */
const contractViolations = [];

/**
 * @param {string} method
 * @param {string} path Request path without the query string.
 * @param {unknown} payload
 * @returns {string | null} The violation message, or `null` for a valid response.
 */
function findContractViolation(method, path, payload) {
  const request = `${method} ${path}`;
  const match = RESPONSE_ROUTES.find(({ pattern }) => pattern.test(request));
  if (match && !match.schema) return null;

  let violation = `${request} has no entry in mock-api/response-contracts.js`;
  if (match) {
    // The payload is checked as the client receives it: `JSON.stringify` drops `undefined` fields.
    const result = match.schema.safeParse(JSON.parse(JSON.stringify(payload)));
    if (result.success) return null;
    const issues = result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);
    violation = `${match.route} violates its response contract: ${issues.join('; ')}`;
  }

  contractViolations.push(violation);
  console.error(`[mock-api] ${violation}`);
  return violation;
}

module.exports = { contractViolations, findContractViolation };
