import { Prisma } from '@prisma/client';
import type * as HouseholdService from '@ksiegowy/household-service';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  budgetEnvelopeSchema,
  commitmentAmortizationScheduleEntrySchema,
  commitmentSchema,
  householdAccountSchema,
  householdCategorizationRuleSchema,
  householdCategorySchema,
  householdDashboardSchema,
  householdGoalAutomationRuleSchema,
  householdGoalDetailSchema,
  householdGoalMovementPageSchema,
  householdGoalMovementResultSchema,
  householdGoalSchema,
  householdGoalsOverviewSchema,
  householdInvestmentContributionsSchema,
  householdInvestmentPortfolioSchema,
  householdInvestmentPositionSchema,
  householdInvestmentTransactionResultSchema,
  householdInvestmentTransactionSchema,
  householdInvestmentValueHistorySchema,
  householdMemberSchema,
  householdMembershipSummarySchema,
  householdReportSummarySchema,
  householdSafeToSpendSchema,
  householdSchema,
  householdTaxReturnReportSchema,
  householdTransactionListSchema,
  householdTransactionSchema,
  householdTransferSchema,
  recentStatementImportListSchema,
  statementImportReceiptSchema,
  statementPreviewHeadersSchema,
  statementPreviewRowSchema,
  statementPreviewSchema,
  upcomingCommitmentSchema,
} from '@ksiegowy/types';
import { buildHouseholdTestApplication, householdAId, signAccessToken } from '../tenant-isolation-fixtures.js';

// The real route responses must satisfy the shared DTOs exactly: a key the schema lacks is stripped by
// Zod and fails the equality, a key the route drops fails the parse.

const mocked = vi.hoisted(() => Object.fromEntries([
  'assertStatementSessionCapacity', 'calculateSafeToSpend', 'confirmStatementFile', 'createAccount', 'createCategory', 'createCommitment',
  'createEnvelope', 'createGoal', 'createGoalAutomationRule', 'createGoalMovement', 'createHousehold', 'createInvestmentPosition',
  'createRule', 'createTransaction', 'createTransfer', 'getCommitment', 'getGoalDetail', 'getGoalsOverview', 'getHousehold',
  'getHouseholdReportSummary', 'getHouseholdTaxReturnReport', 'getInvestmentContributions', 'getInvestmentPortfolio',
  'getInvestmentValueHistory', 'getMonthlyInOutSummary', 'getVisibleAccount', 'getVisibleTransaction', 'listCategories',
  'listCommitments', 'listEnvelopesWithSpend', 'listGoalAutomationRules', 'listGoalMovements', 'listGoals', 'listHouseholdMembers',
  'listHouseholdsForUser', 'listInvestmentTransactions', 'listRecentStatementImports', 'listRules', 'listTransactions',
  'listUpcomingCommitments', 'listVisibleAccounts', 'previewStatementFile', 'recategorizeTransaction', 'recordInvestmentTransaction',
  'statementAccount', 'updateAccount', 'updateCategory', 'updateCommitment', 'updateEnvelope', 'updateGoal',
  'updateGoalAutomationRule', 'updateInvestmentPosition', 'updateTransaction', 'voidInvestmentTransaction',
].map((name) => [name, vi.fn()])) as Record<string, ReturnType<typeof vi.fn>>);

vi.mock('@ksiegowy/household-service', async () => ({
  ...(await vi.importActual<typeof HouseholdService>('@ksiegowy/household-service')),
  ...mocked,
}));

interface ContractSchema {
  safeParse(payload: unknown): unknown;
}

type Method = 'GET' | 'POST' | 'PATCH';

const createdAt = new Date('2026-01-01T00:00:00.000Z');
const amount = () => new Prisma.Decimal('120.50');
const base = `/households/${householdAId}`;

const expectContract = async (schema: ContractSchema, method: Method, url: string, payload?: object, headers: Record<string, string> = {}) => {
  const { application } = await buildHouseholdTestApplication();
  const response = await application.inject({
    method,
    url,
    cookies: { auth_token: signAccessToken(application) },
    headers: { origin: 'http://localhost:3000', ...headers },
    ...(payload === undefined ? {} : { payload }),
  });
  await application.close();

  expect([200, 201], response.body).toContain(response.statusCode);
  expect(schema.safeParse(response.json())).toEqual({ success: true, data: response.json() });
};

