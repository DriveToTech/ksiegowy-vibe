import { cookies } from 'next/headers';
import type { ZodType } from 'zod';
import { companyKsefSettingsSchema, companySchema } from '@ksiegowy/types/company';
import { contractorSchema, contractorWithTurnoverSchema } from '@ksiegowy/types/contractor';
import { incomingInvoiceDetailSchema, incomingInvoiceListResponseSchema } from '@ksiegowy/types/incoming-invoice';
import { ksefStatusResponseSchema } from '@ksiegowy/types/ksef-submission';
import { dashboardSummarySchema, invoiceDetailSchema, invoiceListResponseSchema } from '@ksiegowy/types/outgoing-invoice';
import { householdMemberSchema } from '@ksiegowy/types/household';
import { commitmentAmortizationScheduleEntrySchema, commitmentSchema } from '@ksiegowy/types/household-commitment';
import {
  householdGoalAutomationRuleSchema,
  householdGoalDetailSchema,
  householdGoalMovementPageSchema,
  householdGoalSchema,
  householdGoalsOverviewSchema,
} from '@ksiegowy/types/household-goal';
import {
  householdInvestmentContributionsSchema,
  householdInvestmentPortfolioSchema,
  householdInvestmentTransactionSchema,
  householdInvestmentValueHistorySchema,
} from '@ksiegowy/types/household-investment';
import {
  budgetEnvelopeSchema,
  householdAccountSchema,
  householdCategorySchema,
  householdDashboardSchema,
  householdTransactionListSchema,
  householdTransactionSchema,
} from '@ksiegowy/types/household-ledger';
import { householdReportSummarySchema, householdTaxReturnReportSchema } from '@ksiegowy/types/household-report';
import { recentStatementImportListSchema } from '@ksiegowy/types/household-statement-import';
import { inviteSchema, memberSchema } from '@ksiegowy/types/member';
import { contractorServiceRateSchema, serviceTemplateSchema } from '@ksiegowy/types/service-template';
import { fallbackUnlessContractViolation, parseResponseContract } from './api-client';
import { API_BASE, forwardedSessionHeaders } from './api-base';
import type { KsefEnvironment } from './ksef-environment';
import { KSEF_ENVIRONMENT_HEADER_NAME } from './ksef-environment';
import { householdGoalErrorMessage } from './household-goal-errors';
import { householdInvestmentErrorMessage, householdReportErrorMessage } from './household-financial-errors';
import type {
  BudgetEnvelope,
  HouseholdAccount,
  HouseholdCategory,
  HouseholdDashboard,
  HouseholdTransaction,
  HouseholdTransactionList,
} from '@ksiegowy/types/household-ledger';
import type { Commitment, CommitmentAmortizationScheduleEntry } from '@ksiegowy/types/household-commitment';
import type { Company, CompanyKsefSettings } from '@ksiegowy/types/company';
import type { CompanyBackupStatusReadModel, CompanyBackupSettings } from '@ksiegowy/types/company-backup';
import type { Contractor, ContractorWithTurnover } from '@ksiegowy/types/contractor';
import type { ContractorServiceRate, ServiceTemplate } from '@ksiegowy/types/service-template';
import type { DashboardSummary, InvoiceDetail, InvoiceListResponse } from '@ksiegowy/types/outgoing-invoice';
import type { HouseholdMember } from '@ksiegowy/types/household';
import type {
  HouseholdGoal,
  HouseholdGoalAutomationRule,
  HouseholdGoalDetail,
  HouseholdGoalMovementPage,
  HouseholdGoalsOverview,
} from '@ksiegowy/types/household-goal';
import type {
  HouseholdInvestmentContributions,
  HouseholdInvestmentPortfolio,
  HouseholdInvestmentTransaction,
  HouseholdInvestmentValueHistory,
} from '@ksiegowy/types/household-investment';
import type { HouseholdReportSummary, HouseholdTaxReturnReport } from '@ksiegowy/types/household-report';
import type { IncomingInvoiceDetail, IncomingInvoiceListResponse } from '@ksiegowy/types/incoming-invoice';
import type { Invite, Member } from '@ksiegowy/types/member';
import type { KsefStatusResponse } from '@ksiegowy/types/ksef-submission';
import type { RecentStatementImport } from '@ksiegowy/types/household-statement-import';