const account = () => ({
  id: 'account-1', householdId: householdAId, name: 'Current', type: 'CREDIT_CARD', accountNumberMask: null, visibility: 'PRIVATE',
  ownerUserId: 'user-a', openingBalance: amount(), creditLimit: amount(), statementDay: 12, balance: '1000.00', createdAt, updatedAt: createdAt,
});

const envelope = () => ({
  id: 'envelope-1', householdId: householdAId, categoryId: 'category-1', categoryName: 'Groceries', monthlyLimit: amount(),
  spent: '0.00', remaining: '120.50', createdAt, updatedAt: createdAt,
});

const category = () => ({
  id: 'category-1', householdId: householdAId, name: 'Groceries', parentCategoryId: null, cashFlowTreatment: 'STANDARD', createdAt, updatedAt: createdAt,
});

const categorizationRule = () => ({
  id: 'rule-1', householdId: householdAId, matchType: 'SUBSTRING', payeePattern: 'shop', categoryId: 'category-1', createdAt, updatedAt: createdAt,
});

const transaction = () => ({
  id: 'transaction-1', householdId: householdAId, accountId: 'account-1', categoryId: null, payee: 'Shop', payerUserId: null,
  bankDescription: null, amount: amount(), date: createdAt, tag: null, note: null, isRecurring: false, commitmentId: null,
  goalMovementId: null, categorizationSource: 'IMPORT', importBatchId: null, transferGroupId: null, createdAt, updatedAt: createdAt,
});

const commitment = () => ({
  id: 'commitment-1', householdId: householdAId, accountId: 'account-1', type: 'LOAN', name: 'Loan', amount: amount(),
  billingFrequency: 'MONTHLY', nextDueDate: createdAt, status: 'ACTIVE', isAutomatic: true, provider: null, policyNumber: null,
  insuredObject: null, sumInsured: null, coverBreakdown: null, principal: amount(), outstandingBalance: null,
  interestRate: new Prisma.Decimal('0.0700'), termMonths: 12, lastUsedAt: null, createdAt, updatedAt: createdAt,
});

const automationRule = () => ({
  id: 'rule-1', householdId: householdAId, goalId: 'goal-1', ruleType: 'ROUND_UP', automationIdentity: 'series-1', fundingAccountId: 'account-1',
  triggerAccountId: null, createdByUserId: 'user-a', startsOn: createdAt, isActive: true, fixedAmount: null, dayOfMonth: null,
  percentage: null, incomeThreshold: null, roundUpToAmount: amount(), createdAt, updatedAt: createdAt,
});

const goal = () => ({
  id: 'goal-1', householdId: householdAId, accountId: 'account-1', name: 'Reserve', description: null, kind: 'NO_CEILING', status: 'PAUSED',
  targetAmount: null, currentAmount: amount(), targetDate: null, monthlyAmount: null, accountBalance: '120.50',
  activeRules: [automationRule()], createdAt, updatedAt: createdAt,
});

const movement = () => ({
  id: 'movement-1', householdId: householdAId, goalId: 'goal-1', amount: amount(), source: 'MANUAL', effectiveDate: createdAt, note: null,
  createdByUserId: null, automationRuleId: null, sourceTransactionId: null, transferGroupId: 'transfer-1', idempotencyKey: 'operation-1',
  calculationWindowStart: null, calculationWindowEnd: null, balanceAfter: amount(), createdAt,
});

const position = () => ({
  id: 'position-1', householdId: householdAId, ownerUserId: 'user-a', wrapper: 'IKZE', visibility: 'PRIVATE', instrument: 'ETF',
  units: new Prisma.Decimal('1.5'), costBasis: amount(), currentValue: null, targetAllocationPercent: null, lastValuedAt: null,
  archivedAt: null, createdAt, updatedAt: createdAt,
});

const investmentTransaction = () => ({
  id: 'investment-transaction-1', householdId: householdAId, positionId: 'position-1', type: 'CONTRIBUTION', units: null, amount: amount(),
  date: createdAt, operationId: 'operation-1', voidedAt: null, voidedByUserId: null, createdAt,
});