export type { AuthUser } from '@ksiegowy/types/auth';
export type { CommitmentAmortizationScheduleEntry } from '@ksiegowy/types/household-commitment';
export type { Company, CompanyKsefEnvironment, CompanyKsefSettings, CreateCompanyBody } from '@ksiegowy/types/company';
export type {
  CompanyBackupStatusReadModel,
  CompanyBackupRunResult,
  CompanyBackupScheduleMode,
  CompanyBackupSettings,
  CompanyGoogleDriveBackupConnection,
  CompanyGoogleDriveBackupPolicy,
  PlatformPostgresqlBackupFreshness,
  PlatformPostgresqlBackupFreshnessStatus,
} from '@ksiegowy/types/company-backup';
export type { Contractor, ContractorWithTurnover } from '@ksiegowy/types/contractor';
export type { ContractorServiceRate, ServiceTemplate } from '@ksiegowy/types/service-template';
export type {
  DashboardSummary,
  CreateDraftBody,
  InvoiceDetail,
  InvoiceStatus,
  KsefStatus,
  PaymentMethod,
} from '@ksiegowy/types/outgoing-invoice';
export type {
  IncomingInvoiceDetail,
  IncomingInvoiceStatus,
  IncomingInvoiceSummary,
} from '@ksiegowy/types/incoming-invoice';
export type { Invite, Member, MemberRole } from '@ksiegowy/types/member';
export type { KsefSubmitResponse } from '@ksiegowy/types/ksef-submission';
export type { VatRate } from '@ksiegowy/types/invoice';

// ─── Core fetch helper ───────────────────────────────────────────────────────

async function apiFetch<T>(path: string, options?: RequestInit, schema?: ZodType<T>): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options?.headers as Record<string, string> | undefined),
    ...forwardedSessionHeaders(await cookies()),
  };

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    cache: 'no-store',
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    let code: string | undefined;
    try {
      const parsed: unknown = JSON.parse(body);
      if (typeof parsed === 'object' && parsed !== null && 'code' in parsed && typeof parsed.code === 'string') {
        code = parsed.code;
      }
    } catch {
      // Safe household error messages below intentionally hide non-JSON bodies.
    }
    if (path.includes('/goals')) {
      throw new Error(householdGoalErrorMessage(response.status, code));
    }
    if (path.startsWith('/households/') && path.includes('/investments')) {
      throw new Error(householdInvestmentErrorMessage(response.status, code));
    }
    if (path.startsWith('/households/') && path.includes('/reports')) {
      throw new Error(householdReportErrorMessage(response.status, code));
    }
    throw new Error(`API ${options?.method ?? 'GET'} ${path} failed ${response.status}: ${body}`);
  }

  if (!schema) return response.json() as Promise<T>;

  // A non-JSON body parses as null, so it is reported as a contract violation too.
  return parseResponseContract(schema, await response.json().catch(() => null), path, response.status);
}

// ─── API helpers (Server Components) ────────────────────────────────────────

export async function getCompanies(): Promise<Company[]> {
  return apiFetch('/companies', undefined, companySchema.array());
}

export async function getCompany(id: string): Promise<Company> {
  return apiFetch(`/companies/${id}`, undefined, companySchema);
}

export async function getCompanyKsefSettings(companyId: string): Promise<CompanyKsefSettings> {
  return apiFetch(`/companies/${companyId}/ksef-settings`, undefined, companyKsefSettingsSchema);
}