describe('householdsRoutes()', () => {
  it('serves households and members that satisfy the shared contract', async () => {
    const household = { id: householdAId, name: 'Home', currency: 'PLN', createdAt, updatedAt: createdAt };
    mocked.listHouseholdsForUser!.mockResolvedValue([{ householdId: householdAId, role: 'OWNER', name: 'Home' }]);
    mocked.createHousehold!.mockResolvedValue({ household });
    mocked.getHousehold!.mockResolvedValue(household);
    mocked.listHouseholdMembers!.mockResolvedValue([{ userId: 'user-a', role: 'MEMBER', displayName: null, userEmail: 'user-a@example.com' }]);

    await expectContract(householdMembershipSummarySchema.array(), 'GET', '/households');
    await expectContract(householdSchema, 'POST', '/households', { name: 'Home' });
    await expectContract(householdSchema, 'GET', base);
    await expectContract(householdMemberSchema.array(), 'GET', `${base}/members`);
  });
});

describe('accountsRoutes()', () => {
  it('serves accounts that satisfy the shared contract', async () => {
    mocked.listVisibleAccounts!.mockResolvedValue([account()]);
    mocked.getVisibleAccount!.mockResolvedValue(account());
    mocked.createAccount!.mockResolvedValue(account());
    mocked.updateAccount!.mockResolvedValue(account());

    await expectContract(householdAccountSchema.array(), 'GET', `${base}/accounts`);
    await expectContract(householdAccountSchema, 'POST', `${base}/accounts`, { name: 'Current', type: 'CURRENT' });
    await expectContract(householdAccountSchema, 'GET', `${base}/accounts/account-1`);
    await expectContract(householdAccountSchema, 'PATCH', `${base}/accounts/account-1`, { name: 'Renamed' });
  });
});

describe('categoriesRoutes()', () => {
  it('serves categories and rules that satisfy the shared contract', async () => {
    mocked.listCategories!.mockResolvedValue([category()]);
    mocked.createCategory!.mockResolvedValue(category());
    mocked.updateCategory!.mockResolvedValue(category());
    mocked.listRules!.mockResolvedValue([categorizationRule()]);
    mocked.createRule!.mockResolvedValue(categorizationRule());
    const newRule = { matchType: 'EXACT', payeePattern: 'shop', categoryId: 'category-1' };

    await expectContract(householdCategorySchema.array(), 'GET', `${base}/categories`);
    await expectContract(householdCategorySchema, 'POST', `${base}/categories`, { name: 'Food' });
    await expectContract(householdCategorySchema, 'PATCH', `${base}/categories/category-1`, { name: 'Food' });
    await expectContract(householdCategorizationRuleSchema.array(), 'GET', `${base}/categorization-rules`);
    await expectContract(householdCategorizationRuleSchema, 'POST', `${base}/categorization-rules`, newRule);
  });
});

describe('transactionsRoutes()', () => {
  it('serves transactions and transfers that satisfy the shared contract', async () => {
    mocked.listTransactions!.mockResolvedValue({ data: [transaction()], total: 1, page: 1, limit: 50, moneyIn: '0.00', moneyOut: '0.00' });
    for (const name of ['createTransaction', 'getVisibleTransaction', 'updateTransaction', 'recategorizeTransaction']) {
      mocked[name]!.mockResolvedValue(transaction());
    }
    mocked.createTransfer!.mockResolvedValue([transaction(), transaction()]);
    const newTransaction = { accountId: 'account-1', payee: 'Shop', amount: '-1.00', date: '2026-01-01' };
    const newTransfer = { fromAccountId: 'account-1', toAccountId: 'account-2', amount: '1.00', date: '2026-01-01' };
    const url = `${base}/transactions`;

    await expectContract(householdTransactionListSchema, 'GET', url);
    await expectContract(householdTransactionSchema, 'POST', url, newTransaction);
    await expectContract(householdTransactionSchema, 'GET', `${url}/transaction-1`);
    await expectContract(householdTransactionSchema, 'PATCH', `${url}/transaction-1`, { payee: 'Shop' });
    await expectContract(householdTransactionSchema, 'PATCH', `${url}/transaction-1/recategorize`, { categoryId: 'category-1' });
    await expectContract(householdTransferSchema, 'POST', `${base}/transfers`, newTransfer);
  });
});

describe('envelopesRoutes() and dashboardRoutes()', () => {
  it('serves envelopes and the dashboard that satisfy the shared contract', async () => {
    mocked.listEnvelopesWithSpend!.mockResolvedValue([envelope()]);
    mocked.updateEnvelope!.mockResolvedValue(envelope());
    mocked.calculateSafeToSpend!.mockResolvedValue('120.50');
    mocked.listVisibleAccounts!.mockResolvedValue([account()]);
    mocked.listUpcomingCommitments!.mockResolvedValue([{ ...commitment(), daysUntilDue: 3 }]);
    mocked.getMonthlyInOutSummary!.mockResolvedValue([{ month: '2026-01', income: '0.00', expense: '0.00' }]);
    const url = `${base}/envelopes`;

    await expectContract(budgetEnvelopeSchema.array(), 'GET', url);
    await expectContract(householdSafeToSpendSchema, 'GET', `${url}/safe-to-spend`);
    await expectContract(budgetEnvelopeSchema, 'POST', url, { categoryId: 'category-1', monthlyLimit: '10' });
    await expectContract(budgetEnvelopeSchema, 'PATCH', `${url}/envelope-1`, { monthlyLimit: '10' });
    await expectContract(householdDashboardSchema, 'GET', `${base}/dashboard`);
  });
});

describe('commitmentsRoutes()', () => {
  it('serves commitments and the amortization schedule that satisfy the shared contract', async () => {
    const insurance = {
      ...commitment(), type: 'INSURANCE', provider: 'Insurer', coverBreakdown: [{ label: 'Fire', amount: '1000' }],
      sumInsured: amount(), outstandingBalance: amount(), lastUsedAt: createdAt,
    };
    mocked.listCommitments!.mockResolvedValue([commitment(), insurance]);
    mocked.listUpcomingCommitments!.mockResolvedValue([{ ...commitment(), daysUntilDue: 3 }]);
    for (const name of ['createCommitment', 'getCommitment', 'updateCommitment']) mocked[name]!.mockResolvedValue(commitment());
    const newCommitment = { accountId: 'account-1', type: 'LOAN', name: 'Loan', amount: '1', billingFrequency: 'MONTHLY', nextDueDate: '2026-01-01' };
    const url = `${base}/commitments`;

    await expectContract(commitmentSchema.array(), 'GET', url);
    await expectContract(upcomingCommitmentSchema.array(), 'GET', `${url}/upcoming`);
    await expectContract(commitmentSchema, 'POST', url, newCommitment);
    await expectContract(commitmentSchema, 'GET', `${url}/commitment-1`);
    await expectContract(commitmentSchema, 'PATCH', `${url}/commitment-1`, { name: 'Loan' });
    await expectContract(commitmentAmortizationScheduleEntrySchema.array(), 'GET', `${url}/commitment-1/amortization-schedule`);
  });
});

describe('goalsRoutes()', () => {
  it('serves goals, movements and automation rules that satisfy the shared contract', async () => {
    const detail = { goal: goal(), movements: [movement()], totals: { added: '120.50', withdrawn: '0.00' } };
    const overviewItem = {
      goal: goal(), monthlyDemand: '0.00', allocation: '0.00', shortfall: '0.00', forecastDate: null, forecastBasis: 'NONE', hasVariableRules: true,
    };
    mocked.getGoalsOverview!.mockResolvedValue({
      goals: [overviewItem], averageMonthlySurplus: '0.00', availableForGoals: '0.00', scheduledMonthlyDemand: '0.00',
      fixedAutomationMonthlyDemand: '0.00', forecastBasis: 'NONE', hasVariableRules: true, lookbackMonths: ['2026-01'],
    });
    mocked.listGoals!.mockResolvedValue([goal()]);
    mocked.createGoal!.mockResolvedValue(goal());
    mocked.getGoalDetail!.mockResolvedValue(detail);
    mocked.listGoalMovements!.mockResolvedValue({ data: [movement()], nextCursor: null });
    mocked.createGoalMovement!.mockResolvedValue({ movement: movement(), sourceTransaction: transaction(), goalTransaction: transaction(), replayed: false });
    mocked.listGoalAutomationRules!.mockResolvedValue([automationRule()]);
    mocked.createGoalAutomationRule!.mockResolvedValue(automationRule());
    mocked.updateGoalAutomationRule!.mockResolvedValue(automationRule());
    const newMovement = { accountId: 'account-1', direction: 'ADD', amount: '1', effectiveDate: '2026-01-01', operationId: 'operation-1' };
    const newRule = { ruleType: 'ROUND_UP', fundingAccountId: 'account-1', startsOn: '2026-01-01' };
    const url = `${base}/goals`;

    await expectContract(householdGoalsOverviewSchema, 'GET', `${url}/overview`);
    await expectContract(householdGoalSchema.array(), 'GET', url);
    await expectContract(householdGoalSchema, 'POST', url, { accountId: 'account-1', name: 'Reserve', kind: 'NO_CEILING' });
    await expectContract(householdGoalDetailSchema, 'GET', `${url}/goal-1`);
    await expectContract(householdGoalDetailSchema, 'PATCH', `${url}/goal-1`, { name: 'Reserve' });
    await expectContract(householdGoalMovementResultSchema(householdTransactionSchema), 'POST', `${url}/goal-1/transfers`, newMovement);
    await expectContract(householdGoalMovementPageSchema, 'GET', `${url}/goal-1/movements`);
    await expectContract(householdGoalAutomationRuleSchema.array(), 'GET', `${url}/goal-1/automation-rules`);
    await expectContract(householdGoalAutomationRuleSchema, 'POST', `${url}/goal-1/automation-rules`, newRule);
    await expectContract(householdGoalAutomationRuleSchema, 'PATCH', `${url}/goal-1/automation-rules/rule-1`, { isActive: false });
  });
});