export async function getActiveCompany(): Promise<{ companies: Company[]; activeCompanyId: string | null }> {
  const cookieStore = await cookies();
  const companies = await getCompanies().catch(fallbackUnlessContractViolation<Company[]>([]));
  const savedId = cookieStore.get('active_company')?.value;
  const activeCompanyId = companies.find((company) => company.id === savedId)?.id ?? companies[0]?.id ?? null;

  return { companies, activeCompanyId };
}

export async function getContractors(
  companyId: string,
  environment: KsefEnvironment,
  params?: { status?: 'active' | 'inactive' | 'all'; year?: number },
): Promise<ContractorWithTurnover[]> {
  const query = params
    ? '?' + new URLSearchParams({
      ...(params.status ? { status: params.status } : {}),
      ...(params.year !== undefined ? { year: String(params.year) } : {}),
    }).toString()
    : '';
  return apiFetch(`/companies/${companyId}/contractors${query}`, {
    headers: { [KSEF_ENVIRONMENT_HEADER_NAME]: environment },
  }, contractorWithTurnoverSchema.array());
}

export async function getContractor(companyId: string, contractorId: string): Promise<Contractor> {
  return apiFetch(`/companies/${companyId}/contractors/${contractorId}`, undefined, contractorSchema);
}

export async function getInvoices(
  companyId: string,
  environment: KsefEnvironment,
  params?: Record<string, string>,
): Promise<InvoiceListResponse> {
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';
  return apiFetch(`/companies/${companyId}/invoices${qs}`, {
    headers: { [KSEF_ENVIRONMENT_HEADER_NAME]: environment },
  }, invoiceListResponseSchema);
}

export async function getDashboardSummary(companyId: string, environment: KsefEnvironment): Promise<DashboardSummary> {
  return apiFetch(`/companies/${companyId}/dashboard-summary`, {
    headers: { [KSEF_ENVIRONMENT_HEADER_NAME]: environment },
  }, dashboardSummarySchema);
}

export async function getInvoice(companyId: string, invoiceId: string, environment: KsefEnvironment): Promise<InvoiceDetail> {
  return apiFetch(`/companies/${companyId}/invoices/${invoiceId}`, {
    headers: { [KSEF_ENVIRONMENT_HEADER_NAME]: environment },
  }, invoiceDetailSchema);
}

export async function getKsefStatus(
  companyId: string,
  invoiceId: string,
  environment: KsefEnvironment,
): Promise<KsefStatusResponse> {
  return apiFetch(
    `/companies/${companyId}/invoices/${invoiceId}/ksef-status`,
    { headers: { [KSEF_ENVIRONMENT_HEADER_NAME]: environment } },
    ksefStatusResponseSchema,
  );
}

// ─── Incoming invoice API helpers ────────────────────────────────────────────

export async function getIncomingInvoices(
  companyId: string,
  environment: KsefEnvironment,
  params?: Record<string, string>,
): Promise<IncomingInvoiceListResponse> {
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';

  return apiFetch(`/companies/${companyId}/incoming${qs}`, {
    headers: { [KSEF_ENVIRONMENT_HEADER_NAME]: environment },
  }, incomingInvoiceListResponseSchema);
}

export async function getIncomingInvoice(companyId: string, id: string, environment: KsefEnvironment): Promise<IncomingInvoiceDetail> {
  return apiFetch(`/companies/${companyId}/incoming/${id}`, {
    headers: { [KSEF_ENVIRONMENT_HEADER_NAME]: environment },
  }, incomingInvoiceDetailSchema);
}

export async function getCompanyBackupPolicy(companyId: string): Promise<CompanyBackupSettings> {
  return apiFetch<CompanyBackupSettings>(`/companies/${companyId}/backup-policy`);
}

export async function getCompanyBackupStatus(companyId: string): Promise<CompanyBackupStatusReadModel> {
  return apiFetch<CompanyBackupStatusReadModel>(`/companies/${companyId}/backup-status`);
}

export async function getMembers(companyId: string): Promise<Member[]> {
  return apiFetch(`/companies/${companyId}/members`, undefined, memberSchema.array());
}

export async function getInvites(companyId: string): Promise<Invite[]> {
  return apiFetch(`/companies/${companyId}/invites`, undefined, inviteSchema.array());
}

export async function getServiceTemplates(companyId: string, includeInactive = false): Promise<ServiceTemplate[]> {
  const qs = includeInactive ? '?includeInactive=true' : '';
  return apiFetch(`/companies/${companyId}/service-templates${qs}`, undefined, serviceTemplateSchema.array());
}

export async function getContractorServiceRates(companyId: string, contractorId: string): Promise<ContractorServiceRate[]> {
  return apiFetch(`/companies/${companyId}/contractors/${contractorId}/service-rates`, undefined, contractorServiceRateSchema.array());
}
// ─── Household (personal mode) API helpers ──────────────────────────────────
// Routes live under apps/api/src/routes/household/* — paths and response
// shapes here are confirmed against those route files, not guessed. Every
// call here is from a dynamic (cookies()-using) server component, so a
// missing endpoint fails at request time, not at build time.

export async function getHouseholdAccounts(householdId: string): Promise<HouseholdAccount[]> {
  return apiFetch(`/households/${householdId}/accounts`, undefined, householdAccountSchema.array());
}

export async function getHouseholdDashboard(householdId: string): Promise<HouseholdDashboard> {
  return apiFetch(`/households/${householdId}/dashboard`, undefined, householdDashboardSchema);
}

export async function getHouseholdTransactions(
  householdId: string,
  params?: Record<string, string>,
): Promise<HouseholdTransactionList> {
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';
  return apiFetch(`/households/${householdId}/transactions${qs}`, undefined, householdTransactionListSchema);
}

export async function getHouseholdStatementImports(householdId: string, limit: number): Promise<RecentStatementImport[]> {
  const response = await apiFetch(`/households/${householdId}/statement-imports?limit=${limit}`, undefined, recentStatementImportListSchema);
  return response.data;
}

export async function getHouseholdTransaction(householdId: string, transactionId: string): Promise<HouseholdTransaction> {
  return apiFetch(`/households/${householdId}/transactions/${transactionId}`, undefined, householdTransactionSchema);
}

export async function getHouseholdCategories(householdId: string): Promise<HouseholdCategory[]> {
  return apiFetch(`/households/${householdId}/categories`, undefined, householdCategorySchema.array());
}

export async function getHouseholdEnvelopes(householdId: string): Promise<BudgetEnvelope[]> {
  return apiFetch(`/households/${householdId}/envelopes`, undefined, budgetEnvelopeSchema.array());
}

export async function getHouseholdCommitments(householdId: string): Promise<Commitment[]> {
  return apiFetch(`/households/${householdId}/commitments`, undefined, commitmentSchema.array());
}

export async function getHouseholdCommitment(householdId: string, commitmentId: string): Promise<Commitment> {
  return apiFetch(`/households/${householdId}/commitments/${commitmentId}`, undefined, commitmentSchema);
}

export async function getHouseholdGoalsOverview(householdId: string, asOfDate?: string): Promise<HouseholdGoalsOverview> {
  const query = asOfDate ? `?${new URLSearchParams({ asOfDate }).toString()}` : '';
  return apiFetch(`/households/${householdId}/goals/overview${query}`, undefined, householdGoalsOverviewSchema);
}

export async function getHouseholdGoals(householdId: string): Promise<HouseholdGoal[]> {
  return apiFetch(`/households/${householdId}/goals`, undefined, householdGoalSchema.array());
}

export async function getHouseholdGoal(householdId: string, goalId: string): Promise<HouseholdGoalDetail> {
  return apiFetch(`/households/${householdId}/goals/${goalId}`, undefined, householdGoalDetailSchema);
}