describe('investmentsRoutes()', () => {
  it('serves positions, journal, history and contributions that satisfy the shared contract', async () => {
    mocked.getInvestmentPortfolio!.mockResolvedValue({
      positions: [{ position: position(), currentAllocationPercent: null, driftPercent: null }], totalCurrentValue: '0.00',
      valuedCurrentValue: '0.00', missingValuationCount: 1, dataQuality: 'PARTIAL', targetAllocation: { status: 'NONE', totalPercent: '0.00' },
    });
    mocked.createInvestmentPosition!.mockResolvedValue(position());
    mocked.updateInvestmentPosition!.mockResolvedValue(position());
    mocked.getInvestmentValueHistory!.mockResolvedValue({
      data: [{ transactionId: 'investment-transaction-1', positionId: 'position-1', instrument: 'ETF', wrapper: 'IKE', date: createdAt, value: amount() }],
      from: null, to: null, missingValuationPositionIds: ['position-2'],
    });
    mocked.getInvestmentContributions!.mockResolvedValue({
      data: [{ transaction: investmentTransaction(), positionId: 'position-1', instrument: 'ETF', wrapper: 'IKZE' }], totalContribution: '120.50',
      ikzeContribution: '120.50', year: null, annualLimit: null, annualLimitSource: null, annualLimitConfirmation: null, ikzeHeadroom: null,
    });
    mocked.listInvestmentTransactions!.mockResolvedValue([investmentTransaction()]);
    const result = { transaction: investmentTransaction(), position: position(), replayed: true };
    mocked.recordInvestmentTransaction!.mockResolvedValue(result);
    mocked.voidInvestmentTransaction!.mockResolvedValue(result);
    const newTransaction = { type: 'CONTRIBUTION', amount: '1', date: '2026-01-01', operationId: 'operation-1' };
    const url = `${base}/investments`;
    const journalUrl = `${url}/position-1/transactions`;

    await expectContract(householdInvestmentPortfolioSchema, 'GET', url);
    await expectContract(householdInvestmentPositionSchema, 'POST', url, { wrapper: 'IKE', instrument: 'ETF' });
    await expectContract(householdInvestmentPositionSchema, 'PATCH', `${url}/position-1`, { archive: true });
    await expectContract(householdInvestmentValueHistorySchema, 'GET', `${url}/value-history`);
    await expectContract(householdInvestmentContributionsSchema, 'GET', `${url}/contributions`);
    await expectContract(householdInvestmentTransactionSchema.array(), 'GET', journalUrl);
    await expectContract(householdInvestmentTransactionResultSchema, 'POST', journalUrl, newTransaction);
    await expectContract(householdInvestmentTransactionResultSchema, 'POST', `${journalUrl}/investment-transaction-1/void`);
  });
});