export async function getHouseholdGoalMovements(
  householdId: string,
  goalId: string,
  params?: { cursor?: string; limit?: number },
): Promise<HouseholdGoalMovementPage> {
  const query = params ? `?${new URLSearchParams({
    ...(params.cursor ? { cursor: params.cursor } : {}),
    ...(params.limit !== undefined ? { limit: String(params.limit) } : {}),
  }).toString()}` : '';
  return apiFetch(`/households/${householdId}/goals/${goalId}/movements${query}`, undefined, householdGoalMovementPageSchema);
}

export async function getHouseholdGoalAutomationRules(householdId: string, goalId: string): Promise<HouseholdGoalAutomationRule[]> {
  return apiFetch(`/households/${householdId}/goals/${goalId}/automation-rules`, undefined, householdGoalAutomationRuleSchema.array());
}

/** Loan-only. Only ever call this for a fully-specified LOAN commitment. */
export async function getHouseholdCommitmentAmortizationSchedule(
  householdId: string,
  commitmentId: string,
): Promise<CommitmentAmortizationScheduleEntry[]> {
  return apiFetch(`/households/${householdId}/commitments/${commitmentId}/amortization-schedule`, undefined, commitmentAmortizationScheduleEntrySchema.array());
}

export async function getHouseholdMembers(householdId: string): Promise<HouseholdMember[]> {
  return apiFetch(`/households/${householdId}/members`, undefined, householdMemberSchema.array());
}

export async function getHouseholdInvestmentPortfolio(householdId: string): Promise<HouseholdInvestmentPortfolio> {
  return apiFetch(`/households/${householdId}/investments`, undefined, householdInvestmentPortfolioSchema);
}

export async function getHouseholdInvestmentValueHistory(
  householdId: string,
  params?: { from?: string; to?: string },
): Promise<HouseholdInvestmentValueHistory> {
  const query = params && (params.from || params.to)
    ? `?${new URLSearchParams({ ...(params.from ? { from: params.from } : {}), ...(params.to ? { to: params.to } : {}) }).toString()}`
    : '';
  return apiFetch(`/households/${householdId}/investments/value-history${query}`, undefined, householdInvestmentValueHistorySchema);
}

export async function getHouseholdInvestmentContributions(
  householdId: string,
  params?: { year?: number; annualLimit?: string; annualLimitSource?: string; annualLimitConfirmation?: 'USER_CONFIRMED' },
): Promise<HouseholdInvestmentContributions> {
  const query = params
    ? `?${new URLSearchParams({
      ...(params.year !== undefined ? { year: String(params.year) } : {}),
      ...(params.annualLimit ? { annualLimit: params.annualLimit } : {}),
      ...(params.annualLimitSource ? { annualLimitSource: params.annualLimitSource } : {}),
      ...(params.annualLimitConfirmation ? { annualLimitConfirmation: params.annualLimitConfirmation } : {}),
    }).toString()}`
    : '';
  return apiFetch(`/households/${householdId}/investments/contributions${query}`, undefined, householdInvestmentContributionsSchema);
}

export async function getHouseholdInvestmentTransactions(householdId: string, positionId: string): Promise<HouseholdInvestmentTransaction[]> {
  return apiFetch(`/households/${householdId}/investments/${positionId}/transactions`, undefined, householdInvestmentTransactionSchema.array());
}

export async function getHouseholdReportSummary(householdId: string, from: string, to: string): Promise<HouseholdReportSummary> {
  const query = new URLSearchParams({ from, to }).toString();
  return apiFetch(`/households/${householdId}/reports/summary?${query}`, undefined, householdReportSummarySchema);
}

export async function getHouseholdTaxReturnReport(householdId: string, from: string, to: string): Promise<HouseholdTaxReturnReport> {
  const query = new URLSearchParams({ from, to }).toString();
  return apiFetch(`/households/${householdId}/reports/tax-return?${query}`, undefined, householdTaxReturnReportSchema);
}