describe('reportsRoutes()', () => {
  it('serves reports that satisfy the shared contract', async () => {
    mocked.getHouseholdReportSummary!.mockResolvedValue({
      from: '2026-01-01', to: '2026-01-31',
      cashFlow: { income: '0.00', spending: '1.00', surplus: '-1.00', categories: [{ categoryId: null, categoryName: 'Uncategorized', income: '0.00', spending: '1.00' }] },
      categoryComparison: {
        basis: 'EQUIVALENT_PRIOR_YEAR', from: '2025-01-01', to: '2025-01-31',
        categories: [{ categoryName: 'Uncategorized', currentIncome: '0.00', priorIncome: '0.00', incomeDelta: '0.00', currentSpending: '1.00', priorSpending: '0.00', spendingDelta: '1.00' }],
      },
      netWorth: {
        total: '0.00',
        accounts: [{ accountId: 'account-1', name: 'Current', value: '0.00', openingBalanceBoundary: '2026-01-01', completeness: 'COMPLETE' }],
        investments: [{ positionId: 'position-1', instrument: 'ETF', wrapper: 'IKE', value: null, valuationDate: null, completeness: 'PARTIAL' }],
        components: { accounts: '0.00', investments: '0.00' },
      },
      dataQuality: { status: 'PARTIAL', visibleOnly: true, missingInvestmentValuationCount: 1, accountOpeningBalanceBoundary: null, notes: ['Note'] },
    });
    mocked.getHouseholdTaxReturnReport!.mockResolvedValue({
      from: '2026-01-01', to: '2026-01-31',
      ikzeContributions: [{ kind: 'IKZE_CONTRIBUTION', positionId: 'position-1', instrument: 'ETF', date: '2026-01-02', amount: '1.00' }],
      totalIkzeContributions: '1.00', calculations: { annualLimit: null, ikzeHeadroom: null, taxLiability: null },
      informationalOnly: true, notice: 'Informational only.',
    });
    const query = 'from=2026-01-01&to=2026-01-31';

    await expectContract(householdReportSummarySchema, 'GET', `${base}/reports/summary?${query}`);
    await expectContract(householdTaxReturnReportSchema, 'GET', `${base}/reports/tax-return?${query}`);
  });
});

describe('statementImportsRoutes()', () => {
  const boundary = 'statement-boundary';
  const multipartHeaders = { 'content-type': `multipart/form-data; boundary=${boundary}` };
  const upload = (fields: Record<string, string>) => Buffer.from([
    ...Object.entries(fields).map(([name, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`),
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="statement.csv"\r\nContent-Type: text/csv\r\n\r\nDate,Amount,Payee\r\n2026-01-01,-1.00,Shop\r\n`,
    `--${boundary}--\r\n`,
  ].join(''));

  it('serves both preview answers that satisfy the shared contract', async () => {
    mocked.previewStatementFile!.mockResolvedValue({
      importId: 'import-1', currency: 'PLN', accountBalance: '0.00', reconciliation: null,
      rows: [{
        index: 0, date: '2026-01-01', amount: '-1.00', payee: 'Shop', bankDescription: null, status: 'NEW', issue: null,
        suggestedCategoryId: 'category-1', matchedCommitmentName: null, matchedCategoryId: null,
      }],
    });
    const url = `${base}/statement-imports/preview`;

    await expectContract(statementPreviewHeadersSchema, 'POST', url, upload({ accountId: 'account-1' }), multipartHeaders);
    // The API still sends the deprecated `issue`, which the shared DTO leaves out on purpose.
    const previewWithIssue = statementPreviewSchema.extend({
      rows: statementPreviewRowSchema.extend({ issue: z.null() }).array(),
    });

    await expectContract(previewWithIssue, 'POST', url, upload({ accountId: 'account-1', date: '0', amount: '1', payee: '2' }), multipartHeaders);
  });

  it('serves receipts that satisfy the shared contract, including a replay from before the redesign', async () => {
    const importId = '00000000-0000-4000-8000-000000000001';
    mocked.listRecentStatementImports!.mockResolvedValue([{
      importId, accountId: 'account-1', confirmedAt: createdAt.toISOString(), periodStart: '2026-01-01', periodEnd: '2026-01-31',
      rowCount: 2, createdCount: 1, linkedCount: 1, uncategorizedCount: 0,
    }]);
    mocked.confirmStatementFile!
      .mockResolvedValueOnce({
        importBatchId: importId, createdCount: 1, linkedCount: 1, skippedCount: 0, uncategorizedCount: 0, accountBalance: '0.00',
        periodStart: '2026-01-01', periodEnd: '2026-01-31',
      })
      .mockResolvedValueOnce({ importBatchId: importId, createdCount: 1, accountBalance: '0.00' });
    const confirmation = { importId, selection: [0] };

    await expectContract(recentStatementImportListSchema, 'GET', `${base}/statement-imports`);
    await expectContract(statementImportReceiptSchema, 'POST', `${base}/statement-imports/confirm`, confirmation);
    await expectContract(statementImportReceiptSchema, 'POST', `${base}/statement-imports/confirm`, confirmation);
  });
});
